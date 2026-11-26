#!/usr/bin/env python3
"""Box-side: convert revenue-potential CSVs into Data/revenue-potential.js for Activity Dashboard.

Usage: python3 tools/make_revenue_js.py [accounts.csv] [projects.csv] [out.js]
  defaults: <dashboard>/Data/revenue-potential.csv
            <dashboard>/Data/revenue-potential-projects.csv
            <dashboard>/Data/revenue-potential.js

- Opens the CSVs read-only and never modifies, moves, or rewrites them.
- Validates required columns, tiers, estimate=yes, real as_of dates, non-negative
  integers, low <= high, share_low <= share_high <= 1, and that each project source
  starts with https:// (a trailing note after the URL is allowed).
- Rejects dollar figures in text fields with the same rule as js/rules.js hasMoney
  (via tools/has_money.js).  The header row and numeric *_usd values are not checked.
- Writes window.DASH_REVENUE_POTENTIAL = {...}; atomically (tmp file + rename).
  The output is git-ignored and must never be committed (it carries dollar estimates).
- Refuses to write over a source CSV, to an output that isn't a .js file, or to a
  path inside this repo that git does not ignore.
- The dashboard reads the encrypted twin (revenue-potential.js.enc, purpose revenue)
  from an unlocked Data folder.  Drop the plaintext .js into that folder on a
  computer that already has the passphrase; the next sync encrypts it and deletes
  the plaintext.  Do not put the data passphrase on the box.
- Fails loudly on any violation (file:line and field in the message).
"""
import csv, datetime, io, json, os, pathlib, re, subprocess, sys, tempfile

DASH = pathlib.Path(__file__).resolve().parents[1]
TIERS = {"Tier 1", "Tier 2", "Tier 3"}
INT_RE = re.compile(r"0|[1-9]\d*")
DATE_RE = re.compile(r"\d{4}-\d{2}-\d{2}")
SHARE_RE = re.compile(r"(?:0(?:\.\d+)?|1(?:\.0+)?)")
HAS_MONEY_JS = pathlib.Path(__file__).resolve().parent / "has_money.js"

ACCOUNT_COLS = [
    "account", "slug", "plan_slug", "revenue_tier", "relationship", "projects",
    "mw", "fab_capex_usd", "addressable_low_usd", "addressable_high_usd",
    "share_low", "share_high", "capturable_low_usd", "capturable_high_usd", "capturable_mid_usd",
    "estimate", "as_of",
]
PROJECT_COLS = [
    "account", "project", "location", "mw", "capex_usd", "basis", "status_timing",
    "addressable_low_usd", "addressable_high_usd", "source",
]
ACCOUNT_INT = [
    "projects", "mw", "fab_capex_usd", "addressable_low_usd", "addressable_high_usd",
    "capturable_low_usd", "capturable_high_usd", "capturable_mid_usd",
]
# mw and fab capex may be blank when that row is the other kind (MW vs fab).
ACCOUNT_INT_OPTIONAL = {"mw", "fab_capex_usd"}
PROJECT_INT = ["mw", "capex_usd", "addressable_low_usd", "addressable_high_usd"]
PROJECT_INT_OPTIONAL = {"mw", "capex_usd"}
ACCOUNT_TEXT = ["account", "slug", "plan_slug", "revenue_tier", "relationship", "estimate", "as_of"]
PROJECT_TEXT = ["account", "project", "location", "basis", "status_timing", "source"]
# plan_slug may be empty (no plan yet).  location, basis, and status_timing may be blank.
ACCOUNT_TEXT_OPTIONAL = {"plan_slug"}
PROJECT_TEXT_OPTIONAL = {"location", "basis", "status_timing"}


class RevenueError(SystemExit):
    pass


def fail(msg):
    raise RevenueError(msg)


def loc(path, line, field=None):
    base = f"{pathlib.Path(path).name}:{line}"
    return f"{base} {field}" if field else base


