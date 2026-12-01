"""Normalising matcher for the private denylist (00.14.000).  This module holds no terms: the list is a file of hashes that lives outside the repo.

File format (dash-denylist/2), one entry per line; lines starting with # are comments:
    <16 hex>      exact form: sha256(form)[:16] of a normalised token or of 2-3 tokens joined by one space, or of the same tokens run together
    s:<16 hex>    substring form: a normalised form of 7+ letters that is also matched inside longer text tokens ("termcorp" contains "term...")
An old file with one bare hash per line (sha256(lowercase token)[:16]) still loads and still matches whole tokens.

normalize(text) -> a list of text variants.  Each variant is NFKC-folded, with zero-width and bidi characters removed, HTML entities decoded
(twice), look-alike Cyrillic and Greek letters mapped to Latin, diacritics folded, apostrophes dropped, camelCase split and case-folded.
A second variant has HTML tags removed first, so "te<b></b>rm" is seen as "term".  Letters only: digits and punctuation separate tokens, so
"term2", "term_inc" and "T.e.r.m" are seen as "term", "term inc" and "term".  Runs of 3+ single letters are joined ("t e r m" -> "term")."""
import datetime, hashlib, html, os, re, time, unicodedata
from urllib.parse import unquote

ZW = re.compile("[\u00ad\u034f\u061c\u115f\u1160\u17b4\u17b5\u180b-\u180e\u200b-\u200f\u202a-\u202e\u2060-\u206f\u3164\ufe00-\ufe0f\ufeff\uffa0]")
TAGS = re.compile(r"<[^>]{0,200}>")
APOS = re.compile("['\u2018\u2019\u201b\u02bc\u02b9`\u00b4]")
CAMEL = re.compile(r"(?<=[a-z\u00df-\u00ff])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])")
LOOK = {  # Cyrillic and Greek look-alikes -> Latin (after NFKC); lowercase and uppercase
    "а": "a", "в": "b", "е": "e", "ё": "e", "з": "3", "к": "k", "м": "m", "н": "h", "о": "o", "р": "p", "с": "c", "т": "t", "у": "y", "х": "x", "і": "i", "ї": "i", "ј": "j", "ѕ": "s", "һ": "h", "ԁ": "d", "ԛ": "q", "ԝ": "w",
    "А": "A", "В": "B", "Е": "E", "К": "K", "М": "M", "Н": "H", "О": "O", "Р": "P", "С": "C", "Т": "T", "У": "Y", "Х": "X", "І": "I", "Ј": "J", "Ѕ": "S",
    "α": "a", "β": "b", "γ": "y", "ε": "e", "ι": "i", "κ": "k", "ν": "v", "ο": "o", "ρ": "p", "τ": "t", "υ": "u", "χ": "x", "ω": "w",
    "Α": "A", "Β": "B", "Ε": "E", "Ζ": "Z", "Η": "H", "Ι": "I", "Κ": "K", "Μ": "M", "Ν": "N", "Ο": "O", "Ρ": "P", "Τ": "T", "Υ": "Y", "Χ": "X",
    "ß": "ss", "ø": "o", "Ø": "O", "æ": "ae", "Æ": "AE", "œ": "oe", "Œ": "OE", "đ": "d", "Đ": "D", "ł": "l", "Ł": "L", "ı": "i", "ð": "d", "þ": "th",
}
LOOK_RE = re.compile("[" + "".join(re.escape(k) for k in LOOK) + "]")
LETTERS = re.compile(r"[a-z]+")
MAXTOK = 120          # text tokens longer than this (base64, minified code) are only matched whole, never searched for substrings
MIN_SUB = 7           # shortest form that is also matched inside a longer token

ESC_U = re.compile(r"\\u\{([0-9a-fA-F]{1,6})\}|\\u([0-9a-fA-F]{4})|\\x([0-9a-fA-F]{2})|\\([0-7]{3})")
def _unescape(t):
    """JavaScript / Python style escapes (\\u0061, \\u{61}, \\x61) and URL percent-encoding, each decoded twice ("%2574" -> "%74" -> "t")."""
    def esc(m):
        try:
            if m.group(4): return chr(int(m.group(4), 8))
            return chr(int(m.group(1) or m.group(2) or m.group(3), 16))
        except (ValueError, OverflowError): return m.group(0)
    for _ in range(2):
        if "\\" in t: t = ESC_U.sub(esc, t)
        if "%" in t: t = unquote(t, errors="replace")
    return t

