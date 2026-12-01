/* Competitive & Industry Info SITREP (00.18.002).  Offline template first; optional local PC server + pairing token. */
(function (root) {
  "use strict";
  var SECTIONS = [
    "Bottom line up front",
    "Key changes since last SITREP",
    "Active projects by status with quantity totals",
    "Competitor activity and incumbents",
    "Owner/operator and partner moves",
    "Risks and opportunities",
    "Recommended next moves",
    "[VERIFY] gaps",
    "Sources"
  ];
  var GLYPH = {FACT: "●", INFERENCE: "◐", RUMOR: "○"};
  function esc(s) {
    return String(s == null ? "" : s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");
  }
  function inGeo(row, f) {
    if (!f) return true;
    if (f.region) {
      var rn = (root.DASH && DASH.ciAllow) ? DASH.ciAllow.regionName(row.region) : row.region;
      var want = (root.DASH && DASH.ciAllow) ? DASH.ciAllow.regionName(f.region) : f.region;
      if (want && rn !== want && row.region !== f.region) return false;
    }
    if (f.country && String(row.country || "").toUpperCase() !== String(f.country).toUpperCase()) return false;
    var state = row.stateDiv || "";
    var wantState = f.stateDiv || "";
    if (wantState && String(state) !== wantState) return false;
    var area = row.area || "";
    var wantArea = f.area || "";
    if (wantArea && String(area) !== wantArea) return false;
    return true;
  }
  function buildTemplate(pack, filters) {
    filters = filters || {};
    pack = pack || {items:[], projects:[], competitors:[]};
    var items = (pack.items || []).filter(function (i) { return inGeo(i, filters); });
    var projects = (pack.projects || []).filter(function (p) { return inGeo(p, filters); });
    var drafts = items.filter(function (i) { return i.kind === "draft"; });
    var rumors = items.filter(function (i) { return i.tag === "RUMOR"; });
    var approved = items.filter(function (i) { return i.kind !== "draft"; });
    var byStatus = {};
    projects.forEach(function (p) { var k = p.status || "Unspecified"; (byStatus[k] = byStatus[k] || []).push(p); });
    var qty = {corePlatforms:0, panelUnits:0, asd:0, acousticUnits:0, networkUnits:0, other:0};
    projects.forEach(function (p) {
      var q = p.quantities || {};
      Object.keys(qty).forEach(function (k) { if (typeof q[k] === "number") qty[k] += q[k]; });
    });
    var comps = {};
    items.forEach(function (i) { (i.competitors || []).forEach(function (c) { comps[c] = (comps[c] || 0) + 1; }); });
    (pack.competitors || []).forEach(function (c) { if (c.name && comps[c.name] == null) comps[c.name] = 0; });
    var owners = {};
    projects.forEach(function (p) { if (p.ownerOperator) owners[p.ownerOperator] = (owners[p.ownerOperator] || 0) + 1; });
    var verify = items.filter(function (i) { return i.kind === "draft" || i.tag === "RUMOR" || /\[VERIFY\]/i.test(i.title + i.details); });
    function bullets(arr, fmt) {
      if (!arr.length) return "None in this slice.  Example or empty pack.";
      return arr.map(fmt).join("\n");
    }
    var where = [filters.region, filters.country, filters.stateDiv, filters.area].filter(Boolean).join(" · ") || "All regions";
    var sections = [
      {h: SECTIONS[0], body: approved.length ? (approved.length + " approved item(s) and " + drafts.length + " draft(s) in " + where + ".  " + rumors.length + " marked RUMOR (not a grade).  Confirm drafts before acting.") : "No approved items in this slice yet."},
      {h: SECTIONS[1], body: "No previous SITREP is stored on this device, so this section lists the current slice rather than a diff.\n" + bullets(items.slice(0, 8), function (i) { return "- " + (GLYPH[i.tag] || "") + " " + i.title + (i.kind === "draft" ? " (draft)" : ""); })},
      {h: SECTIONS[2], body: projects.length ? (Object.keys(byStatus).map(function (s) { return s + ": " + byStatus[s].length; }).join("; ") + ".  Quantity totals (counts only, no dollars): ASD " + qty.asd + ", core platforms " + qty.corePlatforms + ", panel units " + qty.panelUnits + ", acoustic units " + qty.acousticUnits + ", network units " + qty.networkUnits + ", other " + qty.other + ".") : "No shareable projects in this slice."},
      {h: SECTIONS[3], body: bullets(Object.keys(comps).sort(), function (c) { return "- " + c + " (" + comps[c] + " item" + (comps[c] === 1 ? "" : "s") + ")"; })},
      {h: SECTIONS[4], body: bullets(Object.keys(owners).sort(), function (o) { return "- " + o + " (" + owners[o] + " project" + (owners[o] === 1 ? "" : "s") + ")"; })},
      {h: SECTIONS[5], body: drafts.length || rumors.length ? ("Treat " + drafts.length + " draft(s) and " + rumors.length + " RUMOR item(s) as unconfirmed.  Opportunities are limited to approved FACT and INFERENCE items in this slice.") : "No draft or RUMOR items in this slice.  Review approved items for opportunities and risks."},
      {h: SECTIONS[6], body: "Review the drafts in Competitive & Industry Info.  Export review decisions and merge them in the Strategy Hub, which remains the system of record.  Do not brief Restricted or Confidential material from the Hub; it is not in this pack."},
      {h: SECTIONS[7], body: bullets(verify, function (i) { return "- [VERIFY] " + i.title + " (" + (i.tag || "") + (i.kind === "draft" ? ", draft" : "") + ")"; })},
      {h: SECTIONS[8], body: bullets(items, function (i) { return "- " + (GLYPH[i.tag] || "") + " " + (i.tag || "") + " · " + i.title + (i.src ? " · " + i.src : "") + (i.url ? " · " + i.url : ""); })}
    ];
    return {
      title: "SITREP — Competitive & Industry Info — " + where,
      audience: filters.audience || "team",
      generatedAt: filters.now || new Date().toISOString(),
      region: filters.region || "",
      country: filters.country || "",
      stateDiv: filters.stateDiv || "",
      area: filters.area || "",
      mode: "template",
      sections: sections,
      counts: {items: items.length, projects: projects.length, drafts: drafts.length, rumor: rumors.length}
    };
  }
  function toHtml(doc) {
    var body = (doc.sections || []).map(function (s) {
      return "<section><h2>" + esc(s.h || s.title || "") + "</h2><pre>" + esc(s.body || "") + "</pre></section>";
    }).join("");
    return "<!DOCTYPE html><html lang=\"en\"><head><meta charset=\"utf-8\"><title>" + esc(doc.title) + "</title>" +
      "<style>body{font:14px/1.45 system-ui,sans-serif;margin:24px;color:#111}h1{font-size:20px}h2{font-size:15px;margin-top:20px}pre{white-space:pre-wrap;font:inherit}.banner{border:1px solid #333;padding:8px 10px;margin:12px 0;font-size:13px}</style></head><body>" +
      "<p class=\"banner\">KGS Internal.  Competitive &amp; Industry Info SITREP.  Drafts and RUMOR are marked and are not a grade.  " + (doc.mode === "template" ? "Offline template (no model call)." : "Drafted with the local PC Hub server.") + "  Generated " + esc(doc.generatedAt) + ".</p>" +
      "<h1>" + esc(doc.title) + "</h1>" + body + "</body></html>";
  }
  function formHtml(filters) {
    filters = filters || {};
    return '<form id="ciSitrepForm" class="ci-sitrep"><h2>SITREP</h2><p class="ci-sub">The offline template is built from the sanitized pack already on this device.  If the Strategy Hub server is running on this PC and a pairing token is stored, you can also ask it to draft a SITREP.  The xAI key never leaves the PC server and is never in this app.</p>' +
      '<label>Region <input name="region" value="' + esc(filters.region || "") + '"></label>' +
      '<label>Country <input name="country" value="' + esc(filters.country || "") + '" maxlength="2"></label>' +
      '<label>State or district <input name="stateDiv" value="' + esc(filters.stateDiv || "") + '"></label>' +
      '<label>Area <input name="area" value="' + esc(filters.area || "") + '"></label>' +
      '<label>Audience <select name="audience"><option value="team">Team</option><option value="personal">Personal</option></select></label>' +
      '<div class="ci-rbar"><button type="submit" class="btn" data-ci-sitrep="template">Build offline template</button> <button type="button" class="btn" data-ci-sitrep="server">Ask local Hub server…</button> <button type="button" class="btn" data-ci-sitrep="token">Store pairing token…</button> <button type="button" class="btn" data-ci-sitrep="html">Save HTML</button></div>' +
      '<div id="ciSitrepOut" class="ci-tline" hidden></div></form>';
  }
  function headingOf(s) { return (s && (s.h || s.title)) || ""; }
  function normalizeDoc(doc, meta) {
    doc = doc || {};
    var sections = (doc.sections || []).map(function (s) {
      return {id: (s && s.id) || "", h: headingOf(s), title: headingOf(s), body: (s && s.body) || ""};
    });
    var counts = doc.counts && typeof doc.counts === "object" ? Object.assign({}, doc.counts) : {};
    if (counts.items == null) counts.items = 0;
    var out = {
      title: doc.title || "SITREP",
      scope: doc.scope || "",
      since: doc.since || "",
      mode: (meta && meta.mode) || doc.mode || "template",
      generatedAt: (meta && meta.generatedAt) || doc.generatedAt || new Date().toISOString(),
      model: doc.model || "",
      counts: counts,
      sections: sections
    };
    if (meta) Object.keys(meta).forEach(function (k) { if (out[k] == null) out[k] = meta[k]; });
    return out;
  }
  function requestPayload(filters, pack, template) {
    filters = filters || {};
    var audience = filters.audience === "personal" || filters.audience === "mine" ? "mine" : "team";
    return {
      scope: {
        region: filters.region || "",
        country: filters.country || "",
        stateDiv: filters.stateDiv || "",
        area: filters.area || ""
      },
      audience: audience,
      since: filters.since || "last 30 days",
      data: {pack: pack || {items:[], projects:[], competitors:[]}, template: template || null}
    };
  }
  function renderDoc(el, doc) {
    if (!el) return;
    doc = normalizeDoc(doc);
    el.hidden = false;
    el.innerHTML = "<h3>" + esc(doc.title) + "</h3><p class=\"faint\">" + esc(doc.mode) + " · " + esc(doc.generatedAt) + (doc.counts && doc.counts.items ? " · " + doc.counts.items + " items" : "") + "</p>" +
      (doc.sections || []).map(function (s) { return "<h4>" + esc(headingOf(s)) + "</h4><pre>" + esc(s.body || "") + "</pre>"; }).join("");
  }
  var HEALTH = "http://127.0.0.1:8787/api/health";
  var SITREP = "http://127.0.0.1:8787/api/sitrep";
  function probeHealth() {
    return fetch(HEALTH, {method: "GET", mode: "cors"}).then(function (r) { return r.json(); });
  }
  function postSitrep(token, payload) {
    if (!token) return Promise.reject(new Error("A pairing token is required."));
    return fetch(SITREP, {
      method: "POST", mode: "cors",
      headers: {"Content-Type": "application/json", "X-Hub-Token": token},
      body: JSON.stringify(payload || {})
    }).then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error((j && j.message) || "The Hub server refused the SITREP request."); return j; }); });
  }
  var api = {SECTIONS: SECTIONS, buildTemplate: buildTemplate, toHtml: toHtml, formHtml: formHtml, renderDoc: renderDoc, normalizeDoc: normalizeDoc, requestPayload: requestPayload, probeHealth: probeHealth, postSitrep: postSitrep, inGeo: inGeo};
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.DASH = root.DASH || {};
  root.DASH.ciSitrep = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
