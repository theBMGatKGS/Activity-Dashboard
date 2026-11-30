#!/usr/bin/env python3
"""T15 scans every text-like file type (QA R2-L3).  A FICTIONAL term is put in a temp tree, in one file per type, and T15 must flag each one."""
import os, pathlib, shutil, sys, tempfile
HERE = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
os.environ.pop("DASH_RELEASE", None); os.environ.pop("DASH_DENYLIST", None)
import check_no_real_data as t15, denylist_match as D
failed = 0
def check(c, m):
    global failed
    print(("ok   " if c else "FAIL ") + m); failed += 0 if c else 1
ex, sb = D.forms_of("Zorblax")
t15.MATCHER = D.Matcher(exact={D.hid(x) for x in ex}, sub={D.hid(x) for x in sb}, edge={D.hid(x) for x in D.edge_forms(ex)}, lens={len(x) for x in sb})
NAMES = [".gitignore", "a.xml", "a.yml", "a.yaml", "a.mjs", "a.cjs", "a.ts", "a.js.map", "a.jsonl", "a.htm", "a.html", "a.svg", "a.webmanifest", "a.txt", "a.md", "a.js", "a.css", "a.json", "a.csv", "a.py", "a.sh", "LICENSE"]
tmp = pathlib.Path(tempfile.mkdtemp(prefix="t15-types-"))
try:
    for n in NAMES: (tmp / n).write_text("# note\nzorblax\n")
    (tmp / ".gitignore").write_text("# note\nzorblax\n")   # a pattern line that is itself a name
    bad = t15.scan(tmp)
    for n in NAMES:
        check(any(b.startswith(n + ": denylisted form id") for b in bad), f"T15 flags a fictional term in {n}")
finally:
    shutil.rmtree(tmp, ignore_errors=True)
# In a git work tree T15 scans what could be committed: tracked files and untracked files that are not ignored.  Ignored scratch is out of scope; a force-added ignored file is scanned.
import subprocess
g = pathlib.Path(tempfile.mkdtemp(prefix="t15-git-"))
try:
    run = lambda *a: subprocess.run(["git", "-C", str(g), *a], capture_output=True, check=True)
    run("init", "-q"); (g / ".gitignore").write_text("scratch/\nignored.txt\n"); (g / "scratch").mkdir()
    (g / "scratch" / "n.md").write_text("zorblax\n"); (g / "ignored.txt").write_text("zorblax\n"); (g / "forced.log.txt").write_text("fine\n")
    (g / "new.md").write_text("zorblax\n"); (g / "ok.md").write_text("nothing here\n")
    bad = t15.scan(g)
    check(any(b.startswith("new.md:") for b in bad), "git tree: an untracked, not-ignored file is scanned")
    check(not any(b.startswith(("scratch/", "ignored.txt")) for b in bad), "git tree: ignored files are out of scope")
    run("add", "-f", "ignored.txt"); bad = t15.scan(g)
    check(any(b.startswith("ignored.txt:") for b in bad), "git tree: a force-added ignored file is scanned")
finally:
    shutil.rmtree(g, ignore_errors=True)
print("t15_filetypes:", "PASS" if not failed else f"FAIL ({failed})"); raise SystemExit(1 if failed else 0)
