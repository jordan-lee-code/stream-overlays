/* Copyright (c) 2026 Jordan Lee (https://ko-fi.com/journeyingjordan). Released under the MIT licence: this notice must be kept in copies and substantial portions of the code. See LICENSE. */
/* Tests for overlay-kit. No dependencies: it runs with plain Node. */
"use strict";
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const vm = require("vm");
const K = require("../src/presets");
const { pyRound, pyJson } = require("../src/format");
const { checkContrast } = require("../src/contrast");
const { sync } = require("../src/sync");

let pass = 0, fail = 0;
function test(name, fn) {
  try { fn(); pass++; console.log("  PASS " + name); }
  catch (e) { fail++; console.log("  FAIL " + name + "\n       " + e.message.split("\n")[0]); }
}
// Tests that wait on something. They run one after another once the plain ones are done.
let later = Promise.resolve();
function atest(name, fn) {
  later = later.then(async () => {
    try { await fn(); pass++; console.log("  PASS " + name); }
    catch (e) { fail++; console.log("  FAIL " + name + "\n       " + e.message.split("\n")[0]); }
  });
}
function asection(title) { later = later.then(() => console.log("\n[" + title + "]")); }

console.log("\n[the table]");
test("there are twenty-two presets with unique keys and labels", () => {
  assert.strictEqual(K.PRESETS.length, 22);
  assert.strictEqual(new Set(K.PRESETS.map(x => x.key)).size, 22);
  assert.strictEqual(new Set(K.PRESETS.map(x => x.label)).size, 22);
});
test("Midnight blue is first and the default", () => assert.strictEqual(K.PRESETS[0].key, "midnight"));
test("the dropdown lists every preset and ends with Custom", () => {
  const keys = Object.keys(K.options());
  assert.strictEqual(keys.length, 23);
  assert.strictEqual(keys[keys.length - 1], "custom");
});
test("every preset has eight option colours and a font", () => K.PRESETS.forEach(x => {
  assert.strictEqual(x.segs.length, 8, x.key + " segs");
  assert.ok(x.font, x.key + " font");
}));
test("exactly the seven pride presets carry a flag and a background image", () => {
  const flagged = K.PRESETS.filter(x => x.flag).map(x => x.key);
  assert.deepStrictEqual(flagged, ["pride", "trans", "bi", "pan", "enby", "lesbian", "ace"]);
  K.PRESETS.forEach(x => assert.strictEqual(!!x.bgimg, !!x.flag, x.key));
});
test("the pride flags are the published stripes", () => {
  assert.deepStrictEqual(K.BY_KEY.trans.flag, ["#5BCEFA", "#F5A9B8", "#FFFFFF", "#F5A9B8", "#5BCEFA"]);
  assert.deepStrictEqual(K.BY_KEY.bi.flag, ["#D60270", "#D60270", "#9B4F96", "#0038A8", "#0038A8"]);
  assert.deepStrictEqual(K.BY_KEY.pan.flag, ["#FF218C", "#FFD800", "#21B1FF"]);
  assert.strictEqual(K.BY_KEY.lesbian.flag.length, 7);
  assert.strictEqual(K.BY_KEY.pride.flag.length, 6);
});

console.log("\n[contrast]");
test("every preset meets the contrast standards", () => {
  const r = checkContrast();
  assert.deepStrictEqual(r.failures, []);
});
test("a flag with no black stripe needs no wash, and one with a black stripe gets a light one", () => {
  assert.strictEqual(K.designPanel(K.BY_KEY.trans.flag).alpha, 0);
  assert.ok(K.designPanel(K.BY_KEY.ace.flag).alpha > 0.4);
  assert.strictEqual(K.designPanel(K.BY_KEY.bi.flag).text, "#FFFFFF");
});
test("contrast is the WCAG ratio", () => {
  assert.ok(Math.abs(K.contrast([0, 0, 0], [255, 255, 255]) - 21) < 1e-9);
  assert.ok(Math.abs(K.contrast([119, 119, 119], [255, 255, 255]) - 4.48) < 0.01);
});

console.log("\n[formatting]");
test("rounding is half to even, as the tables were first written", () => {
  assert.strictEqual(pyRound(2.5), 2); assert.strictEqual(pyRound(3.5), 4); assert.strictEqual(pyRound(2.4), 2); assert.strictEqual(pyRound(2.6), 3);
});
test("JSON has a space after commas and colons", () => assert.strictEqual(pyJson({ a: [1, "x"], b: null }), '{"a": [1, "x"], "b": null}'));

console.log("\n[the generated tables]");
Object.keys(K.generators).forEach(kind => {
  test(kind + ": the table is valid JavaScript with every preset in it", () => {
    const out = vm.runInNewContext(K.generators[kind]() + "\nPRESETS");
    assert.deepStrictEqual(Object.keys(out), K.PRESETS.map(x => x.key));
    K.PRESETS.forEach(x => assert.ok(x.accent && JSON.stringify(out[x.key]).indexOf(x.accent) !== -1, x.key));
  });
  test(kind + ": only the pride presets carry a background image", () => {
    const out = vm.runInNewContext(K.generators[kind]() + "\nPRESETS");
    K.PRESETS.forEach(x => assert.strictEqual(!!out[x.key].bgimg, !!x.bgimg, x.key));
  });
});

asection("fitting a card to its box");
{
  // The shared fit code, run against a card whose height does not shrink in step with its zoom, because the
  // text re-wraps as it gets smaller, which is how the real thing behaves.
  const code = fs.readFileSync(path.join(__dirname, "../shared/common.js"), "utf8");
  function make(naturalHeight, roomHeight) {
    const timers = [];
    const sandbox = { setTimeout: fn => { timers.push(fn); return timers.length; }, document: undefined, window: {} };
    vm.createContext(sandbox);
    vm.runInContext("(function(){" + code + "\n this.fitToBox = fitToBox; this.watchFit = watchFit; }).call(globalThis)", sandbox);
    const app = { style: { zoom: "" }, getBoundingClientRect() { const z = parseFloat(this.style.zoom || "1"); return { height: naturalHeight * Math.pow(z, 1.5) }; } };
    const root = { clientHeight: roomHeight };
    return { sandbox, app, root, run: () => { while (timers.length) timers.shift()(); } };
  }
  const zoomOf = x => parseFloat(x.app.style.zoom || "1");
  atest("a card that fits is left alone", () => { const x = make(100, 200); x.sandbox.fitToBox(x.root, x.app); assert.strictEqual(x.app.style.zoom, ""); });
  atest("a card that is too tall is shrunk until it fits, and no further than it has to be", () => {
    const x = make(400, 100); x.sandbox.fitToBox(x.root, x.app);
    const h = x.app.getBoundingClientRect().height;
    assert.ok(h <= 100.5 && h >= 97, "height " + h + " at zoom " + x.app.style.zoom);
  });
  atest("it is never enlarged, however much room there is", () => { const x = make(100, 5000); x.sandbox.fitToBox(x.root, x.app); assert.ok(zoomOf(x) === 1); });
  atest("it never shrinks to nothing, even in a box with no room for it", () => { const x = make(5000, 10); x.sandbox.fitToBox(x.root, x.app); assert.strictEqual(zoomOf(x), 0.1); });
  atest("a share of the box can be asked for, as a number or as a function", () => {
    const a = make(400, 200); a.sandbox.fitToBox(a.root, a.app, 0.5);
    assert.ok(a.app.getBoundingClientRect().height <= 100.5);
    const b = make(400, 200); b.sandbox.fitToBox(b.root, b.app, () => 0.25);
    assert.ok(b.app.getBoundingClientRect().height <= 50.5);
  });
  atest("a card, or a box with no layout, is skipped without harm", () => {
    const x = make(400, 100); x.sandbox.fitToBox(x.root, {}); x.sandbox.fitToBox(null, x.app); x.sandbox.fitToBox(x.root, { style: {} });
    x.sandbox.fitToBox({ clientHeight: 0 }, x.app); assert.strictEqual(x.app.style.zoom, "");
  });
  atest("a box that grows gives the card back its size, and the zoom is found afresh each time", () => {
    const x = make(400, 100); x.sandbox.fitToBox(x.root, x.app); const small = zoomOf(x);
    x.root.clientHeight = 300; x.sandbox.fitToBox(x.root, x.app); const bigger = zoomOf(x);
    x.root.clientHeight = 1000; x.sandbox.fitToBox(x.root, x.app);
    assert.ok(small < bigger && bigger < 1 && zoomOf(x) === 1, small + " " + bigger + " " + zoomOf(x));
  });
  atest("watching fits the card, and the switch turns it off and clears the zoom", () => {
    const x = make(400, 100); x.sandbox.watchFit(x.root, x.app, true); x.run();
    assert.ok(zoomOf(x) < 1);
    x.sandbox.watchFit(x.root, x.app, false); x.run();
    assert.strictEqual(x.app.style.zoom, "");
  });
  atest("something that depends on the room is told when the zoom changes, and only then", () => {
    const x = make(400, 100); let told = 0;
    x.sandbox.watchFit(x.root, x.app, true, { after: () => { told++; } }); x.run();
    assert.strictEqual(told, 1);
    x.app.__fitSoon(); x.run(); x.app.__fitSoon(); x.run();
    assert.strictEqual(told, 1, "told again with nothing changed");
    x.root.clientHeight = 200; x.app.__fitSoon(); x.run();
    assert.strictEqual(told, 2);
  });
}

asection("rounded corners");
{
  const repoRoot = path.join(__dirname, "..", "..");
  // An overlay whose panel is a window the words scroll through is meant to have them pass behind its corners.
  const SCROLLS = { "end-credits": "its panel is a window the credits scroll through" };
  fs.readdirSync(path.join(repoRoot, "overlays")).filter(n => fs.statSync(path.join(repoRoot, "overlays", n)).isDirectory()).sort().forEach(n => {
    const fields = JSON.parse(fs.readFileSync(path.join(repoRoot, "overlays", n, "widget", "fields.json"), "utf8"));
    if (!fields.radius || SCROLLS[n]) return;
    atest(n + " keeps its content inside its rounded corners", () => {
      const css = fs.readFileSync(path.join(repoRoot, "overlays", n, "widget", "widget.css"), "utf8");
      assert.ok(/\*\s*0\.36(em|cqmin)?\)/.test(css) && /padding:[^;]*max\(/.test(css),         n + " has a corner radius but its padding does not make room for it (see Content stays inside rounded corners in docs/STANDARDS.md)");
    });
  });
}

