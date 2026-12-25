#!/bin/bash
# A try on GitHub's runner, not for merge. Every line starts with TRY. The Node 22 lane
# goes on with all of CI; the Node 24 lane tries Google Chrome itself and then ends on purpose.
set -u
echo "TRY at $(git rev-parse HEAD), node $(node -v), $(uname -sm)"
[ "$(node -p 'process.versions.node.split(".")[0]')" = 22 ] && exit 0
(sudo apt-get install -y xdotool imagemagick xvfb) > "$RUNNER_TEMP/apt.txt" 2>&1 || tail -5 "$RUNNER_TEMP/apt.txt" | sed 's/^/TRY apt: /'
timeout 900 xvfb-run -a -s "-screen 0 1200x800x24" node try/chrome.mjs > "$RUNNER_TEMP/chrome.txt" 2>&1 < /dev/null; code=$?
sed 's/^/TRY /' "$RUNNER_TEMP/chrome.txt"
echo "TRY chrome ended with $code"
echo "TRY ends here on purpose"
exit 1
