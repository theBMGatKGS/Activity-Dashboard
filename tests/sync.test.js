// Unit tests for js/sync.js (00.02 two-machine sync). Fictional data only. Run: node tests/sync.test.js
"use strict";
const path = require("path"); require(path.join(__dirname, "../js/sync.js")); require(path.join(__dirname, "../js/rules.js"));
const Y = globalThis.DASH.sync; let pass = 0, fail = 0;
function check(c, msg) { if (c) { pass++; console.log("PASS " + msg); } else { fail++; console.log("FAIL " + msg); } }
const empty = () => ({ entries: [], removedCal: [], domainMap: {} });
const view = evs => Y.materialize(Y.fold(evs));
const E = (id, min, extra) => Object.assign({ id, date: "2026-10-19", minutes: min, audience: "Owner/operator", subject: "Account strategy", source: "manual", confirmed: true }, extra || {});
const T0 = Date.parse("2026-10-19T14:00:00Z");
// Machine helper: keeps its own events, sees others' only after "OneDrive sync".
function machine(name) {
  return { name, own: [], seen: [], all() { return this.own.concat(this.seen); },
    edit(fn, at) { const prev = view(this.all()), next = JSON.parse(JSON.stringify(prev)); fn(next); this.own.push(...Y.diff(prev, next, name, at)); },
    file() { return Y.serialize(name, this.own, new Date().toISOString()); } };
}
const totals = v => v.entries.reduce((a, e) => a + e.minutes, 0);

// S1 two machines edit concurrently while offline, then merge -> identical results
{
  const mac = machine("mac"), pc = machine("workpc");
  const seed = Y.diff(empty(), { entries: [E("cal:CAL-1", 30, { source: "calendar", eventId: "CAL-1" })], removedCal: [], domainMap: {} }, "mac", T0);
  mac.own.push(...seed); pc.seen.push(...Y.parseTimeFile(mac.file(), "time-mac.json").events);
  mac.edit(v => { v.entries.push(E("m1", 30)); v.entries = v.entries.filter(e => e.id !== "cal:CAL-1"); }, T0 + 60e3);   // mac removes the meeting
  pc.edit(v => { v.entries.push(E("p1", 15)); v.entries.find(e => e.id === "cal:CAL-1").minutes = 45; }, T0 + 120e3);   // later, pc adjusts it
  pc.edit(v => { v.domainMap["acme.example"] = "Integrator/partner"; }, T0 + 130e3);
  // OneDrive syncs both files
  const macFile = Y.parseTimeFile(mac.file(), "time-mac.json"), pcFile = Y.parseTimeFile(pc.file(), "time-workpc.json");
  check(!macFile.bad && !pcFile.bad && macFile.machine === "mac", "S1 time files parse");
  mac.seen = pcFile.events; pc.seen = macFile.events;
  const a = view(mac.all()), b = view(pc.all());
  check(JSON.stringify(a) === JSON.stringify(b), "S1 both machines compute the identical merged state");
  check(totals(a) === 30 + 15 + 45 && totals(a) === totals(b), `S1 identical totals (${totals(a)} = ${totals(b)} min)`);
  check(a.entries.find(e => e.id === "cal:CAL-1").minutes === 45, "S1 last writer wins: later adjust beats earlier removal");
  check(a.domainMap["acme.example"] === "Integrator/partner", "S1 learned audience mapping syncs");
  check(JSON.parse(mac.file()).events.every(e => e.machine === "mac"), "S1 a machine's file holds only its own events");
  // removal after the edit wins again and becomes a tombstone
  mac.edit(v => { v.entries = v.entries.filter(e => e.id !== "cal:CAL-1"); }, T0 + 200e3);
  pc.seen = Y.parseTimeFile(mac.file(), "time-mac.json").events;
  check(view(pc.all()).removedCal.includes("CAL-1") && JSON.stringify(view(pc.all())) === JSON.stringify(view(mac.all().concat(pc.own))), "S1 later removal wins and is a tombstone on both");
}
// S2 tiebreak: identical timestamps -> machine name decides, same on every machine; order of files doesn't matter
{
  const ts = "2026-10-19T15:00:00.000Z";
  const ea = { eid: "mac.1", ts, machine: "mac", op: "upsert", id: "x", data: { minutes: 10 } };
  const eb = { eid: "workpc.1", ts, machine: "workpc", op: "upsert", id: "x", data: { minutes: 20 } };
  const v1 = view([ea, eb]), v2 = view([eb, ea]);
  check(v1.entries[0].minutes === 20 && JSON.stringify(v1) === JSON.stringify(v2), "S2 same timestamp: machine name tiebreak (workpc > mac), order-independent");
  // random permutations of a bigger log give the same result
  const evs = []; for (let i = 0; i < 60; i++) evs.push({ eid: `m${i % 3}.${i}`, ts: new Date(T0 + (i % 7) * 1000).toISOString(), machine: ["mac", "workpc", "spare"][i % 3], op: i % 5 === 0 ? "remove" : "upsert", id: "e" + (i % 9), data: { minutes: i } });
  const ref = JSON.stringify(view(evs)); let same = true;
  for (let k = 0; k < 20; k++) { const p = evs.slice().sort(() => Math.random() - 0.5); if (JSON.stringify(view(p)) !== ref) same = false; }
  check(same, "S2 20 random orderings fold to the identical state");
}
// S3 OneDrive conflict copies: merged, no duplicates; own conflict copy gets absorbed into own file
{
  const mac = machine("mac");
  mac.edit(v => v.entries.push(E("a", 10)), T0); const older = mac.file();
  mac.edit(v => v.entries.push(E("b", 20)), T0 + 1000);
  const files = { "time-mac.json": mac.file(), "time-mac-Laptop2.json": older, "time-mac (1).json": older };
  check(Object.keys(files).every(Y.isTimeFile) && !Y.isTimeFile("notebook-log.js") && !Y.isTimeFile("time-mac.json.tmp"), "S3 conflict-copy names are recognised as time files");
  const all = [].concat(...Object.entries(files).map(([n, t]) => Y.parseTimeFile(t, n).events));
  const v = view(all);
  check(v.entries.length === 2 && totals(v) === 30 && Y.dedupe(all).length === 2, "S3 conflict copies merge with no duplicates");
  // a conflict copy that has an event the main file lost (OneDrive kept the other side): it still counts, and is re-absorbed
  const lost = Y.diff(view([]), { entries: [E("c", 5)], removedCal: [], domainMap: {} }, "mac", T0 + 2000);
  const cc = JSON.parse(older); cc.events.push(...lost);
  const all2 = all.concat(Y.parseTimeFile(JSON.stringify(cc), "time-mac-Laptop2.json").events);
  check(totals(view(all2)) === 35, "S3 event only in a conflict copy still counts");
  const rewritten = JSON.parse(Y.serialize("mac", all2, "2026-10-19T20:00:00Z"));
  check(rewritten.events.length === 3 && rewritten.machine === "mac", "S3 own file rewritten with conflict-copy events absorbed (3 unique)");
}
// S4 bad files never stop the merge
{
  check(Y.parseTimeFile("{oops", "time-x.json").bad.includes("not valid JSON"), "S4 broken JSON reported, not thrown");
  const p = Y.parseTimeFile(JSON.stringify({ kind: "dash-time-log", version: 1, machine: "mac", events: [{ eid: "1", ts: "x", machine: "mac", op: "upsert", id: "a", data: {} }, { eid: "2", ts: "2026-10-19T00:00:00Z", machine: "mac", op: "upsert", id: "a", data: { minutes: 1 } }] }), "time-mac.json");
  check(p.events.length === 1 && /1 invalid/.test(p.bad), "S4 invalid events skipped and reported");
  check(!Y.validMachine("mac-mini") && !Y.validMachine("Mac") && Y.validMachine("workpc") && Y.validMachine("mac2"), "S4 machine names: a-z/0-9 only (no hyphen, so conflict copies are unambiguous)");
}
// S5 automatic entries (calendar seed / notebook log) use an old fixed timestamp: a seed made late on the other machine can't undo a removal
{
  const mac = machine("mac"), pc = machine("workpc"), start = "2026-10-19T13:00:00.000Z";
  mac.edit(v => v.entries.push(E("cal:CAL-2", 30, { source: "calendar", eventId: "CAL-2" })), T0);
  mac.edit(v => { v.entries = []; }, T0 + 1000);                          // the user removes it on the Mac
  const prev = view([]); pc.own.push(...Y.diff(prev, { entries: [E("cal:CAL-2", 30, { source: "calendar", eventId: "CAL-2" })], removedCal: [], domainMap: {} }, "workpc", T0 + 9e6, () => start)); // pc seeds hours later
  const v = view(mac.own.concat(pc.own));
  check(v.removedCal.includes("CAL-2") && !v.entries.length, "S5 late automatic seed doesn't resurrect a removed meeting");
}
// S6 one-time migration of 00.01 local data
{
  const legacy = [E("i1", 30), E("cal:CAL-1", 60, { source: "calendar", eventId: "CAL-1", attended: true })];
  const evs = Y.migrationEvents(legacy, ["CAL-9"], { "contoso.example": "Integrator/partner", "acme.example": "Owner/operator" }, { "contoso.example": "Integrator/partner" }, "mac", T0);
  const v = view(evs);
  check(v.entries.length === 2 && totals(v) === 90 && v.removedCal.includes("CAL-9"), "S6 migration: entries + tombstones become this machine's events");
  check(Object.keys(v.domainMap).join() === "acme.example" && evs.every(e => e.machine === "mac"), "S6 migration: only learned (non-default) mappings, all on this machine");
  check(Y.migrationEvents([], [], null, null, "mac", T0).length === 0, "S6 migration of nothing writes nothing");
}

