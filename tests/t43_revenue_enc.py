"""T43 (00.13.001): encrypted delivery of the revenue feed.  Fictional fixtures only.

A plaintext revenue-potential.js in an unencrypted Data folder is not loaded.
After encryption it is written as revenue-potential.js.enc (purpose revenue), the
plaintext is deleted, and the Totals strip appears.  Lock clears the in-memory
feed and the rendered strip.  Unlock loads the .enc again.
"""
import json, os, pathlib, re, shutil, subprocess, sys, tempfile
from playwright.sync_api import sync_playwright

SRC = pathlib.Path(__file__).resolve().parents[1]
ok = True
errors = []

def check(c, m):
    global ok
    print(("PASS " if c else "FAIL ") + m)
    ok = ok and c

Q = "?now=2026-10-19T09:20:00-05:00&machine=mac"
PASS = "synthetic test passphrase t43"
FS_JS = (SRC / "tests/t21_vault.py").read_text().split('FS_JS = """', 1)[1].split('"""', 1)[0]

def make_feed(dest):
    acc = SRC / "tests/fixtures/example-revenue-potential.csv"
    proj = SRC / "tests/fixtures/example-revenue-potential-projects.csv"
    r = subprocess.run([sys.executable, str(SRC / "tools/make_revenue_js.py"), str(acc), str(proj), str(dest)],
                       capture_output=True, text=True)
    assert r.returncode == 0, r.stderr or r.stdout
    return dest.read_text()

