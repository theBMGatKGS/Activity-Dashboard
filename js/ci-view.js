/* Competitive & Industry Info tab (00.18.002).  Layout A, with a switch to C.  00.18.003: import wording. */
(function (root) {
  "use strict";
  var GLYPH = {FACT: "●", INFERENCE: "◐", RUMOR: "○"};
  var FILTER_KEYS = ["type","buyer","offer","std","rival","vert","src","tag","status","region","country"];
  var LAYOUT_KEY = "dash.ciLayout";
  function esc(s) {
    return String(s == null ? "" : s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");
  }
  function safeHref(u) {
    if (root.DASH && DASH.ciAllow && DASH.ciAllow.safeUrl) return DASH.ciAllow.safeUrl(u);
    if (u == null) return "";
    var s = String(u).trim();
    return /^https?:\/\//i.test(s) ? s : "";
  }
  function csv(v) { return (v || "").split(",").map(function (s) { try { return decodeURIComponent(s).trim(); } catch (e) { return s.trim(); } }).filter(Boolean); }
  function encList(arr) { return (arr || []).map(function (s) { return encodeURIComponent(s); }).join(","); }
  function fold(s) { return String(s || "").toLowerCase(); }
  function whenOf(item, basis) { return (basis === "reported" ? (item.reportDate || item.eventDate) : (item.eventDate || item.reportDate)) || ""; }
  function kindOf(item) { return item.ciKind || item.type || ""; }
  function buyersOf(item) { return item.buyers || []; }
  function offeringsOf(item) { return item.offerings || []; }
  function parseState(q) {
    q = q || {};
    var layout = q.l || (typeof localStorage !== "undefined" && localStorage.getItem(LAYOUT_KEY)) || "a";
    if (layout !== "c") layout = "a";
    return {
      l: layout, q: q.q || "",
      type: csv(q.type), buyer: csv(q.buyer), offer: csv(q.offer), std: csv(q.std),
      rival: csv(q.rival), vert: csv(q.vert), src: csv(q.src), tag: csv(q.tag),
      status: csv(q.status), region: csv(q.region), country: csv(q.country),
      from: q.from || "", to: q.to || "", drafts: q.drafts === "0" ? false : true
    };
  }
  function queryFor(st) {
    var parts = ["view=ci"];
    if (st.l === "c") parts.push("l=c");
    FILTER_KEYS.forEach(function (k) { if (st[k] && st[k].length) parts.push(k + "=" + encList(st[k])); });
    if (st.from) parts.push("from=" + encodeURIComponent(st.from));
    if (st.to) parts.push("to=" + encodeURIComponent(st.to));
    if (st.drafts === false) parts.push("drafts=0");
    if (st.q) parts.push("q=" + encodeURIComponent(st.q));
    return "?" + parts.join("&");
  }
  function inList(sel, value) { if (!sel || !sel.length) return true; return sel.indexOf(value) !== -1; }
  function inListAny(sel, values) {
    if (!sel || !sel.length) return true;
    values = values || [];
    for (var i = 0; i < values.length; i++) if (sel.indexOf(values[i]) !== -1) return true;
    return false;
  }
  function matches(item, st) {
    if (item.kind === "draft" && st.drafts === false) return false;
    if (!inList(st.type, kindOf(item))) return false;
    if (!inListAny(st.buyer, buyersOf(item))) return false;
    if (!inListAny(st.offer, offeringsOf(item))) return false;
    if (!inListAny(st.std, item.standards)) return false;
    if (!inListAny(st.rival, item.competitors)) return false;
    if (!inList(st.vert, item.vertical)) return false;
    if (!inList(st.src, item.src)) return false;
    if (!inList(st.tag, item.tag)) return false;
    if (!inList(st.status, item.status)) return false;
    if (!inList(st.region, item.region)) return false;
    if (!inList(st.country, item.country)) return false;
    var d = whenOf(item);
    if (st.from && d && d < st.from) return false;
    if (st.to && d && d > st.to) return false;
    if ((st.from || st.to) && !d) return false;
    if (st.q) {
      var blob = fold([item.title, item.details, item.src, buyersOf(item).join(" "), (item.competitors||[]).join(" ")].join(" "));
      if (blob.indexOf(fold(st.q)) === -1) return false;
    }
    return true;
  }
  function facetCounts(items, st, field, getVals) {
    var map = {};
    items.forEach(function (i) {
      if (!matches(Object.assign({}, i, field === "skip" ? {} : i), Object.assign({}, st, (function () { var o = {}; o[field] = []; return o; })()))) return;
      (getVals(i) || []).forEach(function (v) { if (v) map[v] = (map[v] || 0) + 1; });
    });
    return Object.keys(map).sort(function (a, b) { return map[b] - map[a] || a.localeCompare(b); }).map(function (k) { return {v:k, n:map[k]}; });
  }
  function etag(t) {
    if (!t) return "";
    return '<span class="ci-etag et-' + String(t).toLowerCase() + '" title="Evidence tag (not a grade)">' + (GLYPH[t] || "") + " " + esc(t) + "</span>";
  }
  function stat(i) {
    return i.kind === "draft" ? '<span class="ci-dpill">Draft · ' + esc(i.status) + "</span>" : '<span class="ci-apill">Approved</span>';
  }
  function ents(i) {
    var out = [];
    [["buyers","◎"],["offerings","▣"],["standards","§"],["competitors","◈"]].forEach(function (p) {
      (i[p[0]] || []).forEach(function (v) { out.push('<span class="ci-ent">' + p[1] + " " + esc(v) + "</span>"); });
    });
    return out.join("");
  }
  function card(i, flags) {
    var href = safeHref(i.url);
    var open = href ? ' <a href="' + esc(href) + '" target="_blank" rel="noopener noreferrer">Open</a>' : "";
    var review = flags && flags.review ? flags.review[i.id] : null;
    var stamp = review ? '<span class="ci-apill">Hub record: ' + esc(review.action) + (review.at ? " · " + esc(String(review.at).slice(0, 10)) : "") + "</span>" : "";
    var btns = '<div class="ci-rbar noprint"><button type="button" class="btn" data-ci-decide="approve" data-ci-id="' + esc(i.id) + '">Approve</button> <button type="button" class="btn" data-ci-decide="needs-info" data-ci-id="' + esc(i.id) + '">Needs info</button> <button type="button" class="btn" data-ci-decide="decline" data-ci-id="' + esc(i.id) + '">Decline</button></div>';
    var where = [i.region, i.country, i.area].filter(Boolean);
    return '<article class="ci-card' + (i.kind === "draft" ? " draft" : "") + '" data-ci-id="' + esc(i.id) + '"><div class="row1">' + stat(i) + etag(i.tag) + "<span>" + esc(kindOf(i)) + "</span>" +
      (whenOf(i) ? "<span>· " + esc(whenOf(i)) + "</span>" : "") +
      (where.length ? "<span>· " + esc(where.join(" · ")) + "</span>" : "") +
      " " + stamp + "</div><h3>" + esc(i.title) + "</h3><div class=\"det\">" + esc(i.details) + "  <span class=\"faint\">Source: " + esc(i.src) + "</span>" + open + "</div><div class=\"ents\">" + ents(i) + "</div>" + btns + "</article>";
  }
  function fgroup(title, field, rows, st) {
    var sel = st[field] || [];
    var h = '<div class="ci-grp"><h4>' + esc(title) + "</h4>";
    rows.slice(0, 8).forEach(function (r) {
      h += '<label><input type="checkbox" data-ci-facet="' + field + '" value="' + esc(r.v) + '"' + (sel.indexOf(r.v) !== -1 ? " checked" : "") + "> " + esc(r.v) + ' <span class="n">' + r.n + "</span></label>";
    });
    return h + "</div>";
  }
  function timeline(items) {
    var start = new Date("2026-09-01T00:00:00"), span = 242;
    var lanes = [["Bid","Bid or project"],["Standard","Standard or code"],["Competitor","Competitor move"],["Events","Event or session"],["Other", null]];
    var known = ["Bid or project","Standard or code","Competitor move","Event or session"];
    var html = "";
    lanes.forEach(function (ln) {
      var dots = "";
      items.forEach(function (i) {
        var t = kindOf(i);
        if (ln[1] && t !== ln[1]) return;
        if (!ln[1] && known.indexOf(t) !== -1) return;
        var d = whenOf(i); if (!d) return;
        var left = ((new Date(d + "T00:00:00") - start) / 86400000) / span * 100;
        dots += '<span class="ci-dot' + (i.kind === "draft" ? " draft" : "") + '" style="left:' + left.toFixed(1) + '%" title="' + esc(i.title) + '">' + (GLYPH[i.tag] || "") + "</span>";
      });
      html += '<div class="ci-lane"><div>' + esc(ln[0]) + '</div><div class="ci-track">' + dots + "</div></div>";
    });
    return '<div class="ci-tline"><b>Timeline by event date</b>' + html + "</div>";
  }
  function render(el, pack, query, flags) {
    flags = flags || {};
    if (flags.locked) {
      el.innerHTML = '<div class="ci-page"><div class="ci-head"><div><h1>Competitive &amp; Industry Info</h1><div class="ci-sub">Unlock the Data folder to view this tab (File → Encryption…).  Nothing is shown while the folder is locked.</div></div></div></div>';
      return parseState(query);
    }
    var st = parseState(query);
    var all = ((pack && pack.items) || []).slice();
    var shown = all.filter(function (i) { return matches(i, st); }).sort(function (a, b) { return (whenOf(b) || "").localeCompare(whenOf(a) || ""); });
    var typ = facetCounts(all, st, "type", function (i) { return [kindOf(i)]; });
    var buyer = facetCounts(all, st, "buyer", function (i) { return buyersOf(i); });
    var offer = facetCounts(all, st, "offer", function (i) { return offeringsOf(i); });
    var std = facetCounts(all, st, "std", function (i) { return i.standards; });
    var rival = facetCounts(all, st, "rival", function (i) { return i.competitors; });
    var vert = facetCounts(all, st, "vert", function (i) { return [i.vertical]; });
    var src = facetCounts(all, st, "src", function (i) { return [i.src]; });
    var tag = facetCounts(all, st, "tag", function (i) { return [i.tag]; });
    var status = facetCounts(all, st, "status", function (i) { return [i.status]; });
    var region = facetCounts(all, st, "region", function (i) { return [i.region]; });
    var country = facetCounts(all, st, "country", function (i) { return i.country ? [i.country] : []; });
    var drafts = all.filter(function (i) { return i.kind === "draft"; }).length;
    var nd = shown.filter(function (i) { return i.kind === "draft"; }).length;
    var switcher = '<div class="ci-switch"><button type="button" data-ci-layout="a" class="' + (st.l !== "c" ? "on" : "") + '">A Cards</button><button type="button" data-ci-layout="c" class="' + (st.l === "c" ? "on" : "") + '">C Timeline</button></div>';
    var banner = flags.example ? '<div class="ci-banner">Example data only.  Use Import Hub pack snapshot… (not File → Open snapshot…) to load the ci-pack-….js file the Strategy Hub writes to %LOCALAPPDATA%\\KGS-Strategy-Hub\\outbox on this PC.  Restricted, Confidential, and PC-only items never appear here.</div>' : "";
    if (flags.denied) banner += '<div class="ci-banner">' + flags.denied + " item(s) were omitted by the allowlist.</div>";
    var head = '<div class="ci-page"><div class="ci-head"><div><h1>Competitive &amp; Industry Info</h1><div class="ci-sub">Approved items and clearly marked drafts.  Evidence tags describe the source, not a grade.  This tab never holds Restricted, Confidential, or PC-only items.</div></div><div>' + switcher + '</div></div>' + banner;
    var tools = '<div class="ci-rbar"><button type="button" class="btn" data-act="importHubPack">Import Hub pack snapshot…</button> <button type="button" class="btn" data-act="openCiSitrep">SITREP…</button> <button type="button" class="btn" data-act="exportCiDecisions">Export review decisions…</button></div>';
    if (!all.length) {
      el.innerHTML = head + tools + '<div class="ci-empty">No items are loaded yet.  Choose Import Hub pack snapshot… and pick the ci-pack-….js file written by the Strategy Hub (BMG Mode → Send to Activity Dashboard) in %LOCALAPPDATA%\\KGS-Strategy-Hub\\outbox.  Not File → Open snapshot….</div>';
      return st;
    }
    var rbar = '<div class="ci-rbar" id="ciResults"><span class="cnt">' + shown.length + " items</span><span class=\"faint\">" + (shown.length - nd) + " approved · " + nd + " drafts · of " + all.length + " total</span>" + tools + "</div>";
    var body;
    if (st.l === "c") {
      var chips = '<div class="ci-fbar"><div class="ci-search"><input id="ciSearch" placeholder="Keyword search" value="' + esc(st.q) + '"></div>' +
        '<button type="button" class="ci-chip' + (st.drafts ? " on" : "") + '" data-ci-drafts>Drafts: ' + (st.drafts ? "shown" : "hidden") + "</button>" +
        '<button type="button" class="ci-chip" data-ci-clear>Clear all</button></div>';
      body = chips + timeline(shown) + rbar + '<div class="ci-list">' + (shown.map(function (i) { return card(i, flags); }).join("") || '<p class="faint">No items match these filters.</p>') + "</div>";
    } else {
      var side = '<aside class="ci-side"><div class="ci-search"><input id="ciSearch" placeholder="Keyword search" value="' + esc(st.q) + '"></div>' +
        '<div class="ci-grp"><h4>Show</h4><label><input type="checkbox" data-ci-drafts' + (st.drafts ? " checked" : "") + "> Drafts <span class=\"n\">" + drafts + "</span></label></div>" +
        fgroup("Type","type",typ,st) + fgroup("Account","buyer",buyer,st) + fgroup("Offering","offer",offer,st) +
        fgroup("Standard","std",std,st) + fgroup("Competitor","rival",rival,st) + fgroup("Vertical","vert",vert,st) +
        fgroup("Region","region",region,st) + fgroup("Country","country",country,st) +
        fgroup("Source","src",src,st) + fgroup("Evidence tag","tag",tag,st) + fgroup("Status","status",status,st) + "</aside>";
      body = '<div class="ci-layout">' + side + "<div>" + rbar + '<div class="ci-list">' + (shown.map(function (i) { return card(i, flags); }).join("") || '<p class="faint">No items match these filters.</p>') + "</div></div></div>";
    }
    el.innerHTML = head + body;
    return st;
  }
  function applyClick(e, st, go) {
    var t = e.target.closest && (e.target.closest("[data-ci-layout]") || e.target.closest("[data-ci-clear]") || e.target.closest("[data-ci-drafts]") || e.target.closest("[data-ci-facet]"));
    if (!t) return false;
    if (t.dataset.ciLayout) { st.l = t.dataset.ciLayout; try { localStorage.setItem(LAYOUT_KEY, st.l); } catch (err) {} go(st); return true; }
    if (t.hasAttribute("data-ci-clear")) { FILTER_KEYS.forEach(function (k) { st[k] = []; }); st.q = ""; st.from = ""; st.to = ""; go(st); return true; }
    if (t.hasAttribute("data-ci-drafts") && t.type !== "checkbox") { st.drafts = !st.drafts; go(st); return true; }
    return false;
  }
  function applyChange(e, st, go) {
    var el = e.target;
    if (!el) return false;
    if (el.getAttribute("data-ci-facet")) {
      var field = el.getAttribute("data-ci-facet"), cur = (st[field] || []).slice(), i = cur.indexOf(el.value);
      if (el.checked && i === -1) cur.push(el.value);
      if (!el.checked && i !== -1) cur.splice(i, 1);
      st[field] = cur; go(st); return true;
    }
    if (el.hasAttribute("data-ci-drafts") && el.type === "checkbox") { st.drafts = !!el.checked; go(st); return true; }
    return false;
  }
  function applySearch(e, st, go) {
    if (e.key !== "Enter" || !e.target || e.target.id !== "ciSearch") return false;
    st.q = e.target.value; go(st); return true;
  }

  var api = { parseState: parseState, queryFor: queryFor, matches: matches, render: render, applyClick: applyClick, applyChange: applyChange, applySearch: applySearch, whenOf: whenOf };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.DASH = root.DASH || {};
  root.DASH.ci = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
