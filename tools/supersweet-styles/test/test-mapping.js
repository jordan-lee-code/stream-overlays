/* Copyright (c) 2026 Jordan Lee (https://ko-fi.com/journeyingjordan). Released under the MIT licence: this notice must be kept in copies and substantial portions of the code. See LICENSE. */
/* Tests for the style maker: reading a design, mapping it to the stylesheets' settings, and putting those into the real stylesheets. */
"use strict";
const fs = require("fs");
const path = require("path");
const M = require("../dev/mapping");
const sync = require("../dev/sync-presets");

const root = path.join(__dirname, "..");
const presets = JSON.parse(fs.readFileSync(path.join(root, "dev", "presets.json"), "utf8"));
const FILES = ["supersweet-timer.css", "supersweet-info.css", "supersweet-task-list.css"];
const css = Object.fromEntries(FILES.map(f => [f, fs.readFileSync(path.join(root, f), "utf8")]));

let pass = 0, fail = 0;
const ok = (cond, msg) => { if (cond) { pass++; console.log("  PASS " + msg); } else { fail++; console.log("  FAIL " + msg); } };
const section = t => console.log("\n[" + t + "]");
const map = (s) => M.map(s, presets);
const file = (settings, from) => JSON.stringify({ [M.MARK]: 1, from: from || "Chat Counter", savedAt: 1, settings });

section("the presets the style maker uses");
ok(presets.length === 22 && sync.wanted() === fs.readFileSync(sync.file, "utf8"), "presets.json is the overlays' table, so a preset that changes is not left behind");

section("reading a design");
ok(M.read(file({ themePreset: "midnight", weight: 800 })).settings.themePreset === "midnight", "a design file from the overlays");
ok(M.read(file({ themePreset: "midnight" }, "Chat Counter")).from === "Chat Counter", "and which overlay it came from");
ok(M.read(JSON.stringify({ themePreset: "neon", radius: 12 })).settings.radius === 12, "a plain object of settings");
ok(M.read(JSON.stringify({ themePreset: { type: "dropdown", value: "rose" }, title: { value: "x" } })).settings.themePreset === "rose", "a whole fields.json, taking each setting's value");
ok(M.read("﻿" + file({ themePreset: "midnight" })).settings.themePreset === "midnight", "a file saved with a byte order mark");
for (const bad of ["", "not json", "[]", "null", "5", "{}", JSON.stringify({ [M.MARK]: 1, settings: {} })]) ok(M.read(bad).error, "something that is not a design is refused: " + JSON.stringify(bad).slice(0, 30));
const sneaky = M.read('{"__proto__": {"x": 1}, "constructor": "y", "themePreset": "midnight"}');
ok(Object.keys(sneaky.settings).join() === "themePreset" && ({}).x === undefined, "a setting that could reach into the page's plumbing is dropped");

