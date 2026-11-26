"""Converter tests for tools/make_revenue_js.py.  Fictional fixture accounts only; real CSVs never enter the repo."""
import csv, hashlib, io, json, os, pathlib, re, shutil, subprocess, sys, tempfile

HERE = pathlib.Path(__file__).resolve().parent
TOOL = HERE.parent / "tools" / "make_revenue_js.py"
ACC = HERE / "fixtures/example-revenue-potential.csv"
PROJ = HERE / "fixtures/example-revenue-potential-projects.csv"
ok = True

def check(c, m):
    global ok
    print(("PASS " if c else "FAIL ") + m)
    ok = ok and c

def run(*args):
    return subprocess.run([sys.executable, str(TOOL), *[str(a) for a in args]], capture_output=True, text=True)

def copy_fixtures(tmp):
    acc, proj = tmp / "revenue-potential.csv", tmp / "revenue-potential-projects.csv"
    shutil.copy(ACC, acc)
    shutil.copy(PROJ, proj)
    os.utime(acc, (1700000000, 1700000000))
    os.utime(proj, (1700000000, 1700000000))
    return acc, proj

def rewrite(src, header, rows):
    with open(src, "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(header)
        w.writerows(rows)

def read_acc():
    with open(ACC, newline="", encoding="utf-8") as f:
        r = csv.DictReader(f)
        return list(r.fieldnames), [[row[c] for c in r.fieldnames] for row in r]

def read_proj():
    with open(PROJ, newline="", encoding="utf-8") as f:
        r = csv.DictReader(f)
        return list(r.fieldnames), [[row[c] for c in r.fieldnames] for row in r]

tmp = pathlib.Path(tempfile.mkdtemp())
acc, proj = copy_fixtures(tmp)
before_acc = (hashlib.sha256(acc.read_bytes()).hexdigest(), acc.stat().st_mtime, acc.stat().st_size)
before_proj = (hashlib.sha256(proj.read_bytes()).hexdigest(), proj.stat().st_mtime, proj.stat().st_size)
out = tmp / "Data" / "revenue-potential.js"

r = run(acc, proj, out)
check(r.returncode == 0, f"runs on fixture CSVs ({(r.stdout or r.stderr).strip()})")
after_acc = (hashlib.sha256(acc.read_bytes()).hexdigest(), acc.stat().st_mtime, acc.stat().st_size)
after_proj = (hashlib.sha256(proj.read_bytes()).hexdigest(), proj.stat().st_mtime, proj.stat().st_size)
check(before_acc == after_acc, "accounts CSV unchanged (hash, mtime, size)")
check(before_proj == after_proj, "projects CSV unchanged (hash, mtime, size)")
js = out.read_text(encoding="utf-8") if out.exists() else ""
m = re.match(r"/\*.*?\*/\nwindow\.DASH_REVENUE_POTENTIAL = ([\s\S]*);\n$", js)
check(bool(m), "output is window.DASH_REVENUE_POTENTIAL = {...};")
data = json.loads(m.group(1)) if m else {}
check(len(data.get("accounts") or []) == 3, f"3 fictional accounts kept ({len(data.get('accounts') or [])})")
check(len(data.get("projects") or []) == 4, f"4 fictional projects kept ({len(data.get('projects') or [])})")
names = [a["account"] for a in data.get("accounts") or []]
check(names == ["Northwind DC", "Contoso Fab", "Adventure Works"], "fixture account names only")
aw = next((a for a in data.get("accounts") or [] if a["account"] == "Adventure Works"), None)
check(aw is not None and aw["plan_slug"] == "", "empty plan_slug kept for no-plan account")
east = next((p for p in data.get("projects") or [] if p["project"] == "Example Campus East"), None)
check(bool(east) and east["source"].startswith("https://") and "Example News" in east["source"],
      "https source with a trailing note is accepted")
check("Do not commit" in js, "generated file warns not to commit")
check(not list(out.parent.glob("*.tmp")), "no temp files left (atomic write)")

# Refusals
r2 = run(acc, proj, acc)
check(r2.returncode != 0 and hashlib.sha256(acc.read_bytes()).hexdigest() == before_acc[0],
      "refuses to write over a source CSV")
r3 = run(acc, proj, tmp / "x.md")
check(r3.returncode != 0 and not (tmp / "x.md").exists(), "refuses non-.js output")

# Validation failures: start from a fresh copy each time
def expect_fail(mutator, needle, label):
    tdir = pathlib.Path(tempfile.mkdtemp(dir=tmp))
    a, p = copy_fixtures(tdir)
    mutator(a, p)
    o = tdir / "out.js"
    rr = run(a, p, o)
    text = (rr.stderr or "") + (rr.stdout or "")
    good = rr.returncode != 0 and needle in text and not o.exists()
    check(good, f"fails on {label}" + ("" if good else f" (rc={rr.returncode}, out={text.strip()!r})"))

ah, arows = read_acc()
ph, prows = read_proj()

def acc_set(row_i, col, val):
    def mut(a, p):
        rows = [r[:] for r in arows]
        rows[row_i][ah.index(col)] = val
        rewrite(a, ah, rows)
    return mut

def proj_set(row_i, col, val):
    def mut(a, p):
        rows = [r[:] for r in prows]
        rows[row_i][ph.index(col)] = val
        rewrite(p, ph, rows)
    return mut

def acc_header(drop=None, extra=None):
    def mut(a, p):
        cols = [c for c in ah if c != drop] + ([extra] if extra else [])
        rows = []
        for r in arows:
            d = dict(zip(ah, r))
            if extra:
                d[extra] = "x"
            rows.append([d.get(c, "") for c in cols])
        rewrite(a, cols, rows)
    return mut

expect_fail(acc_header(drop="revenue_tier"), "missing required column", "missing required column")
expect_fail(acc_header(extra="bonus"), "unexpected column", "unexpected column")
expect_fail(acc_set(0, "revenue_tier", "Tier 4"), "revenue_tier", "invalid revenue_tier")
expect_fail(acc_set(0, "estimate", "no"), "estimate", "estimate not yes")
expect_fail(acc_set(0, "as_of", "2026-02-30"), "as_of", "impossible as_of date")
expect_fail(acc_set(0, "as_of", "11/01/2026"), "as_of", "non-ISO as_of date")
expect_fail(acc_set(0, "capturable_low_usd", "-1"), "capturable_low_usd", "negative integer")
expect_fail(acc_set(0, "projects", "1.5"), "projects", "non-integer")
expect_fail(acc_set(0, "addressable_low_usd", "20000000"), "addressable_low_usd", "addressable low > high")
expect_fail(acc_set(0, "capturable_low_usd", "8000000"), "capturable_low_usd", "capturable low > high")
expect_fail(acc_set(0, "share_low", "0.9"), "share_low", "share_low > share_high")
expect_fail(acc_set(0, "share_high", "1.2"), "share_high", "share_high > 1")
expect_fail(proj_set(0, "source", "http://example.com/x"), "source", "http source (not https)")
expect_fail(proj_set(0, "source", "example.com/x"), "source", "source without https://")
expect_fail(proj_set(0, "source", ""), "source", "empty source")
expect_fail(proj_set(0, "mw", ""), "mw or capex_usd", "project with neither mw nor capex")
expect_fail(proj_set(0, "addressable_high_usd", "1"), "addressable", "project addressable low > high")
expect_fail(proj_set(0, "basis", chr(36) + "7B announced"), "dollar figures are not allowed in text fields", "currency symbol in basis")

# The converter uses js/rules.js hasMoney, so "7 billion USD" (no currency symbol, multiplier
# between the number and the code) is rejected here and by DASH.revenue.load().
PHRASE = "7 billion USD"
expect_fail(proj_set(0, "basis", PHRASE), "dollar figures are not allowed in text fields", 'basis containing "7 billion USD" (converter)')

ROOT = HERE.parent
hm = subprocess.run(["node", str(ROOT / "tools/has_money.js")], input=json.dumps([PHRASE]), capture_output=True, text=True, cwd=str(ROOT))
check(hm.returncode == 0 and json.loads(hm.stdout) == [True], 'js/rules.js hasMoney flags "7 billion USD"')

# Load the already-converted fixture feed and set the same basis.
m = re.search(r"window\.DASH_REVENUE_POTENTIAL = ([\s\S]*);\n$", out.read_text())
raw = json.loads(m.group(1))
raw["projects"][0]["basis"] = PHRASE
load_js = r"""
const fs = require("fs");
const path = require("path");
const root = process.cwd();
require(path.join(root, "js/rules.js"));
require(path.join(root, "js/revenue.js"));
const RV = globalThis.DASH.revenue;
const raw = JSON.parse(fs.readFileSync(0, "utf8"));
try { RV.load(raw); process.stderr.write("load unexpectedly succeeded\n"); process.exit(2); }
catch (e) {
  process.stdout.write(e.message + "\n");
  process.exit(/basis: dollar figures are not allowed in text fields/.test(e.message) ? 0 : 1);
}
"""
lr = subprocess.run(["node", "-e", load_js], input=json.dumps(raw), capture_output=True, text=True, cwd=str(ROOT))
check(lr.returncode == 0 and "dollar figures are not allowed in text fields" in (lr.stdout or ""),
      'DASH.revenue.load() refuses a basis containing "7 billion USD"' + ("" if lr.returncode == 0 else f" (rc={lr.returncode}, out={(lr.stdout or '') + (lr.stderr or '')!r})"))

# Header row and numeric *_usd values are skipped: the fixture convert already succeeded
# with *_usd column names in the header and integer *_usd cells (including an 8-digit fab capex).
check(r.returncode == 0 and "fab_capex_usd" in ACC.read_text() and any("8000000000" in row for row in arows),
      "fixture convert keeps *_usd headers and numeric *_usd values")


# L5: non-UTF-8 input is a file:line error, not a traceback
bad_enc = tmp / "latin1.csv"
# Two UTF-8 header/data lines, then a latin-1 byte on line 3.
bad_enc.write_bytes(ACC.read_bytes().splitlines(True)[0] + ACC.read_bytes().splitlines(True)[1] + "Northwind,ok,".encode("utf-8") + bytes([0xff, 0xfe]) + b"\n")
r_enc = run(bad_enc, proj, tmp / "Data" / "bad.js")
check(r_enc.returncode != 0 and "Traceback" not in (r_enc.stderr or "") + (r_enc.stdout or "")
      and "latin1.csv:3: not UTF-8" in (r_enc.stderr or "") + (r_enc.stdout or ""),
      "non-UTF-8 CSV is reported as file:line, not a traceback")

# L2: refuse a tracked repo path; allow an output outside the repo
app_js = ROOT / "js" / "app.js"
app_before = hashlib.sha256(app_js.read_bytes()).hexdigest()
r_tr = run(acc, proj, app_js)
app_after = hashlib.sha256(app_js.read_bytes()).hexdigest()
check(r_tr.returncode != 0 and "not gitignored" in (r_tr.stderr or "") + (r_tr.stdout or "") and app_before == app_after,
      "refuses to write over a tracked repo file and leaves it unchanged")

outside = pathlib.Path(tempfile.mkdtemp()) / "revenue-potential.js"
r_out = run(acc, proj, outside)
check(r_out.returncode == 0 and outside.exists() and "DASH_REVENUE_POTENTIAL" in outside.read_text(),
      "allows a .js output outside the repo")
outside.unlink()
outside.parent.rmdir()

shutil.rmtree(tmp)
print("test_make_revenue_js", "PASS" if ok else "FAIL")
raise SystemExit(0 if ok else 1)
