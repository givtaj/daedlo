import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import test from "node:test";
import { createViewer } from "../src/viewer/server.mjs";

const origin = "https://notebook.example";
const other = "https://unrelated.example";
function fixture() {
  const page = new EventEmitter();
  const cdp = new EventEmitter();
  const calls = [];
  let url = origin + "/draft";
  const frame = { url: () => url };
  page.url = frame.url;
  page.mainFrame = () => frame;
  page.isClosed = () => false;
  page.screenshot = async () => {
    calls.push("screenshot");
    return Buffer.from("first-image");
  };
  cdp.send = async (method) => {
    calls.push(method);
  };
  cdp.detach = async () => calls.push("detach");
  const context = {
    async newCDPSession() {
      calls.push("capture");
      return cdp;
    },
  };
  const session = {
    async snapshot() {
      calls.push("observe");
      return { connected: true };
    },
    async command() {
      calls.push("command");
      return { ok: true };
    },
  };
  return {
    page,
    cdp,
    context,
    session,
    calls,
    captureOrigin: origin,
    navigate(nextUrl) {
      url = nextUrl;
      page.emit("framenavigated", frame);
    },
  };
}

for (const captureOrigin of [
  null,
  origin + "/path",
  "file://",
  origin + ":443",
  "https://user@notebook.example",
]) {
  test(`reject malformed capture origin before starting capture: ${captureOrigin}`, async (t) => {
    const f = fixture();
    await assert.rejects(async () => {
      const viewer = await createViewer({ ...f, captureOrigin });
      t.after(() => viewer.close());
    }, /capture origin/i);
    assert.deepEqual(f.calls, []);
  });
}

test("the approved tab must still match before capture or screenshot", async (t) => {
  const f = fixture();
  f.navigate(other);
  await assert.rejects(async () => {
    const viewer = await createViewer(f);
    t.after(() => viewer.close());
  }, /origin/i);
  assert.deepEqual(f.calls, []);
});

test("embedded URL credentials end origin-bound capture on both navigation channels", async (t) => {
  for (const channel of ["page", "cdp"]) {
    const f = fixture();
    const viewer = await createViewer(f);
    t.after(() => viewer.close());
    const url = "https://user@notebook.example/draft";
    if (channel === "page") f.navigate(url);
    else f.cdp.emit("Page.frameNavigated", { frame: { url } });
    const state = await (await fetch(viewer.url + "/status")).json();
    assert.equal(state.connected, false);
    assert.equal(f.calls.includes("observe"), false);
  }
});

test("navigating away while the initial screenshot is pending never starts a stream", async (t) => {
  const f = fixture();
  f.page.screenshot = async () => {
    f.navigate(other);
    f.navigate(origin);
    return Buffer.from("unrelated pixels");
  };
  await assert.rejects(async () => {
    const viewer = await createViewer(f);
    t.after(() => viewer.close());
  }, /origin|disconnected/i);
  assert.equal(f.calls.includes("Page.startScreencast"), false);
  assert.equal(f.calls.filter((call) => call === "detach").length, 1);
});

test("origin-bound capture survives same-site routes and subframes, then permanently disconnects from a departed tab", async (t) => {
  const f = fixture();
  const viewer = await createViewer(f);
  t.after(() => viewer.close());
  const status = async () => (await fetch(viewer.url + "/status")).json();
  f.navigate(origin + "/another-route");
  f.page.emit("framenavigated", { url: () => other });
  assert.equal((await status()).connected, true);
  const stream = await fetch(viewer.url + "/stream");
  const reader = stream.body.getReader();
  assert.match(
    Buffer.from((await reader.read()).value).toString(),
    /first-image/,
  );
  f.navigate(other);
  f.cdp.emit("Page.screencastFrame", {
    data: Buffer.from("unrelated pixels").toString("base64"),
    sessionId: 1,
  });
  f.navigate(origin);
  const after = await status();
  assert.equal(
    after.connected,
    false,
    "returning to the project must require a new attachment",
  );
  assert.equal(after.frames, 0, "late pixels were rejected");
  assert.equal(f.calls.filter((c) => c === "observe").length, 1);
  assert.equal((await reader.read()).done, true);
  assert.equal((await fetch(viewer.url + "/stream")).status, 409);
  assert.equal((await command(viewer)).status, 409);
  assert.equal(f.calls.includes("command"), false);
});

function command(viewer) {
  return fetch(viewer.url + "/command", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ id: "edit", revision: "r1" }),
  });
}

test("status and commands discard a project snapshot that crosses the origin boundary", async (t) => {
  for (const route of ["status", "command"]) {
    const f = fixture();
    f.session.snapshot = async () => {
      f.navigate(other);
      return { connected: true, label: "private-page-observation" };
    };
    const viewer = await createViewer(f);
    t.after(() => viewer.close());
    const response =
      route === "command"
        ? await command(viewer)
        : await fetch(viewer.url + "/status");
    const body = await response.json();
    if (route === "command") assert.equal(response.status, 409);
    else assert.equal(body.connected, false);
    assert.doesNotMatch(JSON.stringify(body), /private-page-observation/);
    assert.equal(f.calls.includes("command"), false);
  }
});

test("CDP navigation rejects late frames even before the Playwright page URL changes", async (t) => {
  const f = fixture();
  const viewer = await createViewer(f);
  t.after(() => viewer.close());
  f.cdp.emit("Page.frameNavigated", {
    frame: { parentId: "main", url: other },
  });
  assert.equal(
    (await (await fetch(viewer.url + "/status")).json()).connected,
    true,
  );
  f.cdp.emit("Page.frameNavigated", { frame: { url: other } });
  f.cdp.emit("Page.screencastFrame", { data: "QQ==", sessionId: 1 });
  assert.equal(f.page.url(), origin + "/draft");
  assert.equal((await fetch(viewer.url + "/stream")).status, 409);
  assert.equal((await (await fetch(viewer.url + "/status")).json()).frames, 0);
});

test("only the current attached viewer can request a disconnect, even after its tab leaves", async (t) => {
  const f = fixture();
  let requests = 0;
  const viewer = await createViewer({
    ...f,
    onDisconnect: () => {
      requests++;
    },
  });
  t.after(() => viewer.close());
  const state = await (await fetch(viewer.url + "/status")).json();
  assert.equal(state.canDisconnect, true);
  f.navigate(other);
  const post = (value, extra = {}) =>
    fetch(viewer.url + "/control", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "disconnect", value, ...extra }),
    });
  assert.equal((await post("stale-viewer")).ok, false);
  assert.equal(
    (await post(state.lifecycle.id, { unexpected: true })).ok,
    false,
  );
  assert.equal(requests, 0);
  assert.equal((await post(state.lifecycle.id)).status, 202);
  assert.equal(requests, 1);
  assert.equal(f.calls.includes("command"), false);
});
