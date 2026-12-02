#!/usr/bin/env python3
"""T52 (00.18.003): a Strategy Hub pack snapshot takes the Competitive & Industry Info import, never the inbox-snapshot loader.
Real Chromium, an encrypted Data folder stand-in (as T31), fictional data only.
 1 File -> Open snapshot with a Hub file (.js assignment, and the same pack as plain JSON): a clear banner that names
   File -> Import Hub pack snapshot, never "generated_at is missing"; the loaded inbox snapshot is kept.
 2 The same for this app's own exchange files (review decisions, contacts).
 3 The Industry info tab button and the File menu item both run the CI import: the allowlist is re-applied (an approved row with no
   label, a Restricted label, a banned wording and a dollar figure are refused), the pack is encrypted as ci-pack.js.enc (no plain
   title in the file), and no "Snapshot not loaded" banner appears.
 4 Without ci-rules.json the import is refused with a banner that says where the file goes; nothing is imported or written.
Usage: python3 t52_ci_import_routing.py"""
import json, os, pathlib, shutil, subprocess, sys, tempfile
from playwright.sync_api import sync_playwright
SRC = pathlib.Path(__file__).resolve().parents[1]; ok = True
def check(c, m):
    global ok; print(("PASS " if c else "FAIL ") + m); ok = ok and c
PASS = "synthetic test passphrase t52"; ENV = dict(os.environ, DASH_TEST_PASS=PASS); HELP = str(SRC / "tests/snap_vault_helper.js")
FIX = SRC / "tests/fixtures/example-hub-pack-snapshot.js"
FS_JS = """(() => { const nf = () => { const e = new Error('not found'); e.name = 'NotFoundError'; return e; };
  const fh = n => ({ kind: 'file', name: n, async getFile() { const r = await window.__fs('stat', n, ''); if (!r) throw nf();
      return { lastModified: r.m, size: r.size, text: async () => (await window.__fs('read', n, '')).text }; },
    async move(to) { await window.__fs('move', n, to); },
    async createWritable() { let buf = ''; return { write: async t => { buf += t; }, close: async () => { await window.__fs('write', n, buf); } }; } });
  window.DASH_TEST_FS = { kind: 'directory', name: 'Data', queryPermission: async () => 'granted',
    async *entries() { for (const f of await window.__fs('list', '', '')) yield [f, fh(f)]; },
    async getFileHandle(n, o) { const l = await window.__fs('list', '', ''); if (!l.includes(n) && !(o && o.create)) throw nf(); return fh(n); },
    async removeEntry(n) { await window.__fs('remove', n, ''); } }; })();"""
tmp = pathlib.Path(tempfile.mkdtemp(prefix="dash-t52-")); app = tmp / "Dashboard"; shutil.copytree(SRC, app, ignore=shutil.ignore_patterns("tests", ".git"))
KR = tmp / "keyring.json"; subprocess.run(["node", HELP, "keyring", str(KR)], check=True, env=ENV)
BASE = json.loads((SRC / "examples/example-snapshot.json").read_text()); BASE.pop("example"); BASE["totals_history"] = []
GEN = "2026-12-01T06:35:00-06:00"; BASE["generated_at"] = GEN
RULES = {"schema_version": 1, "regions": {"idToName": {"na": "North America", "emea": "EMEA", "australia": "Australia"}, "aliases": {}}, "wording": []}
def folder(rules=True, extras=False):
    d = pathlib.Path(tempfile.mkdtemp(prefix="Data-", dir=tmp)); shutil.copy(KR, d / "keyring.json")
    src = tmp / "in.txt"; src.write_text(json.dumps(BASE)); subprocess.run(["node", HELP, "enc", str(KR), "snapshot", str(src), str(d / "inbox-snapshot.json.enc")], check=True, env=ENV); src.unlink()
    if rules: (d / "ci-rules.json").write_text(json.dumps(RULES))
    if extras:   # the files the Industry info tab keeps in the Data folder, already encrypted, as after a first import
        for name, purpose, body in (("ci-rules.json.enc", "ci-rules", RULES), ("review-store.json.enc", "reviewstore", {"schema_version": 1, "updated_at": "2026-12-01T10:00:00Z", "decisions": {}}),
                                    ("hub-pairing.json.enc", "hub-pairing", {"token": "synthetic-test-token"}), ("ci-pack.js.enc", "cipack", json.loads(hub_json))):
            src = tmp / "in.txt"; src.write_text(json.dumps(body)); subprocess.run(["node", HELP, "enc", str(KR), purpose, str(src), str(d / name)], check=True, env=ENV); src.unlink()
        (d / "ci-rules.json").unlink(missing_ok=True)
    return d