LEET = {"0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t", "8": "b", "@": "a", "$": "s"}
LEET_RUN = re.compile(r"[a-z0-9@$]{3,40}")
HEXISH = re.compile(r"[0-9a-f]{12,}")
def _leet(t, one):
    """Leetspeak: inside a word-like run that has both letters and digits or @/$, map 0 o, 1 i (or l), 3 e, 4 a, 5 s, 7 t, 8 b, @ a, $ s.  Long hex-looking runs are left alone."""
    tab = dict(LEET); tab["1"] = one
    def sub(m):
        r = m.group(0)
        if HEXISH.fullmatch(r) or not any(c.isalpha() for c in r) or not any(c in tab for c in r): return r
        return "".join(tab.get(c, c) for c in r)
    return LEET_RUN.sub(sub, t)

def _fold(t, camel=True, leet=None):
    t = _unescape(t)
    t = unicodedata.normalize("NFKC", t)
    t = ZW.sub("", t)
    t = html.unescape(html.unescape(t))
    t = ZW.sub("", unicodedata.normalize("NFKC", t))
    t = LOOK_RE.sub(lambda m: LOOK[m.group(0)], t)
    t = "".join(c for c in unicodedata.normalize("NFKD", t) if not unicodedata.combining(c))
    t = APOS.sub("", t)
    if camel: t = CAMEL.sub(" ", t)
    t = t.casefold()
    return _leet(t, leet) if leet else t

def tokens(text, camel=True, leet=None):
    """Letter tokens of one folded text, with runs of 3+ single letters joined.  leet="i" or "l" also reads digits and @/$ as letters."""
    toks = LETTERS.findall(_fold(text, camel, leet)); out = []; i = 0
    while i < len(toks):
        j = i
        while j < len(toks) and len(toks[j]) == 1: j += 1
        if j - i >= 3: out.append("".join(toks[i:j])); i = j
        else: out.append(toks[i]); i += 1
    return out

def variants(text):
    """Token lists for the text as written, with camelCase kept whole (ONeil), and with tags removed."""
    vs = [tokens(text), tokens(text, False)]
    if any(c in text for c in "0134578@$"): vs += [tokens(text, True, "i"), tokens(text, True, "l")]   # leetspeak readings
    if "<" in text:
        s = TAGS.sub("", text); vs += [tokens(s), tokens(s, False)]
    return vs

def hid(form): return hashlib.sha256(form.encode()).hexdigest()[:16]

def forms_of(term, common=frozenset()):
    """All hashed forms for one real term (used only by the private generator).  `common` = tokens too ordinary to be a form on their own.
    Returns (exact forms, substring forms)."""
    exact, sub = set(), set()
    for ts in {tuple(tokens(term)[:6]), tuple(tokens(term, False)[:6])}: _forms(list(ts), common, exact, sub)
    return exact, sub

def edge_forms(exact):
    """Single-token forms of 5-6 letters are also matched at the start or end of a longer text token ("termcorp")."""
    return {f for f in exact if " " not in f and 5 <= len(f) <= 6}

def _forms(ts, common, exact, sub):
    if not ts: return
    def add(w):
        spaced, joined = " ".join(w), "".join(w)
        exact.add(spaced); exact.add(joined)
        if len(joined) >= MIN_SUB: sub.add(joined)
    if len(ts) == 1:
        if len(ts[0]) >= 4 and ts[0] not in common: add(ts)
        return
    add(ts)                                                           # the whole name, spaced and run together
    for n in (1, 2, 3):
        for i in range(0, len(ts) - n + 1):
            w = ts[i:i + n]
            if n == len(ts): continue
            if n == 1:
                if len(w[0]) >= 4 and w[0] not in common: add(w)
            elif any(x not in common and len(x) >= 4 for x in w) and len("".join(w)) >= 6: add(w)

def load(path):
    """-> (exact set, substring set, edge set, substring lengths) from a hash file; empty sets for a missing path."""
    ex, sub, edge, lens = set(), set(), set(), set()
    try: lines = open(path, encoding="utf-8").read().split("\n")
    except (OSError, TypeError): return ex, sub, edge, lens
    for ln in lines:
        ln = ln.strip()
        if ln.startswith("# lens "): lens = {int(x) for x in ln[7:].replace(",", " ").split()}
        elif not ln or ln.startswith("#"): continue
        elif ln.startswith("s:"): sub.add(ln[2:])
        elif ln.startswith("e:"): edge.add(ln[2:])
        elif re.fullmatch(r"[0-9a-f]{16}", ln): ex.add(ln)
    return ex, sub, edge, lens

