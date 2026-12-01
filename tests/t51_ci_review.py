#!/usr/bin/env python3
"""t51: review decisions store and Hub intake export; no held items in the intake."""
import subprocess
from pathlib import Path
ROOT = Path(__file__).resolve().parents[1]

def main():
    errors = []
    script = r"""
const fs = require("fs");
const A = require("./js/ci-allowlist.js");
const R = require("./js/ci-review.js");
const pack = A.sanitizePack(A.parseSnapshotText(fs.readFileSync("examples/example-ci-pack.js","utf8")), {allowWithoutRules: true}).pack;
let store = R.emptyStore();
store = R.applyDecision(store, "ex-ci-003", "approve", "Looks solid once confirmed.", "2026-12-01T12:00:00-06:00");
store = R.applyDecision(store, "ex-ci-002", "needs-info", "Which listing body?", "2026-12-01T12:05:00-06:00");
const dec = JSON.parse(R.exportDecisions(store, "2026-12-01"));
if (dec.decisions.length !== 2) throw new Error("decision count");
if (dec.decisions[0].id !== "ex-ci-002") throw new Error("sorted ids");
const intake = JSON.parse(R.exportIntake(pack, store, "2026-12-01"));
if (!intake.items.some(i => i.id === "ex-ci-003" && i.status === "Approved")) throw new Error("approved draft in intake");
if (!intake.items.some(i => i.id === "ex-ci-002" && i.status === "Needs info")) throw new Error("needs-info in intake");
if (!/system of record/i.test(intake.note)) throw new Error("Hub is the record");
const held = A.sanitizePack({schema_version:1, items: pack.items.concat([{id:"deny-restricted", title:"Held", details:"x", tag:"FACT", kind:"draft", status:"Needs review", label:"KGS Restricted"}]), projects:[]}, {allowWithoutRules: true});
const intake2 = JSON.parse(R.exportIntake(held.pack, R.applyDecision(R.emptyStore(), "deny-restricted", "approve", "", "2026-12-01T12:00:00-06:00"), "2026-12-01"));
if (intake2.items.some(i => i.id === "deny-restricted")) throw new Error("restricted item leaked into intake");
const bad = R.emptyStore();
for (const id of ["__proto__", "constructor", "prototype"]) {
  const next = R.applyDecision(bad, id, "approve", "", "2026-12-01T12:00:00-06:00");
  if (Object.prototype.hasOwnProperty.call(next.decisions, id) || next.decisions[id]) throw new Error("rejected id was stored: "+id);
}
console.log("ok", intake.items.length);
"""
    r = subprocess.run(["node","-e",script], cwd=str(ROOT), capture_output=True, text=True)
    if r.returncode != 0:
        errors.append(r.stdout+r.stderr)
    else:
        print("OK   review unit", r.stdout.strip())
    if errors:
        print("T51 FAILED")
        for e in errors: print(" -", e)
        return 1
    print("T51 PASSED")
    return 0
if __name__=="__main__":
    raise SystemExit(main())