def read_rows(path, required):
    path = pathlib.Path(path)
    if not path.exists():
        fail(f"no revenue CSV at {path}")
    raw = path.read_bytes()
    if raw.startswith(b"\xef\xbb\xbf"):
        raw = raw[3:]
    try:
        text = raw.decode("utf-8")
    except UnicodeDecodeError as e:
        line = raw.count(b"\n", 0, e.start) + 1
        fail(f"{path.name}:{line}: not UTF-8 ({e.reason})")
    reader = csv.DictReader(io.StringIO(text))
    if reader.fieldnames is None:
        fail(f"{path.name}: missing header row")
    got = [c.strip() for c in reader.fieldnames]
    missing = [c for c in required if c not in got]
    if missing:
        fail(f"{path.name}: missing required column(s): {', '.join(missing)}")
    extra = [c for c in got if c not in required and c != ""]
    if extra:
        fail(f"{path.name}: unexpected column(s): {', '.join(extra)}")
    rows = []
    for i, raw in enumerate(reader, start=2):
        if raw is None or all((v or "").strip() == "" for (k, v) in raw.items() if k is not None):
            continue
        if None in raw and any((v or "").strip() for v in (raw[None] if isinstance(raw[None], list) else [raw[None]])):
            fail(f"{path.name}:{i}: too many fields (unquoted comma in a value?)")
        row = {k: (raw.get(k) or "").strip() for k in required}
        rows.append((i, row))
    if not rows:
        fail(f"{path.name}: no data rows")
    return rows



def has_money_batch(values):
    """Return a bool for each value, using js/rules.js hasMoney via tools/has_money.js."""
    if not values:
        return []
    try:
        proc = subprocess.run(
            ["node", str(HAS_MONEY_JS)],
            input=json.dumps(list(values), ensure_ascii=False),
            capture_output=True, text=True, cwd=str(DASH),
        )
    except FileNotFoundError:
        fail("node is required to apply js/rules.js hasMoney (tools/has_money.js)")
    if proc.returncode != 0:
        err = (proc.stderr or proc.stdout or "node failed").strip()
        fail("could not run js/rules.js hasMoney: " + err)
    try:
        out = json.loads(proc.stdout)
    except json.JSONDecodeError:
        fail("could not run js/rules.js hasMoney: tools/has_money.js returned invalid JSON")
    if not isinstance(out, list) or len(out) != len(values):
        fail("could not run js/rules.js hasMoney: unexpected result length")
    return [bool(x) for x in out]


def reject_text_money(rows, path, fields, optional):
    """Check data-row text fields only.  The header is never passed in (DictReader
    already consumed it), and numeric *_usd / other non-text columns are not in fields."""
    texts, places = [], []
    for line, row in rows:
        for f in fields:
            val = row[f]
            if val == "" and f not in optional:
                fail(f"{loc(path, line, f)} is required")
            if val:
                texts.append(val)
                places.append((line, f))
    hits = has_money_batch(texts)
    for hit, (line, f) in zip(hits, places):
        if hit:
            fail(f"{loc(path, line, f)}: dollar figures are not allowed in text fields")


def parse_int(val, path, line, field, optional=False):
    if val == "":
        if optional:
            return None
        fail(f"{loc(path, line, field)} is required and must be a non-negative integer")
    if not INT_RE.fullmatch(val):
        fail(f"{loc(path, line, field)} must be a non-negative integer, got {val!r}")
    return int(val)


def parse_share(val, path, line, field):
    if val == "" or not SHARE_RE.fullmatch(val):
        fail(f"{loc(path, line, field)} must be a number from 0 to 1 inclusive, got {val!r}")
    return float(val)


def parse_date(val, path, line, field):
    if not DATE_RE.fullmatch(val):
        fail(f"{loc(path, line, field)} must be a real YYYY-MM-DD date, got {val!r}")
    try:
        d = datetime.date.fromisoformat(val)
    except ValueError:
        fail(f"{loc(path, line, field)} must be a real YYYY-MM-DD date, got {val!r}")
    if d.isoformat() != val:
        fail(f"{loc(path, line, field)} must be a real YYYY-MM-DD date, got {val!r}")
    return val


def check_pair(lo, hi, path, line, lo_name, hi_name):
    if lo is None or hi is None:
        return
    if lo > hi:
        fail(f"{loc(path, line)}: {lo_name} ({lo}) must be <= {hi_name} ({hi})")


def validate_accounts(path):
    out = []
    rows = read_rows(path, ACCOUNT_COLS)
    reject_text_money(rows, path, ACCOUNT_TEXT, ACCOUNT_TEXT_OPTIONAL)
    for line, row in rows:
        if row["revenue_tier"] not in TIERS:
            fail(f"{loc(path, line, 'revenue_tier')} must be Tier 1, Tier 2, or Tier 3, got {row['revenue_tier']!r}")
        if row["estimate"] != "yes":
            fail(f"{loc(path, line, 'estimate')} must be 'yes', got {row['estimate']!r}")
        rec = {f: row[f] for f in ACCOUNT_TEXT}
        rec["as_of"] = parse_date(row["as_of"], path, line, "as_of")
        for f in ACCOUNT_INT:
            rec[f] = parse_int(row[f], path, line, f, optional=f in ACCOUNT_INT_OPTIONAL)
        rec["share_low"] = parse_share(row["share_low"], path, line, "share_low")
        rec["share_high"] = parse_share(row["share_high"], path, line, "share_high")
        if rec["share_low"] > rec["share_high"]:
            fail(f"{loc(path, line)}: share_low ({rec['share_low']}) must be <= share_high ({rec['share_high']})")
        if rec["share_high"] > 1:
            fail(f"{loc(path, line, 'share_high')} must be <= 1, got {rec['share_high']}")
        check_pair(rec["addressable_low_usd"], rec["addressable_high_usd"], path, line,
                   "addressable_low_usd", "addressable_high_usd")
        check_pair(rec["capturable_low_usd"], rec["capturable_high_usd"], path, line, "capturable_low_usd", "capturable_high_usd")
        out.append(rec)
    return out


