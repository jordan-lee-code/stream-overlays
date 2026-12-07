/* Full headless integration test for widget.js.
   Mocks the slice of DOM/canvas/SE the widget needs, then drives it through the
   real onWidgetLoad / onEventReceived events and asserts on observable DOM.
   Covers all three modes (giveaway / forfeits / Truth or...), draws, mod controls,
   goals, theming, persistence, entry toast, and forfeit cross-off. */
const fs = require("fs"), vm = require("vm");
const ROOT = require("path").join(__dirname, "..");
const vclock = require("./clock")();   // time is pretend: timers and the Date the widget reads follow it, so the test never sleeps
const src = fs.readFileSync(ROOT + "/widget/widget.js", "utf8");
const fields = JSON.parse(fs.readFileSync(ROOT + "/widget/fields.json", "utf8"));

// ---- fake clock so spins resolve in one animation frame ----
let clock = 0;
const performance = { now() { const v = clock; clock += 1000; return v; } };

// Every property the widget sets on the canvas context, and every label it draws,
// is recorded so the tests can check the wheel's rim, dividers and names.
const ctxLog = [];
function ctxStub() {
  const noop = () => {};
  let font = "";
  const wide = (t) => String(t).length * 0.6 * parseFloat((/([\d.]+)px/.exec(font) || [0, 10])[1]);   // like real text, wider as it grows
  return new Proxy({}, {
    get: (_, p) => p === "measureText" ? (t) => ({ width: wide(t) })
      : p === "fillText" ? (t) => { ctxLog.push(["fillText", t]); } : noop,
    set: (_, p, v) => { if (p === "font") font = v; ctxLog.push([p, v]); return true; }
  });
}
function makeEl(id) {
  const e = {
    id, textContent: "", hidden: false, width: 0, height: 0, offsetWidth: 0, _theme: null,
    style: { setProperty(k, v) { this[k] = v; } },
    _cls: new Set(),
    classList: {
      _s: null, add(c) { this._s.add(c); }, remove(c) { this._s.delete(c); }, contains(c) { return this._s.has(c); },
      toggle(c, f) { if (f === undefined) { this._s.has(c) ? this._s.delete(c) : this._s.add(c); } else if (f) this._s.add(c); else this._s.delete(c); return this._s.has(c); }
    },
    getContext() { return ctxStub(); }, addEventListener() {}, children: [], className: "", parentNode: null, setAttribute() {},
    get firstChild() { return this.children[0] || null; },
    appendChild(c) { return this.insertBefore(c, null); },
    insertBefore(c, ref) {
      if (c.parentNode) c.parentNode.removeChild(c);
      const at = ref ? this.children.indexOf(ref) : -1;
      if (at === -1) this.children.push(c); else this.children.splice(at, 0, c);
      c.parentNode = this; return c;
    },
    removeChild(c) { const at = this.children.indexOf(c); if (at !== -1) this.children.splice(at, 1); c.parentNode = null; return c; }
  };
  e.classList._s = e._cls; return e;
}
const ids = ["wheel-app", "wheel-frame", "wheel-deco", "wheel-canvas", "confetti-canvas", "idle-message", "mode-badge",
  "entry-count", "open-badge", "goal-wrap", "goal-text", "goal-fill", "winner-overlay",
  "winner-eyebrow", "winner-name", "winner-sub", "entry-timer", "lifelines", "entry-toast", "follow-checks",
  "wheel-font-link", "wheel-layout"];
const elements = {}; ids.forEach(id => elements[id] = makeEl(id));
const document = { getElementById: id => elements[id] || null, createElement: () => makeEl("x"), head: makeEl("head"), body: makeEl("body") };

const listeners = {};
const window = {
  addEventListener(t, fn) { (listeners[t] = listeners[t] || []).push(fn); },
  dispatchEvent(e) { (listeners[e.type] || []).forEach(fn => fn(e)); },
  performance, devicePixelRatio: 1
};
class CustomEvent { constructor(t, i) { this.type = t; this.detail = i && i.detail; } }
const storeData = {};
const SE_API = { store: {
  set(k, v) { storeData[k] = JSON.parse(JSON.stringify(v)); return Promise.resolve(); },
  get(k) { return Promise.resolve(storeData[k] ? JSON.parse(JSON.stringify(storeData[k])) : null); }
} };
const audioLog = [];
class Audio {
  constructor(src) { this.src = src; this.volume = 1; audioLog.push(this); }
  play() { this.played = true; return Promise.resolve(); }
}
const lookups = [];          // every request the widget makes to the pretend DecAPI
let decapi = () => null;     // answers one, or returns null to leave it waiting
class XMLHttpRequest {
  open(method, url) { this.url = url; }
  send() {
    lookups.push(this);
    const reply = decapi(decodeURIComponent(new URL(this.url).pathname.split("/").pop()), this);
    if (reply !== null) vclock.setTimeout(() => this.answer(reply), 1);
  }
  abort() { if (this.status === undefined) { this.aborted = true; this.status = 0; this.responseText = ""; this.onloadend(); } }
  answer(reply) {
    if (this.aborted) return;
    this.status = reply.status === undefined ? 200 : reply.status;
    this.responseText = reply.body === undefined ? String(reply) : reply.body;
    this.onloadend();
  }
}
const sandbox = {
  XMLHttpRequest, window, document, CustomEvent, SE_API, Audio, performance,
  requestAnimationFrame: cb => vclock.setTimeout(() => cb(performance.now()), 1),
  setTimeout: vclock.setTimeout, clearTimeout: vclock.clearTimeout, setInterval: vclock.setInterval, clearInterval: vclock.clearInterval, Date: vclock.Date,
  console, Math, Promise, JSON, parseFloat, parseInt, isNaN, String
};
sandbox.global = sandbox; vm.createContext(sandbox); vm.runInContext(src, sandbox);

const KEY = "spin_wheel_v1";
function fieldData(ov) {
  const fd = {}; Object.keys(fields).forEach(k => { if (fields[k].type !== "button") fd[k] = fields[k].value; });
  return Object.assign(fd, { spinDuration: 100, winnerDisplayDuration: 30, idleSpin: false }, ov || {});
}
let lastFD = {};
function load(ov) {
  ov = ov || {};
  storeData[KEY] = { entries: [], forfeits: [], questions: [], mode: ov.defaultMode || "giveaway", open: true };
  lastFD = fieldData(ov);
  window.dispatchEvent(new CustomEvent("onWidgetLoad", { detail: { fieldData: lastFD } }));
}
function reload() { window.dispatchEvent(new CustomEvent("onWidgetLoad", { detail: { fieldData: lastFD } })); }
async function loadWithFollows(ov, channel) {
  load(ov);
  if (channel !== null) window.dispatchEvent(new CustomEvent("onWidgetLoad", { detail: { fieldData: lastFD, channel: { username: channel || "TheStreamer" } } }));
  await wait(5);
  lookups.length = 0;
}
function chat(text, o) {
  o = o || {}; const badges = [];
  if (o.broadcaster) badges.push({ type: "broadcaster" });
  if (o.mod) badges.push({ type: "moderator" });
  if (o.sub) badges.push({ type: "subscriber" });
  if (o.vip) badges.push({ type: "vip" });
  const data = { text, nick: (o.nick || "viewer").toLowerCase(), displayName: o.nick || "Viewer",
    badges, tags: { mod: o.mod ? "1" : "0", subscriber: o.sub ? "1" : "0" } };
  window.dispatchEvent(new CustomEvent("onEventReceived", { detail: { listener: "message", event: { data } } }));
}
function button(field) { window.dispatchEvent(new CustomEvent("onEventReceived", { detail: { listener: "widget-button", event: { field } } })); }
function event(listener, amount) { window.dispatchEvent(new CustomEvent("onEventReceived", { detail: { listener, event: { amount } } })); }
const wait = ms => vclock.advance(ms);
const app = elements["wheel-app"];
const entryCount = () => elements["entry-count"].textContent;
const winnerName = () => elements["winner-name"].textContent;
const hasCls = c => app.classList.contains(c);

let pass = 0, fail = 0;
function ok(cond, msg) { if (cond) { pass++; console.log("  PASS " + msg); } else { fail++; console.log("  FAIL " + msg); } }

