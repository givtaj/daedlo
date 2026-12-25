#!/bin/bash
# A try on GitHub's runner, not for merge. Every line starts with TRY. Both lanes end on purpose.
set -u
echo "TRY at $(git rev-parse HEAD), node $(node -v), $(uname -sm)"
[ "$(node -p 'process.versions.node.split(".")[0]')" = 22 ] && echo "TRY nothing to try in this lane" && exit 1
(sudo apt-get install -y xdotool imagemagick xvfb) > "$RUNNER_TEMP/apt.txt" 2>&1 || tail -5 "$RUNNER_TEMP/apt.txt" | sed 's/^/TRY apt: /'
go() { timeout 400 xvfb-run -a -s "-screen 0 1200x800x24" node try/dialogs.mjs "$@" > "$RUNNER_TEMP/out.txt" 2>&1 < /dev/null; echo "TRY ended with $?"; sed 's/^/TRY /' "$RUNNER_TEMP/out.txt"; }
go 1 2
node try/change.mjs && git diff --stat packages/runtime/src | sed 's/^/TRY /' && go 3
echo "TRY ends here on purpose"
exit 1