asection("filling the box");
{
  const repoRoot = path.join(__dirname, "..", "..");
  fs.readdirSync(path.join(repoRoot, "overlays")).filter(n => fs.statSync(path.join(repoRoot, "overlays", n)).isDirectory()).sort().forEach(n => {
    const fields = JSON.parse(fs.readFileSync(path.join(repoRoot, "overlays", n, "widget", "fields.json"), "utf8"));
    if (!fields.fillBox) return;
    atest(n + " fills the height of its box when asked", () => {
      assert.strictEqual(fields.fillBox.type, "checkbox"); assert.strictEqual(fields.fillBox.value, true, "it is on by default");
      const css = fs.readFileSync(path.join(repoRoot, "overlays", n, "widget", "widget.css"), "utf8");
      assert.ok(/-root\.fill #[a-z]+-app[^{]*\{[^}]*flex:\s*1 1 auto/.test(css) || /#[a-z]+-app\.fill [^{]*\{[^}]*height:\s*100%/.test(css), n + " has a Fill the height of the box setting but its stylesheet has no rule for it");
    });
  });
}

asection("the website");
{
  const site = require("../../scripts/build-site");
  const repoRoot = path.join(__dirname, "..", "..");
  const names = fs.readdirSync(path.join(repoRoot, "overlays")).filter(n => fs.statSync(path.join(repoRoot, "overlays", n)).isDirectory()).sort();
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "site-"));
  const built = site.build(outDir);
  const index = fs.readFileSync(path.join(outDir, "index.html"), "utf8");
  atest("every overlay is on the site, with a card that links to its page", () => {
    assert.deepStrictEqual(built.overlays, names);
    names.forEach(n => assert.ok(index.indexOf('href="' + n + '/dev/"') !== -1, n + " has no link"));
  });
  atest("each overlay has what a visitor needs: its dev page, its panel, and the four files to copy", () => {
    names.forEach(n => ["dev/index.html", "dev/harness.js", "dev/copy-panel.js", "widget/widget.html", "widget/widget.css", "widget/widget.js", "widget/fields.json"].forEach(f =>
      assert.ok(fs.existsSync(path.join(outDir, n, f)), n + " is missing " + f)));
  });
  atest("one page lists every overlay's chat commands, and the landing page links to it", () => {
    const page = fs.readFileSync(path.join(outDir, "commands.html"), "utf8");
    assert.ok(index.indexOf('href="commands.html"') !== -1, "the landing page has no link to it");
    names.forEach(n => {
      const fields = JSON.parse(fs.readFileSync(path.join(repoRoot, "overlays", n, "widget", "fields.json"), "utf8"));
      const own = fields.tmCommand || fields.command;
      const word = own && own.type === "text" ? own.value : "";
      const section = (new RegExp('<section id="' + n + '"[\\s\\S]*?</section>').exec(page) || [""])[0];
      if (word) assert.ok(section.indexOf('<td class="type"><code>' + word) !== -1, n + " has the command word " + word + " and no command listed in a README table headed Command");
      assert.ok(page.indexOf('href="' + n + '/dev/"') !== -1, n + " is not mentioned");
      if (word && section) assert.ok(section.indexOf("Command word: <code>" + word + "</code>") !== -1, n + " does not name " + word + " as its command word");
    });
    ["!lie next</code>", "!lie reload</code>", "!brb start meeting 30m", "!brb start custom", "!wheel ask What", "!chatfeed hide NoisyBot"].forEach(c => assert.ok(page.indexOf("<code>" + c) !== -1, c + " is missing"));
    assert.ok(page.indexOf("href=\"#meetings\"") === -1 && page.indexOf("server/README.md") === -1, "a link into a README would lead nowhere");
  });
  atest("command tables are read from a README, once each, with who can use them", () => {
    const { commandTables, commandsPage } = require("../../scripts/commands-page");
    const readme = "## Chat commands\n\n| Command | Who | What it does |\n| --- | --- | --- |\n| `!a one \\| two` | mods | Does <b>it</b>. [x](javascript:alert(1)) [y](https://example.com) |\n\n## Again\n\n| Command | What it does |\n| --- | --- |\n| `!a one \\| two` | Repeated. |\n\n| What you write | What shows |\n| --- | --- |\n| `!no` | Not a command table. |\n";
    const tables = commandTables(readme);
    assert.strictEqual(tables.length, 1);
    assert.deepStrictEqual([tables[0].heading, tables[0].hasWho, tables[0].rows.length, tables[0].rows[0].command, tables[0].rows[0].who], ["Chat commands", true, 1, "`!a one | two`", "mods"]);
    const page = commandsPage([{ name: "x", title: "<i>X</i>", word: "!a", limit: true, tables }]);
    assert.ok(page.indexOf("<b>it</b>") === -1 && page.indexOf("<i>X</i>") === -1 && page.indexOf('href="javascript:') === -1, "markup or an unsafe link got through");
    assert.ok(page.indexOf('<a href="https://example.com">y</a>') !== -1 && page.indexOf("<code>!a one | two</code>") !== -1);
  });
  atest("every overlay has a picture for its card, and it reaches the site", () => {
    names.forEach(n => {
      assert.ok(fs.existsSync(path.join(repoRoot, "overlays", n, "docs", "card.png")), n + " has no docs/card.png (node kit/bin/overlay-kit.js gallery overlays/" + n + " --card)");
      assert.ok(fs.existsSync(path.join(outDir, n, "card.png")), n + " has no card on the site");
      assert.ok(index.indexOf('src="' + n + '/card.png"') !== -1, n + " does not show its card");
    });
  });
  atest("every overlay is in a group, and the landing page shows the groups in order with their overlays under them", () => {
    const groups = site.CATEGORIES.map(g => g.id);
    names.forEach(n => {
      const cat = JSON.parse(fs.readFileSync(path.join(repoRoot, "overlays", n, "package.json"), "utf8")).category;
      assert.ok(groups.indexOf(cat) !== -1, n + " needs a category in its package.json, one of " + groups.join(", "));
    });
    const at = site.CATEGORIES.map(g => index.indexOf('<section id="' + g.id + '"'));
    assert.ok(at.every((x, i) => x !== -1 && (i === 0 || x > at[i - 1])), "the groups are not all on the page, in order");
    site.CATEGORIES.forEach((g, i) => {
      const part = index.slice(at[i], at[i + 1] === undefined ? index.length : at[i + 1]);
      names.filter(n => JSON.parse(fs.readFileSync(path.join(repoRoot, "overlays", n, "package.json"), "utf8")).category === g.id)
        .forEach(n => assert.ok(part.indexOf('href="' + n + '/dev/"') !== -1, n + " is not under " + g.title));
    });
    assert.ok(names.every(n => index.split('href="' + n + '/dev/"').length > 1), "an overlay is missing");
    names.forEach(n => { const row = new RegExp("\\(overlays/" + n + "\\) \\|"); assert.ok(row.test(fs.readFileSync(path.join(repoRoot, "README.md"), "utf8")), n + " is not in the root README"); });
  });
  atest("every tool has a page and a zip, and the landing page lists the tools after the overlays", () => {
    const tools = fs.readdirSync(path.join(repoRoot, "tools")).filter(n => fs.existsSync(path.join(repoRoot, "tools", n, "package.json"))).sort();
    assert.deepStrictEqual(built.tools, tools);
    const from = index.indexOf('id="tools"');
    assert.ok(from > index.lastIndexOf('<section id="'), "the tools are not after the overlays");
    assert.ok(index.indexOf('href="#tools"') !== -1, "no jump link to the tools");
    tools.forEach(n => {
      const meta = JSON.parse(fs.readFileSync(path.join(repoRoot, "tools", n, "package.json"), "utf8")).tool;
      assert.ok(index.indexOf('href="tools/' + n + '/"', from) !== -1, n + " is not listed");
      assert.ok(fs.existsSync(path.join(outDir, "tools", n, "index.html")) && fs.existsSync(path.join(outDir, "tools", n, meta.zip)), n + " has no page or zip");
    });
  });
  atest("a tool gets a latest.json with only the newest version number, when the build is told one", () => {
    const fake = fs.mkdtempSync(path.join(os.tmpdir(), "latest-root-"));
    const dir = path.join(fake, "tools", "my-bot");
    fs.mkdirSync(path.join(fake, "overlays"), { recursive: true });
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify({ tool: { title: "My Bot", zip: "bot.zip", unzipsTo: "bot" } }));
    fs.writeFileSync(path.join(dir, "bot.py"), "print('hi')");
    const build = value => {
      const was = process.env.MY_BOT_LATEST;
      if (value === undefined) delete process.env.MY_BOT_LATEST; else process.env.MY_BOT_LATEST = value;
      try { const out = fs.mkdtempSync(path.join(os.tmpdir(), "latest-out-")); site.build(out, fake); return path.join(out, "tools", "my-bot", "latest.json"); }
      finally { if (was === undefined) delete process.env.MY_BOT_LATEST; else process.env.MY_BOT_LATEST = was; }
    };
    const file = build("1.2.3");
    assert.deepStrictEqual(JSON.parse(fs.readFileSync(file, "utf8")), { version: "1.2.3" }, "latest.json holds more than the version");
    assert.ok(!/github|http/i.test(fs.readFileSync(file, "utf8")), "latest.json names an address");
    ["", "1.2", "v1.2.3", "1.2.3-beta", "1.2.3\n../x", "<b>", "1.2.3.4"].forEach(bad => assert.ok(!fs.existsSync(build(bad)), "a version of " + JSON.stringify(bad) + " was written"));
    assert.ok(!fs.existsSync(build(undefined)), "a file was written with no version told");
  });
  atest("a tool can have a page of its own, files published beside its page, and its own words, and its zip leaves the page out", () => {
    const fake = fs.mkdtempSync(path.join(os.tmpdir(), "devtool-root-"));
    const dir = path.join(fake, "tools", "maker");
    fs.mkdirSync(path.join(fake, "overlays"), { recursive: true });
    fs.mkdirSync(path.join(dir, "dev"), { recursive: true });
    fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify({ tool: { title: "The Maker", zip: "maker.zip", unzipsTo: "maker", runs: "You paste it <b>in</b> the bot.",
      serve: ["a.css", "../secret.txt", "missing.css", "dir", "x y.css"], devTitle: "Open the maker" } }));
    fs.writeFileSync(path.join(dir, "a.css"), "body{}");
    fs.mkdirSync(path.join(dir, "dir"));
    fs.writeFileSync(path.join(fake, "secret.txt"), "SECRET");
    fs.writeFileSync(path.join(dir, "dev", "index.html"), "<p>maker</p>");
    fs.writeFileSync(path.join(dir, "dev", "sync-presets.js"), "needs the kit");
    fs.writeFileSync(path.join(dir, "dev", "app.js"), "1");
    const out = fs.mkdtempSync(path.join(os.tmpdir(), "devtool-out-"));
    site.build(out, fake);
    const there = f => fs.existsSync(path.join(out, "tools", "maker", f));
    assert.ok(there("a.css") && !there("secret.txt") && !there("missing.css") && !there("dir") && !there("x y.css"), "only plain, existing files named in serve are published");
    assert.ok(there("dev/index.html") && there("dev/app.js") && !there("dev/sync-presets.js"), "the dev folder is published, without the script that needs the kit");
    const page = fs.readFileSync(path.join(out, "tools", "maker", "index.html"), "utf8");
    assert.ok(page.indexOf('href="dev/">Open the maker</a>') !== -1, "the page links to the tool's own page");
    assert.ok(page.indexOf("You paste it &lt;b&gt;in&lt;/b&gt; the bot.") !== -1 && page.indexOf("because it runs on your own computer") === -1, "its own words replace the usual ones, and are escaped");
    const zipped = fs.readFileSync(path.join(out, "tools", "maker", "maker.zip")).toString("latin1");
    assert.ok(zipped.indexOf("maker/a.css") !== -1 && zipped.indexOf("maker/dev") === -1, "the zip carries the files and leaves the dev folder out");
  });
  atest("a tool's zip carries its files, and never its login, its config, its tests or its package.json", () => {
    const fake = fs.mkdtempSync(path.join(os.tmpdir(), "tool-root-"));
    const dir = path.join(fake, "tools", "bot");
    fs.mkdirSync(path.join(fake, "overlays"), { recursive: true });
    fs.mkdirSync(path.join(dir, "__pycache__"), { recursive: true });
    fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify({ description: "A <b>bot</b>", tool: { title: "The Bot", zip: "bot.zip", unzipsTo: "bot" } }));
    fs.writeFileSync(path.join(dir, ".gitignore"), "config.json\n*-login.json\n__pycache__/\n");
    fs.writeFileSync(path.join(dir, "README.md"), "# The Bot\n\n## Start\n\nRun it. <img src=x onerror=alert(1)>\n");
    fs.mkdirSync(path.join(dir, "test"));
    fs.writeFileSync(path.join(dir, "test", "test_bot.py"), "assert True");
    fs.writeFileSync(path.join(dir, "bot.py"), "print('hi')");
    fs.writeFileSync(path.join(dir, "start.sh"), "#!/bin/sh", { mode: 0o755 });
    ["config.json", "twitch-login.json"].forEach(f => fs.writeFileSync(path.join(dir, f), "PRIVATE-TOKEN"));
    fs.writeFileSync(path.join(dir, "__pycache__", "bot.pyc"), "PRIVATE-TOKEN");
    const out = fs.mkdtempSync(path.join(os.tmpdir(), "tool-out-"));
    site.build(out, fake);
    const zipped = fs.readFileSync(path.join(out, "tools", "bot", "bot.zip"));
    assert.ok(zipped.indexOf("PRIVATE-TOKEN") === -1, "something private is in the zip");
    const names = []; for (let at = zipped.indexOf("PK\x01\x02", 0, "latin1"); at !== -1; at = zipped.indexOf("PK\x01\x02", at + 4, "latin1")) names.push(zipped.toString("utf8", at + 46, at + 46 + zipped.readUInt16LE(at + 28)));
    assert.deepStrictEqual(names.sort(), ["bot/README.md", "bot/bot.py", "bot/start.sh"]);
    const page = fs.readFileSync(path.join(out, "tools", "bot", "index.html"), "utf8");
    assert.ok(page.indexOf("<img src=x") === -1 && page.indexOf("<h1>The Bot</h1>") !== -1 && page.indexOf("<h2>Start</h2>") !== -1, "the page is wrong or let markup through");
    assert.ok(fs.readFileSync(path.join(out, "index.html"), "utf8").indexOf("A &lt;b&gt;bot&lt;/b&gt;") !== -1, "the card did not escape the description");
  });
  atest("a tool that serves the overlays takes their widget files in its zip, and nothing else of theirs", () => {
    const fake = fs.mkdtempSync(path.join(os.tmpdir(), "server-root-"));
    const dir = path.join(fake, "tools", "host"), one = path.join(fake, "overlays", "thing");
    fs.mkdirSync(dir, { recursive: true });
    fs.mkdirSync(path.join(one, "widget"), { recursive: true });
    fs.mkdirSync(path.join(one, "test"));
    fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify({ tool: { title: "Host", zip: "host.zip", unzipsTo: "host", overlays: true } }));
    fs.writeFileSync(path.join(dir, ".gitignore"), "overlays/\n");
    fs.writeFileSync(path.join(one, "package.json"), JSON.stringify({ description: "A StreamElements custom widget that shows a thing.", category: "info", repository: "SOMEWHERE" }));
    fs.writeFileSync(path.join(one, "README.md"), "# The Thing Overlay\n");
    fs.writeFileSync(path.join(one, "widget", "fields.json"), "{}");
    fs.writeFileSync(path.join(one, "test", "test-widget.js"), "TESTFILE");
    fs.mkdirSync(path.join(fake, "kit", "shared"), { recursive: true });
    fs.writeFileSync(path.join(fake, "kit", "shared", "design-panel.js"), "DESIGNCODE");
    const out = fs.mkdtempSync(path.join(os.tmpdir(), "server-out-"));
    site.build(out, fake);
    const zipped = fs.readFileSync(path.join(out, "tools", "host", "host.zip")).toString("latin1");
    assert.ok(zipped.indexOf("host/overlays/thing/widget/fields.json") !== -1, "the widget is missing");
    assert.ok(zipped.indexOf('{"title":"The Thing","description":"Shows a thing.","category":"info"}') !== -1, "the words about it are wrong");
    assert.ok(zipped.indexOf("TESTFILE") === -1 && zipped.indexOf("SOMEWHERE") === -1, "more than the widget went in");
    assert.ok(zipped.indexOf("host/overlays/design-panel.js") !== -1 && zipped.indexOf("DESIGNCODE") !== -1, "the code that reads themes is missing");
  });
  atest("Stream Machine's download holds everything it runs on, and says what that is", () => {
    const tool = site.describeTool(repoRoot, "stream-machine");
    const entries = site.toolEntries(tool), names = entries.map(e => e.name);
    ["launcher.py", "selfupdate.py", "VERSION", "LICENSE", "FILES.txt", "songbot/song_requests.py", "songbot/updater.py", "songbot/local_player.py", "overlays/design-panel.js", "overlays/sub-goals/widget/widget.js"]
      .forEach(f => assert.ok(names.indexOf("stream-machine/" + f) !== -1, f + " is missing"));
    assert.ok(!names.some(n => /\/(data|test|release|updates)\/|__pycache__/.test(n)), "something that should stay behind went in");
    const listed = entries.filter(e => e.name === "stream-machine/FILES.txt")[0].data.toString().trim().split("\n");
    assert.deepStrictEqual(listed.sort(), names.map(n => n.slice("stream-machine/".length)).sort());
  });
  atest("nothing the website serves links back to where its code is kept", () => {
    const walk = d => fs.readdirSync(d, { withFileTypes: true }).reduce((all, e) => all.concat(e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]), []);
    // One exception, on purpose: the song request app updates itself from this repository's releases, so its updater.py, which is
    // inside the app's download, has to hold that address. It is the three lines below and nothing else, and it is a web address the
    // app contacts, not a link anyone is sent to. Anything more than that, anywhere, still fails.
    const UPDATER = ['REPO = "jordan-lee-code/stream-overlays"', "https://api.github.com/repos/{REPO}/releases?per_page=30", "https://github.com/{REPO}/releases/download/"];
    // And one more of the same kind: Stream Machine downloads its speech engine, which is another project's, from that
    // project's releases when someone asks for the natural voices. Exactly this line, and nothing of ours.
    const ENGINE = ['RELEASES = "https://github.com/k2-fsa/sherpa-onnx/releases/download/"',
      'RELEASES = "https://github.com/eugeneware/ffmpeg-static/releases/download/b6.1.1/"'];     // and FFmpeg, likewise
    walk(outDir).filter(f => !/\.png$/.test(f)).forEach(f => {
      let text = fs.readFileSync(f, "utf8");
      if (/tools[\\/](song-requests|stream-machine)[\\/].*\.zip$/.test(f)) UPDATER.concat(ENGINE).forEach(line => { text = text.split(line).join(""); });
      assert.ok(!/github\.(com|io)|jordan-lee-code/i.test(text), path.relative(outDir, f) + " links to the code");
    });
  });
  atest("the website is dark by default, and the choice is kept for the dev pages", () => {
    assert.ok(/:root \{ color-scheme: dark;/.test(index) && /html\[data-theme="light"\]/.test(index), "the landing page is not dark by default");
    assert.ok(/id="theme"/.test(index) && /stream-overlays-theme/.test(index), "no switch to light");
    const dev = fs.readFileSync(path.join(repoRoot, "kit", "shared", "dev.css"), "utf8");
    assert.ok(/html:not\(\[data-theme="light"\]\) body \{ background:/.test(dev), "the dev pages are not dark by default");
    assert.ok(/stream-overlays-theme/.test(fs.readFileSync(path.join(repoRoot, "kit", "shared", "copy-panel.js"), "utf8")), "the dev pages do not share the choice");
  });
  atest("the tests, the docs and the tooling are left out", () => {
    names.forEach(n => ["test", "docs", "package.json", "README.md"].forEach(f => assert.ok(!fs.existsSync(path.join(outDir, n, f)), n + " should not carry " + f)));
    assert.ok(!fs.existsSync(path.join(outDir, "kit")) && !fs.existsSync(path.join(outDir, "scripts")));
  });
  atest("the files that are copied are the files in the repository, byte for byte", () => {
    names.forEach(n => ["widget.html", "widget.css", "widget.js", "fields.json"].forEach(f =>
      assert.strictEqual(fs.readFileSync(path.join(outDir, n, "widget", f), "utf8"), fs.readFileSync(path.join(repoRoot, "overlays", n, "widget", f), "utf8"), n + "/" + f)));
  });
  atest("the page serves its files as they are, with no Jekyll in the way", () => assert.ok(fs.existsSync(path.join(outDir, ".nojekyll"))));
  atest("every dev page loads the copy panel, and makes its settings available to it", () => {
    names.forEach(n => {
      const dev = path.join(repoRoot, "overlays", n, "dev");
      const html = fs.readFileSync(path.join(dev, "index.html"), "utf8");
      assert.ok(html.indexOf('<script src="copy-panel.js"></script>') !== -1, n + " does not load the panel");
      assert.ok(fs.readFileSync(path.join(dev, "harness.js"), "utf8").indexOf("window.__exportFields = exportText;") !== -1, n + " does not offer its settings to the panel");
      assert.strictEqual(fs.readFileSync(path.join(dev, "copy-panel.js"), "utf8"), fs.readFileSync(path.join(__dirname, "../shared/copy-panel.js"), "utf8"), n + " has a different panel");
    });
  });
  atest("every dev page loads the design panel, and can apply a design to its own settings", () => {
    names.forEach(n => {
      const dev = path.join(repoRoot, "overlays", n, "dev");
      assert.ok(fs.readFileSync(path.join(dev, "index.html"), "utf8").indexOf('<script src="design-panel.js"></script>') !== -1, n + " does not load the design panel");
      const h = fs.readFileSync(path.join(dev, "harness.js"), "utf8");
      assert.ok(h.indexOf("window.__importFields = function") !== -1, n + " cannot apply a design");
      assert.ok(/d\.type === "button"/.test(h.slice(h.indexOf("window.__importFields"))), n + " could press a button by importing");
      assert.strictEqual(fs.readFileSync(path.join(dev, "design-panel.js"), "utf8"), fs.readFileSync(path.join(__dirname, "../shared/design-panel.js"), "utf8"), n + " has a different design panel");
    });
  });
  atest("every dev page loads the troubleshooting import panel, the same one", () => {
    names.forEach(n => {
      const dev = path.join(repoRoot, "overlays", n, "dev");
      assert.ok(fs.readFileSync(path.join(dev, "index.html"), "utf8").indexOf('<script src="snapshot-panel.js"></script>') !== -1, n + " does not load the troubleshooting import panel");
      assert.ok(fs.readFileSync(path.join(dev, "harness.js"), "utf8").indexOf("window.__importFields = function") !== -1, n + " cannot import settings");
      assert.strictEqual(fs.readFileSync(path.join(dev, "snapshot-panel.js"), "utf8"), fs.readFileSync(path.join(__dirname, "../shared/snapshot-panel.js"), "utf8"), n + " has a different troubleshooting import panel");
    });
  });
  atest("the troubleshooting import reads the Data tab and a snapshot, and says why it cannot read anything else", () => {
    const P = require("../shared/snapshot-panel.js");
    const data = { command: "!goals", showSubs: true, targetSubs: 10, eventsLimit: 5, theme: "texture" };
    const d = P.parse(JSON.stringify(data, null, 2), "stream-goals");
    assert.ok(d.dataTab && d.fields.targetSubs === 10, "the Data tab is its settings");
    assert.strictEqual(P.parse("[stream-goals snapshot] " + JSON.stringify({ overlay: "stream-goals", fields: data, state: { a: 1 } }), "stream-goals").state.a, 1, "a whole console line works as it is");
    assert.throws(() => P.parse(JSON.stringify({ overlay: "counter", fields: data }), "stream-goals"), /not from this overlay \(it is from counter\)/);
    assert.doesNotThrow(() => P.parse(JSON.stringify({ overlay: "counter", fields: data })), "with no overlay to compare against it is let through");
    const fromFields = P.parse(JSON.stringify({ a: { type: "text", value: "x" }, b: { type: "checkbox", value: true }, c: { type: "number", value: 4 }, go: { type: "button" } }), "stream-goals");
    assert.deepStrictEqual(fromFields.fields, { a: "x", b: true, c: 4 }, "the Fields tab is read as the settings it holds, without a button");
    assert.ok(fromFields.dataTab && fromFields.fromFields);
    assert.throws(() => P.parse("garbage"), /nothing to load/);
    assert.throws(() => P.parse('{"a": 1,'), /nothing to load|not whole JSON/);
    assert.throws(() => P.parse('{"a":1}'), /no settings in it/);
    assert.throws(() => P.parse("[1,2,3,4,5]"), /nothing to load|no settings/);
  });
  // A pretend folder, answering as the browser's does.
  const pretendFolder = (files) => ({
    files,
    values() { const it = Object.keys(files).sort().map(n => ({ kind: "file", name: n, getFile: async () => ({ text: async () => files[n] }) })).concat([{ kind: "directory", name: "old.json" }])[Symbol.iterator](); return { next: async () => it.next() }; },
    async getFileHandle(name, o) {
      if (!(name in files)) { if (!(o && o.create)) { const e = new Error("no such file"); e.name = "NotFoundError"; throw e; } files[name] = ""; }
      let next = "";
      return { getFile: async () => ({ text: async () => files[name] }), createWritable: async () => ({ write: async t => { next += t; }, close: async () => { files[name] = next; } }) };
    }
  });
  atest("a profile's design file is read, with or without a design in it, and nothing else is mistaken for one", () => {
    const D = require("../shared/design-panel.js");
    const empty = D.profileText({ name: "someone", settings: {} });
    assert.deepStrictEqual(D.readProfile("someone.json", empty), { name: "someone", settings: {}, from: "", savedAt: 0 });
    const full = D.readProfile("a_channel_.json", "\ufeff" + D.profileText({ settings: { themePreset: "trans", radius: 30 }, from: "Counter", savedAt: 5 }));
    assert.deepStrictEqual([full.name, full.settings, full.from, full.savedAt], ["a_channel_", { themePreset: "trans", radius: 30 }, "Counter", 5]);
    const edited = D.readProfile("x.json", JSON.stringify({ "stream-overlays-design": 1, settings: { themePreset: "trans", command: "!oops", title: "no" } }));
    assert.deepStrictEqual(edited.settings, { themePreset: "trans" }, "a file edited by hand cannot change commands or wording");
    ["not json", "{}", "[1]", JSON.stringify({ themePreset: "trans" }), JSON.stringify({ "stream-overlays-design": 1, settings: [] })].forEach(t => assert.strictEqual(D.readProfile("x.json", t), null, t));
    ["x.txt", "has space.json", "../up.json", "a.b.json", "__proto__.json", ".json", "y".repeat(41) + ".json"].forEach(n => assert.strictEqual(D.readProfile(n, empty), null, n));
  });
  atest("saving a design keeps what this overlay lacks, and choosing one leaves nothing of the last", () => {
    const D = require("../shared/design-panel.js");
    assert.deepStrictEqual(D.merge({ themePreset: "trans", radius: 30 }, { themePreset: "neon", rimOnly: 1 }), { themePreset: "neon", radius: 30, rimOnly: 1 }, "a radius saved elsewhere survives a save from an overlay with none");
    const defaults = { themePreset: "glass", decoration: "none", radius: 24 };
    assert.deepStrictEqual(D.lookFor(defaults, { themePreset: "neon" }), { themePreset: "neon", decoration: "none", radius: 24 }, "the last profile's decorations do not linger");
    assert.ok(D.sameLook({ a: 1, b: true }, { b: "true", a: "1" }) && !D.sameLook({ a: 1 }, { a: 2 }) && !D.sameLook({ a: 1 }, { a: 1, b: 2 }));
  });
  atest("designs are read from a folder and written back, and a file that is not a design is never written over", async () => {
    const D = require("../shared/design-panel.js");
    const dir = pretendFolder({ "one.json": D.profileText({ settings: {} }), "two.json": D.profileText({ settings: { themePreset: "trans" } }), "package.json": '{"name":"mine"}', "notes.txt": "hello" });
    const found = await D.readFolder(dir);
    assert.deepStrictEqual([Object.keys(found.profiles).sort(), found.others], [["one", "two"], ["package.json"]]);
    await D.writeProfile(dir, { name: "one", settings: { themePreset: "neon" }, from: "Counter", savedAt: 9 });
    assert.deepStrictEqual((await D.readFolder(dir)).profiles.one.settings, { themePreset: "neon" });
    await D.writeProfile(dir, { name: "three", settings: {} });
    assert.ok("three.json" in dir.files);
    await assert.rejects(D.writeProfile(dir, { name: "package", settings: {} }), /not a design, so it was left alone/);
    assert.strictEqual(dir.files["package.json"], '{"name":"mine"}');
    await assert.rejects(D.writeProfile(dir, { name: "../escape", settings: {} }), /name can use/);
  });
  atest("parts an overlay colours one by one follow a Custom design, and are put back for any other", () => {
    const D = require("../shared/design-panel.js"), K = require("../src/presets");
    const fieldsOf = n => JSON.parse(fs.readFileSync(path.join(__dirname, "../../overlays", n, "widget/fields.json"), "utf8"));
    const look = { themePreset: "custom", colorPanel: "#95C8A7", cText: "#334238", cAccent: "#475C4E", cTrack: "#DEFEE5", cWarn: "#8E2323" };
    const ratio = (a, b) => K.contrast(K.rgb(a.slice(1)), K.rgb(b.slice(1)));
    Object.keys(D.PARTS).forEach(n => {
      const fields = fieldsOf(n), own = D.ownParts(n, fields), set = D.partsFor(n, look, own);
      // every white colour setting of the overlay is dealt with, so none can be left white on a pale panel
      Object.keys(fields).filter(k => fields[k].type === "colorpicker" && /^color/.test(k) && k !== "colorPanel").forEach(k =>
        assert.ok(k in D.PARTS[n] || k === "colorTrack", n + " leaves " + k + " as it was"));
      Object.keys(D.PARTS[n]).forEach(k => {
        assert.ok(fields[k] && fields[k].type === "colorpicker", n + " has no colour setting " + k);
        assert.ok(/^#[0-9A-F]{6}$/i.test(set[k]), n + " " + k + " was not set");
      });
      assert.deepStrictEqual(D.partsFor(n, { themePreset: "neon" }, own), own, n + " puts its own colours back");
      // writing, against what is behind it
      const behind = { colorPill: "colorPillBg", colorEyebrow: "colorEyebrowBg", colorWin: "colorWinBg", colorFloat: "colorFloatBg", colorToast: "colorToastBg", colorCard: "colorCardBg" };
      Object.keys(D.PARTS[n]).forEach(k => {
        if (behind[k]) assert.ok(ratio(set[k], set[behind[k]]) >= 4.5, n + " " + k + " on " + behind[k]);
        else if (/^color(Label|Count|Foot|Timer|Readout|Note|Total|Waiting|Done|Thanks)$/.test(k)) assert.ok(ratio(set[k], look.colorPanel) >= 4.5, n + " " + k + " on the panel");
        else if (k === "colorTitle") assert.ok(ratio(set[k], look.colorPanel) >= 3.5, n + " heading on the panel");
      });
    });
    // no overlay has a colour setting that a profile can't reach. The camera's frame colour is the one exception, since it is
    // only used once you ask to pick the frame's colour yourself.
    fs.readdirSync(path.join(__dirname, "../../overlays")).forEach(n => {
      const fields = fieldsOf(n), listed = D.PARTS[n] || {};
      const missed = Object.keys(fields).filter(k => fields[k].type === "colorpicker" && !D.isDesign(k) && !(k in listed) && !(n === "camera" && k === "colorFrame"));
      assert.deepStrictEqual(missed, [], n + " has colours that a profile leaves behind");
    });
    const sub = D.partsFor("subathon", look, {});
    assert.ok(ratio(sub.tmText, look.colorPanel) >= 4.5 && ratio(sub.tmText, sub.tmTrack) >= 4.5, "the subathon clock and its chip");
    [sub.tmAccent, sub.tmWarnColour].forEach(c => assert.ok(ratio(c, look.colorPanel) >= 3.5, c + " on the panel"));
    // on a wheel, names read on every slice, in whichever of the two label colours the widget picks for it
    ["spin-wheel", "giveaway-wheel"].forEach(n => {
      const set = D.partsFor(n, look, {});
      const slices = ["A", "B", "C", "D", "E", "F"].map(k => set["colorSeg" + k]);
      slices.forEach((slice, i) => {
        const c = K.rgb(slice.slice(1)), light = (0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]) / 255 > 0.6;
        assert.ok(ratio(set[light ? "colorLabelDark" : "colorLabelLight"], slice) >= 4.5, n + " a name on slice " + i);
        assert.notStrictEqual(slice, slices[(i + 1) % 6], n + " two slices alike side by side at " + i);
      });
    });
    const spin = D.partsFor("spin-wheel", look, {});
    ["colorPillBg", "colorCardBg"].forEach(k => assert.ok(ratio(spin.colorSpent, spin[k]) >= 4.5, "spent lifelines on " + k));
    // the Rage Bar has no warning colour of its own, and its alarm card still takes the design's
    const taken = D.choose(look, fieldsOf("rage-bar")).values;
    assert.ok(!("cWarn" in taken));
    assert.strictEqual(D.partsFor("rage-bar", D.coloursFor({ themePreset: "glass" }, look, taken), {}).colorAlarm, "#8E2323");
    assert.deepStrictEqual(D.partsFor("counter", look, {}), {}, "an overlay that is not listed is left alone");
    assert.deepStrictEqual(D.partsFor("__proto__", look, {}), {});
    assert.deepStrictEqual(["/overlays/chat-poll/dev/", "/site/rage-bar/dev/index.html", "/dev/", ""].map(D.overlayOf), ["chat-poll", "rage-bar", "", ""]);
  });
  atest("no profile names are built into the dev pages", () => {
    const src = fs.readFileSync(path.join(__dirname, "../shared/design-panel.js"), "utf8");
    assert.ok(!/profiles\s*=\s*\{\s*[A-Za-z"]/.test(src), "the list starts empty, and is only ever filled from your files");
  });
  atest("the design panel picks, reads and applies only the design", () => {
    const D = require("../shared/design-panel.js");
    const ids = require("../src/settings").STANDARD;
    D.DESIGN_KEYS.forEach(k => assert.ok(ids[k], k + " is not a standard setting"));
    ["animate", "fit", "mute", "debug", "title", "command"].forEach(k => assert.ok(D.DESIGN_KEYS.indexOf(k) === -1 && D.NOT_DESIGN.indexOf(k) !== -1, k + " is behaviour or wording, not design"));
    assert.ok(D.NOT_DESIGN.every(k => !D.isDesign(k)), "nothing is both");
    const fields = { themePreset: { type: "dropdown", value: "midnight", options: { glass: "G", midnight: "M" } }, title: { type: "text", value: "Hi" }, radius: { type: "number", value: 12, min: 0, max: 60 }, cText: { type: "colorpicker", value: "#fff" }, go: { type: "button" } };
    assert.deepStrictEqual(D.pick(fields), { themePreset: "midnight", radius: 12, cText: "#fff" }, "only design settings are picked, never wording or a button");
    // a design file, a plain object, and a fields.json all read the same
    const one = D.parse(JSON.stringify({ "stream-overlays-design": 1, from: "Reminder", settings: { themePreset: "midnight", radius: 12, title: "no" } }));
    assert.deepStrictEqual(one.settings, { themePreset: "midnight", radius: 12 }, "other settings in a file are ignored");
    assert.strictEqual(one.from, "Reminder");
    assert.deepStrictEqual(D.parse('{"themePreset":"glass","radius":8}').settings, { themePreset: "glass", radius: 8 });
    assert.deepStrictEqual(D.parse(JSON.stringify(fields)).settings, { themePreset: "midnight", radius: 12, cText: "#fff" }, "a whole fields.json works too");
    // forward compatibility: a design from a newer overlay still works, and what this one lacks is left alone
    const newer = D.parse(JSON.stringify({ "stream-overlays-design": 2, from: "Newer", settings: { themePreset: "rose", decorationShimmer: "high", glowStrength: 3, nested: { a: 1 }, nothing: null } }));
    assert.deepStrictEqual(newer.settings, { themePreset: "rose", decorationShimmer: "high", glowStrength: 3 }, "a design file keeps settings this version has never heard of, and a later format number is still read");
    const rose = D.choose(newer.settings, { themePreset: { type: "dropdown", options: { rose: "R" } } });
    assert.deepStrictEqual(rose.values, { themePreset: "rose" }, "the settings it has are applied");
    assert.strictEqual(rose.missing, 2, "and the ones it lacks are left alone, so they stay as they were");
    assert.deepStrictEqual(D.parse('{"themePreset":"glass","glowStrength":3,"title":"x"}').settings, { themePreset: "glass" }, "a plain object is held to what is known to be design");
    assert.deepStrictEqual(D.parse('{"decorationShimmer":"high","radius":5}').settings, { decorationShimmer: "high", radius: 5 }, "except that every decoration setting is design, including new ones");
    assert.ok(D.isDesign("decorationBlur") && !D.isDesign("title") && !D.isDesign("decor"), "a new decoration setting is design without the list changing");
    assert.deepStrictEqual(D.pick({ decorationBlur: { type: "number", value: 2 }, title: { type: "text", value: "t" } }), { decorationBlur: 2 }, "and is exported");
    const evil = D.parse('{"stream-overlays-design":1,"settings":{"__proto__":{"x":1},"constructor":"y","radius":3}}');
    assert.deepStrictEqual(evil.settings, { radius: 3 }, "keys that reach into an object's plumbing are never settings");
    assert.strictEqual(({}).x, undefined, "and nothing is polluted");
    assert.deepStrictEqual(D.choose({ radius: 3, toString: "x", hasOwnProperty: "y" }, { radius: { type: "number" } }).values, { radius: 3 }, "a setting named like an object method is not mistaken for one");
    ["", "nope", "[]", "null", "42", '{"hello":1}'].forEach(t => assert.ok(D.parse(t).error, JSON.stringify(t) + " is not a design"));
    // what suits this overlay
    const defs = { themePreset: { type: "dropdown", options: { glass: "G", rose: "R" } }, radius: { type: "number", min: 0, max: 60 }, outerFrame: { type: "checkbox" }, cText: { type: "colorpicker" }, decoration: { type: "dropdown", options: { none: "None", stars: "S" } }, go: { type: "button" } };
    const r = D.choose({ themePreset: "rose", radius: 99, outerFrame: "false", cText: "#112233", decoration: "snowflakes", weight: 700, go: 1, cAccent: "#fff" }, defs);
    assert.deepStrictEqual(r.values, { themePreset: "rose", radius: 60, outerFrame: false, cText: "#112233" }, "values are made to fit what each setting takes");
    assert.deepStrictEqual(r.skipped, ["decoration"], "a choice this overlay does not offer is skipped, and named");
    assert.strictEqual(r.missing, 3, "settings the overlay does not have are counted and left alone, and a button is never one");
    assert.deepStrictEqual(D.choose({ radius: "abc", outerFrame: "maybe" }, defs).values, {}, "nonsense is not applied");
    assert.deepStrictEqual(D.choose({ radius: "12" }, defs).values, { radius: 12 }, "a number in text is read");
    assert.ok(/Applied 4 design settings from Reminder\./.test(D.describe("Reminder", 4, { missing: 0, skipped: [] })));
    assert.ok(/1 is not in this overlay/.test(D.describe("", 2, { missing: 1, skipped: [] })) && /decoration could not be used/.test(D.describe("", 2, { missing: 0, skipped: ["decoration"] })));
  });
  atest("every picture in an overlay's docs folder has a scene that can make it again", () => {
    names.forEach(n => {
      const docs = path.join(repoRoot, "overlays", n, "docs");
      const cfg = JSON.parse(fs.readFileSync(path.join(docs, "gallery.json"), "utf8"));
      const scenes = (cfg.pictures || []).map(x => x.file);
      fs.readdirSync(docs).filter(f => /\.png$/.test(f) && f !== "presets.png" && f !== "card.png").forEach(f =>
        assert.ok(scenes.indexOf(f) !== -1, n + "/docs/" + f + " has no scene in gallery.json"));
      (cfg.pictures || []).forEach(x => assert.ok(x.file && x.width > 0 && x.height > 0, n + ": a picture needs a file, a width and a height"));
    });
  });
  atest("every dev page looks the same: it loads the shared stylesheet and box-size bar, and adds only the size of its own stage", () => {
    names.forEach(n => {
      const dev = path.join(repoRoot, "overlays", n, "dev");
      const html = fs.readFileSync(path.join(dev, "index.html"), "utf8");
      assert.ok(html.indexOf('<link rel="stylesheet" href="dev.css">') !== -1, n + " does not load the shared stylesheet");
      assert.ok(html.indexOf('<script src="box-size.js"></script>') !== -1, n + " does not load the box-size bar");
      ["dev.css", "box-size.js"].forEach(f => assert.strictEqual(fs.readFileSync(path.join(dev, f), "utf8"), fs.readFileSync(path.join(__dirname, "../shared", f), "utf8"), n + " has a different " + f));
      // What a page may style for itself is its stage: a few rules, and none of the panel's.
      const own = (/<style>([\s\S]*?)<\/style>/.exec(html) || [0, ""])[1];
      assert.ok(!/#controls|button|h2|summary|\.row|details|body/.test(own), n + " styles the panel itself, and the shared stylesheet is meant to be the only place");
      assert.strictEqual((html.match(/<style>/g) || []).length, 1, n + " has more than one style block");
    });
  });
  atest("no harness has a stage-size control of its own, because the box-size bar is the one way to resize the box", () => {
    names.forEach(n => assert.ok(!/stage\.style\.(width|height)\s*=/.test(fs.readFileSync(path.join(repoRoot, "overlays", n, "dev", "harness.js"), "utf8")), n + " resizes its own stage"));
  });
  atest("an overlay with a service to host has a page of steps and a download, linked from its card", () => {
    names.forEach(n => {
      const hosting = JSON.parse(fs.readFileSync(path.join(repoRoot, "overlays", n, "package.json"), "utf8")).hosting;
      if (!hosting) return assert.ok(!fs.existsSync(path.join(outDir, n, "hosting.html")), n + " has a hosting page it did not ask for");
      const page = fs.readFileSync(path.join(outDir, n, "hosting.html"), "utf8");
      assert.ok(index.indexOf('href="' + n + '/hosting.html"') !== -1, n + "'s card does not link to it");
      assert.ok(page.indexOf('href="' + hosting.zip + '"') !== -1 && page.indexOf('href="dev/"') !== -1, "the page lacks the download or the way back");
      const archive = fs.readFileSync(path.join(outDir, n, hosting.zip));
      // Read the zip back by its own listing: each name, and the bytes it points to.
      const end = archive.length - 22, found = {};
      assert.strictEqual(archive.readUInt32LE(end), 0x06054b50, "not a zip");
      let at = archive.readUInt32LE(end + 16);
      for (let i = 0; i < archive.readUInt16LE(end + 10); i++) {
        const size = archive.readUInt32LE(at + 24), length = archive.readUInt16LE(at + 28), start = archive.readUInt32LE(at + 42);
        const name = archive.slice(at + 46, at + 46 + length).toString();
        const data = archive.slice(start + 30 + length, start + 30 + length + size);
        assert.strictEqual(require("../../scripts/hosting-page").crc32(data), archive.readUInt32LE(at + 16), name + " has a wrong checksum");
        found[name] = data;
        at += 46 + length;
      }
      const wanted = hosting.files.concat([hosting.guide]);
      assert.deepStrictEqual(Object.keys(found).sort(), wanted.map(f => hosting.unzipsTo + "/" + f).sort());
      wanted.forEach(f => assert.ok(found[hosting.unzipsTo + "/" + f].equals(fs.readFileSync(path.join(repoRoot, "overlays", n, hosting.folder, f))), f + " differs from the repository"));
    });
  });
  atest("answers or a key left beside the service's files are never published", () => {
    const fake = fs.mkdtempSync(path.join(os.tmpdir(), "host-root-")), dir = path.join(fake, "overlays", "svc");
    ["widget", "dev", "server"].forEach(d => fs.mkdirSync(path.join(dir, d), { recursive: true }));
    fs.writeFileSync(path.join(dir, "widget", "widget.js"), "");
    fs.writeFileSync(path.join(dir, "dev", "index.html"), "");
    fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify({ category: "hosted", hosting: { folder: "server", guide: "README.md", zip: "svc.zip", unzipsTo: "svc", files: ["run.js"] } }));
    fs.writeFileSync(path.join(dir, "server", "run.js"), "// the service");
    fs.writeFileSync(path.join(dir, "server", "README.md"), "# Hosting\n\n## Steps\n\nA <img src=x onerror=alert(1)> [bad](javascript:alert(1)) [away](../private) [good](https://example.com) `<b>`\n");
    ["running-order.json", "state.json", "lie.env"].forEach(f => fs.writeFileSync(path.join(dir, "server", f), "PRIVATE-ANSWER"));
    const out = fs.mkdtempSync(path.join(os.tmpdir(), "host-out-"));
    site.build(out, fake);
    const walk = d => fs.readdirSync(d, { withFileTypes: true }).reduce((all, e) => all.concat(e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]), []);
    walk(out).forEach(f => assert.ok(fs.readFileSync(f).indexOf("PRIVATE-ANSWER") === -1, path.relative(out, f) + " carries something private"));
    const html = fs.readFileSync(path.join(out, "svc", "hosting.html"), "utf8");
    assert.ok(html.indexOf("<img src=x") === -1 && html.indexOf('href="javascript:') === -1 && html.indexOf('href="../private"') === -1, "markup or an unsafe link got through");
    assert.ok(html.indexOf('<a href="https://example.com">good</a>') !== -1 && html.indexOf("<code>&lt;b&gt;</code>") !== -1);
  });
  atest("text from an overlay's package or README is escaped, never run as markup", () => {
    const fake = fs.mkdtempSync(path.join(os.tmpdir(), "site-root-"));
    const dir = path.join(fake, "overlays", "evil");
    ["widget", "dev"].forEach(d => fs.mkdirSync(path.join(dir, d), { recursive: true }));
    fs.writeFileSync(path.join(dir, "widget", "widget.js"), "");
    fs.writeFileSync(path.join(dir, "dev", "index.html"), "");
    fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify({ description: 'A StreamElements custom widget: <img src=x onerror=alert(1)> & "more"' }));
    fs.writeFileSync(path.join(dir, "README.md"), "# <script>alert(1)</script> Overlay\n");
    const out = fs.mkdtempSync(path.join(os.tmpdir(), "site-out-"));
    site.build(out, fake);
    const html = fs.readFileSync(path.join(out, "index.html"), "utf8");
    assert.ok(html.indexOf("<img src=x") === -1 && html.indexOf("<script>alert") === -1, "markup got through");
    assert.ok(html.indexOf("&lt;script&gt;alert(1)&lt;/script&gt;") !== -1 && html.indexOf("&amp; &quot;more&quot;") !== -1, "it was not shown as text");
  });
}

asection("reading what a suite prints");
{
  const capture = require("../../scripts/capture");
  atest("nothing is lost from a suite that ends with process.exit() while the reader is busy", async () => {
    const wanted = capture(process.execPath, ["-e", 'for (let i = 0; i < 3000; i++) console.log("line " + i + " " + "x".repeat(60)); console.log("=== done ==="); process.exit(0);']);
    const until = Date.now() + 1500; while (Date.now() < until) { /* too busy to read anything for a moment */ }
    const r = await wanted;
    assert.strictEqual(r.out.split("\n").length - 1, 3001);
    assert.ok(r.code === 0 && /=== done ===/.test(r.out));
  });
  atest("both streams are kept, with how the command ended", async () => {
    const r = await capture(process.execPath, ["-e", 'console.log("out"); console.error("err"); process.exit(3);']);
    assert.ok(r.code === 3 && /out/.test(r.out) && /err/.test(r.out));
    assert.ok(/ENOENT/.test((await capture("no-such-command-here", [])).out));
  });
}

asection("the pretend clock");
{
  const createClock = require("../shared/clock");
  atest("timers fire in order of when they are due, and only once they are", async () => {
    const c = createClock(), log = [];
    c.setTimeout(() => log.push("b"), 200); c.setTimeout(() => log.push("a"), 100); c.setTimeout(() => log.push("c"), 300);
    await c.advance(150); assert.deepStrictEqual(log, ["a"]);
    await c.advance(100); assert.deepStrictEqual(log, ["a", "b"]);
    await c.advance(100); assert.deepStrictEqual(log, ["a", "b", "c"]);
  });
  atest("an hour passes without a moment really passing", async () => {
    const c = createClock(), began = Date.now();
    await c.advance(3600000);
    assert.ok(Date.now() - began < 200 && c.now() === 1700000000000 + 3600000);
  });
  atest("an interval repeats, and stops when it is cleared", async () => {
    const c = createClock(); let n = 0;
    const id = c.setInterval(() => n++, 500);
    await c.advance(2100); assert.strictEqual(n, 4);
    c.clearInterval(id); await c.advance(5000); assert.strictEqual(n, 4);
  });
  atest("a timer can be cleared before it fires", async () => {
    const c = createClock(); let hit = false;
    c.clearTimeout(c.setTimeout(() => { hit = true; }, 10)); await c.advance(100);
    assert.ok(!hit && c.pending() === 0);
  });
  atest("a timer set by a timer fires in the same stretch of time if it falls due in it", async () => {
    const c = createClock(), log = [];
    c.setTimeout(() => { log.push("first"); c.setTimeout(() => log.push("second"), 50); c.setTimeout(() => log.push("late"), 5000); }, 100);
    await c.advance(200); assert.deepStrictEqual(log, ["first", "second"]);
  });
  atest("promises settle between timers, so an answer that arrives through one can schedule the next", async () => {
    const c = createClock(), log = [];
    c.setTimeout(() => { Promise.resolve().then(() => Promise.resolve()).then(() => { log.push("answered"); c.setTimeout(() => log.push("then"), 10); }); }, 100);
    await c.advance(200); assert.deepStrictEqual(log, ["answered", "then"]);
  });
  atest("a timer sees the time it was due, not the time the stretch ends", async () => {
    const c = createClock(0), seen = [];
    c.setTimeout(() => seen.push(c.now()), 120); c.setTimeout(() => seen.push(c.now()), 340);
    await c.advance(1000); assert.deepStrictEqual(seen, [120, 340]);
  });
  atest("arguments are passed, and equal times keep the order they were set in", async () => {
    const c = createClock(), log = [];
    c.setTimeout((x, y) => log.push(x + y), 10, "a", "b"); c.setTimeout(() => log.push("same time"), 10);
    await c.advance(10); assert.deepStrictEqual(log, ["ab", "same time"]);
  });
  atest("its Date follows the clock, with or without a date given", async () => {
    const c = createClock(5000);
    assert.strictEqual(c.Date.now(), 5000); assert.strictEqual(new c.Date().getTime(), 5000);
    await c.advance(250); assert.strictEqual(new c.Date().getTime(), 5250);
    assert.strictEqual(new c.Date(2026, 0, 1).getFullYear(), 2026);
    assert.ok(new c.Date() instanceof Date);
  });
  atest("a timer that always schedules another is stopped before it can run for ever", async () => {
    const c = createClock(); const again = () => c.setTimeout(again, 0); again();
    await assert.rejects(() => c.advance(10), /keeps scheduling timers/);
  });
}

console.log("\n[the shared helpers]");
{
  const common = fs.readFileSync(path.join(__dirname, "../shared/common.js"), "utf8");
  const START = "  // ---- shared by every overlay in this set ----", END = "  // ---- end of the shared primitives ----\n";
  const block = common.slice(common.indexOf(START), common.indexOf(END) + END.length);
  const drifted = block.replace("Math.max(lo, Math.min(hi, n))", "n");
  const withBlock = body => {
    const dir = tempRepo("counter");
    const p = path.join(dir, "widget/widget.js");
    sync(dir);                       // settle the preset table first, so only the helpers are in question
    fs.writeFileSync(p, fs.readFileSync(p, "utf8").replace("  var PRESETS", body + "  var PRESETS"));
    return { dir, p };
  };
  test("a drifted helper is reported, and an overlay with no block is left alone", () => {
    const { dir, p } = withBlock(drifted);
    assert.ok(sync(dir, { check: true }).changes.some(x => /shared primitives/.test(x)));
    assert.ok(fs.readFileSync(p, "utf8").indexOf(block) === -1);
    assert.ok(!sync(tempRepo("counter"), { check: true }).changes.some(x => /shared primitives/.test(x)));
  });
  test("syncing puts the shared block back, keeps the overlay's own code, and a second run changes nothing", () => {
    const { dir, p } = withBlock(drifted);
    sync(dir);
    const out = fs.readFileSync(p, "utf8");
    assert.ok(out.indexOf(block) > -1 && /var after = 1;/.test(out));
    assert.deepStrictEqual(sync(dir, { check: true }).changes, []);
  });
}

console.log("\n[the settings standard]");
const { checkFields } = require("../src/settings");
const good = { animate: { type: "checkbox", value: true, group: "Look" }, mute: { type: "checkbox", value: false, group: "Sounds" }, cText: { type: "colorpicker", value: "#fff", group: "Custom colours" } };
test("an overlay that follows the standard has no problems", () => assert.deepStrictEqual(checkFields(good), []));
test("an old name for a standard setting is refused, and says what replaced it", () => {
  const p = checkFields({ animations: { type: "checkbox", value: true, group: "Animation" } });
  assert.ok(p.length === 1 && /animations: is the old name for animate/.test(p[0]));
});
test("a standard name with the wrong type or default is refused", () => {
  assert.ok(checkFields({ animate: { type: "dropdown", value: true, group: "x" } }).some(x => /should be a checkbox/.test(x)));
  assert.ok(checkFields({ mute: { type: "checkbox", value: true, group: "x" } }).some(x => /should default to false/.test(x)));
});
test("a second command word is refused, since one command takes verbs", () => assert.ok(checkFields({ lockCommand: { type: "text", group: "Commands" } }).some(x => /second command word/.test(x))));
test("a setting with no group is refused", () => assert.ok(checkFields({ anything: { type: "text" } }).some(x => /not in a group/.test(x))));
test("a documented exception is allowed, and one with no reason, or for a missing setting, is not", () => {
  const f = { debug: { type: "checkbox", value: true, group: "Troubleshooting" } };
  assert.deepStrictEqual(checkFields(f, { debug: "Logging is on until the first real event has been captured." }), []);
  assert.ok(checkFields(f, { debug: "short" }).length >= 1);
  assert.ok(checkFields(good, { debug: "This setting does not exist in the overlay." }).some(x => /no such setting/.test(x)));
});

console.log("\n[syncing a repo]");
function tempRepo(name, kind) {
  const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "kit-")), name);
  fs.mkdirSync(path.join(dir, "widget"), { recursive: true });
  fs.mkdirSync(path.join(dir, "test"), { recursive: true });
  fs.writeFileSync(path.join(dir, "widget/widget.js"), "(function () {\n  \"use strict\";\n  var PRESETS = {\n    old: 1\n  };\n  var after = 1;\n})();\n");
  fs.writeFileSync(path.join(dir, "widget/fields.json"), JSON.stringify({ themePreset: { type: "dropdown", options: { old: "Old" }, value: "glass" } }, null, 2) + "\n");
  fs.writeFileSync(path.join(dir, "test/presets.expected.json"), "{}");
  fs.writeFileSync(path.join(dir, "test/mock.js"), "old mock");
  fs.writeFileSync(path.join(dir, "test/test-widget.js"), 'const EXPECT = {"old": {}};\nconst LABELS = {"old": "Old"};\nok(Object.keys(LABELS).length === 2);\n');
  return dir;
}
test("check mode reports drift and writes nothing", () => {
  const dir = tempRepo("counter");
  const before = fs.readFileSync(path.join(dir, "widget/widget.js"), "utf8");
  const r = sync(dir, { check: true });
  assert.ok(r.changes.length >= 5);
  assert.strictEqual(fs.readFileSync(path.join(dir, "widget/widget.js"), "utf8"), before);
});
test("sync brings a repo in line, keeps the code around the table, and a second run changes nothing", () => {
  const dir = tempRepo("counter");
  sync(dir);
  const widget = fs.readFileSync(path.join(dir, "widget/widget.js"), "utf8");
  assert.ok(widget.indexOf("faegreen:") !== -1 && widget.indexOf("var after = 1;") !== -1 && widget.indexOf("old: 1") === -1);
  assert.strictEqual(Object.keys(JSON.parse(fs.readFileSync(path.join(dir, "widget/fields.json"), "utf8")).themePreset.options).length, 23);
  assert.ok(fs.readFileSync(path.join(dir, "test/test-widget.js"), "utf8").indexOf("=== 23") !== -1);
  assert.strictEqual(fs.readFileSync(path.join(dir, "test/mock.js"), "utf8"), fs.readFileSync(path.join(__dirname, "../shared/mock.js"), "utf8"));
  assert.strictEqual(fs.readFileSync(path.join(dir, "test/clock.js"), "utf8"), fs.readFileSync(path.join(__dirname, "../shared/clock.js"), "utf8"));
  assert.deepStrictEqual(sync(dir, { check: true }).changes, []);
});
test("each kind of overlay is recognised by name", () => {
  assert.strictEqual(sync(tempRepo("rage-bar"), { check: true }).info.kind, "rage");
  assert.strictEqual(sync(tempRepo("spin-wheel"), { check: true }).info.kind, "wheel");
  assert.strictEqual(sync(tempRepo("something-else"), { check: true }).info.kind, "clock");
});
test("a folder with no widget is refused with a clear message", () => {
  assert.throws(() => sync(fs.mkdtempSync(path.join(os.tmpdir(), "empty-")), { check: true }), /No widget\/widget\.js/);
});

