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

PLAN_A_OPEN = [
    "Send riser layout markup",
    "Confirm detector spacing review",
    "Quote follow-up call",
    "Submittal comments back",
    "Site walk notes",
    "Quarterly touch",
    "Commissioning checklist",
]

def card_todos(pg, plan_id, root=""):
    return pg.evaluate("""([id, root]) => {
      const el = document.querySelector((root || '') + ' .kb-card[data-id="' + id + '"]');
      if (!el) return null;
      const items = [...el.querySelectorAll('label.kb-todo')].map(l => {
        const sp = l.querySelector('span:not(.kb-due)');
        return sp ? sp.textContent : l.textContent;
      });
      const more = [...el.querySelectorAll('.kb-cluster')].map(x => x.textContent).filter(tx => tx.trim().indexOf('+') === 0 && tx.indexOf('more') !== -1);
      return { items, more };
    }""", [plan_id, root])

def accent_of(pg, plan_id, root=""):
    return pg.evaluate("""([id, root]) => {
      const el = document.querySelector((root || '') + ' .kb-card[data-id="' + id + '"]');
      if (!el) return null;
      const cs = getComputedStyle(el);
      return { col: el.dataset.col, border: cs.borderLeftColor, tag: (el.querySelector('.kb-card-tag') || {}).textContent, title: (el.querySelector('.kb-card-title') || {}).textContent, accent: cs.getPropertyValue('--kanban-accent').trim() };
    }""", [plan_id, root])

def synth_drop(pg, card_id, dest_col, root="#view-kanban"):
    """Drive the board's native dragstart/dragover/drop path with a synthetic DataTransfer. No movePlanToColumn."""
    return pg.evaluate("""([id, dest, root]) => {
      const card = document.querySelector(root + ' .kb-card[data-id="' + id + '"]');
      const col = document.querySelector(root + ' .kb-col[data-col="' + dest + '"] .kb-col-body')
        || document.querySelector(root + ' [data-col="' + dest + '"]');
      if (!card || !col) return { ok: false, reason: 'missing ' + (!card ? 'card' : 'col') };
      const dt = new DataTransfer();
      dt.setData('text/plain', id);
      const fire = (el, type) => el.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: dt }));
      fire(card, 'dragstart');
      fire(col, 'dragover');
      const dropped = fire(col, 'drop');
      return { ok: true, dropped: dropped };
    }""", [card_id, dest_col, root])

