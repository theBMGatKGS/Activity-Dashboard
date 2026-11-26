// node tests/revenue.test.js — revenue feed helpers, scoped hasMoney exemption, and export guards.
// Fictional fixture accounts only.  Dollar amounts in this file are built at run time so the source stays money-clean.
"use strict";
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");
require(path.join(__dirname, "../js/rules.js"));
require(path.join(__dirname, "../js/revenue.js"));
require(path.join(__dirname, "../js/accounts.js"));
require(path.join(__dirname, "../js/events.js"));
require(path.join(__dirname, "../js/mreport.js"));
require(path.join(__dirname, "../js/samdrawer.js"));
const R = globalThis.DASH.rules, RV = globalThis.DASH.revenue, A = globalThis.DASH.accounts, E = globalThis.DASH.events;
const M = globalThis.DASH.mreport, SD = globalThis.DASH.samdrawer;
const D = String.fromCharCode(36);
let n = 0, fail = 0;
function t(name, fn) { n++; try { fn(); console.log("PASS", name); } catch (e) { fail++; console.log("FAIL", name, "-", e.message); } }

const TOOL = path.join(__dirname, "../tools/make_revenue_js.py");
const ACC = path.join(__dirname, "fixtures/example-revenue-potential.csv");
const PROJ = path.join(__dirname, "fixtures/example-revenue-potential-projects.csv");
const outJs = path.join(__dirname, "fixtures/_tmp-revenue-potential.js");
const conv = spawnSync(process.execPath.replace(/node$/, "python3") === process.execPath ? "python3" : "python3", [TOOL, ACC, PROJ, outJs], { encoding: "utf8" });
assert.strictEqual(conv.status, 0, "converter must accept the fixture CSVs: " + (conv.stderr || conv.stdout));
const js = fs.readFileSync(outJs, "utf8");
const m = js.match(/window\.DASH_REVENUE_POTENTIAL = ([\s\S]*);\n$/);
assert.ok(m, "generated JS shape");
const raw = JSON.parse(m[1]);
try { fs.unlinkSync(outJs); } catch (e) { /* ignore */ }

t("RV1 load fixture feed: tiers, no-plan list, slug lookup", () => {
  RV.reset();
  const f = RV.load(raw);
  assert.strictEqual(f.accounts.length, 3);
  assert.strictEqual(RV.tierForPlanSlug("northwind-dc"), "Tier 1");
  assert.strictEqual(RV.tierForPlanSlug("contoso-fab"), "Tier 2");
  assert.strictEqual(RV.tierForPlanSlug("adventure-works"), null);
  assert.strictEqual(RV.tierForPlanSlug(""), null);
  const none = RV.noPlanAccounts();
  assert.strictEqual(none.length, 1);
  assert.strictEqual(none[0].account, "Adventure Works");
  assert.strictEqual(none[0].plan_label, "No plan yet");
  assert.strictEqual(none[0].revenue_tier, "Tier 3");
});

t("RV2 formatFigure always carries Estimate (public data).", () => {
  const s = RV.formatFigure(1500000);
  assert.strictEqual(s, D + "1,500,000 " + RV.ESTIMATE_LABEL);
  assert.ok(s.endsWith("Estimate (public data)."));
  assert.ok(s.startsWith(D));
  const r = RV.formatRange(96000, 960000);
  assert.ok(r.includes(RV.ESTIMATE_LABEL));
  assert.ok(r.includes(" to "));
  assert.strictEqual((r.match(/Estimate \(public data\)\./g) || []).length, 2);
  assert.throws(() => RV.formatFigure(-1), /non-negative/);
  assert.throws(() => RV.formatFigure(1.5), /non-negative/);
});

