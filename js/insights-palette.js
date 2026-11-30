/* Insights status palette (00.14.000).  Pure module: no DOM, no storage, no network.
   Five graded statuses, best to worst:  ideal (bright green)  >  on track (green)  >  slipping (yellow)  >  less than favorable (orange)  >  serious jeopardy (red).
   Blue and cyan are NOT statuses: they are chrome, axes, frames, and ungraded series or nodes (no target, nothing pending).
   A metric becomes a continuous SCORE (+2 ideal, +1 on track, 0 slipping, -1 orange, -2 red) through a stop table, and the score
   becomes a color by blending along OKLCH hue paths, so trends fade smoothly without passing through blue or gray.
   Scores also give a status word and a secondary shape cue (ideal star, on track circle, slipping square, orange triangle, red diamond),
   so status never relies on hue alone.  The same hex values are mirrored as CSS variables in app.css (#view-insights). */
(function (g) {
  'use strict';
  var C = { cyan: '#4de8ff', base: '#3fa9ff', deep: '#1f5f96', ice: '#d4f7ff', ideal: '#72ff8f', good: '#2fcf68', slip: '#ffe03a', yellow: '#ffe03a', warn: '#ff9a1f', bad: '#ff3b3b' };
  var SHAPE = { ideal: 'star', good: 'circle', ok: 'circle', slip: 'square', warn: 'triangle', bad: 'diamond' };
  var WORD = { ideal: 'ideal', good: 'on track', slip: 'slipping', warn: 'less than favorable', bad: 'serious jeopardy', ok: 'ungraded' };
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function rgb(h) { var v = parseInt(h.slice(1), 16); return [v >> 16, v >> 8 & 255, v & 255]; }
  function hex(c) { return '#' + c.map(function (v) { v = clamp(Math.round(v), 0, 255); return (v < 16 ? '0' : '') + v.toString(16); }).join(''); }
  function lin(u) { u /= 255; return u <= .04045 ? u / 12.92 : Math.pow((u + .055) / 1.055, 2.4); }
  function gam(u) { u = u <= .0031308 ? u * 12.92 : 1.055 * Math.pow(u, 1 / 2.4) - .055; return clamp(u, 0, 1) * 255; }
  function toLab(c) {
    var r = lin(c[0]), g = lin(c[1]), b = lin(c[2]), l = Math.cbrt(.4122214708 * r + .5363325363 * g + .0514459929 * b), m = Math.cbrt(.2119034982 * r + .6806995451 * g + .1073969566 * b), s = Math.cbrt(.0883024619 * r + .2817188376 * g + .6299787005 * b);
    return [.2104542553 * l + .793617785 * m - .0040720468 * s, 1.9779984951 * l - 2.428592205 * m + .4505937099 * s, .0259040371 * l + .7827717662 * m - .808675766 * s];
  }
  function fromLab(L) {
    var l = Math.pow(L[0] + .3963377774 * L[1] + .2158037573 * L[2], 3), m = Math.pow(L[0] - .1055613458 * L[1] - .0638541728 * L[2], 3), s = Math.pow(L[0] - .0894841775 * L[1] - 1.291485548 * L[2], 3);
    return [gam(4.0767416621 * l - 3.3077115913 * m + .2309699292 * s), gam(-1.2684380046 * l + 2.6097574011 * m - .3413193965 * s), gam(-.0041960863 * l - .7034186147 * m + 1.707614701 * s)];
  }
  /* Blend in OKLCH along the SHORT hue arc (chroma and lightness interpolate, hue rotates), so every step stays vivid.
     Straight OKLab mixes of far-apart hues (blue to yellow, orange to blue) collapse into gray or sand; a hue path does not.
     Falls back to OKLab when an end is nearly achromatic (white-ish baseline tints). */
  function mix(a, b, t) {
    var A = toLab(rgb(a)), B = toLab(rgb(b)), ca = Math.hypot(A[1], A[2]), cb = Math.hypot(B[1], B[2]);
    if (ca < .03 || cb < .03) return hex(fromLab([A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t, A[2] + (B[2] - A[2]) * t]));
    var ha = Math.atan2(A[2], A[1]), hb = Math.atan2(B[2], B[1]), d = hb - ha;
    if (d > Math.PI) d -= 2 * Math.PI; if (d < -Math.PI) d += 2 * Math.PI;
    var h = ha + d * t, c = ca + (cb - ca) * t;
    var L = A[0] + (B[0] - A[0]) * t;
    /* pull chroma back until the color fits sRGB, so hue-path blends are vivid but never clipped into odd hues */
    var lo = 0, hi = 1, pt = function (k) { return [L, c * k * Math.cos(h), c * k * Math.sin(h)]; };
    if (fits(pt(1))) return hex(fromLab(pt(1)));
    for (var n = 0; n < 14; n++) { var mid = (lo + hi) / 2; if (fits(pt(mid))) lo = mid; else hi = mid; }
    return hex(fromLab(pt(lo)));
  }
  function fits(L) {
    var l = Math.pow(L[0] + .3963377774 * L[1] + .2158037573 * L[2], 3), m = Math.pow(L[0] - .1055613458 * L[1] - .0638541728 * L[2], 3), s = Math.pow(L[0] - .0894841775 * L[1] - 1.291485548 * L[2], 3);
    var v = [4.0767416621 * l - 3.3077115913 * m + .2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - .3413193965 * s, -.0041960863 * l - .7034186147 * m + 1.707614701 * s];
    return v.every(function (x) { return x >= -.004 && x <= 1.004; });
  }
  /* smoothstep with a solid plateau at each end that is a real status color; none at the yellow transition point */
  function smooth(u, lo, hi) { u = clamp((u - lo) / (hi - lo), 0, 1); return u * u * (3 - 2 * u); }
  var cache = {};
  /* score -> hex.  Anchors, each with a solid plateau: -2 red, -1 orange, 0 yellow, +1 green, +2 bright green.
     Hue path (OKLCH, short arc, gamut mapped): bright green, green, lime, yellow, orange, red.  No blue anywhere on it.
     A null score means ungraded: the caller's own neutral color (blue or cyan) is returned. */
  function color(score, neutral) {
    if (score == null) return neutral || C.base;
    score = clamp(score, -2, 2);
    var key = Math.round(score * 400); if (cache[key]) return cache[key];
    var an = [[-2, C.bad], [-1, C.warn], [0, C.slip], [1, C.good], [2, C.ideal]], out = C.ideal;
    for (var i = 0; i < 4; i++) if (score <= an[i + 1][0] + 1e-9) { out = mix(an[i][1], an[i + 1][1], smooth((score - an[i][0]) / (an[i + 1][0] - an[i][0]), .22, .78)); break; }
    return (cache[key] = out);
  }
  function status(score) { return score == null ? 'ok' : score >= 1.5 ? 'ideal' : score > .5 ? 'good' : score > -.5 ? 'slip' : score > -1.5 ? 'warn' : 'bad'; }
  /* stop table: [[value, score], ...] ascending by value, linear between, clamped at both ends */
  function scorer(stops) { return function (v) { if (v == null || !isFinite(v)) return null; if (v <= stops[0][0]) return stops[0][1]; for (var i = 1; i < stops.length; i++) if (v <= stops[i][0]) { var a = stops[i - 1], b = stops[i], t = (v - a[0]) / ((b[0] - a[0]) || 1); return a[1] + (b[1] - a[1]) * t; } return stops[stops.length - 1][1]; }; }
  /* ----- per-metric thresholds (documented in COLORS.md; keep both in step) ----- */
  var STEP_GOAL = 8000;
  /* Stops are (value, score).  Scale: +2 ideal, +1 on track, 0 slipping, -1 less than favorable, -2 serious jeopardy.
     "ungraded" specs have no target: they never get a status color (blue or cyan stays). */
  var SPEC = {
    sleep:    { label: 'Sleep hours', unit: 'h', rule: '>= 7.5 ideal  |  7 to 7.4 on track  |  6.6 to 6.9 slipping  |  6.1 to 6.4 less than favorable  |  < 6 serious jeopardy', stops: [[5.5, -2], [6.0, -1.6], [6.1, -1], [6.4, -1], [6.6, 0], [6.9, 0], [7.0, 1], [7.3, 1], [7.5, 2]] },
    quality:  { label: 'Sleep quality', unit: '0-100', rule: '>= 90 ideal  |  74 to 86 on track  |  66 to 71 slipping  |  58 to 64 less than favorable  |  < 50 serious jeopardy', stops: [[40, -2], [50, -1.6], [58, -1], [64, -1], [68, 0], [71, 0], [74, 1], [86, 1], [90, 2]] },
    energy:   { label: 'Energy and focus', unit: '0-100', rule: '>= 82 ideal  |  56 to 74 on track  |  50 to 52 slipping  |  42 to 46 less than favorable  |  < 36 serious jeopardy', stops: [[30, -2], [36, -1.6], [42, -1], [46, -1], [50, 0], [52, 0], [56, 1], [74, 1], [82, 2]] },
    hrv:      { label: 'HRV vs personal baseline', unit: '%', rule: '>= +12% ideal  |  -6% to +6% on track  |  -16% to -10% slipping  |  -27% to -20% less than favorable  |  < -32% serious jeopardy', stops: [[-.4, -2], [-.32, -1.6], [-.27, -1], [-.2, -1], [-.16, 0], [-.1, 0], [-.06, 1], [.06, 1], [.12, 2]] },
    rhr:      { label: 'Resting HR vs personal baseline', unit: '%', rule: '<= -6% ideal  |  -2% to +5% on track  |  +8% to +10% slipping  |  +13% to +20% less than favorable  |  > +28% serious jeopardy (lower is better)', stops: [[-.1, 2], [-.06, 2], [-.02, 1], [.05, 1], [.08, 0], [.1, 0], [.13, -1], [.2, -1], [.28, -2]] },
    steps:    { label: 'Steps vs goal (8,000)', unit: 'ratio', rule: '>= 10,000 (125%) ideal  |  95% to 115% on track  |  82% to 88% slipping  |  65% to 75% less than favorable  |  < 55% serious jeopardy', stops: [[.4, -2], [.55, -1.6], [.65, -1], [.75, -1], [.82, 0], [.88, 0], [.95, 1], [1.15, 1], [1.25, 2]] },
    meetings: { label: 'Meetings per day', unit: '/day', rule: '<= 2.5 ideal  |  3.5 to 6 on track  |  7 slipping  |  8 to 9 less than favorable  |  >= 10.5 serious jeopardy', stops: [[0, 2], [2.5, 2], [3.5, 1], [6, 1], [7, 0], [7.3, 0], [8, -1], [9, -1], [10.5, -2]] },
    meetHrs:  { label: 'Meeting hours per day', unit: 'h', rule: '<= 2 ideal  |  3 to 4.2 on track  |  4.6 to 4.9 slipping  |  5.3 to 5.8 less than favorable  |  >= 6.4 serious jeopardy', stops: [[0, 2], [2, 2], [3, 1], [4.2, 1], [4.6, 0], [4.9, 0], [5.3, -1], [5.8, -1], [6.4, -2]] },
    calls:    { label: 'Calls per day', unit: '/day', rule: 'ungraded (no target): blue', ungraded: true },
    emails:   { label: 'Emails per day', unit: '/day', rule: 'ungraded (no target): blue', ungraded: true },
    away:     { label: 'Days away (per 30 d)', unit: 'd', rule: '<= 3 ideal  |  5 to 9 on track  |  10 slipping  |  11 to 18 less than favorable  |  >= 21 serious jeopardy', stops: [[0, 2], [3, 2], [5, 1], [9, 1], [10, 0], [10.5, 0], [11, -1], [18, -1], [21, -2]] },
    zones:    { label: 'Time zones crossed that day', unit: 'zones', rule: '0 ideal  |  1 to 3 on track  |  3.5 to 3.8 slipping  |  4 to 5 less than favorable  |  >= 6.5 serious jeopardy', stops: [[0, 2], [.5, 2], [1, 1], [3, 1], [3.5, 0], [3.8, 0], [4.2, -1], [5.5, -1], [6.5, -2]] },
    transit:  { label: 'Hours in transit that day', unit: 'h', rule: '<= 1 ideal  |  2 to 7 on track  |  7.5 to 7.8 slipping  |  8 to 11 less than favorable  |  >= 14 serious jeopardy', stops: [[0, 2], [1, 2], [2, 1], [7, 1], [7.5, 0], [7.8, 0], [8.2, -1], [11, -1], [14, -2]] },
    recovery: { label: 'Days to recover after a trip', unit: 'd', rule: '<= 1 ideal  |  2 to 3 on track  |  4 slipping  |  5 to 6 less than favorable  |  >= 7 serious jeopardy', stops: [[0, 2], [1, 2], [2, 1], [3, 1], [4, 0], [4.5, 0], [5, -1], [6, -1], [7, -2]] },
    recDelta: { label: 'Energy vs pre-trip baseline (recovery curve)', unit: 'pts', rule: '>= -1 ideal (fully recovered)  |  -4 to -2 on track  |  -5 to -4.5 slipping  |  -9 to -6 less than favorable  |  < -11 serious jeopardy', stops: [[-16, -2], [-11, -1.6], [-9, -1], [-6, -1], [-5, 0], [-4.5, 0], [-4, 1], [-2, 1], [-1, 2]] },
    tripCost: { label: 'Trip energy cost vs baseline', unit: 'pts', rule: '>= 0 ideal  |  -4 to -17 on track  |  -19 to -20.5 slipping  |  -22 to -24 less than favorable  |  <= -30 serious jeopardy', stops: [[-32, -2], [-28, -1.5], [-24, -1], [-22, -1], [-20.5, 0], [-19, 0], [-17.5, 1], [-4, 1], [0, 2]] },
    touch:    { label: 'Touch overdue vs cadence (accounts)', unit: 'ratio', rule: '40% or more ahead of cadence ideal  |  20% ahead to 30% overdue on track  |  50% to 60% overdue slipping  |  80% to 105% overdue less than favorable  |  > 115% overdue serious jeopardy', stops: [[-.6, 2], [-.4, 2], [-.2, 1], [.3, 1], [.5, 0], [.6, 0], [.8, -1], [1.05, -1], [1.15, -2]] },
    contact:  { label: 'Contact recency (not waiting)', unit: 'd', rule: 'ungraded: nothing pending, neutral tint', ungraded: true },
    contactWait: { label: 'Contact waiting on a reply', unit: 'd', rule: 'waiting <= 14 d on track  |  17 to 21 d slipping  |  24 to 38 d less than favorable  |  >= 45 d serious jeopardy', stops: [[0, 1], [14, 1], [17, 0], [21, 0], [24, -1], [38, -1.4], [45, -2]] },
    project:  { label: 'Project due date', unit: 'd', rule: 'due > 40 d ideal  |  due in 8 to 28 d on track  |  due within 6 d slipping  |  overdue 1 to 5 d less than favorable  |  overdue > 6 d serious jeopardy', stops: [[-12, -2], [-6, -1.6], [-1, -1], [0, 0], [6, 0], [8, 1], [28, 1], [40, 2]] }
  };
  Object.keys(SPEC).forEach(function (k) { SPEC[k].score = SPEC[k].ungraded ? function () { return null; } : scorer(SPEC[k].stops); });
  /* helper: color for a value under a spec; ratio specs get the ratio computed by the caller */
  function of(spec, v, neutral) { var s = SPEC[spec].score(v); return color(s, neutral); }
  function statusOf(spec, v) { var s = SPEC[spec].score(v); return s == null ? 'ok' : status(s); }
  /* SVG vertical gradient for a line or area, in user space: color follows the value at that height */
  function vgrad(id, ytop, ybot, vtop, vbot, fn, opa) {
    var n = 14, s = '<linearGradient id="' + id + '" gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="' + (+ytop).toFixed(1) + '" y2="' + (+ybot).toFixed(1) + '">';
    for (var i = 0; i <= n; i++) { var t = i / n, v = vtop + (vbot - vtop) * t, op = opa ? (opa[0] + (opa[1] - opa[0]) * t) : 1; s += '<stop offset="' + t.toFixed(3) + '" stop-color="' + fn(v) + '"' + (opa ? ' stop-opacity="' + op.toFixed(3) + '"' : '') + '/>'; }
    return s + '</linearGradient>';
  }
  /* small status glyph as svg (centered at x,y), r = half size.  Shapes: ideal star with a soft halo, on track circle, slipping square,
     less than favorable triangle, serious jeopardy diamond.  Ungraded gets a plain circle. */
  function glyph(st, x, y, r, col) {
    x = +x; y = +y; var f = function (v) { return v.toFixed(1); };
    col = col || C[st === 'ideal' ? 'ideal' : st === 'good' ? 'good' : st === 'slip' ? 'slip' : st === 'warn' ? 'warn' : st === 'bad' ? 'bad' : 'base'];
    var ln = ' fill="' + col + '" stroke="#03090c" stroke-width="1"/>';
    if (st === 'ideal') { var d = ''; for (var i = 0; i < 10; i++) { var a = -Math.PI / 2 + i * Math.PI / 5, q = i % 2 ? r * .52 : r * 1.35; d += (i ? 'L' : 'M') + f(x + Math.cos(a) * q) + ' ' + f(y + Math.sin(a) * q); }
      return '<circle cx="' + f(x) + '" cy="' + f(y) + '" r="' + f(r * 2.1) + '" fill="' + col + '" opacity=".28"/><path d="' + d + 'Z"' + ln; }
    if (st === 'slip') return '<rect x="' + f(x - r * .95) + '" y="' + f(y - r * .95) + '" width="' + f(r * 1.9) + '" height="' + f(r * 1.9) + '"' + ln;
    if (st === 'warn') return '<path d="M' + f(x) + ' ' + f(y - r * 1.15) + 'L' + f(x + r * 1.1) + ' ' + f(y + r * .85) + 'L' + f(x - r * 1.1) + ' ' + f(y + r * .85) + 'Z"' + ln;
    if (st === 'bad') return '<path d="M' + f(x) + ' ' + f(y - r * 1.25) + 'L' + f(x + r * 1.2) + ' ' + f(y) + 'L' + f(x) + ' ' + f(y + r * 1.25) + 'L' + f(x - r * 1.2) + ' ' + f(y) + 'Z"' + ln;
    return '<circle cx="' + f(x) + '" cy="' + f(y) + '" r="' + r + '"' + ln;
  }
  var VARS = { '--cyan': C.cyan, '--base': C.base, '--deep': C.deep, '--ideal': C.ideal, '--good': C.good, '--slip': C.slip, '--yellow': C.slip, '--warn': C.warn, '--bad': C.bad };
  var PAL = { C: C, VARS: VARS, SHAPE: SHAPE, WORD: WORD, SPEC: SPEC, STEP_GOAL: STEP_GOAL, color: color, status: status, scorer: scorer, mix: mix, of: of, statusOf: statusOf, vgrad: vgrad, glyph: glyph, clamp: clamp };
  if (typeof module !== 'undefined' && module.exports) module.exports = PAL; else { g.DASH = g.DASH || {}; g.DASH.ipal = PAL; }
})(typeof window !== 'undefined' ? window : globalThis);
