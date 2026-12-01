/* Review decisions for Competitive & Industry Info (00.18.001).  The Strategy Hub remains the system of record. */
(function (root) {
  "use strict";
  var ACTIONS = {approve: "approve", info: "needs-info", decline: "decline"};
  var BAD_IDS = Object.create(null);
  BAD_IDS["__proto__"] = true; BAD_IDS.constructor = true; BAD_IDS.prototype = true;
  function emptyStore() { return {schema_version: 1, updated_at: null, decisions: Object.create(null)}; }
  function applyDecision(store, id, action, note, now) {
    store = store || emptyStore();
    if (!store.decisions || typeof store.decisions !== "object") store.decisions = Object.create(null);
    if (!id || typeof id !== "string" || BAD_IDS[id] === true || id === "__proto__" || id === "constructor" || id === "prototype") return store;
    store.decisions[id] = {id: id, action: action, note: note || "", at: now || new Date().toISOString()};
    store.updated_at = store.decisions[id].at;
    return store;
  }
  function exportDecisions(store, ymd) {
    var list = Object.keys((store && store.decisions) || {}).sort().map(function (k) { return store.decisions[k]; });
    return JSON.stringify({schema_version: 1, source: "activity-dashboard", exported_on: ymd, decisions: list}, null, 2);
  }
  function exportIntake(pack, store, ymd) {
    var decisions = (store && store.decisions) || Object.create(null);
    var items = ((pack && pack.items) || []).filter(function (i) { return i.kind === "draft" || decisions[i.id]; }).map(function (i) {
      var d = decisions[i.id] || {};
      return {
        id: i.id,
        title: i.title,
        details: i.details,
        type: i.ciKind || i.type,
        vertical: i.vertical,
        who: "dashboard-review",
        src: i.src,
        tag: i.tag,
        age: 0,
        status: d.action === "approve" ? "Approved" : d.action === "decline" ? "Rejected" : "Needs info",
        url: i.url || "",
        buyers: i.buyers || [],
        offerings: i.offerings || [],
        standards: i.standards || [],
        competitors: i.competitors || [],
        eventDate: i.eventDate || "",
        eventDateGrain: i.eventDateGrain || "",
        region: i.region || "",
        country: i.country || "",
        area: i.area || "",
        reviewNote: d.note || "",
        reviewAction: d.action || "",
        reviewAt: d.at || ""
      };
    });
    return JSON.stringify({schema_version: 1, source: "activity-dashboard", date: ymd, items: items, note: "Merge in the Strategy Hub.  The Hub is the system of record."}, null, 2);
  }
  function stamp(item, store) {
    var d = store && store.decisions && store.decisions[item.id];
    return d ? d.action : "";
  }
  var api = {ACTIONS: ACTIONS, emptyStore: emptyStore, applyDecision: applyDecision, exportDecisions: exportDecisions, exportIntake: exportIntake, stamp: stamp};
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.DASH = root.DASH || {};
  root.DASH.ciReview = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
