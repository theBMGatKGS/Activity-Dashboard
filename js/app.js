/* Activity Dashboard — UI. Local-file app: open index.html directly. */
(function () {
  "use strict";
  if (window.DASH && window.DASH.framed) return;   // 00.04: inside another site's frame nothing starts (js/frame.js)
  const R = DASH.rules, A = DASH.accounts, E = DASH.events, DB = DASH.db, CFG = window.DASH_CONFIG || {};
  const REV = "00.18.004_261202";
  const $ = s => document.querySelector(s);
  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const qp = new URLSearchParams(location.search);
  const NOW = qp.get("now") ? new Date(qp.get("now")) : new Date();
  // 00.05.001: no time-zone setting. The zone is the computer's own (re-detected on every poll, focus and visibility change).
  R.setTimeZone(R.detectTimeZone());
  const TIPS = {
    overdue: "The next date is before today.", dueToday: "The next date is today.", thisWeek: "Due from tomorrow through Sunday.",
    iOwe: "Follow-ups and Account touches where the user owes the next move.", owedToMe: "Everything in Waiting on.",
    goingCold: "Any open item with no activity in 14+ days. Activity = a To Do edit, time logged on that item, or a meeting with its account.",
    followUps: "Everything open in the Follow-ups list.", waitingOn: "Everything open in the Waiting on list.",
    accountTouches: "Everything open in the Account touches list.", travel: "Everything open in the Travel list.",
  };
  const LABEL = { overdue: "Overdue", dueToday: "Due Today", thisWeek: "This Week", iOwe: "I Owe", owedToMe: "Owed to Me", goingCold: "Going Cold",
    followUps: "Follow-ups", waitingOn: "Waiting on", accountTouches: "Account touches", travel: "Travel" };
  // 00.05: Daily Focus is always the home view (Q9); ?view= opens another tab (deep links, tests).
  const VIEWS = ["focus", "dashboard", "workload", "projects", "kanban", "insights", "ci", "contacts", "accounts", "calendar", "agenda", "events", "print", "manager"];
  const STANDALONE_ANY = qp.get("standalone") === "1", STANDALONE_INS = STANDALONE_ANY && qp.get("view") === "insights", STANDALONE = STANDALONE_ANY && !STANDALONE_INS;   // 00.14.000: insights.html shares the page; STANDALONE stays the Kanban board
  if (STANDALONE) document.documentElement.classList.add("kb-standalone");
  if (STANDALONE_INS) document.documentElement.classList.add("iw-standalone");
  const S = { snap: null, today: R.ymd(NOW), filter: null, open: {}, collapsed: {}, entries: [], removedCal: [], history: [], rules: R.DEFAULT_RULES, view: STANDALONE ? "kanban" : STANDALONE_INS ? "insights" : (VIEWS.includes(qp.get("view")) ? qp.get("view") : "focus"), wkOffset: 0, trends: false,
    flags: {}, focusExp: new Set(), laterOpen: false, noDateOpen: false, focusAnimated: false };
  // "now" for Snooze: the ?now= test clock if given, else the real clock.
  const nowDate = () => qp.get("now") ? new Date(NOW.getTime()) : new Date();

  // ---------- loading ----------
  function loadScript(src) {
    return new Promise(res => { const s = document.createElement("script"); s.src = src + "?t=" + Date.now(); s.onload = () => res(true); s.onerror = () => res(false); document.head.appendChild(s); });
  }
  async function boot() {
    wireMenus(); registerPWA();
    listenKanbanBroadcast();
    try { const lg = await DB.migrateLegacy(CFG.legacyDbNames || []); if (lg) S.legacyImported = lg; } catch (e) { banner("⚠ The older browser cache couldn't be copied: " + (e.message || e), true); }
    await DB.loadFlags();
    await setupMachine();
    await connectStored();
    if (S.dir) { await loadKeyring(); await ensureUnlocked(); }   // 00.03.001: unlock before reading the (encrypted) cache
    await hubBoot();                                              // 00.04: GitHub data hub (the store on iPad, a mirror next to a folder)
    await offerLegacyDelete();
    S.history = (await DB.get("history")) || [];
    if (S.vault.kr && S.vault.key) await cleanupExampleHistory();   // 00.09.001: once
    { const cb = await DB.get("clearBase"); S.clearBase = cb && typeof cb.day === "string" && Array.isArray(cb.ids) ? cb : null; }   // 00.05.003: Today's Clear baseline {day, ids} (this computer only)
    S.own = (await DB.get("ownEvents")) || [];
    S.myClamps = R2.parseClamps((await DB.get("clockClamps")) || []).list;   // 00.14.001: this computer's clock overrides (also in its time file)
    S.myRevokes = R2.parseRevokes((await DB.get("clockRevokes")) || [], S.machine);   // and their undos
    recompute();
    let raw = null, from = "";
    if (S.dir && S.vault.kr && S.vault.key) await adoptPlainSnapshots();   // 00.09.001: newer plain deliveries are encrypted first, then read
    if (S.dir) { const r = await readDirSnapshot(); if (r) { raw = r; from = "Inbox Exporter snapshot"; } }
    if (!raw && !S.vault.kr && await loadScript(CFG.snapshotPath || "Data/inbox-snapshot.js") && window.DASH_SNAPSHOT) { raw = window.DASH_SNAPSHOT; from = "Inbox Exporter snapshot"; }
    const opened = await DB.get("openedSnapshot");
    if (opened && (!raw || new Date(opened.generated_at) > new Date(raw.generated_at))) { raw = opened; from = "opened file"; }
    if (!raw && await loadScript(CFG.examplePath || "examples/example-snapshot.js") && window.DASH_EXAMPLE_SNAPSHOT) { raw = window.DASH_EXAMPLE_SNAPSHOT; from = "example snapshot"; }
    if (!raw) { await migrateV01(null); banner("No snapshot found. Put inbox-snapshot.js in the data folder, or use File → Open snapshot….", true); render(); return; }
    await migrateV01(raw && !raw.example ? raw : null);
    if (await useSnapshot(raw, from)) { await autoloadLog(); await autoloadRevenue(); }
    watchTz(); startPolling();
  }
  // Data/notebook-log.js is made on the box by tools/make_log_js.py (only "- [log]" lines). Missing file = nothing to do; File → Import stays the fallback.
  async function autoloadLog() {
    if (S.dir) { const L = await readDirLog(); if (L) { importLog("notebook-log.js", L.lines.join("\n"), true); return; } }
    if (S.vault.kr || !(await loadScript(CFG.notebookLogPath || "Data/notebook-log.js")) || !window.DASH_NOTEBOOK_LOG) return;
    const L = window.DASH_NOTEBOOK_LOG; if (!L || !Array.isArray(L.lines)) { banner("Data/notebook-log.js is not in the expected format; use File → Import notebook log….", true); return; }
    importLog("notebook-log.js", L.lines.join("\n"), true);
  }
  // The revenue feed is delivered as revenue-potential.js.enc (purpose "revenue"), the same
  // AES-256-GCM envelope used for the other Data files.  A plaintext copy dropped into an
  // encrypted, unlocked folder is validated, encrypted in place, and deleted (like snapshots).
  // Once the folder is encrypted, the plaintext file is never loaded.  There is no folder-less
  // path and no same-origin script fallback: a plaintext file beside the app is never read.
  function parseRevenueJs(text) {
    const m = String(text).match(/window\.DASH_REVENUE_POTENTIAL\s*=\s*([\s\S]*?);?\s*$/);
    return JSON.parse(m ? m[1] : text);
  }
  function clearHealth() { S.health = null; S.hLoaded = false; S.hDirty = false; S._insKey = null; if (S._ins) { S._ins.destroy(); S._ins = null; } }   // 00.14.000: lock drops the decrypted health numbers and the drawn wall

  // 00.14.000 (L2): Lock reaches every open tab and wall page of this browser.  The signal carries no data, only "lock now".
  // BroadcastChannel first, a localStorage "storage" event as the fallback; the tab that sent it already locked itself.
  async function lockLocal() { detachHub(); nbDetach(); hubCodec = null; DB.setCipher(null); S.vault.key = null; await rememberKey(false); S.vault.locked = true; clearRevenue(); clearHealth(); clearCiMem(); banner("🔒 Locked. File → Encryption… to unlock.", true); render(); if (S.view !== "kanban") renderKanban(); }
  let lockCh = null; try { if (typeof BroadcastChannel === "function") lockCh = new BroadcastChannel("dash-lock-v1"); } catch (e) { lockCh = null; }
  function lockSignal() { let sent = false; try { if (lockCh) { lockCh.postMessage({ t: "lock" }); sent = true; } } catch (e) { /* fall through */ } try { localStorage.setItem("dash-lock-signal", String(Date.now()) + Math.random()); } catch (e) { /* optional */ } return sent; }
  function onLockSignal() { if (S.vault && S.vault.key && !S.vault.locked) lockLocal().catch(() => {}); }
  if (lockCh) lockCh.onmessage = ev => { if (ev && ev.data && ev.data.t === "lock") onLockSignal(); };
  try { window.addEventListener("storage", e => { if (e.key === "dash-lock-signal" && e.newValue) onLockSignal(); }); } catch (e) { /* optional */ }
  function clearRevenue() {
    if (DASH.revenue) DASH.revenue.reset();
    try { delete window.DASH_REVENUE_POTENTIAL; } catch (e) { window.DASH_REVENUE_POTENTIAL = undefined; }
  }
  async function readDirRevenue() {
    if (!S.dir) return null;
    const name = REV_NAME, enc = name + ENC;
    if (S.vault.kr) {
      if (!S.vault.key) return null;
      try {
        const r = await readName(enc);
        S.seen[enc] = r.sig;
        return parseRevenueJs(await V.decrypt(S.vault.key, S.vault.kr, r.text, "revenue"));
      } catch (e) {
        if (e && e.name !== "NotFoundError" && !/not found/i.test(e.message || "")) S.problems.push(enc + ": " + (e.message || e));
        return null;
      }
    }
    try {
      await S.dir.getFileHandle(name);
      const msg = name + ": plaintext; the revenue feed is only read encrypted (File → Encryption…)";
      if (S.problems.indexOf(msg) < 0) S.problems.push(msg);
    } catch (e) {
      if (e && e.name !== "NotFoundError") S.problems.push(name + ": " + (e.message || e));
    }
    return null;
  }
  async function autoloadRevenue() {
    const RV = DASH.revenue;
    if (!RV) return;
    if (S.vault && S.vault.kr && !S.vault.key) { clearRevenue(); return; }
    try {
      // 00.13.002: the feed comes only from a decrypted revenue-potential.js.enc after unlock.
      // No same-origin script fallback (a plaintext file beside the app, or in Data/ when a
      // stored folder's permission has lapsed, must not load).  Tests inject via DASH.revenue.load.
      const raw = S.dir ? await readDirRevenue() : null;
      if (!raw) { RV.reset(); return; }
      RV.load(raw);
    } catch (e) {
      clearRevenue();
      S.problems.push("Revenue potential feed was not loaded: " + (e.message || e));
    }
  }
  async function useSnapshot(raw, from) {
    S.snapDone = null;   // QA Low (1): cleared as each load starts, so a waiter never sees the previous load's stamp
    let s;
    try { s = R.readSnapshot(raw); } catch (e) { banner("Snapshot not loaded: " + e.message + " The previous data is kept.", true); if (!S.snap) render(); return false; }
    const wasExample = !!(S.snap && S.snap.example);
    if (wasExample !== !!s.example) { S.tstore = TL.emptyStore(); S.tLoaded = false; S.rstore = null; S.rLoaded = false; S.rExample = false; S.timer = null; }   // 00.11.000: never mix example time or reports with real data
    s.from = from; s.raw_generated_at = raw.generated_at; S.snap = s; S.snapRaw = raw;
    // 00.09.001 (F2): leaving EXAMPLE DATA for a real snapshot drops the example's weekly totals; only the stored real history is kept
    if (wasExample && !s.example) { let h = []; try { h = (await DB.get("history")) || []; } catch (e) { h = []; } S.history = Array.isArray(h) ? h.filter(x => x && !x.example) : []; }
    await calForSnapshot(s); await eventsForSnapshot(s); await loadLinks(); await timeForSnapshot(s); await loadReports();
    const cur = { generated_at: s.generatedAt, totals: R.totals(s.items, ctx()) };
    S.history = R.mergeHistory(R.mergeHistory(S.history, s.history), [cur]);
    if (!s.example) await DB.set("history", S.history);
    seedCalendarEntries();
    S.snapDone = s.raw_generated_at;   // 00.09.001: set once the snapshot and its history merge are applied (tests wait on it)
    if (s.rejects.length) banner(`⚠ Incomplete: ${s.rejects.length} row(s) skipped — ${s.rejects.slice(0, 3).join("; ")}${s.rejects.length > 3 ? "; …" : ""}`);
    render(); return true;
  }
  // 00.09.001: one-time cleanup of history that 00.09.000 polluted with the example's weekly totals. Removes only entries equal to
  // the example fixture's totals_history (date and every value). Backs the store up first (read back to check), then sets a marker.
  const canon = o => JSON.stringify(o && typeof o === "object" ? Object.keys(o).sort().reduce((a, k) => (a[k] = o[k], a), {}) : o);
  // Oct 19 rule (00.09.001, v2): the example's own computed week. Removed only when its stamp is exactly the example fixture's
  // generated_at AND all 10 counts equal R.totals(example items) for some day from that date through today (the app's own logic).
  function exampleWeekMatch(h, ex) {
    if (!h || !ex || h.generated_at !== ex.generated_at || !h.totals) return false;
    let s; try { s = R.readSnapshot(ex); } catch (e) { return false; }
    const first = R.isoDay(ex.generated_at), last = R.ymd(nowDate()), want = canon(h.totals);
    if (Object.keys(h.totals).length !== R.TOTAL_KEYS.length) return false;
    for (let d = first, i = 0; d <= last && i < 400; d = R.addDays(d, 1), i++) {
      if (canon(R.totals(s.items, { today: d, calendar: s.calendar, timeEntries: [] })) === want) return true;
    }
    return false;
  }
  async function cleanupExampleHistory() {
    if (!S.vault.kr || !S.vault.key) return;
    try {
      const mk = await DB.get("historyCleanup0901");
      const expire = async at => { if (at && Date.now() - Date.parse(at) > 30 * 864e5 && await DB.get("historyBackup0901") !== undefined) { await DB.set("historyBackup0901", undefined); toast("The 30-day history backup was discarded."); } };   // L1
      const okAt = t => typeof t === "string" && !isNaN(Date.parse(t)) && Date.parse(t) <= Date.now() + 864e5;
      if (mk && mk.v >= 2) {   // QA Low (2): an unreadable or future marker date is rewritten to now, so the backup still expires 30 days later
        if (!okAt(mk.at)) { await DB.set("historyCleanup0901", Object.assign({}, mk, { at: new Date().toISOString() })); return; }
        await expire(mk.at); return; }
      window.DASH_EXAMPLE_SNAPSHOT || await loadScript(CFG.examplePath || "examples/example-snapshot.js");
      const ex = window.DASH_EXAMPLE_SNAPSHOT; if (!ex || !Array.isArray(ex.totals_history)) return;
      const known = new Set(ex.totals_history.map(h => h.generated_at + "|" + canon(h.totals)));
      const cur = (await DB.get("history")) || []; if (!Array.isArray(cur)) return;
      // A marker without v (written by the first build of this cleanup) means the fixture weeks were already handled: only the Oct 19 rule runs.
      const fixtureRule = !mk;
      const drop = h => !!h && ((fixtureRule && known.has(h.generated_at + "|" + canon(h.totals))) || exampleWeekMatch(h, ex));
      const keep = cur.filter(h => !drop(h)), removed = cur.length - keep.length;
      let at = mk && okAt(mk.at) ? mk.at : new Date().toISOString();
      if (removed) {
        // Back up first. A backup kept from the first pass predates both passes, so it is kept as is; otherwise the current store is backed up.
        const prev = await DB.get("historyBackup0901");
        if (prev === undefined) {
          await DB.set("historyBackup0901", cur);
          if (JSON.stringify(await DB.get("historyBackup0901")) !== JSON.stringify(cur)) throw new Error("backup read-back failed");
          at = new Date().toISOString();
        }
        await DB.set("history", keep);
        if (JSON.stringify(await DB.get("history")) !== JSON.stringify(keep)) { await DB.set("history", cur); throw new Error("read-back failed; history put back"); }
        S.history = keep; S.cleanupNotice = `Removed ${removed} example week${removed > 1 ? "s" : ""} from your trend history (left by 00.09.000). A backup was kept on this computer.`; toast(S.cleanupNotice);
      }
      await DB.set("historyCleanup0901", { v: 2, at, removed: ((mk && mk.removed) || 0) + removed });
      await expire(at);
    } catch (e) { S.problems.push("History cleanup: " + (e.message || e) + " (nothing changed)"); }
  }
  function ctx() { return { today: S.today, calendar: S.snap ? S.snap.calendar : [], timeEntries: S.entries }; }
  function banner(msg, err) { const b = $("#banner"); b.textContent = msg; b.className = "banner" + (err ? " err" : ""); }

  // Calendar meeting time counts at once (Adjust to change it). Overlapping meetings fill nothing until one is marked Attended.
  function seedCalendarEntries() {
    recompute();
    const attended = S.entries.filter(e => e.source === "calendar" && e.attended).map(e => e.eventId);
    let changed = false;
    // An entry seeded before an overlapping event appeared stops counting until one meeting is marked Attended.
    const conflicted = new Set(R.withConflicts(S.snap.calendar).filter(e => e.conflict).map(e => e.id));
    const before = S.entries.length;
    S.entries = S.entries.filter(e => !(e.source === "calendar" && !e.attended && conflicted.has(e.eventId)));
    if (S.entries.length !== before) changed = true;
    R.calendarFills(S.snap.calendar, S.today, attended).forEach(ev => {
      if (S.entries.some(e => e.eventId === ev.id) || S.removedCal.includes(ev.id)) return;  // F12: removed stays removed
      S.entries.push(calEntry(ev, ev.conflict)); changed = true;
    });
    if (changed) saveEntries();
  }
  function calEntry(ev, attended) {
    const a = R.guessAudience(ev.attendee_domains, S.rules), sj = R.guessSubject(ev.title);
    return { id: "cal:" + ev.id, eventId: ev.id, taskId: null, date: R.isoDay(ev.start), minutes: R.minutesBetween(ev.start, ev.end), audience: a.value, subject: sj.value,
      account: ev.account, source: "calendar", confirmed: true, attended: !!attended, guessed: { audience: a.why, subject: sj.why }, title: ev.title };
  }
  function markAttended(id) {
    const ev = S.snap.calendar.find(e => e.id === id); if (!ev) return;
    const partners = R.conflictPartners(S.snap.calendar, id);
    S.entries = S.entries.filter(e => !(e.source === "calendar" && partners.includes(e.eventId)));
    if (S.removedCal.includes(id)) { S.removedCal = S.removedCal.filter(x => x !== id); saveRemoved(); }
    if (!S.entries.some(e => e.eventId === id)) S.entries.push(calEntry(ev, true));
    saveEntries(); toast(partners.length ? `Marked "${ev.title}" attended. Only this meeting's time is counted.` : `Counting "${ev.title}" again.`); render();
  }
  function unmarkAttended(id) { S.entries = S.entries.filter(e => !(e.source === "calendar" && e.eventId === id)); saveEntries(); render(); }
  // Pending IndexedDB writes; reloads wait for them (DASH.app.flush) so a tombstone is never lost.
  const pending = new Set();
  // 00.09.001 (L2): a failed tracked write is recorded and shown as a problem line at once; reloads stop while one is outstanding.
  const writeFails = [];
  const counted = new WeakSet();   // 00.11.001: a failure that bubbles through nested track() calls is counted once
  function track(p) { if (p && p.then) { pending.add(p); p.finally(() => pending.delete(p)).catch(e => { if (e && typeof e === "object") { if (counted.has(e)) return; counted.add(e); } writeFails.push(e); S.saveProblems.write = `A save failed (${(e && e.message) || e}); kept on this computer and retrying on its own`; renderSync(); }); } return p; }
  function flush() { return Promise.all([...pending].map(p => p.catch(() => {}))); }
  async function reloadSafely() {
    await flush(); await new Promise(r => setTimeout(r, 0));
    // 00.11.001: unsaved time and touches are parked in the encrypted pending queue; once parked, a reload loses nothing.
    if (writeFails.length && (!saveOwed() || await persistPending())) { writeFails.length = 0; delete S.saveProblems.write; }
    // 00.11.002 (QA M1): a store that only saves at the next sync is never dropped by a reload, locked or not, encrypted or not
    if (S.unsyncedStores.size || S.pendingHeld) { const n = S.unsyncedStores.size; banner(S.pendingHeld ? "⚠ Pending saves are too large for this browser's storage, so the dashboard did not reload.  It reloads once the next save succeeds." : `⚠ ${n} store${n > 1 ? "s" : ""} (${[...S.unsyncedStores].join(", ")}) not saved to the Data folder yet, so the dashboard did not reload.  ${n > 1 ? "They save" : "It saves"} at the next sync; try again after that.`, true); renderSync(); writeFails.length = 0; return false; }
    if (writeFails.length) { const n = writeFails.length; if (!S.problems.includes(S.saveProblems.write)) S.problems.push(S.saveProblems.write); banner(`⚠ ${n} save${n > 1 ? "s" : ""} failed, so the dashboard did not reload.  Check the sync chip, then try again.`, true); renderSync(); writeFails.length = 0; return false; }
    location.reload(); return true;
  }
  function saveRemoved() { return commit(); }
  async function removeEntry(id) {
    const e = S.entries.find(x => x.id === id); if (!e) return;
    const ps = [];
    if (e.source === "calendar" && e.eventId && !S.removedCal.includes(e.eventId)) { S.removedCal.push(e.eventId); ps.push(saveRemoved()); }
    S.entries = S.entries.filter(x => x.id !== id); ps.push(saveEntries()); render();
    await Promise.all(ps);
  }
  function saveEntries() { return commit(); }

  // ---------- multi-machine sync (00.02) ----------
  // This machine writes only Data/time-<machine>.json; it reads every Data/time-*.json (conflict copies too) and folds
  // them with DASH.sync (last writer wins per entry: timestamp, then machine name). IndexedDB keeps a cache + this machine's events.
  const R2 = DASH.sync, POLL_MS = (CFG.pollSeconds || 60) * 1000;
  Object.assign(S, { unsyncedStores: new Set(), pendingHeld: false, saveProblems: {}, clock: R2.clock(), future: [], fileProblems: {}, machine: null, own: [], fileEvents: {}, seen: {}, problems: [], myClamps: [], fileClamps: {}, myRevokes: [], fileRevokes: {}, fileAdopted: {}, dir: null, dirStored: null, granted: false, lastSync: null, machines: [], view0: { entries: [], removedCal: [], domainMap: {} } });
  const isExample = () => S.snap && S.snap.example && !S.allowExampleWrites;
  function allRevokes() { return (S.myRevokes || []).concat(...Object.values(S.fileRevokes || {})); }
  function allClamps() { const seen = new Set(), out = []; (S.myClamps || []).concat(...Object.values(S.fileClamps || {})).forEach(k => { if (k && !seen.has(k.by + "|" + k.id)) { seen.add(k.by + "|" + k.id); out.push(k); } }); return out; }
  function learned(rules) { const d = (rules && rules.domainMap) || {}, b = R.DEFAULT_RULES.domainMap, o = {}; Object.keys(d).forEach(k => { if (b[k] !== d[k]) o[k] = d[k]; }); return o; }
  function recompute() {
    // D5: stamps more than holdHours ahead are held: not applied and not seen by the clock until real time catches up.
    // 00.14.001: clock overrides (clamps) from every time file re-stamp stale future-dated events before anything else looks at them.
    const q = R2.quarantine(R2.applyClamps(S.own.filter(e => e.machine === S.machine).concat(...Object.values(S.fileEvents)), allClamps(), allRevokes()), Date.now(), CFG.holdHours || 24);
    const all = q.live, st = R2.fold(all), m = R2.materialize(st);
    S.clock.observe(all); S.held = R2.dedupe(q.held); S.future = R2.futureStamps(all, Date.now(), S.machine); S.removedIds = new Set(m.removedIds);
    const rep = {}; S.future.concat(S.held).forEach(e => { if (e.machine === S.machine) return; const a = Math.round((Date.parse(e.ts) - Date.now()) / 60000); rep[e.machine] = Math.max(rep[e.machine] || 0, a); });
    const prevAt = {}; (S.myReports || []).forEach(r => { prevAt[r.about + ":" + r.ahead_min] = r.at; });   // 00.09.001: keep "at" while a report is unchanged
    const fresh = t => t && Date.now() - Date.parse(t) < 12 * 3.6e6;   // a report that still holds is re-dated every 12 h, so it doesn't expire while the clock is still off
    const reports = Object.keys(rep).sort().map(k => ({ about: k, ahead_min: rep[k], at: fresh(prevAt[k + ":" + rep[k]]) ? prevAt[k + ":" + rep[k]] : new Date().toISOString() }));
    const sameR = (a, b) => JSON.stringify(a || []) === JSON.stringify(b || []);
    if (!sameR(reports, S.myReports)) { S.myReports = reports; if (S.machine) setTimeout(() => scheduleWrite(), 0); }
    const upd = S.fileUpdated || {}, nowMs = Date.now();   // O1: reports older than 24 h (or than the reporter's last write, for files without "at") are ignored
    S.aboutMe = [].concat(...Object.entries(S.fileReports || {}).map(([n, rs]) => (rs || []).filter(r => r.about === S.machine && R2.fileMachine(n) !== S.machine && R2.liveReport(r, upd[n], nowMs, CFG.clockReportHours || 24)).map(r => Object.assign({ by: R2.fileMachine(n) }, r))));
    // Unattended time for a meeting that now overlaps another doesn't count (and isn't deleted): it returns if the overlap goes away.
    const conflicted = S.snap ? new Set(R.withConflicts(S.snap.calendar).filter(e => e.conflict).map(e => e.id)) : new Set();
    m.entries = m.entries.filter(e => !(e.source === "calendar" && !e.attended && conflicted.has(e.eventId)));
    S.entries = m.entries; S.removedCal = m.removedCal; S.machines = st.machines;
    S.rules = Object.assign({}, R.DEFAULT_RULES, { domainMap: Object.assign({}, R.DEFAULT_RULES.domainMap, m.domainMap) });
    S.flags = m.flags || {};
    S.view0 = JSON.parse(JSON.stringify({ entries: m.entries, removedCal: m.removedCal, domainMap: m.domainMap, flags: S.flags }));
    if (S.snap && !isExample()) track(DB.set("timeEntries", S.entries));   // cache only
  }
  // Automatic entries get a fixed, old timestamp so they can never override a real edit or removal made on the other machine.
  function tsFor(e) {
    if (e.source === "calendar" && !e.attended) { const ev = S.snap && S.snap.calendar.find(x => x.id === e.eventId); if (ev) return new Date(ev.start).toISOString(); }
    if (e.origin === "notebook-log" && e.date) { const d = new Date(`${e.date}T${e.time || "00:00"}:00`); if (!isNaN(d)) return d.toISOString(); }
    return null;
  }
  function commit() {
    const next = { entries: S.entries, removedCal: S.removedCal, domainMap: learned(S.rules), flags: S.flags };
    const evs = R2.diff(S.view0, next, S.machine, S.clock, tsFor);
    if (!evs.length) return Promise.resolve();
    S.own.push(...evs); recompute();
    if (isExample()) return Promise.resolve();
    return track(Promise.all([DB.set("ownEvents", S.own).catch(async e => { S.ownCacheDirty = true; await persistPending(); scheduleRetry(); throw e; }), scheduleWrite()]));
  }
  let wTimer = null, wPromise = null, wResolve = null;
  function scheduleWrite() {
    if (!S.dir) return Promise.resolve();
    if (!wPromise) wPromise = new Promise(r => wResolve = r);
    clearTimeout(wTimer); wTimer = setTimeout(async () => { const r = wResolve; wPromise = null; await writeOwn(); r(); }, 300);
    return track(wPromise);
  }
  async function writeOwn() {
    if (!S.dir || !S.granted || isExample() || locked()) return;
    const inner = R2.fileName(S.machine), name = S.vault.kr ? inner + ENC : inner;   // 00.03: encrypted folder → time-<machine>.json.enc
    try {
      let text = R2.serialize(S.machine, S.own, new Date().toISOString(), S.myReports, S.myClamps, S.myRevokes);
      if (S.vault.kr) text = await V.encrypt(S.vault.key, S.vault.kr, "time", text);
      const f = await writeText(name, text); S.seen[name] = f.lastModified + ":" + f.size; S.fileEvents[inner] = S.own.filter(e => e.machine === S.machine); delete S.fileProblems[name];
      if (S.hub && !S.hubOnly && S.vault.kr) { try { await S.hub.write(name, text, "sync", { mtime: Number(f.lastModified) || Date.now() }); delete S.hubState.pending; } catch (e) { S.hubState.pending = true; S.hubState.error = e.message || String(e); } }
      S.ownDirty = false; settleRetry();
    } catch (e) { S.ownDirty = true; S.saveProblems.write = `Saving to the Data folder failed (${e.message || e}); kept on this computer and retrying on its own`; await persistPending(); scheduleRetry(); }
    renderSync();
  }
  async function setupMachine() {
    S.machine = await DB.get("machine");
    const q = new URLSearchParams(location.search).get("machine");
    if (!S.machine && R2.validMachine(q)) { S.machine = q; await DB.set("machine", q); }
    if (!S.machine) { S.machine = await askMachine(); await DB.set("machine", S.machine); }
    $("#machine").textContent = "💻 " + S.machine; $("#machine").title = "This machine: " + S.machine + " (writes Data/time-" + S.machine + ".json)";
  }
  // One-time: 00.01 local entries -> this machine's events. Runs once the snapshot is known, so meeting entries keep
  // their meeting's start as their stamp (F2a: never now()).
  async function migrateV01(raw) {
    if (await DB.get("migratedV2")) return;
    const legacy = (await DB.get("timeEntries")) || [], tomb = (await DB.get("calTombstones")) || [], rules = await DB.get("audienceRules");
    const bad = []; if (!Array.isArray(legacy)) bad.push("time entries"); if (!Array.isArray(tomb)) bad.push("removed-meeting list");
    // DI4: drop malformed items (null, numbers, strings) from the 00.01 lists before any migration step, with a warning
    let dropped = 0;
    const legacyOk = Array.isArray(legacy) ? legacy.filter(e => { const ok = e && typeof e === "object" && typeof e.id === "string"; if (!ok) dropped++; return ok; }) : legacy;
    const tombOk = Array.isArray(tomb) ? tomb.filter(t => { const ok = typeof t === "string"; if (!ok) dropped++; return ok; }) : tomb;
    if (dropped) bad.push(`${dropped} malformed item${dropped > 1 ? "s" : ""}`);
    if (Array.isArray(legacyOk)) R.migrateLogEntries(legacyOk);
    const cal = (raw && Array.isArray(raw.calendar)) ? raw.calendar : [], startOf = id => { const ev = cal.find(x => x.id === id); return ev ? { start: ev.start, end: ev.end, account: ev.account } : null; };
    if (bad.length) banner(`⚠ Incomplete: the 00.01 ${bad.join(" and ")} stored in this browser couldn't be read and were skipped. Other data moved normally.`, true);
    const evs = R2.migrationEvents(legacyOk, tombOk, rules && rules.domainMap, R.DEFAULT_RULES.domainMap, S.machine, startOf);
    if (evs.length) { S.own = R2.dedupe(S.own.concat(evs)); await DB.set("ownEvents", S.own); S.migrated = evs.length; }
    await DB.set("migratedV2", { at: new Date().toISOString(), events: evs.length });
    recompute();
  }
  // D5 repair: re-stamp this machine's own future stamps at now (new events), write the file, reload.
  // 00.14.001: stamps are read through the clock overrides (clamps), and when the DG5c guard trips the clock override dialog opens.
  const startOfCal = () => { const cal = S.snap ? S.snap.calendar : []; return id => { const ev = cal.find(x => x.id === id); return ev ? { start: ev.start, end: ev.end } : null; }; };
  const allEvents = () => S.own.filter(e => e.machine === S.machine).concat(...Object.values(S.fileEvents));
  const effEvents = () => R2.applyClamps(allEvents(), allClamps(), allRevokes());
  function aheadNow(now) {
    const cl = allClamps(), rv = allRevokes(), others = effEvents().filter(e => e.machine !== S.machine);
    const times = {}; Object.entries(S.fileUpdated || {}).forEach(([n, t]) => { if (!n.startsWith("picked:") && R2.fileMachine(n) !== S.machine && t) times[n] = t; });
    // QA R2-M1: the other machines' events per file (effective stamps), so the no-GitHub proof can tell a main file from a conflict copy
    // QA R3-I1: a file's copy of an edit takes the effective (clamped) stamp only if it IS the edit that won (same ts and c), so the
    // gate can match edits on (eid, ts, c) and a different copy of an eid keeps its own stamp
    const key = e => e.machine + "|" + e.eid, eff = new Map(effEvents().map(e => [key(e), e])), won = new Map(R2.dedupe(allEvents()).map(e => [key(e), e])), files = {};
    const pick = e => { const w = won.get(key(e)); return w && Date.parse(w.ts) === Date.parse(e.ts) && (w.c || 0) === (e.c || 0) ? eff.get(key(e)) || e : e; };
    Object.entries(S.fileEvents).forEach(([n, evs]) => { if (!n.startsWith("picked:") && R2.fileMachine(n) !== S.machine) files[n] = (evs || []).map(pick); });
    const adopted = {}; Object.entries(S.fileAdopted || {}).forEach(([n, a]) => { if (R2.fileMachine(n) !== S.machine) adopted[n] = a; });   // QA R3-M1
    return Object.assign(R2.aheadReport(others, times, now, cl, rv), { fileTimes: times, files, adopted });
  }
  // Clamps and undos found in this machine's own file (e.g. after a browser cache clear) are adopted, so they are written again.
  function adoptOwnClamps(list, revs) {
    const have = new Set((S.myClamps || []).map(k => k.id)), add = (list || []).filter(k => k.by === S.machine && !have.has(k.id)).map(k => ({ id: k.id, by: k.by, at: k.at, items: k.items, files: k.files }));
    if (add.length) { S.myClamps = (S.myClamps || []).concat(add); track(DB.set("clockClamps", S.myClamps)); }
    const hr = new Set((S.myRevokes || []).map(r => r.id)), addR = (revs || []).filter(r => !hr.has(r.id)).map(r => ({ id: r.id, at: r.at, by: S.machine }));
    if (addR.length) { S.myRevokes = (S.myRevokes || []).concat(addR); track(DB.set("clockRevokes", S.myRevokes)); }
  }
  async function repairClock() {
    const now = Date.now(), ah = aheadNow(now);
    if (ah.offenders.length) {   // DG5c: repairing with a slow clock would back-date your edits
      banner(`⚠ Repair refused: this computer's clock looks behind another machine's (a stamp or file time from it is more than 5 min ahead: ${aheadText(ah)}). Set the date and time to automatic on both computers, then try again.  The dialog shows whether a clock override is allowed.`, true);
      return clockOverride(ah); }
    return repairOwn(now, true);
  }
  // Re-stamp this computer's own stamps that are still future-dated after the clamps (DG5).  ask=false: the override already confirmed.
  async function repairOwn(now, ask) {
    const eff = effEvents().filter(e => e.machine === S.machine), r = R2.restamp(eff, S.machine, R2.clock(), now, startOfCal());
    if (!r.changed) { if (ask) toast("No time stamps from this computer are ahead of its clock. Nothing to repair."); return { n: 0, fresh: [] }; }
    if (ask && !confirm(`Re-stamp ${r.changed} change(s) made on this computer while its clock was ahead? They are placed right after this computer's last correct stamp (${new Date(r.at).toLocaleString()}), so anything the other computer changed since then still wins. Do this only after this clock is set correctly.`)) return { n: 0, fresh: [] };
    const have = new Set(S.own.map(e => e.eid)), fresh = r.events.filter(e => e.sup && !have.has(e.eid)), gone = new Set(fresh.map(e => e.sup));
    S.own = R2.dedupe(S.own.filter(e => !gone.has(e.eid)).concat(fresh)); await DB.set("ownEvents", S.own);   // as before: the originals leave this file; "sup" voids any copy elsewhere
    if (ask) { await writeOwn(); toast(`Re-stamped ${r.changed}. Reloading…`); setTimeout(reloadSafely, 600); }
    return { n: r.changed, fresh: fresh.map(e => e.eid) };
  }
  const dur = ms => { const m = Math.round(Math.abs(ms) / 60000); if (m < 60) return `${m} min`; const h = Math.floor(m / 60), d = Math.floor(h / 24); return d >= 2 ? `${d} days ${h % 24} h` : `${h} h ${m % 60} min`; };
  const clockWhen = t => new Date(t).toLocaleString([], { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
  function aheadText(ah) { return ah.offenders.map(o => o.kind === "file" ? `${o.machine} file time ${dur(o.aheadMs)} ahead` : `${o.machine} ${o.count} stamp${o.count > 1 ? "s" : ""} up to ${dur(o.aheadMs)} ahead`).join("; "); }
  // GitHub's clock (GitHub sync on): the newest reading, if fresh.  Reading it never writes; Apply may do one normal sync write (QA I1).
  const readServer = () => R2.serverSkew(S.hub && S.hub.serverTime ? S.hub.serverTime() : null, Date.now(), performance.now());
  const skewText = sk => `This computer's clock is ${dur(sk.skewMs)} ${sk.skewMs < 0 ? "behind" : "ahead of"} GitHub's clock (${sk.source})`;
  async function logOverride(entry) { try { const l = (await DB.get("clockOverrideLog")) || []; l.push(entry); await DB.set("clockOverrideLog", l.slice(-50)); } catch (e) { /* the clamp in the time file is the lasting record */ } }
  // QA M2: a dialog for an action that is hard to take back.  Focus starts on Cancel, Escape closes it, and the action button only
  // answers a real pointer click (a keyboard "click" has detail 0; Enter and Space on it do nothing).
  function guardedDialog(id, html, okId) {
    return new Promise(res => {
      const d = document.createElement("div"); d.className = "overlay open"; d.id = id;
      d.innerHTML = `<div class="dlg vaultdlg" role="dialog" aria-modal="true">${html}</div>`; document.body.appendChild(d);
      const done = v => { d.remove(); res(v); }, ok = d.querySelector("#" + okId), cancel = d.querySelector(".co-cancel");
      cancel.onclick = () => done(false);
      d.addEventListener("keydown", e => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); done(false); } else if (e.target === ok && (e.key === "Enter" || e.key === " " || e.key === "Spacebar")) e.preventDefault(); });
      ok.addEventListener("click", e => { if (ok.disabled || !e.isTrusted || e.detail < 1) return; done(true); });
      cancel.focus();
    });
  }
  // 00.14.001: the clock override.  Shows which computer and stamp are ahead and by how much.  It may run only when this computer's
  // clock is shown to be right (QA M1, R2.overrideGate): by a fresh GitHub reading when GitHub sync is on, else by every computer
  // that looks ahead having since saved with a current clock.  Applying backs up this computer's time file, clamps every live
  // future-dated stamp (all computers) after each computer's last correct stamp, logs it, and then runs Repair.  Undo revokes it.
  async function clockOverride(ah) {
    const blocked = locked() ? "Unlock the Data folder first (the override is saved in your encrypted time file)." : isExample() ? "Example data is showing; there is nothing to repair." : !S.dir ? "Connect the Data folder first." : null;
    const now = Date.now(), hubOn = !!S.hub, sk = hubOn ? readServer() : null;
    const gate = R2.overrideGate({ hubOn, skew: sk, offenders: ah.offenders, fileTimes: ah.fileTimes, files: ah.files, adopted: ah.adopted, nowMs: now });
    const planFor = t => R2.clampPlan(effEvents(), t, { by: S.machine, startOf: startOfCal(), fileTimes: aheadNow(t).fileTimes });
    const plan = planFor(now), prev = R2.clampPreview(allEvents(), allClamps(), plan.clamp, now, CFG.holdHours || 24, allRevokes());
    const refused = !gate.ok && !gate.pending, why = blocked || (plan.tooMany ? `Too many future stamps (${plan.changed}) for one override; ask for help.` : null);
    const rows = ah.offenders.map(o => `<li><b>${esc(o.machine)}</b>: ${o.kind === "file" ? `file <code>${esc(o.file)}</code> last written ${esc(clockWhen(o.latest))}` : `${o.count} change stamp${o.count > 1 ? "s" : ""}, latest ${esc(clockWhen(o.latest))}`}, <b>${dur(o.aheadMs)} ahead</b> of this clock</li>`).join("");
    const srv = gate.mode === "server"
      ? (sk ? (sk.ok ? `✓ This clock matches GitHub's clock (${esc(sk.source)}) within ${Math.max(1, Math.round(Math.abs(sk.skewMs) / 1000))} s.` : `✕ ${esc(skewText(sk))}.  Set the date and time to automatic here, then try again.  The override is refused.`)
        : "GitHub's clock is read when you apply (one normal sync of this computer's time file).  If it can't be read, or this clock is more than 2 minutes off, the override is refused.")
      : gate.ok ? `No server check (GitHub sync is off).  Allowed because ${esc(gate.machines.join(", "))} has since saved its time file with a clock that agrees with this one, so this computer's clock isn't slow.`
        : `✕ Refused.  GitHub sync is off, so this clock can't be checked against a server, and nothing proves ${esc(gate.unproven.join(", "))}'s clock right: ${esc(gate.unproven.map(m => `${m}: ${gate.reasons[m]}`).join("; "))}.  A slow clock here looks exactly like a fast clock there.  If ${esc(gate.unproven.join(", "))}'s clock is right now, open the dashboard there, let OneDrive finish syncing, and make any change (or choose File → Repair clock stamps) so it saves its main time file, then try again here.  If this computer's clock is slow, set it to automatic.`;
    const mine = Object.entries(plan.byMachine).map(([m, n]) => `${esc(m)} ${n}`).join(", ") || "none";
    const nChg = prev.changedIds.length;
    const ok = await guardedDialog("clockoverride", `<b class="vt">⚠ Repair refused: another computer's clock looks ahead</b>
      <p>This computer's clock reads ${esc(clockWhen(now))}.  These stamps are more than 5 minutes ahead of it:</p><ul id="co-list">${rows}</ul>
      <p id="co-server">${srv}</p>
      <p>If every clock is right now, those stamps were written while a clock was fast (for example a computer that boots with its built-in clock on local time), and they would keep blocking Repair and keep beating newer edits.  <b>My clocks are correct, repair anyway</b> re-stamps the ${plan.changed} future-dated change${plan.changed === 1 ? "" : "s"} (${mine}) to now or earlier, in their current order, right after each computer's last correct stamp, so anything changed after that point still wins.  ${nChg ? `<b>${nChg} entr${nChg === 1 ? "y" : "ies"} will then show a newer edit</b> instead of the future-dated one.` : "No entry changes what it shows."}  Stale file times are acknowledged.  This computer's time file is backed up first, the override is logged in it, and every computer applies it on its next sync.  Then Repair runs.  <b>File → Undo last clock override…</b> takes it back.</p>
      ${why ? `<p class="verr" id="co-why">${esc(why)}</p>` : ""}
      <div class="vbtns"><button class="btn co-cancel" id="co-cancel">Cancel</button><button class="btn primary" id="co-ok"${why || refused ? " disabled" : ""} title="Click to apply (Enter and Space don't apply it)">My clocks are correct, repair anyway</button></div>`, "co-ok");
    const base = { at: new Date().toISOString(), by: S.machine, offenders: ah.offenders.map(o => ({ machine: o.machine, kind: o.kind, latest: o.latest, ahead_min: Math.round(o.aheadMs / 60000) })), server: sk ? { source: sk.source, skew_s: Math.round(sk.skewMs / 1000) } : null, check: gate.mode };
    if (!ok) { await logOverride(Object.assign(base, { result: refused ? `refused: ${gate.why}` : blocked ? "blocked" : "cancelled" })); return; }
    // Apply: the check again, final this time (GitHub on and still no reading: one normal sync write, then refuse if still none).
    let sk2 = hubOn ? readServer() : null;
    if (hubOn && !sk2) { try { await writeOwn(); } catch (e) { /* reported by writeOwn */ } sk2 = readServer(); }
    const t = Date.now(), ah2 = aheadNow(t), g2 = R2.overrideGate({ hubOn, skew: sk2, offenders: ah2.offenders, fileTimes: ah2.fileTimes, files: ah2.files, adopted: ah2.adopted, nowMs: t, final: true });
    if (sk2) base.server = { source: sk2.source, skew_s: Math.round(sk2.skewMs / 1000) };
    if (!g2.ok) { banner(`⚠ Clock override refused: ${sk2 && !sk2.ok ? skewText(sk2) : g2.why}.  Nothing was changed.`, true); await logOverride(Object.assign(base, { result: `refused: ${g2.why}` })); return; }
    const p2 = planFor(t);
    if (!p2.changed && !p2.clamp.files.length) { toast("Nothing is ahead any more. Nothing to override."); return; }
    const backup = await backupOwnFile(p2.clamp.id);   // QA L2: before anything is re-stamped
    S.myClamps = (S.myClamps || []).concat([p2.clamp]); await DB.set("clockClamps", S.myClamps);
    recompute(); const own = await repairOwn(t, false);
    if (own.fresh.length) await noteBackupRepair(p2.clamp.id, own.fresh);
    await logOverride(Object.assign(base, { result: "applied", clamp: p2.clamp.id, restamped: p2.byMachine, files: p2.clamp.files.map(f => f.name), entries_changed: nChg, backup: backup.file || "browser only", repaired: own.n }));
    await writeOwn(); const b = $("#banner"); if (b && /Repair refused/.test(b.textContent)) { b.textContent = ""; b.className = "hidden"; }
    toast(`Clock override applied: re-stamped ${p2.changed}${own.n ? ` (+${own.n} repaired)` : ""}. Reloading…`); setTimeout(reloadSafely, 600);
  }
  // QA L2: a copy of this computer's own time file from just before an override: in the browser (clockOverrideBackups, a SECRET
  // key, so encrypted like the other caches) and, with a local Data folder, as clock-backup-<machine>-<id>.json(.enc), encrypted
  // exactly like the time file.  That name is no time file, so no computer reads it as one.  Undo restores from the browser copy.
  const backupName = id => `clock-backup-${S.machine}-${String(id).replace(/[^a-z0-9]+/gi, "-")}.json`;
  async function backupOwnFile(id) {
    const text = R2.serialize(S.machine, S.own, new Date().toISOString(), S.myReports, S.myClamps, S.myRevokes), out = { file: null };
    const list = ((await DB.get("clockOverrideBackups")) || []).filter(x => x && x.clamp !== id);
    list.push({ clamp: id, at: new Date().toISOString(), own: S.own.slice(), repaired: [] }); await DB.set("clockOverrideBackups", list.slice(-5));
    if (S.dir && !S.hubOnly) {
      try { const name = backupName(id) + (S.vault.kr ? ENC : ""); await writeText(name, S.vault.kr ? await V.encrypt(S.vault.key, S.vault.kr, "time", text) : text); out.file = name; }
      catch (e) { out.error = e.message || String(e); }
    }
    return out;
  }
  async function noteBackupRepair(id, fresh) { const list = (await DB.get("clockOverrideBackups")) || [], b = list.find(x => x && x.clamp === id); if (b) { b.repaired = fresh; await DB.set("clockOverrideBackups", list); } }
  // Undo the last clock override made on this computer: a revoke record in this computer's time file (every computer then drops
  // the clamp), and this computer's own changes from the backup come back (the follow-up repair's re-stamps are removed).
  async function undoClockOverride() {
    const revoked = new Set((S.myRevokes || []).map(r => r.id)), last = (S.myClamps || []).filter(k => !revoked.has(k.id)).pop();
    if (!last) { toast("No clock override from this computer to undo."); return; }
    if (locked() || !S.dir) { banner("⚠ Unlock and connect the Data folder first; the undo is saved in your time file.", true); return; }
    const list = (await DB.get("clockOverrideBackups")) || [], bk = list.find(x => x && x.clamp === last.id);
    const ok = await guardedDialog("clockundo", `<b class="vt">Undo the clock override of ${esc(clockWhen(last.at))}?</b>
      <p>Every computer stops applying it on its next sync, so the ${last.items.length} re-stamped change${last.items.length === 1 ? "" : "s"} go back to their original stamps${bk ? `, and this computer's own changes are restored from the backup taken before it${bk.repaired.length ? ` (${bk.repaired.length} repaired change${bk.repaired.length === 1 ? "" : "s"} undone)` : ""}` : ""}.  Changes made since stay.  The guard may refuse Repair again until the clocks are fixed.</p>
      <div class="vbtns"><button class="btn co-cancel" id="cu-cancel">Cancel</button><button class="btn primary" id="cu-ok">Undo the override</button></div>`, "cu-ok");
    if (!ok) return;
    S.myRevokes = (S.myRevokes || []).concat([{ id: last.id, at: new Date().toISOString(), by: S.machine }]); await DB.set("clockRevokes", S.myRevokes);
    if (bk) { const rep = new Set(bk.repaired || []); S.own = R2.dedupe(S.own.filter(e => !rep.has(e.eid)).concat(bk.own || [])); await DB.set("ownEvents", S.own); }
    await logOverride({ at: new Date().toISOString(), by: S.machine, result: "undone", clamp: last.id, restored: bk ? (bk.own || []).length : 0 });
    recompute(); await writeOwn(); toast("Clock override undone. Reloading…"); setTimeout(reloadSafely, 600);
  }
  function askMachine() {
    return new Promise(res => {
      const d = document.createElement("div"); d.className = "overlay open"; d.id = "machinedlg";
      d.innerHTML = `<div class="dlg" role="dialog" aria-label="Name this machine"><b style="font-size:14px">Name this machine</b>
        <p>Each computer that opens the dashboard needs its own short name. Time you log here is saved as <code>Data/time-&lt;name&gt;.json</code>. Use lower-case letters and digits only, and a different name on each computer.</p>
        <div style="display:flex;gap:6px;margin:6px 0"><button class="btn" data-pick="mac">mac</button><button class="btn" data-pick="workpc">workpc</button></div>
        <input id="mach-name" autocomplete="off" aria-label="Machine name" placeholder="e.g. mac">
        <div id="mach-err" class="faint" style="margin-top:4px">1–20 characters: a–z, 0–9.</div>
        <div style="display:flex;justify-content:flex-end;margin-top:12px"><button class="btn primary" id="mach-ok" disabled>Use this name</button></div></div>`;
      document.body.appendChild(d);
      const inp = $("#mach-name"), ok = $("#mach-ok"), upd = () => { ok.disabled = !R2.validMachine(inp.value); };
      d.querySelectorAll("[data-pick]").forEach(b => b.onclick = () => { inp.value = b.dataset.pick; upd(); });
      inp.oninput = upd; ok.onclick = () => { if (!R2.validMachine(inp.value)) return; d.remove(); res(inp.value); };
    });
  }
  // 00.13.004: the browser's folder-permission calls can stall (no prompt, and the promise never settles).  Boot and the
  // Reconnect click never wait on one forever: a stalled check counts as "not granted", and the next click opens the picker.
  const PERM_WAIT_MS = 3000, ASK_WAIT_MS = 8000;
  function permWithin(p, ms) { let t; return Promise.race([Promise.resolve(p), new Promise(res => { t = setTimeout(() => res("stalled"), ms); })]).finally(() => clearTimeout(t)); }
  async function permOK(h) {
    try { const r = await permWithin(h.queryPermission({ mode: "readwrite" }), PERM_WAIT_MS); if (r === "stalled") S.permStalled = true; return r === "granted"; }
    catch (e) { return false; }
  }
  async function connectStored() {
    if (window.DASH_TEST_FS) { S.dirStored = window.DASH_TEST_FS; if (!window.DASH_TEST_FS.denied) { S.dir = S.dirStored; S.granted = true; } return; }   // test harness only (denied: permission lapsed; S.dir stays null and autoloadRevenue must not fall back to a same-origin script)
    let h = null; try { h = await DB.get("dataDir"); } catch (e) { h = null; }
    if (!h || !h.queryPermission) return;
    S.dirStored = h; if (await permOK(h)) { S.dir = h; S.granted = true; }
  }
  let permAsk = null, connectSeq = 0;   // 00.13.004: a reconnect request the browser hasn't answered yet; connectSeq makes connect single-flight
  const STALL_MSG = "⚠ The browser didn't answer the folder permission request.  Click ⚠ Reconnect Data folder again and pick the Dashboard/Data folder.";
  function clearStallBanner() { const b = $("#banner"); if (b && b.textContent === STALL_MSG) { b.textContent = ""; b.className = "hidden"; } }   // only this banner
  async function connectFolder() {
    try {
      // Reconnect: one click, same folder.  Skipped when the browser's permission check stalled (at boot or on an earlier
      // click), or a request is still unanswered: then the picker opens at once, while this click still counts as a user action.
      if (S.dirStored && !S.granted && S.dirStored.requestPermission && !S.permStalled && !permAsk) {
        const stored = S.dirStored, seq = ++connectSeq; let ask;
        try { ask = Promise.resolve(stored.requestPermission({ mode: "readwrite" })); } catch (e) { ask = Promise.reject(e); }
        permAsk = ask;
        const r = await permWithin(ask, ASK_WAIT_MS);
        if (r === "stalled") {
          S.permStalled = true;
          ask.then(v => { if (permAsk === ask) permAsk = null; if (v === "granted" && seq === connectSeq && !S.granted && S.dirStored === stored) { S.dir = stored; S.granted = true; S.permStalled = false; afterConnect().catch(e => banner("Could not connect the folder: " + ((e && e.message) || e), true)); } }, () => { if (permAsk === ask) permAsk = null; });
          banner(STALL_MSG, true); renderSync(); return;
        }
        permAsk = null;
        if (r === "granted") { S.dir = S.dirStored; S.granted = true; await afterConnect(); return; }
      }
      if (!window.showDirectoryPicker) { banner("This browser can't connect a folder. Use File → GitHub sync… (works on iPad), or open the dashboard in Edge or Chrome.", true); return; }
      ++connectSeq;   // the picker path is taken: a late answer to an earlier reconnect request is ignored from here on (L2)
      const h = await window.showDirectoryPicker({ id: "dash-data", mode: "readwrite" });
      if (h.name !== "Data" && !confirm(`You picked "${h.name}". The dashboard expects the Dashboard/Data folder. Use "${h.name}" anyway?`)) return;
      const q = await permWithin(h.queryPermission({ mode: "readwrite" }), PERM_WAIT_MS);   // the picker asked for readwrite; a stalled check doesn't undo that
      if (q !== "granted" && q !== "stalled" && (await h.requestPermission({ mode: "readwrite" })) !== "granted") { banner("Folder access was not granted.", true); return; }
      try { await DB.set("dataDir", h); } catch (e) { banner("Connected for this session only (the browser would not save the folder handle).", true); }
      S.dir = S.dirStored = h; S.granted = true; S.permStalled = false; permAsk = null; await afterConnect();
    } catch (e) { if (e && e.name !== "AbortError") banner("Could not connect the folder: " + (e.message || e), true); }
  }
  async function afterConnect() {
    clearStallBanner(); S.seen = {}; await syncNow(true);
    if (!S.own.length || !Object.keys(S.fileEvents).includes(R2.fileName(S.machine))) await writeOwn();
    toast("Data folder connected. Syncing every " + POLL_MS / 1000 + " s.");
  }
  // ---------- encryption (00.03) ----------
  // A Data folder with keyring.json is encrypted: every data file is <name>.enc (AES-256-GCM, js/vault.js), plaintext data files
  // found there are encrypted on the next sync and (if you agreed) deleted. Without keyring.json the folder works as in 00.02.
  const V = DASH.vault, ENC = ".enc", KEYRING = "keyring.json";
  const SNAP_NAMES = ["inbox-snapshot.json", "inbox-snapshot.js"].concat(CFG.snapshotNames || []), LOG_NAMES = ["notebook-log.js"].concat(CFG.notebookLogNames || []);
  S.vault = { kr: null, key: null, locked: false, plainLeft: [], plainDone: {}, adopted: [], snapUndeleted: {}, snapWaiting: null, refused: {} };
  const locked = () => !!(S.vault.kr && !S.vault.key);
  // "time-mac.json.enc" → "time-mac.json"; a OneDrive conflict copy "time-mac.json-WORKPC.enc" → "time-mac-WORKPC.json"
  function innerName(n) { if (!/\.enc$/i.test(n)) return n; const b = n.slice(0, -4); return /\.(json|js)$/i.test(b) ? b : b.replace(/\.(json|js)([^.]*)$/i, "$2.$1"); }
  const isSnapName = n => SNAP_NAMES.includes(n) || /^inbox-snapshot(?:[^a-z0-9][^/]*)?\.jso?n?$/i.test(n);
  const isLogName = n => LOG_NAMES.includes(n) || /^notebook-log(?:[^a-z0-9][^/]*)?\.js$/i.test(n);
  const CAL_NAME = "calendar-snapshot.json", TRIPS_NAME = "trips.json", PROJ_NAME = "projects.json", STORE_NAME = "projects-store.json", ACC_NAME = "accounts-store.json", CONTACTS_NAME = "contacts.json", EVENTS_NAME = "events-store.json", LINKS_NAME = "links.json";   // 00.09.000: account plans + contacts, encrypted only   // 00.07.000: optional Planner export feed + the Projects store (source of truth), both encrypted only
  const FEED_READ = { calendar: raw => R.readCalendar(raw), trips: raw => R.readTrips(raw), projects: raw => R.readProjects(raw), projstore: raw => R.readStore(raw), accstore: raw => A.readAccStore(raw), contacts: raw => A.readContacts(raw), events: raw => E.readEventsStore(raw), links: raw => E.readLinksStore(raw), timestore: raw => TL.readStore(raw), reports: raw => TM.readStore(raw), health: raw => DASH.ihealth.readStore(raw) };
  const stampOf = raw => raw.generated_at || raw.updated_at;
    // 00.06.000: calendar / travel assistants feeds (encrypted only)
  const REV_NAME = "revenue-potential.js";
  const purposeOf = n => n === "health-store.json" ? "health" : n === "time-store.json" ? "timestore" : n === "reports-store.json" ? "reports" : R2.isTimeFile(n) ? "time" : n === CAL_NAME ? "calendar" : n === TRIPS_NAME ? "trips" : n === PROJ_NAME ? "projects" : n === STORE_NAME ? "projstore" : n === ACC_NAME ? "accstore" : n === CONTACTS_NAME ? "contacts" : n === EVENTS_NAME ? "events" : n === LINKS_NAME ? "links" : n === "review-store.json" ? "reviewstore" : n === "hub-pairing.json" ? "hub-pairing" : n === "ci-pack.js" ? "cipack" : n === "ci-rules.json" ? "ci-rules" : n === REV_NAME ? "revenue" : isSnapName(n) ? "snapshot" : isLogName(n) ? "log" : null;
  // 00.18.004: a plain Strategy Hub pack the Hub wrote straight into the Data folder (config dashboardDataDir).  Never a snapshot or
  // log candidate; doSync hands it to autoImportHubPacks, which runs the same allowlist as Import Hub pack snapshot….
  const HUB_PACK_RE = /^ci-pack-(\d{8})-(\d{6})\.js$/i;
  async function writeText(name, text) {
    const fh = await S.dir.getFileHandle(name, { create: true });
    const w = await fh.createWritable();            // Chromium writes to a temporary swap file; close() swaps it in (atomic)
    await w.write(text); await w.close();
    if (name === KEYRING && S.hub && !S.hubOnly) { try { await S.hub.write(KEYRING, text, "sync"); } catch (e) { S.hubState.error = e.message || String(e); } }   // 00.04: a new passphrase reaches the hub at once
    return fh.getFile();
  }
  // F4: encrypted files go to <name>.tmp first, are read back and decrypted, and only then replace <name>.
  // A failed write leaves the previous good file untouched.
  async function writeVerified(target, purpose, body) {
    const ct = await V.encrypt(S.vault.key, S.vault.kr, purpose, body), tmp = target + ".tmp";
    // 00.11.001: the GitHub hub accepts only *.enc names, so "<name>.enc.tmp" was refused there and every hub save failed.  A hub write
    // is one atomic commit, so the hub skips the temp file: check the envelope in memory, write, read back, put the old copy back if bad.
    if (S.dir && S.dir.isHub) {
      if (await V.decrypt(S.vault.key, S.vault.kr, ct, purpose) !== body) throw new Error("encryption check failed; nothing written");
      let old = null; try { old = (await readName(target)).text; } catch (e) { old = null; }
      await writeText(target, ct);
      let ok = false; try { ok = await V.decrypt(S.vault.key, S.vault.kr, (await readName(target)).text, purpose) === body; } catch (e) { ok = false; }
      if (!ok) { if (old != null) { try { await writeText(target, old); } catch (e) { /* reported below */ } } throw new Error("read-back check failed; the previous encrypted copy was put back"); }
      return;
    }
    await writeText(tmp, ct);
    let good = false; try { good = await V.decrypt(S.vault.key, S.vault.kr, (await readName(tmp)).text, purpose) === body; } catch (e) { good = false; }
    if (!good) { try { await S.dir.removeEntry(tmp); } catch (e) { /* left for the next try */ } throw new Error("read-back check failed; the previous encrypted copy is kept"); }
    const h = await S.dir.getFileHandle(tmp);
    if (h.move) { try { await h.move(target); return; } catch (e) { /* fall back below */ } }
    // Fallback (no move(), or it failed): write the target in place, read it back, and put the previous bytes back if it doesn't check out.
    let old = null; try { old = (await readName(target)).text; } catch (e) { old = null; }
    await writeText(target, ct);
    let ok = false; try { ok = await V.decrypt(S.vault.key, S.vault.kr, (await readName(target)).text, purpose) === body; } catch (e) { ok = false; }
    if (!ok) { if (old != null) { try { await writeText(target, old); } catch (e) { /* reported below */ } } try { await S.dir.removeEntry(tmp); } catch (e) { /* harmless */ } throw new Error("read-back check failed; the previous encrypted copy was put back"); }
    try { await S.dir.removeEntry(tmp); } catch (e) { /* harmless */ }
  }
  async function readName(name) { const h = await S.dir.getFileHandle(name); return readText(h); }
  async function loadKeyring() {
    try { const r = await readName(KEYRING); S.seen[KEYRING] = r.sig; const kr = V.parseKeyring(r.text);
      if (S.vault.kr && S.vault.kr.keyId !== kr.keyId) { S.vault.key = null; nbDetach(); }   // QA L2: the notebook token leaves memory too   // a different keyring replaced this one
      S.vault.kr = kr; await DB.requireEncryption(); return kr; }
    catch (e) { if (e && e.name !== "NotFoundError") S.problems.push(`${KEYRING}: ${e.message || e}`); return null; }
  }
  async function ensureUnlocked() {
    if (!S.vault.kr || S.vault.key) return true;
    try { const rem = await DB.get("vaultKey"); if (rem && rem.keyId === S.vault.kr.keyId && rem.key) { S.vault.key = rem.key; S.vault.remembered = true; await activateCache(); return true; } } catch (e) { /* not remembered */ }
    const key = await unlockDialog();
    if (!key) { DB.setCipher(null); S.vault.locked = true; clearRevenue(); clearHealth(); clearCiMem(); banner("🔒 The Data folder is encrypted and locked. Nothing is read from or written to it until you unlock (File → Encryption…).", true); return false; }
    S.vault.key = key; S.vault.locked = false; await activateCache(); return true;
  }
  // 00.03.002: after the older build's cache was copied (and, for an encrypted folder, encrypted) and every value reads back the same,
  // offer once to delete the old plaintext database. Never without confirmation; never if verification fails or the cache is locked.
  async function offerLegacyDelete() {
    const info = await DB.get("legacyImported"); if (!info || info.deleted || info.declined) return;
    if (await DB.dbGone(info.from)) { await DB.set("legacyImported", Object.assign({}, info, { deleted: new Date().toISOString() })); return; }   // a queued delete finished later
    if (locked()) return;
    const v = await DB.verifyLegacy(info.from);
    if (!v.ok) { S.legacyVerify = v; if (v.why && !/can't be read/.test(v.why)) banner(`⚠ The older browser cache was copied, but it doesn't match on read-back (${v.why}); it is kept.`, true); return; }
    const enc = !!S.vault.kr;
    const yes = confirm(`Your data from the older version of this dashboard was copied into this one and checked (${v.keys} item(s), all match${enc ? ", now stored encrypted" : ""}).\n\nThe older version's copy in this browser is still stored unencrypted. Delete it now?\n\nOK = delete the old copy. Cancel = keep it (you won't be asked again).`);
    if (yes) { const ok = await DB.deleteDb(info.from); await DB.set("legacyImported", Object.assign({}, info, ok ? { deleted: new Date().toISOString() } : {})); toast(ok ? "Old unencrypted browser copy deleted." : "The old copy is waiting to be deleted: close any other tab of the older version. It's checked again on the next launch."); }
    else await DB.set("legacyImported", Object.assign({}, info, { declined: new Date().toISOString() }));
  }
  // 00.03.001: the browser cache uses the same data key (purpose "cache"). On unlock: plaintext cache values are encrypted in place,
  // and anything this page holds in memory (e.g. edits made while locked) is merged back in.
  async function activateCache() {
    const key = S.vault.key, kr = S.vault.kr; if (!key || !kr) return;
    DB.setCipher({ enc: t => V.encrypt(key, kr, "cache", t), dec: t => V.decrypt(key, kr, t, "cache") });
    await DB.requireEncryption();
    try { await DB.purgePlain(["ciPack", "reviewStore"]); } catch (e) { /* ignore */ }
    S.cacheConverted = await DB.encryptExisting();
    if (S.own && S.own.length) { const o = (await DB.get("ownEvents")) || []; S.own = R2.dedupe(o.concat(S.own)); await DB.set("ownEvents", S.own); }
    await loadCiRules();
  }
  async function rememberKey(on) { if (on) { await DB.set("vaultKey", { keyId: S.vault.kr.keyId, key: S.vault.key }); S.vault.remembered = true; } else { await DB.set("vaultKey", undefined); S.vault.remembered = false; } }
  function dialog(id, html, wire) {
    return new Promise(res => {
      const d = document.createElement("div"); d.className = "overlay open"; d.id = id;
      d.innerHTML = `<div class="dlg vaultdlg" role="dialog" aria-modal="true">${html}</div>`; document.body.appendChild(d);
      const done = v => { d.remove(); res(v); }; wire(d, done); const f = d.querySelector("input,button.primary"); if (f) f.focus();
    });
  }
  const passFields = (a, b) => `<label class="vlab">${a}<input type="password" id="vp1" autocomplete="new-password"></label>
      <label class="vlab">${b}<input type="password" id="vp2" autocomplete="new-password"></label>`;
  function checkNew(d) { const a = d.querySelector("#vp1").value, b = d.querySelector("#vp2").value, p = V.passProblem(a); return p || (a !== b ? "The two passphrases don't match." : null); }
  function unlockDialog() {
    return dialog("vaultunlock", `<b class="vt">🔒 Unlock the Data folder</b>
      <p>This Data folder is encrypted. Enter the passphrase to read and save your data on this computer.</p>
      <div id="vu-pass"><label class="vlab">Passphrase<input type="password" id="vault-pass" autocomplete="current-password"></label></div>
      <div id="vu-rk" class="hidden"><label class="vlab">Recovery key<input id="vault-rk" autocomplete="off" spellcheck="false" placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX"></label>
        <p class="faint">After the recovery key opens the folder, you set a new passphrase.</p>${passFields("New passphrase", "New passphrase again")}</div>
      <label class="vchk"><input type="checkbox" id="vault-remember" checked> Remember on this computer (stays unlocked until you choose Lock or Forget)</label>
      <div id="vault-err" class="verr" role="alert"></div>
      <div class="vbtns"><button class="btn" id="vault-later">Not now</button><button class="btn" id="vault-userk">Use recovery key</button><button class="btn primary" id="vault-ok">Unlock</button></div>`,
    (d, done) => {
      let rk = false; const err = m => { d.querySelector("#vault-err").textContent = m || ""; };
      d.querySelector("#vault-later").onclick = () => done(null);
      d.querySelector("#vault-userk").onclick = () => { rk = !rk; d.querySelector("#vu-rk").classList.toggle("hidden", !rk); d.querySelector("#vu-pass").classList.toggle("hidden", rk); d.querySelector("#vault-userk").textContent = rk ? "Use passphrase" : "Use recovery key"; err(""); };
      const go = async () => {
        const ok = d.querySelector("#vault-ok"); ok.disabled = true; err("Checking…");
        try {
          let key;
          if (!rk) key = await V.unlock(S.vault.kr, d.querySelector("#vault-pass").value);
          else {
            const p = checkNew(d); if (p) throw new Error(p);
            const v = d.querySelector("#vault-rk").value; if (!V.validRecovery(v)) throw new Error("A recovery key has 32 letters and digits (dashes optional).");
            key = await V.unlockWithRecovery(S.vault.kr, v);
            const kr = await V.changePassphrase(S.vault.kr, v, true, d.querySelector("#vp1").value);
            await writeText(KEYRING, JSON.stringify(kr, null, 1) + "\n"); S.vault.kr = kr; toast("New passphrase set. Use it on every computer from now on.");
          }
          S.vault.key = key; if (d.querySelector("#vault-remember").checked) await rememberKey(true);
          done(key);
        } catch (e) { err(e.message || String(e)); ok.disabled = false; }
      };
      d.querySelector("#vault-ok").onclick = go; d.addEventListener("keydown", e => { if (e.key === "Enter") go(); });
    });
  }
  function recoveryDialog(rk, title) {
    return dialog("vaultrk", `<b class="vt">${title}</b>
      <p>Keep this recovery key in <b>two places</b>: your <b>password manager</b> and a <b>printed copy</b> stored somewhere safe. Not in the Data folder, OneDrive or email. It's the <b>only</b> way back in if the passphrase is forgotten, and it's shown once.</p>
      <div class="rkbox mono" id="rk-value">${esc(rk)}</div>
      <div class="vbtns" style="justify-content:flex-start"><button class="btn" id="rk-copy">Copy</button><button class="btn" id="rk-print">Print…</button><button class="btn" id="rk-save">Save as .txt…</button></div>
      <label class="vchk"><input type="checkbox" id="rk-done"> I've saved it in my password manager and printed a copy</label>
      <div class="vbtns"><button class="btn primary" id="rk-ok" disabled>Continue</button></div>`,
    (d, done) => {
      d.querySelector("#rk-done").onchange = e => { d.querySelector("#rk-ok").disabled = !e.target.checked; };
      d.querySelector("#rk-copy").onclick = () => { try { navigator.clipboard.writeText(rk); toast("Recovery key copied. Paste it into your password manager, then clear the clipboard."); } catch (e) { toast("Copy failed; write it down instead."); } };
      d.querySelector("#rk-print").onclick = () => { const w = window.open("", "_blank", "width=600,height=400"); if (!w) { toast("Pop-up blocked: write the key down instead."); return; }
        w.document.write(`<title>Recovery key</title><body style="font:16px sans-serif;padding:24px"><h2>Activity Dashboard recovery key</h2><p>Keyring id: ${esc(S.vault.kr ? S.vault.kr.keyId : "")}</p><p style="font:20px monospace">${esc(rk)}</p><p>Keep with your important papers. Not in the Data folder.</p></body>`); w.document.close(); w.focus(); w.print(); };
      d.querySelector("#rk-save").onclick = () => download("activity-dashboard-recovery-key.txt", null, `Activity Dashboard recovery key\nKeyring id: ${S.vault.kr ? S.vault.kr.keyId : ""}\n\n${rk}\n\nKeep this off the synced Data folder.\n`);
      d.querySelector("#rk-ok").onclick = () => done(true);
    });
  }
  async function turnOnEncryption() {
    if (!S.dir || !S.granted) { banner("Connect the Data folder first (File → Connect Data folder…), then turn on encryption.", true); return; }
    if (await loadKeyring()) { toast("This Data folder is already encrypted (another computer turned it on)."); await ensureUnlocked(); S.seen = {}; await syncNow(true); return; }
    const setup = await dialog("vaultsetup", `<b class="vt">🔐 Encrypt the Data folder</b>
      <p>Every data file in the connected Data folder, and this browser's own cache, is encrypted on this computer before it's saved (AES-256-GCM). Other computers need the same passphrase. The app can't recover a lost passphrase. Only the recovery key can, so next you'll save it in your password manager and print a copy.</p>
      ${passFields("Passphrase (12+ characters; a few unrelated words works well)", "Passphrase again")}
      <label class="vchk"><input type="checkbox" id="vs-remember" checked> Remember on this computer</label>
      <label class="vchk"><input type="checkbox" id="vs-delete" checked> After the encrypted copies are checked, delete the plaintext originals from the Data folder</label>
      <div id="vs-err" class="verr" role="alert"></div>
      <div class="vbtns"><button class="btn" id="vs-cancel">Cancel</button><button class="btn primary" id="vs-ok">Encrypt</button></div>`,
    (d, done) => {
      d.querySelector("#vs-cancel").onclick = () => done(null);
      d.querySelector("#vs-ok").onclick = async () => {
        const p = checkNew(d); if (p) { d.querySelector("#vs-err").textContent = p; return; }
        d.querySelector("#vs-ok").disabled = true; d.querySelector("#vs-err").textContent = "Creating the key…";
        try { const r = await V.createKeyring(d.querySelector("#vp1").value);
          done(Object.assign(r, { remember: d.querySelector("#vs-remember").checked, del: d.querySelector("#vs-delete").checked })); }
        catch (e) { d.querySelector("#vs-err").textContent = e.message || String(e); d.querySelector("#vs-ok").disabled = false; }
      };
    });
    if (!setup) return;
    S.vault.kr = setup.keyring; S.vault.key = setup.key;
    await recoveryDialog(setup.recoveryKey, "Save your recovery key");
    if (await loadKeyring() && S.vault.kr.keyId !== setup.keyring.keyId) { banner("Another computer encrypted this folder at the same moment. Its keyring is kept; unlock with its passphrase.", true); S.vault.key = null; await ensureUnlocked(); return; }
    S.vault.kr = setup.keyring; S.vault.key = setup.key;
    await writeText(KEYRING, JSON.stringify(setup.keyring, null, 1) + "\n"); await activateCache();
    if (setup.remember) await rememberKey(true);
    const prefs = (await DB.get("prefs")) || {}; prefs.deletePlain = !!setup.del; await DB.set("prefs", prefs);
    S.seen = {}; await syncNow(true); await writeOwn();
    toast(`Data folder encrypted.${S.vault.plainLeft.length ? ` ${S.vault.plainLeft.length} plaintext original(s) kept.` : " Plaintext originals deleted."}`);
  }
  // Plaintext data files in an encrypted folder: encrypt each into its .enc twin (merging with one that exists), read it back to check,
  // then delete the original if this computer's setting says so. Returns how many were encrypted.
  async function encryptPlain(list) {
    if (!S.vault.key) return { n: 0, left: list.map(x => x[0]) };
    const prefs = (await DB.get("prefs")) || {}; let n = 0; const left = [];
    for (const [name, sig] of list) {
      try {
        const text = (await readName(name)).text, purpose = purposeOf(name);
        let target, body;
        if (purpose === "time") {
          target = name + ENC;
          let old = null;
          try { old = await V.decrypt(S.vault.key, S.vault.kr, (await readName(target)).text, "time"); } catch (e) { if (e && e.name !== "NotFoundError" && !/not found/i.test(e.message || "")) throw e; }
          // QA R3-M1/R3-L1: keep the source's own updated_at (or the old copy's, if later), never this clock's now; keep both copies'
          // clamps and undo records; mark it adopted by this computer, so it never counts as that machine's own save
          body = R2.adoptTimeFile(text, name, old, S.machine, new Date().toISOString()).body;
        } else if (purpose === "snapshot") {
          target = "inbox-snapshot.json" + ENC; const raw = parseSnapshotText(name, text);
          try { R.readSnapshot(raw); } catch (e) { throw new Error("snapshot rejected (" + e.message + "); not encrypted or uploaded, the previous one is kept"); }   // 00.04.001
          if (raw && raw.example) throw new Error("example snapshot; example data is never encrypted into the Data folder");   // 00.09.001
          if (futureSnap(raw)) { const e = new Error("generated_at is in the future"); e.refused = true; throw e; }   // F1 / D2: listed apart from plaintext originals
          body = JSON.stringify(raw);
          try { const old = JSON.parse(await V.decrypt(S.vault.key, S.vault.kr, (await readName(target)).text, "snapshot")); R.readSnapshot(old); if (!futureSnap(old) && new Date(old.generated_at) >= new Date(raw.generated_at)) body = null; } catch (e) { /* none yet, or the old one is invalid: replace it */ }   // 00.09.001: same generated_at = same snapshot, no rewrite
        } else if (purpose === "revenue") {   // 00.13.001: validate, keep the newer copy, always delete the plaintext (like snapshots)
          target = name + ENC;
          const raw = parseRevenueJs(text);
          if (!DASH.revenue) throw new Error("revenue module missing");
          DASH.revenue.parse(raw);
          body = text;
          try { const old = parseRevenueJs(await V.decrypt(S.vault.key, S.vault.kr, (await readName(target)).text, "revenue")); if (Date.parse(old.generated_at) > Date.parse(raw.generated_at)) body = null; } catch (e) { /* none yet */ }
        } else if (FEED_READ[purpose]) {   // 00.06.000 (00.07.000: + projects): validate, keep the newer copy
          target = name + ENC; const raw = JSON.parse(text); FEED_READ[purpose](raw); body = JSON.stringify(raw);
          try { const old = JSON.parse(await V.decrypt(S.vault.key, S.vault.kr, (await readName(target)).text, purpose)); if (Date.parse(stampOf(old)) > Date.parse(stampOf(raw))) body = null; } catch (e) { /* none yet */ }
        } else if (purpose === "ci-rules") {
          target = name + ENC;
          const raw = JSON.parse(text);
          if (!window.DASH || !DASH.ciAllow) throw new Error("rules module missing");
          DASH.ciAllow.parseRules(raw);
          body = JSON.stringify(raw);
        } else { target = "notebook-log.js" + ENC; parseLogJs(text); body = text; }
        if (body != null) {
          await writeVerified(target, purpose, body);
        }
        n++;
        if (purpose === "snapshot") {   // 00.09.001: a snapshot is a regenerated export: the plain file is always deleted once the encrypted copy checks out
          const gen = parseSnapshotText(name, text).generated_at; let gone = false;
          try { if (S.dir.removeEntry) { await S.dir.removeEntry(name); gone = true; } } catch (e) { /* reported below */ }
          if (!gone) { S.vault.plainDone[name] = sig; S.vault.snapUndeleted[name] = true; S.fileProblems[name] = `${name}: encrypted, but the plain file couldn't be deleted; delete it by hand`; }
          S.vault.adopted.push({ name, gen, used: body != null, gone });
          continue;
        }
        if (purpose === "revenue" || purpose === "ci-rules") {   // revenue and CI rules stay encrypted-only at rest; always drop the plaintext after the .enc checks out
          let gone = false;
          try { if (S.dir.removeEntry) { await S.dir.removeEntry(name); gone = true; } } catch (e) { /* reported below */ }
          if (!gone) { S.vault.plainDone[name] = sig; left.push(name); S.fileProblems[name] = `${name}: encrypted, but the plain file couldn't be deleted; delete it by hand`; }
          continue;
        }
        if (prefs.deletePlain && S.dir.removeEntry) await S.dir.removeEntry(name); else { S.vault.plainDone[name] = sig; left.push(name); }
      } catch (e) {
        if (e && e.refused) { S.vault.refused[name] = true; S.fileProblems[name] = `${name}: refused (its date is in the future), not encrypted and no encrypted copy; delete it by hand or with File → Encryption… → Delete refused file`; continue; }
        S.fileProblems[name] = `${name}: plaintext file not encrypted (${e.message || e})`; left.push(name); }
    }
    return { n, left };
  }
  // D2: a refused (future-dated) file has its own confirmation; it deletes only that file and leaves the delete-plaintext setting alone.
  async function deleteRefused(name) {
    if (!S.vault.refused[name]) return;
    if (!confirm(`Delete ${name} from the Data folder?\n\nIt was refused because its date is in the future.  It has NO encrypted copy, so deleting it removes it for good.\n\nOK = delete this one file. Cancel = keep it.`)) return;
    try { await S.dir.removeEntry(name); delete S.vault.refused[name]; delete S.fileProblems[name]; toast(`${name} deleted.`); }
    catch (e) { toast(`${name} couldn't be deleted (${e.message || e}).`); }
    S.seen = {}; await syncNow(true);
  }
  async function deletePlainNow() {
    const left = S.vault.plainLeft.filter(n => !S.vault.refused[n]); if (!left.length) { toast("No plaintext data files are left in the Data folder."); return; }
    if (!confirm(`Delete ${left.length} plaintext file(s) from the Data folder? Their encrypted copies were checked.\n\n${left.join("\n")}`)) return;
    const prefs = (await DB.get("prefs")) || {}; prefs.deletePlain = true; await DB.set("prefs", prefs);
    S.vault.plainDone = {}; S.seen = {}; await syncNow(true); toast("Plaintext originals deleted.");
  }
  async function encryptionDialog() {
    if (!S.vault.kr) { await turnOnEncryption(); return; }
    if (!S.vault.key) { if (await ensureUnlocked()) { await cleanupExampleHistory(); S.seen = {}; if (!S.hub) await hubBoot(); await syncNow(true); } return; }
    S.vault.hasHistBackup = (await DB.get("historyBackup0901")) !== undefined;   // L1
    const act = await dialog("vaultmenu", `<b class="vt">🔐 Encryption</b>
      <p>This Data folder is encrypted (keyring <span class="mono">${esc(S.vault.kr.keyId)}</span>, created ${esc(new Date(S.vault.kr.created).toLocaleDateString())}). It's unlocked on this computer${S.vault.remembered ? " and remembered" : " for this session only"}.</p>
      ${S.vault.plainLeft.length ? `<p class="verr">⚠ ${S.vault.plainLeft.length} plaintext file(s) are still in the Data folder: ${esc(S.vault.plainLeft.join(", "))}</p>` : ""}
      <div class="vcol">
        <button class="btn" data-v="pass">Change passphrase…</button>
        <button class="btn" data-v="rk">New recovery key…</button>
        <button class="btn" data-v="rem">${S.vault.remembered ? "Forget on this computer" : "Remember on this computer"}</button>
        ${S.vault.plainLeft.length ? `<button class="btn" data-v="del">Delete plaintext originals…</button>` : ""}
        ${Object.keys(S.vault.refused).map(n => `<button class="btn" data-v="ref:${esc(n)}">Delete refused file ${esc(n)}…</button>`).join("")}
        ${S.vault.hasHistBackup ? `<button class="btn" data-v="discardHist">Discard history backup…</button>` : ""}
        <button class="btn" data-v="lock">Lock now</button>
      </div><div class="vbtns"><button class="btn primary" data-v="">Close</button></div>`,
    (d, done) => d.querySelectorAll("[data-v]").forEach(b => b.onclick = () => done(b.dataset.v)));
    if (act === "rem") { await rememberKey(!S.vault.remembered); toast(S.vault.remembered ? "Remembered on this computer." : "Forgotten: you'll be asked for the passphrase next time."); }
    // Lock: the hub client (and the token it holds) and the name codec leave memory too; unlocking attaches them again.
    if (act === "lock") { await lockLocal(); lockSignal(); }
    if (act === "del") await deletePlainNow();
    if (act === "discardHist" && confirm("Discard the backup of your trend history kept by the 00.09.001 cleanup?\n\nYour current history is not changed.  Without the backup, the removed example weeks can't be put back.\n\nOK = discard. Cancel = keep it (it is discarded on its own after 30 days).")) { await DB.set("historyBackup0901", undefined); S.vault.hasHistBackup = false; toast("History backup discarded."); }
    if (act && act.startsWith("ref:")) await deleteRefused(act.slice(4));
    if (act === "pass") {
      const r = await dialog("vaultpass", `<b class="vt">Change passphrase</b><label class="vlab">Current passphrase<input type="password" id="vc-old"></label>${passFields("New passphrase", "New passphrase again")}
        <div id="vc-err" class="verr" role="alert"></div><div class="vbtns"><button class="btn" id="vc-cancel">Cancel</button><button class="btn primary" id="vc-ok">Change</button></div>`,
      (d, done) => { d.querySelector("#vc-cancel").onclick = () => done(null);
        d.querySelector("#vc-ok").onclick = async () => { const p = checkNew(d); if (p) { d.querySelector("#vc-err").textContent = p; return; }
          try { done(await V.changePassphrase(S.vault.kr, d.querySelector("#vc-old").value, false, d.querySelector("#vp1").value)); } catch (e) { d.querySelector("#vc-err").textContent = e.message; } }; });
      if (r) { await writeText(KEYRING, JSON.stringify(r, null, 1) + "\n"); S.vault.kr = r; toast("Passphrase changed. Your other computers ask for the new one next time they're locked."); }
    }
    if (act === "rk") {
      const pass = await dialog("vaultnewrk", `<b class="vt">New recovery key</b><p>The old recovery key stops working.</p><label class="vlab">Passphrase<input type="password" id="vr-pass"></label>
        <div id="vr-err" class="verr" role="alert"></div><div class="vbtns"><button class="btn" id="vr-cancel">Cancel</button><button class="btn primary" id="vr-ok">Make new key</button></div>`,
      (d, done) => { d.querySelector("#vr-cancel").onclick = () => done(null);
        d.querySelector("#vr-ok").onclick = async () => { try { done(await V.replaceRecovery(S.vault.kr, d.querySelector("#vr-pass").value)); } catch (e) { d.querySelector("#vr-err").textContent = e.message; } }; });
      if (pass) { await recoveryDialog(pass.recoveryKey, "Your new recovery key"); await writeText(KEYRING, JSON.stringify(pass.keyring, null, 1) + "\n"); S.vault.kr = pass.keyring; toast("New recovery key saved in the keyring. The old one no longer works."); }
    }
  }
  // ---------- GitHub data hub (00.04) ----------
  // A private repo holds only keyring.json and *.enc (js/hub.js refuses anything else). Each computer has its own fine-grained
  // token (one repo, Contents read/write). It's kept in IndexedDB only as a vault envelope (purpose "token") under the data key,
  // so it's unreadable while locked and never in plain localStorage or git. With a Data folder: the folder is the backup and
  // encrypted files are mirrored both ways each sync. Without one (iPad Safari): the hub is the store (S.dir = Hub.dir).
  const H = DASH.hub;
  S.hubState = {};
  async function hubCfg() { try { return (await DB.get("hubCfg")) || null; } catch (e) { return null; } }
  // 00.04 N3: data files go to the hub under opaque blob names (js/hub.js opaque/codec); the codec needs the unlocked data key.
  let hubCodec = null;
  async function getHubCodec() {
    if (!S.vault.key || !S.vault.kr) throw new Error("locked: unlock first");
    if (!hubCodec || hubCodec.keyId !== S.vault.kr.keyId || hubCodec.key !== S.vault.key) { const cd = await H.codec(S.vault.key, S.vault.kr); cd.key = S.vault.key; hubCodec = cd; }
    return hubCodec;
  }
  function attachHub(repo, token) {
    const c = H.opaque(H.client({ repo, token }), getHubCodec); S.hub = c; S.hubState = { repo };
    if (!S.dir || S.dir.isHub) { S.dir = S.dirStored = H.dir(c); S.granted = true; S.hubOnly = true; } else S.hubOnly = false;
    return c;
  }
  function detachHub() { const was = S.hubOnly; S.hub = null; S.hubState = {}; if (was) { S.dir = S.dirStored = null; S.granted = false; S.hubOnly = false; } }
  async function hubBoot() {
    const cfg = await hubCfg(); if (!cfg || !cfg.repo || !cfg.tokenEnv || !cfg.keyring) return;
    if (!S.dir) {                                   // no folder: GitHub is the store. Unlock with the keyring saved at setup.
      if (!S.vault.kr) { S.vault.kr = cfg.keyring; await DB.requireEncryption(); }
      if (!(await ensureUnlocked())) return;
    } else if (!S.vault.kr || !S.vault.key) return;
    if (S.vault.kr.keyId !== cfg.keyId) { S.hubState = { repo: cfg.repo, error: "GitHub sync was set up for a different keyring. Set it up again (File → GitHub sync…)." }; return; }
    let token; try { token = await V.decrypt(S.vault.key, S.vault.kr, cfg.tokenEnv, "token"); } catch (e) { S.hubState = { repo: cfg.repo, error: "The saved token can't be opened. Set up GitHub sync again." }; return; }
    attachHub(cfg.repo, token);
    if (S.hubOnly) { const kr = await loadKeyring(); if (kr && kr.keyId === cfg.keyId && JSON.stringify(kr) !== JSON.stringify(cfg.keyring)) { cfg.keyring = kr; await DB.set("hubCfg", cfg); } if (kr && !S.vault.key) await ensureUnlocked(); }
  }
  // 00.04 N1: decrypt + parse a hub file with the data key before it may replace anything in the local backup folder.
  // 00.04.001: decrypt + validate a copy (local or hub) and return its content stamp, so the mirror can pick the newer valid one.
  async function hubInspect(name, text) {
    const inner = innerName(name), purpose = purposeOf(inner); if (!purpose) return { ok: false, why: "unknown file type" };
    let plain; try { plain = await V.decrypt(S.vault.key, S.vault.kr, text, purpose); } catch (e) { return { ok: false, why: e.message || String(e) }; }
    try {
      if (purpose === "time") { const p = R2.parseTimeFile(plain, inner); if (p.bad || !p.machine) return { ok: false, why: p.bad || "not a time log" }; return { ok: true, stamp: p.updated_at }; }
      if (purpose === "log") { parseLogJs(plain); return { ok: true, stamp: null }; }
      if (purpose === "revenue") { const raw = parseRevenueJs(plain); if (!DASH.revenue) return { ok: false, why: "revenue module missing" }; DASH.revenue.parse(raw); return { ok: true, stamp: raw.generated_at || null }; }
      if (FEED_READ[purpose]) { const raw = JSON.parse(plain); FEED_READ[purpose](raw); return { ok: true, stamp: stampOf(raw) }; }
      const raw = parseSnapshotText(inner, plain); R.readSnapshot(raw); return { ok: true, stamp: raw.generated_at };   // invalid snapshot (e.g. wrong source) = not ok
    } catch (e) { return { ok: false, why: e.message || String(e) }; }
  }
  async function hubMirror() {
    if (S.hubOnly || !S.hub || !S.dir || !S.granted || !S.vault.key) return;
    try {
      // rev 3: while EXAMPLE DATA is shown, the events store and Links are neither uploaded nor downloaded
      const r = await H.mirror(S.dir, S.hub, { ownFile: R2.fileName(S.machine) + ENC, message: "sync", inspect: hubInspect, isData: n => H.dataName(n) && !(linksExample() && /^(events-store|links)\.json\.enc$/i.test(n)) });
      if (r.down.includes(LINKS_NAME + ENC)) { try { const h = await S.dir.getFileHandle(LINKS_NAME + ".prev.enc"); S.linksPrev = JSON.parse(await V.decrypt(S.vault.key, S.vault.kr, await (await h.getFile()).text(), "links")); } catch (e) { S.linksPrev = null; } }   // the copy the hub replaced: merged per link
      S.hubState.last = new Date(); S.hubState.error = r.problems.length ? r.problems.join(" ") : null; S.hubState.up = r.up.length; S.hubState.down = r.down.length;
      if (r.down.includes(KEYRING)) await loadKeyring();
    } catch (e) { S.hubState.error = e.message || String(e); }
    if (S.hubState.error) S.problems.push("GitHub: " + S.hubState.error);
  }
  async function saveHub(repo, token) {
    const tokenEnv = await V.encrypt(S.vault.key, S.vault.kr, "token", token);
    await DB.set("hubCfg", { repo, keyId: S.vault.kr.keyId, keyring: S.vault.kr, tokenEnv, saved: new Date().toISOString() });
  }
  // Checks the repo (private, reachable, same keyring), then saves and attaches. Returns "ok" | "cancelled".
  async function hubConnect(repo, token) {
    const pr = H.repoProblem(repo) || H.tokenProblem(token); if (pr) throw new Error(pr);
    const c = H.client({ repo, token }), list = await c.test(), hasKr = list.some(x => x.name === KEYRING);
    const hubKr = hasKr ? V.parseKeyring((await c.read(KEYRING)).text) : null;
    if (S.dir && !S.dir.isHub) {                    // computer with a Data folder
      if (!S.vault.kr || !S.vault.key) throw new Error("Turn on encryption (and unlock) first: File → Encryption…. Only encrypted files go to GitHub.");
      if (hubKr && hubKr.keyId !== S.vault.kr.keyId) throw new Error("That repo already holds data from a different encryption setup (another keyring). Use an empty repo, or this folder's passphrase setup everywhere.");
      await saveHub(repo, token); attachHub(repo, token);
    } else if (hubKr) {                             // iPad / no folder, hub already set up by another computer
      if (!S.vault.kr || S.vault.kr.keyId !== hubKr.keyId) { S.vault.kr = hubKr; S.vault.key = null; nbDetach(); await DB.requireEncryption(); }
      if (!(await ensureUnlocked())) return "cancelled";
      await saveHub(repo, token); attachHub(repo, token);
    } else {                                        // no folder and an empty hub: start encryption here, straight into GitHub
      attachHub(repo, token); await turnOnEncryption();
      if (!S.vault.kr || !S.vault.key) { detachHub(); return "cancelled"; }
      await saveHub(repo, token);
    }
    S.seen = {}; await syncNow(true); await writeOwn(); return "ok";
  }
  async function hubForget() { await DB.set("hubCfg", undefined); detachHub(); renderSync(); }
  async function hubDialog() {
    if (S.vault.kr && !S.vault.key && !(await ensureUnlocked())) return;
    const cfg = await hubCfg(), on = !!(cfg && S.hub);
    await dialog("hubdlg", `<b class="vt">☁ GitHub sync</b>
      ${on ? `<p>Connected to <span class="mono">${esc(cfg.repo)}</span>${S.hubOnly ? " (the store on this device)" : " (mirrored with the Data folder, which stays the backup)"}. ${S.hubState.error ? `<span class="verr">⚠ ${esc(S.hubState.error)}</span>` : S.hubState.last ? "Last sync " + hhmm(S.hubState.last) + "." : ""}</p>`
        : `<p>Sync through your own <b>private</b> GitHub repo. Only encrypted files (<code>.enc</code>) and <code>keyring.json</code> are sent; anything else is refused before it leaves this browser. Your passphrase and data key never leave this device.</p>`}
      <details class="hubsteps"${on ? "" : " open"}><summary>Make this computer's access token (2 minutes)</summary><ol>
        <li>Once only: on github.com create a <b>private</b> repo for the data (empty).</li>
        <li>github.com → your picture → <b>Settings</b> → <b>Developer settings</b> → <b>Personal access tokens</b> → <b>Fine-grained tokens</b> → <b>Generate new token</b>.</li>
        <li>Token name: this computer's name (<span class="mono">${esc(S.machine || "")}</span>). Expiration: <b>Custom</b>, one year from today.</li>
        <li>Repository access: <b>Only select repositories</b> → the data repo only.</li>
        <li>Repository permissions → <b>Contents: Read and write</b>. Leave everything else at No access (Metadata: Read-only is added automatically).</li>
        <li><b>Generate token</b>, copy it (starts <span class="mono">github_pat_</span>) and paste it below. Don't save it anywhere else.</li>
        <li>Lost a device? Delete its token on that same GitHub page. Other computers keep working.</li></ol></details>
      <label class="vlab">Repo (owner/name)<input id="hub-repo" autocomplete="off" spellcheck="false" placeholder="owner/activity-data-hub" value="${esc(cfg ? cfg.repo : "")}"></label>
      <label class="vlab">Access token for this computer${on ? " (leave empty to keep the saved one)" : ""}<input type="password" id="hub-token" autocomplete="off" spellcheck="false" placeholder="github_pat_…"></label>
      <p class="faint">The token is stored only in this browser, encrypted with your data key. It's unreadable while the app is locked.</p>
      <div id="hub-err" class="verr" role="alert"></div>
      <div class="vbtns"><button class="btn" id="hub-cancel">Close</button>${cfg ? `<button class="btn" id="hub-off">Disconnect this computer</button>` : ""}<button class="btn primary" id="hub-ok">${on ? "Save" : "Connect"}</button></div>`,
    (d, done) => {
      const err = m => { d.querySelector("#hub-err").textContent = m || ""; };
      d.querySelector("#hub-cancel").onclick = () => done(null);
      const off = d.querySelector("#hub-off"); if (off) off.onclick = async () => { if (!confirm("Stop GitHub sync on this computer and forget its token here? Also delete the token on github.com.")) return; await hubForget(); toast("GitHub sync is off on this computer. Delete its token on github.com too."); done(null); };
      d.querySelector("#hub-ok").onclick = async () => {
        const repo = d.querySelector("#hub-repo").value.trim(), tok = d.querySelector("#hub-token").value.trim();
        if (on && !tok && cfg && repo === cfg.repo) { done(null); return; }
        const ok = d.querySelector("#hub-ok"); ok.disabled = true; err("Checking the repo…");
        try { d.style.display = "none"; const r = await hubConnect(repo, tok); d.style.display = "";
          if (r === "ok") { toast("GitHub sync connected."); done(true); } else { err("Not connected."); ok.disabled = false; } }
        catch (e) { d.style.display = ""; err(e.message || String(e)); ok.disabled = false; }
      };
    });
    renderSync();
  }
  // ---------- PWA (00.03): installable from https (GitHub Pages) or localhost; file:// keeps working without it ----------
  let installEvt = null;
  function registerPWA() {
    window.addEventListener("beforeinstallprompt", e => { e.preventDefault(); installEvt = e; const b = document.querySelector('[data-act="install"]'); if (b) b.classList.remove("hidden"); });
    if ("serviceWorker" in navigator && /^https?:$/.test(location.protocol)) navigator.serviceWorker.register("sw.js").catch(e => console.warn("service worker not registered", e));
  }
  async function installApp() {
    if (installEvt) { installEvt.prompt(); try { await installEvt.userChoice; } catch (e) { /* dismissed */ } installEvt = null; return; }
    toast(/^https?:$/.test(location.protocol) ? "In Edge: the ⋯ menu → Apps → Install this site as an app." : "Install works from the web address (https), not from a file opened on disk.");
  }
  async function readText(h) { const f = await h.getFile(); return { text: await f.text(), sig: f.lastModified + ":" + f.size }; }
  // 00.09.001: plain snapshot deliveries (inbox-snapshot.js / .json, dated names) in an encrypted folder. Unlocked: encrypt the
  // newest into inbox-snapshot.json.enc (encryptPlain keeps the newer of the two by generated_at), check it, delete the plain file.
  // Only file names and generated_at are ever shown; snapshot contents are never logged.
  // F1: a snapshot stamped more than FUTURE_MS ahead of now is refused (never adopted, deleted, or allowed to win a comparison)
  const futureSnap = raw => { const t = Date.parse(raw && raw.generated_at); return !isNaN(t) && t - nowDate().getTime() > R2.FUTURE_MS; };
  const isPlainSnap = n => !/\.enc$/i.test(n) && !/\.csv$/i.test(n) && purposeOf(n) === "snapshot";
  async function plainSnapList() {
    const out = [];
    for await (const [name, h] of S.dir.entries()) {
      if (h.kind !== "file" || !isPlainSnap(name) || S.vault.snapUndeleted[name]) continue;
      try { const f = await h.getFile(); out.push([name, f.lastModified + ":" + f.size, f.lastModified]); } catch (e) { /* unreadable: the sync reports it */ }
    }
    return out;
  }
  async function adoptPlainSnapshots() {
    if (!S.dir || !S.vault.kr || !S.vault.key) return 0;
    let list; try { list = await plainSnapList(); } catch (e) { return 0; }
    if (!list.length) return 0;
    const r = await encryptPlain(list.map(x => [x[0], x[1]])); snapNotice(); return r.n;
  }
  function snapNotice() {
    const a = S.vault.adopted.splice(0); if (!a.length) return;
    const used = a.filter(x => x.used).map(x => x.gen).filter(Boolean).sort().pop();
    const when = g => { const d = new Date(g); return isNaN(d) ? "" : `${R.dayLabel(R.isoDay(g))}, ${R.hm(g)} ${R.tzLabel(g)}`; };
    const gone = a.every(x => x.gone);
    const msg = (used ? `New snapshot from ${when(used)} encrypted and loaded.` : `Plain snapshot was not newer than the encrypted copy, so it wasn't used.`)
      + (gone ? ` The plain file${a.length > 1 ? "s were" : " was"} deleted.` : ` ⚠ A plain file couldn't be deleted; delete it by hand.`);
    S.snapNoticeText = msg; toast(msg);
  }
  // Locked: names, sizes and dates only (no contents). A plain snapshot newer than the encrypted copy means one is waiting.
  async function scanWaiting() {
    S.vault.snapWaiting = null; if (!S.dir) return;
    try {
      let enc = 0; const plain = [];
      for await (const [name, h] of S.dir.entries()) {
        if (h.kind !== "file") continue;
        if (name === "inbox-snapshot.json" + ENC) { try { enc = (await h.getFile()).lastModified; } catch (e) { /* none */ } }
        else if (isPlainSnap(name) && !S.vault.snapUndeleted[name]) { try { plain.push([name, (await h.getFile()).lastModified]); } catch (e) { /* skip */ } }
      }
      const newer = plain.filter(x => x[1] > enc); if (newer.length) S.vault.snapWaiting = { names: newer.map(x => x[0]) };
    } catch (e) { /* folder unreadable: the chip says so */ }
  }
  async function readDirSnapshot() {
    if (S.vault.kr) {
      if (!S.vault.key) return null; const n = "inbox-snapshot.json" + ENC;
      try { const r = await readName(n); S.seen[n] = r.sig; const o = JSON.parse(await V.decrypt(S.vault.key, S.vault.kr, r.text, "snapshot"));
        if (futureSnap(o)) { S.fileProblems[n] = `${n}: generated_at is in the future; not used`; return null; } return o; }
      catch (e) { if (e && e.name !== "NotFoundError") S.problems.push(`${n}: ${e.message || e}`); return null; }
    }
    for (const n of SNAP_NAMES) {
      try { const h = await S.dir.getFileHandle(n); const r = await readText(h); S.seen[n] = r.sig; return parseSnapshotText(n, r.text); }
      catch (e) { if (e && e.name !== "NotFoundError") S.problems.push(`${n}: ${e.message || e}`); }
    }
    return null;
  }
  function parseLogJs(text) { const m = text.match(/window\.DASH_NOTEBOOK_LOG\s*=\s*([\s\S]*?);?\s*$/); const o = JSON.parse(m ? m[1] : text); if (!o || !Array.isArray(o.lines)) throw new Error("not in the expected format"); return o; }
  async function readDirLog() {
    if (S.vault.kr) {
      if (!S.vault.key) return null; const n = "notebook-log.js" + ENC;
      try { const r = await readName(n); S.seen[n] = r.sig; return parseLogJs(await V.decrypt(S.vault.key, S.vault.kr, r.text, "log")); }
      catch (e) { if (e && e.name !== "NotFoundError") S.problems.push(`${n}: ${e.message || e}`); return null; }
    }
    try { const h = await S.dir.getFileHandle("notebook-log.js"); const r = await readText(h); S.seen["notebook-log.js"] = r.sig; return parseLogJs(r.text); }
    catch (e) { if (e && e.name !== "NotFoundError") S.problems.push(`notebook-log.js: ${e.message || e}`); return null; }
  }
  let syncing = null;
  function syncNow(manual) { if (!syncing) syncing = doSync(manual).finally(() => { syncing = null; }); return syncing; }
  async function doSync(manual, again) {
    S.problems = S.problems.filter(p => p.startsWith("picked"));
    if (!S.dir) { await scriptPoll(); S.lastSync = new Date(); renderSync(); return; }
    if (!window.DASH_TEST_FS && !(await permOK(S.dir))) { S.granted = false; render(); return; }
    S.granted = true; S.permStalled = false; let changed = false; const names = new Set(); let snapOk = false, snapRaw = null, logObj = null, feeds = {}, plain = [], kept = [], keyringSeen = false, hubPacks = [];
    if (S.vault.kr && !S.vault.key) { await scanWaiting(); clearRevenue(); clearHealth(); S.lastSync = new Date(); render(); return; }   // encrypted and locked: touch nothing (00.09.001: names and dates only); clear the in-memory revenue feed
    S.vault.snapWaiting = null;
    // 00.05.002: GitHub sync is attached on any sync once the folder is unlocked, not only at start-up (a folder unlocked later,
    // e.g. after "Not now", a folder reconnect or a recovery-key reset, otherwise never synced with the hub). A saved set-up
    // that can't attach (different keyring, unreadable token) is reported in the chip as "⚠ GitHub not connected".
    let hubNew = false;
    if (!S.hub && S.vault.kr && S.vault.key) { await hubBoot(); hubNew = !!S.hub; if (hubNew) S.seen = {}; }
    if (!S.hub && S.hubState && S.hubState.error) S.problems.push("GitHub: " + S.hubState.error);
    if (S.hub && (!again || hubNew)) await hubMirror();
    try {
      for await (const [name, h] of S.dir.entries()) {
        if (h.kind !== "file") continue; names.add(name);
        if (name === KEYRING) { keyringSeen = true; continue; }
        if (/\.enc\.tmp$/i.test(name)) { S.fileProblems[name] = `${name}: leftover temporary file from an interrupted save; not used, safe to delete`; continue; }   // 00.09.001
        if (HUB_PACK_RE.test(name)) { try { const f = await h.getFile(); hubPacks.push({ name, sig: f.lastModified + ":" + f.size, m: f.lastModified }); } catch (e) { S.fileProblems[name] = `${name}: unreadable (${e.message || e})`; } continue; }   // 00.18.004: never an inbox-snapshot candidate
        const isEnc = /\.enc$/i.test(name), inner = innerName(name), purpose = purposeOf(inner);
        if (!purpose || (purpose === "snapshot" && /\.csv$/i.test(inner))) continue;
        names.add(inner);
        if (purpose === "links" && !isEnc) { S.fileProblems[name] = `${name}: plaintext; Links are only read encrypted (links.json.enc).  Delete this file.`; continue; }   // rev 3: never read, never adopted
        if (S.vault.kr && !isEnc) {                                        // plaintext in an encrypted folder: encrypted below (once per version)
          try { const f = await h.getFile(), sig = f.lastModified + ":" + f.size; if (S.vault.plainDone[name] === sig) kept.push(name); else plain.push([name, sig]); } catch (e) { kept.push(name); }
          continue; }
        if (!S.vault.kr && isEnc) { S.fileProblems[name] = `${name}: encrypted, but this folder has no ${KEYRING}`; continue; }
        let r; try { const f = await h.getFile(); const sig = f.lastModified + ":" + f.size; if (S.seen[name] === sig && !(purpose === "time" && !S.fileEvents[inner])) continue; r = { text: await f.text(), sig }; }
        catch (e) { S.fileProblems[name] = `${name}: unreadable (${e.message || e})`; continue; }
        S.seen[name] = r.sig; delete S.fileProblems[name];
        if (FEED_READ[purpose] && !isEnc) { S.fileProblems[name] = `${name}: plaintext; the calendar, trips and projects feeds are only read encrypted (File → Encryption…)`; continue; }
        if (purpose === "revenue" && !isEnc) { S.fileProblems[name] = `${name}: plaintext; the revenue feed is only read encrypted (File → Encryption…)`; continue; }
        try {
          if (isEnc) r.text = await V.decrypt(S.vault.key, S.vault.kr, r.text, purpose);
          if (purpose === "time") { const p = R2.parseTimeFile(r.text, inner); if (p.bad) S.fileProblems[name] = p.bad; S.fileEvents[inner] = p.events; (S.fileReports = S.fileReports || {})[inner] = p.reports || []; (S.fileUpdated = S.fileUpdated || {})[inner] = p.updated_at; S.fileClamps[inner] = p.clamps || []; S.fileRevokes[inner] = p.revokes || [];
            if (p.adopted) (S.fileAdopted = S.fileAdopted || {})[inner] = p.adopted; else if (S.fileAdopted) delete S.fileAdopted[inner];   // QA R3-M1
            if (R2.fileMachine(inner) === S.machine) adoptOwnClamps(p.clamps, p.revokes); changed = true; }
          else if (purpose === "log") logObj = parseLogJs(r.text);
          else if (purpose === "revenue") { /* autoloadRevenue reads revenue-potential.js.enc after this pass */ }
          else if (FEED_READ[purpose]) { const raw = JSON.parse(r.text); FEED_READ[purpose](raw); feeds[purpose] = raw; }
          else if (purpose !== "snapshot") { /* 00.18.003: ci-pack, ci-rules, review-store and hub-pairing are read on demand by the Industry info tab; they are never inbox-snapshot candidates */ }
          else {   // 00.04.001: several snapshot files (e.g. a renamed backup): use the newest one that passes validation
            const cand = parseSnapshotText(inner, r.text); let okc = true; try { R.readSnapshot(cand); } catch (e) { okc = false; }
            if (futureSnap(cand)) { S.fileProblems[name] = `${name}: generated_at is in the future; not used`; continue; }   // F1
            const better = !snapRaw || (okc && (!snapOk || Date.parse(cand.generated_at) > Date.parse(snapRaw.generated_at)));
            if (better) { snapRaw = cand; snapOk = okc; }
          }
        } catch (e) { S.fileProblems[name] = `${name}: unreadable (${e.message || e})`; if (purpose === "time") { delete S.fileEvents[inner]; changed = true; } }
      }
    } catch (e) { if (S.hubOnly) { S.hubState.error = e.message || String(e); S.problems.push("GitHub: " + S.hubState.error); renderSync(); return; } S.problems.push("Data folder: " + (e.message || e)); }
    if (S.hubOnly) { delete S.hubState.error; S.hubState.last = new Date(); if (S.hub.problems) S.problems.push(...S.hub.problems().map(x => "GitHub: " + x)); }
    if (keyringSeen && !S.vault.kr && !again) {   // another computer turned on encryption: unlock, then read the encrypted files
      if (await loadKeyring()) { await ensureUnlocked(); S.seen = {}; return doSync(manual, true); }
    }
    if (S.vault.kr) {
      if (!again) Object.keys(S.vault.refused).forEach(n => { if (!names.has(n)) delete S.vault.refused[n]; });
      const r = plain.length && !again ? await encryptPlain(plain) : { n: 0, left: plain.map(x => x[0]).filter(n => !S.vault.refused[n]) };
      S.vault.plainLeft = kept.concat(r.left);
      snapNotice();
      if (r.n) { S.seen = {}; return doSync(manual, true); }
    }
    const ciMsg = hubPacks.length ? await autoImportHubPacks(hubPacks) : "";   // 00.18.004: after the plaintext pass, so a ci-rules.json seeded with the pack is already encrypted
    if (S.vault.plainLeft.length) S.problems.push(`${S.vault.plainLeft.length} plaintext file(s) still in the Data folder (File → Encryption… → Delete plaintext originals)`);
    Object.keys(S.fileEvents).forEach(n => { if (!n.startsWith("picked:") && !names.has(n)) { delete S.fileEvents[n]; changed = true; } });
    Object.keys(S.fileAdopted || {}).forEach(n => { if (!names.has(n)) delete S.fileAdopted[n]; });
    Object.keys(S.fileUpdated || {}).forEach(n => { if (!n.startsWith("picked:") && !names.has(n)) { delete S.fileUpdated[n]; changed = true; } });   // a removed file's time no longer counts (R2-M1)
    Object.keys(S.fileProblems).forEach(n => { if (!names.has(n)) delete S.fileProblems[n]; });
    S.problems.push(...Object.values(S.fileProblems));
    S.problems.push(...Object.values(S.saveProblems));   // D1
    // absorb this machine's own events found in any file (e.g. a OneDrive conflict copy of my own file)
    const mine = new Set(S.own.map(e => e.eid)), extra = [].concat(...Object.values(S.fileEvents)).filter(e => e.machine === S.machine && !mine.has(e.eid));
    if (extra.length) { S.own = R2.dedupe(S.own.concat(extra)); track(DB.set("ownEvents", S.own)); }
    const ownFile = S.fileEvents[R2.fileName(S.machine)] || [], inFile = new Set(ownFile.map(e => e.eid));
    if (S.own.some(e => !inFile.has(e.eid))) { await writeOwn(); }
    if (S.fileReports) Object.keys(S.fileReports).forEach(n => { if (!names.has(n)) delete S.fileReports[n]; });
    Object.keys(S.fileClamps).forEach(n => { if (!n.startsWith("picked:") && !names.has(n)) delete S.fileClamps[n]; });
    Object.keys(S.fileRevokes).forEach(n => { if (!n.startsWith("picked:") && !names.has(n)) delete S.fileRevokes[n]; });
    if (changed || extra.length || (S.held && S.held.length)) recompute();
    if (snapRaw && S.snap && (S.snap.example || snapRaw.generated_at !== S.snap.raw_generated_at)) await useSnapshot(snapRaw, "Inbox Exporter snapshot");
    if (logObj) importLog("notebook-log.js", logObj.lines.join("\n"), true);
    useFeeds(feeds);
    await autoloadRevenue();
    S.lastSync = new Date(); render(); renderSync();
    if (ciMsg) toast(ciMsg + (manual === true && S.problems.length ? "  Synced with ⚠ " + S.problems.length + " problem(s)." : ""));
    else if (manual === true && S.problems.length) toast("Synced with ⚠ " + S.problems.length + " problem(s). Hover the sync chip for details.");
  }
  // Without a connected folder: re-read the script files (snapshot, notebook log) so a fresh Inbox Exporter snapshot still shows up.
  async function scriptPoll() {
    if (!S.snap || S.snap.from !== "Inbox Exporter snapshot") return;
    const before = window.DASH_SNAPSHOT; window.DASH_SNAPSHOT = undefined;
    if (await loadScript(CFG.snapshotPath || "Data/inbox-snapshot.js") && window.DASH_SNAPSHOT && window.DASH_SNAPSHOT.generated_at !== S.snap.raw_generated_at) await useSnapshot(window.DASH_SNAPSHOT, "Inbox Exporter snapshot");
    else if (!window.DASH_SNAPSHOT) window.DASH_SNAPSHOT = before;
    window.DASH_NOTEBOOK_LOG = undefined;
    if (await loadScript(CFG.notebookLogPath || "Data/notebook-log.js") && window.DASH_NOTEBOOK_LOG && Array.isArray(window.DASH_NOTEBOOK_LOG.lines)) importLog("notebook-log.js", window.DASH_NOTEBOOK_LOG.lines.join("\n"), true);
    await autoloadRevenue();
  }
  // 00.05.001: follow the computer's time zone (travel). If the zone or the local day changed: re-read the snapshot's
  // day fields, recompute Due Today / Overdue / snooze returns / as-of and meetings, no reload. Returns true on a change.
  function checkTz() {
    const old = R.getTimeZone(), z = R.setTimeZone(R.detectTimeZone()), day = R.ymd(nowDate()), zoneChanged = z !== old;
    if (!zoneChanged && day === S.today) { renderTz(); return false; }
    S.today = day;
    if (zoneChanged && S.snap && S.snapRaw) { try { const n = R.readSnapshot(S.snapRaw); n.from = S.snap.from; n.raw_generated_at = S.snap.raw_generated_at; S.snap = n; } catch (e) { /* keep the current one */ } }
    render(); renderTz();
    if (zoneChanged) toast(`Time zone is now ${R.tzLabel()} (${z}). Today, Due Today, Overdue, snooze times and meetings follow it.`);
    return true;
  }
  function renderTz() {
    const c = $("#tz"); if (!c) return;
    const z = R.getTimeZone(), l = R.tzLabel();
    c.textContent = l === z ? z : `${l} · ${z}`; c.setAttribute("aria-label", `Time zone ${l === z ? z : `${z} (${l})`}, from this computer's clock`);
    c.title = `Time zone: ${z}, from this computer's clock (no setting). Today, Due Today, Overdue, the 08:00 snooze return, meeting times and the as-of stamp use it. Checked every ${POLL_MS / 1000} s and when the window comes back.`;
    const a = $("#about-tz"); if (a) a.textContent = `${z} (${l}), from this computer's clock`;
  }
  let tzTimer = null;
  function watchTz() {
    if (tzTimer) return;
    tzTimer = setInterval(checkTz, POLL_MS);
    window.addEventListener("focus", checkTz);
    document.addEventListener("visibilitychange", () => { if (!document.hidden) checkTz(); });
    renderTz();
  }
  function startPolling() {
    setInterval(() => syncNow(), POLL_MS);
    document.addEventListener("visibilitychange", () => { if (!document.hidden) syncNow(); });
    if (S.dir) syncNow(); else renderSync();
  }
  function hhmm(d) { return d ? R.hm(d) : "—"; }
  function renderSync() {
    const c = $("#sync"); if (!c) return;
    const ms = [...new Set(S.machines.concat(S.machine ? [S.machine] : []))].sort().join(", ");
    let txt, warn = false, act = "syncNow", tip;
    if (!S.dir && !window.showDirectoryPicker && !window.DASH_TEST_FS) { warn = true; act = "hub"; txt = "⚠ Set up GitHub sync"; tip = "This browser can't connect a folder (e.g. iPad Safari). Click to sync through your private GitHub data repo instead. Other option: File → Save my time file… / Open time files…."; }
    else if (!S.dirStored) { warn = true; act = "connect"; txt = "⚠ Connect Data folder"; tip = "Click and pick the Dashboard/Data folder so time syncs between your machines."; }
    else if (S.vault && S.vault.kr && !S.vault.key && S.granted) { warn = true; act = "encryption"; txt = S.vault.snapWaiting ? "🔒 New snapshot waiting · Unlock to import" : "🔒 Data locked"; tip = S.vault.snapWaiting ? `A newer snapshot is in the Data folder (${S.vault.snapWaiting.names.join(", ")}). Click to unlock; it is then encrypted, loaded, and the plain file deleted.` : "The Data folder is encrypted. Click to unlock with your passphrase."; }
    else if (!S.granted) { warn = true; act = "connect"; txt = "⚠ Reconnect Data folder"; tip = S.permStalled ? "The browser didn't answer its folder permission check. Click and pick the Dashboard/Data folder again. New snapshots are checked once it's reconnected." : "The browser needs your OK again to use the Data folder. Click, then Allow. New snapshots are checked once it's reconnected."; }
    else if (S.aboutMe && S.aboutMe.length) { warn = true; const mx = Math.max(...S.aboutMe.map(r => r.ahead_min)), by = [...new Set(S.aboutMe.map(r => r.by))].join(", ");
      txt = "⚠ This computer's clock is ahead"; tip = `${by} sees time stamps from this computer up to ${mx} min in the future. Set this computer's clock to automatic, then Help → FAQ → "Repair clock stamps".`; }
    else if (S.held && S.held.length) { warn = true; const who = [...new Set(S.held.map(e => e.machine))].join(", ");
      txt = `⚠ Clock ahead · ${who} · ${S.held.length} held`; tip = `${S.held.length} change(s) from ${who} are stamped more than ${CFG.holdHours || 24} h in the future (latest ${S.held.map(e => e.ts).sort().pop()}). They are held — not applied — until real time reaches them. Fix: on ${who}, set the clock to automatic and use File → Repair clock stamps…. See Help → FAQ.`; }
    else if (S.future.length) { warn = true; const mx = S.future.reduce((a, e) => Math.max(a, Date.parse(e.ts)), 0), mins = Math.round((mx - Date.now()) / 60000), who = [...new Set(S.future.map(e => e.machine))].join(", ");
      txt = `⚠ Clock ahead · ${who}`; tip = `${S.future.length} time stamp(s) from ${who} are up to ${mins} min in the future. Check that clock is set automatically. Edits here still count after them (the dashboard's clock moves past the newest stamp it has seen).` + (S.problems.length ? "\n\n" + S.problems.join("\n") : ""); }
    else { warn = S.problems.length > 0; const hubDown = !S.hub && !!(S.hubState && S.hubState.error);   // GitHub sync set up but not running
      if (hubDown) { warn = true; act = "hub"; }
      txt = `${hubDown ? "⚠ GitHub not connected" : `${warn ? "⚠" : S.vault && S.vault.kr ? "🔐" : "⟳"} Synced ${hhmm(S.lastSync)}`} · ${ms}${warn ? ` · ${S.problems.length} problem${S.problems.length > 1 ? "s" : ""}` : ""}`; tip = (warn ? S.problems.join("\n") + "\n\n" : "") + `Machines seen: ${ms}. Checks ${S.hubOnly ? "GitHub" : S.hub ? "the Data folder and GitHub" : "the Data folder"} every ${POLL_MS / 1000} s. Click to sync now.`;
      if (S.hub) txt += S.hubState.error ? " · ☁ ⚠" : " · ☁"; }
    if (S.saveProblems && S.saveProblems.write) { txt += " · ⟳ retrying save"; tip = S.saveProblems.write + "\n\n" + tip; }
    else if (S.unsyncedStores && S.unsyncedStores.size) { txt += " · ⚠ save pending"; tip = [...S.unsyncedStores].map(x => S.saveProblems["u:" + x]).filter(Boolean).join("\n") + "\n\n" + tip; }   // 00.11.002 (QA M2)   // 00.11.001: status only; retries run on their own
    c.textContent = txt; c.title = tip; c.dataset.act = act; c.classList.toggle("stale", warn);
  }
  function pickFiles(accept, cb) { const i = document.createElement("input"); i.type = "file"; i.accept = accept; i.multiple = true; i.onchange = async () => { const out = []; for (const f of i.files) out.push([f.name, await f.text()]); cb(out); }; i.click(); }

  // ---------- render ----------
  function render() {
    renderHeader(); renderTimer(); renderOutboxChip();
    document.querySelectorAll(".view").forEach(v => v.classList.toggle("hidden", v.id !== "view-" + S.view));
    document.querySelectorAll(".tab").forEach(t => t.setAttribute("aria-selected", String(t.dataset.view === S.view)));
    if (!S.snap) return;
    if (S.view === "focus") renderFocus();
    if (S.view === "dashboard") renderDashboard();
    if (S.view === "workload") renderWorkload();
    if (S.view === "projects") renderProjects();
    if (S.view === "kanban") renderKanban();
    document.body.classList.toggle("view-insights", S.view === "insights"); if (S.view !== "insights") S._insShown = false;
    if (S.view === "insights") renderInsights();
    if (S.view === "ci") renderCiView();
    if (S.view === "accounts") renderAccounts();
    if (S.view === "contacts") renderCiContacts();
    if (S.view === "calendar") renderEvCalendar();
    if (S.view === "agenda") renderAgenda();
    if (S.view === "manager") renderManagerExtras();
    if (S.view === "events") { renderEvents(); afterEventsRender(); }
    // Both sheets are always rendered so Ctrl+P from any tab prints a real sheet (F11).
    $("#sheet-print").innerHTML = sheet(false); $("#sheet-manager").innerHTML = sheet(true);
  }
  function asOfText() {
    if (!S.snap) return "No data";
    const d = new Date(S.snap.generatedAt);
    const day = R.dayLabel(R.isoDay(S.snap.generatedAt)).replace(" ", " ");
    return `As of ${day}, ${R.hm(S.snap.generatedAt)} ${R.tzLabel(S.snap.generatedAt)} · ${S.snap.from === "opened file" ? "opened snapshot" : "Inbox Exporter snapshot"}`;
  }
  function isStale() { return S.snap && (NOW - new Date(S.snap.generatedAt)) / 3.6e6 > (CFG.staleHours || 24); }
  // 00.09.001: what the as-of stamp says instead of "Stale" when the reason is known
  function staleState() {
    if (!isStale()) return null;
    if (S.vault && S.vault.kr && !S.vault.key && S.vault.snapWaiting) return { txt: "🔒 New snapshot waiting · Unlock to import · ", tip: "A newer snapshot is in the Data folder. Unlock to encrypt and load it." };
    if (S.dirStored && !S.granted) return { txt: "⚠ Reconnect the Data folder to check for new snapshots · ", tip: "The browser needs your OK again to read the Data folder. Click the sync chip, then Allow." };
    if (S.hubOnly) return { txt: "⚠ Stale · ", tip: "This snapshot is more than 24 hours old. Open the dashboard on a computer with the Data folder to bring in the latest snapshot." };
    return { txt: "⚠ Stale · ", tip: "This snapshot is more than 24 hours old. Ask Inbox Exporter for a fresh one." };
  }
  function renderHeader() {
    const a = $("#asof"), ss = staleState(); a.textContent = (ss ? ss.txt : "") + asOfText(); a.classList.toggle("stale", !!ss);
    a.title = ss ? ss.tip : "Time the snapshot was made (Central Time).";
    $("#exbadge").classList.toggle("hidden", !(S.snap && S.snap.example));
    renderSync();
  }

  function series() { return R.weeklySeries(S.history); }
  function tile(key, n, big) {
    const ser = series(), w = R.wow(ser, key), tone = R.wowTone(key, w.delta);
    const vals = ser.map(p => p.totals[key] || 0);
    const sp = vals.length > 1 ? `<svg class="spark" width="${big ? 110 : 90}" height="14" aria-hidden="true"><polyline fill="none" stroke="${tone === "bad" ? "#f85149" : "#3a9ad6"}" stroke-width="1.4" points="${R.sparkPoints(vals, big ? 110 : 90, 14)}"/></svg>` : "";
    return `<button class="tile${S.filter === key ? " sel" : ""}" data-filter="${key}" aria-pressed="${S.filter === key}">
      <div class="cap">${LABEL[key]}</div><span class="info" aria-hidden="true">ⓘ</span>
      <div class="n">${n}</div>
      <div class="d ${tone}">${esc(w.text)}${w.fallback ? " *" : ""}</div>${sp}
      <span class="tip" role="tooltip">${esc(TIPS[key])}${w.fallback ? "<br><i>* compared with the nearest older snapshot week</i>" : ""}</span></button>`;
  }
  function renderDashboard() {
    const items = S.snap.items, c = ctx(), t = R.totals(items, c);
    $("#tiles-status").innerHTML = ["overdue", "dueToday", "thisWeek", "iOwe", "owedToMe", "goingCold"].map(k => tile(k, t[k], true)).join("");
    const rs = $("#revenue-strip");
    if (rs) rs.innerHTML = (DASH.revenue && DASH.revenue.stripHtml) ? DASH.revenue.stripHtml({ notesUrl: CFG.revenueNotesUrl }) : "";
    $("#tiles-lists").innerHTML = ["followUps", "waitingOn", "accountTouches", "travel"].map(k => tile(k, t[k], false)).join("");
    const ser = series(); $("#trend-since").textContent = ser.length ? `Trend since ${R.dayLabel(ser[0].week)} · ${ser.length} week${ser.length > 1 ? "s" : ""}` : "";
    $("#trends").classList.toggle("hidden", !S.trends);
    $("#trends-toggle").textContent = S.trends ? "Hide trends ▴" : "Show trends ▾";
    if (S.trends) $("#trend-grid").innerHTML = R.TOTAL_KEYS.map(k => { const v = ser.map(p => p.totals[k] || 0);
      return `<div class="trow"><span>${LABEL[k]}</span><svg width="150" height="18"><polyline fill="none" stroke="#3a9ad6" stroke-width="1.4" points="${R.sparkPoints(v, 150, 18)}"/></svg><span class="mono">${v.join(" ") ? v[v.length - 1] : ""}</span></div>`; }).join("");
    renderCalendar();
    { const tr = $("#timereport"); if (tr) tr.innerHTML = timeReportHtml(); }   // 00.11.000
    renderList(items.filter(R.isOpen), c);
    const cold = R.coldList(items, c);
    $("#coldlist").innerHTML = `<div class="rowhead"><span class="cap">Going Cold · ${cold.length} item${cold.length === 1 ? "" : "s"} with no activity in 14+ days</span><span class="faint" style="font-size:11px">activity = To Do edit, time logged on that item, or a meeting with the account</span></div>` +
      (cold.length ? `<table class="tbl"><thead><tr><th>Item</th><th>List</th><th>Account</th><th>Last activity</th><th>Days</th></tr></thead><tbody>${cold.map(x => `<tr><td><span class="line" data-toggle="${esc(x.it.id)}">${esc(R.formatLine(x.it))}</span></td><td>${esc(x.it.list)}</td><td>${acctTag(x.it.account)}</td><td class="mono">${x.last ? R.dayLabel(x.last) : "none"}</td><td class="mono" style="color:var(--inctx);font-weight:700">${x.days === null ? "—" : x.days}</td></tr>`).join("")}</tbody></table>` : `<div class="faint">Nothing going cold.</div>`);
  }
  function renderCalendar() {
    const evs = R.withConflicts(S.snap.calendar), x0 = 7, x1 = 18, pct = h => ((Math.min(Math.max(h, x0), x1) - x0) / (x1 - x0) * 100);
    let ax = ""; for (let h = x0; h <= x1; h++) ax += `<span style="left:calc(150px + (100% - 150px) * ${(h - x0) / (x1 - x0)});transform:translateX(-50%)">${h > 12 ? h - 12 : h} ${h >= 12 ? "PM" : "AM"}</span>`;
    let ticks = ""; for (let h = x0; h <= x1; h++) ticks += `<div class="tick" style="left:${pct(h)}%"></div>`;
    const lanes = [[S.today, "Today"], [R.addDays(S.today, 1), "Tomorrow"]].map(([day, name]) => {
      const list = evs.filter(e => e.day === day).sort((a, b) => a.start < b.start ? -1 : 1);
      let body = "";
      if (!list.length) body = `<div class="track empty">Nothing scheduled.</div>`;
      else {
        let lastEnd = [];
        body = `<div class="track">${ticks}` + list.map((e, i) => {
          const s = R.hourCT(e.start), en = R.hourCT(e.end); const lane = e.conflict ? (lastEnd.some(x => x > s) ? 1 : 0) : 0; lastEnd.push(en);
          const ent = S.entries.find(x => x.eventId === e.id), past = e.day <= S.today, cy = lane ? 74 : 52;
          let tchip = "";
          if (past && ent) tchip = `<button class="chip evtime conf" data-ent="${esc(ent.id)}" style="left:${pct(s)}%;top:${cy}px" title="Counted: ${fmtMin(ent.minutes)}. Click to adjust.">✓ ${e.conflict ? "Attended · " : ""}${fmtMin(ent.minutes)} · Adjust</button>`;
          else if (past && e.conflict) tchip = `<button class="chip evtime att" data-attend="${esc(e.id)}" style="left:${pct(s)}%;top:${cy}px" title="Overlapping meetings fill no time until you mark the one you attended.">Attended?</button>`;
          else if (past) tchip = `<button class="chip evtime pend" data-attend="${esc(e.id)}" style="left:${pct(s)}%;top:${cy}px" title="You removed this meeting's time. Click to count it again.">Removed · Count again</button>`;
          return `<div class="ev${e.conflict ? " cf" : ""}" style="left:${pct(s)}%;width:calc(${pct(en) - pct(s)}% - 2px);top:${lane ? 27 : 2}px" title="${esc(R.hm(e.start) + "–" + R.hm(e.end) + " " + e.title + (e.location ? " · " + e.location : ""))}"><span class="mono">${esc(R.hm(e.start).replace(/ [AP]M/, ""))}</span> ${esc(e.title)}${e.conflict ? " ⚠" : ""}</div>${tchip}`;
        }).join("") + (list.some(e => e.conflict) ? "" : "") + `</div>`;
      }
      const cf = list.filter(e => e.conflict).length;
      return `<div class="lane"><div class="lbl">${name} · ${R.dayLabel(day)}${cf ? ` <span class="chip p-Today" title="Two or more events overlap">⚠ Conflict</span>` : ""}</div>${body}</div>`;
    }).join("");
    $("#cal").innerHTML = `<div class="rowhead"><span class="cap">Calendar · Today &amp; Tomorrow · ${esc(R.tzLabel())}</span><span class="faint" style="font-size:11px">from the snapshot · overlaps marked ⚠ Conflict · ✓ = counted (Adjust to change) · overlaps fill nothing until you mark one Attended</span></div><div class="axis">${ax}</div>${lanes}`;
  }
  function fmtMin(m) { return m >= 60 ? `${Math.floor(m / 60)}h${m % 60 ? " " + (m % 60) + "m" : ""}` : m + "m"; }
  function pill(w) { return `<span class="chip p-${w.replace(" ", "-")}">${w}</span>`; }
  function revChip(name, slug) {
    const RV = DASH.revenue;
    if (!RV || !RV.current()) return "";
    const tier = slug ? (RV.tierForPlanSlug(slug) || RV.tierForAccount(name)) : RV.tierForAccount(name);
    return tier ? " " + RV.tierChipHtml(tier) : "";
  }
  function acctTag(name) { if (!name) return ""; const a = S.snap.accounts.find(x => x.name === name); return `<span class="chip">${esc(name)}${a && a.tier === "T1" ? '<span class="t1" title="Top tier (T1)">T1</span>' : ""}${revChip(name)}</span>${starBtn(name)}`; }
  // 00.05 key-account star (owner's pick of key accounts), synced as a flag event. Toggle with click, Space or Enter.
  const isStarred = name => !!(S.flags["star:" + name] && S.flags["star:" + name].on);
  function starBtn(name) { if (!name) return ""; const on = isStarred(name);
    return `<button class="star${on ? " on" : ""}" data-star="${esc(name)}" aria-pressed="${on}" aria-label="${on ? "Unstar" : "Star"} ${esc(name)} as a key account" title="${on ? "Key account (click to unstar)" : "Star as a key account"}">${on ? "★" : "☆"}</button>`; }
  function setFlag(id, data) { S.flags = Object.assign({}, S.flags, { [id]: data }); return commit(); }
  function renderList(items, c) {
    const shown = S.filter ? items.filter(it => R.inTotal(it, S.filter, c)) : items;
    $("#filterbar").innerHTML = S.filter ? `<span class="chip fchip">Showing: ${LABEL[S.filter]} (${shown.length}) · <button id="clearf">Clear</button></span>` : `<span class="faint" style="font-size:11.5px">Click a total to filter the list. Click it again to clear.</span>`;
    let html = "";
    R.GROUPS.forEach(g => {
      const rows = shown.filter(it => R.group(it, S.today) === g).sort(R.sortItems); if (!rows.length) return;
      const col = S.collapsed[g];
      html += `<button class="grp${g === "Overdue" ? " over" : ""}" data-grp="${g}" aria-expanded="${!col}">${col ? "▸" : "▾"} ${g} <span class="faint">(${rows.length})</span></button>`;
      if (col) return;
      rows.forEach(it => {
        const w = R.statusWord(it, S.today), la = R.lastActivity(it, c), cold = R.isCold(it, c);
        const logged = S.entries.filter(e => e.taskId === it.id && e.confirmed).reduce((a, e) => a + e.minutes, 0);
        html += `<div class="row" data-id="${esc(it.id)}"><span class="line" data-toggle="${esc(it.id)}" title="${esc(R.lineHead(it) + ": " + it.title)}">${esc(R.formatLine(it))}${cold ? ' <span class="chip p-Today" title="No activity in 14+ days">❄ Going cold</span>' : ""}${it.estMinutes && it.estMinutes <= 15 ? ' <span class="chip" title="Quick win: 15 minutes or less">⚡</span>' : ""}${it.withhold ? ' <span class="chip withheld" title="Tagged Withhold in To Do: never shown on Manager\'s sheet">⊘ Withheld</span>' : ""}</span>
          <span><span class="chip lst">${esc(it.list)}</span></span><span>${acctTag(it.account)}</span>
          <span>${[15, 30, 60].map(m => `<button class="tc" data-add="${m}" data-id="${esc(it.id)}" aria-label="Log ${m} minutes">+${m}</button>`).join("")}<button class="tc" data-custom="${esc(it.id)}" aria-label="Log custom time">⋯</button>${logged ? ` <span class="faint mono" style="font-size:10.5px">${fmtMin(logged)}</span>` : ""}</span>
          <span>${pill(w)}</span></div>`;
        if (S.open[it.id]) html += `<div class="detail">${esc(it.list)} · ${it.due ? "next date " + R.dayLabel(it.due) : "no date"} · last activity ${la ? R.dayLabel(la) + " (" + R.diffDays(S.today, la) + " days ago)" : "none"}${it.withhold ? " · <b>Withheld</b> from Manager's sheet (To Do tag)" : ""}${it.importance === "high" ? " · high importance" : ""}${logged ? " · logged " + fmtMin(logged) : ""}</div>`;
      });
    });
    $("#filterbar").insertAdjacentHTML("beforeend", `<span style="margin-left:auto"><button class="btn" data-logcall title="Call, in-person meeting, email or Teams/text — counted at once">+ Log touch</button></span>`);
    $("#list").innerHTML = html || `<div class="detail">Nothing here${S.filter ? " for this filter" : ""}.</div>`;
  }

  // ---------- time entry ----------
  function itemGuess(it) {
    const acc = S.snap.accounts.find(a => a.name === it.account);
    const a = acc && acc.domains.length ? R.guessAudience(acc.domains, S.rules) : { value: "Owner/operator", why: "no account domain (fallback)" };
    return { a, s: R.guessSubject(it.title + " " + (it.list === "Travel" ? "travel" : "")) };
  }
  function addEntry(it, minutes, opts) {
    const g = itemGuess(it);
    const e = { id: "t" + Date.now() + Math.random().toString(36).slice(2, 6), taskId: it.id, eventId: null, date: S.today, minutes,
      audience: (opts && opts.audience) || g.a.value, subject: (opts && opts.subject) || g.s.value, account: (opts && "account" in opts) ? opts.account : it.account,
      source: "manual", confirmed: true, guessed: { audience: opts && opts.audience ? null : g.a.why, subject: opts && opts.subject ? null : g.s.why }, title: it.title };
    S.entries.push(e); saveEntries(); toast(`Logged ${fmtMin(minutes)} on "${it.title}". Undo in Workload.`); render();
  }
  function popover(anchor, cfg) {
    closePop();
    const p = document.createElement("div"); p.className = "pop"; p.id = "pop"; p.setAttribute("role", "dialog"); p.setAttribute("aria-label", cfg.title);
    const opts = (arr, v) => arr.map(x => `<option${x === v ? " selected" : ""}>${esc(x)}</option>`).join("");
    p.innerHTML = `<div style="display:flex;justify-content:space-between"><b>${esc(cfg.title)}</b><button class="btn" id="pop-x" aria-label="Close">✕</button></div>
      <div class="faint" style="margin-top:2px">${esc(cfg.sub || "")}</div>
      ${cfg.kind ? `<label>Type <select id="pop-kind">${opts(R.KINDS, cfg.kind)}</select></label>` : ""}
      <label>Minutes <input id="pop-min" type="number" min="1" max="720" step="5" value="${cfg.minutes}"></label>
      <label>Audience ${cfg.ga ? `<span class="guess" title="${esc(cfg.ga)}">guessed</span>` : ""}<select id="pop-aud">${opts(R.AUDIENCES, cfg.audience)}</select></label>
      <label>Subject ${cfg.gs ? `<span class="guess" title="${esc(cfg.gs)}">guessed</span>` : ""}<select id="pop-sub">${opts(R.SUBJECTS, cfg.subject)}</select></label>
      <label>Account <select id="pop-acc"><option value="">(none)</option>${S.snap.accounts.map(a => `<option${a.name === cfg.account ? " selected" : ""}>${esc(a.name)}</option>`).join("")}</select></label>
      ${cfg.kind ? `<label>Note (stays in this browser) <input id="pop-note" maxlength="120" value="${esc(cfg.note || "")}" placeholder="e.g. Sam K. — riser question"></label>` : ""}
      ${cfg.extra || ""}
      <div style="display:flex;gap:6px;justify-content:flex-end;margin-top:10px"><button class="btn" id="pop-cancel">Cancel</button><button class="btn primary" id="pop-ok">${esc(cfg.ok)}</button></div>`;
    document.body.appendChild(p);
    const r = anchor.getBoundingClientRect(); p.style.left = Math.min(r.left, innerWidth - 330) + "px"; p.style.top = (r.bottom + 6 + 330 > innerHeight ? Math.max(8, r.top - 336) : r.bottom + 6) + "px";
    $("#pop-min").focus();
    $("#pop-x").onclick = $("#pop-cancel").onclick = closePop;
    $("#pop-ok").onclick = () => {
      const m = Math.round(+$("#pop-min").value);
      if (!(m >= 1 && m <= 720)) { $("#pop-min").setCustomValidity("Enter 1 to 720 minutes"); $("#pop-min").reportValidity(); return; }
      cfg.save({ minutes: m, audience: $("#pop-aud").value, subject: $("#pop-sub").value, account: $("#pop-acc").value || null, kind: $("#pop-kind") ? $("#pop-kind").value : undefined, note: $("#pop-note") ? $("#pop-note").value.trim() : undefined }); closePop();
    };
  }
  function closePop() { const p = $("#pop"); if (p) p.remove(); }
  function editCalendarEntry(anchor, ent) {
    const ev = S.snap.calendar.find(e => e.id === ent.eventId), cf = ev && R.conflictPartners(S.snap.calendar, ev.id).length;
    popover(anchor, { title: "Adjust meeting time", sub: (ev ? `${R.hm(ev.start)}–${R.hm(ev.end)} ${ev.title}` : ent.title) + " · already counted", minutes: ent.minutes, audience: ent.audience, subject: ent.subject, account: ent.account,
      ga: ent.guessed && ent.guessed.audience, gs: ent.guessed && ent.guessed.subject, ok: "Save",
      extra: cf ? `<button class="btn" id="pop-unattend" style="margin-top:8px">Not attended (count nothing)</button>` : "",
      save: v => { delete v.kind; delete v.note; updateEntry(ent, v); saveEntries(); render(); } });
    const u = $("#pop-unattend"); if (u) u.onclick = () => { closePop(); unmarkAttended(ev.id); };
  }
  function logCall(anchor, pre) {
    pre = pre || {};
    popover(anchor, { title: pre.title || "Log call", sub: pre.sub || "Unscheduled interaction · counted at once", kind: "Phone", minutes: 15, audience: pre.audience || "Owner/operator", subject: "Account strategy", account: pre.account || null, note: pre.note || "", ok: pre.ok || "Log call",
      save: v => {
        const acc = S.snap.accounts.find(a => a.name === v.account);
        S.entries.push({ id: "i" + Date.now() + Math.random().toString(36).slice(2, 6), taskId: null, eventId: null, date: S.today, minutes: v.minutes, kind: v.kind, note: v.note || "",
          audience: v.audience, subject: v.subject, account: v.account, source: "interaction", origin: "quick-add", confirmed: true, guessed: {}, title: `${v.kind}${v.note ? ": " + v.note : ""}` });
        if (acc && acc.domains.length && v.audience !== R.guessAudience(acc.domains, S.rules).value) teach({ account: v.account }, v.audience);
        saveEntries(); toast(`Logged ${fmtMin(v.minutes)} ${v.kind}${v.account ? " · touch for " + v.account : ""}.`); render(); if (pre.after) pre.after(); } });
  }
  function importLog(name, text, quiet) {
    const r = R.parseNotebookLog(text, S.snap.accounts.map(a => a.name));
    // F5: a log line you removed stays removed and adds no event on later loads
    const gone = r.entries.filter(e => S.removedIds && S.removedIds.has(e.id)).length;
    const m = R.mergeLog(S.entries, r.entries.filter(e => !(S.removedIds && S.removedIds.has(e.id)))); let added = 0; const dup = m.dup + m.merged + gone;
    m.add.forEach(e => {
      const acc = S.snap.accounts.find(a => a.name === e.account);
      const a = acc && acc.domains.length ? R.guessAudience(acc.domains, S.rules) : { value: "Owner/operator", why: "no account (fallback)" }, sj = R.guessSubject(e.note);
      const who = [e.person, e.note].filter(Boolean).join(" — ");
      S.entries.push(Object.assign(e, { taskId: null, eventId: null, audience: e.audience || a.value, subject: e.subject || sj.value, confirmed: true,
        guessed: { audience: e.audience ? null : a.why, subject: e.subject ? null : sj.why }, title: `${e.kind}${who ? ": " + who : ""}` })); added++;
    });
    saveEntries(); render();
    if (quiet && !added && !r.rejects.length) return;
    toast(`${name}: imported ${added} [log] line(s)${dup ? `, ${dup} already imported` : ""}. Other lines ignored. The file was not changed.`);
    if (r.rejects.length) banner(`⚠ Incomplete: ${r.rejects.length} [log] line(s) skipped — ${r.rejects.slice(0, 3).join("; ")}`);
  }
  function clearDialog() {
    closePop(); const n = S.entries.length;
    const d = document.createElement("div"); d.className = "overlay open"; d.id = "cleardlg";
    d.innerHTML = `<div class="dlg" role="dialog" aria-label="Clear local data"><b style="font-size:14px">Clear local data</b>
      <p>This clears trend history and the opened snapshot in this browser. <b>Your ${n} time entr${n === 1 ? "y is" : "ies are"} kept</b>, and so are this machine's name and Data folder.</p>
      <label class="danger"><input type="checkbox" id="clr-time"> Also delete all ${n} time entries — on every machine that syncs</label>
      <div id="clr-confirm" class="hidden" style="margin-top:8px"><div style="color:#ffb3ae">This removes them on every machine that shares the Data folder and can't be undone. Export time entries (CSV) or local data first. Type <b>DELETE</b> to confirm.</div><input id="clr-word" autocomplete="off" aria-label="Type DELETE"></div>
      <div style="display:flex;gap:6px;justify-content:flex-end;margin-top:12px"><button class="btn" id="clr-csv">Export time CSV…</button><button class="btn" id="clr-cancel">Cancel</button><button class="btn primary" id="clr-ok">Clear, keep time entries</button></div></div>`;
    document.body.appendChild(d);
    const ok = $("#clr-ok"), chk = $("#clr-time"), word = $("#clr-word");
    const upd = () => { $("#clr-confirm").classList.toggle("hidden", !chk.checked); ok.className = "btn " + (chk.checked ? "dangerbtn" : "primary"); ok.textContent = chk.checked ? "Delete everything" : "Clear, keep time entries"; ok.disabled = chk.checked && word.value !== "DELETE"; };
    chk.onchange = upd; word.oninput = upd; $("#clr-cancel").onclick = () => d.remove(); $("#clr-csv").onclick = ACTIONS.exportCSV;
    ok.onclick = async () => { if (chk.checked && word.value !== "DELETE") return;
      if (chk.checked) {   // as in 00.01: logged time goes; meetings in the current snapshot refill from the calendar (unadjusted)
        const cal = S.snap ? S.snap.calendar : [];
        S.entries = R.calendarFills(cal, S.today, []).map(ev => calEntry(ev, false));
        S.removedCal = S.removedCal.filter(id => !cal.some(x => x.id === id)); commit(); }
      await flush(); await DB.clearAll(); location.reload(); };
  }
  function updateEntry(ent, v) {
    if (v.audience !== ent.audience) { teach(ent, v.audience); ent.guessed = Object.assign({}, ent.guessed, { audience: null }); }
    if (v.subject !== ent.subject) ent.guessed = Object.assign({}, ent.guessed, { subject: null });
    Object.assign(ent, v);
  }
  function teach(ent, audience) {
    let doms = [];
    if (ent.eventId) { const ev = S.snap.calendar.find(e => e.id === ent.eventId); doms = ev ? ev.attendee_domains : []; }
    else { const acc = S.snap.accounts.find(a => a.name === ent.account); doms = acc ? acc.domains : []; }
    if (!doms.length) return;
    S.rules = R.learnAudience(S.rules, doms, audience);
    commit();
  }

  // ---------- workload ----------
  function renderWorkload() {
    const mon = R.addDays(R.mondayOf(S.today), -7 * S.wkOffset), wl = R.workload(S.entries, mon);
    const bars = (obj, order) => { const max = Math.max(1, ...Object.values(obj)); return order.filter(k => obj[k]).concat(Object.keys(obj).filter(k => !order.includes(k)))
      .map(k => `<div class="bar"><span>${esc(k)}</span><span class="b"><i style="width:${obj[k] / max * 100}%"></i></span><span class="mono" style="text-align:right">${(obj[k] / 60).toFixed(2)} h</span></div>`).join("") || `<div class="faint">No time this week.</div>`; };
    const weekEntries = S.entries.filter(e => e.date >= mon && e.date <= R.addDays(mon, 6)).sort((a, b) => a.date < b.date ? 1 : -1);
    const sel = (arr, v, id, k) => `<select data-ed="${esc(id)}" data-k="${k}" aria-label="${k}">${arr.map(x => `<option${x === v ? " selected" : ""}>${esc(x)}</option>`).join("")}</select>`;
    $("#view-workload").innerHTML = `
      <div class="rowhead"><div style="display:flex;gap:8px;align-items:center"><button class="btn" id="wk-prev" aria-label="Previous week">◂</button><b style="font-size:15px">Week of ${R.dayLabel(mon)} – ${R.dayLabel(R.addDays(mon, 6))}</b><button class="btn" id="wk-next" aria-label="Next week" ${S.wkOffset === 0 ? "disabled" : ""}>▸</button></div>
      <span class="faint">Time entries live only in this browser. They are never written back to To Do.</span></div>
      <div class="tiles" style="grid-template-columns:repeat(4,1fr)">
        <div class="tile" style="cursor:default"><div class="cap">Total hours</div><div class="n">${(wl.totalMin / 60).toFixed(2)}</div></div>
        <div class="tile" style="cursor:default"><div class="cap">From tasks (quick-add)</div><div class="n">${(wl.manualMin / 60).toFixed(2)}</div></div>
        <div class="tile" style="cursor:default"><div class="cap">From calendar</div><div class="n">${(wl.calendarMin / 60).toFixed(2)}</div></div>
        <div class="tile" style="cursor:default"><div class="cap">Calls &amp; chats</div><div class="n">${(wl.interactionMin / 60).toFixed(2)}</div><div class="d neu">${wl.interactionCount} logged · ${Object.entries(wl.byKind).map(([k, m]) => `${esc(k)} ${fmtMin(m)}`).join(" · ") || "none"}</div></div></div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
        <div class="card"><div class="cap">Hours by audience</div>${bars(wl.byAudience, R.AUDIENCES)}</div>
        <div class="card"><div class="cap">Hours by subject</div>${bars(wl.bySubject, R.SUBJECTS)}</div></div>
      <div class="card"><div class="cap">Top accounts by time</div>${wl.topAccounts.map(([a, m], i) => `<div class="bar"><span>${i + 1}. ${esc(a)}</span><span class="b"><i style="width:${m / wl.topAccounts[0][1] * 100}%"></i></span><span class="mono" style="text-align:right">${(m / 60).toFixed(2)} h</span></div>`).join("") || '<div class="faint">No account time this week.</div>'}</div>
      <div class="card"><div class="rowhead"><span class="cap">Entries this week · change audience or subject inline; your audience changes teach the guess for those domains</span><span><button class="btn" data-logcall>+ Log call</button> <button class="btn" data-exportcsv>Export CSV</button></span></div>
      <table class="tbl"><thead><tr><th>Date</th><th>What</th><th>Min</th><th>Audience</th><th>Subject</th><th>Account</th><th>Source</th><th></th></tr></thead><tbody>
      ${weekEntries.map(e => `<tr><td class="mono">${R.dayLabel(e.date)}</td><td>${esc(e.title || "")}</td><td class="mono">${e.minutes}</td>
        <td>${sel(R.AUDIENCES, e.audience, e.id, "audience")}${e.guessed && e.guessed.audience ? `<span class="guess" title="${esc(e.guessed.audience)}">guessed</span>` : ""}</td>
        <td>${sel(R.SUBJECTS, e.subject, e.id, "subject")}${e.guessed && e.guessed.subject ? `<span class="guess" title="${esc(e.guessed.subject)}">guessed</span>` : ""}</td>
        <td>${esc(e.account || "—")}${e.account ? starBtn(e.account) : ""}</td><td>${e.source === "interaction" ? esc(e.kind) + (e.origin === "notebook-log" ? " · log" : "") : e.source}${e.attended ? " · attended" : ""}</td>
        <td>${e.source === "calendar" ? `<button class="btn" data-ent="${esc(e.id)}">Adjust</button> ` : ""}<button class="btn" data-del="${esc(e.id)}" aria-label="Remove entry">Remove</button></td></tr>`).join("") || '<tr><td colspan="8" class="faint">No entries this week.</td></tr>'}
      </tbody></table></div>`;
  }

  // ---------- 00.05 Daily Focus (home) ----------
  // Sections, counts and the delta come from R.focusSections (pure). Done / Snooze / stars are "flag" events in this machine's
  // synced (encrypted) time file; To Do stays the source of truth and wins on the next snapshot (R.overlays).
  const reducedMotion = () => !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  const ST = { today: ["Today", "i-today", "today"], overdue: ["Overdue", "i-over", "over"], week: ["This week", "i-week", "week"], later: ["Later", "i-later", "later"],
    waiting: ["Waiting", "i-wait", "wait"], cold: ["Cooling", "i-cold", "cold"], travel: ["Travel", "i-travel", "travel"] };
  const SEC = { dueToday: ["Due Today", "today"], overdue: ["Overdue", "over"], owed: ["Owed to outside", "week"], waiting: ["Waiting · past check-back", "wait"], cold: ["Going cold · key", "cold"], travel: ["Travel ≤ 7 days", "travel"] };
  const EMPTY = { dueToday: "Nothing due today.", overdue: "Nothing overdue.", owed: "Nothing owed to outside.", waiting: "No waiting items past their check-back date.", cold: "No key account going cold.", travel: "No travel in the next 7 days." };
  const icon = (id, cls) => `<svg class="ic${cls ? " " + cls : ""}" aria-hidden="true" focusable="false"><use href="#${id}"></use></svg>`;
  // ---------- 00.06.000 calendar feed + trips (calendar / travel assistants), Today strip and prep card ----------
  // Real feeds come only from the encrypted Data folder / hub (calendar-snapshot.json.enc, trips.json.enc) and are cached in
  // IndexedDB under SECRET keys (calendarSnap, trips). EXAMPLE DATA uses examples/example-calendar.js and never touches the cache.
  async function calForSnapshot(s) {
    if (s.example) {
      if (!S.calExample) { S.calFeed = null; S.tripsFeed = null; }
      if (await loadScript(CFG.exampleCalendarPath || "examples/example-calendar.js") && window.DASH_EXAMPLE_CALENDAR) {
        try { S.calFeed = R.readCalendar(window.DASH_EXAMPLE_CALENDAR.calendar); S.tripsFeed = R.readTrips(window.DASH_EXAMPLE_CALENDAR.trips); S.calExample = true; } catch (e) { S.calFeed = S.tripsFeed = null; }
      }
      S.projFeed = null; S.projStore = null; S.projStoreLoaded = false;   // 00.07.000: example projects; edits made here are kept only until reload
      if (await loadScript(CFG.exampleProjectsPath || "examples/example-projects.js") && window.DASH_EXAMPLE_PROJECTS) { try { S.projStore = R.readStore(window.DASH_EXAMPLE_PROJECTS); if (S.projStore && DASH.kanban && DASH.kanban.applyExampleWaitingAges) DASH.kanban.applyExampleWaitingAges(S.projStore, S.today); } catch (e) { S.projStore = null; } }
      S.projExample = !!S.projStore;
      // 00.09.000: two fictional example accounts and contacts, in memory only (never cached, never synced into Projects)
      S.accStore = null; S.contacts = null; S.accLoaded = false; S.accExample = false;
      if (await loadScript(CFG.exampleAccountsPath || "examples/example-accounts.js") && window.DASH_EXAMPLE_ACCOUNTS) {
        try { const ex = window.DASH_EXAMPLE_ACCOUNTS, r = A.importAccounts(ex.files, null, new Date().toISOString()); if (r.store) { S.accStore = Object.assign(r.store, { example: true }); S.contacts = A.parseContactsCSV(ex.contactsCSV, r.store.updated_at); S.accExample = true; } } catch (e) { S.accStore = S.contacts = null; }
      }
      return;
    }
    if (S.accExample) { S.accStore = null; S.contacts = null; S.accExample = false; }   // never carry example accounts into real data
    if (!S.accLoaded) { const st = await DB.get("accountsStore"), ct = await DB.get("contacts");
      try { if (st && st.schema_version && (!S.accStore || Date.parse(st.updated_at) > Date.parse(S.accStore.updated_at))) S.accStore = A.readAccStore(st); } catch (e) { /* ignore a bad cache */ }
      try { if (ct && ct.schema_version && (!S.contacts || Date.parse(ct.updated_at) > Date.parse(S.contacts.updated_at))) S.contacts = A.readContacts(ct); } catch (e) { /* ignore a bad cache */ }
      S.accLoaded = true; }
    if (S.projExample) { S.projFeed = null; S.projStore = null; S.projExample = false; }   // never carry example projects into real data
    if (!S.projFeed) { const pj = await DB.get("projectsFeed"); try { if (pj && pj.schema_version) S.projFeed = R.readProjects(pj); } catch (e) { /* ignore a bad cache */ } }
    if (!S.projStoreLoaded) { const st = await DB.get("projectsStore"); try { if (st && st.schema_version && (!S.projStore || Date.parse(st.updated_at) > Date.parse(S.projStore.updated_at))) { S.projStore = R.readStore(st); rememberProjBase(S.projStore); } } catch (e) { /* ignore a bad cache */ } S.projStoreLoaded = true; }
    if (S.calExample) { S.calFeed = null; S.tripsFeed = null; S.calExample = false; }   // never carry example events into real data
    if (!S.calFeed) { const c = await DB.get("calendarSnap"); try { if (c && c.schema_version) S.calFeed = R.readCalendar(c); } catch (e) { /* ignore a bad cache */ } }
    if (!S.tripsFeed) { const t = await DB.get("trips"); try { if (t && t.schema_version) S.tripsFeed = R.readTrips(t); } catch (e) { /* ignore */ } }
  }

  // ---------- 00.10.000 Tradeshows & Events: Outlook calendar for dates (snapshot events[]), notebook events.md for details ----------
  // Read-only here: events.md changes in the notebook, then File → Import events.  Kept only as events-store.json.enc (and the
  // SECRET IndexedDB key eventsStore).  Example mode: two fictional events in memory, imports refused.
  Object.assign(S, { evStore: null, evLoaded: false, evExample: false, evRejects: [], evOutlookEx: null, evPastOpen: false, links: null, linksLoaded: false });
  const ZONE_LAB = { "America/New_York": "ET", "America/Chicago": "CT", "America/Denver": "MT", "America/Phoenix": "MST", "America/Los_Angeles": "PT" };
  const wall = iso => iso ? iso.slice(11, 16) : "";
  async function eventsForSnapshot(s) {
    if (s.example) {
      if (S.evExample) return;
      S.evStore = null; S.evLoaded = false; S.evOutlookEx = null;
      if (await loadScript(CFG.exampleEventsPath || "examples/example-events.js") && window.DASH_EXAMPLE_EVENTS) {
        try { const ex = window.DASH_EXAMPLE_EVENTS.build(S.today, R.addDays), r = E.importEvents([["events.md", ex.markdown]], null, nowDate().toISOString());
          if (r.store) { S.evStore = Object.assign(r.store, { example: true }); S.evOutlookEx = E.readSnapEvents(ex.outlook, []); S.evExample = true; } } catch (e) { S.evStore = null; }
      }
      return;
    }
    if (S.evExample) { S.evStore = null; S.evOutlookEx = null; S.evExample = false; }   // never carry example events into real data
    if (!S.evLoaded) { const st = await DB.get("eventsStore"); try { if (st && st.schema_version && (!S.evStore || Date.parse(st.updated_at) > Date.parse(S.evStore.updated_at))) S.evStore = E.readEventsStore(st); } catch (e) { /* ignore a bad cache */ } S.evLoaded = true; }
  }
  const evOutlook = () => S.evExample ? (S.evOutlookEx || []) : (S.snap && S.snap.events) || [];
  const evModel = () => E.model(evOutlook(), S.evStore, S.today, S.tripsFeed);
  async function saveEvents() {
    if (S.evExample || (S.snap && S.snap.example) || !S.evStore) { render(); return; }   // rev 3: never written while EXAMPLE DATA is shown
    const body = { schema_version: 1, updated_at: S.evStore.updated_at, events: S.evStore.events, answers: S.evStore.answers, source_sha256: S.evStore.source_sha256 };
    track(DB.set("eventsStore", body));
    if (canSaveToFolder()) await track(storeWrite("events", () => writeVerified(EVENTS_NAME + ".enc", "events", JSON.stringify(body))));
    render();
  }
  function importEventsFiles(files) {
    if (linksExample()) { toast("⚠ Load your real data first: events are never mixed with EXAMPLE DATA. Nothing was imported."); return null; }
    if (importRefused("Importing events")) return null;
    const r = E.importEvents(files, S.evStore, nowDate().toISOString()); S.evRejects = r.rejects;
    if (r.rejects.length) { toast(`⚠ Nothing imported, ${r.rejects.length} problem(s): ${r.rejects.slice(0, 3).join("; ")}${r.rejects.length > 3 ? "; …" : ""}`); render(); return r; }
    S.evStore = r.store; saveEvents();
    toast(`Imported ${r.count} event row(s)${r.same ? " (unchanged)" : ""}. Saved encrypted. Delete the plain events.md copy you picked if it isn't in your notebook.`);
    return r;
  }
  const evDates = x => {
    if (!x.start_date || x.start_date === "?") return "Date ?";
    const days = x.end_date && x.end_date !== "?" && x.end_date !== x.start_date ? `${R.dayLabel(x.start_date)}–${R.dayLabel(x.end_date)}` : R.dayLabel(x.start_date);
    if (!x.o) return days;
    if (x.o.all_day) return `${days} · all day`;
    return `${days} · ${wall(x.o.start)}–${wall(x.o.end)} ${ZONE_LAB[x.o.zone] || x.o.zone || ""}`.trim();
  };
  function noteLink(path) {
    const u = S.links ? E.notebookUrls(S.links, path + ".md") : {};
    return u.obsidian ? `<a class="mono evnote" href="${esc(u.obsidian)}">${esc(path)}</a>` : `<span class="mono evnote">${esc(path)}</span>`;
  }
  function evRow(x, print) {
    const d = x.d, fl = x.flags || [];
    const chip = (on, l, t) => `<span class="evtc${on ? " on" : ""}" title="${esc(t)}">${l}</span>`;
    const travel = d && d.travel.state ? `${esc(d.travel.state)}${["planned", "booked"].includes(d.travel.state) ? " " + chip(d.travel.state === "booked" && d.travel.flight, "F", "flight") + chip(d.travel.state === "booked" && d.travel.hotel, "H", "hotel") + chip(d.travel.state === "booked" && d.travel.car, "C", "car") : ""}${d.travel.note ? ` <span class="faint">${esc(d.travel.note)}</span>` : ""}` : "";
    const accs = d ? d.accounts.map(sl => { const a = S.accStore && S.accStore.accounts.find(y => y.slug === sl); return a && !print ? `<button class="linkbtn" data-accgo="${esc(sl)}">${esc(a.account)}</button>` : `<span class="evacc">${esc(a ? a.account : sl)}</span>`; }).join(", ") + (d.accounts_text && d.accounts_text !== "?" ? ` <span class="faint">${esc(d.accounts_text)}</span>` : "") : "";
    const trip = d && d.trip_ref && d.trip_ref !== "?" ? (() => { const t = S.tripsFeed && S.tripsFeed.trips.find(y => y.id === d.trip_ref); return `<span class="evtrip mono">✈ ${esc(d.trip_ref)}${t ? ` · ${esc(t.name)}` : " · trip not found"}</span>`; })() : "";
    const dl = d ? [d.reg_deadline && d.reg_deadline !== "?" ? `<span class="evdl">Registration ${esc(R.dayLabel(d.reg_deadline))}</span>` : "", d.room_deadline && d.room_deadline !== "?" ? `<span class="evdl">Room block ${esc(R.dayLabel(d.room_deadline))}</span>` : ""].join(" ") : "";
    const flags = fl.filter(f => f.level !== "unv").map(f => `<span class="evflag f-${f.level}">${f.level === "red" ? "● " : ""}${esc(f.text)}</span>`).join(" ");
    const src = d ? [...d.source_note.map(noteLink), d.source_text && d.source_text !== "?" ? `<span class="faint">${esc(d.source_text)}</span>` : ""].filter(Boolean).join(", ") : "";
    const fu = d ? [...d.follow_ups.map(noteLink), d.follow_ups_text && d.follow_ups_text !== "?" ? esc(d.follow_ups_text) : ""].filter(Boolean).join(", ") : "";
    const ask = x.possible && !print ? (() => { const r = S.evStore.events.find(y => y.key === x.possible); return `<div class="askrow evask"><b>Possible match (title cut off)</b> <span class="faint">Outlook shows a shortened title; link it to the notebook row?</span><div>Outlook: <span class="mono">${esc(x.o.title)}</span></div><div>Notebook: <span class="mono">${esc(r ? r.event : "")}</span></div><button class="btn" data-evans="${esc(x.o.id)}" data-row="${esc(x.possible)}" data-ch="link">Link</button> <button class="btn" data-evans="${esc(x.o.id)}" data-row="${esc(x.possible)}" data-ch="no">Not this one</button></div>`; })() : "";
    const unvd = fl.some(f => f.level === "unv");
    const src2 = x.kind === "both" ? "Outlook + notebook" : x.kind === "outlook" ? "In Outlook, no details yet" : "Notebook only";
    return `<div class="evrow${x.red ? " red" : ""}${unvd ? " unvrow" : ""}" role="listitem" data-ev="${esc(x.id)}">
      <div class="evwhen">${esc(evDates(x))}</div>
      <div class="evmain"><b>${esc(x.title)}</b>${d && d.unverified_title ? unv(true) : unvd ? unv(true) : ""} <span class="faint">· ${esc(x.location || "?")}</span> ${d ? `<span class="evst st-${esc(d.status.replace(/\s/g, "-").replace("?", "unknown"))}">${esc(d.status === "?" ? "status ?" : d.status)}</span>` : ""}${d && d.role && d.role !== "?" ? ` <span class="faint">${esc(d.role)}</span>` : ""}${d && d.series && d.series !== "?" ? ` <span class="faint">· ${esc(d.series)}</span>` : ""}
        <div class="evmeta">${flags}${travel ? ` <span class="evtravel">Travel: ${travel}</span>` : ""} ${dl} ${trip}</div>
        ${accs ? `<div class="evmeta">${x.section === "past" ? "Met at this event" : "Target accounts"}: ${accs}</div>` : ""}
        ${fu ? `<div class="evmeta">Follow-ups: ${fu}</div>` : ""}${src ? `<div class="evmeta faint">Source: ${src} · ${src2}</div>` : `<div class="evmeta faint">${src2}</div>`}
        ${d && d.notes.length && !print ? `<details class="evnotes noprint"><summary>notes</summary>${d.notes.map(n => `<p>${esc(n)}</p>`).join("")}</details>` : ""}${ask}</div></div>`;
  }
  function evStripHtml(m) {
    const cells = E.strip(m.list, S.today, 120);
    return `<div class="evstrip" role="img" aria-label="Next 120 days: ${m.list.filter(x => x.section !== "past" && x.start_date !== "?").length} dated event(s)">${cells.map(c => `<span class="evd${c.n ? " has" : ""}${c.red ? " red" : ""}${c.first ? " m1" : ""}" title="${esc(R.dayLabel(c.day) + (c.titles.length ? ": " + c.titles.join(", ") : ""))}">${c.first ? `<i>${esc(new Date(c.day + "T12:00:00Z").toLocaleString("en-US", { month: "short", timeZone: "UTC" }))}</i>` : ""}</span>`).join("")}</div>`;
  }
  function renderEvents() {
    const el = $("#view-events"); if (!el) return;
    const where = S.evExample ? "EXAMPLE DATA: two fictional events; importing is off until your real data is loaded" : canSaveToFolder() ? "Saved encrypted in the Data folder (events-store.json.enc)" : "Importing needs an encrypted, unlocked Data folder";
    const tools = `<button class="btn" data-act="importEvents">Import events (events.md)…</button> <button class="btn" data-act="printEvents">Print</button> <button class="btn" data-act="samLink">SAM bullets…</button>`;
    const rej = S.evRejects && S.evRejects.length ? `<div class="projrej" role="alert"><b>Last import refused:</b><ul>${S.evRejects.slice(0, 12).map(x => `<li class="mono">${esc(x)}</li>`).join("")}</ul></div>` : "";
    const m = evModel(); S.evLast = m;
    const noOutlook = !S.evExample && S.snap && !S.snap.hasEvents ? `<p class="faint">This snapshot has no Outlook “Tradeshows &amp; Events” section yet, so dates come from the notebook only.</p>` : "";
    if (!m.list.length) { el.innerHTML = `<div class="projempty"><h2>Events</h2><p>No events yet. Dates come from Outlook's “Tradeshows &amp; Events” calendar (in the snapshot); details come from the notebook's events.md (File → Import events). Read-only here.</p>${tools}<p class="faint">${esc(where)}</p>${noOutlook}${rej}</div>`; return; }
    const legend = `<div class="evlegend faint"><span class="evflag f-red">● red</span> needs action · <span class="evflag f-amber">amber</span> check · <span class="unv">unverified</span> not confirmed${m.tripData ? "" : " · Trip overlap: <i>Trip data not available</i>"}</div>`;
    const secs = m.sections.filter(s => s.rows.length).map(s => s.id === "past" && !S.evPastOpen
      ? `<section class="evsec" id="evs-past"><h3><button class="lnk" data-evpast aria-expanded="false">▸ Past · ${s.rows.length}</button></h3></section>`
      : `<section class="evsec" id="evs-${s.id}"><h3>${s.id === "past" ? `<button class="lnk" data-evpast aria-expanded="true">▾ Past · ${s.rows.length}</button>` : `${esc(s.title)} <span class="badge">${s.rows.length}</span>`}</h3><div role="list">${s.rows.map(x => evRow(x, false)).join("")}</div></section>`).join("");
    const printList = m.sections.filter(s => s.rows.length).map(s => `<h3>${esc(s.title)}</h3>${s.rows.map(x => evRow(x, true)).join("")}`).join("");
    el.innerHTML = `<div class="acctools projtools"><h2>Events</h2> ${tools} <span class="faint projasof">${esc(where)}${S.evStore ? ` · events.md imported ${esc(R.dayLabel(R.isoDay(S.evStore.updated_at)))}` : " · events.md not imported yet"}</span></div>${rej}${noOutlook}
      ${evStripHtml(m)}${legend}<div class="evlist">${secs}</div>
      <div class="evprint" aria-hidden="true"><h2>Tradeshows &amp; Events · ${esc(R.dayLabel(S.today))}</h2>${printList}<footer class="accfoot"><b>Restricted - Internal Use Only</b> · Rev ${REV}</footer></div>
      <div class="faint projfoot">Dates, times and location from Outlook; details from the notebook (read-only). Outlook's time is shown with its zone label. Rev ${REV}</div>`;
  }
  function evFocusHtml() {
    if (!S.evStore && !evOutlook().length) return "";
    const m = evModel(), rows = m.list.filter(x => x.red && x.section !== "past"); if (!rows.length) return "";
    return `<section class="accfocus evfocus" aria-labelledby="evf-h"><h2 id="evf-h">🎪 Events <span class="badge">${rows.length}</span> <span class="faint fcnote">red flags only · <button class="linkbtn" data-evgo>open Events</button></span></h2><div role="list">${rows.slice(0, 5).map(x => `<div role="listitem" class="accfrow"><button class="linkbtn" data-evgo>${esc(x.title)}</button> · ${esc(evDates(x))} · ${x.flags.filter(f => f.level === "red").map(f => `<span class="c-over">${esc(f.text)}</span>`).join(", ")}</div>`).join("")}</div></section>`;
  }
  function accEventsHtml(slug) {
    if (!S.evStore) return "";
    const r = E.forAccount(slug, evModel().list, S.today); if (!r.upcoming.length && !r.met.length) return "";
    const li = x => `<li>${esc(x.title)} <span class="faint">· ${esc(evDates(x))}${x.d && x.d.status !== "?" ? " · " + esc(x.d.status) : ""}</span></li>`;
    return `<section class="accsec"><h3>Events</h3>${r.upcoming.length ? `<div class="faint">Upcoming, as a target account</div><ul>${r.upcoming.map(li).join("")}</ul>` : ""}${r.met.length ? `<div class="faint">Met at</div><ul>${r.met.map(li).join("")}</ul>` : ""}</section>`;
  }
  function eventsClick(e) {
    const g1 = e.target.closest && e.target.closest("[data-evgo]"); if (g1) { if (g1.dataset.evgo) goEvent(g1.dataset.evgo); else setView("events"); return true; }
    if (calendarClick(e)) return true;
    const p = e.target.closest && e.target.closest("[data-evpast]"); if (p) { S.evPastOpen = !S.evPastOpen; render(); return true; }
    const a = e.target.closest && e.target.closest("[data-evans]"); if (a && S.evStore) {
      S.evStore = Object.assign(E.answer(S.evStore, a.dataset.evans, a.dataset.row, a.dataset.ch), { updated_at: nowDate().toISOString(), example: S.evStore.example });
      saveEvents(); toast(a.dataset.ch === "link" ? "Linked. The cut-off Outlook title now uses the notebook row's details." : "Kept apart. You won't be asked again for this pair."); return true; }
    return false;
  }
  // ---------- rev 3: Calendar tab, an at-a-glance Events summary (events only; meetings stay on Totals) ----------
  Object.assign(S, { evScroll: null, evDay: null });
  if (/^#ev=/.test(location.hash)) { try { S.evScroll = decodeURIComponent(location.hash.slice(4)).slice(0, 300); S.view = "events"; S.evPastOpen = true; } catch (e) { S.evScroll = null; } }   // deep link ?view=events#ev=<id> (hash only)
  function goEvent(id, day) {
    S.evScroll = id || null; S.evDay = day || null;
    const m = evModel(), hit = m.list.find(x => x.id === id) || (day && m.list.find(x => x.start_date !== "?" && x.start_date <= day && (x.end_date === "?" ? x.start_date : x.end_date) >= day));
    if (hit && hit.section === "past") S.evPastOpen = true;
    if (!id && hit) S.evScroll = hit.id;
    setView("events");
  }
  function afterEventsRender() {
    if (!S.evScroll && !S.evDay) return;
    const el = $("#view-events"), rows = [...el.querySelectorAll(".evlist .evrow")];
    rows.forEach(r => r.classList.remove("flash", "dayhit"));
    if (S.evDay) { const m = S.evLast; rows.forEach(r => { const x = m && m.list.find(y => y.id === r.dataset.ev); if (x && x.start_date !== "?" && x.start_date <= S.evDay && (x.end_date === "?" ? x.start_date : x.end_date) >= S.evDay) r.classList.add("dayhit"); }); }
    const t = S.evScroll && el.querySelector(`.evlist .evrow[data-ev="${CSS.escape(S.evScroll)}"]`);
    if (t) { t.classList.add("flash"); t.scrollIntoView({ block: "center" }); t.setAttribute("tabindex", "-1"); t.focus({ preventScroll: true }); }
    S.evScroll = null; S.evDay = null;
  }
  function renderEvCalendar() {
    const el = $("#view-calendar"); if (!el) return;
    const m = evModel(), s = E.summary(m, S.today, 4);
    const monthName = ym => new Date(ym + "-15T12:00:00Z").toLocaleString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
    const chip = f => `<span class="evflag f-${f.level === "unv" ? "amber" : f.level}">${f.level === "red" ? "● " : ""}${esc(f.text)}</span>`;
    const card = x => { const d = x.d, tr = d && ["planned", "booked"].includes(d.travel.state) ? ["F", "H", "C"].map(k => `<span class="evtc${d.travel.state === "booked" && d.travel[{ F: "flight", H: "hotel", C: "car" }[k]] ? " on" : ""}">${k}</span>`).join("") : "";
      return `<button class="calcard${x.red ? " red" : ""}" data-evgo="${esc(x.id)}"><span class="cwhen">${esc(evDates(x))}</span><b>${esc(x.title)}</b><span class="faint">${esc(x.location || "?")}${d && d.status !== "?" ? " · " + esc(d.status) : ""}</span><span class="cflags">${tr}${x.flags.filter(f => f.id !== "hold").map(chip).join(" ")}</span></button>`; };
    const counts = `<div class="calcounts" role="group" aria-label="At a glance">
      <button class="calcount red" data-evsec="action"><b>${s.counts.red}</b> need action</button>
      <button class="calcount amber" data-evsec="upcoming"><b>${s.counts.amber}</b> to check</button>
      <button class="calcount" data-evsec="undated"><b>${s.counts.undated}</b> undated</button>
      <span class="calnext">${s.next.length ? `Next: <button class="linkbtn" data-evgo="${esc(s.next[0].id)}">${esc(s.next[0].title)}</button> ${s.nextIn === 0 ? "today" : `in ${s.nextIn} day${s.nextIn === 1 ? "" : "s"}`}` : "No dated events ahead."}</span></div>`;
    const grid = s.grid.map(g => `<div class="calmonth"><h3>${esc(monthName(g.month))}</h3><table class="calgrid" role="grid"><thead><tr>${["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"].map(w => `<th>${w}</th>`).join("")}</tr></thead><tbody>${g.weeks.map(w => `<tr>${w.map(c => !c ? "<td></td>" : `<td>${c.n ? `<button class="calday has${c.red ? " red" : ""}${c.today ? " today" : ""}${c.past ? " past" : ""}" data-evday="${c.day}" aria-label="${esc(R.dayLabel(c.day) + ": " + c.titles.join(", "))}" title="${esc(c.titles.join(", "))}">${Number(c.day.slice(8))}${c.red ? '<i class="dot"></i>' : ""}</button>` : `<span class="calday${c.today ? " today" : ""}${c.past ? " past" : ""}">${Number(c.day.slice(8))}</span>`}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`).join("");
    const dl = s.deadlines.length ? `<ul class="caldl">${s.deadlines.map(x => `<li><button class="linkbtn" data-evgo="${esc(x.id)}">${esc(R.dayLabel(x.date))}</button> · ${esc(x.kind)} · ${esc(x.title)} <span class="faint">${x.days === 0 ? "today" : `in ${x.days} d`}</span></li>`).join("")}</ul>` : `<p class="faint">No deadlines in the next 14 days.</p>`;
    el.innerHTML = `<div class="acctools projtools"><h2>Calendar</h2><span class="faint">Events at a glance${S.evExample ? " · EXAMPLE DATA" : ""} · meetings stay on Totals · <button class="linkbtn" data-evgo="">open the Events list</button></span></div>
      ${counts}
      <div class="calbody"><section class="calnext3" aria-labelledby="caln-h"><h3 id="caln-h">Next 3</h3>${s.next.map(card).join("") || `<p class="faint">Nothing dated ahead.</p>`}
        <h3>Deadlines, next 14 days</h3>${dl}</section>
        <section class="calmonths" aria-label="Four months">${grid}</section></div>
      <div class="faint projfoot">${s.tripData ? "" : "Trip overlap: Trip data not available · "}Red dot = a day with an event that needs action.  Tap a day or card to open it in the Events list.  Rev ${REV}</div>
      <div class="calprintfoot"><b>Restricted - Internal Use Only</b> · Rev ${REV}</div>`;
  }
  function calendarClick(e) {
    const c = e.target.closest && e.target.closest("[data-evsec]"); if (c) { const id = c.dataset.evsec; S.evPastOpen = S.evPastOpen || id === "past"; setView("events"); const sec = document.getElementById("evs-" + id); if (sec) sec.scrollIntoView({ block: "start" }); return true; }
    const d = e.target.closest && e.target.closest("[data-evday]"); if (d) { goEvent(null, d.dataset.evday); return true; }
    return false;
  }
  // ---------- 00.10.000 File → Links… (synced, encrypted: links.json.enc) and the SAM bullets link ----------
  // rev 3: Links live in links.json.enc (purpose "links", the folder's keyring), synced by the folder and the hub like any data file.
  // Newest change to each link wins (E.mergeLinks).  IndexedDB "links" is the encrypted cache: cache-only, never exported.
  Object.assign(S, { linksStore: null, linksPrev: null, linksDirty: false });
  const linksExample = () => !!(S.snap && S.snap.example) || !!S.evExample;
  const machineTag = () => String(S.machine || "local").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 24) || "local";
  // rev 3 B3: a link stamped more than FUTURE_MS ahead of this clock is refused (the snapshot pattern), with a problem line, so it can't win forever
  const linksMax = () => nowDate().getTime() + R2.FUTURE_MS;
  const readLinksChecked = (raw, where) => { const r = E.readLinksStore(raw, linksMax());
    if (r.refused) S.saveProblems.linksFuture = `${LINKS_NAME}.enc: ${where} change${r.refused.length > 1 ? "s" : ""} dated in the future (more than ${Math.round(R2.FUTURE_MS / 60000)} min ahead of this computer's clock) refused: ${r.refused.join(", ")}.  This clears once the other computer's clock is fixed and Links sync again.`;
    return r; };
  let linksLoading = null;
  function loadLinks() { if (S.linksLoaded) return Promise.resolve(S.links); return linksLoading || (linksLoading = loadLinks1().finally(() => { linksLoading = null; })); }
  async function loadLinks1() {
    if (S.vault && S.vault.kr && !S.vault.key) return S.links;   // locked: nothing is read
    const l = await DB.get("links");
    try {
      if (l && l.schema_version === 1) S.linksStore = E.mergeLinks(S.linksStore, readLinksChecked(l, "cached"));
      else if (l && typeof l === "object" && !E.linksProblem(l)) { S.linksStore = E.mergeLinks(S.linksStore, E.setLinks(null, l, nowDate().toISOString(), machineTag())); S.linksDirty = true; }   // 651b0b8 cache, migrated once
    } catch (e) { /* ignore a bad cache */ }
    S.links = S.linksStore && Object.keys(S.linksStore.links).length ? E.linksValues(S.linksStore) : null;
    S.linksLoaded = true; return S.links;
  }
  async function saveLinks(fileToo) {
    if (!S.linksStore || linksExample() || !(S.vault && (!S.vault.kr || S.vault.key))) return;
    if (fileToo && canSaveToFolder()) {   // 00.11.000 (QA M4): merge the folder copy first, then cache and write the merged store
      try { const h = await S.dir.getFileHandle(LINKS_NAME + ".enc"); const cur = readLinksChecked(JSON.parse(await V.decrypt(S.vault.key, S.vault.kr, await (await h.getFile()).text(), "links")), "synced");
        S.linksStore = E.mergeLinks(S.linksStore, cur); S.links = Object.keys(S.linksStore.links).length ? E.linksValues(S.linksStore) : null; } catch (e) { /* no file yet, or unreadable: write ours */ }   // never overwrite another computer's newer link
      await track(DB.set("links", S.linksStore));
      S.linksDirty = false; await track(storeWrite("links", () => writeVerified(LINKS_NAME + ".enc", "links", JSON.stringify(S.linksStore)))); return; }
    track(DB.set("links", S.linksStore));
  }
  async function useLinksFeed(raw) {
    if (linksExample() || !(S.vault && S.vault.key)) return;
    await loadLinks();   // rev 3 B1: the IndexedDB cache (and a migrated 00.10.000 cache) is merged before the synced file, never after
    let inc; try { inc = readLinksChecked(raw, "synced"); } catch (e) { return; }
    if (!inc.refused && S.saveProblems.linksFuture && !S.linksFutureSeen) S.linksFutureSeen = true; else if (!inc.refused && S.linksFutureSeen) { delete S.saveProblems.linksFuture; S.linksFutureSeen = false; }   // cleared after the next clean read
    let m = E.mergeLinks(S.linksStore, inc);
    if (S.linksPrev) { try { m = E.mergeLinks(m, readLinksChecked(S.linksPrev, "replaced")); } catch (e) { /* ignore */ } S.linksPrev = null; }
    const local = !E.sameLinks(m, S.linksStore), stale = !E.sameLinks(m, inc);
    S.linksStore = m; S.links = Object.keys(m.links).length ? E.linksValues(m) : null; S.linksLoaded = true;
    if (local || stale || S.linksDirty) track(saveLinks(stale || S.linksDirty));   // a failed write is a save problem, never an unhandled error
  }
  async function linksDialog() {
    if (linksExample()) { toast("⚠ Load your real data first: Links are never saved while EXAMPLE DATA is shown."); return; }
    if (S.vault && S.vault.kr && !S.vault.key) { toast("⚠ Unlock the Data folder first: Links are stored encrypted."); return; }
    if (!canSaveToFolder()) { toast("⚠ Links need an encrypted, unlocked Data folder (File → Encryption…), so they are never kept unencrypted."); return; }
    const l = (await loadLinks()) || {};
    await dialog("linksdlg", `<b class="vt">🔗 Links (synced, encrypted)</b>
      <p>Where the notebook lives, for the SAM bullets link and note links.  Stored encrypted (links.json.enc) and synced to your other computers; never exported.  The newest change to each link wins.</p>
      ${S.linksStore && Object.keys(S.linksStore.links).length ? `<p class="faint" id="lk-sync">${E.LINK_FIELDS.filter(k => S.linksStore.links[k]).map(k => `${k}: changed ${esc(R.dayLabel(R.isoDay(S.linksStore.links[k].at)))} ${esc(R.hm(S.linksStore.links[k].at))} on ${esc(S.linksStore.links[k].by)}`).join(" · ")}</p>` : ""}
      <label class="vlab">Obsidian vault name<input id="lk-vault" value="${esc(l.vault || "")}" autocomplete="off" spellcheck="false"></label>
      <label class="vlab">Notebook repo address<input id="lk-repo" value="${esc(l.repo || "")}" placeholder="https://github.com/owner/repo" autocomplete="off" spellcheck="false"></label>
      <label class="vlab">Branch<input id="lk-branch" value="${esc(l.branch || "main")}" autocomplete="off" spellcheck="false"></label>
      <label class="vlab">SAM sources file<input id="lk-src" value="${esc(l.sources || E.DEFAULT_SOURCES)}" autocomplete="off" spellcheck="false"></label>
      <p class="faint">{month} becomes YYYY-MM.</p><p id="lk-err" class="err" role="alert"></p>
      <div class="vbtns"><button class="btn" id="lk-cancel">Cancel</button><button class="btn primary" id="lk-save">Save</button></div>`, (d, done) => {
      d.querySelector("#lk-cancel").onclick = () => done(false);
      d.querySelector("#lk-save").onclick = async () => {
        const v = { vault: d.querySelector("#lk-vault").value.trim(), repo: d.querySelector("#lk-repo").value.trim().replace(/\/+$/, "").replace(/\.git$/, ""), branch: d.querySelector("#lk-branch").value.trim() || "main", sources: d.querySelector("#lk-src").value.trim() || E.DEFAULT_SOURCES };
        const p = E.linksProblem(v); if (p) { d.querySelector("#lk-err").textContent = p; return; }
        if (!v.vault && !v.repo) { d.querySelector("#lk-err").textContent = "Set the vault name, the repo address, or both."; return; }
        await loadLinks(); S.linksStore = E.setLinks(S.linksStore, v, nowDate().toISOString(), machineTag()); S.links = E.linksValues(S.linksStore); S.linksLoaded = true;
        try { await saveLinks(true); } catch (e) { S.linksDirty = true; d.querySelector("#lk-err").textContent = "Saved here; the folder copy didn't check out and will be written at the next sync."; return; }
        done(true); toast("Links saved, encrypted, in links.json.enc.  They sync to your other computers."); render(); };
    });
  }
  // ---------- 00.11.002: notebook access (separate encrypted token), SAM bullets side drawer, notebook Outbox ----------
  // The notebook token is its own fine-grained token (only the notebook repo, Contents: Read and write), kept in IndexedDB only as
  // a vault envelope (purpose "nbtoken") under the data key, cleared from memory on Lock, never exported and never hub-synced.
  // js/notebook.js holds the hard allowlist: reads of reports/sam-activity/YYYY-MM.md and the sources file; the only write is an
  // append to inbox/dashboard/YYYY-MM-DD.md on the dashboard/inbox branch (2B: Notebook merges it; main is never written).
  const NB = DASH.notebook, SD = DASH.samdrawer, NI = DASH.nbinbox;
  Object.assign(S, { nb: null, nbState: { k: "missing" }, samCache: {}, samMonth: null, samView: null, outbox: NI.empty(), outboxLoaded: false, nbSend: { err: null, readOnly: null, lastUrl: null }, retryLog: [] });
  const nbRepo = l => String(l && l.repo || "").replace(/^https?:\/\/github\.com\//, "").replace(/\/+$/, "").replace(/\.git$/, "");
  // 00.11.002 (QA H1): drawer and Outbox times are always Central Time with a CT label, whatever this computer's zone is (Notebook: entries carry a CT timestamp)
  const nbTz = () => "America/Chicago";
  const nbZone = () => "CT";
  const ctHm = iso => new Intl.DateTimeFormat("en-GB", { timeZone: "America/Chicago", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(iso));
  async function nbCfg() { try { return (await DB.get("nbCfg")) || null; } catch (e) { return null; } }
  async function attachNotebook() {
    S.nb = null; const cfg = await nbCfg();
    if (!cfg || !cfg.tokenEnv) { S.nbState = { k: "missing" }; return null; }
    if (!(S.vault && S.vault.key && S.vault.kr)) { S.nbState = { k: "locked" }; return null; }
    if (cfg.keyId !== S.vault.kr.keyId) { S.nbState = { k: "missing", msg: "The saved notebook token belongs to another encryption setup.  Add it again." }; return null; }
    const l = await loadLinks(), repo = nbRepo(l);
    if (!repo) { S.nbState = { k: "missing", msg: "Set the notebook repo in File → Links… first." }; return null; }
    let token; try { token = await V.decrypt(S.vault.key, S.vault.kr, cfg.tokenEnv, "nbtoken"); } catch (e) { S.nbState = { k: "missing", msg: "The saved notebook token can't be opened.  Add it again." }; return null; }
    S.nb = NB.client({ repo, token, branch: (l && l.branch) || "main", sources: (l && l.sources) || E.DEFAULT_SOURCES }); token = null; S.nbState = { k: "ok" };
    return S.nb;
  }
  function nbDetach() { S.nb = null; S.samCache = {}; S.samView = null; S.nbState = { k: "locked" }; if (S.drawerKind) closeDrawer(); }   // Lock: the token and the cached bullets leave memory
  async function saveNotebookToken(token) {
    const pr = H.tokenProblem(token); if (pr) throw new Error(pr.replace("the one data repo", "the notebook repo only"));
    if (!(S.vault && S.vault.key && S.vault.kr)) throw new Error("Unlock the encrypted Data folder first: the notebook token is stored encrypted.");
    const l = await loadLinks(); if (!nbRepo(l)) throw new Error("Set the notebook repo in File → Links… first.");
    const tokenEnv = await V.encrypt(S.vault.key, S.vault.kr, "nbtoken", token);
    await DB.set("nbCfg", { keyId: S.vault.kr.keyId, tokenEnv, saved: new Date().toISOString() });
    S.samCache = {}; S.nbSend.readOnly = null; await attachNotebook();
  }
  async function nbForget() { await DB.set("nbCfg", undefined); S.nb = null; S.samCache = {}; S.nbState = { k: "missing" }; }
  async function notebookDialog() {
    if (tExample()) { toast("⚠ Load your real data first: the notebook isn't used while EXAMPLE DATA is shown."); return; }
    if (S.vault && S.vault.kr && !S.vault.key && !(await ensureUnlocked())) return;
    if (!(S.vault && S.vault.kr && S.vault.key)) { toast("⚠ The notebook token needs an encrypted, unlocked Data folder (File → Encryption…)."); return; }
    const cfg = await nbCfg(), l = (await loadLinks()) || {}, repo = nbRepo(l);
    await dialog("nbdlg", `<b class="vt">📓 Notebook access</b>
      <p>Lets the dashboard read the approved SAM bullets and add your chosen notes to <span class="mono">inbox/dashboard/YYYY-MM-DD.md</span> on the <span class="mono">${esc(NB.WRITE_BRANCH)}</span> branch.  Notebook merges that branch; the dashboard never writes to <span class="mono">main</span>, and never edits or deletes a notebook file.</p>
      <p>Notebook repo: <span class="mono" id="nb-repo">${repo ? esc(repo) : "not set (File → Links…)"}</span>${cfg ? ` · token saved ${esc(R.dayLabel(R.isoDay(cfg.saved)))}` : ""}</p>
      <details class="hubsteps"${cfg ? "" : " open"}><summary>Make the notebook token (2 minutes)</summary><ol>
        <li>github.com → your picture → <b>Settings</b> → <b>Developer settings</b> → <b>Personal access tokens</b> → <b>Fine-grained tokens</b> → <b>Generate new token</b>.</li>
        <li>Expiration: <b>90 days</b>.  Repository access: <b>Only select repositories</b> → the notebook repo only.</li>
        <li>Repository permissions → <b>Contents: Read and write</b>.  Metadata: Read-only is added on its own.  Everything else: No access.</li>
        <li>Store it in your password manager, then paste it below.  Never paste it in a chat.</li></ol></details>
      <label class="vlab">Notebook token${cfg ? " (leave empty to keep the saved one)" : ""}<input type="password" id="nb-token" autocomplete="off" spellcheck="false" placeholder="github_pat_…"></label>
      <p class="faint">Stored only in this browser, encrypted with your data key.  It's gone from memory when you Lock, and it is never exported or synced.</p>
      <div id="nb-err" class="verr" role="alert"></div>
      <div class="vbtns"><button class="btn" id="nb-cancel">Close</button>${cfg ? `<button class="btn" id="nb-off">Forget on this computer</button>` : ""}<button class="btn primary" id="nb-ok">Save</button></div>`,
    (d, done) => {
      const err = m => { d.querySelector("#nb-err").textContent = m || ""; };
      d.querySelector("#nb-cancel").onclick = () => done(null);
      const off = d.querySelector("#nb-off"); if (off) off.onclick = async () => { if (!confirm("Forget the notebook token on this computer?  Also delete it on github.com.")) return; await nbForget(); toast("Notebook token forgotten here."); done(null); };
      d.querySelector("#nb-ok").onclick = async () => {
        const inp = d.querySelector("#nb-token"), tok = inp.value.trim();
        if (!tok && cfg) { done(null); return; }
        try { await saveNotebookToken(tok); inp.value = ""; toast("Notebook token saved, encrypted."); done(true); } catch (e) { inp.value = ""; err(e.message || String(e)); }
      };
    });
    if ($("#samdrawer")) renderDrawer();
  }

  // ---- SAM bullets side drawer (option B) ----
  const mLabel = m => new Date(m + "-15T12:00:00Z").toLocaleString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
  const mShift = (m, k) => { const d = new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7) - 1 + k, 1)); return d.toISOString().slice(0, 7); };
  async function exampleSam() {
    if (!window.DASH_EXAMPLE_SAM_ACCOUNTS) await loadScript(CFG.exampleSamAccountsPath || "examples/example-sam-accounts.js");
    return window.DASH_EXAMPLE_SAM_ACCOUNTS || null;
  }
  async function samLoad(month, force) {
    if (tExample()) { const t = await exampleSam(); if (!t) return { k: "notfound" }; try { const rep = SD.parse(month + ".md", t); return { k: rep.status, rep, at: nowDate().toISOString(), example: true }; } catch (e) { return { k: "error", msg: e.message }; } }
    if (!S.nb) await attachNotebook();
    if (!S.nb) return { k: "noaccess", msg: S.nbState.k === "locked" ? "Unlock the Data folder to read the notebook." : (S.nbState.msg || "Add the notebook token to load the bullets here.") };
    if (!force && S.samCache[month]) return S.samCache[month];
    let v;
    try {
      const r = await S.nb.read(`reports/sam-activity/${month}.md`);
      if (!r) v = { k: "notfound" };
      else { const rep = SD.parse(month + ".md", r.text); v = { k: rep.status, rep, at: nowDate().toISOString() }; }
    } catch (e) {
      if (e.name === "RateLimit") v = { k: "rate", reset: e.reset };
      else if (e.name === "AuthError" || e.status === 401 || e.status === 403) v = { k: "noaccess", msg: e.message };
      else if (e.name === "NetworkError") v = { k: "offline" };
      else v = { k: "error", msg: e.message || String(e) };
      return v;   // failures are never cached: ↻ or the next open tries again
    }
    S.samCache[month] = v; return v;
  }
  const resetCT = s => { if (!s) return "later"; const iso = new Date(s * 1000).toISOString(); return ctHm(iso) + " " + nbZone(); };
  async function openSamDrawer(month) {
    S.samMonth = month || TM.defaultMonth(S.today); S.drawerKind = "sam";
    drawerShell("SAM bullets"); renderDrawer(); await samRefresh(false);
  }
  async function samRefresh(force) { const m = S.samMonth; S.samView = { k: "loading" }; renderDrawer(); const v = await samLoad(m, force); if (S.samMonth === m && S.drawerKind === "sam") { S.samView = v; renderDrawer(); } }
  function drawerShell(label) {
    let d = $("#samdrawer");
    if (!d) { d = document.createElement("aside"); d.id = "samdrawer"; d.className = "sdrawer"; d.setAttribute("role", "dialog"); d.setAttribute("aria-modal", "true"); document.body.appendChild(d);
      S.drawerReturn = document.activeElement;
      d.addEventListener("keydown", e => { if (e.key === "Escape") { e.stopPropagation(); closeDrawer(); return; }
        if (e.key === "Tab") { const f = [...d.querySelectorAll("button:not([disabled]),a[href],input,textarea,select")]; if (!f.length) return; const a = f[0], z = f[f.length - 1];
          if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); } else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); } } });
      d.addEventListener("click", drawerClick); d.addEventListener("change", drawerChange); d.addEventListener("input", drawerInput); }
    d.setAttribute("aria-label", label); return d;
  }
  function closeDrawer() { const d = $("#samdrawer"); if (d) d.remove(); S.drawerKind = null; if (S.drawerReturn && S.drawerReturn.focus) try { S.drawerReturn.focus(); } catch (e) { /* gone */ } }
  function renderDrawer() { const d = $("#samdrawer"); if (!d) return; d.innerHTML = S.drawerKind === "outbox" ? outboxHtml() : samHtml(); const f = d.querySelector("#sd-close"); if (f && !d.contains(document.activeElement)) f.focus(); }
  function samHtml() {
    const m = S.samMonth, v = S.samView || { k: "loading" }, cur = S.today.slice(0, 7), l = S.links || {}, links = E.samLinks(l, S.today);
    const gh = links.final && links.final.urls && links.final.urls.github ? links.final.urls.github.replace(/\d{4}-\d\d(?=\.md)/, m) : "";
    const ob = links.final && links.final.urls && links.final.urls.obsidian ? links.final.urls.obsidian.replace(/\d{4}-\d\d/, m) : "";
    const srcPath = (l.sources || E.DEFAULT_SOURCES).replace("{month}", m), srcUrl = links.sources && links.sources.urls && links.sources.urls.github ? links.sources.urls.github.replace(/\d{4}-\d\d/, m) : "";
    const a = (u, t, id) => u ? `<a class="btn" ${id ? `id="${id}" ` : ""}href="${esc(u)}" target="_blank" rel="noopener noreferrer">${t}</a>` : "";
    const fallbacks = `<div class="sdfall"><button class="btn primary" data-sd="token">${S.nbState.k === "missing" || !S.nb ? "Add notebook token…" : "Update notebook token…"}</button>${a(gh, "Open on GitHub")}<button class="btn" data-sd="import">Import report…</button></div>`;
    const chip = v.k === "approved" ? `<span class="sdchip ok" id="sd-status">Approved</span>` : v.k === "draft" ? `<span class="sdchip draft" id="sd-status">Draft</span>` : "";
    let body;
    if (v.k === "loading") body = `<div class="sdskel" aria-busy="true"><i></i><i></i><i></i><i></i></div>`;
    else if (v.k === "approved" || v.k === "draft") {
      const dis = v.k === "draft" ? ` disabled title="Draft: copy turns on once Notebook marks it final"` : "";
      body = `${v.rep.dropped.money || v.rep.dropped.email ? `<p class="faint">${v.rep.dropped.money + v.rep.dropped.email} bullet(s) with a dollar figure or email left out.</p>` : ""}
        ${v.rep.accounts.map((x, i) => `<section class="sdacc"><div class="sdah"><b>${esc(x.name)}</b><button class="btn" data-sdcopy="${i}"${dis}>Copy</button></div><ul>${x.bullets.map(b => `<li>${esc(b)}</li>`).join("")}</ul></section>`).join("")}
        <div class="sdall"><button class="btn primary" data-sdcopy="all"${dis}>Copy all</button></div><pre id="sd-plain" class="sdplain hidden"></pre>`;
    }
    else if (v.k === "notfound") body = `<p class="sdmsg" id="sd-msg">No bullets for ${esc(mLabel(m))} yet.</p>`;
    else if (v.k === "noaccess") body = `<p class="sdmsg" id="sd-msg">No access to the notebook.  ${esc(v.msg || "")}</p>${fallbacks}`;
    else if (v.k === "rate") body = `<p class="sdmsg" id="sd-msg">GitHub is limiting requests until ${esc(resetCT(v.reset))}.</p>${fallbacks}`;
    else if (v.k === "offline") body = `<p class="sdmsg" id="sd-msg">Offline: can't reach GitHub.</p>${fallbacks}`;
    else body = `<p class="sdmsg" id="sd-msg">Couldn't read the bullets file: ${esc(v.msg || "")}</p>${fallbacks}`;
    return `<div class="sdhead"><b>☑ SAM bullets</b>${chip}<span class="sdsp"></span><button class="btn" data-sd="refresh" aria-label="Reload from the notebook" title="Reload">↻</button><button class="btn" id="sd-close" data-sd="close" aria-label="Close">✕</button></div>
      <div class="sdmonth"><button class="btn" data-sd="prev" aria-label="Previous month">‹</button><b id="sd-month">${esc(mLabel(m))}</b><button class="btn" data-sd="next" aria-label="Next month"${m >= cur ? " disabled" : ""}>›</button>${v.example ? ` <span class="sdchip draft">EXAMPLE</span>` : ""}</div>
      <div class="sdbody">${body}</div>
      <div class="sdfoot"><span class="mono faint">${esc(srcPath)}</span>${a(srcUrl, "Sources")}${a(gh, "Open on GitHub", "sd-gh")}${a(ob, "Open in Obsidian")}${v.at ? `<span class="faint" id="sd-at">Loaded ${esc(ctHm(v.at))} ${esc(nbZone())}</span>` : ""}</div>`;
  }
  async function copyPlain(txt) {
    try { await navigator.clipboard.writeText(txt); toast("Copied."); }
    catch (e) { const p = $("#sd-plain"); if (p) { p.textContent = txt; p.classList.remove("hidden"); const r = document.createRange(); r.selectNodeContents(p); const s = getSelection(); s.removeAllRanges(); s.addRange(r); } toast("Copy is blocked here: the text is selected, press Ctrl+C."); }
  }
  async function drawerClick(e) {
    const t = e.target.closest("button"); if (!t || t.disabled) return;
    const k = t.dataset.sd;
    if (k === "close") return closeDrawer();
    if (k === "prev") { S.samMonth = mShift(S.samMonth, -1); return samRefresh(false); }
    if (k === "next") { S.samMonth = mShift(S.samMonth, 1); return samRefresh(false); }
    if (k === "refresh") return samRefresh(true);
    if (k === "token") { await notebookDialog(); if (S.drawerKind === "sam") samRefresh(true); else renderDrawer(); return; }
    if (k === "import") return ACTIONS.importReport ? ACTIONS.importReport() : null;
    if (t.dataset.sdcopy != null) { const v = S.samView; if (!v || v.k !== "approved") return; const i = t.dataset.sdcopy; try { return copyPlain(i === "all" ? SD.plainAll(v.rep) : SD.plainAccount(v.rep.accounts[+i])); } catch (e) { toast(e.message || String(e)); return; } }
    if (t.dataset.ob) return outboxAction(t.dataset.ob, t.dataset.id);
  }
  function drawerChange(e) { const t = e.target; if (t.dataset.obchk) { S.outbox = NI.update(S.outbox, t.dataset.obchk, { checked: t.checked }); saveOutbox(); renderDrawer(); } }
  function drawerInput(e) { const t = e.target; if (t.dataset.obtext) { S.outbox = NI.update(S.outbox, t.dataset.obtext, { text: t.value }); clearTimeout(drawerInput.h); drawerInput.h = setTimeout(() => { saveOutbox(); const p = $("#ob-preview"); if (p) p.textContent = obPreview(); }, 300); } }

  // ---- Outbox (option 1: daily inbox file; 1C both kinds; 3A kept until sent or discarded) ----
  const obCanKeep = () => !tExample() && !!(S.vault && S.vault.kr && S.vault.key);
  const outboxOwed = () => !!(S.outbox && S.outbox.sending && S.outbox.sending.length);
  async function loadOutbox() {
    if (S.outboxLoaded || !obCanKeep()) return;
    try { const o = await DB.get("outbox"); if (o && Array.isArray(o.notes)) S.outbox = obMerge(o, S.outbox); } catch (e) { /* a bad cache: start empty */ }
    S.outboxLoaded = true; renderOutboxChip();
  }
  function obMerge(a, b) { const ids = new Set(a.notes.map(n => n.id)), sentIds = new Set((a.sent || []).concat(b.sent || []).map(n => n.id));
    return { v: 1, notes: a.notes.concat(b.notes.filter(n => !ids.has(n.id))).filter(n => !sentIds.has(n.id)), sent: (a.sent || []).concat((b.sent || []).filter(n => !(a.sent || []).some(x => x.id === n.id))).slice(-50), sending: [...new Set((a.sending || []).concat(b.sending || []))] }; }
  async function saveOutbox() { renderOutboxChip(); if (!obCanKeep()) return; try { await DB.set("outbox", S.outbox); } catch (e) { await persistPending(); } }
  function queueNote(n) {
    if (!obCanKeep()) { if (!n.auto && !tExample()) toast("⚠ Notebook notes need an encrypted, unlocked Data folder."); return null; }
    const before = S.outbox.notes.length; S.outbox = NI.addNote(S.outbox, Object.assign({ at: nowDate().toISOString() }, n)); if (S.outbox.notes.length === before) return null;
    saveOutbox(); return S.outbox.notes[S.outbox.notes.length - 1].id;
  }
  function renderOutboxChip() { const c = $("#outboxchip"); if (!c) return; const n = S.outbox.notes.length; c.textContent = `📓 Outbox${n ? " · " + n : ""}${outboxOwed() ? " · ⟳" : ""}`; c.classList.toggle("hidden", tExample() || !obCanKeep() && !n); c.classList.toggle("stale", !!(S.nbSend.readOnly || outboxOwed())); }
  function openOutbox() { S.drawerKind = "outbox"; drawerShell("Notebook Outbox"); renderDrawer(); }
  const obTarget = () => NI.dayFile(nowDate().toISOString(), nbTz());
  const obChecked = () => S.outbox.notes.filter(n => n.checked);
  const obPreview = () => obChecked().length ? NI.render(obChecked(), nbTz()) : "(nothing checked)";
  function outboxHtml() {
    const n = S.outbox.notes, ch = obChecked().length, ro = S.nbSend.readOnly || (!S.nb && S.nbState.k !== "ok" ? (S.nbState.k === "locked" ? "locked" : "missing") : null);
    const roMsg = ro === "noWrite" ? `<div class="sdwarn" id="ob-ro">The notebook token can't write.  Notes stay in the Outbox. <button class="btn" data-sd="token">Update notebook token…</button></div>`
      : ro === "missing" ? `<div class="sdwarn" id="ob-ro">No notebook token on this computer.  Notes stay in the Outbox. <button class="btn" data-sd="token">Add notebook token…</button></div>`
      : ro === "locked" ? `<div class="sdwarn" id="ob-ro">🔒 Locked.  Unlock to send; notes stay in the Outbox.</div>` : "";
    const sentToday = (S.outbox.sent || []).filter(x => R.isoDay(x.sentAt) === S.today);
    const kind = x => x.kind === "project" ? "Project update" : x.kind === "todo" ? "To Do cleared" : "Note";
    return `<div class="sdhead"><b>📓 Notebook Outbox</b><span class="sdsp"></span><button class="btn" id="sd-close" data-sd="close" aria-label="Close">✕</button></div>
      <div class="sdbody">${roMsg}${S.nbSend.err ? `<div class="sdwarn" id="ob-err">⟳ Not sent yet (${esc(S.nbSend.err)}); retrying on its own.  Notes stay in the Outbox.</div>` : ""}
      ${n.length ? `<ul class="oblist">${n.map(x => `<li class="obitem${x.auto ? " auto" : ""}"><label class="obck"><input type="checkbox" data-obchk="${esc(x.id)}"${x.checked ? " checked" : ""} aria-label="Send: ${esc(x.ref)}"> <span class="faint">${esc(ctHm(x.at))} ${esc(nbZone())} · ${kind(x)}${x.auto ? " · automatic" : ""}${(S.outbox.sending || []).includes(x.id) ? " · sending" : ""}</span></label>
        <div class="obref">${esc(x.ref)}</div><textarea class="obtext" rows="2" data-obtext="${esc(x.id)}" aria-label="Note text">${esc(x.text)}</textarea><button class="btn linkbtn" data-ob="discard" data-id="${esc(x.id)}">Discard</button></li>`).join("")}</ul>`
        : `<p class="sdmsg" id="ob-empty">No notes waiting.  Add one when you clear a to-do or update a project.</p>`}
      <p class="faint">Appends to <span class="mono" id="ob-target">${esc(obTarget())}</span> on the <span class="mono">${esc(NB.WRITE_BRANCH)}</span> branch (Notebook merges it).</p>
      <pre class="sdplain" id="ob-preview">${esc(obPreview())}</pre>
      <div class="sdall"><button class="btn primary" data-ob="send" id="ob-send"${!ch || ro || tExample() ? " disabled" : ""}>Send ${ch} note${ch === 1 ? "" : "s"}</button></div>
      ${S.nbSend.lastUrl ? `<p id="ob-sent">Sent · <a href="${esc(S.nbSend.lastUrl)}" target="_blank" rel="noopener noreferrer" id="ob-commit">View commit</a></p>` : ""}
      ${sentToday.length ? `<details class="obsent"><summary>Sent today (${sentToday.length})</summary><ul>${sentToday.map(x => `<li>${esc(x.ref)}: ${esc(x.text)}${x.commitUrl ? ` · <a href="${esc(x.commitUrl)}" target="_blank" rel="noopener noreferrer">commit</a>` : ""}</li>`).join("")}</ul></details>` : ""}</div>`;
  }
  async function outboxAction(k, id) {
    if (k === "discard") { if (!confirm("Discard this note?  It won't be sent.")) return; S.outbox = NI.discard(S.outbox, [id]); S.outbox.sending = (S.outbox.sending || []).filter(x => x !== id); await saveOutbox(); renderDrawer(); return; }
    if (k === "send") { await sendOutbox(obChecked().map(n => n.id)); renderDrawer(); }
  }
  let obBusy = null;
  async function sendOutbox(ids) {
    if (obBusy) return obBusy;
    return (obBusy = sendOutbox1(ids).finally(() => { obBusy = null; renderOutboxChip(); if (S.drawerKind === "outbox") renderDrawer(); }));
  }
  async function sendOutbox1(ids) {
    if (tExample() || !obCanKeep()) return false;
    if (!S.nb) await attachNotebook();
    if (!S.nb) { S.nbSend.readOnly = S.nbState.k === "locked" ? "locked" : "missing"; return false; }
    const notes = NI.pick(S.outbox, ids || []); if (!notes.length) return false;
    S.outbox.sending = notes.map(n => n.id); await saveOutbox();
    const path = obTarget();
    try {
      const r = await S.nb.append(path, NI.render(notes, nbTz()), `dashboard: ${notes.length} note${notes.length === 1 ? "" : "s"}`);
      S.outbox = NI.markSent(S.outbox, notes.map(n => n.id), r.commitUrl); S.outbox.sending = [];
      S.nbSend = { err: null, readOnly: null, lastUrl: r.commitUrl || S.nbSend.lastUrl }; await saveOutbox(); settleRetry();
      toast(`Sent ${notes.length} note${notes.length === 1 ? "" : "s"} to ${path}.`); return true;
    } catch (e) {
      if (e.name === "AuthError" || e.status === 401 || (e.status === 403 && e.name !== "RateLimit") || e.name === "Refused") {   // permanent until the token changes: no retry loop
        S.outbox.sending = []; S.nbSend.readOnly = "noWrite"; S.nbSend.err = null; await saveOutbox(); settleRetry(); return false; }
      S.nbSend.err = e.message || String(e); await saveOutbox(); await persistPending(); scheduleRetry(); return false;
    }
  }
  // Called by Daily Focus Done and the task editor.  1C: typed notes go in checked, automatic lines unchecked.
  function noteForNotebook(kind, ref, typed, autoText) {
    const ids = [];
    if (autoText) { const id = queueNote({ kind, ref, text: autoText, at: nowDate().toISOString(), auto: true }); if (id) ids.push(id); }
    if (typed && String(typed).trim()) { const id = queueNote({ kind, ref, text: typed, at: nowDate().toISOString(), auto: false }); if (id) ids.push(id); }
    return ids;
  }
  async function focusNoteDialog(ref, autoId) {
    const txt = await dialog("nbnotedlg", `<b class="vt">📓 Note for notebook</b><p class="faint">${esc(ref)}</p>
      <label class="vlab">Note (optional, one line)<textarea id="nbnote-text" rows="3" maxlength="600"></textarea></label>
      <div class="vbtns"><button class="btn" id="nbnote-cancel">Cancel</button><button class="btn primary" id="nbnote-ok">Add to Outbox</button></div>`,
      (d, done) => { d.querySelector("#nbnote-cancel").onclick = () => done(null); d.querySelector("#nbnote-ok").onclick = () => done(d.querySelector("#nbnote-text").value); d.addEventListener("keydown", e => { if (e.key === "Escape") done(null); }); });
    if (txt && txt.trim()) { noteForNotebook("todo", ref, txt, null); toast("Added to the notebook Outbox."); }
    return autoId;
  }
  async function samDialog() { return openSamDrawer(); }

  // ---------- 00.07.000 Projects: the dashboard is the source of truth; Planner-ready exports (CSV, xlsx, Graph JSON) ----------
  // Ruling (Oct 27 2026): "Projects is the source of truth and exports Planner-ready CSV, xlsx and Graph JSON". No network calls.
  // The store lives in IndexedDB (SECRET key projectsStore, encrypted with the Data folder key) and in the Data folder / hub as
  // projects-store.json.enc only (never plaintext; not written at all until the folder is encrypted). Newest updated_at wins.
  // EXAMPLE DATA: the fictional store from examples/example-projects.js; edits stay in memory until reload.
  // The rev 1 Planner export feed (projects.json.enc) is optional: File → Import Planner export copies it into the store.
  Object.assign(S, { projFeed: null, projStore: null, projStoreLoaded: false, projPlan: "", projOwner: "", projDone: false, projExample: false });
  const projUid = p => p + "-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  function projectsModel() {
    const feed = R.storeAsFeed(S.projStore);
    const rows = R.projectRows(feed, { today: S.today, planId: S.projPlan || null, owner: S.projOwner, showCompleted: S.projDone });
    return { rows, sum: R.projectSummary(rows), choices: R.projectOwnerChoices(feed, CFG.projectOwners, {}), feed };
  }
  const DUECLS = { Overdue: "over", Today: "today", "This week": "week", Later: "later", "No date": "pnd", Done: "done" };
  const canSaveToFolder = () => !!(S.dir && S.granted && S.vault && S.vault.kr && S.vault.key);
  function kanbanBody() {
    const body = { schema_version: 1, updated_at: S.projStore.updated_at, plans: S.projStore.plans };
    if (S.projStore.today_one_thing) body.today_one_thing = S.projStore.today_one_thing;
    if (S.projStore.kanban_seed_generated) body.kanban_seed_generated = S.projStore.kanban_seed_generated;
    if (S.projStore.kanban_seed_imported_at) body.kanban_seed_imported_at = S.projStore.kanban_seed_imported_at;
    return body;
  }
  function broadcastKanban() {
    try {
      if (!S._kbCh) S._kbCh = new BroadcastChannel("dash-kanban-v1");
      S._kbCh.postMessage({ type: "store-saved", updated_at: S.projStore && S.projStore.updated_at });
    } catch (e) { /* BroadcastChannel optional */ }
  }
  function rememberProjBase(store) {
    if (store && store.updated_at) S.projBaseAt = store.updated_at;
  }
  function conflictCopy(surface) {
    const who = surface === "board" ? "The board was" : surface === "accounts" ? "Accounts were" : "Projects were";
    return who + " updated in another window.  Your last change was not saved.  Try again.";
  }
  function saveSurface(explicit) {
    if (explicit) return explicit;
    if (STANDALONE || S.view === "kanban") return "board";
    if (S.view === "accounts") return "accounts";
    return "projects";
  }
  async function newerStoredProj() {
    let stored = null;
    try { stored = await DB.get("projectsStore"); } catch (e) { stored = null; }
    const base = S.projBaseAt;
    if (stored && stored.updated_at && base && Date.parse(stored.updated_at) > Date.parse(base)) return stored;
    return null;
  }
  async function rejectIfNewerProj(surface) {
    const stored = await newerStoredProj();
    if (!stored) return false;
    try { S.projStore = R.readStore(stored); rememberProjBase(S.projStore); } catch (e) { /* keep memory if the cache is unreadable */ }
    toast(conflictCopy(saveSurface(surface)));
    render();
    return true;
  }
  function listenKanbanBroadcast() {
    if (S._kbListen) return;
    S._kbListen = true;
    try {
      if (!S._kbCh) S._kbCh = new BroadcastChannel("dash-kanban-v1");
      S._kbCh.addEventListener("message", async ev => {
        const msg = ev && ev.data;
        if (!msg || msg.type !== "store-saved") return;
        const at = msg.updated_at;
        if (at && S.projStore && at === S.projStore.updated_at) return;
        if (at && S.projStore && Date.parse(at) <= Date.parse(S.projStore.updated_at || 0)) return;
        try {
          const st = await DB.get("projectsStore");
          if (st && st.schema_version) {
            S.projStore = R.readStore(st);
            S.projExample = false;
            S.projStoreLoaded = true;
            rememberProjBase(S.projStore);
            render();
          }
        } catch (e) { /* ignore a bad cache */ }
      });
    } catch (e) { /* BroadcastChannel optional */ }
  }
  async function saveStore(opts) {
    opts = opts || {};
    const surface = saveSurface(opts.surface);
    if (!S.projStore) return { ok: false };
    if (S.projExample) { render(); return { ok: false, example: true }; }
    if (S.vault && S.vault.kr && !S.vault.key) { render(); return { ok: false, locked: true }; }   // M1: do not bump updated_at while locked
    if (await rejectIfNewerProj(surface)) return { ok: false, conflict: true };
    S.projStore.updated_at = new Date().toISOString();
    const body = kanbanBody();
    await track(DB.set("projectsStore", body));
    rememberProjBase(body);
    S.projDirty = !canSaveToFolder() && !!(S.vault && S.vault.kr);
    if (canSaveToFolder()) {
      try { await track(storeWrite("projects", () => writeVerified(STORE_NAME + ".enc", "projstore", JSON.stringify(body)))); delete S.saveProblems[STORE_NAME]; }   // D1
      catch (e) { S.projDirty = true; }   // 00.11.002 (QA M2): storeWrite words it "will save at the next sync"
    }
    broadcastKanban();
    render();
    return { ok: true };
  }
  function renderKanban() {
    const el = $("#view-kanban"); if (!el) return;
    const KA = DASH.kanbanApp;
    if (!S._kbTab) {
      S._kbTab = KA.mountTab(el, {
        today: () => S.today,
        getStore: () => S.projStore,
        saveStore, toast,
        standalone: STANDALONE,
        example: () => S.projExample,
        locked: () => !!(S.vault && S.vault.kr && !S.vault.key),
        unlock: () => { if (ACTIONS.encryption) ACTIONS.encryption(); },
        openProjects: id => { S.projPlan = id || S.projPlan; setView("projects"); },
        queueOutbox: (p, t) => { if (t) noteForNotebook("project", p.name + " › " + t.title, null, "now completed"); },
        importJson: () => ACTIONS.importKanbanJson(),
        exportJson: () => ACTIONS.exportKanbanJson(),
        prompt: msg => window.prompt(msg),
        reloadStore: async () => {
          try { const st = await DB.get("projectsStore"); if (st && st.schema_version && (!S.projStore || Date.parse(st.updated_at) > Date.parse(S.projStore.updated_at || 0))) { S.projStore = R.readStore(st); rememberProjBase(S.projStore); } } catch (e) {}
        }
      });
    } else S._kbTab.render();
  }
  function curPlan() { const ps = S.projStore ? S.projStore.plans : []; return ps.find(p => p.id === S.projPlan) || (ps.length === 1 ? ps[0] : null); }
  function findTask(id) { for (const p of (S.projStore ? S.projStore.plans : [])) { const t = p.tasks.find(x => x.id === id); if (t) return { p, t }; } return null; }
  const projOps = {
    addPlan(name) { const e = R.namedProblem(name, "plan"); if (e) return e; if (!S.projStore) S.projStore = { schema_version: 1, updated_at: new Date().toISOString(), plans: [], rejects: [] };
      const id = projUid("PLAN"); S.projStore.plans.push({ id, name: name.trim(), buckets: [{ id: projUid("B"), name: "To do" }], tasks: [] }); S.projPlan = id; saveStore({ surface: "projects" }); return null; },
    renamePlan(id, name) { const e = R.namedProblem(name, "plan"); if (e) return e; const p = S.projStore.plans.find(x => x.id === id); p.name = name.trim(); saveStore({ surface: "projects" }); return null; },
    deletePlan(id) { S.projStore.plans = S.projStore.plans.filter(x => x.id !== id); if (S.projPlan === id) S.projPlan = ""; saveStore({ surface: "projects" }); return null; },
    addBucket(planId, name) { const e = R.namedProblem(name, "bucket"); if (e) return e; const p = S.projStore.plans.find(x => x.id === planId); if (!p) return "pick a plan first"; p.buckets.push({ id: projUid("B"), name: name.trim() }); saveStore({ surface: "projects" }); return null; },
    renameBucket(planId, id, name) { const e = R.namedProblem(name, "bucket"); if (e) return e; const b = S.projStore.plans.find(x => x.id === planId).buckets.find(x => x.id === id); b.name = name.trim(); saveStore({ surface: "projects" }); return null; },
    deleteBucket(planId, id) { const p = S.projStore.plans.find(x => x.id === planId); if (p.tasks.some(t => t.bucketId === id)) return "move or delete the bucket's tasks first"; p.buckets = p.buckets.filter(x => x.id !== id); saveStore({ surface: "projects" }); return null; },
    saveTask(planId, t) { const p = S.projStore.plans.find(x => x.id === planId); if (!p) return "pick a plan first";
      if (t.status === "completed") { t.percent = 100; t.completedOn = t.completedOn || S.today; } else { t.completedOn = null; if (t.status === "notStarted" && t.percent === 100) t.percent = 0; }
      const e = R.taskProblem(t, new Set(p.buckets.map(b => b.id))); if (e) return e;
      const n = R.normTask(t), i = p.tasks.findIndex(x => x.id === t.id); if (i >= 0) p.tasks[i] = n; else p.tasks.push(n);
      return saveStore({ surface: "projects" }).then(r => r && r.conflict ? "conflict" : (r && (r.ok || r.example) ? null : (r && r.locked ? "Locked.  Unlock to edit." : "not saved"))); },
    setPinned(id, on) { const p = S.projStore.plans.find(x => x.id === id); if (!p) return "no such plan"; p.pinned = !!on; saveStore({ surface: "projects" }); return null; },
    deleteTask(id) { const f = findTask(id); if (!f) return "no such task"; f.p.tasks = f.p.tasks.filter(x => x.id !== id); saveStore({ surface: "projects" }); return null; },
  };
  async function setOwner(id, name) {
    const f = findTask(id); if (!f) return false;
    const names = String(name == null ? "" : name).split(/[,;]/).map(x => x.trim()).filter(Boolean);
    const e = await projOps.saveTask(f.p.id, Object.assign(JSON.parse(JSON.stringify(f.t)), { assignees: names }));
    if (e === "conflict") return false;
    if (e) { render(); toast("Owner: " + (/names/.test(e) || /email/.test(e) ? "must be a name (no email addresses)." : e)); return false; }
    return true;
  }
  function kanbanColLabel(p) { const K = DASH.kanban; if (!K) return "Backlog"; const c = K.COLUMNS.find(x => x.id === K.effectiveColumn(p)); return (c && c.label) || "Backlog"; }
  function renderProjects() {
    const el = $("#view-projects"); if (!el) return;
    const st0 = S.projStore;
    const imp = S.projFeed ? `<button class="btn" data-act="importPlanner">Import Planner export</button>` : "";
    if (!st0 || !st0.plans.length) { el.innerHTML = `<div class="projempty"><h2>Projects</h2><p>No projects yet. Projects you make here are the source of truth and export as Planner-ready CSV, Excel (xlsx) and Graph JSON. Nothing is sent to Planner.</p><button class="btn" data-pact="addPlan">+ New plan</button> <button class="btn" data-act="importProjectJson">Import project JSON…</button> ${imp}</div>`; return; }
    const m = projectsModel(), plan = curPlan();
    const when = `${R.dayLabel(R.isoDay(st0.updated_at))} ${R.hm(st0.updated_at)} ${R.tzLabel(st0.updated_at)}`;
    const where = S.projExample ? "EXAMPLE DATA · changes are kept until reload" : S.vault && S.vault.kr && !S.vault.key ? "🔒 locked · changes are kept in memory only (browser only, not saved) until you unlock: File → Encryption…" : canSaveToFolder() ? "saved encrypted in the Data folder" : "saved in this browser only · encrypt the Data folder (File → Encryption…) to keep projects there";
    const planOpts = `<option value="">All plans</option>` + st0.plans.map(p => `<option value="${esc(p.id)}"${p.id === S.projPlan ? " selected" : ""}>${esc(p.name)}</option>`).join("");
    const dl = `<datalist id="proj-owners">${m.choices.map(c => `<option value="${esc(c)}"></option>`).join("")}</datalist>`;
    const groups = [];
    st0.plans.forEach(p => { if (S.projPlan && p.id !== S.projPlan) return; p.buckets.concat([{ id: null, name: "No bucket" }]).forEach(b => { const rows = m.rows.filter(r => r.planId === p.id && r.bucketId === b.id); if (b.id || rows.length) groups.push({ p, b, rows }); }); });
    const row = r => `<tr data-ptask="${esc(r.id)}" class="${r.status === "completed" ? "pdone" : ""}">
      <td class="ptitle"><button class="tlink" data-pedit="${esc(r.id)}" aria-label="Edit ${esc(r.title)}">${esc(r.title)}</button>${r.account ? ` <span class="pacct">${esc(r.account)}</span>` : ""}${r.labels.filter(l => l !== r.account).map(l => ` <span class="plabel">${esc(l)}</span>`).join("")}</td>
      <td class="pown"><input class="ownin" list="proj-owners" data-owner="${esc(r.id)}" value="${esc(r.owner)}" placeholder="unassigned" aria-label="Owner of ${esc(r.title)} (pick or type)" maxlength="80"></td>
      <td>${esc(R.PROJ_STATUS_WORD[r.status])}</td>
      <td class="ppct"><span class="pbar" aria-hidden="true"><i style="width:${r.percent}%"></i></span> <span class="mono">${r.percent}%</span></td>
      <td>${r.checklist ? `<span class="mono">${r.checklist.done}/${r.checklist.total}</span>` : ""}</td>
      <td class="pdue ${DUECLS[r.dueWord]}">${r.due ? `<span class="mono">${esc(R.dayLabel(r.due))}</span> ` : ""}<span class="dw">${esc(r.dueWord)}</span></td>
      <td>${r.priority === "urgent" ? '<span class="ppri urgent">Urgent</span>' : r.priority === "important" ? '<span class="ppri">Important</span>' : ""}</td></tr>`;
    el.innerHTML = pinnedHtml("projects") + `<div class="projhead"><div><h2>Projects <span class="faint" style="font-size:12px;font-weight:400">· source of truth · exports Planner-ready CSV, xlsx and Graph JSON</span></h2>
        <div class="projasof" role="status">Updated ${esc(when)} · ${esc(where)}</div></div>
      <div class="projtools"><label>Plan <select id="proj-plan">${planOpts}</select></label>
        <label>Owner <input id="proj-owner" list="proj-owners" value="${esc(S.projOwner)}" placeholder="anyone (or (unassigned))" aria-label="Filter by owner (pick or type)"></label>
        <label><input type="checkbox" id="proj-done"${S.projDone ? " checked" : ""}> Show completed</label></div></div>
      <div class="projtools projacts"><button class="btn" data-pact="addPlan">+ Plan</button>${plan ? `<button class="btn" data-pact="renamePlan">Rename plan</button><button class="btn" data-pact="deletePlan">Delete plan</button><button class="btn" data-pact="addBucket">+ Bucket</button><button class="btn" data-pact="addTask">+ Task</button><button class="btn" data-pact="togglePin" aria-pressed="${!!plan.pinned}">${plan.pinned ? "📌 Unpin from Front and center" : "📌 Pin to Front and center"}</button>` : '<span class="faint">Pick a plan to add buckets and tasks.</span>'}
        <span class="sep"></span><button class="btn" data-act="exportProjects">Export CSV</button><button class="btn" data-act="exportProjectsXlsx">Export xlsx</button><button class="btn" data-act="exportProjectsGraph">Export Graph JSON</button><button class="btn" data-act="printProjects">Print</button><button class="btn" data-act="importProjectJson">Import project JSON…</button>${imp}</div>
      ${dl}
      <div class="projsum" role="list">${[["Open", m.sum.total - m.sum.completed], ["Overdue", m.sum.overdue], ["Due today", m.sum.today], ["In progress", m.sum.inProgress], ["Unassigned", m.sum.unassigned]].map(([k, v]) => `<div class="psq" role="listitem"><b>${v}</b><span>${k}</span></div>`).join("")}</div>
      ${st0.rejects && st0.rejects.length ? `<details class="faint projrej"><summary>⚠ ${st0.rejects.length} item(s) skipped</summary>${st0.rejects.map(x => `<div>${esc(x)}</div>`).join("")}</details>` : ""}
      ${groups.map(g => `<section class="pgroup"><h3>${esc(g.p.name)} <span class="kb-pchip">Column: ${esc(kanbanColLabel(g.p))}</span> <span class="faint">›</span> ${esc(g.b.name)} <span class="faint">(${g.rows.length})</span>${g.b.id ? ` <button class="btn linkbtn" data-pact="addTask" data-plan="${esc(g.p.id)}" data-bucket="${esc(g.b.id)}">+ Task</button><button class="btn linkbtn" data-pact="renameBucket" data-plan="${esc(g.p.id)}" data-bucket="${esc(g.b.id)}">Rename</button><button class="btn linkbtn" data-pact="deleteBucket" data-plan="${esc(g.p.id)}" data-bucket="${esc(g.b.id)}">Delete</button>` : ""}</h3>
        ${g.rows.length ? `<table class="ptable"><thead><tr><th>Task</th><th>Owner</th><th>Status</th><th>Progress</th><th>Checklist</th><th>Due</th><th></th></tr></thead><tbody>${g.rows.map(row).join("")}</tbody></table>` : '<div class="faint" style="font-size:12px">No tasks.</div>'}</section>`).join("") || '<div class="faint" style="padding:10px">No tasks match.</div>'}
      <div class="faint projfoot">Exports are files only; nothing is sent to Planner or Microsoft Graph. No pricing or dollar figures in projects. Rev ${REV}</div>`;
  }
  // ---- task editor ----
  function taskEditor(planId, task) {
    closeTaskEditor();
    const p = S.projStore.plans.find(x => x.id === planId), t = task ? JSON.parse(JSON.stringify(task)) : { id: projUid("T"), title: "", bucketId: (p.buckets[0] || {}).id || null, assignees: [], status: "notStarted", percent: 0, start: null, due: null, priority: "medium", labels: [], notes: "", account: null, checklist: [] };
    const d = document.createElement("div"); d.id = "projdlg"; d.className = "overlay open"; let nbTyped = "";   // 00.11.002: kept across redraws
    const was = task ? { status: task.status, percent: task.percent } : null;
    const ck = () => t.checklist.map((c, i) => `<li><label><input type="checkbox" data-ck="${i}"${c.done ? " checked" : ""}> ${esc(c.title)}</label> <button class="btn linkbtn" data-ckdel="${i}" aria-label="Remove ${esc(c.title)}">✕</button></li>`).join("");
    const draw = () => { d.innerHTML = `<div class="dlg projdlg" role="dialog" aria-modal="true" aria-labelledby="pd-h" tabindex="-1"><h3 id="pd-h">${task ? "Edit task" : "New task"} · ${esc(p.name)}</h3>
      <label>Title <input id="pd-title" value="${esc(t.title)}" maxlength="255"></label>
      <div class="pdrow"><label>Bucket <select id="pd-bucket">${p.buckets.map(b => `<option value="${esc(b.id)}"${b.id === t.bucketId ? " selected" : ""}>${esc(b.name)}</option>`).join("")}</select></label>
        <label>Owner <input id="pd-owner" list="proj-owners" value="${esc(t.assignees.join(", "))}" placeholder="pick or type"></label></div>
      <div class="pdrow"><label>Status <select id="pd-status">${R.PROJ_STATUS.map(s2 => `<option value="${s2}"${s2 === t.status ? " selected" : ""}>${R.PROJ_STATUS_WORD[s2]}</option>`).join("")}</select></label>
        <label>Progress % <input id="pd-pct" type="number" min="0" max="100" value="${t.percent}"></label>
        <label>Priority <select id="pd-pri">${["urgent", "important", "medium", "low"].map(x => `<option value="${x}"${x === t.priority ? " selected" : ""}>${x[0].toUpperCase() + x.slice(1)}</option>`).join("")}</select></label></div>
      <div class="pdrow"><label>Start <input id="pd-start" type="date" value="${t.start || ""}"></label><label>Due <input id="pd-due" type="date" value="${t.due || ""}"></label></div>
      <label>Labels (comma-separated) <input id="pd-labels" value="${esc(t.labels.join(", "))}"></label>
      <label>Account <input id="pd-acct" value="${esc(t.account || "")}"></label>
      <label>Notes <textarea id="pd-notes" rows="3" maxlength="2000">${esc(t.notes || "")}</textarea></label>
      <div><b>Checklist</b> <span class="faint">(${t.checklist.filter(c => c.done).length}/${t.checklist.length})</span><ul class="pdck">${ck()}</ul><input id="pd-cknew" placeholder="Add a checklist item, Enter" maxlength="100"></div>
      ${S.projExample ? "" : `<label>Note for notebook (optional) <textarea id="pd-nbnote" rows="2" maxlength="600" placeholder="Goes to the notebook Outbox, checked; you pick before sending">${esc(nbTyped)}</textarea></label>`}
      <div id="pd-err" class="danger" role="alert"></div>
      <div class="pdbtns"><button class="btn" id="pd-save">Save</button><button class="btn" id="pd-cancel">Cancel</button>${task ? '<button class="btn dangerbtn" id="pd-del">Delete task</button>' : ""}</div></div>`; };
    const read = () => { const v = id => d.querySelector(id).value; const nbn = d.querySelector("#pd-nbnote"); if (nbn) nbTyped = nbn.value;
      Object.assign(t, { title: v("#pd-title"), bucketId: v("#pd-bucket") || null, assignees: v("#pd-owner").split(/[,;]/).map(x => x.trim()).filter(Boolean), status: v("#pd-status"), percent: Number(v("#pd-pct")),
        priority: v("#pd-pri"), start: v("#pd-start") || null, due: v("#pd-due") || null, labels: v("#pd-labels").split(",").map(x => x.trim()).filter(Boolean), account: v("#pd-acct").trim() || null, notes: v("#pd-notes") }); };
    draw(); document.body.appendChild(d); d.querySelector("#pd-title").focus();
    d.addEventListener("change", e => { const i = e.target.dataset.ck; if (i != null) { read(); t.checklist[+i].done = e.target.checked; draw(); } });
    d.addEventListener("keydown", e => { if (e.target.id === "pd-cknew" && e.key === "Enter") { e.preventDefault(); const x = e.target.value.trim(); if (!x) return; read(); t.checklist.push({ id: projUid("C"), title: x, done: false }); draw(); d.querySelector("#pd-cknew").focus(); } });
    d.addEventListener("click", async e => {
      if (e.target.dataset.ckdel != null) { read(); t.checklist.splice(+e.target.dataset.ckdel, 1); draw(); return; }
      if (e.target.id === "pd-cancel" || e.target === d) return closeTaskEditor();
      if (e.target.id === "pd-del") { if (!confirm("Delete this task?")) return; projOps.deleteTask(t.id); closeTaskEditor(); toast("Task deleted."); return; }
      if (e.target.id === "pd-save") { read(); const err = await projOps.saveTask(planId, t); if (err === "conflict") { closeTaskEditor(); return; } if (err) { d.querySelector("#pd-err").textContent = "⚠ " + err; return; }
        if (!S.projExample) { const ch = !was ? "added" : was.status !== t.status ? (R.PROJ_STATUS_WORD[t.status] || t.status) + (t.status === "inProgress" ? ` (${t.percent}%)` : "") : was.percent !== t.percent ? `${t.percent}% done` : null;
          noteForNotebook("project", `${p.name} › ${t.title}`, nbTyped, ch ? (ch === "added" ? "task added" : "now " + ch) : null); }   // 00.11.002 (1C)
        closeTaskEditor(); toast("Task saved."); }
    });
  }
  function closeTaskEditor() { const d = $("#projdlg"); if (d) d.remove(); }
  function projectsChange(e) {
    const t = e.target; if (!t.closest || !t.closest("#view-projects")) return false;
    if (t.id === "proj-plan") { S.projPlan = t.value; render(); return true; }
    if (t.id === "proj-owner") { S.projOwner = t.value.trim(); render(); return true; }
    if (t.id === "proj-done") { S.projDone = t.checked; render(); return true; }
    if (t.dataset.owner) { setOwner(t.dataset.owner, t.value); return true; }
    return false;
  }
  function projectsClick(e) {
    const ed2 = e.target.closest("[data-pedit]"); if (ed2) { const f = findTask(ed2.dataset.pedit); if (f) taskEditor(f.p.id, f.t); return true; }
    const b = e.target.closest("[data-pact]"); if (!b) return false;
    const a = b.dataset.pact, plan = b.dataset.plan ? S.projStore.plans.find(x => x.id === b.dataset.plan) : curPlan(), say = err => { if (err) toast("⚠ " + err); };
    if (a === "addPlan") { const n = prompt("New plan name"); if (n != null) say(projOps.addPlan(n)); }
    else if (a === "renamePlan" && plan) { const n = prompt("Rename plan", plan.name); if (n != null) say(projOps.renamePlan(plan.id, n)); }
    else if (a === "deletePlan" && plan) { if (confirm(`Delete the plan "${plan.name}" and its ${plan.tasks.length} task(s)?`)) say(projOps.deletePlan(plan.id)); }
    else if (a === "addBucket" && plan) { const n = prompt("New bucket name"); if (n != null) say(projOps.addBucket(plan.id, n)); }
    else if (a === "renameBucket") { const bk = plan.buckets.find(x => x.id === b.dataset.bucket), n = prompt("Rename bucket", bk.name); if (n != null) say(projOps.renameBucket(plan.id, bk.id, n)); }
    else if (a === "deleteBucket") { if (confirm("Delete this bucket?")) say(projOps.deleteBucket(plan.id, b.dataset.bucket)); }
    else if (a === "togglePin" && plan) say(projOps.setPinned(plan.id, !plan.pinned));
    else if (a === "addTask" && plan) { taskEditor(plan.id, null); if (b.dataset.bucket) { $("#pd-bucket").value = b.dataset.bucket; } }
    return true;
  }
  function exportProjects(kind) {
    if (!S.projStore || !S.projStore.plans.length) { toast("No projects to export yet."); return; }
    const word = kind === "xlsx" ? "Excel (xlsx)" : kind === "graph" ? "Graph JSON" : "CSV";
    if (S.vault && S.vault.kr && !confirm(`This saves your projects unencrypted (${word}) to Downloads. Continue?`)) return;
    const planId = S.projPlan || null, base = `dash-projects-${S.today}`;
    let blob, name;
    try {
      if (kind === "xlsx") { blob = new Blob([R.plannerXlsx(S.projStore, planId, S.today).bytes], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }); name = base + ".xlsx"; }
      else if (kind === "graph") { blob = new Blob([JSON.stringify(R.plannerGraph(S.projStore, planId), null, 1)], { type: "application/json" }); name = base + "-graph.json"; }
      else { blob = new Blob([R.plannerCSV(S.projStore, planId, S.today)], { type: "text/csv" }); name = base + ".csv"; }
    } catch (e) { toast(e.message || String(e)); return; }
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    toast(`Exported ${word}: ${name}`);
  }
  async function importPlanner() {
    if (!S.projFeed) { toast("No Planner export (projects.json.enc) found."); return; }
    if (S.projExample) { toast("Load your real data first."); return; }
    if (await rejectIfNewerProj("projects")) return;
    const r = R.storeFromFeed(S.projFeed, S.projStore, new Date().toISOString()); S.projStore = R.readStore(r.store); S.projPlan = "";
    const saved = await saveStore({ surface: "projects" });
    if (saved && saved.ok) toast(`Imported ${r.added} task(s) from the Planner export.`);
  }
  // ---- 00.08.000 Front and center strip (pinned plans) and File → Import project JSON… ----
  function pinnedHtml(where) {
    const st = R.pinnedStrip(S.projStore, S.today); if (!st.length) return "";
    const n = st.reduce((a, x) => a + x.open, 0);
    const row = t => `<div class="fcrow" role="listitem"><span class="pdue ${DUECLS[t.dueWord] || ""}"><span class="dw">${esc(t.dueWord)}</span>${t.due ? ` · ${esc(R.dayLabel(t.due))}` : ""}</span>
      <button class="tlink" data-pinedit="${esc(t.id)}" aria-label="Edit ${esc(t.title)}">${esc(t.title)}</button><span class="fcb faint">${esc(t.bucket)}${t.assignees.length ? " · " + esc(t.assignees.join(", ")) : ""}</span>
      <span class="mono faint">${esc(R.PROJ_STATUS_WORD[t.status])}${t.checklist.length ? ` · ${t.checklist.filter(c => c.done).length}/${t.checklist.length}` : ""}</span></div>`;
    return `<section class="fcstrip" id="fc-${where}" aria-labelledby="fch-${where}"><h2 class="fch" id="fch-${where}">📌 Front and center <span class="badge" aria-label="${n} open task${n === 1 ? "" : "s"}">${n}</span><span class="faint fcnote">pinned until every task is completed</span></h2>
      ${st.map(p => `<div class="fcplan"><div class="fcpn">${esc(p.name)} <span class="faint">· ${p.open} open of ${p.total}${p.overdue ? ` · <span class="fcover">${p.overdue} overdue</span>` : ""}</span></div><div role="list">${p.tasks.map(row).join("")}</div></div>`).join("")}</section>`;
  }
  async function importProjectJson(name, text) {
    if (S.projExample || (S.snap && S.snap.example)) { toast("⚠ Load your real data first: a project file is never mixed with EXAMPLE DATA. Nothing was imported."); return; }   // X1
    if (!canSaveToFolder()) { toast("⚠ Import project JSON needs an encrypted, unlocked Data folder (File → Encryption…), so the projects are never kept unencrypted. Nothing was imported."); return; }
    if (text.length > R.IMPORT_MAX) { toast(`⚠ ${name} is too large to be a project file. Nothing was imported.`); return; }
    let raw; try { raw = JSON.parse(text); } catch (e) { toast(`⚠ ${name} is not valid JSON. Nothing was imported.`); return; }
    let r; try { r = R.importProjectFile(raw, S.projStore, new Date().toISOString()); } catch (e) { toast(`⚠ ${name}: ${e.message}. Nothing was imported.`); return; }
    S.importRejects = r.rejects;
    if (r.rejects.length) { toast(`⚠ ${name}: nothing imported, ${r.rejects.length} problem(s): ${r.rejects.slice(0, 3).join("; ")}${r.rejects.length > 3 ? "; …" : ""}`); return; }
    if (await rejectIfNewerProj("projects")) return;
    S.projStore = R.readStore(r.store); S.projPlan = r.planIds.length === 1 ? r.planIds[0] : "";
    const saved = await saveStore({ surface: "projects" });
    if (saved && saved.ok) toast(`Imported ${r.added} task(s) from ${name}${r.skipped ? `; ${r.skipped} already here, kept as they are` : ""}. Saved encrypted. ${name} itself is not encrypted: delete it now.`);
  }
  // ---------- 00.09.000 Accounts: strategic account plans (read-only), contacts, open loops into Projects ----------
  // Plan rev 3 decisions: account plans are read-only here (they change in the notebook, then are imported again); open loops go into
  // Projects automatically, never twice; contacts are imported encrypted and email and phone are never printed; one account first.
  // Stored only as accounts-store.json.enc and contacts.json.enc (and the SECRET IndexedDB keys accountsStore and contacts).
  Object.assign(S, { accStore: null, contacts: null, accLoaded: false, accExample: false, accSel: "", accTier: "", accQ: "", accRejects: [] });
  const TIERW = { key: "Key", prospect: "Prospect", watch: "Watch" };
  const tierChip = t => `<span class="tierchip t-${esc(t)}">${esc(TIERW[t] || t)}</span>`;
  const unv = on => on ? ` <span class="unv" title="unverified">unverified</span>` : "";
  const dd = d => d && d !== "unknown" ? esc(R.dayLabel(d)) : esc(d || "—");
  async function saveAccounts(which) {
    if (S.accExample) { render(); return; }
    const o = which === "contacts" ? S.contacts : S.accStore; if (!o) return;
    const key = which === "contacts" ? "contacts" : "accountsStore", name = which === "contacts" ? CONTACTS_NAME : ACC_NAME, purpose = which === "contacts" ? "contacts" : "accstore";
    const body = which === "contacts" ? { schema_version: 1, updated_at: o.updated_at, contacts: o.contacts } : { schema_version: 1, updated_at: o.updated_at, accounts: o.accounts };
    track(DB.set(key, body));
    if (canSaveToFolder()) await track(storeWrite(which === "contacts" ? "contacts" : "accounts", () => writeVerified(name + ".enc", purpose, JSON.stringify(body))));
    render();
  }
  function importRefused(what) {
    if (S.accExample || S.projExample || (S.snap && S.snap.example)) { toast(`⚠ Load your real data first: ${what} is never mixed with EXAMPLE DATA. Nothing was imported.`); return true; }
    if (!canSaveToFolder()) { toast(`⚠ ${what} needs an encrypted, unlocked Data folder (File → Encryption…), so it is never kept unencrypted. Nothing was imported.`); return true; }
    return false;
  }
  async function importAccountFiles(files) {
    if (importRefused("Importing account plans")) return null;
    if (await rejectIfNewerProj("accounts")) return null;
    const now = new Date().toISOString(), r = A.importAccounts(files, S.accStore, now);
    S.accRejects = r.rejects;
    if (r.rejects.length) { toast(`⚠ Nothing imported, ${r.rejects.length} problem(s): ${r.rejects.slice(0, 3).join("; ")}${r.rejects.length > 3 ? "; …" : ""}`); render(); return r; }
    let ps = S.projStore, created = 0, linked = 0, updated = 0, asks = 0;
    // The previous import's loop links (plus prompts still waiting for a choice) tell which loops left in this import.
    // Decision: ask first before treating a reworded loop as the same task, and before treating a repeated loop with a later date
    // as the same (completed) task: both only come back as prompts (Possible rename, Repeated loop).
    r.slugs.forEach(sl => { const a = r.store.accounts.find(x => x.slug === sl), old = S.accStore && S.accStore.accounts.find(x => x.slug === sl);
      const prev = Object.assign({}, old && old.loopRefs); ((old && old.pendingRenames) || []).forEach(q => { prev[q.oldLoopId || "pending-" + q.taskId] = q.taskId; });
      const s = A.syncLoops(a, ps, now, prev, { rename: "confirm" }); ps = s.projStore; created += s.created; linked += s.linked; updated += s.updated; a.loopRefs = s.refs; a.pendingRenames = s.renames; asks += s.renames.length; });
    const chk = R.readStore(ps);
    if (chk.rejects.length) { toast(`⚠ Nothing imported: an open loop would not save in Projects (${chk.rejects[0]}).`); return r; }
    if (await rejectIfNewerProj("accounts")) return r;
    S.accStore = r.store; if (r.slugs.length === 1) S.accSel = r.slugs[0];
    if (created || updated || linked || !S.projStore) {
      S.projStore = chk;
      const saved = await saveStore({ surface: "accounts" });
      if (!saved || !saved.ok) return r;
    }
    saveAccounts("accounts");
    toast(`Imported ${r.slugs.length} account plan(s) (${r.added} new, ${r.changed} changed, ${r.same} unchanged). Open loops: ${created} added to Projects, ${linked} already there${asks ? `, ${asks} possible rename(s) or repeated loop(s): choose Same task or New task on the Accounts tab` : ""}. Saved encrypted. Delete the plain .md copies you picked if they aren't in your notebook.`);
    return r;
  }
  function importContactsFile(name, text) {
    if (importRefused("Importing contacts")) return null;
    let r; try { r = A.parseContactsCSV(text, new Date().toISOString()); } catch (e) { toast(`⚠ ${name}: ${e.message}. Nothing was imported.`); return null; }
    S.contacts = { schema_version: 1, updated_at: r.updated_at, contacts: r.contacts }; saveAccounts("contacts");
    toast(`Imported ${r.contacts.length} contact(s)${r.rejects.length ? `; ${r.rejects.length} row(s) skipped (pricing)` : ""}. Saved encrypted; email and phone show only on screen behind "contact" and are never printed. Delete the plain CSV you picked.`);
    return r;
  }
  function accountsModel() {
    const q = S.accQ.trim().toLowerCase();
    const list = A.listOrder(S.accStore, S.today, S.projStore).filter(x => (!S.accTier || x.a.tier === S.accTier) && (!q || x.a.account.toLowerCase().includes(q)));
    return { list, sel: list.find(x => x.a.slug === S.accSel) || list[0] || null };
  }
  function findTaskById(id) { return id && S.projStore ? S.projStore.plans.reduce((f, p) => f || p.tasks.find(q => q.id === id), null) : null; }
  function accPage(x, print) {
    const a = x.a, ts = x.ts, link = A.findNextMove(a, S.projStore);
    const top = x.moveOver ? `<b class="c-over">Next move overdue</b>` : ts.overdue ? `<b class="c-over">Touch overdue ${ts.days} d</b>` : ts.due ? `Next touch ${dd(ts.due)}` : "";
    const li = arr => arr.length ? `<ul>${arr.map(i => `<li${i.unverified ? ' class="unvli"' : ""}>${esc(i.text)}${unv(i.unverified)}</li>`).join("")}</ul>` : `<p class="faint">Nothing listed.</p>`;
    const sec = (n, body) => `<section class="accsec"><h3>${esc(A.SECTION_TITLES[n - 1].replace(/^(\d)\./, "$1."))}</h3>${body}</section>`;
    const people = a.stakeholders.map(s => { const m = A.matchContacts(s, S.contacts);
      const ci = m.map(c => c.contact ? `<div class="faint ctl">${esc(c.name)} · ${esc(c.contact.title || "")}${c.contact.last_touch ? ` · contacts last touch ${dd(c.contact.last_touch)}` : ""}${print ? "" : ` <details class="ctd noprint"><summary>contact</summary><span class="mono">${esc(c.contact.email || "no email")}</span>${c.contact.phone ? ` · <span class="mono">${esc(c.contact.phone)}</span>` : ""}</details>`}</div>` : c.candidates > 1 ? `<div class="faint">${esc(c.name)}: ${c.candidates} possible matches</div>` : "").join("");
      return `<tr${s.unverified ? ' class="unvrow"' : ""}><td><b>${esc(s.name)}</b>${unv(s.unverified)}${ci}</td><td>${esc(s.orgName)}</td><td>${esc(s.role)}</td><td class="inf-${esc(s.influence.toLowerCase())}">${esc(s.influence)}</td><td class="sen-${esc(s.sentiment.toLowerCase())}">${esc(s.sentiment)}</td><td>${dd(s.last_touch)}</td><td>${esc(s.notes)}</td></tr>`; }).join("");
    const opps = a.opportunities.map(o => `<tr${o.unverified ? ' class="unvrow"' : ""}><td>${esc(o.name)}${unv(o.unverified)}</td><td><span class="stage">${esc(o.stage)}</span></td><td>${esc(o.next_step)}</td><td>${dd(o.next_step_date)}</td></tr>`).join("");
    const tt = o => o ? `${dd(o.date)} · ${esc(o.type)} · ${esc(o.with)}` : "—";
    const nm = a.next_move, t = link && link.t;
    const nmHtml = nm ? `<div class="kv"><span>Action</span><b>${esc(nm.action)}${unv(nm.unverified)}</b><span>Owner</span><span>${esc(t ? t.assignees.join(", ") || nm.owner : nm.owner)}</span><span>Due</span><span class="${(t ? t.due : nm.due) < S.today && !(t && t.status === "completed") ? "c-over" : ""}">${dd(t ? t.due : nm.due)}</span>
      <span>Projects</span><span>${t ? `linked to task <span class="mono">${esc(t.id)}</span> · ${esc(R.PROJ_STATUS_WORD[t.status])}${t.due !== nm.due ? ` <span class="warnt">file says due ${esc(R.dayLabel(nm.due))}</span>` : ""}${print ? "" : ` <button class="linkbtn noprint" data-accgo-task="${esc(t.id)}">open in Projects</button>`}` : link && link.missing ? `<span class="warnt">task_id ${esc(link.missing)} is not in Projects</span>` : print ? "not in Projects yet" : `<button class="btn noprint" data-accmove="${esc(a.slug)}">Create Projects task</button>`}</span></div>` : "<p class='faint'>No next move.</p>";
    const loops = a.open_loops.map(l => { const tk = findTaskById((a.loopRefs || {})[l.id]), pq = (a.pendingRenames || []).find(q => q.loopId === l.id);
      return `<li>${esc(l.item)}${unv(l.unverified)} <span class="faint">· ${esc(l.bucket)} · ${dd(l.next_date)}</span> ${pq && pq.kind === "recur" ? `<span class="warnt">repeated loop: waiting for your choice</span>` : pq ? `<span class="warnt">possible rename: waiting for your choice</span>` : tk ? `<span class="faint">· Projects: ${esc(R.PROJ_STATUS_WORD[tk.status])}</span>` : `<span class="warnt">not in Projects</span>`}</li>`; }).join("");
    const live = new Set(a.open_loops.map(l => "loop:" + l.id)), plan = S.projStore && S.projStore.plans.find(p => p.id === A.accPlanId(a.slug)), refd = new Set(Object.values(a.loopRefs || {}));
    const gone = plan ? plan.tasks.filter(tk => tk.labels.some(lb => lb.startsWith("loop:")) && !tk.labels.some(lb => live.has(lb)) && !refd.has(tk.id)) : [];
    const goneHtml = gone.length ? `<p class="faint">Tasks whose loop is no longer in the file (kept in Projects): ${gone.map(tk => `<span class="mono">${esc(tk.title)}</span> (${esc(R.PROJ_STATUS_WORD[tk.status])})`).join(", ")}</p>` : "";
    return `<article class="accpage">
      <header class="acchead"><div><h2>${esc(a.account)} ${tierChip(a.tier)}${revChip(a.account, a.slug)} <span class="badge">${esc(a.status)}</span></h2><div class="faint">${esc(a.segment)} · ${esc(a.region)} · updated ${dd(a.last_updated)} · ${esc(a.confidential)}${a.unverified_found ? ` · <span class="unv">${a.unverified_found} unverified</span>` : ""}</div></div><div class="acctop">${top}</div></header>
      ${sec(1, li(a.happening))}
      ${sec(2, `<table class="acctab"><thead><tr><th>Name</th><th>Org</th><th>Role</th><th>Influence</th><th>Sentiment</th><th>Last touch</th><th>Notes</th></tr></thead><tbody>${people}</tbody></table>`)}
      ${sec(3, li(a.goals))}
      ${sec(4, a.opportunities.length ? `<table class="acctab"><thead><tr><th>Opportunity</th><th>Stage</th><th>Next step</th><th>Next step date</th></tr></thead><tbody>${opps}</tbody></table>` : `<p class="faint">No opportunities listed.</p>`)}
      ${sec(5, `<div class="kv"><span>Last touch</span><span>${tt(a.last_touch)}</span><span>Next touch</span><span class="${ts.overdue ? "c-over" : ""}">${tt(a.next_touch)}${ts.overdue ? ` · ${ts.days} d overdue` : ""}</span><span>Cadence</span><span>${esc(a.touch_cadence)}${ts.byCadence ? ` · by cadence ${dd(ts.byCadence)}` : ""}</span></div>`)}
      ${sec(6, nmHtml)}
      <section class="accsec"><h3>Open loops <span class="faint">in Projects plan “Accounts – ${esc(a.account)}”</span></h3>${loops ? `<ul>${loops}</ul>` : `<p class="faint">No open loops.</p>`}${goneHtml}</section>
      ${accEventsHtml(a.slug)}
      <section class="accsec"><h3>Sources &amp; unverified items</h3>${a.sources.length ? `<ul>${a.sources.map(s => `<li class="mono">${esc(s)}</li>`).join("")}</ul>` : ""}${li(a.unverified_items)}</section>
      ${print ? `<footer class="accfoot"><b>Confidential: ${esc(a.confidential)}</b> · ${esc(a.account)} · account plan, read-only copy · Rev ${REV}</footer>` : ""}
    </article>`;
  }
  function renderAccounts() {
    const el = $("#view-accounts"); if (!el) return;
    const where = S.accExample ? "EXAMPLE DATA · fictional accounts" : S.vault && S.vault.kr && !S.vault.key ? "🔒 locked" : canSaveToFolder() ? "saved encrypted" : "import needs an encrypted, unlocked Data folder";
    const tools = `<button class="btn" data-act="importAccounts">Import account plans (.md)…</button> <button class="btn" data-act="importContacts">Import contacts (CSV)…</button> <button class="btn" data-act="printAccounts">Print</button>`;
    const asks = [].concat(...(S.accStore ? S.accStore.accounts : []).map(a => (a.pendingRenames || []).map(q => [a, q])));
    const btns = (a, q, same) => `<button class="btn" data-accren="${esc(a.slug)}" data-loop="${esc(q.loopId)}" data-ch="same">${same}</button> <button class="btn" data-accren="${esc(a.slug)}" data-loop="${esc(q.loopId)}" data-ch="new">New task</button>`;
    const askRow = ([a, q]) => q.kind === "recur"
      ? `<div class="askrow askrecur" data-askloop="${esc(q.loopId)}"><b>${esc(a.account)}</b> · ${esc(q.bucket)}<div>Completed task: <span class="mono">${esc(q.from)}</span> (${esc(q.taskDate || "no date")})</div><div>Loop again, dated <span class="mono">${esc(q.loopDate || "")}</span>: <span class="mono">${esc(q.to)}</span></div>${btns(a, q, "Same task (reopen)")}</div>`
      : `<div class="askrow" data-askloop="${esc(q.loopId)}"><b>${esc(a.account)}</b> · ${esc(q.bucket)}<div>Old task: <span class="mono">${esc(q.from)}</span></div><div>New loop: <span class="mono">${esc(q.to)}</span></div>${btns(a, q, "Same task")}</div>`;
    const asksR = asks.filter(x => x[1].kind !== "recur"), asksC = asks.filter(x => x[1].kind === "recur");
    const ask = asks.length && !S.accExample ? `${asksR.length ? `<section class="accask" role="region" aria-labelledby="accask-h"><h3 id="accask-h">Possible rename <span class="badge">${asksR.length}</span> <span class="faint">a loop was reworded or moved; nothing is merged until you choose</span></h3>${asksR.map(askRow).join("")}</section>` : ""}${asksC.length ? `<section class="accask accrecur" role="region" aria-labelledby="accrec-h"><h3 id="accrec-h">Repeated loop <span class="badge">${asksC.length}</span> <span class="faint">a loop matches a completed task but has a later date; nothing is linked until you choose</span></h3>${asksC.map(askRow).join("")}</section>` : ""}` : "";
    const rej = S.accRejects && S.accRejects.length ? `<div class="projrej" role="alert"><b>Last import refused:</b><ul>${S.accRejects.slice(0, 12).map(x => `<li class="mono">${esc(x)}</li>`).join("")}</ul></div>` : "";
    if (!S.accStore || !S.accStore.accounts.length) { el.innerHTML = `<div class="projempty"><h2>Accounts</h2><p>No account plans yet. Account plans are Markdown files kept in the notebook (one per account, schema v1). They are read-only here: change them in the notebook, then import again. Open loops go into Projects automatically.</p>${tools}<p class="faint">${esc(where)}</p>${rej}</div>`; return; }
    const m = accountsModel();
    const counts = { all: S.accStore.accounts.length }; A.TIERS.forEach(t => counts[t] = S.accStore.accounts.filter(a => a.tier === t).length);
    const hasRev = !!(DASH.revenue && DASH.revenue.current());
    const accBtn = x => `<button class="accli${m.sel && m.sel.a.slug === x.a.slug ? " sel" : ""}${hasRev ? " accli3" : ""}" data-accsel="${esc(x.a.slug)}" aria-pressed="${!!(m.sel && m.sel.a.slug === x.a.slug)}">${hasRev ? `<span class="accn"><b>${esc(x.a.account)}</b>${x.moveOver || x.ts.overdue ? ` <span class="c-over">● overdue</span>` : ""}${x.a.unverified_found ? ` <span class="unv">${x.a.unverified_found}</span>` : ""}</span><span class="accrel">${tierChip(x.a.tier)}</span><span class="accrev">${revChip(x.a.account, x.a.slug)}</span>` : `<b>${esc(x.a.account)}</b> ${tierChip(x.a.tier)}${x.moveOver || x.ts.overdue ? ` <span class="c-over">● overdue</span>` : ""}${x.a.unverified_found ? ` <span class="unv">${x.a.unverified_found}</span>` : ""}`}</button>`;
    const list = (hasRev ? `<div class="acclhead" role="row"><span>Account</span><span>Relationship</span><span>Revenue tier</span></div>` : "") + m.list.map(accBtn).join("");
    const all = A.listOrder(S.accStore, S.today, S.projStore);
    el.innerHTML = `<div class="acctools projtools"><h2>Accounts</h2><label>Tier <select id="acc-tier"><option value="">All (${counts.all})</option>${A.TIERS.map(t => `<option value="${t}"${S.accTier === t ? " selected" : ""}>${TIERW[t]} (${counts[t]})</option>`).join("")}</select></label> <input id="acc-q" placeholder="Find account" value="${esc(S.accQ)}" aria-label="Find account"> ${tools} <span class="faint projasof">${esc(where)} · contacts: ${S.contacts ? S.contacts.contacts.length : 0}</span></div>${rej}
${ask}
      <div class="accwrap${hasRev ? " has-rev" : ""}"><nav class="acclist" aria-label="Accounts">${m.list.length ? list : `<p class="faint">No accounts match.</p>`}</nav><div class="accmain">${m.sel ? accPage(m.sel, false) : ""}</div></div>
      <div class="accprint" aria-hidden="true">${all.map(x => accPage(x, true)).join("")}</div>
      <div class="faint projfoot">Read-only: account plans change in the notebook, then File → Import account plans. No pricing or dollar figures. Rev ${REV}</div>`;
  }
  function accFocusHtml() {
    const rows = A.focusTouches(S.accStore, S.today, S.projStore), np = S.accExample ? 0 : A.pendingPrompts(S.accStore); if (!rows.length && !np) return "";
    const first = np ? (S.accStore.accounts.find(a => (a.pendingRenames || []).length) || {}).slug || "" : "";
    const pend = np ? `<div class="accpend"><button class="linkbtn" data-accgo="${esc(first)}">${np} import prompt${np === 1 ? "" : "s"} waiting for your choice</button> <span class="faint">on the Accounts tab</span></div>` : "";
    return `<section class="accfocus" aria-labelledby="accf-h"><h2 id="accf-h">🤝 Account touches <span class="badge">${rows.length}</span> <span class="faint fcnote">from account plans · cadence and next moves</span></h2>${pend}<div role="list">${rows.slice(0, 8).map(r => `<div role="listitem" class="accfrow"><button class="linkbtn" data-accgo="${esc(r.slug)}">${esc(r.account)}</button> ${tierChip(r.tier)} · ${esc(r.what)} · <span class="${r.due < S.today ? "c-over" : ""}">${r.due < S.today ? r.days + " d overdue" : "due today"}</span></div>`).join("")}${rows.length > 8 ? `<div class="faint">+${rows.length - 8} more on the Accounts tab</div>` : ""}</div></section>`;
  }
  function accountsClick(e) {
    const go = e.target.closest && e.target.closest("[data-accgo]"); if (go) { S.accSel = go.dataset.accgo; setView("accounts"); return true; }
    const s = e.target.closest && e.target.closest("[data-accsel]"); if (s) { S.accSel = s.dataset.accsel; render(); return true; }
    const gt = e.target.closest && e.target.closest("[data-accgo-task]"); if (gt) { const f = findTask(gt.dataset.accgoTask); if (f) { S.projPlan = f.p.id; setView("projects"); taskEditor(f.p.id, f.t); } return true; }
    const rn = e.target.closest && e.target.closest("[data-accren]"); if (rn) { renameChoice(rn.dataset.accren, rn.dataset.loop, rn.dataset.ch); return true; }
    const mv = e.target.closest && e.target.closest("[data-accmove]"); if (mv) { const a = S.accStore && S.accStore.accounts.find(x => x.slug === mv.dataset.accmove); if (!a) return true;
      (async () => { if (await rejectIfNewerProj("accounts")) return; const r = A.createNextMove(a, S.projStore, new Date().toISOString()); if (r.created) { const chk = R.readStore(r.projStore); if (chk.rejects.length) { toast("⚠ Could not create the task: " + chk.rejects[0]); return; } S.projStore = chk; const saved = await saveStore({ surface: "accounts" }); if (saved && saved.ok) toast("Created the next move in Projects. Projects owns its owner, due date and status from now on."); } })(); return true; }
    return false;
  }
  async function renameChoice(slug, loopId, choice) {
    const a = S.accStore && S.accStore.accounts.find(x => x.slug === slug), q = a && (a.pendingRenames || []).find(x => x.loopId === loopId); if (!q) return false;
    let r; try { r = A.resolveRename(a, S.projStore, q, choice, new Date().toISOString()); } catch (e) { toast("⚠ " + e.message); return false; }
    const chk = R.readStore(r.projStore); if (chk.rejects.length) { toast("⚠ Could not save the task: " + chk.rejects[0]); return false; }
    if (await rejectIfNewerProj("accounts")) return false;
    S.projStore = chk; a.loopRefs = Object.assign({}, a.loopRefs, { [loopId]: r.taskId }); a.pendingRenames = a.pendingRenames.filter(x => x !== q);
    S.accStore.updated_at = new Date().toISOString();
    const saved = await saveStore({ surface: "accounts" });
    if (!saved || !saved.ok) return false;
    saveAccounts("accounts");
    if (q.kind === "recur") toast(choice === "same" ? "Same task: the completed task was reopened with the loop's new date." : "New task made for the repeated loop; the completed task is left as it is.");
    else toast(choice === "same" ? "Same task: the title was updated; the old title is kept in the task's notes." : "New task made; the old task is left as it is.");
    return true;
  }
  function accountsChange(e) {
    const t = e.target; if (!t || t.id !== "acc-tier") return false;
    S.accTier = t.value; render(); return true;
  }
  function useFeeds(feeds) {
    retryUnsynced();   // 00.11.002 (QA M1)
    if (S.projDirty && canSaveToFolder() && S.projStore && !S.projExample) { S.projDirty = false; saveStore(); }   // edits made while locked are saved once unlocked
    if (S.snap && S.snap.example) return;
    if (feeds.calendar && (!S.calFeed || S.calExample || Date.parse(feeds.calendar.generated_at) >= Date.parse(S.calFeed.generatedAt))) { S.calFeed = R.readCalendar(feeds.calendar); S.calExample = false; track(DB.set("calendarSnap", feeds.calendar)); }
    if (feeds.projects && (!S.projFeed || S.projExample || Date.parse(feeds.projects.generated_at) >= Date.parse(S.projFeed.generatedAt))) { S.projFeed = R.readProjects(feeds.projects); S.projExample = false; track(DB.set("projectsFeed", feeds.projects)); }
    if (feeds.projstore && (!S.projStore || S.projExample || Date.parse(feeds.projstore.updated_at) > Date.parse(S.projStore.updated_at))) { S.projStore = R.readStore(feeds.projstore); S.projExample = false; rememberProjBase(S.projStore); Promise.resolve(track(DB.set("projectsStore", feeds.projstore))).then(() => broadcastKanban()); }
    else if (feeds.projstore && S.projStore && !S.projExample && Date.parse(S.projStore.updated_at) > Date.parse(feeds.projstore.updated_at)) S.projDirty = true;   // 00.11.001: edits cached here but never saved (e.g. a refused hub write) are saved again on their own
    if (feeds.accstore && (!S.accStore || S.accExample || Date.parse(feeds.accstore.updated_at) > Date.parse(S.accStore.updated_at))) { S.accStore = A.readAccStore(feeds.accstore); S.accExample = false; track(DB.set("accountsStore", feeds.accstore)); }
    if (feeds.contacts && (!S.contacts || S.accExample || Date.parse(feeds.contacts.updated_at) > Date.parse(S.contacts.updated_at))) { S.contacts = A.readContacts(feeds.contacts); track(DB.set("contacts", feeds.contacts)); }
    if (!S.linksLoaded && S.vault && S.vault.key) track(loadLinks());   // B1: the key can arrive after the snapshot load; read the cache now
    if (feeds.links) track(useLinksFeed(feeds.links)); else if (S.linksDirty && !linksExample()) track(saveLinks(true));   // rev 3: Links merge per link
    if (feeds.events && !S.evExample && (!S.evStore || S.evExample || Date.parse(feeds.events.updated_at) > Date.parse(S.evStore.updated_at))) { S.evStore = E.readEventsStore(feeds.events); S.evExample = false; track(DB.set("eventsStore", feeds.events)); }
    if (!S.tLoaded && S.vault && S.vault.key) track(loadTime().then(() => { if (S.tDirty) return saveTime(); }));   // 00.11.000: the key can arrive after the snapshot load
    if (!S.rLoaded && S.vault && S.vault.key) track(loadReports());
    if (!S.hLoaded && S.vault && S.vault.key) track(loadHealth().then(() => { if (S.hDirty) return saveHealth().catch(() => {}); }));   // 00.14.000: the encrypted health store
    if (feeds.timestore) useTimeFeed(feeds.timestore); else if (S.tDirty && tCanSave()) track(saveTime());
    if (feeds.reports) useReportsFeed(feeds.reports);
    if (feeds.health) useHealthFeed(feeds.health);
    if (feeds.trips && (!S.tripsFeed || Date.parse(feeds.trips.generated_at) >= Date.parse(S.tripsFeed.generatedAt))) { S.tripsFeed = R.readTrips(feeds.trips); track(DB.set("trips", feeds.trips)); }
  }
  function stripModel(f) {
    const evs = R.mergeEvents(S.calFeed ? S.calFeed.events : [], R.eventsFromSnapshot(S.snap));
    return R.todayStrip(evs, S.tripsFeed ? S.tripsFeed.trips : [], S.snap.items.filter(it => !f.ov.hidden.has(it.id)), S.today, f.nowIso, { rules: S.rules });
  }
  function calChip(f) {
    if (!S.calFeed) return `<span class="calchip none" role="status" title="No calendar feed yet; meetings come from the Inbox snapshot">📅 No calendar feed · meetings from the snapshot</span>`;
    const st = R.staleness(S.calFeed.generatedAt, f.nowIso), when = `${R.dayLabel(R.isoDay(S.calFeed.generatedAt))} ${hhmm24(S.calFeed.generatedAt)} ${R.tzLabel(S.calFeed.generatedAt)}`;
    const word = st.level === "red" ? "⚠ Calendar stale · " : st.level === "amber" ? "Calendar · " : "📅 Calendar ";
    return `<span class="calchip ${st.level}" role="status" title="Calendar feed, as of ${esc(when)}${st.level !== "ok" ? `; ${Math.floor(st.hours)} h old (the calendar writer's Outlook session may have expired)` : ""}">${word}as of ${esc(when)}</span>`;
  }
  const fmtH = h => { const H = Math.floor(h + 1e-9), M = Math.round((h - H) * 60); return `${String(H).padStart(2, "0")}:${String(M).padStart(2, "0")}`; };
  function stripHtml(f) {
    const m = stripModel(f); S.stripModel = m;
    const span = m.to - m.from, X = h => ((Math.min(Math.max(h, m.from), m.to) - m.from) / span * 100).toFixed(3) + "%", W = (a, b) => ((Math.min(b, m.to) - Math.max(a, m.from)) / span * 100).toFixed(3) + "%";
    const leave = m.leaveBy ? `<span class="calchip trav" title="Leave by time = flight − drive − 90 min airport buffer">✈ Travel today · leave by ${esc(hhmm24(m.leaveBy))}</span>` : "";
    const hotel = m.hotels.length ? `<span class="calchip">🏨 Tonight: ${esc(m.hotels[0].place || "hotel")}${m.hotels[0].cancelBy ? ` · cancel by ${esc(hhmm24(m.hotels[0].cancelBy))}` : ""}</span>` : "";
    const head = `<div class="stripbar"><span class="cap" id="strip-h">Today</span>${calChip(f)}${leave}${hotel}${m.allDay.length ? `<span class="calchip">All day: ${m.allDay.map(e => esc(e.title)).join(", ")}</span>` : ""}</div>`;
    if (!m.events.length && !m.travel.length) return `<section class="strip empty" aria-labelledby="strip-h">${head}<div class="none">No meetings or travel today${S.calFeed ? "" : " in the snapshot. When the calendar feed is set up, today's schedule shows here"}.</div></section>`;
    const hrs = []; for (let h = Math.ceil(m.from); h <= m.to; h++) hrs.push(`<span style="left:${X(h)}">${String(h).padStart(2, "0")}</span>`);
    const grid = hrs.map((_, i) => `<i style="left:${X(Math.ceil(m.from) + i)}"></i>`).join("");
    const evs = m.events.map(e => { const h = 100 / e.cols, lbl = `${fmtH(Math.max(e.s, 0))}–${fmtH(Math.min(e.e, 24))} ${e.title}${e.accountLabel ? ", " + e.accountLabel : ""}${e.kind === "hold" ? ", private hold" : ""}${e.conflict ? ", overlaps another meeting" : ""}`;
      return `<button class="sev k-${e.kind}${e.conflict ? " cf" : ""}" data-cal="${esc(e.id)}" style="left:${X(e.s)};width:${W(e.s, e.e)};top:${(e.col * h).toFixed(2)}%;height:${h.toFixed(2)}%" aria-label="${esc(lbl)}. Open details" title="${esc(lbl)}"><b>${esc(e.title)}</b><small>${fmtH(e.s)}</small></button>`; }).join("");
    const trav = m.travel.map(t => { const lbl = t.kind === "flight" ? `✈ ${fmtH(t.s)} ${t.from || ""}→${t.to || ""}${t.airline ? " " + t.airline + (t.number || "") : ""}` : t.kind === "drive" ? `drive ${t.driveMin != null ? t.driveMin + " min" : ""}${t.to ? " → " + t.to : ""}` : t.place || t.kind;
      return `<span class="stv" style="left:${X(t.s)};width:${W(t.s, t.e)}" title="${esc(t.trip)}: ${esc(lbl)}">${esc(lbl)}</span>`; }).join("");
    const mk = [];
    if (m.overdue.length) mk.push(`<span class="smk over" style="left:${X(m.from)}" title="${m.overdue.length} overdue To Do item(s)">▼ ${m.overdue.length}</span>`);
    if (m.dueToday.length) mk.push(`<span class="smk today" style="left:${X(17)}" title="${m.dueToday.length} To Do item(s) due today (end of day)">▼ ${m.dueToday.length}</span>`);
    const now = m.now != null && m.now >= m.from && m.now <= m.to ? `<span class="snow" style="left:${X(m.now)}" aria-hidden="true"></span>` : "";
    const sr = `${m.events.length} meeting${m.events.length === 1 ? "" : "s"} today${m.events.some(e => e.conflict) ? ", with overlaps" : ""}${m.leaveBy ? ", leave by " + hhmm24(m.leaveBy) + " for travel" : ""}${m.overdue.length ? `, ${m.overdue.length} overdue` : ""}${m.dueToday.length ? `, ${m.dueToday.length} due today` : ""}`;
    return `<section class="strip" aria-labelledby="strip-h" aria-describedby="strip-sr">${head}<p id="strip-sr" class="sr">${esc(sr)}. ${esc(fmtH(m.from))} to ${esc(fmtH(m.to))}.</p>
      <div class="stl"><div class="shrs" aria-hidden="true">${hrs.join("")}</div><div class="sgrid" aria-hidden="true">${grid}</div>${now}${mk.join("")}
      <div class="sevs" role="list" aria-label="Meetings today">${evs.replace(/<button /g, '<button role="listitem" ')}</div><div class="strav" aria-label="Travel today">${trav}</div></div>
      <div class="slegend" aria-hidden="true"><span class="lg k-client">client</span><span class="lg k-internal">internal</span><span class="lg k-hold">private hold</span><span class="lg cf">overlap</span><span class="lg tv">travel</span><span>▼ red overdue · ▼ green due today</span></div></section>`;
  }
  function openPrep(id, from) {
    closePrep(); const m = S.stripModel, e = m && m.events.concat(m.allDay).find(x => x.id === id); if (!e) return;
    const todos = e.linkedTodoIds.map(t => S.snap.items.find(it => it.id === t)).filter(Boolean);
    const loops = e.accountLabel ? S.snap.items.filter(it => R.isOpen(it) && it.account === e.accountLabel && !e.linkedTodoIds.includes(it.id)).slice(0, 4) : [];
    const doms = e.attendeeDomains.length ? `${e.attendeeCount} · ${e.attendeeDomains.map(esc).join(", ")}` : (e.attendeeCount ? String(e.attendeeCount) : "just you");
    const itin = (m.travel || []).concat(m.hotels || []).sort((a, b) => a.start < b.start ? -1 : 1).map(t => `<li><span class="mono">${esc(hhmm24(t.start))}</span> <b>${esc(t.kind.toUpperCase())}</b> ${esc(t.kind === "flight" ? `${t.from || ""} → ${t.to || ""}${t.airline ? " · " + t.airline + (t.number || "") : ""} · lands ${hhmm24(t.end)}${t.leaveBy ? " · leave by " + hhmm24(t.leaveBy) : ""}` : t.kind === "drive" ? `${t.from || ""} → ${t.to || ""}${t.driveMin != null ? " · " + t.driveMin + " min" : ""}` : t.kind === "hotel" ? `${t.place || "hotel"}${t.cancelBy ? " · cancel by " + hhmm24(t.cancelBy) : ""}` : t.place || "")}${t.mapUrl ? ` <a href="${esc(t.mapUrl)}" target="_blank" rel="noopener noreferrer">map ↗</a>` : ""}</li>`).join("");
    const row = it => `<li>${esc(it.title)}${it.due ? ` <span class="${it.due < S.today ? "c-over" : "muted"}">(${it.due < S.today ? R.diffDays(S.today, it.due) + "d late" : esc(R.dayLabel(it.due))})</span>` : ""}</li>`;
    const d = document.createElement("div"); d.id = "prep"; d.className = "prep";
    d.innerHTML = `<div class="prepcard" role="dialog" aria-modal="false" aria-labelledby="prep-h" tabindex="-1">
      <div class="cap k-${e.kind}">${e.kind === "client" ? "Client meeting" : e.kind === "hold" ? "Private hold" : "Internal"} · ${e.allDay ? "all day" : `${fmtH(e.s)}–${fmtH(e.e)} ${esc(R.tzLabel(e.start))}`}${e.conflict ? ' · <span class="c-over">overlaps</span>' : ""}</div>
      <h2 id="prep-h">${esc(e.title)}</h2>
      <dl class="kv"><dt>Where</dt><dd>${esc(e.location || "—")}</dd>${e.teamsUrl ? `<dt>Join</dt><dd><a href="${esc(e.teamsUrl)}" target="_blank" rel="noopener noreferrer">Teams link ↗</a></dd>` : ""}
      <dt>Attendees</dt><dd class="mono">${doms}</dd>${e.organizerDomain ? `<dt>Organizer</dt><dd class="mono">${esc(e.organizerDomain)}</dd>` : ""}
      <dt>Account</dt><dd>${esc(e.accountLabel || "—")}</dd>${e.bodyExcerpt ? `<dt>Notes</dt><dd>${esc(e.bodyExcerpt)}</dd>` : ""}
      ${todos.length ? `<dt>Linked To Do</dt><dd><ul>${todos.map(row).join("")}</ul></dd>` : ""}${loops.length ? `<dt>Open loops</dt><dd><ul>${loops.map(row).join("")}</ul></dd>` : ""}</dl>
      ${itin ? `<div class="cap">Itinerary today</div><ul class="itin">${itin}</ul>` : ""}
      <div class="vbtns"><button class="btn" id="prep-x">Close</button></div></div>`;
    document.body.appendChild(d); S.prepFrom = from || null;
    const card = d.querySelector(".prepcard"); card.focus();
    d.querySelector("#prep-x").onclick = closePrep;
    d.addEventListener("keydown", ev => { if (ev.key === "Escape") { ev.stopPropagation(); closePrep(); } });
  }
  function closePrep() { const d = $("#prep"); if (!d) return; d.remove(); const id = S.prepFrom; S.prepFrom = null; if (id) { const b = document.querySelector(`[data-cal="${CSS.escape(id)}"]`); if (b) b.focus(); } }
  function focusModel() {
    const nowIso = nowDate().toISOString(), ov = R.overlays(S.flags, S.snap, nowIso);
    const f = R.focusSections(S.snap, { today: S.today, nowIso, timeEntries: S.entries }, ov, { cap: CFG.focusRowCap || 12, expanded: S.focusExp, history: S.history });
    return Object.assign(f, { ov, nowIso });
  }
  const md = d => { const [, m, dd] = d.split("-").map(Number); return `${m}/${dd}`; };
  const hhmm24 = iso => { const h = R.hourCT(iso), H = Math.floor(h + 1e-9), M = Math.round((h - H) * 60); return `${String(H).padStart(2, "0")}:${String(M).padStart(2, "0")}`; };
  const noDatePill = '<span class="nodate">⚠ no date</span>';
  function whenText(r) {
    const w = r.when || {};
    if (w.kind === "today") return "Today";
    if (w.kind === "late") return `${w.days}d late`;
    if (w.kind === "was") return `was ${md(w.day)}`;
    if (w.kind === "day") return esc(R.dayLabel(w.day));
    if (w.kind === "nodate") return `— ${noDatePill}`;
    if (w.kind === "notouch") return `<span class="muted">no touch set</span>${w.nodate ? " " + noDatePill : ""}`;
    return "";
  }
  function keyChip(name) { if (!name) return ""; const on = isStarred(name);
    return on ? `<button class="key" data-star="${esc(name)}" aria-pressed="true" aria-label="Key account ${esc(name)}: unstar" title="Key account (click to unstar)">★ Key</button>`
      : `<button class="star" data-star="${esc(name)}" aria-pressed="false" aria-label="Star ${esc(name)} as a key account" title="Star as a key account">☆</button>`; }
  function focusRow(r, i, anim) {
    const st = ST[r.status] || ST.week, task = r.it ? r.it.id : "";
    let act = esc(r.title);
    if (r.status === "cold") act += ` — ${r.coldDays === null ? "no touch on record" : r.coldDays + "d since last"}`;
    if (r.reopened) act += ' <span class="note">reopened in To Do</span>';
    if (r.it && r.it.withhold) act += ' <span class="wchip" title="Tagged Withhold in To Do: never on the Manager sheet">⊘ Withheld</span>';
    if (r.snoozedUntil) act += ` <span class="note">snoozed to ${esc(R.dayLabel(R.isoDay(r.snoozedUntil)))} ${hhmm24(r.snoozedUntil)}</span>`;
    const lbl = esc(r.title), dis = task ? "" : ` disabled title="Not a To Do task"`;
    return `<div class="frow${anim ? " anim" : ""}" role="listitem" tabindex="0" data-row="${esc(r.id)}" data-task="${esc(task)}" data-acct="${esc(r.account || "")}" data-person="${esc(r.person || "")}"${anim && !reducedMotion() ? ` style="animation-delay:${Math.min(i, 20) * 30}ms"` : ""} aria-label="${esc(st[0])}: ${lbl}${r.account ? ", " + esc(r.account) : ""}">
      <span class="st c-${st[2]}">${icon(st[1])} ${st[0]}</span>
      <span class="acct">${r.account ? `<span class="an">${esc(r.account)}</span>${revChip(r.account)} ${keyChip(r.account)}` : '<span class="muted">—</span>'}</span>
      <span class="per">${esc(r.person || "—")}</span>
      <span class="act">${act}</span>
      <span class="nx">${whenText(r)}</span>
      <span class="btns"><button data-fdone="${esc(task)}" aria-label="Done: ${lbl}"${dis}>✓ Done</button><button data-fsnooze="${esc(task)}" aria-haspopup="menu" aria-expanded="false" aria-label="Snooze: ${lbl}"${dis}>Snooze</button><button data-ftouch="${esc(r.id)}" aria-label="Log touch: ${lbl}">Log touch</button></span></div>`;
  }
  // 00.05.003 Today's Clear bar (Option A). Baseline = scope of the first snapshot seen today on this computer.
  function clearModel(f) {
    const base = S.clearBase && S.clearBase.day === S.today ? S.clearBase.ids : null;
    const c = R.todaysClear(S.snap, S.today, f.ov, base);
    // Never take the baseline from EXAMPLE DATA (B1): it would make every real item "added" after unlock.
    if (!base && !(S.snap && S.snap.example)) { S.clearBase = { day: S.today, ids: c.ids }; track(DB.set("clearBase", S.clearBase)); }
    return c;
  }
  function clearBar(f) {
    const c = clearModel(f); S.clearModel = c;
    if (!c.total) return `<div class="tclear empty" role="status"><span class="cap">Today's clear</span> <span class="muted">Nothing due today or overdue.</span></div>`;
    const seg = (cls, n) => n ? `<i class="seg ${cls}" style="flex:${n}"></i>` : "";
    const ticks = c.ticks.length <= 40 ? `<div class="ticks" aria-hidden="true">${c.ticks.map(t => `<i class="tk ${t.state}"></i>`).join("")}</div>` : "";
    const note = [c.snoozed ? `${c.snoozed} snoozed (not counted)` : "", c.added ? `+${c.added} added today` : "", c.overdueOpen ? `${c.overdueOpen} overdue open` : ""].filter(Boolean).join(" · ");
    return `<div class="tclear${c.done === c.total ? " all" : ""}"><div class="pbh"><span class="cap" id="tclear-l">Today's clear</span><b class="mono pct">${c.done} of ${c.total} · ${c.pct}%</b></div>
      <div class="track" role="progressbar" aria-labelledby="tclear-l" aria-valuemin="0" aria-valuemax="${c.total}" aria-valuenow="${c.done}" aria-valuetext="${esc(c.text)}" title="${esc(c.text)}. Counts what's due today and overdue (not Waiting on) since the first snapshot today; Done in To Do or here fills it, Snooze never does.">${seg("done", c.done)}${seg("snzd", c.snoozed)}${seg("left", c.total - c.done - c.snoozed)}</div>
      ${ticks}${note ? `<div class="pnote mono">${esc(note)}</div>` : ""}</div>`;
  }
  // 00.10.001: Grok Bot usage: a fifth Daily Focus square (glowing ring = weekly % used) and a one-line strip under the meetings
  // (on-demand % or Maxed, reset times, as of, stale).  Percent of the limit only, never dollar amounts.  Times in CT whatever the browser's zone.
  function usageModel() { if (!S.snap || !DASH.usage) return { m: null }; const U = DASH.usage, u = S.snap.usage || (S.snap.example ? U.example(S.snap.generatedAt) : null); return { m: U.model(u, nowDate().toISOString()) }; }
  function usageSquareHtml() {
    if (!S.snap || !DASH.usage) return "";
    const U = DASH.usage, { m } = usageModel(), t = s => esc(U.noDollar(s));
    const R0 = 34, C = 2 * Math.PI * R0, fill = m ? m.bar / 100 * C : 0;
    const ring = `<svg class="usring" viewBox="0 0 80 80" aria-hidden="true" focusable="false"><circle class="trk" cx="40" cy="40" r="${R0}"/>${m ? `<circle class="arc" cx="40" cy="40" r="${R0}" stroke-dasharray="${fill.toFixed(2)} ${C.toFixed(2)}" transform="rotate(-90 40 40)"/>` : ""}</svg>`;
    const mid = `<span class="usmid"><b class="uspct">${m ? t(m.weekly) : "—"}</b><small>Grok Bot</small></span>`;
    const aria = m ? `Grok Bot usage: weekly ${m.weekly} used, on-demand ${m.onDemand}${m.warn ? ", warning" : ""}${m.stale ? ", stale" : ""}` : "Grok Bot usage: no usage data";
    const cls = `sq t-usage tone-${m ? m.tone : "none"}${m && m.example ? " ex" : ""}`;
    const box = m && m.url ? `<a class="${cls}" href="${esc(m.url)}" target="_blank" rel="noopener noreferrer" aria-label="${esc(aria)}. Opens the usage details in a new tab">${ring}${mid}</a>`
      : `<div class="${cls}" role="img" aria-label="${esc(aria)}">${ring}${mid}</div>`;
    return `<div class="tw us"><span class="sqlab l-usage" id="lab-usage">Grok Bot usage</span>${box}</div>`;
  }
  function usageStripHtml() {
    if (!S.snap || !DASH.usage) return "";
    const U = DASH.usage, { m } = usageModel(), t = s => esc(U.noDollar(s));
    if (!m) return `<div class="usstrip none" role="note"><span>Grok Bot usage</span><span class="faint">No usage data</span></div>`;
    return `<div class="usstrip${m.maxed ? " maxed" : ""}" role="note" aria-label="Grok Bot usage details"><span>On-demand <b class="uso">${t(m.onDemand)}</b>${m.example ? ` <span class="faint">· example</span>` : ""}</span>
      <span class="faint">Weekly resets ${t(m.weeklyResets)}</span><span class="faint">On-demand resets ${t(m.onDemandResets)}</span><span class="faint usasof">as of ${t(m.asOf)}</span>${m.stale ? `<span class="warnt usstale">stale: over ${U.STALE_DAYS} days old</span>` : ""}</div>`;
  }
  function renderFocus() {
    const el = $("#view-focus"); if (!el) return;
    const f = focusModel(), anim = !S.focusAnimated; S.focusModel = f;
    const c = f.counts, d = f.delta;
    // Delta tooltip / accessible name: counted against the last snapshot of the previous business day, using the Totals
    // definition of Due Today (includes Waiting on items due today; local Done marks don't change it).
    const deltaTip = d ? `${d.delta === 0 ? "Same number" : `${Math.abs(d.delta)} ${d.delta > 0 ? "more" : "fewer"}`} due today than in the last snapshot of the previous business day (${R.dayLabel(d.basisDay)}). Counted with the Totals definition of Due Today, which includes Waiting items due today.` : "";
    const sq = (key, cls, lab, ic, n, extra, aria) => `<div class="tw"><span class="sqlab l-${cls}" id="lab-${key}">${icon(ic)} ${lab}</span>
      <button class="sq t-${cls}" data-sq="${key}" aria-label="${aria}"><b>${n}</b>${extra || ""}</button></div>`;
    const doneNote = f.doneDueToday ? `; ${f.doneDueToday} marked done here` : "";
    const squares = sq("dueToday", "today", "Due Today", "i-today", c.dueToday, d ? `<em class="delta" role="img" title="${esc(deltaTip)}" aria-label="${d.delta > 0 ? "Up " + d.delta : d.delta < 0 ? "Down " + -d.delta : "No change"}: ${esc(deltaTip)}">${esc(d.text)}</em>` : "",
        `Due Today, ${c.dueToday} item${c.dueToday === 1 ? "" : "s"}${doneNote}${d ? ". " + deltaTip.replace(/\.$/, "") : ""}. Go to section`)
      + sq("overdue", "over", "Overdue", "i-over", c.overdue, "", `Overdue, ${c.overdue} item${c.overdue === 1 ? "" : "s"}. Go to section`)
      + sq("waiting", "wait", "Waiting past due", "i-wait", c.waiting, "", `Waiting past due, ${c.waiting} item${c.waiting === 1 ? "" : "s"}. Go to section`)
      + sq("cold", "cold", "Going cold", "i-cold", c.cold, "", `Going cold, ${c.cold} key account${c.cold === 1 ? "" : "s"}. Go to section`)
      + usageSquareHtml();
    const now = new Date(f.nowIso), evs = R.withConflicts(S.snap.calendar).filter(e => e.day === S.today && new Date(e.end) > now).sort((a, b) => a.start < b.start ? -1 : 1);
    const meet = evs.slice(0, 4).map(e => `<div class="mt${e.conflict ? " cf" : ""}"><span class="t">${hhmm24(e.start)}</span><span class="ma">${esc(e.account || "—")}</span><small>${esc(e.title)}${e.conflict ? " ⚠" : ""} · <button class="lnk" data-prep="${esc(e.id)}" aria-label="Prep for ${esc(e.title)}">prep ↗</button></small></div>`).join("")
      || '<div class="mt empty"><small>No more meetings today.</small></div>';
    const asof = `As of ${R.dayLabel(R.isoDay(S.snap.generatedAt))} · ${hhmm24(S.snap.generatedAt)} ${esc(R.tzLabel(S.snap.generatedAt))}`;
    const header = `<header class="fhead"><div class="fleft"><div class="tiles4" role="group" aria-label="Today at a glance">${squares}</div>${clearBar(f)}</div>
      <div class="side"><div class="ttl"><h1>Daily Focus</h1><div class="asof${isStale() ? " stale" : ""}" title="${isStale() ? esc(staleState().tip) : "Time the snapshot was made (Central Time)."}">${isStale() ? esc(staleState().txt) : ""}${esc(asof)}${S.snap.example ? ' · <span class="exd">EXAMPLE DATA</span>' : ""}</div></div>
        ${f.doneHere ? `<div class="donehere" role="status">${f.doneHere} done here, not yet in To Do <span class="muted">· mark ${f.doneHere === 1 ? "it" : "them"} done in To Do</span></div>` : ""}
        <div class="meet" aria-label="Meetings today">${meet}${evs.length > 4 ? `<button class="lnk mmore" data-meetmore>+${evs.length - 4} more</button>` : ""}</div>${usageStripHtml()}</div></header>`;
    let i = 0;
    const sections = f.sections.map(x => {
      const [title, cls] = SEC[x.key], hero = x.key === "dueToday";
      const rows = x.rows.map(r => focusRow(r, i++, anim)).join("");
      return `<section class="blk b-${cls}${hero ? " hero" : ""}" id="fs-${x.key}" aria-labelledby="fh-${x.key}"><h2 class="sh" id="fh-${x.key}" tabindex="-1">${title} <span class="badge" aria-label="${x.total} item${x.total === 1 ? "" : "s"}">${x.total}</span>${hero && d ? ` <span class="delta" aria-hidden="true" title="${esc(deltaTip)}">${esc(d.text)}</span>` : ""}</h2>
        ${x.total ? `<div role="list">${rows}</div>` : `<div class="none">${EMPTY[x.key]}</div>`}
        ${x.more > 0 ? `<button class="lnk more" data-fmore="${x.key}" aria-label="Show ${x.more} more in ${title}">+${x.more} more</button>` : ""}${S.focusExp.has(x.key) && x.total > 1 ? `<button class="lnk more" data-fless="${x.key}">show fewer</button>` : ""}</section>`;
    }).join("");
    const later = `<div class="later"><button class="lnk" data-later aria-expanded="${S.laterOpen}" aria-controls="later-list">${S.laterOpen ? "▾" : "▸"} Later this week · ${f.later.length} item${f.later.length === 1 ? "" : "s"}</button>
      ${S.laterOpen ? `<div id="later-list" role="list">${f.later.map(r => focusRow(r, 0, false)).join("") || '<div class="none">Nothing else this week.</div>'}</div>` : ""}</div>`;
    const nd = f.noDate.length ? `<div class="later"><button class="lnk" data-nodate aria-expanded="${S.noDateOpen}">${f.noDate.length} open item${f.noDate.length === 1 ? " has" : "s have"} no date → ${S.noDateOpen ? "hide" : "show"}</button>
      ${S.noDateOpen ? `<div role="list">${f.noDate.map(it => focusRow({ it, id: it.id, status: it.list === "Waiting on" ? "waiting" : "week", account: it.account, person: it.person, title: it.title, when: { kind: "nodate" } }, 0, false)).join("")}</div>` : ""}</div>` : "";
    const t1 = S.snap.accounts.filter(a => a.tier === "T1"), offer = !(S.flags["setting:t1offer"] && S.flags["setting:t1offer"].on) && t1.length && !S.snap.accounts.some(a => isStarred(a.name));
    const offerHtml = offer ? `<div class="t1offer" role="dialog" aria-labelledby="t1o-h" aria-describedby="t1o-p"><h2 id="t1o-h" class="sh">Star your T1 accounts as key accounts?</h2>
      <p id="t1o-p" class="muted">Key accounts drive <b>Going cold · key</b>. Untick any you don't want; you can change this any time with ☆/★ or File → Key accounts &amp; internal people….</p>
      <div class="t1list">${t1.map(a => `<label><input type="checkbox" data-t1="${esc(a.name)}" checked> ${esc(a.name)}</label>`).join("")}</div>
      <div class="vbtns"><button class="btn" id="t1o-no">Not now</button><button class="btn primary" id="t1o-yes">Star selected</button></div></div>` : "";
    const foc = document.activeElement && document.activeElement.closest && document.activeElement.closest(".frow"), keep = foc ? foc.dataset.row : null;
    el.innerHTML = header + pinnedHtml("focus") + quickLaunchHtml("focus") + accFocusHtml() + evFocusHtml() + stripHtml(f) + offerHtml + sections + later + nd + `<div class="ffoot muted">Rows: ${f.sections.reduce((a, x) => a + x.rows.length, 0)} of ${f.sections.reduce((a, x) => a + x.total, 0)} (cap ${f.cap}) · keys: j/k move · d Done · s Snooze · t Log touch · Rev ${REV}</div>`;
    if (S.snap) S.focusAnimated = true;
    if (keep) { const r = el.querySelector(`.frow[data-row="${CSS.escape(keep)}"]`); if (r) r.focus(); }
  }
  function undoToast(msg, undo, extra) {
    const t = $("#undo"); t.innerHTML = `<span>${esc(msg)}</span> <button class="btn" id="undo-btn">Undo</button>${extra ? ` <button class="btn" id="undo-note">${esc(extra[0])}</button>` : ""}`; t.classList.remove("hidden");
    if (extra) $("#undo-note").onclick = () => { clearTimeout(undoToast.h); t.classList.add("hidden"); extra[1](); };
    clearTimeout(undoToast.h); undoToast.h = setTimeout(() => t.classList.add("hidden"), 8000);
    $("#undo-btn").onclick = () => { clearTimeout(undoToast.h); t.classList.add("hidden"); undo(); };
  }
  function focusDone(id) {
    const it = S.snap.items.find(x => x.id === id); if (!it) return;
    const fid = "done:" + id, prev = S.flags[fid];
    setFlag(fid, { on: true, at: nowDate().toISOString(), snapAt: S.snap.generatedAt }); render();
    const autoIds = noteForNotebook("todo", it.title, null, "done");   // 00.11.002 (1C): an automatic line, unchecked
    undoToast(`Marked done here: "${it.title}". Remember to tick it off in To Do.`, () => { setFlag(fid, Object.assign({}, S.flags[fid] || prev || {}, { on: false })); if (autoIds.length) { S.outbox = NI.discard(S.outbox, autoIds); saveOutbox(); } render(); },
      obCanKeep() ? ["📓 Note…", () => focusNoteDialog(it.title)] : null);
  }
  function focusSnooze(id, choice, picked) {
    const it = S.snap.items.find(x => x.id === id); if (!it) return;
    const until = R.snoozeUntil(choice, nowDate().toISOString(), picked); if (!until) { toast("Pick a valid date."); return; }
    const fid = "snooze:" + id; setFlag(fid, { on: true, until, due: it.due || null }); render();
    undoToast(`Snoozed "${it.title}" until ${R.dayLabel(R.isoDay(until))} ${hhmm24(until)} ${R.tzLabel(until)}.`, () => { setFlag(fid, Object.assign({}, S.flags[fid], { on: false })); render(); });
  }
  function closeSnooze(refocus) { const m = $("#snz"); if (!m) return; const b = document.querySelector(`[data-fsnooze="${CSS.escape(m.dataset.task)}"]`); m.remove(); if (b) { b.setAttribute("aria-expanded", "false"); if (refocus) b.focus(); } }
  function openSnooze(btn) {
    closeSnooze(); closePop();
    const id = btn.dataset.fsnooze, m = document.createElement("div"); m.id = "snz"; m.className = "snz"; m.setAttribute("role", "menu"); m.setAttribute("aria-label", "Snooze until"); m.dataset.task = id;
    m.innerHTML = `<button role="menuitem" data-snz="later">Later today (+3 h)</button><button role="menuitem" data-snz="tomorrow">Tomorrow 8:00</button><button role="menuitem" data-snz="monday">Next Monday 8:00</button><button role="menuitem" data-snz="date">Pick date…</button>
      <div class="snzdate hidden"><input type="date" id="snz-date" aria-label="Snooze until date" min="${R.addDays(S.today, 1)}"><button class="btn primary" id="snz-ok">Snooze</button></div>`;
    document.body.appendChild(m); btn.setAttribute("aria-expanded", "true");
    const rc = btn.getBoundingClientRect(); m.style.left = Math.min(rc.left, innerWidth - 220) + "px"; m.style.top = (rc.bottom + 4 + 170 > innerHeight ? Math.max(8, rc.top - 174) : rc.bottom + 4) + "px";
    const items = [...m.querySelectorAll("[role=menuitem]")]; items[0].focus();
    m.addEventListener("keydown", e => {
      const k = items.indexOf(document.activeElement);
      if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); items[(k + (e.key === "ArrowDown" ? 1 : items.length - 1)) % items.length].focus(); }
      if (e.key === "Home") { e.preventDefault(); items[0].focus(); } if (e.key === "End") { e.preventDefault(); items[items.length - 1].focus(); }
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closeSnooze(true); }
      if (e.key === "Tab") closeSnooze();
    });
    m.addEventListener("click", e => { e.stopPropagation(); const b = e.target.closest("[data-snz]");
      if (b && b.dataset.snz === "date") { m.querySelector(".snzdate").classList.remove("hidden"); $("#snz-date").focus(); return; }
      if (b) { closeSnooze(); focusSnooze(id, b.dataset.snz); return; }
      if (e.target.id === "snz-ok") { const v = $("#snz-date").value; closeSnooze(); focusSnooze(id, "date", v); } });
  }
  function focusTouch(btn) {
    const row = btn.closest(".frow"), acct = row.dataset.acct || null, person = row.dataset.person || "";
    const acc = acct && S.snap.accounts.find(a => a.name === acct), aud = acc && acc.domains.length ? R.guessAudience(acc.domains, S.rules).value : "Owner/operator";
    logTouch(btn, { account: acct, note: person, audience: aud });   // 00.11.000: the Log Touch dialog
  }
  function goSection(key) {
    const h = document.getElementById("fh-" + key); if (!h) return;
    h.scrollIntoView({ behavior: reducedMotion() ? "auto" : "smooth", block: "start" }); h.focus({ preventScroll: true });
  }
  function focusClick(e) {
    const t = e.target;
    if (!t.closest("#snz") && $("#snz") && !t.closest("[data-fsnooze]")) closeSnooze();
    const st = t.closest("[data-star]"); if (st) { const n = st.dataset.star; setFlag("star:" + n, { on: !isStarred(n) }); render(); toast(`${isStarred(n) ? "★ Key account: " : "Unstarred: "}${n}`); return true; }
    if (!t.closest("#view-focus")) return false;
    const sq = t.closest("[data-sq]"); if (sq) { goSection(sq.dataset.sq); return true; }
    const dn = t.closest("[data-fdone]"); if (dn) { focusDone(dn.dataset.fdone); return true; }
    const sz = t.closest("[data-fsnooze]"); if (sz) { if ($("#snz") && $("#snz").dataset.task === sz.dataset.fsnooze) closeSnooze(); else openSnooze(sz); return true; }
    const tc = t.closest("[data-ftouch]"); if (tc) { focusTouch(tc); return true; }
    const mo = t.closest("[data-fmore]"); if (mo) { S.focusExp.add(mo.dataset.fmore); render(); return true; }
    const le = t.closest("[data-fless]"); if (le) { S.focusExp.delete(le.dataset.fless); render(); return true; }
    if (t.closest("[data-later]")) { S.laterOpen = !S.laterOpen; render(); return true; }
    if (t.closest("[data-nodate]")) { S.noDateOpen = !S.noDateOpen; render(); return true; }
    if (t.closest("[data-meetmore]")) { setView("workload"); return true; }
    const cv = t.closest("[data-cal]"); if (cv) { openPrep(cv.dataset.cal, cv.dataset.cal); return true; }
    const pr = t.closest("[data-prep]"); if (pr) { const ent = S.entries.find(x => x.eventId === pr.dataset.prep);
      if (ent) editCalendarEntry(pr, ent); else { setView("dashboard"); const c = $("#cal"); if (c) c.scrollIntoView({ block: "start" }); } return true; }
    if (t.id === "t1o-yes" || t.id === "t1o-no") { const pick = t.id === "t1o-yes" ? [...document.querySelectorAll("[data-t1]")].filter(x => x.checked).map(x => x.dataset.t1) : [];
      const nf = Object.assign({}, S.flags, { "setting:t1offer": { on: true } }); pick.forEach(n => nf["star:" + n] = { on: true }); S.flags = nf; commit(); render();
      toast(pick.length ? `Starred ${pick.length} key account${pick.length === 1 ? "" : "s"}.` : "No accounts starred. Use ☆ on any account to star it."); return true; }
    return false;
  }
  // Keyboard (Q14): j/k move between rows, d/s/t = Done / Snooze / Log touch on the focused row. Off while typing or in a dialog.
  function focusKeys(e) {
    if (S.view !== "focus" || e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return;
    const a = document.activeElement; if (a && (a.isContentEditable || /^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName))) return;
    if ($("#pop") || $("#snz") || document.querySelector(".overlay.open")) return;
    const k = e.key; if (!["j", "k", "d", "s", "t"].includes(k)) return;
    const rows = [...document.querySelectorAll("#view-focus .frow")]; if (!rows.length) return;
    const cur = a && a.closest ? a.closest(".frow") : null;
    if (k === "j" || k === "k") { e.preventDefault(); const i = rows.indexOf(cur); const n = cur ? Math.max(0, Math.min(rows.length - 1, i + (k === "j" ? 1 : -1))) : (k === "j" ? 0 : rows.length - 1); rows[n].focus(); rows[n].scrollIntoView({ block: "nearest" }); return; }
    if (!cur) return; e.preventDefault();
    const b = cur.querySelector(k === "d" ? "[data-fdone]" : k === "s" ? "[data-fsnooze]" : "[data-ftouch]"); if (b && !b.disabled) b.click();
    if (k === "d") { const r2 = [...document.querySelectorAll("#view-focus .frow")]; const n = r2[Math.min(rows.indexOf(cur), r2.length - 1)]; if (n) n.focus(); }
  }
  function keyAccountsDialog() {
    if (!S.snap) return;
    const people = [...new Set(S.snap.items.map(i => i.person).filter(p => p && p.toLowerCase() !== "me"))].sort();
    const isInt = p => !!(S.flags["internal:" + p.toLowerCase()] && S.flags["internal:" + p.toLowerCase()].on);
    dialog("keydlg", `<b class="vt">Key accounts &amp; internal people</b>
      <p class="faint">★ Key accounts feed <b>Going cold · key</b>. People ticked as internal (your colleagues) don't count as <b>Owed to outside</b> unless the task has an account. Both are saved encrypted and synced like your time.</p>
      <div class="kcols"><fieldset><legend>Key accounts</legend>${S.snap.accounts.map(a => `<label><input type="checkbox" data-ka="${esc(a.name)}"${isStarred(a.name) ? " checked" : ""}> ${esc(a.name)}${a.tier === "T1" ? ' <span class="faint">T1</span>' : ""}</label>`).join("")}</fieldset>
      <fieldset><legend>Internal people</legend>${people.map(p => `<label><input type="checkbox" data-ip="${esc(p)}"${isInt(p) ? " checked" : ""}> ${esc(p)}</label>`).join("") || '<span class="faint">No people in this snapshot.</span>'}</fieldset></div>
      <div class="vbtns"><button class="btn" id="ka-cancel">Cancel</button><button class="btn primary" id="ka-ok">Save</button></div>`,
    (d, done) => {
      d.querySelector("#ka-cancel").onclick = () => done(null);
      d.querySelector("#ka-ok").onclick = () => { const nf = Object.assign({}, S.flags);
        d.querySelectorAll("[data-ka]").forEach(x => { const id = "star:" + x.dataset.ka; if (x.checked !== isStarred(x.dataset.ka)) nf[id] = { on: x.checked }; });
        d.querySelectorAll("[data-ip]").forEach(x => { const id = "internal:" + x.dataset.ip.toLowerCase(); if (x.checked !== isInt(x.dataset.ip)) nf[id] = { on: x.checked }; });
        nf["setting:t1offer"] = { on: true }; S.flags = nf; commit(); done(true); render(); toast("Key accounts and internal people saved."); };
      d.addEventListener("keydown", e => { if (e.key === "Escape") done(null); });
    });
  }

  // ---------- print sheets ----------
  function sheet(manager) {
    const c = ctx(); let items = S.snap.items.filter(R.isOpen); if (manager) items = R.managerItems(items);
    const t = R.totals(items, c), ser = manager ? [] : series(), sun = R.sundayOf(S.today);
    const line = it => esc(R.formatLine(it, 64));
    const st = it => { const w = R.statusWord(it, S.today); return `<span class="st${w === "Overdue" ? " ov" : ""}">${w}</span>`; };
    const wmark = it => !manager && it.withhold ? ' <span class="wh">[WITHHELD]</span>' : "";
    const rows = (arr, box) => arr.sort(R.sortItems).map(it => `<tr>${box ? '<td style="width:14px"><span class="box"></span></td>' : ""}<td>${line(it)}${wmark(it)}</td><td>${esc(it.account || "")}</td><td>${st(it)}</td></tr>`).join("");
    const cap = (arr, n) => arr.length > n ? arr.slice(0, n) : arr, more = (arr, n) => arr.length > n ? `<div class="more">+${arr.length - n} more on screen</div>` : "";
    const iOwe = items.filter(it => R.inTotal(it, "iOwe", c) && it.due && it.due <= sun);
    const owed = items.filter(it => it.list === "Waiting on"), touch = items.filter(it => it.list === "Account touches" && !(it.due && it.due <= sun)), trav = items.filter(it => it.list === "Travel");
    const keys = manager ? R.TOTAL_KEYS.filter(k => k !== "goingCold") : R.TOTAL_KEYS;
    const tl = k => { const w = R.wow(ser, k), tone = R.wowTone(k, w.delta); return `<div class="tl${tone === "bad" ? " bad" : ""}"><div class="k">${LABEL[k]}</div><div class="n">${t[k]}</div><div class="d">${manager ? "" : esc(w.text)}</div></div>`; };
    const evs = R.withConflicts(S.snap.calendar).filter(e => e.day === S.today || e.day === R.addDays(S.today, 1));
    const wl = R.workload(S.entries, R.addDays(R.mondayOf(S.today), -7));
    const wlLine = o => Object.entries(o).sort((a, b) => b[1] - a[1]).map(([k, m]) => `${esc(k)} ${(m / 60).toFixed(2)}`).join(" · ");
    return `<div class="page"><div class="hd"><div><div style="font-size:15pt;font-weight:800">Activity Dashboard — ${manager ? "Shared with Manager" : "Weekly Sheet — Mine"} — Week of ${R.dayLabel(R.mondayOf(S.today))}</div>
      ${manager ? '<div class="sanit">SANITIZED FOR MANAGER — no pricing, bid details or confidential details</div>' : ""}</div>
      <div style="text-align:right;font-size:8.5pt">${esc(asOfText())}${isStale() ? " · ⚠ STALE" : ""}<br>Week ending ${R.dayLabel(sun)} · Rev ${REV}${S.snap.example ? " · EXAMPLE DATA" : ""}</div></div>
      <div style="padding:8px 22px;display:flex;flex-direction:column;gap:7px;flex:1;min-height:0">
      <div style="display:grid;grid-template-columns:repeat(${keys.length},1fr);gap:4px">${keys.map(tl).join("")}</div>
      ${manager ? "" : `<div><h2>Calendar · today &amp; tomorrow</h2><div style="columns:2;font-size:8pt">${evs.map(e => `<div>${R.dayLabel(e.day)} <span class="mono">${R.hm(e.start)}–${R.hm(e.end)}</span> ${esc(e.title)} ${e.conflict ? '<span class="cf">CONFLICT</span>' : ""}</div>`).join("") || "Nothing scheduled."}</div></div>`}
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:16px;flex:1;min-height:0">
        <div><h2>I Owe · due through ${R.dayLabel(sun)}</h2><table><tr><th></th><th>Item</th><th>Account</th><th>Status</th></tr>${rows(cap(iOwe, 12), true)}</table>${more(iOwe, 12)}
          <div style="margin-top:6px"><h2>Travel</h2><table>${rows(cap(trav, 3), true)}</table></div></div>
        <div><h2>Owed to Me</h2><table><tr><th></th><th>Item</th><th>Account</th><th>Status</th></tr>${rows(cap(owed, 7), true)}</table>${more(owed, 7)}
          <div style="margin-top:6px"><h2>Account touches · later</h2><table>${rows(cap(touch, 5), true)}</table>${more(touch, 5)}</div></div></div>
      <div style="display:grid;grid-template-columns:${manager ? "1fr" : "2fr 1fr"};gap:16px">
        <div><h2>New today</h2><div class="rule"></div><div class="rule"></div><div class="rule"></div></div>
        ${manager ? "" : `<div class="sbox"><h2 style="border:0;margin:0">Hours last week · ${(wl.totalMin / 60).toFixed(2)} h</h2><div style="font-size:7.5pt">${wlLine(wl.byAudience) || "No confirmed time."}</div></div>`}</div>
      </div></div>`;
  }
  function doPrint(which) { S.view = which; render(); document.querySelectorAll(".view").forEach(v => v.classList.toggle("printing", v.id === "view-" + which)); setTimeout(() => window.print(), 50); }
  const printTarget = () => S.view === "manager" ? "manager" : S.view === "focus" ? "focus" : S.view === "projects" ? "projects" : S.view === "accounts" ? "accounts" : S.view === "events" ? "events" : S.view === "calendar" ? "calendar" : "print";   // 00.05: Ctrl+P on Daily Focus prints Daily Focus

  // ---------- help ----------
  function openHelp(sec) {
    $("#help").classList.add("open"); const el = document.getElementById("help-" + sec);
    const hb = document.querySelector(".helpbody"); $("#help-close").focus(); if (el) hb.scrollTop = el.offsetTop - 8;
  }
  function toast(msg) { const t = $("#toast"); t.textContent = msg; t.classList.remove("hidden"); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.add("hidden"), 3500); }

  // ---------- files ----------
  function pickFile(accept, cb) { const i = document.createElement("input"); i.type = "file"; i.accept = accept; i.onchange = () => { const f = i.files[0]; if (!f) return; const r = new FileReader(); r.onload = () => cb(f.name, String(r.result)); r.readAsText(f); }; i.click(); }
  function parseSnapshotText(name, text) {
    if (/\.csv$/i.test(name)) return R.snapshotFromCSV(text);
    { const h = R.hubFileFromText(text); if (h) throw new Error(R.hubFileMessage(h)); }   // 00.18.003: a Hub pack file (window.DASH_CI_PACK = …) is never an inbox snapshot
    const m = text.match(/window\.[A-Z][A-Z0-9_]*SNAPSHOT\s*=\s*([\s\S]*?);?\s*$/); return JSON.parse(m ? m[1] : text);   // 00.03: older snapshot.js variable names too
  }
  function download(name, obj, text) { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([text != null ? text : JSON.stringify(obj, null, 1)], { type: "application/json" })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); }
  // 00.11.002: File → Open snapshot… also saves the snapshot encrypted as inbox-snapshot.json.enc (to the Data folder, or the hub when
  // the hub is the store; the normal sync carries it to other computers).  The newer generated_at wins; an older or equal one is not written.
  async function openSnapshotFile(n, raw) {
    if (S.vault && S.vault.kr && !S.vault.key) { banner("🔒 Unlock first (File → Encryption…): an opened snapshot is saved encrypted.", true); return false; }
    { const h = R.looksLikeHubFile(raw); if (h) { banner("Snapshot not loaded: " + R.hubFileMessage(h) + "  The previous data is kept.", true); return false; } }   // 00.18.003: before any other check
    if (raw && !raw.example && futureSnap(raw)) { const m = `${n}: generated_at is in the future; not used`; S.fileProblems[n] = m; if (!S.problems.includes(m)) S.problems.push(m); banner("⚠ " + m, true); renderSync(); return false; }
    if (!(await useSnapshot(raw, "opened file"))) return false;
    await DB.set("openedSnapshot", raw);
    if (raw.example) { toast("Opened " + n); return true; }
    if (!canSaveToFolder()) { toast(`Opened ${n}.  Encrypt the Data folder to sync opened snapshots.`); return true; }
    const target = "inbox-snapshot.json" + ENC; let keep = false;
    try { const old = JSON.parse(await V.decrypt(S.vault.key, S.vault.kr, (await readName(target)).text, "snapshot")); R.readSnapshot(old); if (!futureSnap(old) && new Date(old.generated_at) >= new Date(raw.generated_at)) keep = true; } catch (e) { /* none yet, or unreadable: replace it */ }
    if (keep) { toast(`Opened ${n}.  The synced snapshot is the same or newer, so it was kept.`); return true; }
    try { await track(writeVerified(target, "snapshot", JSON.stringify(raw))); toast(`Opened ${n} (${raw.generated_at}).  Saved encrypted; it syncs to your other computers.`); if (S.hub && !S.hubOnly) syncNow(); }
    catch (e) { banner(`Opened ${n}, but saving it encrypted failed (${e.message || e}).  It is used on this computer only for now.`, true); }
    return true;
  }

  // ---- 00.18.002 Competitive & Industry Info (sanitized Hub snapshot, encrypted only) ----
  function clearCiMem() {
    S.ciPack = null; S.ciLoaded = false; S.ciExample = false; S.ciDenied = 0;
    S.ciDecisions = null; S.ciPairing = null; S._ciSitrepDoc = null; S.ciSitrepOpen = false;
    S._ciExLoading = false; S.ciRulesLoaded = false;
    if (window.DASH && DASH.ciAllow && DASH.ciAllow.clearRules) DASH.ciAllow.clearRules();
    if (S.vault && S.vault.kr) { S.contacts = null; S.accLoaded = false; }
  }
  function ciLocked() { return !!(S.vault && S.vault.kr && !S.vault.key); }
  const CI_NAME = "ci-pack.js", CI_STORE = "review-store.json", CI_RULES = "ci-rules.json";
  const CI_RULES_MSG = "Industry info import refused: the rules file ci-rules.json is not in the Data folder.  Copy ci-rules.json (supplied separately with your Strategy Hub setup, never in the public repo) into the Data folder, unlock the folder, and import again.  It is encrypted on the next sync and the plain copy is deleted.  Nothing was imported.";
  Object.assign(S, { ciPack: null, ciLoaded: false, ciExample: false, ciDenied: 0, ciDirty: false });
  async function readEncNamed(name, purpose) {
    const raw = await (await S.dir.getFileHandle(name + ".enc")).getFile();
    return V.decrypt(S.vault.key, S.vault.kr, await raw.text(), purpose);
  }
  // 00.18.002: region and brand-wording lists live in ci-rules.json.enc (purpose ci-rules),
  // never in the public tree.  A Hub pack import is refused until the file is present and valid.
  async function loadCiRules() {
    if (!(window.DASH && DASH.ciAllow)) return false;
    if (DASH.ciAllow.rulesReady()) { S.ciRulesLoaded = true; S.ciRulesBad = ""; return true; }
    if (ciLocked() || !canSaveToFolder()) { DASH.ciAllow.clearRules(); S.ciRulesLoaded = false; return false; }
    let bad = "";
    const notFound = e => !!e && (e.name === "NotFoundError" || /not found/i.test(e.message || ""));
    try {
      try {
        const text = await readEncNamed(CI_RULES, "ci-rules");
        DASH.ciAllow.setRules(JSON.parse(text));
        S.ciRulesLoaded = DASH.ciAllow.rulesReady(); S.ciRulesBad = "";
        return S.ciRulesLoaded;
      } catch (e) { if (!notFound(e)) bad = CI_RULES + ENC + ": " + ((e && e.message) || e); /* try a plaintext seed next; encryptPlain / the block below will encrypt and delete it */ }
      try {
        const f = await (await S.dir.getFileHandle(CI_RULES)).getFile();
        const text = await f.text();
        const raw = JSON.parse(text);
        DASH.ciAllow.setRules(raw);
        if (canSaveToFolder()) {
          await track(storeWrite("ci-rules", () => writeVerified(CI_RULES + ENC, "ci-rules", JSON.stringify(raw))));
          let gone = false;
          try { if (S.dir.removeEntry) { await S.dir.removeEntry(CI_RULES); gone = true; } } catch (e2) { /* reported below */ }
          if (!gone) { S.fileProblems[CI_RULES] = CI_RULES + ": encrypted, but the plain file couldn't be deleted; delete it by hand"; }
        }
        S.ciRulesLoaded = DASH.ciAllow.rulesReady(); S.ciRulesBad = "";
        return S.ciRulesLoaded;
      } catch (e) { if (!notFound(e)) bad = CI_RULES + ": " + ((e && e.message) || e); /* else none in the folder yet */ }
    } catch (e) { /* ignore */ }
    DASH.ciAllow.clearRules();
    S.ciRulesLoaded = false; S.ciRulesBad = bad;
    return false;
  }
  const CI_RULES_AUTO_MSG = "Industry info import refused: the rules file ci-rules.json is not in the Data folder, so the Strategy Hub pack waiting there was not imported and is left in place.  Copy ci-rules.json (supplied separately with your Strategy Hub setup, never in the public repo) into the Data folder; the next sync encrypts it and imports the pack.  Nothing was imported.";
  const CI_BANNER_PREFIX = "Industry info import refused:";
  // 00.18.004 (L5): a rules file that is present but unusable gets its own wording; S.ciRulesBad is set by loadCiRules.
  const ciRulesBanner = auto => S.ciRulesBad
    ? `${CI_BANNER_PREFIX} the rules file is in the Data folder but cannot be used (${S.ciRulesBad}).  Replace it with a valid ci-rules.json (supplied separately with your Strategy Hub setup, never in the public repo) and sync again.  ${auto ? "The Strategy Hub pack waiting there was not imported and is left in place.  " : ""}Nothing was imported.`
    : (auto ? CI_RULES_AUTO_MSG : CI_RULES_MSG);
  S.ciAutoDone = {};   // pack file name -> { sig, line }: refused, or encrypted but not deletable; not looked at again until the file changes
  S.ciSaveFail = null; // { key, at, notified }: the last failed save of the winning pack; retried after a pause or when the file changes, and toasted once
  const CI_RETRY_MS = 60000;
  const packStamp = p => { const m = HUB_PACK_RE.exec(p.name); return m ? m[1] + m[2] : ""; };
  // 00.18.004: plain ci-pack-<stamp>.js files in the Data folder (the Hub's dashboardDataDir copy).  Every pack is read first; its
  // generated_at must be ISO 8601 with an offset and not in the future (10 minutes of clock skew allowed), or it is refused and
  // left in place.  The valid pack with the newest generated_at (the name stamp only breaks a tie) that is newer than the stored
  // pack's own generated_at goes through the same allowlist as Import Hub pack snapshot…, is stored as ci-pack.js.enc, and every
  // valid pack no newer than it is deleted only once that .enc reads back.  A refused, unreadable, or future pack is never deleted
  // and never replaces or pins the stored one.  Returns the toast text ("" when nothing needs saying).
  async function autoImportHubPacks(packs) {
    const A = window.DASH && DASH.ciAllow, msgs = [];
    const waiting = why => { packs.forEach(p => { S.fileProblems[p.name] = `${p.name}: Strategy Hub pack waiting; ${why}`; }); return ""; };
    if (!canSaveToFolder()) return waiting("it is imported only into an encrypted, unlocked Data folder (File → Encryption…)");
    if (S.accExample || S.projExample || (S.snap && S.snap.example)) return waiting("load your real data first; a pack is never mixed with example data");
    if (!A) return waiting("the pack allowlist is not loaded");
    const rulesWait = () => { banner(ciRulesBanner(true), true); return waiting(S.ciRulesBad ? "the rules file cannot be used, so it was not imported and is left in place" : "ci-rules.json is not in the Data folder, so it was not imported and is left in place"); };
    await loadCiRules();
    if (!A.rulesReady()) return rulesWait();
    if (($("#banner").textContent || "").startsWith(CI_BANNER_PREFIX)) banner("");
    const now = nowDate().getTime(), cands = [];
    const refuse = (p, why, toastIt) => { const line = `${p.name}: Strategy Hub pack refused (${why}); not imported, left in place`; S.ciAutoDone[p.name] = { sig: p.sig, line }; S.fileProblems[p.name] = line; if (toastIt) msgs.push(`⚠ The Strategy Hub pack ${p.name} was refused (${why}).  Nothing was imported from it.`); };
    for (const p of packs) {
      const done = S.ciAutoDone[p.name];
      if (done && done.sig === p.sig) { S.fileProblems[p.name] = done.line; continue; }
      delete S.ciAutoDone[p.name]; delete S.fileProblems[p.name];
      let text; try { text = (await readName(p.name)).text; } catch (e) { S.fileProblems[p.name] = `${p.name}: unreadable (${e.message || e})`; continue; }
      let parsed; try { parsed = A.parseSnapshotText(text); } catch (e) { refuse(p, (e && e.message) || e, true); continue; }
      if (parsed && parsed.example) { refuse(p, "example pack; example data is never stored in the Data folder", true); continue; }
      const g = A.checkGeneratedAt(parsed && parsed.generated_at, now);
      if (!g.ok && g.future) { S.fileProblems[p.name] = `${p.name}: Strategy Hub pack waiting; its generated_at is in the future, so it is not imported and is left in place`; continue; }
      if (!g.ok) { refuse(p, g.why, true); continue; }
      cands.push({ p, parsed, ms: g.ms });
    }
    cands.sort((x, y) => (y.ms - x.ms) || packStamp(y.p).localeCompare(packStamp(x.p)) || (y.p.m - x.p.m));
    await loadCiPack();
    const sg = S.ciPack && !S.ciExample ? A.checkGeneratedAt(S.ciPack.generated_at, now) : { ok: false };
    const storedMs = sg.ok ? sg.ms : -Infinity;   // a stored pack with no usable time never blocks a valid newer one
    let win = null, result = null;
    for (const c of cands) {
      if (c.ms <= storedMs) break;   // this one and every older one is not newer than what is stored
      try { result = A.sanitizePack(c.parsed, { requireGeneratedAt: true, nowMs: now }); win = c; break; }
      catch (e) {
        if (e && e.code === "no-ci-rules") return rulesWait();
        c.refused = true; refuse(c.p, (e && e.message) || e, true);
      }
    }
    if (win) {
      const key = win.p.name + ":" + win.p.sig, fail = S.ciSaveFail;
      if (fail && fail.key === key && Date.now() - fail.at < CI_RETRY_MS) { S.fileProblems[win.p.name] = fail.line; return msgs.join("  "); }   // a recent failure for this same file: wait, quietly
      const prev = { pack: S.ciPack, ex: S.ciExample, denied: S.ciDenied };
      S.ciPack = result.pack; S.ciExample = false; S.ciDenied = result.denied.length; S.ciLoaded = true;
      try {
        await saveCiPack();
        if ((await readEncNamed(CI_NAME, "cipack")) !== JSON.stringify(S.ciPack)) throw new Error("read-back check failed");
        S.ciSaveFail = null;
      } catch (e) {
        S.ciPack = prev.pack; S.ciExample = prev.ex; S.ciDenied = prev.denied;
        const line = `${win.p.name}: Strategy Hub pack not stored (${(e && e.message) || e}); left in place and retried after a pause or when the file changes`;
        const again = fail && fail.key === key;
        S.ciSaveFail = { key, at: Date.now(), notified: true, line };
        S.fileProblems[win.p.name] = line;
        if (!again) msgs.push(`⚠ The Strategy Hub pack ${win.p.name} could not be stored encrypted.  It is left in place.`);
        return msgs.join("  ");
      }
    }
    const del = cands.filter(c => !c.refused);   // every valid pack is no newer than the one just stored (or than the stored one): safe to drop once read back
    let gone = 0, left = 0;
    for (const c of del) {
      try { await S.dir.removeEntry(c.p.name); gone++; delete S.fileProblems[c.p.name]; }
      catch (e) { left++; const line = `${c.p.name}: encrypted, but the plain file couldn't be deleted; delete it by hand`; S.ciAutoDone[c.p.name] = { sig: c.p.sig, line }; S.fileProblems[c.p.name] = line; }
    }
    if (win && S.view === "ci") render();
    const delTxt = gone ? `  ${gone} plain pack file(s) deleted.` : "", leftTxt = left ? `  ⚠ ${left} plain file(s) couldn't be deleted; delete by hand.` : "";
    if (win) msgs.push(`Industry info: imported ${result.counts.items} item(s) and ${result.counts.projects} project(s) from ${win.p.name}.${result.counts.denied ? "  " + result.counts.denied + " omitted by the allowlist." : ""}${delTxt}${leftTxt}`);
    else if (del.length) msgs.push(`Industry info: the Strategy Hub pack ${del[0].p.name} is not newer than the one already imported, so it was not imported.${delTxt}${leftTxt}`);
    return msgs.join("  ");
  }
  async function saveCiPack() {
    if (!S.ciPack || S.ciExample) return;
    if (!canSaveToFolder()) return;
    const body = JSON.stringify(S.ciPack);
    await track(storeWrite("cipack", () => writeVerified(CI_NAME + ".enc", "cipack", body)));
    await track(DB.set("ciPack", S.ciPack));
  }
  async function loadCiPack() {
    if (S.ciLoaded) return;
    if (ciLocked()) { S.ciLoaded = true; return; }
    try {
      if (canSaveToFolder()) {
        try {
          const text = await readEncNamed(CI_NAME, "cipack");
          S.ciPack = JSON.parse(text); S.ciExample = false; S.ciLoaded = true; return;
        } catch (e) { /* try the encrypted cache next */ }
        try {
          const cached = await DB.get("ciPack");
          if (cached && cached.items) { S.ciPack = cached; S.ciExample = false; S.ciLoaded = true; return; }
        } catch (e) { /* no cache */ }
      }
    } catch (e) { /* fall through */ }
    S.ciLoaded = true;
  }
  function ingestCiText(name, text) {
    const allow = (window.DASH && DASH.ciAllow) ? DASH.ciAllow : null;
    if (!allow) throw new Error("The pack allowlist is not loaded.");
    const parsed = allow.parseSnapshotText(text);
    const result = allow.sanitizePack(parsed, parsed.example ? {} : { requireGeneratedAt: true, nowMs: nowDate().getTime() });   // 00.18.004: a real pack needs its own valid, not-future generated_at
    S.ciPack = result.pack; S.ciExample = !!parsed.example; S.ciDenied = result.denied.length; S.ciLoaded = true;
    return result;
  }
  function renderCiView() {
    const el = $("#view-ci"); if (!el || !window.DASH || !DASH.ci) return;
    if (ciLocked()) { DASH.ci.render(el, null, {}, { locked: true }); return; }
    if (!S.ciLoaded) { loadCiPack().then(() => { if (S.view === "ci") render(); }); el.innerHTML = "<p class=\"faint\">Loading Competitive &amp; Industry Info…</p>"; return; }
    if (!S.ciPack && !S.vault.kr && !S._ciExLoading) {
      S._ciExLoading = true;
      loadScript("examples/example-ci-pack.js").then(() => {
        S._ciExLoading = false;
        if (window.DASH_CI_PACK) {
          try {
            const r = (DASH.ciAllow).sanitizePack(window.DASH_CI_PACK, {allowWithoutRules: true});
            S.ciPack = r.pack; S.ciExample = true; S.ciDenied = r.denied.length;
          } catch (e) { toast(e.message || "The example snapshot failed the allowlist."); }
        }
        if (S.view === "ci") render();
      }).catch(() => { S._ciExLoading = false; if (S.view === "ci") render(); });
      el.innerHTML = "<p class=\"faint\">Loading example pack…</p>"; return;
    }
    if (!S.ciPack && S.vault && S.vault.kr) {
      DASH.ci.render(el, null, {}, { locked: false });
      const empty = el.querySelector(".ci-empty") || el;
      return;
    }
    if (!S.ciDecisions) { loadCiDecisions().then(() => { if (S.view === "ci") render(); }); }
    const q = {};
    new URLSearchParams(location.search).forEach((v, k) => { q[k] = v; });
    DASH.ci.render(el, S.ciPack, q, { example: S.ciExample, denied: S.ciDenied, review: (S.ciDecisions && S.ciDecisions.decisions) || {} });
    if (S.ciSitrepOpen && window.DASH && DASH.ciSitrep) {
      const wrap = document.createElement("div");
      wrap.innerHTML = DASH.ciSitrep.formHtml({region: q.region, country: q.country, area: q.area, stateDiv: q.stateDiv});
      el.appendChild(wrap);
      const form = wrap.querySelector("#ciSitrepForm");
      if (form) form.addEventListener("submit", ev => { ev.preventDefault(); runCiSitrep("template", form); });
    }
  }
  function ciSitrepFilters(form) {
    const fd = form ? new FormData(form) : new FormData();
    return {region: (fd.get("region") || "").trim(), country: (fd.get("country") || "").trim(), stateDiv: (fd.get("stateDiv") || "").trim(), area: (fd.get("area") || "").trim(), audience: fd.get("audience") || "team"};
  }
  async function loadCiToken() {
    if (S.ciPairing) return S.ciPairing;
    try {
      let text = null;
      if (canSaveToFolder()) {
        try { const f = await (await S.dir.getFileHandle("hub-pairing.json.enc")).getFile(); text = await V.decrypt(S.vault.key, S.vault.kr, await f.text(), "hub-pairing"); } catch (e) { text = null; }
      }
      if (!text) { const enc = await DB.get("hubPairingEnc"); if (enc && S.vault && S.vault.key) text = await V.decrypt(S.vault.key, S.vault.kr, enc, "hub-pairing"); }
      if (text) { const o = JSON.parse(text); S.ciPairing = o.token || o.pairingToken || ""; }
    } catch (e) { S.ciPairing = S.ciPairing || ""; }
    return S.ciPairing;
  }
  async function runCiSitrep(mode, form) {
    const filters = ciSitrepFilters(form);
    const out = (form && form.querySelector("#ciSitrepOut")) || document.getElementById("ciSitrepOut");
    if (mode === "token") { ACTIONS.storeCiToken(); return; }
    if (mode === "html") {
      if (!S._ciSitrepDoc) { toast("Build a template first."); return; }
      const html = DASH.ciSitrep.toHtml(S._ciSitrepDoc);
      const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([html], {type:"text/html"})); a.download = "ci-sitrep.html"; a.click();
      return;
    }
    if (mode === "server") {
      try {
        await DASH.ciSitrep.probeHealth();
      } catch (e) { toast("The local Hub server is not reachable.  The offline template is below."); mode = "template"; }
    }
    if (mode === "server") {
      const token = await loadCiToken();
      if (!token) { toast("Store a pairing token first (SITREP → Store pairing token…), then try again."); ACTIONS.storeCiToken(); return; }
      try {
        const payload = DASH.ciSitrep.requestPayload(filters, S.ciPack, DASH.ciSitrep.buildTemplate(S.ciPack, filters));
        const res = await DASH.ciSitrep.postSitrep(token, payload);
        const doc = DASH.ciSitrep.normalizeDoc(res, {mode:"server", generatedAt: new Date().toISOString()});
        if (doc && doc.sections) { S._ciSitrepDoc = doc; DASH.ciSitrep.renderDoc(out, S._ciSitrepDoc); toast("SITREP drafted by the local Hub server."); return; }
        toast("The server did not return a SITREP document.  Showing the offline template.");
      } catch (e) { toast((e && e.message) || "The server request failed.  Showing the offline template."); }
    }
    S._ciSitrepDoc = DASH.ciSitrep.buildTemplate(S.ciPack, filters);
    DASH.ciSitrep.renderDoc(out, S._ciSitrepDoc);
  }
  function goCi(st) {
    if (typeof history !== "undefined" && history.replaceState) history.replaceState(null, "", DASH.ci.queryFor(st));
    else location.search = DASH.ci.queryFor(st).slice(1);
    render();
  }
  document.addEventListener("click", function (e) {
    const sit = e.target.closest && e.target.closest("[data-ci-sitrep]");
    if (sit) { e.preventDefault(); runCiSitrep(sit.getAttribute("data-ci-sitrep"), sit.closest("form")); return; }
    const dec = e.target.closest && e.target.closest("[data-ci-decide]");
    if (dec) { e.preventDefault(); applyCiDecision(dec.getAttribute("data-ci-id"), dec.getAttribute("data-ci-decide")); return; }
    if (S.view !== "ci" || !window.DASH || !DASH.ci) return;
    const q = {}; new URLSearchParams(location.search).forEach((v, k) => { q[k] = v; });
    if (DASH.ci.applyClick(e, DASH.ci.parseState(q), goCi)) { e.preventDefault(); }
  });
  document.addEventListener("change", function (e) {
    if (S.view !== "ci" || !window.DASH || !DASH.ci) return;
    const q = {}; new URLSearchParams(location.search).forEach((v, k) => { q[k] = v; });
    DASH.ci.applyChange(e, DASH.ci.parseState(q), goCi);
  });
  document.addEventListener("keydown", function (e) {
    if (S.view !== "ci" || !window.DASH || !DASH.ci) return;
    const q = {}; new URLSearchParams(location.search).forEach((v, k) => { q[k] = v; });
    DASH.ci.applySearch(e, DASH.ci.parseState(q), goCi);
  });

  function renderCiContacts() {
    const el = $("#view-contacts"); if (!el || !window.DASH || !DASH.ciContacts) return;
    if (ciLocked()) { DASH.ciContacts.render(el, null, { locked: true }); return; }
    DASH.ciContacts.render(el, S.contacts, { example: !S.contacts || S.accExample });
  }
  function downloadText(name, text, mime) {
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([text], {type: mime || "application/json"})); a.download = name; a.click();
  }
  function mergeImportedContacts(incoming) {
    const cur = (S.contacts && S.contacts.contacts) || [];
    const merged = DASH.ciContacts.mergeByEmail(cur, incoming);
    S.contacts = { schema_version: 1, updated_at: new Date().toISOString(), contacts: merged };
    S.accLoaded = true;
  }

  async function saveCiDecisions() {
    S.ciDecisions = S.ciDecisions || (window.DASH && DASH.ciReview ? DASH.ciReview.emptyStore() : {schema_version:1, decisions: Object.create(null)});
    if (!canSaveToFolder()) { toast("Review decisions are saved only when the Data folder is encrypted and unlocked."); return; }
    const body = JSON.stringify(S.ciDecisions);
    await track(storeWrite("reviewstore", () => writeVerified(CI_STORE + ".enc", "reviewstore", body)));
    await track(DB.set("reviewStore", S.ciDecisions));
  }
  async function loadCiDecisions() {
    if (S.ciDecisions) return;
    if (ciLocked() || !canSaveToFolder()) {
      S.ciDecisions = (window.DASH && DASH.ciReview) ? DASH.ciReview.emptyStore() : {schema_version:1, decisions: Object.create(null)};
      return;
    }
    try {
      try { S.ciDecisions = JSON.parse(await readEncNamed(CI_STORE, "reviewstore")); return; } catch (e) {}
      try { const cached = await DB.get("reviewStore"); if (cached) { S.ciDecisions = cached; return; } } catch (e) {}
    } catch (e) {}
    S.ciDecisions = (window.DASH && DASH.ciReview) ? DASH.ciReview.emptyStore() : {schema_version:1, decisions: Object.create(null)};
  }
  async function applyCiDecision(id, action) {
    if (!id || !window.DASH || !DASH.ciReview) return;
    if (!canSaveToFolder()) { toast("Review decisions need an encrypted, unlocked Data folder (File → Encryption…).  Nothing was saved."); return; }
    const note = window.prompt("Optional note for the Strategy Hub (the Hub remains the system of record).  Leave blank for none.", "") || "";
    S.ciDecisions = DASH.ciReview.applyDecision(S.ciDecisions || DASH.ciReview.emptyStore(), id, action, note, new Date().toISOString());
    await saveCiDecisions();
    toast("Recorded " + action + " for " + id + ".  Export review decisions and merge them in the Strategy Hub, which is the system of record.");
    render();
  }
  function ymdCT(d) {
    return new Intl.DateTimeFormat("en-CA", {timeZone:"America/Chicago", year:"numeric", month:"2-digit", day:"2-digit"}).format(d || new Date());
  }

  const ACTIONS = {
    open: () => pickFile(".js,.json,.csv", async (n, t) => { let raw; try { raw = parseSnapshotText(n, t); } catch (e) { banner("Could not read " + n + ": " + e.message, true); return; }
      await openSnapshotFile(n, raw); }),
    export: async () => { if (S.vault.kr && !confirm("This saves your local data unencrypted (plain JSON) to Downloads. Continue?")) return; download(`dash-local-data-${S.today}.json`, await DB.exportAll()); },
    import: () => pickFile(".json", async (n, t) => { try { const r = await DB.importAll(JSON.parse(t)); toast(`Imported local data${r && r.dropped ? ` (${r.dropped} event(s) from other machines ignored)` : ""}. Reloading…`); setTimeout(reloadSafely, 600); } catch (e) { banner("Import failed: " + e.message, true); } }),
    clear: () => clearDialog(),
    exportCSV: () => { if (S.vault.kr && !confirm("This saves your time entries unencrypted (CSV) to Downloads. Continue?")) return; const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([R.timeEntriesCSV(S.entries)], { type: "text/csv" })); a.download = `dash-time-entries-${S.today}.csv`; a.click(); toast(`Exported ${S.entries.length} time entries (CSV).`); },
    repairClock: () => repairClock(), undoClockOverride: () => undoClockOverride(), encryption: () => encryptionDialog(), install: () => installApp(),
    connect: () => connectFolder(), syncNow: () => syncNow(true), hub: () => hubDialog(),
    saveTimeFile: () => { if (S.vault.kr && !confirm("This saves your time file unencrypted (plain JSON) to Downloads. Continue?")) return;  download(R2.fileName(S.machine), null, R2.serialize(S.machine, S.own, new Date().toISOString())); toast(`Saved ${R2.fileName(S.machine)}. Put it in the Data folder.`); },
    openTimeFiles: () => pickFiles(".json", files => { files.forEach(([n, t]) => { const r = R2.parseTimeFile(t, n); S.fileEvents["picked:" + n] = r.events; if (r.bad) S.problems.push(r.bad); }); recompute(); render(); toast(`Merged ${files.length} time file(s).`); }),
    importLog: () => pickFile(".md,.txt", (n, t) => importLog(n, t)), logCall: () => logCall($("#asof")),
    print: () => doPrint("print"), printManager: () => doPrint("manager"), printFocus: () => doPrint("focus"), reload: () => reloadSafely(),
    keyAccounts: () => keyAccountsDialog(), vFocus: () => setView("focus"), vDash: () => setView("dashboard"), vWork: () => setView("workload"), vPrint: () => setView("print"), vManager: () => setView("manager"), vProjects: () => setView("projects"), vKanban: () => setView("kanban"), vInsights: () => setView("insights"), vCi: () => setView("ci"), vContacts: () => setView("contacts"), vAccounts: () => setView("accounts"), vEvents: () => setView("events"), vCalendar: () => setView("calendar"),
    importEvents: () => pickFiles(".md,text/markdown", files => importEventsFiles(files)), printEvents: () => doPrint("events"), links: () => linksDialog(), samLink: () => samDialog(), notebook: () => notebookDialog(), outbox: () => openOutbox(),
    importAccounts: () => pickFiles(".md,text/markdown", files => importAccountFiles(files)), importContacts: () => pickFile(".csv,text/csv", (n, t) => importContactsFile(n, t)), printAccounts: () => doPrint("accounts"),
    printProjects: () => doPrint("projects"), exportProjects: () => exportProjects("csv"), exportProjectsXlsx: () => exportProjects("xlsx"), exportProjectsGraph: () => exportProjects("graph"), importPlanner: () => importPlanner(), importProjectJson: () => pickFile(".json,application/json", (n, t) => importProjectJson(n, t)),
    hHelp: () => openHelp("help"), hHow: () => openHelp("howdoi"), hFaq: () => openHelp("faq"), hQuick: () => openHelp("quick"), hRev: () => openHelp("rev"), hKeys: () => openHelp("keys"),
  };
  // ======================================================================================================================
  // 00.11.000: time tracking (header timer bar, Add past, time report, snapshot feed), Log Touch, Agenda, Quick Launch and
  // Copy for manager.  The time store is encrypted only (time-store.json.enc and the SECRET "timeStore" cache); nothing of it is
  // written while locked or without an encrypted Data folder, and it never goes into Export local data.
  // ======================================================================================================================
  const TL = DASH.timelog, AG = DASH.agenda, TM = DASH.mreport;
  const TIMESTORE_NAME = "time-store.json", REPORTS_NAME = "reports-store.json";
  Object.assign(S, { tstore: TL.emptyStore(), tLoaded: false, timer: null, tLast: null, tg: "work", tType: "research", tAcc: "", tProj: "", tPast: false, tRep: "week", tGroups: new Set(TL.GROUPS), tDirty: false, tNotice: null,
    ag: { mode: "week", anchor: null }, rstore: null, rLoaded: false, mgrMonth: null, mgrTicks: null, mgrOpen: true });
  const tExample = () => !!(S.snap && S.snap.example);
  const tCanSave = () => !tExample() && !!(S.vault && S.vault.kr && S.vault.key);   // encrypted and unlocked only: never plaintext
  const accLabel = a => TL.accountLabel(a, CFG);
  function tAccounts() { const names = S.snap ? S.snap.accounts.map(a => a.name) : []; return TL.FIXED_ACCOUNTS.concat(names.filter(n => !TL.FIXED_ACCOUNTS.includes(n)).sort((a, b) => a.localeCompare(b))); }
  function tProjects() { const ps = S.projStore && Array.isArray(S.projStore.plans) ? S.projStore.plans.map(p => p.name).filter(Boolean) : []; return [...new Set(ps)].sort((a, b) => a.localeCompare(b)); }
  const tEntries = () => TL.live(S.tstore);
  async function loadTime() {
    if (S.tLoaded) return; if (S.vault && S.vault.kr && !S.vault.key) return;   // locked: nothing is read
    if (tExample()) { S.tLoaded = true; if (!Object.keys(S.tstore.entries).length) S.tstore = exampleTime(); return; }
    try { const c = await DB.get("timeStore"); if (c && c.schema_version === 1) S.tstore = TL.merge(S.tstore, TL.readStore(c)); } catch (e) { /* a bad cache re-syncs from the folder */ }
    try { const tm = await DB.get("timeTimer"); if (tm && !TL.timerProblem(tm)) { S.timer = tm; S.tg = tm.group; S.tType = tm.type; S.tAcc = tm.account; S.tProj = tm.project || ""; } } catch (e) { /* ignore */ }
    try { const l = await DB.get("timeLast"); if (l && TL.GROUPS.includes(l.group)) S.tLast = l; } catch (e) { /* ignore */ }
    S.tLoaded = true; unsyncedLoad(); await loadOutbox(); await restorePending();
  }
  function exampleTime() {   // fictional entries for EXAMPLE DATA (screen only, never saved)
    let s = TL.emptyStore(); const at = "2026-01-01T00:00:00Z", w = TL.weekRange(S.today).from, d = i => R.addDays(w, i);
    [[0, "work", "design", 150, "Northwind Example", "Hall 2 layout"], [0, "touch", "call", 30, "Contoso Example", null], [1, "travel", "driving", 90, "Travel/General", null], [1, "work", "review_qa", 120, "Internal", "Template refresh"],
     [2, "relationship", "meal", 75, "Fabrikam Example", null], [2, "touch", "email", 25, "Northwind Example", "Hall 2 layout"], [3, "work", "quoting_bom", 95, "Contoso Example", "Site walkdown"], [3, "travel", "flight", 160, "Travel/General", null],
     [4, "work", "coordination", 60, "Fabrikam Example", null], [4, "touch", "in_person", 45, "Fabrikam Example", null], [-10, "work", "research", 200, "Internal", null]]
      .forEach(([i, gp, ty, m, a, p], k) => { const day = d(i); s = TL.put(s, { id: "T-" + day.replace(/-/g, "") + "-" + (0xa0000000 + k).toString(16), date: day, start: null, minutes: m, group: gp, type: ty, account: a, project: p, notes: "", x_text: "", source: "example" }, at); });
    return s;
  }
  // 00.11.001: saves run on their own.  A failed save keeps the store dirty, is parked in the encrypted pending queue (survives a
  // reload or update) and retries with backoff; nothing is dropped and the sync chip only shows the status.
  async function saveTime() {
    if (!tCanSave()) { if (!tExample()) S.tDirty = true; return; }
    S.tDirty = true;
    try { await DB.set("timeStore", S.tstore); } catch (e) { await persistPending(); }   // the folder write below still runs
    if (!(S.dir && S.granted !== false)) { await persistPending(); return; }   // saved on its own once the folder is connected (sync calls saveTime while dirty)
    try {
      try { const h = await S.dir.getFileHandle(TIMESTORE_NAME + ".enc"); const cur = TL.readStore(JSON.parse(await V.decrypt(S.vault.key, S.vault.kr, await (await h.getFile()).text(), "timestore"))); S.tstore = TL.merge(S.tstore, cur); } catch (e) { /* no file yet: write ours */ }   // 00.11.000: merge the folder copy first
      await writeVerified(TIMESTORE_NAME + ".enc", "timestore", JSON.stringify(S.tstore));
      S.tDirty = false;
      try { await DB.set("timeStore", S.tstore); } catch (e) { /* the folder copy is saved */ }
      settleRetry();
    } catch (e) {
      S.tDirty = true; S.saveProblems.write = `Saving time to the Data folder failed (${e.message || e}); kept on this computer and retrying on its own`;
      await persistPending(); scheduleRetry(); renderSync();
    }
  }
  // ---------- 00.11.001: durable pending queue + automatic retry ----------
  // localStorage holds only an AES-GCM envelope (purpose "pending") of the unsaved time store and own events: never plaintext.
  const PQ_KEY = "dash-pending-v1", RETRY_S = [5, 15, 30, 60, 120, 300], PQ_MAX = 2 * 1024 * 1024;   // 00.11.002 (QA L2): the envelope is capped at 2 MB
  let retryN = 0, retryT = null, reopenKicked = false;
  // 00.11.002: the Outbox rides in the same envelope while a send is owed; QA M1: Accounts/Events/Links/Projects write failures are owed too.
  const saveOwed = () => !!(S.tDirty || S.ownDirty || S.ownCacheDirty || outboxOwed());
  async function persistPending() {
    if (!(S.vault && S.vault.kr && S.vault.key)) return false;
    try { const body = JSON.stringify({ v: 1, at: new Date().toISOString(), time: S.tstore, own: (S.own || []).filter(e => e.machine === S.machine), outbox: outboxOwed() || S.outbox.notes.length ? S.outbox : undefined });
      const env = await V.encrypt(S.vault.key, S.vault.kr, "pending", body);
      if (env.length > PQ_MAX) { pendingTooBig(); return false; }
      localStorage.setItem(PQ_KEY, env); if (S.saveProblems.pendingBig) { delete S.saveProblems.pendingBig; S.pendingHeld = false; } return true;
    } catch (e) { if (e && (e.name === "QuotaExceededError" || /quota/i.test(e.message || ""))) pendingTooBig(); return false; }
  }
  function pendingTooBig() { S.pendingHeld = true; S.saveProblems.pendingBig = "Pending saves are too large for this browser's storage; reload is held until the next save succeeds."; if (!S.problems.includes(S.saveProblems.pendingBig)) S.problems.push(S.saveProblems.pendingBig); renderSync(); }
  async function restorePending() {
    let t = null; try { t = localStorage.getItem(PQ_KEY); } catch (e) { return; } if (!t || !(S.vault && S.vault.key)) return;
    try { const o = JSON.parse(await V.decrypt(S.vault.key, S.vault.kr, t, "pending"));
      if (o.time) { S.tstore = TL.merge(S.tstore, TL.readStore(o.time)); S.tDirty = true; }
      if (Array.isArray(o.own) && o.own.length) { S.own = R2.dedupe((S.own || []).concat(o.own)); S.ownDirty = true; try { recompute(); } catch (e) { /* recomputed on the next sync */ } }
      if (o.outbox && Array.isArray(o.outbox.notes)) { try { const c = await DB.get("outbox"); if (c && Array.isArray(c.notes)) S.outbox = obMerge(c, S.outbox); } catch (e) { /* ignore */ } S.outbox = obMerge(S.outbox, o.outbox); S.outboxLoaded = true; renderOutboxChip(); }
      scheduleRetry(0);
    } catch (e) { S.problems.push("Pending saves could not be read (kept for the next unlock)"); }
  }
  function scheduleRetry(delayS) {
    if (retryT) return; const d = delayS !== undefined ? delayS : RETRY_S[Math.min(retryN, RETRY_S.length - 1)]; retryN++; S.retryLog.push(d);
    retryT = setTimeout(runRetry, d * 1000);
  }
  async function runRetry() { retryT = null; if (S.tDirty) await saveTime(); if (S.ownCacheDirty) { try { await DB.set("ownEvents", S.own); S.ownCacheDirty = false; } catch (e) { scheduleRetry(); } } if (S.ownDirty) await writeOwn(); if (outboxOwed()) await sendOutbox(S.outbox.sending); settleRetry(); }
  // 00.11.001: storage came back, retry the queue now.  00.11.002 (QA L1): at most once per backoff cycle, so a DB that keeps closing can't spin at 0 s.
  DB.setOnReopen(() => { if (saveOwed() && !reopenKicked) { reopenKicked = true; clearTimeout(retryT); retryT = null; scheduleRetry(0); } });
  function settleRetry() { if (saveOwed()) return; retryN = 0; reopenKicked = false; delete S.saveProblems.write; S.nbSend.err = null; if (S.saveProblems.pendingBig) { delete S.saveProblems.pendingBig; S.pendingHeld = false; } try { localStorage.removeItem(PQ_KEY); } catch (e) { /* ignore */ } }
  // ---- 00.11.002 (QA M1, M2): stores that save at the next sync (Accounts, Events, Links, Projects) ----
  const UNSYNCED_KEY = "dash-unsynced-v1";   // store names only, never data
  const STORE_FILE = { accounts: "accounts-store.json.enc", contacts: "contacts.json.enc", events: "events-store.json.enc", links: "links.json.enc", projects: "projects-store.json.enc" };
  function unsyncedSave() { try { if (S.unsyncedStores.size) localStorage.setItem(UNSYNCED_KEY, JSON.stringify([...S.unsyncedStores])); else localStorage.removeItem(UNSYNCED_KEY); } catch (e) { /* ignore */ } }
  function unsyncedLoad() { try { const a = JSON.parse(localStorage.getItem(UNSYNCED_KEY) || "[]"); if (Array.isArray(a)) a.filter(x => STORE_FILE[x]).forEach(x => S.unsyncedStores.add(x)); } catch (e) { /* ignore */ } }
  async function storeWrite(store, fn) {
    try { const r = await fn(); if (S.unsyncedStores.delete(store)) { unsyncedSave(); delete S.saveProblems["u:" + store]; renderSync(); } return r; }
    catch (e) {
      S.unsyncedStores.add(store); unsyncedSave();
      S.saveProblems["u:" + store] = `${STORE_FILE[store] || (store === "cipack" ? "ci-pack.js.enc" : store === "ci-rules" ? "ci-rules.json.enc" : store)}: not saved (${(e && e.message) || e}); kept on this computer; will save at the next sync`;
      if (e && typeof e === "object") counted.add(e);   // M2: not reported as "retrying on its own"
      renderSync(); throw e;
    }
  }
  function retryUnsynced() {
    if (!S.unsyncedStores.size || !canSaveToFolder()) return;
    for (const st of [...S.unsyncedStores]) {
      if (st === "projects" && S.projStore && !S.projExample) { S.projDirty = false; saveStore(); }
      else if ((st === "accounts" && S.accStore) || (st === "contacts" && S.contacts)) track(saveAccounts(st === "contacts" ? "contacts" : "accounts")).catch(() => {});
      else if (st === "events" && S.evStore) track(saveEvents()).catch(() => {});
      else if (st === "links" && S.linksStore) track(saveLinks(true)).catch(() => {});
    }
  }
  function useTimeFeed(raw) { if (tExample() || !raw) return; try { const inc = TL.readStore(raw), m = TL.merge(S.tstore, inc); const changed = !TL.same(m, S.tstore), stale = !TL.same(m, inc); S.tstore = m; if (changed) track(DB.set("timeStore", S.tstore)); if (stale || S.tDirty) track(saveTime()); } catch (e) { S.fileProblems[TIMESTORE_NAME + ".enc"] = `${TIMESTORE_NAME}.enc: ${e.message}`; } }
  // Snapshot "time" block (Q1A): merged by id on unlock; the same id is a correction and the newest generated_at wins.
  async function timeForSnapshot(s) {
    await loadTime(); if (!s || s.example || !s.time) return;
    if (!tCanSave()) { S.tNotice = "🔒 Time entries from the snapshot are waiting.  Unlock to add them."; return; }
    const r = TL.mergeFeed(S.tstore, s.time); S.tstore = r.store; S.tNotice = null;
    if (r.added || r.corrected) { await saveTime(); toast(`Time log: ${r.added} entr${r.added === 1 ? "y" : "ies"} added${r.corrected ? `, ${r.corrected} corrected` : ""} from the snapshot${r.review ? ` · ${r.review} need review` : ""}.`); }
  }
  function tAdd(e) { const p = TL.entryProblem(e); if (p) { toast("⚠ Not logged: " + p + "."); return false; } S.tstore = TL.put(S.tstore, e, nowDate().toISOString()); track(saveTime()); return true; }
  const zoneDay = iso => R.isoDay(iso), zoneHm = iso => { const h = R.hourCT(iso), hh = Math.floor(h), mm = Math.min(59, Math.round((h - hh) * 60)); return String(hh).padStart(2, "0") + ":" + String(mm).padStart(2, "0"); };   // the dashboard zone
  // ---------- header timer bar (design timer-option-3) ----------
  const opt = (v, l, sel) => `<option value="${esc(v)}"${v === sel ? " selected" : ""}>${esc(l)}</option>`;
  function renderTimer() {
    const el = $("#timerbar"); if (!el) return;
    if (!S.snap) { el.innerHTML = ""; return; }
    const run = !!S.timer, g0 = run ? S.timer.group : S.tg, types = TL.TYPES[g0], ty = run ? S.timer.type : (types.includes(S.tType) ? S.tType : types[0]), acc = run ? S.timer.account : S.tAcc, proj = run ? (S.timer.project || "") : S.tProj;
    const accs = tAccounts(), projs = tProjects(), dis = run ? " disabled" : "";
    const lock = S.vault && S.vault.kr && !S.vault.key ? `<span class="tbnote warnt">🔒 Unlock to save time</span>` : tExample() ? `<span class="tbnote faint">EXAMPLE DATA · not saved</span>` : !(S.vault && S.vault.kr) ? `<span class="tbnote warnt" title="Time is saved only encrypted.  File → Encryption… turns it on.">⚠ Not saved until the Data folder is encrypted</span>` : "";
    const review = tEntries().filter(e => e.review).length;
    el.innerHTML = `<div class="tbrow" role="group" aria-label="Time tracking">
      <div class="tbseg" role="radiogroup" aria-label="Group">${TL.GROUPS.map(k => `<button type="button" role="radio" class="tbg${k === g0 ? " on" : ""}" data-tg="${k}" aria-checked="${k === g0}"${dis}>${k === "relationship" ? "Relation" : TL.GROUP_LABEL[k]}</button>`).join("")}</div>
      <select id="tb-type" aria-label="Type"${dis}>${types.map(k => opt(k, TL.TYPE_LABEL[k], ty)).join("")}</select>
      <select id="tb-acc" class="${acc ? "" : "need"}" aria-label="Account (required)" aria-invalid="${!acc}"${dis}>${opt("", "Pick an account…", acc)}${accs.map(a => opt(a, accLabel(a), acc)).join("")}</select>${acc ? "" : `<span class="tbreq" aria-hidden="true">!</span>`}
      <select id="tb-proj" aria-label="Project (optional)"${dis}>${opt("", "— No project —", proj)}${projs.map(p => opt(p, p, proj)).join("")}</select>
      <span id="tb-clock" class="tbclock mono${run ? " run" : ""}" aria-live="off">${TL.clock(run ? TL.elapsed(S.timer, nowDate().getTime()) : 0)}</span>
      <button type="button" id="tb-go" class="tbgo${run ? " stop" : ""}${!run && !acc ? " dim" : ""}" ${!run && !acc ? 'title="Pick an account first"' : ""}>${run ? "Stop" : "Start"}</button>
      <span class="tbsep"></span>
      <button type="button" id="tb-resume" class="btn" ${S.tLast && !run ? "" : "disabled"} title="${S.tLast ? esc(`${TL.TYPE_LABEL[S.tLast.type]} · ${accLabel(S.tLast.account)}${S.tLast.project ? " · " + S.tLast.project : ""}`) : "Nothing to resume yet"}">↻ Resume last</button>
      <button type="button" id="tb-past" class="btn${S.tPast ? " on" : ""}" aria-expanded="${S.tPast}">+ Add past</button>
      ${review ? `<button type="button" class="chip warnt" id="tb-review" title="Entries from the snapshot with an account the dashboard doesn't know">${review} need review</button>` : ""}${lock}${S.tNotice ? `<span class="tbnote warnt">${esc(S.tNotice)}</span>` : ""}</div>
      ${S.tPast ? `<div class="tbrow tbpast" role="group" aria-label="Add a past entry"><span class="cap">Add past entry</span>
        <input id="tp-dur" class="mono" size="7" value="1:00" aria-label="Duration (for example 90, 1h 30m or 1:30)"><input id="tp-date" type="date" value="${S.today}" aria-label="Date">
        <select id="tp-acc" class="${S.tpAcc ? "" : "need"}" aria-label="Account (required)">${opt("", "Pick an account…", S.tpAcc || "")}${accs.map(a => opt(a, accLabel(a), S.tpAcc || "")).join("")}</select>
        <select id="tp-proj" aria-label="Project (optional)">${opt("", "— No project —", "")}${projs.map(p => opt(p, p, "")).join("")}</select>
        <select id="tp-type" aria-label="Type">${TL.GROUPS.map(k => `<optgroup label="${TL.GROUP_LABEL[k]}">${TL.TYPES[k].map(t => opt(k + ":" + t, TL.TYPE_LABEL[t], g0 + ":" + ty)).join("")}</optgroup>`).join("")}</select>
        <button type="button" id="tp-save" class="btn primary">Save entry</button><span id="tp-err" class="warnt" role="alert"></span></div>` : ""}`;
  }
  function tick() { const c = $("#tb-clock"); if (c && S.timer) c.textContent = TL.clock(TL.elapsed(S.timer, nowDate().getTime())); }
  setInterval(tick, 1000);
  async function timerStart(from) {
    const t = Object.assign({ started_at: nowDate().toISOString() }, from || { group: S.tg, type: TL.TYPES[S.tg].includes(S.tType) ? S.tType : TL.TYPES[S.tg][0], account: S.tAcc, project: S.tProj || null });
    const p = TL.timerProblem(t); if (p) { toast("⚠ " + p[0].toUpperCase() + p.slice(1) + " first."); const a = $("#tb-acc"); if (a) a.focus(); return; }
    S.timer = t; S.tg = t.group; S.tType = t.type; S.tAcc = t.account; S.tProj = t.project || ""; if (!tExample()) track(DB.set("timeTimer", t)); renderTimer();
  }
  async function timerStop() {
    if (!S.timer) return; const e = TL.stopEntry(S.timer, nowDate().getTime(), zoneDay, zoneHm);
    S.tLast = { group: S.timer.group, type: S.timer.type, account: S.timer.account, project: S.timer.project || null }; S.timer = null;
    if (!tExample()) { track(DB.set("timeTimer", undefined)); track(DB.set("timeLast", S.tLast)); }
    if (tAdd(e)) toast(`Logged ${TL.fmtMin(e.minutes)} · ${TL.TYPE_LABEL[e.type]} · ${accLabel(e.account)}.`); render();
  }
  function addPast() {
    const err = m => { $("#tp-err").textContent = m; }, mins = TL.parseDuration($("#tp-dur").value), acc = $("#tp-acc").value, [gp, ty] = $("#tp-type").value.split(":"), day = $("#tp-date").value;
    if (!mins) return err("Duration: 1 minute to 24 hours (90, 1h 30m or 1:30)."); if (!acc) { $("#tp-acc").classList.add("need"); return err("Pick an account."); } if (!TL.isDay(day)) return err("Pick a date.");
    if (tAdd({ id: TL.newId(day), date: day, start: null, minutes: mins, group: gp, type: ty, account: acc, project: $("#tp-proj").value || null, notes: "", x_text: "", source: "manual" })) { S.tPast = false; S.tpAcc = ""; toast(`Logged ${TL.fmtMin(mins)} · ${TL.TYPE_LABEL[ty]} · ${accLabel(acc)}.`); render(); }
  }
  function reviewDialog() {
    const rows = tEntries().filter(e => e.review); if (!rows.length) return;
    const accs = tAccounts();
    dialog("tl-review", `<h2>Time entries to review</h2><p class="faint">These came from the snapshot with an account the dashboard doesn't know.  They're kept and counted; pick the account they belong to, or keep the name as is.</p>
      <table class="tbl"><thead><tr><th>Date</th><th>Minutes</th><th>Type</th><th>Account given</th><th>Use account</th></tr></thead><tbody>${rows.map(e => `<tr><td class="mono">${esc(e.date)}</td><td class="mono">${e.minutes}</td><td>${esc(TL.TYPE_LABEL[e.type])}</td><td>${esc(e.account)}</td><td><select data-rv="${esc(e.id)}">${opt("", "Keep as is", "")}${accs.map(a => opt(a, accLabel(a), "")).join("")}</select></td></tr>`).join("")}</tbody></table>
      <div class="dlgbtns"><button class="btn" id="rv-cancel">Cancel</button><button class="btn primary" id="rv-ok">Save</button></div>`, d => {
      d.querySelector("#rv-cancel").onclick = () => d.remove();
      d.querySelector("#rv-ok").onclick = () => { const now = nowDate().toISOString(); d.querySelectorAll("[data-rv]").forEach(s => { const e = S.tstore.entries[s.dataset.rv]; S.tstore = TL.put(S.tstore, Object.assign({}, e, { account: s.value || e.account, review: false }), now); }); track(saveTime()); d.remove(); render(); };
    });
  }
  // ---------- time report (Totals, design report-option-1) ----------
  function timeReportHtml() {
    const rg = S.tRep === "month" ? TL.monthRange(S.today) : TL.weekRange(S.today), r = TL.report(tEntries(), Object.assign({ groups: [...S.tGroups], accountLabel: accLabel }, rg));
    const row = x => `<tr><td>${esc(x.label)}</td><td class="mono r">${TL.fmtMin(x.minutes)}</td><td class="mono r faint">${x.pct}%</td></tr>`;
    const card = (title, list, extra) => `<section class="trcard"><h3 class="cap">${title}</h3>${extra || ""}${list.length ? `<table class="trtab"><tbody>${list.map(row).join("")}</tbody></table>` : `<p class="faint">No time logged${S.tRep === "month" ? " this month" : " this week"}.</p>`}</section>`;
    const bar = r.total ? `<div class="trbar" aria-hidden="true">${r.byGroup.filter(x => x.minutes).map(x => `<span class="g-${x.key}" style="width:${x.minutes / r.total * 100}%"></span>`).join("")}</div>` : "";
    const groups = `<div class="trbig mono">${TL.fmtMin(r.total)}</div>${bar}<div class="trgroups">${r.byGroup.map(x => `<span class="g-${x.key}"><i></i>${x.label} <b class="mono">${TL.fmtMin(x.minutes)}</b> <span class="faint">(${x.pct}%)</span></span>`).join("")}</div>`;
    return `<div class="rowhead trhead"><span><span class="trtitle">Time report</span> <span class="faint mono">${esc(R.dayLabel(rg.from))} – ${esc(R.dayLabel(rg.to))}${tExample() ? " · EXAMPLE DATA" : ""}</span></span>
      <span class="trtools"><span class="trfilter" role="group" aria-label="Groups shown">${TL.GROUPS.map(k => `<label><input type="checkbox" data-trg="${k}"${S.tGroups.has(k) ? " checked" : ""}> ${TL.GROUP_LABEL[k]}</label>`).join("")}${r.hidden ? `<span class="faint mono">hiding ${TL.fmtMin(r.hidden)}</span>` : ""}</span>
      <span class="seg" role="group" aria-label="Period"><button class="btn${S.tRep === "week" ? " on" : ""}" data-trm="week" aria-pressed="${S.tRep === "week"}">This week</button><button class="btn${S.tRep === "month" ? " on" : ""}" data-trm="month" aria-pressed="${S.tRep === "month"}">This month</button></span>
      <button class="btn" data-act="exportTime" title="Plain CSV in your Downloads.  Restricted - Internal Use Only.">Export CSV</button></span></div>
      <div class="trgrid">${card("Time by group", [], groups).replace(/<p class="faint">No time logged[^<]*<\/p>/, "")}${card("Activity types", r.byType)}${card("Accounts", r.byAccount)}${card("Projects", r.byProject)}</div>
      <div class="faint" style="font-size:11px">Travel and meals count their full time; untick a group to leave it out.  Percentages are of the time shown.  No dollar figures.</div>`;
  }
  // ---------- Log Touch (design touch-option-1; replaces Log call) ----------
  const TOUCH_ICON = { call: "☎", in_person: "👥", email: "✉", teams_text: "💬" };
  const TOUCH_KIND = { call: "Phone", in_person: "Other", email: "Other", teams_text: "Teams chat" };   // the older time-file "kind", kept for Workload and the CSV
  function logTouch(anchor, pre) {
    pre = pre || {}; closePop(); const accs = tAccounts(); let type = pre.type || "call";
    dialog("touchdlg", `<div class="tdhead"><h2>Log Touch</h2><button class="btn" id="td-x" aria-label="Close">✕</button></div>
      <div class="cap">Select type</div><div class="tdtypes" role="radiogroup" aria-label="Touch type">${TL.TYPES.touch.map(k => `<button type="button" role="radio" class="tdtype${k === type ? " on" : ""}" data-tdt="${k}" aria-checked="${k === type}"><span class="tdi" aria-hidden="true">${TOUCH_ICON[k]}</span>${esc(TL.TYPE_LABEL[k])}</button>`).join("")}</div>
      <div class="tdgrid"><label>Account<select id="td-acc" class="${pre.account ? "" : "need"}">${opt("", "Pick an account…", pre.account || "")}${accs.map(a => opt(a, accLabel(a), pre.account || "")).join("")}</select></label>
        <label>Contact<input id="td-who" maxlength="80" value="${esc(pre.note || "")}" placeholder="e.g. Sam K."></label>
        <label>Date<input id="td-date" type="date" value="${S.today}"></label><label>Duration (minutes)<input id="td-min" type="number" min="1" max="720" step="5" value="${pre.minutes || 15}"></label></div>
      <label>Notes (stay encrypted in this dashboard)<textarea id="td-notes" maxlength="500" rows="3" placeholder="Summarize the interaction…"></textarea></label>
      <label class="tdalso"><input type="checkbox" id="td-time" checked> Also add to time log</label>
      <div class="tderr warnt" id="td-err" role="alert"></div>
      <div class="dlgbtns"><button class="btn" id="td-cancel">Cancel</button><button class="btn primary" id="td-ok">Log touch</button></div>`, d => {
      d.classList.add("touchdlg");
      d.querySelectorAll("[data-tdt]").forEach(b => b.onclick = () => { type = b.dataset.tdt; d.querySelectorAll("[data-tdt]").forEach(x => { x.classList.toggle("on", x === b); x.setAttribute("aria-checked", String(x === b)); }); });
      d.querySelector("#td-acc").onchange = e => e.target.classList.toggle("need", !e.target.value);
      d.querySelector("#td-x").onclick = d.querySelector("#td-cancel").onclick = () => d.remove();
      d.querySelector("#td-ok").onclick = () => {
        const err = m => { d.querySelector("#td-err").textContent = m; }, acc = d.querySelector("#td-acc").value, m = Math.round(+d.querySelector("#td-min").value), day = d.querySelector("#td-date").value, who = d.querySelector("#td-who").value.trim(), notes = d.querySelector("#td-notes").value.trim();
        if (!acc) { d.querySelector("#td-acc").classList.add("need"); return err("Pick an account."); }
        if (!(m >= 1 && m <= 720)) return err("Minutes: 1 to 720."); if (!TL.isDay(day)) return err("Pick a date.");
        if ([who, notes].some(x => R.hasMoney(x) || R.hasEmail(x))) return err("No dollar figures or email addresses, please.");
        const snapAcc = S.snap.accounts.find(a => a.name === acc), aud = pre.audience || (snapAcc && snapAcc.domains.length ? R.guessAudience(snapAcc.domains, S.rules).value : "Owner/operator");
        S.entries.push({ id: "i" + Date.now() + Math.random().toString(36).slice(2, 6), taskId: null, eventId: null, date: day, minutes: m, kind: TOUCH_KIND[type], touch: type, note: who,
          audience: aud, subject: "Account strategy", account: TL.FIXED_ACCOUNTS.includes(acc) ? null : acc, source: "interaction", origin: "log-touch", confirmed: true, guessed: {}, title: `${TL.TYPE_LABEL[type]}${who ? ": " + who : ""}` });
        saveEntries();
        if (d.querySelector("#td-time").checked) tAdd({ id: TL.newId(day), date: day, start: null, minutes: m, group: "touch", type, account: acc, project: null, notes: [who, notes].filter(Boolean).join(" · ").slice(0, 500), x_text: "", source: "touch" });
        d.remove(); toast(`Logged ${TL.TYPE_LABEL[type].toLowerCase()} · ${accLabel(acc)}${d.querySelector("#td-time").checked ? " · added to the time log" : ""}.`); render(); if (pre.after) pre.after();
      };
      setTimeout(() => d.querySelector(".tdtype.on").focus(), 0);
    });
  }
  // ---------- Agenda (design agenda-option-1) ----------
  function agendaSrc() { return { meetings: S.snap ? S.snap.calendar : [], events: (() => { try { return evModel().list; } catch (e) { return []; } })(), trips: S.tripsFeed ? S.tripsFeed.trips : [] }; }
  function renderAgenda() {
    const el = $("#view-agenda"); if (!el) return;
    const a = S.ag; if (!a.anchor) a.anchor = S.today; const m = AG.model(a.mode, a.anchor, S.today, agendaSrc());
    const md = d => { const x = new Date(d + "T12:00:00Z"); return x.toLocaleString("en-US", { month: "short", day: "numeric", timeZone: "UTC" }); };
    const range = a.mode === "month" ? new Date(a.anchor.slice(0, 7) + "-15T12:00:00Z").toLocaleString("en-US", { month: "long", year: "numeric", timeZone: "UTC" }) : a.mode === "day" ? `${AG.dowOf(m.from)} ${md(m.from)}` : `${md(m.from)} – ${md(m.to)}`;
    const head = `<div class="aghead"><div><h2>${a.mode === "month" ? "Monthly" : a.mode === "day" ? "Daily" : "Weekly"} Agenda</h2><div class="faint mono agsub">${esc(range)} · times in CT${S.evExample || tExample() ? " · EXAMPLE DATA" : ""}</div></div>
      <div class="agtools"><span class="seg" role="group" aria-label="View">${["day", "week", "month"].map(k => `<button class="btn${a.mode === k ? " on" : ""}" data-agm="${k}" aria-pressed="${a.mode === k}">${k[0].toUpperCase() + k.slice(1)}</button>`).join("")}</span>
      <button class="btn" data-agstep="-1" aria-label="Previous">‹</button><button class="btn" data-agstep="0">Today</button><button class="btn" data-agstep="1" aria-label="Next">›</button></div></div>`;
    const bar = x => `<button class="agbar k-${x.kind}${x.flag ? " f-" + x.flag : ""}" ${x.id && x.kind === "event" ? `data-evgo="${esc(x.id)}"` : "disabled"} title="${esc(x.title)}">${x.kind === "event" ? (x.flag === "red" ? '<span class="agflag" aria-label="needs action">⚑</span>' : x.flag === "amber" ? '<span class="agflag am" aria-label="to check">⚑</span>' : "") : "🏨 "}${esc(x.title)}</button>`;
    let body = "";
    if (a.mode === "month") {
      body = `<table class="agmonth" role="grid"><thead><tr>${["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map(w => `<th>${w}</th>`).join("")}</tr></thead><tbody>${m.weeks.map(w => `<tr>${w.map(c => `<td class="${c.inMonth ? "" : "out"}${c.today ? " today" : ""}"><div class="agmd mono">${Number(c.day.slice(8))}${c.today ? " · Today" : ""}</div>${c.allDay.slice(0, 2).map(bar).join("")}${c.timed.slice(0, 3).map(t => `<div class="agmt k-${t.kind}"><span class="mono">${esc(t.time.replace(/ C[DS]?T$/, ""))}</span> ${esc(t.title)}</div>`).join("")}${c.allDay.length + c.timed.length > 5 ? `<div class="faint">+${c.allDay.length + c.timed.length - 5} more</div>` : ""}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
    } else {
      const cols = m.days.length, b = m.band, H = 44, cs = `grid-template-columns:64px repeat(${cols},minmax(0,1fr))`;
      const dh = m.days.map(d => `<div class="agdh${d.today ? " today" : ""}"><span class="cap">${d.today ? "Today · " : ""}${d.dow}</span><b>${Number(d.day.slice(8))}</b></div>`).join("");
      const ad = m.days.map(d => `<div class="agad${d.today ? " today" : ""}">${d.allDay.map(bar).join("")}</div>`).join("");
      let grid = "";
      if (b) { const hrs = []; for (let h = b.from; h < b.to; h++) hrs.push(h);
        grid = `<div class="aggrid" style="${cs}"><div class="aghours">${hrs.map(h => `<div class="aghr mono" style="height:${H}px">${String(h % 12 || 12).padStart(2, "0")}:00 ${h < 12 ? "AM" : "PM"}</div>`).join("")}</div>${m.days.map(d => `<div class="agcol${d.today ? " today" : ""}" style="height:${hrs.length * H}px">${hrs.map((h, i) => `<i class="agline" style="top:${i * H}px"></i>`).join("")}${d.timed.map(t => { const top = (Math.max(t.h0, b.from) - b.from) * H, ht = Math.max(20, (Math.min(t.h1, b.to) - Math.max(t.h0, b.from)) * H - 2);
          return `<div class="agev k-${t.kind}" style="top:${top}px;height:${ht}px" title="${esc(t.time + " · " + t.title + (t.location ? " · " + t.location : ""))}"><b>${t.kind === "flight" ? "✈ " : ""}${esc(t.title)}</b><span class="mono">${esc(t.time)}</span></div>`; }).join("")}</div>`).join("")}</div>`; }
      else grid = `<div class="agempty faint">No timed meetings or flights ${a.mode === "day" ? "this day" : "this week"}.</div>`;
      body = `<div class="agwrap"><div class="agrowh" style="${cs}"><div></div>${dh}</div><div class="agrowh agallday" style="${cs}"><div class="cap aglab">All day</div>${ad}</div>${grid}</div>`;
    }
    el.innerHTML = head + body + `<div class="faint projfoot">${S.tripsFeed ? "Flights and hotels come from the travel feed." : "Travel feed not loaded: no flight or hotel blocks."}  ⚑ red = an event that needs action.  Meetings and flights are shown in Central Time.  Rev ${REV}</div>`;
  }
  function agendaClick(e) {
    const mb = e.target.closest("[data-agm]"); if (mb) { S.ag.mode = mb.dataset.agm; renderAgenda(); return true; }
    const sb = e.target.closest("[data-agstep]"); if (sb) { const d = +sb.dataset.agstep; S.ag.anchor = d ? AG.step(S.ag.mode, S.ag.anchor || S.today, d) : S.today; renderAgenda(); return true; }
    return false;
  }
  // ---------- Quick Launch (design quicklaunch-option-1) and Copy for manager ----------
  // The manager's name (e.g. for the "<Name> report" button) comes from config.local.js managerName only; the repo says "Manager".
  const mgrName = () => typeof CFG.managerName === "string" && /^[\p{L} .'-]{1,30}$/u.test(CFG.managerName.trim()) ? CFG.managerName.trim() : "Manager";
  const QL = () => [["capture", "⊕", "Capture", "Log a touch"], ["sam", "☑", "SAM bullets", "Open this month's approved notebook file"], ["cold", "🌡", "Going cold", "Key accounts going cold on Daily Focus"], ["brief", "💼", "Account brief", "Open the Accounts tab"],
    ["events", "📅", "Events", "Open the Events list"], ["reports", "📊", "Reports", "Time report on Totals"], ["mgr", "📄", mgrName() + " report", "Copy for " + mgrName() + " on the Manager's sheet"]];
  const quickLaunchHtml = where => `<nav class="ql" aria-label="Quick Launch">${QL().map(([k, i, l, tip]) => `<button class="qlb${k === "mgr" && where === "manager" && S.mgrOpen ? " on" : ""}" data-ql="${k}" title="${esc(tip)}"><span class="qli" aria-hidden="true">${i}</span>${esc(l)}</button>`).join("")}</nav>`;
  function quickLaunch(k, btn) {
    if (k === "capture") return logTouch(btn);
    if (k === "sam") return ACTIONS.samLink();
    if (k === "cold") { setView("focus"); return goSection("cold"); }
    if (k === "brief") return setView("accounts");
    if (k === "events") return setView("events");
    if (k === "reports") { setView("dashboard"); const r = $("#timereport"); if (r) r.scrollIntoView({ block: "start" }); return; }
    if (k === "mgr") { S.mgrOpen = true; setView("manager"); const p = $("#mgrrep"); if (p) p.scrollIntoView({ block: "start" }); }
  }
  async function loadReports() {
    if (S.rLoaded) return; if (S.vault && S.vault.kr && !S.vault.key) return;
    if (tExample()) { S.rLoaded = true; if (!S.rstore && await loadScript("examples/example-sam-activity.js") && window.DASH_EXAMPLE_SAM) { try { S.rstore = TM.addReport(null, TM.parse("2026-10.md", window.DASH_EXAMPLE_SAM), S.snap.generatedAt); S.rExample = true; } catch (e) { S.rstore = null; } } return; }
    if (S.rExample) { S.rstore = null; S.rExample = false; }
    try { const c = await DB.get("reportsStore"); if (c) S.rstore = TM.readStore(c); } catch (e) { /* ignore */ }
    S.rLoaded = true;
  }
  function useReportsFeed(raw) { if (tExample() || !raw) return; try { const r = TM.readStore(raw); if (!S.rstore || Date.parse(r.updated_at) > Date.parse(S.rstore.updated_at || 0)) { S.rstore = r; S.rExample = false; track(DB.set("reportsStore", raw)); } } catch (e) { /* reported by the sync chip */ } }
  async function importReportFiles(files) {
    if (tExample()) { toast("⚠ Load your real data first: reports are never mixed with EXAMPLE DATA.  Nothing was imported."); return; }
    if (!tCanSave()) { toast("⚠ Reports are saved only encrypted.  Connect an encrypted Data folder and unlock it first.  Nothing was imported."); return; }
    let s = S.rstore || TM.emptyStore(), n = 0; const now = nowDate().toISOString(), errs = [];
    for (const [name, text] of files) { try { const r = TM.parse(name, text); s = TM.addReport(s, r, now); n++; S.mgrMonth = r.month; S.mgrTicks = null; } catch (e) { errs.push(e.message); } }
    if (errs.length) { toast("⚠ " + errs.join(" · ")); if (!n) return; }
    S.rstore = s; await track(DB.set("reportsStore", s)); if (S.dir) await track(writeVerified(REPORTS_NAME + ".enc", "reports", JSON.stringify(s)));
    toast(`Imported ${n} report${n === 1 ? "" : "s"}.`); S.mgrOpen = true; render();
  }
  // ======================================================================================================================
  // 00.14.000: Insights (tab after Kanban, and insights.html).  The wall reads state this page already holds after unlock and keeps nothing new
  // except the health store: health-store.json.enc (purpose "health"), a Health Auto Export import reduced to per-day numbers.  It is encrypted
  // only (the encrypted Data folder or the hub), never exported, never written to git or a plaintext file, and dropped from memory on lock.
  // ======================================================================================================================
  const HEALTH_NAME = "health-store.json", IH = DASH.ihealth, ID = DASH.idata;
  Object.assign(S, { health: null, hLoaded: false, hDirty: false, _ins: null, _insKey: null });
  async function loadHealth() {
    if (S.hLoaded) return; if (S.vault && S.vault.kr && !S.vault.key) return;
    if (tExample()) { S.hLoaded = true; return; }   // EXAMPLE DATA carries its own fictional health numbers; nothing real is mixed in
    try { const c = await DB.get("healthStore"); if (c) S.health = IH.mergeStores(S.health, c); } catch (e) { /* a bad cache re-syncs from the folder */ }
    S.hLoaded = true;
  }
  async function saveHealth() {
    if (!S.health || !tCanSave()) return;
    await track(DB.set("healthStore", S.health));
    if (!S.dir) { S.hDirty = false; return; }
    try { await track(writeVerified(HEALTH_NAME + ".enc", "health", JSON.stringify(S.health))); S.hDirty = false; } catch (e) { S.hDirty = true; throw e; }
  }
  function useHealthFeed(raw) {
    if (tExample() || !raw) return;
    try {
      const m = IH.mergeStores(S.health, raw), changed = !S.health || !IH.sameStore(m, S.health);
      if (changed) { S.health = m; S.hLoaded = true; track(DB.set("healthStore", m)); S._insKey = null; if (S.view === "insights") render(); }
      if (!IH.sameStore(m, raw) && tCanSave()) { S.health = m; track(saveHealth().catch(() => {})); }   // this machine had newer days: write the merged copy back
    } catch (e) { /* reported by the sync chip */ }
  }
  async function importHealthFiles(files) {
    if (tExample()) { toast("⚠ Load your real data first: health data is never mixed with EXAMPLE DATA.  Nothing was imported."); return; }
    if (!tCanSave()) { toast("⚠ Health data is saved only encrypted.  Connect an encrypted Data folder and unlock it first.  Nothing was imported."); return; }
    await loadHealth();
    const by = Object.create(null); let warn = 0, files_ok = 0;   // no prototype: a day key from a file can never be __proto__ (the adapter also refuses non-dates)
    for (const [, text] of files) {
      let j; try { j = JSON.parse(text); } catch (e) { warn++; continue; }
      let r; try { r = IH.fromHealthAutoExport(j); } catch (e) { warn++; continue; }   // 00.14.000 (L1): a malformed file is skipped and counted, never thrown
      if (r.warnings.length && !Object.keys(r.byDate).length) { warn++; continue; }
      files_ok++; Object.keys(r.byDate).forEach(k => { if (!IH.realDay(k)) return; const o = by[k] || (by[k] = Object.create(null)); Object.keys(r.byDate[k]).forEach(f => { if (IH.FIELDS.includes(f) && r.byDate[k][f] != null) o[f] = r.byDate[k][f]; }); });
    }
    if (!Object.keys(by).length) { toast("⚠ Nothing was imported: no steps, resting heart rate, HRV or sleep found. In Health Auto Export choose JSON, version 2, with those metrics."); return; }
    const res = IH.mergeDays(S.health, by, nowDate().toISOString());
    if (!res.days) { toast("⚠ Nothing was imported: no usable steps, resting heart rate, HRV or sleep values were found." + (warn ? "  " + warn + " file" + (warn === 1 ? "" : "s") + " skipped." : "")); return; }
    S.health = res.store; S._insKey = null;
    try { await saveHealth(); toast(`Imported ${res.days} day${res.days === 1 ? "" : "s"} of health data (${res.added} new), stored encrypted.${warn ? "  " + warn + " file" + (warn === 1 ? "" : "s") + " skipped." : ""}`); }
    catch (e) { S.hDirty = true; toast("Imported here; the folder copy didn't check out and will be written at the next sync."); }
    render();
  }
  const insKeyOf = () => [S.today, S.snap && S.snap.generatedAt, S.calFeed && S.calFeed.generatedAt, S.tripsFeed && S.tripsFeed.generatedAt, S.tstore && S.tstore.updated_at, S.projStore && S.projStore.updated_at,
    S.accStore && S.accStore.updated_at, S.contacts && S.contacts.updated_at, S.health && S.health.updated_at, tExample() ? "ex" : "live", S.evStore && S.evStore.updated_at].join("|");
  function insightsModel() {
    if (tExample()) { const ex = window.DASH_EXAMPLE_INSIGHTS; return ex ? { model: ID.shiftExample(ex, S.today), note: "EXAMPLE DATA" } : null; }
    const cad = {}; (S.accStore ? S.accStore.accounts : []).forEach(a => { const d = DASH.accounts.CAD_DAYS[a.touch_cadence]; if (d) cad[a.account] = d; });
    const model = ID.build({ today: S.today, dayOf: R.isoDay, events: R.mergeEvents(S.calFeed ? S.calFeed.events : [], R.eventsFromSnapshot(S.snap)), touches: S.snap.touches || [], timeEntries: S.tLoaded ? tEntries() : [],
      trips: S.tripsFeed ? S.tripsFeed.trips : [], accounts: S.snap.accounts || [], cadences: cad, contacts: S.contacts ? S.contacts.contacts : [], items: S.snap.items || [],
      plans: S.projStore ? S.projStore.plans : [], health: S.health ? IH.byDate(S.health) : {} });
    return { model, note: "" };
  }
  function renderInsights() {
    const el = $("#view-insights"); if (!el) return;
    const locked = !!(S.vault && S.vault.kr && !S.vault.key);
    if (locked) {
      if (S._ins) { S._ins.destroy(); S._ins = null; }
      el.innerHTML = '<div class="iw-locked"><b>🔒 Insights is locked</b><p>The wall reads your encrypted data.  Nothing is drawn or read until you unlock.</p><button class="btn primary" id="iw-unlock">Unlock…</button></div>';
      el.querySelector("#iw-unlock").addEventListener("click", () => { if (ACTIONS.encryption) ACTIONS.encryption(); }); S._insKey = null; return;
    }
    if (tExample() && !window.DASH_EXAMPLE_INSIGHTS) { if (!S._insLoading) { S._insLoading = true; loadScript("examples/example-insights.js").then(() => { S._insLoading = false; S._insKey = null; if (S.view === "insights") render(); }); } return; }
    if (!S._ins) { el.innerHTML = ""; S._insKey = null; S._ins = DASH.insights.mount(el, { params: qp, importHealth: () => ACTIONS.importHealth() }); }
    const key = insKeyOf(), was = S._insShown; S._insShown = true;
    if (key !== S._insKey) { S._insKey = key; const m = insightsModel(); if (m) { S._ins.update(m.model, m.note); if (!was) S._ins.onShow(); } }
    else if (!was) S._ins.onShow();
  }
  function mgrRep() { const months = S.rstore ? Object.keys(S.rstore.months).sort() : []; if (!S.mgrMonth || !months.includes(S.mgrMonth)) S.mgrMonth = months.includes(TM.defaultMonth(S.today)) ? TM.defaultMonth(S.today) : months[months.length - 1] || TM.defaultMonth(S.today);
    const rep = S.rstore && S.rstore.months[S.mgrMonth]; if (rep && (!S.mgrTicks || S.mgrTicks.m !== S.mgrMonth)) S.mgrTicks = { m: S.mgrMonth, t: TM.defaultTicks(rep) }; return { rep, months }; }
  const nameLine = rep => (typeof CFG.reportNameLine === "string" && CFG.reportNameLine.trim() ? CFG.reportNameLine.trim() : null) || rep.nameLine;
  function mgrHtml() {
    if (!S.mgrOpen) return "";
    const { rep, months } = mgrRep(), mname = ym => new Date(ym + "-15T12:00:00Z").toLocaleString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
    const head = `<div class="tmhead"><div><h2>Copy for ${esc(mgrName() === "Manager" ? "manager" : mgrName())}</h2><div class="faint mono">${rep ? `Imported ${esc(R.dayLabel(R.isoDay(rep.imported_at)))} from ${esc(rep.file)}` : "Nothing imported yet"}${S.rExample ? " · EXAMPLE DATA" : ""}</div></div>
      <div class="tmtools"><select id="tm-month" aria-label="Month">${(months.length ? months : [S.mgrMonth]).map(m => opt(m, mname(m), S.mgrMonth)).join("")}</select><button class="btn" data-act="importReport">Import</button><button class="btn" id="tm-close" aria-label="Close">✕</button></div></div>`;
    if (!rep) return `<section id="mgrrep" class="mgrrep">${head}<p class="faint">Import the approved file <code>reports/sam-activity/${esc(S.mgrMonth)}.md</code> from the notebook to copy it here (File → Import report…).  The SAM bullets button opens it.</p></section>`;
    const tk = S.mgrTicks.t, plain = TM.plain(rep, tk, nameLine(rep));
    const sec = (s, i) => `<div class="tmsec"><div class="cap">${esc(s.heading)}</div>${s.items.map((it, j) => { const m = it.text.match(/^([^:]{1,60}):\s*([\s\S]*)$/);
      return `<label class="tmitem${it.alt ? " alt" : ""}"><input type="checkbox" data-tmi="${i}:${j}"${tk[i][j] ? " checked" : ""}><span>${m ? `<b>${esc(m[1])}:</b> ${esc(m[2])}` : esc(it.text)}${it.alt ? ' <span class="chip">alternate</span>' : ""}${it.marked ? ' <span class="chip warnt">check</span>' : ""}</span></label>`; }).join("") || `<p class="faint">No bullets in this section.</p>`}</div>`;
    const dropped = rep.dropped && (rep.dropped.money || rep.dropped.email) ? `<p class="warnt">Left out on import: ${rep.dropped.money ? rep.dropped.money + " with a dollar figure" : ""}${rep.dropped.money && rep.dropped.email ? ", " : ""}${rep.dropped.email ? rep.dropped.email + " with an email address" : ""}.</p>` : "";
    return `<section id="mgrrep" class="mgrrep">${head}<div class="tmbody"><div class="tmlist">${rep.sections.map(sec).join("")}${dropped}
      <div class="tmbtns"><button class="btn" data-tmx="md">.md</button><button class="btn" data-tmx="docx">Word</button><button class="btn primary" data-tmx="copy">Copy to clipboard</button></div></div>
      <aside class="tmprev"><div class="cap">Plain text preview</div><pre id="tm-pre" class="mono">${esc(plain)}</pre><div class="faint" style="font-size:11px">Pasted as plain text with two spaces after sentences kept.  No Restricted line in the paste; the .md and Word files carry it.</div></aside></div></section>`;
  }
  function renderManagerExtras() { const q = $("#ql-manager"); if (q) q.innerHTML = S.snap ? quickLaunchHtml("manager") + mgrHtml() : ""; }
  async function mgrExport(kind) {
    const { rep } = mgrRep(); if (!rep) return; const tk = S.mgrTicks.t, nl = nameLine(rep), base = `manager-report-${rep.month}`;
    if (kind === "copy") {
      let txt;
      try { txt = TM.plain(rep, tk, nl); } catch (e) { toast(e.message || String(e)); return; }
      try { await navigator.clipboard.writeText(txt); toast("Copied.  Paste it into the manager's document."); } catch (e) { const p = $("#tm-pre"); const r = document.createRange(); r.selectNodeContents(p); const s = getSelection(); s.removeAllRanges(); s.addRange(r); toast("Copy is blocked here: the preview is selected, press Ctrl+C."); } return;
    }
    let blob;
    try { blob = kind === "md" ? new Blob([TM.md(rep, tk, nl)], { type: "text/markdown" }) : new Blob([TM.docx(rep, tk, nl)], { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" }); }
    catch (e) { toast(e.message || String(e)); return; }
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = base + (kind === "md" ? ".md" : ".docx"); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    toast("Plain file in your Downloads.  Restricted - Internal Use Only.  Keep it private.");
  }
  // ---------- wiring ----------
  function newClick(e) {
    const t = e.target;
    const g0 = t.closest("[data-tg]"); if (g0 && !S.timer) { S.tg = g0.dataset.tg; S.tType = TL.TYPES[S.tg][0]; renderTimer(); return true; }
    if (t.closest("#tb-go")) { if (S.timer) timerStop(); else timerStart(); return true; }
    if (t.closest("#tb-resume")) { if (S.tLast) timerStart(Object.assign({}, S.tLast)); return true; }
    if (t.closest("#tb-past")) { S.tPast = !S.tPast; renderTimer(); if (S.tPast) $("#tp-dur").focus(); return true; }
    if (t.closest("#tp-save")) { addPast(); return true; }
    if (t.closest("#tb-review")) { reviewDialog(); return true; }
    const trm = t.closest("[data-trm]"); if (trm) { S.tRep = trm.dataset.trm; renderDashboard(); return true; }
    const ql = t.closest("[data-ql]"); if (ql) { quickLaunch(ql.dataset.ql, ql); return true; }
    if (t.closest("#tm-close")) { S.mgrOpen = false; renderManagerExtras(); return true; }
    const tx = t.closest("[data-tmx]"); if (tx) { mgrExport(tx.dataset.tmx); return true; }
    if (S.view === "agenda" && agendaClick(e)) return true;
    return false;
  }
  function newChange(e) {
    const t = e.target;
    if (t.id === "tb-type") { S.tType = t.value; return true; }
    if (t.id === "tb-acc") { S.tAcc = t.value; renderTimer(); return true; }
    if (t.id === "tb-proj") { S.tProj = t.value; return true; }
    if (t.id === "tp-acc") { S.tpAcc = t.value; t.classList.toggle("need", !t.value); return true; }
    if (t.dataset && t.dataset.trg) { if (t.checked) S.tGroups.add(t.dataset.trg); else S.tGroups.delete(t.dataset.trg); renderDashboard(); return true; }
    if (t.id === "tm-month") { S.mgrMonth = t.value; S.mgrTicks = null; renderManagerExtras(); return true; }
    if (t.dataset && t.dataset.tmi) { const [i, j] = t.dataset.tmi.split(":").map(Number); S.mgrTicks.t[i][j] = t.checked; const { rep } = mgrRep(); const p = $("#tm-pre"); if (p) p.textContent = TM.plain(rep, S.mgrTicks.t, nameLine(rep)); return true; }
    return false;
  }
  function wireNew() {
    document.addEventListener("click", e => { if (newClick(e)) { e.stopPropagation(); } }, true);
    document.addEventListener("change", e => { if (newChange(e)) e.stopPropagation(); }, true);
    document.addEventListener("keydown", e => { if (e.key === "Escape") { const d = $("#touchdlg") || $("#tl-review"); if (d) d.remove(); } });
    document.addEventListener("keydown", e => { if (e.key === "Enter" && e.target && e.target.closest && e.target.closest(".tbpast") && e.target.tagName === "INPUT") { e.preventDefault(); addPast(); } });
  }
  async function importKanbanFiles(files) {
    if (S.projExample) { toast("Import needs an encrypted, unlocked Data folder (not EXAMPLE DATA)."); return; }
    if (!canSaveToFolder()) { toast("Import needs an encrypted, unlocked Data folder (File → Encryption…)."); return; }
    if (await rejectIfNewerProj("board")) return;
    const K = DASH.kanban; let last = S.projStore;
    for (const pair of files) {
      const name = pair[0], text = pair[1];
      let raw; try { raw = JSON.parse(text); } catch (e) { toast(name + ": not JSON."); return; }
      let r = K.importKanbanJson(raw, last, new Date().toISOString(), S.today);
      if (r.needsConfirm && r.needsConfirm.length) {
        const confirmIds = [], skipIds = [];
        for (const item of r.needsConfirm) {
          const pname = item.name || item.planId;
          const ok = confirm("Update \"" + pname + "\" and drop to-dos the file does not mention?  OK updates, Cancel skips it.");
          if (ok) confirmIds.push(item.planId); else skipIds.push(item.planId);
        }
        r = K.importKanbanJson(raw, last, new Date().toISOString(), S.today, { confirmPlanIds: confirmIds, skipPlanIds: skipIds });
      }
      if (!r.store) { toast((r.rejects && r.rejects[0]) || "Import refused."); return; }
      last = r.store;
      if (r.needsOneThing) {
        const pick = window.prompt("Today's one thing is not set.  Enter a plan id or name to feature today.");
        if (pick) {
          const found = last.plans.find(x => x.id === pick || (x.name && x.name.toLowerCase() === pick.toLowerCase()));
          if (found) last.today_one_thing = { card_id: found.id, reason: r.needsOneThing.reason || "", set_on: S.today };
          else toast("No such plan.  Today's one thing was not set.");
        }
      }
    }
    S.projStore = last;
    const saved = await saveStore({ surface: "board" });
    if (saved && saved.ok) toast("Kanban JSON imported.");
  }
  function exportKanbanFile() {
    if (S.vault && S.vault.kr && !S.vault.key) { toast(DASH.kanban.COPY.unlockFirst); return; }
    if (S.projExample) { toast(DASH.kanban.COPY.exampleExport); return; }
    if (S.vault && S.vault.kr && !confirm("This saves a Kanban JSON file unencrypted to Downloads.  Restricted - Internal Use Only.  Continue?")) return;
    const out = DASH.kanban.exportKanbanJson(S.projStore, S.today);
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([JSON.stringify(out, null, 2)], { type: "application/json" })); a.download = "dash-kanban-" + S.today + ".json"; a.click();
    toast("Plain file in your Downloads.  Restricted - Internal Use Only.  Keep it private.");
  }
  Object.assign(ACTIONS, {
    logCall: () => logTouch($("#asof")), logTouch: () => logTouch($("#asof")), vAgenda: () => setView("agenda"),
    importKanbanJson: () => pickFiles(".json,application/json", files => importKanbanFiles(files)),
    exportKanbanJson: () => exportKanbanFile(),
    openKanban: () => { window.open("kanban.html"); },
    openInsights: () => { window.open("insights.html"); },
    importHealth: () => pickFiles(".json,application/json", files => importHealthFiles(files)),
    importHubPack: () => pickFiles(".js,application/json,.json,text/javascript", async files => {
      if (!files.length) return;
      if (importRefused("Importing a Hub pack snapshot")) return;
      try {
        await loadCiRules();
        if (!(window.DASH && DASH.ciAllow && DASH.ciAllow.rulesReady())) {
          banner(ciRulesBanner(false), true);   // 00.18.003: a banner, not a toast that disappears; says where the file comes from
          return;
        }
        const r = ingestCiText(files[0][0], files[0][1]);
        if (!S.ciExample) await saveCiPack();
        toast("Imported " + r.counts.items + " item(s).  " + (r.counts.denied ? (r.counts.denied + " omitted by the allowlist.  ") : "") + "Restricted, Confidential, and PC-only items never enter this tab.");
        if (S.view !== "ci") setView("ci"); else render();
      } catch (err) {
        if (err && err.code === "no-ci-rules") banner(ciRulesBanner(false), true); else toast(err.message || "The snapshot could not be imported.");
      }
    }),
    openCiSitrep: () => { setView("ci"); S.ciSitrepOpen = true; render(); },
    storeCiToken: async () => {
      const token = window.prompt("Paste the Strategy Hub pairing token.  It is stored encrypted on this device and is never written to git.  Leave blank to cancel.");
      if (!token) return;
      S.ciPairing = token;
      try {
        if (!(S.vault && S.vault.key && S.vault.kr)) { toast("The token is kept in memory for this session only.  Unlock the Data folder to store it encrypted."); return; }
        const body = JSON.stringify({ token: token });
        if (canSaveToFolder()) await track(storeWrite("hub-pairing", () => writeVerified("hub-pairing.json.enc", "hub-pairing", body)));
        else await DB.set("hubPairingEnc", await V.encrypt(S.vault.key, S.vault.kr, "hub-pairing", body));
        toast("Pairing token stored encrypted on this device.");
      } catch (e) { toast(e.message || "The token could not be stored."); }
    },
    importHubContacts: () => pickFiles(".json,application/json,.vcf,text/vcard,.csv,text/csv", async files => {
      if (!files.length) return;
      if (importRefused("Importing Hub contacts")) return;
      try {
        const parsed = DASH.ciContacts.parseHubContacts(files[0][1]);
        let incoming = parsed.contacts;
        if (parsed.format === "csv") {
          const r = A.parseContactsCSV(files[0][1], new Date().toISOString());
          incoming = r.contacts; if (r.rejects && r.rejects.length) toast(r.rejects.length + " row(s) skipped.");
        }
        if (!incoming) { toast("That file could not be read as contacts."); return; }
        mergeImportedContacts(incoming);
        if (typeof saveAccounts === "function") await saveAccounts("contacts");
        toast("Imported and deduped on email.  " + S.contacts.contacts.length + " contact(s) on this device.  Email and phone stay off print.");
        if (S.view !== "contacts") setView("contacts"); else render();
      } catch (err) { toast(err.message || "The contacts file could not be imported."); }
    }),
    exportHubContacts: () => {
      const list = (S.contacts && S.contacts.contacts) || [];
      if (S.vault && S.vault.kr && !confirm("This saves your contacts unencrypted (plain JSON) to Downloads.  Continue?")) return;
      downloadText("dash-contacts.json", DASH.ciContacts.exportHubJson(list, false));
    },
    exportHubContactsApproved: () => {
      const list = (S.contacts && S.contacts.contacts) || [];
      if (S.vault && S.vault.kr && !confirm("This saves your contacts unencrypted (plain JSON) to Downloads.  Continue?")) return;
      downloadText("dash-contacts-approved.json", DASH.ciContacts.exportHubJson(list, true));
    },
    exportCiDecisions: () => {
      if (!window.DASH || !DASH.ciReview) { toast("The review module is not loaded."); return; }
      if (S.vault && S.vault.kr && !confirm("This saves review decisions and a Hub intake file unencrypted (plain JSON) to Downloads.  Continue?")) return;
      const day = ymdCT(new Date()).replace(/-/g, "");
      const iso = ymdCT(new Date());
      const store = S.ciDecisions || DASH.ciReview.emptyStore();
      downloadText("dash-review-decisions-" + day + ".json", DASH.ciReview.exportDecisions(store, iso));
      downloadText("dash-intake-" + iso + ".json", DASH.ciReview.exportIntake(S.ciPack, store, iso));
      toast("Wrote review decisions and a Hub intake file.  Merge them in the Strategy Hub, which remains the system of record.");
    },
    importReport: () => pickFiles(".md,text/markdown", files => importReportFiles(files)),
    exportTime: () => { if (!confirm("This saves your time log unencrypted (CSV) to Downloads.  Restricted - Internal Use Only.  Continue?")) return; const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([TL.csv(tEntries(), accLabel)], { type: "text/csv" })); a.download = `time-log-${S.today}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); },
  });
  function setView(v) { S.view = v; closePop(); render(); }

  function wireMenus() {
    document.querySelectorAll(".mtop").forEach(b => b.addEventListener("click", e => { e.stopPropagation(); const open = b.getAttribute("aria-expanded") === "true"; closeMenus(); if (!open) { b.setAttribute("aria-expanded", "true"); b.nextElementSibling.classList.remove("hidden"); const f = b.nextElementSibling.querySelector("button"); if (f) f.focus(); } }));
    document.addEventListener("click", e => {
      const a = e.target.closest("[data-act]"); if (a) { closeMenus(); ACTIONS[a.dataset.act](); return; }
      if (!e.target.closest(".mitem")) closeMenus();
      const tab = e.target.closest(".tab"); if (tab) return setView(tab.dataset.view);
      const pe = e.target.closest && e.target.closest("[data-pinedit]"); if (pe) { const f = findTask(pe.dataset.pinedit); if (f) taskEditor(f.p.id, f.t); return; }
      if (focusClick(e)) return;
      if (projectsClick(e)) return;
      if (accountsClick(e)) return;
      if (eventsClick(e)) return;
      const tl = e.target.closest("[data-filter]"); if (tl) { S.filter = S.filter === tl.dataset.filter ? null : tl.dataset.filter; render(); return; }
      if (e.target.id === "clearf") { S.filter = null; render(); return; }
      if (e.target.id === "trends-toggle") { S.trends = !S.trends; render(); return; }
      const g = e.target.closest("[data-grp]"); if (g) { S.collapsed[g.dataset.grp] = !S.collapsed[g.dataset.grp]; render(); return; }
      const tg = e.target.closest("[data-toggle]"); if (tg) { S.open[tg.dataset.toggle] = !S.open[tg.dataset.toggle]; render(); return; }
      const ad = e.target.closest("[data-add]"); if (ad) { addEntry(S.snap.items.find(i => i.id === ad.dataset.id), +ad.dataset.add); return; }
      const cu = e.target.closest("[data-custom]"); if (cu) { const it = S.snap.items.find(i => i.id === cu.dataset.custom), g2 = itemGuess(it);
        popover(cu, { title: "Log time", sub: R.formatLine(it), minutes: 45, audience: g2.a.value, subject: g2.s.value, account: it.account, ga: g2.a.why, gs: g2.s.why, ok: "Log time",
          save: v => { addEntry(it, v.minutes, v); if (v.audience !== g2.a.value) teach({ account: v.account }, v.audience); } }); return; }
      const at = e.target.closest("[data-attend]"); if (at) { markAttended(at.dataset.attend); return; }
      if (e.target.closest("[data-logcall]")) { logTouch(e.target.closest("[data-logcall]")); return; }
      if (e.target.closest("[data-exportcsv]")) { ACTIONS.exportCSV(); return; }
      const en = e.target.closest("[data-ent]"); if (en) { editCalendarEntry(en, S.entries.find(x => x.id === en.dataset.ent)); return; }
      const dl = e.target.closest("[data-del]"); if (dl) { removeEntry(dl.dataset.del); return; }
      if (e.target.id === "wk-prev") { S.wkOffset++; render(); } if (e.target.id === "wk-next" && S.wkOffset > 0) { S.wkOffset--; render(); }
      if (e.target.id === "help-close" || e.target.id === "help") $("#help").classList.remove("open");
    });
    document.addEventListener("input", e => { if (e.target && e.target.id === "acc-q") { S.accQ = e.target.value; const pos = e.target.selectionStart; renderAccounts(); const q = $("#acc-q"); if (q) { q.focus(); q.setSelectionRange(pos, pos); } } });
    document.addEventListener("change", e => { if (projectsChange(e)) return; if (accountsChange(e)) return; const s = e.target.closest("[data-ed]"); if (!s) return; const ent = S.entries.find(x => x.id === s.dataset.ed); updateEntry(ent, { [s.dataset.k]: s.value }); saveEntries(); render(); });
    document.addEventListener("keydown", focusKeys);
    document.addEventListener("keydown", e => { if (e.key === "Escape") { closeTaskEditor(); closeSnooze(); closeMenus(); closePop(); const c = $("#cleardlg"); if (c) c.remove(); $("#help").classList.remove("open"); } });
    $("#howdoi-input").addEventListener("input", e => { const q = e.target.value.toLowerCase(); document.querySelectorAll("#help-howdoi details").forEach(d => d.classList.toggle("hidden", q && !d.textContent.toLowerCase().includes(q))); });
    window.addEventListener("beforeprint", () => { const w = printTarget(); document.querySelectorAll(".view").forEach(v => v.classList.toggle("printing", v.id === "view-" + w)); });
    window.addEventListener("afterprint", () => document.querySelectorAll(".view").forEach(v => v.classList.remove("printing")));
    $("#rev").textContent = "Rev " + REV; wireNew();
    const img = $("#avatar"); img.addEventListener("error", () => { img.style.display = "none"; $("#avatar-fb").style.display = "flex"; });
    if (img.complete && !img.naturalWidth) img.dispatchEvent(new Event("error"));
  }
  function closeMenus() { document.querySelectorAll(".mtop").forEach(b => { b.setAttribute("aria-expanded", "false"); b.nextElementSibling.classList.add("hidden"); }); }

  window.DASH.app = { qa: { track, writeFailCount: () => writeFails.length, clearFails: () => { writeFails.length = 0; } }, nbOps: { attachNotebook, saveNotebookToken, nbForget, openSamDrawer, samLoad, openOutbox, sendOutbox, queueNote, noteForNotebook, openSnapshotFile, runRetry: () => { clearTimeout(retryT); retryT = null; return runRetry(); }, focusDone: id => focusDone(id) }, saveLinksNow: () => saveLinks(true), timeOps: { loadTime, saveTime, timerStart, timerStop, tEntries, importReportFiles, logTouch, renderAgenda }, state: S, useSnapshot, render, REV, flush, syncNow, recompute, commit, innerName, writeOwn, hubConnect, hubForget, setFlag, focusModel, checkTz, setOwner, projectsModel, saveStore, projOps, accountsModel, importAccountFiles, importContactsFile, renameChoice, conflictCopy };
  window.addEventListener("beforeunload", e => { if (pending.size) { e.preventDefault(); e.returnValue = ""; } });
  boot();
})();
