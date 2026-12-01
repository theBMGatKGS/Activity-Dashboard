#!/usr/bin/env node
"use strict";
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const A = require("../js/ci-allowlist.js");

const ex = fs.readFileSync(path.join(__dirname, "../examples/example-ci-pack.js"), "utf8");
const parsed = A.parseSnapshotText(ex);
assert.strictEqual(parsed.schema_version, 1);
assert.ok(parsed.items.length >= 4);
const clean = A.sanitizePack(parsed, {allowWithoutRules: true});
assert.strictEqual(clean.denied.length, 0);
assert.strictEqual(clean.pack.items.length, parsed.items.length);
const cleanBlob = JSON.stringify(clean.pack);
assert.ok(!/"label"/.test(cleanBlob), "example output must not contain label");
assert.ok(!/"pcOnly"/.test(cleanBlob), "example output must not contain pcOnly");
assert.ok(clean.pack.items.every(i => !("label" in i) && !("pcOnly" in i)));

const dirty = {
  schema_version: 1,
  items: [
    {id:"ok-1", kind:"approved", status:"Approved", title:"Example approved note about a fictional hall", details:"Example data only.", tag:"FACT", src:"Fixture", label:"KGS Internal"},
    {id:"deny-restricted", kind:"approved", status:"Approved", title:"Held restricted note", details:"x", tag:"FACT", src:"Fixture", label:"KGS Restricted"},
    {id:"deny-conf", kind:"approved", status:"Approved", title:"Held confidential note", details:"x", tag:"FACT", src:"Fixture", label:"KGS Confidential"},
    {id:"deny-pconly", kind:"approved", status:"Approved", title:"Held pc only note", details:"x", tag:"FACT", src:"Fixture", label:"KGS Internal", pcOnly:true},
    {id:"deny-pconly-str", kind:"approved", status:"Approved", title:"Held pc only string note", details:"x", tag:"FACT", src:"Fixture", label:"KGS Internal", pcOnly:"true"},
    {id:"deny-money", kind:"approved", status:"Approved", title:"A note about KGS pricing for the example hall", details:"x", tag:"FACT", src:"Fixture", label:"KGS Internal"},
    {id:"deny-wording", kind:"approved", status:"Approved", title:"This product meets code in the example hall", details:"x", tag:"FACT", src:"Fixture", label:"KGS Internal"},
    {id:"deny-facp", kind:"approved", status:"Approved", title:"A FACP mention", details:"x", tag:"FACT", src:"Fixture", label:"KGS Internal"},
    {id:"deny-unlabeled", kind:"approved", status:"Approved", title:"Approved with no label", details:"x", tag:"FACT", src:"Fixture"},
    {id:"ok-draft-unlabeled", kind:"draft", status:"Needs review", title:"Queue draft with no label", details:"Example draft only.", tag:"FACT", src:"Fixture"}
  ],
  projects: [{id:"proj-secret", displayName:"Secret site", codeName:"ZEBRA-NINE", label:"KGS Internal"}],
  competitors: []
};
const got = A.sanitizePack(dirty, {allowWithoutRules: true});
assert.deepStrictEqual(got.pack.items.map(i => i.id).sort(), ["ok-1","ok-draft-unlabeled"]);
for (const id of ["deny-restricted","deny-conf","deny-pconly","deny-pconly-str","deny-money","deny-wording","deny-facp","deny-unlabeled"]) {
  assert.ok(got.denied.includes(id), "expected deny " + id + " got " + got.denied);
  assert.ok(!got.pack.items.some(i => i.id === id));
}
assert.ok(got.pack.items.some(i => i.id === "ok-draft-unlabeled"), "unlabeled queue draft should pass");
const blob = JSON.stringify(got.pack);
assert.ok(!/"label"/.test(blob), "label leaked");
assert.ok(!/"pcOnly"/.test(blob), "pcOnly leaked");
assert.ok(!/ZEBRA-NINE/.test(blob), "codename leaked");
assert.ok(!/deny-restricted/.test(blob));

assert.strictEqual(A.safeUrl("https://example.com/a"), "https://example.com/a");
assert.strictEqual(A.safeUrl("http://example.com/a"), "http://example.com/a");
assert.strictEqual(A.safeUrl("javascript:alert(1)"), "");
assert.strictEqual(A.safeUrl("data:text/html,x"), "");
assert.strictEqual(A.safeUrl("vbscript:msg"), "");

let threw = false;
try {
  const bad = {schema_version:1, items:[{id:"ok-1", kind:"approved", status:"Approved", title:"ok", details:"x", tag:"FACT", src:"Fixture", label:"KGS Internal"}], projects:[]};
  const r = A.sanitizePack(bad, {allowWithoutRules: true});
  r.pack.items.push({id:"deny-restricted", label:"KGS Restricted", title:"leak"});
  const leaks = A.leakCheck(r.pack, ["deny-restricted"], ["KGS Restricted"]);
  assert.ok(leaks.length, "leak check should fail when a denied id is planted");
} catch (e) {
  threw = true;
}
void threw;

A.clearRules();
let missing = false;
try { A.sanitizePack({schema_version:1, items:[], projects:[]}); }
catch (e) { missing = e && e.code === "no-ci-rules"; }
assert.ok(missing, "sanitizePack must refuse when rules are not loaded");

A.setRules({
  schema_version: 1,
  regions: {idToName: {"ex-region": "Example Region"}, aliases: {"example region alias": "ex-region"}},
  wording: [{re: "\\bSENTINELWORDING\\b", flags: "i", name: "sentinel wording"}]
});
assert.ok(A.rulesReady(), "dummy rules should load");
assert.strictEqual(A.regionName("ex-region"), "Example Region");
assert.strictEqual(A.regionName("example region alias"), "Example Region");

const withRules = A.sanitizePack({
  schema_version: 1,
  items: [
    {id:"ok-r", kind:"approved", status:"Approved", title:"Example approved note", details:"Example data only.", tag:"FACT", src:"Fixture", label:"KGS Internal", region:"ex-region"},
    {id:"deny-sent", kind:"approved", status:"Approved", title:"A SENTINELWORDING mention", details:"x", tag:"FACT", src:"Fixture", label:"KGS Internal"}
  ],
  projects: [
    {id:"proj-ok", displayName:"Labeled campus", label:"KGS Internal"},
    {id:"proj-unlabeled", displayName:"Campus with no label"},
    {id:"proj-draft", displayName:"Draft campus", kind:"draft"}
  ],
  competitors: []
});
assert.ok(withRules.pack.items.some(i => i.id === "ok-r"));
assert.ok(withRules.denied.includes("deny-sent"), "runtime wording rule should deny");
assert.ok(withRules.pack.projects.some(p => p.id === "proj-ok"), "labeled project should pass");
assert.ok(withRules.denied.includes("proj-unlabeled"), "unlabeled project must fail closed");
assert.ok(!withRules.pack.projects.some(p => p.id === "proj-unlabeled"));
assert.ok(withRules.pack.projects.some(p => p.id === "proj-draft"), "unlabeled queue-draft project should pass");
A.clearRules();

console.log("ci-allowlist.test.js: ok");

