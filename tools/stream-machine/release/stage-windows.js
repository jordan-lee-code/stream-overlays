/* Copyright (c) 2026 Jordan Lee (https://ko-fi.com/journeyingjordan). Released under the MIT licence: this notice must be kept in copies and substantial portions of the code. See LICENSE. */
/* Lays out the folder the Windows installer is made from: exactly what the zip holds, with a Python and a Node.js beside it,
 * so that nobody has to install either.
 *
 *   node tools/stream-machine/release/stage-windows.js <output folder> <Python's folder> <node.exe>
 *
 * The app stays plain files run by that Python, so it goes on updating itself the same way. */
"use strict";
const fs = require("fs");
const path = require("path");
const site = require("../../../scripts/build-site");

// Parts of a Python installation the app has no use for, as paths within it.
const LEFT_OUT = /^(Doc|Scripts|Tools|include|libs|Lib\/(test|idlelib|ensurepip|site-packages|turtledemo))(\/|$)|(^|\/)__pycache__(\/|$)|\.pdb$/i;

function copyPython(from, to, within) {
  within = within || "";
  fs.readdirSync(path.join(from, within), { withFileTypes: true }).forEach(e => {
    const rel = within ? within + "/" + e.name : e.name;
    if (LEFT_OUT.test(rel)) return;
    if (e.isDirectory()) return copyPython(from, to, rel);
    fs.mkdirSync(path.join(to, within), { recursive: true });
    fs.copyFileSync(path.join(from, rel), path.join(to, rel));
  });
}

function stage(out, python, node, root) {
  root = root || path.join(__dirname, "..", "..", "..");
  const tool = site.describeTool(root, "stream-machine");
  fs.rmSync(out, { recursive: true, force: true });
  const under = tool.unzipsTo + "/";
  site.toolEntries(tool).forEach(e => {
    const file = path.join(out, e.name.slice(under.length));
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, e.data);
  });
  copyPython(python, path.join(out, "python"));
  fs.mkdirSync(path.join(out, "node"), { recursive: true });
  fs.copyFileSync(node, path.join(out, "node", "node.exe"));
  // Node's licence travels with it, when the copy it came from has one. Python's is among its own files.
  const licence = path.join(path.dirname(node), "LICENSE");
  if (fs.existsSync(licence)) fs.copyFileSync(licence, path.join(out, "node", "LICENSE"));
  return fs.readFileSync(path.join(tool.dir, "VERSION"), "utf8").trim();
}

module.exports = { stage, LEFT_OUT };
if (require.main === module) {
  const [out, python, node] = process.argv.slice(2);
  if (!out || !python || !node) { console.error("Give the output folder, Python's folder and node.exe."); process.exit(1); }
  console.log(stage(path.resolve(out), path.resolve(python), path.resolve(node)));
}
