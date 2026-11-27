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

Fictional example data only.
"""
import functools, http.server, json, os, pathlib, shutil, tempfile, threading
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
  const fh = n => ({ kind: 'file', name: n,
    async getFile() { const r = await window.__fs('read', n, ''); if (!r) throw nf(); return { lastModified: r.m, size: r.size, text: async () => r.text }; },
    async createWritable() { let buf = ''; return { write: async t => { buf += t; }, close: async () => { await window.__fs('write', n, buf); } }; } });
  const h = { kind: 'directory', name: 'Data',
    queryPermission() { window.__calls.push('query'); if (granted) return Promise.resolve('granted'); return mode === 'stall-query' ? new Promise(() => {}) : Promise.resolve('prompt'); },
    requestPermission() { window.__calls.push('request:' + act()); if (mode === 'grant') { granted = true; return Promise.resolve('granted'); } return new Promise(() => {}); },
    async *entries() { for (const f of await window.__fs('list', '', '')) yield [f, fh(f)]; },
    async getFileHandle(n, o) { const l = await window.__fs('list', '', ''); if (!l.includes(n) && !(o && o.create)) throw nf(); return fh(n); },
    async removeEntry(n) { await window.__fs('remove', n, ''); } };
  DASH.db.get = async k => k === 'dataDir' ? h : g(k);
  window.showDirectoryPicker = async () => { window.__calls.push('picker:' + act()); granted = true; return h; };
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

ST = """() => ({ asof: document.querySelector('#asof').textContent, sync: document.querySelector('#sync').textContent,
  act: document.querySelector('#sync').dataset.act, banner: document.querySelector('#banner').textContent,
  calls: window.__calls.slice(), dir: !!DASH.app.state.dir, granted: !!DASH.app.state.granted,
  tiles: document.querySelectorAll('#tiles-status .tile').length })"""

with sync_playwright() as p:
    b = p.chromium.launch()

    def page(mode, label):
        d, fs = folder(label)
        ctx = b.new_context(timezone_id="America/Chicago", viewport={"width": 1440, "height": 900})
        ctx.expose_function("__fs", fs)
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
    check((d / "time-workpc.json").exists(), "A: this computer's time file is written to the reconnected folder")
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
