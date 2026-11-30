/* Activity Dashboard — multi-machine time sync (pure functions, no DOM, no I/O). window.DASH.sync
   Each machine appends events to Data/time-<machine>.json only. Every machine reads all Data/time-*.json files
   (including OneDrive conflict copies such as time-mac-Laptop2.json) and folds them the same way:
   events de-duplicated by eid; per entry, last writer wins by (ts, then machine name, then eid). */
(function (g) {
  "use strict";
  const MACHINE_RE = /^[a-z0-9]{1,20}$/;          // no hyphens, so "time-<machine>.json" is unambiguous
  const TIME_FILE_RE = /^time-(?!store\.json$).+\.json$/i;          // own file + any conflict copy (00.11.000: not time-store.json, the encrypted time log)
  const OPS = ["upsert", "remove", "map", "flag"];   // 00.05: "flag" = key-account star, Done/Snooze overlay, internal person (data.on boolean)
  const FUTURE_MS = 5 * 60 * 1000;                 // a stamp more than 5 min ahead of this clock -> ⚠ on the sync chip
  let counter = 0;
  const pad = (n, w) => String(n).padStart(w, "0");
  // Hybrid logical clock (F3): stamp = max(local clock, newest stamp seen) with a logical counter c for ties.
  function clock() {
    const st = { ms: 0, c: 0 };
    return {
      observe(evs) { (evs || []).forEach(e => { const m = Date.parse(e.ts); if (m > st.ms || (m === st.ms && (e.c || 0) > st.c)) { st.ms = m; st.c = e.c || 0; } }); },
      tick(nowMs) { if (nowMs > st.ms) { st.ms = nowMs; st.c = 0; } else st.c += 1; return { ts: new Date(st.ms).toISOString(), c: st.c }; },
      state: () => ({ ms: st.ms, c: st.c }),
    };
  }
  // Stable content string (sorted keys) used to break same-id ties deterministically (F3b).
  function canon(v) { if (Array.isArray(v)) return "[" + v.map(canon).join(",") + "]"; if (v && typeof v === "object") return "{" + Object.keys(v).sort().map(k => JSON.stringify(k) + ":" + canon(v[k])).join(",") + "}"; return JSON.stringify(v); }
  function hash(str) { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); }
  // Base machine of a time file name: time-mac.json, time-mac-Laptop2.json, "time-mac (1).json", Time-Mac.JSON -> "mac" (F6).
  function fileMachine(name) { const m = /^time-([a-z0-9]{1,20})(?:[^a-z0-9][^/]*)?\.json$/i.exec(name || ""); return m ? m[1].toLowerCase() : null; }

  function fileName(machine) { return `time-${machine}.json`; }
  function isTimeFile(name) { return TIME_FILE_RE.test(name); }
  function validMachine(m) { return MACHINE_RE.test(m || "") && m !== "store"; }   // 00.11.000: "store" is reserved (time-store.json)
  // F4: zero-padded counter so eids also sort in creation order as strings
  function makeEid(machine, nowMs) { counter = (counter + 1) % 1e8; return `${machine}.${pad(nowMs.toString(36), 9)}.${pad(counter, 8)}.${Math.random().toString(36).slice(2, 6)}`; }
  // Order: stamp (UTC ms, numeric), logical counter (numeric), machine, eid, then content.
  function cmp(a, b) {
    const ta = Date.parse(a.ts), tb = Date.parse(b.ts); if (ta !== tb) return ta < tb ? -1 : 1;
    const ca = a.c || 0, cb = b.c || 0; if (ca !== cb) return ca < cb ? -1 : 1;
    if (a.machine !== b.machine) return a.machine < b.machine ? -1 : 1;
    if (a.eid !== b.eid) return a.eid < b.eid ? -1 : 1;
    const xa = canon(a), xb = canon(b); return xa < xb ? -1 : xa > xb ? 1 : 0;
  }
  // F3: every stamp is normalised to UTC "YYYY-MM-DDTHH:MM:SS.sssZ"; c is a non-negative integer.
  function normalize(e) { const m = Date.parse(e.ts); if (isNaN(m)) return null; return Object.assign({}, e, { ts: new Date(m).toISOString(), c: Number.isInteger(e.c) && e.c >= 0 ? e.c : 0 }); }
  function validEvent(e) {
    return e && typeof e.eid === "string" && typeof e.ts === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/.test(e.ts) && !isNaN(Date.parse(e.ts)) && validMachine(e.machine)
      && (e.c === undefined || (Number.isInteger(e.c) && e.c >= 0)) && (e.sup === undefined || typeof e.sup === "string")
      && OPS.includes(e.op) && typeof e.id === "string" && e.id.length > 0 && (e.op === "remove" || (e.data && typeof e.data === "object"))
      && (e.op !== "flag" || (/^[a-z]+:.+/.test(e.id) && typeof e.data.on === "boolean"));
  }
  // Parse one time file. Returns {machine, events, bad} — never throws on content, so one broken file can't stop the merge.
  function parseTimeFile(text, name) {
    let o; try { o = JSON.parse(text); } catch (e) { return { machine: null, events: [], bad: `${name}: not valid JSON` }; }
    const kinds = ["dash-time-log"].concat((g.DASH_CONFIG && g.DASH_CONFIG.legacyTimeKinds) || []);   // 00.03: older builds' time logs
    if (!o || !kinds.includes(o.kind) || o.version !== 1 || !Array.isArray(o.events)) return { machine: null, events: [], bad: `${name}: not an Activity Dashboard time log` };
    const base = fileMachine(name), probs = [];
    let events = o.events.filter(validEvent).map(normalize);
    if (events.length !== o.events.length) probs.push(`${o.events.length - events.length} invalid event(s) ignored`);
    if (!base) return { machine: null, events: [], bad: `${name}: machine name can't be read from the file name (a–z, 0–9, up to 20) — file ignored` };   // D6
    { const n = events.length; events = events.filter(e => e.machine === base); if (events.length !== n) probs.push(`${n - events.length} event(s) from another machine ignored (file belongs to "${base}")`); }
    const reports = Array.isArray(o.clock_reports) ? o.clock_reports.filter(r => r && validMachine(r.about) && Number.isFinite(r.ahead_min)).map(r => {
      const x = { about: r.about, ahead_min: r.ahead_min }; if (typeof r.at === "string" && !isNaN(Date.parse(r.at))) x.at = new Date(Date.parse(r.at)).toISOString(); return x; }) : [];   // 00.09.001: optional "at"
    const upd = typeof o.updated_at === "string" && !isNaN(Date.parse(o.updated_at)) ? o.updated_at : null;
    const clamps = parseClamps(o.clock_clamps, base, upd); if (clamps.bad) probs.push(clamps.bad);   // 00.14.001: clock override records (own machine's only)
    const revokes = parseRevokes(o.clock_revokes, base);
    // QA R3-M1: any "adopted" key at all (even a malformed one) means this file isn't a save by its own machine
    const adopted = o.adopted === undefined ? null : { by: o.adopted && typeof o.adopted.by === "string" && validMachine(o.adopted.by) ? o.adopted.by : "?", at: o.adopted && isoOk(o.adopted.at) ? new Date(Date.parse(o.adopted.at)).toISOString() : null };
    return { machine: base, events, reports, clamps: clamps.list, revokes, adopted, updated_at: typeof o.updated_at === "string" && !isNaN(Date.parse(o.updated_at)) ? new Date(Date.parse(o.updated_at)).toISOString() : null, bad: probs.length ? `${name}: ${probs.join("; ")}` : null };
  }
  // 00.09.001 (O1): a clock report counts for 24 h from when it was made ("at") or from the reporter's last write (the file's
  // updated_at), whichever is earlier. Older reports are ignored, so a fixed clock stops being flagged.
  function liveReport(r, fileUpdated, nowMs, hours) {
    // F5: a stamp more than FUTURE_MS ahead is not trusted; with both stamps, the earlier one counts (expires first)
    const ts = [Date.parse(r.at || ""), Date.parse(fileUpdated || "")].filter(t => !isNaN(t) && t <= nowMs + FUTURE_MS);
    if (!ts.length) return false;
    return nowMs - Math.min(...ts) <= (hours || 24) * 3.6e6;
  }
  // reports: [{about, ahead_min}] — this machine telling the others their clock looks ahead (D5: the warning shows on both)
  // adopted (QA R3-M1): {by, at} when ANOTHER computer re-saved this machine's file (a plaintext copy adopted into an encrypted
  // folder).  The owner's own saves never carry it, so the mark lasts until the owner itself writes its file again.
  function serialize(machine, events, nowIso, reports, clamps, revokes, adopted) {
    const own = dedupe(events.filter(e => e.machine === machine)).sort(cmp);
    const o = { app: "activity-dashboard", kind: "dash-time-log", version: 1, machine, updated_at: nowIso, events: own };
    if (reports && reports.length) o.clock_reports = reports;
    if (clamps && clamps.length) o.clock_clamps = clamps.map(k => ({ id: k.id, by: k.by, at: k.at, items: k.items, files: k.files }));   // 00.14.001: this machine's clock overrides; every machine applies them
    if (revokes && revokes.length) o.clock_revokes = revokes.map(r => ({ id: r.id, at: r.at }));   // and their undos
    if (adopted && adopted.by) o.adopted = { by: adopted.by, at: adopted.at };
    return JSON.stringify(o, null, 1) + "\n";
  }
  // Same eid twice with different content (corrupt/hand-edited file): keep the greater one by cmp, whatever the file order (F3b).
  function dedupe(events) { const m = new Map(); events.forEach(e => { if (!validEvent(e)) return; e = normalize(e); const o = m.get(e.eid); if (!o || cmp(e, o) > 0) m.set(e.eid, e); }); return [...m.values()]; }
  function futureStamps(events, nowMs, except) { return dedupe(events).filter(e => e.machine !== except && Date.parse(e.ts) > nowMs + FUTURE_MS); }
  // D5: stamps more than holdHours ahead of real time are held back: not folded, not observed by the clock, until time catches up.
  // DH6: "sup" only voids an event from the SAME machine (a machine can only repair its own events).
  function supersededBy(events) { return new Set((events || []).filter(e => e && e.sup).map(e => e.machine + "|" + e.sup)); }
  const isVoided = (set, e) => set.has(e.machine + "|" + e.eid);
  function quarantine(events, nowMs, holdHours) {
    const lim = nowMs + (holdHours > 0 ? holdHours : 24) * 3600e3, live = [], held = [];
    const voided = supersededBy(events);
    (events || []).forEach(e => { if (isVoided(voided, e)) return; (Date.parse(e.ts) > lim ? held : live).push(e); }); return { live, held };
  }
  // Repair (DG5). This machine's own stamps more than 5 min ahead of now are re-stamped as NEW events that supersede the
  // originals ("sup" = original eid), so a conflict copy holding the original can't revive it.
  // Intent ordering: the re-stamped events go right after this machine's newest stamp that was NOT ahead (L), keeping their
  // original order with the counter. So anything another machine did after L — after this clock went wrong — still wins;
  // limit: another machine's edit made between L and the wrong-clock edit also wins (the safe side). Never later than now.
  // DH1/DI1: floor for a re-stamp — meeting start + 1 ms (removal + 2 ms), else the entry's date + 1 ms; never 1970.
  function lowerBound(e, startOf) {
    const evId = (e.data && e.data.eventId) || (/^cal:(.+)$/.exec(e.id || "") || [])[1];
    const ev = evId && startOf ? startOf(evId) : null, st = ev && typeof ev === "object" ? ev.start : ev;
    if (st && !isNaN(Date.parse(st))) return Date.parse(st) + (e.op === "remove" ? 2 : 1);
    const d = e.data && e.data.date; if (d && /^\d{4}-\d{2}-\d{2}$/.test(d) && !isNaN(Date.parse(`${d}T00:00:00`))) return Date.parse(`${d}T00:00:00`) + 1;
    return null;
  }
  function restamp(events, machine, clk, nowMs, startOf) {
    const all = dedupe(events), lim = nowMs + FUTURE_MS, mine = all.filter(e => e.machine === machine);
    const bad = mine.filter(e => Date.parse(e.ts) > lim && !e.sup).sort(cmp);
    const voided = supersededBy(all), todo = bad.filter(e => !isVoided(voided, e));
    if (!todo.length) return { events: all, changed: 0 };
    const ok = mine.filter(e => Date.parse(e.ts) <= lim && !todo.includes(e)).sort(cmp), last = ok[ok.length - 1];
    // DI1: each event goes to max(last correct stamp, its own floor) — floor = meeting start + 1 ms (removal + 2 ms),
    // else entry date + 1 ms — capped at now. Events of one entry share the highest base; the counter keeps their order.
    const lastMs = last ? Date.parse(last.ts) : null, base = new Map();
    todo.forEach(e => { const lb = lowerBound(e, startOf); let v = lastMs == null ? (lb == null ? nowMs : lb) : (lb == null ? lastMs : Math.max(lastMs, lb)); v = Math.min(v, nowMs); base.set(e.id, Math.max(base.get(e.id) ?? -Infinity, v)); });
    const cnt = new Map();
    const fresh = todo.map(e => { const b = base.get(e.id); let c = cnt.has(e.id) ? cnt.get(e.id) + 1 : (last && lastMs === b ? (last.c || 0) + 1 : 0); cnt.set(e.id, c);
      return Object.assign({}, e, { eid: makeEid(machine, nowMs), ts: new Date(b).toISOString(), c, sup: e.eid }); });
    const at = fresh.map(e => e.ts).sort()[0];
    return { events: all.filter(e => !todo.includes(e)).concat(fresh), changed: fresh.length, at };
  }
  // DG5c: this clock looks behind if another machine's stamp or file time is more than 5 min ahead of it.
  function clockLooksBehind(otherEvents, otherFileTimes, nowMs) {
    const lim = nowMs + FUTURE_MS; return (otherEvents || []).some(e => Date.parse(e.ts) > lim) || (otherFileTimes || []).some(t => t && Date.parse(t) > lim);
  }

  // ---------- 00.14.001: clock override ----------
  // A stale future stamp (written while some computer's clock was fast, e.g. a Linux box reading a local-time built-in clock as UTC
  // at boot) keeps tripping the DG5c guard until real time passes it, and it keeps beating newer edits.  The override is a CLAMP
  // record, written by the computer that runs it into its own time file ("clock_clamps") and applied by every computer the same way:
  //   {id, by, at, items: [{machine, eid, ts, c, from}], files: [{name, updated_at}]}
  // items re-stamp named future-dated events (any machine's) to ts/c; files acknowledge a stale future file time (updated_at).
  // An undo is a REVOKE record in the same machine's file ("clock_revokes": [{id, at}]); every reader drops a revoked clamp.
  // What every reader checks (QA L1), so a corrupt or old record is limited, though not made harmless:
  //   - a record (clamp or revoke) counts only from its own machine's file: by === the file's machine (conflict copies of that
  //     machine count; another machine's file doesn't);
  //   - a clamp's "at" may not be later than its file's updated_at (+5 min);
  //   - an item applies only to the exact stamp it names (from === the event's ts), only if that stamp was more than 5 min ahead of
  //     "at", only to move it EARLIER, never to a stamp later than at + 5 min, never before the event's own date, and never before
  //     that machine's last correct stamp as of "at" (its newest other stamp not more than 5 min ahead of "at").
  //   - "at" may not be earlier than CLAMP_EPOCH (when overrides first existed), so a record can't be back-dated to before them.
  // Not checked: whether "at" itself is true after that.  A record that back-dates its own "at" can still reorder within those bounds; anyone
  // who can write the Data folder is trusted anyway.  The writer only writes a clamp after a server check, or proof that every
  // machine that looked ahead has since saved with a correct clock (overrideGate).
  const CLAMP_EPOCH = Date.parse("2026-11-30T00:00:00Z"), MAX_CLAMP_ITEMS = 5000, ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;
  const isoOk = t => typeof t === "string" && ISO_RE.test(t) && !isNaN(Date.parse(t)), iso = t => new Date(Date.parse(t)).toISOString();
  // base: the machine of the file being read (fileMachine(name)); fileTime: that file's updated_at.  Both omitted = this machine's own list.
  function parseClamps(raw, base, fileTime) {
    if (raw === undefined) return { list: [] };
    if (!Array.isArray(raw)) return { list: [], bad: "clock_clamps is not a list; ignored" };
    let dropped = 0, foreign = 0; const list = [];
    raw.forEach(k => {
      const ok = k && typeof k === "object" && typeof k.id === "string" && k.id.length <= 80 && validMachine(k.by) && isoOk(k.at) && Array.isArray(k.items) && k.items.length <= MAX_CLAMP_ITEMS;
      if (!ok) { dropped++; return; }
      if (base !== undefined && k.by !== base) { foreign++; return; }
      if (Date.parse(k.at) < CLAMP_EPOCH) { dropped++; return; }
      if (fileTime !== undefined && !(isoOk(fileTime) && Date.parse(k.at) <= Date.parse(fileTime) + FUTURE_MS)) { dropped++; return; }
      const items = k.items.filter(it => it && validMachine(it.machine) && typeof it.eid === "string" && it.eid.length > 0 && it.eid.length <= 200 && isoOk(it.ts) && Number.isInteger(it.c) && it.c >= 0 && isoOk(it.from))
        .map(it => ({ machine: it.machine, eid: it.eid, ts: iso(it.ts), c: it.c, from: iso(it.from) }));
      const files = (Array.isArray(k.files) ? k.files : []).filter(f => f && typeof f.name === "string" && fileMachine(f.name) && isoOk(f.updated_at)).map(f => ({ name: f.name, updated_at: iso(f.updated_at) }));
      if (items.length !== k.items.length) dropped++;
      list.push({ id: k.id, by: k.by, at: iso(k.at), items, files });
    });
    const probs = []; if (dropped) probs.push(`${dropped} clock override record(s) partly or fully unreadable; skipped`); if (foreign) probs.push(`${foreign} clock override record(s) from another machine ignored`);
    return probs.length ? { list, bad: probs.join("; ") } : { list };
  }
  function parseRevokes(raw, base) {
    if (!Array.isArray(raw)) return [];
    return raw.filter(r => r && typeof r.id === "string" && r.id.length <= 80 && isoOk(r.at)).map(r => ({ id: r.id, at: iso(r.at), by: base }));
  }
  // The newest stamp of machine m that is not more than 5 min ahead of limMs, ignoring the eids in skip.
  // The earliest moment the event's own date can start anywhere (UTC midnight - 14 h), so every machine computes the same floor.
  function dayFloor(e) { const d = e.data && e.data.date; return d && /^\d{4}-\d{2}-\d{2}$/.test(d) && !isNaN(Date.parse(`${d}T00:00:00Z`)) ? Date.parse(`${d}T00:00:00Z`) - 14 * 3600e3 : null; }
  function lastCorrect(evs, m, limMs, skip) { let best = null; evs.forEach(e => { if (e.machine !== m || skip.has(e.eid)) return; const t = Date.parse(e.ts); if (t <= limMs && (best == null || t > best)) best = t; }); return best; }
  // Effective stamps: each clamped event gets the EARLIEST valid clamp naming it (same answer whatever the file order).
  // revokes: [{by, id}] — clamps that were undone.  Only an entry date bounds a clamp on read (not the calendar), so every machine agrees.
  function applyClamps(events, clamps, revokes) {
    const gone = new Set((revokes || []).map(r => r.by + "|" + r.id)), live = (clamps || []).filter(k => !gone.has(k.by + "|" + k.id) && Date.parse(k.at) >= CLAMP_EPOCH);
    if (!live.some(k => (k.items || []).length)) return events || [];
    const evs = events || [], byEid = new Map(); evs.forEach(e => { const k = e.machine + "|" + e.eid; if (!byEid.has(k)) byEid.set(k, e); });
    // The floor ignores every clamp target and every repaired original, so it is never above what the writer saw as "last correct".
    const voided = supersededBy(evs), skip = new Set(); live.forEach(k => (k.items || []).forEach(it => skip.add(it.eid))); evs.forEach(e => { if (isVoided(voided, e)) skip.add(e.eid); });
    const cand = new Map();
    live.forEach(k => {
      const at = Date.parse(k.at), lim = at + FUTURE_MS, floors = new Map();
      (k.items || []).forEach(it => {
        const e = byEid.get(it.machine + "|" + it.eid); if (!e) return;
        const ms = Date.parse(e.ts), to = Date.parse(it.ts);
        if (it.from === undefined || Date.parse(it.from) !== ms) return;                     // only the exact stamp it names
        if (!(ms > lim) || !(to < ms) || to > lim) return;                                  // a stale future stamp, only earlier, never itself ahead
        const lb = dayFloor(e); if (lb != null && to < Math.min(lb, at)) return;              // never before the event's own date (any time zone)
        if (!floors.has(it.machine)) floors.set(it.machine, lastCorrect(evs, it.machine, lim, skip));
        const fl = floors.get(it.machine); if (fl != null && to < fl) return;               // never before that machine's last correct stamp
        const key = it.machine + "|" + it.eid; if (!cand.has(key)) cand.set(key, []); cand.get(key).push({ ts: it.ts, c: it.c });
      });
    });
    if (!cand.size) return evs;
    return evs.map(e => {
      const cs = cand.get(e.machine + "|" + e.eid); if (!cs) return e;
      let best = null; cs.forEach(k => { const to = Date.parse(k.ts); if (!best || to < Date.parse(best.ts) || (to === Date.parse(best.ts) && k.c < best.c)) best = k; });
      return Object.assign({}, e, { ts: best.ts, c: best.c });
    });
  }
  // A file time acknowledged by a clamp (same file, not later than the acknowledged time) no longer trips the guard.
  // revokes (QA R2-L1): an undone clamp acknowledges nothing, so after Undo a stale future file time trips the guard again.
  const unrevoked = (clamps, revokes) => { const gone = new Set((revokes || []).map(r => r.by + "|" + r.id)); return (clamps || []).filter(k => !gone.has(k.by + "|" + k.id)); };
  function fileTimeAcked(name, t, clamps, revokes) {
    const ms = Date.parse(t || ""); if (isNaN(ms)) return false;
    return unrevoked(clamps, revokes).some(k => (k.files || []).some(f => f.name === name && ms <= Date.parse(f.updated_at)));
  }
  // What is ahead of this clock, per machine: event stamps (count, latest) and file times.  events: effective (clamped) events of
  // the OTHER machines; fileTimes: {fileName: updated_at} of the other machines' files.  Acknowledged file times are left out.
  function aheadReport(otherEvents, fileTimes, nowMs, clamps, revokes) {
    const lim = nowMs + FUTURE_MS, by = new Map(), files = [];
    dedupe(otherEvents || []).forEach(e => { const ms = Date.parse(e.ts); if (!(ms > lim)) return;
      const o = by.get(e.machine) || { machine: e.machine, kind: "stamps", count: 0, latest: e.ts, aheadMs: 0 };
      o.count++; if (ms > Date.parse(o.latest)) o.latest = e.ts; o.aheadMs = Date.parse(o.latest) - nowMs; by.set(e.machine, o); });
    Object.keys(fileTimes || {}).sort().forEach(n => { const t = fileTimes[n], ms = Date.parse(t || "");
      if (ms > lim && !fileTimeAcked(n, t, clamps, revokes)) files.push({ machine: fileMachine(n), kind: "file", file: n, latest: new Date(ms).toISOString(), aheadMs: ms - nowMs }); });
    const offenders = [...by.values()].sort((a, b) => a.machine < b.machine ? -1 : 1).concat(files);
    return { offenders, maxAheadMs: offenders.reduce((a, o) => Math.max(a, o.aheadMs), 0) };
  }
  // The clamp for the override.  Every live future-dated event (all machines, this one too) is re-stamped, in its current fold
  // order (so an edit made after seeing a future stamp still comes after it), to just after ITS machine's newest correct stamp
  // (L), never before its meeting start or entry date, and capped at now (or L, when L is already up to 5 min ahead).  So anything
  // another computer changed after that computer's clock went wrong now wins, as with Repair (DG5): the safe side.
  function clampPlan(events, nowMs, opts) {
    opts = opts || {}; const startOf = opts.startOf, lim = nowMs + FUTURE_MS;
    const all = dedupe(events), voided = supersededBy(all), live = all.filter(e => !isVoided(voided, e));
    const fut = live.filter(e => Date.parse(e.ts) > lim).sort(cmp), last = new Map();
    live.forEach(e => { if (Date.parse(e.ts) > lim) return; const o = last.get(e.machine); if (!o || cmp(e, o) > 0) last.set(e.machine, e); });
    const gt = (a, b) => a.ms > b.ms || (a.ms === b.ms && a.c > b.c);
    let prev = null; const items = [], byMachine = {};
    fut.forEach(e => {
      const L = last.get(e.machine), lm = L ? { ms: Date.parse(L.ts), c: (L.c || 0) + 1 } : null, lbv = lowerBound(e, startOf);
      let t = lm || { ms: lbv == null ? nowMs : lbv, c: 0 };
      if (lm && lbv != null && lbv > lm.ms) t = { ms: lbv, c: 0 };
      const capMs = Math.max(nowMs, lm ? lm.ms : -Infinity); if (t.ms > capMs) t = lm && lm.ms === capMs ? lm : { ms: capMs, c: 0 };
      if (prev && !gt(t, prev)) t = { ms: prev.ms, c: prev.c + 1 };
      prev = t; byMachine[e.machine] = (byMachine[e.machine] || 0) + 1;
      items.push({ machine: e.machine, eid: e.eid, ts: new Date(t.ms).toISOString(), c: t.c, from: e.ts });
    });
    const files = Object.keys(opts.fileTimes || {}).sort().filter(n => Date.parse(opts.fileTimes[n] || "") > lim).map(n => ({ name: n, updated_at: iso(opts.fileTimes[n]) }));
    const at = new Date(nowMs).toISOString();
    const clamp = { id: `${opts.by || "x"}.${nowMs.toString(36)}`, by: opts.by, at, items, files };
    return { clamp, changed: items.length, byMachine, tooMany: items.length > MAX_CLAMP_ITEMS };
  }
  // Which entries would show something different after the clamp (shown in the confirm step, so nothing changes silently).
  function clampPreview(events, clamps, clamp, nowMs, holdHours, revokes) {
    const view = cs => { const q = quarantine(applyClamps(events, cs, revokes), nowMs, holdHours); return materialize(fold(q.live)); };
    const a = view(clamps || []), b = view((clamps || []).concat([clamp]));
    const ma = new Map(a.entries.map(e => [e.id, canon(e)])), mb = new Map(b.entries.map(e => [e.id, canon(e)])), ids = new Set();
    new Set([...ma.keys(), ...mb.keys()]).forEach(id => { if (ma.get(id) !== mb.get(id)) ids.add(id); });
    [["domainMap"], ["flags"]].forEach(([k]) => { const x = a[k] || {}, y = b[k] || {}; new Set(Object.keys(x).concat(Object.keys(y))).forEach(id => { if (canon(x[id]) !== canon(y[id])) ids.add(k + ":" + id); }); });
    return { changedIds: [...ids].sort() };
  }
  // Server time check (00.14.001).  reading = {serverMs, perf} from the hub (GitHub's commit time on a write, or a readable Date
  // header): the server's clock at the moment performance.now() read perf.  perf is monotonic, so changing the wall clock later
  // doesn't fool the estimate.  Returns null when there is no reading, or it is older than maxAgeMs.
  const SERVER_TOL_MS = 2 * 60 * 1000;
  function serverSkew(reading, nowMs, perfNow, maxAgeMs) {
    if (!reading || !Number.isFinite(reading.serverMs) || !Number.isFinite(reading.perf) || !Number.isFinite(perfNow)) return null;
    const age = perfNow - reading.perf; if (age < 0 || age > (maxAgeMs || 10 * 60 * 1000)) return null;
    const skewMs = nowMs - (reading.serverMs + age);   // > 0: this clock is ahead of the server; < 0: behind
    return { skewMs, ageMs: age, ok: Math.abs(skewMs) <= SERVER_TOL_MS, source: reading.source || "server" };
  }
  // QA M1: when may the override run?  Never on this computer's word alone, because a SLOW clock here looks exactly like a fast
  // clock elsewhere.  hubOn: GitHub sync is set up, so a fresh GitHub reading (skew) is required; none = refused (final) or
  // "pending" (the dialog may offer to read it on Apply).
  // hubOn false (QA R2-M1, strict): every machine m that looks ahead must be PROVEN by its own content, all of:
  //   - none of m's files (main file or OneDrive conflict copy) is itself an offender (a file time ahead of this clock);
  //   - m's main file time-<m>.json exists and its updated_at is not ahead of this clock;
  //   - that main file holds every one of m's ahead edits (live ones, in any of m's files);
  //   - it was saved no earlier than m's newest normal (not-ahead) stamp in ANY of m's files, conflict copies included.
  // Then m's newest save was made by a clock that agrees with this one, after everything m wrote: m was the fast one.  An old
  // main file next to a newer conflict copy proves nothing, and is refused.  files: {fileName: events} of the other machines.
  const sameEdit = e => e.eid + "|" + Date.parse(e.ts) + "|" + (e.c || 0);
  // QA R3-M1/R3-L1: adopt another machine's plaintext time file into an encrypted folder.  Merges the existing encrypted copy
  // (oldText, may be null): events, clamps and undo records of both are kept.  updated_at is the source's, or the later of it and
  // the old copy's, NEVER this computer's now (that would be a save time this machine never made, and fake the no-GitHub proof).
  // The result carries adopted: {by, at} so the override gate never counts it as that machine's own save.
  function adoptTimeFile(text, name, oldText, by, nowIso) {
    const p = parseTimeFile(text, name); if (!p.machine) throw new Error(p.bad || "not a time log");
    const q = oldText != null ? parseTimeFile(oldText, name) : null, both = q && q.machine === p.machine ? [p, q] : [p];
    const upd = both.map(x => x.updated_at).filter(Boolean).sort((a, b) => Date.parse(a) - Date.parse(b)).pop() || null;
    const uniq = (list, key) => { const m = new Map(); list.forEach(x => { if (!m.has(key(x))) m.set(key(x), x); }); return [...m.values()]; };
    const events = dedupe([].concat(...both.map(x => x.events))), reports = p.reports.length ? p.reports : (q && q.reports) || [];
    const clamps = uniq([].concat(...both.map(x => x.clamps || [])), k => k.by + "|" + k.id), revokes = uniq([].concat(...both.map(x => x.revokes || [])), r => r.by + "|" + r.id);
    const body = serialize(p.machine, events, upd, reports, clamps, revokes, by && by !== p.machine ? { by, at: nowIso } : null);
    return { machine: p.machine, body, updated_at: upd, events: events.length, clamps: clamps.length, revokes: revokes.length };
  }
  function overrideGate(o) {
    const now = o.nowMs, lim = now + FUTURE_MS, machines = [...new Set((o.offenders || []).map(x => x.machine))].sort();
    if (o.hubOn) {
      if (!o.skew) return o.final ? { ok: false, mode: "server", why: "GitHub's clock couldn't be read, so this computer's clock can't be confirmed" } : { ok: false, pending: true, mode: "server" };
      return o.skew.ok ? { ok: true, mode: "server" } : { ok: false, mode: "server", skewMs: o.skew.skewMs, why: `this computer's clock is off from GitHub's by more than ${SERVER_TOL_MS / 60000} min` };
    }
    const ft = o.fileTimes || {}, files = o.files || {}, reasons = {};
    machines.forEach(m => {
      const names = Object.keys(files).concat(Object.keys(ft)).filter((n, i, a) => a.indexOf(n) === i && !n.startsWith("picked:") && fileMachine(n) === m);
      const main = fileName(m), t = Date.parse(ft[main] || "");
      if ((o.offenders || []).some(x => x.kind === "file" && x.machine === m)) { reasons[m] = "one of its time files is itself ahead of this clock"; return; }
      if (!files[main] || isNaN(t)) { reasons[m] = `its main file ${main} hasn't been read`; return; }
      const ad = (o.adopted || {})[main];   // QA R3-M1: a file another computer re-saved (adopted) proves nothing about m's clock
      if (ad && ad.by !== m) { reasons[m] = `its main file was last saved by ${ad.by === "?" ? "another computer" : ad.by} (adopted from a plaintext copy), not by ${m} itself`; return; }
      if (t > lim) { reasons[m] = "its main file was saved with a clock ahead of this one"; return; }
      const evs = [].concat(...names.map(n => (files[n] || []).filter(e => e.machine === m))), voided = supersededBy(evs);
      const live = evs.filter(e => !isVoided(voided, e)), inMain = new Set((files[main] || []).map(sameEdit));   // QA R3-I1: the same edit, not just the same eid
      if (live.some(e => Date.parse(e.ts) > lim && !inMain.has(sameEdit(e)))) { reasons[m] = "some of its future-dated edits are only in a conflict copy, not in its main file"; return; }
      const newest = live.reduce((a, e) => { const x = Date.parse(e.ts); return x <= lim && x > a ? x : a; }, -Infinity);
      if (newest > t) { reasons[m] = "it has edits newer than its last save of its main file (in a conflict copy)"; return; }
    });
    const unproven = machines.filter(m => reasons[m]);
    return unproven.length ? { ok: false, mode: "files", unproven, reasons, why: `no server check (GitHub sync is off), and ${unproven.map(m => `${m}: ${reasons[m]}`).join("; ")}` } : { ok: true, mode: "files", machines };
  }
  // Fold all events into state: entries id -> data|null (null = removed/tombstone); maps domain -> audience.
  function fold(events) {
    // DG5: an event that names another in "sup" (a repaired re-stamp) replaces it everywhere, even if a conflict copy still has the original.
    const all = dedupe(events), voided = supersededBy(all);
    const evs = all.filter(e => !isVoided(voided, e)).sort(cmp), entries = new Map(), maps = new Map(), flags = new Map();
    evs.forEach(e => {
      if (e.op === "map") maps.set(e.id, e.data.audience);
      else if (e.op === "flag") flags.set(e.id, e.data);   // last writer wins per id (stamp, counter, machine), like upsert; "off" is on:false, never a removal
      else entries.set(e.id, e.op === "remove" ? null : e.data);
    });
    return { entries, maps, flags, count: evs.length, machines: [...new Set(evs.map(e => e.machine))].sort() };
  }
  // Materialise: live entries (sorted by id), removed calendar event ids (tombstones), learned domain map.
  function materialize(state) {
    const live = [], removedCal = [], removedIds = [];
    [...state.entries.keys()].sort().forEach(id => {
      const d = state.entries.get(id);
      if (d) live.push(Object.assign({}, d, { id })); else { removedIds.push(id); if (id.startsWith("cal:")) removedCal.push(id.slice(4)); }
    });
    const domainMap = {}; [...state.maps.keys()].sort().forEach(k => domainMap[k] = state.maps.get(k));
    const flags = {}; [...(state.flags || new Map()).keys()].sort().forEach(k => flags[k] = state.flags.get(k));
    return { entries: live, removedCal, removedIds, domainMap, flags };
  }
  const strip = e => { const o = Object.assign({}, e); delete o.id; return o; };
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  // Turn a local change (prev materialised view -> next view) into events. tsFor(entry) may return a fixed ts for
  // automatically created entries (calendar seeds, notebook-log lines) so they can never override a real edit elsewhere.
  // clk: a clock() (the app's hybrid clock) or a plain ms number (a fresh clock at that time).
  function diff(prev, next, machine, clk, tsFor) {
    let nowMs = Date.now(); if (typeof clk === "number") { nowMs = clk; clk = clock(); }
    const out = [], pm = new Map(prev.entries.map(e => [e.id, e])), nm = new Map(next.entries.map(e => [e.id, e]));
    const ev = (op, id, data, ts) => { let st;
      if (ts) st = { ts: new Date(Date.parse(ts)).toISOString(), c: 0 }; else st = clk.tick(nowMs);
      out.push(Object.assign({ eid: makeEid(machine, Date.parse(st.ts)), ts: st.ts, c: st.c, machine, op, id }, data === undefined ? {} : { data })); };
    nm.forEach((e, id) => { const p = pm.get(id); if (!p) ev("upsert", id, strip(e), tsFor && tsFor(e)); else if (!same(strip(p), strip(e))) ev("upsert", id, strip(e)); });
    pm.forEach((e, id) => { if (!nm.has(id)) ev("remove", id); });
    (next.removedCal || []).forEach(c => { if (!(prev.removedCal || []).includes(c) && !pm.has("cal:" + c) && !nm.has("cal:" + c)) ev("remove", "cal:" + c); });
    const pmap = prev.domainMap || {}, nmap = next.domainMap || {};
    Object.keys(nmap).forEach(d => { if (pmap[d] !== nmap[d]) ev("map", d, { audience: nmap[d] }); });
    const pf = prev.flags || {}, nf = next.flags || {};
    Object.keys(nf).sort().forEach(id => { if (nf[id] && typeof nf[id].on === "boolean" && !same(pf[id], nf[id])) ev("flag", id, nf[id]); });
    return out;
  }
  // One-time migration of 00.01 local entries (IndexedDB cache) into this machine's events (F2a).
  // Never stamped with now(): each entry keeps its own old time, so it can't override a removal or edit made since on the
  // other machine. eids are derived from the content, so running it twice adds nothing.
  //   startOf(eventId) -> ISO start of a calendar event if the snapshot has it.
  const EPOCH = "1970-01-01T00:00:00.000Z";
  function entryStamp(e, startOf) {
    // D7: a meeting entry from 00.01 may hold an adjustment or Attended pick, so it is stamped AFTER the automatic fill
    // (which uses the meeting start): its own update time if known, else start + 1 ms (else its date + 1 ms).
    if (e.eventId || e.source === "calendar") {
      const up = e.updatedAt || e.updated_at; if (up && !isNaN(Date.parse(up))) return new Date(Date.parse(up)).toISOString();
      const ev = e.eventId && startOf ? startOf(e.eventId) : null, st = ev && typeof ev === "object" ? ev.start : ev;
      // DG1: 00.01 never stored updatedAt. Only a real adjustment or Attended pick gets start + 1 ms; an untouched
      // automatic fill stays at the start, exactly like the other machine's fill.
      if (st && !isNaN(Date.parse(st))) return new Date(Date.parse(st) + (adjusted(e, ev) ? 1 : 0)).toISOString();
      if (e.date && /^\d{4}-\d{2}-\d{2}$/.test(e.date)) { const d = Date.parse(`${e.date}T00:00:00`); if (!isNaN(d)) return new Date(d + 1).toISOString(); }
    }
    const m = /^i(\d{12,14})/.exec(e.id || ""); if (m) return new Date(+m[1]).toISOString();          // manual entries: id carries its creation ms
    if (e.date && /^\d{4}-\d{2}-\d{2}$/.test(e.date)) { const d = Date.parse(`${e.date}T${/^\d{2}:\d{2}$/.test(e.time || "") ? e.time : "00:00"}:00`); if (!isNaN(d)) return new Date(d).toISOString(); }
    return EPOCH;
  }
  // A 00.01 meeting entry differs from the automatic fill if: Attended was picked, minutes differ from the meeting length,
  // or an audience/subject guess was replaced (00.01 cleared the "guessed" reason on edit).
  function adjusted(e, ev) {
    if (e.attended) return true;
    if (ev && typeof ev === "object" && ev.start && ev.end && Math.round((Date.parse(ev.end) - Date.parse(ev.start)) / 60000) !== e.minutes) return true;
    const g = e.guessed; if (g && (g.audience === null || g.subject === null)) return true;
    if (ev && typeof ev === "object" && "account" in ev && (e.account || null) !== (ev.account || null)) return true;   // DH3: account-only popup edit
    return false;
  }
  function migrationEvents(entries, tombstones, learnedMap, baseMap, machine, startOf) {
    if (typeof startOf !== "function") startOf = null;
    // DH5: a corrupt IndexedDB may hold a non-list here; skip it (the app warns) instead of throwing
    if (!Array.isArray(entries)) entries = []; if (!Array.isArray(tombstones)) tombstones = [];
    entries = entries.filter(e => e && typeof e === "object"); tombstones = tombstones.filter(t => typeof t === "string");
    if (!learnedMap || typeof learnedMap !== "object" || Array.isArray(learnedMap)) learnedMap = {};
    const out = [], mk = (op, id, data, ts) => { const e = { ts, c: 0, machine, op, id }; if (data !== undefined) e.data = data; e.eid = `${machine}.mig.${hash(op + "|" + id + "|" + canon(data === undefined ? null : data))}`; out.push(e); };
    (entries || []).forEach(e => { if (e && e.id) mk("upsert", e.id, strip(e), entryStamp(e, startOf)); });
    // A removed meeting: just after its start, so it beats the automatic fill (stamped at the start) but loses to any real later edit.
    (tombstones || []).forEach(c => { if ((entries || []).some(e => e.id === "cal:" + c)) return; const ev = startOf && startOf(c), st = ev && typeof ev === "object" ? ev.start : ev; mk("remove", "cal:" + c, undefined, st && !isNaN(Date.parse(st)) ? new Date(Date.parse(st) + 2).toISOString() : EPOCH); });
    Object.keys(learnedMap || {}).forEach(d => { if (!baseMap || baseMap[d] !== learnedMap[d]) mk("map", d, { audience: learnedMap[d] }, EPOCH); });
    return out;
  }
  g.DASH = g.DASH || {};
  g.DASH.sync = { MACHINE_RE, fileName, isTimeFile, validMachine, validEvent, parseTimeFile, adoptTimeFile, fileMachine, clock, futureStamps, quarantine, restamp, clockLooksBehind, parseClamps, parseRevokes, overrideGate, applyClamps, fileTimeAcked, aheadReport, clampPlan, clampPreview, serverSkew, SERVER_TOL_MS, MAX_CLAMP_ITEMS, adjusted, normalize, canon, FUTURE_MS, serialize, liveReport, dedupe, fold, materialize, diff, migrationEvents, cmp };
})(typeof window !== "undefined" ? window : globalThis);
