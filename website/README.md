# Daedlo public website

Static product introduction, Roots origin story, runnable sample save, one-prompt
assisted onboarding, integration guide, privacy/contact page and recorded
real-application demo. The sample save is the front door: it needs no coding
agent and runs on macOS or Linux. The assisted alpha path is macOS arm64 with a
coding agent (Codex, Claude Code, Gemini CLI or a similar one) and one existing
application flow. The dated verification in the current release metadata records its exact
source, package checks, customer acceptance status and limitations. Published
fixture checks do not establish acceptance of a customer's application.

The planned teaching-mode page describes a proposed Roots Journal lesson.
Teaching mode is not implemented or included in the current release.

Only `public/` is deployable. Scripts, tests, this README and hosting configuration
stay outside the asset root. Current pages share their typography, colors,
navigation and footer styles through `public/site.css`. The footer groups its
links into Product, Project and Contact, the same on every current page. Every
current page names `/social-card.jpg`, a 1200 by 630 link preview, in its Open
Graph tags. `scripts/render-social-card.mjs` renders it from
`scripts/social-card.html`; run it on a Mac so the headline is set in Helvetica
Neue, like the site. The homepage serves the
save press and its illustration locally. The shared Instrument Serif Italic font is also
served locally, with its license at
`/instrument-serif-license.txt`. There is no framework, analytics,
account, data submission or live browser connection. The recorded runs page
shows the released alpha.11 viewer inspecting a synthetic Swagger UI API. On 18 November 2026 the three-step flow sent one GET and verified the HTTP
200 response. The connections detail shows the same viewer after the controlled
browser closed. Checking the connection preserved the result and left the
request count at one. The curated Roots screenshot
and evidence summary show a 9 November 2026 alpha.9 candidate run, with unchanged
component provenance to the published alpha.9 source. The two earlier screenshots
and evidence summary preserve the Architecture Studio recording from 11 October
2026 and the public `0.1.2-rc.1` kit. Its original HTML bytes remain at
`public/demo-2026-10-11.html`; the current demo page presents both recordings with
their own identities. The separate sketches on `/workflow.html` are labelled
as illustrations. Private traces and customer source must never enter this tree.

## Roots check-in replay

The homepage and recorded runs index link to `/checkin.html`. The replay
presents a normal result and an injected missing-note comparison after a
lost reply. The controls only change the page in memory. The separate link to
the hosted Roots demo leaves the replay. The evidence section includes three
panels from the real browser and the [sanitized results](public/checkin-evidence.json).
The [recording instructions](../integrations/roots/checkin/README.md) describe
the source runtime, local Worker, synthetic fixture and publishing boundary.
The earlier Journal recording keeps its existing URL and evidence.

## Interactive save press

The homepage simulates editing Lake to River in memory in the current tab.
Pressing Save repeats the selected case. Each choice starts a new example.
In both cases the simulated app acknowledges the click. Its stored value
determines what comes back on reload. No application, driver, browser storage
or network API participates. The receipt is illustrative. The recorded Roots
run below it and the local sample’s preflight refusal are separate evidence.

The press uses four transparent WebP layers, including a different printed
mark for the lost change. The CSS animation requires no WebGL. Reduced motion
shows the result immediately. Without JavaScript the illustration, explanation,
recorded evidence and local commands are available. To regenerate the original
geometry and lighting with Blender 5.2 from the repository root, run
`blender -b --factory-startup --python website/scripts/render-press.py`.
Then regenerate the social card on macOS with
`node website/scripts/render-social-card.mjs`.

The public launch browser check runs both cases using keyboard and emulated
touch and applies the deployed content security policy to the simulation.
The preview binds to loopback. Keep the staged releases and signed feed out of Git.

## Technical docs

The masthead opens `/docs` on desktop and mobile. The recorded Roots run links
to its worked example there. Readers can continue to browser, Swagger UI or
Compose setup and troubleshoot a missing report or uncertain save on the site.
The browser-app setup links to the first-run prompt on the get-started page.
Managed setup has its own prompt on the updates page.

