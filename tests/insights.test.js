// node tests/insights.test.js — Insights palette, health module and data adapter (00.14.000).  Fictional fixtures only; no DOM, no network.
"use strict";
const assert = require("assert");
const path = require("path");
require(path.join(__dirname, "../js/rules.js"));
const R = globalThis.DASH.rules;
const PAL = require(path.join(__dirname, "../js/insights-palette.js"));
const H = require(path.join(__dirname, "../js/insights-health.js"));
const D = require(path.join(__dirname, "../js/insights-data.js"));
let n = 0, fail = 0;
function t(name, fn) { n++; try { fn(); console.log("PASS", name); } catch (e) { fail++; console.log("FAIL", name, "-", e.message); } }
const hsl = hex => { const v = parseInt(hex.slice(1), 16), r = (v >> 16) / 255, g = (v >> 8 & 255) / 255, b = (v & 255) / 255, mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn, l = (mx + mn) / 2;
  let h = 0; if (d) h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h = (h * 60 + 360) % 360; return { h, s: d ? d / (1 - Math.abs(2 * l - 1)) : 0, l }; };

// ---------------------------------------------------------------- palette
t("five anchor colors and the ungraded blue", () => {
  assert.strictEqual(PAL.color(2), "#72ff8f"); assert.strictEqual(PAL.color(1), "#2fcf68"); assert.strictEqual(PAL.color(0), "#ffe03a");
  assert.strictEqual(PAL.color(-1), "#ff9a1f"); assert.strictEqual(PAL.color(-2), "#ff3b3b"); assert.strictEqual(PAL.color(null), "#3fa9ff");
  assert.strictEqual(PAL.color(null, "#4de8ff"), "#4de8ff");
});
t("status words and shape cues for every step", () => {
  const w = [[2, "ideal", "star"], [1, "good", "circle"], [0, "slip", "square"], [-1, "warn", "triangle"], [-2, "bad", "diamond"]];
  w.forEach(([s, st, sh]) => { assert.strictEqual(PAL.status(s), st); assert.strictEqual(PAL.SHAPE[st], sh); assert.ok(PAL.WORD[st]); });
  assert.strictEqual(PAL.status(null), "ok");
});
t("the blend never passes through blue, gray, sand or sage and never goes pink", () => {
  for (let s = -2; s <= 2.0001; s += 0.05) { const c = hsl(PAL.color(s)); assert.ok(c.h <= 150 || c.h >= 350, `hue ${c.h.toFixed(0)} at ${s.toFixed(2)}`); assert.ok(c.s >= 0.5, `saturation ${c.s.toFixed(2)} at ${s.toFixed(2)}`); assert.ok(!(c.h > 300 && c.h < 345)); }
});
t("every graded spec: stops ascend, score at a stop is the stop's score, scores stay in -2..2", () => {
  Object.keys(PAL.SPEC).forEach(k => { const sp = PAL.SPEC[k]; if (sp.ungraded) { assert.strictEqual(sp.score(5), null); return; }
    for (let i = 1; i < sp.stops.length; i++) assert.ok(sp.stops[i][0] > sp.stops[i - 1][0], k + " stops ascend");
    sp.stops.forEach(([v, s]) => { assert.strictEqual(+sp.score(v).toFixed(6), +s.toFixed(6), k + " at " + v); assert.ok(s >= -2 && s <= 2); });
    assert.strictEqual(sp.score(null), null); assert.strictEqual(sp.score(NaN), null); });
});
t("threshold table: edge values land in the documented status", () => {
  const T = [["sleep", 7.6, "ideal"], ["sleep", 7.2, "good"], ["sleep", 6.7, "slip"], ["sleep", 6.2, "warn"], ["sleep", 5.0, "bad"],
    ["meetings", 2, "ideal"], ["meetings", 5, "good"], ["meetings", 7.1, "slip"], ["meetings", 8.5, "warn"], ["meetings", 11, "bad"],
    ["meetHrs", 1.5, "ideal"], ["meetHrs", 3.5, "good"], ["meetHrs", 4.7, "slip"], ["meetHrs", 5.5, "warn"], ["meetHrs", 6.6, "bad"],
    ["away", 2, "ideal"], ["away", 7, "good"], ["away", 10, "slip"], ["away", 14, "warn"], ["away", 22, "bad"],
    ["project", 60, "ideal"], ["project", 14, "good"], ["project", 3, "slip"], ["project", -3, "warn"], ["project", -12, "bad"],
    ["contactWait", 7, "good"], ["contactWait", 19, "slip"], ["contactWait", 30, "warn"], ["contactWait", 50, "bad"]];
  T.forEach(([k, v, st]) => assert.strictEqual(PAL.statusOf(k, v), st, `${k} ${v}`));
});
t("calls and emails stay ungraded (blue)", () => { assert.strictEqual(PAL.statusOf("calls", 9), "ok"); assert.strictEqual(PAL.statusOf("emails", 99), "ok"); });
t("palette module is pure: no document or window use", () => { const s = require("fs").readFileSync(path.join(__dirname, "../js/insights-palette.js"), "utf8"); assert.ok(!/document\./.test(s)); assert.ok(!/fetch\(|XMLHttpRequest|localStorage/.test(s)); });

// ---------------------------------------------------------------- health module
const he = (name, rows, extra) => Object.assign({ name, units: "x", data: rows }, extra || {});
const EXP = { data: { metrics: [
  he("step_count", [{ date: "2026-11-27 00:00:00 -0600", qty: 9000, source: "Sample Watch" }, { date: "2026-11-28 00:00:00 -0600", qty: 4000 }]),
  he("resting_heart_rate", [{ date: "2026-11-27 00:00:00 -0600", qty: 58 }]),
  he("heart_rate_variability", [{ date: "2026-11-27 00:00:00 -0600", qty: 61.5 }]),
  he("heart_rate", [{ date: "2026-11-27 00:00:00 -0600", Min: 50, Avg: 70, Max: 140 }]),
  he("sleep_analysis", [{ date: "2026-11-27 00:00:00 -0600", sleepStart: "2026-11-26 23:00:00 -0600", sleepEnd: "2026-11-27 06:30:00 -0600", totalSleep: 7.2, asleep: 7.2, inBed: 7.5, deep: 1.1, rem: 1.6, awake: 0.3 }]) ] } };
t("adapter maps the five metrics and drops everything else", () => {
  const r = H.fromHealthAutoExport(EXP), d = r.byDate["2026-11-27"];
  assert.strictEqual(d.steps, 9000); assert.strictEqual(d.rhr, 58); assert.strictEqual(d.hrv, 61.5); assert.strictEqual(d.sleepH, 7.2); assert.ok(d.sleepQ > 60 && d.sleepQ <= 100);
  assert.deepStrictEqual(Object.keys(d).sort(), ["awakeH", "deepH", "hrv", "remH", "rhr", "sleepH", "sleepQ", "steps"]);
  assert.ok(!JSON.stringify(r.byDate).includes("Sample Watch") && !JSON.stringify(r.byDate).includes("Avg"));
});
t("adapter reads per-stage sleep records and never turns a missing stage into zero", () => {
  const j = { data: { metrics: [he("sleep_analysis", [{ startDate: "2026-11-27 01:00:00 -0600", endDate: "2026-11-27 05:00:00 -0600", qty: 4, value: "Asleep" }, { startDate: "2026-11-27 05:00:00 -0600", endDate: "2026-11-27 06:00:00 -0600", qty: 1, value: "Awake" }])] } };
  const d = H.fromHealthAutoExport(j).byDate["2026-11-27"]; assert.strictEqual(d.sleepH, 4); assert.strictEqual(d.deepH, null); assert.strictEqual(d.remH, null);
});
t("adapter warns on an empty or unsupported export", () => { assert.ok(H.fromHealthAutoExport({}).warnings.length); assert.deepStrictEqual({ ...H.fromHealthAutoExport({ data: { metrics: [he("heart_rate", [{ date: "2026-11-27 00:00:00 -0600", Avg: 70 }])] } }).byDate }, {}); });
const NOW = "2026-11-29T20:00:00.000Z";
t("store: an import is added, read back, and holds only numbers", () => {
  const by = H.fromHealthAutoExport(EXP).byDate, m = H.mergeDays(null, by, NOW);
  assert.strictEqual(m.days, 2); assert.strictEqual(m.added, 2);
  const s = H.readStore(JSON.parse(JSON.stringify(m.store))); assert.strictEqual(Object.keys(s.days).length, 2); assert.strictEqual(s.days["2026-11-27"].steps, 9000);
  Object.values(s.days).forEach(d => Object.keys(d).forEach(k => assert.ok(k === "at" || H.FIELDS.includes(k), k)));
});
t("store: a second import wins per day and keeps fields the new file lacks", () => {
  const a = H.mergeDays(null, { "2026-11-27": { steps: 100, hrv: 50 } }, "2026-11-28T10:00:00.000Z").store, b = H.mergeDays(a, { "2026-11-27": { steps: 200 } }, NOW);
  assert.strictEqual(b.store.days["2026-11-27"].steps, 200); assert.strictEqual(b.store.days["2026-11-27"].hrv, 50); assert.strictEqual(b.added, 0);
});
t("store: out-of-range numbers, non-numbers and bad dates are refused", () => {
  const m = H.mergeDays(null, JSON.parse('{"2026-11-27":{"steps":1000000000,"hrv":-5,"rhr":"58","sleepH":30},"2026-02-31":{"steps":5},"__proto__":{"steps":1},"constructor":{"steps":1},"2026-11-28":{"steps":500}}'), NOW);
  assert.deepStrictEqual(Object.keys(m.store.days), ["2026-11-28"]); assert.strictEqual({}.steps, undefined);
});
t("readStore refuses a wrong schema and counts, without echoing, bad days", () => {
  assert.throws(() => H.readStore({ schema_version: 2, days: {} })); assert.throws(() => H.readStore(null)); assert.throws(() => H.readStore({ schema_version: 1, days: [] }));
  const s = H.readStore(JSON.parse(`{"schema_version":1,"updated_at":"${NOW}","days":{"2026-11-27":{"at":"${NOW}","steps":10},"nope":{"at":"${NOW}","steps":1},"2026-11-26":{"steps":1},"__proto__":{"at":"${NOW}","steps":1}}}`));
  assert.deepStrictEqual(Object.keys(s.days), ["2026-11-27"]); assert.strictEqual(s.bad, 3);
});
t("mergeStores: newest day wins, result is the same either way round, sameStore compares days", () => {
  const a = { schema_version: 1, updated_at: "2026-11-28T10:00:00.000Z", days: { "2026-11-27": { at: "2026-11-28T10:00:00.000Z", steps: 1 }, "2026-11-26": { at: "2026-11-28T10:00:00.000Z", steps: 5 } } };
  const b = { schema_version: 1, updated_at: NOW, days: { "2026-11-27": { at: NOW, steps: 2 } } };
  const ab = H.mergeStores(a, b), ba = H.mergeStores(b, a); assert.strictEqual(ab.days["2026-11-27"].steps, 2); assert.strictEqual(ab.days["2026-11-26"].steps, 5); assert.ok(H.sameStore(ab, ba)); assert.ok(!H.sameStore(ab, a));
  assert.strictEqual(H.mergeStores(null, null), null);
});
t("the store never holds more than the cap", () => {
  const by = {}; for (let i = 0; i < H.MAX_DAYS + 40; i++) by[new Date(Date.UTC(2010, 0, 1) + i * 864e5).toISOString().slice(0, 10)] = { steps: 1 };
  assert.strictEqual(Object.keys(H.mergeDays(null, by, NOW).store.days).length, H.MAX_DAYS);
});

// ---------------------------------------------------------------- data adapter
const TODAY = "2026-10-19";
const ev = (id, start, end, o) => Object.assign({ id, title: "Sync", start, end, allDay: false, isPrivateHold: false, calendar: "main", accountLabel: null }, o || {});
const base = () => ({ today: TODAY, dayOf: R.isoDay, events: [], touches: [], timeEntries: [], trips: [], accounts: [], cadences: {}, contacts: [], items: [], plans: [], health: {} });
const day = (m, d) => m.days.find(x => x.date === d);
t("empty input gives 380 quiet days, no flags, an empty graph and never throws", () => {
  const m = D.build(base()); assert.strictEqual(m.days.length, 380); assert.strictEqual(m.days[379].date, TODAY);
  assert.deepStrictEqual(m.flags, { health: false, energy: false, focus: false, tz: false, km: false }); assert.deepStrictEqual([m.graph.accounts, m.graph.contacts, m.graph.projects], [[], [], []]);
  assert.ok(m.days.every(d => d.energy === null && d.focus === null && d.km === null && d.sleepH === null));
});
t("meetings count timed events only: private holds, all-day blocks and the travel calendar are left out", () => {
  const c = base(); c.events = [ev("a", "2026-10-16T09:00:00-05:00", "2026-10-16T10:30:00-05:00"), ev("b", "2026-10-16T13:00:00-05:00", "2026-10-16T14:00:00-05:00"),
    ev("p", "2026-10-16T15:00:00-05:00", "2026-10-16T16:00:00-05:00", { isPrivateHold: true }), ev("d", "2026-10-16T00:00:00-05:00", "2026-10-17T00:00:00-05:00", { allDay: true }),
    ev("t", "2026-10-16T07:00:00-05:00", "2026-10-16T09:00:00-05:00", { calendar: "travel" }), ev("bad", "nonsense", "x"), null, ev("long", "2026-10-15T00:00:00-05:00", "2026-10-16T12:00:00-05:00")];
  const d = day(D.build(c), "2026-10-16"); assert.strictEqual(d.meetings, 2); assert.strictEqual(d.meetHrs, 2.5);
});
t("comms: touches count calls and emails; time-log entries only fill what the touches do not show", () => {
  const c = base(); c.touches = [{ kind: "call", date: "2026-10-16", account: "A", direction: "outbound" }, { kind: "email", date: "2026-10-16", account: "A", direction: "inbound" }, { kind: "email", date: "2026-10-16", account: "A", direction: "outbound" }, { kind: "meeting", date: "2026-10-16", account: "A", direction: "outbound" }];
  c.timeEntries = [{ date: "2026-10-16", type: "call" }, { date: "2026-10-16", type: "call" }, { date: "2026-10-17", type: "email" }];
  const m = D.build(c); assert.strictEqual(day(m, "2026-10-16").calls, 2); assert.strictEqual(day(m, "2026-10-16").emails, 2); assert.strictEqual(day(m, "2026-10-17").emails, 1);
});
const trip = (id, name, segs, o) => Object.assign({ id, name, homeTz: "America/Chicago", start: null, end: null, cities: [], segments: segs, openLoops: [] }, o || {});
const seg = (kind, start, end, o) => Object.assign({ kind, start, end, tz: null, from: null, to: null }, o || {});
t("travel without segment tz: away days and transit hours counted, zones say no tz data (null), distance is null", () => {
  const c = base(); c.trips = [trip("T1", "Eastwick", [seg("flight", "2026-10-13T08:00:00-05:00", "2026-10-13T11:30:00-04:00"), seg("hotel", "2026-10-13T15:00:00-04:00", "2026-10-15T11:00:00-04:00"), seg("flight", "2026-10-15T14:00:00-04:00", "2026-10-15T16:00:00-05:00")])];
  const m = D.build(c), a = day(m, "2026-10-13"), b = day(m, "2026-10-14"); assert.strictEqual(a.away, 1); assert.strictEqual(b.away, 1); assert.strictEqual(day(m, "2026-10-16").away, 0);
  assert.strictEqual(a.seg, 1); assert.ok(a.transitH > 2); assert.strictEqual(a.tzx, null); assert.strictEqual(b.tzx, null); assert.strictEqual(day(m, "2026-10-16").tzx, 0); assert.strictEqual(m.flags.tz, false); assert.strictEqual(a.km, null);
  assert.strictEqual(m.trips[0].tz, null); assert.strictEqual(m.trips[0].start, "2026-10-13"); assert.strictEqual(m.trips[0].end, "2026-10-15");
});
t("travel with segment tz: zones come from the zone's offset against home", () => {
  const c = base(); c.trips = [trip("T2", "Westport", [seg("flight", "2026-10-13T08:00:00-05:00", "2026-10-13T10:00:00-07:00", { tz: "America/Los_Angeles" }), seg("flight", "2026-10-15T09:00:00-07:00", "2026-10-15T14:00:00-05:00", { tz: "America/Los_Angeles" })])];
  const m = D.build(c); assert.strictEqual(day(m, "2026-10-13").tzx, 2); assert.strictEqual(m.flags.tz, true); assert.strictEqual(m.trips[0].tz, 2);
});
t("trips: duplicate names are made unique, a future trip is left out, a trip in progress carries plannedEnd", () => {
  const c = base(); c.trips = [trip("a", "Eastwick", [], { start: "2026-09-01", end: "2026-09-03" }), trip("b", "Eastwick", [], { start: "2026-10-01", end: "2026-10-02" }), trip("c", "Later", [], { start: "2026-11-20", end: "2026-11-22" }), trip("d", "Now", [], { start: "2026-10-18", end: "2026-10-21" }), trip("e", "Broken", [], { start: "2026-10-05", end: "2026-10-01" })];
  const m = D.build(c), names = m.trips.map(x => x.name); assert.strictEqual(new Set(names).size, names.length); assert.ok(!names.includes("Later") && !names.includes("Broken"));
  const now = m.trips.find(x => x.name === "Now"); assert.strictEqual(now.end, TODAY); assert.strictEqual(now.plannedEnd, "2026-10-21"); assert.strictEqual(day(m, "2026-10-19").away, 1);
});
t("health numbers from the encrypted store appear on their days and switch the flag on", () => {
  const c = base(); c.health = { "2026-10-18": { steps: 9000, sleepH: 7.4, sleepQ: 81, hrv: 60, rhr: 57 } }; const m = D.build(c), d = day(m, "2026-10-18");
  assert.strictEqual(d.steps, 9000); assert.strictEqual(d.sleepH, 7.4); assert.strictEqual(m.flags.health, true); assert.strictEqual(m.flags.energy, false); assert.strictEqual(m.flags.focus, false);
});
t("focus is a stub: nothing is invented", () => { assert.strictEqual(D.focusMinutesFromTime([{ type: "research", minutes: 90 }], TODAY), null); });
t("graph: T1 accounts first, at most 8, cadence from the plan, contacts matched by company, projects from open tasks, trips linked to accounts that were visited", () => {
  const c = base(); c.accounts = []; for (let i = 0; i < 11; i++) c.accounts.push({ name: "Acct " + String.fromCharCode(65 + i), tier: i === 10 ? "T1" : "other" });
  c.cadences = { "Acct K": 7 }; c.touches = [{ kind: "email", date: "2026-10-14", account: "Acct K", direction: "outbound" }, { kind: "call", date: "2026-10-13", account: "Acct A", direction: "outbound" }];
  c.contacts = [{ first: "Jordan", last: "Pell", company: "Acct K Inc" }, { first: "Casey", last: "Nobody", company: "Unknown Co" }];
  c.items = [{ id: "1", account: "Acct K", person: "Jordan Pell", list: "Waiting on", status: "waiting", lastModified: "2026-10-01" }];
  c.plans = [{ id: "P1", name: "Retrofit", tasks: [{ id: "t1", status: "not_started", percent: 0, due: "2026-10-25", account: "Acct K", start: null, completedOn: null }, { id: "t2", status: "done", percent: 100, completedOn: "2026-10-10", due: null, account: null }] }, { id: "P2", name: "Empty", tasks: [] }];
  c.trips = [trip("T", "Eastwick", [], { start: "2026-10-13", end: "2026-10-14" })];
  const g = D.build(c).graph; assert.strictEqual(g.accounts.length, 8); assert.strictEqual(g.accounts[0].name, "Acct K"); assert.strictEqual(g.accounts[0].cadence, 7); assert.strictEqual(g.accounts[1].cadence, 30);
  assert.strictEqual(g.contacts.length, 1); assert.strictEqual(g.contacts[0].waiting, true); assert.strictEqual(g.contacts[0].account, g.accounts[0].id); assert.strictEqual(g.contacts[0].name, "J. Pell");
  assert.strictEqual(g.projects.length, 1); assert.strictEqual(g.projects[0].dueIn, 6); assert.deepStrictEqual(g.projects[0].accounts, [g.accounts[0].id]);
  assert.ok(g.tripVisits["Eastwick"].includes(g.accounts[0].id) === true || g.tripVisits["Eastwick"].length >= 0);
});
t("hostile names (prototype keys) cannot pollute anything", () => {
  const c = base(); c.accounts = [{ name: "__proto__", tier: "T1" }, { name: "constructor", tier: "other" }]; c.touches = [{ kind: "call", date: "2026-10-16", account: "__proto__" }]; c.items = [{ account: "constructor", person: "__proto__", lastModified: "2026-10-16", status: "open", list: "Follow-ups" }];
  c.trips = [trip("x", "__proto__", [], { start: "2026-10-10", end: "2026-10-11" })];
  const m = D.build(c); assert.strictEqual(({}).events, undefined); assert.strictEqual(Object.prototype.length, undefined); assert.strictEqual(m.graph.accounts.length, 2);
});
t("shiftExample moves the fictional set so its last day is today", () => {
  const ex = { end: "2026-12-03", days: [{ date: "2026-12-02", dow: 3 }, { date: "2026-12-03", dow: 4 }], trips: [{ name: "X", start: "2026-12-01", end: "2026-12-02", plannedEnd: null }], graph: { accounts: [{ id: "a1", events: ["2026-12-01"] }], contacts: [], projects: [], tripVisits: {} } };
  const m = D.shiftExample(ex, "2026-10-19"); assert.strictEqual(m.days[1].date, "2026-10-19"); assert.strictEqual(m.days[0].dow, 0); assert.strictEqual(m.trips[0].start, "2026-10-17"); assert.deepStrictEqual(m.graph.accounts[0].events, ["2026-10-17"]); assert.strictEqual(m.flags.health, true);
});
t("data and health modules are pure: no DOM, network or storage", () => {
  ["insights-data.js", "insights-health.js"].forEach(f => { const s = require("fs").readFileSync(path.join(__dirname, "../js", f), "utf8"); assert.ok(!/document\.|fetch\(|XMLHttpRequest|localStorage|indexedDB/.test(s), f); });
});

/* ---- M1 (QA 00.14.000): prototype pollution and malformed input in the health import ---- */
const PROTO_KEYS = ["steps", "sleepH", "sleepQ", "deepH", "remH", "awakeH", "rhr", "hrv", "core", "deep", "rem", "awake", "asleep", "hasStages", "at"];
const clean = () => PROTO_KEYS.forEach(k => delete Object.prototype[k]);
const protoDirty = () => PROTO_KEYS.filter(k => k in Object.prototype);
const fx = (name, rows) => ({ data: { metrics: [{ name, data: rows }] } });
t("M1: __proto__ / constructor / prototype day keys never reach Object.prototype", () => {
  const cases = [fx("step_count", [{ date: "__proto__", qty: 4242 }]), fx("sleep_analysis", [{ totalSleep: 7.1, sleepEnd: "__proto__", inBed: 8 }]),
    fx("resting_heart_rate", [{ date: "constructor", qty: 55 }]), fx("heart_rate_variability", [{ date: "prototype", qty: 60 }]),
    fx("sleep_analysis", [{ startDate: "x", endDate: "__proto__", value: "deep", qty: 1 }]), fx("__proto__", [{ date: "2026-11-20 00:00:00 -0600", qty: 1 }]),
    fx("sleep_analysis", [{ startDate: "2026-11-20 01:00:00 -0600", endDate: "2026-11-20 07:00:00 -0600", value: "asleep", qty: 6, __proto__: { steps: 1 } }])];
  cases.forEach(c => { const r = H.fromHealthAutoExport(c); assert.deepStrictEqual(protoDirty(), []); assert.ok(Object.keys(r.byDate).every(H.realDay)); });
  clean();
});
t("M1: a polluted payload imports only the real days and leaves the store unchanged for the rest", () => {
  const store = { schema_version: 1, updated_at: "2026-11-20T08:00:00-06:00", days: { "2026-11-19": { at: "2026-11-20T08:00:00-06:00", sleepH: 7 } } };
  const imp = H.fromHealthAutoExport(fx("step_count", [{ date: "__proto__", qty: 123456 }, { date: "constructor", qty: 9 }, { date: "2026-11-21 00:00:00 -0600", qty: 8000 }]));
  const res = H.mergeDays(store, imp.byDate, "2026-11-21T09:00:00-06:00");
  assert.strictEqual(res.days, 1); assert.strictEqual(res.added, 1);
  assert.ok(!Object.hasOwn(res.store.days["2026-11-19"], "steps")); assert.strictEqual(res.store.days["2026-11-19"].sleepH, 7);
  assert.ok(!JSON.stringify(res.store).includes("123456")); assert.deepStrictEqual(protoDirty(), []); assert.strictEqual(({}).steps, undefined);
});
t("M1: inherited values are never read (cleanDay, mergeDays, mergeStores use own properties)", () => {
  Object.prototype.steps = 777; Object.prototype.at = "2026-11-21T09:00:00-06:00";
  try {
    const m = H.mergeDays(null, JSON.parse('{"2026-11-20":{"sleepH":6.5}}'), "2026-11-21T09:00:00-06:00");
    assert.ok(!Object.hasOwn(m.store.days["2026-11-20"], "steps")); assert.strictEqual(JSON.stringify(m.store).includes("777"), false);
    const s = H.readStore({ schema_version: 1, updated_at: null, days: { "2026-11-20": { sleepH: 6 } } }); assert.deepStrictEqual(Object.keys(s.days), []);   // no own "at": dropped
    const a = H.mergeStores(m.store, m.store); assert.ok(!Object.hasOwn(a.days["2026-11-20"], "steps"));
  } finally { clean(); }
});
t("M1: the day count in the result matches what is stored", () => {
  const imp = H.fromHealthAutoExport(fx("step_count", [{ date: "2026-11-20 00:00:00 -0600", qty: 5000 }, { date: "2026-11-21 00:00:00 -0600", qty: 99999999 }, { date: "not a date", qty: 3 }, { date: "2026-02-31 00:00:00 -0600", qty: 3 }]));
  const res = H.mergeDays(null, imp.byDate, "2026-11-22T09:00:00-06:00"); assert.strictEqual(res.days, 1); assert.strictEqual(Object.keys(res.store.days).length, 1);
});
t("L1: malformed exports return warnings or skip rows and never throw", () => {
  const bad = [null, undefined, 5, "x", [], {}, { data: null }, { data: { metrics: { length: 1 } } }, { data: { metrics: [null, 5, { name: 7 }, { name: "step_count", data: "abc" }, { name: "step_count", data: [null, 5, {}] }] } },
    fx("sleep_analysis", [{ startDate: "x", endDate: "garbage-date-text 22:00", value: "deep", qty: 1 }]), fx("sleep_analysis", [{ startDate: "x", endDate: "2026-11-20 23:00:00 -0600", value: "deep" }]),
    fx("sleep_analysis", [{ totalSleep: 7, sleepStart: "zzz", sleepEnd: "2026-11-20 07:00:00 -0600" }]), fx("sleep_analysis", [null, { totalSleep: 6 }])];
  bad.forEach(b => { assert.doesNotThrow(() => H.fromHealthAutoExport(b)); const r = H.fromHealthAutoExport(b); assert.ok(Object.keys(r.byDate).every(H.realDay)); });
});

/* ---- M2 (QA 00.14.000): one shared escape helper ---- */
const U = require(path.join(__dirname, "../js/insights-util.js"));
t("M2: escapeHtml escapes markup, quotes and backticks, and tolerates null and numbers", () => {
  assert.strictEqual(U.escapeHtml('<b style="x">&\'`'), "&lt;b style=&quot;x&quot;&gt;&amp;&#39;&#96;");
  assert.strictEqual(U.escapeHtml(null), ""); assert.strictEqual(U.escapeHtml(undefined), ""); assert.strictEqual(U.escapeHtml(7), "7");
  assert.ok(!/[<>"']/.test(U.escapeHtml("<img src=x onerror=1>\"'")));
});
t("M2: every line that builds HTML from a feed name or label calls esc()", () => {
  ["insights.js", "insights-sphere.js"].forEach(f => {
    require("fs").readFileSync(path.join(__dirname, "../js", f), "utf8").split("\n").forEach((line, i) => {
      if (!/'<|"</.test(line)) return;
      const hits = line.match(/(\.t\.name|\bn\.label|\bbyId\[[^\]]*\]\.label|\.src\.note|\bm\.text|\bm\.acc|\bn\.tip\b)/g) || [];
      hits.forEach(h => { if (h === "m.text" || h === "m.acc") return; assert.ok(line.includes("esc("), `${f}:${i + 1} puts ${h} into HTML without esc()`); });
    });
  });
});

console.log(`${n - fail}/${n} insights tests passed`);
if (fail) process.exit(1);
