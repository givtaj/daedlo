#!/bin/bash
# Follow the install guide of Universal on a clean Mac, block by block, as a new user does. Result lines start with "TRY".
#   ahead: the release is not out. Its nine files are made from the frozen commit, and only this copy has its tag.
#   live:  every command as the guide has it, and then the same for the website's page. F is then the head of the page's pull request.
set -u
SOURCE=$PWD; GUIDE=$SOURCE/docs/universal-alpha8-release.md; PAGE=$SOURCE/website/public/docs/universal.html
stop() { echo "TRY RESULT FAIL: $*"; exit 1; }
[ "$(git rev-parse HEAD)" = "$F" ] && [ -z "$(git status --porcelain)" ] || stop "the source is not the clean frozen commit"
# Every command block of the guide or the page, in its order, as one script for one shell.
cat > "$RUNNER_TEMP/blocks.py" <<'PY'
import html, re, sys
kind, source, target = sys.argv[1:]
text = open(source, encoding="utf-8").read()
if kind == "guide":
    blocks = re.findall(r"^```sh\n(.*?)^```$", text, re.S | re.M)
    assert "CURRENT_WORKSPACE" in blocks[-1], "the last block is not the template with names to fill in"
    blocks = blocks[:-1]
else:
    blocks = [html.unescape(b) + "\n" for b in re.findall(r'<pre data-step="[a-z]+"><code>(.*?)</code></pre>', text, re.S)]
with open(target, "w", encoding="utf-8") as out:
    for number, block in enumerate(blocks, 1):
        out.write("echo 'TRY %s, block %d of %d'\n%s" % (kind, number, len(blocks), block))
    out.write('echo "TRY $(shasum -a 256 "$release_dir"/daedlo-universal-0.1.0-alpha.8.tgz | cut -d " " -f 1)"\n')
PY
follow() { # follow guide|page SCRIPT: run it in an empty folder
  local log=$RUNNER_TEMP/$1.log code
  cd "$(mktemp -d "$RUNNER_TEMP/user.XXXXXX")" || stop "no folder"
  bash -e "$2" > "$log" 2>&1; code=$?
  grep -E '^TRY |: OK$|"(attemptedWrites|serverWrites|savedRows|readbackText|historyComplete)"|^Daedlo Universal|^Restored history matches' "$log" | sed 's/^TRY //; s/^/TRY   /'
  [ $code -eq 0 ] || { tail -60 "$log"; stop "a command of the $1 failed with $code"; }
}
python3 -I "$RUNNER_TEMP/blocks.py" guide "$GUIDE" "$RUNNER_TEMP/guide.sh" || stop "the guide's blocks"
if [ "$MODE" = ahead ]; then
  KIT=$RUNNER_TEMP/kit
  git fetch -q --depth=1 --no-tags origin dddcecc37a7b5823c3d46b260b2b2fb73bd55679 || stop "the published recorder's source"
  curl --proto '=https' -fsSL https://daedlo.com/downloads/0.1.4-alpha.9/daedlo-0.1.4-alpha.9.zip -o "$RUNNER_TEMP/engine.zip" || stop "the engine kit"
  node scripts/release/universal.mjs --output "$RUNNER_TEMP/pack" || stop "packing"
  node scripts/release/universal-public.mjs --packages "$RUNNER_TEMP/pack" --engine-kit "$RUNNER_TEMP/engine.zip" --output "$KIT" > /dev/null || stop "staging"
  git tag universal-v0.1.0-alpha.8
  python3 -I - "$RUNNER_TEMP/guide.sh" "$KIT" "$SOURCE" <<'PY' || stop "the guide has other words"
import sys
path, kit, source = sys.argv[1:]; text = open(path).read()
for old, new in (("curl --proto '=https' --fail --show-error --location \"$base/$asset\" --output \"$asset\"", 'cp "%s/$asset" "$asset"' % kit),
                 ("https://github.com/givtaj/daedlo.git", "file://" + source)):
    assert text.count(old) == 1, old
    text = text.replace(old, new)
open(path, "w").write(text)
PY
fi
follow guide "$RUNNER_TEMP/guide.sh"
[ "$(shasum -a 256 SHA256SUMS | cut -d ' ' -f 1)" = "$SUMS" ] || stop "the nine files are not the expected ones"
if [ "$MODE" = live ]; then
  python3 -I "$RUNNER_TEMP/blocks.py" page "$PAGE" "$RUNNER_TEMP/page.sh" || stop "the page's blocks"
  follow page "$RUNNER_TEMP/page.sh"
fi
echo "TRY RESULT PASS: $MODE, macOS $(sw_vers -productVersion) $(uname -m), node $(node -v), $(rustc --version)"
