import { readdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  DEFAULT_WEBSITE_ROOT,
  VERSION_PATTERN,
  parseOptions,
  readRegularFile,
  requireDirectory,
  requireZipAllowlist,
  sha256,
  verifyReleaseDirectory,
} from "./stage-release.mjs";

import { readStagedUpdates, UPDATE_TRUST } from "./stage-updates.mjs";

export const PUBLIC_FILES = new Set([
  "index.html",
  "homepage.css",
  "site.css",
  "recordings.css",
  "guidebook.css",
  "save-press.webp",
  "press-base.webp",
  "press-key.webp",
  "press-paper.webp",
  "press-lost.webp",
  "save-press.js",
  "social-card.jpg",
  "viewer-alpha11-workspace.webp",
  "viewer-alpha11-connections.webp",
  "viewer-alpha11-result.png",
  "universal-notebook-history.png",
  "instrument-serif-italic.woff2",
  "instrument-serif-license.txt",
  "workflow.html",
  "guide.html",
  "docs.html",
  "docs.css",
  "docs-copy.js",
  "copy.js",
  "sample-rejected.png",
  "docs/universal.html",
  "compose.html",
  "privacy.html",
  "install.html",
  "updates.html",
  "demo.html",
  "checkin.html",
  "checkin.css",
  "checkin.js",
  "checkin-evidence.json",
  "checkin-draft.png",
  "checkin-saved.png",
  "checkin-uncertain.png",
  "checkin-today.png",
  "demo-2026-10-11.html",
  "demo.css",
  "teaching.html",
  "teaching.css",
  "demo-evidence.json",
  "demo-roots-evidence.json",
  "demo-roots-save.png",
  "demo-roots-result.png",
  "demo-verified-save.png",
  "demo-verified-save-crop.png",
  "demo-restored-fields.png",
  "demo-restored-fields-crop.png",
  "404.html",
  "styles.css",
  "workflow.js",
  "onboarding.js",
  "mark.svg",
  "robots.txt",
  "sitemap.xml",
  "_headers",
  "_redirects",
  ".assetsignore",
]);
export const CONTROL_FILES = new Set([
  "_headers",
  "_redirects",
  ".assetsignore",
]);
const PUBLIC_DIRECTORIES = new Set(["docs", "downloads", "updates"]);

export function publicAssetPath(pathname) {
  const name = pathname.slice(1) || "index.html";
  return PUBLIC_FILES.has(name + ".html") ? name + ".html" : name;
}

/** Parse public/_redirects, which sends old or shared addresses to a page.
 * Cloudflare reads it at deployment, ignores lines it cannot parse and follows
 * a redirect even where a page exists. So only exact, temporary (302) aliases
 * from an unused one-segment path to an existing page are accepted. */
export function parseRedirects(text) {
  const rules = new Map();
  for (const line of text.split("\n")) {
    const rule = line.trim();
    if (!rule || rule.startsWith("#")) continue;
    const [from, to, status, ...rest] = rule.split(/\s+/);
    const source = /^\/([a-z0-9-]+)\/?$/.exec(from)?.[1];
    const page = /^\/([a-z0-9-]+)$/.exec(to ?? "")?.[1];
    if (rest.length || status !== "302")
      throw new Error(`Only temporary (302) redirects are supported: ${rule}`);
    if (
      !source ||
      PUBLIC_FILES.has(publicAssetPath("/" + source)) ||
      PUBLIC_DIRECTORIES.has(source)
    )
      throw new Error(`Redirect source must be an unused page path: ${rule}`);
    if (
      !page ||
      ["index", "404"].includes(page) ||
      !PUBLIC_FILES.has(page + ".html")
    )
      throw new Error(`Redirect destination must be a public page: ${rule}`);
    if (rules.has(from)) throw new Error(`Duplicate redirect source: ${rule}`);
    rules.set(from, to);
  }
  return rules;
}

async function staticAsset(publicRoot, name) {
  if (!PUBLIC_FILES.has(name))
    throw new Error(`Unexpected public entry outside asset allowlist: ${name}`);
  const bytes = await readRegularFile(join(publicRoot, name));
  if (name.endsWith(".html") && /{{|}}/.test(bytes.toString("utf8")))
    throw new Error(`Unresolved template placeholder in public page: ${name}`);
  return { path: `public/${name}`, bytes: bytes.length, sha256: sha256(bytes) };
}

export async function createWebsiteManifest({
  websiteRoot = DEFAULT_WEBSITE_ROOT,
  updateTrust = UPDATE_TRUST,
} = {}) {
  const root = resolve(websiteRoot);
  const publicRoot = join(root, "public");
  await requireDirectory(root);
  await requireDirectory(publicRoot);
  const configuration = await readRegularFile(join(root, "wrangler.jsonc"));
  const files = [
    {
      path: "wrangler.jsonc",
      bytes: configuration.length,
      sha256: sha256(configuration),
    },
  ];
  const ignore = (
    await readRegularFile(join(publicRoot, ".assetsignore"))
  ).toString("utf8");
  for (const name of (await readdir(publicRoot)).sort()) {
    if (name === "updates") {
      const updates = await readStagedUpdates({ publicRoot, updateTrust });
      for (const f of updates.files)
        files.push({
          path: `public/updates/${f.file}`,
          bytes: f.bytes,
          sha256: f.sha256,
        });
      continue;
    }
    if (name === "downloads") {
      const downloads = join(publicRoot, name);
      await requireDirectory(downloads);
      for (const version of (await readdir(downloads)).sort()) {
        if (!VERSION_PATTERN.test(version))
          throw new Error(
            `Unexpected public entry outside download allowlist: downloads/${version}`,
          );
        const release = await verifyReleaseDirectory({
          releaseDirectory: join(downloads, version),
          expectedVersion: version,
        });
        requireZipAllowlist(ignore, version);
        for (const file of release.files)
          files.push({
            path: `public/downloads/${version}/${file.file}`,
            bytes: file.bytes,
            sha256: file.sha256,
          });
      }
      continue;
    }
    if (name === "_redirects")
      parseRedirects(
        (await readRegularFile(join(publicRoot, name))).toString("utf8"),
      );
    if (name === "docs") {
      const directory = join(publicRoot, name);
      await requireDirectory(directory);
      for (const child of await readdir(directory)) {
        files.push(await staticAsset(publicRoot, name + "/" + child));
      }
    } else {
      files.push(await staticAsset(publicRoot, name));
    }
  }
  return {
    format: "daedlo-website-manifest/1",
    files: files.sort((left, right) => left.path.localeCompare(right.path)),
  };
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  try {
    const args = parseOptions(process.argv.slice(2), ["--website-root"]);
    console.log(
      JSON.stringify(
        await createWebsiteManifest({ websiteRoot: args["--website-root"] }),
        null,
        2,
      ),
    );
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
