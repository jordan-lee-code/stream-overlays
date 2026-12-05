/* Copyright (c) 2026 Jordan Lee (https://ko-fi.com/journeyingjordan). Released under the MIT licence: this notice must be kept in copies and substantial portions of the code. See LICENSE. */
/* Builds the release files for Stream Machine: the same zip the website offers, and the SHA-256 digest the app checks it
 * against. The same files always give the same zip, byte for byte.
 *
 *   node tools/stream-machine/release/build.js [output folder]
 *
 * It writes stream-machine-<version>.zip and stream-machine-<version>.zip.sha256, and prints the version. */
"use strict";
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const site = require("../../../scripts/build-site");
const { zip } = require("../../../scripts/hosting-page");

function build(out, root) {
  root = root || path.join(__dirname, "..", "..", "..");
  const tool = site.describeTool(root, "stream-machine");
  const version = fs.readFileSync(path.join(tool.dir, "VERSION"), "utf8").trim();
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error("VERSION must hold a plain version such as 1.2.3.");
  const data = zip(site.toolEntries(tool)), name = "stream-machine-" + version + ".zip";
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, name), data);
  fs.writeFileSync(path.join(out, name + ".sha256"), crypto.createHash("sha256").update(data).digest("hex") + "  " + name + "\n");
  return { version, file: path.join(out, name) };
}

module.exports = { build };
if (require.main === module) console.log(build(path.resolve(process.argv[2] || "dist")).version);