section("a style preset");
let m = map({ themePreset: "midnight" });
ok(m.values.panel === "rgba(10, 18, 46, 0.72)" && m.values.text === "#E8EEFF" && m.values.accent === "#89AFFF", "Midnight blue is a dark blue box with pale words");
ok(m.fontFamily === "Nunito" && /^"Nunito", system-ui/.test(m.values.font) && /family=Nunito:wght@400;700;800/.test(m.fontImport), "its font is named, with the system font as the fallback, and loaded from Google Fonts");
m = map({ themePreset: "midnight", usePanelOpacity: true, panelOpacity: 0.6 });
ok(m.values.panel === "rgba(10, 18, 46, 0.6)", "the panel opacity setting applies to a preset when it is switched on");
m = map({ themePreset: "midnight", usePanelOpacity: false, panelOpacity: 0.2 });
ok(m.values.panel === "rgba(10, 18, 46, 0.72)", "and does not when it is off");
m = map({ themePreset: "midnight" });
ok(m.values.accent === "#89AFFF" && m.values.text === "#E8EEFF" && /^rgba\(10, 18, 46/.test(m.values.panel), "another preset brings its own colours");
m = map({ themePreset: "pastel" });
ok(m.values.panel === "#FFF6E9" && m.values.text === "#6B4F3A" && m.fontFamily === "Baloo 2" && /family=Baloo\+2:/.test(m.fontImport), "a font with a space in its name is written for a web address");
m = map({ themePreset: "pride" });
ok(/^linear-gradient/.test(m.values.panel) && m.notes.some(n => /flag/.test(n)), "a pride preset uses its flag as the box, and says so");
m = map({ themePreset: "textonly" });
ok(m.values.panel === "rgba(0, 0, 0, 0)" && m.notes.some(n => /glow/.test(n)), "the style with no box has none, and says its glow is not included");
m = map({ themePreset: "nonsense" });
ok(m.values.panel === "rgba(10, 18, 46, 0.72)" && m.notes.some(n => /not one this knows/.test(n)), "a preset it does not know falls back to Midnight blue, and says so");
ok(map({}).values.text === "#E8EEFF", "a design with no preset at all is Midnight blue");
ok(presets.every(p => { const r = map({ themePreset: p.key }); return M.parseColor(r.values.text) && M.parseColor(r.values.accent) && M.parseColor(r.values.line) && (M.parseColor(r.values.panel) || /^linear-gradient/.test(r.values.panel)); }), "all 22 presets map to colours the stylesheets can use");

section("a custom design");
m = map({ themePreset: "custom", colorPanel: "#3a1030", panelOpacity: 0.85, cText: "#FFE3F1", cAccent: "#FF8FC7", cTrack: "#7a2a5a", fontFamily: "Lobster", weight: 600, radius: 36 });
ok(m.values.panel === "rgba(58, 16, 48, 0.85)" && m.values.text === "#FFE3F1" && m.values.accent === "#FF8FC7" && m.values.line === "#7A2A5A", "its own colours, with the panel's opacity");
ok(m.fontFamily === "Lobster" && m.values.headingWeight === 600 && m.values.weight === 500 && Math.abs(m.values.radiusRatio - 1.5) < 1e-9, "its font, its weight (words a step lighter than headings) and corners as round compared with the overlays' 24");
ok(map({ themePreset: "custom", weight: 50 }).values.headingWeight === 100 && map({ themePreset: "custom", weight: 5000 }).values.headingWeight === 900 && map({ themePreset: "custom", weight: "bold" }).values.headingWeight === 800, "weight is kept between 100 and 900, and 800 if it is not a number");
ok(map({ radius: 500 }).values.radiusRatio === 80 / 24 && map({ radius: -5 }).values.radiusRatio === 0 && map({ radius: "round" }).values.radiusRatio === 0 && map({ radius: "round", ssbShape: "soft" }).values.radiusRatio === 1, "corners are kept in range, and the usual if they are not a number");

section("a design that has been tampered with");
const evil = ["red; } body { display: none } /*", "url(http://evil.example/x)", "expression(alert(1))", "#12345", "rgb(300, 0, 0)", "var(--x)", "red", "</style><script>alert(1)</script>", ""];
for (const bad of evil) {
  m = map({ themePreset: "custom", cText: bad, cAccent: bad, cTrack: bad, colorPanel: bad });
  ok([m.values.text, m.values.accent, m.values.line, m.values.panel].every(c => M.parseColor(c)), "colours that are not colours are never used: " + JSON.stringify(bad).slice(0, 38));
}
for (const bad of ["Roboto; } body {", "a\"b", "x".repeat(60), "Arial, sans-serif", "url(x)", "</style>", "../../x", "", 5]) {
  m = map({ themePreset: "custom", fontFamily: bad });
  ok(m.fontImport === null && m.values.font === M.SYSTEM_FONT, "a font that is not a plain name is never used: " + JSON.stringify(bad).slice(0, 38));
}
m = map({ themePreset: "custom", decoration: "sparkles", decorationColor: "custom", decorationTint: "red; }" });
ok(M.parseColor(m.values.sparkleColor), "a sparkle colour that is not a colour is not used");
ok(Object.keys(map({ themePreset: "<img onerror=alert(1)>" }).values).every(k => !/[<>]/.test(String(map({ themePreset: "<img onerror=alert(1)>" }).values[k]))), "a preset name never reaches the output");

section("sparkles");
ok(map({ decoration: "none" }).values.sparkles === "none" && map({}).values.sparkles === "none", "no decoration means no sparkles");
m = map({ themePreset: "midnight", decoration: "sparkles", decorationOpacity: 0.5, decorationColor: "text" });
ok(m.values.sparkles === "block" && m.values.sparkleOpacity === 0.5 && m.values.sparkleColor === "#E8EEFF", "sparkles bring their brightness and colour");
m = map({ themePreset: "neon", decoration: "sparkles", decorationColor: "accent" });
ok(m.values.sparkleColor === "#00F0FF", "in the accent colour, when that is chosen");
m = map({ decoration: "hearts" });
ok(m.values.sparkles === "block" && m.notes.some(n => /hearts/.test(n)), "another shape becomes sparkles, which are the only shape these styles have, and says so");
ok(map({ decoration: "sparkles", decorationOpacity: 9 }).values.sparkleOpacity === 1 && map({ decoration: "sparkles", decorationOpacity: 0 }).values.sparkleOpacity === 0.1, "their brightness is kept in range");

section("putting it into the real stylesheets");
const SAMPLE = { themePreset: "custom", colorPanel: "#000000", panelOpacity: 0.7, cText: "#FFF1E6", cAccent: "#FF9A5A", cTrack: "#444444", fontFamily: "Lobster", weight: 800, radius: 25, decoration: "sparkles", decorationOpacity: 0.6, decorationColor: "accent" };
for (const f of FILES) {
  const out = M.apply(css[f], map(SAMPLE));
  const heading = /timer/.test(f) ? /--ss-digit-weight: 800;/ : /--ss-heading-weight: 800;/;
  ok(/--ss-panel: rgba\(0, 0, 0, 0\.7\);/.test(out) && /--ss-sparkles: block;/.test(out) && heading.test(out) && /--ss-weight: 700;/.test(out), f + ": the settings are in");
  ok(/@import url\("https:\/\/fonts\.googleapis\.com\/css2\?family=Lobster:wght@400;700;800&display=swap"\);\n\nhtml \{/.test(out) && out.indexOf("@import") > out.indexOf("*/"), f + ": the font is loaded above the first rule, after the comments");
  const body = (t) => t.slice(t.indexOf("end of CUSTOMISE"));
  ok(body(out).replace(/\n/g, "") === body(css[f]).replace(/\n/g, ""), f + ": nothing below the settings was changed");
  ok(out.split("{").length === out.split("}").length, f + ": the braces still balance");
  ok(!/--ss-[a-z-]+:[^;\n]*[<>}]/.test(out.slice(out.indexOf("CUSTOMISE */"), out.indexOf("end of CUSTOMISE"))), f + ": no setting holds anything that could close a rule");
  const defined = s => (s.match(/^\s*--ss-[a-z-]+:/gm) || []).map(x => x.trim()).sort().join();
  ok(defined(out) === defined(css[f]), f + ": every setting is still there");
  ok(M.apply(css[f], map(SAMPLE)) === out, f + ": the same design gives the same stylesheet");
}
ok(/--ss-corner: 0\.99[0-9]*rem;/.test(M.apply(css["supersweet-timer.css"], map(SAMPLE))), "the timer's corner follows the overlays' (25 is a little rounder than 24)");
ok(/--ss-corner: calc\(\(100vw - 16px\) \* 0\.0286\);/.test(M.apply(css["supersweet-info.css"], map(SAMPLE))), "and the info panels'");
ok(/--ss-corner: calc\(\(100vw - 2 \* var\(--padding, 16px\)\) \* 0\.0302\);/.test(M.apply(css["supersweet-task-list.css"], map(SAMPLE))), "and the task list's, each in its own units");
ok(/--ss-corner: 0;/.test(M.apply(css["supersweet-timer.css"], map({ radius: 0 }))), "square corners are 0");
let out = M.apply(css["supersweet-task-list.css"], map({ themePreset: "neon", decoration: "sparkles" }), { sparkles: false });
ok(/--ss-sparkles: none;/.test(out), "sparkles can be forced off whatever the design said");
out = M.apply(css["supersweet-task-list.css"], map({}), { sparkles: true });
ok(/--ss-sparkles: block;/.test(out), "or forced on");
out = M.apply(css["supersweet-info.css"], map({}), { lowercase: true });
ok(/\nhtml, html \* \{ text-transform: lowercase !important; \}\n$/.test(out) && !/remove the slashes/.test(out), "lowercase words switch on the rule the stylesheet keeps ready");
ok(!/text-transform: lowercase/.test(M.apply(css["supersweet-info.css"], map({})).replace(/\/\*[\s\S]*?\*\//g, "")), "and are left as the bot has them otherwise, with the rule only in a comment");
ok(!/^@import url/m.test(M.apply(css["supersweet-timer.css"], map({ themePreset: "custom", fontFamily: "" }))), "no font to load when the design has none");
for (const notOurs of ["body { color: red }", "", "/* Super Sweet Bot, timer: x */ html {}"]) {
  let threw = false; try { M.apply(notOurs, map({})); } catch (e) { threw = true; }
  ok(threw, "text that is not one of the plain stylesheets is refused: " + JSON.stringify(notOurs).slice(0, 36));
}

section("themes and the plain look");
const midnight = map({ themePreset: "midnight" }).values;
for (const f of FILES) {
  const block = css[f].slice(css[f].indexOf("CUSTOMISE */"), css[f].indexOf("end of CUSTOMISE"));
  const set = name => (new RegExp("--ss-" + name + ":\\s*([^;]+);").exec(block) || [])[1];
  ok(set("text") === midnight.text && set("panel") === midnight.panel && (set("accent") || midnight.accent) === midnight.accent, f + ": the plain look is the overlays' Midnight blue");
  const below = css[f].slice(css[f].indexOf("end of CUSTOMISE")).replace(/\/\*[\s\S]*?\*\//g, "").replace(/rgba\(0, 0, 0, 0\)/g, "");
  ok(!/#[0-9a-fA-F]{3,6}\b|rgba?\(/.test(below), f + ": no colour is fixed below the settings, so a theme reaches all of it");
}
const tick = theme => /stroke='%23([0-9a-f]+)'/.exec(M.apply(css["supersweet-task-list.css"], map(theme)))[1];
ok(tick({ themePreset: "midnight" }) === "000" && tick({ themePreset: "frost" }) === "fff", "the tick shows up on a light accent and on a dark one");

section("the shape of the boxes");
const block = (f, theme) => { const out = M.apply(css[f], map(theme)); return out.slice(out.indexOf("CUSTOMISE */"), out.indexOf("end of CUSTOMISE")); };
for (const f of FILES) {
  const plain = block(f, { themePreset: "midnight" });
  ok(/--ss-corner: 0;/.test(plain) && /--ss-bar: 0\.35rem;/.test(plain) && /<circle|%3Ccircle/.test(plain), f + ": a preset gets the plain shape, square with a stripe and dots");
  ok(plain === css[f].slice(css[f].indexOf("CUSTOMISE */"), css[f].indexOf("end of CUSTOMISE")).replace(/--ss-font:[^;]*;/, /--ss-font:[^;]*;/.exec(plain)[0]), f + ": and that is the shape the stylesheet comes with");
  const soft = block(f, { themePreset: "midnight", ssbShape: "soft" });
  ok(!/--ss-corner: 0;/.test(soft) && /--ss-bar: 0;/.test(soft) && /M12 0C13 8/.test(soft), f + ": a design file that asks for the soft shape gets it");
  ok(block(f, { themePreset: "midnight", ssbShape: "soft; } body {" }) === plain, f + ": anything else in its place is ignored");
}

section("the combined overlay's stylesheet");
const combined = fs.readFileSync(path.join(root, "supersweet-combined.css"), "utf8");
const used = new Set(combined.match(/var\((--ss-[a-z-]+)/g).map(x => x.slice(4))), defined = new Set((combined.match(/^\s*(--ss-[a-z-]+):/gm) || []).map(x => x.trim().slice(0, -1)));
ok([...used].every(v => defined.has(v)) && [...defined].every(v => used.has(v)), "every setting is defined and used, and nothing is left over");
ok(combined.split("{").length === combined.split("}").length, "the braces balance");
ok(/^\/\* Copyright \(c\) 2026 Jordan Lee/.test(combined) && !/[\u2013\u2014]/.test(combined), "it carries the licence notice and uses no em or en dashes");
const live = combined.replace(/\/\*[\s\S]*?\*\//g, "");
ok(/\.widget-tasklist/.test(live) && /\.widget-pomotimer/.test(live) && /\.widget-infopanel/.test(live), "it places the task list, the timer and the info panel");
ok(!/display\s*:/.test(live), "it hides nothing unless the person switches that on");
ok(!/sweet-widgets|channel=|prefix=|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}/i.test(combined), "it holds no address, channel or identifier of anyone's");

section("the licence notice");
ok(/ko-fi\.com\/journeyingjordan/.test(fs.readFileSync(path.join(root, "dev", "mapping.js"), "utf8").slice(0, 300)), "the notice is in the style maker's code");
ok(FILES.every(f => !/[–—]/.test(css[f])) && !/[–—]/.test(fs.readFileSync(path.join(root, "README.md"), "utf8")), "the stylesheets and the README use no em or en dashes");

console.log("\n=== " + pass + " passed, " + fail + " failed ===");
process.exit(fail ? 1 : 0);