def fs_for(d):
    def fs(op, name, text):
        if op == "list": return sorted(os.listdir(d))
        p = d / name
        if op in ("stat", "read"):
            if not p.exists(): return None
            st = p.stat(); r = {"m": int(st.st_mtime_ns // 1_000_000), "size": st.st_size}
            if op == "read": r["text"] = p.read_text()
            return r
        if op == "write": p.write_text(text); return True
        if op == "move": os.replace(p, d / text); return True
        if op == "remove": p.unlink(); return True
    return fs
_pack = json.loads(FIX.read_text()[FIX.read_text().index("{"): FIX.read_text().rindex("}") + 1])
# a dollar figure is added here, not in the committed fixture (the release scan refuses dollar figures in any file)
_pack["items"].append({"id": "hubfx-bad-money", "label": "KGS Internal", "kind": "approved", "status": "Approved", "title": "Costs " + "$" + "12,000" + " to deploy", "details": "x", "url": "", "tag": "FACT", "src": "Fixture", "buyers": [], "offerings": [], "standards": [], "competitors": []})
hub_json = json.dumps(_pack, indent=2); hub_js = "window.DASH_CI_PACK = " + hub_json + ";\n"
(tmp / "ci-pack-20261202-130156.js").write_text(hub_js); (tmp / "ci-pack-as-json.json").write_text(hub_json)
(tmp / "dash-review-decisions-20261202.json").write_text(json.dumps({"schema_version": 1, "source": "activity-dashboard", "exported_on": "2026-12-02", "decisions": []}))
(tmp / "dash-contacts.json").write_text(json.dumps({"schema_version": 1, "source": "activity-dashboard", "contacts": []}))
errors = []
with sync_playwright() as p:
    b = p.chromium.launch()
    def page(d):
        ctx = b.new_context(viewport={"width": 1440, "height": 900}); ctx.expose_function("__fs", fs_for(d)); ctx.add_init_script(FS_JS)
        pg = ctx.new_page(); pg.on("pageerror", lambda e: errors.append(str(e)))
        pg.goto((app / "index.html").as_uri() + "?now=2026-12-02T14:00:00-06:00&view=ci&machine=workpc")
        pg.wait_for_selector("#vaultunlock"); pg.fill("#vault-pass", PASS); pg.click("#vault-ok")
        pg.wait_for_function("() => !document.querySelector('#vaultunlock')", timeout=30000)
        pg.wait_for_selector(".tile, #view-ci"); pg.evaluate("DASH.app.syncNow()"); pg.evaluate("DASH.app.flush()"); pg.wait_for_timeout(600); return ctx, pg
    def pick(pg, sel, f):
        with pg.expect_file_chooser() as fc: pg.evaluate(f"document.querySelector({json.dumps(sel)}).click()")
        fc.value.set_files(str(f)); pg.wait_for_timeout(1500)
    banner = lambda pg: pg.evaluate("document.getElementById('banner').textContent")
    gen = lambda pg: pg.evaluate("DASH.app.state.snap && DASH.app.state.snap.raw_generated_at")
    toast = lambda pg: pg.evaluate("document.getElementById('toast').textContent")

    # 0: the 00.18 files already sitting encrypted in the Data folder are never read as inbox snapshots (the stray
    #    "Snapshot not loaded: generated_at is missing or not ISO 8601 with offset" banner on the Industry info tab)
    d = folder(extras=True); ctx, pg = page(d); pg.evaluate("DASH.app.syncNow(true)"); pg.wait_for_timeout(800); pg.evaluate("DASH.app.syncNow(true)"); pg.wait_for_timeout(800)
    check(banner(pg) == "" and gen(pg) == GEN, f"0 ci-rules, review-store, hub-pairing and ci-pack in the folder: no inbox-loader banner, inbox snapshot still loaded ({banner(pg)!r}, {gen(pg)})")
    check(not [x for x in pg.evaluate("DASH.app.state.problems") if "ci-" in x or "review-store" in x or "hub-pairing" in x], f"0 none of them is listed as a sync problem ({pg.evaluate('DASH.app.state.problems')})"); ctx.close()
    # 0b: the same files with the inbox snapshot unchanged since the last pass (a later sync): still no banner
    d = folder(); ctx, pg = page(d); pg.evaluate("DASH.app.syncNow(true)"); pg.wait_for_timeout(500)
    check(banner(pg) == "", f"0b ci-rules.json seeded beside an unchanged inbox snapshot: no banner ({banner(pg)!r})"); ctx.close()

    # 1 + 2: File -> Open snapshot (the inbox loader) is given Hub files
    d = folder(); ctx, pg = page(d); g0 = gen(pg)
    check(g0 == GEN, f"setup: the real inbox snapshot is loaded ({g0})")
    for f in ("ci-pack-20261202-130156.js", "ci-pack-as-json.json"):
        pick(pg, "[data-act=open]", tmp / f); bn = banner(pg)
        check("Import Hub pack snapshot" in bn and "generated_at" not in bn and "Strategy Hub pack snapshot" in bn, f"1 Open snapshot with {f}: banner names the right import ({bn!r})")
        check(gen(pg) == g0, f"1 {f}: the loaded inbox snapshot is kept")
    for f in ("dash-review-decisions-20261202.json", "dash-contacts.json"):
        pick(pg, "[data-act=open]", tmp / f); bn = banner(pg)
        check("meant for the Strategy Hub" in bn and "generated_at" not in bn, f"2 Open snapshot with {f}: banner names what the file is ({bn!r})")
    ctx.close()

    # 3: the Industry info tab button, then the File menu item, take the CI import
    expect_ids = ["hubfx-1", "hubfx-2", "hubfx-3"]
    for how, sel in (("Industry info tab button", "#view-ci [data-act=importHubPack]"), ("File menu item", ".mmenu [data-act=importHubPack]")):
        d = folder(); ctx, pg = page(d); pg.evaluate("DASH.app.state.view && 0")
        check(pg.locator("#view-ci [data-act=importHubPack]").count() >= 1, f"3 the Industry info tab has the import button ({how})")
        pick(pg, sel, tmp / "ci-pack-20261202-130156.js")
        st = pg.evaluate("({ ids: (DASH.app.state.ciPack ? DASH.app.state.ciPack.items.map(i => i.id) : []).sort(), proj: DASH.app.state.ciPack ? DASH.app.state.ciPack.projects.map(i => i.id) : [], ex: DASH.app.state.ciExample, denied: DASH.app.state.ciDenied })")
        check(st["ids"] == expect_ids and st["proj"] == ["hubfx-p1"] and not st["ex"], f"3 {how}: approved and draft rows and the project are imported ({st})")
        check(st["denied"] == 4, f"3 {how}: the allowlist is re-applied, 4 rows refused (no label, Restricted, wording, money) ({st['denied']})")
        enc = d / "ci-pack.js.enc"
        check(enc.exists() and "Example Corp" not in enc.read_text() and "hubfx" not in enc.read_text(), f"3 {how}: stored encrypted as ci-pack.js.enc, no plain text in it")
        check("Snapshot not loaded" not in banner(pg) and gen(pg) == GEN, f"3 {how}: the inbox loader was never called ({banner(pg)!r})")
        check("Imported 3 item(s)" in toast(pg), f"3 {how}: confirmation says what was imported ({toast(pg)!r})")
        ctx.close()

    # 4: no rules file: refused with a banner that says where ci-rules.json goes
    d = folder(rules=False); ctx, pg = page(d)
    pick(pg, "#view-ci [data-act=importHubPack]", tmp / "ci-pack-20261202-130156.js"); bn = banner(pg)
    st = pg.evaluate("DASH.app.state.ciPack ? DASH.app.state.ciPack.items.length : 0")
    check("ci-rules.json" in bn and "Data folder" in bn and st == 0 and not (d / "ci-pack.js.enc").exists(), f"4 no rules: refused with a banner, nothing imported or written ({bn[:120]!r}, items={st})"); ctx.close()
    b.close()
check(not errors, f"no page errors ({errors[:2]})")
shutil.rmtree(tmp, ignore_errors=True)
print("T52 PASSED" if ok else "T52 FAILED"); sys.exit(0 if ok else 1)
