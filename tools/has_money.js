#!/usr/bin/env node
// Read a JSON array of strings from stdin and write a JSON array of booleans.
// Uses DASH.rules.hasMoney from js/rules.js so tools/make_revenue_js.py and
// DASH.revenue.load() share one money rule (MONEY_RES plus bareDecimalMoney).
"use strict";
const path = require("path");
require(path.join(__dirname, "../js/rules.js"));
const hasMoney = globalThis.DASH.rules.hasMoney;
let buf = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", chunk => { buf += chunk; });
process.stdin.on("end", () => {
  let vals;
  try { vals = JSON.parse(buf || "[]"); } catch (e) {
    process.stderr.write("has_money.js: input must be a JSON array of strings\n");
    process.exit(2);
  }
  if (!Array.isArray(vals)) {
    process.stderr.write("has_money.js: input must be a JSON array of strings\n");
    process.exit(2);
  }
  const out = vals.map(v => v == null || v === "" ? false : !!hasMoney(typeof v === "string" ? v : String(v)));
  process.stdout.write(JSON.stringify(out) + "\n");
});
