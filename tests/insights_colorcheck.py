"""Insights colour rules (00.14.000), a port of the sandbox colourcheck.  usage: python3 tests/insights_colorcheck.py [shots_dir]
 1. source (insights.css, js/insights*.js, assets/*.svg): no pink or magenta (hue 300-345) anywhere, no violet outside the brand lockup assets,
    and none of the banned colour words.  Yellow and bright green are fine.
 2. the PAL score scale never passes through blue, gray, sand or sage, and no graded rule is described as blue or cyan.
 3. rendered wall (EXAMPLE DATA, Day / Week / Month / Year, 1600x1000): graded bars and graded gradient stops are never blue; graded sphere nodes
    are never blue and neutral ones stay neutral; no violet or pink on any element outside the .lockup box (DOM); screenshots have no pink and
    violet only inside the lockup zone (top-left of the wall).  Blue and cyan stay chrome and ungraded series only."""
import colorsys, json, os, pathlib, re, subprocess, sys, tempfile
import numpy as np
from PIL import Image
from playwright.sync_api import sync_playwright

SRC = pathlib.Path(__file__).resolve().parents[1]
fails = []
def hsv(r, g, b): h, s, v = colorsys.rgb_to_hsv(r / 255, g / 255, b / 255); return h * 360, s, v
def hx(t): t = t.lstrip("#"); return tuple(int(t[i:i + 2], 16) for i in (0, 2, 4))
def is_blue(c, smin=.25): h, s, v = hsv(*c); return 165 <= h <= 265 and s > smin and v > .25

# ---- 1. source
bad = []
files = [SRC / "insights.css"] + sorted((SRC / "js").glob("insights*.js")) + [SRC / "insights.html"]
for f in files:
    t = f.read_text()
    for m in re.finditer(r"#([0-9a-fA-F]{6})\b", t):
        v = int(m.group(1), 16); h, s, vv = hsv(v >> 16, v >> 8 & 255, v & 255)
        if s > .35 and vv > .35 and 255 <= h <= 355: bad.append((f.name, m.group(0), "pink/violet hue %d" % h))
    for m in re.finditer(r"rgba?\((\d+),\s*(\d+),\s*(\d+)", t):
        h, s, vv = hsv(*map(int, m.groups()))
        if s > .35 and vv > .35 and 255 <= h <= 355: bad.append((f.name, m.group(0), "hue %d" % h))
    for w in ["amber", "magenta", "fuchsia", "violet", "purple", "lavender", "orchid", r"\bpink\b"]:
        for m in re.finditer(w, t, re.I): bad.append((f.name, w, t[max(0, m.start() - 30):m.end() + 20].replace("\n", " ")))
print("source findings:", bad if bad else "none"); fails += bad
for f in sorted((SRC / "assets").glob("*.svg")):
    if not re.search(r"wordmark|portrait", f.name): continue
    t = f.read_text(); cs = set(m.group(0).lower() for m in re.finditer(r"#([0-9a-fA-F]{6})\b", t))
    pk = [c for c in cs if (lambda h: 300 <= h[0] <= 345 and h[1] > .2 and h[2] > .2)(hsv(*hx(c)))]
    ext = [u for u in re.findall(r"(?:href|src)=\"([^\"]*)\"", t) if not u.startswith("#")]
    print("asset %s: %d colours, pink/magenta %s, <image> %d, external refs %s" % (f.name, len(cs), pk or "none", t.count("<image"), ext or "none"))
    if pk or t.count("<image") or ext or "data:" in t: fails.append(("asset", f.name))

# ---- 2. scale
js = r"""const P=require(process.argv[1]+'/js/insights-palette.js');const o={scale:[],rules:[]};
for(let i=0;i<=800;i++){const s=-2+4*i/800;o.scale.push([s,P.color(s)]);}
o.rules=Object.keys(P.SPEC).map(k=>[k,P.SPEC[k].rule,!!P.SPEC[k].ungraded]);console.log(JSON.stringify(o));"""
o = json.loads(subprocess.check_output(["node", "-e", js, str(SRC)]))
sb = [(s, c) for s, c in o["scale"] if is_blue(hx(c), .2)]
lows = [(s, c) for s, c in o["scale"] if hsv(*hx(c))[1] < .45]
rb = [k for k, r, u in o["rules"] if (not u) and re.search(r"\bblue\b|\bcyan\b", r, re.I)]
print("PAL scale: blue-ish %d, low-saturation %d, graded rules mentioning blue %s -> %s" % (len(sb), len(lows), rb, "ok" if not (sb or lows or rb) else "FAIL"))
if sb or lows or rb: fails.append("scale")

