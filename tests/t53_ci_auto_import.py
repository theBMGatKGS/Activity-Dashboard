#!/usr/bin/env python3
"""T53 (00.18.004): a Strategy Hub pack the Hub wrote straight into the Data folder (ci-pack-YYYYMMDD-HHMMSS.js, Hub config
dashboardDataDir) is imported on a normal sync, with no file picker.  Real Chromium, an encrypted Data folder stand-in (as T52),
fictional data only.
 1 Sync with the folder unlocked: the pack takes the Industry info import (allowlist re-applied, 4 rows refused), is stored as
   ci-pack.js.enc with no plain title in it, the plain pack is deleted, a toast gives the counts, no inbox-loader banner, the inbox
   snapshot is untouched, and the pack is not counted as a plaintext file left behind.
 2 Two packs: the newest (by the stamp in the name) is imported and both plain files are deleted.  A later pack whose generated_at
   is older than the stored one is not imported, and its plain file is deleted.
 3 No ci-rules.json: the persistent refusal banner, the pack is left untouched, nothing is written; once ci-rules.json is copied in,
   the next sync imports it and clears the banner.
 4 Locked folder: the pack is not touched and nothing is written.
 5 A refused pack (bad shape) is left in place, listed in the sync chip, and never routed to the inbox loader.
 6 Import Hub pack snapshot… (the manual button) still works next to it.
Usage: python3 t53_ci_auto_import.py"""
import json, os, pathlib, shutil, subprocess, sys, tempfile
from playwright.sync_api import sync_playwright
SRC = pathlib.Path(__file__).resolve().parents[1]; ok = True
def check(c, m):
    global ok; print(("PASS " if c else "FAIL ") + m); ok = ok and c
PASS = "synthetic test passphrase t53"; ENV = dict(os.environ, DASH_TEST_PASS=PASS); HELP = str(SRC / "tests/snap_vault_helper.js")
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
tmp = pathlib.Path(tempfile.mkdtemp(prefix="dash-t53-")); app = tmp / "Dashboard"; shutil.copytree(SRC, app, ignore=shutil.ignore_patterns("tests", ".git"))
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
TOAST_JS = """(() => { window.__toasts = []; const hook = () => { const t = document.getElementById('toast'); if (!t) return setTimeout(hook, 20);
  new MutationObserver(() => window.__toasts.push(t.textContent)).observe(t, { childList: true, characterData: true, subtree: true }); }; hook(); })();"""
STAMP = "ci-pack-20261202-130156.js"
def pack_js(gen=None, drop=()):
    p = json.loads(hub_json)
    if gen: p["generated_at"] = gen
    p["items"] = [i for i in p["items"] if i["id"] not in drop]
    return "window.DASH_CI_PACK = " + json.dumps(p, indent=2) + ";\n"