asection("Mix It Up");
{
  const MU = require("../shared/mixitup.js"), PK = require("../shared/mixitup-pack.js");
  const repoRoot = path.join(__dirname, "..", "..");
  const names = fs.readdirSync(path.join(repoRoot, "overlays")).filter(n => fs.statSync(path.join(repoRoot, "overlays", n)).isDirectory()).sort();
  // A chat message as Mix It Up really sent it, cut down to the fields that matter. It is the broadcaster saying Hi.
  const real = { MessageID: "207f7eac-498a-4854-98f7-82720f6e9e8a", User: { ID: "05fefeee-40b8-4e98-85f6-bf3805d01c8a", PlatformID: "513147363", Username: "journeyingjordan", DisplayName: "JourneyingJordan", Color: "#E776AC",
    Roles: [100, 900], RolesString: "User, Streamer", DisplayRolesString: "Streamer", PrimaryRoleString: "Streamer", IsSubscriber: false, IsPlatformSubscriber: false,
    PlatformModel: { Color: "#E776AC", NewRoleBadge: { title: "Broadcaster", image_url_2x: "https://static-cdn.jtvnw.net/badges/v1/5527c58c-fb7d-422d-b71b-f309dcb85cc1/2" } } },
    Platform: "Twitch", MessageType: "text", IsHighlightedMessage: false, IsFirstMessage: false, BitsAmount: 0, Message: [{ Type: "Text", Content: "Hi" }] };
  const tr = MU.translate;
  atest("a real Mix It Up chat message becomes the message StreamElements sends, with the broadcaster known as one", () => {
    const e = tr("ChatMessageReceived", real);
    assert.strictEqual(e.listener, "message");
    const d = e.event.data;
    assert.deepStrictEqual([d.text, d.nick, d.displayName, d.userId, d.msgId], ["Hi", "journeyingjordan", "JourneyingJordan", "513147363", "207f7eac-498a-4854-98f7-82720f6e9e8a"]);
    assert.deepStrictEqual(d.badges.map(b => b.type), ["broadcaster"]);
    assert.strictEqual(d.badges[0].url, "https://static-cdn.jtvnw.net/badges/v1/5527c58c-fb7d-422d-b71b-f309dcb85cc1/2");
    assert.strictEqual(d.tags.mod, "1"); assert.strictEqual(d.tags.color, "#E776AC");
  });
  atest("a viewer, a moderator and a subscriber are told apart by their roles", () => {
    const as = (roles, extra) => tr("ChatMessageReceived", { User: Object.assign({ Username: "x", DisplayName: "X", RolesString: roles, DisplayRolesString: roles, PrimaryRoleString: roles }, extra), Message: [{ Type: "Text", Content: "!x" }] }).event.data;
    assert.deepStrictEqual(as("User").badges, []); assert.strictEqual(as("User").tags.mod, "0");
    assert.deepStrictEqual(as("User, Moderator").badges.map(b => b.type), ["moderator"]); assert.strictEqual(as("User, Moderator").tags.mod, "1");
    assert.deepStrictEqual(as("User, Subscriber").badges.map(b => b.type), ["subscriber"]);
    assert.deepStrictEqual(as("User", { IsSubscriber: true }).badges.map(b => b.type), ["subscriber"]);
  });
  atest("a message in parts is joined, and a part that is a picture becomes an emote the chat overlays find by name", () => {
    const m = MU.messageOf([{ Type: "Text", Content: "hello " }, { Type: "Emote", Content: "https://x/k.png", Name: "Kappa" }, { Type: "Text", Content: " there" }]);
    assert.strictEqual(m.text, "hello Kappa there");
    assert.deepStrictEqual([m.emotes[0].name, m.emotes[0].urls["2"]], ["Kappa", "https://x/k.png"]);
    assert.strictEqual(MU.messageOf([{ Type: "Text", Content: "a" }, { Type: "Text", Content: "b" }]).text, "ab");
    assert.strictEqual(MU.messageOf(null).text, "");
  });
  atest("a follow, a raid, bits and a donation become the events the overlays listen for", () => {
    assert.deepStrictEqual(tr("Follow", { User: { DisplayName: "F" } }), { listener: "follower-latest", event: { type: "follower", name: "F" } });
    const r = tr("Raid", { User: { Username: "r" }, ViewerCount: 12 }); assert.deepStrictEqual([r.listener, r.event.name, r.event.amount], ["raid-latest", "r", 12]);
    const b = tr("TwitchBits", { User: { DisplayName: "B" }, Amount: 250, Message: [{ Type: "Text", Content: "cheer" }] }); assert.deepStrictEqual([b.listener, b.event.amount, b.event.message], ["cheer-latest", 250, "cheer"]);
    const d = tr("Donation", { User: { DisplayName: "D" }, Amount: 7.456 }); assert.deepStrictEqual([d.listener, d.event.amount, d.event.name], ["tip-latest", 7.46, "D"]);
  });
  atest("a sub carries its tier, and a gift to a crowd is counted once, as on StreamElements", () => {
    const s1 = tr("Subscription", { User: { DisplayName: "S" }, Tier: "Tier 2", Months: 4 }).event; assert.deepStrictEqual([s1.tier, s1.amount, s1.gifted], ["2000", 4, false]);
    assert.strictEqual(tr("Subscription", { User: { DisplayName: "S" }, Tier: 3 }).event.tier, "3000");
    assert.strictEqual(MU.tierOf("Prime"), "prime"); assert.strictEqual(MU.tierOf(undefined), "1000");
    const bomb = tr("MassSubscriptionGifted", { User: { DisplayName: "G" }, Amount: 10 }).event; assert.ok(bomb.gifted && bomb.bulkGifted && bomb.amount === 10 && bomb.sender === "G");
    const lone = tr("SubscriptionGifted", { User: { DisplayName: "G" }, Receiver: { DisplayName: "R" } }).event; assert.ok(lone.gifted && !lone.bulkGifted && lone.sender === "G" && lone.name === "R" && lone.amount === 1);
  });
  atest("something that is not an event, or is broken, gives nothing and never throws", () => {
    assert.strictEqual(tr("UserBanned", { a: 1 }), null); assert.strictEqual(tr("Follow", null), null); assert.strictEqual(tr("Follow", "x"), null);
    assert.doesNotThrow(() => tr("Raid", {})); assert.doesNotThrow(() => tr("ChatMessageReceived", {}));
    assert.deepStrictEqual(MU.functions.slice().sort(), ["ChatMessageReceived", "Donation", "Follow", "MassSubscriptionGifted", "Raid", "Subscription", "SubscriptionGifted", "TwitchBits"]);
  });
  atest("the settings property is read back exactly, and a placeholder that was never replaced means no settings", () => {
    const text = Buffer.from(JSON.stringify({ title: "Café", n: 3 })).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    assert.deepStrictEqual(MU.readSettings(text), { title: "Café", n: 3 });
    assert.deepStrictEqual(MU.readSettings("{Settings}"), {}); assert.deepStrictEqual(MU.readSettings(""), {}); assert.deepStrictEqual(MU.readSettings("!!!"), {});
    assert.deepStrictEqual(MU.fieldData({ a: 1, b: 2 }, { b: 3 }), { a: 1, b: 3 });
  });
  atest("a packed widget has the shape Mix It Up gave for a Custom widget, with the overlay's code and the settings in a property", () => {
    const fields = { a: { type: "text", value: "x" }, go: { type: "button" }, n: { type: "number", value: 5 } };
    const w = PK.pack({ name: "counter", title: "Chat Counter", html: "<div id=\"r\"></div>", css: ".r{}", js: "var overlay = 1;", adapter: "var adapter = 1;", fields, settings: { a: "y" } });
    assert.strictEqual(w.$type, "MixItUp.Base.Model.Overlay.Widgets.OverlayWidgetV3Model, MixItUp.Base");
    assert.strictEqual(w.Item.$type, "MixItUp.Base.Model.Overlay.OverlayCustomV3Model, MixItUp.Base");
    assert.strictEqual(w.Name, "Chat Counter"); assert.strictEqual(w.Item.Type, 999); assert.strictEqual(w.IsEnabled, true);
    assert.deepStrictEqual(MU.readSettings(w.Item.Properties.Settings), { a: "y" }, "the changed settings ride in the Settings property");
    assert.ok(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-8[0-9a-f]{3}-[0-9a-f]{12}$/.test(w.Item.ID), w.Item.ID);
    assert.strictEqual(w.Item.ID, PK.pack({ name: "counter", html: "", css: "", js: "", adapter: "", fields: {} }).Item.ID, "the same overlay always has the same id");
    assert.notStrictEqual(w.Item.ID, PK.pack({ name: "reminder", html: "", css: "", js: "", adapter: "", fields: {} }).Item.ID);
    assert.ok(w.Item.Javascript.startsWith("window.__miu = ") && w.Item.Javascript.indexOf('"settings":"{Settings}"') !== -1 && w.Item.Javascript.indexOf('"defaults":{"a":"x","n":5}') !== -1, "the defaults travel, the settings are Mix It Up's to fill in, and no button is a setting");
    assert.ok(w.Item.Javascript.indexOf("var adapter = 1;") < w.Item.Javascript.indexOf("var overlay = 1;"), "the adapter comes before the overlay");
    assert.ok(w.Item.HTML.indexOf('id="miu-fill"') !== -1 && w.Item.HTML.indexOf('<div id="r"></div>') !== -1 && /^html, body \{ margin: 0/.test(w.Item.CSS) && w.Item.CSS.indexOf(".r{}") !== -1);
    ["ChatMessages", "Follows", "Raids", "TwitchSubscriptions", "TwitchBits", "Donations"].forEach(k => assert.strictEqual(w.Item[k], true, k + " must be on or Mix It Up never calls it"));
    assert.doesNotThrow(() => JSON.parse(JSON.stringify(w)));
  });
  atest("no overlay's code has one of Mix It Up's own property names in curly brackets, which Mix It Up would replace", () => {
    names.forEach(n => ["widget.html", "widget.css", "widget.js"].forEach(f => {
      const bad = PK.clashes(fs.readFileSync(path.join(repoRoot, "overlays", n, "widget", f), "utf8"));
      assert.deepStrictEqual(bad, [], n + "/" + f + " contains {" + bad.join("}, {") + "}");
    }));
    assert.deepStrictEqual(PK.clashes(fs.readFileSync(path.join(__dirname, "../shared/mixitup.js"), "utf8")), [], "and neither has the adapter");
  });
  const outDir2 = fs.mkdtempSync(path.join(os.tmpdir(), "site-miu-"));
  require("../../scripts/build-site").build(outDir2);
  atest("the site has every overlay packed as a .miuoverlay file for Mix It Up, and the adapter the dev pages pack it with", () => {
    names.forEach(n => {
      const w = JSON.parse(fs.readFileSync(path.join(outDir2, n, n + ".miuoverlay"), "utf8"));
      assert.strictEqual(w.Item.Type, 999, n);
      assert.strictEqual(w.Item.HTML.indexOf(fs.readFileSync(path.join(repoRoot, "overlays", n, "widget", "widget.html"), "utf8")) !== -1, true, n + " does not carry its HTML");
      assert.ok(w.Item.Javascript.indexOf(fs.readFileSync(path.join(repoRoot, "overlays", n, "widget", "widget.js"), "utf8")) !== -1, n + " does not carry its JavaScript");
    });
    assert.strictEqual(fs.readFileSync(path.join(outDir2, "mixitup.js"), "utf8"), fs.readFileSync(path.join(__dirname, "../shared/mixitup.js"), "utf8"));
  });
  atest("no overlay uses anything from StreamElements that the adapter does not provide", () => {
    // Neither StreamElements nor Mix It Up knows of Hype Trains, who is subscribed or what is playing. These are what Stream
    // Machine tells the overlays that show them, and their READMEs say what needs it.
    const fromStreamMachine = { "hype-train": ["hype-train"], "tier3-spotlight": ["tier3-roster"], "unified-bar": ["hype-train", "tier3-roster", "bar-music", "bar-queue", "goal-feed", "goal-bits"], "spot-the-lie": ["lie-state"], "transitions": ["stream-stop"] };
    const provided = ["message", "subscriber-latest", "cheer-latest", "tip-latest", "follower-latest", "raid-latest", "widget-button", "redemption-latest"];
    names.forEach(n => {
      const src = fs.readFileSync(path.join(repoRoot, "overlays", n, "widget", "widget.js"), "utf8");
      (src.match(/SE_API\.[a-zA-Z]+/g) || []).forEach(x => assert.ok(x === "SE_API.store", n + " uses " + x + " which Mix It Up has no equivalent for"));
      (src.match(/\b(?:d|obj)\.detail\.[a-zA-Z]+/g) || []).forEach(x => assert.ok(/(fieldData|listener|event|channel)$/.test(x), n + " reads " + x + " from what StreamElements sends"));
      (src.match(/listener === "([a-z:-]+)"/g) || []).concat(src.match(/case "([a-z:-]+-latest)"/g) || []).forEach(x => {
        const l = /"([^"]+)"/.exec(x)[1]; assert.ok(provided.indexOf(l) !== -1 || (fromStreamMachine[n] || []).indexOf(l) !== -1, n + " listens for " + l);
      });
    });
  });
  atest("the editor buttons and channel point rewards can be run from a Mix It Up command, as functions", () => {
    const fired = [], log = {};
    const el = { id: "", style: {}, textContent: "" };
    const win = { __miu: { name: "counter", defaults: { debug: true }, buttons: [{ field: "btnPlus", label: "Add one" }, { field: "btnReset", label: "Reset" }], settings: "" },
      CustomEvent: class { constructor(t, o) { this.type = t; this.detail = o && o.detail; } }, dispatchEvent(e) { fired.push(e); }, addEventListener() {}, setTimeout(f) { f(); },
      localStorage: { getItem: () => null, setItem() {} }, console: { log() {} },
      document: { readyState: "complete", body: { appendChild(e) { log.box = e; } }, getElementById: id => (id === "miu-log" ? log.box : null), createElement: () => el } };
    win.window = win; vm.createContext(win);
    vm.runInContext(fs.readFileSync(path.join(__dirname, "../shared/mixitup.js"), "utf8"), win);
    const events = () => fired.filter(e => e.type === "onEventReceived").map(e => e.detail);
    win.btnPlus(); win.PressButton("btnReset"); win.PressButton(["btnPlus"]); win.PressButton({ field: "btnReset" }); win.PressButton(); win.PressButton("");
    assert.deepStrictEqual(events().map(e => e.listener + ":" + e.event.field), ["widget-button:btnPlus", "widget-button:btnReset", "widget-button:btnPlus", "widget-button:btnReset"], "each way of naming a button presses it, and nothing presses nothing");
    fired.length = 0; win.Redemption("Hydrate"); win.Redemption({ title: "Stretch", name: "Sam", amount: 200 }); win.Redemption("Posture", "Kit", 50, "now"); win.Redemption("");
    assert.deepStrictEqual(events().map(e => e.listener + ":" + e.event.title), ["redemption-latest:Hydrate", "redemption-latest:Stretch", "redemption-latest:Posture"]);
    assert.deepStrictEqual([events()[1].event.name, events()[1].event.amount, events()[2].event.message], ["Sam", 200, "now"]);
    fired.length = 0; win.Follow({ User: { DisplayName: "F" } });
    assert.ok(log.box && /^Follow: /.test(log.box.textContent), "with debug on, what arrived is shown on the overlay");
    assert.strictEqual(typeof win.UserBanned, "function", "events nothing uses are still functions Mix It Up can call");
    assert.ok(MU.redemption("") === null && MU.redemption(null) === null);
    fired.length = 0; win.TangiaBits(250); win.TangiaBits("1,000", "Ann"); win.TangiaBits({ bits: 40, name: "Bo" }); win.TangiaBits([75, "Cy"]); win.TangiaBits(0); win.TangiaBits("nope"); win.TangiaBits();
    assert.deepStrictEqual(events().map(e => e.listener + ":" + e.event.amount + ":" + e.event.name), ["cheer-latest:250:Tangia", "cheer-latest:1000:Ann", "cheer-latest:40:Bo", "cheer-latest:75:Cy"], "bits from Tangia count as bits, in whichever form the amount arrives, and nothing counts nothing");
    fired.length = 0; win.TangiaBits('{"amount":250,"user":"Test"}'); win.TangiaBits(' {"Amount":"1,500","name":"Ann"} '); win.TangiaBits('{"amount":90,"user":"Cut off'); win.TangiaBits("payload={\"amount\":60}"); win.TangiaBits("$webhookpayload"); win.TangiaBits("$tangiabits"); win.TangiaBits("{}");
    assert.deepStrictEqual(events().map(e => e.event.amount + ":" + e.event.name), ["250:Test", "1500:Ann", "90:Tangia"], "the whole webhook payload, as text, is read, even when it is cut short, and an identifier that was never filled in counts nothing");
    fired.length = 0; win.TangiaBits({ payload: '{"amount":300,"user":"Pat"}' }); win.TangiaBits({ data: "x", json: '{"bits":20}' }); win.TangiaBits({ payload: "$webhookpayload" });
    assert.deepStrictEqual(events().map(e => e.event.amount + ":" + e.event.name), ["300:Pat", "20:Tangia"], "a name and value pair whose value is the payload works too");
  });
  atest("a packed widget lists the buttons of the overlay so commands can run them", () => {
    const fields = { a: { type: "text", value: "x" }, btnOne: { type: "button", label: "Do one" }, btnTwo: { type: "button" } };
    assert.deepStrictEqual(PK.buttonsOf(fields), [{ field: "btnOne", label: "Do one" }, { field: "btnTwo", label: "btnTwo" }]);
    const w = PK.pack({ name: "x", html: "", css: "", js: "", adapter: "", fields, settings: {} });
    assert.ok(w.Item.Javascript.indexOf('"buttons":[{"field":"btnOne","label":"Do one"},{"field":"btnTwo","label":"btnTwo"}]') !== -1);
    names.forEach(n => {
      const f = JSON.parse(fs.readFileSync(path.join(repoRoot, "overlays", n, "widget", "fields.json"), "utf8"));
      const found = PK.buttonsOf(f).map(b => b.field), real = Object.keys(f).filter(k => f[k].type === "button");
      assert.deepStrictEqual(found, real, n + " does not list every button");
      found.forEach(b => assert.ok(/^[A-Za-z_][A-Za-z0-9_]*$/.test(b) && ["Follow", "Raid", "Donation", "Subscription", "TwitchBits", "ChatMessageReceived", "PressButton", "Redemption"].indexOf(b) === -1, n + ": " + b + " cannot be a function name of its own"));
    });
  });
  atest("every button an overlay has is handled by it, so running it from Mix It Up does something", () => {
    names.forEach(n => {
      const f = JSON.parse(fs.readFileSync(path.join(repoRoot, "overlays", n, "widget", "fields.json"), "utf8"));
      const src = fs.readFileSync(path.join(repoRoot, "overlays", n, "widget", "widget.js"), "utf8") + (fs.existsSync(path.join(repoRoot, "overlays", n, "src")) ? fs.readdirSync(path.join(repoRoot, "overlays", n, "src")).map(x => fs.readFileSync(path.join(repoRoot, "overlays", n, "src", x), "utf8")).join("") : "");
      Object.keys(f).filter(k => f[k].type === "button").forEach(k => assert.ok(src.indexOf('"' + k + '"') !== -1 || src.indexOf("'" + k + "'") !== -1 || new RegExp('"' + k.replace(/[A-Z][a-z]+$/, "") ).test(src), n + " has a button " + k + " that its code never mentions"));
    });
  });
  atest("a Data tab from StreamElements goes all the way to a checked widget: used, named when ignored, and read back the same", () => {
    const P = require("../shared/snapshot-panel.js");
    const dir = path.join(repoRoot, "overlays", "stream-goals", "widget"), rd = f => fs.readFileSync(path.join(dir, f), "utf8");
    const fields = JSON.parse(rd("fields.json")), defaults = PK.defaultsOf(fields);
    // A Data tab as StreamElements shows it: this overlay's settings, and some that belong to a different template.
    const data = { eventsLimit: 5, includeFollowers: "yes", fontColor: "rgb(255, 255, 255)", command: "!goals", targetSubs: 10, labelSubs: "Daily Subs", showTitle: false, textSize: 7.25, decoration: "sparkles", decorationCount: 5, usePanelOpacity: true, panelOpacity: 0.7, mute: false };
    const snap = P.parse(JSON.stringify(data, null, 2), "stream-goals");
    assert.ok(snap.dataTab);
    const ignored = Object.keys(snap.fields).filter(k => !fields[k]);
    assert.deepStrictEqual(ignored, ["eventsLimit", "includeFollowers", "fontColor"], "what the overlay does not have is named");
    const sandbox = { window: {}, localStorage: { getItem: () => null, setItem() {} }, location: { search: "" }, btoa: x => Buffer.from(x, "binary").toString("base64"), unescape, encodeURIComponent,
      document: { readyState: "complete", getElementById: () => null, documentElement: { setAttribute() {}, removeAttribute() {}, getAttribute: () => null }, querySelectorAll: () => [] } };
    sandbox.window = sandbox; vm.createContext(sandbox);
    vm.runInContext(fs.readFileSync(path.join(__dirname, "../shared/copy-panel.js"), "utf8"), sandbox);
    // The page's settings after the import: the starting values, with the Data tab's on top, in the shape the page exports.
    const current = {}; Object.keys(fields).forEach(k => { current[k] = Object.assign({}, fields[k]); if (k in snap.fields && fields[k].type !== "button") current[k].value = snap.fields[k]; });
    const changed = JSON.parse(JSON.stringify(sandbox.__changedSettings(current, fields)));
    assert.deepStrictEqual(changed, { labelSubs: "Daily Subs", targetSubs: 10, showTitle: false, textSize: 7.25, decoration: "sparkles", decorationCount: 5, usePanelOpacity: true, panelOpacity: 0.7 }, "only what differs from the starting values travels (" + Object.keys(changed).join(", ") + ")");
    const parts = { name: "stream-goals", title: "Stream Goals", html: rd("widget.html"), css: rd("widget.css"), js: rd("widget.js"), adapter: fs.readFileSync(path.join(__dirname, "../shared/mixitup.js"), "utf8"), fields, settings: changed };
    const widget = PK.pack(parts), checks = PK.check(widget, parts);
    assert.strictEqual(checks.length, 7); checks.forEach(c => assert.ok(c.ok, "check failed: " + c.what));
    assert.deepStrictEqual(PK.settingsOf(widget), changed, "read back from the widget's own property");
    assert.deepStrictEqual(MU.fieldData(defaults, MU.readSettings(widget.Item.Properties.Settings)).targetSubs, 10, "and what the adapter reads is what was set");
  });
  atest("a widget that has lost something is caught by the checks, and nothing is handed over unchecked", () => {
    const fields = { a: { type: "text", value: "x" } };
    const parts = { name: "t", html: "<i></i>", css: ".a{}", js: "var o=1;", adapter: "var ad=1;", fields, settings: { a: "y" } };
    const good = () => PK.pack(parts), failing = w => PK.check(w, parts).filter(c => !c.ok).length;
    assert.strictEqual(failing(good()), 0);
    let w = good(); w.Item.Properties.Settings = ""; assert.ok(failing(w) >= 1, "settings dropped");
    w = good(); w.Item.Properties.Settings = "###"; assert.ok(failing(w) >= 1, "settings garbled");
    w = good(); w.Item.Javascript = w.Item.Javascript.replace("var o=1;", ""); assert.ok(failing(w) >= 1, "overlay code missing");
    w = good(); w.Item.Javascript = w.Item.Javascript.replace("var ad=1;", ""); assert.ok(failing(w) >= 1, "adapter missing");
    w = good(); w.Item.Javascript = w.Item.Javascript.replace('"a":"x"', '"a":"z"'); assert.ok(failing(w) >= 1, "a starting value changed");
    w = good(); w.Item.HTML = ""; assert.ok(failing(w) >= 1, "HTML missing");
    w = good(); w.Item.CSS += " {Width}"; assert.ok(failing(w) >= 1, "a name Mix It Up would replace");
    w = good(); w.Item.ChatMessages = false; assert.ok(failing(w) >= 1, "an event switched off");
    const src = fs.readFileSync(path.join(__dirname, "../shared/copy-panel.js"), "utf8");
    assert.ok(/not handed over/i.test(src) && /\.miuoverlay/.test(src) && /showChecks\(r\)/.test(src), "the panel refuses a widget that fails a check, and downloads a .miuoverlay file");
  });
  atest("the Tangia relay page takes what Tangia passes, finds the amount, and only ever posts to a Mix It Up webhook", () => {
    const R = require("../shared/tangia-relay.js");
    const hook = "https://desktop.api.mixitup.bot/api/webhook/00000000-0000-4000-8000-000000000000?secret=0123456789ABCDEF0123456789ABCDEF";
    const enc = encodeURIComponent(hook);
    const p = R.paramsOf("?bits=250&username=Ann%20B&extra=1", "#hook=" + enc);
    assert.deepStrictEqual([p.bits, p.username, p.extra, R.hookOf(p)], ["250", "Ann B", "1", hook], "parameters from the query and the hash are both read");
    const sent = R.bodyOf(p);
    assert.deepStrictEqual([sent.amount, sent.user, sent.bits, "hook" in sent], ["250", "Ann B", "250", false], "an amount and a user are found, the original fields are kept, and the address is never sent on");
    assert.strictEqual(R.bodyOf({ "Trigger.Price": "1,200", Name: "Bo" }).amount, "1200", "a price with a comma, and a dotted name");
    assert.strictEqual(R.bodyOf({ amount: "40", bits: "999" }).amount, "40", "an amount already given is left as it is");
    assert.strictEqual(R.bodyOf({ nothing: "here" }).amount, undefined, "no amount is made up");
    const late = R.paramsOf("", "#hook=" + enc + "?Trigger.Price=100&Name=Bo");
    assert.deepStrictEqual([R.hookOf(late), late["Trigger.Price"], late.Name], [hook, "100", "Bo"], "parameters added after the hash by something else are still found");
    // Pasted straight in, unencoded, which is how it will be pasted: the ? in the address must not split it.
    const raw = R.paramsOf("?bits=250&username=Test&debug=1", "#hook=" + hook);
    assert.deepStrictEqual([R.hookOf(raw), raw.bits, raw.username, "secret" in raw], [hook, "250", "Test", false], "an unencoded address after #hook= is kept whole");
    const rawQuery = R.paramsOf("?hook=" + hook + "&bits=40", "");
    assert.deepStrictEqual([R.hookOf(rawQuery), rawQuery.bits, "secret" in rawQuery], [hook, "40", false], "and so is one in the query");
    const rawThenMore = R.paramsOf("", "#hook=" + hook + "&Trigger.Price=100&Name=Bo");
    assert.deepStrictEqual([R.hookOf(rawThenMore), rawThenMore["Trigger.Price"], rawThenMore.Name], [hook, "100", "Bo"], "with more parameters added after it");
    ["https://evil.example/api/webhook/x?secret=y", "http://desktop.api.mixitup.bot/api/webhook/x?secret=y", "https://desktop.api.mixitup.bot.evil.example/api/webhook/x?secret=y", "https://desktop.api.mixitup.bot/api/other/x?secret=y", "", undefined].forEach(h =>
      assert.strictEqual(R.hookOf({ hook: h }), "", "refused: " + h));
    const src = fs.readFileSync(path.join(__dirname, "../shared/tangia-relay.js"), "utf8");
    assert.ok(/if \(!debug\) return;/.test(src), "it shows nothing unless asked, because it sits on stream");
    assert.ok(fs.existsSync(path.join(outDir2, "tangia-relay.html")) && fs.existsSync(path.join(outDir2, "tangia-relay.js")), "the site serves it");
    assert.ok(/<script src="tangia-relay\.js">/.test(fs.readFileSync(path.join(outDir2, "tangia-relay.html"), "utf8")));
  });
  atest("the landing page offers Mix It Up beside StreamElements with its own steps, and every dev page can pack a widget", () => {
    const index = fs.readFileSync(path.join(outDir2, "index.html"), "utf8");
    assert.ok(index.indexOf('data-platform="mixitup"') !== -1 && /class="steps miu"/.test(index) && /html:not\(\[data-platform="mixitup"\]\) \.miu/.test(index), "no Mix It Up choice");
    assert.ok(index.indexOf('class="platform"') < index.indexOf("<h1>"), "the switch is not at the top");
    assert.ok(/class="steps se"/.test(index) && /stream-overlays-platform/.test(index), "StreamElements steps or the kept choice are missing");
    assert.ok(/stream-overlays-platform/.test(fs.readFileSync(path.join(__dirname, "../shared/copy-panel.js"), "utf8")), "the dev pages do not share the choice");
    assert.ok(!/streamer\.?bot/i.test(index), "the landing page still mentions Streamer.bot");
    names.forEach(n => {
      const dev = path.join(repoRoot, "overlays", n, "dev");
      assert.ok(fs.readFileSync(path.join(dev, "index.html"), "utf8").indexOf('<script src="mixitup-pack.js"></script>') !== -1, n + " does not load the packer");
      assert.strictEqual(fs.readFileSync(path.join(dev, "mixitup-pack.js"), "utf8"), fs.readFileSync(path.join(__dirname, "../shared/mixitup-pack.js"), "utf8"), n + " has a different packer");
    });
  });
}

later.then(() => {
  console.log("\n=== " + pass + " passed, " + fail + " failed ===");
  process.exit(fail ? 1 : 0);
});