// ---- QA 00.02.000 review regressions (qa/0200/adv.js) ----
const EV = (eid, ts, machine, op, id, data, c) => Object.assign({ eid, ts, machine, op, id }, c !== undefined ? { c } : {}, op === "remove" ? {} : { data: data || { minutes: 30 } });
const st = evs => JSON.stringify(Y.materialize(Y.fold(evs)));
{ // adv 1a
  const evs = [EV("a", "2026-10-19T10:00:00.000Z", "mac", "upsert", "x", { minutes: 10 }), EV("b", "2026-10-19T10:00:00.000Z", "workpc", "upsert", "x", { minutes: 20 }), EV("c", "2026-10-19T09:00:00.000Z", "mac", "remove", "x"), EV("d", "2026-10-19T11:00:00.000Z", "workpc", "map", "acme.example", { audience: "Owner/operator" })];
  const perm = a => a.length < 2 ? [a] : a.flatMap((x, i) => perm([...a.slice(0, i), ...a.slice(i + 1)]).map(p => [x, ...p]));
  check(new Set(perm(evs).map(st)).size === 1, "QA 1a all 24 permutations give one state");
}
{ // adv 1b / F3b
  const c1 = EV("same", "2026-10-19T10:00:00.000Z", "mac", "upsert", "y", { minutes: 1 }), c2 = EV("same", "2026-10-19T10:00:00.000Z", "mac", "upsert", "y", { minutes: 99 });
  check(st([c1, c2]) === st([c2, c1]), "QA 1b / F3b same eid, different content: result independent of file order");
}
{ // adv 1c / 1d / 1e / F4
  const now = Date.parse("2026-10-19T12:00:00Z"), ids = [];
  for (let i = 0; i < 40; i++) ids.push(Y.diff({ entries: [] }, { entries: [{ id: "k" + i, minutes: i }] }, "mac", now)[0].eid);
  check(ids.every((e, i) => i === 0 || e > ids[i - 1]), "QA 1c / F4 40 eids in the same ms sort in creation order");
  const clk = Y.clock(); let p0 = { entries: [] }, seq = [];
  for (let i = 0; i < 37; i++) { const n = { entries: [{ id: "z", minutes: i }] }; seq.push(...Y.diff(p0, n, "mac", clk)); p0 = n; }
  check(Y.materialize(Y.fold(seq)).entries[0].minutes === 36, "QA 1d/1e 37 edits within one ms: the last one wins (logical counter)");
}
{ // adv 2a / F2a
  const rm = EV("r1", "2026-10-19T18:00:00.000Z", "mac", "remove", "cal:CAL-1");
  const mig = Y.migrationEvents([{ id: "cal:CAL-1", source: "calendar", eventId: "CAL-1", date: "2026-10-19", minutes: 30 }], [], {}, {}, "workpc", id => id === "CAL-1" ? "2026-10-19T08:00:00-05:00" : null);
  check(Y.materialize(Y.fold([rm, ...mig])).entries.length === 0 && mig[0].ts === "2026-10-19T13:00:00.000Z", "QA 2a / F2a workpc's later one-time move keeps the meeting's own time (unadjusted: the start, DG1); mac's removal stands");
  const mig2 = Y.migrationEvents([{ id: "cal:CAL-7", source: "calendar", eventId: "CAL-7", date: "2026-10-12", minutes: 30 }, { id: "i1760900000000ab", date: "2026-10-19", minutes: 5 }], ["CAL-9"], {}, {}, "mac", null);
  check(mig2.every(e => Date.parse(e.ts) < Date.parse("2026-10-20T00:00:00Z")) && mig2.find(e => e.id === "i1760900000000ab").ts === new Date(1760900000000).toISOString(), "F2a no migrated event is stamped now(); manual ids keep their creation time");
}
{ // adv 2d / F6
  const evs = [EV("a", "2026-10-19T10:00:00.000Z", "mac", "upsert", "x")];
  const forged = JSON.stringify({ kind: "dash-time-log", version: 1, machine: "mac", events: [EV("q", "2099-01-01T00:00:00.000Z", "zzz", "remove", "x")] });
  const p = Y.parseTimeFile(forged, "time-mac.json");
  check(p.events.length === 0 && /another machine/.test(p.bad) && Y.materialize(Y.fold(evs.concat(p.events))).entries.length === 1, "QA 2d / F6 an event whose machine doesn't match its file is ignored and reported");
  const cc = Y.parseTimeFile(JSON.stringify({ kind: "dash-time-log", version: 1, machine: "mac", events: [EV("m1", "2026-10-19T10:00:00.000Z", "mac", "upsert", "y"), EV("w1", "2026-10-19T10:00:00.000Z", "workpc", "upsert", "z")] }), "time-mac-the user’s MacBook Pro.json");
  check(cc.machine === "mac" && cc.events.length === 1 && cc.events[0].eid === "m1", "F6 a conflict copy maps to its base machine");
  const map = { "time-mac.json": "mac", "time-mac-Laptop2.json": "mac", "time-mac (1).json": "mac", "time-mac 2.json": "mac", "Time-Mac.JSON": "mac", "time-workpc-WORK-PC.json": "workpc", "time-mac.json (conflicted copy).json": "mac", "time-mac2.json": "mac2" };
  check(Object.entries(map).every(([n, m]) => Y.fileMachine(n) === m), "F6 base machine from every conflict-copy name");
}
{ // adv 3 / F3 clock skew
  const fast = EV("s1", "2026-10-19T12:00:00.000Z", "workpc", "upsert", "w", { minutes: 15 }, 0);   // workpc 2 h fast (real 10:00)
  const clk = Y.clock(); clk.observe([fast]);                                                       // mac has synced and seen it
  const prev = view([fast]), next = JSON.parse(JSON.stringify(prev)); next.entries[0].minutes = 45;
  const ed = Y.diff(prev, next, "mac", clk);                                                         // mac edits at its real 11:00 -> stamp after 12:00
  ed.forEach(e => { e.ts = e.ts; });
  check(Y.materialize(Y.fold([fast, ...ed])).entries[0].minutes === 45, "QA 3 / F3 a later edit after seeing a fast clock's stamp wins (hybrid clock)");
  check(Date.parse(ed[0].ts) >= Date.parse(fast.ts), "F3 new stamp = max(local clock, newest seen) with counter");
  check(Y.futureStamps([fast], Date.parse("2026-10-19T10:00:00Z")).length === 1 && Y.futureStamps([fast], Date.parse("2026-10-19T11:56:00Z")).length === 0, "F3 stamps > 5 min in the future are flagged (⚠ on the chip)");
}
{ // adv 3b / F3 UTC normalisation
  const a = EV("o", "2026-10-19T20:00:00-05:00", "mac", "upsert", "v", { minutes: 1 }), b2 = EV("p", "2026-10-19T23:00:00.000Z", "workpc", "upsert", "v", { minutes: 2 });
  check(Y.materialize(Y.fold([a, b2])).entries[0].minutes === 1, "QA 3b / F3 offset stamps normalised to UTC and ordered by real time");
  check(Y.dedupe([a])[0].ts === "2026-10-20T01:00:00.000Z" && !Y.validEvent(EV("n", "2026-10-19 20:00", "mac", "upsert", "v")), "F3 stamps stored as UTC Z; malformed stamps rejected");
}
{ // adv 4
  const yes = ["time-mac.json", "time-mac-My Laptop.json", "time-mac (1).json", "Time-Mac.JSON", "time-mac 2.json"], no = ["time-mac.json.crswap", ".time-mac.json.swp", "~$time-mac.json", "time-mac.json.tmp", "time-.json"];
  check(yes.every(Y.isTimeFile) && !no.some(Y.isTimeFile), "QA 4 time-file and temp-file names");
}
{ // adv 5: migration is idempotent by itself
  const L = [{ id: "i1", minutes: 5, date: "2026-10-19" }], m1 = Y.migrationEvents(L, ["CAL-9"], {}, {}, "mac", null), m2 = Y.migrationEvents(L, ["CAL-9"], {}, {}, "mac", null);
  check(Y.dedupe(m1.concat(m2)).length === m1.length, "QA 5 migration run twice adds no events");
}