t("RV3 numeric *_usd fields skip hasMoney; a dollar figure in a text field is refused", () => {
  RV.reset();
  RV.load(raw); // integers only: hasMoney is not run on *_usd, and the load succeeds
  const badBasis = JSON.parse(JSON.stringify(raw));
  badBasis.projects[0].basis = "budget " + D + "40k";
  RV.reset();
  assert.throws(() => RV.load(badBasis), /basis: dollar figures are not allowed in text fields/);
  const badAccount = JSON.parse(JSON.stringify(raw));
  badAccount.accounts[0].account = "Northwind " + D + "5M";
  RV.reset();
  assert.throws(() => RV.load(badAccount), /account: dollar figures are not allowed in text fields/);
  const badStatus = JSON.parse(JSON.stringify(raw));
  badStatus.projects[0].status_timing = "quoted " + D + "12";
  RV.reset();
  assert.throws(() => RV.load(badStatus), /status_timing: dollar figures are not allowed in text fields/);
  const usdAsText = JSON.parse(JSON.stringify(raw));
  usdAsText.accounts[0].capturable_low_usd = D + "1500000";
  RV.reset();
  assert.throws(() => RV.load(usdAsText), /capturable_low_usd/);
});

t("RV4 exemption does not leak: a dollar figure in an account plan still fails PRICE", () => {
  const fx = fs.readFileSync(path.join(__dirname, "fixtures/example-account.md"), "utf8");
  RV.reset(); RV.load(raw);
  const ok = A.parseAccountMd("example-account.md", fx);
  assert.deepStrictEqual(ok.problems, []);
  const bad = fx.replace("Standardize detection", "Standardize detection, budget " + D + "40k");
  const r = A.parseAccountMd("example-account.md", bad);
  assert.ok(r.problems.some(p => p.rule === "PRICE"), JSON.stringify(r.problems));
});

t("RV5 other importers still reject money after the revenue module is loaded", () => {
  RV.reset(); RV.load(raw);
  const evFx = fs.readFileSync(path.join(__dirname, "fixtures/example-events.md"), "utf8");
  const evOk = E.parseEventsMd("example-events.md", evFx);
  assert.ok(!evOk.problems.some(p => p.rule === "PRICE"), JSON.stringify(evOk.problems));
  const ev = E.parseEventsMd("example-events.md", evFx + "\n- costs " + D + "25 extra\n");
  assert.ok(ev.problems.some(p => p.rule === "PRICE"), JSON.stringify(ev.problems));
  const named = R.namedProblem("Hall 2 at " + D + "10k", "task");
  assert.ok(named && /dollar figures/.test(named), named);
  const tm = M.parse("2026-11.md", "## Client or Industry Activity\n- A: won " + D + "40k.  Ok.\n- B: moved.  Ok.\n");
  assert.strictEqual(tm.dropped.money, 1);
  assert.strictEqual(tm.sections[0].items.length, 1);
  const sd = SD.parse("2026-10.md", "### X Example\n- costs " + D + "1,000 placeholder\n- ok\n");
  assert.strictEqual(sd.dropped.money, 1);
  assert.strictEqual(sd.accounts[0].bullets.length, 1);
});

function exportHasRevenue(text) {
  return /capturable_low_usd|capturable_high_usd|capturable_mid_usd|addressable_low_usd|addressable_high_usd|fab_capex_usd|capex_usd|revenue_tier|share_low|share_high|DASH_REVENUE_POTENTIAL/.test(text)
    || text.includes(RV.ESTIMATE_LABEL) || (R.hasMoney(text));
}

t("RV6 Copy for manager, SAM bullets, Word, and Planner CSV stay clean when the feed is loaded", () => {
  RV.reset(); RV.load(raw);
  const repMd = fs.readFileSync(path.join(__dirname, "../examples/example-sam-activity-2026-10.md"), "utf8");
  const rep = M.parse("2026-10.md", repMd);
  const ticks = M.defaultTicks(rep);
  const plain = M.plain(rep, ticks);
  const md = M.md(rep, ticks);
  const docx = Buffer.from(M.docx(rep, ticks)).toString("latin1");
  assert.ok(!exportHasRevenue(plain), "plain copy");
  assert.ok(!exportHasRevenue(md), "manager md");
  assert.ok(!exportHasRevenue(docx), "word");
  const sam = SD.parse("2026-10.md", fs.readFileSync(path.join(__dirname, "fixtures/example-sam-accounts-2026-10.md"), "utf8"));
  const samAll = SD.plainAll(sam);
  const samOne = SD.plainAccount(sam.accounts[0]);
  assert.ok(!exportHasRevenue(samAll), "SAM all");
  assert.ok(!exportHasRevenue(samOne), "SAM one");
  const PJS = (() => { const w = {}; new Function("window", fs.readFileSync(path.join(__dirname, "../examples/example-projects.js"), "utf8"))(w); return w.DASH_EXAMPLE_PROJECTS; })();
  const store = R.readStore(PJS);
  const csv = R.plannerCSV(store, null, "2026-10-19");
  assert.ok(!exportHasRevenue(csv), "planner csv");
  assert.ok(!/revenue_tier|capturable_|addressable_|capex_usd/.test(R.PLANNER_COLS.join(",")));
});

