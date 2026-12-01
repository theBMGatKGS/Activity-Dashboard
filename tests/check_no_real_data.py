#!/usr/bin/env python3
"""T15 (plan §5): fail if any file that would be committed contains real-looking data.
Checks: email addresses whose domain isn't a reserved .example domain; phone numbers; currency amounts;
denylisted forms, including those hidden as String.fromCharCode / integer char-code calls or unicode or hex escapes;
domains other than *.example and the two internal-rule domains; people outside the example allowlist in data files.
Git-ignored files (Data/inbox-snapshot.*, Data/notebook-log.js, exports) are skipped: they never get committed."""
import subprocess, pathlib, re, sys, fnmatch, hashlib, os

# Hash-pinned T15 money/phone exemptions: pack-original rasters whose compressed streams match
# money/phone by chance.  A path is exempt only when sha256(file) equals the pin; a changed byte is
# not exempt.  Denylist, email, and domain checks still run on the file.
T15_IMAGE_EXEMPT = {
    "assets/icon-maskable-512.png": "20d9daa2418f8658807e81df09e289b76b2c9c09e38c9d3c26f34dd5b9d97fd5",
}

def is_t15_image_exempt(rel, digest):
    """True only when both the path and the sha256 match a pin."""
    return T15_IMAGE_EXEMPT.get(rel) == digest

ALLOWED_DOMAINS = {"example.com", "example.net"}  # internal-domain rules only (plan §15, QA check 1)
PEOPLE = {"Jordan P.", "Alex R.", "Priya M.", "Chris T.", "Sam K.", "Dana L."}
EMAIL = re.compile(r"[A-Za-z0-9._%+-]+@([A-Za-z0-9.-]+\.[A-Za-z]{2,})")
PHONE = re.compile(r"(?<![\d.])(?:\+?1[ .-]?)?\(?\d{3}\)?[ .-]\d{3}[ .-]\d{4}(?!\d)")
MONEY = re.compile(r"(?:[$€£]\s?\d[\d,]*(?:\.\d+)?|\b\d[\d,]*(?:\.\d+)?\s?(?:USD|EUR|GBP)\b)")
DOMAIN = re.compile(r"\b(?:[a-z0-9-]+\.)+(?:com|net|org|io|co|us|uk|de)\b", re.I)
PERSON = re.compile(r'"person":\s*"([^"]+)"')
TEXT = {".png", ".woff2", ".js", ".json", ".md", ".html", ".css", ".py", ".sh", ".txt", ".csv", ".svg", ".webmanifest", ".xml", ".yml", ".yaml", ".mjs", ".cjs", ".ts", ".map", ".jsonl", ".htm", ".toml", ".ini", ""}   # 00.14.000: every text-like type is scanned; "" covers .gitignore and extensionless files
# Private denylist (00.14.000): DASH_DENYLIST names a hashed list kept OUTSIDE the repo (format and normalisation: tests/denylist_match.py).
# With DASH_RELEASE=1 a missing or empty list is a failure; otherwise it is a loud warning.  Matches are reported as short ids, never as the words.
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import denylist_match
_dl = os.environ.get("DASH_DENYLIST")
MATCHER = denylist_match.Matcher(_dl) if _dl and os.path.exists(_dl) else denylist_match.Matcher(exact=())
BINARY = {".png", ".woff2"}
def denied(text, binary=False):
    """Set of short ids of denied forms in text.  Binary files are only searched for whole 6+ letter tokens."""
    if not MATCHER: return set()
    if binary: return _binary_hits(text)
    return MATCHER.hits(text)
def _binary_hits(text):
    found = set()
    for tok in set(denylist_match.LETTERS.findall(text.lower())):
        if len(tok) >= 6 and denylist_match.hid(tok) in MATCHER.exact: found.add(denylist_match.hid(tok)[:8])   # random bytes: whole 6+ letter tokens only
    return found

# 00.13.001 L3: a force-added Data/ file or a generated revenue feed would slip past the
# MONEY rule (bare integers, no currency symbol) and past the gitignore skip.
FEED_JS = re.compile(r"(?:^|/)revenue-potential(?:-[^/]+)?\.js(?:\.enc)?$")
FEED_ASSIGN = re.compile(r"DASH_REVENUE_POTENTIAL\s*=")
USD_JSON = re.compile(r'"(?:capturable|addressable|fab_capex|capex)_[a-z0-9_]*usd"\s*:')

def tracked_feed_leaks(ROOT):
    bad = []
    try:
        out = subprocess.check_output(["git", "-C", str(ROOT), "ls-files", "-z"], stderr=subprocess.DEVNULL)
    except (OSError, subprocess.CalledProcessError):
        return bad
    files = [p for p in out.decode("utf-8", "replace").split("\0") if p]
    for rel in files:
        if rel == "Data" or rel.startswith("Data/") or rel.startswith("data/"):
            bad.append(f"{rel}: tracked Data/ path")
        base = pathlib.Path(rel).name
        if base == "revenue-potential.js" or base == "revenue-potential.js.enc" or FEED_JS.search(rel):
            bad.append(f"{rel}: tracked revenue-potential feed file")
        if rel.startswith("tests/"):
            continue
        try:
            text = (ROOT / rel).read_text(errors="ignore")
        except OSError:
            continue
        if FEED_ASSIGN.search(text) and USD_JSON.search(text) and rel not in ("js/revenue.js", "tools/make_revenue_js.py"):
            bad.append(f"{rel}: generated revenue feed payload")
    return bad