## Sample first, then one first-run prompt

The homepage hero leads to the sample's three commands on the homepage itself,
with a Copy button (`public/copy.js`), the two reports the sample prints and an
invitation to testers. `/docs` leads with the sample save at
`/docs#sample-save`. The masthead's **Get started** button opens `/install`,
which starts with the same three sample steps and commands, the viewer capture
and the tester invitation; the agent route follows.

The homepage's evidence receipt, numbered steps, command block and tester
invitation are shared styles at the end of `public/site.css`; Get started reuses
the steps, command block and invitation. `copy.js` adds a Copy button to any
`pre[data-copy]`; without JavaScript the commands stay visible.

The first-run prompt on `/install` covers install, one existing flow and one
negative case through the plain `daedlo` CLI. It has at most 630 words, carries
one archive digest and tells the agent to skip native setup, managed
registration, the update feed and Ninja-Update. Managed registration, feed
pinning and upgrade/rollback rehearsal have their own later prompt at
`/updates.html#setup-title`. Upgrade and recovery procedures and the licence
history live on the updates page. Get started keeps only a collapsed section of
release checks and alpha history. The website tests check these on a staged
site; `tests/release-website-content.test.mjs` runs the ones that need no staged
release in the full pull-request CI job, which runs for every change outside
`docs/plan.md` and `docs/verification.md`. That test keeps the names of the
website tests it expects to pass in `tests/fixtures/website-content-tests.txt`.
After adding, renaming or removing a website test, regenerate the list from a
green run:

```sh
DAEDLO_UPDATE_WEBSITE_TEST_LIST=1 node --test tests/release-website-content.test.mjs
```

Swagger UI requests use the shipped standalone integration and explicit operation
policy. Native managed Swagger onboarding and updates are unsupported; managed
application integrations keep their registration and signed-update workflow.
Alpha.14 adds the open Chrome tab connection and `ready()` for single-page apps.
For `createAdapter` projects, its reports keep a short excerpt of the page's
visible text and a screenshot with form fields masked when a step does not pass;
`pageEvidence: false` in the project turns that off. A project with its own
`createSession`, such as the Swagger integration, and a managed launcher keep
neither unless they pass `pageEvidence: true` to `createDriverSession`. The
`--report` file keeps up to 1,000 completed runs. Use separate alpha.14 tools
with the retained configuration, store, trust and previous installations.

Alpha.13 added optional native fresh-fixture preflight. The project selector
prepares separate acceptance, health and live inputs for one generation.

Alpha.12 added shared status reads, timing diagnostics, an independent recovery
example and setup diagnostics. Use separate alpha.12 tools with the retained
configuration, store, trust and previous installations.

Alpha.11 added reviewed abandonment and full-descriptor model migration. Existing
alpha.9 tools with an alpha.10 runtime require a separate verified alpha.11 tools
bootstrap: a runtime update keeps the old tools. Stop the authenticated old owner
using its original tools and configuration before starting the new tools against
the same configuration, registration, store, publisher trust and signed checkpoint.
Retain previous tools, installations, browser cache and reports. New tools cannot
retrofit an older running child or bypass unknown draft/effect safety. The release's
packaged native, abandonment and migration guides supply the complete procedures.
Separate viewer, browser, application observation and image status remains
available. The alpha.9 to alpha.10 and alpha.7 to alpha.9 paths remain explicitly
historical; the latter requires its own dependency migration.
The first-run prompt is rendered from `templates/install.html` using the verified
release URL and ZIP digest; the manual section keeps the tools and bundle
digests. It has no kit-path placeholder. The managed-update prompt is rendered
from `templates/updates.html` with the feed URL and key ID. Manual installation
and historical release evidence remain in collapsed references.

