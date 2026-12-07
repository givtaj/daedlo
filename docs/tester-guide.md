# Tester guide

Thank you for trying Daedlo. Two things matter most in a first session:
**how long each step took** and **every time help was needed**. There is no
target time. A step that needed help, or a session that stopped early, is a
useful result.

Set aside up to an hour and use disposable test data.

## Keep two records

1. **Time.** Start a timer when you open [daedlo.com](https://daedlo.com) and
   note the time when each step is done.
2. **Help.** Each time you get stuck, add one line: the step, what you
   expected, what happened and what got you moving again. Searching the web,
   asking a person or an AI assistant, and running a command again after an
   error all count.

## Step 1: run the sample save

For macOS or Linux, with no Codex and no account. On the homepage choose
**Run a sample save** and follow the
[three commands](https://daedlo.com/docs#sample-save).

Done when the viewer shows **Rejected**, the editor shows `Pending draft` and
you have opened `saved.json` and `rejected.json`.

## Step 2: check one flow in your own app

Only on an Apple silicon Mac with Codex. On Linux or an Intel Mac, stop after
step 1 and tell us which flow you would have wanted to check. Windows is
unverified for both steps, so mention it before the session.

Choose one existing flow, the result you expect and one case the app should
refuse. Open [Get started](https://daedlo.com/install#agent), press
**Copy Codex prompt** and paste it into Codex with your app's repository open.

Done when you watched the flow run in the viewer, its result was checked
independently and the refused case wrote nothing. For a save, that means the
record was read back and was still there after a reload. Note how many setup
attempts Codex reported.

## What to send back

Copy this, fill it in and send it to the person who invited you. Leave out
passwords, private URLs, customer data and raw traces.

```text
Date:
Computer and operating system:
Node.js and npm versions:
Codex used: yes / no

Step 1, sample save
  Minutes from opening the site to both reports open:
  Result: worked / worked with help / stopped

Step 2, own flow
  Minutes from copying the prompt to the first checked flow:
  Setup attempts Codex reported:
  Result: worked / worked with help / stopped / skipped

Every time help was needed, one line each:
  step | expected | what happened | what got it moving

Afterwards
  Would you use this again? For what?
  What was slow or confusing?
  What did the report help you trust?
```

## If you are running the session

Send the tester the link to daedlo.com and this page, and nothing else. Stay
quiet until they ask. When you do help, write down their question and your
answer: each one marks a gap in the site or the docs. A hint, a pointed finger
and a fix made on their computer all count as help.

A few days later, ask them to repeat the same flow with the launch command
from the first session, and time that as well.

Keep the full notes in a private record. This repository takes only a summary
without names, employer details or private URLs, as the
[observed acceptance gate](plan.md#gate-u-observed-customer-acceptance)
describes.
