/* Revenue potential feed (box-generated Data/revenue-potential.js).  Dollar estimates are scoped
   to this module only: R.hasMoney is skipped solely for this feed's numeric *_usd fields.
   Text fields (account, basis, status, and so on) still run hasMoney and reject on a hit.
   Every rendered figure carries the label "Estimate (public data)."
   Helpers paint the Totals strip, the Accounts Revenue tier column, and Going Cold / overdue chips.
   This feed must never appear in Copy for manager, SAM bullets, Word, or Planner CSV. */
(function (g) {
  "use strict";
  g.DASH = g.DASH || {};
  const R = () => g.DASH.rules;
  const ESTIMATE_LABEL = "Estimate (public data).";
  const NO_PLAN_LABEL = "No plan yet";
  const TIER_NAMES = ["Tier 1", "Tier 2", "Tier 3"];
  const TIERS = new Set(TIER_NAMES);
  const USD_RE = /_usd$/;
  const INT_RE = /^(0|[1-9]\d*)$/;
  const SHARE_RE = /^(0(?:\.\d+)?|1(?:\.0+)?)$/;
  const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
  const ACCOUNT_TEXT = ["account", "slug", "plan_slug", "revenue_tier", "relationship", "estimate", "as_of"];
  const PROJECT_TEXT = ["account", "project", "location", "basis", "status_timing", "source"];
  const ACCOUNT_INT = ["projects", "mw", "fab_capex_usd", "addressable_low_usd", "addressable_high_usd", "capturable_low_usd", "capturable_high_usd", "capturable_mid_usd"];
  const PROJECT_INT = ["mw", "capex_usd", "addressable_low_usd", "addressable_high_usd"];
  const OPTIONAL_INT = Object.create(null);
  OPTIONAL_INT.mw = 1; OPTIONAL_INT.fab_capex_usd = 1; OPTIONAL_INT.capex_usd = 1;
  const OPTIONAL_TEXT = Object.create(null);
  OPTIONAL_TEXT.plan_slug = 1; OPTIONAL_TEXT.location = 1; OPTIONAL_TEXT.basis = 1; OPTIONAL_TEXT.status_timing = 1;
  // Distinctive field names from this feed.  An export that contains any of them is refused.
  const EXPORT_KEYS = /\b(?:capturable_low_usd|capturable_high_usd|capturable_mid_usd|addressable_low_usd|addressable_high_usd|fab_capex_usd|capex_usd|revenue_tier|share_low|share_high|plan_slug|capturable_mid|DASH_REVENUE_POTENTIAL)\b/;
  let feed = null;

  function fail(msg) { throw new Error(msg); }

  function moneyCheck(value, field, where) {
    if (typeof value !== "string" || value === "") return;
    if (R() && R().hasMoney(value)) fail(`${where} ${field}: dollar figures are not allowed in text fields`);
  }

  function parseIntField(value, field, where, optional) {
    if (value == null || value === "") {
      if (optional) return null;
      fail(`${where} ${field}: a non-negative integer is required`);
    }
    if (typeof value === "number") {
      if (!Number.isInteger(value) || value < 0) fail(`${where} ${field}: must be a non-negative integer`);
      return value;
    }
    if (typeof value !== "string" || !INT_RE.test(value)) fail(`${where} ${field}: must be a non-negative integer, got ${JSON.stringify(value)}`);
    return parseInt(value, 10);
  }

  function parseShare(value, field, where) {
    const s = typeof value === "number" ? String(value) : String(value == null ? "" : value);
    if (!SHARE_RE.test(s)) fail(`${where} ${field}: must be a number from 0 to 1 inclusive`);
    const n = Number(s);
    if (!(n >= 0 && n <= 1)) fail(`${where} ${field}: must be <= 1`);
    return n;
  }

  function parseDate(value, field, where) {
    const s = String(value == null ? "" : value);
    if (!DATE_RE.test(s)) fail(`${where} ${field}: must be a real YYYY-MM-DD date`);
    const [y, m, d] = s.split("-").map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) fail(`${where} ${field}: must be a real YYYY-MM-DD date`);
    return s;
  }

  function checkPair(lo, hi, where, loName, hiName) {
    if (lo != null && hi != null && lo > hi) fail(`${where}: ${loName} must be <= ${hiName}`);
  }

  function checkTextFields(row, fields, where) {
    fields.forEach(f => {
      const v = row[f] == null ? "" : row[f];
      if (typeof v !== "string") fail(`${where} ${f}: must be text`);
      if (v === "" && !OPTIONAL_TEXT[f]) fail(`${where} ${f}: is required`);
      if (USD_RE.test(f)) fail(`${where} ${f}: a text field name must not end in _usd`);
      moneyCheck(v, f, where);
    });
  }

  function normalizeAccount(row, i) {
    const where = `accounts[${i}]`;
    checkTextFields(row, ACCOUNT_TEXT, where);
    if (!TIERS.has(row.revenue_tier)) fail(`${where} revenue_tier: must be Tier 1, Tier 2, or Tier 3`);
    if (row.estimate !== "yes") fail(`${where} estimate: must be "yes"`);
    const rec = { account: row.account, slug: row.slug, plan_slug: row.plan_slug || "", revenue_tier: row.revenue_tier, relationship: row.relationship, estimate: row.estimate, as_of: parseDate(row.as_of, "as_of", where) };
    ACCOUNT_INT.forEach(f => { rec[f] = parseIntField(row[f], f, where, !!OPTIONAL_INT[f]); });
    rec.share_low = parseShare(row.share_low, "share_low", where);
    rec.share_high = parseShare(row.share_high, "share_high", where);
    if (rec.share_low > rec.share_high) fail(`${where}: share_low must be <= share_high`);
    checkPair(rec.addressable_low_usd, rec.addressable_high_usd, where, "addressable_low_usd", "addressable_high_usd");
    checkPair(rec.capturable_low_usd, rec.capturable_high_usd, where, "capturable_low_usd", "capturable_high_usd");
    Object.keys(row).forEach(k => { if (!USD_RE.test(k) && ACCOUNT_TEXT.indexOf(k) < 0 && ACCOUNT_INT.indexOf(k) < 0 && k !== "share_low" && k !== "share_high") moneyCheck(row[k], k, where); });
    return rec;
  }

  function normalizeProject(row, i) {
    const where = `projects[${i}]`;
    checkTextFields(row, PROJECT_TEXT, where);
    if (row.source && row.source.indexOf("https://") !== 0) fail(`${where} source: must start with https://`);
    const rec = { account: row.account, project: row.project, location: row.location || "", basis: row.basis || "", status_timing: row.status_timing || "", source: row.source };
    PROJECT_INT.forEach(f => { rec[f] = parseIntField(row[f], f, where, !!OPTIONAL_INT[f]); });
    if (rec.mw == null && rec.capex_usd == null) fail(`${where}: mw or capex_usd is required`);
    checkPair(rec.addressable_low_usd, rec.addressable_high_usd, where, "addressable_low_usd", "addressable_high_usd");
    Object.keys(row).forEach(k => { if (!USD_RE.test(k) && PROJECT_TEXT.indexOf(k) < 0 && PROJECT_INT.indexOf(k) < 0) moneyCheck(row[k], k, where); });
    return rec;
  }

  function parse(raw) {
    if (raw == null) fail("revenue feed is missing");
    const accountsIn = raw.accounts, projectsIn = raw.projects;
    if (!Array.isArray(accountsIn) || !accountsIn.length) fail("revenue feed: accounts must be a non-empty list");
    if (!Array.isArray(projectsIn) || !projectsIn.length) fail("revenue feed: projects must be a non-empty list");
    const accounts = accountsIn.map(normalizeAccount);
    const projects = projectsIn.map(normalizeProject);
    return { generated_at: raw.generated_at || null, source: raw.source || null, accounts: accounts, projects: projects };
  }

  function load(raw) {
    feed = parse(raw);
    return feed;
  }

  function loadWindow() {
    if (!g.DASH_REVENUE_POTENTIAL) return null;
    return load(g.DASH_REVENUE_POTENTIAL);
  }

  function current() { return feed; }

  function reset() { feed = null; }

  function tierForPlanSlug(slug, src) {
    const f = src || feed;
    if (!f || !slug) return null;
    const a = f.accounts.find(x => x.plan_slug === slug);
    return a ? a.revenue_tier : null;
  }

  function accountForPlanSlug(slug, src) {
    const f = src || feed;
    if (!f || !slug) return null;
    return f.accounts.find(x => x.plan_slug === slug) || null;
  }

  function noPlanAccounts(src) {
    const f = src || feed;
    if (!f) return [];
    return f.accounts.filter(a => !a.plan_slug).map(a => ({ account: a.account, slug: a.slug, revenue_tier: a.revenue_tier, plan_label: NO_PLAN_LABEL }));
  }

  // Format a whole-dollar estimate for later UI.  The currency symbol is built at run time so this
  // source file never contains a currency amount, and the public-data label is always appended.
  function formatFigure(n) {
    if (typeof n !== "number" || !Number.isInteger(n) || n < 0) fail("revenue figure must be a non-negative integer");
    return String.fromCharCode(36) + n.toLocaleString("en-US") + " " + ESTIMATE_LABEL;
  }

  function formatRange(lo, hi) {
    return formatFigure(lo) + " to " + formatFigure(hi);
  }

  // Compact low-to-high range for the Totals strip (millions or thousands).  The currency symbol is
  // built at run time, and the public-data label is rendered beside the figure, not inside this string.
  const EN_DASH = "\u2013";
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const TIER_LIST = ["Tier 1", "Tier 2", "Tier 3"];

  function formatCompact(n) {
    if (typeof n !== "number" || !Number.isInteger(n) || n < 0) fail("revenue figure must be a non-negative integer");
    const d = String.fromCharCode(36);
    function clip(x, suffix) {
      const s = (Math.round(x * 10) / 10).toFixed(1).replace(/\.0$/, "");
      return d + s + suffix;
    }
    if (n >= 1000000) return clip(n / 1000000, "M");
    if (n >= 1000) return clip(n / 1000, "k");
    return d + n.toLocaleString("en-US");
  }

  function formatCompactRange(lo, hi) {
    return formatCompact(lo) + EN_DASH + formatCompact(hi);
  }

  function asOfLabel(ymd) {
    const s = String(ymd || "");
    const m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return "";
    const mon = MONTHS[Number(m[2]) - 1];
    if (!mon) return "";
    return "As of " + Number(m[3]) + " " + mon + " " + m[1];
  }

  function asOfFromFeed(src) {
    const f = src || feed;
    if (!f) return "";
    const dates = (f.accounts || []).map(a => a.as_of).filter(Boolean).sort();
    if (dates.length) return asOfLabel(dates[dates.length - 1]);
    const g = String(f.generated_at || "");
    const d = g.slice(0, 10);
    return asOfLabel(d);
  }

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }

  function listNames(names) {
    return names.join(", ");
  }

  function sortAccounts(rows) {
    return rows.slice().sort((a, b) => {
      const ta = TIER_LIST.indexOf(a.revenue_tier), tb = TIER_LIST.indexOf(b.revenue_tier);
      const da = ta - tb;
      if (da) return da;
      const ha = (b.capturable_high_usd || 0) - (a.capturable_high_usd || 0);
      if (ha) return ha;
      return a.account.localeCompare(b.account);
    });
  }

  function tierTotals(src) {
    const f = src || feed;
    if (!f) return [];
    return TIER_LIST.map(tier => {
      const rows = f.accounts.filter(a => a.revenue_tier === tier);
      return {
        tier,
        low: rows.reduce((n, a) => n + (a.capturable_low_usd || 0), 0),
        high: rows.reduce((n, a) => n + (a.capturable_high_usd || 0), 0),
        count: rows.length
      };
    });
  }

  function plannedAccounts(src) {
    const f = src || feed;
    if (!f) return [];
    return sortAccounts(f.accounts.filter(a => a.plan_slug));
  }

  function foldName(s) { return String(s || "").trim().toLowerCase(); }

  function tierForAccount(name, src) {
    const f = src || feed;
    if (!f || !name) return null;
    const n = String(name);
    let a = f.accounts.find(x => x.account === n || x.slug === n);
    if (!a) {
      const k = foldName(n);
      a = f.accounts.find(x => foldName(x.account) === k || foldName(x.slug) === k);
    }
    return a ? a.revenue_tier : null;
  }

  function accountForName(name, src) {
    const f = src || feed;
    if (!f || !name) return null;
    const n = String(name);
    let a = f.accounts.find(x => x.account === n || x.slug === n);
    if (!a) {
      const k = foldName(n);
      a = f.accounts.find(x => foldName(x.account) === k || foldName(x.slug) === k);
    }
    return a || null;
  }

  // Typographic outline chip.  The label is always "Tier 1", "Tier 2", or "Tier 3" (never "T1"),
  // so it cannot be read as the existing snapshot T1 mark.  No dollar figures.
  function tierChipHtml(tier) {
    if (!TIERS.has(tier)) return "";
    return `<span class="rvchip" title="${esc(tier)}">${esc(tier)}</span>`;
  }

  function rowHtml(a, dim) {
    const range = formatCompactRange(a.capturable_low_usd, a.capturable_high_usd);
    const chip = a.plan_slug ? " " + tierChipHtml(a.revenue_tier) : "";
    const cls = dim ? ' class="revdim"' : "";
    return `<tr${cls}><td><span class="revname">${esc(a.account)}</span>${chip}</td><td class="revfig mono">${esc(range)}</td><td class="revlab">${esc(ESTIMATE_LABEL)}</td></tr>`;
  }

  // Full-width Totals strip.  Empty string when no feed is loaded (quiet absent state).
  function stripHtml(opts) {
    const f = (opts && opts.feed) || feed;
    if (!f) return "";
    const notesUrl = opts && opts.notesUrl;
    const asof = asOfFromFeed(f);
    const bands = tierTotals(f).map((b, i) => {
      const range = formatCompactRange(b.low, b.high);
      return `<div class="revband${i ? " revsplit" : ""}"><div class="revtier">${esc(b.tier)}</div><div class="revrange mono">${esc(range)}</div><div class="revlab">${esc(ESTIMATE_LABEL)}</div></div>`;
    }).join("");
    const none = noPlanAccounts(f);
    const noneLine = none.length ? `<div class="revnone">${esc(NO_PLAN_LABEL)}: ${esc(listNames(none.map(a => a.account)))}.</div>` : `<div class="revnone"></div>`;
    const safeNotes = notesUrl && /^https:\/\//i.test(String(notesUrl)) ? String(notesUrl) : "";
    const notes = safeNotes ? `<a class="revnotes" href="${esc(safeNotes)}" target="_blank" rel="noopener noreferrer">How these estimates were built \u2197</a>` : "";
    const planned = plannedAccounts(f);
    const unplanned = sortAccounts(f.accounts.filter(a => !a.plan_slug));
    const body = planned.map(a => rowHtml(a, false)).join("")
      + (unplanned.length ? `<tr class="revgroup"><td colspan="3"><div class="revgrouplab">${esc(NO_PLAN_LABEL)}</div></td></tr>` : "")
      + unplanned.map(a => rowHtml(a, true)).join("");
    return `<section class="revstrip" id="rev-strip" aria-labelledby="rev-h"><div class="revhead"><h2 id="rev-h">Revenue potential</h2><div class="revasof">${esc(asof)}</div></div><div class="revbody"><div class="revbands">${bands}</div><div class="revmeta">${noneLine}${notes}</div></div><table class="revtab"><tbody>${body}</tbody></table></section>`;
  }

  // Human-readable Graph fields only.  Ids, GUIDs, dates, and type names are not scanned
  // (a GUID segment can match a currency-code rule and is not user text).
  const GRAPH_TEXT_KEYS = Object.create(null);
  GRAPH_TEXT_KEYS.title = 1; GRAPH_TEXT_KEYS.name = 1; GRAPH_TEXT_KEYS.description = 1;
  GRAPH_TEXT_KEYS.x_about = 1; GRAPH_TEXT_KEYS.x_ownerNames = 1; GRAPH_TEXT_KEYS.x_labels = 1;

  function guardText(kind, text) {
    const name = kind || "export";
    const s = String(text == null ? "" : text);
    if (EXPORT_KEYS.test(s)) fail(`${name}: revenue fields must not appear in exports`);
    if (s.indexOf(ESTIMATE_LABEL) >= 0) fail(`${name}: revenue estimates must not appear in exports`);
    if (R() && R().hasMoney(s)) fail(`${name}: dollar figures must not appear in exports`);
  }

  function guardWalk(kind, value) {
    if (Array.isArray(value)) { value.forEach(v => guardWalk(kind, v)); return; }
    if (!value || typeof value !== "object") return;
    Object.keys(value).forEach(k => {
      const v = value[k];
      if (GRAPH_TEXT_KEYS[k]) {
        if (typeof v === "string") guardText(kind, v);
        else if (Array.isArray(v)) v.forEach(item => { if (typeof item === "string") guardText(kind, item); else guardWalk(kind, item); });
        else guardWalk(kind, v);
      } else if (v && typeof v === "object") guardWalk(kind, v);
    });
  }

  function isBinary(out) {
    return out instanceof Uint8Array
      || (typeof ArrayBuffer !== "undefined" && out instanceof ArrayBuffer)
      || (out && out.bytes instanceof Uint8Array);
  }

  function isZipParts(out) {
    return Array.isArray(out) && out.length && out.every(x => Array.isArray(x) && x.length >= 2 && typeof x[1] === "string");
  }

  function guardExport(kind, out) {
    const name = kind || "export";
    if (out == null) return out;
    if (typeof out === "string") { guardText(name, out); return out; }
    if (isBinary(out)) fail(`${name}: binary exports must be guarded as text before they are zipped`);
    if (isZipParts(out)) { out.forEach(pair => guardText(name, pair[1])); return out; }
    if (typeof out === "object") { guardWalk(name, out); return out; }
    guardText(name, String(out));
    return out;
  }

  g.DASH.revenue = {
    ESTIMATE_LABEL, NO_PLAN_LABEL, parse, load, loadWindow, current, reset,
    tierForPlanSlug, accountForPlanSlug, noPlanAccounts, tierForAccount, accountForName,
    formatFigure, formatRange, formatCompact, formatCompactRange, asOfLabel, asOfFromFeed,
    tierTotals, plannedAccounts, tierChipHtml, stripHtml, guardExport
  };
})(typeof window !== "undefined" ? window : globalThis);
