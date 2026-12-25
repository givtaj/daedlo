# Roots demo journal

Daedlo logs an experience in the hosted [Roots demo](https://platform-dev.givtaj.workers.dev) and checks the result through the pages only: no account, password, token or API call. Each check clicks **Try the demo** to get its own throwaway account, which Roots deletes after 2 hours.

One run makes three checks:

| Check      | What Daedlo does                                          | Expected result                                                                                                                                              |
| ---------- | --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| saved      | Saves a note like `Daedlo check 2026-12-14T15:38:07.512Z` | success / saved: Roots says "Experience saved.", the day's count goes up by 1 and exactly one entry has the note, on the page and in a fresh tab             |
| validation | Saves with an empty "How was it?"                         | validation / rejected: Roots shows "Enter your experience notes." and "Check the highlighted fields.", and a fresh tab shows the same count                  |
| refused    | Fills a 4,001-character note, then asks to save           | rejected (`note_too_long`) / not_attempted: Daedlo refuses before clicking, because Roots accepts at most 4,000 characters. A fresh tab shows the same count |

## Run it

From the repository root, after the [source checkout setup](../../CONTRIBUTING.md#set-up-a-source-checkout):

```sh
cargo build --locked --manifest-path integrations/roots-demo/engine/Cargo.toml
node packages/runtime/src/cli.mjs --project integrations/roots-demo/project.mjs
```

The three checks take about 20 seconds. Each prints one line ending in PASS or FAIL. The reports (`saved.json`, `validation.json`, `refused.json`), a screenshot of each check and `summary.json` go to the evidence directory printed first, under `artifacts/roots-demo/`. Daedlo then prints a monitor address where you can look at the page and run the same steps by hand. Press Ctrl+C to finish.

Add `--headed` to watch the browser.

To run the checks and exit, for example in CI or from a coding agent, add `--exit-after-startup`. The command then exits with 0 when all three checks pass and 1 when one fails. Add `--report run.json` to keep every step's report in one file. A step that did not pass keeps the first 500 characters of the page's visible text and a screenshot with form fields hidden.

Daedlo waits for Roots to draw its page (Try the demo or a signed-in account) before the first step. Roots draws after the browser's load event, so the project gives the CLI a `ready` check.

## Good to know

- Roots allows about five new demos a minute from one machine. After that it says "Lots of people are trying the demo. Wait 5 seconds, then try again." Daedlo then tries again, up to 4 times. Leave a minute between runs.
- If a "Verify you are human" or other bot check shows, Daedlo stops and never clicks it.
- Daedlo only acts in a demo account. It does not sign out while a draft is open, because Roots would discard the draft.
- The save date comes from the form's "Will save to …" line, because Roots uses UTC.
- Two clicks are treated as writes: **Try the demo** (saved when the page shows the new demo account) and **Save experience** (saved only when a fresh tab shows exactly one new entry with the note). The model declares them with `writes: true` and every other command with `writes: false`.

## Demo identity

The original Roots page shows a temporary address next to the demo banner.
The redesigned page replaces the address with a countdown. In that case the
adapter verifies the read-only email on Profile in a separate tab and closes
it immediately. It reuses that identity while the same banner stays mounted.
A new banner requires a new check. The fresh Journal tab must show the same
demo identity before its count or notes can confirm a save.

## Offline tests

These need no network: a small page with the same labels as Roots answers every request, and the browser sits behind a proxy that refuses all outside connections.

```sh
cargo test --locked --manifest-path integrations/roots-demo/engine/Cargo.toml
node integrations/roots-demo/synthetic-test.mjs
```

They cover the three checks, a duplicate entry and a journal that never catches up (both give unknown), a journal that shows the entry on a later read (success), a busy demo start and a bot check.
