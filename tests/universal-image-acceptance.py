"""Verify one local ARM64 Universal image. See --help for the replay arguments."""

import argparse
from datetime import datetime, timezone
import hashlib
import io
import json
import os
from pathlib import Path, PurePosixPath
import re
import shutil
import socket
import subprocess
import tarfile
import tempfile
import time
import urllib.request
import uuid


FIXTURE = Path(__file__).resolve().parent / "fixtures" / "universal-image"
# R6 source 1d1a87646003b7e03b01a16693317a1e166ee21b, notebook-acceptance stage.
FIXTURE_IMAGE = "sha256:702b378647dc8d6783fcf24942551d22652c2dc9d51d1f16bd141262b993a0ba"
ENGINE_SHA = "711ffa3a5f95cfa10f99ff9545d7e475a06f2ec9da7aa2546c1dfeeeb2985c92"
VM_DISK = Path.home() / "Library/Containers/com.docker.docker/Data/vms/0/data/Docker.raw"
TARGET = "d1-notebook"
RUNS = f"/api/targets/{TARGET}/runs"
DIRECT_HTTP = urllib.request.build_opener(urllib.request.ProxyHandler({}))


def require(condition, message):
    if not condition:
        raise ValueError(message)


def write_json(path, value):
    temporary = path.with_suffix(".tmp")
    temporary.write_text(json.dumps(value, indent=2) + "\n")
    temporary.replace(path)


def sha(data):
    return hashlib.sha256(data).hexdigest()


def docker(*args, raw=False, env=None):
    completed = subprocess.run(["docker", *args], capture_output=True, timeout=100, env=env)
    if completed.returncode:
        error = re.sub(r'(?:#token=|Bearer )[0-9a-f]{64}', '[redacted]',
                       completed.stderr.decode(errors="replace")[-1600:])
        raise RuntimeError(f"docker {args[0]} exited {completed.returncode}: {error}")
    return completed.stdout if raw else completed.stdout.decode().strip()


def request(url, token=None, body=None):
    headers = {"Authorization": "Bearer " + token} if token else {}
    if body is not None:
        headers.update({"Origin": url.split("/api/", 1)[0], "Content-Type": "application/json"})
    query = urllib.request.Request(url, data=json.dumps(body).encode() if body is not None else None, headers=headers)
    with DIRECT_HTTP.open(query, timeout=6) as response:
        return response.read()


def manifest(container):
    stream = docker("cp", f"{container}:/workspace/.", "-", raw=True)
    entries = {}
    with tarfile.open(fileobj=io.BytesIO(stream)) as archive:
        for member in archive:
            path = PurePosixPath(member.name)
            if str(path) == ".":
                continue
            require(not path.is_absolute() and ".." not in path.parts and str(path) not in entries, "Unexpected workspace path")
            if member.isdir():
                entries[str(path)] = {"type": "directory"}
            else:
                require(member.isfile(), f"Unexpected file type for {path}")
                entries[str(path)] = {"type": "file", "bytes": member.size, "sha256": sha(archive.extractfile(member).read())}
    require("data/workspace.sqlite" in entries and ".daedlo-container-owner.json" in entries, "Incomplete workspace capture")
    return entries


def node_account_home(container):
    # Read the pinned service's account database even before its first start.
    stream = docker("cp", f"{container}:/etc/passwd", "-", raw=True)
    with tarfile.open(fileobj=io.BytesIO(stream)) as archive:
        passwd = archive.getmember("passwd")
        require(passwd.isfile(), "Expected a regular container account database")
        rows = (line.split(":") for line in archive.extractfile(passwd).read().decode().splitlines())
        homes = [row[5] for row in rows
                 if len(row) == 7 and row[0] == "node" and row[2:4] == ["1000", "1000"]]
    require(len(homes) == 1, "Expected one node account for UID and GID 1000")
    home = PurePosixPath(homes[0])
    require(home.is_absolute() and home != PurePosixPath("/") and ".." not in home.parts, "Invalid node home")
    return str(home)


def processes(container_id):
    output = docker("top", container_id, "-eo", "pid,comm").splitlines()
    require(output and output[0].split()[0] == "PID", "Unexpected Docker top output")
    return [line.split(None, 1)[1] for line in output[1:]]


