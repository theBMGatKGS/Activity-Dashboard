/* Insights adapter (00.14.000).  PURE: it takes the objects the dashboard already holds in memory after unlock and returns the model the
   Insights screen draws.  No DOM, no network, no storage, nothing is written back.  "Days" are Central Time days (ctx.dayOf = R.isoDay).
   What has no source yet stays null (never zero, never invented): energy and focus (focusMinutesFromTime below is the stub for focus
   minutes from time-log work entries later), distances (the trips feed carries none) and time zones until segments carry tz. */
(function (g) {
  "use strict";
  const DAY = 864e5, pd = s => Date.parse(s + "T00:00:00Z"), addDays = (s, n) => new Date(pd(s) + n * DAY).toISOString().slice(0, 10), diff = (a, b) => Math.round((pd(a) - pd(b)) / DAY);
  const SPAN = 380, MAX_ACC = 8, MAX_CON = 12, MAX_PRJ = 8, MAX_TRIPS = 32;
  const fold = s => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
  const uniqSorted = a => [...new Set(a)].sort();
  const num = v => typeof v === "number" && isFinite(v) ? v : null;

  // Focus minutes from time-log work entries: a stub.  Brent asked for Focus to stay empty for now; when he picks a target this returns minutes per day.
  function focusMinutesFromTime(/* entries, day */) { return null; }

  // UTC offset in hours of an IANA zone at an instant, or null when the zone is unknown to this browser.
  function offsetHours(tz, iso) {
    if (!tz) return null;
    try {
      const p = new Intl.DateTimeFormat("en-US", { timeZone: tz, timeZoneName: "longOffset" }).formatToParts(new Date(iso)).find(x => x.type === "timeZoneName");
      const m = p && /GMT([+-])(\d\d)(?::?(\d\d))?/.exec(p.value); if (!m) return p && /^GMT$/.test(p.value) ? 0 : null;
      return (m[1] === "-" ? -1 : 1) * (+m[2] + (+m[3] || 0) / 60);
    } catch (e) { return null; }
  }

  // One trip as day facts: first and last day, per-day segment facts.
  function tripFacts(t, dayOf) {
    const segs = (t.segments || []).filter(s => s && s.start && s.end);
    const first = segs.length ? dayOf(segs[0].start) : null, last = segs.length ? dayOf(segs.reduce((m, s) => Date.parse(s.end) > Date.parse(m) ? s.end : m, segs[0].end)) : null;
    const start = t.start || first, end = t.end || last; if (!start || !end || end < start) return null;
    return { t, segs, start, end };
  }

  function build(ctx) {
    const today = ctx.today, dayOf = iso => { try { return ctx.dayOf(iso); } catch (e) { return null; } }, span = ctx.span || SPAN, home = ctx.homeTz || "America/Chicago";
    const dates = []; for (let i = span - 1; i >= 0; i--) dates.push(addDays(today, -i));
    const idx = Object.create(null); dates.forEach((d, i) => { idx[d] = i; });
    const days = dates.map(d => ({ date: d, dow: new Date(pd(d)).getUTCDay(), calls: 0, emails: 0, meetings: 0, meetHrs: 0, energy: null, focus: null, away: 0, tz: null, trip: null, tzx: 0, km: null, transitH: 0, seg: 0,
      steps: null, sleepH: null, sleepQ: null, hrv: null, rhr: null }));
    const at = d => (idx[d] != null ? days[idx[d]] : null);

    // meetings: timed events with other people on them (private holds and all-day blocks never count), the travel calendar is not a meeting
    (ctx.events || []).forEach(e => {
      if (!e || e.allDay || e.isPrivateHold || e.calendar === "travel") return;
      const r = at(dayOf(e.start)); if (!r) return; const h = (Date.parse(e.end) - Date.parse(e.start)) / 36e5; if (!(h > 0) || h > 16) return;
      r.meetings++; r.meetHrs += h;
    });
    days.forEach(r => { r.meetHrs = Math.round(r.meetHrs * 10) / 10; });

    // comms: logged touches; a day's time-log entries only fill what the touches do not already show
    const tc = Object.create(null), te = Object.create(null);
    (ctx.touches || []).forEach(x => { if (x.kind !== "call" && x.kind !== "email") return; const r = at(x.date); if (r) (tc[x.date] = tc[x.date] || { call: 0, email: 0 })[x.kind]++; });
    (ctx.timeEntries || []).forEach(x => { const k = x.type === "call" ? "call" : x.type === "email" ? "email" : null; if (!k || !at(x.date)) return; (te[x.date] = te[x.date] || { call: 0, email: 0 })[k]++; });
    days.forEach(r => { const a = tc[r.date] || { call: 0, email: 0 }, b = te[r.date] || { call: 0, email: 0 }; r.calls = Math.max(a.call, b.call); r.emails = Math.max(a.email, b.email); });

    // travel
    let tzSeen = false; const trips = [], names = Object.create(null);
    (ctx.trips || []).map(t => tripFacts(t, dayOf)).filter(Boolean).sort((a, b) => a.start < b.start ? -1 : a.start > b.start ? 1 : 0).forEach(f => {
      if (f.start > today) return;
      let name = String(f.t.name || "Trip").slice(0, 60); if (names[name]) name += " (" + f.start.slice(5) + ")"; names[name] = 1;
      let maxZ = null;
      f.segs.forEach(s => {
        const r = at(dayOf(s.start)); if (!r) return;
        if (s.kind === "flight") { r.seg++; r.transitH += Math.max(0, Math.min(24, (Date.parse(s.end) - Date.parse(s.start)) / 36e5)); }
        else if (s.kind === "drive") r.transitH += s.driveMin != null ? s.driveMin / 60 : Math.max(0, Math.min(24, (Date.parse(s.end) - Date.parse(s.start)) / 36e5));
        if (s.tz) { const o = offsetHours(s.tz, s.start), h = offsetHours(f.t.homeTz || home, s.start); if (o != null && h != null) { tzSeen = true; const z = Math.round(Math.abs(o - h)); r.tzx = r.tzx == null ? z : Math.max(r.tzx, z); maxZ = maxZ == null ? z : Math.max(maxZ, z); } }
      });
      for (let d = f.start; d <= f.end && d <= today; d = addDays(d, 1)) { const r = at(d); if (r) { r.away = 1; r.trip = name; } }
      const planned = f.end > today ? f.end : null;
      trips.push({ id: f.t.id, name, start: f.start, end: planned ? today : f.end, plannedEnd: planned, tz: maxZ, distKm: null });
    });
    days.forEach(r => { r.transitH = Math.round(r.transitH * 10) / 10; if (r.away) { const hasTz = trips.some(t => t.name === r.trip && t.tz != null); if (!hasTz) r.tzx = null; } });

    // health (from the encrypted store; empty before an import)
    const hb = ctx.health || {};
    days.forEach(r => { const h = hb[r.date]; if (!h) return; ["steps", "sleepH", "sleepQ", "hrv", "rhr"].forEach(k => { r[k] = num(h[k]); }); });

    const graph = buildGraph(ctx, days, trips, addDays, dayOf);
    const has = f => days.some(r => r[f] != null);
    return { today, days, trips: trips.slice(-MAX_TRIPS), graph,
      flags: { health: has("sleepH") || has("hrv") || has("rhr") || has("steps"), energy: has("energy"), focus: has("focus"), tz: tzSeen, km: false } };
  }

  function buildGraph(ctx, days, trips, add, dayOf) {
    const today = ctx.today, first = days[0].date, inWin = d => d >= first && d <= today;
    const ev = Object.create(null); const push = (acct, d) => { if (acct && d && inWin(d)) (ev[acct] = ev[acct] || []).push(d); };
    (ctx.touches || []).forEach(x => push(x.account, x.date));
    (ctx.events || []).forEach(e => { if (e && !e.allDay) push(e.accountLabel || e.account, dayOf(e.start)); });
    (ctx.timeEntries || []).forEach(x => push(x.account, x.date));
    (ctx.items || []).forEach(x => push(x.account, x.lastModified));
    const accs = (ctx.accounts || []).filter(a => a && a.name).map(a => ({ name: a.name, tier: a.tier, n: (ev[a.name] || []).length }))
      .sort((a, b) => (b.tier === "T1") - (a.tier === "T1") || b.n - a.n || (a.name < b.name ? -1 : 1)).slice(0, MAX_ACC);
    const accounts = accs.map((a, i) => ({ id: "a" + (i + 1), name: a.name, cadence: Math.max(1, (ctx.cadences && ctx.cadences[a.name]) || (a.tier === "T1" ? 14 : 30)), events: uniqSorted(ev[a.name] || []) }));
    const byName = Object.create(null); accounts.forEach(a => { byName[fold(a.name)] = a; });
    const accOf = company => { const c = fold(company); if (!c) return null; if (byName[c]) return byName[c]; return accounts.find(a => { const n = fold(a.name); return n.includes(c) || c.includes(n); }) || null; };

    const open = (ctx.items || []).filter(x => x.status !== "done");
    const contacts = [];
    (ctx.contacts || []).forEach(c => {
      const a = accOf(c.company); if (!a) return; const full = fold((c.first || "") + " " + (c.last || ""));
      const mine = (ctx.items || []).filter(x => x.person && fold(x.person) === full), waits = open.filter(x => x.person && fold(x.person) === full && (x.list === "Waiting on" || x.status === "waiting"));
      contacts.push({ id: "", name: ((c.first || "?")[0] + ". " + (c.last || "")).trim().slice(0, 28), account: a.id, waiting: waits.length > 0, events: uniqSorted(mine.map(x => x.lastModified).filter(inWin)) });
    });
    contacts.sort((a, b) => (b.waiting - a.waiting) || b.events.length - a.events.length || (a.name < b.name ? -1 : 1)); contacts.length = Math.min(contacts.length, MAX_CON);
    contacts.forEach((c, i) => { c.id = "c" + (i + 1); });

    const projects = [];
    (ctx.plans || []).forEach(p => {
      const ot = (p.tasks || []).filter(t => t.status !== "completed" && t.percent !== 100 && !t.completedOn); if (!ot.length) return;
      const dues = ot.map(t => t.due).filter(Boolean).sort(), dueIn = dues.length ? diff(dues[0], today) : 30;
      const accIds = uniqSorted(ot.map(t => t.account).filter(Boolean).map(n => { const a = accOf(n); return a ? a.id : null; }).filter(Boolean));
      const evs = []; (p.tasks || []).forEach(t => { if (t.completedOn) evs.push(t.completedOn); if (t.start) evs.push(t.start); });
      projects.push({ id: "", name: String(p.name).slice(0, 32), accounts: accIds, dueIn, events: uniqSorted(evs.filter(inWin)), n: ot.length });
    });
    projects.sort((a, b) => b.n - a.n || a.dueIn - b.dueIn); projects.length = Math.min(projects.length, MAX_PRJ);
    projects.forEach((p, i) => { p.id = "p" + (i + 1); delete p.n; });

    const tripVisits = Object.create(null);
    trips.forEach(t => { tripVisits[t.name] = accounts.filter(a => a.events.some(d => d >= t.start && d <= (t.plannedEnd || t.end))).map(a => a.id); });
    return { accounts, contacts, projects, tripVisits };
  }

  // The fictional EXAMPLE DATA set (examples/example-insights.js), moved so its last day is today.  Never mixed with real data.
  function shiftExample(ex, today) {
    const k = diff(today, ex.end), mv = d => (d == null ? d : addDays(d, k)), mvs = a => (a || []).map(mv);
    const days = ex.days.map(d => Object.assign({}, d, { date: mv(d.date), dow: new Date(pd(mv(d.date))).getUTCDay() }));
    const trips = ex.trips.map(t => Object.assign({}, t, { start: mv(t.start), end: mv(t.end), plannedEnd: mv(t.plannedEnd || null) }));
    const gr = ex.graph, graph = { accounts: gr.accounts.map(a => Object.assign({}, a, { events: mvs(a.events) })), contacts: gr.contacts.map(a => Object.assign({}, a, { events: mvs(a.events) })),
      projects: gr.projects.map(a => Object.assign({}, a, { events: mvs(a.events) })), tripVisits: gr.tripVisits };
    return { today, days, trips, graph, flags: { health: true, energy: true, focus: true, tz: true, km: true } };
  }

  const api = { build, shiftExample, focusMinutesFromTime, offsetHours, SPAN, MAX_ACC, MAX_CON, MAX_PRJ, MAX_TRIPS };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else { g.DASH = g.DASH || {}; g.DASH.idata = api; }
})(typeof window !== "undefined" ? window : globalThis);