def freshness(path, now=None, max_age_days=None, min_entries=None):
    """Problems (a list of short messages, empty when fine) that make a hash file untrustworthy for a release:
    too few entries, no build date, older than DASH_DENYLIST_MAX_AGE_DAYS (default 14), or built from a source file that has changed since.
    The generator writes `# built <ISO time>` and one `# source <sha256> <path>` line per source; this reads them and re-hashes the sources that still exist.
    Holds no names; only paths and digests."""
    max_age_days = float(os.environ.get("DASH_DENYLIST_MAX_AGE_DAYS", 14)) if max_age_days is None else max_age_days
    min_entries = int(os.environ.get("DASH_DENYLIST_MIN_ENTRIES", 5000)) if min_entries is None else min_entries
    now = time.time() if now is None else now
    try: lines = open(path, encoding="utf-8").read().split("\n")
    except (OSError, TypeError): return ["list is not readable"]
    out = []; built = None; entries = 0
    for ln in lines:
        ln = ln.strip()
        if ln.startswith("# built "):
            try: built = datetime.datetime.fromisoformat(ln[8:].strip()).timestamp()
            except ValueError: built = None
        elif ln.startswith("# source "):
            parts = ln[9:].split(" ", 1)
            if len(parts) == 2 and os.path.exists(parts[1]):
                h = hashlib.sha256(open(parts[1], "rb").read()).hexdigest()
                if h != parts[0]: out.append("a source it was built from has changed since (" + os.path.basename(parts[1]) + ")")
        elif ln and not ln.startswith("#"): entries += 1
    if entries < min_entries: out.append(f"only {entries} entries (a real list has at least {min_entries})")
    if built is None:
        built = os.path.getmtime(path); out.append("no build date in the list header (using the file time)")
    age = (now - built) / 86400
    if age > max_age_days: out.append(f"built {age:.0f} days ago (limit {max_age_days:g})")
    return out


# 00.18.002: decode character-code calls and JS/Python string escapes so the
# release gate can see terms that were hidden as String.fromCharCode, a numeric
# helper such as L(97, 115, …), or \u / \x / \u{…} sequences.  Only calls
# whose arguments are all integer literals are expanded, so String.fromCharCode(u8[i])
# and L("slug") are left alone.  The original text is kept; decoded fragments are
# appended so later checks still see the source as written.
FROMCHAR = re.compile(r"(?:String\s*\.\s*fromCharCode|\.fromCharCode)\s*\(\s*((?:\d+\s*,\s*)*\d+)\s*\)")
CHARHELPER = re.compile(r"\b[A-Za-z_][A-Za-z0-9_]*\s*\(\s*((?:\d+\s*,\s*){1,}\d+)\s*\)")  # 2+ integer args

def _codes_to_text(arglist):
    nums = []
    for part in arglist.split(","):
        part = part.strip()
        if not part.isdigit():
            return ""
        n = int(part)
        if n < 0 or n > 0x10FFFF:
            return ""
        nums.append(n)
    if not nums:
        return ""
    try:
        return "".join(chr(n) for n in nums)
    except ValueError:
        return ""

def expand_encoded(text):
    """Return text plus any strings reconstructed from character-code calls and from \\u / \\x escapes."""
    if not text:
        return text
    pieces = [text]
    seen = set()
    def add(s):
        if s and s not in seen:
            seen.add(s)
            pieces.append(s)
    for rx in (FROMCHAR, CHARHELPER):
        for m in rx.finditer(text):
            add(_codes_to_text(m.group(1)))
    # Escapes (JS / Python / URL percent-encoding), decoded twice like the matcher fold.
    un = _unescape(text)
    if un != text:
        add(un)
    return "\n".join(pieces)

class Matcher:
    def __init__(self, path=None, exact=None, sub=None, edge=None, lens=None):
        if path is not None: self.exact, self.sub, self.edge, self.lens = load(path)
        else: self.exact, self.sub, self.edge, self.lens = set(exact or ()), set(sub or ()), set(edge or ()), set(lens or ())
        self._memo = {}
    def __bool__(self): return bool(self.exact or self.sub or self.edge)
    def _token(self, t, substrings):
        key = (t, substrings); r = self._memo.get(key)
        if r is not None: return r
        found = set(); n = len(t)
        if n >= 4 and hid(t) in self.exact: found.add(hid(t)[:8])
        if substrings and n <= MAXTOK:
            if n > 5 and self.edge:
                for L in (5, 6):
                    if n > L:
                        for h in (hid(t[:L]), hid(t[-L:])):
                            if h in self.edge: found.add(h[:8])
            if self.sub:
                for L in self.lens:
                    if L <= n:
                        for s in range(0, n - L + 1):
                            h = hid(t[s:s + L])
                            if h in self.sub: found.add(h[:8])
        r = frozenset(found)
        if len(self._memo) < 200000: self._memo[key] = r
        return r
    def hits(self, text, substrings=True):
        """Set of short ids (hash prefixes) for every denied form found in text.  Never returns the matched words."""
        found = set()
        if not self: return found
        toks, wins = set(), set()
        for tl in variants(text):
            toks.update(tl)
            for i in range(len(tl) - 1):
                wins.add(tl[i] + " " + tl[i + 1])
                if i + 2 < len(tl): wins.add(tl[i] + " " + tl[i + 1] + " " + tl[i + 2])
        for t in toks: found |= self._token(t, substrings)
        for w in wins:
            h = hid(w)
            if h in self.exact: found.add(h[:8])
        return found
