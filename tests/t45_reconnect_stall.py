"""T45 (00.13.004): a stored Data folder whose browser permission call stalls never freezes the app.

The browser's queryPermission / requestPermission promise can stay unanswered: no prompt, no error.  Before
00.13.004 boot awaited that check forever (the as-of chip stayed "Loading…"), and every Reconnect click awaited
requestPermission forever (nothing happened).  This test uses the real connectStored path: the stored handle
comes from DB.get("dataDir") (patched in the served db.js), not the DASH_TEST_FS shortcut.

  A  queryPermission stalls at boot: boot finishes, the chip offers Reconnect, and one click opens the picker
     straight away (still a user action) without calling requestPermission.  The folder then syncs.
  B  queryPermission says "prompt" but requestPermission stalls: the first click reports it in a banner, and
     the second click opens the picker.
  C  control: requestPermission answers "granted": one click reconnects the same folder, no picker.
  D  a late Allow for the old folder arrives while the picker is open, and a different folder is picked: the
     late answer is ignored, so connect runs once and nothing is written to the old folder.

Fictional example data only.
"""
import functools, http.server, json, os, pathlib, shutil, tempfile, threading, time
from playwright.sync_api import sync_playwright

SRC = pathlib.Path(__file__).resolve().parents[1]
ok = True
errors = []

def check(c, m):
    global ok
    print(("PASS " if c else "FAIL ") + m)
    ok = ok and c

# mode: "stall-query" | "stall-request" | "grant"
HANDLE_JS = """
;(function () {
  const g = DASH.db.get, nf = () => { const e = new Error('not found'); e.name = 'NotFoundError'; return e; };
  const mode = window.__permMode; window.__calls = []; let granted = false;
  const act = () => !!(navigator.userActivation && navigator.userActivation.isActive);
  const dir = (fsName, tag) => {
    const fs = (...a) => window[fsName](...a);
    const fh = n => ({ kind: 'file', name: n,
      async getFile() { const r = await fs('read', n, ''); if (!r) throw nf(); return { lastModified: r.m, size: r.size, text: async () => r.text }; },
      async createWritable() { let buf = ''; return { write: async t => { buf += t; }, close: async () => { await fs('write', n, buf); } }; } });
    return { kind: 'directory', name: 'Data', tag,
      async *entries() { for (const f of await fs('list', '', '')) yield [f, fh(f)]; },
      async getFileHandle(n, o) { const l = await fs('list', '', ''); if (!l.includes(n) && !(o && o.create)) throw nf(); return fh(n); },
      async removeEntry(n) { await fs('remove', n, ''); } };
  };
  const h = Object.assign(dir('__fs', 'stored'), {
    queryPermission() { window.__calls.push('query'); if (granted) return Promise.resolve('granted'); return mode === 'stall-query' ? new Promise(() => {}) : Promise.resolve('prompt'); },
    requestPermission() { window.__calls.push('request:' + act()); if (mode === 'grant') { granted = true; return Promise.resolve('granted'); }
      if (mode === 'late-grant') return new Promise(res => { window.__grantLate = () => { granted = true; res('granted'); }; }); return new Promise(() => {}); } });
  const h2 = Object.assign(dir('__fs2', 'picked'), { queryPermission: () => Promise.resolve('granted'), requestPermission: () => Promise.resolve('granted') });
  let saved = h; const st = DASH.db.set;   // a stand-in handle can't be stored in IndexedDB; keep it in memory like a real save
  DASH.db.get = async k => k === 'dataDir' ? saved : g(k);
  DASH.db.set = async (k, v) => { if (k === 'dataDir') { saved = v; return; } return st(k, v); };
  window.__afterConnect = 0;
  window.showDirectoryPicker = async () => { window.__calls.push('picker:' + act());
    if (mode === 'late-grant') { await new Promise(res => { window.__releasePicker = res; }); return h2; }
    granted = true; return h; };
})();
"""

tmp = pathlib.Path(tempfile.mkdtemp(prefix="dash-t45-"))
app = tmp / "Dashboard"
shutil.copytree(SRC, app, ignore=shutil.ignore_patterns("tests", ".git"))