`public/onboarding.js` copies exactly the selectable prompt's `textContent.trim()`
for either prompt.
On `/install` the first-run prompt sits in a closed disclosure under a
five-line summary of what it asks the agent to do; the copy button works while
it is closed. Clipboard denial opens the disclosure, selects the full prompt and
reports a manual-copy fallback. Without JavaScript the disclosure still opens,
the guidance stays visible and the button is hidden.
No project information is collected or sent by this page. Site acceptance does
not establish that the prompt has onboarded an external customer application.

## Local Docker Compose guide

`/compose` documents source-built local runtime and model SDK images plus a
service added to an existing application stack. It uses generic service names,
pins its source revision and requires the application's existing model and
adapter. It does not publish or require a prebuilt Daedlo registry image.
The technical docs, integration guide and installation page link to this route;
the downloadable macOS kit and managed-update journey remain separate.

## Reproduce the release website

Git contains the approved source, including local text, styles, scripts, the mark,
curated historical screenshots, historical public-file hashes and exact asset
allowlists. It excludes downloaded release directories, generated `install.html`,
local metadata files and build outputs. The signed feed, public-key copy and
rendered update page are generated release inputs and are also ignored. Do not commit the downloadable archives.

After the releases have been published, retrieve all three files from each
immutable versioned download directory. These commands write only to the ignored
local artifact cache. For an unpublished preflight, use the release owner's
verified local three-file directories instead of downloading them.

```sh
for daedlo_website_version in 0.1.2-rc.1 0.1.4-alpha.2 0.1.4-alpha.3 0.1.4-alpha.4 0.1.4-alpha.5 0.1.4-alpha.6 0.1.4-alpha.7 0.1.4-alpha.9 0.1.4-alpha.10 0.1.4-alpha.11 0.1.4-alpha.12 0.1.4-alpha.13 0.1.4-alpha.14; do
  mkdir -p "artifacts/website-inputs/$daedlo_website_version"
  for daedlo_website_file in "daedlo-$daedlo_website_version.zip" SHA256SUMS release.json; do
    curl --fail --show-error --location \
      "https://daedlo.com/downloads/$daedlo_website_version/$daedlo_website_file" \
      --output "artifacts/website-inputs/$daedlo_website_version/$daedlo_website_file"
  done
done

node website/scripts/stage-release.mjs --website-root website \
  --release-dir artifacts/website-inputs/0.1.2-rc.1 \
  --expected-version 0.1.2-rc.1
node website/scripts/stage-release.mjs --website-root website \
  --release-dir artifacts/website-inputs/0.1.4-alpha.2 \
  --expected-version 0.1.4-alpha.2
node website/scripts/stage-release.mjs --website-root website \
  --release-dir artifacts/website-inputs/0.1.4-alpha.3 \
  --expected-version 0.1.4-alpha.3
node website/scripts/stage-release.mjs --website-root website \
  --release-dir artifacts/website-inputs/0.1.4-alpha.4 \
  --expected-version 0.1.4-alpha.4
node website/scripts/stage-release.mjs --website-root website \
  --release-dir artifacts/website-inputs/0.1.4-alpha.5 \
  --expected-version 0.1.4-alpha.5
node website/scripts/stage-release.mjs --website-root website \
  --release-dir artifacts/website-inputs/0.1.4-alpha.6 \
  --expected-version 0.1.4-alpha.6
node website/scripts/stage-release.mjs --website-root website \
  --release-dir artifacts/website-inputs/0.1.4-alpha.7 \
  --expected-version 0.1.4-alpha.7
node website/scripts/stage-release.mjs --website-root website \
  --release-dir artifacts/website-inputs/0.1.4-alpha.9 \
  --expected-version 0.1.4-alpha.9
node website/scripts/stage-release.mjs --website-root website \
  --release-dir artifacts/website-inputs/0.1.4-alpha.10 \
  --expected-version 0.1.4-alpha.10
node website/scripts/stage-release.mjs --website-root website \
  --release-dir artifacts/website-inputs/0.1.4-alpha.11 \
  --expected-version 0.1.4-alpha.11
node website/scripts/stage-release.mjs --website-root website \
  --release-dir artifacts/website-inputs/0.1.4-alpha.12 \
  --expected-version 0.1.4-alpha.12
node website/scripts/stage-release.mjs --website-root website \
  --release-dir artifacts/website-inputs/0.1.4-alpha.13 \
  --expected-version 0.1.4-alpha.13
node website/scripts/stage-release.mjs --website-root website \
  --release-dir artifacts/website-inputs/0.1.4-alpha.14 \
  --expected-version 0.1.4-alpha.14

# Before publication, use the release owner's signed catalog instead.
curl --fail --show-error --proto '=https' \
  https://daedlo.com/updates/preview.json \
  --output artifacts/website-inputs/preview.json
node website/scripts/stage-updates.mjs --website-root website \
  --catalog artifacts/website-inputs/preview.json \
  --public-key docs/update-trust/daedlo-release-2026-10.pem \
  --expected-version 0.1.4-alpha.14
```

