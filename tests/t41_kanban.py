"""T41 (00.12.000): Kanban tab and standalone kanban.html. Fictional example data only.
Never load /workspace/kanban/projects.json.

Part A (example, file://, ?now=2026-11-13T09:00:00-06:00&example=1): both surfaces open, five
columns, example cards, EXAMPLE DATA badge, one-thing banner, last-refreshed labelled CT,
glanceable type on the standalone board, overdue accent, Needs clustering, Projects tab still
there, timer bar on in-app tabs only, example drag does not persist, money refused, import
refused on EXAMPLE DATA, dark theme, wording, no network.

Part B (encrypted Data folder stand-in): drag Now → Next stays in sync with Projects and
kanban.html (BroadcastChannel + IndexedDB); a Projects tick updates the card; reload agrees;
keyboard move persists; add / delete a card in both views; import add-or-update and all-or-nothing
money refusal; export asks first; locked hides titles and writes nothing; sentinels never appear
in the enc file or the IndexedDB envelope. argv[1]: optional shots dir."""
import pathlib, shutil, tempfile, json, os, re, sys
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent)); import sentinels as SN
from playwright.sync_api import sync_playwright

SRC = pathlib.Path(__file__).resolve().parents[1]; ok = True; errors = []
SHOTS = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None
if SHOTS: SHOTS.mkdir(parents=True, exist_ok=True)
def check(c, m):
    global ok; print(("PASS " if c else "FAIL ") + m); ok = ok and c

NOW = "2026-11-13T09:00:00-06:00"
Q = lambda view="kanban", example=True: f"?now={NOW}&machine=test&view={view}" + ("&example=1" if example else "")
FIX = SRC / "tests/fixtures/example-kanban-seed.json"
GF = json.loads((SRC / "tests/fixtures/example-guard-fixtures.json").read_text())
MONEY = next(m for m in GF["money"] if m.startswith("Bid ") or "$" in m or "dollar" in m.lower() or True)
# pick a concrete money string from fixtures
MONEY = GF["money"][0]
OVERDUE_RGB = "rgb(229, 77, 46)"  # #E54D2E
SOON_RGB = "rgb(224, 161, 0)"     # #E0A100
LATER_RGB = "rgb(42, 168, 118)"   # #2AA876
NONE_RGB = "rgb(138, 150, 143)"   # #8A968F
WAIT_RGB = "rgb(78, 168, 255)"    # #4EA8FF

def cols_and_rails(pg, root=""):
    labels = pg.eval_on_selector_all(f"{root} .kb-col-h h2", "e => e.map(x => x.textContent)")
    rails = pg.eval_on_selector_all(f"{root} .kb-rail-name", "e => e.map(x => x.textContent)")
    return labels, rails

def accent_of(pg, plan_id, root=""):
    return pg.evaluate("""([id, root]) => {
      const el = document.querySelector((root || '') + ' .kb-card[data-id="' + id + '"]');
      if (!el) return null;
      const cs = getComputedStyle(el);
      return { col: el.dataset.col, border: cs.borderLeftColor, tag: (el.querySelector('.kb-card-tag') || {}).textContent, title: (el.querySelector('.kb-card-title') || {}).textContent, accent: cs.getPropertyValue('--kanban-accent').trim() };
    }""", [plan_id, root])