def validate_projects(path):
    out = []
    rows = read_rows(path, PROJECT_COLS)
    reject_text_money(rows, path, PROJECT_TEXT, PROJECT_TEXT_OPTIONAL)
    for line, row in rows:
        if not row["source"].startswith("https://"):
            fail(f"{loc(path, line, 'source')} must start with https://, got {row['source']!r}")
        rec = {f: row[f] for f in PROJECT_TEXT}
        for f in PROJECT_INT:
            rec[f] = parse_int(row[f], path, line, f, optional=f in PROJECT_INT_OPTIONAL)
        if rec["mw"] is None and rec["capex_usd"] is None:
            fail(f"{loc(path, line)}: mw or capex_usd is required")
        check_pair(rec["addressable_low_usd"], rec["addressable_high_usd"], path, line,
                   "addressable_low_usd", "addressable_high_usd")
        out.append(rec)
    return out


def build_payload(accounts, projects, acc_src, proj_src, generated_at=None):
    when = generated_at or datetime.datetime.now().astimezone().isoformat(timespec="seconds")
    return {
        "generated_at": when,
        "source": [pathlib.Path(acc_src).name, pathlib.Path(proj_src).name],
        "accounts": accounts,
        "projects": projects,
    }


def render(payload, acc_name, proj_name):
    body = (
        "/* Generated by tools/make_revenue_js.py from "
        + acc_name + " and " + proj_name
        + " - estimates from public data.  Do not edit.  Do not commit. */\n"
        "window.DASH_REVENUE_POTENTIAL = "
        + json.dumps(payload, ensure_ascii=False, indent=1).replace("</", "<\\/")
        + ";\n"
    )
    return body


def write_atomic(out, body):
    out = pathlib.Path(out)
    out.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(prefix=".revenue-potential.", suffix=".tmp", dir=str(out.parent))
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            f.write(body)
        os.replace(tmp, out)
    except Exception:
        try:
            os.unlink(tmp)
        except OSError:
            pass
        raise


def convert(acc_src, proj_src, out):
    accounts = validate_accounts(acc_src)
    projects = validate_projects(proj_src)
    payload = build_payload(accounts, projects, acc_src, proj_src)
    write_atomic(out, render(payload, pathlib.Path(acc_src).name, pathlib.Path(proj_src).name))
    return payload



def output_is_allowed(out):
    """Refuse to write a feed into the git repo unless gitignore covers the path.
    Paths outside the repo (box-only output) are allowed."""
    out = pathlib.Path(out).resolve()
    repo = DASH.resolve()
    try:
        out.relative_to(repo)
    except ValueError:
        return True
    try:
        r = subprocess.run(
            ["git", "-C", str(repo), "check-ignore", "-q", "--", str(out)],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
    except OSError as e:
        fail(f"refusing to write {out}: cannot run git check-ignore ({e})")
    return r.returncode == 0


def main(argv):
    acc = pathlib.Path(argv[1]) if len(argv) > 1 else DASH / "Data" / "revenue-potential.csv"
    proj = pathlib.Path(argv[2]) if len(argv) > 2 else DASH / "Data" / "revenue-potential-projects.csv"
    out = pathlib.Path(argv[3]) if len(argv) > 3 else DASH / "Data" / "revenue-potential.js"
    if out.suffix != ".js" or out.resolve() in {acc.resolve(), proj.resolve()}:
        fail(f"refusing to write {out}: output must be a .js file different from the source")
    if not output_is_allowed(out):
        fail(f"refusing to write {out}: output path is inside the repo and is not gitignored")
    payload = convert(acc, proj, out)
    print(
        f"wrote {out}: {len(payload['accounts'])} account(s), {len(payload['projects'])} project(s)"
    )


if __name__ == "__main__":
    try:
        main(sys.argv)
    except RevenueError as e:
        print(str(e) or e, file=sys.stderr)
        raise SystemExit(1)
