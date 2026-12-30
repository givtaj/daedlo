#!/bin/bash
# Which line of the browser test fails without the dismissal? Not for merge.
sed -i 's/^      else dialog.dismiss().catch(() => {});$//' packages/runtime/src/open-chrome.mjs
git diff --stat -- packages/runtime/src | tail -1 | sed 's/^/TRY changed:/'
node --test --test-timeout=150000 --test-reporter=spec packages/runtime/tests/cli-open-chrome-browser.mjs > "$RUNNER_TEMP/out.txt" 2>&1
echo "TRY exit $?"
grep -E 'cli-open-chrome-browser.mjs:[0-9]+|^ *[+-] |Expected values|AssertionError' "$RUNNER_TEMP/out.txt" | sed "s#file://##g; s#$PWD/##g" | awk '!seen[$0]++' | head -12 | sed 's/^/TRY    /'
echo "TRY ends here on purpose"; exit 1