// ---- QA delta review regressions (qa/0200/delta/dadv.js) ----
{
  const perm = a => a.length < 2 ? [a] : a.flatMap((x, i) => perm([...a.slice(0, i), ...a.slice(i + 1)]).map(p => [x, ...p]));
  const c1 = EV("same", "2026-10-19T10:00:00.000Z", "mac", "upsert", "y", { minutes: 1 }), c2 = EV("same", "2026-10-19T10:00:00.000Z", "mac", "upsert", "y", { minutes: 99 });
  const evs = [EV("a", "2026-10-19T10:00:00.000Z", "mac", "upsert", "x", { minutes: 10 }), EV("b", "2026-10-19T05:00:00-05:00", "workpc", "upsert", "x", { minutes: 20 }), EV("c", "2026-10-19T10:00:00Z", "mac", "remove", "x", undefined, 1), EV("d", "2026-10-19T11:00:00.000Z", "workpc", "map", "acme.example", { audience: "Owner/operator" }), c1, c2];
  check(new Set(perm(evs).map(st)).size === 1, "dadv D2 720 permutations (offsets, same-eid conflicts) give one state");
  const ck = Y.clock(), now = Date.parse("2026-10-19T12:00:00Z"); let p = { entries: [] }, sq = [];
  for (let i = 1; i <= 1000; i++) { const n = { entries: [{ id: "z", minutes: i }] }; sq.push(...Y.diff(p, n, "mac", { tick: () => ck.tick(now) }, null)); p = n; }
  check(Y.materialize(Y.fold(sq)).entries[0].minutes === 1000 && sq[999].c === 999, "dadv D4 1000 edits in one ms: last wins");
  p = { entries: [] }; sq = []; for (let i = 1; i <= 40; i++) { const n = { entries: [{ id: "q", minutes: i }] }; sq.push(...Y.diff(p, n, "mac", now)); p = n; }
  check(Y.materialize(Y.fold(sq)).entries[0].minutes === 40, "dadv D4 40 edits via the plain-ms signature: last wins");
  const fast = EV("s1", "2026-10-19T12:04:00.000Z", "workpc", "upsert", "w", { minutes: 15 }, 0), ck3 = Y.clock(); ck3.observe([fast]);
  const loc = Y.diff({ entries: [{ id: "w", minutes: 15 }] }, { entries: [{ id: "w", minutes: 45 }] }, "mac", { tick: () => ck3.tick(Date.parse("2026-10-19T12:01:00Z")) });
  check(Y.materialize(Y.fold([fast, ...loc])).entries[0].minutes === 45, "dadv D5 seen-then-edit beats a fast stamp");
}
{ // D7
  const startOf = id => ({ "CAL-1": { start: "2026-10-19T08:00:00-05:00", end: "2026-10-19T09:00:00-05:00" } })[id];
  const seedPc = { eid: "workpc.seed", ts: new Date(Date.parse(startOf("CAL-1").start)).toISOString(), c: 0, machine: "workpc", op: "upsert", id: "cal:CAL-1", data: { source: "calendar", eventId: "CAL-1", minutes: 60 } };
  for (const order of [0, 1]) {
    const migAdj = Y.migrationEvents([{ id: "cal:CAL-1", source: "calendar", eventId: "CAL-1", minutes: 15, date: "2026-10-19" }], [], {}, {}, order ? "aaa" : "mac", startOf);
    check(Y.materialize(Y.fold([...migAdj, seedPc])).entries[0].minutes === 15, `D7 00.01 adjustment (15) beats the other machine's automatic fill (60) whatever the machine names (${order ? "aaa" : "mac"})`);
  }
  const att = Y.migrationEvents([{ id: "cal:CAL-1", source: "calendar", eventId: "CAL-1", minutes: 30, attended: true, date: "2026-10-19" }], [], {}, {}, "aaa", startOf);
  check(Y.materialize(Y.fold([...att, seedPc])).entries[0].attended === true, "D7 a migrated Attended pick beats the automatic fill");
  const up = Y.migrationEvents([{ id: "cal:CAL-1", source: "calendar", eventId: "CAL-1", minutes: 20, updatedAt: "2026-10-19T15:30:00Z" }], [], {}, {}, "mac", startOf);
  check(up[0].ts === "2026-10-19T15:30:00.000Z", "D7 an entry's own update time is used when known");
  const later = EV("r", "2026-10-19T18:00:00.000Z", "workpc", "upsert", "cal:CAL-1", { minutes: 50 });
  check(Y.materialize(Y.fold([...up, later])).entries[0].minutes === 50, "D7 a real later edit on the other machine still beats the migrated adjustment");
  const noStart = Y.migrationEvents([{ id: "cal:CAL-5", source: "calendar", eventId: "CAL-5", minutes: 15, date: "2026-10-12" }], [], {}, {}, "mac", startOf);
  check(Date.parse(noStart[0].ts) === Date.parse("2026-10-12T00:00:00") + 1, "D7 meeting not in the snapshot: its date + 1 ms, never now()");
}
{ // D5 quarantine
  const now = Date.parse("2026-10-19T12:00:00Z");
  const far = EV("f", "2099-01-01T00:00:00.000Z", "workpc", "remove", "x"), ok1 = EV("a", "2026-10-19T10:00:00.000Z", "mac", "upsert", "x");
  const q = Y.quarantine([ok1, far], now, 24);
  check(q.held.length === 1 && q.live.length === 1 && Y.materialize(Y.fold(q.live)).entries.length === 1, "D5 a 2099 stamp is held, not applied");
  const ck = Y.clock(); ck.observe(q.live); const t = ck.tick(now);
  check(t.ts === "2026-10-19T12:00:00.000Z", "D5 a held 2099 stamp doesn't advance the clock (next stamp " + t.ts + ")");
  const in23 = EV("g", new Date(now + 23 * 3600e3).toISOString(), "workpc", "upsert", "y"), in25 = EV("h", new Date(now + 25 * 3600e3).toISOString(), "workpc", "upsert", "y");
  check(Y.quarantine([in23, in25], now, 24).held.map(e => e.eid).join() === "h" && Y.quarantine([in23, in25], now, 2).held.length === 2, "D5 limit is configurable (24 h default; 2 h holds both)");
  check(Y.quarantine([in25], now + 26 * 3600e3, 24).held.length === 0, "D5 applied once real time catches up");
  // repair: re-stamp own future stamps at now with new eids; others untouched
  const own = [EV("m1", "2099-01-01T00:00:00.000Z", "mac", "upsert", "z", { minutes: 7 }), EV("m2", "2026-10-19T09:00:00.000Z", "mac", "upsert", "k")];
  const r = Y.restamp(own.concat([far]), "mac", Y.clock(), now);
  const fixed = r.events.find(e => e.id === "z");
  check(r.changed === 1 && fixed.ts === "2026-10-19T09:00:00.000Z" && fixed.sup === "m1" && fixed.eid !== "m1" && r.events.find(e => e.eid === "f").ts.startsWith("2099"), "D5 repair re-stamps only this machine's future stamps (new eid)");
  // reports: both machines see the warning
  const f = JSON.parse(Y.serialize("mac", [ok1], "2026-10-19T12:00:00Z", [{ about: "workpc", ahead_min: 120 }]));
  const pr = Y.parseTimeFile(JSON.stringify(f), "time-mac.json");
  check(pr.reports.length === 1 && pr.reports[0].about === "workpc", "D5 a machine publishes 'your clock is ahead' for the other to show");
}
{ // D6
  const file = (m, events) => JSON.stringify({ app: "activity-dashboard", kind: "dash-time-log", version: 1, machine: m, events });
  const evM = EV("m1", "2026-10-19T10:00:00.000Z", "mac", "upsert", "i1"), evW = EV("w1", "2099-01-01T00:00:00.000Z", "workpc", "remove", "i1");
  for (const n of ["time-#1.json", "time-abcdefghijklmnopqrstu.json", "backup.json", "time-.json"]) {
    const r = Y.parseTimeFile(file("mac", [evM, evW]), n); check(r.events.length === 0 && /ignored/.test(r.bad), `D6 unparsable machine name dropped and flagged: ${n}`);
  }
  check(Y.parseTimeFile(file("mac", [evM]), "time-abcdefghijklmnopqrst.json").events.length === 0 && Y.fileMachine("time-abcdefghijklmnopqrst.json") === "abcdefghijklmnopqrst", "D6 20-char name is valid (events must still match it)");
  const r2 = Y.parseTimeFile(file("mac", [evM, evW]), "time-mac2.json"); check(r2.events.length === 0 && r2.bad, "dadv F6 time-mac2.json is mac2, not mac");
  check(Y.parseTimeFile(file("workpc", [evW]), "time-workpc.json").events.length === 1, "dadv F6 valid workpc file kept");
}

// ---- QA DELTA 2 regressions (qa/0200/delta2/d2.js) ----
{ // DG1: both machines ran 00.01 (no updatedAt): mac adjusted CAL-1 to 15, workpc still has the automatic 60
  const ev = { start: "2026-10-19T08:00:00-05:00", end: "2026-10-19T09:00:00-05:00" }, startOf = id => id === "CAL-1" ? ev : null;
  const ent = m => ({ id: "cal:CAL-1", source: "calendar", eventId: "CAL-1", minutes: m, date: "2026-10-19", confirmed: true, attended: false, guessed: { audience: "domain", subject: "title" } });
  for (const [a, b] of [["mac", "workpc"], ["zmac", "apc"], ["workpc", "mac"]]) {
    const ma = Y.migrationEvents([ent(15)], [], {}, {}, a, startOf), mb = Y.migrationEvents([ent(60)], [], {}, {}, b, startOf);
    for (const order of [ma.concat(mb), mb.concat(ma)]) check(Y.materialize(Y.fold(order)).entries[0].minutes === 15, `DG1 ${a}'s adjusted 15 beats ${b}'s automatic 60 (both migrated from 00.01)`);
  }
  check(Y.migrationEvents([ent(60)], [], {}, {}, "mac", startOf)[0].ts === "2026-10-19T13:00:00.000Z", "DG1 an untouched fill is stamped at the meeting start");
  const att = Object.assign(ent(60), { attended: true }), gs = Object.assign(ent(60), { guessed: { audience: null, subject: "title" } });
  check(Y.migrationEvents([att], [], {}, {}, "mac", startOf)[0].ts.endsWith(":00.001Z") && Y.migrationEvents([gs], [], {}, {}, "mac", startOf)[0].ts.endsWith(":00.001Z"), "DG1 Attended pick / changed audience count as adjustments (+1 ms)");
  const seed = { eid: "workpc.seed", ts: "2026-10-19T13:00:00.000Z", c: 0, machine: "workpc", op: "upsert", id: "cal:CAL-1", data: { minutes: 60 } };
  check(Y.materialize(Y.fold(Y.migrationEvents([ent(15)], [], {}, {}, "aaa", startOf).concat([seed]))).entries[0].minutes === 15, "DG1 adjusted 15 also beats a 00.02 automatic fill");
}
{ // DG5a: a conflict copy with the original future event can't revive it after repair
  const now = Date.parse("2026-10-19T12:00:00Z");
  const orig = EV("m-fut", new Date(now + 48 * 3600e3).toISOString(), "mac", "upsert", "z", { minutes: 5 }), okEv = EV("m-ok", "2026-10-19T09:00:00.000Z", "mac", "upsert", "k");
  const r = Y.restamp([orig, okEv], "mac", Y.clock(), now), rep = r.events.find(e => e.sup === "m-fut");
  const edit = Y.diff(Y.materialize(Y.fold(r.events)), { entries: [{ id: "k", minutes: 30 }, { id: "z", minutes: 9 }] }, "mac", now + 1000);
  const later = r.events.concat(edit, [orig]);                            // conflict copy still carries the original
  check(Y.materialize(Y.fold(later)).entries.find(e => e.id === "z").minutes === 9, "DG5a original superseded: conflict copy can't revive it (now)");
  check(Y.materialize(Y.fold(Y.quarantine(later, now + 72 * 3600e3, 24).live)).entries.find(e => e.id === "z").minutes === 9, "DG5a ... nor after real time passes its stamp");
  check(Y.restamp(r.events.concat([orig]), "mac", Y.clock(), now).changed === 0, "DG5a repair is idempotent even with the original back from a conflict copy");
  check(rep && rep.ts === okEv.ts && rep.c === 1, "DG5b re-stamped right after this machine's newest good stamp");
}
{ // DG5b: a repaired fast-clock edit (made earlier) must not beat the other machine's genuinely later edit
  const now = Date.parse("2026-10-19T12:00:00Z");
  const good = EV("w-old", "2026-10-19T08:00:00.000Z", "workpc", "upsert", "x", { minutes: 1 }, 0);
  const lastOk = EV("w-ok", "2026-10-19T09:00:00.000Z", "workpc", "upsert", "y", { minutes: 1 }, 0);
  const fastEdit = EV("w-fast", "2026-10-21T10:00:00.000Z", "workpc", "upsert", "x", { minutes: 15 }, 0);    // real 10:00, clock 2 days fast
  const macLater = EV("m-later", "2026-10-19T11:00:00.000Z", "mac", "upsert", "x", { minutes: 45 }, 0);      // real 11:00
  const r = Y.restamp([good, lastOk, fastEdit, macLater], "workpc", Y.clock(), now);
  check(Y.materialize(Y.fold(r.events)).entries.find(e => e.id === "x").minutes === 45, "DG5b mac's genuinely later edit beats the repaired earlier edit");
  check(Date.parse(r.events.find(e => e.sup === "w-fast").ts) > Date.parse(good.ts), "DG5b repaired edit still beats this machine's own older stamps (original order kept)");
}
{ // DG5c
  const now = Date.parse("2026-10-19T12:00:00Z");
  check(Y.clockLooksBehind([EV("o", "2026-10-19T13:00:00.000Z", "workpc", "upsert", "a")], [], now) && Y.clockLooksBehind([], ["2026-10-19T12:30:00Z"], now) && !Y.clockLooksBehind([EV("o", "2026-10-19T12:03:00.000Z", "workpc", "upsert", "a")], ["2026-10-19T11:00:00Z"], now), "DG5c this clock 'looks behind' when another machine's stamp or file time is > 5 min ahead");
}