t("RV7 guardExport refuses revenue keys and dollar figures", () => {
  RV.reset(); RV.load(raw);
  assert.throws(() => RV.guardExport("copy-for-manager", "hello revenue_tier there"), /revenue fields/);
  assert.throws(() => RV.guardExport("planner-csv", "mid " + D + "25M"), /dollar figures/);
  assert.throws(() => RV.guardExport("word", "x " + RV.ESTIMATE_LABEL + " y"), /revenue estimates/);
  assert.strictEqual(RV.guardExport("copy-for-manager", "Northwind Example: design review closed out."), "Northwind Example: design review closed out.");
});

t("RV8 loadWindow reads DASH_REVENUE_POTENTIAL and reset clears it", () => {
  RV.reset();
  globalThis.DASH_REVENUE_POTENTIAL = raw;
  const f = RV.loadWindow();
  assert.strictEqual(f.accounts.length, 3);
  assert.strictEqual(RV.current().accounts.length, 3);
  RV.reset();
  assert.strictEqual(RV.current(), null);
  delete globalThis.DASH_REVENUE_POTENTIAL;
  assert.strictEqual(RV.loadWindow(), null);
});

t("RV9 formatCompact uses millions or thousands, never a bare T1 label", () => {
  const r = RV.formatCompactRange(1500000, 7200000);
  assert.strictEqual(r, D + "1.5M" + "\u2013" + D + "7.2M");
  assert.strictEqual(RV.formatCompact(96000), D + "96k");
  assert.strictEqual(RV.formatCompact(1000000), D + "1M");
  assert.strictEqual(RV.formatCompact(58120000), D + "58.1M");
  assert.throws(() => RV.formatCompact(-1), /non-negative/);
  assert.strictEqual(RV.asOfLabel("2026-11-26"), "As of 26 Nov 2026");
  assert.strictEqual(RV.asOfLabel("2026-11-01"), "As of 1 Nov 2026");
});

t("RV10 stripHtml carries the strip title, as-of date, Estimate (public data). label, and No plan yet list", () => {
  RV.reset(); RV.load(raw);
  const html = RV.stripHtml();
  assert.ok(html.includes("Revenue potential"), html);
  assert.ok(html.includes("As of 1 Nov 2026"), html);
  assert.ok(html.includes(RV.ESTIMATE_LABEL), html);
  assert.ok((html.match(/Estimate \(public data\)\./g) || []).length >= 4, "label on each band and each row");
  assert.ok(html.includes("No plan yet: Adventure Works."), html);
  assert.ok(html.includes("Tier 1") && html.includes("Tier 2") && html.includes("Tier 3"), "spelled-out tiers");
  assert.ok(html.includes(D + "1.5M") && html.includes(D + "7.2M"), "Tier 1 capturable range");
  assert.ok(html.includes("Northwind DC") && html.includes("Contoso Fab") && html.includes("Adventure Works"));
  assert.ok(!/>T1</.test(html) && !/>T2</.test(html) && !/>T3</.test(html), "no bare T1/T2/T3 labels");
  const withNotes = RV.stripHtml({ notesUrl: "https://example.com/notes" });
  assert.ok(withNotes.includes("How these estimates were built") && withNotes.includes("https://example.com/notes"));
  const badNotes = RV.stripHtml({ notesUrl: "http://example.com/notes" });
  assert.ok(!badNotes.includes("How these estimates were built"), "http notes links are refused");
});

