#!/bin/bash
# The long test of a release at the frozen commit $F, on a clean Mac.
# It builds the kit once, runs the installed gates against it, then the upgrade
# from the published alpha.$PREV kit and back. Result lines start with "TRY".
set -u
HERE=$(cd "$(dirname "$0")" && pwd)
export W=$PWD NPM_CONFIG_UPDATE_NOTIFIER=false
E="$RUNNER_TEMP/release-test"; export K="$E/frozen" O="$E/out"; BASE="$E/base"
mkdir -p "$K" "$O" "$BASE"
say() { echo "TRY $(date -u '+%H:%M:%S') $*"; }
stop() { say "RESULT FAIL: $*"; exit 1; }
counts() { # what a log says it ran
  awk '/^test result:/ {r = 1; p += $4; f += $6; i += $8} /^PASS / {b++} /^[^ ]+ (pass|fail|skipped) [0-9]+$/ {t = 1; n[$2] = $3}
    END {if (r) printf "%d passed, %d failed, %d ignored", p, f, i
         if (b) printf "%d checks passed%s", b, t ? " and " : ""
         if (t) printf "%d test%s passed, %d failed, %d skipped", n["pass"], n["pass"] == 1 ? "" : "s", n["fail"], n["skipped"]}' "$1"
}
step() {
  local name=$1 t0=$(date +%s); shift
  "$@" > "$E/$name.log" 2>&1
  local code=$?
  say "$name: exit $code after $(( $(date +%s) - t0 ))s $(counts "$E/$name.log")"
  [ $code -eq 0 ] && return
  tail -60 "$E/$name.log"
  local inner; inner=$(find "$O" -name '*.log' -exec ls -t {} + | head -1) # the step that failed inside it
  [ -n "$inner" ] && echo "--- ${inner#"$O/"}" && tail -60 "$inner"
  stop "$name"
}
field() { node -p "require(process.argv[1]).$1" "$K/identity.json"; }
clean() { [ "$(git rev-parse HEAD)" = "$F" ] && [ -z "$(git status --porcelain)" ]; }

clean || stop "the source is not the clean frozen commit"
say "frozen commit $F, macOS $(sw_vers -productVersion) $(uname -m), node $(node -v), npm $(npm -v), $(rustc -V)"
for file in "daedlo-0.1.4-alpha.$PREV.zip" SHA256SUMS release.json; do
  curl --proto '=https' --fail --silent --show-error --location --output "$BASE/$file" \
    "https://daedlo.com/downloads/0.1.4-alpha.$PREV/$file" || stop "the published alpha.$PREV kit"
done

step test-rust cargo test --workspace --locked
step test-e2e npm run test:e2e
step test-release node --test --test-concurrency=4 tests/release-*.test.mjs

step kit-build node "$HERE/kit.mjs"
TOOLS=$(field tools.archive); TOOLS_SHA=$(field tools.sha256)
MANIFEST_SHA=$(field manifestSha256); ZIP_SHA=$(field kit.archive.sha256)
say "kit ZIP $ZIP_SHA"; say "kit release.json $(field kit.releaseJsonSha256)"; say "kit SHA256SUMS $(field kit.sha256sumsSha256)"

step installed-native node "$HERE/native.mjs"
step installed-starter node tests/alpha4-installed-starter.mjs "$K/bundle" "$TOOLS" "$TOOLS_SHA" "$MANIFEST_SHA" "$O/starter-acceptance"
step installed-swagger node tests/swagger-installed-acceptance.mjs "$K/bundle" "$TOOLS" "$TOOLS_SHA" "$MANIFEST_SHA" "$O/swagger-acceptance"
step upgrade-drill env DAEDLO_UPGRADE_BASELINE="0.1.4-alpha.$PREV" ALPHA4_LEGACY_KIT="$BASE" ALPHA4_CANDIDATE_KIT="$K/kit" ALPHA4_CANDIDATE_SHA256="$ZIP_SHA" ALPHA4_UPGRADE_OUTPUT="$O/drill" node tests/alpha4-upgrade-acceptance.mjs "--alpha$NEXT-upgrade"

clean || stop "the source changed during the test"
[ "$(shasum -a 256 "$K/kit/daedlo-0.1.4-alpha.$NEXT.zip" | cut -c1-64)" = "$ZIP_SHA" ] || stop "the kit changed during the test"
node "$HERE/record.mjs" "$K/kit" "$O" || stop "the record"
say "RESULT PASS at $F"
