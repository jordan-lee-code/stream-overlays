/* Copyright (c) 2026 Jordan Lee (https://ko-fi.com/journeyingjordan). Released under the MIT licence: this notice must be kept in copies and substantial portions of the code. See LICENSE. */
/* Keeps presets.json, the part of the overlays' style presets the style maker needs, in step with the table every overlay shares.
 *
 *   node tools/supersweet-styles/dev/sync-presets.js          writes presets.json
 *   node tools/supersweet-styles/dev/sync-presets.js --check  says whether it is out of date (exit code 1), and writes nothing
 *
 * `npm test` runs the check, so a change to a preset reaches the style maker, or fails until this is run. */
"use strict";
const fs = require("fs");
const path = require("path");
const K = require("../../../kit/src/presets");

const FIELDS = ["key", "label", "font", "panel", "strong", "text", "accent", "track", "halo", "bgimg"];
const wanted = () => JSON.stringify(K.PRESETS.map(p => FIELDS.reduce((o, f) => { if (p[f] !== undefined) o[f] = p[f]; return o; }, {})), null, 2) + "\n";
const file = path.join(__dirname, "presets.json");

if (require.main === module) {
  const text = wanted();
  if (process.argv.includes("--check")) {
    const same = fs.existsSync(file) && fs.readFileSync(file, "utf8") === text;
    console.log(same ? "presets.json is up to date." : "presets.json is out of date. Run: node tools/supersweet-styles/dev/sync-presets.js");
    process.exit(same ? 0 : 1);
  }
  fs.writeFileSync(file, text);
  console.log("Wrote presets.json with " + K.PRESETS.length + " presets.");
}
module.exports = { wanted, file };