# ---- 3. rendered wall
shots = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else pathlib.Path(tempfile.mkdtemp())
shots.mkdir(parents=True, exist_ok=True)
NOW = "2026-11-29T10:00:00-06:00"
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(viewport={"width": 1600, "height": 1000}, timezone_id="America/Chicago")
    for rng in ["day", "week", "month", "year"]:
        url = (SRC / "index.html").as_uri() + f"?view=insights&example=1&now={NOW}&machine=mac&cycle=0&calm=1&range={rng}"
        pg.goto(url); pg.wait_for_selector("#view-insights .iw-card .cbody svg", timeout=15000); pg.wait_for_timeout(700)
        r = pg.evaluate(r"""(() => {
          const S = DASH.isphere, root = document.querySelector('#view-insights');
          const bars = [...root.querySelectorAll('rect.iw-bar[data-st]:not([data-st=ok])')].map(e => [e.dataset.st, e.style.fill || getComputedStyle(e).fill]);
          const stops = [...root.querySelectorAll('linearGradient')].filter(g => !/^(gcy|gbl|sp-calls|sp-emails)/.test(g.id)).flatMap(g => [...g.querySelectorAll('stop')].map(s => [g.id, s.getAttribute('stop-color')]));
          const nodes = []; ['Account Alpha', 'Northwind Fab', 'Contoso DC', 'Line Retrofit', 'Sleep', 'HRV', 'Steps', 'Energy', 'Focus', 'Harbor City'].forEach(n => { const s = S.status(n); if (s) nodes.push([n, s.st, s.color, s.neutral]); });
          const hue = c => { const m = (c || '').match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?/); if (!m || (m[4] !== undefined && +m[4] === 0)) return null; const r = +m[1] / 255, g = +m[2] / 255, b = +m[3] / 255, mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn; if (d < .25 || mx < .35) return null;
            let h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; return ((h * 60) + 360) % 360; };
          const offend = []; root.querySelectorAll('*').forEach(e => { if (e.closest('.lockup')) return; const st = getComputedStyle(e);
            ['color', 'backgroundColor', 'borderTopColor', 'borderLeftColor', 'borderBottomColor', 'borderRightColor', 'fill', 'stroke'].forEach(k => { const h = hue(st[k]); if (h != null && h >= 255 && h < 345) offend.push([e.tagName, e.className && e.className.baseVal !== undefined ? e.className.baseVal : e.className, k, Math.round(h)]); }); });
          return { bars, stops, nodes, offend: offend.slice(0, 8), noff: offend.length, wall: [root.getBoundingClientRect().left, root.getBoundingClientRect().top] };
        })()""")
        def rgbs(c): m = re.findall(r"\d+", c) if c.startswith("rgb") else None; return tuple(int(x) for x in m[:3]) if m else hx(c)
        bb = [x for x in r["bars"] if is_blue(rgbs(x[1]))]; sb2 = [x for x in r["stops"] if is_blue(hx(x[1]))]
        nb = [x for x in r["nodes"] if (not x[3]) and is_blue(hx(x[2]))]; neutral_wrong = [x for x in r["nodes"] if x[3] and x[1] != "ok"]
        good = not (bb or sb2 or nb or neutral_wrong or r["noff"])
        print("%s: graded bars %d (blue %d), graded gradient stops %d (blue %d), sphere nodes checked %d (blue %d, mislabeled neutral %d), violet/pink DOM colours outside .lockup %d -> %s"
              % (rng, len(r["bars"]), len(bb), len(r["stops"]), len(sb2), len(r["nodes"]), len(nb), len(neutral_wrong), r["noff"], "ok" if good else "FAIL"))
        if not good: fails.append((rng, bb[:3], sb2[:3], nb, neutral_wrong, r["offend"]))
        png = shots / f"colorcheck-{rng}.png"; pg.screenshot(path=str(png))
        im = Image.open(png).convert("RGB"); a = np.asarray(im).astype(float) / 255
        mx = a.max(2); mn = a.min(2); df = mx - mn; sat = np.where(mx > 0, df / np.maximum(mx, 1e-9), 0); m = (sat > .5) & (mx > .5)
        rr, gg, bl = a[..., 0], a[..., 1], a[..., 2]; h = np.zeros(mx.shape); dd = np.where(df == 0, 1, df)
        i_ = m & (mx == rr); h[i_] = (60 * ((gg - bl) / dd) % 360)[i_]; i_ = m & (mx == gg); h[i_] = (60 * ((bl - rr) / dd + 2))[i_]; i_ = m & (mx == bl); h[i_] = (60 * ((rr - gg) / dd + 4))[i_]
        pink = int((m & (h >= 300) & (h < 345)).sum()); vio = m & (h >= 255) & (h < 300)
        zone = np.zeros(mx.shape, bool); x0, y0 = int(r["wall"][0]), int(r["wall"][1]); zone[max(0, y0):y0 + 110, max(0, x0):x0 + 400] = True   # the lockup band
        vio_out = int((vio & ~zone).sum())
        print("   screenshot %s: pink/magenta px %d, violet px outside the lockup zone %d -> %s" % (png.name, pink, vio_out, "ok" if not (pink or vio_out) else "FAIL"))
        if pink or vio_out: fails.append(("screenshot", rng, pink, vio_out))
    b.close()
print("RESULT:", "FAILED" if fails else "all checks passed")
sys.exit(1 if fails else 0)