class QH(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass
srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(QH, directory=str(app)))
threading.Thread(target=srv.serve_forever, daemon=True).start()
URL = f"http://127.0.0.1:{srv.server_address[1]}/index.html?now=2026-10-19T09:20:00-05:00&machine=workpc&view=dashboard"

snap = json.loads((app / "examples/example-snapshot.json").read_text()); snap.pop("example")

def folder(label):
    d = tmp / ("Data-" + label); d.mkdir()
    (d / "inbox-snapshot.json").write_text(json.dumps(snap))
    def fs(op, name, text):
        if op == "list":
            return sorted(x for x in os.listdir(d) if not x.endswith(".crswap"))
        p = d / name
        if op == "read":
            if not p.exists():
                return None
            st = p.stat()
            return {"m": int(st.st_mtime_ns // 1_000_000), "size": st.st_size, "text": p.read_text()}
        if op == "write":
            p.write_text(text); return True
        if op == "remove":
            p.unlink(missing_ok=True); return True
    return d, fs

def wait_file(pg, path, secs=10.0):
    # Poll with pg.wait_for_timeout, not time.sleep: the sync API serves the page's __fs writes only while a
    # Playwright call is running, so a plain sleep would hold the very write being waited for.
    end = time.time() + secs
    while time.time() < end:
        if path.exists():
            return True
        pg.wait_for_timeout(100)
    return path.exists()

def connected_toast(pg):
    pg.wait_for_function("() => (document.querySelector('#toast') || {}).textContent && document.querySelector('#toast').textContent.startsWith('Data folder connected')", timeout=20000)

ST = """() => ({ asof: document.querySelector('#asof').textContent, sync: document.querySelector('#sync').textContent,
  act: document.querySelector('#sync').dataset.act, banner: document.querySelector('#banner').textContent,
  calls: window.__calls.slice(), bannerShown: !document.querySelector('#banner').classList.contains('hidden'),
  dirTag: DASH.app.state.dir ? DASH.app.state.dir.tag : null, dir: !!DASH.app.state.dir, granted: !!DASH.app.state.granted,
  tiles: document.querySelectorAll('#tiles-status .tile').length })"""

DASH_STALLED = lambda pg: pg.evaluate("!!DASH.app.state.permStalled")

with sync_playwright() as p:
    b = p.chromium.launch()

    def page(mode, label):
        d, fs = folder(label)
        d2, fs2 = folder(label + "-picked")
        page.d2 = d2
        ctx = b.new_context(timezone_id="America/Chicago", viewport={"width": 1440, "height": 900})
        ctx.expose_function("__fs", fs)
        ctx.expose_function("__fs2", fs2)
        ctx.add_init_script(f"window.__permMode = {json.dumps(mode)};")
        ctx.route("**/js/db.js*", lambda r: (lambda resp: r.fulfill(response=resp, body=resp.text() + HANDLE_JS))(r.fetch()))
        pg = ctx.new_page()
        pg.on("pageerror", lambda e: errors.append(f"{label}: {e}"))
        pg.goto(URL)
        return ctx, pg, d

    # --- A: queryPermission stalls at boot ---
    ctx, pg, d = page("stall-query", "A")
    pg.wait_for_selector("#tiles-status .tile", timeout=20000)
    s = pg.evaluate(ST)
    check(s["asof"] != "Loading…" and s["tiles"] > 0, f"A: boot finishes although the permission check never answers (as-of '{s['asof'][:40]}')")
    check(s["act"] == "connect" and "Reconnect Data folder" in s["sync"], f"A: the sync chip offers Reconnect ('{s['sync']}')")
    check(not s["dir"] and not s["granted"], "A: the stalled folder is not treated as connected")
    pg.click("#sync")
    pg.wait_for_function("() => DASH.app.state.granted === true", timeout=20000)
    pg.wait_for_function("() => document.querySelector('#sync').dataset.act === 'syncNow'", timeout=20000)
    s = pg.evaluate(ST)
    check("picker:true" in s["calls"], f"A: one click opens the folder picker while the click still counts as a user action ({s['calls']})")
    check(not any(c.startswith("request") for c in s["calls"]), "A: requestPermission is not awaited again on the stalled handle")
    check(s["dir"] and "Synced" in s["sync"], f"A: the folder syncs after picking it ('{s['sync']}')")
    check(wait_file(pg, d / "time-workpc.json"), "A: this computer's time file is written to the reconnected folder (polled up to 10 s)")
    ctx.close()

    # --- B: requestPermission stalls ---
    ctx, pg, d = page("stall-request", "B")
    pg.wait_for_selector("#tiles-status .tile", timeout=20000)
    s = pg.evaluate(ST)
    check(s["act"] == "connect", "B: the sync chip offers Reconnect")
    pg.click("#sync")
    pg.wait_for_function("() => document.querySelector('#banner').textContent.includes('didn\\'t answer')", timeout=20000)
    s = pg.evaluate(ST)
    check("request:true" in s["calls"] and not any(c.startswith("picker") for c in s["calls"]), f"B: the first click asks the browser once ({s['calls']})")
    check("Reconnect Data folder again" in s["banner"], "B: a banner says the browser didn't answer and to click again")
    check(s["act"] == "connect" and not s["granted"], "B: still not connected, the chip still offers Reconnect")
    pg.click("#sync")
    pg.wait_for_function("() => DASH.app.state.granted === true", timeout=20000)
    s = pg.evaluate(ST)
    check("picker:true" in s["calls"] and sum(c.startswith("request") for c in s["calls"]) == 1, f"B: the second click opens the picker as a user action ({s['calls']})")
    connected_toast(pg)
    s = pg.evaluate(ST)
    check("didn't answer" not in s["banner"] and not s["bannerShown"], f"B: the 'didn't answer' banner is cleared once the folder connects ('{s['banner']}')")
    check(not DASH_STALLED(pg), "B: the stalled flag is reset after the successful connect")
    ctx.close()

    # --- D: a late Allow while the picker is open, then a different folder is picked ---
    ctx, pg, d = page("late-grant", "D"); d2 = page.d2
    pg.wait_for_selector("#tiles-status .tile", timeout=20000)
    pg.click("#sync")
    pg.wait_for_function("() => document.querySelector('#banner').textContent.includes('didn\\'t answer')", timeout=20000)
    pg.click("#sync")
    pg.wait_for_function("() => typeof window.__releasePicker === 'function'", timeout=10000)
    pg.evaluate("window.__grantLate()")
    pg.wait_for_timeout(1500)
    s = pg.evaluate(ST)
    check(not s["granted"] and not s["dir"], f"D: the late Allow for the old folder is ignored while the picker is open ({s['calls']})")
    check(not (d / "time-workpc.json").exists(), "D: nothing is written to the old folder")
    pg.evaluate("window.__releasePicker()")
    pg.wait_for_function("() => DASH.app.state.granted === true", timeout=20000)
    connected_toast(pg)
    check(wait_file(pg, d2 / "time-workpc.json"), "D: the time file is written to the picked folder")
    pg.wait_for_timeout(1500)
    s = pg.evaluate(ST)
    check(s["dirTag"] == "picked", f"D: the app uses the picked folder ({s['dirTag']})")
    check(not (d / "time-workpc.json").exists(), "D: the old folder still has no time file (connect ran once)")
    check(not s["bannerShown"], "D: the 'didn't answer' banner is cleared")
    ctx.close()

    # --- C: control, requestPermission grants ---
    ctx, pg, d = page("grant", "C")
    pg.wait_for_selector("#tiles-status .tile", timeout=20000)
    pg.click("#sync")
    pg.wait_for_function("() => DASH.app.state.granted === true", timeout=20000)
    pg.wait_for_function("() => document.querySelector('#sync').dataset.act === 'syncNow'", timeout=20000)
    s = pg.evaluate(ST)
    check("request:true" in s["calls"] and not any(c.startswith("picker") for c in s["calls"]), f"C: one click reconnects the same folder without a picker ({s['calls']})")
    check(s["dir"] and "Synced" in s["sync"] and s["banner"].strip() == "", f"C: synced with no banner ('{s['sync']}')")
    ctx.close()
    b.close()
srv.shutdown()

check(not errors, "no page errors" + (f": {errors[:3]}" if errors else ""))
print("T45 reconnect with a stalled permission call:", "PASS" if ok else "FAIL")
raise SystemExit(0 if ok else 1)