{ // DG3: a 00.01 removal on one machine beats a 00.01 adjustment on the other
  const ev = { start: "2026-10-19T08:00:00-05:00", end: "2026-10-19T09:00:00-05:00" }, startOf = id => id === "CAL-1" ? ev : null;
  const adj = { id: "cal:CAL-1", source: "calendar", eventId: "CAL-1", minutes: 15, date: "2026-10-19", attended: false, guessed: { audience: "domain", subject: "title" } };
  for (const [a, b] of [["mac", "workpc"], ["workpc", "mac"], ["aaa", "zzz"], ["zzz", "aaa"]]) {
    const ma = Y.migrationEvents([adj], [], {}, {}, a, startOf), mb = Y.migrationEvents([], ["CAL-1"], {}, {}, b, startOf);
    const v = Y.materialize(Y.fold(ma.concat(mb))), v2 = Y.materialize(Y.fold(mb.concat(ma)));
    check(!v.entries.length && v.removedCal.includes("CAL-1") && JSON.stringify(v) === JSON.stringify(v2), `DG3 #48 ${b}'s 00.01 removal beats ${a}'s 00.01 adjustment`);
  }
  const seed = { eid: "x.seed", ts: "2026-10-19T13:00:00.000Z", c: 0, machine: "x", op: "upsert", id: "cal:CAL-1", data: { minutes: 60 } };
  const a1 = Y.migrationEvents([adj], [], {}, {}, "mac", startOf)[0], r1 = Y.migrationEvents([], ["CAL-1"], {}, {}, "workpc", startOf)[0];
  check(Date.parse(seed.ts) < Date.parse(a1.ts) && Date.parse(a1.ts) < Date.parse(r1.ts), "DG3 #48 order: automatic fill < adjustment < removal");
}

// ---- QA DELTA 3 follow-ups (qa/0200/delta3/d3.js) ----
{ // DH1: Repair with no earlier correct stamp never falls back to 1970
  const now = Date.parse("2026-10-21T12:00:00Z"), startOf = id => id === "CAL-1" ? { start: "2026-10-19T08:00:00-05:00", end: "2026-10-19T09:00:00-05:00" } : null;
  const adj = EV("p-adj", "2026-10-23T10:00:00.000Z", "workpc", "upsert", "cal:CAL-1", { source: "calendar", eventId: "CAL-1", minutes: 15, date: "2026-10-19" });
  const man = EV("p-man", "2026-10-23T10:05:00.000Z", "workpc", "upsert", "i-x", { date: "2026-10-20", minutes: 7 });
  const nod = EV("p-nod", "2026-10-23T10:06:00.000Z", "workpc", "upsert", "i-y", { minutes: 3 });
  const r = Y.restamp([adj, man, nod], "workpc", Y.clock(), now, startOf), by = id => r.events.find(e => e.id === id);
  check(r.events.every(e => !e.ts.startsWith("1970")), "DH1 no re-stamp falls back to 1970");
  check(by("cal:CAL-1").ts === "2026-10-19T13:00:00.001Z", "DH1 meeting entry: start + 1 ms");
  check(Date.parse(by("i-x").ts) === Date.parse("2026-10-20T00:00:00") + 1 && Date.parse(by("i-y").ts) === now, "DH1 else the entry's date + 1 ms, else now (capped at now)");
  const seed = { eid: "mac.seed", ts: "2026-10-19T13:00:00.000Z", c: 0, machine: "mac", op: "upsert", id: "cal:CAL-1", data: { minutes: 60 } };
  check(Y.materialize(Y.fold(r.events.concat([seed]))).entries.find(e => e.id === "cal:CAL-1").minutes === 15, "DH1 repaired adjustment beats the other machine's automatic fill");
  const fut = EV("p-f", "2026-10-25T00:00:00.000Z", "workpc", "upsert", "i-z", { date: "2026-10-30", minutes: 1 });
  check(Date.parse(Y.restamp([fut], "workpc", Y.clock(), now, null).events[0].ts) === now, "DH1 a lower bound later than now is capped at now");
  const two = [EV("q1", "2026-10-23T10:00:00.000Z", "workpc", "upsert", "cal:CAL-1", { eventId: "CAL-1", minutes: 20 }), EV("q2", "2026-10-23T11:00:00.000Z", "workpc", "upsert", "cal:CAL-1", { eventId: "CAL-1", minutes: 25 })];
  check(Y.materialize(Y.fold(Y.restamp(two, "workpc", Y.clock(), now, startOf).events)).entries[0].minutes === 25, "DH1 two repaired edits of one entry keep their order");
}
{ // DH3: account-only 00.01 popup edit is a real change
  const ev = { start: "2026-10-19T08:00:00-05:00", end: "2026-10-19T09:00:00-05:00", account: "Account A" }, startOf = id => id === "CAL-1" ? ev : null;
  const base = { id: "cal:CAL-1", source: "calendar", eventId: "CAL-1", minutes: 60, date: "2026-10-19", account: "Account A", attended: false, guessed: { audience: "domain", subject: "title" } };
  const acc = Object.assign({}, base, { account: "Account D" });
  check(Y.adjusted(acc, ev) && !Y.adjusted(base, ev), "DH3 account-only edit flagged; untouched fill not");
  for (const [a, b] of [["mac", "workpc"], ["zmac", "apc"]]) {
    const v = Y.materialize(Y.fold(Y.migrationEvents([acc], [], {}, {}, a, startOf).concat(Y.migrationEvents([base], [], {}, {}, b, startOf))));
    check(v.entries[0].account === "Account D", `DH3 ${a}'s account-only edit beats ${b}'s untouched fill`);
  }
}
{ // DH5: corrupt IndexedDB values don't throw
  let ok = true, evs;
  try { evs = Y.migrationEvents("oops", { a: 1 }, [1, 2], null, "mac", null).concat(Y.migrationEvents(null, null, null, null, "mac", null), Y.migrationEvents([null, 5, { id: "i1", minutes: 5, date: "2026-10-19" }], [7, "CAL-2"], "x", null, "mac", null)); } catch (e) { ok = false; }
  check(ok && evs.length === 2 && evs.some(e => e.id === "i1") && evs.some(e => e.id === "cal:CAL-2"), "DH5 non-list entries/removed list skipped safely; valid items in mixed lists still move");
}
{ // DH6: sup only voids an event of the same machine
  const target = EV("w-1", "2026-10-19T10:00:00.000Z", "workpc", "upsert", "x", { minutes: 30 });
  const forged = EV("m-1", "2026-10-19T09:00:00.000Z", "mac", "upsert", "y", { minutes: 1 }); forged.sup = "w-1";
  check(Y.materialize(Y.fold([target, forged])).entries.some(e => e.id === "x") && Y.quarantine([target, forged], Date.parse("2026-10-19T12:00:00Z"), 24).live.length === 2, "DH6 a sup from another machine voids nothing");
  const own = EV("w-2", "2026-10-19T09:00:00.000Z", "workpc", "upsert", "x", { minutes: 9 }); own.sup = "w-1";
  check(Y.materialize(Y.fold([target, own])).entries.find(e => e.id === "x").minutes === 9, "DH6 same-machine sup still supersedes");
}

// ---- QA DELTA 4 regressions (qa/0200/delta4/d4.js) ----
{
  const R4 = globalThis.DASH.rules, H = 3600e3, iso = ms => new Date(ms).toISOString(), now = Date.parse("2026-10-19T20:00:00Z");
  const CAL = { "CAL-1": { start: "2026-10-19T13:00:00.000Z", end: "2026-10-19T14:00:00.000Z" }, "CAL-0": { start: "2026-10-01T13:00:00.000Z", end: "2026-10-01T14:00:00.000Z" } }, so = id => CAL[id] || null;
  const fill = (m, id) => ({ eid: m + ".f" + id, ts: CAL[id].start, c: 0, machine: m, op: "upsert", id: "cal:" + id, data: { eventId: id, source: "calendar", minutes: 60 } });
  const adj = { eid: "pc.adj", ts: iso(now + 48 * H), c: 0, machine: "pc", op: "upsert", id: "cal:CAL-1", data: { eventId: "CAL-1", source: "calendar", minutes: 15 } };
  const m = evs => { const e = Y.materialize(Y.fold(evs)).entries.find(x => x.id === "cal:CAL-1"); return e ? e.minutes : "removed"; };
  let r = Y.restamp([adj], "pc", Y.clock(), now, so);
  check(m([...r.events, fill("mac", "CAL-1"), fill("pc", "CAL-1")]) === 15, "d4 DH1 no prior good stamp: repaired 15 beats both fills");
  r = Y.restamp([fill("pc", "CAL-0"), adj], "pc", Y.clock(), now, so);
  check(m([...r.events, fill("mac", "CAL-1")]) === 15 && r.events.find(e => e.sup === "pc.adj").ts === "2026-10-19T13:00:00.001Z", "DI1 PC's earlier correct Oct 1 stamp: PC's repaired 15 beats Mac's fill of 60 (start + 1 ms)");
  const man = { eid: "pc.man", ts: "2026-10-05T15:00:00.000Z", c: 0, machine: "pc", op: "upsert", id: "i1", data: { minutes: 5, date: "2026-10-05" } };
  r = Y.restamp([man, adj], "pc", Y.clock(), now, so); check(m([...r.events, fill("mac", "CAL-1")]) === 15, "d4 DH1c prior good = manual Oct 5 edit: repaired 15 beats Mac's fill");
  const late = { eid: "pc.late", ts: "2026-10-19T18:00:00.000Z", c: 3, machine: "pc", op: "upsert", id: "i9", data: { minutes: 1 } };
  r = Y.restamp([late, adj], "pc", Y.clock(), now, so); const ra = r.events.find(e => e.sup === "pc.adj");
  check(ra.ts === late.ts && ra.c === 4, "DI1 a later last correct stamp wins over the floor (max), counter continues after it");
  const macLater = { eid: "mac.l", ts: "2026-10-19T19:00:00.000Z", c: 0, machine: "mac", op: "upsert", id: "cal:CAL-1", data: { minutes: 45 } };
  check(m([...r.events, macLater]) === 45, "DI1 Mac's genuinely later edit still beats the repaired one");
  const rm = { eid: "pc.rm", ts: iso(now + 48 * H), c: 1, machine: "pc", op: "remove", id: "cal:CAL-1" };
  r = Y.restamp([fill("pc", "CAL-0"), adj, rm], "pc", Y.clock(), now, so); check(m(r.events) === "removed", "d4 clamp/order same id upsert -> remove keeps order (removed)");
  CAL["CAL-9"] = { start: iso(now + 2 * H), end: iso(now + 3 * H) }; const fu = Object.assign({}, adj, { eid: "pc.fu", id: "cal:CAL-9", data: { eventId: "CAL-9", minutes: 9 } });
  check(Y.restamp([fill("pc", "CAL-0"), fu], "pc", Y.clock(), now, so).events.find(e => e.sup).ts === iso(now), "d4 / DI1 a future meeting start is capped at now");
  const nod = { eid: "pc.nd", ts: iso(now + 48 * H), c: 0, machine: "pc", op: "upsert", id: "i2", data: { minutes: 3 } };
  check(Y.restamp([nod], "pc", Y.clock(), now, so).events[0].ts === iso(now), "d4 no bound and no prior stamp -> now");
  // DH3 via d4
  const ev = { start: CAL["CAL-1"].start, end: CAL["CAL-1"].end, account: "Acme" }, base = { id: "cal:CAL-1", eventId: "CAL-1", source: "calendar", minutes: 60, account: "Acme", guessed: { audience: "x", subject: "y" } };
  const st = e => Y.migrationEvents([e], [], {}, {}, "mac", () => ev)[0].ts.slice(-5);
  check(st(Object.assign({}, base, { account: "Other" })) === ".001Z" && st(base) === ".000Z" && st(Object.assign({}, base, { account: null })) === ".001Z", "d4 DH3 account-only / cleared account flagged, unchanged not");
  // DH5 / DI4
  let ok = true; try { Y.migrationEvents([null, 5, "x", Object.assign({}, base), { id: "i1600000000000", minutes: 5 }], ["CAL-1", 7, null], [1], {}, "mac", so); Y.migrationEvents({ a: 1 }, "CAL-1", null, {}, "m", so); } catch (e) { ok = false; }
  check(ok, "d4 DH5 mixed/object legacy lists don't throw");
  ok = true; let n; try { const a = [null, 5, "s", { id: "log:1", origin: "notebook-log", date: "2026-10-19", minutes: 5 }]; n = R4.migrateLogEntries(a); } catch (e) { ok = false; }
  check(ok && n === 1, "DI4 migrateLogEntries skips null/number/string items (no throw) and still marks the valid one");
  check(R4.migrateLogEntries("oops") === 0 && R4.migrateLogEntries(null) === 0, "DI4 migrateLogEntries tolerates a non-list");
  // DH6 via d4
  const pcOk = { eid: "pc.ok", ts: iso(now - H), c: 0, machine: "pc", op: "upsert", id: "k", data: { m: 1 } };
  check(Y.fold([pcOk, { eid: "mac.v", ts: iso(now), c: 0, machine: "mac", op: "upsert", id: "z", data: {}, sup: "pc.ok" }]).entries.has("k") && !Y.fold([pcOk, { eid: "pc.v", ts: iso(now), c: 0, machine: "pc", op: "upsert", id: "z", data: {}, sup: "pc.ok" }]).entries.has("k"), "d4 DH6 sup voids only same-machine events");
}

