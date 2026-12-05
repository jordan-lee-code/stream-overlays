/* Copyright (c) 2026 Jordan Lee (https://ko-fi.com/journeyingjordan). Released under the MIT licence: this notice must be kept in copies and substantial portions of the code. See LICENSE. */
/* Builds the website that GitHub Pages serves: a landing page with a card for each overlay, and for
 * each overlay its dev page and its widget files, so someone can set an overlay up in the browser and
 * copy its files into StreamElements without downloading the repository. One more page lists every chat command.
 * Below the overlays the landing page lists the tools: apps that run beside the overlays, such as the song request
 * bot. A tool is a folder under tools/ whose package.json has a `tool` entry, and it gets a page of its own with its
 * README and a zip to download.
 *
 *   node scripts/build-site.js [folder]        (the folder is _site by default)
 *
 * Only what a visitor needs is copied: widget/ and dev/ from each overlay, and one picture for its
 * card. The tests, the docs and the build tooling are left out. An overlay that works alongside a
 * service you run yourself also gets that service's files to download and a page on hosting it. */
"use strict";
const fs = require("fs");
const path = require("path");
const { writeHosting, markdown, zip } = require("./hosting-page");
const { commandsPage, commandsOf } = require("./commands-page");

const KOFI = "https://ko-fi.com/journeyingjordan";

const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

function copyDir(from, to, keep) {
  fs.mkdirSync(to, { recursive: true });
  fs.readdirSync(from, { withFileTypes: true }).forEach(e => {
    if (keep && !keep(e.name)) return;
    const a = path.join(from, e.name), b = path.join(to, e.name);
    if (e.isDirectory()) copyDir(a, b, keep); else fs.copyFileSync(a, b);
  });
}

// What a card says about an overlay: its name from the README's title, its description, and a picture.
function describe(root, name) {
  const dir = path.join(root, "overlays", name);
  const pkg = JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8"));
  let title = name;
  const readme = path.join(dir, "README.md");
  if (fs.existsSync(readme)) {
    const m = /^#\s+(.+?)\s*$/m.exec(fs.readFileSync(readme, "utf8"));
    if (m) title = m[1].replace(/\s+Overlay$/, "");
  }
  const pic = ["docs/card.png"].find(p => fs.existsSync(path.join(dir, p)));
  return { name, title, category: pkg.category || "", description: pkg.description || "", hosting: pkg.hosting || null, picture: pic ? path.join(dir, pic) : null };
}

// The groups the landing page sorts the overlays into, in the order they are shown. Each overlay names its group in its
// package.json as `category`.
const CATEGORIES = [
  { id: "goals", title: "Goals and counters", blurb: "Bars and counters that move as chat subscribes, cheers and tips." },
  { id: "chat", title: "Chat and viewers", blurb: "Things your viewers see, and things they can take part in." },
  { id: "info", title: "On-screen info", blurb: "Small panels for your scene: what is playing, the time, your socials, your camera." },
  { id: "start-end", title: "Stream start and end", blurb: "For the first and the last minutes of a stream." },
  { id: "hosted", title: "Needs your own service", blurb: "These work alongside a separate service that you run yourself, on a computer such as a Raspberry Pi, so they take more setting up than the rest. Automatic reveals also need a public https address for your service." }
];

// ---- tools: apps that sit beside the overlays, each in its own folder under tools/ ----
// A tool's package.json asks for its page and download with a `tool` entry:
//   { "title": "...", "needs": "what you need first", "zip": "name.zip", "unzipsTo": "name" }
// and, optionally, `runs` (a sentence about how it is used, in place of the one about running on your own computer), `serve` (plain files in
// the tool's folder to publish beside its page), and a dev/ folder with an index.html, which is a page of its own for the tool, titled by
// `devTitle`. dev/ is published, and left out of the zip.
// The zip holds every file in the folder except the ones its own .gitignore lists, so a login or a config left beside the
// app is never published, plus package.json, .gitignore and test/, which a visitor has no use for.
function ignoredBy(dir) {
  const file = path.join(dir, ".gitignore");
  const rules = fs.existsSync(file) ? fs.readFileSync(file, "utf8").split(/\r?\n/).map(l => l.trim()).filter(l => l && l[0] !== "#") : [];
  const tests = rules.concat(["package.json", ".gitignore", "test", "dev", "release"]).map(r => {
    const folder = /\/$/.test(r), body = r.replace(/\/$/, "").replace(/^\//, "");
    const re = new RegExp("^" + body.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, "[^/]*") + "$");
    return name => re.test(name);
  });
  return name => tests.some(t => t(name));
}

