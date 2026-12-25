#!/bin/bash
# A try on GitHub's runner, not for merge. Every line starts with TRY. The Node 24 lane
# tries Google Chrome itself; both lanes end on purpose.
set -u
echo "TRY at $(git rev-parse HEAD), node $(node -v), $(uname -sm)"
[ "$(node -p 'process.versions.node.split(".")[0]')" = 22 ] && echo "TRY nothing to try in this lane" && exit 1
(sudo apt-get install -y xdotool imagemagick xvfb) > "$RUNNER_TEMP/apt.txt" 2>&1 || tail -5 "$RUNNER_TEMP/apt.txt" | sed 's/^/TRY apt: /'
timeout 900 xvfb-run -a -s "-screen 0 1200x800x24" node try/chrome.mjs > "$RUNNER_TEMP/chrome.txt" 2>&1 < /dev/null; code=$?
sed 's/^/TRY /' "$RUNNER_TEMP/chrome.txt"
echo "TRY chrome ended with $code"
echo "TRY ends here on purpose"
exit 1
