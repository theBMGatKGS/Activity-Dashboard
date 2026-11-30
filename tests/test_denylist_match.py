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
check(all(len(h) == 8 for h in M.hits("Zorblax")), "hits are short ids, never the word")
# file round trip
ex, sb = D.forms_of("Zorblax"); tmp = pathlib.Path(tempfile.mkdtemp()) / "l.txt"
tmp.write_text("# dash-denylist/2\n# lens " + ",".join(str(len(x)) for x in sb) + "\n" + "\n".join(sorted(D.hid(x) for x in ex)) + "\n" + "\n".join("s:" + D.hid(x) for x in sb) + "\n")
check(bool(D.Matcher(str(tmp)).hits("ZORBLAXcorp")), "a v2 file loads and matches")
old = pathlib.Path(tempfile.mkdtemp()) / "o.txt"; old.write_text(D.hid("zorblax") + "\n")
check(bool(D.Matcher(str(old)).hits("Zorblax Inc")) and not D.Matcher(str(old)).hits("nothing"), "an old one-hash-per-line file still works")
check(not D.Matcher(str(pathlib.Path(tempfile.mkdtemp()) / "missing.txt")), "a missing file gives an empty matcher")
print("DENYLIST " + ("OK" if ok else "FAILED")); sys.exit(0 if ok else 1)
