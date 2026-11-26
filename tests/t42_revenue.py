"""T42: Revenue potential UI (Option C).  Fictional fixture accounts only.
The Totals strip shows labeled low-to-high estimates; the Accounts Revenue tier column and the
Going Cold and overdue chips show the spelled-out tier only, with no dollar amounts.  With no feed
the strip, the column, and the chips stay hidden.  argv[1]: shots dir."""
import json, pathlib, re, sys, tempfile, subprocess
from playwright.sync_api import sync_playwright

SRC = pathlib.Path(__file__).resolve().parents[1]
ok = True
errors = []
SHOTS = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else pathlib.Path(tempfile.mkdtemp(prefix="dash-t42-"))
SHOTS.mkdir(parents=True, exist_ok=True)

def check(c, m):
    global ok
    print(("PASS " if c else "FAIL ") + m)
    ok = ok and c

def fixture_raw():
    acc = SRC / "tests/fixtures/example-revenue-potential.csv"
    proj = SRC / "tests/fixtures/example-revenue-potential-projects.csv"
    out = pathlib.Path(tempfile.mkdtemp()) / "rev.js"
    r = subprocess.run(["python3", str(SRC / "tools/make_revenue_js.py"), str(acc), str(proj), str(out)], capture_output=True, text=True)
    assert r.returncode == 0, r.stderr or r.stdout
    text = out.read_text()
    m = re.search(r"window\.DASH_REVENUE_POTENTIAL = ([\s\S]*);\n$", text)
    assert m, "generated JS shape"
    return json.loads(m.group(1))

def plan_md(account, slug, tier):
    return f"""---
account: {account}
slug: {slug}
tier: {tier}
segment: owner-operator (fictional)
region: Example Region North
status: draft
last_updated: 2026-10-15
touch_cadence: biweekly
confidential: internal
last_touch: {{date: 2026-10-01, type: meeting, with: "Jordan P. (operations lead)"}}
next_touch: {{date: 2026-10-15, type: call, with: "Jordan P."}}
next_move: {{action: "Send the riser layout review to the site team", owner: "Chris T.", due: 2026-10-16}}
open_loops:
  - {{item: "Send riser layout markup", bucket: Follow-ups, next_date: 2026-10-16}}
sources:
  - accounts/example/{slug}.md
unverified_count: 0
---
# {account} — strategic account plan (fictional example)

## 1. What is happening
- {account} is reviewing an example layout.

## 2. Who influences the business
| Name | Org | Role | Influence | Sentiment | Last touch | Notes |
|---|---|---|---|---|---|---|
| Jordan P. | {account} | Operations lead | High | Champion | 2026-10-01 | Wants a standard layout |

## 3. What they are trying to accomplish
- Standardize detection across the example campus.

## 4. Opportunities
| Opportunity | Stage | Next step | Next step date |
|---|---|---|---|
| Example hall | Develop | Review layout with the site team | 2026-10-16 |

## 5. Relationship building
Last touch: 2026-10-01 | meeting | Jordan P. (operations lead)
Next touch: 2026-10-15 | call | Jordan P.
Cadence: biweekly

## 6. Next strategic move
Action: Send the riser layout review to the site team
Owner: Chris T.
Due: 2026-10-16

## Sources & unverified items
"""

RAW = fixture_raw()
DOLLAR = "$"
URL = (SRC / "index.html").as_uri() + "?now=2026-10-19T09:20:00-05:00&machine=test&view=dashboard"

def load_feed(pg, raw, remap=True):
    snap = json.loads((SRC / "examples/example-snapshot.json").read_text())
    if remap:
        for t in snap["tasks"]:
            if t.get("account") == "Account C":
                t["account"] = "Contoso Fab"
        for a in snap["accounts"]:
            if a.get("name") == "Account C":
                a["name"] = "Contoso Fab"
    pg.evaluate("""([s, raw]) => {
      DASH.revenue.reset();
      DASH.revenue.load(raw);
      return DASH.app.useSnapshot(s, 'test');
    }""", [snap, raw])
    pg.wait_for_function("() => DASH.app.state.snap && DASH.app.state.snapDone")
    pg.evaluate("DASH.app.render()")

def load_plans(pg):
    files = [
        ["northwind-dc.md", plan_md("Northwind DC", "northwind-dc", "key")],
        ["contoso-fab.md", plan_md("Contoso Fab", "contoso-fab", "prospect")],
        ["acme-other.md", plan_md("Acme Other", "acme-other", "watch")],
    ]
    return pg.evaluate("""(files) => {
      const r = DASH.accounts.importAccounts(files, null, '2026-10-19T09:20:00-05:00');
      if (r.rejects && r.rejects.length) return { ok: false, rejects: r.rejects };
      DASH.app.state.accStore = Object.assign(r.store, { example: true });
      DASH.app.state.accExample = true;
      DASH.app.state.accSel = 'northwind-dc';
      DASH.app.render();
      return { ok: true, n: r.store.accounts.length, rejects: r.rejects };
    }""", files)