// ---------- 00.05 flag op: stars, Done/Snooze overlays, internal people ----------
{
  const mac = machine("mac"), pc = machine("workpc");
  mac.edit(v => { v.flags = { "star:Account B": { on: true } }; }, T0);
  pc.seen.push(...Y.parseTimeFile(mac.file(), "time-mac.json").events);
  check(view(pc.all()).flags["star:Account B"].on === true, "F-S1 a star made on one machine reaches the other through its time file");
  pc.edit(v => { v.flags["star:Account B"] = { on: false }; }, T0 + 60e3);
  mac.seen.push(...Y.parseTimeFile(pc.file(), "time-workpc.json").events);
  check(view(mac.all()).flags["star:Account B"].on === false && view(pc.all()).flags["star:Account B"].on === false, "F-S2 a later unstar wins on both machines (on:false, not a removal)");
  const ev = Y.parseTimeFile(pc.file(), "time-workpc.json").events.filter(e => e.op === "flag");
  check(ev.length === 1 && ev[0].data.on === false, "F-S3 unstar is logged as a flag event");
  // tie on stamp: machine name breaks it (workpc > mac)
  const a = { eid: "mac.x", ts: "2026-10-19T14:00:00.000Z", c: 0, machine: "mac", op: "flag", id: "star:Acct", data: { on: true } };
  const b = { eid: "workpc.x", ts: "2026-10-19T14:00:00.000Z", c: 0, machine: "workpc", op: "flag", id: "star:Acct", data: { on: false } };
  check(view([a, b]).flags["star:Acct"].on === false && view([b, a]).flags["star:Acct"].on === false, "F-S4 same stamp: machine name tiebreak, whatever the order");
  check(!Y.validEvent({ eid: "m.1", ts: "2026-10-19T14:00:00Z", machine: "mac", op: "flag", id: "star:X", data: { on: "yes" } }) && !Y.validEvent({ eid: "m.1", ts: "2026-10-19T14:00:00Z", machine: "mac", op: "flag", id: "nocolon", data: { on: true } }),
    "F-S5 flag needs data.on boolean and a kind:key id");
  const m2 = machine("mac"); m2.edit(v => { v.flags = { "done:EX-2": { on: true, at: "2026-10-19T14:00:00.000Z", snapAt: "2026-10-19T07:30:00-05:00" } }; }, T0);
  m2.edit(v => { v.flags["done:EX-2"] = Object.assign({}, v.flags["done:EX-2"], { on: false }); }, T0 + 1000);
  const vv = view(m2.all()); check(vv.flags["done:EX-2"].on === false && m2.own.length === 2, "F-S6 Undo writes the opposite flag and keeps both events");
  m2.edit(v => { v.entries.push(E("t1", 15, { account: "Account B" })); }, T0 + 2000);
  check(m2.own.length === 3 && m2.own[2].op === "upsert", "F-S7 unchanged flags emit nothing; time entries still upsert");
}
// Reconciliation is deterministic from the snapshot + folded flags (To Do wins)
{
  const R = globalThis.DASH.rules;
  const snap = (gen, tasks) => R.readSnapshot({ schema_version: 1, generated_at: gen, source: "inbox-export", accounts: [], calendar: [], touches: [], totals_history: [],
    tasks: tasks.map(t => Object.assign({ list: "Follow-ups", title: "x", account: null, person: null, next_date: "2026-10-19", status: "not_started", last_modified: "2026-10-18T09:00:00-05:00", withhold: false }, t)) });
  const flags = view([{ eid: "mac.1", ts: "2026-10-19T14:00:00.000Z", c: 0, machine: "mac", op: "flag", id: "done:A", data: { on: true, at: "2026-10-19T14:00:00.000Z", snapAt: "2026-10-19T07:30:00-05:00" } },
    { eid: "mac.2", ts: "2026-10-19T14:00:00.000Z", c: 1, machine: "mac", op: "flag", id: "snooze:B", data: { on: true, until: "2026-10-20T13:00:00.000Z", due: "2026-10-19" } }]).flags;
  const now = "2026-10-19T15:00:00Z";
  let o = R.overlays(flags, snap("2026-10-19T07:30:00-05:00", [{ id: "A" }, { id: "B" }]), now);
  check(o.hidden.has("A") && o.snoozed.has("B"), "F-R1 Done hides, Snooze hides");
  o = R.overlays(flags, snap("2026-10-20T07:30:00-05:00", [{ id: "A", status: "done" }, { id: "B", next_date: "2026-10-23" }]), now);
  check(!o.hidden.has("A") && o.cleared.includes("done:A") && !o.snoozed.has("B") && o.cleared.includes("snooze:B"), "F-R2 To Do closes A -> overlay cleared; To Do re-dates B -> snooze cleared");
  o = R.overlays(flags, snap("2026-10-20T07:30:00-05:00", [{ id: "A", last_modified: "2026-10-19T12:00:00-05:00" }, { id: "B" }]), now);
  check(!o.hidden.has("A") && o.reopened.has("A"), "F-R3 A edited in To Do after the Done -> reopened");
}
// Mixed versions: a 00.04.001 reader drops the flag events and keeps the time entries
{
  const vm = require("vm"), cp = require("child_process");
  let old = null; try { old = cp.execSync("git show 80ee7e0:js/sync.js", { cwd: path.join(__dirname, ".."), stdio: ["ignore", "pipe", "ignore"] }).toString(); } catch (e) { old = null; }
  if (!old) console.log("SKIP F-V1 00.04.001 reader (git history not available)");
  else {
    const sb = { globalThis: {} }; sb.globalThis = sb; vm.createContext(sb); vm.runInContext(old, sb); const O = sb.DASH.sync;
    const m = machine("mac"); m.edit(v => { v.entries.push(E("t1", 30)); v.flags = { "star:Account B": { on: true }, "snooze:EX-1": { on: true, until: "2026-10-20T13:00:00.000Z", due: "2026-10-16" } }; }, T0);
    const r = O.parseTimeFile(m.file(), "time-mac.json"), st = O.materialize(O.fold(r.events));
    check(r.events.length === 1 && st.entries.length === 1 && st.entries[0].id === "t1" && /2 invalid event/.test(r.bad || ""), "F-V1 00.04.001 parseTimeFile keeps the time entry and ignores the 2 flag events");
  }
}
// O1 (00.09.001): clock reports carry "at" and expire after 24 h, or after the reporter's last write when "at" is missing
{
  const now = Date.parse("2026-10-30T14:00:00Z"), iso = h => new Date(now - h * 3.6e6).toISOString();
  const file = Y.serialize("mac", [], iso(1), [{ about: "workpc", ahead_min: 40, at: iso(2) }]);
  const r = Y.parseTimeFile(file, "time-mac.json");
  check(r.reports.length === 1 && r.reports[0].at === iso(2), "O1a parseTimeFile keeps a valid report's at stamp");
  const bad = Y.parseTimeFile(JSON.stringify({ app: "activity-dashboard", kind: "dash-time-log", version: 1, machine: "mac", updated_at: iso(1), events: [], clock_reports: [{ about: "workpc", ahead_min: 5, at: "not a date" }] }), "time-mac.json");
  check(bad.reports.length === 1 && !("at" in bad.reports[0]), "O1b an unreadable at stamp is dropped (the report falls back to the file's updated_at)");
  check(Y.liveReport({ at: iso(1) }, iso(1), now, 24) === true, "O1c a 1 h old report counts");
  check(Y.liveReport({ at: iso(25) }, iso(1), now, 24) === false, "O1d a 25 h old report is ignored, even in a recently written file");
  check(Y.liveReport({}, iso(25), now, 24) === false, "O1e no at: a report in a file last written 25 h ago is ignored (the 10/23 case)");
  check(Y.liveReport({}, iso(3), now, 24) === true, "O1f no at: a report in a file written 3 h ago counts");
  check(Y.liveReport({}, null, now, 24) === false, "O1g no at and no updated_at: ignored");
  const ahead = h => new Date(now + h * 3.6e6).toISOString();
  check(Y.liveReport({ at: ahead(720) }, null, now, 24) === false, "F5a an at stamp 30 days ahead is not trusted (no other stamp: ignored)");
  check(Y.liveReport({ at: ahead(720) }, iso(2), now, 24) === true && Y.liveReport({ at: ahead(720) }, iso(30), now, 24) === false, "F5b a future at falls back to the reporter's last write");
  check(Y.liveReport({ at: ahead(0.05) }, null, now, 24) === true, "F5c an at stamp 3 min ahead (within FUTURE_MS) is accepted");
  check(Y.liveReport({ at: iso(1) }, iso(48), now, 24) === false, "F5d both stamps: expires at the earlier one (at 1 h, last write 48 h -> ignored)");
  check(Y.liveReport({}, ahead(48), now, 24) === false, "F5e no at and a future last write: ignored");
}

