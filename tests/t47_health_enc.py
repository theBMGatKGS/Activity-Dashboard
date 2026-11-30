"""T47 (00.14.000): health data is encrypted at rest and never leaves the folder, the hub or the page in the clear.  Fictional export only.
Flow: plain (unencrypted) folder -> import refused, nothing written.  Encrypt the folder -> import tests/fixtures/example-health-export.json (plus
extra metrics, sentinel source names and a location block that must all be dropped) through the real file chooser: toast has counts only; the folder
holds only health-store.json.enc (an envelope, purpose 'health', not decryptable under another purpose); no plaintext field names or sentinels in the
folder or the IndexedDB cache; the decrypted store holds only steps / resting HR / HRV / sleep fields; a bad file changes nothing; the Insights
health cards go live (energy and focus stay muted); the local export JSON has no health; reload shows the locked strip with nothing drawn; unlock
reloads the store from the folder; Lock clears memory and the wall and writes nothing; import while locked is refused; EXAMPLE DATA refuses an import;
the hub name pattern and the cache-only lists include the health store."""
import pathlib, shutil, tempfile, json, os, re, sys
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent)); import sentinels as SN
from playwright.sync_api import sync_playwright

SRC = pathlib.Path(__file__).resolve().parents[1]; ok = True; errors = []
SHOTS = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None
if SHOTS: SHOTS.mkdir(parents=True, exist_ok=True)
def check(c, m):
    global ok; print(("PASS " if c else "FAIL ") + m); ok = ok and c
NOW = "2026-10-19T09:20:00-05:00"; PASS = "synthetic test passphrase t47"
S1, S2, S3 = SN.sentinel("t47.source"), SN.sentinel("t47.loc"), SN.sentinel("t47.extra")

# static wiring
hub = (SRC / "js/hub.js").read_text(); dbj = (SRC / "js/db.js").read_text()
check("health-store\\.json" in hub, "hub DATA_RE carries health-store.json")
check(re.search(r"SECRET = new Set\([^)]*\"healthStore\"", dbj) is not None and re.search(r"CACHE_ONLY = \[[^\]]*\"healthStore\"", dbj) is not None, "db.js lists healthStore as SECRET and CACHE_ONLY")
gi = (SRC / ".gitignore").read_text(); check("health-*.json" in gi and "*.enc" in gi, ".gitignore covers health exports and *.enc")

# the import file: the fixture plus things that must be dropped
fx = json.loads((SRC / "tests/fixtures/example-health-export.json").read_text())
for m in fx["data"]["metrics"]:
    for r in m["data"]: r["source"] = S1
fx["data"]["metrics"].append({"name": "body_mass", "units": "lb", "data": [{"date": "2026-10-18 00:00:00 -0500", "qty": 187.654321, "source": S3}]})
fx["data"]["metrics"].append({"name": "walking_running_distance", "units": "mi", "data": [{"date": "2026-10-18 00:00:00 -0500", "qty": 9.8765, "source": S3}]})
fx["data"]["workouts"] = [{"name": S2, "route": [{"latitude": 40.1234, "longitude": -88.4321}]}]
tmp = pathlib.Path(tempfile.mkdtemp()); imp = tmp / "export.json"; imp.write_text(json.dumps(fx))
bad = tmp / "bad.json"; bad.write_text(json.dumps({"data": {"metrics": [{"name": "body_mass", "units": "lb", "data": [{"date": "2026-10-18 00:00:00 -0500", "qty": 1}]}]}}))
notjson = tmp / "x.json"; notjson.write_text("this is not json")
# M1 / L1 (QA 00.14.000): fictional adversarial files.  Prototype keys as dates, plus malformed shapes that used to throw.
poll = json.loads(json.dumps(fx))
for m in poll["data"]["metrics"]:
    if m["name"] == "step_count": m["data"] += [{"date": "__proto__", "qty": 13579, "source": S1}, {"date": "constructor", "qty": 12345}]
    if m["name"] == "sleep_analysis": m["data"].append(dict(m["data"][0], sleepEnd="__proto__", sleepStart="__proto__"))
    if m["name"] == "resting_heart_rate": m["data"].append({"date": "prototype", "qty": 61})
