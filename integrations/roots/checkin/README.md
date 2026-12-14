# Record a Roots daily check-in

This optional integration uses the Daedlo source runtime and a small Rust model
for a specific Roots workflow. The public website plays back a reviewed example.
It has no connection to the test runner or any visitor's account. Running the
website tests requires no Roots code.

## Make a private recording

Use Node 24, Rust and two isolated checkouts. The runner imports the selected
Roots fixture, so only use trusted source. Prepare Roots with its locked web,
worker and browser-driver dependencies and Chromium. Build the Worker using its
documented prerequisites. From the isolated Roots root, choose a fresh output
path and prepare the local browser bridge and full-mode bundle.

```sh
export ROOTS_SOURCE="$PWD"
export ROOTS_PREVIEW_ASSETS="$PWD/output/checkin-preview"
cargo build --locked -p roots-testkit --example d1_browser
npm --prefix apps/worker run build
npm --prefix apps/worker run build:preview -- --mode full --out-dir "$ROOTS_PREVIEW_ASSETS"
```

In this Daedlo checkout with the same environment, run the following.

```sh
npm ci --ignore-scripts --no-audit --no-fund
cargo test --locked --manifest-path integrations/roots/checkin/Cargo.toml
cargo build --locked --manifest-path integrations/roots/checkin/Cargo.toml
node integrations/roots/checkin/record.mjs
```

The testkit bridge starts a fresh Worker and disposable D1 database on loopback.
The runner creates a new synthetic owner and browser context for each case. The
testkit's simulation credential stays on the runner. Setup uses seed 42 and
Europe/Madrid. The runner pins the local day once at startup and checks it
against the day in Roots. The Worker uses the current date, so a later run will
have its own date. This seeded setup bypasses the public demo button. Roots
tests visitor onboarding separately.

## Check the recording

The browser chooses Good and enters a sample note. The Rust model allows a save
from the matching draft, a retry from the locked and matching uncertain state,
and a reload from a verified saved screen. Daedlo runs the commands through its
driver session. The adapter checks the response, the browser record and note,
an independent API read and the number of active records for that owner and day.

- A normal save must send one request.
- In the lost reply case, the Worker returns 201 before the adapter drops the
  reply. The draft stays locked. Retrying must send an identical body, including
  the request ID, and return the same record.
- In a separate run, the adapter first verifies the actual independent read.
  It then removes the note from a copy of that read. The model must report
  `unknown` despite the saved screen. The stored entry is unchanged.

Every reload must produce zero writes. Every case must finish with one active
row. The result is a check of these specific executions. It cannot establish
a general delivery guarantee.

The runner prints the path under `artifacts/checkin/`. Keep that directory
private. Only the five explicitly reviewed files below belong in the site.
Review the full Today screen and panel captures for visible identifiers and the JSON for public
metadata before copying. The JSON contains source revisions, build digests and
a short projection of the checks. The binary digest identifies the local build.
The source digests hash UTF-8 lines of sorted relative file names, a NUL and
the hex SHA-256 of each file.

- `checkin-draft.png`
- `checkin-uncertain.png`
- `checkin-today.png` (the same unconfirmed save, with the three-week history)
- `checkin-saved.png`
- `checkin-evidence.json`

Keep the replay date and copy aligned with the reviewed recording. Run
`node --test website/tests/checkin-content.test.mjs` to check the receipt,
date and captures, and `node website/tests/checkin-browser.mjs` to check
interaction, accessibility and the absence of writes on the local site.
