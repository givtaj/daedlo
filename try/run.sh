#!/bin/bash
# A try on GitHub's runner, not for merge. It ends on purpose before the suites,
# which run on the pull requests themselves. Every line starts with TRY.
set -u
root=$PWD
say() { echo "TRY $*"; }
want() { # want NAME COMMAND...
  local name=$1 got=pass; shift
  timeout 600 "$@" > "$RUNNER_TEMP/$name.txt" 2>&1 < /dev/null || got=FAIL
  say "$name: $got $(grep -hE '^(ℹ|#) (tests|pass|fail) ' "$RUNNER_TEMP/$name.txt" | tr -d 'ℹ#' | tr '\n' ' ')"
  [ $got = pass ] || tail -60 "$RUNNER_TEMP/$name.txt" | sed 's/^/TRY   | /'
}
say "at $(git rev-parse HEAD), node $(node -v), $(uname -sm)"
if [ "$(node -p 'process.versions.node.split(".")[0]')" = 22 ]; then
  # Two viewer tests of an earlier try, without their change: the failing lines.
  git fetch -q --depth=1 --no-tags origin e493c09eb75201a6295a236a73dfb6a14a5392f2 && git worktree add -q --detach "$RUNNER_TEMP/viewer" FETCH_HEAD || exit 1
  cd "$RUNNER_TEMP/viewer" && ln -s "$root/node_modules" node_modules && ln -s "$root/target" target && git apply -R "$root/try/viewer.patch" || exit 1
  say "viewer at $(git rev-parse HEAD), without its change"
  timeout 600 node --test --test-reporter=spec --test-name-pattern='reads as expected|stays readable beside' packages/runtime/tests/viewer-grid-browser.mjs 2>&1 | sed 's/^/TRY /'
  exit 1
fi

# daedlo.com with this source, built as the publisher builds it, but signed with
# a key that is made here and thrown away. Nothing is published.
kits=$RUNNER_TEMP/kits; built=$RUNNER_TEMP/built; staged=$built/renewal/site
node --input-type=module -e 'import { PRODUCTION_RENEWAL_POLICY as policy } from "./scripts/release/ninja-renew.mjs"; for (const [version, files] of Object.entries(policy.assets)) for (const name of Object.keys(files)) console.log(version, name)' |
  while read -r version name; do
    mkdir -p "$kits/$version"
    curl --proto '=https' --fail --silent --show-error --retry 3 "https://daedlo.com/downloads/$version/$name" --output "$kits/$version/$name" < /dev/null
  done
say "$(find "$kits" -type f | wc -l) published files"
git worktree add -q --detach "$RUNNER_TEMP/clean" HEAD || exit 1
want site node try/rehearse-promotion.mjs "$RUNNER_TEMP/clean" "$kits/0.1.4-alpha.14" "$kits" "$built"
tree=$RUNNER_TEMP/site-tree; mkdir "$tree"; git archive HEAD | tar -x -C "$tree"; ln -s "$root/node_modules" "$tree/node_modules"; cd "$tree" || exit 1
key=$(ls docs/update-trust/*.pem); old=$(sha256sum < "$key" | cut -c1-64); cp "$built/source/$key" "$key"; new=$(sha256sum < "$key" | cut -c1-64)
grep -rl "$old" website scripts tests docs --include='*.mjs' --include='*.md' --include='*.html' --include='*.json' | xargs sed -i "s/$old/$new/g"
want website-tests env DAEDLO_WEBSITE_ROOT="$staged" node --test website/tests/*.test.mjs
want acceptance node website/tests/acceptance.mjs --website-root "$staged"
want manifest node website/scripts/manifest.mjs --website-root "$staged"
for page in checkin onboarding public-launch site-style; do want "$page" node "website/tests/$page-browser.mjs" --website-root "$staged"; done
say "ends here on purpose"
exit 1