// ---- 00.14.001: clock override (clamps).  Fictional machines and entries only. ----
{
  const now = Date.parse("2026-11-30T18:08:00Z"), H = 3.6e6, at = ms => new Date(ms).toISOString();
  const ev = (machine, eid, ms, id, min, c) => ({ eid, ts: at(ms), c: c || 0, machine, op: "upsert", id, data: E(id, min) });
  // The case behind the fix: imac wrote while its clock was 6 h fast; every clock is right now.
  const imacOk = ev("imac", "imac.ok", now - 30 * H, "i-a", 10), imacFut = ev("imac", "imac.fut", now + 6 * H, "i-b", 20), imacFut2 = ev("imac", "imac.fut2", now + 6 * H + 1000, "i-c", 30);
  const macNewer = ev("mac", "mac.newer", now - 1 * H, "i-b", 25);          // made later in real time than imac's fast-clock edit
  const all = [imacOk, imacFut, imacFut2, macNewer];
  const rep = Y.aheadReport(all.filter(e => e.machine !== "mac"), { "time-imac.json": at(now + 6 * H + 5000) }, now, []);
  check(rep.offenders.length === 2 && rep.offenders[0].machine === "imac" && rep.offenders[0].count === 2 && Math.round(rep.offenders[0].aheadMs / 60000) === 360 && rep.offenders[1].kind === "file" && rep.offenders[1].file === "time-imac.json",
    "OV1 aheadReport names the machine, how many stamps, the latest, how far ahead, and the stale file time");
  check(Y.clockLooksBehind(all.filter(e => e.machine !== "mac"), [], now) === true, "OV1b the old guard trips on the stale stamps (the reported symptom)");
  const plan = Y.clampPlan(all, now, { by: "mac", fileTimes: { "time-imac.json": at(now + 6 * H + 5000), "time-mac.json": at(now) } });
  check(plan.changed === 2 && plan.byMachine.imac === 2 && plan.clamp.files.length === 1 && plan.clamp.files[0].name === "time-imac.json" && plan.clamp.by === "mac" && plan.clamp.at === at(now),
    "OV2 the plan clamps both future stamps and acknowledges only the future file time");
  check(plan.clamp.items.every(it => Date.parse(it.ts) <= now && Date.parse(it.ts) >= Date.parse(imacOk.ts)) && plan.clamp.items[0].eid === "imac.fut" && (Date.parse(plan.clamp.items[1].ts) > Date.parse(plan.clamp.items[0].ts) || plan.clamp.items[1].c > plan.clamp.items[0].c),
    "OV3 clamped stamps land after imac's last correct stamp, never after now, in their original order");
  const eff = Y.applyClamps(all, [plan.clamp]);
  check(Y.aheadReport(eff.filter(e => e.machine !== "mac"), { "time-imac.json": at(now + 6 * H + 5000) }, now, [plan.clamp]).offenders.length === 0 && !Y.clockLooksBehind(eff.filter(e => e.machine !== "mac"), [], now),
    "OV4 after the override nothing is ahead: the guard no longer trips");
  const before = view(Y.quarantine(all, now, 24).live), after = view(eff);
  check(before.entries.find(e => e.id === "i-b").minutes === 20 && after.entries.find(e => e.id === "i-b").minutes === 25, "OV5 a stale future stamp no longer beats the newer edit (mac's 25 wins over imac's fast-clock 20)");
  const pv = Y.clampPreview(all, [], plan.clamp, now, 24);
  check(pv.changedIds.length === 1 && pv.changedIds[0] === "i-b", "OV6 the confirm step lists exactly the entries that will show something different");
  // Infected edit: mac saw imac's future stamp, so its own edit was stamped just after it.  The order survives the override.
  const macInf = { eid: "mac.inf", ts: imacFut2.ts, c: 1, machine: "mac", op: "upsert", id: "i-c", data: E("i-c", 35) };
  const all2 = [imacOk, imacFut, imacFut2, macNewer, ev("mac", "mac.ok", now - 2 * H, "i-z", 1), macInf], p2 = Y.clampPlan(all2, now, { by: "mac" });
  check(p2.changed === 3 && view(Y.applyClamps(all2, [p2.clamp])).entries.find(e => e.id === "i-c").minutes === 35, "OV7 an edit made after seeing a future stamp still beats it after the override");
  // New edits after the override beat the clamped stamps (the hybrid clock no longer runs hours ahead).
  { const k = Y.clock(), eff2 = Y.applyClamps(all2, [p2.clamp]); k.observe(eff2); const st = k.tick(now + 1000);
    check(Date.parse(st.ts) <= now + 1000 && eff2.every(e => Y.cmp(e, { ts: st.ts, c: st.c, machine: "mac", eid: "zzz" }) < 0), "OV8 a new edit after the override is stamped at real time and wins"); }
  // Guard: a clamp can only move a stale FUTURE stamp EARLIER.
  const forged = { id: "x.1", by: "workpc", at: at(now), files: [], items: [{ machine: "mac", eid: "mac.newer", ts: at(now - 50 * H), c: 0 }, { machine: "imac", eid: "imac.fut", ts: at(now + 7 * H), c: 0 }, { machine: "imac", eid: "imac.fut2", ts: at(now + 3 * H), c: 0 }] };
  const effF = Y.applyClamps(all, [forged]);
  check(effF.find(e => e.eid === "mac.newer").ts === macNewer.ts && effF.find(e => e.eid === "imac.fut").ts === imacFut.ts && effF.find(e => e.eid === "imac.fut2").ts === imacFut2.ts,
    "OV9 a clamp can't touch a normal stamp, can't move a stamp later, and can't leave one in the future");
  const late = { id: "y.1", by: "workpc", at: at(now + 7 * H), files: [], items: [{ machine: "imac", eid: "imac.fut", ts: at(now), c: 0 }] };
  check(Y.applyClamps(all, [late]).find(e => e.eid === "imac.fut").ts === imacFut.ts, "OV9b a clamp only applies to a stamp that was more than 5 min ahead of the clamp's own time");
  const a1 = view(Y.applyClamps(all2, [plan.clamp, p2.clamp])), a2 = view(Y.applyClamps(all2, [p2.clamp, plan.clamp]));
  check(JSON.stringify(a1) === JSON.stringify(a2), "OV10 the same clamps in any order give the same result on every machine");
  // File times: an acknowledged stale file time stops tripping the guard; a later one trips it again.
  check(Y.fileTimeAcked("time-imac.json", at(now + 6 * H), [plan.clamp]) && !Y.fileTimeAcked("time-imac.json", at(now + 7 * H), [plan.clamp]) && !Y.fileTimeAcked("time-imac-Copy.json", at(now + 6 * H), [plan.clamp]),
    "OV11 a stale file time is acknowledged only for that file and only up to the acknowledged time");
  // Held (more than 24 h ahead, e.g. a year-wrong clock) stamps come back in once clamped.
  const far = ev("imac", "imac.far", Date.parse("2099-01-01T00:00:00Z"), "i-far", 7), p3 = Y.clampPlan([imacOk, far], now, { by: "mac" });
  check(view(Y.quarantine([imacOk, far], now, 24).live).entries.every(e => e.id !== "i-far") && view(Y.quarantine(Y.applyClamps([imacOk, far], [p3.clamp]), now, 24).live).entries.some(e => e.id === "i-far" && e.minutes === 7),
    "OV12 a held far-future change counts again after the override");
  // File format: written and read back; older files have no clamps; junk is dropped with a warning.
  const txt = Y.serialize("mac", [macNewer], at(now), [], [plan.clamp]), r = Y.parseTimeFile(txt, "time-mac.json");
  check(r.clamps.length === 1 && JSON.stringify(r.clamps[0]) === JSON.stringify(plan.clamp) && !r.bad, "OV13 a clamp survives serialize and parseTimeFile unchanged");
  check(Y.parseTimeFile(Y.serialize("mac", [macNewer], at(now)), "time-mac.json").clamps.length === 0 && !("clock_clamps" in JSON.parse(Y.serialize("mac", [], at(now), [], []))), "OV14 no clamps: no clock_clamps field (older builds read the file as before)");
  const junk = JSON.parse(txt); junk.clock_clamps.push({ id: 5 }, { id: "z", by: "mac", at: "nope", items: [] }); junk.clock_clamps[0].items.push({ machine: "BAD-NAME", eid: "e", ts: at(now), c: 0 });
  const rj = Y.parseTimeFile(JSON.stringify(junk), "time-mac.json");
  check(rj.clamps.length === 1 && rj.clamps[0].items.length === 2 && /clock override/.test(rj.bad || "") && rj.events.length === 1, "OV15 malformed clamp records and items are skipped with a warning; events still load");
  // Server check (GitHub's clock): monotonic, tolerant to 2 min, stale readings ignored.
  check(Y.serverSkew({ serverMs: now - 1000, perf: 5000, source: "GitHub commit time" }, now + 1000, 6000).ok === true, "OV16 this clock within 2 min of the server: OK");
  { const s7 = Y.serverSkew({ serverMs: now, perf: 1000 }, now - 7 * 60000, 1000); check(s7 && s7.ok === false && s7.skewMs < 0 && Math.round(-s7.skewMs / 60000) === 7, "OV17 7 min behind the server: refused, and reported as behind"); }
  check(Y.serverSkew({ serverMs: now, perf: 0 }, now + 3 * H, 3 * H) === null && Y.serverSkew({ serverMs: now, perf: 0 }, now + 3 * H, 3 * H, 4 * H).ok === true && Y.serverSkew(null, now, 0) === null,
    "OV18b stale or missing server readings give no verdict");
  check(Y.serverSkew({ serverMs: now, perf: 1000 }, now + 60 * 60000, 1000 + 60 * 1000).ok === false, "OV19 moving the wall clock an hour after the reading can't fake agreement (perf is monotonic)");
}