def candidate_files(ROOT):
    """Files that could be committed: when ROOT is itself a git work tree, the tracked files plus untracked files that are NOT ignored (so a file that git ignores,
    such as local design scratch, is out of scope, while a force-added ignored file is still scanned).  Anywhere else (an exported tree, a temp tree) every file
    is scanned except those matching a .gitignore pattern."""
    try:
        top = subprocess.run(["git", "-C", str(ROOT), "rev-parse", "--show-toplevel"], capture_output=True, text=True).stdout.strip()
        if top and pathlib.Path(top).resolve() == ROOT:
            out = subprocess.run(["git", "-C", str(ROOT), "ls-files", "-z", "--cached", "--others", "--exclude-standard"], capture_output=True, check=True).stdout.decode("utf-8", "surrogateescape")
            return [ROOT / r for r in sorted(set(x for x in out.split("\0") if x))]
    except (OSError, subprocess.CalledProcessError): pass
    gi = ROOT / ".gitignore"; ignore = [l.strip() for l in gi.read_text().splitlines() if l.strip() and not l.startswith("#")] if gi.exists() else []
    return [f for f in sorted(ROOT.rglob("*")) if not any(fnmatch.fnmatch(f.relative_to(ROOT).as_posix(), g) for g in ignore)]

def scan(ROOT):
    ROOT = pathlib.Path(ROOT).resolve()
    bad = []
    for f in candidate_files(ROOT):
        rel = f.relative_to(ROOT).as_posix()
        if not f.is_file() or f.suffix not in TEXT or rel.startswith(".git/"): continue
        if rel == "tests/check_no_real_data.py": continue
        t = f.read_bytes().decode("latin-1") if f.suffix in (".png", ".woff2") else f.read_text(errors="ignore")
        t_deny = t if f.suffix in BINARY else denylist_match.expand_encoded(t)
        for w in sorted(denied(t_deny, f.suffix in BINARY)): bad.append(f"{rel}: denylisted form id {w}")
        for m in EMAIL.finditer(t):
            if not m.group(1).lower().endswith(".example"): bad.append(f"{rel}: email {m.group(0)}")
        noisy = f.suffix == ".woff2"   # compressed font bytes: money/phone patterns match random bytes, so only denylist, email and domain checks apply
        if rel == "tests/fixtures/example-guard-fixtures.json": noisy = True   # 00.07.000: explicit money/email guard fixtures (fictional); domain, denylist and email checks still apply
        if rel in T15_IMAGE_EXEMPT:
            digest = hashlib.sha256(f.read_bytes()).hexdigest()
            if is_t15_image_exempt(rel, digest):
                print(f"T15 money/phone exempted pinned image {rel} sha256 {digest[:12]}")
                noisy = True
        for m in ([] if noisy else PHONE.finditer(t)): bad.append(f"{rel}: phone-like {m.group(0)}")
        for m in ([] if noisy else MONEY.finditer(t)):
            if not re.fullmatch(r"\$\d", m.group(0)): bad.append(f"{rel}: money {m.group(0)}")
        for m in DOMAIN.finditer(t):
            d = m.group(0).lower()
            if m.start() > 0 and t[m.start() - 1] == ".": continue  # a suffix hint such as ".co.uk" in the rules list
            if d not in ALLOWED_DOMAINS and not d.endswith(".example") and not re.match(r"^(superdesign\.dev|github\.com|api\.github\.com|scripts\.sil\.org|teams\.microsoft\.com|maps\.apple\.com|schemas\.openxmlformats\.org|www\.w3\.org)$", d): bad.append(f"{rel}: domain {d}")
        if rel.startswith(("Data/", "examples/")) or rel.endswith(".json"):
            for m in PERSON.finditer(t):
                if m.group(1) not in PEOPLE and m.group(1) != "Me": bad.append(f"{rel}: person not in example allowlist: {m.group(1)}")
    return bad

if __name__ == "__main__":
    ROOT = pathlib.Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else pathlib.Path(__file__).resolve().parents[1]
    bad = scan(ROOT) + tracked_feed_leaks(ROOT)
    if not MATCHER:
        msg = "no private denylist loaded (set DASH_DENYLIST to the hashed list kept outside the repo)"
        if os.environ.get("DASH_RELEASE") == "1": bad.append(msg + ": a release run requires it")
        else: print("WARNING: " + msg + "; names are NOT being checked")
    if MATCHER and _dl:
        for pr in denylist_match.freshness(_dl):
            if os.environ.get("DASH_RELEASE") == "1": bad.append("private denylist is stale or too small: " + pr + " (regenerate it on the box)")
            else: print("WARNING: private denylist: " + pr)
    for b in bad: print("FAIL", b)
    print("T15 no-real-data:", "PASS" if not bad else f"FAIL ({len(bad)})"); raise SystemExit(1 if bad else 0)
