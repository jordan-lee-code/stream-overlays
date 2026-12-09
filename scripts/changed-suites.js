/* Copyright (c) 2026 Jordan Lee (https://ko-fi.com/journeyingjordan). Released under the MIT licence: this notice must be kept in copies and substantial portions of the code. See LICENSE. */
/* Works out which checks a change needs, from the files it touches, so that a change to the song request bot does not wait on
 * every overlay's checks, and a change to one overlay does not run the rest.
 *
 *   node scripts/changed-suites.js --run             run the checks for what has changed since origin/main
 *   node scripts/changed-suites.js [base] [head]     print what would run, for the files changed between two commits
 *   node scripts/changed-suites.js --github-output base head    the same, as outputs for the CI workflow
 *
 * Anything it does not recognise runs everything, so a file it has not heard of is never left untested. The kit, the scripts, the
 * package files and the test workflow are shared by every overlay, so a change to any of them runs everything too. Pushes to main
 * always run everything, which catches anything a change reached that this did not expect. */
"use strict";
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

const ROOT = path.join(__dirname, "..");

// Files that no check reads, so a change to only these needs nothing beyond the kit's own always-run checks.
const NOTHING = [
  /^[^/]+\.md$/, /^LICENSE$/, /^\.gitignore$/, /^\.github\/(ISSUE_TEMPLATE|PULL_REQUEST_TEMPLATE|FUNDING|CODEOWNERS|dependabot)/,
  /^\.github\/workflows\/(pages|stress)\.yml$/, /^tools\/[^/]+\/(README\.md|CHANGELOG\.md)$/,
];
// Tools that have a suite of their own, by the name test-all.js knows it by.
const TOOLS = { "song-requests": "song-requests", "supersweet-styles": "supersweet-styles" };

/* What a list of changed files needs. exists(relativePath) says whether a path is still in the repo, which tells a changed overlay from
 * a deleted one. Returns { all, suites, scaling, scalingOverlays }: all is true when everything has to run, suites is the names to pass
 * to test-all.js (the kit always runs), and scaling is whether the browser checks are needed, and for which overlays (empty means all). */
function suitesFor(files, exists) {
  const suites = new Set();
  const scaling = new Set();
  let all = false;
  files.forEach(file => {
    if (all) return;
    let m;
    if ((m = /^overlays\/([^/]+)\//.exec(file))) {
      if (!exists("overlays/" + m[1])) { all = true; return; }   // an overlay was removed, which the site and the checks both notice
      suites.add(m[1]);
      if (exists("overlays/" + m[1] + "/docs/gallery.json")) scaling.add(m[1]);
    } else if ((m = /^tools\/([^/]+)\//.exec(file)) && TOOLS[m[1]] && !NOTHING.some(re => re.test(file))) {
      suites.add(TOOLS[m[1]]);
    } else if (file === ".github/workflows/song-requests-release.yml") {
      suites.add("song-requests");                                  // it releases the bot, and runs the bot's tests first
    } else if (!NOTHING.some(re => re.test(file))) {
      all = true;                                                   // shared code, or something not known: test everything
    }
  });
  if (all) return { all: true, suites: [], scaling: true, scalingOverlays: [] };
  return { all: false, suites: ["kit", ...[...suites].sort()], scaling: scaling.size > 0, scalingOverlays: [...scaling].sort() };
}

function git(args) {
  const r = spawnSync("git", args, { cwd: ROOT, encoding: "utf8" });
  if (r.status !== 0) throw new Error("git " + args.join(" ") + " failed: " + (r.stderr || "").trim());
  return r.stdout;
}
const lines = text => text.split("\n").map(l => l.trim()).filter(Boolean);

/* The files changed between two commits, counting only what the later one changed since they diverged. */
function changedBetween(base, head) {
  return lines(git(["diff", "--name-only", base + "..." + head]));
}

/* The files changed in this working copy since it left a base branch: what is committed, what is staged or edited, and new files. */
function changedLocally(base) {
  const from = lines(git(["merge-base", base, "HEAD"]))[0];
  return [...new Set([...lines(git(["diff", "--name-only", from])), ...lines(git(["ls-files", "--others", "--exclude-standard"]))])];
}

const exists = rel => fs.existsSync(path.join(ROOT, rel));

function describe(picked) {
  if (picked.all) return "everything, because a shared or unrecognised file changed";
  return picked.suites.join(", ") + (picked.scaling ? "; browser checks for " + (picked.scalingOverlays.join(", ")) : "; no browser checks");
}

function main(argv) {
  const flag = argv.filter(a => a.startsWith("--"));
  const args = argv.filter(a => !a.startsWith("--"));
  let picked, note = "";
  try {
    const files = flag.includes("--run") || !args.length ? changedLocally(args[0] || "origin/main") : changedBetween(args[0], args[1] || "HEAD");
    picked = suitesFor(files, exists);
    note = files.length + " changed file" + (files.length === 1 ? "" : "s");
  } catch (error) {
    // Whatever went wrong, such as a shallow clone that cannot say what changed, the safe answer is to run everything.
    picked = { all: true, suites: [], scaling: true, scalingOverlays: [] };
    note = "could not tell what changed (" + error.message.split("\n")[0] + ")";
  }
  if (flag.includes("--github-output")) {
    const out = [
      "suites=" + picked.suites.join(" "), "scaling=" + picked.scaling, "scaling_overlays=" + picked.scalingOverlays.join(" "),
      "summary=" + describe(picked) + " (" + note + ")",
    ].join("\n") + "\n";
    if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, out); else process.stdout.write(out);
    return;
  }
  console.log("Checks needed: " + describe(picked) + " (" + note + ")");
  if (flag.includes("--run")) {
    const r = spawnSync("node", [path.join(__dirname, "test-all.js"), ...picked.suites], { cwd: ROOT, stdio: "inherit" });
    process.exit(r.status === null ? 1 : r.status);
  }
}

module.exports = { suitesFor };
if (require.main === module) main(process.argv.slice(2));
