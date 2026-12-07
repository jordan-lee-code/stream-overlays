/* Copyright (c) 2026 Jordan Lee (https://ko-fi.com/journeyingjordan). Released under the MIT licence: this notice must be kept in copies and substantial portions of the code. See LICENSE. */
/* Checks that no overlay changes size or jumps while it is being used. Each dev page is opened in headless Chromium,
 * in a box a little over half its usual size, every one of its demo controls is pressed twice, and the biggest panel
 * on screen is watched throughout. It has to stay one size, in one place. So do the parts people read, listed in
 * ANCHORS: their height on screen, the size of their text, and the edge or middle they are lined up on.
 *
 *   node scripts/check-steady.js [overlay ...]
 *   STEADY_BOX=1x1 node scripts/check-steady.js       the width and height of the box, as shares of the usual one
 *
 * It needs Node 22 or newer, for its WebSocket, and Chromium or Chrome, and skips with a note where either is missing.
 * CHROMIUM names the browser to use. */
"use strict";
const fs = require("fs"), os = require("os"), path = require("path"), http = require("http");
const { spawn, spawnSync } = require("child_process");

const ROOT = path.join(__dirname, "..");
// The box each overlay is given, as shares of its dev page's usual width and height.
const BOX = (/^([0-9.]+)x([0-9.]+)$/.exec(process.env.STEADY_BOX || "") || [0, 0.55, 0.55]).slice(1, 3).map(Number);
const SLACK = 2;                // pixels of rounding that are not a change
// Overlays with more than one panel, where which is the biggest changes by design: how many boxes may be seen, and why.
const ALLOWED = {
  camera: [2, "the covered window and the open one are two states of the same frame"],
  subathon: [3, "the goals panel appears once there is a goal, below a clock that stays where it is"]
};
// Overlays whose whole job is to move, so there is nothing that should hold still, and why.
const MOVING = {
  transitions: "its curtains, slats and stripes are meant to travel across the screen, and there is no panel behind them"
};
// The headings, clocks, big numbers and totals that have to hold still while everything around them changes.
// The alert box has none: each alert is laid out afresh for its own picture and message, inside a panel that stays one size.
const ANCHORS = {
  "alert-box": [], background: [], "be-right-back": ["br-title", "br-clock"], camera: ["cam-name", "cam-icon", "cam-text"], "chat-feed": ["cf-title"],
  "chat-poll": ["vote-title", "vote-timer", "vote-total"], counter: ["ct-title", "ct-value"], "end-credits": [],
  "giveaway-wheel": ["mode-badge", "entry-count", "open-badge"], "hype-meter": ["hy-title", "hy-name", "hy-num"], "hype-train": ["ht-title"], "tier3-spotlight": ["ts-title"], "unified-bar": [], leaderboard: ["lb-heading"],
  "local-time": ["lt-label", "lt-time", "lt-date"], "now-playing": ["np-title", "np-artist"], "rage-bar": ["rage-title"],
  "recent-activity": ["ac-title", "ac-totals"], "song-queue": ["sq-title"], reminder: ["rm-title"], "rotating-panel": ["rp-title"], "socials-bar": [],
  "spin-wheel": ["mode-badge", "entry-count", "open-badge"], "spot-the-lie": ["vote-title", "vote-timer", "vote-total"],
  "squat-tracker": ["squat-count", "squat-label"], "start-countdown": ["sc-title", "sc-clock"], "stream-goals": ["sg-title"],
  subathon: ["subathon-title", "subathon-clock", "incentive-title"], "sub-goals": ["incentive-title"], "task-list": ["tl-title", "tl-count"]
};
// Demo buttons that change a setting. A card laid out for other settings is allowed to look different, so they are left alone.
const SETTINGS = { "local-time": /^date (on|off)$/i };
// Settings switched on before watching, so that parts which are off to begin with are watched too.
// The break and countdown cards are also given footer lines of very different lengths, changing every few seconds.
const FOOTERS = { messages: "Short one | A much longer footer line, of the kind somebody might well write, to see whether it moves anything above it", messageSeconds: 2 };
const SETUP = { "chat-feed": { showTitle: true }, "local-time": { showDate: true }, "squat-tracker": { label: "squats" }, "be-right-back": FOOTERS, "start-countdown": FOOTERS };
// When a countdown is over, or a break has run long, the headline takes the clock's place and becomes the point of the
// card. That is a different arrangement, so the headline is watched there separately: it has to hold still while it is
// in charge, but is not compared with where it was before.
const HEADLINE_TAKES_OVER = { "be-right-back": ["br-title", "#br-app.late"], "start-countdown": ["sc-title", "#sc-app.live"] };
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png" };

