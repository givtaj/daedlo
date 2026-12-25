#!/bin/bash
# A try on GitHub's runner, not for merge. It records the starter's run anew and
# shows new tests failing without their change. Every line starts with TRY.
set -u
say() { echo "TRY $*"; }
want() { # want pass|fail NAME COMMAND...
  local wanted=$1 name=$2 got=pass; shift 2
  timeout 600 "$@" > "$RUNNER_TEMP/$name.txt" 2>&1 < /dev/null || got=fail
  if [ $got = "$wanted" ]; then say "ok  $name: $got"; else
    say "BAD $name: $got, wanted $wanted"; tail -60 "$RUNNER_TEMP/$name.txt" | sed 's/^/TRY   | /'; fi
  grep -hE '^(ℹ|#) (tests|pass|fail) |^test result|^✖ |panicked at|AssertionError|^error|left:|right:' "$RUNNER_TEMP/$name.txt" | sort -u | head -14 | sed 's/^/TRY     /'
}
branch() { # branch NAME FOLDER: another open branch beside this checkout
  git fetch -q --depth=1 --no-tags origin "refs/heads/$1" && git worktree add -q --detach "$RUNNER_TEMP/$2" FETCH_HEAD
  say "$1 at $(git -C "$RUNNER_TEMP/$2" rev-parse HEAD)"
}
say "at $(git rev-parse HEAD), node $(node -v), $(uname -sm)"
recording=tests/fixtures/starter-run.jsonl
want fail starter-old-recording node --test tests/starter-run.test.mjs
want pass starter-record npm run test:starter -- --record
want pass starter-new-recording node --test tests/starter-run.test.mjs
say "recording $(sha256sum < $recording | cut -c1-64), $(wc -l < $recording) lines"
gzip -9nc $recording | base64 -w 120 | sed 's/^/TRY REC /'
git -c user.name=try -c user.email=try@users.noreply.github.com commit -qm "Try: the new recording" $recording && say "recording committed on the runner"
[ "$(node -p 'process.versions.node.split(".")[0]')" = 22 ] || exit 0

engine=(cargo test --locked -p daedlo-engine --test model_boundary)
git apply -R try/hello.patch; want fail engine "${engine[@]}"; git apply try/hello.patch
want pass engine-with-it "${engine[@]}"
viewer=(node --test --test-name-pattern='reads as expected|stays readable beside' packages/runtime/tests/viewer-grid-browser.mjs)
git apply -R try/viewer.patch; want fail viewer "${viewer[@]}"; git apply try/viewer.patch
want pass viewer-with-it "${viewer[@]}"
model=$RUNNER_TEMP/starter-model
want pass starter-model-build node examples/starter/build-model.mjs --output "$model" --offline
sed -i.kept 's/EditorState::Validation if evidence\["submitted"\] == false =>/EditorState::Validation =>/' "$model/model/src/lib.rs"
cmp -s "$model/model/src/lib.rs.kept" "$model/model/src/lib.rs" && say "BAD the condition was not taken out"
want fail starter-model cargo test --offline --manifest-path "$model/model/Cargo.toml" --target-dir "$model/target"

branch claude/cursor-guide cursor && ln -s "$PWD/node_modules" "$RUNNER_TEMP/cursor/node_modules"
want pass cursor-guide node try/cursor/try-guide.mjs . "$RUNNER_TEMP/cursor/packages/runtime/src/index.mjs"
sed 's/^/TRY     /' "$RUNNER_TEMP/cursor-guide.txt"
branch claude/library-refresh libraries
for path in github/engine roots-demo/engine roots/checkin; do
  want pass "libraries-${path//\//-}" env -C "$RUNNER_TEMP/libraries" cargo test --locked --manifest-path integrations/$path/Cargo.toml --target-dir "$RUNNER_TEMP/libraries-target"
done
say "status afterwards [$(git status --short)]"
exit 0
