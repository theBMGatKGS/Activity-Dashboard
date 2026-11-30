/* Second brain sphere (00.14.000).  Hand-rolled canvas 2D projection of a Fibonacci sphere (no WebGL, no library, works from file://).
   Reads the wall's day records and trips through accessors and takes its graph from setGraph() (built by insights-data.js after unlock).
   Keeps nothing but the filter and spin flags in localStorage; those flags are not data.  destroy() stops every timer and listener. */
(function (g) {
  'use strict';
  var G = { accounts: [], contacts: [], projects: [], tripVisits: {} };
  var PAL = g.DASH.ipal, SPEC = PAL.SPEC, esc = g.DASH.iutil.escapeHtml;   // every label that reaches innerHTML goes through esc()
  /* node color = status color from the five-step palette (palette.js).  Nodes with nothing to grade (contacts with no open ask) are NEUTRAL and keep their type tint (cyan, ice, or blue). */
  var TBASE = { account: '#4de8ff', contact: '#cfeaff', project: '#4b8cff', trip: '#6fb4ff', health: '#8fd0ff' };
  var ECOL = { visit: '#6fb4ff', contact: '#cfeaff', project: '#4b8cff', dip: PAL.C.warn, link: '#8fd0ff' };
  function ncol(n) { return n.neutral ? TBASE[n.type] : PAL.color(n.sc); }
  function tcol(n) { return n.neutral ? TBASE[n.type] : PAL.color(n.tsc); }
  function stOf(sc) { return PAL.status(sc); }
  var GL = { ideal: '★', good: '●', ok: '○', slip: '■', warn: '▲', bad: '◆' };
  var TNAME = { account: 'Account', trip: 'Trip', project: 'Project / open loop', contact: 'Contact', health: 'Health signal' };
  var host, cv, ctx, tip, W = 0, H = 0, dpr = 1, api, nodes = [], edges = [], byId = {}, slots = [], spare = [];
  var yaw = 0.6, pitch = 0.32, yawV = 0, pitchV = 0, drag = null, hoverId = null, selId = null, proj = {}, pulses = [], raf = 0, last = 0, moved = 0, lastMoveT = 0;
  var FKEY = 'dash-insights-filters-v1', SKEY = 'dash-insights-spin-v1', spinOn = true;
  var filt = { n: { account: true, contact: true, project: true, trip: true, health: true }, e: { visit: true, contact: true, project: true, link: true, dip: true }, attn: false, red: false, ideal: false, slip: false };
  try { var sf = JSON.parse(localStorage.getItem(FKEY) || 'null'); if (sf && sf.n && sf.e) { Object.keys(filt.n).forEach(function (k) { if (typeof sf.n[k] === 'boolean') filt.n[k] = sf.n[k]; }); Object.keys(filt.e).forEach(function (k) { if (typeof sf.e[k] === 'boolean') filt.e[k] = sf.e[k]; }); filt.attn = !!sf.attn; filt.red = !!sf.red; filt.ideal = !!sf.ideal; filt.slip = !!sf.slip; } if (localStorage.getItem(SKEY) === '0') spinOn = false; } catch (e) {}
  function saveF() { try { localStorage.setItem(FKEY, JSON.stringify(filt)); localStorage.setItem(SKEY, spinOn ? '1' : '0'); } catch (e) {} }
  function mot() { return api.motion(); }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function mean(a) { a = a.filter(function (v) { return typeof v === 'number' && isFinite(v); }); return a.length ? a.reduce(function (s, v) { return s + v; }, 0) / a.length : null; }
  function dsec(s) { return Date.parse(s + 'T00:00:00Z'); }
  function endDate() { var d = api.days(); return d[d.length - 1].date; }
  function ago(date) { return date ? Math.round((dsec(endDate()) - dsec(date)) / 864e5) : 999; }
  function winStart() { var d = api.days(), n = api.n(); return d[Math.max(0, d.length - n)].date; }
  function countIn(ev) { var s = winStart(), e = endDate(); return ev.filter(function (x) { return x >= s && x <= e; }).length; }
  function lastOf(ev) { return ev.length ? ev[ev.length - 1] : null; }

  /* ---------- layout: Fibonacci sphere, one latitude band per entity type ---------- */
  var BANDS = [['account', 8], ['contact', 12], ['project', 8], ['trip', 32], ['health', 6]];
  function fib(n) { var pts = [], ga = Math.PI * (3 - Math.sqrt(5)); for (var i = 0; i < n; i++) { var y = 1 - 2 * (i + .5) / n, r = Math.sqrt(1 - y * y), ph = i * ga; pts.push([Math.cos(ph) * r, y, Math.sin(ph) * r]); } return pts; }
  function mk(id, type, label, slot, extra) { var n = Object.assign({ id: id, type: type, label: label, slot: slot, pos: slots[slot], size: 0, tsize: 3.2, br: .5, tbr: .5, attn: false, sc: 0, tsc: 0, st: 'ok', neutral: false, hitCol: null, act: 0, tip: [], links: [], hitUntil: 0, vis: 0, tvis: 1 }, extra || {}); nodes.push(n); byId[id] = n; return n; }
  function link(a, b, kind) { if (!byId[a] || !byId[b]) return null; var e = { a: a, b: b, kind: kind, hitUntil: 0, vis: 0, tvis: 1 }; e.pts = arc(byId[a].pos, byId[b].pos); edges.push(e); byId[a].links.push(b); byId[b].links.push(a); return e; }
  function arc(a, b) {
    var d = clamp(a[0] * b[0] + a[1] * b[1] + a[2] * b[2], -1, 1), om = Math.acos(d), so = Math.sin(om) || 1e-6, pts = [];
    for (var i = 0; i <= 14; i++) { var t = i / 14, s1 = Math.sin((1 - t) * om) / so, s2 = Math.sin(t * om) / so, p = [s1 * a[0] + s2 * b[0], s1 * a[1] + s2 * b[1], s1 * a[2] + s2 * b[2]], l = Math.hypot(p[0], p[1], p[2]) || 1, lift = 1 + 0.15 * Math.sin(Math.PI * t); pts.push([p[0] / l * lift, p[1] / l * lift, p[2] / l * lift]); }
    return pts;
  }
  var HEALTH = [
    { id: 'h-sleep', label: 'Sleep', fn: function (d) { return d.sleepH; }, fmt: function (v) { return v.toFixed(1) + ' h'; }, worse: -0.3 },
    { id: 'h-hrv', label: 'HRV', fn: function (d) { return d.hrv; }, fmt: function (v) { return Math.round(v) + ' ms'; }, worse: -2 },
    { id: 'h-rhr', label: 'Resting HR', fn: function (d) { return d.rhr; }, fmt: function (v) { return Math.round(v) + ' bpm'; }, worse: 1.5, up: true },
    { id: 'h-steps', label: 'Steps', fn: function (d) { return d.steps; }, fmt: function (v) { return (v / 1000).toFixed(1) + 'k'; }, worse: -700 },
    { id: 'h-energy', label: 'Energy', fn: function (d) { return d.energy; }, fmt: function (v) { return Math.round(v); }, worse: -3 },
    { id: 'h-focus', label: 'Focus', fn: function (d) { return d.focus; }, fmt: function (v) { return Math.round(v); }, worse: -3 }
  ];
  function healthScore(id, v, d, wd) {
    if (v == null) return 0; function b90(f) { return mean(d.slice(-90).map(f)); }
    if (id === 'h-sleep') { var ss = SPEC.sleep.score(v), q = wd ? mean(wd.map(function (x) { return x.sleepQ; })) : null; return ss > 1.4 && q != null && q < 80 ? 1.4 : ss; }   /* ideal sleep needs both hours and quality */
    if (id === 'h-hrv') return SPEC.hrv.score(v / b90(function (x) { return x.hrv; }) - 1);
    if (id === 'h-rhr') return SPEC.rhr.score(v / b90(function (x) { return x.rhr; }) - 1);
    if (id === 'h-steps') return SPEC.steps.score(v / PAL.STEP_GOAL);
    return SPEC.energy.score(v);
  }
  function build() {
    var total = BANDS.reduce(function (s, b) { return s + b[1]; }, 0); slots = fib(total);
    var idx = {}, c = 0; BANDS.forEach(function (b) { idx[b[0]] = c; c += b[1]; });
    G.accounts.forEach(function (a, i) { mk(a.id, 'account', a.name, idx.account + i, { src: a }); });
    G.contacts.forEach(function (a, i) { mk(a.id, 'contact', a.name, idx.contact + i, { src: a }); });
    G.projects.forEach(function (a, i) { mk(a.id, 'project', a.name, idx.project + i, { src: a }); });
    HEALTH.forEach(function (h, i) { if (api.days().some(function (d) { return h.fn(d) != null; })) mk(h.id, 'health', h.label, idx.health + i, { hs: h }); });
    spare = []; for (var k = 0; k < BANDS[3][1]; k++) spare.push(idx.trip + k);
    api.trips().forEach(function (t) { addTrip(t, G.tripVisits[t.name]); });
    G.contacts.forEach(function (c) { link(c.id, c.account, 'contact'); });
    G.projects.forEach(function (p) { p.accounts.forEach(function (a) { link(p.id, a, 'project'); }); });
    link('h-focus', 'h-sleep', 'link'); link('h-hrv', 'h-rhr', 'link'); link('h-energy', 'h-focus', 'link'); link('h-sleep', 'h-hrv', 'link'); link('h-steps', 'h-energy', 'link');
    nodes.forEach(function (n) { n.size = 0; }); refresh(false); nodes.forEach(function (n) { n.vis = n.tvis; }); edges.forEach(function (e) { e.vis = e.tvis; });
  }
  function tripNodeId(t) { return 't-' + t.name.replace(/\s+/g, '-'); }
  function addTrip(t, visits) {
    if (byId[tripNodeId(t)] || !spare.length) return null;
    var n = mk(tripNodeId(t), 'trip', t.name, spare.shift(), { src: t }); (visits || []).forEach(function (a) { link(n.id, a, 'visit'); });
    relinkDips(); return n;
  }
  /* sleep dips to travel weeks: derived from the day records.  Existing dip edges are kept so nothing flickers. */
  function tripStats(t) {
    var d = api.days(), s = -1, e = -1; d.forEach(function (x, i) { if (x.date === t.start) s = i; if (x.date === t.end) e = i; }); if (s < 0 || e < 0) return null;
    var base = d.slice(Math.max(0, s - 7), s).filter(function (x) { return !x.away; }), win = d.slice(s, Math.min(d.length, e + 3));
    function dl(f) { var a = mean(win.map(f)), b = mean(base.map(f)); return a == null || b == null ? null : a - b; }
    return { sleep: dl(function (x) { return x.sleepH; }), energy: dl(function (x) { return x.energy; }), hrv: dl(function (x) { return x.hrv; }), steps: dl(function (x) { return x.steps; }), e: e, since: d.length - 1 - e };
  }
  function relinkDips() {
    var want = {};
    nodes.filter(function (n) { return n.type === 'trip'; }).forEach(function (n) { var st = tripStats(n.src); if (!st) return; n.stats = st;
      if (st.sleep != null && st.sleep <= -0.3) want['h-sleep|' + n.id] = 1; if (st.energy != null && st.energy <= -6) want['h-energy|' + n.id] = 1;
      if (st.hrv != null && st.hrv <= -3) want['h-hrv|' + n.id] = 1; if (st.steps != null && st.steps >= 1000) want['h-steps|' + n.id] = 1; });
    edges = edges.filter(function (e) { if (e.kind !== 'dip') return true; if (want[e.a + '|' + e.b]) { delete want[e.a + '|' + e.b]; return true; }
      var A = byId[e.a], B = byId[e.b]; A.links = A.links.filter(function (x) { return x !== e.b; }); B.links = B.links.filter(function (x) { return x !== e.a; }); return false; });
    Object.keys(want).forEach(function (k) { var p = k.split('|'); link(p[0], p[1], 'dip'); });
  }

  /* ---------- encoding: size = activity in window, brightness = recency, status color = needs attention ---------- */
  function refresh(animate) {
    var n = api.n(), nm = api.rangeName(), d = api.days(), wd = d.slice(Math.max(0, d.length - n)), pd = d.slice(Math.max(0, d.length - 2 * n), Math.max(0, d.length - n)); if (pd.length < n / 2) pd = [];
    relinkDips();
    nodes.forEach(function (nd) {
      var act = 0, age = 0, attn = false, tip = [];
      if (nd.type === 'account') { var a = nd.src; act = countIn(a.events); age = ago(lastOf(a.events)); var od = age - a.cadence; attn = od > 0; tip = [act + ' touches in ' + nm, 'last touch ' + age + ' d ago  ·  cadence ' + a.cadence + ' d', attn ? 'overdue by ' + od + ' d' : 'on track']; }
      else if (nd.type === 'contact') { var c = nd.src; act = countIn(c.events); age = ago(lastOf(c.events)); attn = c.waiting && age > 14; tip = [act + ' interactions in ' + nm, 'last contact ' + age + ' d ago', 'at ' + byId[c.account].label, c.waiting ? 'awaiting reply ' + age + ' d' : 'no open ask']; }
      else if (nd.type === 'project') { var p = nd.src; act = countIn(p.events); age = ago(lastOf(p.events)); attn = p.dueIn < 0; tip = [act + ' updates in ' + nm, 'last update ' + age + ' d ago', attn ? 'overdue by ' + Math.abs(p.dueIn) + ' d' : 'due in ' + p.dueIn + ' d']; }
      else if (nd.type === 'trip') { var t = nd.src; nd.stats = tripStats(t) || nd.stats; var away = wd.filter(function (x) { return x.date >= t.start && x.date <= t.end; }).length; act = away; age = ago(t.end);
        var rec = nd.stats && nd.stats.e != null ? nd.stats.since : 99, prog = t.plannedEnd && t.plannedEnd >= endDate() && t.end === endDate(); attn = prog || (rec <= 3 && nd.stats && nd.stats.energy != null && nd.stats.energy < -3);
        var km = Math.round((t.distKm || 0) * 2), kmTxt = t.distKm ? '  ·  ' + km.toLocaleString('en-US') + ' km round trip' : '';
        tip = [away ? away + ' days away in ' + nm : 'outside ' + nm, t.start.slice(5) + ' to ' + (t.plannedEnd || t.end).slice(5) + '  ·  ' + (t.tz != null ? t.tz * 2 + ' zones round trip' : 'no tz data') + kmTxt, nd.stats && nd.stats.energy != null ? 'energy ' + (nd.stats.energy > 0 ? '+' : '−') + Math.abs(nd.stats.energy).toFixed(0) + ' vs baseline' : '', prog ? 'in progress, day ' + (Math.round((dsec(endDate()) - dsec(t.start)) / 864e5) + 1) + ' of ' + (Math.round((dsec(t.plannedEnd) - dsec(t.start)) / 864e5) + 1) : attn ? 'still recovering' : 'recovered']; }
      else { var h = nd.hs, cur = mean(wd.map(h.fn)), prv = pd.length ? mean(pd.map(h.fn)) : null, dl = cur != null && prv != null ? cur - prv : 0; var scale = h.id === 'h-steps' ? 700 : h.id === 'h-sleep' ? 0.3 : h.id === 'h-rhr' ? 1.5 : 3;
        act = 1 + Math.min(10, Math.abs(dl) / scale * 2); age = 0; attn = prv != null && (h.up ? dl >= h.worse : dl <= h.worse);
        tip = [h.label + '  ' + (cur != null ? h.fmt(cur) : '–') + ' average in ' + nm, prv == null ? 'no prior window yet' : (dl >= 0 ? '▲ ' : '▼ ') + (h.id === 'h-steps' ? Math.abs(Math.round(dl)) : Math.abs(dl).toFixed(1)) + ' vs prior window', attn ? 'trending the wrong way' : 'steady or improving']; }
      var sc = 0, prg = typeof prog !== 'undefined' && prog;
      if (nd.type === 'account') sc = SPEC.touch.score((age - nd.src.cadence) / nd.src.cadence);
      else if (nd.type === 'contact') sc = nd.src.waiting ? SPEC.contactWait.score(age) : null;
      else if (nd.type === 'project') sc = SPEC.project.score(nd.src.dueIn);
      else if (nd.type === 'trip') { var te = nd.stats && nd.stats.energy; sc = te != null ? SPEC.tripCost.score(te) : 0; if (prg) sc = Math.min(sc, -1); }
      else { var hav = mean(wd.map(nd.hs.fn)); sc = hav == null ? null : healthScore(nd.hs.id, hav, d, wd); }
      nd.neutral = sc == null; if (nd.neutral) sc = 0; nd.tsc = sc; nd.st = nd.neutral ? 'ok' : stOf(sc); nd.attn = nd.st === 'warn' || nd.st === 'bad'; if (!animate || !mot() || nd.neutral) nd.sc = sc;
      tip.push(GL[nd.st] + ' ' + (nd.neutral ? 'neutral, nothing pending' : PAL.WORD[nd.st]));
      nd.act = act; nd.ago = age; nd.tip = tip.filter(Boolean); nd.tbr = .5 + .5 * Math.exp(-age / 28);
    });
    var mx = {}; nodes.forEach(function (nd) { if (nd.type !== 'health') mx[nd.type] = Math.max(mx[nd.type] || 1, nd.act); });
    nodes.forEach(function (nd) { nd.tsize = nd.type === 'health' ? clamp(4.4 + 2.4 * Math.sqrt(nd.act), 4.4, 14) : 3.4 + 11 * Math.sqrt(nd.act / mx[nd.type]); if (!animate || !mot()) { nd.size = nd.tsize; nd.br = nd.tbr; } });
    computeVis(animate); schedule();
  }
  /* ---------- filters ---------- */
  function computeVis(animate) {
    var any = filt.attn || filt.red || filt.ideal;
    /* status filters combine as a union: Ideal shows ideal nodes, Needs attention shows orange + red (+ yellow when 'Include slipping' is on), Red only narrows attention to red */
    nodes.forEach(function (n) { var ok = !any || (filt.ideal && n.st === 'ideal') || (filt.red ? n.st === 'bad' : filt.attn && (n.attn || (filt.slip && n.st === 'slip'))); n.tvis = filt.n[n.type] && ok ? 1 : 0; });
    edges.forEach(function (e) { e.tvis = filt.e[e.kind] && byId[e.a].tvis && byId[e.b].tvis ? 1 : 0; });
    if (!animate || !mot()) { nodes.forEach(function (n) { n.vis = n.tvis; }); edges.forEach(function (e) { e.vis = e.tvis; }); }
    if (selId && byId[selId].tvis === 0) { selId = null; hoverId = null; showTip(null); } if (hoverId && byId[hoverId].tvis === 0) { hoverId = null; showTip(null); }
  }
  function setFilter(group, key, val) { if (group === 'attn' || group === 'red' || group === 'ideal' || group === 'slip') filt[group] = !!val; else filt[group][key] = !!val; saveF(); computeVis(true); draw(); schedule(); }
  function resetFilters() { Object.keys(filt.n).forEach(function (k) { filt.n[k] = true; }); Object.keys(filt.e).forEach(function (k) { filt.e[k] = true; }); filt.attn = false; filt.red = false; filt.ideal = false; filt.slip = false; saveF(); computeVis(true); draw(); schedule(); }

  /* ---------- pulses ---------- */
  function pulse(ids) {
    var now = performance.now(); ids.forEach(function (id) { var n = byId[id]; if (!n) return; n.hitUntil = now + 2600; n.hitCol = tcol(n); pulses.push({ id: id, t0: now });
      edges.forEach(function (e) { if (e.a === id || e.b === id) { e.hitUntil = now + 2600; e.hitCol = n.hitCol; } }); });
    schedule(); if (!mot()) setTimeout(function () { schedule(); }, 2700);
  }
  /* ---------- projection + drawing ---------- */
  function rot(p) { var c = Math.cos(yaw), s = Math.sin(yaw), x1 = p[0] * c + p[2] * s, z1 = -p[0] * s + p[2] * c, cp = Math.cos(pitch), sp = Math.sin(pitch); return [x1, p[1] * cp - z1 * sp, p[1] * sp + z1 * cp]; }
  var FOC = 3.4;
  function sc(r, R, cx, cy) { var s = FOC / (FOC - r[2]); return [cx + r[0] * R * s, cy - r[1] * R * s, s, r[2]]; }
  function focusId() { return hoverId || selId; }
  function isNb(id, f) { return id === f || byId[f].links.indexOf(id) >= 0; }
  function Rad() { return Math.max(110, Math.min(Math.min(W, H) * 0.37, (W - 300) / 2)); }
  function dipCol(e) { var t = byId[e.a].type === 'trip' ? byId[e.a] : byId[e.b], en = t.stats && t.stats.energy; return PAL.color(Math.min(-1, en != null ? SPEC.tripCost.score(en) : -1)); }
  function hexA(h, a) { var v = parseInt(h.slice(1), 16); return 'rgba(' + (v >> 16) + ',' + (v >> 8 & 255) + ',' + (v & 255) + ',' + clamp(a, 0, 1).toFixed(3) + ')'; }
  function draw() {
    var now = performance.now(), R = Rad(), cx = W / 2, cy = H / 2 + 6, f = focusId(), fn = f ? byId[f] : null;
    ctx.clearRect(0, 0, W, H);
    var g = ctx.createRadialGradient(cx, cy, R * .2, cx, cy, R * 1.5); g.addColorStop(0, 'rgba(77,232,255,.14)'); g.addColorStop(.6, 'rgba(14,116,144,.07)'); g.addColorStop(1, 'rgba(0,0,0,0)'); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, R * 1.5, 0, 7); ctx.fill();
    var fr = new Path2D(), bk = new Path2D(), lats = [-.66, -.33, 0, .33, .66], i, j;
    function seg(a, b) { var A = sc(rot(a), R, cx, cy), B = sc(rot(b), R, cx, cy); var P = (A[3] + B[3]) / 2 >= 0 ? fr : bk; P.moveTo(A[0], A[1]); P.lineTo(B[0], B[1]); }
    lats.forEach(function (y) { var r = Math.sqrt(1 - y * y), prev = null; for (j = 0; j <= 48; j++) { var a = j / 48 * Math.PI * 2, p = [Math.cos(a) * r, y, Math.sin(a) * r]; if (prev) seg(prev, p); prev = p; } });
    for (i = 0; i < 8; i++) { var lo = i / 8 * Math.PI, prev2 = null; for (j = 0; j <= 48; j++) { var b = j / 48 * Math.PI * 2, p2 = [Math.sin(b) * Math.cos(lo), Math.cos(b), Math.sin(b) * Math.sin(lo)]; if (prev2) seg(prev2, p2); prev2 = p2; } }
    ctx.lineWidth = 1; ctx.strokeStyle = 'rgba(77,232,255,.05)'; ctx.stroke(bk); ctx.strokeStyle = 'rgba(77,232,255,.14)'; ctx.stroke(fr);
    proj = {}; nodes.forEach(function (n) { var r = rot(n.pos), s = sc(r, R, cx, cy); proj[n.id] = { x: s[0], y: s[1], s: s[2], z: s[3] }; });
    edges.forEach(function (e) {
      var A = byId[e.a], B = byId[e.b]; if (e.vis < .02 || A.size < 1 || B.size < 1) return;
      var pts = e.pts.map(function (p) { return sc(rot(p), R, cx, cy); }), dep = (pts[7][3] + 1) / 2, lit = f && (e.a === f || e.b === f), dim = f && !lit, hit = e.hitUntil > now;
      var col = e.kind === 'dip' ? dipCol(e) : ECOL[e.kind], al = (e.kind === 'dip' ? .34 : .2) * (.3 + .7 * dep) * Math.min(A.br, B.br) * 1.6;
      if (dim) al *= .25; if (lit) al = .85; if (hit) { col = e.hitCol || col; al = .95; }
      ctx.strokeStyle = col; ctx.globalAlpha = clamp(al, 0, 1) * e.vis; ctx.lineWidth = lit || hit ? 1.9 : (e.kind === 'dip' ? 1.3 : 1);
      if (e.kind === 'dip' && !hit && !lit) ctx.setLineDash([4, 4]); ctx.beginPath(); pts.forEach(function (p, k) { k ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]); }); ctx.stroke(); ctx.setLineDash([]);
      if (hit && mot()) { pulses.forEach(function (pl) { if (pl.id !== e.a && pl.id !== e.b) return; var t = (now - pl.t0) / 1600; if (t > 1) return; var k = clamp(pl.id === e.a ? t : 1 - t, 0, 1), q = pts[Math.round(k * 14)]; ctx.globalAlpha = (1 - t * .6) * e.vis; ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(q[0], q[1], 2.6, 0, 7); ctx.fill(); }); }
    });
    ctx.globalAlpha = 1;
    var order = nodes.slice().sort(function (a, b) { return proj[a.id].z - proj[b.id].z; }), cand = [];
    order.forEach(function (n) {
      if (n.size < .6 || n.vis < .02) return; var p = proj[n.id], dep = (p.z + 1) / 2, r = n.size * p.s * (R / 140), col = ncol(n), ns = stOf(n.sc), al = clamp(n.br * (.42 + .58 * dep), 0, 1), nb = fn ? isNb(n.id, f) : true;
      if (!nb) al *= .22; al *= n.vis; var hit = n.hitUntil > now;
      var gr = ns === 'ideal' ? 5.2 : 3.4, gl = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r * gr); gl.addColorStop(0, hexA(col, (ns === 'ideal' ? .75 : ns === 'warn' || ns === 'bad' ? .5 : .32) * al)); gl.addColorStop(1, hexA(col, 0)); ctx.fillStyle = gl; ctx.beginPath(); ctx.arc(p.x, p.y, r * gr, 0, 7); ctx.fill();
      ctx.globalAlpha = al; ctx.fillStyle = col; ctx.strokeStyle = col; ctx.lineWidth = 1.5; shape(n.type, p.x, p.y, r);
      /* secondary cue besides hue: ideal = glow + sparkle star, slipping = dotted ring, orange = one dashed ring, red = two solid rings */
      if (ns === 'ideal') { /* ideal: strong halo (above) plus a four-point sparkle star */ var sp = r + 5.5; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(p.x, p.y - sp - 3); ctx.lineTo(p.x + 1.6, p.y - sp + 1.6); ctx.lineTo(p.x + sp + 3, p.y); ctx.lineTo(p.x + 1.6, p.y + sp - 1.6); ctx.lineTo(p.x, p.y + sp + 3); ctx.lineTo(p.x - 1.6, p.y + sp - 1.6); ctx.lineTo(p.x - sp - 3, p.y); ctx.lineTo(p.x - 1.6, p.y - sp + 1.6); ctx.closePath(); ctx.globalAlpha = al * .85; ctx.stroke(); ctx.globalAlpha = al; }
      else if (ns === 'slip') { ctx.lineWidth = 1.7; ctx.setLineDash([1.4, 3.2]); ctx.beginPath(); ctx.arc(p.x, p.y, r + 4, 0, 7); ctx.stroke(); ctx.setLineDash([]); }
      else if (ns === 'warn') { ctx.lineWidth = 1.3; ctx.setLineDash([3, 3]); ctx.beginPath(); ctx.arc(p.x, p.y, r + 4, 0, 7); ctx.stroke(); ctx.setLineDash([]); }
      else if (ns === 'bad') { ctx.lineWidth = 1.6; ctx.beginPath(); ctx.arc(p.x, p.y, r + 3.5, 0, 7); ctx.stroke(); ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(p.x, p.y, r + 7, 0, 7); ctx.stroke(); }
      ctx.globalAlpha = 1;
      if (n.id === f) { ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.arc(p.x, p.y, r + 5, 0, 7); ctx.stroke(); }
      if (hit) { var pl = pulses.filter(function (q) { return q.id === n.id; }).pop(), t = pl && mot() ? clamp((now - pl.t0) / 1500, 0, 1) : 0; ctx.strokeStyle = n.hitCol || col; ctx.globalAlpha = (mot() ? 1 - t : .9) * n.vis; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(p.x, p.y, r + 4 + (mot() ? t * 34 : 8), 0, 7); ctx.stroke(); ctx.globalAlpha = 1; }
      if (n.vis > .6) cand.push({ n: n, p: p, r: r, nb: nb });
    });
    /* labels: focus first, then neighbours by size, else a few front-facing warning or jeopardy nodes; greedy placement avoids overlaps */
    var list;
    if (fn) { list = cand.filter(function (c) { return c.nb; }).sort(function (a, b) { return (b.n.id === f) - (a.n.id === f) || (proj[b.n.id].z > 0) - (proj[a.n.id].z > 0) || b.r - a.r; }).slice(0, 14); }
    else list = cand.filter(function (c) { return c.n.attn && c.p.z > .15 && c.n.type !== 'health'; }).sort(function (a, b) { return b.r - a.r; }).slice(0, 6);
    ctx.font = '600 11px "IBM Plex Mono",monospace'; ctx.textBaseline = 'middle'; var boxes = W > 480 ? prects().map(function (r) { return [r[0], r[1], r[2], r[3], 'ui']; }) : [];
    cand.forEach(function (c) { boxes.push([c.p.x - c.r - 2, c.p.y - c.r - 2, c.r * 2 + 4, c.r * 2 + 4, c.n.id]); });
    list.forEach(function (c) {
      var w = ctx.measureText(c.n.label).width, h = 13, r = c.r, opts = [[c.p.x + r + 6, c.p.y], [c.p.x - r - 6 - w, c.p.y], [c.p.x - w / 2, c.p.y - r - 9], [c.p.x - w / 2, c.p.y + r + 9], [c.p.x + r + 6, c.p.y - 14], [c.p.x + r + 6, c.p.y + 14], [c.p.x - r - 6 - w, c.p.y - 14], [c.p.x - r - 6 - w, c.p.y + 14]], placed = null;
      for (var k = 0; k < opts.length && !placed; k++) { var o = opts[k], bx = [o[0] - 2, o[1] - h / 2, w + 4, h]; if (bx[0] < 2 || bx[0] + bx[2] > W - 2 || bx[1] < 2 || bx[1] + bx[3] > H - 2) continue;
        var clash = boxes.some(function (q) { return q[4] !== c.n.id && !(bx[0] + bx[2] < q[0] || q[0] + q[2] < bx[0] || bx[1] + bx[3] < q[1] || q[1] + q[3] < bx[1]); }); if (!clash) placed = o; }
      if (!placed) { if (c.n.id !== f) return; placed = opts[0]; }
      boxes.push([placed[0] - 2, placed[1] - h / 2, w + 4, h, 'label']); ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(3,9,12,.9)'; ctx.strokeText(c.n.label, placed[0], placed[1]); ctx.fillStyle = c.n.attn ? ncol(c.n) : '#d4f7ff'; ctx.fillText(c.n.label, placed[0], placed[1]);
    });
  }
  function shape(type, x, y, r) {
    ctx.beginPath();
    if (type === 'account') { ctx.arc(x, y, r, 0, 7); ctx.fill(); }
    else if (type === 'trip') { ctx.moveTo(x, y - r * 1.25); ctx.lineTo(x + r * 1.1, y); ctx.lineTo(x, y + r * 1.25); ctx.lineTo(x - r * 1.1, y); ctx.closePath(); ctx.fill(); }
    else if (type === 'project') { ctx.rect(x - r * .9, y - r * .9, r * 1.8, r * 1.8); ctx.fill(); }
    else if (type === 'contact') { ctx.arc(x, y, r, 0, 7); ctx.stroke(); ctx.beginPath(); ctx.arc(x, y, Math.max(1.2, r * .38), 0, 7); ctx.fill(); }
    else { ctx.moveTo(x, y - r * 1.2); ctx.lineTo(x + r * 1.1, y + r * .85); ctx.lineTo(x - r * 1.1, y + r * .85); ctx.closePath(); ctx.fill(); }
  }

  /* ---------- loop: idle spin (Dynamic only), inertia (Dynamic only), fades, pulses ---------- */
  function schedule() { if (!raf) raf = requestAnimationFrame(frame); }
  function frame(t) {
    raf = 0; if (!host || !host.isConnected || !host.offsetWidth) { last = 0; return; }   /* hidden tab: no work, resize() restarts it */
    var dt = Math.min(.05, (t - (last || t)) / 1000); last = t; var now = performance.now(), busy = false, m = mot();
    var paused = !!(hoverId || selId || drag);
    if (m && spinOn && !paused) { yaw += dt * 0.16; busy = true; }
    if (!drag && m && (Math.abs(yawV) > .02 || Math.abs(pitchV) > .02)) { yaw += yawV * dt; pitch = clamp(pitch + pitchV * dt, -1.2, 1.2); var k0 = Math.exp(-dt * 2.3); yawV *= k0; pitchV *= k0; busy = true; } else if (!drag) { yawV = 0; pitchV = 0; }
    nodes.forEach(function (n) { var k = 1 - Math.exp(-dt * 5), kv = 1 - Math.exp(-dt * 7);
      if (m) { n.size += (n.tsize - n.size) * k; n.br += (n.tbr - n.br) * k; n.vis += (n.tvis - n.vis) * kv; n.sc += (n.tsc - n.sc) * k; if (Math.abs(n.tsc - n.sc) > .01) busy = true; if (Math.abs(n.tsize - n.size) > .05 || Math.abs(n.tbr - n.br) > .005 || Math.abs(n.tvis - n.vis) > .01) busy = true; } else { n.size = n.tsize; n.br = n.tbr; n.vis = n.tvis; n.sc = n.tsc; } });
    edges.forEach(function (e) { if (m) { e.vis += (e.tvis - e.vis) * (1 - Math.exp(-dt * 7)); if (Math.abs(e.tvis - e.vis) > .01) busy = true; } else e.vis = e.tvis; });
    pulses = pulses.filter(function (p) { return now - p.t0 < 2600; }); if (pulses.length && m) busy = true;
    draw(); if (busy) { last = t; raf = requestAnimationFrame(frame); } else last = 0;
  }

  /* ---------- interaction (pointer events: mouse, touch, pen) ---------- */
  function pick(x, y) { var best = null, bz = -9; nodes.forEach(function (n) { var p = proj[n.id]; if (!p || n.size < .6 || n.vis < .5) return; var r = n.size * p.s * (Rad() / 140) + 6, d = Math.hypot(p.x - x, p.y - y); if (d <= r && p.z > bz) { best = n; bz = p.z; } }); return best; }
  var prCache = null, prT = 0;
  function prects() { var t = performance.now(); if (!prCache || t - prT > 400) { prCache = panelRects(); prT = t; } return prCache; }
  function panelRects() {
    var hr = host.getBoundingClientRect(), out = [];
    host.parentNode.querySelectorAll('.fpanel').forEach(function (el) { var r = el.getBoundingClientRect(); out.push([r.left - hr.left - 4, r.top - hr.top - 4, r.width + 8, r.height + 8]); });
    return out;
  }
  function hit2(a, b) { return !(a[0] + a[2] <= b[0] || b[0] + b[2] <= a[0] || a[1] + a[3] <= b[1] || b[1] + b[3] <= a[1]); }
  function showTip(n, x, y) {
    if (!n) { tip.style.display = 'none'; return; }
    var vis = n.links.filter(function (id) { return byId[id].tvis; }), st = n.st, last = n.tip.length - 1;
    tip.innerHTML = '<b style="color:' + ncol(n) + '">' + esc(n.label) + '</b><small>' + TNAME[n.type] + '</small>' + n.tip.map(function (l, i) { return '<div' + (i === last ? ' class="s-' + st + '"' : '') + '>' + esc(l) + '</div>'; }).join('') + '<div class="nb">' + vis.length + ' links: ' + vis.slice(0, 4).map(function (id) { return esc(byId[id].label); }).join(', ') + (vis.length > 4 ? '…' : '') + '</div>';
    tip.style.display = 'block'; var tw = tip.offsetWidth, th = tip.offsetHeight, rects = prects(), pos = null;
    /* try right/below, left/below, right/above, left/above of the pointer, then clamp into the free middle; never cover the filter panels */
    var cands = [[x + 16, y + 12], [x - tw - 16, y + 12], [x + 16, y - th - 12], [x - tw - 16, y - th - 12]];
    for (var k = 0; k < cands.length && !pos; k++) { var c = cands[k], box = [c[0], c[1], tw, th]; if (c[0] < 2 || c[1] < 2 || c[0] + tw > W - 2 || c[1] + th > H - 2) continue; if (!rects.some(function (r) { return hit2(box, r); })) pos = c; }
    if (!pos) { /* free band between the panels, vertically near the node, below them if needed */
      var left = 2, right = W - tw - 2; rects.forEach(function (r) { if (r[0] < W / 2) left = Math.max(left, r[0] + r[2] + 2); else right = Math.min(right, r[0] - tw - 2); });
      var px = clamp(x - tw / 2, left, Math.max(left, right)), py = clamp(y + 18, 2, H - th - 2), box2 = [px, py, tw, th];
      if (rects.some(function (r) { return hit2(box2, r); })) { var lowest = 0; rects.forEach(function (r) { lowest = Math.max(lowest, r[1] + r[3]); }); py = clamp(Math.max(py, lowest + 4), 2, H - th - 2); if (py < lowest + 4) { py = clamp(y - th - 18, 2, H - th - 2); } }
      pos = [px, py]; }
    tip.style.left = Math.max(2, pos[0]) + 'px'; tip.style.top = Math.max(2, pos[1]) + 'px';
  }
  function bind() {
    function xy(e) { var r = cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }
    cv.addEventListener('pointerdown', function (e) { if (drag && drag.id !== e.pointerId) return; try { cv.setPointerCapture(e.pointerId); } catch (x) {} var p = xy(e); drag = { id: e.pointerId, x: p.x, y: p.y }; moved = 0; yawV = 0; pitchV = 0; lastMoveT = performance.now(); cv.style.cursor = 'grabbing'; });
    cv.addEventListener('pointermove', function (e) {
      var p = xy(e);
      if (drag && drag.id === e.pointerId) { var now = performance.now(), dtm = Math.max(8, now - lastMoveT) / 1000, dx = p.x - drag.x, dy = p.y - drag.y; moved += Math.abs(dx) + Math.abs(dy);
        yaw += dx * .008; pitch = clamp(pitch + dy * .006, -1.2, 1.2); var vy = dx * .008 / dtm, vp = dy * .006 / dtm; yawV = yawV * .5 + vy * .5; pitchV = pitchV * .5 + vp * .5; lastMoveT = now; drag.x = p.x; drag.y = p.y;
        if (moved > 4) { hoverId = null; showTip(null); } draw(); schedule(); return; }
      if (e.pointerType === 'touch') return;
      var n = pick(p.x, p.y), id = n ? n.id : null; if (id !== hoverId) { hoverId = id; cv.style.cursor = id ? 'pointer' : 'grab'; draw(); schedule(); } showTip(n || (selId ? byId[selId] : null), p.x, p.y);
    });
    function up(e) { if (!drag || drag.id !== e.pointerId) return; var p = xy(e), idle = performance.now() - lastMoveT;
      if (moved <= 4) { var n = pick(p.x, p.y); selId = n && n.id !== selId ? n.id : null; hoverId = e.pointerType === 'touch' ? null : (n ? n.id : null); showTip(n && e.pointerType !== 'touch' ? n : (selId ? byId[selId] : null), p.x, p.y); yawV = 0; pitchV = 0; }
      else if (idle > 90 || !mot()) { yawV = 0; pitchV = 0; }
      drag = null; cv.style.cursor = hoverId ? 'pointer' : 'grab'; draw(); schedule(); }
    cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', function (e) { if (drag && drag.id === e.pointerId) { drag = null; yawV = 0; pitchV = 0; schedule(); } });
    cv.addEventListener('pointerleave', function (e) { if (drag) return; hoverId = null; showTip(selId ? byId[selId] : null, W / 2 + 40, 40); draw(); schedule(); });
    cv.addEventListener('dblclick', function () { selId = null; hoverId = null; showTip(null); draw(); });
    cv.addEventListener('keydown', function (e) { if (e.key === 'ArrowLeft') yaw -= .15; else if (e.key === 'ArrowRight') yaw += .15; else if (e.key === 'ArrowUp') pitch = clamp(pitch - .1, -1.2, 1.2); else if (e.key === 'ArrowDown') pitch = clamp(pitch + .1, -1.2, 1.2); else if (e.key === 'Escape') { selId = null; hoverId = null; showTip(null); } else return; e.preventDefault(); draw(); });
  }
  function resize() {
    if (!host) return; prCache = null; W = host.clientWidth; H = host.clientHeight; dpr = window.devicePixelRatio || 1; cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); cv.style.width = W + 'px'; cv.style.height = H + 'px'; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); draw();
  }
  function init(el, a) {
    api = a; host = el; host.innerHTML = '<canvas tabindex="0" aria-label="Second brain sphere. Drag to rotate, click a node for details, arrow keys rotate." style="cursor:grab;touch-action:none;display:block;outline:none"></canvas><div class="s3tip" style="display:none"></div>';
    cv = host.querySelector('canvas'); tip = host.querySelector('.s3tip'); ctx = cv.getContext('2d');
    if (!ctx) { host.innerHTML = '<div class="iw-empty">canvas unavailable</div>'; return; }
    build(); bind(); resize(); rzH = function () { clearTimeout(rzT); rzT = setTimeout(resize, 120); }; window.addEventListener('resize', rzH);
  }
  var rzH = null, rzT = 0, sig = '';
  /* New graph from the adapter.  The sphere is only rebuilt when the entity set changed (sig); otherwise the encodings are just refreshed. */
  function setGraph(gr, s) {
    G = gr || { accounts: [], contacts: [], projects: [], tripVisits: {} }; if (s != null && s === sig && nodes.length) { refresh(false); return false; } sig = s == null ? '' : s;
    var keep = selId; nodes = []; edges = []; byId = {}; pulses = []; hoverId = null; build(); selId = keep && byId[keep] ? keep : null; if (!selId) showTip(null); computeVis(false); draw(); schedule(); return true;
  }
  function destroy() { if (raf) cancelAnimationFrame(raf); raf = 0; if (rzH) window.removeEventListener('resize', rzH); clearTimeout(rzT); rzH = null; nodes = []; edges = []; byId = {}; host = null; cv = null; }
  g.DASH.isphere = {
    init: init, setGraph: setGraph, destroy: destroy, refresh: function (animate) { refresh(animate); }, pulse: pulse, resize: resize, redraw: function () { draw(); schedule(); },
    filters: function () { return JSON.parse(JSON.stringify(filt)); }, setFilter: setFilter, resetFilters: resetFilters,
    spin: function () { return spinOn; }, setSpin: function (v) { spinOn = !!v; saveF(); schedule(); }, dragging: function () { return !!drag; }, yaw: function () { return yaw; },
    counts: function () { var c = { nodes: nodes.length, edges: edges.length, byType: {}, byKind: {}, byStatus: {}, shownNodes: 0, shownEdges: 0 }; nodes.forEach(function (n) { c.byType[n.type] = (c.byType[n.type] || 0) + 1; c.byStatus[n.st] = (c.byStatus[n.st] || 0) + 1; if (n.tvis) c.shownNodes++; }); edges.forEach(function (e) { c.byKind[e.kind] = (c.byKind[e.kind] || 0) + 1; if (e.tvis) c.shownEdges++; }); return c; },
    status: function (label) { var n = nodes.filter(function (x) { return x.label === label; })[0]; return n ? { st: n.st, score: n.tsc, color: tcol(n), neutral: n.neutral } : null; },
    posOf: function (label) { var n = nodes.filter(function (x) { return x.label === label; })[0]; if (!n) return null; draw(); var p = proj[n.id], r = cv.getBoundingClientRect(); return { x: r.left + p.x, y: r.top + p.y, z: p.z }; },
    setView: function (y, p) { yaw = y; pitch = p; draw(); },
    faceNode: function (label, p) { var n = nodes.filter(function (x) { return x.label === label; })[0]; if (!n) return; yaw = Math.atan2(-n.pos[0], n.pos[2]) + (p && p.dy || 0); pitch = p && p.pitch != null ? p.pitch : .15; draw(); }
  };
})(typeof window !== 'undefined' ? window : globalThis);