with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={"width": 1440, "height": 900}, timezone_id="America/Chicago")
    pg = ctx.new_page()
    pg.on("pageerror", lambda e: errors.append(str(e)))
    pg.goto(URL)
    pg.wait_for_selector("#tiles-status .tile", timeout=60000)

    # Empty state: no feed is shipped, so the UI stays quiet.
    empty_strip = pg.inner_html("#revenue-strip")
    check(empty_strip.strip() == "", f"no feed: the Totals strip is empty ({empty_strip!r})")
    check(pg.query_selector(".rvchip") is None and pg.query_selector(".revstrip") is None, "no feed: no outline chips or strip")
    pg.click(".tab[data-view=accounts]")
    pg.wait_for_selector(".acclist")
    check(pg.query_selector(".acclhead") is None and "Revenue tier" not in pg.inner_text("#view-accounts"), "no feed: no Revenue tier column")
    pg.click(".tab[data-view=dashboard]")
    pg.wait_for_selector("#tiles-status .tile")

    load_feed(pg, RAW)
    pg.click(".tab[data-view=dashboard]")
    pg.wait_for_selector(".revstrip")
    strip = pg.inner_text("#revenue-strip")
    check("Revenue potential" in strip and "As of 1 Nov 2026" in strip, f"strip title and as-of date ({strip[:200]!r})")
    check(strip.count("Estimate (public data).") >= 4, "every figure is labeled Estimate (public data).")
    check("No plan yet: Adventure Works." in strip, "No plan yet accounts are listed")
    check("Tier 1" in strip and "Tier 2" in strip and "Tier 3" in strip, "bands spell out Tier 1, Tier 2, and Tier 3")
    check(f"{DOLLAR}1.5M" in strip and f"{DOLLAR}7.2M" in strip, "Tier 1 shows the compact capturable range")
    check(not re.search(r"\bT[123]\b", strip), "strip does not use a bare T1, T2, or T3 label")
    pg.screenshot(path=str(SHOTS / "42a-totals-strip.png"), full_page=True)

    # Overdue list and Going Cold table: tier chip, no dollars in the chip or the account cell beyond the name.
    over_html = pg.eval_on_selector("#list", "e => e.innerHTML")
    cold_html = pg.eval_on_selector("#coldlist", "e => e.innerHTML")
    check("Northwind DC" in over_html and "Tier 1" in over_html, "overdue list shows the Northwind DC Tier 1 chip")
    check("Contoso Fab" in over_html or "Contoso Fab" in cold_html, "remapped Contoso Fab appears on Totals lists")
    nw_over = pg.eval_on_selector_all("#list .row", """e => e.filter(r => r.innerText.includes('Northwind DC')).map(r => r.innerHTML)""")
    check(bool(nw_over) and all("rvchip" in h and "Tier 1" in h and DOLLAR not in h for h in nw_over), f"overdue Northwind chip is tier-only ({nw_over[:1]})")
    nw_cold = pg.eval_on_selector_all("#coldlist tr", """e => e.filter(r => r.innerText.includes('Northwind DC')).map(r => r.innerHTML)""")
    check(bool(nw_cold) and all("rvchip" in h and "Tier 1" in h and DOLLAR not in h for h in nw_cold), f"Going Cold Northwind chip is tier-only ({nw_cold[:1]})")
    # Contoso Fab should be Tier 2 on going cold or overdue after remap (Account C was both overdue and cold).
    co = pg.eval_on_selector_all("#list .row, #coldlist tr", """e => e.filter(r => r.innerText.includes('Contoso Fab')).map(r => r.innerText)""")
    check(bool(co) and all("Tier 2" in t and DOLLAR not in t for t in co), f"Contoso Fab shows Tier 2 only, no dollars ({co[:1]})")

    # Daily Focus overdue and going cold
    pg.click(".tab[data-view=focus]")
    pg.wait_for_selector("#view-focus .frow")
    focus = pg.inner_text("#view-focus")
    check("Tier 1" in focus and DOLLAR not in focus, "Daily Focus shows tier chips and no dollar amounts")
    over_rows = pg.eval_on_selector_all("#fs-overdue .frow", "e => e.map(r => r.innerText)")
    cold_rows = pg.eval_on_selector_all("#fs-cold .frow", "e => e.map(r => r.innerText)")
    check(any("Northwind DC" in t and "Tier 1" in t for t in over_rows + cold_rows), f"Focus overdue or Going cold has Northwind DC Tier 1 ({over_rows}, {cold_rows})")
    check(all(DOLLAR not in t for t in over_rows + cold_rows), "Focus overdue and Going cold rows have no dollar amounts")
    pg.screenshot(path=str(SHOTS / "42b-focus-chips.png"), full_page=True)

    # Accounts column
    info = load_plans(pg)
    check(info.get("ok") and info.get("n") == 3, f"fictional plans loaded ({info})")
    pg.click(".tab[data-view=accounts]")
    pg.wait_for_selector(".acclhead")
    head = pg.inner_text(".acclhead")
    check("Account" in head and "Relationship" in head and "Revenue tier" in head, f"Accounts column headers ({head!r})")
    acc_text = pg.inner_text("#view-accounts .acclist")
    check("Tier 1" in acc_text and "Tier 2" in acc_text, "Accounts list spells out Tier 1 and Tier 2")
    check("Northwind DC" in acc_text and "Contoso Fab" in acc_text, "joined on plan_slug")
    check(DOLLAR not in acc_text and DOLLAR not in pg.inner_text("#view-accounts .accmain"), "Accounts list and detail have no dollar amounts")
    check("T1" not in acc_text or "Tier 1" in acc_text, "no collision with the T1 mark: label is Tier 1")
    detail = pg.inner_text("#view-accounts .acchead")
    check("Tier 1" in detail and DOLLAR not in detail, f"account detail header repeats the outline chip ({detail!r})")
    # Acme Other has a plan in the list but no revenue plan_slug match: no chip.
    other = pg.eval_on_selector_all(".accli", "e => e.filter(r => r.innerText.includes('Acme Other')).map(r => r.innerHTML)")
    check(bool(other) and all("rvchip" not in h for h in other), "an unmatched account shows no revenue chip")
    pg.screenshot(path=str(SHOTS / "42c-accounts-column.png"), full_page=True)

    # Back to empty.  render() paints only the visible view, so each tab is opened after the reset.
    pg.evaluate("() => { DASH.revenue.reset(); DASH.app.render(); }")
    pg.click(".tab[data-view=dashboard]")
    pg.wait_for_selector("#tiles-status .tile")
    check(pg.inner_html("#revenue-strip").strip() == "", "resetting the feed hides the Totals strip")
    check(pg.query_selector("#view-dashboard .rvchip") is None, "resetting the feed hides Totals list chips")
    pg.click(".tab[data-view=focus]")
    pg.wait_for_selector("#view-focus .frow")
    check(pg.query_selector("#view-focus .rvchip") is None, "resetting the feed hides Daily Focus chips")
    pg.click(".tab[data-view=accounts]")
    pg.wait_for_selector(".acclist")
    check(pg.query_selector(".acclhead") is None and pg.query_selector("#view-accounts .rvchip") is None, "resetting the feed hides the Revenue tier column")

    # Exports still clean with the feed loaded: actually run the real export functions
    load_feed(pg, RAW)
    rep_md = (SRC / "examples/example-sam-activity-2026-10.md").read_text()
    sam_md = (SRC / "tests/fixtures/example-sam-accounts-2026-10.md").read_text()
    clean = pg.evaluate("""({md, samMd}) => {
      const R = DASH.rules, RV = DASH.revenue, M = DASH.mreport, SD = DASH.samdrawer;
      const hits = [];
      const flag = (name, text) => {
        if (text.includes(RV.ESTIMATE_LABEL) || /capturable_|addressable_|fab_capex_usd|revenue_tier|DASH_REVENUE_POTENTIAL/.test(text) || R.hasMoney(text)) hits.push(name);
      };
      try {
        const store = R.readStore(window.DASH_EXAMPLE_PROJECTS);
        const csv = R.plannerCSV(store, null, "2026-10-19");
        flag("planner-csv", csv);
        const graph = R.plannerGraph(store, null);
        flag("planner-graph-about", graph.x_about || "");
        graph.plans.forEach((p, i) => {
          flag("plan-" + i, p.plannerPlan.title);
          (p.plannerTasks || []).forEach((tk, j) => flag("task-" + i + "-" + j, tk.title || ""));
          (p.plannerTaskDetails || []).forEach((d, j) => flag("desc-" + i + "-" + j, d.description || ""));
        });
        const xlsx = R.plannerXlsx(store, null, "2026-10-19");
        if (!xlsx || !xlsx.bytes || !xlsx.bytes.length) hits.push("xlsx-empty");
        const u = xlsx.bytes;
        let xml = "";
        for (let i = 0; i < u.length; i++) xml += String.fromCharCode(u[i]);
        if (xml.includes(RV.ESTIMATE_LABEL) || /capturable_|DASH_REVENUE_POTENTIAL/.test(xml)) hits.push("xlsx-keys");
        const rep = M.parse("2026-10.md", md);
        const ticks = M.defaultTicks(rep);
        flag("mgr-plain", M.plain(rep, ticks));
        flag("mgr-md", M.md(rep, ticks));
        const docx = M.docx(rep, ticks);
        if (!docx || !docx.length) hits.push("docx-empty");
        const sam = SD.parse("2026-10.md", samMd);
        flag("sam-all", SD.plainAll(sam));
        return { ok: true, hits, csvLen: csv.length, graphPlans: graph.plans.length, xlsxBytes: xlsx.bytes.length, docxBytes: docx.length };
      } catch (e) {
        return { ok: false, error: e.message || String(e), hits };
      }
    }""", {"md": rep_md, "samMd": sam_md})
    check(clean.get("ok") and not clean.get("hits"), f"exports run with the feed loaded and stay clean ({clean})")

    check(not errors, "no page errors: " + "; ".join(errors[:3]))
    ctx.close(); b.close()

print("T42 revenue UI:", "PASS" if ok else "FAIL")
raise SystemExit(0 if ok else 1)
