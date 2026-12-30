#!/bin/bash
# Two tries, one per job. Not for merge.
node --test tests/release-registries.test.mjs > "$RUNNER_TEMP/registries.txt" 2>&1
echo "TRY the registries' test: exit $?, node $(node -v), $(grep -E '^(ℹ|#) (pass|fail) ' "$RUNNER_TEMP/registries.txt" | tr '\n' ' ')"
grep -E '^(✖|not ok)|npm error|error:|Error' "$RUNNER_TEMP/registries.txt" | sort -u | head -12 | sed "s#$PWD/##g; s#$RUNNER_TEMP#TEMP#g; s/^/TRY    /"
if [ "$(node -p 'process.versions.node.split(".")[0]')" = 24 ]; then
  node try/clone.mjs "$RUNNER_TEMP/clone-try"
  echo "TRY the clone ended with $?"
else
  one() {
    node --test --test-timeout=150000 packages/runtime/tests/cli-open-chrome-browser.mjs > "$RUNNER_TEMP/out.txt" 2>&1
    echo "TRY $1: exit $?, $(grep -E '^(ℹ|#) (pass|fail) ' "$RUNNER_TEMP/out.txt" | tr '\n' ' ')"
    grep -E 'AssertionError|strictly equal|false !==|!== false|Error:' "$RUNNER_TEMP/out.txt" | sort -u | head -4 | sed "s#$PWD/##g; s/^/TRY    /"
  }
  for n in 1 2 3; do one "with the change, $n"; done
  sed -i 's/^      else dialog.dismiss().catch(() => {});$//' packages/runtime/src/open-chrome.mjs
  git diff --stat -- packages/runtime/src | tail -1 | sed 's/^/TRY changed for the last try:/'
  one "without the dismissal"
fi
echo "TRY ends here on purpose"
exit 1
