#!/usr/bin/env python3
"""t49: CI SITREP offline template, nine sections, leak checks, CSP connect-src to the local Hub, no token in git."""
from __future__ import annotations
import http.server
import os
import socketserver
import subprocess
import sys
import threading
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SHOT = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(os.environ.get("SHOTS_DIR") or (ROOT / "tests" / "output"))
SHOT.mkdir(parents=True, exist_ok=True)


def main() -> int:
    errors = []
    hits = subprocess.run(["rg", "-n", "test-pairing-token|KGS_HUB_PAIRING_TOKEN", str(ROOT / "js"), str(ROOT / "index.html"), str(ROOT / "examples")], capture_output=True, text=True)
    if hits.stdout.strip():
        for line in hits.stdout.splitlines():
            errors.append("possible pairing token in app sources: " + line)

    script = r"""
const fs = require("fs");
const A = require("./js/ci-allowlist.js");
const S = require("./js/ci-sitrep.js");
const ex = A.parseSnapshotText(fs.readFileSync("examples/example-ci-pack.js","utf8"));
const pack = A.sanitizePack(ex, {allowWithoutRules: true}).pack;
const doc = S.buildTemplate(pack, {region:"North America", audience:"team", now:"2026-12-01T12:00:00-06:00"});
if (S.SECTIONS.length !== 9) throw new Error("expected 9 sections");
for (const h of S.SECTIONS) if (!doc.sections.some(s => s.h === h)) throw new Error("missing "+h);
if (!/KGS Internal/.test(S.toHtml(doc))) throw new Error("HTML missing KGS Internal");
if (!/offline template/i.test(S.toHtml(doc))) throw new Error("HTML should say template");
if (doc.counts.items < 1) throw new Error("NA slice should have items");
const clean = A.sanitizePack({schema_version:1, items:pack.items.concat([{id:"deny-restricted", title:"Held restricted note", details:"x", tag:"FACT", kind:"approved", label:"KGS Restricted", status:"Approved"}]), projects:pack.projects, competitors:pack.competitors}, {allowWithoutRules: true});
const doc2 = S.buildTemplate(clean.pack, {});
const html = S.toHtml(doc2);
if (/deny-restricted|Held restricted|KGS Restricted/.test(html+" "+JSON.stringify(doc2))) throw new Error("restricted leaked into SITREP");
if (/\$[\d,]|meets code|zero downtime|\bFACP\b/.test(html)) throw new Error("wording or money in SITREP");
if (!/Draft|RUMOR/.test(JSON.stringify(doc2))) throw new Error("drafts/RUMOR should be mentioned when present");
const payload = S.requestPayload({region:"na", country:"", stateDiv:"", area:"", audience:"personal", since:"last 30 days"}, pack, doc);
if (!payload.scope || payload.scope.region !== "na") throw new Error("request scope.region");
if (payload.audience !== "mine") throw new Error("personal audience must map to mine");
if (payload.since !== "last 30 days") throw new Error("request since");
if (!payload.data || !payload.data.pack || !payload.data.template) throw new Error("request data pack/template");
const team = S.requestPayload({audience:"team"}, pack, doc);
if (team.audience !== "team") throw new Error("team audience must stay team");
const mine = S.requestPayload({audience:"mine"}, pack, null);
if (mine.audience !== "mine") throw new Error("mine audience stays mine");
const realShape = {
  title: "SITREP",
  scope: payload.scope,
  since: payload.since,
  sections: [
    {id: "exec", title: "Executive summary", body: "Example body for the stubbed Hub reply."},
    {id: "bids", title: "Bids and projects", body: "Example bids section."}
  ],
  model: "stub-model",
  latencyMs: 12,
  tokens: 80
};
const norm = S.normalizeDoc(realShape, {mode: "server", generatedAt: "2026-12-01T12:00:00-06:00"});
if (norm.mode !== "server") throw new Error("normalizeDoc mode");
if (!norm.sections.every(s => s.h && s.title && s.body)) throw new Error("normalizeDoc should map title to h");
if (norm.sections[0].h !== "Executive summary") throw new Error("heading from title");
if (norm.counts.items !== 0) throw new Error("missing counts.items should be 0, not throw");
const el = {hidden: true, innerHTML: ""};
S.renderDoc(el, realShape);
if (el.hidden) throw new Error("renderDoc should unhide");
if (!/Executive summary/.test(el.innerHTML) || !/Example body for the stubbed Hub reply/.test(el.innerHTML)) throw new Error("renderDoc missed a real-shape heading or body: " + el.innerHTML);
const htmlNorm = S.toHtml(norm);
if (!/Executive summary/.test(htmlNorm)) throw new Error("toHtml missed title");
console.log(JSON.stringify({ok:true, sections:doc.sections.map(s=>s.h), counts:doc.counts, naItems:doc.counts.items, contract:"real-shape"}));
"""
    r = subprocess.run(["node", "-e", script], cwd=str(ROOT), capture_output=True, text=True)
    if r.returncode != 0:
        errors.append("sitrep node test failed: " + r.stdout + r.stderr)
    else:
        print("OK   sitrep template", r.stdout.strip())

    for p in (ROOT / "js").glob("ci-*.js"):
        txt = p.read_text()
        if "pairingToken =" in txt or "X-Hub-Token: '" in txt or 'X-Hub-Token: "' in txt:
            errors.append("token literal in " + p.name)

    received = {"n": 0}

    class Health(http.server.BaseHTTPRequestHandler):
        def do_GET(self):
            received["n"] += 1
            body = b'{"ok":true,"hub":"test"}'
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Access-Control-Allow-Origin", "*")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
        def log_message(self, *a):
            pass

    class App(http.server.SimpleHTTPRequestHandler):
        def __init__(self, *a, **k):
            super().__init__(*a, directory=str(ROOT), **k)
        def log_message(self, *a):
            pass

    hub = None
    try:
        hub = socketserver.ThreadingTCPServer(("127.0.0.1", 8787), Health)
        hub.allow_reuse_address = True
        threading.Thread(target=hub.serve_forever, daemon=True).start()
        owned = True
    except OSError:
        owned = False

    app = socketserver.ThreadingTCPServer(("127.0.0.1", 0), App)
    threading.Thread(target=app.serve_forever, daemon=True).start()
    url = f"http://127.0.0.1:{app.server_address[1]}/index.html?now=2026-12-01T12:00:00-06:00&machine=mac&view=ci"
    try:
        from playwright.sync_api import sync_playwright
        with sync_playwright() as p:
            b = p.chromium.launch(args=["--no-proxy-server"])
            page = b.new_page(viewport={"width": 1280, "height": 800})
            page.goto(url, wait_until="domcontentloaded")
            page.wait_for_timeout(800)
            dlg = page.locator("#machinedlg")
            if dlg.count():
                page.click("#machinedlg [data-pick=mac]")
                page.click("#mach-ok")
                page.wait_for_timeout(300)
            before = received["n"]
            result = page.evaluate("() => fetch('http://127.0.0.1:8787/api/health').then(r => r.ok).catch(e => String(e && e.message || e))")
            page.wait_for_timeout(400)
            if owned and received["n"] <= before:
                errors.append("CSP or network blocked the 127.0.0.1:8787 health probe; listener got no request (result=%r)" % (result,))
            elif owned:
                print("OK   CSP connect-src reached 127.0.0.1:8787", "hits="+str(received["n"]), "result="+str(result))
            else:
                print("NOTE  8787 already in use; fetch result:", result)
                if isinstance(result, str) and "Content Security Policy" in result:
                    errors.append("CSP blocked 127.0.0.1:8787: " + result)
            b.close()
    except Exception as e:
        errors.append("csp playwright: " + repr(e))
    finally:
        app.shutdown()
        if hub:
            hub.shutdown()

    if errors:
        print("T49 FAILED")
        for e in errors:
            print(" -", e)
        return 1
    print("T49 PASSED")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
