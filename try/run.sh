#!/bin/bash
# A try on GitHub's runner, not for merge. Its lines start with TRY. It runs the two new browser
# cases without and with the change. When they end as wanted, the ordinary suites go on.
set -u
bad=0
run() { # run LABEL WANT COMMAND...
  local label=$1 want=$2 got=pass; shift 2
  timeout 300 "$@" > "$RUNNER_TEMP/$label.txt" 2>&1 < /dev/null || got=fail
  echo "TRY $label: $got, wanted $want; $(grep -hE '^(ℹ|#) (tests|pass|fail) ' "$RUNNER_TEMP/$label.txt" | sed -E 's/^(ℹ|#) //' | tr '\n' ' ')"
  grep -hE "AssertionError|ENOENT|^ *[+-] +([a-z]+:|'Execution)" "$RUNNER_TEMP/$label.txt" | sort -u | head -8 | sed 's/^/TRY   | /'
  [ $got = $want ] || { bad=1; tail -60 "$RUNNER_TEMP/$label.txt" | sed 's/^/TRY   > /'; }
}
viewer=(node --test --test-name-pattern="names its result" packages/runtime/tests/viewer-grid-browser.mjs)
window=(node --test --test-name-pattern="closed terminal window" packages/runtime/tests/cli-first-run-browser.mjs)
echo "TRY at $(git rev-parse HEAD), node $(node -v), $(uname -sm)"
for part in rule step; do
  git apply "try/viewer-$part.patch" || { echo "TRY the patch does not fit"; exit 1; }
  run "viewer-without-$part" fail "${viewer[@]}"
  git checkout -q -- packages/runtime/src/viewer/monitor.mjs
done
run viewer-with pass "${viewer[@]}"
sed -i 's/const signals = \["SIGINT", "SIGTERM", "SIGHUP"\];/const signals = ["SIGINT", "SIGTERM"];/' packages/runtime/src/cli.mjs
git diff --quiet && { echo "TRY nothing changed"; exit 1; }
run window-without fail "${window[@]}"
git checkout -q -- packages/runtime/src/cli.mjs && run window-with pass "${window[@]}"
git diff --quiet || { echo "TRY the source is not as committed"; exit 1; }
echo "TRY done, bad $bad"
exit $bad