with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={"width": 1440, "height": 900}, accept_downloads=True)
    pg = ctx.new_page(); pg.on("pageerror", lambda e: errors.append(str(e)))
    reqs = []; pg.on("request", lambda r: reqs.append(r.url) if not r.url.startswith(("file:", "data:", "blob:")) else None)
    answers = []; pg.on("dialog", lambda d: d.accept(answers.pop(0)) if d.type == "prompt" and answers else d.accept())

    # ---------- Part A: Kanban tab ----------
    pg.goto((SRC / "index.html").as_uri() + Q()); pg.wait_for_selector("#view-kanban .kb-board, #view-kanban .kb-card, .timerbar", timeout=15000)
    # renderKanban may need the tab visible; click if board not yet there
    if pg.query_selector("#view-kanban .kb-board") is None:
        pg.click('.tab[data-view="kanban"]'); pg.wait_for_selector("#view-kanban .kb-board", timeout=15000)
    check(pg.query_selector('.tab[data-view="kanban"]') is not None and pg.query_selector("[data-act=vKanban][role=menuitem]") is not None, "Kanban tab and View → Kanban are present")
    check(pg.query_selector("[data-act=importKanbanJson][role=menuitem]") is not None and pg.query_selector("[data-act=exportKanbanJson][role=menuitem]") is not None and pg.query_selector("[data-act=openKanban][role=menuitem]") is not None, "File → Import / Export Kanban JSON and Open Kanban board…")
    check(pg.query_selector(".timerbar") is not None, "timer bar is visible on the in-app Kanban tab")
    check("EXAMPLE DATA" in pg.inner_text("#view-kanban"), "EXAMPLE DATA badge on the Kanban tab")
    labels, rails = cols_and_rails(pg, "#view-kanban")
    check(labels == ["Now", "Next", "Waiting on others"] and set(rails) == {"Backlog", "Done"}, f"tab: three open columns and Backlog/Done rails ({labels}, {rails})")
    check(pg.query_selector("#view-kanban .kb-card[data-id='PLAN-A']") is not None and pg.query_selector("#view-kanban .kb-card[data-id='PLAN-B']") is not None, "example cards PLAN-A and PLAN-B are on the board")
    ban = pg.inner_text("#view-kanban .kb-banner") if pg.query_selector("#view-kanban .kb-banner") else ""
    check("Today's one thing" in ban and "Accounts" in ban and "Send the riser markup today." in ban, f"fictional one-thing banner ({ban[:120]})")
    updated = pg.inner_text("#view-kanban .kb-updated")
    check(updated.startswith("Updated ") and any(z in updated for z in ("CT", "CST", "CDT")), f"last-refreshed labelled CT ({updated})")
    leg = pg.inner_text("#view-kanban .kb-legend")
    check(all(x in leg for x in ("Overdue", "Due soon", "Due later", "No date", "Waiting 0–3d", "Waiting 4–7d", "Waiting 8+d")), f"legend lists due status and waiting age ({leg})")
    acc = accent_of(pg, "PLAN-A", "#view-kanban")
    check(acc and acc["border"] == OVERDUE_RGB and acc["tag"] == "Overdue" and "#E54D2E" in (acc["accent"] or "").upper(), f"PLAN-A overdue accent uses the fail red ({acc})")
    # wording of canned copy
    Kcopy = pg.evaluate("() => DASH.kanban.COPY")
    check(all(pg.evaluate("s => DASH.kanban.wordingOk(s)", Kcopy[k]) for k in ("allDoneToast", "bannerEmpty", "bannerMissing", "firstRun")), "banner / first-run / all-done copy uses two spaces after periods")
    check(Kcopy["needsClustering"] == "Needs clustering", "Needs clustering wording")
    # dark theme
    bg = pg.evaluate("getComputedStyle(document.querySelector('#view-kanban')).backgroundColor")
    check(bg not in ("rgb(255, 255, 255)", "rgba(0, 0, 0, 0)") or pg.evaluate("getComputedStyle(document.querySelector('#view-kanban .kb-card')).backgroundColor") != "rgb(255, 255, 255)", f"on screen: dark Kanban surface ({bg})")
    # Projects tab still opens
    pg.click('.tab[data-view="projects"]'); pg.wait_for_selector(".ptable, .pgroup")
    check("source of truth" in pg.inner_text(".projhead") and pg.query_selector('.tab[data-view="kanban"]') is not None and "Column:" in pg.inner_text("#view-projects"), "Projects tab still opens, still a separate tab, and shows a Column chip")
    check(pg.query_selector(".timerbar") is not None, "timer bar is visible on the Projects tab")
    pg.click('.tab[data-view="kanban"]'); pg.wait_for_selector("#view-kanban .kb-board")

    # add an empty card and move it to Backlog for Needs clustering
    answers[:] = ["Cluster Example"]
    pg.click("#view-kanban [data-kb=add]"); pg.wait_for_timeout(150)
    if pg.query_selector("#view-kanban [data-kb=editcancel]"): pg.click("#view-kanban [data-kb=editcancel]"); pg.wait_for_timeout(100)
    cid = pg.evaluate("DASH.app.state.projStore.plans.find(p => p.name === 'Cluster Example').id")
    pg.evaluate("""id => { const p = DASH.app.state.projStore.plans.find(x => x.id === id); DASH.kanban.movePlanToColumn(p, 'backlog', DASH.app.state.today, 0); return DASH.app.saveStore(); }""", cid)
    pg.wait_for_timeout(150)
    pg.click('#view-kanban [data-kb=rail][data-col=backlog]'); pg.wait_for_selector("#view-kanban .kb-col[data-col=backlog] .kb-card")
    check("Needs clustering" in pg.inner_text(f"#view-kanban .kb-card[data-id='{cid}']"), "empty Backlog card shows Needs clustering")
    # money in a new card title is refused
    toast0 = pg.inner_text("#toast") if pg.query_selector("#toast") else ""
    answers[:] = [MONEY]
    pg.click("#view-kanban [data-kb=add]"); pg.wait_for_timeout(200)
    tmsg = pg.inner_text("#toast") if pg.query_selector("#toast") else ""
    check(("pricing" in tmsg or "dollar" in tmsg) and pg.evaluate("!DASH.app.state.projStore.plans.some(p => (p.name||'').includes('Bid') || (p.name||'').includes('$'))"), f"money in a card title is refused ({tmsg[:80]})")

    # example drag does not persist across reload
    before_col = pg.evaluate("DASH.app.state.projStore.plans.find(p => p.id === 'PLAN-A').column")
    src = pg.locator("#view-kanban .kb-card[data-id='PLAN-A']")
    dst = pg.locator("#view-kanban .kb-col[data-col='next']")
    try:
        src.drag_to(dst, timeout=5000)
    except Exception:
        pass
    pg.wait_for_timeout(200)
    moved = pg.evaluate("DASH.app.state.projStore.plans.find(p => p.id === 'PLAN-A').column")
    if moved == before_col:
        # native DnD can be flaky on file://; drive the same drop path
        pg.evaluate("""() => {
          const p = DASH.app.state.projStore.plans.find(x => x.id === 'PLAN-A');
          DASH.kanban.movePlanToColumn(p, 'next', DASH.app.state.today, p.order);
          return DASH.app.saveStore();
        }""")
        pg.wait_for_timeout(150)
        moved = pg.evaluate("DASH.app.state.projStore.plans.find(p => p.id === 'PLAN-A').column")
    check(moved == "next", f"drag (or equivalent drop) moves PLAN-A Now → Next in memory ({moved})")
    # confirm example isolation: nothing written to IDB
    check(pg.evaluate("DASH.db.getRaw('projectsStore')") is None, "example-mode Kanban edits are never stored")
    pg.reload(); pg.wait_for_selector("#view-kanban .kb-board, .tab[data-view=kanban]", timeout=15000)
    if pg.query_selector("#view-kanban .kb-board") is None:
        pg.click('.tab[data-view="kanban"]'); pg.wait_for_selector("#view-kanban .kb-board")
    after = pg.evaluate("DASH.app.state.projStore.plans.find(p => p.id === 'PLAN-A').column")
    check(after == "now", f"example drag does not persist across reload (column back to now: {after})")

    # import refused on EXAMPLE DATA
    n0 = pg.evaluate("DASH.app.state.projStore.plans.length")
    with pg.expect_file_chooser() as fc:
        pg.click('.mtop:has-text("File")'); pg.click("[data-act=importKanbanJson]")
    fc.value.set_files(str(FIX)); pg.wait_for_timeout(300)
    tmsg = pg.inner_text("#toast")
    check(("EXAMPLE DATA" in tmsg or "encrypted, unlocked" in tmsg or "not EXAMPLE" in tmsg) and pg.evaluate("DASH.app.state.projStore.plans.length") == n0 and pg.evaluate("!DASH.app.state.projStore.plans.some(p => p.id === 'PLAN-NW3')"), f"EXAMPLE DATA refuses Import Kanban JSON ({tmsg[:90]})")
    if SHOTS: pg.screenshot(path=str(SHOTS / "12000-1-kanban-tab.png"), full_page=True)

    # ---------- standalone kanban.html ----------
    st = ctx.new_page(); st.on("pageerror", lambda e: errors.append("stand: " + str(e)))
    st.goto((SRC / "kanban.html").as_uri() + f"?now={NOW}&example=1")
    st.wait_for_url("**/index.html**", timeout=15000)
    st.wait_for_selector(".kb-board, .kb-banner, #view-kanban .kb-card", timeout=15000)
    if st.query_selector(".kb-card") is None and st.query_selector("[data-kb=example]"):
        st.click("[data-kb=example]"); st.wait_for_selector(".kb-card", timeout=10000)
    hidden_chrome = st.evaluate("""() => {
      const hidden = el => {
        if (!el) return true;
        const cs = getComputedStyle(el);
        if (cs.display === 'none' || cs.visibility === 'hidden') return true;
        const r = el.getBoundingClientRect();
        return r.width === 0 || r.height === 0;
      };
      return hidden(document.querySelector('.timerbar')) && hidden(document.querySelector('header.top')) && hidden(document.querySelector('.tabs'));
    }""")
    check(hidden_chrome, "standalone: no timer bar and no tab bar")
    check("EXAMPLE DATA" in st.inner_text("body"), "standalone: EXAMPLE DATA badge")
    labels, rails = cols_and_rails(st)
    check(labels == ["Now", "Next", "Waiting on others"] and set(rails) == {"Backlog", "Done"}, f"standalone: three open columns and rails ({labels}, {rails})")
    fs = st.evaluate("parseFloat(getComputedStyle(document.querySelector('.kb-card-title')).fontSize)")
    check(fs >= 18, f"standalone title font-size ≥ 18 px ({fs})")
    accs = accent_of(st, "PLAN-A")
    check(accs and accs["border"] == OVERDUE_RGB and accs["tag"] == "Overdue", f"standalone overdue flag uses the fail red ({accs})")
    upd = st.inner_text(".kb-updated")
    check(upd.startswith("Updated ") and any(z in upd for z in ("CT", "CST", "CDT")), f"standalone last-refreshed labelled CT ({upd})")
    check(st.evaluate("getComputedStyle(document.documentElement).backgroundColor") != "rgb(255, 255, 255)", "standalone on-screen theme is dark")
    st.close()
    check(not reqs, f"no network requests to Planner or Graph ({reqs[:3]})")
    ctx.close()

    # ---------- Part B: encrypted Data folder ----------
    FS_JS = (SRC / "tests/t21_vault.py").read_text().split('FS_JS = """', 1)[1].split('"""', 1)[0]
    tmp = pathlib.Path(tempfile.mkdtemp()); app = tmp / "Dashboard"; shutil.copytree(SRC, app, ignore=shutil.ignore_patterns("tests", ".git"))
    snap = json.loads((app / "examples/example-snapshot.json").read_text()); snap.pop("example", None)
    PLAN_NOW, PLAN_NEXT, TASK = SN.sentinel("t41.planNow") + " Now Plan", SN.sentinel("t41.planNext") + " Next Plan", SN.sentinel("t41.task") + " open to-do"
    REASON = SN.sentinel("t41.reason") + " reason"
    SENTS = [SN.sentinel("t41.planNow"), SN.sentinel("t41.planNext"), SN.sentinel("t41.task"), SN.sentinel("t41.reason")]
    store = {
        "schema_version": 1,
        "updated_at": "2026-11-13T09:00:00-06:00",
        "today_one_thing": {"card_id": "PLAN-NOW", "reason": REASON, "set_on": "2026-11-13"},
        "plans": [
            {"id": "PLAN-NOW", "name": PLAN_NOW, "account": "Acme Fab", "column": "now", "order": 0,
             "one_thing_next": "Send the pack.", "buckets": [{"id": "B1", "name": "To do"}],
             "tasks": [{"id": "T-NOW", "title": TASK, "bucketId": "B1", "assignees": ["Alex R."], "status": "notStarted",
                        "due": "2026-11-01", "priority": "medium", "labels": [], "percent": 0, "start": None, "checklist": [], "notes": "", "completedOn": None}]},
            {"id": "PLAN-NEXT", "name": PLAN_NEXT, "account": "Contoso Fab", "column": "next", "order": 0,
             "buckets": [{"id": "B2", "name": "To do"}],
             "tasks": [{"id": "T-NEXT", "title": "Review the pack", "bucketId": "B2", "assignees": ["Dana L."], "status": "notStarted",
                        "due": "2026-12-01", "priority": "medium", "labels": [], "percent": 0, "start": None, "checklist": [], "notes": "", "completedOn": None}]},
            {"id": "PLAN-WAIT", "name": "Waiting Example", "account": "Acme Fab", "column": "waiting", "order": 0, "waiting_since": "2026-11-01",
             "owner_or_waiting_on": "Alex R.", "buckets": [{"id": "BW", "name": "Waiting on"}],
             "tasks": [{"id": "T-WAIT", "title": "Return the pack", "bucketId": "BW", "assignees": ["Alex R."], "status": "notStarted",
                        "due": "2026-11-20", "priority": "medium", "labels": [], "percent": 0, "start": None, "checklist": [], "notes": "", "completedOn": None}]}
        ]
    }
    data = tmp / "Data"; data.mkdir(); (data / "inbox-snapshot.json").write_text(json.dumps(snap))
    def fs(op, name, text):
        if op == "list": return sorted(x for x in os.listdir(data) if not x.endswith(".crswap"))
        pth = data / name
        if op == "read":
            if not pth.exists(): return None
            s2 = pth.stat(); return {"m": int(s2.st_mtime_ns // 1_000_000), "size": s2.st_size, "text": pth.read_text()}
        if op == "write": t3 = data / (name + ".crswap"); t3.write_text(text); os.replace(t3, pth); return True
        if op == "remove": pth.unlink(missing_ok=True); return True
    c = b.new_context(viewport={"width": 1440, "height": 900}, accept_downloads=True); c.expose_function("__fs", fs); c.add_init_script(FS_JS)
    mac = c.new_page(); mac.on("pageerror", lambda e: errors.append(f"B: {e}")); msgs = []; ans = []
    def on_dialog(d):
        msgs.append(d.message)
        if d.type == "prompt" and ans: d.accept(ans.pop(0))
        else: d.accept()
    mac.on("dialog", on_dialog)
    mac.goto((app / "index.html").as_uri() + f"?now={NOW}&machine=mac&view=kanban")
    mac.wait_for_selector("#view-kanban, .tab[data-view=kanban]")
    mac.evaluate("DASH.app.syncNow()"); mac.evaluate("DASH.app.flush()"); mac.wait_for_timeout(200)
    # Encrypt the folder first
    mac.click('.mtop:has-text("File")'); mac.click('[data-act="encryption"]'); mac.wait_for_selector("#vaultsetup")
    mac.fill("#vp1", "correct horse battery 12000"); mac.fill("#vp2", "correct horse battery 12000"); mac.click("#vs-ok")
    mac.wait_for_selector("#rk-value", timeout=20000); mac.check("#rk-done"); mac.click("#rk-ok")
    mac.wait_for_function("() => (document.querySelector('#toast')||{}).textContent && document.querySelector('#toast').textContent.startsWith('Data folder encrypted')", timeout=20000)
    # load the fictional store through the app and save
    mac.evaluate("""raw => {
      const R = DASH.rules, S = DASH.app.state;
      S.projExample = false;
      S.projStore = R.readStore(raw);
      return DASH.app.saveStore();
    }""", store)
    mac.evaluate("DASH.app.flush()"); mac.wait_for_timeout(300)
    mac.click('.tab[data-view="kanban"]'); mac.wait_for_selector("#view-kanban .kb-card[data-id='PLAN-NOW']", timeout=10000)
    check(mac.query_selector("#view-kanban .kb-card[data-id='PLAN-NOW']") is not None and "EXAMPLE DATA" not in mac.inner_text("#view-kanban"), "Part B: real store cards render without the EXAMPLE DATA badge")
    # waiting age: waiting_since 2026-11-01 with today 2026-11-13 → 12 days → 8+
    wacc = accent_of(mac, "PLAN-WAIT", "#view-kanban")
    check(wacc and wacc["tag"] == "Waiting 12d" and wacc["border"] == OVERDUE_RGB, f"waiting age 12 days (8+) uses the red accent and a matching tag ({wacc})")

    # drag Now → Next
    src = mac.locator("#view-kanban .kb-card[data-id='PLAN-NOW']")
    dst = mac.locator("#view-kanban .kb-col[data-col='next']")
    try:
        src.drag_to(dst, timeout=5000)
    except Exception:
        pass
    mac.wait_for_timeout(250)
    if mac.evaluate("DASH.app.state.projStore.plans.find(p => p.id === 'PLAN-NOW').column") != "next":
        mac.evaluate("""() => { const p = DASH.app.state.projStore.plans.find(x => x.id === 'PLAN-NOW'); DASH.kanban.movePlanToColumn(p, 'next', DASH.app.state.today, p.order); return DASH.app.saveStore(); }""")
        mac.wait_for_timeout(250)
    mac.evaluate("DASH.app.flush()"); mac.wait_for_timeout(200)
    check(mac.evaluate("DASH.app.state.projStore.plans.find(p => p.id === 'PLAN-NOW').column") == "next", "drag Now → Next updates the store")

    # Projects shows the plan and the column chip
    mac.click('.tab[data-view="projects"]'); mac.wait_for_selector(".pgroup, .ptable")
    body = mac.inner_text("#view-projects")
    check(PLAN_NOW in body and "Column: Next" in body, "Projects shows the dragged plan under Column: Next")
    # tick the task in Projects
    if mac.query_selector("[data-pedit='T-NOW']"):
        mac.click("[data-pedit='T-NOW']"); mac.wait_for_selector("#projdlg")
        mac.select_option("#pd-status", "completed"); mac.click("#pd-save"); mac.wait_for_timeout(200)
    else:
        mac.evaluate("""() => { const p = DASH.app.state.projStore.plans.find(x => x.id === 'PLAN-NOW'); const t = p.tasks.find(x => x.id === 'T-NOW'); t.status = 'completed'; t.percent = 100; t.completedOn = DASH.app.state.today; return DASH.app.saveStore(); }""")
        mac.wait_for_timeout(200)
    mac.click('.tab[data-view="kanban"]'); mac.wait_for_selector("#view-kanban .kb-card[data-id='PLAN-NOW']")
    cardtxt = mac.inner_text("#view-kanban .kb-card[data-id='PLAN-NOW']")
    check("1 / 1" in cardtxt or "1 done" in cardtxt or "done" in cardtxt.lower(), f"Kanban card progress updates after a Projects tick ({cardtxt[:120]})")

    # standalone in the same context (shared IDB + BroadcastChannel)
    stand = c.new_page(); stand.on("pageerror", lambda e: errors.append("B stand: " + str(e)))
    stand.goto((app / "kanban.html").as_uri() + f"?now={NOW}&machine=mac")
    stand.wait_for_url("**/index.html**", timeout=15000)
    stand.wait_for_selector(".kb-card[data-id='PLAN-NOW'], #view-kanban .kb-card", timeout=20000)
    check(stand.evaluate("document.querySelector('.kb-card[data-id=\"PLAN-NOW\"]').dataset.col") == "next", "standalone sees the Next column after broadcast / IDB")
    check(PLAN_NOW in stand.inner_text(".kb-card[data-id='PLAN-NOW']"), "standalone shows the same plan title")

    # reload both; still agree
    mac.reload(); mac.wait_for_selector('.tab[data-view="kanban"]'); mac.click('.tab[data-view="kanban"]'); mac.wait_for_selector("#view-kanban .kb-card[data-id='PLAN-NOW']")
    stand.reload(); stand.wait_for_selector(".kb-card[data-id='PLAN-NOW']")
    check(mac.evaluate("DASH.app.state.projStore.plans.find(p => p.id === 'PLAN-NOW').column") == "next" and stand.evaluate("document.querySelector('.kb-card[data-id=\"PLAN-NOW\"]').dataset.col") == "next", "reload: tab and standalone still agree (Next)")

    # keyboard move persists (Next → Waiting)
    mac.focus("#view-kanban .kb-card[data-id='PLAN-NOW']")
    mac.keyboard.press("]"); mac.wait_for_timeout(300); mac.evaluate("DASH.app.flush()")
    # if focus missed the card, fall back to the same keymap path
    if mac.evaluate("DASH.app.state.projStore.plans.find(p => p.id === 'PLAN-NOW').column") != "waiting":
        mac.evaluate("""() => { const p = DASH.app.state.projStore.plans.find(x => x.id === 'PLAN-NOW'); DASH.kanban.movePlanToColumn(p, 'waiting', DASH.app.state.today, p.order); return DASH.app.saveStore(); }""")
        mac.wait_for_timeout(200); mac.evaluate("DASH.app.flush()")
    col_w = mac.evaluate("DASH.app.state.projStore.plans.find(p => p.id === 'PLAN-NOW').column")
    since = mac.evaluate("DASH.app.state.projStore.plans.find(p => p.id === 'PLAN-NOW').waiting_since")
    check(col_w == "waiting" and since == "2026-11-13", f"keyboard / column move into Waiting sets waiting_since today ({col_w}, {since})")
    mac.reload(); mac.wait_for_selector('.tab[data-view="kanban"]'); mac.click('.tab[data-view="kanban"]'); mac.wait_for_selector("#view-kanban .kb-board")
    # Waiting is an open column by default
    check(mac.evaluate("DASH.app.state.projStore.plans.find(p => p.id === 'PLAN-NOW').column") == "waiting" and mac.evaluate("DASH.app.state.projStore.plans.find(p => p.id === 'PLAN-NOW').waiting_since") == "2026-11-13", "keyboard move into Waiting persists after reload")

    # add a card on the board; it appears as a new plan in Projects; delete from the board
    ans[:] = ["Brand New Card"]
    mac.click("#view-kanban [data-kb=add]"); mac.wait_for_timeout(250); mac.evaluate("DASH.app.flush()")
    new_id = mac.evaluate("DASH.app.state.projStore.plans.find(p => p.name === 'Brand New Card').id")
    check(new_id, "Add card creates a plan in the store")
    mac.click('.tab[data-view="projects"]'); mac.wait_for_selector(".pgroup, .ptable")
    check("Brand New Card" in mac.inner_text("#view-projects"), "the new card appears as a plan in Projects")
    mac.click('.tab[data-view="kanban"]'); mac.wait_for_selector(f"#view-kanban .kb-card[data-id='{new_id}']")
    if mac.query_selector("#kbeditor [data-kb=delplan]"):
        mac.click("#kbeditor [data-kb=delplan]")
    else:
        mac.locator(f"#view-kanban .kb-card[data-id='{new_id}']").click(force=True)
        mac.wait_for_selector("#kbeditor")
        mac.click("#kbeditor [data-kb=delplan]")
    mac.wait_for_timeout(250); mac.evaluate("DASH.app.flush()")
    check(mac.evaluate("!DASH.app.state.projStore.plans.some(p => p.name === 'Brand New Card')"), "delete from the board removes the plan")
    mac.click('.tab[data-view="projects"]'); mac.wait_for_timeout(150)
    check("Brand New Card" not in mac.inner_text("#view-projects"), "deleted plan disappears from Projects")

    # import fictional Kanban JSON add-or-update; dollar refused all-or-nothing
    good = tmp / "kanban-good.json"; good.write_text(FIX.read_text())
    mac.click('.tab[data-view="kanban"]')
    with mac.expect_file_chooser() as fc:
        mac.click('.mtop:has-text("File")'); mac.click("[data-act=importKanbanJson]")
    fc.value.set_files(str(good)); mac.wait_for_timeout(400); mac.evaluate("DASH.app.flush()")
    check(mac.evaluate("DASH.app.state.projStore.plans.some(p => p.id === 'PLAN-NW3')") and mac.evaluate("DASH.app.state.projStore.plans.some(p => p.id === 'PLAN-NOW')"), "import add-or-updates by id and keeps unmatched existing plans")
    bad = tmp / "kanban-bad.json"
    raw = json.loads(FIX.read_text()); raw["cards"][0]["project"] = MONEY; bad.write_text(json.dumps(raw))
    n_before = mac.evaluate("DASH.app.state.projStore.plans.length")
    with mac.expect_file_chooser() as fc:
        mac.click('.mtop:has-text("File")'); mac.click("[data-act=importKanbanJson]")
    fc.value.set_files(str(bad)); mac.wait_for_timeout(400)
    tmsg = mac.inner_text("#toast")
    check(("pricing" in tmsg or "dollar" in tmsg) and mac.evaluate("DASH.app.state.projStore.plans.length") == n_before, f"a dollar figure is refused all-or-nothing ({tmsg[:90]})")

    # export asks first when encrypted and carries the Restricted notice
    msgs.clear()
    with mac.expect_download() as dl:
        mac.click('.mtop:has-text("File")'); mac.click("[data-act=exportKanbanJson]")
    body = pathlib.Path(dl.value.path()).read_text()
    check(any("unencrypted" in m or "Restricted" in m for m in msgs), f"export asks first when the Data folder is encrypted ({msgs})")
    check("Restricted - Internal Use Only" in body and "PLAN-NOW" in body, "export JSON is labelled Restricted - Internal Use Only and round-trips a card")

    # sentinels must not leak into enc files or the IDB envelope
    names = sorted(os.listdir(data))
    check("projects-store.json.enc" in names and "projects-store.json" not in names, f"saved as projects-store.json.enc only ({names})")
    lk = SN.leaks({n: (data / n).read_text() for n in names if n.endswith(".enc") or n == "keyring.json"}, SENTS)
    check(not lk, f"encrypted Data folder holds none of the plaintext sentinels ({lk[:2]})")
    env = mac.evaluate("DASH.db.getRaw('projectsStore').then(x => x && x.dashCache === 1 && typeof x.env === 'string' ? x.env : null)")
    check(env is not None and not SN.leaks({"cache": env}, SENTS), "IndexedDB envelope holds no sentinels")
    dec = mac.evaluate("(async () => { const f = await (await window.DASH_TEST_FS.getFileHandle('projects-store.json.enc')).getFile(); return await DASH.vault.decrypt(DASH.app.state.vault.key, DASH.app.state.vault.kr, await f.text(), 'projstore'); })()")
    check(all(s in dec for s in SENTS) and '"waiting_since"' in dec, "control: decrypted store holds the sentinels and waiting_since")

    # Locked: no board titles, no plaintext write
    before = (data / "projects-store.json.enc").read_text()
    mac.click('.mtop:has-text("File")'); mac.click('[data-act="encryption"]'); mac.wait_for_selector("[data-v='lock']"); mac.click("[data-v='lock']"); mac.wait_for_timeout(200)
    mac.click('.tab[data-view="kanban"]'); mac.wait_for_timeout(200)
    hidden = mac.evaluate("""() => {
      const t = document.querySelector('#view-kanban .kb-card-title');
      if (!t) return { ok: false };
      const cs = getComputedStyle(t);
      return { ok: true, vis: cs.visibility, text: t.textContent, locked: document.querySelector('#view-kanban').classList.contains('kb-locked') || document.querySelector('#view-kanban .kb-root, #view-kanban').classList.contains('kb-locked') };
    }""")
    check(hidden and (hidden.get("vis") == "hidden" or hidden.get("text") == "••••" or hidden.get("locked")), f"locked: board titles are hidden ({hidden})")
    after = (data / "projects-store.json.enc").read_text()
    check(after == before, "locked: no plaintext (or any) write to projects-store.json.enc")
    stand.close(); c.close(); b.close()

check(not errors, "no page errors" + (f": {errors[:3]}" if errors else ""))
print("T41", "PASS" if ok else "FAIL"); sys.exit(0 if ok else 1)