// ---- 00.14.001 re-review: QA M1 (gate), undo (revokes), L1 (reader checks).  Fictional machines and entries only. ----
{
  const real = Date.parse("2026-11-30T18:00:00Z"), H = 3.6e6, at = ms => new Date(ms).toISOString();
  const ev = (machine, eid, ms, id, min, extra) => Object.assign({ eid, ts: at(ms), c: 0, machine, op: "upsert", id, data: E(id, min, { date: "2026-11-30" }) }, extra || {});
  // QA probe P2: alpha's clock is 3 h SLOW.  beta is right and made the genuinely newer edit (50) after alpha's (40).
  const alphaNow = real - 3 * H;
  const a40 = ev("alpha", "alpha.40", alphaNow - 60000, "i-p", 40), b50 = ev("beta", "beta.50", real - 30000, "i-p", 50), bOld = ev("beta", "beta.old", real - 30 * H, "i-q", 1);
  const evs = [a40, b50, bOld], betaFile = { "time-beta.json": at(real - 20000) };   // beta saved with its (correct) clock = 3 h ahead of alpha's
  const rep = Y.aheadReport(evs.filter(e => e.machine !== "alpha"), betaFile, alphaNow, []);
  check(rep.offenders.some(o => o.machine === "beta"), "OV20 QA P2: on alpha's slow clock beta looks ahead (the same symptom as the reported case)");
  const gNoHub = Y.overrideGate({ hubOn: false, offenders: rep.offenders, fileTimes: betaFile, nowMs: alphaNow, final: true });
  check(!gNoHub.ok && gNoHub.unproven.includes("beta"), "OV21 QA P2, GitHub sync off: the override is REFUSED (beta's own file time is ahead too, so nothing proves alpha's clock right)");
  const sk = Y.serverSkew({ serverMs: real, perf: 1000, source: "GitHub commit time" }, alphaNow, 1000);
  check(!Y.overrideGate({ hubOn: true, skew: sk, offenders: rep.offenders, fileTimes: betaFile, nowMs: alphaNow, final: true }).ok && sk.skewMs < 0, "OV22 QA P2, GitHub sync on: GitHub's clock shows alpha 3 h behind, so the override is REFUSED");
  check(Y.overrideGate({ hubOn: true, skew: null, offenders: rep.offenders, nowMs: alphaNow, final: true }).ok === false && Y.overrideGate({ hubOn: true, skew: null, offenders: rep.offenders, nowMs: alphaNow }).pending === true,
    "OV23 GitHub sync on but no reading: refused on Apply (the dialog may only offer to read it)");
  check(view(Y.quarantine(evs, alphaNow, 24).live).entries.find(e => e.id === "i-p").minutes === 50, "OV24 and so beta's newer 50 keeps winning (QA saw 40 after the old override)");
  // The reported case: imac WAS fast, its stale stamps remain, but imac has since saved with a correct clock -> allowed without GitHub.
  const iStale = ev("imac", "imac.st", real + 6 * H, "i-r", 20), iFile = { "time-imac.json": at(real - 60000) };
  const rep2 = Y.aheadReport([iStale], iFile, real, []);
  const g2 = Y.overrideGate({ hubOn: false, offenders: rep2.offenders, fileTimes: iFile, files: { "time-imac.json": [iStale] }, nowMs: real, final: true });
  check(g2.ok && g2.mode === "files", "OV25 GitHub sync off, but every machine that looks ahead has since saved with a current file time: allowed");
  check(!Y.overrideGate({ hubOn: false, offenders: rep2.offenders, fileTimes: { "time-imac.json": at(real + 6 * H) }, files: { "time-imac.json": [iStale] }, nowMs: real, final: true }).ok
    && !Y.overrideGate({ hubOn: false, offenders: rep2.offenders, fileTimes: { "time-imac-Copy.json": at(real) }, files: { "time-imac-Copy.json": [iStale] }, nowMs: real, final: true }).ok, "OV26 a future file time, or only a conflict copy, proves nothing: refused");
  // Undo: a revoke from the clamp's own machine drops it everywhere; a revoke from another machine doesn't.
  const mOk = ev("mac", "mac.ok", real - 2 * H, "i-z", 1), mNew = ev("mac", "mac.new", real - H, "i-r", 25), iOk = ev("imac", "imac.ok", real - 30 * H, "i-y", 2);
  const all = [iOk, iStale, mOk, mNew], plan = Y.clampPlan(all, real, { by: "mac" });
  check(view(Y.applyClamps(all, [plan.clamp])).entries.find(e => e.id === "i-r").minutes === 25, "OV27 (setup) the override lets mac's newer 25 win");
  const txt = Y.serialize("mac", [mOk, mNew], at(real + 60000), [], [plan.clamp], [{ id: plan.clamp.id, at: at(real + 60000), by: "mac" }]), pm = Y.parseTimeFile(txt, "time-mac.json");
  check(pm.revokes.length === 1 && pm.revokes[0].by === "mac" && Y.applyClamps(all, pm.clamps, pm.revokes).find(e => e.eid === "imac.st").ts === iStale.ts, "OV28 undo: a revoke in mac's file drops mac's clamp; the stale stamp is back as it was");
  const pi = Y.parseTimeFile(Y.serialize("imac", [iOk], at(real), [], [], [{ id: plan.clamp.id, at: at(real) }]), "time-imac.json");
  check(Y.applyClamps(all, [plan.clamp], pi.revokes).find(e => e.eid === "imac.st").ts !== iStale.ts, "OV29 a revoke from another machine's file can't undo mac's clamp");
  // L1: records count only from their own machine's file (conflict copies of that machine too).
  const asBeta = Y.parseTimeFile(Y.serialize("beta", [], at(real + 60000), [], [Object.assign({}, plan.clamp, { by: "gamma" })]), "time-beta.json");
  check(asBeta.clamps.length === 0 && /another machine/.test(asBeta.bad || ""), "OV30 a clamp claiming to be gamma's, found in beta's file, is ignored with a warning");
  check(Y.parseTimeFile(txt, "time-mac-Laptop2.json").clamps.length === 1 && Y.parseTimeFile(txt, "time-workpc.json").clamps.length === 0, "OV31 a conflict copy of mac's file counts; the same record under another machine's name doesn't");
  const late = Y.parseTimeFile(Y.serialize("mac", [], at(real - 2 * H), [], [plan.clamp]), "time-mac.json");
  check(late.clamps.length === 0 && /unreadable/.test(late.bad || ""), "OV32 a clamp whose time is later than its own file's time is refused");
  // L1: bounds on read (QA P3: a back-dated clamp re-stamped a normal past edit).
  const p10 = ev("imac", "imac.p10", real - 5 * H, "i-x", 10), p20 = ev("mac", "mac.p20", real - 4 * H, "i-x", 20), pPrev = ev("imac", "imac.prev", real - 6 * H, "i-w", 3);
  const base = [p10, p20, pPrev], back = { id: "mac.f1", by: "mac", at: "2020-01-01T00:00:00.000Z", files: [] };
  const tryItem = it => view(Y.applyClamps(base, [Object.assign({}, back, { items: [it] })])).entries.find(e => e.id === "i-x").minutes;
  check(view(base).entries.find(e => e.id === "i-x").minutes === 20, "OV33 (setup) mac's later 20 wins");
  check(tryItem({ machine: "mac", eid: "mac.p20", ts: at(real - 5 * H - 1000), c: 0, from: p20.ts }) === 20, "OV34 QA P3: a clamp back-dated to 2020 re-stamps nothing (no record before overrides existed)");
  const bp = Y.parseTimeFile(Y.serialize("mac", [], at(real), [], [Object.assign({}, back, { items: [{ machine: "mac", eid: "mac.p20", ts: at(real - 5 * H - 1000), c: 0, from: p20.ts }] })]), "time-mac.json");
  check(bp.clamps.length === 0 && /unreadable/.test(bp.bad || ""), "OV35 and it is dropped with a warning when read");
  const recent = { id: "mac.f2", by: "mac", at: at(real - 6 * H), files: [] }, tryR = it => view(Y.applyClamps(base, [Object.assign({}, recent, { items: [it] })])).entries.find(e => e.id === "i-x").minutes;
  check(tryR({ machine: "mac", eid: "mac.p20", ts: "2026-11-29T08:00:00.000Z", c: 0, from: p20.ts }) === 20, "OV35b a clamp can't move a stamp to before the entry's own date");
  const withFloor = base.concat([ev("mac", "mac.prev", real - 4.5 * H, "i-v", 4)]);
  check(view(Y.applyClamps(withFloor, [Object.assign({}, back, { items: [{ machine: "mac", eid: "mac.p20", ts: at(real - 5 * H - 1000), c: 0, from: p20.ts }] })])).entries.find(e => e.id === "i-x").minutes === 20,
    "OV36 a clamp can't move a stamp below that machine's last correct stamp");
  check(tryItem({ machine: "mac", eid: "mac.p20", ts: at(real - 5 * H - 1000), c: 0 }) === 20 && tryItem({ machine: "mac", eid: "mac.p20", ts: at(real - 5 * H - 1000), c: 0, from: at(real) }) === 20,
    "OV37 an item without its original stamp (from), or naming a different one, is ignored");
  // Honest overrides still pass every reader check, including on a reader with another time zone's idea of the date.
  const h = Y.clampPlan(all.concat([ev("mac", "mac.inf", real + 6 * H, "i-r", 30, { c: 1 })]), real, { by: "mac" });
  check(h.changed === 2 && Y.applyClamps(all.concat([ev("mac", "mac.inf", real + 6 * H, "i-r", 30, { c: 1 })]), [h.clamp]).every(e => Date.parse(e.ts) <= real + 5 * 60000), "OV38 an honest override passes every reader check");
}

