#!/bin/bash
# Repeats the Universal storage tests and names the ones that fail. Not for merge.
set -u
end=$((SECONDS + 1500)); n=0; bad=0; out="${RUNNER_TEMP:-/tmp}/storage.txt"
while [ $SECONDS -lt $end ] && [ $bad -lt 4 ]; do
  n=$((n + 1)); s=$SECONDS
  if node --test --test-concurrency=3 --test-reporter=tap tests/universal-*.test.mjs > "$out" 2>&1; then
    echo "TRY $n passed in $((SECONDS - s)) s"
  else
    bad=$((bad + 1)); echo "TRY $n FAILED in $((SECONDS - s)) s"; node try/names.mjs "$out"
  fi
done
echo "TRY $bad of $n runs failed under node $(node -v)"
echo "TRY ends here on purpose"; exit 1
