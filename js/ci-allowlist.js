/* Fail-closed allowlist for Hub Competitive & Industry Info snapshots (00.18.002).
   Browser and Node.  Restricted, Confidential, and pcOnly items never pass.
   Region and brand-wording lists load at runtime from the encrypted Data folder
   (ci-rules.json.enc, purpose ci-rules).  A Hub pack import is refused until
   those rules are loaded.  The Strategy Hub writer remains the main filter. */
(function (root) {
  "use strict";
  var ITEM_KEYS = ["id","kind","status","title","details","url","tag","ciKind","vertical","src","reportDate","eventDate","eventDateGrain","region","country","area","buyers","offerings","standards","competitors","lane"];
  var PROJECT_KEYS = ["id","name","region","country","stateDiv","area","vertical","status","ownerOperator","quantities"];
  var QUANTITY_KEYS = ["corePlatforms","panelUnits","asd","acousticUnits","networkUnits","other"];
  var COMPETITOR_KEYS = ["id","name"];
  var ALLOWED_TAGS = {FACT:1, INFERENCE:1, RUMOR:1};
  var ALLOWED_STATUS = {"Approved":1,"Needs review":1,"Needs info":1,"Submitted":1,"In review":1,"Published":1,"Deferred":1,"Rejected":1};
  var BASE_ID_TO_NAME = {na:"North America","uk-ireland":"UK-Ireland",emea:"EMEA",australia:"Australia",china:"China"};
  var BASE_NAME_TO_ID = {"North America":"na","UK-Ireland":"uk-ireland",EMEA:"emea",Australia:"australia",China:"china"};
  var BASE_ALIASES = {"north america (us-ca)":"na","north america us-ca":"na","us-ca":"na","u.s. and canada":"na","uk and ireland":"uk-ireland","uk & ireland":"uk-ireland"};
  var SRC_TO_TYPE = {"Bid-day early warning":"Bid or project","ICC code watch":"Standard or code","ASD and NFPA watch":"Listing or certification","Forum sentiment watch":"Sentiment","Competitor newsroom":"Competitor move","Course and session watch":"Event or session"};
  var MONEY_RE = /\$[\d,]+|\bUSD\s*[\d,]+|\bKGS\b.{0,40}(\$|revenue|pricing|price|margin)/i;
  var WORDING_BUILTIN = [
    {re: /\bmeets code\b/i, name: "meets code"},
    {re: /\bzero downtime\b/i, name: "zero downtime"},
    {re: /\bFACP\b/, name: "FACP"}
  ];
  var FORBIDDEN_OUTPUT_KEYS = {label:1,pcOnly:1,by:1,byId:1,byNote:1,who:1,audit:1,fresh:1,geo:1,brands:1,codeName:1,auditTrail:1,auditLog:1};
  var NEW_ASSIGN = "DASH_CI_PACK";
  var loadedRules = null;

  function noRulesError() {
    var err = new Error("Competitive & Industry Info rules are not loaded.  Put ci-rules.json in the encrypted Data folder (from the Strategy Hub install on this PC).  The import is refused until those rules are present.");
    err.code = "no-ci-rules";
    return err;
  }
  function compileWording(entries) {
    var out = [];
    (entries || []).forEach(function (w) {
      if (!w || w.re == null) throw new Error("The rules file has an invalid wording entry.");
      var re = (w.re instanceof RegExp) ? w.re : new RegExp(String(w.re), w.flags || "");
      out.push({re: re, name: w.name || "rule"});
    });
    return out;
  }
  function parseRules(raw) {
    if (!raw || typeof raw !== "object" || raw.schema_version !== 1) throw new Error("The rules file is not in the expected format (schema_version 1).");
    var idToName = {};
    var regions = raw.regions || {};
    Object.keys(regions.idToName || {}).forEach(function (k) {
      if (k && regions.idToName[k]) idToName[String(k)] = String(regions.idToName[k]);
    });
    var aliases = {};
    Object.keys(regions.aliases || {}).forEach(function (k) {
      if (k && regions.aliases[k]) aliases[String(k).toLowerCase()] = String(regions.aliases[k]);
    });
    var wording = compileWording(raw.wording);
    if (!Object.keys(idToName).length && !Object.keys(aliases).length && !wording.length) throw new Error("The rules file is empty: it lists no regions, region aliases, or wording rules.");   // 00.18.004: an empty rules object is not a rules file
    return {ok: true, idToName: idToName, aliases: aliases, wording: wording};
  }
  // 00.18.004: a pack's generated_at must be ISO 8601 with an offset and not in the future (a small clock skew is allowed).
  // Returns {ok, ms} or {ok:false, why}.  Never guesses a time: a missing or malformed value is refused.
  var RE_ISO_OFFSET = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?([+-]\d{2}:\d{2}|Z)$/;
  var FUTURE_SKEW_MS = 10 * 60 * 1000;
  function checkGeneratedAt(value, nowMs, skewMs) {
    if (typeof value !== "string" || !value) return {ok: false, why: "generated_at is missing"};
    if (!RE_ISO_OFFSET.test(value)) return {ok: false, why: "generated_at is not ISO 8601 with an offset"};
    var ms = Date.parse(value);
    if (isNaN(ms)) return {ok: false, why: "generated_at is not a valid date"};
    if (ms - (typeof nowMs === "number" ? nowMs : Date.now()) > (typeof skewMs === "number" ? skewMs : FUTURE_SKEW_MS)) return {ok: false, why: "generated_at is in the future", future: true};
    return {ok: true, ms: ms};
  }
  function setRules(raw) {
    loadedRules = parseRules(raw);
    return loadedRules;
  }
  function clearRules() { loadedRules = null; }
  function rulesReady() { return !!(loadedRules && loadedRules.ok); }
  function regionMaps() {
    var idToName = Object.assign({}, BASE_ID_TO_NAME);
    var nameToId = Object.assign({}, BASE_NAME_TO_ID);
    var aliases = Object.assign({}, BASE_ALIASES);
    if (loadedRules) {
      Object.keys(loadedRules.idToName || {}).forEach(function (id) {
        var name = loadedRules.idToName[id];
        idToName[id] = name;
        nameToId[name] = id;
      });
      Object.keys(loadedRules.aliases || {}).forEach(function (a) { aliases[a] = loadedRules.aliases[a]; });
    }
    return {idToName: idToName, nameToId: nameToId, aliases: aliases};
  }
  function wordingList() {
    var list = WORDING_BUILTIN.slice();
    if (loadedRules && loadedRules.wording) list = list.concat(loadedRules.wording);
    return list;
  }

  function truthyPcOnly(v) {
    if (v === true || v === 1) return true;
    if (v === false || v == null || v === 0) return false;
    var s = String(v).trim().toLowerCase();
    return s === "true" || s === "1" || s === "yes" || s === "y" || s === "on";
  }
  function isDraft(item) {
    return !!(item && (item.kind === "draft" || item._kind === "draft"));
  }
  function regionName(value) {
    if (!value) return null;
    var maps = regionMaps();
    var s = String(value).trim();
    if (maps.idToName[s]) return maps.idToName[s];
    if (maps.nameToId[s]) return s;
    var id = maps.aliases[s.toLowerCase()];
    return id ? maps.idToName[id] : null;
  }
  function deriveCiKind(item) {
    if (item.ciKind) return String(item.ciKind).trim() || null;
    var src = item.src || item.source;
    if (SRC_TO_TYPE[src]) return SRC_TO_TYPE[src];
    if (item.kind === "Regulation") return "Standard or code";
    if (item.kind === "New tech") return "Product change";
    if (item.kind === "New entrant") return "Competitor move";
    if (item.kind === "Market shift") return "Market shift";
    if (item.type && item.type !== "Feed draft") return item.type;
    return null;
  }
  function reportDate(item) {
    if (item.date) return String(item.date).slice(0, 10);
    return item.reportDate || null;
  }
  function collectSecretTokens(projects) {
    var tokens = [], keys = ["codeName", "siteId", "codename"];
    (projects || []).forEach(function (p) {
      keys.forEach(function (k) {
        var v = p && p[k];
        if (typeof v === "string" && v.trim().length >= 3) tokens.push(v.trim());
      });
    });
    return tokens;
  }
  function itemText(item) {
    var parts = [item.title, item.details, item.src, item.source];
    ["buyers", "offerings", "standards", "competitors"].forEach(function (k) {
      (item[k] || []).forEach(function (v) { parts.push(v); });
    });
    return parts.map(function (x) { return x == null ? "" : String(x); }).join(" ");
  }
  function denyReason(item, tokens) {
    if (!item || typeof item !== "object") return "not-an-object";
    if (truthyPcOnly(item.pcOnly)) return "pcOnly";
    var lab = item.label;
    if (lab == null || lab === "") {
      if (!isDraft(item)) return "label";
    } else if (lab !== "KGS Internal") {
      return "label";
    }
    if (!ALLOWED_TAGS[item.tag]) return "tag";
    if (item.status != null && !ALLOWED_STATUS[item.status]) return "status";
    var text = itemText(item);
    if (MONEY_RE.test(text)) return "money";
    var lower = text.toLowerCase();
    for (var i = 0; i < (tokens || []).length; i++) {
      if (tokens[i] && lower.indexOf(String(tokens[i]).toLowerCase()) !== -1) return "secret-token";
    }
    var wording = wordingList();
    for (var w = 0; w < wording.length; w++) {
      if (wording[w].re.test(text)) return "wording";
    }
    return null;
  }
  function pick(item, keys) {
    var out = {};
    keys.forEach(function (k) { if (item[k] != null) out[k] = item[k]; });
    return out;
  }
  function safeUrl(u) {
    if (u == null) return "";
    var s = String(u).trim();
    if (!/^https?:\/\//i.test(s)) return "";
    return s;
  }
  function textFails(text, tokens) {
    if (MONEY_RE.test(text)) return true;
    var lower = text.toLowerCase();
    for (var i = 0; i < (tokens || []).length; i++) {
      if (tokens[i] && lower.indexOf(String(tokens[i]).toLowerCase()) !== -1) return true;
    }
    var wording = wordingList();
    for (var w = 0; w < wording.length; w++) {
      if (wording[w].re.test(text)) return true;
    }
    return false;
  }
  function normalizeItem(raw, kind, tokens) {
    if (denyReason(raw, tokens)) return null;
    var row = {
      id: raw.id,
      kind: kind === "draft" ? "draft" : "approved",
      status: raw.status || (kind === "draft" ? "Needs review" : "Approved"),
      title: raw.title || "",
      details: raw.details || "",
      url: safeUrl(raw.url),
      tag: raw.tag,
      ciKind: deriveCiKind(raw),
      vertical: raw.vertical || "",
      src: raw.src || raw.source || "",
      reportDate: reportDate(raw),
      eventDate: raw.eventDate || null,
      eventDateGrain: raw.eventDateGrain || null,
      region: regionName(raw.region || raw.geo),
      country: raw.country ? String(raw.country).toUpperCase() : null,
      area: raw.area || null,
      buyers: (raw.buyers || []).slice(),
      offerings: (raw.offerings || []).slice(),
      standards: (raw.standards || []).slice(),
      competitors: (raw.competitors && raw.competitors.length) ? raw.competitors.slice() : (raw.competitor ? [raw.competitor] : []),
      lane: raw.lane || null
    };
    if (!row.id || !row.title) return null;
    if (textFails(itemText(row), tokens)) return null;
    return pick(row, ITEM_KEYS);
  }
  function mapQty(sold) {
    var qty = {};
    if (!sold) return qty;
    QUANTITY_KEYS.forEach(function (k) { if (sold[k] != null) qty[k] = sold[k]; });
    return qty;
  }
  function normalizeProject(raw, tokens) {
    if (truthyPcOnly(raw.pcOnly)) return null;
    var lab = raw.label;
    if (lab == null || lab === "") {
      if (!isDraft(raw)) return null;
    } else if (lab !== "KGS Internal") {
      return null;
    }
    if (raw.held === true || raw.hold === true) return null;
    var sold = raw.sold || raw.quantities || {};
    var row = {
      id: raw.id,
      name: raw.displayName || raw.name || "",
      region: raw.region || "",
      country: raw.country || "",
      stateDiv: raw.stateDiv || "",
      area: raw.area || "",
      vertical: raw.vertical || "",
      status: raw.status || "",
      ownerOperator: raw.ownerOperator || "",
      quantities: mapQty(sold)
    };
    if (!row.id) return null;
    if (textFails([row.name, row.ownerOperator].join(" "), tokens)) return null;
    return pick(row, PROJECT_KEYS);
  }
  function parseSnapshotText(text) {
    if (text == null) throw new Error("The snapshot is empty.");
    var s = String(text).replace(/^\uFEFF/, "").trim();
    var m = s.match(new RegExp("window\\." + NEW_ASSIGN + "\\s*=\\s*(\\{[\\s\\S]*\\})\\s*;?\\s*$"));
    if (m) return JSON.parse(m[1]);
    return JSON.parse(s);
  }
  function leakCheck(data, deniedIds, sentinels) {
    var failures = [];
    if (!data || data.schema_version !== 1) failures.push("schema_version must be 1");
    var blob = JSON.stringify(data);
    (deniedIds || []).forEach(function (id) {
      if (id && new RegExp('"id"\\s*:\\s*"' + id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + '"').test(blob)) failures.push("denied id present: " + id);
    });
    function walk(obj, path) {
      if (obj && typeof obj === "object" && !Array.isArray(obj)) {
        Object.keys(obj).forEach(function (k) {
          if (FORBIDDEN_OUTPUT_KEYS[k]) failures.push("forbidden key " + k + " at " + path);
          walk(obj[k], path + "." + k);
        });
      } else if (Array.isArray(obj)) obj.forEach(function (v, i) { walk(v, path + "[" + i + "]"); });
    }
    walk(data, "$");
    var textKeys = {title:1, details:1, src:1, name:1, ownerOperator:1, allowlist:1, source:1};
    var wording = wordingList();
    function scan(obj, path) {
      if (obj && typeof obj === "object" && !Array.isArray(obj)) {
        Object.keys(obj).forEach(function (k) {
          var v = obj[k];
          if (textKeys[k] && typeof v === "string") {
            wording.forEach(function (w) { if (w.re.test(v)) failures.push("wording: " + w.name + " at " + path + "." + k); });
            if (MONEY_RE.test(v)) failures.push("money pattern at " + path + "." + k);
          } else scan(v, path + "." + k);
        });
      } else if (Array.isArray(obj)) obj.forEach(function (v, i) { scan(v, path + "[" + i + "]"); });
    }
    scan(data, "$");
    (sentinels || []).forEach(function (s) { if (s && blob.indexOf(s) !== -1) failures.push("sentinel present: " + s); });
    return failures;
  }
  function sanitizePack(input, opts) {
    opts = opts || {};
    if (!opts.allowWithoutRules && !rulesReady()) throw noRulesError();
    input = input || {};
    if (opts.requireGeneratedAt) {   // 00.18.004: the caller needs the pack's own time, never the import time
      var g = checkGeneratedAt(input.generated_at, opts.nowMs);
      if (!g.ok) { var ge = new Error("The pack was refused: " + g.why + "."); ge.code = g.future ? "future-generated-at" : "bad-generated-at"; throw ge; }
    }
    var projectsIn = input.projects || [];
    var tokens = collectSecretTokens(projectsIn);
    var denied = [];
    var items = [];
    (input.items || []).forEach(function (raw) {
      var kind = raw && (raw.kind === "draft" || raw._kind === "draft") ? "draft" : "approved";
      var row = normalizeItem(raw, kind, tokens);
      if (row) items.push(row);
      else if (raw && raw.id) denied.push(String(raw.id));
    });
    var projects = [];
    projectsIn.forEach(function (raw) {
      var row = normalizeProject(raw, tokens);
      if (row) projects.push(row);
      else if (raw && raw.id) denied.push(String(raw.id));
    });
    var competitors = (input.competitors || []).map(function (c) { return pick(c || {}, COMPETITOR_KEYS); }).filter(function (c) { return c.id || c.name; });
    var out = {
      schema_version: 1,
      generated_at: input.generated_at || new Date().toISOString(),
      source: "kgs-strategy-hub",
      allowlist: "research-pack-v1",
      items: items,
      projects: projects,
      competitors: competitors
    };
    var leaks = leakCheck(out, denied, []);
    if (leaks.length) {
      var err = new Error("The snapshot failed the leak check.");
      err.leaks = leaks;
      err.denied = denied;
      throw err;
    }
    return { pack: out, denied: denied, counts: { items: items.length, projects: projects.length, competitors: competitors.length, denied: denied.length } };
  }

  var api = {
    ITEM_KEYS: ITEM_KEYS, PROJECT_KEYS: PROJECT_KEYS, FORBIDDEN_OUTPUT_KEYS: FORBIDDEN_OUTPUT_KEYS,
    truthyPcOnly: truthyPcOnly, regionName: regionName, deriveCiKind: deriveCiKind,
    denyReason: denyReason, normalizeItem: normalizeItem, normalizeProject: normalizeProject,
    parseSnapshotText: parseSnapshotText, leakCheck: leakCheck, sanitizePack: sanitizePack,
    collectSecretTokens: collectSecretTokens, safeUrl: safeUrl, isDraft: isDraft,
    checkGeneratedAt: checkGeneratedAt, FUTURE_SKEW_MS: FUTURE_SKEW_MS,
    setRules: setRules, clearRules: clearRules, rulesReady: rulesReady, parseRules: parseRules
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.DASH = root.DASH || {};
  root.DASH.ciAllow = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
