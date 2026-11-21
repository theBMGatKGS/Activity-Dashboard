#!/usr/bin/env python3
"""Prove the T15 image exemption is path + sha256 exact."""
import hashlib, pathlib, sys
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
print("t15_image_exempt:", "PASS" if not failed else f"FAIL ({failed})")
raise SystemExit(1 if failed else 0)
