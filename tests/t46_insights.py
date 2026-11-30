"""T46 (00.14.000): Insights tab and standalone insights.html.  Fictional data only; never touches real files or health data.
Part A (file://, ?example=1): tab sits after Kanban; the wall renders (sphere + 11 cards + lockup); EXAMPLE DATA badge; Day/Week/Month/Year;
Calm persists in localStorage; Dynamic auto-cycles; prefers-reduced-motion forces Calm and disables Dynamic; sphere filters, reset and drag;
no bare (colliding) class names in the wall DOM and the app header is unchanged by the tab; no overlap or horizontal overflow at 1600x1000,
1280x800, 1024x768 and 700x900; zero page errors, console errors and CSP violations; only file:// requests.
Part B (encrypted Data folder stand-in with a fictional snapshot, calendar and trips, no health): the wall draws real feeds, health cards are muted with
an Import prompt, Travel says "no tz data", energy/focus cards stay muted; insights.html (standalone) shares the page and hides the app header.
argv[1]: optional shots dir (screenshots at 1600x1000)."""
import pathlib, shutil, tempfile, json, os, sys, datetime
from playwright.sync_api import sync_playwright

SRC = pathlib.Path(__file__).resolve().parents[1]; ok = True; errors = []; csp = []; reqs = []
SHOTS = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None
if SHOTS: SHOTS.mkdir(parents=True, exist_ok=True)
def check(c, m):
    global ok; print(("PASS " if c else "FAIL ") + m); ok = ok and c
NOW = "2026-11-29T10:00:00-06:00"
Q = lambda extra="": f"?now={NOW}&machine=mac&view=insights&cycle=0{extra}"
COLLIDE = ["act", "bar", "brand", "btn", "card", "chip", "empty", "fchip", "hero", "pend", "row", "seg", "tile", "tiles", "top"]

def hook(pg, tag):
    pg.on("pageerror", lambda e: errors.append(f"{tag}: {e}"))
    def con(m):
        t = m.text
        if m.type == "error" and ("Content Security Policy" in t or "Refused to" in t): csp.append(f"{tag}: {t[:160]}")
        elif m.type == "error" and "Failed to load resource" not in t: errors.append(f"{tag} console: {t[:160]}")
    pg.on("console", con)
    pg.on("request", lambda r: reqs.append(r.url) if not r.url.startswith(("file://", "data:", "blob:", "about:")) else None)

def layout(pg):
    return pg.evaluate("""() => {
      const w = document.querySelector('#view-insights .wall'); if (!w) return { err: 'no wall' };
      const R = e => e.getBoundingClientRect(), wr = R(w), out = { overlaps: [], over: [] };
      const sets = [[...document.querySelectorAll('#view-insights .iw-top > *')], [...document.querySelectorAll('#view-insights .grid > .iw-card')], [...document.querySelectorAll('#view-insights .iw-top .iw-chip')]];
      sets.forEach(s => { for (let i = 0; i < s.length; i++) for (let j = i + 1; j < s.length; j++) { const a = R(s[i]), b = R(s[j]);
        if (a.width && b.width && a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) out.overlaps.push([s[i].className, s[j].className]); } });
      document.querySelectorAll('#view-insights .iw-card').forEach(c => { const r = R(c); if (r.right > wr.right + 1 || r.left < wr.left - 1) out.over.push(c.id);
        c.querySelectorAll('.chead, .cfoot').forEach(h => { if (h.scrollWidth > h.clientWidth + 2 && !h.title && h.className === 'chead') out.over.push(c.id + ':' + h.className); }); });
      out.docOver = wr.right > window.innerWidth + 1;
      out.cards = document.querySelectorAll('#view-insights .grid > .iw-card').length;
      return out; }""")