// ---- 00.14.001 round 3: QA R2-M1 (strict no-GitHub proof) and R2-L1 (Undo withdraws the file-time acknowledgement) ----
{
  const real = Date.parse("2026-11-30T18:00:00Z"), H = 3.6e6, at = ms => new Date(ms).toISOString();
  const ev = (machine, eid, ms, id, min) => ({ eid, ts: at(ms), c: 0, machine, op: "upsert", id, data: E(id, min, { date: "2026-11-30" }) });
  // QA probe P2c: this clock (alpha) 3 h SLOW, GitHub sync off.  beta's main file was saved 6 h ago (real time); beta's newer edit (50,
  // 1 h ago) sits only in a OneDrive conflict copy.  alpha's own older edit is 40.
  const alphaNow = real - 3 * H, a40 = ev("alpha", "alpha.40", alphaNow - 2 * H, "i-p", 40), bOld = ev("beta", "beta.old", real - 7 * H, "i-q", 1), b50 = ev("beta", "beta.50", real - H, "i-p", 50);
  const files = { "time-beta.json": [bOld], "time-beta-MacMini.json": [bOld, b50] };
  const times = { "time-beta.json": at(real - 6 * H), "time-beta-MacMini.json": at(real - H + 1000) };
  const rep = Y.aheadReport([bOld, b50], times, alphaNow, []);
  const g = Y.overrideGate({ hubOn: false, offenders: rep.offenders, fileTimes: times, files, nowMs: alphaNow, final: true });
  check(rep.offenders.some(o => o.machine === "beta") && !g.ok && g.unproven.includes("beta"), `OV39 QA P2c: an old main file next to a newer conflict copy proves nothing; refused (${g.why})`);
  check(view(Y.quarantine([a40, bOld, b50], alphaNow, 24).live).entries.find(e => e.id === "i-p").minutes === 50, "OV40 QA P2c: beta's newer 50 still wins");
  // Each strict condition on its own (no conflict-copy file time ahead, so only that condition can refuse):
  const t2 = { "time-beta.json": at(real - 6 * H), "time-beta-MacMini.json": at(real - 6 * H) };
  const gOnly = Y.overrideGate({ hubOn: false, offenders: Y.aheadReport([bOld, b50], t2, alphaNow, []).offenders, fileTimes: t2, files, nowMs: alphaNow, final: true });
  check(!gOnly.ok && /only in a conflict copy/.test(gOnly.reasons.beta), "OV41 refused when an ahead edit is only in a conflict copy, even with no file time ahead");
  // The reported case passes: imac's main file holds its stale edit and was saved after its newest normal stamp.
  const iOk = ev("imac", "imac.ok", real - 2 * H, "i-a", 1), iSt = ev("imac", "imac.st", real + 6 * H, "i-b", 2);
  const fOk = { "time-imac.json": [iOk, iSt] }, tOk = { "time-imac.json": at(real - 60000) }, rOk = Y.aheadReport([iOk, iSt], tOk, real, []);
  check(Y.overrideGate({ hubOn: false, offenders: rOk.offenders, fileTimes: tOk, files: fOk, nowMs: real, final: true }).ok, "OV42 the reported case (main file holds the stale edit, saved since with a current clock) is allowed");
  const iNew = ev("imac", "imac.new", real - 30000, "i-c", 3), fNew = { "time-imac.json": [iOk, iSt], "time-imac-Copy.json": [iOk, iSt, iNew] }, tNew = { "time-imac.json": at(real - 60000), "time-imac-Copy.json": at(real - 20000) };
  const gNew = Y.overrideGate({ hubOn: false, offenders: Y.aheadReport([iOk, iSt, iNew], tNew, real, []).offenders, fileTimes: tNew, files: fNew, nowMs: real, final: true });
  check(!gNew.ok && /newer than its last save/.test(gNew.reasons.imac), "OV43 refused when a conflict copy holds a normal edit newer than the main file's save");
  const tAhead = { "time-imac.json": at(real - 60000), "time-imac-Copy.json": at(real + 2 * H) }, fA = { "time-imac.json": [iOk, iSt], "time-imac-Copy.json": [iOk] };
  const gA = Y.overrideGate({ hubOn: false, offenders: Y.aheadReport([iOk, iSt], tAhead, real, []).offenders, fileTimes: tAhead, files: fA, nowMs: real, final: true });
  check(!gA.ok && /itself ahead/.test(gA.reasons.imac), "OV44 refused while any of the machine's files, a conflict copy included, is itself ahead");
  const gVoid = Y.overrideGate({ hubOn: false, offenders: rOk.offenders, fileTimes: { "time-imac.json": at(real - 60000), "time-imac-Old.json": at(real - 9 * H) },
    files: { "time-imac.json": [iOk, iSt, Object.assign(ev("imac", "imac.rep", real - 2 * H + 1, "i-d", 4), { sup: "imac.orig" })], "time-imac-Old.json": [ev("imac", "imac.orig", real + 9 * H, "i-d", 9)] }, nowMs: real, final: true });
  check(gVoid.ok, "OV45 a repaired (superseded) original left in an old conflict copy doesn't block the proof");
  // R2-L1: after Undo the stale file time trips the guard again.
  const k = { id: "mac.u1", by: "mac", at: at(real), items: [], files: [{ name: "time-imac.json", updated_at: at(real + 6 * H) }] }, ft = { "time-imac.json": at(real + 6 * H) };
  check(Y.aheadReport([], ft, real, [k]).offenders.length === 0 && Y.aheadReport([], ft, real, [k], [{ by: "mac", id: "mac.u1" }]).offenders.length === 1
    && Y.fileTimeAcked("time-imac.json", ft["time-imac.json"], [k]) && !Y.fileTimeAcked("time-imac.json", ft["time-imac.json"], [k], [{ by: "mac", id: "mac.u1" }]),
    "OV46 an undone override no longer acknowledges the stale file time: the guard trips again");
  check(Y.aheadReport([], ft, real, [k], [{ by: "imac", id: "mac.u1" }]).offenders.length === 0, "OV47 a revoke from another machine doesn't withdraw it");
}

// ---- 00.14.001 round 4: QA R3-M1 (adoption must not fake the proof), R3-L1 (adoption keeps clamps and undos), R3-I1 ----
{
  const real = Date.parse("2026-11-30T18:30:00Z"), H = 3.6e6, at = ms => new Date(ms).toISOString(), aNow = real - 3 * H;
  const ev = (machine, eid, ms, id, min, c) => ({ eid, ts: at(ms), c: c || 0, machine, op: "upsert", id, data: E(id, min, { date: "2026-11-30" }) });
  const old = ev("beta", "b.old", real - 10 * H, "y", 1), a40 = ev("alpha", "a.edit", real - 5 * H, "y", 40), b50 = ev("beta", "b.newer", real - H, "y", 50);
  const plain = Y.serialize("beta", [old, b50], at(real - H), []);
  const gateOf = (files, parsed, nowMs) => {   // as app.js aheadNow() + clockOverride() build it
    const ft = {}, ad = {}; Object.entries(parsed).forEach(([n, p]) => { ft[n] = p.updated_at; if (p.adopted) ad[n] = p.adopted; });
    const off = Y.aheadReport([].concat(...Object.values(files)), ft, nowMs, [], []).offenders;
    return Y.overrideGate({ hubOn: false, offenders: off, fileTimes: ft, files, adopted: ad, nowMs, final: true });
  };
  // QA's exact case: encrypted folder, this clock (alpha) 180 min slow, GitHub off, a plaintext time-beta.json holding the newer 50, adopted here
  const ad = Y.adoptTimeFile(plain, "time-beta.json", null, "alpha", at(aNow)), p = Y.parseTimeFile(ad.body, "time-beta.json");
  check(p.updated_at === at(real - H) && p.adopted && p.adopted.by === "alpha", `OV48 QA R3-M1: adoption keeps beta's own updated_at (not this clock's now) and marks the file adopted by alpha (${p.updated_at})`);
  const g = gateOf({ "time-beta.json": p.events }, { "time-beta.json": p }, aNow);
  check(!g.ok && !/agrees/.test(g.why), `OV49 QA R3-M1: after adoption the override is refused, and nothing claims beta saved with an agreeing clock (${g.why})`);
  check(view(Y.quarantine([a40].concat(p.events), aNow, 24).live).entries.find(e => e.id === "y").minutes === 50, "OV50 QA R3-M1: beta's newer 50 still wins after adoption");
  // QA r3gate.js V5 through the real adoption path, including an old .enc copy that the old build stamped with this clock's now
  const oldEnc = Y.serialize("beta", [old, b50], at(aNow), []), ad2 = Y.adoptTimeFile(plain, "time-beta.json", oldEnc, "alpha", at(aNow)), p2 = Y.parseTimeFile(ad2.body, "time-beta.json");
  check(p2.updated_at === at(real - H) && !gateOf({ "time-alpha.json": [a40], "time-beta.json": p2.events }, { "time-beta.json": p2 }, aNow).ok, "OV51 QA V5 via adoptTimeFile: the later of the two updated_at values is kept, and the gate refuses after adoption");
  // The adopted mark on its own refuses: a file that would otherwise prove its machine (gamma was fast, has since saved correctly)
  const gOk = ev("gamma", "g.ok", real - 30 * H, "x", 10), gFut = ev("gamma", "g.fut", real + 6 * H, "z", 20);
  const gPlain = Y.serialize("gamma", [gOk, gFut], at(real - 20 * H), []), own = Y.parseTimeFile(gPlain, "time-gamma.json"), adp = Y.parseTimeFile(Y.adoptTimeFile(gPlain, "time-gamma.json", null, "alpha", at(real)).body, "time-gamma.json");
  check(gateOf({ "time-gamma.json": own.events }, { "time-gamma.json": own }, real).ok, "OV52 gamma's own save proves it (the reported case)");
  const gA = gateOf({ "time-gamma.json": adp.events }, { "time-gamma.json": adp }, real);
  check(!gA.ok && /adopted/.test(gA.reasons.gamma), `OV53 the same file adopted by this computer proves nothing: refused (${gA.reasons.gamma})`);
  check(Y.parseTimeFile(Y.serialize("gamma", [gOk, gFut], at(real), []), "time-gamma.json").adopted === null, "OV54 the owner's next own save carries no adopted mark");
  check(Y.parseTimeFile(Y.adoptTimeFile(gPlain, "time-gamma.json", null, "gamma", at(real)).body, "time-gamma.json").adopted === null, "OV55 a machine adopting its own plaintext file doesn't mark it");
  const forged = JSON.parse(gPlain); forged.adopted = { by: 42 }; const pf = Y.parseTimeFile(JSON.stringify(forged), "time-gamma.json");
  check(pf.adopted && pf.adopted.by === "?" && !gateOf({ "time-gamma.json": pf.events }, { "time-gamma.json": pf }, real).ok, "OV56 a malformed adopted mark still counts as adopted (refused)");
  // R3-L1: clamps and undo records of the plaintext file AND the old .enc copy survive adoption
  const bOk = ev("beta", "b.ok", real - 3 * H, "q", 1), bF1 = ev("beta", "b.f1", real + 5 * H, "q", 2), bF2 = ev("beta", "b.f2", real + 6 * H, "r", 3);
  const k1 = Y.clampPlan([bOk, bF1], real, { by: "beta" }).clamp, k2 = Object.assign(Y.clampPlan([bOk, bF2], real, { by: "beta" }).clamp, { id: "beta.k2" });
  const pl = Y.serialize("beta", [bOk, bF1, bF2], at(real), [], [k1], [{ id: k1.id, at: at(real) }]), oe = Y.serialize("beta", [bOk, bF2], at(real - 60000), [], [k2], [{ id: "beta.k0", at: at(real - 60000) }]);
  const pk = Y.parseTimeFile(Y.adoptTimeFile(pl, "time-beta.json", oe, "alpha", at(real)).body, "time-beta.json");
  check(pk.clamps.map(k => k.id).sort().join() === [k1.id, "beta.k2"].sort().join() && pk.revokes.map(r => r.id).sort().join() === [k1.id, "beta.k0"].sort().join() && pk.events.length === 3,
    `OV57 QA R3-L1: adoption keeps both copies' clamps and undo records (${pk.clamps.map(k => k.id)} / ${pk.revokes.map(r => r.id)})`);
  // R3-I1: check 3 matches the same edit (eid, ts, c), not just the eid (QA V4)
  const mainX = ev("beta", "b.x", real - 6 * H, "y", 45), copyX = ev("beta", "b.x", real - H, "y", 50);
  const fV4 = { "time-alpha.json": [a40], "time-beta.json": [old, mainX], "time-beta-PC.json": [copyX] }, tV4 = { "time-beta.json": at(real - 6 * H) };
  const gV4 = Y.overrideGate({ hubOn: false, offenders: Y.aheadReport([old, mainX, copyX], tV4, aNow, []).offenders, fileTimes: tV4, files: fV4, nowMs: aNow, final: true });
  check(!gV4.ok && /only in a conflict copy/.test(gV4.reasons.beta), "OV58 QA R3-I1 (V4): the same eid with another stamp in a conflict copy is not 'in the main file': refused");
  const cX = Object.assign({}, copyX, { c: 1, ts: mainX.ts });
  const fC = { "time-beta.json": [old, mainX], "time-beta-PC.json": [cX] }, gC = Y.overrideGate({ hubOn: false, offenders: [{ machine: "beta", kind: "stamps" }], fileTimes: tV4, files: Object.assign({}, fC, { "time-beta-PC.json": [Object.assign({}, cX, { ts: at(real + H) })] }), nowMs: aNow, final: true });
  check(!gC.ok, "OV59 R3-I1: a different counter c for the same eid is a different edit too");
}
console.log(`\n${pass}/${pass + fail} passed`); if (fail) process.exit(1);
