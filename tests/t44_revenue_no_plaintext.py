"""T44 (00.13.002): a plaintext revenue-potential.js beside the app is never loaded.

Covers no Data folder over file:// and over http, and a stored folder whose permission
has lapsed, with the fictional fixture placed at Data/revenue-potential.js (the old
script-tag path) and also next to index.html.  The file is reachable, but the feed,
the window global, and the Totals strip stay empty.  Fictional fixtures only.
"""
import functools, http.server, json, os, pathlib, shutil, subprocess, sys, tempfile, threading
from playwright.sync_api import sync_playwright

SRC = pathlib.Path(__file__).resolve().parents[1]
ok = True
errors = []

def check(c, m):
    global ok
    print(("PASS " if c else "FAIL ") + m)
    ok = ok and c

Q = "?now=2026-10-19T09:20:00-05:00&machine=mac&view=dashboard"
FS_JS = (SRC / "tests/t21_vault.py").read_text().split('FS_JS = """', 1)[1].split('"""', 1)[0]

def make_feed(dest):
    acc = SRC / "tests/fixtures/example-revenue-potential.csv"
    proj = SRC / "tests/fixtures/example-revenue-potential-projects.csv"
    r = subprocess.run([sys.executable, str(SRC / "tools/make_revenue_js.py"), str(acc), str(proj), str(dest)],
                       capture_output=True, text=True)
    assert r.returncode == 0, r.stderr or r.stdout
    return dest.read_text()

def on_disk(path, label):
    text = path.read_text() if path.is_file() else ""
    check("DASH_REVENUE_POTENTIAL" in text and "Northwind DC" in text,
          f"{label}: the plaintext file is on disk at the old script path ({path.name})")

def not_loaded(pg, label, fetch_path=None):
    loaded = pg.evaluate("!!(DASH.revenue && DASH.revenue.current())")
    glob = pg.evaluate("typeof window.DASH_REVENUE_POTENTIAL")
    strip = pg.evaluate("(document.querySelector('#revenue-strip') && document.querySelector('#revenue-strip').innerHTML) || ''")
    chips = pg.evaluate("document.querySelectorAll('.revstrip, .rvchip').length")
    check(not loaded, f"{label}: the feed is not in memory")
    check(glob == "undefined", f"{label}: window.DASH_REVENUE_POTENTIAL is undefined ({glob})")
    check(strip.strip() == "" and chips == 0, f"{label}: the Totals strip and chips stay empty")
    if fetch_path:
        body = pg.evaluate("""async (path) => {
          try { const r = await fetch(path); return r.ok ? await r.text() : ''; }
          catch (e) { return ''; }
        }""", fetch_path)
        check("DASH_REVENUE_POTENTIAL" in body and "Northwind DC" in body,
              f"{label}: the plaintext file is reachable at {fetch_path} (control)")

with sync_playwright() as p:
    b = p.chromium.launch()
    tmp = pathlib.Path(tempfile.mkdtemp(prefix="dash-t44-"))
    app = tmp / "Dashboard"
    shutil.copytree(SRC, app, ignore=shutil.ignore_patterns("tests", ".git"))
    feed = make_feed(tmp / "feed.js")
    (app / "Data").mkdir()
    (app / "Data" / "revenue-potential.js").write_text(feed)
    (app / "revenue-potential.js").write_text(feed)
    check("DASH_REVENUE_POTENTIAL" in feed and "Northwind DC" in feed, "fictional fixture feed written beside the app")

    # --- no Data folder, file:// ---
    ctx = b.new_context(timezone_id="America/Chicago", viewport={"width": 1440, "height": 900})
    pg = ctx.new_page()
    pg.on("pageerror", lambda e: errors.append("file: " + str(e)))
    pg.goto((app / "index.html").as_uri() + Q)
    pg.wait_for_selector("#tiles-status .tile", timeout=60000)
    pg.wait_for_timeout(500)
    not_loaded(pg, "file://, no folder")
    on_disk(app / "Data" / "revenue-potential.js", "file://, no folder")
    on_disk(app / "revenue-potential.js", "file://, no folder (next to index.html)")
    ctx.close()

    # --- no Data folder, http ---
    class QH(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a):
            pass
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(QH, directory=str(app)))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    url = f"http://127.0.0.1:{srv.server_address[1]}/index.html{Q}"
    ctx = b.new_context(timezone_id="America/Chicago", viewport={"width": 1440, "height": 900})
    pg = ctx.new_page()
    pg.on("pageerror", lambda e: errors.append("http: " + str(e)))
    pg.goto(url)
    pg.wait_for_selector("#tiles-status .tile", timeout=60000)
    pg.wait_for_timeout(500)
    not_loaded(pg, "http, no folder", "Data/revenue-potential.js")
    body2 = pg.evaluate("""async () => {
      try { const r = await fetch('revenue-potential.js'); return r.ok ? await r.text() : ''; }
      catch (e) { return ''; }
    }""")
    check("DASH_REVENUE_POTENTIAL" in body2, "http: the plaintext file next to index.html is also reachable (control)")
    ctx.close()
    srv.shutdown()

    # --- stored folder, permission lapsed, plaintext in Data/ beside the app ---
    data = app / "Data"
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
            pth.write_text(text)
            return True
        if op == "remove":
            pth.unlink(missing_ok=True)
            return True

    ctx = b.new_context(timezone_id="America/Chicago", viewport={"width": 1440, "height": 900})
    ctx.expose_function("__fs", fs)
    ctx.add_init_script(FS_JS + ";window.DASH_TEST_FS.denied=true;")
    pg = ctx.new_page()
    pg.on("pageerror", lambda e: errors.append("lapsed: " + str(e)))
    pg.goto((app / "index.html").as_uri() + Q)
    pg.wait_for_selector("#tiles-status .tile", timeout=60000)
    pg.wait_for_timeout(500)
    state = pg.evaluate("""() => ({
      stored: !!(DASH.app.state.dirStored),
      dir: !!DASH.app.state.dir,
      granted: !!DASH.app.state.granted
    })""")
    check(state["stored"] and not state["dir"] and not state["granted"],
          f"lapsed permission: the stored folder is remembered but not connected ({state})")
    not_loaded(pg, "lapsed permission")
    on_disk(app / "Data" / "revenue-potential.js", "lapsed permission")
    ctx.close()
    b.close()

check(not errors, "no page errors" + (f": {errors[:3]}" if errors else ""))
print("T44 revenue no plaintext autoload:", "PASS" if ok else "FAIL")
raise SystemExit(0 if ok else 1)
