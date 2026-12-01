#!/usr/bin/env python3
"""t50: contacts file exchange, email dedupe, stable keys, approved-only export."""
import subprocess
from pathlib import Path
ROOT = Path(__file__).resolve().parents[1]

def main():
    errors = []
    script = r"""
const C = require("./js/ci-contacts.js");
const a = [{first:"Jordan", last:"P.", email:"Jordan.P@campus.example", company:"Example Campus Operator", phone:"555-0100", shareStatus:"private"}];
const b = [{first:"Jordan", last:"P.", email:"jordan.p@campus.example", title:"Facilities lead", linkedin:"https://example.com/in/jordan", shareStatus:"approved"}];
const m = C.mergeByEmail(a,b);
if (m.length !== 1) throw new Error("expected one row after email dedupe, got "+m.length);
if (m[0].email !== "jordan.p@campus.example") throw new Error("email not normalized");
if (m[0].shareStatus !== "approved") throw new Error("approved should win");
if (m[0].title !== "Facilities lead") throw new Error("title should merge in");
if (!m[0].key || typeof m[0].key !== "string") throw new Error("merged contact needs a stable key");
const all = JSON.parse(C.exportHubJson(m, false));
const ap = JSON.parse(C.exportHubJson(m, true));
if (all.contacts.length !== 1 || ap.contacts.length !== 1) throw new Error("approved export count");
const vcf = "BEGIN:VCARD\nFN:Alex R.\nEMAIL:alex.r@campus.example\nTEL:555-0199\nORG:Example Hall\nTITLE:Designer\nEND:VCARD\n";
const pv = C.parseHubContacts(vcf);
if (pv.format !== "vcard" || pv.contacts[0].email !== "alex.r@campus.example") throw new Error("vcard parse");
if (!pv.contacts[0].key) throw new Error("vcard contact missing key");
const again = C.parseHubContacts(vcf);
if (again.contacts[0].key !== pv.contacts[0].key) throw new Error("vcard key is not stable");
const j = C.parseHubContacts(JSON.stringify({contacts:[{name:"Priya M.", first:"Priya", last:"M.", email:"priya.m@campus.example", company:"Example Hall", shareStatus:"approved"}]}));
if (j.contacts[0].shareStatus !== "approved") throw new Error("json parse");
if (!j.contacts[0].key) throw new Error("json contact missing key");
const j2 = C.parseHubContacts(JSON.stringify({contacts:[{name:"Priya M.", first:"Priya", last:"M.", email:"priya.m@campus.example", company:"Example Hall", shareStatus:"approved"}]}));
if (j2.contacts[0].key !== j.contacts[0].key) throw new Error("json key is not stable");
const priv = C.mergeByEmail([], [{first:"Sam", last:"K.", email:"sam.k@campus.example", shareStatus:"private"}]);
const ap2 = JSON.parse(C.exportHubJson(priv.concat(m), true));
if (ap2.contacts.length !== 1 || ap2.contacts[0].email !== "jordan.p@campus.example") throw new Error("approved-only filter");
console.log("ok");
"""
    r = subprocess.run(["node","-e",script], cwd=str(ROOT), capture_output=True, text=True)
    if r.returncode != 0:
        errors.append(r.stdout+r.stderr)
    else:
        print("OK   contacts unit")
    js = (ROOT/"js/ci-contacts.js").read_text()
    if "noprint" not in js:
        errors.append("contacts render must mark email/phone noprint")
    if errors:
        print("T50 FAILED")
        for e in errors: print(" -", e)
        return 1
    print("T50 PASSED")
    return 0
if __name__=="__main__":
    raise SystemExit(main())
