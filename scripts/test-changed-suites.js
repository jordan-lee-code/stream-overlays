/* Copyright (c) 2026 Jordan Lee (https://ko-fi.com/journeyingjordan). Released under the MIT licence: this notice must be kept in copies and substantial portions of the code. See LICENSE. */
/* Tests for the choice of checks in changed-suites.js: that a change runs what it can affect, and that anything unexpected runs everything. */
"use strict";
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { suitesFor } = require("./changed-suites");

let pass = 0, fail = 0;
function test(name, fn) {
  try { fn(); pass++; console.log("  PASS " + name); } catch (e) { fail++; console.log("  FAIL " + name + "\n       " + e.message.split("\n")[0]); }
}
// A pretend repo: these overlays exist, and the ones with a gallery are the ones the browser checks look at.
const has = new Set(["overlays/counter", "overlays/counter/docs/gallery.json", "overlays/reminder", "overlays/reminder/docs/gallery.json", "overlays/giveaway-wheel"]);
const exists = rel => has.has(rel);
const pick = files => suitesFor(files, exists);

test("a change to the song request bot runs the bot and nothing else, and no browser checks", () => {
  const r = pick(["tools/song-requests/song_requests.py", "tools/song-requests/test/test_bot.py", "CHANGELOG.md"]);
  assert.deepStrictEqual([r.all, r.suites, r.scaling], [false, ["kit", "song-requests"], false]);
});
test("a bot release changes the version file, the changelog and the bot, and still needs only the bot", () => {
  const r = pick(["tools/song-requests/VERSION", "CHANGELOG.md", "tools/song-requests/README.md", "tools/song-requests/deck_plugin.py"]);
  assert.deepStrictEqual([r.all, r.suites, r.scaling], [false, ["kit", "song-requests"], false]);
});
test("the bot's release workflow needs the bot's tests", () => {
  assert.deepStrictEqual(pick([".github/workflows/song-requests-release.yml"]).suites, ["kit", "song-requests"]);
});
test("a change to one overlay runs that overlay and its browser checks only", () => {
  const r = pick(["overlays/counter/widget/widget.js", "overlays/counter/test/test-widget.js"]);
  assert.deepStrictEqual([r.all, r.suites, r.scaling, r.scalingOverlays], [false, ["kit", "counter"], true, ["counter"]]);
});
test("two overlays run both, sorted", () => {
  const r = pick(["overlays/reminder/widget/widget.js", "overlays/counter/widget/widget.css"]);
  assert.deepStrictEqual([r.suites, r.scalingOverlays], [["kit", "counter", "reminder"], ["counter", "reminder"]]);
});
test("an overlay with no gallery runs its tests but not the browser checks", () => {
  const r = pick(["overlays/giveaway-wheel/widget/widget.js"]);
  assert.deepStrictEqual([r.suites, r.scaling], [["kit", "giveaway-wheel"], false]);
});
test("an overlay and the bot together run both", () => {
  const r = pick(["overlays/counter/widget/widget.js", "tools/song-requests/song_requests.py"]);
  assert.deepStrictEqual([r.suites, r.scalingOverlays], [["kit", "counter", "song-requests"], ["counter"]]);
});
test("documentation alone needs only the kit's own checks", () => {
  const r = pick(["README.md", "CONTRIBUTING.md", "CHANGELOG.md", "LICENSE", "tools/song-requests/README.md", ".github/workflows/pages.yml"]);
  assert.deepStrictEqual([r.all, r.suites, r.scaling], [false, ["kit"], false]);
});
test("the kit, the scripts, the package files and the test workflow are shared, so everything runs", () => {
  for (const file of ["kit/src/presets.js", "kit/shared/mock.js", "scripts/test-all.js", "scripts/capture.js", "package.json", ".github/workflows/test.yml"]) {
    const r = pick(["tools/song-requests/song_requests.py", file]);
    assert.deepStrictEqual([file, r.all, r.scaling], [file, true, true]);
  }
});
test("a file nobody has heard of runs everything rather than nothing", () => {
  assert.strictEqual(pick(["somewhere/new.txt"]).all, true);
  assert.strictEqual(pick(["tools/some-new-tool/app.py"]).all, true);
});
test("a removed overlay runs everything, because the site and the checks both list overlays", () => {
  assert.strictEqual(pick(["overlays/gone/widget/widget.js"]).all, true);
});
test("no changed files at all needs only the kit's checks", () => {
  assert.deepStrictEqual(pick([]).suites, ["kit"]);
});
test("every suite named is one test-all.js accepts", () => {
  const known = new Set(["kit", "song-requests", "supersweet-styles"]);
  fs.readdirSync(path.join(__dirname, "..", "overlays")).forEach(n => known.add(n));
  const names = pick(["tools/song-requests/x.py", "tools/supersweet-styles/x.js", "overlays/counter/x.js"].filter(Boolean)).suites;
  names.forEach(n => assert.ok(known.has(n), n + " is not a suite"));
  assert.ok(known.has("counter") && fs.existsSync(path.join(__dirname, "..", "tools", "supersweet-styles")));
});

console.log("\n=== " + pass + " passed, " + fail + " failed ===");
process.exit(fail ? 1 : 0);
