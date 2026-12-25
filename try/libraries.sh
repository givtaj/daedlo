#!/bin/bash
# On a Mac of GitHub's: build and test every engine that a refreshed lock file covers, with exactly that lock file.
set -u
export CARGO_TERM_COLOR=never; bad=0
step() {
  local name=$1 s=$SECONDS out got; shift
  out=$("$@" 2>&1 < /dev/null); got=$?
  echo "TRY $name: exit $got after $((SECONDS - s)) s; $(printf '%s\n' "$out" | awk '/^test result/ {p+=$4; f+=$6} END {printf "%d passed, %d failed", p, f}')"
  [ $got = 0 ] || { bad=1; printf '%s\n' "$out" | tail -40; }
}
echo "TRY commit $(git rev-parse HEAD), macOS $(sw_vers -productVersion) $(uname -m), $(rustc --version), node $(node --version)"
for dir in . integrations/swagger/engine integrations/github/engine integrations/roots-demo/engine integrations/roots/checkin; do
  all=(); [ $dir = . ] && all=(--workspace)
  echo "TRY $dir uses $(cargo tree --locked --manifest-path $dir/Cargo.toml ${all[@]+"${all[@]}"} --prefix none | grep -oE '^(itoa|libc|memchr|serde|serde_core|serde_derive|serde_json|syn|unicode-ident) v[0-9.]+' | sort -u | tr '\n' ' ')"
  step "$dir" cargo test --locked --manifest-path $dir/Cargo.toml ${all[@]+"${all[@]}"}
done
step "npm run check" npm run check
[ -z "$(git status --porcelain)" ] && echo "TRY no file changed" || { bad=1; echo "TRY changed files:"; git status --short; }
[ $bad = 0 ] && echo "TRY RESULT PASS" || { echo "TRY RESULT FAIL"; exit 1; }