with sync_playwright() as p:
    b = p.chromium.launch()
    tmp = pathlib.Path(tempfile.mkdtemp())
    app = tmp / "Dashboard"
    shutil.copytree(SRC, app, ignore=shutil.ignore_patterns("tests", ".git"))
    snap = json.loads((app / "examples/example-snapshot.json").read_text())
    snap.pop("example", None)
    data = tmp / "Data"
    data.mkdir()
    (data / "inbox-snapshot.json").write_text(json.dumps(snap))
    feed_text = make_feed(data / "revenue-potential.js")
    check("DASH_REVENUE_POTENTIAL" in feed_text and "Northwind DC" in feed_text, "plaintext fixture feed written to the Data folder")

    def fs(op, name, text):
        if op == "list":
            return sorted(x for x in os.listdir(data) if not x.endswith(".crswap"))
        pth = data / name
        if op == "read":
            if not pth.exists():
                return None
            st = pth.stat()
            return {"m": int(st.st_mtime_ns // 1_000_000), "size": st.st_size, "text": pth.read_text()}
        if op == "write":
            t = data / (name + ".crswap")
            t.write_text(text)
            os.replace(t, pth)
            return True
        if op == "remove":
            pth.unlink(missing_ok=True)
            return True

    ctx = b.new_context(timezone_id="America/Chicago", viewport={"width": 1440, "height": 900})
    ctx.expose_function("__fs", fs)
    ctx.add_init_script(FS_JS)
    mac = ctx.new_page()
    mac.on("pageerror", lambda e: errors.append(str(e)))
    mac.on("dialog", lambda d: d.accept())
    mac.goto((app / "index.html").as_uri() + Q)
    mac.wait_for_selector(".sq")
    mac.evaluate("DASH.app.syncNow()")
    mac.evaluate("DASH.app.flush()")
    mac.wait_for_timeout(200)

    probs = mac.evaluate("DASH.app.state.problems.join(' | ')")
    check(mac.evaluate("DASH.revenue && DASH.revenue.current()") is None, "unencrypted folder: the plaintext feed is not loaded")
    mac.click(".tab[data-view=dashboard]")
    check(mac.evaluate("document.querySelector('#revenue-strip') ? document.querySelector('#revenue-strip').innerHTML : ''") == "",
          "unencrypted folder: the Totals strip stays empty")
    check("only read encrypted" in probs, f"unencrypted folder: the sync chip says the feed is only read encrypted ({probs[:200]})")

    mac.click('.mtop:has-text("File")')
    mac.click('[data-act="encryption"]')
    mac.wait_for_selector("#vaultsetup")
    mac.fill("#vp1", PASS)
    mac.fill("#vp2", PASS)
    mac.click("#vs-ok")
    mac.wait_for_selector("#rk-value", timeout=20000)
    mac.check("#rk-done")
    mac.click("#rk-ok")
    mac.wait_for_function("() => (document.querySelector('#toast') || {}).textContent && document.querySelector('#toast').textContent.startsWith('Data folder encrypted')", timeout=20000)
    mac.evaluate("DASH.app.syncNow()")
    mac.evaluate("DASH.app.syncNow()")
    mac.wait_for_timeout(400)

    names = sorted(os.listdir(data))
    check("revenue-potential.js.enc" in names, f"after encryption the feed is revenue-potential.js.enc ({names})")
    check("revenue-potential.js" not in names, f"the plaintext feed was deleted ({names})")

    plain_enc = (data / "revenue-potential.js.enc").read_text()
    check("Northwind DC" not in plain_enc and "DASH_REVENUE_POTENTIAL" not in plain_enc,
          "the .enc file does not hold the plaintext feed")

    dec = mac.evaluate("""(async () => {
      const r = await window.DASH_TEST_FS.getFileHandle('revenue-potential.js.enc').then(h => h.getFile()).then(f => f.text());
      const k = DASH.app.state.vault;
      return DASH.vault.decrypt(k.key, k.kr, r, 'revenue');
    })()""")
    check("Northwind DC" in dec and "window.DASH_REVENUE_POTENTIAL" in dec, "decrypt with purpose revenue returns the fixture feed")

    mac.click(".tab[data-view=dashboard]")
    mac.wait_for_timeout(100)
    strip = mac.evaluate("document.querySelector('#revenue-strip') ? document.querySelector('#revenue-strip').innerText : ''")
    check("Revenue potential" in strip and "Tier 1" in strip and "Estimate (public data)." in strip,
          f"unlocked: the Totals strip is rendered from the encrypted feed ({strip[:180]!r})")
    check(mac.evaluate("!!(DASH.revenue && DASH.revenue.current() && DASH.revenue.current().accounts.length === 3)"),
          "unlocked: three fictional accounts are in memory")

    mac.click('.mtop:has-text("File")')
    mac.click('[data-act="encryption"]')
    mac.wait_for_selector("#vaultmenu")
    mac.click('[data-v="lock"]')
    mac.wait_for_function("() => !!(DASH.app.state.vault && DASH.app.state.vault.locked)", timeout=10000)
    mac.click(".tab[data-view=dashboard]")
    mac.wait_for_timeout(100)
    check(mac.evaluate("DASH.revenue && DASH.revenue.current()") is None, "Lock clears the in-memory feed")
    strip_locked = mac.evaluate("document.querySelector('#revenue-strip') ? document.querySelector('#revenue-strip').innerHTML : ''")
    check(strip_locked == "", "Lock clears the rendered Totals strip")
    mac.click(".tab[data-view=focus]")
    check(mac.query_selector("#view-focus .rvchip") is None, "Lock clears chips on Daily Focus")
    mac.click(".tab[data-view=accounts]")
    check(mac.query_selector(".acclhead") is None and mac.query_selector("#view-accounts .rvchip") is None,
          "Lock clears the Accounts Revenue tier column")

    mac.click('.mtop:has-text("File")')
    mac.click('[data-act="encryption"]')
    mac.wait_for_selector("#vaultunlock, #vault-pass", timeout=10000)
    if mac.query_selector("#vault-pass"):
        mac.fill("#vault-pass", PASS)
        mac.click("#vault-ok")
    mac.wait_for_function("() => DASH.app.state.vault && DASH.app.state.vault.key", timeout=20000)
    mac.evaluate("DASH.app.syncNow()")
    mac.wait_for_timeout(300)
    mac.click(".tab[data-view=dashboard]")
    mac.wait_for_timeout(100)
    strip2 = mac.evaluate("document.querySelector('#revenue-strip') ? document.querySelector('#revenue-strip').innerText : ''")
    check("Revenue potential" in strip2 and "Tier 1" in strip2, f"unlock loads the .enc feed again ({strip2[:180]!r})")

    ctx.close()
    b.close()

check(not errors, "no page errors" + (f": {errors[:3]}" if errors else ""))
print("T43 revenue encrypted delivery:", "PASS" if ok else "FAIL")
raise SystemExit(0 if ok else 1)
