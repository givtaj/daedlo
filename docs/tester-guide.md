# Tester guide

Thank you for trying Daedlo. Two things matter most in a first session:
**how long each step took** and **every time help was needed**. There is no
target time. A step that needed help, or a session that stopped early, is a
useful result.

Set aside up to an hour and use disposable test data.

## Before you start

Tell the person who invited you which computer you have, its chip, the
operating system and its version, and which coding agent you use. On Windows,
wait for their reply before you begin. With an agent other than Codex (Claude
Code included), do step 1 only.

## Keep two records

1. **Time.** Start a timer when you open [daedlo.com](https://daedlo.com) and
   note the time at each point the form below asks for.
2. **Help.** Each time you get stuck, add one line: the step, what you
   expected, what happened and what got you moving again. Searching the web,
   asking a person or an AI assistant, and running a command again after an
   error all count. In step 2 you work through Codex: answering its questions
   does not count, but correcting it or telling it to try again does.

## Step 1: run the sample save

This step is for macOS 14 or later, or Linux, and needs no Codex and no
account. It needs Node.js, rustup and a C linker, and installing them is part
of your time. Intel Macs are untested. On the homepage choose
**Run a sample save** and follow the
[three commands](https://daedlo.com/docs#sample-save).

You are done when the viewer shows **Rejected**, the editor shows
`Pending draft` and you have opened `saved.json` and `rejected.json`. Press
Ctrl+C before you close the terminal.

## Step 2: check one flow in your own app

Only on an Apple silicon Mac with Codex. Otherwise stop after step 1 and tell
the person who invited you which flow you would have wanted to check.

Choose one existing flow, the result you expect and one case the app should
refuse. Have a test environment ready. If the app needs a sign-in, use a
throwaway test account and keep its login in a git-ignored file or in
environment variables.

Open [Get started](https://daedlo.com/install#agent), press **Copy Codex prompt**
and paste it into Codex with your app's repository open. Run Codex on that Mac,
not as a cloud task. Under the prompt, add one line naming the flow, the result
you expect, the case to refuse, where test writes are safe and where the test
login is.

Approving Codex's requests to download, install or start a local server does
not count as help. Each time Codex starts Daedlo (for the flow, the refused
case and the repeat) it should give you the viewer's address and wait until
you say you are watching; a run can be over in a few seconds. Open the new
address each time: an earlier viewer tab does not reconnect. After the flow it
should tell you where to check the result yourself and wait again. For a save,
check that the record is still there after you reload the app. In the viewer a
refused case shows as Rejected, or stops early with its last step marked Needs
attention. Either is the expected result.

You are done when you watched the flow run, checked the result yourself, saw
that the refused case wrote nothing and got Codex's final report. If you missed
the run, ask Codex to run the flow again and wait for you; that request does
not count as help.

## What to send back

Copy this, fill it in and send it to the person who invited you. Leave out
passwords, private URLs, customer data and raw traces. Keep the sample folder
and what Codex created, which its final report lists: in a few days you will be
asked to run both once more.

```text
Date:
Computer, chip, operating system and version:
Node.js and npm versions:
Installed before you started (yes / no): rustup, a C linker
Coding agent and version:

Step 1, sample save
  Minutes from opening the site to typing the first command:
  Minutes from the first command to both reports open:
  Result: worked / worked with help / stopped / not started

Step 2, own flow
  Release named in the prompt (for example 0.1.4-alpha.12):
  The flow and the refused case, in general terms:
  Minutes from pasting the prompt to the first viewer address:
  Minutes from pasting the prompt to the first flow you checked yourself:
  Minutes from pasting the prompt to Codex's final report:
  Codex's results for installation, the flow and the negative case:
  Setup attempts Codex reported (1 means nothing was rerun):
  How you checked the result yourself:
  Result: worked / worked with help / finished but not passed / stopped / skipped
  If skipped, the flow you would have checked:

Every time help was needed, one line each:
  step | expected | what happened | what got it moving

Afterwards
  Would you use this again? For what?
  What was slow or confusing?
  What did the report help you trust?

Repeat, a few days later
  Date, what you ran, minutes and result:
```

## If you are running the session

Before you invite anyone, check that [daedlo.com](https://daedlo.com) leads
with **Run a sample save**, and ask each tester for their computer, chip,
operating system and version, and coding agent. Without an Apple silicon Mac
and Codex running on it, the session is the sample only.

The sample is untested on Windows: offer a Mac or Linux machine, or record the
session as not started. On macOS 13, Ubuntu 20.04,
Debian 11 or anything older, the browser download fails, because the pinned
Playwright has no Chromium build for them. Record those sessions as not started
too, unless the tester can update.

Send the tester the link to daedlo.com and this page, and nothing else. Run
every session the same way and stop at the same time limit, even mid-step. An
hour matches what testers are asked to set aside; tell them the limit at the
start. If you watch, stay quiet until they ask. When you do help, write down
their question and your answer: each one marks a gap in the site or the docs.
Hints, and fixes you make on their computer, count as help.

A few days later, ask them to repeat the sample, or their flow with the
commands Codex left in the integration's README, and to add the date, minutes
and result to the form. For the flow, ask them to open a new terminal in the
app's repository and to paste one command at a time, leaving out lines that
start with `#`. In rehearsals, some of these command blocks failed when pasted
whole or pasted twice in one terminal.

Keep the full notes in a private record. This repository takes only a summary,
in the [verification record](verification.md), without names, employer details
or private URLs, as the
[observed acceptance gate](plan.md#gate-u-observed-customer-acceptance)
describes. That gate reuses the managed acceptance checklist. A first session
through the plain CLI can inform the gate's own start-and-install, useful-flow
and negative-case rows; the rest stay NOT RUN until a session covers them.
