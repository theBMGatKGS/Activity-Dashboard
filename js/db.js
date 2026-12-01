/* Local storage for Activity Dashboard: IndexedDB "activity-dashboard", one key-value store.
   Keys: ownEvents (this machine's time events, also written to Data/time-<machine>.json), timeEntries (cache of merged entries;
   in 00.01 the only copy), calTombstones/audienceRules (00.01, migrated once), history, openedSnapshot, prefs, machine, dataDir (folder handle), migratedV2,
   cacheEncrypted (00.03.001: once true, ownEvents/timeEntries/calTombstones/history/audienceRules/openedSnapshot are stored only as
   AES-256-GCM envelopes {dashCache:1, env} under the Data folder's key; nothing of them is written while locked),
   vaultKey (00.03: only if "Remember on this computer": {keyId, key} with key a NON-extractable AES-GCM CryptoKey), legacyImported. Nothing ever leaves this browser except via File > Export local data. */
(function (g) {
  "use strict";
  // 00.11.000 (QA Low 8): an opened snapshot is a copy of a delivered file; it is never written into Export local data.
  // The time store (timeStore, timeTimer, timeLast), reportsStore and healthStore (00.14.000) are not in KEYS at all: never exported, and Clear keeps the time log.
  const NOT_EXPORTED = ["openedSnapshot"];
  const NAME = "activity-dashboard", STORE = "kv", KEYS = ["ownEvents", "migratedV2", "timeEntries", "calTombstones", "history", "audienceRules", "openedSnapshot", "prefs", "projectsStore", "accountsStore", "contacts", "eventsStore"];
  let dbp = null, mem = null;
  function open() {
    if (dbp) return dbp;
    const mine = dbp = new Promise(res => {
      try {
        const r = indexedDB.open(NAME, 1);
        r.onupgradeneeded = () => r.result.createObjectStore(STORE);
        r.onsuccess = () => { const db = r.result;   // 00.11.001: a closed connection (browser close, sleep, version change) is dropped and reopened on the next use
          db.onclose = () => { if (dbp === mine) dbp = null; };
          db.onversionchange = () => { try { db.close(); } catch (e) { /* already closed */ } if (dbp === mine) dbp = null; };
          res(db); };
        r.onerror = () => { mem = {}; res(null); };
      } catch (e) { mem = {}; res(null); }
    });
    return mine;
  }
  let reopened = 0, onReopen = null;
  const isClosed = e => !!(e && (e.name === "InvalidStateError" || /connection is clos/i.test(e.message || "")));
  // Runs fn(db); if the connection was closed or invalid, opens a fresh one once and runs fn again, then tells the app (retry queued saves).
  async function withDb(fn) {
    const db = await open(); if (!db) return fn(null);
    try { return await fn(db); } catch (e) {
      if (!isClosed(e)) throw e;
      if (dbp) { const cur = await dbp; if (cur === db) dbp = null; }
      const db2 = await open(); const out = await fn(db2); reopened++; if (onReopen) setTimeout(() => { try { onReopen(); } catch (x) { /* app retry only */ } }, 0); return out;
    }
  }
  // 00.03.001: cached data (SECRET keys) is encrypted with the Data folder's key once the folder is encrypted. cipher = {enc, dec}
  // (text <-> envelope text, AES-256-GCM via DASH.vault) is set by the app while unlocked. "cacheEncrypted" (plain flag) is set as
  // soon as a keyring is seen: from then on a SECRET key is never written in the clear, and while locked it isn't written at all.
  const SECRET = new Set(["clockClamps", "clockRevokes", "clockOverrideLog", "clockOverrideBackups", "timeStore", "timeTimer", "timeLast", "reportsStore", "healthStore", "ownEvents", "timeEntries", "calTombstones", "history", "audienceRules", "openedSnapshot", "clearBase", "calendarSnap", "trips", "projectsFeed", "projectsStore", "accountsStore", "contacts", "historyBackup0901", "eventsStore", "links", "outbox", "ciPack", "reviewStore"]);
  let cipher = null, mustEncrypt = false;
  const isEnv = v => !!(v && typeof v === "object" && v.dashCache === 1 && typeof v.env === "string");
  function getRaw(k) {
    return withDb(db => { if (!db) return mem[k];
      return new Promise(res => { const q = db.transaction(STORE).objectStore(STORE).get(k); q.onsuccess = () => res(q.result); q.onerror = () => res(undefined); }); });
  }
  async function get(k) {
    const v = await getRaw(k);
    if (!isEnv(v)) return v;
    if (!cipher) return undefined;                                   // locked: encrypted cache stays unreadable
    try { return JSON.parse(await cipher.dec(v.env)); } catch (e) { return undefined; }   // other keyring / damaged: ignore (data re-syncs from the folder)
  }
  async function set(k, v) {
    if (SECRET.has(k) && v !== undefined && (cipher || mustEncrypt)) {
      if (!cipher) return;                                           // locked: write nothing rather than plaintext
      v = { dashCache: 1, env: await cipher.enc(JSON.stringify(v)) };
    }
    return setRaw(k, v);
  }
  async function setRaw(k, v) {
    return withDb(db => { if (!db) { mem[k] = v; return; }
      return new Promise((res, rej) => { const t = db.transaction(STORE, "readwrite"); t.objectStore(STORE).put(v, k); t.oncomplete = res; t.onerror = () => rej(t.error); t.onabort = () => rej(t.error || new DOMException("transaction aborted", "AbortError")); }); });
  }
  async function exportAll() { const o = { app: "activity-dashboard", exportVersion: 1, exportedAt: new Date().toISOString() }; for (const k of KEYS) if (!NOT_EXPORTED.includes(k)) o[k] = await get(k); return o; }
  async function importAll(o) {
    if (!o || o.app !== "activity-dashboard" || o.exportVersion !== 1) throw new Error("Not an Activity Dashboard local-data export.");
    if (o.timeEntries && !Array.isArray(o.timeEntries)) throw new Error("timeEntries must be a list.");
    for (const k of KEYS) if (o[k] !== undefined && k !== "ownEvents") await set(k, o[k]);
    // D6: only this machine's own events are taken from an export; anything else is dropped and counted.
    let dropped = 0;
    if (Array.isArray(o.ownEvents)) { const me = await get("machine"), cur = (await get("ownEvents")) || [];
      const mine = o.ownEvents.filter(e => e && me && e.machine === me && g.DASH.sync.validEvent(e)); dropped = o.ownEvents.length - mine.length;
      await set("ownEvents", g.DASH.sync.dedupe(cur.concat(mine))); }
    return { dropped };
  }
  // Never clears the machine name, folder grant or time events: deleting time is done by the app as "remove" events,
  // so it reaches the other machine too (Clear → Also delete, typed DELETE).
  const KEEP = ["ownEvents", "migratedV2", "timeEntries", "calTombstones", "audienceRules"];
  const CACHE_ONLY = ["reportsStore", "healthStore", "clearBase", "calendarSnap", "trips", "projectsFeed", "historyBackup0901", "historyCleanup0901", "links", "outbox"];   // 00.10.000: Links (vault name, repo address) are synced encrypted as links.json.enc; this cache is never exported   // 00.09.001 (L1): the history backup is never exported   // 00.07.000: + Planner export cache   // 00.06.000: caches that Clear wipes but Export never writes out
  async function clearAll() { for (const k of KEYS.concat(CACHE_ONLY)) if (!KEEP.includes(k)) await set(k, undefined); }
  // 00.03: one-time copy of an older build's browser cache (same "kv" store, different database name, set in config.local.js
  // legacyDbNames). Runs only on a browser that has never used this build (no machine name yet). The old database is left as is.
  function readAll(name) {
    return new Promise(res => {
      let r; try { r = indexedDB.open(name); } catch (e) { res(null); return; }
      r.onupgradeneeded = () => { try { r.transaction.abort(); } catch (e) { /* ignore */ } };   // didn't exist: don't create it
      r.onerror = () => res(null);
      r.onsuccess = () => {
        const db = r.result; if (!db.objectStoreNames.contains(STORE)) { db.close(); res(null); return; }
        const out = {}, t = db.transaction(STORE), st = t.objectStore(STORE), c = st.openCursor();
        c.onsuccess = () => { const cur = c.result; if (cur) { out[cur.key] = cur.value; cur.continue(); } };
        t.oncomplete = () => { db.close(); res(out); }; t.onerror = () => { db.close(); res(null); };
      };
    });
  }
  async function migrateLegacy(names) {
    if (!Array.isArray(names) || !names.length || typeof indexedDB === "undefined" || !(await open())) return null;
    if ((await get("legacyImported")) || (await get("machine"))) return null;
    let present = null; try { if (indexedDB.databases) present = (await indexedDB.databases()).map(d => d.name); } catch (e) { present = null; }
    for (const n of names) {
      if (!n || n === NAME || (present && !present.includes(n))) continue;
      const data = await readAll(n); if (!data || !Object.keys(data).length) continue;
      for (const [k, v] of Object.entries(data)) if (v !== undefined) await set(k, v);
      const info = { from: n, at: new Date().toISOString(), keys: Object.keys(data).length }; await set("legacyImported", info); return info;
    }
    return null;
  }
  // 00.03.002: verify the copied older cache against the old database (values read back through get, so decrypted if encrypted),
  // and delete the old database only when the user confirms. dataDir (a folder handle) is checked for presence only.
  const canon = v => { if (Array.isArray(v)) return "[" + v.map(canon).join(",") + "]"; if (v && typeof v === "object") return "{" + Object.keys(v).sort().map(k => JSON.stringify(k) + ":" + canon(v[k])).join(",") + "}"; return JSON.stringify(v); };
  async function verifyLegacy(name) {
    const old = await readAll(name); if (!old || !Object.keys(old).length) return { ok: false, why: "the older cache can't be read" };
    const bad = [];
    for (const [k, v] of Object.entries(old)) {
      if (v === undefined) continue;
      const now = await get(k);
      if (k === "dataDir") { if (!now) bad.push(k); continue; }
      if (canon(now) !== canon(v)) bad.push(k);
    }
    return { ok: !bad.length, keys: Object.keys(old).length, why: bad.length ? "different: " + bad.join(", ") : null };
  }
  // 00.03.003: "blocked" isn't a failure (the delete stays queued until other tabs close), so wait for success/error up to 5 s,
  // then trust only what indexedDB.databases() reports. Returns true only when the database is really gone.
  async function dbGone(name) {
    try { if (indexedDB.databases) return !(await indexedDB.databases()).some(d => d.name === name); } catch (e) { /* unknown */ }
    return false;
  }
  async function deleteDb(name) {
    if (!name || name === NAME) return false;
    const fired = await new Promise(res => { let r; try { r = indexedDB.deleteDatabase(name); } catch (e) { res("error"); return; }
      const t = setTimeout(() => res("pending"), 5000); r.onsuccess = () => { clearTimeout(t); res("success"); }; r.onerror = () => { clearTimeout(t); res("error"); }; });
    if (indexedDB.databases) return dbGone(name);
    return fired === "success";
  }
  async function requireEncryption() { mustEncrypt = true; await setRaw("cacheEncrypted", true); }
  async function loadFlags() { mustEncrypt = (await getRaw("cacheEncrypted")) === true; return mustEncrypt; }
  async function del(k) {
    return withDb(db => { if (!db) { delete mem[k]; return; }
      return new Promise((res, rej) => {
        const tx = db.transaction(STORE, "readwrite");
        tx.objectStore(STORE).delete(k);
        tx.oncomplete = () => res();
        tx.onerror = () => rej(tx.error);
      });
    });
  }
  async function purgePlain(keys) {
    let n = 0;
    for (const k of keys) {
      const v = await getRaw(k);
      if (v !== undefined && v !== null && !isEnv(v)) { await del(k); n++; }
    }
    return n;
  }
  function setCipher(c) { cipher = c || null; }
  // On unlock: re-write every plaintext SECRET value encrypted. Returns how many were converted.
  async function encryptExisting() {
    if (!cipher) return 0; let n = 0;
    for (const k of SECRET) { const v = await getRaw(k); if (v !== undefined && v !== null && !isEnv(v)) { await set(k, v); n++; } }
    return n;
  }
  g.DASH = g.DASH || {}; g.DASH.db = { get, set, getRaw, exportAll, importAll, clearAll, migrateLegacy, setCipher, requireEncryption, verifyLegacy, deleteDb, dbGone, loadFlags, encryptExisting, SECRET, del, purgePlain, usingMemory: () => !!mem, reopenCount: () => reopened, setOnReopen: f => { onReopen = f; } };
})(window);
