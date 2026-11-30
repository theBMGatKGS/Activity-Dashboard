/* Insights health module (00.14.000).  Pure: no DOM, no network, no storage.  The browser code in app.js keeps the store only as
   an AES-GCM envelope (health-store.json.enc, purpose "health") and in the encrypted IndexedDB cache; it is never written to git,
   a plaintext file, an export, a log or a toast.
   1. fromHealthAutoExport(json): maps a Health Auto Export JSON export (Version 2 shape) into per-day numbers.  Only the five metric
      names below are read; every other metric, and every other field, is dropped without being stored.
   2. The store: { schema_version: 1, updated_at, days: { "YYYY-MM-DD": { at, steps, rhr, hrv, sleepH, deepH, remH, awakeH, sleepQ } } }.
      readStore() validates, mergeDays() adds an import (newest import wins per day), mergeStores() merges two machines (newest day wins). */
(function (root) {
  'use strict';
  var HRV_NAMES = ['heart_rate_variability', 'heart_rate_variability_sdnn'];   // both seen in public docs, accept either
  function dkey(s) { return String(s).slice(0, 10); }                           // 'yyyy-MM-dd HH:mm:ss Z' -> local date of the device at that time
  function parse(s) { // 'yyyy-MM-dd HH:mm:ss +0100' -> Date
    var m = /^(\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d) ([+-])(\d\d)(\d\d)$/.exec(String(s));
    return m ? new Date(m[1] + 'T' + m[2] + m[3] + m[4] + ':' + m[5]) : new Date(NaN);
  }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  var own = Object.hasOwn || function (o, k) { return Object.prototype.hasOwnProperty.call(o, k); };    // own-property read: nothing is ever inherited from Object.prototype
  function nmap() { return Object.create(null); }                                                            // prototype-free map for every key that comes from a file
  function isObj(v) { return v !== null && typeof v === 'object'; }
  function num(v) { return typeof v === 'number' && isFinite(v) ? v : null; }
  /* Sleep quality: a transparent mockup heuristic (0-100), not a clinical score.
     60% duration (3 h = 0, 8 h = full marks), 20% efficiency (asleep / in bed, 92% = full marks), 20% restorative share (deep + REM, 40% = full marks).
     If stages are absent the restorative part is dropped and the other two are re-weighted (70% duration, 30% efficiency). */
  function sleepQuality(total, inBed, deep, rem) {
    var dur = clamp((total - 3) / 5, 0, 1), eff = inBed > 0 ? clamp(total / inBed / 0.92, 0, 1) : 1;
    if (deep == null || rem == null) return Math.round(100 * (0.7 * dur + 0.3 * eff));
    var rest = total > 0 ? clamp((deep + rem) / total / 0.40, 0, 1) : 0;
    return Math.round(100 * (0.6 * dur + 0.2 * eff + 0.2 * rest));
  }
  /* A day row is created only for a real calendar day, and the map has no prototype, so a key such as __proto__, constructor or prototype can never reach (or alter) Object.prototype. */
  function row(out, k) { if (!realDay(k)) return null; return own(out, k) ? out[k] : (out[k] = { steps: null, rhr: null, hrv: null, sleepH: null, deepH: null, remH: null, awakeH: null, sleepQ: null }); }
  function fromHealthAutoExport(json, opts) {
    var res = { byDate: nmap(), warnings: [], coverage: nmap() };
    var metrics = isObj(json) && ((isObj(json.data) && json.data.metrics) || json.metrics);
    if (!Array.isArray(metrics) || !metrics.length) { res.warnings.push('no metrics found: expected data.metrics[] (Version 2 JSON)'); return res; }
    function put(p, f) { if (!isObj(p) || num(p.qty) == null) return; var r = row(res.byDate, dkey(p.date)); if (r) r[f] = p.qty; }
    metrics.forEach(function (m) {
      if (!isObj(m) || typeof m.name !== 'string') return;
      var name = m.name, list = Array.isArray(m.data) ? m.data.filter(isObj) : [];
      if (name === '__proto__' || name === 'constructor' || name === 'prototype') return;
      res.coverage[name] = list.length;
      if (name === 'step_count') list.forEach(function (p) { put(p, 'steps'); });           // summed per day when Summarize Data is on
      else if (name === 'resting_heart_rate') list.forEach(function (p) { put(p, 'rhr'); });
      else if (HRV_NAMES.indexOf(name) >= 0) list.forEach(function (p) { put(p, 'hrv'); });  // ms (SDNN)
      else if (name === 'sleep_analysis') mapSleep(list, res);
      /* every other metric is ignored on purpose: unknown names are never stored */
    });
    return res;
  }
  function mapSleep(list, res) {
    if (list.length && list[0].totalSleep !== undefined) {           // Summarize Data ON: one record per night, values in hours
      list.forEach(function (p) {
        var key = dkey(p.sleepEnd || p.date), total = num(p.totalSleep) != null ? p.totalSleep : (num(p.asleep) || null);
        if (total == null) return;
        var inBed = num(p.inBed) > 0 ? p.inBed : (p.sleepStart && p.sleepEnd ? (parse(p.sleepEnd) - parse(p.sleepStart)) / 36e5 : total);
        var deep = num(p.deep), rem = num(p.rem), r = row(res.byDate, key);   // a missing stage is NOT zero
        if (!r) return;
        if (!(inBed > 0) || !isFinite(inBed)) inBed = total;
        r.sleepH = total; r.deepH = deep; r.remH = rem; r.awakeH = num(p.awake); r.sleepQ = sleepQuality(total, inBed, deep, rem);
      });
    } else if (list.length && list[0].startDate) {                    // Summarize Data OFF: one record per stage interval
      var nights = nmap();
      list.forEach(function (p) {
        var end = parse(p.endDate), local = dkey(p.endDate), hour = parseInt(String(p.endDate).slice(11, 13), 10);
        if (!realDay(local) || isNaN(end)) return;                                                                      // an unparsable interval is skipped, never thrown
        var key = hour < 15 ? local : new Date(Date.parse(local + 'T00:00:00Z') + 864e5).toISOString().slice(0, 10);   // night belongs to the day it ends on
        var n = own(nights, key) ? nights[key] : (nights[key] = { core: 0, deep: 0, rem: 0, awake: 0, asleep: 0, hasStages: false });
        var h = num(p.qty) != null ? p.qty : (end - parse(p.startDate)) / 36e5, v = String(p.value).toLowerCase();
        if (!isFinite(h)) return;
        if (v === 'core') { n.core += h; n.hasStages = true; } else if (v === 'deep') { n.deep += h; n.hasStages = true; } else if (v === 'rem') { n.rem += h; n.hasStages = true; }
        else if (v === 'awake') n.awake += h; else if (v === 'asleep') n.asleep += h;
      });
      Object.keys(nights).forEach(function (k) {
        var n = nights[k], total = n.core + n.deep + n.rem + n.asleep, r = row(res.byDate, k); if (!r) return;
        r.sleepH = total; r.deepH = n.hasStages ? n.deep : null; r.remH = n.hasStages ? n.rem : null; r.awakeH = n.awake || null;
        r.sleepQ = sleepQuality(total, total + n.awake, r.deepH, r.remH);
      });
    } else if (list.length) res.warnings.push('sleep_analysis shape not recognised');
  }

  var DAY_RE = /^\d{4}-\d\d-\d\d$/, ISO_RE = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?(Z|[+-]\d\d:\d\d)$/, MAX_DAYS = 3660;
  var BOUNDS = { steps: [0, 200000], rhr: [20, 220], hrv: [1, 500], sleepH: [0, 24], deepH: [0, 24], remH: [0, 24], awakeH: [0, 24], sleepQ: [0, 100] }, FIELDS = Object.keys(BOUNDS);
  function realDay(s) { if (typeof s !== 'string' || !DAY_RE.test(s)) return false; var d = new Date(s + 'T00:00:00Z'); return !isNaN(d) && d.toISOString().slice(0, 10) === s; }
  function emptyStore() { return { schema_version: 1, updated_at: null, days: {} }; }
  function cleanDay(r, at) {
    var o = { at: at }, n = 0;
    FIELDS.forEach(function (k) { var v = isObj(r) && own(r, k) ? r[k] : null; if (typeof v === 'number' && isFinite(v) && v >= BOUNDS[k][0] && v <= BOUNDS[k][1]) { o[k] = Math.round(v * 100) / 100; n++; } });
    return n ? o : null;
  }
  /* A store read from disk, cache or hub: bad days are dropped and counted, never echoed.  Prototype keys are refused by the date check. */
  function readStore(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw) || raw.schema_version !== 1 || !raw.days || typeof raw.days !== 'object' || Array.isArray(raw.days)) throw new Error('health store: schema_version must be 1 with days');
    if (raw.updated_at != null && !ISO_RE.test(raw.updated_at)) throw new Error('health store: updated_at must be a date-time with offset');
    var out = emptyStore(), bad = 0; out.updated_at = raw.updated_at || null;
    Object.keys(raw.days).forEach(function (k) {
      var r = own(raw.days, k) ? raw.days[k] : null, at = isObj(r) && own(r, 'at') ? r.at : null;
      var c = realDay(k) && typeof at === 'string' && ISO_RE.test(at) ? cleanDay(r, at) : null;
      if (c) out.days[k] = c; else bad++;
    });
    out.bad = bad; if (!bad) delete out.bad;
    return prune(out);
  }
  function prune(s) { var ks = Object.keys(s.days).sort(); if (ks.length > MAX_DAYS) ks.slice(0, ks.length - MAX_DAYS).forEach(function (k) { delete s.days[k]; }); return s; }
  /* Add one import (the adapter's byDate).  Fields the new file does not carry keep their older value for that day. */
  function mergeDays(store, byDate, nowIso) {
    var out = readStore(store || emptyStore()), n = 0, added = 0;
    Object.keys(isObj(byDate) ? byDate : {}).forEach(function (k) {
      if (!realDay(k) || !own(byDate, k)) return; var c = cleanDay(byDate[k], nowIso); if (!c) return;
      var old = own(out.days, k) ? out.days[k] : null; if (!old) added++;
      var merged = Object.assign({}, old || {}, c); merged.at = nowIso; out.days[k] = merged; n++;
    });
    out.updated_at = nowIso; delete out.bad;
    return { store: prune(out), days: n, added: added };
  }
  function mergeStores(a, b) {
    if (!a) return b ? readStore(b) : null; if (!b) return readStore(a);
    var x = readStore(a), y = readStore(b), out = emptyStore();
    Object.keys(x.days).concat(Object.keys(y.days)).forEach(function (k) {
      var p = own(x.days, k) ? x.days[k] : null, q = own(y.days, k) ? y.days[k] : null; out.days[k] = !q ? p : !p ? q : (Date.parse(q.at) > Date.parse(p.at) ? q : p);
    });
    out.updated_at = [x.updated_at, y.updated_at].filter(Boolean).sort().pop() || null;
    return prune(out);
  }
  function byDate(store) { var o = nmap(); if (!store) return o; Object.keys(store.days).forEach(function (k) { if (realDay(k)) o[k] = store.days[k]; }); return o; }
  function sameStore(a, b) { return JSON.stringify(a && a.days) === JSON.stringify(b && b.days); }
  var api = { fromHealthAutoExport: fromHealthAutoExport, sleepQuality: sleepQuality, emptyStore: emptyStore, readStore: readStore, mergeDays: mergeDays, mergeStores: mergeStores, byDate: byDate, sameStore: sameStore, realDay: realDay, FIELDS: FIELDS, BOUNDS: BOUNDS, MAX_DAYS: MAX_DAYS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else { root.DASH = root.DASH || {}; root.DASH.ihealth = api; }
})(typeof window !== 'undefined' ? window : globalThis);
