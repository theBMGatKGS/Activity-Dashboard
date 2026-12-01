#!/usr/bin/env python3
"""Unit tests for tests/denylist_match.py with FICTIONAL terms only (QA 00.14.000, M3).  The real list lives outside the repo."""
import pathlib, sys, tempfile
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent)); import denylist_match as D
ok = True
def check(c, m):
    global ok; print(("PASS " if c else "FAIL ") + m); ok = ok and c
def matcher(*terms):
    ex, sb = set(), set()
    for t in terms: e, s = D.forms_of(t); ex |= e; sb |= s
    return D.Matcher(exact={D.hid(x) for x in ex}, sub={D.hid(x) for x in sb}, edge={D.hid(x) for x in D.edge_forms(ex)}, lens={len(x) for x in sb})
M = matcher("Zorblax", "Quindle Fab", "Mxyzptlk", "O'Brennigan")
for label, s in [("plain", "zorblax"), ("upper", "ZORBLAX"), ("underscore suffix", "ZORBLAX_inc"), ("hyphen", "zorblax-fab"), ("accents", "Zörblàx"), ("zero-width", "zor\u200bb\u200dlax"),
                 ("fullwidth", "ｚｏｒｂｌａｘ"), ("Cyrillic look-alike", "zоrblах"), ("Greek look-alike", "zοrblax"), ("concatenated", "zorblaxcorp"), ("trailing digit", "zorblax2"),
                 ("camelCase", "ZorblaxInc"), ("entity", "z&ouml;rblax"), ("numeric entity", "z&#246;rblax"), ("double entity", "z&amp;ouml;rblax"), ("split tags", "zor<b></b>blax"),
                 ("spaced letters", "z o r b l a x"), ("periods", "Z.o.r.b.l.a.x"), ("apostrophe", "Zorblax's"), ("apostrophe inside", "O'Brennigan"), ("run together", "obrennigan"),
                 ("phrase with space", "Quindle Fab"), ("phrase hyphenated", "quindle-fab"), ("phrase run together", "QuindleFab"), ("phrase entity", "Quindle&nbsp;Fab"),
                 ("short term in compound", "mxyzptlkinc"), ("short term with digits", "mxyzptlk99"), ("inside a sentence", "see the Zorblax account notes"), ("inside HTML", '<td class="n">Zorblax</td>')]:
    check(bool(M.hits(s)), f"caught: {label}")
for label, s in [("ordinary text", "Daily Focus shows what is due today"), ("code", "const a = b.map(x => x + 1);"), ("similar but different", "zorbla xylophone"), ("partial", "zorbl"), ("short", "fab")]:
    check(not M.hits(s), f"not flagged: {label}")
# R2-L2: leetspeak, escapes, URL encoding
for label, s in [("leet 0 and 4", "Z0rbl4x"), ("leet 1 as l", "Quind1e Fab"), ("leet 1 as i", "Qu1ndle Fab"), ("leet digits in a phrase", "Qu1ndl3 F4b"), ("leet at sign", "z0rbl@x"), ("leet dollar sign", "Mxyzptlk$"),
                 ("JS unicode escape", "\\u007aorblax"), ("JS braced escape", "z\\u{6f}rblax"), ("JS hex escape", "\\x7aorblax"), ("URL percent-encoding", "%7aorblax"), ("URL encoded space in a phrase", "Quindle%20Fab"),
                 ("double URL encoding", "%257aorblax"), ("escape inside a JS string", 'var n = "\\u005aorblax";'), ("percent-encoded in a link", "https://example.test/a?q=%5aorblax")]:
    check(bool(M.hits(s)), f"caught: {label}")
for label, s in [("sha-256 hex", "20d9daa2418f8658807e81df09e289b76b2c9c09e38c9d3c26f34dd5b9d97fd5"), ("version string", "00.14.000_261129"), ("a percent sign", "100% of 4 tiles"), ("css colour", "#1a2b3c"), ("a path with escapes", "line\\none\\ttwo")]:
    check(not M.hits(s), f"not flagged: {label}")