function filesOf(dir, within) {
  within = within || "";
  const ignored = ignoredBy(dir);
  return fs.readdirSync(path.join(dir, within), { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1)).reduce((all, e) => {
    if (!within && ignored(e.name)) return all;
    const rel = within ? within + "/" + e.name : e.name;
    return all.concat(e.isDirectory() ? filesOf(dir, rel) : [rel]);
  }, []);
}

function describeTool(root, name) {
  const dir = path.join(root, "tools", name);
  const pkg = JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8"));
  const meta = pkg.tool;
  if (!meta) return null;
  let title = meta.title || name;
  const readme = path.join(dir, "README.md");
  const text = fs.existsSync(readme) ? fs.readFileSync(readme, "utf8") : "";
  if (!meta.title) { const m = /^#\s+(.+?)\s*$/m.exec(text); if (m) title = m[1]; }
  const pic = ["docs/card.png", "icon.png"].find(p => fs.existsSync(path.join(dir, p)));
  const serve = (Array.isArray(meta.serve) ? meta.serve : []).filter(f => typeof f === "string" && /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(f) && fs.existsSync(path.join(dir, f)) && fs.statSync(path.join(dir, f)).isFile());
  const dev = fs.existsSync(path.join(dir, "dev", "index.html"));
  return { name, title, description: pkg.description || "", needs: meta.needs || "", zip: meta.zip || name + ".zip", unzipsTo: meta.unzipsTo || name,
    runs: typeof meta.runs === "string" ? meta.runs : "", serve, dev, overlays: meta.overlays === true ? path.join(root, "overlays") : null,
    songbot: meta.songbot === true ? path.join(root, "tools", "song-requests") : null, updates: meta.updates === true, root, devTitle: typeof meta.devTitle === "string" && meta.devTitle ? meta.devTitle : "Open the online tool",
    readme: text.replace(/^#\s+.*\r?\n+/, ""), picture: pic ? path.join(dir, pic) : null, dir };
}

// A tool that serves the overlays itself, as Stream Machine does, takes their widget files with it in its zip, and a few words
// about each so it can list them. Nothing else of an overlay's folder goes in.
function overlayEntries(folder, under) {
  // The code that reads a design file and puts it on an overlay, so that an app's themes behave as the dev pages' profiles do.
  const design = path.join(path.dirname(folder), "kit", "shared", "design-panel.js");
  const shared = fs.existsSync(design) ? [{ name: under + "design-panel.js", data: fs.readFileSync(design) }] : [];
  return shared.concat(fs.readdirSync(folder).sort().filter(n => fs.existsSync(path.join(folder, n, "widget", "fields.json"))).reduce((all, name) => {
    const about = describe(path.dirname(folder), name);
    const words = about.description.replace(/^A StreamElements custom widget(:\s*|\s+(that|which)\s+|\s+)/, "").replace(/^./, c => c.toUpperCase());
    const files = fs.readdirSync(path.join(folder, name, "widget")).sort().map(f => ({ name: under + name + "/widget/" + f, data: fs.readFileSync(path.join(folder, name, "widget", f)) }));
    // An overlay with a small service of its own takes that too, for the app to run.
    const server = path.join(folder, name, "server");
    const services = fs.existsSync(server) ? fs.readdirSync(server).sort().filter(f => /-server\.js$/.test(f)).map(f => ({ name: under + name + "/server/" + f, data: fs.readFileSync(path.join(server, f)) })) : [];
    return all.concat(files, services, { name: under + name + "/overlay.json", data: Buffer.from(JSON.stringify({ title: about.title, description: words, category: about.category }) + "\n") });
  }, []));
}

function toolCardHtml(t) {
  return `
        <li class="card">
          <a class="pic tool" href="tools/${esc(t.name)}/">${t.picture ? `<img src="tools/${esc(t.name)}/card.png" alt="The ${esc(t.title)} icon" loading="lazy">` : ""}</a>
          <h4><a href="tools/${esc(t.name)}/">${esc(t.title)}</a></h4>
          <p>${esc(t.description)}</p>${t.needs ? `
          <p class="needs">You need: ${esc(t.needs)}.</p>` : ""}
          <p class="links"><a class="go" href="tools/${esc(t.name)}/">About it and download</a></p>
        </li>`;
}

function toolPage(t) {
  const body = markdown(t.readme);
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${esc(t.title)}</title>
  <script>
    try { if (localStorage.getItem("stream-overlays-theme") === "light") document.documentElement.setAttribute("data-theme", "light"); } catch (e) {}
  </script>
  <style>
    :root { color-scheme: dark; --bg: #14111c; --text: #e8e3f2; --card: #1f1a2c; --link: #c0abff; --btn: #6a4cb8; --btn-hover: #7d60cc; --rule: #332b4a; }
    html[data-theme="light"] { color-scheme: light; --bg: #f3eefb; --text: #2b2f36; --card: #fff; --link: #5b3fa0; --btn: #5b3fa0; --btn-hover: #46307f; --rule: #d9cff0; }
    * { box-sizing: border-box; }
    body { margin: 0; font-family: "Quicksand", "Segoe UI", system-ui, sans-serif; color: var(--text); background: var(--bg); line-height: 1.6; }
    main { max-width: 780px; margin: 0 auto; padding: 24px 20px 56px; }
    a { color: var(--link); }
    h1 { font-size: 1.9rem; margin: 18px 0 8px; }
    h2 { font-size: 1.3rem; margin: 30px 0 8px; padding-bottom: 6px; border-bottom: 1px solid var(--rule); }
    code { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 0.92em; background: var(--card); border-radius: 5px; padding: 1px 5px; overflow-wrap: break-word; }
    pre { background: var(--card); border: 1px solid var(--rule); border-radius: 10px; padding: 12px 14px; overflow-x: auto; }
    pre code { padding: 0; background: none; overflow-wrap: normal; }
    .wide { overflow-x: auto; }
    table { border-collapse: collapse; width: 100%; }
    th, td { text-align: left; vertical-align: top; padding: 7px 10px; border-bottom: 1px solid var(--rule); }
    .download { background: var(--card); border: 1px solid var(--rule); border-radius: 14px; padding: 16px; margin: 18px 0; }
    .download p { margin: 10px 0 0; }
    a.go { display: inline-block; padding: 8px 16px; border-radius: 999px; background: var(--btn); color: #fff; text-decoration: none; font-weight: 700; }
    a.go:hover, a.go:focus { background: var(--btn-hover); }
  </style>
</head>
<body>
  <main>
    <nav><a href="../../#tools">All overlays and tools</a></nav>
    <h1>${esc(t.title)}</h1>
    <aside class="download"><a class="go" href="${esc(t.zip)}" download>Download ${esc(t.title)}</a>
      <p>A zip file that unzips to a folder called <code>${esc(t.unzipsTo)}</code>.${t.needs ? " You need " + esc(t.needs) + "." : ""} ${t.runs ? esc(t.runs) : "It does not go into StreamElements or Mix It Up, because it runs on your own computer."}</p>${t.dev ? `
      <p><a class="go" href="dev/">${esc(t.devTitle)}</a></p>` : ""}</aside>
${body}
  </main>
</body>
</html>
`;
}

// The newest published version of a tool that updates itself, as a tiny file its app asks first, so a check costs GitHub's request limit
// nothing. The version comes from the build's environment (the Pages workflow reads it from the releases) and is only written when it
// is a plain version number, so the file can never hold anything else. It names no address: the app works those out itself.
function latestFile(t) {
  const version = String(process.env[t.name.toUpperCase().replace(/[^A-Z0-9]/g, "_") + "_LATEST"] || "").trim();
  return /^\d+\.\d+\.\d+$/.test(version) ? JSON.stringify({ version }) + "\n" : null;
}

// Everything that goes into a tool's zip. The website's download and a release are made from this, so the two cannot differ.
function toolEntries(t) {
  const entry = (name, from) => ({ name: t.unzipsTo + "/" + name, data: fs.readFileSync(from), executable: !!(fs.statSync(from).mode & 0o100) });
  let entries = filesOf(t.dir).map(f => entry(f, path.join(t.dir, f)));
  if (t.overlays) entries = entries.concat(overlayEntries(t.overlays, t.unzipsTo + "/overlays/"));
  // The song bot's own code, for a tool that has song requests built in.
  if (t.songbot) entries = entries.concat(["song_requests.py", "updater.py"].map(f => entry("songbot/" + f, path.join(t.songbot, f))));
  if (t.updates) {
    entries.push(entry("LICENSE", path.join(t.root, "LICENSE")));
    // What this version is made of, so that an update can tell which files the new one no longer has.
    const names = entries.map(e => e.name.slice(t.unzipsTo.length + 1)).concat("FILES.txt").sort();
    entries.push({ name: t.unzipsTo + "/FILES.txt", data: Buffer.from(names.join("\n") + "\n") });
  }
  return entries;
}

function writeTool(t, outDir) {
  fs.mkdirSync(outDir, { recursive: true });
  const latest = latestFile(t);
  if (latest) fs.writeFileSync(path.join(outDir, "latest.json"), latest);
  fs.writeFileSync(path.join(outDir, t.zip), zip(toolEntries(t)));
  fs.writeFileSync(path.join(outDir, "index.html"), toolPage(t));
  t.serve.forEach(f => fs.copyFileSync(path.join(t.dir, f), path.join(outDir, f)));
  if (t.dev) copyDir(path.join(t.dir, "dev"), path.join(outDir, "dev"), name => name !== "sync-presets.js");
  if (t.picture) fs.copyFileSync(t.picture, path.join(outDir, "card.png"));
}

function cardHtml(c) {
  return `
        <li class="card">
          <a class="pic" href="${esc(c.name)}/dev/">${c.picture ? `<img src="${esc(c.name)}/card.png" alt="The ${esc(c.title)} overlay" loading="lazy">` : ""}</a>
          <h4><a href="${esc(c.name)}/dev/">${esc(c.title)}</a></h4>
          <p>${esc(c.description.replace(/^A StreamElements custom widget:\s*/i, "").replace(/^./, ch => ch.toUpperCase()))}</p>
          <p class="links"><a class="go" href="${esc(c.name)}/dev/"><span class="se">Set it up and copy it</span><span class="miu">Set it up and copy the widget</span></a>${c.hosting ? ` <a href="${esc(c.name)}/hosting.html">Host the service</a>` : ""}</p>
        </li>`;
}

function landing(cards, tools) {
  tools = tools || [];
  const known = CATEGORIES.map(g => g.id);
  // An overlay with no known category is still shown, under a group of its own at the end, so it can never go missing.
  const groups = CATEGORIES.concat(cards.some(c => known.indexOf(c.category) === -1) ? [{ id: "more", title: "More", blurb: "" }] : []);
  const inGroup = g => cards.filter(c => g.id === "more" ? known.indexOf(c.category) === -1 : c.category === g.id);
  const jump = groups.filter(g => inGroup(g).length).map(g => `<a href="#${g.id}">${esc(g.title)}</a>`).join("");
  const sections = groups.filter(g => inGroup(g).length).map(g => `
    <section id="${g.id}" aria-labelledby="${g.id}-title">
      <h3 id="${g.id}-title">${esc(g.title)}</h3>${g.blurb ? `
      <p class="blurb">${esc(g.blurb)}</p>` : ""}
      <ul class="cards">${inGroup(g).map(cardHtml).join("")}
      </ul>
    </section>`).join("");
  const toolSection = tools.length ? `
    <div class="part" id="tools">
      <h2>Tools</h2>
      <p class="blurb">Apps that run beside your overlays, on your own computer. They are not pasted into StreamElements or Mix It Up, so they work the same whichever you stream with.</p>
      <ul class="cards">${tools.map(toolCardHtml).join("")}
      </ul>
    </div>` : "";
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Stream overlays and tools for StreamElements and Mix It Up</title>
  <meta name="description" content="Free stream overlays for StreamElements and Mix It Up, and tools that run beside them. Set an overlay up in your browser, then copy it across. Nothing to download for the overlays.">
  <script>
    try { if (localStorage.getItem("stream-overlays-theme") === "light") document.documentElement.setAttribute("data-theme", "light"); } catch (e) {}
    /* Which tool the visitor uses. An address ending in ?platform=mixitup, or #mixitup, chooses it, and the choice is kept for the dev pages too. */
    try {
      var asked = /[?&]platform=(streamelements|mixitup)/.exec(location.search) || /^#(streamelements|mixitup)$/.exec(location.hash);
      if (asked) localStorage.setItem("stream-overlays-platform", asked[1]);
      if (localStorage.getItem("stream-overlays-platform") === "mixitup") document.documentElement.setAttribute("data-platform", "mixitup");
    } catch (e) {}
  </script>
  <style>
    /* Dark by default. A visitor who chooses light keeps it, and the dev pages use the same choice. */
    :root { color-scheme: dark; --bg: #14111c; --text: #e8e3f2; --muted: #b3abc6; --card: #1f1a2c; --shadow: 0 2px 12px rgba(0, 0, 0, 0.4); --link: #c0abff; --chip: #2a2340; --chip-text: #e3d9ff; --btn: #6a4cb8; --btn-hover: #7d60cc; --rule: #332b4a; }
    html[data-theme="light"] { color-scheme: light; --bg: #f3eefb; --text: #2b2f36; --muted: #4b4560; --card: #fff; --shadow: 0 2px 10px rgba(60, 40, 90, 0.08); --link: #5b3fa0; --chip: #e6dcf8; --chip-text: #46307f; --btn: #5b3fa0; --btn-hover: #46307f; --rule: #d9cff0; }
    * { box-sizing: border-box; }
    body { margin: 0; font-family: "Quicksand", "Segoe UI", system-ui, sans-serif; color: var(--text); background: var(--bg); line-height: 1.5; }
    header, main, footer { max-width: 1040px; margin: 0 auto; padding: 0 20px; }
    header { padding-top: 40px; position: relative; }
    h1 { margin: 0 0 8px; font-size: 2rem; }
    .lead { max-width: 640px; font-size: 1.05rem; margin: 0 0 20px; }
    ol.steps { max-width: 640px; margin: 0 0 20px; padding-left: 22px; }
    ol.steps li { margin: 4px 0; }
    /* Only what belongs to the chosen tool is shown. StreamElements is the default. */
    html:not([data-platform="mixitup"]) .miu, html[data-platform="mixitup"] .se { display: none !important; }
    .platform { display: inline-flex; margin: 0 0 18px; padding: 3px; border-radius: 999px; background: var(--card); border: 1px solid var(--rule); }
    .platform button { font: inherit; font-weight: 700; font-size: 0.95rem; padding: 6px 18px; border: 0; border-radius: 999px; background: transparent; color: var(--text); cursor: pointer; }
    .platform button[aria-pressed="true"] { background: var(--btn); color: #fff; }
    .platform button:focus-visible { outline: 2px solid var(--link); outline-offset: 2px; }
    #theme { position: absolute; top: 40px; right: 20px; font: inherit; font-size: 0.85rem; padding: 5px 12px; border-radius: 999px; border: 1px solid var(--rule); background: var(--card); color: var(--text); cursor: pointer; }
    #theme:hover, #theme:focus { border-color: var(--link); }
    nav.jump { display: flex; flex-wrap: wrap; gap: 8px; margin: 0 0 8px; }
    nav.jump a { padding: 5px 14px; border-radius: 999px; background: var(--chip); color: var(--chip-text); text-decoration: none; font-weight: 700; font-size: 0.9rem; }
    nav.jump a:hover, nav.jump a:focus { outline: 2px solid var(--link); }
    section { padding-top: 26px; }
    .part > h2 { font-size: 1.7rem; margin: 0 0 4px; }
    section h3 { font-size: 1.4rem; margin: 0 0 2px; padding-bottom: 6px; border-bottom: 1px solid var(--rule); }
    .part { padding-top: 40px; }
    .part > .blurb { margin-top: 4px; }
    .needs { color: var(--muted); }
    .blurb { margin: 8px 0 14px; color: var(--muted); }
    ul.cards { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 18px; }
    .card { background: var(--card); border-radius: 16px; padding: 14px; box-shadow: var(--shadow); display: flex; flex-direction: column; }
    .card .pic { display: block; border-radius: 10px; overflow: hidden; background: linear-gradient(135deg, #3b4a73, #6d4f87 55%, #c9809a); height: 190px; }
    .card img { display: block; width: 100%; height: 100%; object-fit: contain; object-position: center; }
    .card h3, .card h4 { font-size: 1.15rem; margin: 12px 0 4px; }
    .card h3 a, .card h4 a { color: inherit; text-decoration: none; }
    .card .pic.tool { display: flex; align-items: center; justify-content: center; }
    .card .pic.tool img { width: auto; max-width: 50%; max-height: 60%; }
    .card p { margin: 0 0 8px; font-size: 0.95rem; }
    .card .links { margin-top: auto; padding-top: 6px; display: flex; gap: 14px; align-items: center; flex-wrap: wrap; }
    a { color: var(--link); }
    a.go { display: inline-block; padding: 6px 12px; border-radius: 999px; background: var(--btn); color: #fff; text-decoration: none; font-weight: 700; }
    a.go:hover, a.go:focus { background: var(--btn-hover); }
    footer { padding-top: 28px; padding-bottom: 40px; font-size: 0.9rem; }
    footer p { margin: 6px 0; max-width: 760px; }
  </style>
</head>
<body>
  <header>
    <div class="platform" role="group" aria-label="Which tool do you stream with?">
      <button type="button" data-platform="streamelements" aria-pressed="true">StreamElements</button>
      <button type="button" data-platform="mixitup" aria-pressed="false">Mix It Up</button>
    </div>
    <h1>Stream overlays and tools</h1>
    <p class="lead">Free overlays for your stream: goals, chat, polls, a wheel and more, all in the same style presets so they look right together, and tools that run beside them, such as a song request bot. The overlays need nothing downloaded.</p>
    <button id="theme" type="button" aria-label="Switch between dark and light mode"></button>
    <ol class="steps se">
      <li>Pick an overlay below and set it up. The page shows it live, and you can change every setting.</li>
      <li>Press the copy buttons at the top of its page, one for each file.</li>
      <li>In StreamElements, add a Custom Widget to your overlay, open its editor, and paste each file into the tab it names.</li>
    </ol>
    <ol class="steps miu">
      <li>Pick an overlay below and set it up. The page shows it live, and you can change every setting.</li>
      <li>Press <strong>Copy the widget</strong> at the top of its page. In Mix It Up, open Overlay Widgets and bring the widget in, or make a Custom widget and paste the HTML, CSS and JavaScript into it.</li>
      <li>Edit the widget, set Display Option to Single Widget URL, save, and click its link icon to get its address. Put that address in an OBS Browser source, with the size of the box you want.</li>
    </ol>
    <p><a href="commands.html">Every chat command, with examples</a></p>
    <nav class="jump" aria-label="Overlay groups and tools">${jump}${tools.length ? '<a href="#tools">Tools</a>' : ""}</nav>
  </header>
  <main>
    <div class="part" id="overlays">
      <h2>Overlays</h2>${sections}
    </div>${toolSection}
  </main>
  <footer>
    <p>The overlays are free to use under the MIT licence. If these save you time, you can support them on <a href="${KOFI}">Ko-fi</a>.</p>
    <p class="miu">With Mix It Up, each overlay is a Custom widget that Mix It Up shows from its own overlay server, so it needs nothing from this website while you stream. Mix It Up tells a widget about each event by calling a function, and what is in a chat message is known; the other events are read by the names they are likely to have, so a follow, raid, sub, bits or donation that does not show may need one more name added. Its chat commands work from chat, and the buttons in an overlay's StreamElements settings are not there.</p>
    <p>These pages load fonts from Google Fonts and the Ko-fi button from Ko-fi. Your settings stay in your browser. The Chat Feed overlay, when it is on stream, looks up chatters' profile pictures and pronouns on two outside services, and its README says exactly what is sent.</p>
  </footer>
  <script>
    (function () {
      var root = document.documentElement, b = document.getElementById("theme");
      var picks = document.querySelectorAll(".platform button");
      function showPlatform() {
        var now = root.getAttribute("data-platform") || "streamelements";
        Array.prototype.forEach.call(picks, function (p) { p.setAttribute("aria-pressed", String(p.getAttribute("data-platform") === now)); });
      }
      Array.prototype.forEach.call(picks, function (p) {
        p.addEventListener("click", function () {
          var chosen = p.getAttribute("data-platform");
          if (chosen === "streamelements") root.removeAttribute("data-platform"); else root.setAttribute("data-platform", chosen);
          try { localStorage.setItem("stream-overlays-platform", chosen); } catch (e) {}
          showPlatform();
        });
      });
      showPlatform();
      function show() { b.textContent = root.getAttribute("data-theme") === "light" ? "Switch to dark mode" : "Switch to light mode"; }
      b.addEventListener("click", function () {
        var light = root.getAttribute("data-theme") !== "light";
        if (light) root.setAttribute("data-theme", "light"); else root.removeAttribute("data-theme");
        try { localStorage.setItem("stream-overlays-theme", light ? "light" : "dark"); } catch (e) {}
        show();
      });
      show();
    })();
  </script>
</body>
</html>
`;
}

function build(out, root) {
  root = root || path.join(__dirname, "..");
  out = path.resolve(out || path.join(root, "_site"));
  fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(out, { recursive: true });
  const names = fs.readdirSync(path.join(root, "overlays")).filter(n => fs.statSync(path.join(root, "overlays", n)).isDirectory()).sort();
  const cards = [];
  names.forEach(name => {
    const dir = path.join(root, "overlays", name);
    if (!fs.existsSync(path.join(dir, "dev", "index.html")) || !fs.existsSync(path.join(dir, "widget", "widget.js"))) return;
    const card = describe(root, name);
    copyDir(path.join(dir, "widget"), path.join(out, name, "widget"));
    copyDir(path.join(dir, "dev"), path.join(out, name, "dev"));
    if (card.picture) fs.copyFileSync(card.picture, path.join(out, name, "card.png"));
    if (card.hosting) writeHosting(dir, path.join(out, name), card.title, card.hosting);
    cards.push(card);
  });
  const shared = path.join(__dirname, "..", "kit", "shared");
  // Mix It Up: the adapter the dev pages put in front of an overlay when they pack it, and each overlay packed with its defaults.
  fs.copyFileSync(path.join(shared, "mixitup.js"), path.join(out, "mixitup.js"));
  // The page Tangia's Better Alerts can show in a custom iFrame, which sends what Tangia passes it to a Mix It Up webhook.
  fs.copyFileSync(path.join(shared, "tangia-relay.js"), path.join(out, "tangia-relay.js"));
  fs.writeFileSync(path.join(out, "tangia-relay.html"), `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>Tangia to Mix It Up</title>
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex">
  <style>html, body { margin: 0; background: transparent; }</style>
</head>
<body>
<script src="tangia-relay.js"></script>
</body>
</html>
`);
  const pack = require("../kit/shared/mixitup-pack.js"), adapter = fs.readFileSync(path.join(shared, "mixitup.js"), "utf8");
  cards.forEach(c => {
    const w = path.join(root, "overlays", c.name, "widget"), read = f => fs.readFileSync(path.join(w, f), "utf8");
    if (!["widget.html", "widget.css", "fields.json"].every(f => fs.existsSync(path.join(w, f)))) return;
    const widget = pack.pack({ name: c.name, title: c.title, html: read("widget.html"), css: read("widget.css"), js: read("widget.js"), adapter, fields: JSON.parse(read("fields.json")), settings: {} });
    fs.writeFileSync(path.join(out, c.name, c.name + ".miuoverlay"), JSON.stringify(widget));
  });
  // Tools: each folder under tools/ whose package.json has a `tool` entry gets a page and a zip.
  const toolsDir = path.join(root, "tools");
  const tools = !fs.existsSync(toolsDir) ? [] : fs.readdirSync(toolsDir).sort()
    .filter(n => fs.statSync(path.join(toolsDir, n)).isDirectory() && fs.existsSync(path.join(toolsDir, n, "package.json")))
    .map(n => describeTool(root, n)).filter(Boolean);
  tools.forEach(t => writeTool(t, path.join(out, "tools", t.name)));
  fs.writeFileSync(path.join(out, "index.html"), landing(cards, tools));
  // The commands page keeps the overlays in the same order as the groups on the landing page.
  const place = c => { const at = CATEGORIES.findIndex(g => g.id === c.category); return at === -1 ? CATEGORIES.length : at; };
  fs.writeFileSync(path.join(out, "commands.html"), commandsPage(cards.slice().sort((a, b) => place(a) - place(b))
    .map(c => Object.assign({ name: c.name, title: c.title }, commandsOf(path.join(root, "overlays", c.name))))));
  fs.writeFileSync(path.join(out, ".nojekyll"), "");        // serve the files as they are
  return { out, overlays: cards.map(c => c.name), tools: tools.map(t => t.name) };
}

module.exports = { build, landing, describe, describeTool, toolEntries, esc, CATEGORIES };

if (require.main === module) {
  const r = build(process.argv[2]);
  console.log("Built " + r.overlays.length + " overlays and " + r.tools.length + " tools into " + r.out);
}
