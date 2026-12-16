import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import {
  CONTROL_FILES,
  createWebsiteManifest,
  parseRedirects,
} from "../scripts/manifest.mjs";
import { readPreviewResponse } from "../scripts/serve.mjs";

const website = resolve(
  process.env.DAEDLO_WEBSITE_ROOT ??
    resolve(dirname(fileURLToPath(import.meta.url)), ".."),
);
const publicRoot = join(website, "public");

// The tester invitation links to daedlo.com/get-started, but the page itself is
// install.html, which Cloudflare serves at /install.
test("the invitation address /get-started leads to the Get started page", async () => {
  // Cloudflare matches static redirect paths exactly, so both spellings need a
  // rule. It keeps the visitor's query string, and so does the preview.
  for (const path of ["/get-started", "/get-started/"]) {
    const response = await readPreviewResponse(path + "?from=invite", {
      publicRoot,
    });
    assert.equal(response.status, 302, path);
    assert.equal(response.headers.Location, "/install?from=invite", path);
  }
  assert.deepEqual(
    Object.fromEntries(
      parseRedirects(await readFile(join(publicRoot, "_redirects"), "utf8")),
    ),
    { "/get-started": "/install", "/get-started/": "/install" },
  );
});

test("the redirect rules are a deployment control file, not a public download", async () => {
  assert.ok(CONTROL_FILES.has("_redirects"));
  assert.equal(
    (await readPreviewResponse("/_redirects", { publicRoot })).status,
    404,
  );
  const manifest = await createWebsiteManifest({ websiteRoot: website });
  assert.ok(
    manifest.files.some((file) => file.path === "public/_redirects"),
    "The publisher freezes _redirects with the rest of the reviewed site.",
  );
});

// Cloudflare skips rules it cannot parse and lets a redirect win over a real
// page, so the manifest refuses anything but reviewed same-site page aliases.
test("only temporary static redirects to existing pages are accepted", async (t) => {
  assert.deepEqual(
    Object.fromEntries(
      parseRedirects(
        "# Old address\n\n/start /install 302\n/start/ /docs 302\n",
      ),
    ),
    { "/start": "/install", "/start/": "/docs" },
  );
  for (const rule of [
    "/start /install",
    "/start /install 301",
    "/start /install 200",
    "/start /install 302 extra",
    "/start /install 302 # comment",
    "/start/* /install 302",
    "/start/:page /install 302",
    "/Start /install 302",
    "start /install 302",
    "/start /install.html 302",
    "/start /install/ 302",
    "/start /index 302",
    "/start /404 302",
    "/start /missing 302",
    "/start /sitemap.xml 302",
    "/start /_headers 302",
    "/start https://example.com/install 302",
    "/start //example.com/install 302",
    "/install /docs 302",
    "/install/ /docs 302",
    "/index /docs 302",
    "/robots.txt /docs 302",
    "/_headers /docs 302",
    "/downloads /docs 302",
    "/updates /docs 302",
  ])
    assert.throws(() => parseRedirects(rule + "\n"), /redirect/i, rule);
  assert.throws(
    () => parseRedirects("/start /install 302\n/start /docs 302\n"),
    /duplicate redirect/i,
  );

  const root = await mkdtemp(join(tmpdir(), "daedlo-redirects-test-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await writeFile(join(root, "404.html"), "Not found\n");
  await writeFile(join(root, "_redirects"), "/start /install 200\n");
  assert.equal(
    (await readPreviewResponse("/start", { publicRoot: root })).status,
    404,
    "The preview serves nothing from a rule the manifest would refuse.",
  );
});
