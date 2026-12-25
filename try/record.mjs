// The release record's part that comes from the test's own result files.
//   node record.mjs <kit folder> <output folder>
import assert from "node:assert/strict";
import fs from "node:fs";
import { join } from "node:path";

const [kit, out] = process.argv.slice(2);
const json = (...parts) => JSON.parse(fs.readFileSync(join(...parts), "utf8"));
const release = json(kit, "release.json");
const native = json(out, "native-acceptance", "results.json");
const starter = json(out, "starter-acceptance", "result.json");
const swagger = json(out, "swagger-acceptance", "summary.json");
const drills = fs.readdirSync(join(out, "drill")).filter((name) => name.startsWith("run-"));
assert.equal(drills.length, 1, "expected exactly one drill run");
const drill = json(out, "drill", drills[0], "result.json");
assert.equal(drill.candidate.kitSha256, release.archive.sha256, "the drill used another kit");
assert.equal(drill.transport, "ephemeral-signed-feed");
for (const [name, value] of Object.entries({ native, starter, swagger })) {
  assert.equal(value.status, "PASS", name);
  assert.equal(value.cleanup, "PASS", name);
  assert.equal(value.version, release.version, name);
  assert.equal(value.manifestSha256, release.bundle.manifestSha256, name);
}
assert.equal(drill.status, "PASS");
assert.ok(drill.checks.length > 0 && drill.checks.every((check) => check.status === "PASS"));
assert.ok(drill.cleanup.length > 0 && drill.cleanup.every((item) => item.status === "closed"));
assert.equal(drill[`alpha${process.env.NEXT}Upgrade`], true);
const gates = ["nativeStartup", "nativeObservation", "nativeAbandonment", "nativeModelMigration"];
for (const gate of gates) {
  assert.equal(native[gate].status, "PASS", gate);
  assert.equal(native[gate].tap.skipped + native[gate].tap.todo + native[gate].tap.fail, 0, gate);
}
for (const check of native.extendedChecks)
  assert.ok(check.pass === check.tests && check.tests === check.expected && check.skipped === 0, check.name);

console.log(
  "TRY RECORD " +
    JSON.stringify({
      exactInstalledPackage: {
        status: native.status,
        cleanup: native.cleanup,
        platform: native.platform,
        architecture: native.architecture,
        node: native.node,
        rust: native.rust,
        chromium: native.nativeStartup.browser.version,
        browserApiGroups: native.browserGroups.length,
        safetyGroups: native.extendedChecks.length,
        safetyAssertions: native.extendedChecks.reduce((sum, check) => sum + check.pass, 0),
        runtimeFiles: native.installedRuntime.files,
        toolsFiles: native.installedNativeTools.inventory.files,
        nativeGates: gates,
        nativeGatesNoSkips: true,
      },
      shippedReferences: {
        status: starter.status,
        cleanup: starter.cleanup,
        starterGroups: starter.browserChecks.length,
        evidenceGroups: starter.evidenceReference.checks.length,
        managedGroups: starter.managedReference.checks.length,
      },
      installedSwagger: {
        status: swagger.status,
        cleanup: swagger.cleanup,
        groups: swagger.checks.length,
        documentedSetupSha256: swagger.documentedSetupSha256,
      },
      managedUpgrade: {
        status: drill.status,
        baselineRuntime: drill.baselineRuntimeVersion,
        baselineTools: drill.baselineToolsVersion,
        candidate: release.version,
        transport: "Ephemeral signed local feed",
        checkpoints: drill.checks.length,
        ownedResourcesClosed: drill.cleanup.length,
      },
    }),
);
