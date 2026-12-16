// Site-wide head and footer (website v2, package C): every current page names
// the same link preview image and carries the same grouped footer, and no page
// is left without a link once the footer is shorter.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { PUBLIC_FILES } from "../scripts/manifest.mjs";

const website = resolve(
  process.env.DAEDLO_WEBSITE_ROOT ??
    resolve(dirname(fileURLToPath(import.meta.url)), ".."),
);
const repository = "https://github.com/givtaj/daedlo";
const image = "https://daedlo.com/social-card.jpg";
const archivedPage = "demo-2026-10-11.html";

const read = (path) => readFile(resolve(website, path));
// The get-started and updates pages are rendered from templates when a release
// is staged. On the committed files alone, read the template instead.
const templates = {
  "install.html": "templates/install.html",
  "updates.html": "templates/updates.html",
};
const readPage = (name) =>
  read("public/" + name)
    .catch((error) => {
      if (error.code !== "ENOENT" || !templates[name]) throw error;
      return read(templates[name]);
    })
    .then((bytes) => bytes.toString("utf8"));
const currentPages = [...PUBLIC_FILES].filter(
  (name) => name.endsWith(".html") && name !== archivedPage,
);
const text = (html) =>
  html
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
const links = (html) =>
  [
    ...html.matchAll(
      /<a\b[^>]*\bhref=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a\s*>/gi,
    ),
  ].map((match) => ({ href: match[1], label: text(match[2]) }));
function meta(head, attribute, name) {
  const tags = [...head.matchAll(/<meta\b([^>]*)\/?>/gi)].map(
    (match) => match[1],
  );
  const found = tags.filter((tag) =>
    new RegExp(`\\b${attribute}="${name}"`).test(tag),
  );
  assert.ok(found.length <= 1, `More than one ${name} tag`);
  return found[0]?.match(/\bcontent="([^"]*)"/)?.[1];
}

test("every current page names the same 1200 by 630 link preview", async () => {
  for (const name of currentPages) {
    const html = await readPage(name);
    const head = html.match(/<head>([\s\S]*?)<\/head>/i)?.[1] ?? "";
    const title = head.match(/<title>([^<]*)<\/title>/)?.[1];
    const description = meta(head, "name", "description");
    assert.ok(title, name + " needs a title");
    assert.ok(description, name + " needs a meta description");
    assert.equal(
      meta(head, "property", "og:title"),
      title,
      name + " needs a social title that matches its title",
    );
    assert.ok(
      meta(head, "property", "og:description"),
      name + " needs a social description",
    );
    assert.equal(meta(head, "property", "og:type"), "website", name);
    assert.equal(meta(head, "property", "og:site_name"), "Daedlo", name);
    assert.equal(meta(head, "property", "og:image"), image, name);
    assert.equal(meta(head, "property", "og:image:width"), "1200", name);
    assert.equal(meta(head, "property", "og:image:height"), "630", name);
    assert.match(
      meta(head, "property", "og:image:alt") ?? "",
      /^Did it save\? /,
      name + " needs alternative text for the preview",
    );
    assert.equal(
      meta(head, "name", "twitter:card"),
      "summary_large_image",
      name + " must ask for the large preview",
    );
    const canonical = head.match(/<link rel="canonical" href="([^"]*)"/)?.[1];
    if (canonical)
      assert.equal(
        meta(head, "property", "og:url"),
        canonical,
        name + " must share its canonical address",
      );
  }
});

test("the link preview is a curated 1200 by 630 JPEG small enough for chat apps", async () => {
  const exceptions = (await read("public/.assetsignore"))
    .toString("utf8")
    .split(/\r?\n/);
  assert.ok(PUBLIC_FILES.has("social-card.jpg"));
  assert.ok(exceptions.includes("!/social-card.jpg"));
  const bytes = await read("public/social-card.jpg");
  assert.deepEqual([...bytes.subarray(0, 3)], [0xff, 0xd8, 0xff], "JPEG");
  // Read the frame size from the first start-of-frame marker.
  let size;
  for (let at = 2; at + 9 < bytes.length && !size; ) {
    assert.equal(bytes[at], 0xff, "JPEG marker");
    const marker = bytes[at + 1];
    const length = bytes.readUInt16BE(at + 2);
    if (
      marker >= 0xc0 &&
      marker <= 0xcf &&
      ![0xc4, 0xc8, 0xcc].includes(marker)
    )
      size = {
        height: bytes.readUInt16BE(at + 5),
        width: bytes.readUInt16BE(at + 7),
      };
    at += 2 + length;
  }
  assert.deepEqual(size, { width: 1200, height: 630 });
  assert.ok(
    bytes.length < 300_000,
    `Keep the preview under 300 KB for chat apps; it is ${bytes.length} bytes`,
  );
});

test("every current page carries the grouped footer", async () => {
  const groups = [
    ["Product", ["/install.html", "/demo.html", "/docs", "/updates.html"]],
    [
      "Project",
      [
        repository,
        `${repository}/blob/main/ROADMAP.md`,
        `${repository}/releases`,
        `${repository}/blob/main/CONTRIBUTING.md`,
        `${repository}/blob/main/docs/licensing.md`,
      ],
    ],
    ["Contact", [`${repository}/blob/main/SUPPORT.md`, "/privacy.html"]],
  ];
  for (const name of currentPages) {
    const html = await readPage(name);
    const footer =
      html.match(/<footer\b[^>]*>([\s\S]*?)<\/footer>/i)?.[1] ?? "";
    const found = [
      ...footer.matchAll(
        /<p class="footer-group" id="([^"]+)">([^<]*)<\/p>\s*<ul aria-labelledby="([^"]+)">([\s\S]*?)<\/ul>/g,
      ),
    ].map(([, id, label, labelledBy, list]) => {
      assert.equal(labelledBy, id, name + " list must be named by its group");
      return [label, links(list).map(({ href }) => href)];
    });
    assert.deepEqual(found, groups, name + " footer groups");
    if (name === "index.html" || name === "demo.html") {
      const byline = links(footer).filter(({ href }) =>
        href.startsWith("https://givtaj.github.io/"),
      );
      assert.deepEqual(
        byline,
        [
          { href: "https://givtaj.github.io/", label: "Aidin Givtaj" },
          {
            href: "https://givtaj.github.io/projects/daedlo/",
            label: "Case study",
          },
        ],
        name + " author and case study",
      );
    }
  }
});

test("every current page stays linked from another page", async () => {
  const html = new Map();
  for (const name of currentPages) html.set(name, await readPage(name));
  const target = (href) => {
    const path = href
      .replace(/^https:\/\/daedlo\.com(?=\/)/, "")
      .replace(/[#?].*$/, "");
    if (!path.startsWith("/") || path.startsWith("//")) return undefined;
    if (path === "/") return "index.html";
    const page = path.slice(1);
    return page.endsWith(".html") ? page : page + ".html";
  };
  for (const name of currentPages) {
    if (name === "index.html" || name === "404.html") continue;
    const from = [...html]
      .filter(([other]) => other !== name)
      .filter(([, page]) =>
        links(page).some(({ href }) => target(href) === name),
      )
      .map(([other]) => other);
    assert.ok(from.length > 0, name + " needs a link from another page");
  }
});