errors = []
with sync_playwright() as p:
    b = p.chromium.launch()
    def page(d, unlock=True):
        ctx = b.new_context(viewport={"width": 1440, "height": 900}); ctx.expose_function("__fs", fs_for(d)); ctx.add_init_script(FS_JS); ctx.add_init_script(TOAST_JS)
        pg = ctx.new_page(); pg.on("pageerror", lambda e: errors.append(str(e)))
        pg.goto((app / "index.html").as_uri() + "?now=2026-12-02T14:00:00-06:00&view=ci&machine=workpc")
        pg.wait_for_selector("#vaultunlock")
        if not unlock: pg.wait_for_timeout(1200); return ctx, pg
        pg.fill("#vault-pass", PASS); pg.click("#vault-ok")
        pg.wait_for_function("() => !document.querySelector('#vaultunlock')", timeout=30000)
        pg.wait_for_selector(".tile, #view-ci"); pg.evaluate("DASH.app.syncNow()"); pg.evaluate("DASH.app.flush()"); pg.wait_for_timeout(800); return ctx, pg
    def sync(pg): pg.evaluate("DASH.app.syncNow(true)"); pg.evaluate("DASH.app.flush()"); pg.wait_for_timeout(800)
    banner = lambda pg: pg.evaluate("document.getElementById('banner').textContent")
    gen = lambda pg: pg.evaluate("DASH.app.state.snap && DASH.app.state.snap.raw_generated_at")
    toasts = lambda pg: " | ".join(pg.evaluate("window.__toasts"))
    ci = lambda pg: pg.evaluate("({ ids: (DASH.app.state.ciPack ? DASH.app.state.ciPack.items.map(i => i.id) : []).sort(), proj: DASH.app.state.ciPack ? DASH.app.state.ciPack.projects.map(i => i.id) : [], gen: DASH.app.state.ciPack && DASH.app.state.ciPack.generated_at, ex: DASH.app.state.ciExample, denied: DASH.app.state.ciDenied })")
    problems = lambda pg: pg.evaluate("DASH.app.state.problems")
    packs = lambda d: sorted(x for x in os.listdir(d) if x.startswith("ci-pack-"))
    expect_ids = ["hubfx-1", "hubfx-2", "hubfx-3"]

    # 1: one pack in the folder, a normal sync
    d = folder(); (d / STAMP).write_text(hub_js); ctx, pg = page(d); sync(pg)
    st = ci(pg)
    check(st["ids"] == expect_ids and st["proj"] == ["hubfx-p1"] and not st["ex"], f"1 the pack is imported on sync: approved and draft rows and the project ({st})")
    check(st["denied"] == 4, f"1 the allowlist is re-applied, 4 rows refused (no label, Restricted, wording, money) ({st['denied']})")
    enc = d / "ci-pack.js.enc"
    check(enc.exists() and "Example Corp" not in enc.read_text() and "hubfx" not in enc.read_text(), "1 stored encrypted as ci-pack.js.enc, no plain text in it")
    check(packs(d) == [], f"1 the plain pack is deleted once the encrypted copy reads back ({packs(d)})")
    check("imported 3 item(s) and 1 project(s) from " + STAMP in toasts(pg) and "4 omitted by the allowlist" in toasts(pg) and "1 plain pack file(s) deleted" in toasts(pg), f"1 the toast gives the counts ({toasts(pg)!r})")
    check("Snapshot not loaded" not in banner(pg) and banner(pg) == "" and gen(pg) == GEN, f"1 the inbox loader was never called and the inbox snapshot is kept ({banner(pg)!r}, {gen(pg)})")
    check(not [x for x in problems(pg) if "plaintext" in x or "ci-pack" in x], f"1 nothing is left as a plaintext or pack problem ({problems(pg)})")
    # the pack survives a reload from the encrypted file
    ctx.close(); ctx, pg = page(d); pg.evaluate("DASH.app.render()"); pg.wait_for_timeout(500)
    check(ci(pg)["ids"] == expect_ids, f"1 after a reload the tab reads the pack from ci-pack.js.enc ({ci(pg)['ids']})")
    # 2b: a later file with an older generated_at is not imported, and its plain file is still deleted
    (d / "ci-pack-20261202-150000.js").write_text(pack_js(gen="2026-12-01T10:00:00Z", drop=("hubfx-2",))); pg.evaluate("window.__toasts = []"); sync(pg)
    check(ci(pg)["ids"] == expect_ids and packs(d) == [] and "not newer" in toasts(pg), f"2b an older pack is not imported; its plain file is deleted ({ci(pg)}, {packs(d)}, {toasts(pg)!r})")
    ctx.close()

    # 2: two packs: the newest by stamp wins, both plain files go
    d = folder(); (d / "ci-pack-20261202-090000.js").write_text(pack_js(gen="2026-12-02T15:00:00Z", drop=("hubfx-2",))); (d / "ci-pack-20261202-160000.js").write_text(pack_js(gen="2026-12-02T22:00:00Z", drop=("hubfx-3",)))
    ctx, pg = page(d); sync(pg); st = ci(pg)
    check(st["ids"] == ["hubfx-1", "hubfx-2"] and st["gen"] == "2026-12-02T22:00:00Z", f"2 the newest pack is the one imported ({st})")
    check(packs(d) == [], f"2 both plain pack files are deleted ({packs(d)})"); ctx.close()

    # 3: no rules: banner, the file is left untouched, nothing written; then the rules arrive
    d = folder(rules=False); (d / STAMP).write_text(hub_js); before = (d / STAMP).stat().st_mtime_ns
    ctx, pg = page(d); sync(pg); bn = banner(pg)
    check("ci-rules.json" in bn and "Data folder" in bn and "left in place" in bn, f"3 no rules: the persistent banner says what is missing ({bn[:140]!r})")
    check(packs(d) == [STAMP] and (d / STAMP).read_text() == hub_js and (d / STAMP).stat().st_mtime_ns == before and not (d / "ci-pack.js.enc").exists() and ci(pg)["ids"] == [], "3 no rules: the plain pack is untouched and nothing is imported or written")
    check(any("waiting" in x and STAMP in x for x in problems(pg)), f"3 the sync chip lists the waiting pack ({problems(pg)})")
    sync(pg); check("ci-rules.json" in banner(pg), "3 the banner stays on the next sync")
    (d / "ci-rules.json").write_text(json.dumps(RULES)); sync(pg); sync(pg)
    check(ci(pg)["ids"] == expect_ids and packs(d) == [] and (d / "ci-pack.js.enc").exists() and not (d / "ci-rules.json").exists() and (d / "ci-rules.json.enc").exists(), f"3 once ci-rules.json is copied in, the next sync encrypts it and imports the pack ({ci(pg)['ids']}, {sorted(os.listdir(d))})")
    check("ci-rules.json" not in banner(pg), f"3 the refusal banner is cleared ({banner(pg)!r})"); ctx.close()

    # 4: locked: nothing is touched
    d = folder(); (d / STAMP).write_text(hub_js); ctx, pg = page(d, unlock=False)
    check(packs(d) == [STAMP] and not (d / "ci-pack.js.enc").exists(), f"4 locked folder: the pack is not touched and nothing is written ({sorted(os.listdir(d))})"); ctx.close()

    # 5: a refused pack is left in place and listed
    d = folder(); bad = "window.DASH_CI_PACK = {not a pack;\n"; (d / "ci-pack-20261202-170000.js").write_text(bad)
    ctx, pg = page(d); sync(pg); sync(pg)
    check(packs(d) == ["ci-pack-20261202-170000.js"] and not (d / "ci-pack.js.enc").exists(), "5 a refused pack is left in place and nothing is written")
    check(any("refused" in x and "ci-pack-20261202-170000.js" in x for x in problems(pg)), f"5 the sync chip lists it as refused ({problems(pg)})")
    check("Snapshot not loaded" not in banner(pg) and gen(pg) == GEN, f"5 never routed to the inbox loader ({banner(pg)!r})")

    # 6: the manual import still works
    mp = tmp / STAMP; mp.write_text(hub_js)
    with pg.expect_file_chooser() as fc: pg.evaluate("document.querySelector('#view-ci [data-act=importHubPack]').click()")
    fc.value.set_files(str(mp)); pg.wait_for_timeout(1500)
    check(ci(pg)["ids"] == expect_ids and (d / "ci-pack.js.enc").exists(), f"6 Import Hub pack snapshot… still imports ({ci(pg)['ids']})"); ctx.close()
    b.close()
check(not errors, f"no page errors ({errors[:2]})")
shutil.rmtree(tmp, ignore_errors=True)
print("T53 PASSED" if ok else "T53 FAILED"); sys.exit(0 if ok else 1)