function findChromium() {
  for (const c of [process.env.CHROMIUM, "chromium", "chromium-browser", "google-chrome", "google-chrome-stable"].filter(Boolean)) {
    if (spawnSync(c, ["--version"], { encoding: "utf8" }).status === 0) return c;
  }
  return null;
}

// The overlays folder, served to this machine only, and only the folders a dev page reads.
function serve() {
  const server = http.createServer((req, res) => {
    const m = /^\/([a-z0-9-]+)\/(dev|widget)\/([A-Za-z0-9_.-]*)$/.exec(req.url.split("?")[0]);
    const file = m && path.join(ROOT, "overlays", m[1], m[2], m[3] || "index.html");
    if (!file || /\.\./.test(m[3]) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { "Content-Type": TYPES[path.extname(file)] || "application/octet-stream" });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise(resolve => server.listen(0, "127.0.0.1", () => resolve(server)));
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function browser(chromium) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "steady-"));
  const child = spawn(chromium, ["--headless=new", "--no-sandbox", "--disable-gpu", "--remote-debugging-port=0", "--user-data-dir=" + profile,
    "--host-resolver-rules=MAP storage.ko-fi.com 0.0.0.0", "about:blank"], { stdio: "ignore" });
  const portFile = path.join(profile, "DevToolsActivePort");
  for (let i = 0; i < 150 && !(fs.existsSync(portFile) && fs.readFileSync(portFile, "utf8").includes("\n")); i++) await sleep(100);
  const port = fs.readFileSync(portFile, "utf8").split("\n")[0];
  const tab = await (await fetch("http://127.0.0.1:" + port + "/json/new?about:blank", { method: "PUT" })).json();
  const ws = new WebSocket(tab.webSocketDebuggerUrl);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  let id = 0; const waiting = new Map();
  const send = (method, params) => new Promise(r => { waiting.set(++id, r); ws.send(JSON.stringify({ id, method, params: params || {} })); });
  ws.onmessage = e => {
    const d = JSON.parse(e.data);
    if (d.id && waiting.has(d.id)) waiting.get(d.id)(d.result);
    else if (d.method === "Page.javascriptDialogOpening") send("Page.handleJavaScriptDialog", { accept: true });
  };
  await send("Page.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 1400, height: 900, deviceScaleFactor: 1, mobile: false });
  const run = async expression => (await send("Runtime.evaluate", { expression, returnByValue: true, userGesture: true })).result.value;
  const close = () => { ws.close(); child.kill(); };
  return { send, run, close };
}

// In the page: the biggest painted thing on the stage, which is what a viewer sees as the overlay.
const WATCH = `window.__seen=[];setInterval(function(){var st=document.getElementById("stage");if(!st)return;var s=st.getBoundingClientRect(),best=null,area=0;
[].forEach.call(st.querySelectorAll("*"),function(e){if(e.closest(".w-deco,[hidden]")||/confetti/i.test(e.id+e.className))return;
// a spinning wheel's outline grows and shrinks as it turns, so the disc is judged by the stage that holds it
if(e.tagName==="CANVAS")return;var c=getComputedStyle(e);if(c.visibility==="hidden")return;var o=1;for(var p=e;p&&p!==st;p=p.parentElement)o*=+getComputedStyle(p).opacity;if(o<0.5)return;
if(!(c.backgroundColor!=="rgba(0, 0, 0, 0)"||c.backgroundImage!=="none"||parseFloat(c.borderTopWidth)>0||e.className==="wheel-stage"))return;var r=e.getBoundingClientRect();
var a=e.className==="wheel-stage"?1e9:r.width*r.height;if(r.width>=8&&r.height>=8&&a>area){area=a;best={el:e.id||String(e.className).split(" ")[0],w:r.width,h:r.height,x:r.left-s.left,y:r.top-s.top}}});
if(best)window.__seen.push(best)},50);1`;
const CONTROLS = `[].filter.call(document.querySelectorAll("#controls button"),function(b){return !b.closest("#design-panel,#copy-panel,#snapshot-panel,#all-settings,#look-panel,details")&&!/reset saved|reset state|copy|download|import|mix it up|streamelements|light mode|dark mode|beep/i.test(b.textContent)}).map(function(b,i){b.setAttribute("data-steady",i);return b.textContent.trim()})`;

// In the page: where each anchor is while it can be seen. A place has to last a few samples to count, so that a pop or a
// slide on its way past is not taken for a new place.
// A value written into code for the page, with everything that could end a string or a script spelled out.
const quoted = value => JSON.stringify(value).replace(/[<>\/\u2028\u2029]/g, c => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"));
const watchParts = (ids, takeover) => `window.__parts={};(function(){var last={};setInterval(function(){var st=document.getElementById("stage");if(!st)return;var s=st.getBoundingClientRect();
${quoted(ids)}.forEach(function(id){var e=document.getElementById(id),t=${quoted(takeover||[])};if(!e||e.closest("[hidden]"))return delete last[id];
var key=id===t[0]&&e.closest(t[1])?id+" (taking over)":id;var c=getComputedStyle(e),r=e.getBoundingClientRect();
if(c.visibility==="hidden"||r.width<1||r.height<1||!e.textContent.trim())return delete last[id];var o=1,z=1;for(var p=e;p&&p!==st;p=p.parentElement){var k=getComputedStyle(p);o*=+k.opacity;z*=+k.zoom||1}if(o<0.3)return delete last[id];
var now={words:e.textContent.trim().replace(/[0-9]+/g,"0"),middle:r.top+r.height/2-s.top,text:parseFloat(c.fontSize)*z,left:r.left-s.left,centre:r.left+r.width/2-s.left,right:r.right-s.left},was=last[id];
if(was&&was.key===key&&Object.keys(now).every(function(k){return typeof now[k]==="string"?was.at[k]===now[k]:Math.abs(was.at[k]-now[k])<0.5})){if(++was.n===4)(window.__parts[key]=window.__parts[key]||[]).push(now)}else last[id]={at:now,n:1,key:key}})},50)})();1`;

// What moved: how far an anchor's height ranged, how far it strayed from the steadiest of its left edge, middle and right
// edge, and how much its text size changed while saying the same thing. New words may need a new size to fit.
const range = values => Math.max(...values) - Math.min(...values);
const grouped = (list, key) => Object.values(list.reduce((all, p) => { (all[key(p)] = all[key(p)] || []).push(p); return all; }, {}));
function strayed(places) {
  let down, across, size = 0;
  down = range(places.map(p => p.middle));
  across = Math.min(...["left", "centre", "right"].map(k => range(places.map(p => p[k]))));
  grouped(places, p => p.words).forEach(words => { size = Math.max(size, range(words.map(p => p.text))); });
  const found = [];
  if (down > SLACK + 1) found.push(Math.round(down) + "px up and down");
  if (across > SLACK) found.push(Math.round(across) + "px across");
  if (size > 1) found.push("text by " + Math.round(size * 10) / 10 + "px");
  return found.join(", ");
}

async function watch(page, base, name) {
  const go = async () => { await page.send("Page.navigate", { url: base + name + "/dev/" }); await sleep(2200); };
  await go();
  await page.run("localStorage.clear();1");
  await go();
  await page.run("window.__importFields(" + JSON.stringify(Object.assign({ animate: false }, SETUP[name])) + ");1");
  await sleep(700);
  await page.run(`(function(){var st=document.getElementById("stage"),r=st.getBoundingClientRect();st.style.width=Math.round(r.width*${BOX[0]})+"px";st.style.height=Math.round(r.height*${BOX[1]})+"px";window.dispatchEvent(new Event("resize"));return 1})()`);
  await sleep(1000);
  await page.run(WATCH);
  await page.run(watchParts(ANCHORS[name] || [], HEADLINE_TAKES_OVER[name]));
  await sleep(300);
  const controls = (await page.run(CONTROLS)) || [];
  const live = controls.map((label, i) => i).filter(i => !(SETTINGS[name] && SETTINGS[name].test(controls[i])));
  for (let pass = 0; pass < 2; pass++) {
    for (const i of live) {
      await page.run(`(function(){var b=document.querySelector('[data-steady="${i}"]');if(b)b.click();return 1})()`);
      await sleep(350);
    }
  }
  await sleep(1500);
  const seen = JSON.parse((await page.run("JSON.stringify(window.__seen)")) || "[]");
  const boxes = [];
  seen.forEach(b => {
    if (!boxes.some(k => k.el === b.el && ["w", "h", "x", "y"].every(p => Math.abs(k[p] - b[p]) <= SLACK))) boxes.push(b);
  });
  const parts = JSON.parse((await page.run("JSON.stringify(window.__parts)")) || "{}");
  const moved = Object.keys(parts).map(id => [id, strayed(parts[id])]).filter(m => m[1]);
  return { boxes, moved, unseen: (ANCHORS[name] || []).filter(id => !parts[id]), controls: controls.length, samples: seen.length };
}

(async () => {
  const chromium = findChromium();
  if (!chromium) { console.log("No Chromium or Chrome found, so the steadiness check is skipped. Set CHROMIUM to its path to run it."); return; }
  if (typeof WebSocket !== "function") { console.log("This Node has no WebSocket, so the steadiness check is skipped. It needs Node 22 or newer."); return; }
  const all = fs.readdirSync(path.join(ROOT, "overlays")).filter(n => fs.existsSync(path.join(ROOT, "overlays", n, "dev", "index.html"))).sort();
  const names = process.argv.length > 2 ? process.argv.slice(2) : all;
  const unknown = names.filter(n => all.indexOf(n) === -1);
  if (unknown.length) { console.error("No such overlay, or it has no dev page: " + unknown.join(", ")); process.exit(2); }
  const server = await serve(), base = "http://127.0.0.1:" + server.address().port + "/";
  const page = await browser(chromium);
  let failed = 0;
  for (const name of names) {
    if (MOVING[name]) { console.log(name.padEnd(16) + "moves by design: " + MOVING[name]); continue; }
    const r = await watch(page, base, name);
    const most = ALLOWED[name] ? ALLOWED[name][0] : 1;
    const sized = r.samples > 0 && r.boxes.length <= most;
    const ok = sized && !r.moved.length && !!ANCHORS[name];
    if (!ok) failed++;
    console.log(name.padEnd(16) + (ok ? "holds still" : !r.samples ? "NOTHING SEEN" : !sized ? "CHANGES SIZE" : r.moved.length ? "PARTS MOVE" : "HAS NO ANCHORS") + "  (" + r.controls + " controls)" +
      (sized ? "" : "  " + r.boxes.slice(0, 5).map(b => b.el + " " + Math.round(b.w) + "x" + Math.round(b.h) + " at " + Math.round(b.x) + "," + Math.round(b.y)).join("; ")));
    r.moved.forEach(m => console.log("    " + m[0] + " moved " + m[1]));
    if (r.unseen.length) console.log("    never on screen to be judged: " + r.unseen.join(", "));
  }
  page.close();
  server.close();
  console.log("\n" + (failed ? failed + " of " + names.length + " overlays did not hold still." : "All " + names.length + " overlays hold still."));
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e.stack || e.message); process.exit(1); });