(async () => {
  // A. giveaway entries + dedupe
  console.log("\n[giveaway entries + dedupe]");
  load(); await wait(5);
  chat("!enter", { nick: "Alice" });
  chat("!enter", { nick: "Bob", sub: true });
  chat("!enter", { nick: "Carol" });
  chat("!enter", { nick: "Alice" });
  ok(entryCount() === "3 entries", "three unique entrants, duplicate ignored (" + entryCount() + ")");
  ok(hasCls("state-open") && hasCls("mode-giveaway"), "giveaway mode, entries open");

  // B. permissions
  console.log("\n[permissions]");
  elements["winner-name"].textContent = "\u2014";
  chat("!wheel spin", { nick: "Nobody" });
  await wait(20);
  ok(winnerName() === "\u2014", "non-mod !spin ignored");

  // C. spin + removeWinner
  console.log("\n[spin + removeWinner]");
  chat("!wheel spin", { broadcaster: true });
  await wait(40); ok(winnerName() && winnerName() !== "\u2014", "winner revealed: " + winnerName());
  await wait(850); ok(entryCount() === "2 entries", "winner removed after reveal (" + entryCount() + ")");

  // D. mod controls
  console.log("\n[mod controls]");
  chat("!wheel close", { mod: true }); ok(hasCls("state-closed"), "mod closed entries");
  chat("!enter", { nick: "Dave" }); ok(entryCount() === "2 entries", "entries ignored while closed");
  chat("!wheel open", { mod: true }); chat("!enter", { nick: "Dave" }); ok(entryCount() === "3 entries", "entry after reopen");
  chat("!wheel remove Dave", { mod: true }); ok(entryCount() === "2 entries", "mod removed one");
  chat("!wheel clear", { mod: true }); ok(entryCount() === "0 entries", "mod cleared");

  // E. mod adds entrants
  console.log("\n[mod adds entrants]");
  chat("!wheel add Alice, Bob, Carol", { mod: true }); ok(entryCount() === "3 entries", "mod added three (" + entryCount() + ")");
  chat("!wheel add Alice", { mod: true }); ok(entryCount() === "3 entries", "duplicate manual add ignored");

  // F. forfeits mode add + spin + cross-off (default)
  console.log("\n[forfeits: add, spin, cross-off]");
  load({ defaultMode: "forfeits" }); await wait(5);
  chat("!wheel add forfeit Alpha, Beta, Gamma", { broadcaster: true });
  ok(entryCount() === "3 forfeits" && hasCls("mode-forfeits"), "three forfeits added (" + entryCount() + ")");
  chat("!wheel spin", { broadcaster: true });
  await wait(40); ok(["Alpha", "Beta", "Gamma"].indexOf(winnerName()) >= 0, "forfeit drawn: " + winnerName());
  await wait(850); ok(entryCount() === "2 forfeits", "landed forfeit crossed off by default (" + entryCount() + ")");

  // G. subscriber weighting
  console.log("\n[weighting]");
  load({ subscriberWeight: 5 }); await wait(5);
  chat("!enter", { nick: "Plainviewer" });
  chat("!enter", { nick: "Subby", sub: true });
  await wait(450);
  const saved = storeData[KEY];
  ok(saved.entries.find(e => e.nick === "subby").weight === 5, "subscriber got 5 slots");
  ok(saved.entries.find(e => e.nick === "plainviewer").weight === 1, "non-sub got 1 slot");

  // H. goal auto-spin on each sub
  console.log("\n[goal auto-spin: sub]");
  load({ enableAutoSpin: true, triggerType: "sub" }); await wait(5);
  chat("!enter", { nick: "Ada" }); chat("!enter", { nick: "Bea" });
  elements["winner-name"].textContent = "\u2014";
  event("subscriber-latest", 1);
  await wait(40); ok(winnerName() && winnerName() !== "\u2014", "new sub auto-spun: " + winnerName());
  await wait(850);

  // I. bits goal threshold
  console.log("\n[goal auto-spin: bits threshold]");
  load({ enableAutoSpin: true, triggerType: "bits", threshold: 500 }); await wait(5);
  chat("!enter", { nick: "Cleo" });
  elements["winner-name"].textContent = "\u2014";
  event("cheer-latest", 200); await wait(20); ok(winnerName() === "\u2014", "200 bits below 500, no spin");
  event("cheer-latest", 400); await wait(40); ok(winnerName() !== "\u2014", "crossing bits threshold spun: " + winnerName());
  await wait(850);

  // J. persistence across reload
  console.log("\n[persistence]");
  load(); await wait(5);
  chat("!enter", { nick: "Remembered" });
  await wait(450);
  elements["entry-count"].textContent = "";
  reload(); await wait(10);
  ok(entryCount() === "1 entry", "entrant survived a reload (" + entryCount() + ")");

  // K. multi-winner draw
  console.log("\n[multi-winner draw]");
  load(); await wait(5);
  chat("!wheel add GenerousViewer, Marigold, Sunny, Pebble, Clover", { broadcaster: true });
  chat("!wheel spin 3", { broadcaster: true });
  await wait(40); ok(winnerName() && winnerName() !== "\u2014", "draw 1: " + winnerName());
  await wait(2700); ok(entryCount() === "2 entries", "three distinct winners removed (" + entryCount() + ")");

  // L. recent-winner cooldown
  console.log("\n[winner cooldown]");
  load({ removeWinner: false, winnerCooldown: 1 }); await wait(5);
  chat("!wheel add Ruby, Opal", { broadcaster: true });
  chat("!wheel spin", { broadcaster: true }); await wait(40); const first = winnerName(); await wait(850);
  chat("!wheel spin", { broadcaster: true }); await wait(40); const second = winnerName(); await wait(850);
  ok(first && second && first !== second, "cooldown forced a different winner (" + first + " then " + second + ")");

  // M. reroll
  console.log("\n[reroll]");
  load(); await wait(5);
  chat("!wheel add Ash, Birch, Cedar", { broadcaster: true });
  chat("!wheel spin", { broadcaster: true }); await wait(40); await wait(850);
  ok(entryCount() === "2 entries", "one winner removed before reroll");
  chat("!wheel reroll", { broadcaster: true });
  await wait(40); ok(winnerName() && winnerName() !== "\u2014", "reroll drew again: " + winnerName());
  await wait(850); ok(entryCount() === "2 entries", "reroll restored then removed (" + entryCount() + ")");

  // N. lastwinner re-show
  console.log("\n[last winner re-show]");
  load(); await wait(5);
  chat("!wheel add Fern, Gorse", { broadcaster: true });
  chat("!wheel spin", { broadcaster: true }); await wait(40); const champ = winnerName(); await wait(850);
  elements["winner-name"].textContent = "\u2014";
  chat("!wheel show winner", { mod: true });
  ok(winnerName() === champ, "last winner re-shown: " + winnerName());
  await wait(850);

  // O. entry countdown auto-close
  console.log("\n[entry countdown]");
  load({ entrySeconds: 1 }); await wait(5);
  chat("!wheel close", { mod: true }); chat("!wheel open", { mod: true });
  ok(hasCls("state-open"), "opened with a 1s timer");
  await wait(1300); ok(hasCls("state-closed"), "auto-closed after the countdown");

  // P. Truth or...
  console.log("\n[truth or...]");
  load({ lifelineCount: 1 }); await wait(5);
  chat("!wheel set mode questions", { broadcaster: true });
  chat("!wheel ask What is your biggest fear?", { nick: "GenerousViewer" });
  chat("!wheel ask Best concert ever?", { nick: "Marigold" });
  chat("!wheel ask Weirdest food combo?", { nick: "Sunny" });
  ok(entryCount() === "3 questions" && hasCls("mode-questions"), "three questions (" + entryCount() + ")");
  chat("!wheel spin", { broadcaster: true });
  await wait(40);
  const q1 = winnerName();
  ok(q1 && q1.length > 3, "question revealed: " + q1.slice(0, 24));
  ok(elements["winner-overlay"].hidden === false, "question card stays up");
  ok(elements["lifelines"].hidden === false && elements["lifelines"].textContent.indexOf("♥") >= 0, "lifelines shown");
  chat("!wheel skip", { broadcaster: true });
  await wait(40); ok(entryCount() === "2 questions", "vetoed question removed (" + entryCount() + ")");
  ok(winnerName() !== q1, "fresh question after veto");
  chat("!wheel skip", { broadcaster: true }); await wait(10);
  ok(elements["winner-sub"].textContent.toLowerCase().indexOf("no more skips") >= 0, "veto refused at 0 lifelines");
  ok(entryCount() === "2 questions", "refused veto removed nothing");
  chat("!wheel delete", { mod: true }); await wait(40); ok(entryCount() === "1 question", "mod strike removed one free (" + entryCount() + ")");
  chat("!wheel reset lives", { mod: true }); ok(elements["lifelines"].textContent === "Lifelines ♥", "lifelines reset");
  chat("!wheel set mode giveaway", { broadcaster: true });
  const before = entryCount();
  chat("!wheel ask ignored now", { nick: "Late" });
  ok(entryCount() === before, "!wheel ask ignored outside questions mode");

  // Q. questions persistence
  console.log("\n[questions persistence]");
  load({ defaultMode: "questions" }); await wait(5);
  chat("!wheel ask a remembered question?", { nick: "Echo" });
  await wait(450);
  elements["entry-count"].textContent = "";
  reload(); await wait(10);
  ok(entryCount() === "1 question", "question survived a reload (" + entryCount() + ")");

  // R. theme presets (regression for the rgba colour-format bug)
  console.log("\n[theme presets]");
  load({ themePreset: "cosycabin" }); await wait(5);
  ok(app._theme.accent === "#7C6142", "cosy cabin accent (" + app._theme.accent + ")");
  load({ themePreset: "celestial" }); await wait(5);
  ok(app._theme.accent === "#E8C06B", "switching to celestial changes palette");
  load({ themePreset: "pastelgoth" }); await wait(5);
  ok(app._theme.segs[0] === "#C8B6E2", "pastel goth slices change");
  load({ themePreset: "custom", cAccent: "#123456" }); await wait(5);
  ok(app._theme.accent === "#123456", "custom uses the colour picker");
  load({ themePreset: "pastel", cAccent: "rgba(1,2,3,1)" }); await wait(5);
  ok(app._theme.accent === "#BF684C", "a non-hex colour field does not stop a preset");

  // S. dynamic forfeits add/remove/clear
  console.log("\n[dynamic forfeits]");
  load({ defaultMode: "forfeits" }); await wait(5);
  ok(entryCount() === "0 forfeits", "forfeits start blank (" + entryCount() + ")");
  chat("!wheel add forfeit Karaoke, Pyjama party", { mod: true }); ok(entryCount() === "2 forfeits", "added two (" + entryCount() + ")");
  chat("!wheel add forfeit Karaoke", { mod: true }); ok(entryCount() === "2 forfeits", "duplicate ignored");
  chat("!wheel remove forfeit Karaoke", { mod: true }); ok(entryCount() === "1 forfeit", "removed one (" + entryCount() + ")");
  chat("!wheel clear forfeits", { mod: true }); ok(entryCount() === "0 forfeits", "cleared");

  // T. forfeit auto-spin on cumulative bits (cross-off off, so pool stable)
  console.log("\n[forfeit auto-spin: cumulative bits]");
  load({ defaultMode: "forfeits", enableAutoSpin: true, triggerType: "bits", threshold: 100, triggerCount: "cumulative", forfeitCrossOff: false }); await wait(5);
  chat("!wheel add forfeit Alpha, Beta, Gamma", { broadcaster: true });
  elements["winner-name"].textContent = "\u2014";
  event("cheer-latest", 50); await wait(20); ok(winnerName() === "\u2014", "50 bits below threshold, no spin");
  event("cheer-latest", 60); await wait(40); ok(["Alpha", "Beta", "Gamma"].indexOf(winnerName()) >= 0, "bits threshold spun a forfeit: " + winnerName());
  await wait(850); ok(entryCount() === "3 forfeits", "cross-off off keeps forfeits (" + entryCount() + ")");

  // U. forfeit auto-spin on each donation
  console.log("\n[forfeit auto-spin: each donation]");
  load({ defaultMode: "forfeits", enableAutoSpin: true, triggerType: "tips", threshold: 5, triggerCount: "each" }); await wait(5);
  chat("!wheel add forfeit Alpha, Beta, Gamma", { broadcaster: true });
  elements["winner-name"].textContent = "\u2014";
  event("tip-latest", 3); await wait(20); ok(winnerName() === "\u2014", "donation below threshold, no spin");
  event("tip-latest", 5); await wait(40); ok(winnerName() !== "\u2014", "qualifying donation spun: " + winnerName());
  await wait(850);

  // V. entry toast
  console.log("\n[entry toast]");
  load(); await wait(5);
  chat("!enter", { nick: "GenerousViewer" });
  ok(elements["entry-toast"].hidden === false, "toast shown on entry");
  ok(/GenerousViewer joined/i.test(elements["entry-toast"].textContent), "toast text: " + elements["entry-toast"].textContent);
  load({ showEntryToast: false }); await wait(5);
  elements["entry-toast"].hidden = true;
  chat("!enter", { nick: "Bob" });
  ok(elements["entry-toast"].hidden === true, "no toast when disabled");

  // W. forfeit cross-off off keeps the forfeit
  console.log("\n[forfeit cross-off off]");
  load({ defaultMode: "forfeits", forfeitCrossOff: false }); await wait(5);
  chat("!wheel add forfeit A, B, C, D", { broadcaster: true });
  chat("!wheel spin", { broadcaster: true });
  await wait(40); await wait(850);
  ok(entryCount() === "4 forfeits", "forfeit kept when cross-off off (" + entryCount() + ")");


  // X. the default look matches the rest of the set
  console.log("\n[default look]");
  load(); await wait(5);
  const A = app.style;
  ok(A["--bg"] === "rgba(0, 0, 0, 0.55)" && A["--text"] === "#FFFFFF" && A["--accent"] === "#FFFFFF", "a soft see-through black panel with white text (" + A["--bg"] + ")");
  ok(A["--font"].indexOf("BioRhyme") !== -1 && /family=BioRhyme:wght@200\.\.800/.test(elements["wheel-font-link"].href || ""), "in BioRhyme, with its whole weight range requested");
  ok(A["--seg-a"] === "#FFFFFF" && A["--seg-b"] === "#D9D9D9", "slices in shades of white and grey");
  ok(A["--tail-display"] === "none" && A["--pill-shadow"] === "none" && A["--pill-tilt"] === "0deg" && A["--card-tilt"] === "0deg", "flat: no tails, shadows or tilt");
  ok(A["--c-pill-bg"] === "rgba(0, 0, 0, 0.55)" && A["--c-eyebrow"] === "#111111", "pills in soft black, the winner label in white");
  load({ themePreset: "cosycabin" }); await wait(5);
  ok(A["--accent"] === "#7C6142" && A["--c-pill-bg"] === "#F5ECD6" && A["--c-pill"] === "#57442E" && A["--c-eyebrow-bg"] === "#7C6142" && A["--c-eyebrow"] === "#F5ECD6", "a coloured preset colours each part from its own tones");

  // Y. wording
  console.log("\n[wording]");
  load({ modeGiveawayLabel: "Raffle", entryWord: "name", entriesWord: "names", openLabel: "Come in!", closedLabel: "Shut", toastSuffix: " is in!", idleMessage: "Say hello" }); await wait(5);
  chat("!enter", { nick: "Alice" });
  ok(elements["mode-badge"].textContent === "Raffle" && entryCount() === "1 name" && elements["open-badge"].textContent === "Come in!", "badges and nouns (" + elements["mode-badge"].textContent + ", " + entryCount() + ", " + elements["open-badge"].textContent + ")");
  chat("!enter", { nick: "Bob" });
  ok(entryCount() === "2 names", "plural noun (" + entryCount() + ")");
  // Toasts come one at a time from a queue, so wait for this one to reach the screen.
  for (let i = 0; i < 60 && !/ is in!$/.test(elements["entry-toast"].textContent); i++) await wait(100);
  ok(/ is in!$/.test(elements["entry-toast"].textContent), "joined toast wording (" + elements["entry-toast"].textContent + ")");
  chat("!wheel close", { mod: true });
  ok(elements["open-badge"].textContent === "Shut", "closed badge");
  chat("!wheel clear", { mod: true });
  ok(elements["idle-message"].textContent === "Say hello", "idle message (" + elements["idle-message"].textContent + ")");
  load({ defaultMode: "forfeits", modeForfeitsLabel: "Dares", forfeitWord: "dare", forfeitsWord: "dares", idleForfeitsText: "Nothing yet. {cmd}!" }); await wait(5);
  ok(elements["mode-badge"].textContent === "Dares" && entryCount() === "0 dares", "forfeit badge and noun (" + entryCount() + ")");
  ok(elements["idle-message"].textContent === "Nothing yet. !wheel add forfeit!", "forfeit idle text fills in the command (" + elements["idle-message"].textContent + ")");
  chat("!wheel add forfeit Solo", { broadcaster: true });
  ok(entryCount() === "1 dare", "singular forfeit noun (" + entryCount() + ")");
  load({ defaultMode: "questions", modeQuestionsLabel: "Ask me", questionWord: "ask", questionsWord: "asks", idleQuestionsText: "Send {cmd} now", lifelinesLabel: "Skips", heartFull: "X", heartEmpty: "o", lifelineCount: 3 }); await wait(5);
  ok(elements["mode-badge"].textContent === "Ask me" && entryCount() === "0 asks", "question badge and noun");
  ok(elements["idle-message"].textContent === "Send !wheel ask now", "question idle text (" + elements["idle-message"].textContent + ")");
  ok(elements["lifelines"].textContent === "Skips XXX", "lifelines label and symbols (" + elements["lifelines"].textContent + ")");
  load({ winnerLabel: "Champion", winnerOfLabel: "No. {n} of {total}" }); await wait(5);
  chat("!enter", { nick: "Alice" }); chat("!enter", { nick: "Bob" });
  chat("!wheel spin", { broadcaster: true }); await wait(40);
  ok(elements["winner-eyebrow"].textContent === "Champion", "winner label (" + elements["winner-eyebrow"].textContent + ")");
  await wait(900);
  load({ winnerOfLabel: "No. {n} of {total}", spinDuration: 100 }); await wait(5);
  chat("!enter", { nick: "Alice" }); chat("!enter", { nick: "Bob" }); chat("!enter", { nick: "Cara" });
  chat("!wheel spin 2", { broadcaster: true }); await wait(40);
  ok(/^No\. 1 of 2$/.test(elements["winner-eyebrow"].textContent), "several winners wording (" + elements["winner-eyebrow"].textContent + ")");
  await wait(1500);
  load({ goalSubLabel: "Subs to go", enableAutoSpin: true, triggerType: "sub" }); await wait(5);
  ok(/^Subs to go: /.test(elements["goal-text"].textContent), "goal bar label (" + elements["goal-text"].textContent + ")");
  load({ timerPrefix: "Closing in ", timerSuffix: " secs", entrySeconds: 30 }); await wait(5);
  chat("!wheel open", { mod: true });
  ok(/^Closing in \d+ secs$/.test(elements["entry-timer"].textContent), "entry countdown wording (" + elements["entry-timer"].textContent + ")");

  load({ timerPrefix: "", timerSuffix: "", entrySeconds: 30 }); await wait(5);
  chat("!wheel open", { mod: true });
  ok(/^\d+$/.test(elements["entry-timer"].textContent), "blank countdown words leave just the number (" + elements["entry-timer"].textContent + ")");
  load({ idleMessage: "" }); await wait(5);
  ok(elements["idle-message"].textContent === "", "a blank idle message stays blank instead of bringing the default back (" + JSON.stringify(elements["idle-message"].textContent) + ")");

  // Z. look settings
  console.log("\n[look settings]");
  load({ pillRadius: 20, pillPaddingV: 8, pillPaddingH: 24, pillTilt: 3, toastRadius: 6, toastTilt: -4, cardRadius: 50, cardTilt: 2, cardPaddingV: 20, cardPaddingH: 30,
    cardBorderWidth: 3, goalHeight: 30, hubRing: 10, showTail: true, pillShadow: true, cardShadow: true, wheelShadow: true, textShadow: true }); await wait(5);
  ok(A["--pill-radius"] === "20" && A["--pill-pad-v"] === "8" && A["--pill-pad-h"] === "24" && A["--pill-tilt"] === "3deg", "pill shape (" + A["--pill-radius"] + ")");
  ok(A["--toast-radius"] === "6" && A["--toast-tilt"] === "-4deg" && A["--card-radius"] === "50" && A["--card-tilt"] === "2deg", "toast and card shape");
  ok(A["--card-pad-v"] === "20" && A["--card-pad-h"] === "30" && A["--card-border"] === "3px" && A["--goal-h"] === "30" && A["--hub-ring"] === "10", "card padding, outline, goal bar and hub");
  ok(A["--tail-display"] === "block" && A["--pill-shadow"] !== "none" && A["--card-shadow"] !== "none" && A["--wheel-shadow"] !== "none" && A["--text-shadow"] !== "none", "tails and shadows can be switched on");
  load({ idleScale: 2, idleWeight: "400", toastScale: 1.5, toastWeight: "600", pillScale: 1.2, pillWeight: "500", goalScale: 0.8, goalWeight: "400",
    eyebrowScale: 1.1, eyebrowWeight: "800", eyebrowSpacing: 4, eyebrowUppercase: false, nameScale: 0.7, nameWeight: "700", subScale: 1.3, subWeight: "400",
    lifelineScale: 0.9, lifelineWeight: "600", questionScale: 1.4 }); await wait(5);
  ok(A["--idle-scale"] === "2" && A["--idle-w"] === "400" && A["--toast-scale"] === "1.5" && A["--toast-w"] === "600", "idle and toast text");
  ok(A["--pill-scale"] === "1.2" && A["--pill-w"] === "500" && A["--goal-scale"] === "0.8" && A["--goal-w"] === "400", "pill and goal text");
  ok(A["--eyebrow-scale"] === "1.1" && A["--eyebrow-w"] === "800" && A["--eyebrow-spacing"] === "4" && A["--eyebrow-case"] === "none", "winner label text");
  ok(A["--name-scale"] === "0.7" && A["--name-w"] === "700" && A["--sub-scale"] === "1.3" && A["--sub-w"] === "400", "winner name and line");
  ok(A["--life-scale"] === "0.9" && A["--life-w"] === "600" && A["--question-scale"] === "1.4", "lifelines and questions");
  load({ themePreset: "pastelpink", panelOpacity: 0.3 }); await wait(5); const solidBg = A["--bg"];
  ok(A["--bg"] === solidBg && !/, 0\.3\)$/.test(A["--c-pill-bg"]), "a preset keeps its own opacity unless the box is ticked");
  load({ themePreset: "pastelpink", usePanelOpacity: true, panelOpacity: 0.3 }); await wait(5);
  ok(A["--bg"] === "rgba(255, 227, 236, 0.3)" && /, 0\.3\)$/.test(A["--c-pill-bg"]) && /, 0\.3\)$/.test(A["--c-toast-bg"]) && /, 0\.3\)$/.test(A["--c-card-bg"]), "ticked, the panel, the pills, the toast and the winner card take the Panel opacity (" + A["--c-pill-bg"] + ")");
  load({ themePreset: "custom", colorPanel: "#102030", panelOpacity: 0.8, cText: "#EEEEEE", cAccent: "#FF00AA", colorPointer: "#00FFAA",
    colorPillBg: "#010101", colorPill: "#020202", colorToastBg: "#030303", colorToast: "#040404", colorCardBg: "#050505", colorCard: "#060606",
    colorEyebrowBg: "#070707", colorEyebrow: "#080808", colorIdle: "#090909", colorGoal: "#0A0A0A", colorGoalTrack: "#FFFFFF", goalTrackOpacity: 0.4,
    colorGoalFrom: "#0B0B0B", colorGoalTo: "#0C0C0C", colorHub: "#0D0D0D", colorHubRing: "#0E0E0E", colorSpent: "#0F0F0F", colorBorder: "#111111" }); await wait(5);
  ok(A["--bg"] === "rgba(16, 32, 48, 0.8)" && A["--text"] === "#EEEEEE" && A["--accent"] === "#FF00AA" && A["--pointer"] === "#00FFAA", "Custom panel, text, accent and pointer (" + A["--bg"] + ")");
  ok(A["--c-pill-bg"] === "rgba(1, 1, 1, 0.8)" && A["--c-pill"] === "#020202" && A["--c-toast-bg"] === "rgba(3, 3, 3, 0.8)" && A["--c-toast"] === "#040404", "Custom pill and toast colours (" + A["--c-pill-bg"] + ")");
  ok(A["--c-card-bg"] === "rgba(5, 5, 5, 0.8)" && A["--c-card"] === "#060606" && A["--c-eyebrow-bg"] === "#070707" && A["--c-eyebrow"] === "#080808", "Custom card and label colours");
  ok(A["--c-idle"] === "#090909" && A["--c-goal"] === "#0A0A0A" && A["--c-goal-track"] === "rgba(255, 255, 255, 0.4)" && A["--c-goal-from"] === "#0B0B0B" && A["--c-goal-to"] === "#0C0C0C", "Custom idle and goal colours");
  ok(A["--c-hub"] === "#0D0D0D" && A["--c-hub-ring"] === "#0E0E0E" && A["--c-spent"] === "#0F0F0F" && A["--c-refused"] === "#0F0F0F" && A["--c-border"] === "#111111", "Custom hub, spent and outline colours");
  ok(A["--c-life-bg"] === "rgba(1, 1, 1, 0.8)", "lifelines share the pill colours");
  load({ themePreset: "custom", colorSegA: "#AA0000", colorSegF: "#0000AA" }); await wait(5);
  ok(A["--seg-a"] === "#AA0000" && A["--seg-f"] === "#0000AA", "Custom slice colours");
  load({ themePreset: "celestial", colorPill: "#123123" }); await wait(5);
  ok(A["--c-pill"] !== "#123123", "a preset ignores the custom colours");
  load({ pillRadius: 999, nameScale: 99, idleScale: 0, cardTilt: 99 }); await wait(5);
  ok(A["--pill-radius"] === "60" && A["--name-scale"] === "3" && A["--idle-scale"] === "0.4" && A["--card-tilt"] === "20deg", "silly values are held to sensible limits");

  // AA. the wheel itself, drawn on the canvas
  console.log("\n[wheel drawing]");
  const widths = () => ctxLog.filter(x => x[0] === "lineWidth").map(x => x[1]);
  const fonts = () => ctxLog.filter(x => x[0] === "font").map(x => x[1]);
  load(); await wait(5); ctxLog.length = 0;
  chat("!enter", { nick: "Alice" }); chat("!enter", { nick: "Bob" }); chat("!enter", { nick: "Cara" });
  ok(widths().indexOf(8) !== -1 && widths().indexOf(2) !== -1, "the rim is 8 and the dividers 2 by default (" + widths().slice(-4) + ")");
  ok(fonts().some(f => /^700 /.test(f)) && ctxLog.some(x => x[0] === "fillText" && x[1] === "Alice"), "names are drawn in bold");
  load({ rimWidth: 14, dividerWidth: 5 }); await wait(5); ctxLog.length = 0;
  chat("!enter", { nick: "Alice" }); chat("!enter", { nick: "Bob" });
  ok(widths().indexOf(14) !== -1 && widths().indexOf(5) !== -1 && widths().indexOf(8) === -1, "rim and divider widths are configurable (" + widths().slice(-4) + ")");
  load({ rimWidth: 0, dividerWidth: 0 }); await wait(5); ctxLog.length = 0;
  chat("!enter", { nick: "Alice" }); chat("!enter", { nick: "Bob" });
  ok(widths().length === 0, "and can be switched off (" + widths() + ")");
  load({ outerFrame: false, dividerWidth: 5 }); await wait(5); ctxLog.length = 0;
  chat("!enter", { nick: "Alice" }); chat("!enter", { nick: "Bob" });
  ok(widths().indexOf(8) === -1 && widths().indexOf(5) !== -1, "the outer frame is the rim: unticking it takes the rim away and leaves the dividers (" + widths().slice(-4) + ")");
  load({ outerFrame: true, rimWidth: 11 }); await wait(5); ctxLog.length = 0;
  chat("!enter", { nick: "Alice" }); chat("!enter", { nick: "Bob" });
  ok(widths().indexOf(11) !== -1, "and with it ticked the rim is the thickness you set (" + widths().slice(-4) + ")");
  load({ labelWeight: "400" }); await wait(5); ctxLog.length = 0;
  chat("!enter", { nick: "Alice" }); chat("!enter", { nick: "Bob" });
  ok(fonts().some(f => /^400 /.test(f)) && !fonts().some(f => /^700 /.test(f)), "name boldness is configurable (" + fonts().slice(-1) + ")");
  load({ themePreset: "custom", colorLabelDark: "#010203", colorLabelLight: "#040506" }); await wait(5); ctxLog.length = 0;
  chat("!enter", { nick: "Alice" }); chat("!enter", { nick: "Bob" });
  const fills = ctxLog.filter(x => x[0] === "fillStyle").map(x => x[1]);
  ok(fills.indexOf("#010203") !== -1 || fills.indexOf("#040506") !== -1, "Custom name colours reach the canvas (" + fills.slice(-3) + ")");
  load({ labelScale: 2 }); await wait(5); ctxLog.length = 0;
  chat("!enter", { nick: "Alice" }); chat("!enter", { nick: "Bob" });
  const size = f => parseFloat(String(f).replace(/^\d+ /, ""));
  const big = Math.max.apply(null, fonts().map(size));
  load({ labelScale: 1 }); await wait(5); ctxLog.length = 0;
  chat("!enter", { nick: "Alice" }); chat("!enter", { nick: "Bob" });
  ok(big > Math.max.apply(null, fonts().map(size)), "name size scales (" + big + " against " + Math.max.apply(null, fonts().map(size)) + ")");

  // AB. animation
  console.log("\n[animation]");
  load(); await wait(5);
  ok(!hasCls("no-motion") && A["--toast-s"] === "0.45s" && A["--card-s"] === "0.55s" && A["--goal-s"] === "0.6s" && A["--pulse-s"] === "1s", "on by default, at the original speeds");
  load({ animate: false, toastSeconds: 2, cardSeconds: 1, goalSeconds: 3, pulseSeconds: 0.5 }); await wait(5);
  ok(hasCls("no-motion") && A["--toast-s"] === "2s" && A["--card-s"] === "1s" && A["--goal-s"] === "3s" && A["--pulse-s"] === "0.5s", "the switch and the timings");

  // AC. sounds
  console.log("\n[sounds]");
  const played = () => audioLog.filter(a => a.played).map(a => a.src.replace("data:", ""));
  const clearLog = () => { audioLog.length = 0; };
  const withSounds = (o) => Object.assign({ enterSound: "data:enter", tickSound: "data:tick", winSound: "data:win" }, o || {});
  load(); await wait(5); clearLog();
  chat("!enter", { nick: "Alice" }); chat("!enter", { nick: "Bob" }); chat("!wheel spin", { broadcaster: true }); await wait(60);
  ok(played().length === 0, "no sound plays when none are chosen");
  await wait(900);
  load(withSounds()); await wait(5); clearLog();
  chat("!enter", { nick: "Alice" });
  ok(played().join() === "enter", "joining plays the join sound (" + played() + ")");
  clearLog(); chat("!enter", { nick: "Alice" });
  ok(played().length === 0, "a repeat join is silent (" + played() + ")");
  chat("!enter", { nick: "Bob" }); clearLog();
  chat("!wheel spin", { broadcaster: true }); await wait(60);
  ok(played().indexOf("win") !== -1, "the winner plays the winner sound (" + played().join() + ")");
  await wait(900);
  load(withSounds({ enterSoundVolume: 25 })); await wait(5); clearLog();
  chat("!enter", { nick: "Alice" });
  ok(audioLog[0].volume === 0.25, "each sound has its own volume (" + audioLog[0].volume + ")");
  load(withSounds({ enterSoundVolume: 900 })); await wait(5); clearLog(); chat("!enter", { nick: "Alice" });
  ok(audioLog[0].volume === 1, "held to the 0 to 1 range");
  load(withSounds({ enableSounds: false })); await wait(5); clearLog();
  chat("!enter", { nick: "Alice" });
  ok(played().length === 0, "unticking Play sounds mutes everything");
  load(withSounds()); await wait(5); clearLog();
  button("btnSoundEnter"); button("btnSoundTick"); button("btnSoundWin");
  ok(played().join() === "enter,tick,win", "the test buttons play each sound (" + played() + ")");

  // AD. every field is read
  console.log("\n[every field is read]");
  const keys = Object.keys(fields).filter(k => fields[k].type !== "button");
  const unread = keys.filter(k => src.indexOf("f." + k) === -1);
  ok(unread.length === 0, "every field in fields.json is read by widget.js (unread: " + unread.join(", ") + ")");
  const unhandled = Object.keys(fields).filter(k => fields[k].type === "button" && src.indexOf('"' + k + '"') === -1);
  ok(unhandled.length === 0, "every button is handled (unhandled: " + unhandled.join(", ") + ")");


  // ---- style presets: the same twenty-two, with the same colours, in every overlay
  console.log("\n[style presets]");
  const EXPECT = {"glass": {"text": "#FFFFFF", "accent": "#FFFFFF", "panel": "rgba(0, 0, 0, 0.55)", "font": "BioRhyme"}, "textonly": {"text": "#FFFFFF", "accent": "#FFFFFF", "panel": "rgba(0, 0, 0, 0)", "font": "BioRhyme"}, "frost": {"text": "#1B2130", "accent": "#1B2130", "panel": "rgba(255, 255, 255, 0.72)", "font": "BioRhyme"}, "midnight": {"text": "#E8EEFF", "accent": "#89AFFF", "panel": "rgba(10, 18, 46, 0.72)", "font": "BioRhyme"}, "sunset": {"text": "#FFF1E6", "accent": "#FF9A5A", "panel": "rgba(48, 18, 42, 0.72)", "font": "BioRhyme"}, "forest": {"text": "#EAF7EE", "accent": "#6FD6A0", "panel": "rgba(12, 36, 28, 0.72)", "font": "BioRhyme"}, "ocean": {"text": "#E6F8FF", "accent": "#4CD3E0", "panel": "rgba(6, 36, 50, 0.72)", "font": "BioRhyme"}, "rose": {"text": "#FFE9F1", "accent": "#FF98BE", "panel": "rgba(58, 14, 34, 0.72)", "font": "BioRhyme"}, "neon": {"text": "#FFFFFF", "accent": "#00F0FF", "panel": "rgba(4, 4, 16, 0.82)", "font": "BioRhyme"}, "cosycabin": {"text": "#57442E", "accent": "#7C6142", "panel": "#F5ECD6", "font": "Chicle"}, "pastel": {"text": "#6B4F3A", "accent": "#BF684C", "panel": "#FFF6E9", "font": "Baloo 2"}, "celestial": {"text": "#F3ECFF", "accent": "#E8C06B", "panel": "#2E1A47", "font": "Cinzel"}, "pastelgoth": {"text": "#F2E9F0", "accent": "#C8B6E2", "panel": "#3A3340", "font": "Quicksand"}, "pastelpink": {"text": "#6A2E4B", "accent": "#BF5179", "panel": "#FFE3EC", "font": "Fredoka"}, "pastelsage": {"text": "#2B4636", "accent": "#4A7A5A", "panel": "#DEEBD8", "font": "Fredoka"}, "faegreen": {"text": "#EEF5DA", "accent": "#C9E265", "panel": "#2C4A36", "font": "Almendra"}, "pride": {"text": "#1A1426", "accent": "#1A1426", "panel": "rgba(194, 168, 154, 0.9)", "font": "Fredoka"}, "trans": {"text": "#1A1426", "accent": "#1A1426", "panel": "rgba(185, 201, 225, 0.9)", "font": "Fredoka"}, "bi": {"text": "#FFFFFF", "accent": "#FFFFFF", "panel": "rgba(117, 39, 142, 0.9)", "font": "Fredoka"}, "pan": {"text": "#1A1426", "accent": "#1A1426", "panel": "rgba(181, 142, 132, 0.9)", "font": "Fredoka"}, "enby": {"text": "#1A1426", "accent": "#2D2D2D", "panel": "rgba(212, 202, 192, 0.9)", "font": "Fredoka"}, "lesbian": {"text": "#1A1426", "accent": "#1A1426", "panel": "rgba(232, 167, 169, 0.9)", "font": "Fredoka"}, "ace": {"text": "#1A1426", "accent": "#000000", "panel": "rgba(202, 187, 202, 0.9)", "font": "Fredoka"}};
  const LABELS = {"glass": "Soft black (default)", "textonly": "Text only (no box)", "frost": "Soft white", "midnight": "Midnight blue", "sunset": "Sunset", "forest": "Forest", "ocean": "Ocean", "rose": "Rose", "neon": "Neon", "cosycabin": "Cosy cabin", "pastel": "Cosy summer pastel", "celestial": "Celestial", "pastelgoth": "Pastel goth", "pastelpink": "Pastel pink", "pastelsage": "Pastel sage", "faegreen": "Fae green", "pride": "Rainbow pride", "trans": "Trans pride", "bi": "Bi pride", "pan": "Pan pride", "enby": "Non-binary pride", "lesbian": "Lesbian pride", "ace": "Ace pride", "custom": "Custom (use the colours below)"};
  ok(JSON.stringify(Object.keys(fields.themePreset.options)) === JSON.stringify(Object.keys(LABELS)) && Object.keys(LABELS).length === 24, "the dropdown offers the twenty-two shared presets and Custom, in the shared order");
  ok(Object.keys(LABELS).every(k => fields.themePreset.options[k] === LABELS[k]), "with the shared labels");
  ok(fields.themePreset.value === "glass", "and Soft black is the default");
  for (const key of Object.keys(EXPECT)) {
    load({ themePreset: key }); await wait(5);
    const S2 = elements["wheel-app"].style;
    ok(S2["--text"] === EXPECT[key].text && S2["--accent"] === EXPECT[key].accent && S2["--bg"] === EXPECT[key].panel && S2["--font"].indexOf('"' + EXPECT[key].font + '"') !== -1,
      key + ": panel, text, accent and font match the shared table (" + S2["--text"] + ", " + S2["--accent"] + ")");
  }
  console.log("\n[pride flags]");
  load({ themePreset: "trans" }); await wait(5);
  const FW = elements["wheel-app"].style;
  ok(FW["--flag-img"] === "linear-gradient(135deg, #5BCEFA, #F5A9B8, #FFFFFF, #F5A9B8, #5BCEFA)", "the trans preset puts its flag behind the pills, toast and winner card (" + FW["--flag-img"] + ")");
  ok(FW["--goal-flag"] === "linear-gradient(180deg, #5BCEFA 0% 20%, #F5A9B8 20% 40%, #FFFFFF 40% 60%, #F5A9B8 60% 80%, #5BCEFA 80% 100%)" && FW["--flag-edge"] === "inset 0 0 0 1px rgba(20, 16, 38, 0.38)", "and stripes the goal bar like its flag, outlined so the white stripe keeps its edge");
  load({ themePreset: "glass" }); await wait(5);
  ok(FW["--flag-img"] === "none" && FW["--goal-flag"] === "" && FW["--flag-edge"] === "none", "every other preset keeps its plain panels and its two colour goal bar");
  console.log("\n[decorations]");
  {
    const settle = async o => { await load(o); await wait(5); };
    {
      const host = () => elements["wheel-deco"];
      const layer = () => host().children.find(c => String(c.className).indexOf("w-deco") === 0);
      const items = () => (layer() ? layer().children : []);
      await settle({});
      ok(!layer() && !host().style.isolation, "there are no decorations unless they are asked for (wheel-app)");
      await settle({ decoration: "hearts", decorationCount: 6 });
      ok(items().length === 6 && items().every(i => i.className === "w-di hearts") && host().children[0] === layer() && host().style.isolation === "isolate", "choosing hearts draws six behind the words");
      reload(); await wait(5);
      ok(host().children.filter(c => String(c.className).indexOf("w-deco") === 0).length === 1, "and loading again does not pile them up");
      await settle({ decoration: "mixed", decorationCount: 3 });
      ok(items().map(i => i.className.split(" ")[1]).join() === "sparkles,hearts,stars", "mixed takes sparkles, hearts and stars in turn");
      await settle({ decoration: "stars", decorationCount: 99 }); ok(items().length === 24, "no more than 24");
      await settle({ decoration: "stars", decorationMotion: "drift" }); ok(layer().className === "w-deco drift", "they can drift");
      await settle({ decoration: "stars", animate: false }); ok(layer().className.split(" ").indexOf("still") !== -1, "and with Animate off they stay still");
      await settle({ decoration: "stars", decorationSize: 2 }); ok(layer().style["--w-deco-size"] === 2, "their size is a setting");
      await settle({ decoration: "stars", decorationCount: 7, themePreset: "trans" });
      ok(items().every((i, n) => i.style["--c"].toLowerCase() === ["#5bcefa", "#f5a9b8", "#ffffff", "#f5a9b8", "#5bcefa"][n % 5]), "in a pride preset they take the colours of the flag in turn (" + items().map(i => i.style["--c"]).join(" ") + ")");
      await settle({ decoration: "butterflies", decorationCount: 8, decorationPlacement: "edges" });
      // Where each shape's middle is, measured from the middle of the wheel, with "up" positive.
      const half = () => hasCls("shape-semicircle");
      const middles = () => items().map(i => {
        const x = parseFloat(i.style["--x"]) / 100 * 620 - 310;
        const y = 310 - parseFloat(i.style["--y"]) / 100 * (half() ? 310 : 620);
        return { x, y, r: Math.hypot(x, y), s: Number(i.style["--s"]) };
      });
      ok(items().every(i => i.className === "w-di butterflies"), "the newer shapes work");
      const outside = [];
      for (const wheelShape of ["semicircle", "full"]) for (const decorationPlacement of ["scatter", "edges", "border", "corners", "offset"]) for (const decorationSize of [0.3, 1, 2, 4]) for (const decorationCount of [4, 24]) {
        await settle({ decoration: "stars", wheelShape, decorationPlacement, decorationSize, decorationCount });
        middles().forEach(m => {
          const across = Math.min(150, 30 * decorationSize * m.s);
          if (m.r + across / 2 > 310 - 8 || (half() && m.y - across / 2 < 0)) outside.push([wheelShape, decorationPlacement, decorationSize, Math.round(m.x), Math.round(m.y)].join(" "));
        });
      }
      ok(!outside.length, "every layout, size and shape of wheel keeps the whole of every decoration inside the wheel and its rim (" + outside.slice(0, 3).join("; ") + ")");
      await settle({ decoration: "stars", decorationCount: 12, decorationPlacement: "border" });
      const rim = middles();
      await settle({ decoration: "stars", decorationCount: 12 });
      ok(rim.every(m => m.r > 250 || (m.y < 30)) && middles().some(m => m.r < 220), "on the border they run along the inside of the rim, and scattered they fill the wheel");
      await settle({ decoration: "stars", decorationCount: 4, decorationPlacement: "corners", wheelShape: "full" });
      ok(new Set(middles().map(m => (m.x < 0 ? "l" : "r") + (m.y > 0 ? "t" : "b"))).size === 4, "in the corners of a full wheel, four shapes take one quarter each");
      await settle({ decoration: "stars", decorationCount: 2, decorationPlacement: "offset" });
      ok(middles().length === 2 && middles().every(m => m.x > 0 && m.y > 0), "offset, two shapes sit together on the right");
      await settle({ decoration: "stars", decorationCount: 3, decorationColor: "custom", decorationTint: "#ABCDEF" });
      ok(items().every(i => i.style["--c"] === "#ABCDEF"), "a colour of your own");
      await settle({ decoration: "stars", decorationColor: "text" }); ok(new Set(items().map(i => i.style["--c"])).size === 1, "or the text colour");
      await settle({ decoration: "stars", decorationOpacity: 0.5 }); ok(layer().style["--w-deco-opacity"] === 0.5, "how solid they are is a setting");
      await settle({ decoration: "stars" }); await settle({ decoration: "none" });
      ok(!layer() && !host().style.isolation, "turning them off takes them away");
      await settle({ decoration: "confetti" }); ok(!layer(), "and a shape that does not exist is none");
    }
  }
  console.log("\n[join words and the !spin command]");
  {
    const draw = async (text, o) => { elements["winner-name"].textContent = "none"; chat(text, o || { broadcaster: true }); await wait(40); const won = winnerName(); await wait(5000); return won !== "none"; };
    const settle = async o => { load(o); await wait(5); };
    await settle();
    chat("!enter", { nick: "Ada" }); chat("!JOIN", { nick: "Bea" }); chat("!join please", { nick: "Cy" });
    ok(entryCount() === "3 entries", "!enter and !join both join, in any case and with words after them (" + entryCount() + ")");
    chat("!enter", { nick: "Ada" }); chat("!join", { nick: "Ada" });
    ok(entryCount() === "3 entries", "using both words still gives one entry");
    chat("!entered", { nick: "Dee" }); chat("hello !enter", { nick: "Eve" }); chat("!wheel spin", { nick: "Fay" }); chat("!wheel spin 3", { nick: "Gil" });
    ok(entryCount() === "3 entries", "a longer word, a join word mid-sentence and a viewer's !spin add nobody");
    ok(!(await draw("!wheel spin", { nick: "Fay" })), "and a viewer's !spin draws nothing");
    ok(!(await draw("!wheel go")) && !(await draw("!wheel please")), "!wheel go and !spin with other words draw nothing");
    chat("!enter", { nick: "Streamer", broadcaster: true });
    ok(entryCount() === "4 entries", "the broadcaster joins with !enter, and it draws nothing");
    ok(await draw("!wheel spin", { mod: true }), "a moderator's !spin draws");
    ok(entryCount() === "3 entries", "one winner drawn");
    chat("!wheel spin 2", { broadcaster: true }); await wait(20000);
    ok(entryCount() === "1 entry", "!wheel 2 draws two (" + entryCount() + ")");

    await settle({ whoCanSpin: "broadcaster" });
    chat("!enter", { nick: "Ada" });
    ok(!(await draw("!wheel spin", { mod: true })) && (await draw("!wheel spin")), "where only the broadcaster may spin, a moderator's !spin does nothing");

    await settle({ enterCommand: " !Raffle,!me " });
    chat("!raffle", { nick: "Ada" }); chat("!me", { nick: "Bea" }); chat("!enter", { nick: "Cy" });
    ok(entryCount() === "2 entries" && elements["idle-message"].textContent.indexOf("!raffle") !== -1, "the join words are a setting, and the empty wheel names the first");
    await settle({ enterCommand: "" });
    chat("!join", { nick: "Ada" });
    ok(entryCount() === "1 entry" && elements["idle-message"].textContent === "Type !enter to join \u2600\ufe0f", "left blank, they are !enter and !join (" + elements["idle-message"].textContent + ")");

    await settle({ defaultMode: "questions", lifelineCount: 2 });
    chat("!enter", { nick: "Ada" });
    ok(entryCount() === "0 questions", "a join word does nothing outside giveaway mode");
    ["one?", "two?", "three?"].forEach((q, i) => chat("!wheel ask question " + q, { nick: "Q" + i }));
    chat("!wheel spin", { broadcaster: true }); await wait(40);
    const lives = () => elements["lifelines"].textContent;
    const full = lives();
    chat("!wheel skip", { broadcaster: true }); await wait(5000);
    ok(lives() !== full, "!wheel skip spends a lifeline");
    chat("!wheel lives", { broadcaster: true });
    ok(lives() !== full, "!wheel lives on its own changes nothing");
    chat("!wheel reset lives", { broadcaster: true });
    ok(lives() === full, "!wheel lives reset restores them");
  }

  console.log("\n[long names on the wheel]");
  {
    // every name drawn, with the size of the font it was drawn in
    const drawn = () => { let font = ""; const out = {}; ctxLog.forEach(([k, v]) => { if (k === "font") font = v; if (k === "fillText") out[v] = parseFloat(/([\d.]+)px/.exec(font)[1]); }); return out; };
    const show = async (names, ov) => { load(ov); await wait(5); ctxLog.length = 0; names.forEach(n => chat("!enter", { nick: n })); return drawn(); };
    const ROOM = 304 - 18 - 304 * 0.17, fits = (name, px) => name.length * 0.6 * px <= ROOM;
    let d = await show(["Ann", "JourneyingJordan"]);
    ok(d.Ann === 30, "a short name keeps its usual size (" + d.Ann + ")");
    ok(d.JourneyingJordan < 30 && fits("JourneyingJordan", d.JourneyingJordan), "a long one is made smaller and shown whole (" + JSON.stringify(d) + ")");
    ok(!fits("JourneyingJordan", d.JourneyingJordan + 1), "and no smaller than it needs to be");
    const longest = "abcdefghijklmnopqrstuvwxy";
    d = await show(["Ann", longest]);
    ok(d[longest] >= 11 && fits(longest, d[longest]), "even the longest Twitch name, 25 letters, is shown whole (" + d[longest] + ")");
    const huge = new Array(61).join("m");
    d = await show(["Ann", huge]);
    const cut = Object.keys(d).filter(k => k.indexOf("m") === 0)[0];
    ok(d[cut] === 11 && /\u2026$/.test(cut) && fits(cut, 11), "only a name that would be too small to read is cut short, at the smallest size (" + cut.length + " letters at " + d[cut] + ")");
    d = await show(["Ann", "JourneyingJordan"], { labelScale: 2 });
    ok(fits("JourneyingJordan", d.JourneyingJordan), "a bigger name size setting still never cuts a name that could fit");
  }

  console.log("\n[fitting the box]");
  {
    const box = elements["wheel-app"], frame = elements["wheel-frame"];
    Object.assign(box, { clientWidth: 326, clientHeight: 800 }); Object.assign(frame, { offsetWidth: 652, offsetHeight: 400 });
    const scale = () => Number((/scale\(([\d.]+)\)/.exec(frame.style.transform || "") || [])[1]);
    load(); await wait(5);
    ok(scale() === 0.5, "in a narrow box the whole wheel shrinks to its width (" + scale() + ")");
    Object.assign(box, { clientWidth: 1920, clientHeight: 200 }); load(); await wait(5);
    ok(scale() === 0.5, "in a short one, to its height (" + scale() + ")");
    Object.assign(box, { clientWidth: 1304, clientHeight: 900 }); load(); await wait(5);
    ok(scale() === 2, "and in a big one it grows (" + scale() + ")");
    ok(elements["wheel-canvas"].width === 1240, "drawn with more pixels so it stays sharp (" + elements["wheel-canvas"].width + ")");
    Object.assign(box, { clientWidth: 326, clientHeight: 800 }); load(); await wait(5);
    ok(elements["wheel-canvas"].width === 620, "and fewer again when it shrinks");
    const outer = () => frame.style["--outer"];
    load(); await wait(5);
    ok(outer() === "0px", "there is no extra outer padding unless asked for (" + outer() + ")");
    load({ wheelPadding: 40 }); await wait(5);
    ok(outer() === "40px", "the Outer padding setting puts space round the whole wheel (" + outer() + ")");
    load({ wheelPadding: 5000 }); await wait(5);
    ok(outer() === "200px", "up to a limit");
    load(); await wait(5);
    Object.assign(box, { clientWidth: 1304, clientHeight: 400 }); load(); await wait(5);
    frame.offsetHeight = 500; chat("!enter", { nick: "Taller" }); await wait(5);
    ok(scale() === 0.8, "when what is in it grows taller, it refits without waiting to be told of the new size (" + scale() + ")");
    frame.offsetHeight = 400;
    ["clientWidth", "clientHeight"].forEach(k => delete box[k]); ["offsetWidth", "offsetHeight"].forEach(k => { frame[k] = 0; });
  }

  console.log("\n[followers and subscribers only]");
  {
    const secs = (y, m, d, h, min) => String(Math.floor(new Date(y, m - 1, d, h || 0, min || 0).getTime() / 1000));
    const since = { early: secs(2026, 3, 2), lastminute: secs(2026, 11, 29, 23, 59), toolate: secs(2026, 11, 30), subearly: secs(2025, 1, 1), sublate: secs(2026, 12, 4) };
    const dec = nick => since[nick] || nick + " does not follow thestreamer";
    const toasts = [];
    let toastText = "";
    Object.defineProperty(elements["entry-toast"], "textContent", { get: () => toastText, set: v => { toastText = v; toasts.push(v); }, configurable: true });
    const warned = () => toasts.some(v => /Can't check follows/.test(v));
    const enter = async (nick, o) => { chat("!enter", Object.assign({ nick }, o || {})); await wait(10); };
    decapi = dec;

    await loadWithFollows({});
    await enter("stranger");
    ok(entryCount() === "1 entry" && lookups.length === 0, "with both settings off, anyone gets in and nothing is looked up");

    await loadWithFollows({ followersOnly: true, decapiToken: "tok&en" });
    await enter("Early"); await enter("stranger");
    ok(entryCount() === "1 entry", "a follower gets in and someone who does not follow stays out (" + entryCount() + ")");
    ok(lookups[0].url === "https://decapi.me/twitch/followed/thestreamer/early?format=U&token=tok%26en" && lookups[0].timeout === 45000, "the lookup names the channel and the chatter, asks for a plain time, and escapes the token (" + lookups[0].url + ")");
    lookups.length = 0;
    await enter("subber", { sub: true });
    ok(entryCount() === "2 entries" && lookups.length === 0, "a subscriber gets in on their badge, with no lookup");
    await enter("streamer", { broadcaster: true });
    ok(entryCount() === "3 entries" && lookups.length === 0, "so does the broadcaster, who cannot follow themself");
    await enter("Early"); await enter("stranger");
    ok(entryCount() === "3 entries" && lookups.length === 0, "asking again straight away looks nothing up");
    since.stranger = secs(2026, 11, 1);
    await wait(31000); await enter("stranger");
    ok(entryCount() === "4 entries" && lookups.length === 1, "someone who has just followed gets in half a minute later");
    delete since.stranger;
    await enter("vip", { vip: true }); await enter("modperson", { mod: true });
    ok(entryCount() === "4 entries", "a VIP or moderator who does not follow or subscribe stays out");
    chat("!wheel add byhand", { broadcaster: true }); await wait(5);
    ok(entryCount() === "5 entries", "a name added by hand needs no check");

    await loadWithFollows({ followedBy: "2026-11-29", decapiToken: "t" });
    await enter("early"); await enter("lastminute"); await enter("toolate"); await enter("stranger");
    ok(entryCount() === "2 entries", "a date on its own asks for a follow by the end of that day (" + entryCount() + ")");
    await enter("sublate", { sub: true }); await enter("nofollowsub", { sub: true });
    ok(entryCount() === "2 entries", "subscribers have to meet the date too");
    await enter("subearly", { sub: true });
    ok(entryCount() === "3 entries", "and one who followed in time gets in");

    await loadWithFollows({ followersOnly: true, decapiToken: "t", followChannel: "@OtherName" }, null);
    await enter("early");
    ok(entryCount() === "1 entry" && lookups[0].url.indexOf("/followed/othername/early?") !== -1, "the channel name setting is used where nothing else says it, as with Mix It Up");

    for (const [ov, channel, why] of [[{ followersOnly: true }, undefined, "no token"], [{ followersOnly: true, decapiToken: "t" }, null, "no channel name"],
      [{ followedBy: "29/11/2026", decapiToken: "t" }, undefined, "a date written another way"], [{ followedBy: "2026-11-31", decapiToken: "t" }, undefined, "a day that does not exist"]]) {
      await wait(20000); toasts.length = 0;
      await loadWithFollows(ov, channel);
      await enter("early"); await enter("subearly", { sub: !!ov.followedBy });
      ok(entryCount() === "0 entries" && lookups.length === 0 && warned(), "with " + why + " nobody is let in unchecked, and the overlay says so");
    }

    for (const [reply, why] of [["Invalid `token` parameter provided. No user found with this token.", "a wrong token"], [{ status: 500, body: "123" }, "a server error"],
      [{ status: 0, body: "" }, "no answer"], ["[Error from Twitch API] x does not follow along", "an error that mentions following"]]) {
      decapi = () => reply;
      await wait(20000); toasts.length = 0;
      await loadWithFollows({ followersOnly: true, decapiToken: "t" });
      await enter("early");
      ok(entryCount() === "0 entries" && warned(), why + " keeps them out and says so");
      decapi = dec; await enter("early");
      ok(entryCount() === "1 entry", "and the next try after " + why + " is asked afresh");
    }

    decapi = () => null;
    await loadWithFollows({ followersOnly: true, decapiToken: "t" });
    await enter("early"); await enter("early");
    ok(lookups.length === 1, "one lookup at a time for each name");
    chat("!wheel close", { broadcaster: true }); lookups[0].answer(since.early); await wait(5);
    ok(entryCount() === "1 entry", "someone who typed while entries were open still gets in if the answer arrives after they close");
    for (const [command, why] of [["!wheel clear", "clearing the wheel"], ["!wheel remove lastminute", "removing the name"], ["!wheel set mode forfeits", "changing mode"]]) {
      await loadWithFollows({ followersOnly: true, decapiToken: "t" });
      await enter("lastminute"); chat(command, { broadcaster: true }); await wait(5);
      lookups[0].answer(since.lastminute); await wait(5);
      chat("!wheel set mode giveaway", { broadcaster: true }); await wait(5);
      ok(entryCount() === "0 entries", why + " while a lookup is out means it adds nobody");
    }

    await loadWithFollows({ followersOnly: true, decapiToken: "t" });
    for (let i = 0; i < 10; i++) chat("!enter", { nick: "wait" + i });
    await wait(5);
    ok(lookups.length === 4, "no more than four lookups wait at once (" + lookups.length + ")");

    await loadWithFollows({ followersOnly: true, decapiToken: "t" });
    await enter("early"); await wait(1900);
    ok(lookups.length === 1, "an answer is given two seconds before it is asked for again");
    await wait(200);
    ok(lookups.length === 2 && lookups[1].url === lookups[0].url, "then the same question is asked again");
    lookups[1].answer(since.early); await wait(10);
    ok(entryCount() === "1 entry" && lookups[0].aborted, "the first answer to arrive lets them in, and the other request is dropped");
    await wait(20000);
    ok(lookups.length === 2, "and nothing more is asked");

    await loadWithFollows({ followersOnly: true, decapiToken: "t" });
    await enter("early"); await wait(30000);
    ok(lookups.length === 3, "a name is asked about three times at the most (" + lookups.length + ")");
    toasts.length = 0; lookups[0].answer({ status: 500, body: "" }); lookups[1].answer("Something broke"); await wait(10);
    ok(entryCount() === "0 entries" && !warned(), "a failed try says nothing while another is still out");
    lookups[2].answer(since.early); await wait(10);
    ok(entryCount() === "1 entry", "and that one can still let them in");

    await loadWithFollows({ followersOnly: true, decapiToken: "t" });
    await wait(30000); toasts.length = 0;
    await enter("early"); await wait(30000);
    lookups.forEach(x => x.answer({ status: 500, body: "" })); await wait(5000);
    ok(entryCount() === "0 entries" && warned(), "when every try fails, they stay out and the overlay says so");

    await loadWithFollows({ followersOnly: true, decapiToken: "t" });
    await enter("early"); chat("!wheel clear", { broadcaster: true }); await wait(30000);
    ok(lookups.length === 1, "clearing the wheel stops it asking again");

    {
      const pill = elements["follow-checks"];
      const won = () => elements["winner-name"].textContent;
      const answer = (nick, body) => lookups.filter(x => new URL(x.url).pathname.endsWith("/" + nick)).forEach(x => x.answer(body));
      const boss = text => chat(text, { broadcaster: true });
      const start = async ov => {
        await wait(61000); decapi = () => null;
        await loadWithFollows(Object.assign({ followersOnly: true, decapiToken: "t" }, ov || {}));
        elements["winner-name"].textContent = "none"; toasts.length = 0;
      };

      await start();
      ok(pill.hidden, "with nothing being checked, there is no checking pill");
      boss("!wheel add Ann, Ben");
      await enter("early"); await enter("lastminute"); await enter("early");
      ok(!pill.hidden && pill.textContent === "Checking 2", "the pill counts the people waiting, each once (" + pill.textContent + ")");
      boss("!wheel spin"); button("btnSpin"); boss("!wheel spin 2"); await wait(100);
      ok(won() === "none", "while anyone is waiting, neither the command nor the button spins");
      await wait(8000);
      ok(toasts.indexOf("Can't spin yet, still checking 2") !== -1, "and the overlay says why");
      answer("early", since.early); await wait(10);
      boss("!wheel spin"); await wait(100);
      ok(pill.textContent === "Checking 1" && won() === "none", "one answer is not enough while another is still out");
      answer("lastminute", "lastminute does not follow thestreamer"); await wait(2000);
      ok(pill.hidden && won() === "none", "once every check has an answer the pill goes, and the refused spin does not start by itself");
      boss("!wheel spin"); await wait(40);
      ok(won() !== "none", "and then it spins");

      await start();
      boss("!wheel add Ann");
      await enter("early"); answer("early", "Something broke"); await wait(10);
      boss("!wheel spin"); await wait(40);
      ok(pill.hidden && won() === "Ann", "a check that fails is finished too, so it cannot hold the wheel for good");

      for (const [command, why] of [["!wheel remove early", "removing the name"], ["!wheel clear", "clearing the wheel"]]) {
        await start();
        await enter("early"); boss(command); boss("!wheel add Ann"); boss("!wheel spin"); await wait(40);
        ok(pill.hidden && won() === "Ann", why + " stops the wait");
      }

      await start();
      boss("!wheel add Ann"); await enter("early");
      boss("!wheel set mode forfeits"); boss("!wheel add forfeit Solo"); boss("!wheel spin"); await wait(40);
      ok(pill.hidden && won() === "Solo", "forfeits do not wait for giveaway checks");
      await wait(900); boss("!wheel set mode giveaway");
      ok(!pill.hidden, "and the giveaway is still waiting on the way back");

      await start({ winnerDisplayDuration: 3000 });
      boss("!wheel add Ann");
      boss("!wheel spin"); await wait(40); const shown = won();
      boss("!wheel add Ben"); await wait(3100); elements["winner-name"].textContent = "none";
      boss("!wheel add Cat"); await enter("early"); boss("!wheel reroll"); await wait(100);
      ok(shown === "Ann" && won() === "none" && entryCount() === "2 entries", "a re-roll waits too, and leaves the wheel as it was (" + entryCount() + ")");

      await start({ winnerDisplayDuration: 3000 });
      boss("!wheel add Ann, Ben");
      boss("!wheel spin 2"); await wait(100);
      await enter("early"); elements["winner-name"].textContent = "none"; await wait(6000);
      ok(won() === "none", "someone joining part way through several draws holds the next one");
      answer("early", since.early); await wait(100);
      ok(won() !== "none", "which carries on by itself once they are checked");
      await wait(4000);
      ok(entryCount() === "1 entry", "and the draws finish (" + entryCount() + ")");

      await start({ enableAutoSpin: true, triggerType: "sub" });
      boss("!wheel add Ann"); await enter("early");
      event("subscriber-latest", 1); await wait(100);
      ok(won() === "none", "a goal spin waits as well");
      answer("early", "early does not follow thestreamer"); await wait(100);
      ok(won() === "Ann", "and runs by itself when the checks are done, so it is not lost");
      chat("!wheel clear", { broadcaster: true });
    }

    await wait(61000);
    decapi = (nick, request) => { vclock.setTimeout(() => request.answer("1000"), 5000); return null; };
    await loadWithFollows({ followersOnly: true, decapiToken: "t" });
    for (let i = 0; i < 100; i++) chat("!enter", { nick: "slow" + i });
    let most = 0;
    for (let s = 0; s < 55; s++) { await wait(1000); most = Math.max(most, lookups.length); }
    ok(most === 90, "asking again counts towards the 90 a minute, so slow answers never take it past DecAPI's limit (" + most + ")");

    chat("!wheel clear", { broadcaster: true });
    decapi = () => "1000";
    await wait(61000);
    await loadWithFollows({ followersOnly: true, decapiToken: "t" });
    for (let i = 0; i < 100; i++) chat("!enter", { nick: "crowd" + i });
    await wait(2000);
    ok(lookups.length === 90 && entryCount() === "90 entries", "a rush stops at 90 lookups in a minute, inside DecAPI's limit (" + lookups.length + ")");
    await wait(61000);
    ok(lookups.length === 100 && entryCount() === "100 entries", "and the rest follow a minute later, with nobody lost");

    decapi = dec;
    await loadWithFollows({ followersOnly: true, decapiToken: "t", oneEntryPerUser: false });
    chat("!enter", { nick: "early" }); chat("!enter", { nick: "early" }); await wait(10);
    ok(entryCount() === "2 entries" && lookups.length === 1, "where repeat entries are allowed, both count from one lookup");
    decapi = () => null;
  }

  // Every layout draws the same pick the wheel would, and gets there.
  for (const kind of ["slots", "reel", "strip", "board", "cards", "plinko", "marbles", "wheel"]) {
    load({ layout: kind, spinDuration: 60, winnerDisplayDuration: 5000 }); await wait(10);
    chat("!enter", { nick: "solo" }); await wait(10);
    elements["winner-overlay"].hidden = true;
    chat("!wheel spin", { broadcaster: true }); await wait(250);
    ok(elements["winner-overlay"].hidden === false && elements["winner-name"].textContent === "solo", kind + ": the draw lands and announces the winner (" + elements["winner-name"].textContent + ")");
    ok(elements["wheel-app"].classList.contains("has-layout") === (kind !== "wheel"), kind + ": the wheel is only hidden for another layout");
  }

  console.log("\n=== " + pass + " passed, " + fail + " failed ===");
  process.exit(fail ? 1 : 0);
})();
