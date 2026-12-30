#!/usr/bin/env python3
"""Types a newcomer's lines into a real terminal, as a person would, and keeps what each one took and printed.

terminal.py LINES OUT SECOND SHELL...
  LINES   the file with the lines, in order
  OUT     the folder for what comes out
  SECOND  how to run a command as if in a second terminal of the same machine
  SHELL   the command that opens the first terminal
"""
import fcntl, os, pty, re, select, shlex, struct, subprocess, sys, termios, time

lines_file, out, second, *shell = sys.argv[1:]
here = os.path.dirname(os.path.abspath(__file__))
os.makedirs(out, exist_ok=True)

ESCAPES = re.compile(r"\x1b\[[0-9;?<=>]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[()#][A-Z0-9]|\x1b[=>78cM]")
PROMPT = re.compile(r"READY\[(\d+)\] $")
VIEWER = re.compile(r"^Daedlo monitor: (http\S+)", re.M)
MODEL = re.compile(r"^Model: .*", re.M)
QUESTION = re.compile(r"just press enter[\s\S]*\n>\s*$")  # rustup's one question


def plain(text):
    text = ESCAPES.sub("", text).replace("\r\n", "\n")
    return "\n".join(line.rstrip("\r").rsplit("\r", 1)[-1] for line in text.split("\n"))


pid, fd = pty.fork()
if pid == 0:
    os.execvp(shell[0], shell)
fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack("HHHH", 50, 200, 0, 0))
raw = b""


def wait(start, limit, *patterns):
    """Reads until one of the patterns is there. Returns its number and match, or None at the limit."""
    global raw
    until = time.monotonic() + limit
    asked = False
    while time.monotonic() < until:
        if select.select([fd], [], [], 0.5)[0]:
            try:
                raw += os.read(fd, 65536)
            except OSError:
                return None
            continue
        now = plain(raw[start:].decode("utf-8", "replace"))
        if QUESTION.search(now) and not asked:
            asked = True
            os.write(fd, b"\r")
            continue
        for number, pattern in enumerate(patterns):
            match = pattern.search(now)
            if match:
                return number, match, now
    return None


def show(text, most=45):
    rows = [row for row in text.split("\n") if row.strip()]
    if len(rows) > most:
        rows = rows[:12] + [f"... {len(rows) - most} more lines ..."] + rows[12 - most:]
    print("\n".join("   " + row[:220] for row in rows), flush=True)


def other(command):
    """What the same command says in a second terminal."""
    done = subprocess.run(shlex.split(second) + [command], capture_output=True, text=True, timeout=60)
    return done.returncode, done.stdout + done.stderr


print("=== What this machine has before\n" + other(
    'for t in git curl cc node npm cargo rustup; do echo "$t: $(command -v $t || echo none)"; done; echo "home: $(ls -A ~ | tr "\\n" " ")"')[1], flush=True)
begun = time.monotonic()
opened = wait(0, 120, re.compile(r"[$%#] $"))
os.write(fd, b" PROMPT='READY[%?] '\r" if "zsh" in " ".join(shell) else b" PS1='READY[$?] '\r")
if not opened or not wait(0, 30, PROMPT):
    print(plain(raw.decode("utf-8", "replace"))); sys.exit("The terminal did not open.")

table, reached = [], None
only_if_failed = False
for line in open(lines_file).read().splitlines():
    if line.startswith("#"):
        if reached:
            break
        only_if_failed = True
        print(f"\n=== {line[2:]}", flush=True)
        continue
    print(f"\n$ {line}", flush=True)
    start, since = len(raw), time.monotonic()
    os.write(fd, line.encode() + b"\r")
    time.sleep(0.3)
    sample = "sample:save" in line
    hit = wait(start, 1200, PROMPT, *([MODEL] if sample else []))
    took = time.monotonic() - since
    text = plain(raw[start:].decode("utf-8", "replace"))
    show(re.sub(r"READY\[\d+\] $", "", text.split("\n", 1)[-1]))
    if not hit:
        print(f"-> no end after {took:.0f} s"); table.append((line, "no end", took)); break
    if hit[0] == 1:
        reached = VIEWER.search(text)
        reports = re.findall(r"^(?:Saved|Rejected) report: (\S.*)$", text, re.M)
        print(f"-> the viewer's address was there after {took:.1f} s"); table.append((line, "viewer", took)); break
    print(f"-> exit {hit[1].group(1)} after {took:.1f} s"); table.append((line, "exit " + hit[1].group(1), took))

if reached:
    url = reached.group(1)
    total = time.monotonic() - begun
    print(f"\n=== The address, opened in this machine's own Chrome: {url}", flush=True)
    print(subprocess.run(["node", here + "/look.mjs", url, out + "/viewer", *filter(None, os.environ.get("PRESS", "").split("|"))],
                         stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True).stdout)
    quoted = " ".join(shlex.quote(path) for path in reports)
    print("=== Both reports, before Ctrl+C\n" + other("ls -l " + quoted)[1])
    for path in reports:
        code, text = other("cat " + shlex.quote(path))
        open(os.path.join(out, os.path.basename(path)), "w").write(text)
    print("=== Ctrl+C", flush=True)
    start, since = len(raw), time.monotonic()
    os.write(fd, b"\x03")
    hit = wait(start, 60, PROMPT)
    show(re.sub(r"READY\[\d+\] $", "", plain(raw[start:].decode("utf-8", "replace"))))
    print(f"-> {'the prompt is back, exit ' + hit[1].group(1) if hit else 'NO PROMPT'} after {time.monotonic() - since:.1f} s")
    answer = subprocess.run(["curl", "-sS", "-m", "5", "-o", "/dev/null", url], capture_output=True, text=True)
    print("the address afterwards:", "still answers" if answer.returncode == 0 else "no answer")
    print("=== Both reports, after Ctrl+C\n" + other("ls -l " + quoted)[1])

print("=== What it takes on the disk\n" + other(
    "cd; du -sh daedlo* .rustup .cargo .nvm .npm .cache/ms-playwright Library/Caches/ms-playwright 2>/dev/null; true")[1])
print("=== The steps")
for line, end, took in table:
    print(f"{took:7.1f} s  {end:8}  {line}")
extra = " with the two extra lines" if only_if_failed else ""
print("\nRESULT: " + (f"the promised result came after {total / 60:.1f} minutes in all{extra}" if reached else "the promised result did not come"))
open(os.path.join(out, "terminal.txt"), "w").write(plain(raw.decode("utf-8", "replace")))
os.close(fd)
