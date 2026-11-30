/* Insights screen (00.14.000): the cards, the Day / Week / Month / Year periods, Dynamic and Calm modes, and the sphere host.
   mount(host, opts) draws into `host` (section#view-insights).  It reads only the model handed to setModel() (built by insights-data.js from
   state the dashboard already holds after unlock) and keeps one non-sensitive flag in localStorage (Calm).  No network, no other storage. */
(function () {
  'use strict';
  var esc = window.DASH.iutil.escapeHtml;   // every name, label or feed-derived string put into HTML goes through esc()
  function mount(host, opts) {
  opts = opts || {};
  var KEY = 'dash-insights-calm-v1';
  var params = opts.params || new URLSearchParams('');
  var mq = window.matchMedia('(prefers-reduced-motion: reduce)');
  var reduced = mq.matches, calm = false;
  try { var st = localStorage.getItem(KEY); if (st !== null) calm = st === '1'; } catch (e) {}
  if (params.get('calm') === '1') calm = true; if (params.get('calm') === '0') calm = false;
  var Sphere = window.DASH.isphere;
  function motion() { return !calm && !reduced; }
  var MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'], DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  var RANGES = { day: { n: 1, ctx: 14, b: 1, name: 'today · 14 d' }, week: { n: 7, ctx: 7, b: 1, name: 'last 7 d' }, month: { n: 30, ctx: 30, b: 1, name: 'last 30 d' }, year: { n: 360, ctx: 360, b: 30, name: '360 d · monthly' } };
  var ORDER = ['day', 'week', 'month', 'year'];
  var range = RANGES[params.get('range')] ? params.get('range') : 'day';
  function R() { return RANGES[range]; }
  
  /* ---------- data: the model from insights-data.js (days, trips, graph, flags) ---------- */
  var days = [], trips = [], model = null, flags = { health: false, energy: false, focus: false, tz: false, km: false }, src = { kind: 'live', note: '' };
  function setModel(m) {
    model = m; days = m.days; trips = m.trips; flags = m.flags;
    days.forEach(function (d, i) { d.sleepNext = i + 1 < days.length ? days[i + 1].sleepH : null; });
  }
  function hasHealth() { return !!flags.health; }

  /* ---------- tiny stats ---------- */
  function nums(a) { return a.filter(function (v) { return typeof v === 'number' && isFinite(v); }); }
  function mean(a) { a = nums(a); return a.length ? a.reduce(function (s, v) { return s + v; }, 0) / a.length : null; }
  function sum(a) { return nums(a).reduce(function (s, v) { return s + v; }, 0); }
  function pearson(xs, ys) {
    var px = [], py = []; xs.forEach(function (x, i) { if (typeof x === 'number' && typeof ys[i] === 'number') { px.push(x); py.push(ys[i]); } });
    var n = px.length; if (n < 3) return null; var mx = mean(px), my = mean(py), sxy = 0, sxx = 0, syy = 0;
    for (var i = 0; i < n; i++) { sxy += (px[i] - mx) * (py[i] - my); sxx += (px[i] - mx) * (px[i] - mx); syy += (py[i] - my) * (py[i] - my); }
    return sxx && syy ? sxy / Math.sqrt(sxx * syy) : null;
  }
  function linreg(xs, ys) {
    var px = [], py = []; xs.forEach(function (x, i) { if (typeof x === 'number' && typeof ys[i] === 'number') { px.push(x); py.push(ys[i]); } });
    var mx = mean(px), my = mean(py), sxy = 0, sxx = 0; if (px.length < 3) return null;
    px.forEach(function (x, i) { sxy += (x - mx) * (py[i] - my); sxx += (x - mx) * (x - mx); });
    return sxx ? { m: sxy / sxx, b: my - sxy / sxx * mx } : null;
  }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function fx(v, d) { return v == null ? '–' : v.toFixed(d); }
  function sgn(v, d) { return v == null ? '–' : (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(d); }
  function rtxt(r) { return r == null ? 'r = –' : 'r = ' + (r < 0 ? '−' : '') + Math.abs(r).toFixed(2); }
  function lab(d) { return range === 'week' ? DOW[d.dow] : MON[+d.date.slice(5, 7) - 1] + ' ' + (+d.date.slice(8)); }
  function dlab(d) { return MON[+d.date.slice(5, 7) - 1] + ' ' + (+d.date.slice(8)); }
  function dlabel(d) { return DOW[d.dow] + ' ' + MON[+d.date.slice(5, 7) - 1] + ' ' + (+d.date.slice(8)); }
  function W() { return days.slice(days.length - R().n); }
  function CTX() { return days.slice(days.length - R().ctx); }
  function CW() { return range === 'day' ? days.slice(days.length - 30) : W(); }
  function priorOf(len) { var end = days.length - len, a = days.slice(Math.max(0, end - len), end); return a.length >= len / 2 ? a : []; }
  function scaleTo(pv, pw, wd) { return pw.length ? pv * wd.length / pw.length : null; }
  function PW() { return priorOf(R().n); }
  function buckets() { var wd = CTX(), b = R().b, out = []; for (var i = 0; i < wd.length; i += b) { var ch = wd.slice(i, i + b); out.push({ days: ch, label: lab(ch[0]) }); } return out; }
  function bser(fn, agg) { return buckets().map(function (bk) { var v = bk.days.map(fn); return agg === 'sum' ? (nums(v).length ? sum(v) : null) : mean(v); }); }

  /* ---------- status palette (palette.js): ideal, on track, slipping, orange, red; blue is chrome and ungraded only ---------- */
  var PAL = window.DASH.ipal, PC = PAL.C;
  function base90(f) { return mean(days.slice(-90).map(f)); }
  function gl(id, y, lo, hi, fn, opa) { return PAL.vgrad(id, y(hi), y(lo), hi, lo, fn, opa); }
  function lineC(vals, xc, y, id) { return '<path class="line" pathLength="1" style="stroke:url(#' + id + ')" d="' + path(vals, xc, y) + '"/>'; }
  function areaC(vals, xc, y, yb, id) { return '<path class="area" style="fill:url(#' + id + ')" d="' + area(vals, xc, y, yb) + '"/>'; }
  function lastv(vals) { var i = vals.length - 1; while (i >= 0 && vals[i] == null) i--; return i < 0 ? null : vals[i]; }
  /* change vs the prior window as a score: about 10% better = ideal, flat = on track, 8% worse = slipping, 16% worse = orange, 24% worse = red.  No favored direction = ungraded (null). */
  function dscore(cur, prev, fav) { if (cur == null || prev == null || !fav) return null; var p = prev ? (cur - prev) / Math.abs(prev) : 0, q = fav * p; return q >= 0 ? 1 + PAL.clamp(q / .10, 0, 1) : 1 + PAL.clamp(q / .08, -3, 0); }
  function hrvR(b) { return function (v) { return PAL.of('hrv', v / b - 1); }; }
  function stCls(st) { return st === 'warn' || st === 'bad' || st === 'good' || st === 'ideal' || st === 'slip' ? st : ''; }
  /* ---------- svg helpers ---------- */
  var DEFS = '<defs><linearGradient id="gcy" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4de8ff" stop-opacity=".30"/><stop offset="1" stop-color="#4de8ff" stop-opacity="0"/></linearGradient>' +
    '<linearGradient id="gbl" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3fa9ff" stop-opacity=".28"/><stop offset="1" stop-color="#3fa9ff" stop-opacity="0"/></linearGradient></defs>';
  function wrap(w, h, inner, style) { return '<svg width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + ' ' + h + '"' + (style ? ' style="' + style + '"' : '') + '>' + DEFS + inner + '</svg>'; }
  function lin(d0, d1, r0, r1) { return function (v) { return r0 + (v - d0) / ((d1 - d0) || 1) * (r1 - r0); }; }
  function dom(vals, pad, lo, hi) { var a = nums(vals); var mn = Math.min.apply(null, a), mx = Math.max.apply(null, a); if (!a.length) { mn = 0; mx = 1; } var p = (mx - mn) * pad || 1; return [lo != null ? Math.min(lo, mn) : mn - p, hi != null ? Math.max(hi, mx) : mx + p]; }
  function ygrid(f, y, d, fmt, n) { var s = ''; for (var i = 0; i <= n; i++) { var v = d[0] + (d[1] - d[0]) * i / n, yy = y(v).toFixed(1); s += '<line class="gl" x1="' + f.l + '" x2="' + f.r + '" y1="' + yy + '" y2="' + yy + '"/><text class="axl" x="' + (f.l - 4) + '" y="' + (+yy + 3) + '" text-anchor="end">' + fmt(v) + '</text>'; } return s; }
  function yright(f, y, d, fmt, n, cls) { var s = ''; for (var i = 0; i <= n; i++) { var v = d[0] + (d[1] - d[0]) * i / n; s += '<text class="axl ' + (cls || '') + '" x="' + (f.r + 4) + '" y="' + (y(v) + 3).toFixed(1) + '" style="fill:var(--cyan)">' + fmt(v) + '</text>'; } return s; }
  function xlabs(f, labels, xc, h, maxL) { var n = labels.length; if (n <= 7) maxL = 7; var step = Math.ceil(n / maxL), s = ''; for (var i = 0; i < n; i += step) s += '<text class="axl" x="' + xc(i).toFixed(1) + '" y="' + (h - 4) + '" text-anchor="middle">' + labels[i] + '</text>'; return s; }
  function path(vals, xc, y) { var d = '', pen = false; vals.forEach(function (v, i) { if (v == null) { pen = false; return; } d += (pen ? 'L' : 'M') + xc(i).toFixed(1) + ' ' + y(v).toFixed(1); pen = true; }); return d; }
  function area(vals, xc, y, yb) { var idx = []; vals.forEach(function (v, i) { if (v != null) idx.push(i); }); if (idx.length < 2) return ''; var d = 'M' + xc(idx[0]).toFixed(1) + ' ' + yb; idx.forEach(function (i) { d += 'L' + xc(i).toFixed(1) + ' ' + y(vals[i]).toFixed(1); }); return d + 'L' + xc(idx[idx.length - 1]).toFixed(1) + ' ' + yb + 'Z'; }
  function line(vals, xc, y, cls) { return '<path class="line ' + cls + '" pathLength="1" d="' + path(vals, xc, y) + '"/>'; }
  function lastpt(vals, xc, y, colr, st) { var i = vals.length - 1; while (i >= 0 && vals[i] == null) i--; if (i < 0) return ''; var cx = xc(i).toFixed(1), cy = y(vals[i]).toFixed(1); colr = colr || PC.cyan; return '<circle class="ping" style="stroke:' + colr + '" cx="' + cx + '" cy="' + cy + '" r="3.5"/>' + PAL.glyph(st || 'ok', cx, cy, 3.6, colr); }
  function num(key, v, fmt, extra, colr) { if (v == null || !isFinite(v)) return '<b>–</b>' + (extra || ''); return '<b data-k="' + key + '" data-v="' + v + '" data-f="' + fmt + '"' + (colr ? ' style="color:' + colr + '"' : '') + '>' + F[fmt](v) + '</b>' + (extra || ''); }
  var F = { int: function (v) { return String(Math.round(v)); }, d1: function (v) { return v.toFixed(1); }, k: function (v) { return (v / 1000).toFixed(1) + 'k'; }, pct: function (v) { return Math.round(v) + '%'; } };
  function delta(cur, prev, mode, fav, id) {
    var idA = id ? ' id="' + id + '"' : '';
    if (cur == null || prev == null) return id ? '<em' + idA + '></em>' : '';
    var d = cur - prev, up = d >= 0, txt;
    if (mode === 'pct') { if (!prev) return id ? '<em' + idA + '></em>' : ''; txt = Math.abs(Math.round(d / prev * 100)) + '%'; } else txt = Math.abs(d).toFixed(mode === 'd1' ? 1 : 0);
    var sc = dscore(cur, prev, fav), st = PAL.status(sc), colr = PAL.color(sc, PC.base);
    return '<em' + idA + ' class="' + (up ? 'up' : 'dn') + (st === 'warn' ? ' w' : st === 'bad' ? ' x' : st === 'slip' ? ' y' : st === 'ideal' ? ' z' : '') + '" style="color:' + colr + '" title="' + PAL.WORD[st] + '">' + (up ? '▲ ' : '▼ ') + txt + '</em>';
  }
  function bars(vals, f, y, xc, band, cls, yb, extraFn, colFn, stFn) {
    return vals.map(function (v, i) { if (v == null) return ''; var bw = Math.max(2, band * 0.68), x = xc(i) - bw / 2, top = y(v), hh = Math.max(1.5, yb - top), cc = colFn ? colFn(v, i) : null, st = stFn ? stFn(v, i) : 'ok';
      var mark = st === 'bad' && band >= 4 ? PAL.glyph('bad', xc(i).toFixed(1), (yb - hh - 5).toFixed(1), 2.6, cc) : (st === 'warn' || st === 'slip' || st === 'ideal') && band >= 9 ? PAL.glyph(st, xc(i).toFixed(1), (yb - hh - 5).toFixed(1), st === 'ideal' ? 2.6 : 2.3, cc) : '';
      return '<rect class="iw-bar ' + (typeof cls === 'function' ? cls(v, i) : cls) + (i === vals.length - 1 ? ' new' : '') + '"' + (stFn ? ' data-st="' + st + '"' : '') + ' style="--i:' + i + (cc ? ';fill:' + cc + ';--c:' + cc : '') + '" x="' + x.toFixed(1) + '" y="' + (yb - hh).toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + hh.toFixed(1) + '" rx="1"/>' + mark + (extraFn ? extraFn(v, i, x + bw / 2, top) : ''); }).join('');
  }
  function spanOf(wd) { return wd.length ? (wd.length === 1 ? dlab(wd[0]) : dlab(wd[0]) + ' – ' + dlab(wd[wd.length - 1])) : ''; }

  /* ---------- derived: recovery after travel ---------- */
  function dayIndex(date) { for (var i = days.length - 1; i >= 0; i--) if (days[i].date === date) return i; return -1; }
  function recovery(scope) {
    var last = days.length - 1, from = scope === 'window' ? days.length - (range === 'day' ? 30 : R().n) : days.length - 365, list = [];
    trips.forEach(function (t) { var s = dayIndex(t.start), e = dayIndex(t.end); if (s < 0 || e < 0 || e < from || e + 1 > last) return;
      var base = mean(days.slice(Math.max(0, s - 7), s).filter(function (d) { return !d.away; }).map(function (d) { return d.energy; })); if (base == null) return;
      var cur = []; for (var k = 0; k < 7; k++) { var i = e + 1 + k; cur.push(i <= last && !days[i].away ? days[i].energy - base : null); } list.push(cur); });
    var avg = []; for (var k = 0; k < 7; k++) avg.push(mean(list.map(function (c) { return c[k]; })));
    var rec = null; for (k = 0; k < 7; k++) if (avg[k] != null && avg[k] >= -3) { rec = k; break; }
    return { list: list, avg: avg, rec: rec, n: list.length };
  }
  function getRecovery() { var r = recovery('window'), fb = false; if (!r.n) { r = recovery('quarter'); fb = true; } r.fb = fb; return r; }

  /* ---------- cards ---------- */
  function dsec(s) { return Date.parse(s + 'T00:00:00Z'); }
  function tripNow() { var l = days[days.length - 1]; if (!l.away) return null; for (var i = trips.length - 1; i >= 0; i--) { var t = trips[i], pe = t.plannedEnd || t.end; if (l.date >= t.start && l.date <= pe) return { t: t, k: Math.round((dsec(l.date) - dsec(t.start)) / 864e5) + 1, m: Math.round((dsec(pe) - dsec(t.start)) / 864e5) + 1 }; } return null; }
  function lastTripBack() { var l = days[days.length - 1]; for (var i = trips.length - 1; i >= 0; i--) { var t = trips[i]; if (t.plannedEnd && t.plannedEnd >= l.date) continue; return { t: t, ago: Math.round((dsec(l.date) - dsec(t.end)) / 864e5) }; } return null; }
  function kmFmt(v) { return v >= 1000 ? (v / 1000).toFixed(1) + 'k' : String(Math.round(v)); }
  function cTravel(c) {
    var wd = W(), pw = PW(), isDay = range === 'day', isYear = range === 'year', tn = tripNow(), th = isDay ? 80 : 66, tiles, foot;
    if (isDay) {
      var d0 = wd[0], pips = '', lb = lastTripBack();
      if (tn) for (var k = 1; k <= tn.m; k++) pips += '<i class="' + (k < tn.k ? 'on' : k === tn.k ? 'cur' : '') + '"></i>';
      tiles = '<div class="iw-tiles"><div class="iw-tile"><small>Zones today</small>' + (d0.tzx == null ? '<b>–</b><span class="nodata">no tz data</span>' : num('tr-zx', d0.tzx, 'int', '', PAL.of('zones', d0.tzx))) + '</div>' + (flags.km ? '<div class="iw-tile"><small>Km today</small>' + num('tr-km', d0.km, 'int', '', PC.base) + '</div>' : '<div class="iw-tile"><small>Flights today</small>' + num('tr-seg', d0.seg, 'int', '', PC.base) + '</div>') + '<div class="iw-tile"><small>Transit h</small>' + num('tr-hr', d0.transitH, 'd1', '', PAL.of('transit', d0.transitH)) + '</div></div>' +
        '<div class="tprog">' + (tn ? '<span>Day <b>' + tn.k + '</b> of <b>' + tn.m + '</b> away  ·  ' + esc(tn.t.name) + '</span><div class="pips2">' + pips + '</div>' : '<span>At home' + (lb ? '  ·  last trip <b>' + esc(lb.t.name) + '</b> ended ' + lb.ago + ' d ago' : '') + '</span>') + '</div>';
      var py = days.length > 1 ? days[days.length - 2] : null;
      foot = d0.seg + ' flight segment' + (d0.seg === 1 ? '' : 's') + ' today' + (flags.km ? '  ·  <i>km ' + sgn(py ? d0.km - py.km : null, 0) + ' vs yesterday</i>' : '  ·  <i>' + (flags.tz ? 'zones from segment tz' : 'no tz data') + '</i>');
    } else {
      var awayN = sum(wd.map(function (d) { return d.away; })), pAway = scaleTo(sum(pw.map(function (d) { return d.away; })), pw, wd), zones = wd.some(function (d) { return d.away && d.tzx != null; }) || !sum(wd.map(function (d) { return d.away; })) ? sum(wd.map(function (d) { return d.tzx; })) : null, kms = sum(wd.map(function (d) { return d.km; })), trh = sum(wd.map(function (d) { return d.transitH; })), segs = sum(wd.map(function (d) { return d.seg; }));
      var tN = trips.filter(function (t) { return t.end >= wd[0].date && t.start <= wd[wd.length - 1].date; }).length, rate = awayN / wd.length * 30;
      tiles = '<div class="iw-tiles"><div class="iw-tile"><small>Trips</small>' + num('tr-trips', tN, 'int', '', PC.base) + '</div><div class="iw-tile"><small>Days away</small>' + num('tr-away', awayN, 'int', '', PAL.of('away', rate)) + '</div><div class="iw-tile"><small>Zones</small>' + (zones == null ? '<b>–</b><span class="nodata">no tz data</span>' : num('tr-zones', zones, 'int', '', PC.base)) + '</div></div>';
      foot = (flags.km ? '<b>' + Math.round(kms).toLocaleString('en-US') + ' km</b>' : '<b>' + trh.toFixed(1) + ' h in transit</b>') + '  ·  ' + segs + (segs === 1 ? ' flight' : ' flights') + (pAway == null ? '' : '  ·  <i class="' + stCls(PAL.statusOf('away', rate)) + '">' + sgn(awayN - pAway, 0) + ' d vs prior</i>');
    }
    var w = c.w, h = c.h - th, f = { l: 30, r: w - 4, t: 18, b: h - 16 }, bk = buckets(), v = isYear ? bser(function (d) { return d.away; }, 'sum') : bser(function (d) { return flags.km ? d.km : d.transitH; }), mx = Math.max(isYear ? 1 : flags.km ? 100 : 4, Math.max.apply(null, nums(v)) * 1.18);
    var band = (f.r - f.l) / v.length, xc = function (i) { return f.l + (i + .5) * band; }, y = lin(0, mx, f.b, f.t);
    var svg = ygrid(f, y, [0, mx], function (x) { return isYear ? Math.round(x) + 'd' : flags.km ? kmFmt(x) : x.toFixed(0) + 'h'; }, 2) +
      bars(v, f, y, xc, band, '', f.b, function (x, i, cx, top) { return !isYear && bk.length <= 14 && bk[i].days[0].tzx ? '<text class="lbl" x="' + cx.toFixed(1) + '" y="' + (top - 3).toFixed(1) + '">' + bk[i].days[0].tzx + 'z</text>' : ''; },
        function (x, i) { return isYear ? PAL.of('away', x) : (bk[i].days[0].away ? PC.base : PC.deep); }, function (x) { return isYear ? PAL.statusOf('away', x) : 'ok'; }) +
      '<text class="axl" x="' + (f.l + 2) + '" y="9">' + (isYear ? 'days away per month, color = load' : (flags.km ? 'km per day' : 'transit hours per day') + ', bright = away') + '</text>' + xlabs(f, bk.map(function (b) { return b.label; }), xc, h, 6);
    return { html: tiles + wrap(w, h, svg, 'top:' + th + 'px'), foot: foot };
  }
  function spark(w, h, vals, spec, asBars) {
    var f = { l: 2, r: w - 2, t: 5, b: h - 4 }, mx = Math.max.apply(null, nums(vals)) * 1.12 || 1, y = lin(0, mx, f.b, f.t), band = (f.r - f.l) / vals.length, xc = function (i) { return f.l + (i + .5) * band; }, fn = function (v) { return PAL.of(spec, v); }, lv = lastv(vals), body;
    if (asBars) body = bars(vals, f, y, xc, band, '', f.b, null, fn, function (v) { return PAL.statusOf(spec, v); });
    else body = '<defs>' + gl('sp-' + spec, y, 0, mx, fn) + gl('sp-' + spec + 'a', y, 0, mx, fn, [.34, .04]) + '</defs>' + areaC(vals, xc, y, f.b, 'sp-' + spec + 'a') + lineC(vals, xc, y, 'sp-' + spec);
    return wrap(w, h, '<line class="gl" x1="2" x2="' + (w - 2) + '" y1="' + f.b + '" y2="' + f.b + '"/>' + body + lastpt(vals, xc, y, lv == null ? PC.base : fn(lv), lv == null ? 'ok' : PAL.statusOf(spec, lv)));
  }
  function cComms(c) {
    var wd = W(), pw = PW(), sh = Math.floor((c.h - 8) / 3), sw = c.w - 104, defs = [['calls', 'Calls', 'calls', 0], ['emails', 'Emails', 'emails', 0], ['meetings', 'Meetings', 'meetings', -1]], html = '<div class="rows">';
    defs.forEach(function (d) {
      var cur = sum(wd.map(function (x) { return x[d[0]]; })), pv = scaleTo(sum(pw.map(function (x) { return x[d[0]]; })), pw, wd), vals = bser(function (x) { return x[d[0]]; }), perDay = cur / wd.length;
      html += '<div class="mrow"><div class="l"><small>' + d[1] + '</small>' + num('cm-' + d[0], cur, 'int', delta(cur, pv, 'pct', d[3]), PAL.of(d[2], perDay)) + '</div><div class="s">' + spark(sw, sh - 6, vals, d[2], range === 'week' || range === 'day') + '</div></div>';
    });
    return { html: html + '</div>', foot: (range === 'day' ? '14-day context, today vs yesterday' : range === 'year' ? 'daily average per month' : 'daily trend') + '  ·  <b>' + fx(mean(wd.map(function (x) { return x.meetings; })), 1) + '</b> meetings per day' };
  }
  function cMeetSleep(c) {
    var wd = CW(), w = c.w, h = c.h, f = { l: 26, r: w - 26, t: 14, b: h - 16 }, bk = buckets(), mh = bser(function (d) { return d.meetHrs; }), sl = bser(function (d) { return d.sleepNext; });
    var ym = lin(0, 6, f.b, f.t), ys = lin(5, 9, f.b, f.t), band = (f.r - f.l) / mh.length, xc = function (i) { return f.l + (i + .5) * band; }, sf = function (v) { return PAL.of('sleep', v); }, lv = lastv(sl);
    var r = pearson(wd.map(function (d) { return d.meetHrs; }), wd.map(function (d) { return d.sleepNext; })), n = wd.filter(function (d) { return d.sleepNext != null; }).length;
    var svg = '<defs>' + gl('ms-l', ys, 5, 9, sf) + gl('ms-a', ys, 5, 9, sf, [.30, .04]) + '</defs>' + ygrid(f, ym, [0, 6], function (x) { return Math.round(x) + 'h'; }, 3) + yright(f, ys, [5, 9], function (x) { return x.toFixed(0); }, 4) +
      bars(mh, f, ym, xc, band, '', f.b, null, function (v) { return PAL.of('meetHrs', v); }, function (v) { return PAL.statusOf('meetHrs', v); }) + areaC(sl, xc, ys, f.b, 'ms-a') + lineC(sl, xc, ys, 'ms-l') + lastpt(sl, xc, ys, lv == null ? PC.cyan : sf(lv), lv == null ? 'ok' : PAL.statusOf('sleep', lv)) +
      '<text class="leg bl" x="' + (f.l + 2) + '" y="9">meeting hours</text><text class="leg cy" x="' + (f.r - 2) + '" y="9" text-anchor="end">sleep →</text>' + xlabs(f, bk.map(function (b) { return b.label; }), xc, h, 5);
    return { html: wrap(w, h, svg), foot: '<b>' + rtxt(r) + '</b>  ·  n = ' + n + (range === 'day' ? '  ·  rolling 30 d' : n < 14 ? '  ·  <i>low n</i>' : '') };
  }
  function insightLines() {
    var wd = CW(), pw = priorOf(wd.length), L = [], n = wd.length;
    function dd(f) { return function (d) { return d[f]; }; }
    var dm = []; for (var k = 0; k < 7; k++) dm.push(mean(wd.filter(function (d) { return d.dow === k; }).map(dd('meetHrs'))));
    var bi = -1; dm.forEach(function (v, i) { if (v != null && (bi < 0 || v > dm[bi])) bi = i; });
    if (bi >= 0 && dm[bi] > 0) L.push({ k: 'busy', i: '◆', sc: null, t: 'Busiest meeting day  <b>' + DOW[bi] + '</b>  avg <u>' + fx(dm[bi], 1) + ' h</u>' });
    var mh = mean(wd.map(dd('meetHrs'))), mp = mean(pw.map(dd('meetHrs')));
    L.push({ k: 'meetload', i: '▤', sc: dscore(mh, mp, -1), t: 'Meeting load  <b>' + fx(mh, 1) + ' h</b> per day' + (mp != null && mh != null ? '  <u>' + (mh >= mp ? '▲' : '▼') + ' ' + Math.abs(mh - mp).toFixed(1) + '</u> vs prior' : '') });
    var awayN = sum(wd.map(dd('away'))), pAway = scaleTo(sum(pw.map(dd('away'))), pw, wd), rate = awayN / (n || 1) * 30, rc = flags.energy ? getRecovery() : null;
    L.push({ k: 'travel', i: '✈', sc: awayN ? PAL.SPEC.away.score(rate) : null, t: awayN ? 'Away  <b>' + awayN + ' d</b> in window' + (pAway != null ? '  <u>' + sgn(awayN - pAway, 0) + ' d</u> vs prior' : '') + (rc && rc.rec != null ? '  ·  back to baseline in <b>' + rc.rec + ' d</b>' : '') : 'No travel in window' });
    var cm = mean(wd.map(function (d) { return d.calls + d.emails; })), cp = mean(pw.map(function (d) { return d.calls + d.emails; }));
    L.push({ k: 'comms', i: '✉', sc: null, t: 'Calls and emails  <b>' + fx(cm, 1) + '</b> per day' + (cp != null && cm != null ? '  <u>' + (cm >= cp ? '▲' : '▼') + ' ' + Math.abs(cm - cp).toFixed(1) + '</u> vs prior' : '') });
    if (flags.tz) { var zt = sum(wd.map(dd('tzx'))); if (zt) L.push({ k: 'zones', i: '◎', sc: null, t: 'Time zones crossed  <b>' + zt + '</b> in window' }); }
    if (hasHealth()) {
      var sl = mean(wd.map(dd('sleepH'))), sp = mean(pw.map(dd('sleepH')));
      if (sl != null) L.push({ k: 'sleep', i: '☾', sc: PAL.SPEC.sleep.score(sl), t: 'Sleep averages  <b>' + fx(sl, 1) + ' h</b>' + (sp != null ? '  <u>' + (sl >= sp ? '▲' : '▼') + ' ' + Math.abs(sl - sp).toFixed(1) + '</u> vs prior' : '') });
      var pairs = wd.filter(function (d) { return d.sleepNext != null; }).length, ls = pairs >= 14 ? linreg(wd.map(dd('meetHrs')), wd.map(dd('sleepNext'))) : null, mm = ls ? ls.m * 60 : null;
      L.push({ k: 'meet', i: '▤', sc: mm == null ? null : PAL.clamp(1 + (mm + 3) / 3.5, -2, 1), t: ls ? 'Each extra meeting hour  <u>' + sgn(mm, 0) + ' min</u>  <b>of next-night sleep</b>' : 'Meeting load vs sleep  <b>not enough days yet</b>' });
      var hc = mean(wd.map(dd('hrv'))), hp = mean(pw.map(dd('hrv'))), hb = base90(dd('hrv'));
      if (hc != null && hb) L.push({ k: 'hrv', i: '♡', sc: PAL.SPEC.hrv.score(hc / hb - 1), t: 'HRV averages  <b>' + fx(hc, 0) + ' ms</b>' + (hp != null ? '  <u>' + (hc >= hp ? '▲' : '▼') + ' ' + Math.abs(hc - hp).toFixed(1) + '</u> vs prior' : '') });
    }
    return L.slice(0, 7);
  }
  var prevIns = {};
  function cInsights(c, mode) {
    var L = insightLines(), html = '<div class="ins">';
    L.forEach(function (l) { var chg = mode === 'upd' && prevIns[l.k] != null && prevIns[l.k] !== l.t, st = PAL.status(l.sc), cue = st === 'ideal' ? '  <span class="gl">★</span>' : st === 'slip' ? '  <span class="gl">■</span>' : st === 'warn' ? '  <span class="gl">▲</span>' : st === 'bad' ? '  <span class="gl">◆</span>' : ''; html += '<div class="' + (chg ? 'chg' : '') + '" data-st="' + st + '" style="--st:' + PAL.color(l.sc, PC.base) + '"><i>' + l.i + '</i><span>' + l.t + cue + '</span></div>'; });
    var changed = L.some(function (l) { return prevIns[l.k] != null && prevIns[l.k] !== l.t; });
    L.forEach(function (l) { prevIns[l.k] = l.t; });
    return { html: html + '</div>', foot: (range === 'day' ? 'rolling 30 d  ·  ' : '') + '<i>cyan outline = changed by last update</i>', changed: changed };
  }
  /* ideal sleep needs both hours (>= 7.5 h) and quality (>= 80); with weaker quality it is capped at on track */
  function sleepSc(v, q) { var sc = PAL.SPEC.sleep.score(v); return sc != null && sc > 1.4 && q != null && q < 80 ? 1.4 : sc; }
  function cSleep(c) {
    var wd = W(), w = c.w, h = c.h, f = { l: 24, r: w - 4, t: 14, b: h - 16 }, bk = buckets(), sl = bser(function (d) { return d.sleepH; }), q = bser(function (d) { return d.sleepQ; });
    var y = lin(4, 9.5, f.b, f.t), yq = lin(0, 100, f.b, f.t), band = (f.r - f.l) / sl.length, xc = function (i) { return f.l + (i + .5) * band; }, qf = function (v) { return PAL.of('quality', v); }, lq = lastv(q);
    var pend = R().b === 1 && wd[wd.length - 1].sleepH == null ? '<rect class="iw-pend" x="' + (xc(sl.length - 1) - band * .34).toFixed(1) + '" y="' + y(7) + '" width="' + (band * .68).toFixed(1) + '" height="' + (f.b - y(7)) + '"/>' : '';
    var svg = '<defs>' + gl('sl-q', yq, 0, 100, qf) + '</defs>' + ygrid(f, y, [4, 9.5], function (x) { return x.toFixed(0) + 'h'; }, 2).replace(/<text[^>]*>4h<\/text>/, '') + bars(sl, f, y, xc, band, '', f.b, null, function (v, i) { return PAL.color(sleepSc(v, q[i])); }, function (v, i) { return PAL.status(sleepSc(v, q[i])); }) + pend +
      '<line class="goal" x1="' + f.l + '" x2="' + f.r + '" y1="' + y(7) + '" y2="' + y(7) + '"/><text class="axl" x="' + (f.r - 2) + '" y="' + (y(7) - 3) + '" text-anchor="end">7 h</text>' +
      lineC(q, xc, yq, 'sl-q') + lastpt(q, xc, yq, lq == null ? PC.cyan : qf(lq), lq == null ? 'ok' : PAL.statusOf('quality', lq)) + '<text class="leg" x="' + (f.l + 2) + '" y="9"><tspan fill="' + PC.ideal + '">★ 7.5+</tspan>  <tspan fill="' + PC.good + '">● 7+</tspan>  <tspan fill="' + PC.slip + '">■ 6.6+</tspan>  <tspan fill="' + PC.warn + '">▲ 6+</tspan>  <tspan fill="' + PC.bad + '">◆ &lt;6</tspan></text><text class="leg" x="' + (f.r - 2) + '" y="9" text-anchor="end" fill="' + PC.ice + '">quality line</text>' + xlabs(f, bk.map(function (b) { return b.label; }), xc, h, 6);
    var avg = mean(wd.map(function (d) { return d.sleepH; })), ctxd = range === 'day' ? CTX() : wd, under = ctxd.filter(function (d) { return d.sleepH != null && d.sleepH < 7; }).length, fr = under / ctxd.length;
    return { html: wrap(w, h, svg), foot: (range === 'day' ? 'last night ' : 'avg ') + num('sl-h', avg, 'd1', '', PAL.of('sleep', avg)) + ' h  ·  quality ' + num('sl-q', mean(wd.map(function (d) { return d.sleepQ; })), 'int', '', PAL.of('quality', mean(wd.map(function (d) { return d.sleepQ; })))) + '  ·  <i class="' + (fr >= .4 ? 'bad' : fr >= .2 ? 'warn' : '') + '">' + under + ' nights under 7 h' + (range === 'day' ? ' (14 d)' : '') + '</i>' };
  }
  function cEnergy(c) {
    var wd = W(), pw = PW(), w = c.w, h = c.h, f = { l: 26, r: w - 6, t: 14, b: h - 16 }, bk = buckets(), e = bser(function (d) { return d.energy; }), fo = bser(function (d) { return d.focus; });
    var d0 = dom(e.concat(fo), .12), y = lin(d0[0], d0[1], f.b, f.t), band = (f.r - f.l) / e.length, xc = function (i) { return f.l + (i + .5) * band; }, ef = function (v) { return PAL.of('energy', v); }, le = lastv(e), lf = lastv(fo);
    var svg = '<defs>' + gl('en-l', y, d0[0], d0[1], ef) + gl('en-a', y, d0[0], d0[1], ef, [.30, .03]) + '</defs>' + ygrid(f, y, d0, function (x) { return Math.round(x); }, 3) + areaC(e, xc, y, f.b, 'en-a') + lineC(e, xc, y, 'en-l') + line(fo, xc, y, 'cy') + lastpt(e, xc, y, le == null ? PC.base : ef(le), le == null ? 'ok' : PAL.statusOf('energy', le)) + lastpt(fo, xc, y, lf == null ? PC.cyan : PC.cyan, lf == null ? 'ok' : PAL.statusOf('energy', lf)) +
      '<text class="leg" style="fill:var(--text)" x="' + (f.l + 2) + '" y="9">energy</text><text class="leg cy" x="' + (f.l + 50) + '" y="9">focus</text><text class="axl" x="' + (f.r) + '" y="9" text-anchor="end">0–100</text>' + xlabs(f, bk.map(function (b) { return b.label; }), xc, h, 6);
    var me = mean(wd.map(function (d) { return d.energy; })), mf = mean(wd.map(function (d) { return d.focus; }));
    return { html: wrap(w, h, svg), foot: 'energy ' + num('ef-e', me, 'int', delta(me, mean(pw.map(function (d) { return d.energy; })), 'int', 1), PAL.of('energy', me)) + '   focus ' + num('ef-f', mf, 'int', delta(mf, mean(pw.map(function (d) { return d.focus; })), 'int', 1), PAL.of('energy', mf)) };
  }
  function cHrv(c) {
    var wd = W(), pw = PW(), w = c.w, h = c.h, f = { l: 26, r: w - 28, t: 14, b: h - 16 }, bk = buckets(), hv = bser(function (d) { return d.hrv; }), rh = bser(function (d) { return d.rhr; }), bH = base90(function (d) { return d.hrv; }), bR = base90(function (d) { return d.rhr; });
    var dh = dom(hv, .15), dr = dom(rh, .25), yh = lin(dh[0], dh[1], f.b, f.t), yr = lin(dr[0], dr[1], f.b, f.t), band = (f.r - f.l) / hv.length, xc = function (i) { return f.l + (i + .5) * band; }, hf = hrvR(bH), lh = lastv(hv), lr = lastv(rh);
    var svg = '<defs>' + gl('hv-l', yh, dh[0], dh[1], hf) + gl('hv-a', yh, dh[0], dh[1], hf, [.30, .03]) + '</defs>' + ygrid(f, yh, dh, function (x) { return Math.round(x); }, 3) + yright(f, yr, dr, function (x) { return Math.round(x); }, 3) + areaC(hv, xc, yh, f.b, 'hv-a') + lineC(hv, xc, yh, 'hv-l') + line(rh, xc, yr, 'ice') + lastpt(hv, xc, yh, lh == null ? PC.base : hf(lh), lh == null ? 'ok' : PAL.statusOf('hrv', lh / bH - 1)) + lastpt(rh, xc, yr, PC.ice, lr == null ? 'ok' : PAL.statusOf('rhr', lr / bR - 1)) +
      '<text class="leg" style="fill:var(--text)" x="' + (f.l + 2) + '" y="9">HRV ms</text><text class="leg ice" x="' + (f.l + 56) + '" y="9">resting HR →</text>' + xlabs(f, bk.map(function (b) { return b.label; }), xc, h, 6);
    var mh = mean(wd.map(function (d) { return d.hrv; })), mr = mean(wd.map(function (d) { return d.rhr; }));
    return { html: wrap(w, h, svg), foot: 'HRV ' + num('hr-h', mh, 'int', '', PAL.of('hrv', mh / bH - 1)) + ' ms' + delta(mh, mean(pw.map(function (d) { return d.hrv; })), 'int', 1) + '   resting HR ' + num('hr-r', mr, 'int', '', PAL.of('rhr', mr / bR - 1)) + ' bpm' + delta(mr, mean(pw.map(function (d) { return d.rhr; })), 'int', -1) };
  }
  function cSteps(c) {
    var wd = W(), w = c.w, h = c.h, f = { l: 28, r: w - 4, t: 14, b: h - 16 }, bk = buckets(), st = bser(function (d) { return d.steps; }), mx = Math.max(STEP_GOAL * 1.35, Math.max.apply(null, nums(st)) * 1.08);
    var y = lin(0, mx, f.b, f.t), band = (f.r - f.l) / st.length, xc = function (i) { return f.l + (i + .5) * band; };
    var svg = ygrid(f, y, [0, mx], function (x) { return Math.round(x / 1000) + 'k'; }, 3) + bars(st, f, y, xc, band, '', f.b, null, function (v) { return PAL.of('steps', v / STEP_GOAL); }, function (v) { return PAL.statusOf('steps', v / STEP_GOAL); }) +
      '<line class="goal" x1="' + f.l + '" x2="' + f.r + '" y1="' + y(STEP_GOAL) + '" y2="' + y(STEP_GOAL) + '"/><text class="axl" x="' + (f.r - 2) + '" y="' + (y(STEP_GOAL) - 3) + '" text-anchor="end">goal 8k</text>' + xlabs(f, bk.map(function (b) { return b.label; }), xc, h, 6);
    var at = wd.filter(function (d) { return d.steps >= STEP_GOAL; }).length;
    return { html: wrap(w, h, svg), foot: 'avg ' + num('st-a', mean(wd.map(function (d) { return d.steps; })), 'k') + ' per day  ·  <b>' + at + ' of ' + wd.length + '</b> days at goal' };
  }
  function cScatter(c) {
    var wd = CW().filter(function (d) { return d.sleepH != null && d.focus != null; }), w = c.w, h = c.h, f = { l: 28, r: w - 8, t: 16, b: h - 18 };
    var xs = wd.map(function (d) { return d.sleepH; }), ys = wd.map(function (d) { return d.focus; }), dx = dom(xs, .08), dy = dom(ys, .12), x = lin(dx[0], dx[1], f.l, f.r), y = lin(dy[0], dy[1], f.b, f.t);
    var r = pearson(xs, ys), rg = linreg(xs, ys), svg = ygrid(f, y, dy, function (v) { return Math.round(v); }, 3);
    for (var i = 0; i <= 3; i++) { var v = dx[0] + (dx[1] - dx[0]) * i / 3; svg += '<text class="axl" x="' + x(v).toFixed(1) + '" y="' + (h - 5) + '" text-anchor="middle">' + v.toFixed(1) + 'h</text>'; }
    wd.forEach(function (d, i) { if (i < wd.length - 1) svg += '<circle class="dot" style="fill:' + PAL.of('energy', d.focus) + '" cx="' + x(d.sleepH).toFixed(1) + '" cy="' + y(d.focus).toFixed(1) + '" r="2.8"/>'; });
    if (rg) svg += '<path class="reg" d="M' + x(dx[0]).toFixed(1) + ' ' + y(rg.m * dx[0] + rg.b).toFixed(1) + 'L' + x(dx[1]).toFixed(1) + ' ' + y(rg.m * dx[1] + rg.b).toFixed(1) + '"/>';
    var L = wd[wd.length - 1]; if (L) svg += '<circle class="ping" style="stroke:' + PAL.of('energy', L.focus) + '" cx="' + x(L.sleepH).toFixed(1) + '" cy="' + y(L.focus).toFixed(1) + '" r="3.5"/>' + PAL.glyph(PAL.statusOf('energy', L.focus), x(L.sleepH).toFixed(1), y(L.focus).toFixed(1), 4.2, PAL.of('energy', L.focus));
    svg += '<text class="tag" x="' + f.r + '" y="10" text-anchor="end">' + rtxt(r) + '</text><text class="axl" x="' + (f.l + 2) + '" y="10">focus vs sleep hours</text>';
    return { html: wrap(w, h, svg), foot: (range === 'day' ? 'rolling 30 d  ·  ' : '') + 'dot color = focus status  ·  marker = latest  ·  n = ' + wd.length + (wd.length < 14 ? '  ·  <i>low n</i>' : '') };
  }
  function cTravelEnergy(c) {
    var wd = CW(), w = c.w, h = c.h, f = { l: 26, r: w - 6, t: 16, b: h - 16 }, en = wd.map(function (d) { return d.energy; }), d0 = dom(en, .12), y = lin(d0[0], d0[1], f.b, f.t), band = (f.r - f.l) / wd.length, xc = function (i) { return f.l + (i + .5) * band; };
    var svg = ygrid(f, y, d0, function (v) { return Math.round(v); }, 3), i = 0;
    while (i < wd.length) { if (wd[i].away) { var j = i; while (j + 1 < wd.length && wd[j + 1].away) j++; svg += '<rect class="band" x="' + (f.l + i * band).toFixed(1) + '" y="' + f.t + '" width="' + ((j - i + 1) * band).toFixed(1) + '" height="' + (f.b - f.t) + '"/>'; i = j + 1; } else i++; }
    var ef2 = function (v) { return PAL.of('energy', v); }, le2 = lastv(en);
    svg = '<defs>' + gl('te-l', y, d0[0], d0[1], ef2) + gl('te-a', y, d0[0], d0[1], ef2, [.28, .03]) + '</defs>' + svg + areaC(en, xc, y, f.b, 'te-a') + lineC(en, xc, y, 'te-l') + lastpt(en, xc, y, le2 == null ? PC.base : ef2(le2), le2 == null ? 'ok' : PAL.statusOf('energy', le2));
    var r = pearson(wd.map(function (d) { return d.away; }), en), ea = mean(wd.filter(function (d) { return d.away; }).map(function (d) { return d.energy; })), eh = mean(wd.filter(function (d) { return !d.away; }).map(function (d) { return d.energy; }));
    svg += '<text class="tag" x="' + f.r + '" y="10" text-anchor="end">' + rtxt(r) + '</text><text class="axl" x="' + (f.l + 2) + '" y="10">energy, trips shaded blue</text>' + xlabs(f, wd.map(lab), xc, h, 5);
    return { html: wrap(w, h, svg), foot: ea != null ? 'away <b>' + fx(ea, 0) + '</b> vs home <b>' + fx(eh, 0) + '</b>  ·  <i class="' + stCls(PAL.status(PAL.SPEC.tripCost.score(ea - eh))) + '">' + sgn(ea - eh, 0) + ' pts</i>' : 'no travel in this window  ·  energy at home <b>' + fx(eh, 0) + '</b>' };
  }
  function cRecovery(c) {
    var rc = getRecovery(), w = c.w, h = c.h;
    if (!rc.n) return { html: '<div class="iw-empty">no completed trips yet</div>', foot: 'sample' };
    var f = { l: 28, r: w - 8, t: 16, b: h - 18 }, all = [].concat.apply([], rc.list).concat(rc.avg), d0 = dom(all, .1, -2, 2), y = lin(d0[0], d0[1], f.b, f.t), band = (f.r - f.l) / 7, xc = function (i) { return f.l + (i + .5) * band; }, rf = function (v) { return PAL.of('recDelta', v); };
    var svg = '<defs>' + gl('rc-l', y, d0[0], d0[1], rf) + '</defs>' + ygrid(f, y, d0, function (v) { return (v > 0 ? '+' : '') + Math.round(v); }, 3);
    rc.list.forEach(function (cv) { svg += line(cv, xc, y, 'dim'); });
    svg += '<line class="base" x1="' + f.l + '" x2="' + f.r + '" y1="' + y(0) + '" y2="' + y(0) + '"/>' + lineC(rc.avg, xc, y, 'rc-l');
    var la = lastv(rc.avg); svg += lastpt(rc.avg, xc, y, la == null ? PC.base : rf(la), la == null ? 'ok' : PAL.statusOf('recDelta', la));
    var lb = lastTripBack(); if (!tripNow() && lb && lb.ago >= 1 && lb.ago <= 7 && rc.avg[lb.ago - 1] != null) { var kk = lb.ago - 1, vv = rc.avg[kk]; svg += '<circle class="ping" style="stroke:' + rf(vv) + '" cx="' + xc(kk).toFixed(1) + '" cy="' + y(vv).toFixed(1) + '" r="3.5"/>' + PAL.glyph(PAL.statusOf('recDelta', vv), xc(kk).toFixed(1), y(vv).toFixed(1), 4.4, rf(vv)) + '<text class="tag" x="' + (xc(kk) + 7).toFixed(1) + '" y="' + (y(vv) + 14).toFixed(1) + '">you are here</text>'; }
    if (rc.rec != null) svg += '<line class="goal" x1="' + xc(rc.rec).toFixed(1) + '" x2="' + xc(rc.rec).toFixed(1) + '" y1="' + f.t + '" y2="' + f.b + '"/><text class="tag" x="' + (xc(rc.rec) + 4).toFixed(1) + '" y="' + (f.t + 8) + '">baseline</text>';
    for (var k = 0; k < 7; k++) svg += '<text class="axl" x="' + xc(k).toFixed(1) + '" y="' + (h - 5) + '" text-anchor="middle">d' + k + '</text>';
    svg += '<text class="axl" x="' + (f.l + 2) + '" y="10">energy vs pre-trip baseline, days after return</text>';
    return { html: wrap(w, h, svg), foot: (tripNow() ? '<i>trip in progress</i>  ·  ' : '') + 'back to baseline in <b' + (rc.rec != null ? ' style="color:' + PAL.of('recovery', rc.rec) + '"' : '') + '>' + (rc.rec != null ? rc.rec + ' d' : '–') + '</b>  ·  ' + rc.n + (rc.n === 1 ? ' trip' : ' trips') + (rc.fb ? '  ·  <i>none in window, using last 365 d</i>' : '') + '  ·  sample' };
  }
  function cBest(c) {
    var wd = CW(), w = c.w, h = c.h, f = { l: 24, r: w - 4, t: 20, b: h - 16 }, order = [1, 2, 3, 4, 5, 6, 0], m = order.map(function (k) { return mean(wd.filter(function (d) { return d.dow === k; }).map(function (d) { return d.focus; })); });
    var bi = 0; m.forEach(function (v, i) { if (v != null && (m[bi] == null || v > m[bi])) bi = i; }); var wi = 0; m.forEach(function (v, i) { if (v != null && (m[wi] == null || v < m[wi])) wi = i; });
    var lo = Math.min.apply(null, nums(m)), hi = Math.max.apply(null, nums(m)), y = lin(Math.max(0, lo - 12), hi + 6, f.b, f.t), band = (f.r - f.l) / 7, xc = function (i) { return f.l + (i + .5) * band; };
    var svg = ygrid(f, y, [Math.max(0, lo - 12), hi + 6], function (v) { return Math.round(v); }, 2) + bars(m, f, y, xc, band, function (v, i) { return i === bi ? 'best' : ''; }, f.b, function (v, i, cx, top) { return '<text class="lbl" x="' + cx.toFixed(1) + '" y="' + (top - 4).toFixed(1) + '"' + (i === bi ? ' style="fill:' + PAL.of('energy', v) + '!important;font-weight:700"' : '') + '>' + Math.round(v) + '</text>'; }, function (v) { return PAL.of('energy', v); }, function (v) { return PAL.statusOf('energy', v); });
    order.forEach(function (k, i) { svg += '<text class="axl" x="' + xc(i).toFixed(1) + '" y="' + (h - 4) + '" text-anchor="middle">' + DOW[k] + '</text>'; });
    svg += '<text class="axl" x="' + (f.l + 2) + '" y="10">average focus by weekday, color = status</text>';
    return { html: wrap(w, h, svg), foot: 'best <b>' + DOW[order[bi]] + '</b> ' + num('bf-b', m[bi], 'int', '', PAL.of('energy', m[bi])) + '  ·  lowest <i class="' + stCls(PAL.statusOf('energy', m[wi])) + '">' + DOW[order[wi]] + ' ' + Math.round(m[wi]) + '</i>' };
  }

  var CARDS = [
    { id: 'travel', t: 'TRAVEL', s: '', deps: ['away', 'tz'], fn: cTravel },
    { id: 'comms', t: 'COMMS', s: '', deps: ['calls', 'emails', 'meetings'], fn: cComms },
    { id: 'meetsleep', need: function () { return hasHealth() ? null : { msg: 'No health data yet.  Sleep, HRV, resting heart rate and steps appear after you import a Health Auto Export file.', act: 1 }; }, t: 'MEETINGS × SLEEP', s: '', deps: ['meetHrs', 'sleep'], fn: cMeetSleep },
    { id: 'insights', t: 'TOP INSIGHTS', s: '', deps: ['any'], fn: cInsights },
    { id: 'sleep', need: function () { return hasHealth() ? null : { msg: 'No health data yet.  Sleep, HRV, resting heart rate and steps appear after you import a Health Auto Export file.', act: 1 }; }, t: 'SLEEP', s: '', deps: ['sleep'], fn: cSleep },
    { id: 'energy', need: function () { return flags.energy && flags.focus ? null : { msg: 'No source for energy and focus yet.  This card stays muted until one is connected.' }; }, t: 'ENERGY + FOCUS', s: '', deps: ['energy', 'focus'], fn: cEnergy },
    { id: 'hrv', need: function () { return hasHealth() ? null : { msg: 'No health data yet.  Sleep, HRV, resting heart rate and steps appear after you import a Health Auto Export file.', act: 1 }; }, t: 'HRV + RESTING HR', s: '', deps: ['sleep'], fn: cHrv },
    { id: 'scatter', need: function () { return hasHealth() && flags.focus ? null : { msg: hasHealth() ? 'No focus data yet.  Focus minutes from time-log work entries are planned.' : 'No health data yet.  Import a Health Auto Export file; focus data is also still missing.', act: hasHealth() ? 0 : 1 }; }, t: 'SLEEP → FOCUS', s: '', deps: ['sleep', 'focus'], fn: cScatter },
    { id: 'tvse', need: function () { return flags.energy ? null : { msg: 'No source for energy yet.  This card stays muted until one is connected.' }; }, t: 'TRAVEL → ENERGY', s: '', deps: ['away', 'energy'], fn: cTravelEnergy },
    { id: 'recov', need: function () { return flags.energy ? null : { msg: 'No source for energy yet.  This card stays muted until one is connected.' }; }, t: 'POST-TRIP RECOVERY', s: '', deps: ['away', 'energy'], fn: cRecovery },
    { id: 'best', need: function () { return flags.focus ? null : { msg: 'No focus data yet.  Focus minutes from time-log work entries are planned.' }; }, t: 'BEST FOCUS DAYS', s: '', deps: ['focus'], fn: cBest }
  ];

  /* ---------- DOM ---------- */
  var wall = document.createElement('div'); wall.className = 'wall'; host.appendChild(wall); var root = wall;
  var hdr = document.createElement('header'); hdr.className = 'iw-top';
  hdr.innerHTML = '<div class="iw-brand"><div class="lockup"><img class="portrait" src="assets/portrait-circle-navyteal-dark.svg" alt="Illustrated portrait" width="61" height="61"><img class="logo" src="assets/the-bmg-wordmark-blocks-wwbd.svg" alt="THE BMG wordmark" width="157" height="38"></div><div class="btxt"><h1 class="glowtext">Insights Wall</h1><p><span id="srcnote"></span><b id="thru"></b></p></div></div>' +
    '<div class="pctl"><div class="iw-seg" id="periods" role="group" aria-label="Period"><button data-r="day" aria-pressed="false">Day</button><button data-r="week" aria-pressed="false">Week</button><button data-r="month" aria-pressed="false">Month</button><button data-r="year" aria-pressed="false">Year</button></div>' +
    '<div class="cycle" id="cycle" aria-live="off"><div class="iw-bar"><i></i></div><span></span></div></div>' +
    '<div class="chips"><div class="iw-chip"><small>Avg sleep</small><b id="ch-sleep"></b><em id="ch-sleep-d"></em></div><div class="iw-chip"><small>Avg focus</small><b id="ch-focus"></b><em id="ch-focus-d"></em></div>' +
    '<div class="iw-chip"><small>Days away</small><b id="ch-away"></b><em id="ch-away-d"></em></div><div class="iw-chip"><small>Avg steps</small><b id="ch-steps"></b><em id="ch-steps-d"></em></div></div>' +
    '<div class="ctl"><div class="iw-row"><div class="iw-seg mode" id="modeseg" role="group" aria-label="Motion mode"><button data-m="dynamic" aria-pressed="false">Dynamic</button><button data-m="static" aria-pressed="false">Calm</button></div></div>' +
    '<div class="iw-row"><button class="iw-btn" id="imp" title="Pick a Health Auto Export JSON file.  It is stored encrypted and never leaves your devices.">Import health…</button></div></div>';
  root.appendChild(hdr);
  var grid = document.createElement('main'); grid.className = 'grid'; root.appendChild(grid);
  var hero = document.createElement('section'); hero.className = 'iw-card iw-hero'; hero.id = 'c-sphere';
  var G = function (shape) { return '<svg width="12" height="12" viewBox="-6 -6 12 12">' + shape + '</svg>'; };
  var FC = {
    account: ['Accounts', '#4de8ff', G('<circle r="4.5" fill="currentColor"/>')], contact: ['Contacts', '#cfeaff', G('<circle r="4.2" fill="none" stroke="currentColor" stroke-width="1.5"/><circle r="1.6" fill="currentColor"/>')],
    project: ['Projects', '#4b8cff', G('<rect x="-4" y="-4" width="8" height="8" fill="currentColor"/>')], trip: ['Trips', '#6fb4ff', G('<path d="M0-5.5L5 0 0 5.5-5 0Z" fill="currentColor"/>')], health: ['Health', '#8fd0ff', G('<path d="M0-5L5 4H-5Z" fill="currentColor"/>')] };
  var EC = { visit: ['Trip ↔ account', '#6fb4ff', ''], contact: ['Contact ↔ account', '#cfeaff', ''], project: ['Project ↔ account', '#4b8cff', ''], link: ['Health ↔ health', '#8fd0ff', ''], dip: ['Dips on trips', PC.warn, '3 2'] };
  var SG = ['attn', 'red', 'ideal', 'slip'];   /* status filter groups */
  function fchip(g, k, lab, col, glyph) { return '<button class="iw-fchip" data-g="' + g + '" data-k="' + k + '" aria-pressed="true" style="--fc:' + col + '">' + glyph + '<span>' + lab + '</span><em></em></button>'; }
  var fo = Object.keys(FC).map(function (k) { return fchip('n', k, FC[k][0], FC[k][1], FC[k][2]); }).join('');
  var fe = Object.keys(EC).map(function (k) { return fchip('e', k, EC[k][0], EC[k][1], G('<path d="M-5 3Q0-6 5 3" fill="none" stroke="currentColor" stroke-width="1.7"' + (EC[k][2] ? ' stroke-dasharray="' + EC[k][2] + '"' : '') + '/>')); }).join('');
  hero.innerHTML = '<div class="chead"><b>SECOND BRAIN</b><span class="sub">entities and links</span><em></em></div>' +
    '<div class="cbody"><div class="s3host" id="s3host"></div>' +
    '<div class="fpanel fl" id="fobj" role="group" aria-label="Filter objects"><h6>OBJECTS</h6>' + fo + '<h6>STATUS</h6>' + fchip('ideal', 'ideal', 'Ideal', PC.ideal, G('<path d="M0-6L1.7-1.8 6.2-1.6 2.7 1.3 3.8 5.8 0 3.3-3.8 5.8-2.7 1.3-6.2-1.6-1.7-1.8Z" fill="currentColor"/>')).replace('aria-pressed="true"', 'aria-pressed="false"') + fchip('attn', 'attn', 'Needs attention', PC.warn, G('<path d="M0-5.2L5.2 4.2H-5.2Z" fill="currentColor"/>')).replace('aria-pressed="true"', 'aria-pressed="false"') + fchip('slip', 'slip', '+ Slipping', PC.slip, G('<rect x="-4.6" y="-4.6" width="9.2" height="9.2" fill="currentColor"/>')).replace('aria-pressed="true"', 'aria-pressed="false"') + fchip('red', 'red', 'Red only', PC.bad, G('<path d="M0-5.6L5.6 0 0 5.6-5.6 0Z" fill="currentColor"/>')).replace('aria-pressed="true"', 'aria-pressed="false"') + '</div>' +
    '<div class="fpanel fr" id="fedge" role="group" aria-label="Filter connections"><h6>CONNECTIONS</h6>' + fe + '<h6>SPIN</h6><button class="iw-fchip iw-act" id="spinbtn" aria-pressed="true"><span>Pause spin</span></button><button class="iw-fchip iw-act" id="freset"><span>Reset filters</span></button></div>' +
    '<div class="s3hint" id="s3hint"></div><div class="s3count" id="s3count"></div></div>' +
    '<div class="cfoot">size = <b>activity</b>  ·  glow = <b>recency</b>  ·  color = <b>status</b>  ·  ★ sparkle  ·  ■ dotted  ·  ▲ dashed  ·  ◆ double</div>';
  grid.appendChild(hero); var heroBadge = hero.querySelector('em');
  CARDS.forEach(function (c) {
    var el = document.createElement('section'); el.className = 'iw-card'; el.id = 'c-' + c.id;
    el.innerHTML = '<div class="chead"><b>' + c.t + '</b><span class="sub">' + c.s + '</span><em></em></div><div class="cbody"></div><div class="cfoot">&nbsp;</div>';
    grid.appendChild(el); c.el = el; c.body = el.querySelector('.cbody'); c.foot = el.querySelector('.cfoot'); c.badge = el.querySelector('em');
  });
  var skey = '<span class="skey"><span style="color:' + PC.ideal + '">★ ideal</span><span style="color:' + PC.good + '">● on track</span><span style="color:' + PC.slip + '">■ slipping</span><span style="color:' + PC.warn + '">▲ less than favorable</span><span style="color:' + PC.bad + '">◆ serious jeopardy</span><span style="color:' + PC.base + '">○ ungraded</span></span>';
  var bar = document.createElement('footer'); bar.className = 'logbar';
  bar.innerHTML = '<span class="tag2 glowtext">INSIGHTS</span><span id="log" aria-live="polite"></span>' + skey + '<span class="priv">health data stays encrypted on your devices  ·  never in git</span>';
  root.appendChild(bar);
  function $(s) { return root.querySelector(s); }
  function $$(s) { return root.querySelectorAll(s); }

  /* ---------- tween + count-up ---------- */
  var tweens = [], raf = 0, shown = {};
  function ease(t) { return 1 - Math.pow(1 - t, 3); }
  function tween(dur, fn) { if (!motion()) { fn(1); return; } tweens.push({ t0: performance.now(), dur: dur, fn: fn }); if (!raf) raf = requestAnimationFrame(loop); }
  function loop(t) { tweens = tweens.filter(function (w) { var p = Math.min(1, (t - w.t0) / w.dur); w.fn(ease(p)); return p < 1; }); raf = tweens.length ? requestAnimationFrame(loop) : 0; }
  function counts(scope, animate) {
    scope.querySelectorAll('[data-k]').forEach(function (el) {
      var k = el.dataset.k, to = parseFloat(el.dataset.v), fmt = F[el.dataset.f], from = shown[k];
      if (animate && motion() && from != null && from !== to) tween(750, function (p) { el.textContent = fmt(from + (to - from) * p); });
      shown[k] = to;
    });
  }

  /* ---------- render ---------- */
  var timers = {}, sphereOn = false;
  function render(c, mode) {
    var cs = getComputedStyle(c.body), w = Math.floor(c.body.clientWidth - 24), h = Math.floor(c.body.clientHeight - 8);
    var mu = c.need ? c.need() : null;
    var out = mu ? { html: '<div class="mute"><p>' + mu.msg + '</p>' + (mu.act ? '<button class="iw-btn" data-import="1">Import a Health Auto Export file</button>' : '') + '</div>', foot: 'muted  ·  no data to draw' } : c.fn({ w: w, h: h }, mode);
    c.body.className = 'cbody' + (mu ? ' muted' : ''); c.body.innerHTML = out.html; c.foot.innerHTML = out.foot; c.foot.title = c.foot.textContent; c.badge.textContent = R().name;
    if (mode !== 'quiet' && motion()) { c.body.classList.add(mode === 'range' ? 'anim' : 'upd'); clearTimeout(timers[c.id]); timers[c.id] = setTimeout(function () { c.body.classList.remove('anim', 'upd'); }, 2600); }
    counts(c.el, mode !== 'quiet');
    return out;
  }
  var hitT = {};
  function hit(c) { c.el.classList.remove('hit'); void c.el.offsetWidth; c.el.classList.add('hit'); clearTimeout(hitT[c.id]); hitT[c.id] = setTimeout(function () { c.el.classList.remove('hit'); }, 2600); }
  function chips(animate) {
    var wd = W(), pw = PW(), day = range === 'day', rate = function (a) { return a == null ? null : a * 30 / (day ? 1 : wd.length); };
    var defs = [
      { k: 'sleep', lab: day ? 'Sleep (night)' : 'Avg sleep', get: function (d) { return d.sleepH; }, f: 'd1', df: 'd1', agg: 0, fav: 1, colr: function (v) { return PAL.of('sleep', v); } },
      { k: 'focus', lab: day ? 'Focus today' : 'Avg focus', get: function (d) { return d.focus; }, f: 'int', df: 'int', agg: 0, fav: 1, colr: function (v) { return PAL.of('energy', v); } },
      day ? { k: 'away', lab: 'Km today', get: function (d) { return d.km; }, f: 'int', df: 'int', agg: 0, fav: 0, colr: function () { return PC.base; } } : { k: 'away', lab: 'Days away', get: function (d) { return d.away; }, f: 'int', df: 'int', agg: 1, fav: -1, colr: function (v) { return PAL.of('away', rate(v)); } },
      { k: 'steps', lab: day ? 'Steps today' : 'Avg steps', get: function (d) { return d.steps; }, f: 'k', df: 'pct', agg: 0, fav: 1, colr: function (v) { return PAL.of('steps', v / PAL.STEP_GOAL); } }];
    defs.forEach(function (d, idx) {
      var cur = d.agg ? sum(wd.map(d.get)) : mean(wd.map(d.get)), pv = d.agg ? scaleTo(sum(pw.map(d.get)), pw, wd) : mean(pw.map(d.get)), el = $('#ch-' + d.k), key = 'chip-' + d.k, from = shown[key], fmt = F[d.f];
      $$('.iw-chip small')[idx].textContent = d.lab;
      if (cur == null) el.textContent = '–'; else if (animate && motion() && from != null && from !== cur) tween(750, function (p) { el.textContent = fmt(from + (cur - from) * p); }); else el.textContent = fmt(cur);
      el.style.color = cur == null ? '' : d.colr(cur); shown[key] = cur;
      $('#ch-' + d.k + '-d').outerHTML = delta(cur, pv, d.df, d.fav, 'ch-' + d.k + '-d') || '<em id="ch-' + d.k + '-d"></em>';
    });
    $('#srcnote').textContent = src.note ? src.note + '  ·  ' : ''; var last = days[days.length - 1]; $('#thru').textContent = wd.length > 1 ? spanOf(wd) + '  ·  ' + wd.length + ' d' : 'through ' + dlabel(last);
  }
  function renderAll(mode) { chips(mode !== 'quiet'); if (Sphere && sphereOn) { Sphere.refresh(mode !== 'quiet'); heroBadge.textContent = R().name; } CARDS.forEach(function (c) { render(c, mode); }); $$('#periods button').forEach(function (b) { b.setAttribute('aria-pressed', b.dataset.r === range ? 'true' : 'false'); }); syncSphereUI(); }
  function setRange(r) { if (r === range) return; range = r; renderAll('range'); say({ text: 'window set to ' + RANGES[r].name, acc: spanOf(W()) }); }

  /* ---------- log (typewriter only for real events) ---------- */
  var typing = 0;
  function say(m) {
    var el = $('#log'); var full = '<span class="ok">✓</span> ' + m.text + (m.acc ? '  ·  <span class="acc">' + m.acc + '</span>' : '');
    clearInterval(typing);
    if (!motion()) { el.innerHTML = full; return; }
    var i = 0, plain = m.text; typing = setInterval(function () { i += 2; if (i >= plain.length) { clearInterval(typing); el.innerHTML = full; } else el.innerHTML = '<span class="ok">✓</span> ' + plain.slice(0, i) + '<span class="caret"></span>'; }, 16);
  }

  var cycleT = 0, cycleSecs = parseFloat(params.get('cycle')) || 8, lastTick = performance.now();
  function still() { return calm || reduced; }
  function cycleUI() {
    var el = $('#cycle'), dyn = !still(), paused = dyn && cyclePaused();
    el.classList.toggle('on', dyn); el.classList.toggle('paused', paused);
    el.querySelector('i').style.width = dyn ? Math.min(100, cycleT / cycleSecs * 100).toFixed(1) + '%' : '0%';
    var nxt = ORDER[(ORDER.indexOf(range) + 1) % 4];
    el.querySelector('span').textContent = dyn ? (paused ? 'cycle paused  ·  ' : 'next: ') + (paused ? 'hovering or dragging' : nxt) : 'Static  ·  you choose the period';
  }
  var overWall = false;
  grid.addEventListener('pointermove', function (e) { overWall = !e.target.closest('.fpanel'); });
  grid.addEventListener('pointerleave', function () { overWall = false; });
  grid.addEventListener('pointerdown', function (e) { overWall = !e.target.closest('.fpanel'); });
  /* pause only while the pointer is over the sphere or a card (not the filter panels) or while dragging */
  function cyclePaused() { return overWall || (Sphere && sphereOn && Sphere.dragging()); }
  function applyMode() {
    var st = still(); wall.classList.toggle('calm', calm); wall.classList.toggle('still', reduced); wall.classList.toggle('dynamic', !st);
    $$('#modeseg button').forEach(function (b) { b.setAttribute('aria-pressed', (b.dataset.m === 'static') === st ? 'true' : 'false'); });
    var dyn = $('#modeseg button[data-m=dynamic]'); dyn.disabled = reduced; dyn.title = reduced ? 'Calm is forced by your reduced-motion setting' : 'Auto-cycle Day, Week, Month, Year and spin the sphere'; $('#modeseg button[data-m=static]').title = 'Hold still and choose the period yourself';
    
    cycleUI(); syncSphereUI();
    if (Sphere && sphereOn) { Sphere.redraw(); }
  }
  function syncSphereUI() {
    if (!(Sphere && sphereOn)) return;
    var f = Sphere.filters(), cn = Sphere.counts(), st = still();
    $$('.iw-fchip[data-g]').forEach(function (b) {
      var g = b.dataset.g, k = b.dataset.k, on = SG.indexOf(g) >= 0 ? f[g] : f[g][k]; b.setAttribute('aria-pressed', on ? 'true' : 'false');
      var n = g === 'n' ? cn.byType[k] : g === 'e' ? cn.byKind[k] : g === 'attn' ? (cn.byStatus.warn || 0) + (cn.byStatus.bad || 0) : g === 'red' ? (cn.byStatus.bad || 0) : g === 'ideal' ? (cn.byStatus.ideal || 0) : g === 'slip' ? (cn.byStatus.slip || 0) : null; b.querySelector('em').textContent = n != null ? n : ''; if (g === 'n' || g === 'e') { b.disabled = !n; b.title = n ? '' : (k === 'health' || k === 'link' || k === 'dip' ? 'Needs health data: import a Health Auto Export file' : 'Nothing of this kind yet'); b.style.opacity = n ? '' : '.45'; }
    });
    var sb = $('#spinbtn'), on = Sphere.spin() && !st; sb.setAttribute('aria-pressed', on ? 'true' : 'false'); sb.disabled = st; sb.style.opacity = st ? .5 : 1;
    sb.querySelector('span').textContent = st ? 'Spin held (Static)' : on ? 'Pause spin' : 'Resume spin';
    $('#s3count').textContent = cn.shownNodes + '/' + cn.nodes + ' nodes  ·  ' + cn.shownEdges + '/' + cn.edges + ' links';
    $('#s3hint').textContent = st ? 'static  ·  drag to rotate  ·  click a node' : 'drag to spin  ·  click a node';
  }
  /* ---------- events and lifecycle ---------- */
  var timers2 = [];
  $('#modeseg').addEventListener('click', function (e) { var b = e.target.closest('button'); if (!b || b.disabled) return; calm = b.dataset.m === 'static'; try { localStorage.setItem(KEY, calm ? '1' : '0'); } catch (x) {} cycleT = 0; applyMode(); });
  $('#periods').addEventListener('click', function (e) { var b = e.target.closest('button'); if (!b) return; cycleT = 0; setRange(b.dataset.r); cycleUI(); });
  $('#imp').addEventListener('click', function () { if (opts.importHealth) opts.importHealth(); });
  grid.addEventListener('click', function (e) { var b = e.target.closest('[data-import]'); if (b && opts.importHealth) opts.importHealth(); });
  hero.addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (!b || !Sphere) return;
    if (b.id === 'spinbtn') { if (!b.disabled) Sphere.setSpin(!Sphere.spin()); }
    else if (b.id === 'freset') Sphere.resetFilters();
    else if (b.dataset.g && !b.disabled) { var f = Sphere.filters(), on = SG.indexOf(b.dataset.g) >= 0 ? f[b.dataset.g] : f[b.dataset.g][b.dataset.k]; Sphere.setFilter(b.dataset.g, b.dataset.k, !on); }
    syncSphereUI();
  });
  var onMq = function (e) { reduced = e.matches; applyMode(); }; mq.addEventListener && mq.addEventListener('change', onMq);
  function isShown() { return wall.isConnected && wall.offsetWidth > 0; }
  var rz, onResize = function () { clearTimeout(rz); rz = setTimeout(function () { if (isShown() && model) renderAll('quiet'); }, 150); }; window.addEventListener('resize', onResize);
  var tickT = setInterval(function () {
    var now = performance.now(), dt = Math.min(.5, (now - lastTick) / 1000); lastTick = now;
    if (!model || !isShown()) return;
    if (!still() && !document.hidden && params.get('cycle') !== '0') { if (!cyclePaused()) { cycleT += dt; if (cycleT >= cycleSecs) { cycleT = 0; setRange(ORDER[(ORDER.indexOf(range) + 1) % 4]); } } }
    cycleUI();
  }, 100);

  var sphereReady = false, lastSig = '';
  function sig(m) { var l = m.days[m.days.length - 1]; return m.days.length + '|' + m.today + '|' + m.days.reduce(function (s, d) { return s + (d.meetings * 3 + d.calls * 5 + d.emails * 7 + d.away * 11 + (d.sleepH || 0) * 13 + (d.hrv || 0) + (d.steps || 0) / 100); }, 0).toFixed(2) + '|' + m.trips.length + '|' + l.date; }
  function gsig(gr) { return [gr.accounts, gr.contacts, gr.projects].map(function (a) { return a.map(function (x) { return x.id + ':' + x.name + ':' + (x.events ? x.events.length : 0) + ':' + (x.waiting ? 1 : 0) + ':' + (x.dueIn != null ? x.dueIn : ''); }).join(','); }).join('|') + '|' + Object.keys(gr.tripVisits).join(',') + '|' + (flags.health ? 'h' : ''); }
  /* hand over a model (days, trips, graph, flags) and a short source note; redraws only when something changed */
  function update(m, note) {
    var changed = !model || sig(m) !== lastSig; lastSig = sig(m); var first = !model; src.note = note || '';
    setModel(m);
    if (!sphereReady && Sphere) { Sphere.init($('#s3host'), { motion: motion, days: function () { return days; }, trips: function () { return trips; }, n: function () { return range === 'day' ? 7 : R().n; }, rangeName: function () { return R().name; }, hasHealth: hasHealth }); sphereReady = true; sphereOn = true; }
    if (sphereOn) Sphere.setGraph(m.graph, gsig(m.graph));
    heroBadge.textContent = R().name; applyMode();
    renderAll(first ? 'quiet' : changed ? 'upd' : 'quiet');
    if (first) say({ text: 'ready', acc: days.length + ' days' + (src.note ? '  ·  ' + esc(src.note) : '') });
  }
  function onShow() { if (!model) return; if (Sphere && sphereOn) { Sphere.resize(); Sphere.redraw(); } renderAll('quiet'); }
  function destroy() {
    clearInterval(tickT); clearInterval(typing); clearTimeout(rz); window.removeEventListener('resize', onResize); mq.removeEventListener && mq.removeEventListener('change', onMq);
    if (Sphere && sphereReady) Sphere.destroy(); sphereReady = false; sphereOn = false; tweens = []; if (raf) cancelAnimationFrame(raf); raf = 0; wall.remove(); model = null;
  }
  applyMode();
  return { update: update, onShow: onShow, destroy: destroy, setRange: setRange, el: wall, state: function () { return { range: range, calm: calm, reduced: reduced, still: still(), days: days.length, flags: flags }; }, setCalm: function (v) { calm = !!v; applyMode(); } };
  }
  window.DASH = window.DASH || {}; window.DASH.insights = { mount: mount };
})();