Stage rc.1 and alpha.2–alpha.7 first, then alpha.9, alpha.10, alpha.11, alpha.12, alpha.13 and alpha.14, followed
by the signed preview feed. Alpha.8 remains held and is not part of the public
inventory. Preserve all 36 previous download files and the eleven signed
alpha.2–alpha.7 and alpha.9–alpha.13 entries. The final
release step renders the current installation page. Feed staging renders
`updates.html` with the exact public key pin and catalog expiry. Validate and
review only after all releases and the feed are staged. The current ZIP identity comes from the release
owner’s frozen metadata; do not rebuild or modify historical releases.
The stager checks the exact three-file inventory, archive size and digest, version
and ZIP allowlist. It refuses to replace a staged immutable version with changed
bytes. A new release or metadata change needs a fresh staging tree.

Expected archive identities:

| Version         | ZIP SHA-256                                                        |
| --------------- | ------------------------------------------------------------------ |
| `0.1.2-rc.1`    | `da5ce1387eb147a3fb3a7225decd3e51e9fc355a505583ccc20cb2a9bf33963b` |
| `0.1.4-alpha.2` | `b9555b6b237ac437f62b984f6994e3ef12ba4e8f95b730f52c9aa9313a375ee1` |
| `0.1.4-alpha.3` | `f569bc0c84bf1b7ac5efe59c610916ac8ab0d5bb3322ed520114d8880262b190` |
| `0.1.4-alpha.4` | `3676d52869a30fba57798afd64d64722b7c8ee1e622e56f52013adc4107a6e75` |

Use the release owner's frozen verification record for the exact alpha.14 identity;
do not copy a digest from an unverified download or rebuild an older archive.

The alpha `release.json` must include its final sanitized `verification` record.
When CI and exact-package acceptance complete, freeze that metadata separately
from the unchanged ZIP, then stage into a new output directory. A local preview
may use a freshly generated test signing key with an explicit
`expectedPublicKeySha256` staging option and `updateTrust` for local acceptance.
Keep the private test key in memory and label the preview test-only. Production
trust and signed checkpoints remain unchanged. Never deploy the test public key
or a catalog signed with it.
Packaging-only metadata cannot satisfy the website release assertions. Both the
archive and this metadata are release inputs; rebuilding a new archive from a
source checkout does not reproduce the frozen published bytes.

## Verify and preview

Run these from the repository root after staging every release and the signed feed:

```sh
node --test website/tests/*.test.mjs
node website/tests/acceptance.mjs
node website/tests/onboarding-browser.mjs --website-root website
node website/tests/public-launch-browser.mjs --website-root website
node website/tests/site-style-browser.mjs --website-root website
node website/tests/checkin-browser.mjs --website-root website
node --check website/public/onboarding.js
node --check website/public/workflow.js
node --check website/scripts/serve.mjs
node website/scripts/manifest.mjs > artifacts/website-manifest.json
node website/scripts/serve.mjs
```

