import assert from "node:assert/strict";
import { cp, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import test from "node:test";
import { createUniversalServer } from "../packages/universal/src/server.mjs";

async function fixture(t, create = createUniversalServer) {
  const unexpected = () =>
    assert.fail("Areas must be independent of workspace operations");
  const server = await create({
    catalog: {
      listTargets: unexpected,
      listRuns: unexpected,
      getRun: unexpected,
      indexTarget: unexpected,
    },
    launch: unexpected,
  });
  t.after(() => server.close());
  const { origin, hash } = new URL(server.url);
  const headers = { Authorization: "Bearer " + hash.slice(7) };
  return {
    origin,
    get: (path, options) => fetch(origin + path, { headers, ...options }),
  };
}

test("Areas exposes only its named sources through the authenticated read-only API", async (t) => {
  const { origin, get } = await fixture(t);
  assert.equal((await fetch(origin + "/api/areas")).status, 401);
  const response = await get("/api/areas");
  assert.equal(response.status, 200);
  const { areas, tasks } = await response.json();
  assert.deepEqual(areas.map((a) => a.name).sort(), [
    "Adapter",
    "Delivery",
    "Interface",
    "Model",
    "Session",
    "Workspace",
  ]);
  const allSources = [
    ...areas.map((area) => area.source),
    ...tasks.flatMap((task) => task.sources),
  ];
  for (const source of new Map(
    allSources.map((source) => [source.path, source]),
  ).values()) {
    assert.equal(source.available, true, source.path);
    assert.equal((await fetch(origin + source.url)).status, 401);
    const body = await (await get(source.url)).json();
    assert.equal(body.path, source.path);
    assert.equal(
      body.content,
      await readFile(new URL("../" + source.path, import.meta.url), "utf8"),
    );
  }
  assert.equal((await get("/api/areas/source/unlisted")).status, 404);
  assert.equal((await get("/api/areas?path=extra")).status, 400);
  assert.equal((await get("/api/areas", { method: "POST" })).status, 404);
  assert.equal((await get("/?view=areas")).status, 200);
  assert.equal((await get("/?view=unknown")).status, 400);
  for (const task of tasks) {
    assert.ok(task.checks.length > 0 && task.brief.trim(), task.title);
    assert.doesNotMatch(task.brief, /#token=|\/Users\/|\/private\/tmp\//);
  }
});

test("installed Universal distinguishes available package code from checkout-only files", async (t) => {
  const temporary = await mkdtemp(join(tmpdir(), "universal-areas-package-"));
  t.after(() => rm(temporary, { recursive: true, force: true }));
  const src = join(temporary, "node_modules", "@daedlo", "universal", "src");
  await cp(new URL("../packages/universal/src/", import.meta.url), src, {
    recursive: true,
  });
  const installed = await import(pathToFileURL(join(src, "server.mjs")).href);
  const { get } = await fixture(t, installed.createUniversalServer);
  const response = await get("/api/areas");
  assert.equal(response.status, 200);
  const { areas, task } = await response.json();
  const { verificationReceipt, integrationReceipt } = areas.find(
    (area) => area.id === "interface",
  );
  assert.ok(
    integrationReceipt?.available,
    "The installed Areas package must include the integration verdict",
  );
  assert.notEqual(integrationReceipt.url, verificationReceipt.url);
  assert.deepEqual(
    areas.find((a) => a.id === "delivery").integrationReceipt,
    integrationReceipt,
  );
  const anonymousVerdict = await fetch(new URL(integrationReceipt.url, response.url));
  assert.equal(anonymousVerdict.status, 401);
  const integration = await get(integrationReceipt.url);
  assert.equal(integration.status, 200);
  const { content: verdict } = await integration.json();
  assert.match(verdict, /dddcecc37a7b5823c3d46b260b2b2fb73bd55679/);
  assert.match(verdict, /08df5ea82aff3b80b00f9c4b3da86a0bef307828/);
  assert.doesNotMatch(verdict, /#token=|\/Users\/|\/private\/tmp\//);
  assert.ok(
    verificationReceipt?.available,
    "The installed Areas package must include the recorder check result",
  );
  const anonymous = await fetch(new URL(verificationReceipt.url, response.url));
  assert.equal(anonymous.status, 401);
  const result = await get(verificationReceipt.url);
  assert.equal(result.status, 200);
  const { content } = await result.json();
  assert.match(content, /@daedlo\/universal-runtime/);
  assert.match(content, /SHA-256[^\n]*[a-f0-9]{64}/);
  assert.doesNotMatch(content, /#token=|\/Users\/|\/private\/tmp\//);
  const workspace = areas.find((a) => a.id === "workspace");
  assert.equal(workspace.source.available, true);
  assert.equal((await get(workspace.source.url)).status, 200);
  const model = areas.find((a) => a.id === "model");
  assert.equal(model.integrationReceipt, undefined);
  assert.equal(model.verificationReceipt, undefined);
  assert.equal(model.source.available, false);
  assert.equal(model.source.url, null);
  assert.ok(task.brief.includes("source checkout containing " + task.head));
});