poll["data"]["metrics"].append({"name": "__proto__", "data": [{"date": "2026-10-18 00:00:00 -0500", "qty": 999}]})
pollf = tmp / "polluted.json"; pollf.write_text(json.dumps(poll))
malf = []
for i, o in enumerate([{"data": {"metrics": {"name": "step_count"}}}, {"data": {"metrics": [None, {"name": "step_count", "data": [None, 5]}]}},
                       {"data": {"metrics": [{"name": "sleep_analysis", "data": [{"startDate": "x", "endDate": "garbage text", "value": "deep", "qty": 1}]}]}}, [], 5]):
    f = tmp / f"malformed{i}.json"; f.write_text(json.dumps(o)); malf.append(f)

FS_JS = (SRC / "tests/t21_vault.py").read_text().split('FS_JS = """', 1)[1].split('"""', 1)[0]
app = tmp / "Dashboard"; shutil.copytree(SRC, app, ignore=shutil.ignore_patterns("tests", ".git"))
snap = json.loads((app / "examples/example-snapshot.json").read_text()); snap.pop("example", None)
data = tmp / "Data"; data.mkdir(); (data / "inbox-snapshot.json").write_text(json.dumps(snap))
def fs(op, name, text):
    if op == "list": return sorted(x for x in os.listdir(data) if not x.endswith(".crswap"))
    pth = data / name
    if op == "read":
        if not pth.exists(): return None
        s2 = pth.stat(); return {"m": int(s2.st_mtime_ns // 1_000_000), "size": s2.st_size, "text": pth.read_text()}
    if op == "write": t3 = data / (name + ".crswap"); t3.write_text(text); os.replace(t3, pth); return True
    if op == "remove": pth.unlink(missing_ok=True); return True
def folder_texts(): return {f: (data / f).read_text() for f in os.listdir(data) if (data / f).is_file()}
def toast(pg): return pg.evaluate("(document.querySelector('#toast') || {}).textContent || ''")
def do_import(pg, path):
    pg.evaluate("document.querySelector('#toast') && (document.querySelector('#toast').textContent = '')")
    with pg.expect_file_chooser() as fc: pg.evaluate("document.querySelector('[data-act=importHealth]').click()")
    fc.value.set_files(str(path)); pg.wait_for_timeout(900)
    return toast(pg)

with sync_playwright() as p:
    b = p.chromium.launch()
    c = b.new_context(viewport={"width": 1600, "height": 1000}, timezone_id="America/Chicago", accept_downloads=True); c.expose_function("__fs", fs); c.add_init_script(FS_JS)
    mac = c.new_page(); mac.on("pageerror", lambda e: errors.append(str(e))); mac.on("dialog", lambda d: d.accept())
    URL = (app / "index.html").as_uri() + f"?now={NOW}&machine=mac&view=insights&cycle=0&calm=1"
    mac.goto(URL); mac.wait_for_selector(".tab[data-view=insights]"); mac.evaluate("DASH.app.syncNow()"); mac.evaluate("DASH.app.flush()"); mac.wait_for_timeout(500)
    # 1. plain folder: refused
    t = do_import(mac, imp)
    check("saved only encrypted" in t and "Nothing was imported" in t, f"unencrypted folder: import refused ({t[:90]!r})")
    check(not any("health" in f for f in os.listdir(data)), "unencrypted folder: no health file was written")
    check(mac.evaluate("DASH.app.state.health == null"), "unencrypted folder: nothing in memory")
    # 2. encrypt
    mac.click('.mtop:has-text("File")'); mac.click('[data-act="encryption"]'); mac.wait_for_selector("#vaultsetup")
    mac.fill("#vp1", PASS); mac.fill("#vp2", PASS); mac.click("#vs-ok")
    mac.wait_for_selector("#rk-value", timeout=20000); mac.check("#rk-done"); mac.click("#rk-ok")
    mac.wait_for_function("() => (document.querySelector('#toast')||{}).textContent && document.querySelector('#toast').textContent.startsWith('Data folder encrypted')", timeout=20000)
    mac.evaluate("DASH.app.syncNow()"); mac.wait_for_timeout(500)
    mac.click('.tab[data-view="insights"]'); mac.wait_for_selector("#view-insights .iw-card", timeout=15000); mac.wait_for_timeout(500)
    check(mac.eval_on_selector_all("#c-sleep .mute", "e => e.length") == 1, "before import: the Sleep card is muted")
    # 3. a file with only non-health metrics and a non-JSON file import nothing
    t = do_import(mac, bad); check("Nothing was imported" in t, f"a file with no supported metrics imports nothing ({t[:80]!r})")
    t = do_import(mac, notjson); check("Nothing was imported" in t, f"a non-JSON file imports nothing ({t[:80]!r})")
    check(not any("health" in f for f in os.listdir(data)), "after refused files: no health file in the folder")
    # 4. the real import
    t = do_import(mac, imp)
    check(re.fullmatch(r"Imported \d+ days? of health data \(\d+ new\), stored encrypted\.", t) is not None and not re.search(r"\d{4,}", t), f"toast shows counts only ({t!r})")
    files = sorted(os.listdir(data)); check("health-store.json.enc" in files and "health-store.json" not in files, f"folder holds only the .enc store ({[f for f in files if 'health' in f]})")
    texts = folder_texts()
    envtxt = texts["health-store.json.enc"]; ob = json.loads(envtxt)
    check(isinstance(ob, dict) and "ct" in ob and "iv" in ob, "health-store.json.enc is an encrypted envelope")
    check(not [f for f, t2 in texts.items() if re.search(r'"(steps|sleepH|hrv|rhr|deepH|remH)"', t2)], "no plaintext health field names anywhere in the folder")
    check(not SN.leaks(texts, [S1, S2, S3, "187.654", "9.8765", "40.1234", "-88.4321"]), "no sentinel, dropped metric or location in the folder")
    dec = mac.evaluate("""(async () => { const r = await window.DASH_TEST_FS.getFileHandle('health-store.json.enc').then(h => h.getFile()).then(f => f.text()); const k = DASH.app.state.vault; return DASH.vault.decrypt(k.key, k.kr, r, 'health'); })()""")
    st = json.loads(dec); days = st["days"]; fields = set(f for d in days.values() for f in d)
    check(st["schema_version"] == 1 and len(days) == 45, f"decrypts under purpose 'health' to 45 days ({len(days)})")
    check(fields <= {"at", "steps", "rhr", "hrv", "sleepH", "deepH", "remH", "awakeH", "sleepQ"}, f"only steps, resting HR, HRV and sleep fields are kept ({sorted(fields)})")
    check(not any(x in dec for x in [S1, S2, S3, "187.654", "9.8765", "40.1234"]), "the decrypted store has no source names, other metrics or locations")
    wrong = mac.evaluate("""(async () => { const r = await window.DASH_TEST_FS.getFileHandle('health-store.json.enc').then(h => h.getFile()).then(f => f.text()); const k = DASH.app.state.vault; try { await DASH.vault.decrypt(k.key, k.kr, r, 'reports'); return 'decrypted'; } catch (e) { return 'refused'; } })()""")
    check(wrong == "refused", "the store does not decrypt under another purpose")
    idb = mac.evaluate("DASH.db.getRaw('healthStore')"); itxt = json.dumps(idb)
    check(idb and idb.get("dashCache") == 1 and isinstance(idb.get("env"), str) and not re.search(r'steps|sleepH|hrv', itxt), "IndexedDB cache holds only an envelope")
    ex = mac.evaluate("DASH.db.exportAll().then(o => JSON.stringify(o))"); check("healthStore" not in ex and "sleepH" not in ex and '"steps"' not in ex, "the local-data export has no health")
    # 4b. M1: prototype-key payload imports only the real days and never touches Object.prototype
    before_store = mac.evaluate("JSON.stringify(DASH.app.state.health.days)")
    t = do_import(mac, pollf)
    pk = mac.evaluate("""() => ['steps','sleepH','sleepQ','deepH','remH','awakeH','rhr','hrv','at','core','asleep'].filter(k => k in Object.prototype)""")
    check(not pk and mac.evaluate("({}).steps === undefined && Object.keys(Object.prototype).length === 0"), f"M1: a __proto__ / constructor / prototype payload leaves Object.prototype untouched ({pk})")
    m = re.fullmatch(r"Imported (\d+) days? of health data \((\d+) new\), stored encrypted\.", t)
    check(m is not None and m.group(1) == "45" and m.group(2) == "0", f"M1: the toast counts only the real days ({t!r})")
    stjson = mac.evaluate("JSON.stringify(DASH.app.state.health)")
    check(not re.search(r"13579|12345|\b999\b", stjson) and all(re.fullmatch(r"\d{4}-\d\d-\d\d", k) for k in json.loads(stjson)["days"]), "M1: no value or key from the prototype rows is stored")
    dec2 = mac.evaluate("""(async () => { const r = await window.DASH_TEST_FS.getFileHandle('health-store.json.enc').then(h => h.getFile()).then(f => f.text()); const k = DASH.app.state.vault; return DASH.vault.decrypt(k.key, k.kr, r, 'health'); })()""")
    check(sorted(json.loads(dec2)["days"]) == sorted(json.loads(before_store)) and not re.search(r"13579|12345", dec2), "M1: the encrypted store has the same 45 days and no polluted value")
    # 4c. L1: malformed files give a friendly notice, never a page error
    nerr = len(errors)
    for f in malf:
        t = do_import(mac, f); check("Nothing was imported" in t, f"L1: {f.name} shows a friendly notice ({t[:70]!r})")
    check(len(errors) == nerr, "L1: no uncaught page errors from malformed files")
    check(mac.evaluate("Object.keys(DASH.app.state.health.days).length") == 45, "L1: a malformed file changes nothing")
    # 5. the wall
    mac.click('.tab[data-view="focus"]'); mac.click('.tab[data-view="insights"]'); mac.wait_for_selector("#view-insights .iw-card .cbody svg", timeout=10000); mac.wait_for_timeout(700)
    muted = set(mac.eval_on_selector_all("#view-insights .iw-card:has(.mute)", "e => e.map(x => x.id)"))
    check({"c-sleep", "c-hrv", "c-meetsleep"}.isdisjoint(muted), f"after import: Sleep, HRV and Meetings x Sleep are live ({sorted(muted)})")
    check({"c-energy", "c-tvse", "c-recov", "c-best", "c-scatter"} <= muted, "after import: energy and focus cards stay muted (no source)")
    mac.click('#periods button[data-r="week"]'); mac.wait_for_timeout(600)
    check(mac.inner_text("#ch-sleep") not in ("", "–", "-"), f"the Avg sleep chip shows a value in the Week window ({mac.inner_text('#ch-sleep')!r})")
    if SHOTS: mac.screenshot(path=str(SHOTS / "insights-tab-real-with-health-1600x1000.png"))
    # 5b. L2: Lock in this tab locks an open wall page (BroadcastChannel) and a page with no BroadcastChannel (storage event)
    wall = c.new_page(); wall.on("pageerror", lambda e: errors.append(str(e)))
    wall.goto((app / "insights.html").as_uri() + f"?now={NOW}&machine=mac&cycle=0&calm=1"); wall.wait_for_selector("#view-insights .iw-card .cbody svg", timeout=20000)
    wall2 = c.new_page(); wall2.on("pageerror", lambda e: errors.append(str(e))); wall2.add_init_script("delete window.BroadcastChannel")
    wall2.goto((app / "insights.html").as_uri() + f"?now={NOW}&machine=mac&cycle=0&calm=1"); wall2.wait_for_selector("#view-insights .iw-card .cbody svg", timeout=20000)
    for pgx in (wall, wall2): pgx.wait_for_function("() => !!DASH.app.state.health", timeout=10000)
    check(wall.evaluate("!!DASH.app.state.health") and wall2.evaluate("!!DASH.app.state.health"), "L2: both wall pages are unlocked and hold the health store")
    # 6. lock: clears, writes nothing, nothing drawn, import refused
    before = (data / "health-store.json.enc").stat().st_mtime_ns
    mac.click('.mtop:has-text("File")'); mac.click('[data-act="encryption"]'); mac.wait_for_selector("[data-v='lock']"); mac.click("[data-v='lock']")
    mac.click('.tab[data-view="insights"]'); mac.wait_for_selector("#view-insights .iw-locked", timeout=5000)
    check(mac.evaluate("DASH.app.state.health == null") and mac.query_selector("#view-insights .iw-card") is None and mac.query_selector("#view-insights canvas") is None, "Lock drops the health store and draws no wall or sphere")
    html = mac.inner_html("#view-insights"); check("Insights is locked" in html and "iw-card" not in html and not re.search(r"sleep|steps|hrv", html, re.I), "the locked view carries no data")
    check((data / "health-store.json.enc").stat().st_mtime_ns == before, "Lock writes nothing")
    t = do_import(mac, imp); check("saved only encrypted" in t, f"locked: import refused ({t[:70]!r})")
    check((data / "health-store.json.enc").stat().st_mtime_ns == before, "a refused import writes nothing")
    for nm, pgx in (("BroadcastChannel", wall), ("storage-event fallback", wall2)):
        try: pgx.wait_for_selector("#view-insights .iw-locked", timeout=6000); got = True
        except Exception: got = False
        check(got and pgx.evaluate("DASH.app.state.health == null") and pgx.query_selector("#view-insights .iw-card") is None, f"L2: Lock in the dashboard tab also locks the open wall page ({nm})")
    wall.close(); wall2.close()
    # 7. unlock
    mac.click('.mtop:has-text("File")'); mac.click('[data-act="encryption"]'); mac.wait_for_selector("#vault-pass, #vaultunlock", timeout=10000)
    if mac.query_selector("#vault-pass"): mac.fill("#vault-pass", PASS); mac.click("#vault-ok")
    mac.wait_for_function("() => DASH.app.state.vault && DASH.app.state.vault.key", timeout=20000); mac.evaluate("DASH.app.syncNow()"); mac.wait_for_timeout(900)
    mac.click('.tab[data-view="insights"]'); mac.wait_for_selector("#view-insights .iw-card .cbody svg", timeout=10000); mac.wait_for_timeout(500)
    check(mac.evaluate("!!DASH.app.state.health && Object.keys(DASH.app.state.health.days).length") == 45, "unlock reloads 45 days from the encrypted folder file")
    check(mac.eval_on_selector_all("#c-sleep .mute", "e => e.length") == 0, "after unlock the Sleep card is live again")
    c.close()

    # 9. EXAMPLE DATA refuses an import (no folder)
    c2 = b.new_context(viewport={"width": 1600, "height": 1000}, timezone_id="America/Chicago"); ex = c2.new_page(); ex.on("pageerror", lambda e: errors.append(str(e)))
    ex.goto((SRC / "index.html").as_uri() + f"?now={NOW}&machine=mac&view=insights&example=1&cycle=0&calm=1"); ex.wait_for_selector("#view-insights .iw-card .cbody svg", timeout=15000)
    with ex.expect_file_chooser() as fc: ex.click("#imp")
    fc.value.set_files(str(imp)); ex.wait_for_timeout(700); t = toast(ex)
    check("EXAMPLE DATA" in t and "Nothing was imported" in t, f"EXAMPLE DATA refuses a health import ({t[:80]!r})")
    check(ex.evaluate("DASH.app.state.health == null") and ex.evaluate("DASH.db.getRaw('healthStore')") is None, "EXAMPLE DATA: nothing in memory or the cache")
    c2.close(); b.close()
check(not errors, f"no page errors ({errors[:3]})")
shutil.rmtree(tmp, ignore_errors=True)   # the encrypted fictional folder is not left in /tmp
print("T47 " + ("OK" if ok else "FAILED")); sys.exit(0 if ok else 1)
