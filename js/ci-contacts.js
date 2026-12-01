/* Contacts workspace and Hub file exchange (00.18.001).  Email and phone only on the on-screen card, never on print. */
(function (root) {
  "use strict";
  function esc(s) { return String(s == null ? "" : s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;"); }
  function normEmail(e) { return String(e || "").trim().toLowerCase(); }
  function normName(c) { return ((c.first || "") + " " + (c.last || "")).trim() || c.name || ""; }
  function fold(s) { return String(s || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, ""); }
  function hashId(s) { var h1 = 0x811c9dc5, h2 = 5381, i, c; for (i = 0; i < s.length; i++) { c = s.charCodeAt(i); h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0; h2 = ((h2 << 5) + h2 + c) >>> 0; } return h1.toString(36) + h2.toString(36); }
  function safeHref(u) {
    if (root.DASH && DASH.ciAllow && DASH.ciAllow.safeUrl) return DASH.ciAllow.safeUrl(u);
    if (u == null) return "";
    var s = String(u).trim();
    return /^https?:\/\//i.test(s) ? s : "";
  }
  function withKey(c) {
    var copy = Object.assign({}, c);
    if (copy.key && typeof copy.key === "string") return copy;
    copy.key = hashId([fold(copy.first), fold(copy.last), normEmail(copy.email), fold(copy.company)].join("|"));
    return copy;
  }
  function mergeByEmail(existing, incoming) {
    var byEmail = {}, noEmail = [];
    function take(c) {
      var copy = withKey(Object.assign({}, c));
      copy.email = normEmail(copy.email);
      copy.name = normName(copy);
      copy.shareStatus = copy.shareStatus || copy.share || "private";
      if (!copy.email) { noEmail.push(copy); return; }
      var prev = byEmail[copy.email];
      if (!prev) { byEmail[copy.email] = copy; return; }
      ["first","last","name","company","title","phone","linkedin","source","last_seen","last_touch","key"].forEach(function (k) {
        if (!prev[k] && copy[k]) prev[k] = copy[k];
      });
      if (copy.shareStatus === "approved" || prev.shareStatus === "approved") prev.shareStatus = "approved";
    }
    (existing || []).forEach(take);
    (incoming || []).forEach(take);
    return Object.keys(byEmail).sort().map(function (k) { return byEmail[k]; }).concat(noEmail);
  }
  function parseVCard(text) {
    var blocks = String(text || "").split(/END:VCARD/i), out = [];
    blocks.forEach(function (b) {
      if (!/BEGIN:VCARD/i.test(b)) return;
      function field(re) { var m = b.match(re); return m ? m[1].trim() : ""; }
      var fn = field(/^FN[^:]*:(.+)$/m);
      var org = field(/^ORG[^:]*:(.+)$/m).split(";")[0];
      var title = field(/^TITLE[^:]*:(.+)$/m);
      var email = field(/^EMAIL[^:]*:(.+)$/m);
      var tel = field(/^TEL[^:]*:(.+)$/m);
      var parts = fn.split(/\s+/);
      out.push(withKey({ first: parts[0] || "", last: parts.slice(1).join(" "), name: fn, email: normEmail(email), company: org, title: title, phone: tel, source: "vcard", shareStatus: "private" }));
    });
    return out;
  }
  function parseHubContacts(text) {
    var s = String(text || "").replace(/^\uFEFF/, "").trim();
    if (/BEGIN:VCARD/i.test(s)) return { contacts: parseVCard(s), format: "vcard" };
    if (s[0] === "{" || s[0] === "[") {
      var data = JSON.parse(s);
      var list = Array.isArray(data) ? data : (data.contacts || []);
      return { contacts: list.map(function (c) { return withKey(Object.assign({}, c, { email: normEmail(c.email), shareStatus: c.shareStatus || "private" })); }), format: "json" };
    }
    return { contacts: null, format: "csv" };
  }
  function exportHubJson(contacts, approvedOnly) {
    var list = (contacts || []).filter(function (c) { return approvedOnly ? c.shareStatus === "approved" : true; }).map(function (c) {
      return { first: c.first || "", last: c.last || "", name: normName(c), email: c.email || "", company: c.company || "", title: c.title || "", phone: c.phone || "", linkedin: c.linkedin || "", shareStatus: c.shareStatus || "private", source: c.source || "dashboard", key: c.key || "" };
    });
    return JSON.stringify({ schema_version: 1, source: "activity-dashboard", contacts: list }, null, 2);
  }
  function render(el, store, flags) {
    flags = flags || {};
    if (flags.locked) {
      el.innerHTML = '<div class="ci-page"><div class="ci-head"><div><h1>Contacts</h1><div class="ci-sub">Unlock the Data folder to view contacts (File → Encryption…).  Nothing is shown while the folder is locked.</div></div></div></div>';
      return;
    }
    var list = (store && store.contacts) || [];
    var rows = list.map(function (c) {
      var href = safeHref(c.linkedin);
      return '<article class="ci-card" data-contact-email="' + esc(c.email || "") + '" data-contact-key="' + esc(c.key || "") + '"><div class="row1"><b>' + esc(normName(c) || "Unnamed") + "</b> <span>" + esc(c.title || "") + "</span> <span>" + esc(c.company || "") + "</span>" +
        (c.shareStatus === "approved" ? ' <span class="ci-apill">Hub share approved</span>' : ' <span class="ci-dpill">Private to this device</span>') + "</div>" +
        '<div class="det noprint">' + (c.email ? '<span class="mono">' + esc(c.email) + "</span>" : "") + (c.phone ? " · <span class=\"mono\">" + esc(c.phone) + "</span>" : "") + (href ? ' · <a href="' + esc(href) + '" target="_blank" rel="noopener noreferrer">LinkedIn</a>' : "") + "</div></article>";
    }).join("");
    el.innerHTML = '<div class="ci-page"><div class="ci-head"><div><h1>Contacts</h1><div class="ci-sub">Encrypted on this device.  Email, phone, and LinkedIn show only on the card, never on print or the manager sheet.  Team sharing is approved in the Strategy Hub; export a file to exchange.</div></div></div>' +
      (flags.example ? '<div class="ci-banner">Example or empty list.  Import a CSV, vCard, or Hub contacts file.</div>' : "") +
      '<div class="ci-rbar"><button type="button" class="btn" data-act="importContacts">Import contacts…</button> <button type="button" class="btn" data-act="importHubContacts">Import Hub contacts file…</button> <button type="button" class="btn" data-act="exportHubContacts">Export file for the Hub…</button> <button type="button" class="btn" data-act="exportHubContactsApproved">Export Hub-approved only…</button></div>' +
      '<div class="ci-rbar"><span class="cnt">' + list.length + " contact(s)</span></div>" +
      '<div class="ci-list">' + (rows || '<div class="ci-empty">No contacts yet.  Import a file or add contacts from Accounts.</div>') + "</div></div>";
  }
  var api = {normEmail: normEmail, mergeByEmail: mergeByEmail, parseVCard: parseVCard, parseHubContacts: parseHubContacts, exportHubJson: exportHubJson, render: render, withKey: withKey, hashId: hashId};
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.DASH = root.DASH || {};
  root.DASH.ciContacts = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
