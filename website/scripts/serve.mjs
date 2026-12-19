import { createServer } from "node:http";
import { basename, dirname, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  CONTROL_FILES,
  PUBLIC_FILES,
  parseRedirects,
  publicAssetPath,
} from "./manifest.mjs";
import {
  DEFAULT_WEBSITE_ROOT,
  VERSION_PATTERN,
  readRegularFile,
  requireDirectory,
  verifyReleaseDirectory,
} from "./stage-release.mjs";

import { readStagedUpdates, UPDATE_TRUST } from "./stage-updates.mjs";
const root = join(DEFAULT_WEBSITE_ROOT, "public");
const types = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
  ".jpg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml",
  ".zip": "application/zip",
  ".pem": "text/plain; charset=utf-8",
  ".json": "application/json; charset=utf-8",
};
async function readPreviewRedirect(publicRoot, pathname) {
  let text;
  try {
    text = (await readRegularFile(join(publicRoot, "_redirects"))).toString(
      "utf8",
    );
  } catch (error) {
    if (error.code === "ENOENT") return undefined;
    throw error;
  }
  return parseRedirects(text).get(pathname);
}
export async function readPreviewResponse(
  requestUrl,
  { publicRoot = root, updateTrust = UPDATE_TRUST } = {},
) {
  try {
    await requireDirectory(publicRoot);
    const url = new URL(requestUrl, "http://127.0.0.1");
    const pathname = decodeURIComponent(url.pathname);
    // Like Cloudflare, follow an exact redirect rule before looking for a file
    // and keep the visitor's query string.
    const redirect = await readPreviewRedirect(publicRoot, url.pathname);
    if (redirect)
      return {
        status: 302,
        headers: {
          Location: redirect + url.search,
          "Cache-Control": "no-store",
        },
        body: Buffer.alloc(0),
      };
    const relative = publicAssetPath(pathname);
    let body;
    if (PUBLIC_FILES.has(relative) && !CONTROL_FILES.has(relative)) {
      const path = join(publicRoot, relative);
      if (relative.includes("/")) await requireDirectory(dirname(path));
      body = await readRegularFile(path);
    } else if (relative.startsWith("updates/")) {
      const updates = await readStagedUpdates({ publicRoot, updateTrust });
      const file = updates.files.find((f) => "updates/" + f.file === relative);
      if (!file) throw Error("Unknown public update path");
      body = file.content;
    } else {
      const parts = relative.split("/");
      if (
        parts.length !== 3 ||
        parts[0] !== "downloads" ||
        !VERSION_PATTERN.test(parts[1])
      )
        throw new Error("Unknown public path");
      await requireDirectory(join(publicRoot, "downloads"));
      const release = await verifyReleaseDirectory({
        releaseDirectory: join(publicRoot, "downloads", parts[1]),
        expectedVersion: parts[1],
      });
      const file = release.files.find(
        (candidate) => candidate.file === parts[2],
      );
      if (!file) throw new Error("Unknown download path");
      body = file.content;
    }
    const headers = {
      "Content-Type":
        basename(relative) === "SHA256SUMS"
          ? "text/plain; charset=utf-8"
          : types[extname(relative)] || "application/octet-stream",
      "Cache-Control":
        relative === "updates/preview.json"
          ? "no-cache, max-age=0, must-revalidate"
          : /^(downloads\/|updates\/keys\/)/.test(relative)
            ? "public, max-age=31536000, immutable"
            : "no-store",
      "X-Content-Type-Options": "nosniff",
    };
    if (extname(relative) === ".zip")
      headers["Content-Disposition"] =
        `attachment; filename="${basename(relative)}"`;
    return { status: 200, headers, body };
  } catch {
    return {
      status: 404,
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
      },
      body: await readRegularFile(join(publicRoot, "404.html")).catch(() =>
        Buffer.from("Not found"),
      ),
    };
  }
}
export function createPreviewServer(options = {}) {
  return createServer(async (request, response) => {
    const result = await readPreviewResponse(request.url, options);
    response.writeHead(result.status, result.headers);
    response.end(result.body);
  });
}
if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const server = createPreviewServer();
  server.listen(Number(process.env.DAEDLO_PREVIEW_PORT || 0), "127.0.0.1", () =>
    console.log(
      `Daedlo website preview: http://127.0.0.1:${server.address().port}`,
    ),
  );
}
