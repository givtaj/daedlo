import assert from "node:assert/strict";
import { access, readdir, readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const website = resolve(
  process.env.DAEDLO_WEBSITE_ROOT ??
    resolve(dirname(fileURLToPath(import.meta.url)), ".."),
);
// The repository's own Markdown is found from this file, not from
// DAEDLO_WEBSITE_ROOT: the pull-request check copies only the website folder.
const repository = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

// The get-started and updates pages are rendered from templates when a
// release is staged. Read the templates in both cases so this test behaves
// the same on a staged site and on the committed files alone.
const templates = {
  "install.html": "templates/install.html",
  "updates.html": "templates/updates.html",
};
// The dated archive (demo-2026-10-11.html) is checked too: its only
// fragment link is its own skip link, so it needs no exception.

async function pages() {
  const sources = new Map();
  for (const folder of ["public", "public/docs"]) {
    for (const name of await readdir(resolve(website, folder))) {
      if (!name.endsWith(".html")) continue;
      const page = folder === "public" ? name : `docs/${name}`;
      if (templates[page]) continue;
      sources.set(page, `${folder}/${name}`);
    }
  }
  for (const [page, source] of Object.entries(templates))
    sources.set(page, source);
  return sources;
}

async function pageIds(sources) {
  const ids = new Map();
  for (const [page, source] of sources) {
    const text = await readFile(resolve(website, source), "utf8");
    ids.set(
      page,
      new Set(
        [...text.matchAll(/\bid=["']([^"']+)["']/g)].map((match) => match[1]),
      ),
    );
  }
  return ids;
}

async function repositoryMarkdown() {
  const files = ["README.md", "SUPPORT.md"];
  for (const name of await readdir(resolve(repository, "docs")))
    if (name.endsWith(".md")) files.push(`docs/${name}`);
  for (const name of await readdir(resolve(repository, "skills"), {
    recursive: true,
  }))
    if (name.endsWith(".md"))
      files.push(`skills/${name.split("\\").join("/")}`);
  return files.sort();
}

function targetPage(path, from) {
  if (path === "") return from;
  if (path === "/") return "index.html";
  const page = path.replace(/^\//, "").replace(/\/$/, "");
  return page.endsWith(".html") ? page : `${page}.html`;
}

test("every same-site fragment link lands on an element with that id", async () => {
  const sources = await pages();
  const html = new Map();
  for (const [page, source] of sources)
    html.set(page, await readFile(resolve(website, source), "utf8"));
  const ids = new Map(
    [...html].map(([page, text]) => [
      page,
      new Set(
        [...text.matchAll(/\bid=["']([^"']+)["']/g)].map((match) => match[1]),
      ),
    ]),
  );
  const dangling = [];
  let checked = 0;
  for (const [page, text] of html) {
    for (const [, href] of text.matchAll(/\bhref=["']([^"']+)["']/g)) {
      const local = href.replace(/^https:\/\/daedlo\.com(?=\/)/, "");
      const match = local.match(/^((?:\/(?!\/)[^#?"']*)?)#(.+)$/);
      if (!match) continue;
      const [, path, fragment] = match;
      const target = targetPage(path, page);
      const id = decodeURIComponent(fragment);
      checked++;
      if (!ids.has(target))
        dangling.push(`${sources.get(page)}: ${href} (no page ${target})`);
      else if (!ids.get(target).has(id))
        dangling.push(`${sources.get(page)}: ${href} (no id "${id}")`);
    }
  }
  assert.ok(checked > 0, "Expected same-site fragment links to check.");
  assert.deepEqual(
    dangling,
    [],
    `Dangling fragment links:\n${dangling.join("\n")}`,
  );
});

test("every daedlo.com fragment link in the repository's Markdown lands on an element with that id", async (t) => {
  const present = await access(resolve(repository, "README.md")).then(
    () => true,
    () => false,
  );
  if (!present) {
    t.skip(
      `No README.md at ${repository}: this copy of the website has no repository Markdown to check.`,
    );
    return;
  }
  const ids = await pageIds(await pages());
  const dangling = [];
  let checked = 0;
  for (const file of await repositoryMarkdown()) {
    const text = await readFile(resolve(repository, file), "utf8");
    for (const [url, path, fragment] of text.matchAll(
      /https:\/\/daedlo\.com(\/[^\s#?)"'<>\]`]*)?#([A-Za-z0-9_~%-]+(?:\.[A-Za-z0-9_~%-]+)*)/g,
    )) {
      const target = targetPage(path ?? "/", "index.html");
      const id = decodeURIComponent(fragment);
      checked++;
      if (!ids.has(target))
        dangling.push(`${file}: ${url} (no page ${target})`);
      else if (!ids.get(target).has(id))
        dangling.push(`${file}: ${url} (no id "${id}")`);
    }
  }
  assert.ok(checked > 0, "Expected daedlo.com fragment links to check.");
  assert.deepEqual(
    dangling,
    [],
    `Dangling daedlo.com links in Markdown:\n${dangling.join("\n")}`,
  );
});

test("every mailto link that shows an address sends to that address", async (t) => {
  const mismatched = [];
  let checked = 0;
  for (const [page, source] of await pages()) {
    const html = await readFile(resolve(website, source), "utf8");
    for (const [, href, body] of html.matchAll(
      /<a\b[^>]*\bhref=["']mailto:([^"']*)["'][^>]*>([\s\S]*?)<\/a\s*>/g,
    )) {
      const visible = body
        .replace(
          /<(\w+)\b[^>]*\baria-hidden=["']true["'][^>]*>[\s\S]*?<\/\1\s*>/g,
          "",
        )
        .replace(/<[^>]*>/g, "")
        .replace(/\s+/g, " ")
        .trim();
      if (!visible.includes("@")) continue;
      checked++;
      const address = decodeURIComponent(href.split("?")[0]);
      if (address !== visible)
        mismatched.push(`${source}: mailto:${href} shows "${visible}"`);
    }
  }
  const support = await access(resolve(repository, "SUPPORT.md")).then(
    () => readFile(resolve(repository, "SUPPORT.md"), "utf8"),
    () => undefined,
  );
  if (support === undefined)
    t.diagnostic(
      `No SUPPORT.md at ${repository}; checked the site pages only.`,
    );
  else
    for (const [, text, href] of support.matchAll(
      /\[([^\]]*)\]\(mailto:([^)\s]*)\)/g,
    )) {
      if (!text.includes("@")) continue;
      checked++;
      const address = decodeURIComponent(href.split("?")[0]);
      if (address !== text.trim())
        mismatched.push(`SUPPORT.md: mailto:${href} shows "${text}"`);
    }
  assert.ok(checked > 0, "Expected mailto links that show an address.");
  assert.deepEqual(
    mismatched,
    [],
    `Mailto links whose address differs from their text:\n${mismatched.join("\n")}`,
  );
});