def write_newer_unbroadcast(pg, mut_js=""):
    """Write a newer projects store to IndexedDB only, with no BroadcastChannel message (hub/folder sync shape)."""
    return pg.evaluate("""async mut => {
      const st = JSON.parse(JSON.stringify(DASH.app.state.projStore));
      if (mut) (new Function('st', mut))(st);
      const t0 = Date.parse(st.updated_at || Date.now());
      st.updated_at = new Date(t0 + 120000).toISOString();
      await DASH.db.set('projectsStore', st);
      return st.updated_at;
    }""", mut_js)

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
    check("TODAY'S ONE THING" in ban.upper() and "Accounts" in ban and "Send the riser markup today." in ban, f"fictional one-thing banner with kicker ({ban[:160]})")
    check(pg.query_selector("#view-kanban .kb-kicker") is not None, "banner has the TODAY'S ONE THING kicker")
    updated = pg.inner_text("#view-kanban .kb-updated")
    check(updated.startswith("Updated ") and any(z in updated for z in ("CT", "CST", "CDT")), f"last-refreshed labelled CT ({updated})")
    check(any(w in updated for w in ("Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat")) and ("/" in updated or "," in updated), f"Updated label includes weekday+date when the save was not today ({updated})")
    leg = pg.inner_text("#view-kanban .kb-legend")
    check(all(x in leg for x in ("Overdue", "Due soon", "Due later", "No date", "Waiting 0–3d", "Waiting 4–7d", "Waiting 8+d")), f"legend lists due status and waiting age ({leg})")
    acc = accent_of(pg, "PLAN-A", "#view-kanban")
    check(acc and acc["border"] == OVERDUE_RGB and acc["tag"] == "Overdue" and "#E54D2E" in (acc["accent"] or "").upper(), f"PLAN-A overdue accent uses the fail red ({acc})")
    check(pg.query_selector("#view-kanban .kb-col[data-col='now'] .kb-col-add") is not None, "Now header has a + button")
    check("Next:" in (pg.inner_text("#view-kanban .kb-card[data-id='PLAN-A']") or ""), "next action uses a Next: prefix")
    td = card_todos(pg, "PLAN-A", "#view-kanban")
    check(td and td["items"] == PLAN_A_OPEN and not td["more"] and "Book trip to Example City" not in td["items"], f"tab: PLAN-A shows every open to-do and no '+n more' ({td})")
    check(pg.query_selector("#view-kanban .kb-col .kb-drop") is None, "dashed drop boxes show only in empty columns (example columns have cards)")
    check(pg.query_selector("#view-kanban .kb-card[data-id='PLAN-W2']") is not None and pg.query_selector("#view-kanban .kb-card[data-id='PLAN-W6']") is not None and pg.query_selector("#view-kanban .kb-card[data-id='PLAN-W10']") is not None, "example data fills Waiting with 2/6/10-day cards (as of the example date)")
    ages = pg.evaluate("""() => {
      const today = DASH.app.state.today;
      return ['PLAN-W2','PLAN-W6','PLAN-W10'].map(id => {
        const p = DASH.app.state.projStore.plans.find(x => x.id === id);
        const a = DASH.kanban.accentForCard(DASH.kanban.planToCard(p, today), today);
        return { id, since: p.waiting_since, key: a.key, color: a.color, label: a.label };
      });
    }""")
    check(ages and ages[0]["key"] == "wait-new" and ages[1]["key"] == "wait-mid" and ages[2]["key"] == "wait-long", f"waiting ages 2/6/10 days relative to today ({ages})")
    w2, w6, w10 = (accent_of(pg, i, "#view-kanban") for i in ("PLAN-W2", "PLAN-W6", "PLAN-W10"))
    check(w2 and w2["tag"] == "Waiting 2d" and w2["border"] == WAIT_RGB, f"on-screen PLAN-W2 is blue at 2 days ({w2})")
    check(w6 and w6["tag"] == "Waiting 6d" and w6["border"] == SOON_RGB, f"on-screen PLAN-W6 is amber at 6 days ({w6})")
    check(w10 and w10["tag"] == "Waiting 10d" and w10["border"] == OVERDUE_RGB, f"on-screen PLAN-W10 is red at 10 days ({w10})")
    waiton = pg.evaluate("getComputedStyle(document.querySelector('#view-kanban .kb-waiton-acc') || document.createElement('div')).color")
    check(waiton not in ("", "rgba(0, 0, 0, 0)"), f"Waiting-on line is styled ({waiton})")
    pg.click('#view-kanban [data-kb=rail][data-col=done]'); pg.wait_for_selector("#view-kanban .kb-card[data-id='PLAN-DN']")
    dn = accent_of(pg, "PLAN-DN", "#view-kanban")
    check(dn and dn["tag"] == "Done" and (dn["accent"] or "").upper().find("8A968F") >= 0, f"Done card uses the muted accent, not Overdue ({dn})")
    pg.click('#view-kanban [data-kb=rail][data-col=backlog]'); pg.wait_for_selector("#view-kanban .kb-card[data-id='PLAN-BL']")
    check("Needs clustering" in pg.inner_text("#view-kanban .kb-card[data-id='PLAN-BL']"), "example Backlog card shows Needs clustering")
    pg.click('#view-kanban [data-kb=rail][data-col=waiting]'); pg.wait_for_selector("#view-kanban .kb-card[data-id='PLAN-W2']")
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

    # example drag does not persist across reload (real drop path only)
    before_col = pg.evaluate("DASH.app.state.projStore.plans.find(p => p.id === 'PLAN-A').column")
    sd = synth_drop(pg, "PLAN-A", "next", "#view-kanban")
    pg.wait_for_timeout(200)
    moved = pg.evaluate("DASH.app.state.projStore.plans.find(p => p.id === 'PLAN-A').column")
    check(sd.get("ok") and moved == "next", f"synthetic drop moves PLAN-A Now → Next in memory ({moved}, {sd})")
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
    # M3: Export is refused on EXAMPLE DATA (no download)
    exported = False
    try:
        with pg.expect_download(timeout=2000) as dl:
            pg.click('.mtop:has-text("File")'); pg.click("[data-act=exportKanbanJson]")
        exported = True
    except Exception:
        exported = False
    texp = pg.inner_text("#toast") if pg.query_selector("#toast") else ""
    check((not exported) and ("EXAMPLE DATA" in texp or "not available" in texp), f"EXAMPLE DATA refuses Export Kanban JSON ({texp[:90]})")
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
    check(st.query_selector("details.kb-menu-wrap") is not None and "Menu" in (st.inner_text("details.kb-menu-wrap summary") or st.inner_text("details.kb-menu-wrap")), "standalone header uses a small Menu instead of four buttons")
    tds = card_todos(st, "PLAN-A")
    check(tds and tds["items"] == PLAN_A_OPEN and not tds["more"] and "Book trip to Example City" not in tds["items"], f"standalone: PLAN-A shows every open to-do and no '+n more' ({tds})")
    st.set_viewport_size({"width": 1920, "height": 1080}); st.wait_for_timeout(100)
    width = st.evaluate("""() => {
      const m = document.querySelector('main');
      const r = m.getBoundingClientRect();
      return { max: getComputedStyle(m).maxWidth, w: Math.round(r.width) };
    }""")
    check(width["max"] in ("none", "0px") or (isinstance(width["w"], int) and width["w"] >= 1800), f"standalone main is not capped at 1440 px ({width})")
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

    # drag Now → Next (real drop path only)
    sd = synth_drop(mac, "PLAN-NOW", "next", "#view-kanban")
    mac.wait_for_timeout(250)
    mac.evaluate("DASH.app.flush()"); mac.wait_for_timeout(200)
    check(sd.get("ok") and mac.evaluate("DASH.app.state.projStore.plans.find(p => p.id === 'PLAN-NOW').column") == "next", f"synthetic drop Now → Next updates the store ({sd})")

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

    # keyboard move persists (Next → Waiting) — native keydown only, no movePlanToColumn fallback
    mac.click("#view-kanban .kb-card[data-id='PLAN-NOW']", position={"x": 8, "y": 8})
    if mac.query_selector("#kbeditor"):
        mac.keyboard.press("Escape"); mac.wait_for_timeout(150)
    mac.focus("#view-kanban .kb-card[data-id='PLAN-NOW']")
    focused = mac.evaluate("document.activeElement && document.activeElement.getAttribute('data-id')")
    check(focused == "PLAN-NOW", f"keyboard target card is focused before ] ({focused})")
    mac.keyboard.press("]"); mac.wait_for_timeout(400); mac.evaluate("DASH.app.flush()")
    col_w = mac.evaluate("DASH.app.state.projStore.plans.find(p => p.id === 'PLAN-NOW').column")
    since = mac.evaluate("DASH.app.state.projStore.plans.find(p => p.id === 'PLAN-NOW').waiting_since")
    check(col_w == "waiting" and since == "2026-11-13", f"native keyboard ] moves into Waiting and sets waiting_since today ({col_w}, {since})")
    foc_after = mac.evaluate("document.activeElement && document.activeElement.getAttribute('data-id')")
    check(foc_after == "PLAN-NOW", f"keyboard move keeps focus on the moved card ({foc_after})")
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

    # H4: board editor runs taskProblem and refuses a money title; the store is unchanged
    mac.click('.tab[data-view="kanban"]'); mac.wait_for_selector("#view-kanban .kb-card[data-id='PLAN-NEXT']")
    if mac.query_selector("#kbeditor"):
        mac.keyboard.press("Escape"); mac.wait_for_timeout(100)
    mac.locator("#view-kanban .kb-card[data-id='PLAN-NEXT'] .kb-card-title").click()
    mac.wait_for_selector("#kbeditor #kb-name")
    before_title = mac.evaluate("DASH.app.state.projStore.plans.find(p => p.id === 'PLAN-NEXT').tasks[0].title")
    mac.fill("#kbeditor [data-kb=etitle]", MONEY)
    mac.click("#kbeditor [data-kb=editsave]"); mac.wait_for_timeout(200)
    err = mac.inner_text("#kb-err") if mac.query_selector("#kb-err") else ""
    after_title = mac.evaluate("DASH.app.state.projStore.plans.find(p => p.id === 'PLAN-NEXT').tasks[0].title")
    check(("pricing" in err or "dollar" in err) and after_title == before_title and mac.query_selector("#kbeditor") is not None, f"editor refuses a money to-do title and does not save ({err[:80]}, {after_title!r})")
    mac.keyboard.press("Escape"); mac.wait_for_timeout(150)
    check(mac.query_selector("#kbeditor") is None, "Escape closes the editor")

    # M7: a redraw keeps unsaved editor typing
    mac.locator("#view-kanban .kb-card[data-id='PLAN-NEXT'] .kb-card-title").click()
    mac.wait_for_selector("#kbeditor #kb-notes")
    mac.fill("#kb-notes", "Typed draft note")
    mac.evaluate("DASH.app.render()")
    mac.wait_for_timeout(80)
    kept = mac.input_value("#kb-notes") if mac.query_selector("#kb-notes") else ""
    check(kept == "Typed draft note", f"editor draft survives a redraw ({kept!r})")
    mac.keyboard.press("Escape"); mac.wait_for_timeout(100)

    # H3: main window is on Focus; a standalone edit is heard and applied
    mac.click('.tab[data-view="focus"]'); mac.wait_for_timeout(200)
    check(mac.evaluate("DASH.app.state.view") == "focus", "main window is on Focus before the standalone edit")
    if stand.is_closed():
        raise RuntimeError("standalone page closed before H3")
    if stand.query_selector(".kb-card[data-id='PLAN-NEXT']") is None:
        stand.reload(); stand.wait_for_selector(".kb-card[data-id='PLAN-NEXT']", timeout=20000)
    sd3 = synth_drop(stand, "PLAN-NEXT", "now", "#view-kanban")
    stand.wait_for_timeout(200); stand.evaluate("DASH.app.flush()")
    mac.wait_for_function("() => (DASH.app.state.projStore.plans.find(p => p.id === 'PLAN-NEXT') || {}).column === 'now'", timeout=10000)
    check(sd3.get("ok") and mac.evaluate("DASH.app.state.projStore.plans.find(p => p.id === 'PLAN-NEXT').column") == "now" and mac.evaluate("DASH.app.state.view") == "focus", f"main window on Focus hears the standalone move (PLAN-NEXT → now) ({sd3})")

    # N3 / N2: a newer unbroadcast IDB write is not overwritten by a board move; the toast names the board
    mac.click('.tab[data-view="kanban"]'); mac.wait_for_selector("#view-kanban .kb-card[data-id='PLAN-NEXT']")
    if mac.query_selector("#kbeditor"):
        mac.keyboard.press("Escape"); mac.wait_for_timeout(100)
    col_before = mac.evaluate("DASH.app.state.projStore.plans.find(p => p.id === 'PLAN-NEXT').column")
    write_newer_unbroadcast(mac, "const p = st.plans.find(x => x.id === 'PLAN-WAIT'); if (p) p.column = 'backlog';")
    mac.wait_for_timeout(150)
    sd4 = synth_drop(mac, "PLAN-NEXT", "waiting", "#view-kanban")
    mac.wait_for_timeout(400)
    tmsg = mac.inner_text("#toast") if mac.query_selector("#toast") else ""
    check("The board was updated in another window" in tmsg and "not saved" in tmsg, f"conflict toast names the board ({tmsg[:140]})")
    check(mac.evaluate("DASH.app.state.projStore.plans.find(p => p.id === 'PLAN-NEXT').column") == col_before, "board move is not saved over a newer unbroadcast store")
    check(mac.evaluate("DASH.app.state.projStore.plans.find(p => p.id === 'PLAN-WAIT').column") == "backlog", "the newer unbroadcast column change is kept after the conflict")

    # N2: Import Kanban JSON after an unbroadcast newer write is refused and does not drop the other window's plan
    write_newer_unbroadcast(mac, """
      st.plans.push({ id: 'PLAN-SYNC', name: 'Sync Marker Plan', account: 'Acme Fab', column: 'backlog', order: 0,
        buckets: [{ id: 'B-SYNC', name: 'To do' }], tasks: [] });
    """)
    mac.wait_for_timeout(150)
    n_before = mac.evaluate("DASH.app.state.projStore.plans.length")
    with mac.expect_file_chooser() as fc:
        mac.click('.mtop:has-text("File")'); mac.click("[data-act=importKanbanJson]")
    extra = tmp / "kanban-after-sync.json"
    extra.write_text(json.dumps({
        "notice": "Restricted - Internal Use Only",
        "cards": [{ "id": "PLAN-Z9", "project": "After Sync Card", "account": "Acme Fab", "column": "now",
                    "todos": [{ "id": "T-Z9", "text": "A short to-do", "status": "open" }] }]
    }))
    fc.value.set_files(str(extra)); mac.wait_for_timeout(500)
    tmsg = mac.inner_text("#toast") if mac.query_selector("#toast") else ""
    check("updated in another window" in tmsg and "Kanban JSON imported." not in tmsg, f"import after an unbroadcast newer write is refused ({tmsg[:140]})")
    check(mac.evaluate("DASH.app.state.projStore.plans.some(p => p.id === 'PLAN-SYNC')") and mac.evaluate("!DASH.app.state.projStore.plans.some(p => p.id === 'PLAN-Z9')"), "import does not overwrite the newer store or add the imported card")
    check(mac.evaluate("DASH.db.get('projectsStore').then(s => !!(s && (s.plans || []).some(p => p.id === 'PLAN-SYNC')))"), "IndexedDB still holds the unbroadcast plan after the refused import")

    # sentinels must not leak into enc files or the IDB envelope
    names = sorted(os.listdir(data))
    check("projects-store.json.enc" in names and "projects-store.json" not in names, f"saved as projects-store.json.enc only ({names})")
    lk = SN.leaks({n: (data / n).read_text() for n in names if n.endswith(".enc") or n == "keyring.json"}, SENTS)
    check(not lk, f"encrypted Data folder holds none of the plaintext sentinels ({lk[:2]})")
    env = mac.evaluate("DASH.db.getRaw('projectsStore').then(x => x && x.dashCache === 1 && typeof x.env === 'string' ? x.env : null)")
    check(env is not None and not SN.leaks({"cache": env}, SENTS), "IndexedDB envelope holds no sentinels")
    dec = mac.evaluate("(async () => { const f = await (await window.DASH_TEST_FS.getFileHandle('projects-store.json.enc')).getFile(); return await DASH.vault.decrypt(DASH.app.state.vault.key, DASH.app.state.vault.kr, await f.text(), 'projstore'); })()")
    check(all(s in dec for s in SENTS) and '"waiting_since"' in dec, "control: decrypted store holds the sentinels and waiting_since")

    # Locked (L13): lock while the board is already on screen; do not click the tab after Lock
    before = (data / "projects-store.json.enc").read_text()
    at0 = mac.evaluate("DASH.app.state.projStore.updated_at")
    col0 = mac.evaluate("DASH.app.state.projStore.plans.find(p => p.id === 'PLAN-NOW').column")
    check(mac.evaluate("DASH.app.state.view") == "kanban" and mac.query_selector("#view-kanban .kb-card") is not None, "board is on screen before Lock")
    mac.click('.mtop:has-text("File")'); mac.click('[data-act="encryption"]'); mac.wait_for_selector("[data-v='lock']"); mac.click("[data-v='lock']")
    mac.wait_for_selector("#view-kanban .kb-locked-strip, #view-kanban.kb-locked", timeout=2000)
    board = mac.inner_html("#view-kanban")
    todo_txt = mac.eval_on_selector_all("#view-kanban .kb-todo", "e => e.map(x => x.textContent)") if mac.query_selector("#view-kanban .kb-todo") else []
    leaks = [s for s in SENTS + [PLAN_NOW, PLAN_NEXT, TASK, REASON, "Acme Fab", "Contoso Fab", "Send the pack.", "Waiting Example", "Waiting on Alex"] if s and s in board]
    check(not leaks, f"locked: board innerHTML has none of the sentinels or titles ({leaks[:3]})")
    check(mac.query_selector("#view-kanban .kb-card") is None and mac.query_selector("#view-kanban .kb-card-title") is None and mac.query_selector("#view-kanban .kb-todo") is None and not todo_txt, f"locked: no card titles or to-do text are visible without clicking the tab ({todo_txt[:3]})")
    check("Unlock to see your cards" in mac.inner_text("#view-kanban") or "locked" in mac.inner_text("#view-kanban").lower(), "locked: Unlock strip is shown")
    # click should not open the editor
    body = mac.query_selector("#view-kanban .kb-col-body") or mac.query_selector("#view-kanban")
    body.click(position={"x": 20, "y": 20})
    mac.wait_for_timeout(150)
    check(mac.query_selector("#kbeditor") is None, "locked: clicking the board does not open the editor")
    # write attempt must not mutate memory or updated_at
    synth_drop(mac, "PLAN-NOW", "next", "#view-kanban")
    mac.keyboard.press("]")
    mac.wait_for_timeout(200)
    check(mac.evaluate("DASH.app.state.projStore.plans.find(p => p.id === 'PLAN-NOW').column") == col0 and mac.evaluate("DASH.app.state.projStore.updated_at") == at0, "locked: drop and keyboard do not mutate the in-memory store or updated_at")
    # export refused
    exported = False
    try:
        with mac.expect_download(timeout=2000) as dl:
            mac.click('.mtop:has-text("File")'); mac.click("[data-act=exportKanbanJson]")
        exported = True
    except Exception:
        exported = False
    tmsg = mac.inner_text("#toast") if mac.query_selector("#toast") else ""
    check((not exported) and ("Unlock first" in tmsg or "unlock" in tmsg.lower()), f"locked: Export is refused ({tmsg[:90]})")
    after = (data / "projects-store.json.enc").read_text()
    check(after == before, "locked: no plaintext (or any) write to projects-store.json.enc")
    stand.close(); c.close(); b.close()

check(not errors, "no page errors" + (f": {errors[:3]}" if errors else ""))
print("T41", "PASS" if ok else "FAIL"); sys.exit(0 if ok else 1)