def workspace_summary(entries):
    files = [entry for entry in entries.values() if entry["type"] == "file"]
    return {"sha256": sha(json.dumps(entries, sort_keys=True).encode()), "files": len(files),
            "fileBytes": sum(entry["bytes"] for entry in files)}


def temp_ports():
    with socket.socket() as service, socket.socket() as target:
        service.bind(("127.0.0.1", 0))
        target.bind(("127.0.0.1", 0))
        return service.getsockname()[1], target.getsockname()[1]


class Acceptance:
    def __init__(self, candidate, integration, output, disk):
        self.image = candidate
        self.output = output
        self.disk = disk
        self.project = "daedlo-image-" + uuid.uuid4().hex[:12]
        self.label = "label=com.docker.compose.project=" + self.project
        self.service_port, fixture_port = temp_ports()
        self.origin = f"http://127.0.0.1:{self.service_port}"
        self.fixture_url = f"http://127.0.0.1:{fixture_port}"
        self.env = dict(os.environ, D1_IMAGE=candidate, D1_FIXTURE_IMAGE=FIXTURE_IMAGE,
                        D1_PORT=str(self.service_port), D1_FIXTURE_PORT=str(fixture_port), D1_INTEGRATION=str(integration))
        self.integration = integration
        self.service = self.project + "-universal-1"
        self.fixture = self.project + "-fixture-1"
        self.owner = self.project + "-ownership-1"
        self.result = {"status": "running", "project": self.project, "candidateImage": candidate,
                       "fixtureImage": FIXTURE_IMAGE, "samples": {}, "idleCycles": []}

    def persist(self):
        write_json(self.output / "measurements.json", self.result)

    def compose(self, *args):
        return docker("compose", "-p", self.project, "-f", str(FIXTURE / "compose.yaml"), *args, env=self.env)

    @staticmethod
    def inspect(name):
        return json.loads(docker("inspect", name))[0]

    def sample(self, stage, inventory=False):
        volumes = docker("volume", "ls", "-q", "--filter", self.label).splitlines()
        networks = docker("network", "ls", "--format", "{{.Name}}", "--filter", self.label).splitlines()
        ids = docker("container", "ls", "-aq", "--no-trunc", "--filter", self.label).splitlines()
        containers = {}
        for cid in ids:
            container = json.loads(docker("container", "inspect", "--size", cid))[0]
            running = container["State"]["Running"]
            names = processes(cid) if running else []
            role = container["Config"]["Labels"]["com.docker.compose.service"]
            require(role not in containers, f"Unexpected duplicate {role} container")
            containers[role] = {"id": cid, "image": container["Image"], "running": running, "processNames": names,
                                "processCount": len(names), "writableBytes": container["SizeRw"]}
        allocated = self.disk.stat().st_blocks * 512
        sample = {"at": datetime.now(timezone.utc).isoformat(), "containers": containers,
                  "processCount": sum(c["processCount"] for c in containers.values()),
                  "volumes": sorted(volumes), "networks": sorted(networks), "vmAllocatedBytes": allocated}
        if inventory:
            sample["dockerGlobalStorage"] = [json.loads(row) for row in docker("system", "df", "--format", "{{json .}}").splitlines()]
            sample["dockerGlobalNetworks"] = len(docker("network", "ls", "-q").splitlines())
        self.result["samples"][stage] = sample
        self.persist()
        return sample

    def empty_project(self, stage):
        sample = self.sample(stage, inventory=True)
        require(not any(sample[k] for k in ("containers", "volumes", "networks", "processCount")),
                f"Unexpected project resources at {stage}")

    def check_container(self):
        info = self.inspect(self.service)
        require(info["Id"] == self.service_id and info["Image"] == self.image, "Candidate identity changed")
        host = info["HostConfig"]
        require(host["ReadonlyRootfs"] and info["Config"]["User"] == "1000:1000" and "ALL" in host["CapDrop"], "Unexpected runtime isolation")
        ports = host["PortBindings"]["43110/tcp"]
        require(len(ports) == 1 and ports[0]["HostIp"] == "127.0.0.1", "Service port is not loopback only")
        mounts = {m["Destination"]: (m["Type"], m["RW"]) for m in info["Mounts"]}
        for dest in ("/tmp", self.node_home):
            if dest in mounts:
                require(mounts.pop(dest) == ("tmpfs", True), f"Unexpected mount on {dest}")
        require(mounts == {"/workspace": ("volume", True), "/ownership": ("volume", False),
                           "/integration": ("bind", False)}, f"Unexpected mounts: {mounts}")
        bound = next(m for m in info["Mounts"] if m["Destination"] == "/integration")
        # Docker Desktop may present the host path through the VM host-mount prefix.
        source = bound["Source"].removeprefix("/host_mnt").removeprefix("/run/desktop/mnt/host")
        require(Path(source).resolve() == self.integration.resolve(), "Foreign integration source")
        self.result["candidateMounts"] = mounts
        self.result["configuredLimits"] = {key: host[key] for key in ("Memory", "NanoCpus", "PidsLimit", "ShmSize")}

    def start(self):
        self.compose("up", "--no-deps", "--pull", "never", "--no-build", "-d", "--wait", "universal")
        self.check_container()
        token = re.findall(rb"#token=([a-f0-9]{64})", docker("logs", self.service, raw=True))[-1].decode()
        require(b"<html" in request(self.origin + "/").lower(), "Universal UI did not open")
        listing = json.loads(request(self.origin + "/api/targets", token))["targets"]
        require([(row["id"], row["revision"]) for row in listing] == [(TARGET, 1)], "Unexpected registered targets")
        return token

    def run_list(self, token):
        value = json.loads(request(self.origin + RUNS, token))
        require(value["nextCursor"] is None, "Truncated run listing")
        return [row["runId"] for row in value["runs"]]

    def live(self, stage):
        sample = self.sample(stage)
        containers = sample["containers"]
        require(set(containers) == {"ownership", "fixture", "universal"} and all(c["running"] for c in containers.values()),
                "Expected exactly three live services")
        require(containers["ownership"]["image"] == self.image and containers["fixture"]["image"] == FIXTURE_IMAGE,
                "Unexpected support image")
        names = containers["universal"]["processNames"]
        # The Docker healthcheck can briefly add its own Node process.
        require(names and len(names) <= 2 and all(name in {"node", "MainThread"} for name in names), "Unexpected settled service process")
        if stage == "idle-1-ready":
            rows = docker("stats", "--no-stream", "--format", "{{json .}}", self.service, self.owner, self.fixture).splitlines()
            stats = [json.loads(row) for row in rows]
            require({row["Name"] for row in stats} == {self.service, self.owner, self.fixture} and
                    all(row["MemUsage"] and row["CPUPerc"] for row in stats), "Incomplete settled resource sample")
            sample["dockerStatsSample"] = stats
        sizes = {}
        for role, container, directory in [("workspace", self.service, "/workspace"), ("ownership", self.owner, "/ownership")]:
            sizes[role] = {"apparentBytes": int(docker("exec", container, "du", "-sb", directory).split()[0]),
                           "allocatedBytes": 1024 * int(docker("exec", container, "du", "-sk", directory).split()[0])}
        sample["volumeUsage"] = sizes
        self.persist()

    def stop(self, stage):
        self.compose("stop", "-t", "20", "universal")
        state = self.inspect(self.service)["State"]
        require(state["Status"] == "exited" and state["ExitCode"] == 0 and not state["OOMKilled"], "Service did not stop cleanly")
        fixture = self.inspect(self.fixture)
        require((fixture["Id"], fixture["State"]["StartedAt"]) == self.fixture_identity, "Notebook fixture restarted")
        sample = self.sample(stage)
        require(set(sample["containers"]) == {"ownership", "fixture", "universal"} and
                {name for name, c in sample["containers"].items() if c["running"]} == {"ownership", "fixture"},
                "Unexpected stopped service set")
        sample["serviceExit"] = {key: state[key] for key in ("StartedAt", "FinishedAt", "ExitCode", "OOMKilled")}
        self.persist()

    def bootstrap(self):
        self.compose("up", "--no-build", "--pull", "never", "-d", "--wait", "ownership", "fixture")
        fixture = self.inspect(self.fixture)
        require(fixture["Image"] == FIXTURE_IMAGE, "Unexpected notebook fixture image")
        self.fixture_identity = (fixture["Id"], fixture["State"]["StartedAt"])
        for inside, local in [("model-source", "model-source"), ("models/notebook-engine", "notebook-engine"),
                              ("examples/notebook/adapter.mjs", "adapter.mjs")]:
            docker("cp", self.fixture + ":/opt/daedlo/" + inside, str(self.integration / local))
        require(sha((self.integration / "notebook-engine").read_bytes()) == ENGINE_SHA, "Unexpected notebook model")
        shutil.copyfile(FIXTURE / "runner.mjs", self.integration / "runner.mjs")
        self.compose("run", "--rm", "--no-deps", "-T", "universal", "initialize-container")
        self.compose("run", "--rm", "--no-deps", "-T", "universal", "run-reviewed", "/integration/runner.mjs", "init")
        self.compose("up", "--no-start", "--no-deps", "--no-build", "--pull", "never", "universal")
        self.service_id = self.inspect(self.service)["Id"]
        self.node_home = node_account_home(self.service_id)
        self.check_container()
        self.result["serviceId"] = self.service_id

    def idle_cycles(self):
        baseline = manifest(self.service)
        require(not any(name.endswith((".jsonl", ".claim", "writer.lock", "/report.json")) for name in baseline),
                "Fresh workspace already contains a run")
        write_json(self.output / "workspace-baseline.json", baseline)
        self.result["baselineWorkspace"] = workspace_summary(baseline)
        for number in range(1, 7):
            token = self.start()
            require(self.run_list(token) == [], "A run appeared during an idle start")
            self.live(f"idle-{number}-ready")
            self.stop(f"idle-{number}-stopped")
            current = manifest(self.service)
            require(current == baseline, f"Workspace contents changed during idle cycle {number}")
            metrics = json.loads(request(self.fixture_url + "/__acceptance/metrics"))
            require(metrics == {"postRequests": 0, "writes": 0}, f"Notebook activity during idle cycle {number}")
            self.result["idleCycles"].append({"number": number, "runs": 0, "fixtureMetrics": metrics, "workspace": workspace_summary(current)})
            self.persist()
            print(f"Idle cycle {number}/6 passed", flush=True)

    def one_save(self):
        token = self.start()
        require(self.run_list(token) == [], "Unexpected run before explicit save")
        result = json.loads(docker("exec", self.service, "daedlo-universal", "run-reviewed", "/integration/runner.mjs", "save"))
        rid = str(uuid.UUID(result["runId"]))
        require(result == {"runId": rid, "targetId": TARGET, "execution": "completed", "effect": "saved"}, "Unexpected runner result")
        report_bytes = docker("exec", self.service, "cat", "/workspace/notebook/report.json", raw=True)
        (self.output / "report.json").write_bytes(report_bytes)
        report = json.loads(report_bytes)
        last = report["lastResult"]
        require(last["runId"] == report["runId"] == rid and last["execution"] == "completed" and
                last["effect"]["status"] == "saved" and last["outcome"]["kind"] == "success", "Canonical result mismatch")
        require(report["identity"]["engineSha256"] == ENGINE_SHA and
                report["identity"]["runtime"] == "@daedlo/universal-runtime@0.1.0-alpha.6", "Wrong recorder or model")
        request(self.origin + f"/api/targets/{TARGET}/index", token, {"revision": 1})
        require(self.run_list(token) == [rid], "Expected exactly the explicitly saved run")
        self.live("saved")
        self.stop("saved-stopped")
        saved = manifest(self.service)
        journals = [path for path in saved if path.endswith(".jsonl")]
        require(journals == [f"data/projects/{TARGET}/run-journals/{rid}.jsonl"], "Unexpected journal inventory")
        require(not any(path.endswith("writer.lock") for path in saved), "Writer lock survived cleanup")
        token = self.start()
        require(self.run_list(token) == [rid], "History changed during restart")
        history = json.loads(request(self.origin + RUNS + "/" + rid, token))
        require(history["runId"] == rid and history["status"] == "finished" and history["historyComplete"] and
                history["report"] == report, "Reopened authenticated history differs from canonical report")
        write_json(self.output / "history.json", history)
        require(docker("exec", self.service, "cat", "/workspace/notebook/report.json", raw=True) == report_bytes,
                "Report bytes changed on reopen")
        # Keep the fragment in the child environment, outside command arguments and evidence.
        browser_env = dict(os.environ, D1_PRIVATE_URL=self.origin + "/#token=" + token, D1_RUN_ID=rid,
                           D1_SCREENSHOT=str(self.output / "history-panel.png"))
        browser = subprocess.run([os.environ.get("NODE_BINARY", "node"), str(FIXTURE / "history-browser.mjs")],
                                 capture_output=True, timeout=100, env=browser_env)
        if browser.returncode:
            message = browser.stderr.decode(errors="replace").replace(token, "[redacted]")
            raise RuntimeError("Operator browser check failed: " + message[-1100:])
        self.result["operatorView"] = json.loads(browser.stdout)
        require(self.result["operatorView"]["runId"] == rid, "Browser opened the wrong run")
        self.live("reopened")
        self.stop("reopened-stopped")
        reopened = manifest(self.service)
        require(reopened == saved, "Workspace changed during history reopen")
        # Exactly one independent full fixture read, after the final clean stop.
        observed = json.loads(request(self.fixture_url + "/__acceptance/snapshot"))
        rows = observed["notes"]["alpha"]
        require(observed["format"] == "daedlo-notebook-conformance-snapshot/1" and
                observed["metrics"] == {"postRequests": 1, "writes": 1} and observed["notes"]["beta"] == [] and
                len(rows) == 1 and rows[0]["text"] == "Example note" and rows[0]["operationId"], "Unexpected independent readback")
        self.result["save"] = {"runId": rid, "reportSha256": sha(report_bytes), "journal": journals[0],
                               "verifiedAfterRestart": True, "workspaceAfterSave": workspace_summary(saved),
                               "workspaceAfterReopen": workspace_summary(reopened), "independentFixtureReads": 1, "readback": observed}
        self.persist()

    def check(self):
        for image in (self.image, FIXTURE_IMAGE):
            metadata = json.loads(docker("image", "inspect", image))[0]
            require(metadata["Id"] == image and metadata["Os"] == "linux" and metadata["Architecture"] == "arm64",
                    "Image must be the exact locally available Linux ARM64 image ID")
        self.empty_project("before")
        try:
            self.bootstrap()
            self.idle_cycles()
            self.one_save()
        finally:
            self.compose("down", "--volumes", "--timeout", "20")
            stopped = time.monotonic()
            self.empty_project("after-teardown")
        for seconds in (30, 120):
            time.sleep(max(0, stopped + seconds - time.monotonic()))
            self.empty_project(f"after-{seconds}s")
        self.result["status"] = "passed"
        self.persist()


