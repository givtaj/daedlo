#!/bin/bash
# Check the published release alpha.$NEXT from the outside, on a clean Mac: the site, its files, a first
# save, then the live upgrade from alpha.$PREV and back. Result lines start with "TRY".
set -u
HERE=$(cd "$(dirname "$0")" && pwd)
export NPM_CONFIG_UPDATE_NOTIFIER=false
E="$RUNNER_TEMP/live-test"; mkdir -p "$E/release" "$E/baseline"
stop() { echo "TRY RESULT FAIL: $*"; exit 1; }
fetch() { curl --proto '=https' --fail --silent --show-error --location --output "$2" "$1" || stop "$1"; }
[ "$(git rev-parse HEAD)" = "$F" ] && [ -z "$(git status --porcelain)" ] || stop "the source is not the clean release commit"
for file in SHA256SUMS release.json; do
  fetch "https://github.com/givtaj/daedlo/releases/download/v0.1.4-alpha.$NEXT/$file" "$E/release/$file"
  fetch "https://daedlo.com/downloads/0.1.4-alpha.$PREV/$file" "$E/baseline/$file"
done
fetch "https://github.com/givtaj/daedlo/releases/download/v0.1.4-alpha.$NEXT/daedlo-0.1.4-alpha.$NEXT.zip" "$E/release/daedlo-0.1.4-alpha.$NEXT.zip"
fetch "https://daedlo.com/downloads/0.1.4-alpha.$PREV/daedlo-0.1.4-alpha.$PREV.zip" "$E/baseline/daedlo-0.1.4-alpha.$PREV.zip"
(cd "$E/release" && shasum -a 256 -c "$HERE/expected.sha256") || stop "the prerelease's files are not the tested ones"
SOURCE=$PWD RELEASE=$E/release BASELINE=$E/baseline FEED_BEFORE=$HERE/feed-before.json OUT=$E/check node "$HERE/live-check.mjs" > "$E/check.log" 2>&1; code=$?
sed 's/^/TRY /' "$E/check.log"
[ $code -eq 0 ] || { for log in "$E"/check/error.txt "$E"/check/drill*.log; do [ -f "$log" ] && tail -60 "$log"; done; exit 1; }