t("RV11 Accounts and list chips spell out Tier 1 and carry no dollar amounts", () => {
  RV.reset(); RV.load(raw);
  const c1 = RV.tierChipHtml("Tier 1"), c2 = RV.tierChipHtml("Tier 2"), c3 = RV.tierChipHtml("Tier 3");
  assert.ok(c1.includes("rvchip") && c1.includes("Tier 1") && !c1.includes(D), c1);
  assert.ok(c2.includes("Tier 2") && c3.includes("Tier 3"));
  assert.strictEqual(RV.tierChipHtml(null), "");
  assert.strictEqual(RV.tierChipHtml("T1"), "");
  assert.strictEqual(RV.tierForAccount("Northwind DC"), "Tier 1");
  assert.strictEqual(RV.tierForAccount("contoso fab"), "Tier 2");
  assert.strictEqual(RV.tierForAccount("Adventure Works"), "Tier 3");
  assert.strictEqual(RV.tierForAccount("Nobody Example"), null);
  const strip = RV.stripHtml();
  // Going Cold and overdue surfaces reuse the same chip helper: tier only.
  ["Northwind DC", "Contoso Fab", "Adventure Works"].forEach(name => {
    const chip = RV.tierChipHtml(RV.tierForAccount(name));
    assert.ok(chip.includes("Tier "), name);
    assert.ok(!chip.includes(D) && !R.hasMoney(chip), "chip must not contain a dollar figure: " + chip);
  });
  assert.ok(strip.includes(D), "the Totals strip may show compact estimates");
});

t("RV12 empty state: no feed means no strip and no chips", () => {
  RV.reset();
  assert.strictEqual(RV.current(), null);
  assert.strictEqual(RV.stripHtml(), "");
  assert.strictEqual(RV.tierChipHtml(RV.tierForAccount("Northwind DC")), "");
  assert.strictEqual(RV.tierForPlanSlug("northwind-dc"), null);
  assert.deepStrictEqual(RV.tierTotals(), []);
  assert.deepStrictEqual(RV.plannedAccounts(), []);
});

t("RV13 exports stay revenue-free after the render helpers run", () => {
  RV.reset(); RV.load(raw);
  RV.stripHtml({ notesUrl: "https://example.com/notes" });
  const repMd = fs.readFileSync(path.join(__dirname, "../examples/example-sam-activity-2026-10.md"), "utf8");
  const rep = M.parse("2026-10.md", repMd);
  const ticks = M.defaultTicks(rep);
  assert.ok(!exportHasRevenue(M.plain(rep, ticks)), "plain copy");
  assert.ok(!exportHasRevenue(M.md(rep, ticks)), "manager md");
  assert.ok(!exportHasRevenue(Buffer.from(M.docx(rep, ticks)).toString("latin1")), "word");
  const sam = SD.parse("2026-10.md", fs.readFileSync(path.join(__dirname, "fixtures/example-sam-accounts-2026-10.md"), "utf8"));
  assert.ok(!exportHasRevenue(SD.plainAll(sam)), "SAM all");
  const PJS = (() => { const w = {}; new Function("window", fs.readFileSync(path.join(__dirname, "../examples/example-projects.js"), "utf8"))(w); return w.DASH_EXAMPLE_PROJECTS; })();
  const csv = R.plannerCSV(R.readStore(PJS), null, "2026-10-19");
  assert.ok(!exportHasRevenue(csv), "planner csv");
});

t("RV14 a basis containing 7 billion USD is refused by load(), matching the converter guard", () => {
  RV.reset();
  const bad = JSON.parse(JSON.stringify(raw));
  bad.projects[0].basis = "7 billion USD";
  assert.throws(() => RV.load(bad), /basis: dollar figures are not allowed in text fields/);
  assert.ok(R.hasMoney("7 billion USD"), "hasMoney flags the same phrase");
  assert.ok(!R.hasMoney("fab_capex_usd") && !R.hasMoney("1500000"), "the header name and a numeric *_usd value are not money on their own");
});

console.log(`${n - fail}/${n} revenue tests passed`);
if (fail) process.exit(1);
