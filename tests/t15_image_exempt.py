#!/usr/bin/env python3
"""Prove the T15 image exemption is path + sha256 exact and skips only money/phone checks."""
import hashlib, os, pathlib, shutil, sys, tempfile
HERE = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import check_no_real_data as t15

ROOT = HERE.parent
REL = "assets/icon-maskable-512.png"
PIN = "20d9daa2418f8658807e81df09e289b76b2c9c09e38c9d3c26f34dd5b9d97fd5"
failed = 0

def check(cond, name):
    global failed
    if cond:
        print("ok  ", name)
    else:
        failed += 1
        print("FAIL", name)

check(t15.T15_IMAGE_EXEMPT == {REL: PIN}, "exemption list is exactly the one hash-pinned pack raster")
check(len(PIN) == 64 and all(c in "0123456789abcdef" for c in PIN), "pin is a lowercase sha256 hex digest")
on_disk = hashlib.sha256((ROOT / REL).read_bytes()).hexdigest()
check(on_disk == PIN, "on-disk file sha256 equals the pin byte-for-byte")
check(t15.is_t15_image_exempt(REL, PIN) is True, "pinned path with the pinned sha256 is exempt")
check(t15.is_t15_image_exempt(REL, on_disk) is True, "on-disk digest is exempt")
wrong = "0" * 64
check(t15.is_t15_image_exempt(REL, wrong) is False, "same path with a different sha256 is not exempt")
flipped = format((int(PIN, 16) ^ 1), "064x")
check(t15.is_t15_image_exempt(REL, flipped) is False, "same path with one flipped digest bit is not exempt")
check(t15.is_t15_image_exempt("assets/icon-512.png", PIN) is False, "a different path with the pinned sha256 is not exempt")

# The skip is money/phone only: denylist, email, and domain checks still run.

def scan_tree(files, denylist=None, extra_env=None):
    tmp = pathlib.Path(tempfile.mkdtemp(prefix="t15-exempt-"))
    saved = os.environ.get("DASH_DENYLIST"); saved_rel = os.environ.pop("DASH_RELEASE", None)   # these cases are about the exemption, not the release gate
    try:
        for rel, data in files.items():
            dest = tmp / rel
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_bytes(data)
        if denylist is None:
            os.environ.pop("DASH_DENYLIST", None)
        else:
            dl = tmp / "denylist.txt"
            dl.write_text(denylist)
            os.environ["DASH_DENYLIST"] = str(dl)
        # Re-import DENY from the env for this process, then scan.
        t15._dl = os.environ.get("DASH_DENYLIST")
        t15.MATCHER = t15.denylist_match.Matcher(t15._dl) if t15._dl and os.path.exists(t15._dl) else t15.denylist_match.Matcher(exact=())
        return t15.scan(tmp)
    finally:
        if saved is None:
            os.environ.pop("DASH_DENYLIST", None)
        else:
            os.environ["DASH_DENYLIST"] = saved
        t15._dl = os.environ.get("DASH_DENYLIST")
        t15.MATCHER = t15.denylist_match.Matcher(t15._dl) if t15._dl and os.path.exists(t15._dl) else t15.denylist_match.Matcher(exact=())
        if saved_rel is not None: os.environ["DASH_RELEASE"] = saved_rel
        shutil.rmtree(tmp, ignore_errors=True)

pinned_bytes = (ROOT / REL).read_bytes()
# Money/phone would fail without the exemption (control: a flipped byte is not exempt).
flipped_bytes = bytearray(pinned_bytes); flipped_bytes[100] ^= 1
flipped_hits = scan_tree({REL: bytes(flipped_bytes)})
check(any("money " in h or "phone-like " in h for h in flipped_hits),
      "a changed byte is still scanned for money and phone (got: %s)" % (flipped_hits[:4],))

# Exact pin: money/phone are skipped, so a tree with only that PNG passes.
clean = scan_tree({REL: pinned_bytes})
check(clean == [], "pinned bytes skip money/phone and pass the other T15 checks (got: %s)" % (clean,))

# Denylist still applies to the pinned file.
text = pinned_bytes.decode("latin-1").lower()
token = None
for m in t15.denylist_match.LETTERS.finditer(text):
    tok = m.group(0)
    if tok.isalpha() and 4 <= len(tok) <= 12 and len(tok) >= 6:
        token = tok
        break
check(token is not None, f"found a denylist-able token in the pinned PNG ({token})")
if token:
    digest = t15.denylist_match.hid(token)
    hits = scan_tree({REL: pinned_bytes}, denylist=digest + "\n")
    check(any(h.startswith(f"{REL}: denylisted form id ") for h in hits),
          "pinned path+sha256 still runs the denylist check (got: %s)" % (hits[:4],))

# Email and domain checks still apply on a sidecar.  The address and host are
# assembled at runtime so this test file itself stays T15-clean.
host = "not" + "-ex" + "ample" + ".org"
mail = "qa" + "@" + host
dom = "examplecorp" + ".com"
sidecar = scan_tree({REL: pinned_bytes, "note.txt": ("contact " + mail + " and see " + dom + "\n").encode()})
check(any("email " in h and mail in h for h in sidecar),
      "email checks still run alongside the pin (got: %s)" % (sidecar,))
check(any("domain " in h and dom in h for h in sidecar),
      "domain checks still run alongside the pin (got: %s)" % (sidecar,))

print("t15_image_exempt:", "PASS" if not failed else f"FAIL ({failed})")
raise SystemExit(1 if failed else 0)
