#!/usr/bin/env python3
"""t48: Competitive & Industry Info allowlist leak tests and headless view (example data only)."""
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
    r = subprocess.run(["node", str(ROOT / "tests/ci-allowlist.test.js")], cwd=str(ROOT), capture_output=True, text=True)
    if r.returncode != 0:
        errors.append("ci-allowlist.test.js failed: " + r.stdout + r.stderr)
    else:
        print("OK   ci-allowlist.test.js")

    ex = (ROOT / "examples/example-ci-pack.js").read_text()
    for bad in ["$", "USD", "meets code", "zero downtime", "FACP", "pcOnly", "KGS Restricted", "KGS Confidential"]:
        if bad in ex:
            errors.append(f"example fixture contains {bad}")
    if "example.com" not in ex or "Example Hall" not in ex:
        errors.append("example fixture missing fictional markers")

    class H(http.server.SimpleHTTPRequestHandler):
        def __init__(self, *a, **k):
            super().__init__(*a, directory=str(ROOT), **k)
        def log_message(self, *a):
            pass
    httpd = socketserver.ThreadingTCPServer(("127.0.0.1", 0), H)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    url = f"http://127.0.0.1:{httpd.server_address[1]}/index.html?now=2026-12-01T12:00:00-06:00&machine=mac&view=ci"
    try:
        from playwright.sync_api import sync_playwright
        with sync_playwright() as p:
            b = p.chromium.launch(args=["--no-proxy-server"])
            page = b.new_page(viewport={"width": 1440, "height": 1100})
            page.goto(url, wait_until="domcontentloaded")
            page.wait_for_timeout(1200)
            text = page.inner_text("body")
            if "Competitive & Industry Info" not in text and "Competitive &amp; Industry Info" not in page.content():
                if "Competitive" not in text and "Industry info" not in text:
                    errors.append("CI tab or heading missing: " + text[:400])
            dlg = page.locator("#machinedlg")
            if dlg.count():
                page.click("#machinedlg [data-pick=mac]")
                page.click("#mach-ok")
                page.wait_for_timeout(400)
            tab = page.locator("button.tab[data-view=ci]")
            if tab.count():
                tab.click(force=True)
            page.wait_for_timeout(800)
            text = page.inner_text("#view-ci") if page.locator("#view-ci").count() else page.inner_text("body")
            if "Example Campus" not in text and "Northwind Controls" not in text and "Example data" not in text:
                errors.append("example pack not rendered: " + text[:500])
            if "Draft" not in text:
                errors.append("draft marker missing in example view")
            if page.locator(".ci-card.draft").count() == 0 and "Draft" not in text:
                errors.append("draft card missing")
            page.screenshot(path=str(SHOT / "dash-built-A-desktop.png"), full_page=True)
            if page.locator("[data-ci-layout=c]").count():
                page.click("[data-ci-layout=c]")
                page.wait_for_timeout(400)
            textc = page.inner_text("#view-ci") if page.locator("#view-ci").count() else ""
            if "Timeline" not in textc and page.locator(".ci-tline").count() == 0:
                errors.append("layout C timeline missing")
            page.screenshot(path=str(SHOT / "dash-built-C-desktop.png"), full_page=True)
            tabs = page.locator("button.tab").all_text_contents()
            if "Insights" in tabs and "Industry info" in tabs:
                if tabs.index("Insights") > tabs.index("Industry info"):
                    errors.append("CI tab is not after Insights: " + str(tabs))
            b.close()
    except Exception as e:
        errors.append("playwright: " + repr(e))
    finally:
        httpd.shutdown()

    if errors:
        print("T48 FAILED")
        for e in errors:
            print(" -", e)
        return 1
    print("T48 PASSED")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
