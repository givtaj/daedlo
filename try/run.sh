#!/bin/bash
# A try on GitHub's runner, not for merge. It ends on purpose before the suites,
# which run on the pull requests themselves. Every line starts with TRY.
set -u
echo "TRY at $(git rev-parse HEAD), node $(node -v), $(uname -sm)"
got=pass; timeout 1200 node try/cursor-guide.mjs > "$RUNNER_TEMP/cursor.txt" 2>&1 < /dev/null || got=FAIL
sed 's/^/TRY /' "$RUNNER_TEMP/cursor.txt"
echo "TRY cursor-guide: $got"
echo "TRY ends here on purpose"
exit 1