Tests compare the rendered tools-install command to `START_HERE.md` inside the
exact staged ZIP, enforce the explicit npm prefix and workspace boundary, check
the dated release claims against metadata, and preserve every historical demo
and rc.1/alpha.2 byte. Static acceptance checks all local page links and curated archive
identities. Inspect the actual local preview at desktop and narrow widths before
calling presentation ready. The style check compares all current pages to the
homepage at desktop and phone widths, exercises a missing URL and verifies the
original dated demo against its frozen receipt. It saves screenshots and results
under `artifacts/website-style/`. The preview prints its owned loopback URL and uses an
ephemeral port unless `DAEDLO_PREVIEW_PORT` is set. Stop only that owned process.

Edit `templates/install.html` and rerun staging to render the page; never edit the
generated page directly. Keep every new public asset explicitly listed in both
`scripts/manifest.mjs` and `public/.assetsignore`. `_headers`, `_redirects` and
`.assetsignore` are deployment control files, not downloadable content. The strict
manifest also includes `wrangler.jsonc`; freeze its bytes together with the public
assets.

`public/_redirects` sends `/get-started`, the address in the tester invitation, to
the Get started page at `/install`. Cloudflare reads it at deployment, skips lines
it cannot parse and follows a redirect even where a page exists, so the manifest
accepts only temporary (302) redirects from an unused one-segment path to an
existing page. The local preview follows the same rules.

`wrangler.jsonc` is the retained Cloudflare configuration for `daedlo.com`.
Provider preflight, deployment, rollback identity and live download readback are
separate release-owner operations. A successful local preview is not deployment.

## Signed preview feed

The production feed is `https://daedlo.com/updates/preview.json`, publisher
`daedlo`, key ID `daedlo-release-2026-10`. The public PEM's exact SHA-256 is
`df84f7d60ed2af949d394e338070ef66ab4debabf911ffd6c7b35bebe6ba4297`.
The website pin is checked against `docs/update-trust/production.json` and its
public PEM. This staging code accepts only a public SPKI PEM; it never reads a
private signing key, creates signatures or fetches replacement trust.

`stage-updates.mjs` verifies Ed25519 signatures, expiry, catalog generations,
exact production-origin URLs and every catalog entry's three already-staged
release files. Alpha.2 must remain in the catalog, and later catalog staging
must preserve all existing entries. Changed immutable keys/releases, extra
public files, private-key inputs and missing exact asset allowlist rules fail
before replacing the feed or page. The website manifest admits only
`updates/preview.json` and `updates/keys/daedlo-release-2026-10.pem` under that tree.

The feed has validity of at most seven days. The owner authorized a daily
GitHub Actions renewal with a strictly increasing generation. The reviewed
`.github/workflows/ninja-renew.yml` downloads and verifies immutable release
files, signs fresh metadata, checks a complete isolated website, persists its
signed checkpoint, and activates an exact version of the existing Worker. It
then verifies the live bytes and deployment identity. See
[the publisher runbook](../docs/ninja-publishing.md) for credentials, checkpoint
recovery and manual dispatch, and [verification](../docs/verification.md) for
actual activation status. An expired feed blocks new checks/downloads; installed sessions and
local rollback remain available subject to their integrity and safe-boundary
checks. Never bypass expiry or change the publisher pin to recover.

Run the repository's website scripts with `--website-root` to target an isolated
release tree. The scripts reuse the repository's signature verifier in
`scripts/release/ninja-catalog.mjs`; copying only the website folder does not copy
that build-time dependency. To test frozen assets with repository-native imports:

```sh
DAEDLO_WEBSITE_ROOT=/absolute/path/to/frozen/website node --test website/tests/*.test.mjs
node website/tests/acceptance.mjs --website-root /absolute/path/to/frozen/website
```

The override changes asset/template reads only. Test fixtures, trusted baseline
hashes and executable imports remain in the repository. No verifier code is
deployed as a browser asset.

`_headers` forces feed revalidation and marks versioned downloads/public keys
immutable. Global CSP and `nosniff` remain enabled. Local tests check these rules;
actual Cloudflare response headers, signature verification, immutable alpha.2
bytes and the published upgrade/rollback journey require separate live readback.
The local preview is not that production proof.