with sync_playwright() as p:
    b = p.chromium.launch()
    # ---------------- Part A ----------------
    ctx = b.new_context(viewport={"width": 1600, "height": 1000}, timezone_id="America/Chicago"); pg = ctx.new_page(); hook(pg, "A")
    pg.goto((SRC / "index.html").as_uri() + Q("&example=1&range=month"))
    pg.wait_for_selector("#view-insights .iw-card .cbody svg", timeout=15000); pg.wait_for_timeout(600)
    labels = pg.eval_on_selector_all(".tabs .tab, nav .tab, .tab[data-view]", "e => e.map(x => x.dataset.view)")
    check("insights" in labels and labels.index("insights") == labels.index("kanban") + 1, f"the Insights tab sits right after Kanban ({labels})")
    check(pg.evaluate("document.body.classList.contains('view-insights')") and pg.is_visible("#view-insights"), "the tab is visible and body has view-insights")
    L = layout(pg); check(L.get("cards") == 12, f"sphere hero + 11 cards render ({L.get('cards')})")
    check(pg.eval_on_selector("#view-insights .lockup .portrait", "e => e.alt") == "Illustrated portrait" and pg.query_selector("#view-insights .lockup .logo") is not None, "lockup: Illustrated portrait + wordmark")
    check("INSIGHTS WALL" in pg.inner_text("#view-insights h1").upper(), "title reads Insights Wall")
    check(pg.evaluate("[...document.querySelectorAll('.badge, .pill, span, em')].some(e => /EXAMPLE DATA/.test(e.textContent) && e.getClientRects().length)"), "EXAMPLE DATA is shown")
    check(pg.eval_on_selector_all("#view-insights .mute", "e => e.length") == 0 and "no tz data" not in pg.inner_text("#view-insights"), "example wall has no muted cards and no 'no tz data'")
    check(pg.eval_on_selector_all("#view-insights canvas", "e => e.length") >= 1, "the sphere canvas is drawn")
    check(pg.evaluate("document.querySelector('header.top .logo, header.top .badge, header.top img') !== null || document.querySelector('header.top') !== null"), "the app header badge area stays (header.top present in the tab)")
    # app header unchanged between tabs (class-collision guard)
    h_in = pg.evaluate("(() => { const r = document.querySelector('header.top').getBoundingClientRect(); return [r.height, getComputedStyle(document.querySelector('header.top')).display, getComputedStyle(document.querySelector('header.top')).backgroundColor]; })()")
    pg.click('.tab[data-view="kanban"]'); pg.wait_for_timeout(200)
    h_kb = pg.evaluate("(() => { const r = document.querySelector('header.top').getBoundingClientRect(); return [r.height, getComputedStyle(document.querySelector('header.top')).display, getComputedStyle(document.querySelector('header.top')).backgroundColor]; })()")
    check(h_in == h_kb, f"the app header looks the same on Insights and Kanban ({h_in} vs {h_kb})")
    pg.click('.tab[data-view="insights"]'); pg.wait_for_selector("#view-insights .iw-card .cbody svg")
    bare = pg.evaluate("""(c) => { const out = []; document.querySelectorAll('#view-insights *').forEach(e => { const cl = e.classList; if (!cl) return; c.forEach(k => { if (cl.contains(k)) out.push(e.tagName + '.' + k); }); }); return out; }""", COLLIDE)
    check(not bare, f"no element in the wall uses a colliding bare class ({bare[:5]})")
    css = (SRC / "insights.css").read_text(); app_css = (SRC / "app.css").read_text()
    import re
    bad_sel = [k for k in COLLIDE if re.search(r"#view-insights[^{,]*\." + k + r"\b(?![-\w])", css)]
    check(not bad_sel, f"insights.css never selects a bare colliding class ({bad_sel})")
    # periods
    seen = {}
    for r in ["day", "week", "month", "year"]:
        pg.click(f'#periods button[data-r="{r}"]'); pg.wait_for_timeout(150)
        seen[r] = pg.eval_on_selector_all("#periods button", "e => e.filter(x => x.getAttribute('aria-pressed') === 'true').map(x => x.dataset.r)")
    check(all(v == [k] for k, v in seen.items()), f"Day/Week/Month/Year each press exactly one button ({seen})")
    # sphere filters / drag
    n0 = pg.evaluate("DASH.isphere.counts()"); check(n0["nodes"] > 10 and n0["shownNodes"] == n0["nodes"], f"sphere has {n0['nodes']} nodes, all shown")
    pg.click('#fobj .iw-fchip[data-k="account"]'); pg.wait_for_timeout(120)
    n1 = pg.evaluate("DASH.isphere.counts()"); check(n1["shownNodes"] < n0["shownNodes"], f"the Accounts filter hides nodes ({n0['shownNodes']} -> {n1['shownNodes']})")
    pg.click("#freset"); pg.wait_for_timeout(120); check(pg.evaluate("DASH.isphere.counts().shownNodes") == n0["nodes"], "Reset filters shows everything again")
    box = pg.eval_on_selector("#s3host canvas", "e => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.width, r.height]; }")
    y0 = pg.evaluate("DASH.isphere.yaw()"); cx, cy = box[0] + box[2] / 2, box[1] + box[3] * .92
    pg.mouse.move(cx, cy); pg.mouse.down(); pg.mouse.move(cx + 120, cy + 4, steps=8); pg.mouse.up(); pg.wait_for_timeout(150)
    check(abs(pg.evaluate("DASH.isphere.yaw()") - y0) > .05, "dragging the sphere rotates it")
    # health import with no folder or on example refuses and leaves a toast (details in t47)
    # Calm persists
    pg.click('#modeseg button[data-m="static"]'); pg.wait_for_timeout(100)
    check(pg.evaluate("localStorage.getItem('dash-insights-calm-v1')") == "1", "Calm is stored in localStorage")
    pg.reload(); pg.wait_for_selector("#view-insights .iw-card .cbody svg", timeout=15000)
    check(pg.get_attribute('#modeseg button[data-m="static"]', "aria-pressed") == "true", "Calm persists across a reload")
    # screenshots + layout at four sizes
    for (w, h) in [(1600, 1000), (1280, 800), (1024, 768), (700, 900)]:
        pg.set_viewport_size({"width": w, "height": h}); pg.wait_for_timeout(500)
        L = layout(pg)
        check(not L["overlaps"] and not L["over"] and not L["docOver"], f"{w}x{h}: no overlap or overflow ({L['overlaps'][:2]} {L['over'][:3]} docOver={L['docOver']})")
        if SHOTS and w == 1600: pg.screenshot(path=str(SHOTS / "insights-tab-example-1600x1000.png"))
    pg.set_viewport_size({"width": 1600, "height": 1000})
    pg.evaluate("localStorage.removeItem('dash-insights-calm-v1')")
    # Dynamic cycles
    pg2 = ctx.new_page(); hook(pg2, "A2"); pg2.goto((SRC / "index.html").as_uri() + f"?now={NOW}&machine=mac&view=insights&example=1&cycle=0.8&calm=0&range=day")
    pg2.wait_for_selector("#view-insights .iw-card .cbody svg", timeout=15000)
    rs = set()
    for _ in range(14):
        pg2.wait_for_timeout(500); rs |= set(pg2.eval_on_selector_all("#periods button", "e => e.filter(x => x.getAttribute('aria-pressed') === 'true').map(x => x.dataset.r)"))
    check(len(rs) >= 3, f"Dynamic auto-cycles through the windows ({sorted(rs)})")
    pg2.close()
    wpa = ctx.new_page(); hook(wpa, "SA-ex"); wpa.goto((SRC / "insights.html").as_uri() + f"?now={NOW}&machine=mac&cycle=0&calm=1&range=month&example=1")
    wpa.wait_for_selector("#view-insights .iw-card .cbody svg", timeout=15000); wpa.wait_for_timeout(900)
    check(wpa.eval_on_selector_all("#view-insights .mute", "e => e.length") == 0 and wpa.eval_on_selector_all("#view-insights .grid > .iw-card", "e => e.length") == 12, "standalone example: full 12-card wall, nothing muted")
    check(not wpa.evaluate("(() => { const h = document.querySelector('header.top'); return !!h && h.getClientRects().length > 0; })()"), "standalone example: app header hidden")
    if SHOTS: wpa.screenshot(path=str(SHOTS / "insights-wall-page-example-1600x1000.png"))
    ctx.close()
    # reduced motion
    ctx = b.new_context(viewport={"width": 1600, "height": 1000}, timezone_id="America/Chicago", reduced_motion="reduce"); pg3 = ctx.new_page(); hook(pg3, "RM")
    pg3.goto((SRC / "index.html").as_uri() + f"?now={NOW}&machine=mac&view=insights&example=1&cycle=0.5&calm=0&range=day")
    pg3.wait_for_selector("#view-insights .iw-card .cbody svg", timeout=15000); pg3.wait_for_timeout(3000)
    check(pg3.get_attribute('#modeseg button[data-m="static"]', "aria-pressed") == "true" and pg3.is_disabled('#modeseg button[data-m="dynamic"]'), "prefers-reduced-motion forces Calm and disables Dynamic")
    check(pg3.eval_on_selector_all("#periods button", "e => e.filter(x => x.getAttribute('aria-pressed') === 'true').map(x => x.dataset.r)") == ["day"], "no auto-cycling under reduced motion")
    ctx.close()

    # ---------------- Part B ----------------
    tmp = pathlib.Path(tempfile.mkdtemp()); app = tmp / "Dashboard"; shutil.copytree(SRC, app, ignore=shutil.ignore_patterns("tests", ".git"))
    FS_JS = (SRC / "tests/t21_vault.py").read_text().split('FS_JS = """', 1)[1].split('"""', 1)[0]
    # M2 (QA 00.14.000): fictional HTML-bearing names must be shown as text, never as markup
    INJ_ACC = '<b style="position:fixed;inset:0;background:#f0f">QAINJ'; INJ_TRIP = '<i style="position:fixed;inset:0;background:#0ff">QATRIP'
    snap = json.loads((app / "examples/example-snapshot.json").read_text()); snap.pop("example", None)
    snap = json.loads(json.dumps(snap).replace("Account B", json.dumps(INJ_ACC)[1:-1]))
    today = datetime.date(2026, 11, 29); events = []; n = 0
    for i in range(60):
        d = today - datetime.timedelta(days=i)
        if d.weekday() >= 5: continue
        for (a, z) in [("09:00", "10:00"), ("13:00", "14:30")]:
            n += 1; events.append({"id": f"E{n}", "title": "Sync", "start": f"{d}T{a}:00-06:00", "end": f"{d}T{z}:00-06:00", "allDay": False, "location": None, "organizerDomain": "example.com", "attendeeDomains": ["example.com", "example.net"], "attendeeCount": 3, "teamsUrl": None, "bodyExcerpt": None, "isPrivateHold": False, "accountLabel": None, "linkedTodoIds": [], "calendar": "main"})
    cal = {"schema_version": 1, "generated_at": NOW, "source": "outlook-web", "range": {"from": str(today - datetime.timedelta(days=60)), "to": str(today)}, "events": events}
    trips = {"schema_version": 1, "generated_at": NOW, "trips": [{"id": "T1", "name": INJ_TRIP, "homeTz": "America/Chicago", "openLoops": [], "segments": [
        {"kind": "flight", "start": f"{today - datetime.timedelta(days=9)}T07:00:00-06:00", "end": f"{today - datetime.timedelta(days=9)}T09:30:00-06:00", "from": "XYZ", "to": "ABC", "airline": "EX", "number": "1"},
        {"kind": "hotel", "start": f"{today - datetime.timedelta(days=9)}T11:00:00-06:00", "end": f"{today - datetime.timedelta(days=6)}T08:00:00-06:00", "place": "Example Hotel"},
        {"kind": "flight", "start": f"{today - datetime.timedelta(days=6)}T12:00:00-06:00", "end": f"{today - datetime.timedelta(days=6)}T14:30:00-06:00", "from": "ABC", "to": "XYZ", "airline": "EX", "number": "2"}]}]}
    data = tmp / "Data"; data.mkdir()
    for nme, o in [("inbox-snapshot.json", snap), ("calendar-snapshot.json", cal), ("trips.json", trips)]: (data / nme).write_text(json.dumps(o))
    def fs(op, name, text):
        if op == "list": return sorted(x for x in os.listdir(data) if not x.endswith(".crswap"))
        pth = data / name
        if op == "read":
            if not pth.exists(): return None
            s2 = pth.stat(); return {"m": int(s2.st_mtime_ns // 1_000_000), "size": s2.st_size, "text": pth.read_text()}
        if op == "write": t3 = data / (name + ".crswap"); t3.write_text(text); os.replace(t3, pth); return True
        if op == "remove": pth.unlink(missing_ok=True); return True
    c = b.new_context(viewport={"width": 1600, "height": 1000}, timezone_id="America/Chicago"); c.expose_function("__fs", fs); c.add_init_script(FS_JS)
    mac = c.new_page(); hook(mac, "B"); mac.on("dialog", lambda d: d.accept())
    mac.goto((app / "index.html").as_uri() + Q(""))
    mac.wait_for_selector(".tab[data-view=insights]"); mac.evaluate("DASH.app.syncNow()"); mac.evaluate("DASH.app.flush()"); mac.wait_for_timeout(300)
    mac.click('.mtop:has-text("File")'); mac.click('[data-act="encryption"]'); mac.wait_for_selector("#vaultsetup")
    mac.fill("#vp1", "correct horse battery 12000"); mac.fill("#vp2", "correct horse battery 12000"); mac.click("#vs-ok")
    mac.wait_for_selector("#rk-value", timeout=20000); mac.check("#rk-done"); mac.click("#rk-ok")
    mac.wait_for_function("() => (document.querySelector('#toast')||{}).textContent && document.querySelector('#toast').textContent.startsWith('Data folder encrypted')", timeout=20000)
    mac.evaluate("DASH.app.syncNow()"); mac.wait_for_timeout(600)
    mac.click('.tab[data-view="insights"]'); mac.wait_for_selector("#view-insights .iw-card", timeout=15000); mac.wait_for_timeout(800)
    txt = mac.inner_text("#view-insights")
    check(mac.evaluate("!!DASH.app.state.snap && !DASH.app.state.snap.example"), "Part B: the folder snapshot is loaded as real data")
    check("EXAMPLE DATA" not in txt, "Part B: no EXAMPLE DATA label on real data")
    muted = mac.eval_on_selector_all("#view-insights .iw-card:has(.mute)", "e => e.map(x => x.id)")
    check({"c-sleep", "c-hrv", "c-scatter", "c-energy", "c-tvse", "c-recov", "c-best"} <= set(muted), f"Part B: health, energy and focus cards are muted ({muted})")
    check(mac.eval_on_selector_all("#c-sleep .mute button[data-import]", "e => e.length") == 1 and "import a health auto export file" in mac.inner_text("#c-sleep").lower(), "Part B: the Sleep card offers 'Import a Health Auto Export file'")
    live = [x for x in ["c-comms", "c-travel", "c-insights"] if mac.query_selector(f"#{x}") is not None and mac.query_selector(f"#{x} .mute") is None]
    check(len(live) == 3, f"Part B: Comms (with meetings), Travel and Top insights are live ({live})")
    check("no tz data" in mac.inner_text("#c-travel"), "Part B: Travel says 'no tz data' until segments carry tz")
    cn = mac.evaluate("DASH.isphere.counts()"); check(cn["nodes"] > 5, f"Part B: the sphere is built from real feeds ({cn['nodes']} nodes)")
    check(mac.evaluate("DASH.insights && !!DASH.insights.mount"), "Part B: DASH.insights.mount exists")
    check("Insights" in mac.inner_text('.tab[data-view="insights"]'), "Part B: tab label")
    if SHOTS: mac.screenshot(path=str(SHOTS / "insights-tab-real-no-health-1600x1000.png"))
    L = layout(mac); check(not L["overlaps"] and not L["over"], f"Part B: no overlap at 1600x1000 ({L['overlaps'][:2]} {L['over'][:3]})")
    # M2: injection
    inj = mac.evaluate("""() => ({ fixedB: document.querySelectorAll('#view-insights b[style*="inset"], #view-insights i[style*="inset"]').length, anyInj: document.querySelectorAll('#view-insights [style*="#f0f"], #view-insights [style*="#0ff"]').length })""")
    check(inj["fixedB"] == 0 and inj["anyInj"] == 0, f"M2: no injected element exists in the wall ({inj})")
    ttxt = mac.inner_text("#c-travel")
    check("QATRIP" in ttxt and "<i style" in ttxt, f"M2: the Travel card shows the trip name as literal text ({ttxt[-120:]!r})")
    for lab in (INJ_ACC, INJ_TRIP):
        node = mac.evaluate("(l) => { DASH.isphere.faceNode(l, {}); return DASH.isphere.posOf(l); }", lab)
        check(node is not None, f"M2: the sphere has a node labelled with the markup text ({lab[:12]}...)")
        if not node: continue
        mac.mouse.move(node["x"] + 400, node["y"]); mac.mouse.move(node["x"], node["y"], steps=4); mac.wait_for_timeout(250)
        tp = mac.evaluate("""() => { const t = document.querySelector('#view-insights .s3tip'); return t ? { shown: getComputedStyle(t).display !== 'none', text: t.innerText, kids: [...t.querySelectorAll('*')].map(e => e.tagName + ':' + (e.getAttribute('style') || '')).filter(s => /inset|#f0f|#0ff/.test(s)) } : null; }""")
        check(tp and tp["shown"] and "QA" in tp["text"] and "<" in tp["text"] and not tp["kids"], f"M2: the tooltip shows the label as text, with no injected element ({(tp or {}).get('kids')})")
    check(mac.evaluate("(() => { const e = document.elementFromPoint(800, 500); return !e || !/inset/.test(e.getAttribute('style') || ''); })()"), "M2: nothing covers the wall")
    if SHOTS: mac.screenshot(path=str(SHOTS / "insights-tab-injection-names-1600x1000.png"))
    # standalone page
    wp = c.new_page(); hook(wp, "SA"); wp.goto((app / "insights.html").as_uri() + f"?now={NOW}&machine=mac&cycle=0&calm=1&range=month")
    wp.wait_for_selector("#view-insights .iw-card .cbody svg", timeout=15000); wp.wait_for_timeout(800)
    check("index.html" in wp.url and "standalone=1" in wp.url, f"standalone: insights.html opens the shared app page in wall-only mode ({wp.url[-70:]})")
    check(wp.evaluate("document.documentElement.classList.contains('iw-standalone')") and not wp.evaluate("(() => { const h = document.querySelector('header.top'); return !!h && h.getClientRects().length > 0; })()"), "standalone: html.iw-standalone hides the app header")
    check(wp.eval_on_selector_all("#view-insights .grid > .iw-card", "e => e.length") == 12, "standalone: the same 12-card wall")
    check(wp.evaluate("!!DASH.app.state.snap && !DASH.app.state.snap.example"), "standalone: reads the same folder data as the tab")
    L = layout(wp); check(not L["overlaps"] and not L["over"] and not L["docOver"], f"standalone: no overlap at 1600x1000 ({L['overlaps'][:2]} {L['over'][:3]})")
    hgt = wp.evaluate("document.querySelector('#view-insights .wall').getBoundingClientRect().height")
    check(hgt >= 900, f"standalone: the wall is at least 900 px tall ({hgt:.0f})")
    if SHOTS: wp.screenshot(path=str(SHOTS / "insights-wall-page-real-no-health-1600x1000.png"))
    c.close(); b.close()
check(not errors, f"no page errors or console errors ({errors[:3]})")
check(not csp, f"no CSP violations ({csp[:3]})")
check(not reqs, f"only file:// requests ({reqs[:3]})")
shutil.rmtree(tmp, ignore_errors=True)   # the encrypted fictional folder is not left in /tmp
print("T46 " + ("OK" if ok else "FAILED")); sys.exit(0 if ok else 1)