def main():
    parser = argparse.ArgumentParser(description=__doc__, epilog="Set PLAYWRIGHT_MODULE to the installed host Playwright "
                                     "package. Set NODE_BINARY if Node is outside PATH.")
    parser.add_argument("--image", required=True, help="Full immutable Linux ARM64 candidate ID (sha256:...)")
    parser.add_argument("--output", type=Path, required=True, help="New or empty external evidence directory")
    parser.add_argument("--vm-disk", type=Path, default=VM_DISK, help="Docker VM sparse disk for allocated-byte samples")
    args = parser.parse_args()
    require(os.environ.get("PLAYWRIGHT_MODULE"), "PLAYWRIGHT_MODULE is required to verify the operator history view")
    require(re.fullmatch(r"sha256:[0-9a-f]{64}", args.image) and args.image != FIXTURE_IMAGE, "Expected a distinct immutable candidate image ID")
    output = args.output.resolve()
    repo = FIXTURE.parents[2]
    require(output != repo and repo not in output.parents, "Evidence must be outside the source checkout")
    require(args.vm_disk.is_file(), "Docker Desktop VM disk unavailable; pass --vm-disk with its path")
    output.mkdir(parents=True, exist_ok=True)
    require(not any(output.iterdir()), "Evidence directory must be empty")
    with tempfile.TemporaryDirectory(prefix="daedlo-image-integration-") as temporary:
        integration = Path(temporary).resolve() / "integration"
        integration.mkdir(mode=0o755)
        run = Acceptance(args.image, integration, output, args.vm_disk)
        try:
            run.check()
        except BaseException as error:
            run.result["status"] = "failed"
            run.result["error"] = str(error)
            run.persist()
            raise
    print(output / "measurements.json", flush=True)


if __name__ == "__main__":
    main()