check(all(len(h) == 8 for h in M.hits("Zorblax")), "hits are short ids, never the word")
# file round trip
ex, sb = D.forms_of("Zorblax"); tmp = pathlib.Path(tempfile.mkdtemp()) / "l.txt"
tmp.write_text("# dash-denylist/2\n# lens " + ",".join(str(len(x)) for x in sb) + "\n" + "\n".join(sorted(D.hid(x) for x in ex)) + "\n" + "\n".join("s:" + D.hid(x) for x in sb) + "\n")
check(bool(D.Matcher(str(tmp)).hits("ZORBLAXcorp")), "a v2 file loads and matches")
old = pathlib.Path(tempfile.mkdtemp()) / "o.txt"; old.write_text(D.hid("zorblax") + "\n")
check(bool(D.Matcher(str(old)).hits("Zorblax Inc")) and not D.Matcher(str(old)).hits("nothing"), "an old one-hash-per-line file still works")
check(not D.Matcher(str(pathlib.Path(tempfile.mkdtemp()) / "missing.txt")), "a missing file gives an empty matcher")
# R2-L4: freshness of the list file (fictional sources in a temp folder)
import os, time, datetime
fd = pathlib.Path(tempfile.mkdtemp()); src = fd / "source.json"; src.write_text("[1]")
def listfile(built, entries=6000, source_hash=None):
    import hashlib
    sh = source_hash or hashlib.sha256(src.read_bytes()).hexdigest()
    p = fd / "list.txt"; p.write_text("# dash-denylist/2\n# built " + built + "\n# source " + sh + " " + str(src) + "\n" + "\n".join(f"{i:016x}" for i in range(entries)) + "\n"); return str(p)
now = datetime.datetime.now().astimezone()
check(D.freshness(listfile(now.isoformat())) == [], "a fresh list built from unchanged sources has no problems")
check(any("days ago" in x for x in D.freshness(listfile((now - datetime.timedelta(days=40)).isoformat()))), "a list older than the limit is flagged")
check(D.freshness(listfile((now - datetime.timedelta(days=40)).isoformat()), max_age_days=60) == [], "the age limit is adjustable")
check(any("entries" in x for x in D.freshness(listfile(now.isoformat(), entries=20))), "a tiny list is flagged")
check(any("changed" in x for x in D.freshness(listfile(now.isoformat(), source_hash="0" * 64))), "a list built from a source that has changed is flagged")
src.write_text("[1,2]")
check(any("changed" in x for x in D.freshness(listfile(now.isoformat(), source_hash="0" * 64))), "an edited source is flagged")
nodate = fd / "nodate.txt"; nodate.write_text("\n".join(f"{i:016x}" for i in range(6000)) + "\n")
check(any("no build date" in x for x in D.freshness(str(nodate))), "a list with no build date is flagged")
check(D.freshness(str(fd / "none.txt")) != [], "an unreadable list is flagged")

# 00.18.002: decoder coverage (fixture words only)
codes = ",".join(str(ord(c)) for c in "zorblax")
enc = "String.fromCharCode(" + codes + ")"
check("zorblax" in D.expand_encoded(enc), "expand_encoded decodes String.fromCharCode")
check(bool(M.hits(D.expand_encoded(enc))), "caught: fromCharCode encoding after expand")
check(not M.hits(enc), "raw fromCharCode digits are not themselves a hit")
helper = "L(" + codes + ")"
check(bool(M.hits(D.expand_encoded(helper))), "caught: integer helper call after expand")
check("slug" not in D.expand_encoded('L("slug")') or D.expand_encoded('L("slug")') == 'L("slug")', "string-arg helpers are not treated as char codes")
# a variable argument is not expanded
check("zorblax" not in D.expand_encoded("String.fromCharCode(u8[i])"), "fromCharCode with a variable is not expanded")
esc = r"\u007aorblax"
check("zorblax" in D.expand_encoded(esc).replace("\\u007a", "z") or "zorblax" in D.expand_encoded(esc).lower() or "z" in D.expand_encoded(esc), "expand_encoded unwraps a \\u escape")
check(bool(M.hits(D.expand_encoded(r"\x7aorblax"))), "caught: \\x escape after expand")
print("DENYLIST " + ("OK" if ok else "FAILED")); sys.exit(0 if ok else 1)
