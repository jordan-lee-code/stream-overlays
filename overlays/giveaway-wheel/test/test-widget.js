/* The widget, driven by a pretend service on a pretend clock. */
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
  "winner-eyebrow", "winner-name", "winner-sub", "follow-checks", "lock-badge", "service-problem", "entry-toast",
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
const audioLog = [];
class Audio {
  constructor(src) { this.src = src; this.volume = 1; audioLog.push(this); }
  play() { this.played = true; return Promise.resolve(); }
}
// The pretend service: whatever `service` holds is what /state answers.
let service = null, down = false;
const asked = [];
class XMLHttpRequest {
  open(method, url) { this.method = method; this.url = url; }
  send() {
    asked.push(this);
    vclock.setTimeout(() => {
      this.status = down ? 0 : 200;
      this.responseText = down ? "" : typeof service === "string" ? service : JSON.stringify(service);
      this.onloadend();
    }, 1);
  }
}
const sandbox = {
  XMLHttpRequest, window, document, CustomEvent, Audio, performance,
  requestAnimationFrame: cb => vclock.setTimeout(() => cb(performance.now()), 1),
  setTimeout: vclock.setTimeout, clearTimeout: vclock.clearTimeout, setInterval: vclock.setInterval, clearInterval: vclock.clearInterval, Date: vclock.Date,
  console, Math, Promise, JSON, parseFloat, parseInt, isNaN, String
};
sandbox.global = sandbox; vm.createContext(sandbox); vm.runInContext(src, sandbox);


const who = (id, extra) => Object.assign({ id, name: id, color: "", weight: 1 }, extra || {});
const fresh = o => Object.assign({ now: 1, open: true, join: "!enter", checking: 0, entries: [], draw: null, replay: null, notice: null }, o || {});
function fieldData(ov) {
  const fd = {}; Object.keys(fields).forEach(k => { if (fields[k].type !== "button") fd[k] = fields[k].value; });
  return Object.assign(fd, { serverUrl: "https://wheel.example.com/", spinDuration: 800, winnerDisplayDuration: 800, idleSpin: false }, ov || {});
}
const wait = ms => vclock.advance(ms);
async function load(first, ov) {
  service = first === undefined ? fresh() : first; down = false;
  window.dispatchEvent(new CustomEvent("onWidgetLoad", { detail: { fieldData: fieldData(ov) } }));
  await wait(10);
}
const next = async change => { service = Object.assign({}, service, change); await wait(2100); };
const el = id => elements[id];
const count = () => el("entry-count").textContent;
const card = () => (el("winner-overlay").hidden ? "" : el("winner-eyebrow").textContent + ": " + el("winner-name").textContent);
const toasts = [];
let toastText = "";
Object.defineProperty(el("entry-toast"), "textContent", { get: () => toastText, set: v => { toastText = v; toasts.push(v); }, configurable: true });
const round = (pool, winner) => ({ pool, winner });

let pass = 0, fail = 0;
function ok(cond, msg) { if (cond) { pass++; console.log("  PASS " + msg); } else { fail++; console.log("  FAIL " + msg); } }

(async () => {
  console.log("\n[reading the service]");
  await load(fresh(), { serverUrl: "https://wheel.example.com/state/" });
  ok(asked[0].method === "GET" && asked[0].url === "https://wheel.example.com/state" && asked[0].timeout === 8000, "it reads /state, however the address was typed (" + asked[0].url + ")");
  ok(count() === "0 entries" && el("open-badge").textContent === "Entries open" && el("idle-message").textContent === "Type !enter to join ☀️", "an empty wheel says how to join");
  await next({ join: "!raffle", open: false });
  ok(el("idle-message").textContent.indexOf("!raffle") !== -1 && el("open-badge").textContent === "Entries closed", "with the service's join word and whether entries are open");
  asked.length = 0; await wait(10000);
  ok(asked.length >= 4 && asked.length <= 5, "it asks every two seconds (" + asked.length + " in ten)");

  toasts.length = 0;
  await load(fresh({ entries: [who("ann"), who("ben")], draw: { id: 7, at: 1, rounds: [round([who("cat")], "cat")] }, notice: { id: 3, text: "old news" }, replay: { id: 2, winner: round([who("cat")], "cat") } }));
  await wait(4000);
  ok(count() === "2 entries" && !card() && !toasts.length, "what was there already is shown, not announced or drawn again");
  await next({ entries: [who("ann"), who("ben"), who("dee")] }); await wait(100);
  ok(count() === "3 entries" && toasts.join() === "dee joined!", "someone new is announced (" + toasts.join() + ")");
  await next({ entries: [who("ann")] });
  ok(count() === "1 entry", "and someone removed goes");

  ok(el("lock-badge").hidden, "a service that says nothing about the lock gets no bubble for it");
  await next({ locked: true });
  ok(!el("lock-badge").hidden && el("lock-badge").textContent === "Locked", "a locked wheel says so on its badge");
  await next({ locked: false });
  ok(!el("lock-badge").hidden && el("lock-badge").textContent === "Unlocked", "and says when it is unlocked");
  await next({ checking: 3 });
  ok(!el("follow-checks").hidden && el("follow-checks").textContent === "Checking 3", "the people being checked are counted");
  toasts.length = 0; await next({ notice: { id: 4, text: "Can't spin yet, still checking 3" } }); await wait(4000);
  ok(toasts.join() === "Can't spin yet, still checking 3", "the service's message is shown once");
  await next({ checking: 0 });
  ok(el("follow-checks").hidden, "and the pill goes");

  console.log("\n[drawing]");
  const pool = [who("ann"), who("ben", { weight: 3 }), who("cat")];
  await load(fresh({ entries: pool }));
  await next({ entries: [pool[0], pool[2]], draw: { id: 1, at: 2, rounds: [round(pool, "ben")] } });
  ok(count() === "3 entries" || card() !== "", "the wheel spins with everyone who was on it for the draw");
  await wait(400);
  let seen = card();
  for (let i = 0; i < 20 && !seen; i++) { await wait(100); seen = card(); }
  ok(seen === "Winner: ben" && el("winner-sub").textContent === "drawn from 3 entries", "it lands on the service's winner (" + seen + ")");
  await wait(2000);
  ok(!card() && count() === "2 entries", "and then shows the list as it now is");
  await wait(6000);
  ok(!card(), "one draw is shown once");

  const names = [];
  const watch = async ms => { for (let t = 0; t < ms; t += 100) { await wait(100); if (card() && names[names.length - 1] !== card()) names.push(card()); } };
  await load(fresh({ entries: pool, draw: { id: 1, at: 1, rounds: [round(pool, "ann")] } }));
  service = fresh({ entries: [pool[2]], draw: { id: 2, at: 3, rounds: [round(pool, "ann"), round([pool[1], pool[2]], "ben")] } });
  await watch(3000);
  service = Object.assign({}, service, { entries: [pool[2], who("late")] });
  await watch(6000);
  ok(names.join(" | ") === "Winner 1 of 2: ann | Winner 2 of 2: ben", "several winners are shown in turn (" + names.join(" | ") + ")");
  ok(count() === "2 entries", "and someone who joined during the spin appears afterwards");

  names.length = 0; service = Object.assign({}, service, { replay: { id: 1, winner: round(pool, "cat") } }); await watch(4000);
  ok(names.join() === "Last winner: cat", "the last winner can be shown again, once");
  ok(!card(), "and goes away");
  await next({ entries: [], draw: null });
  names.length = 0; service = Object.assign({}, service, { entries: [who("x"), who("y")], draw: { id: 1, at: 9, rounds: [round([who("x"), who("y"), who("z")], "z")] } });
  await watch(4000);
  ok(names.join() === "Winner: z", "after the service starts over, its next draw still plays");

  console.log("\n[a draw that arrives early]");
  {
    const people = [who("ann"), who("ben"), who("cat")];
    // A long reveal, so that the next draw is sure to be read while the first winner is still up.
    await load(fresh({ entries: people }), { winnerDisplayDuration: 6000 });
    const seenCards = [];
    const look = async ms => { for (let t = 0; t < ms; t += 100) { await wait(100); if (card() && seenCards[seenCards.length - 1] !== card()) seenCards.push(card()); } };
    service = fresh({ entries: [people[1], people[2]], draw: { id: 1, at: 2, rounds: [round(people, "ann")] } });
    await look(3500);
    ok(seenCards.join() === "Winner: ann", "the first winner is still up");
    service = fresh({ entries: [people[2]], draw: { id: 2, at: 3, rounds: [round([people[1], people[2]], "ben")] } });
    await look(12000);
    ok(seenCards.join(" | ") === "Winner: ann | Winner: ben", "one that comes while the last is still on screen plays straight after it (" + seenCards.join(" | ") + ")");
    await look(9000);
    ok(seenCards.length === 2 && count() === "1 entry", "once only");
  }

  console.log("\n[when something is wrong]");
  await load(fresh({ entries: [who("ann")] }));
  down = true; await wait(2500);
  ok(el("service-problem").hidden, "one missed answer is not mentioned");
  await wait(5000);
  ok(!el("service-problem").hidden && el("service-problem").textContent === "Can't reach the giveaway service" && count() === "1 entry", "after a few, the wheel says so and keeps the last list");
  down = false; await next({ entries: [who("ann"), who("ben")] });
  ok(el("service-problem").hidden && count() === "2 entries", "and recovers by itself");
  for (const bad of ["<html>not the service</html>", "{\"entries\":5}"]) { service = bad; await wait(2100); }
  ok(count() === "2 entries", "a reply that is not the service's is ignored");
  asked.length = 0;
  await load(fresh(), { serverUrl: "" });
  await wait(5000);
  ok(asked.length === 0 && el("service-problem").textContent === "Add your service address in the settings", "with no address it asks nothing and says what to do");
  await load(); await load(); asked.length = 0; await wait(10000);
  ok(asked.length <= 5, "loading again does not leave a second reader running (" + asked.length + ")");

  console.log("\n[how long a message stays]");
  {
    const toast = () => el("entry-toast");
    const shownFor = async (text) => {
      await load(fresh({ notice: { id: 1, text: "old" } }));
      await next({ notice: { id: 2, text } });
      let waited = 0;
      for (let i = 0; i < 100 && !toast().hidden; i++) { await wait(100); waited += 100; }
      return waited;
    };
    const short = await shownFor("Entries are closed"), long = await shownFor("Followed on or before 28 September 2026"), endless = await shownFor("x".repeat(300));
    ok(long > short + 1000, "a longer message stays longer (" + short + " and " + long + " ms)");
    ok(endless <= 7000 && endless > long, "though never for ever (" + endless + " ms)");
    await load(fresh({ notice: { id: 1, text: "old" } }));
    toasts.length = 0;
    await next({ entries: [who("a")] });
    await next({ entries: [who("a")].concat(["b", "c", "d", "e", "f"].map((n) => who(n))), notice: { id: 2, text: "Followed on or before 1 November 2026" } });
    await next({ entries: [who("a")].concat(["b", "c", "d", "e", "f", "g", "h", "i", "j", "k"].map((n) => who(n))), notice: { id: 2, text: "Followed on or before 1 November 2026" } });
    await wait(30000);
    ok(toasts.indexOf("Followed on or before 1 November 2026") !== -1, "a rush of people joining does not push the service's message out of the line (" + toasts.join(" | ") + ")");
  }

  console.log("\n[spin timings that differ from the service's]");
  {
    const pill = () => (el("service-problem").hidden ? "" : el("service-problem").textContent);
    const mine = { spinDuration: 6000, winnerDisplayDuration: 6000 };
    await load(fresh(), mine); await next({});
    ok(pill() === "", "a service that does not say its timings raises nothing");
    await next({ timings: { spin: 6000, card: 6000 } });
    ok(pill() === "", "nor do matching ones");
    await next({ timings: { spin: 6200, card: 6000 } });
    ok(pill() === "", "or a difference too small to matter");
    await next({ timings: { spin: 9000, card: 4500 } });
    ok(pill() === "Timing mismatch: set spin to 9000 ms and reveal to 4500 ms", "a difference says what to set (" + pill() + ")");
    await load(fresh({ timings: { spin: 6000, card: 6000 } }), { spinDuration: 6000, winnerDisplayDuration: 10000 }); await next({ timings: { spin: 6000, card: 6000 } });
    ok(/reveal to 6000 ms/.test(pill()), "for either length");
    down = true; await wait(9000);
    ok(pill() === "Can't reach the giveaway service", "not being able to reach the service is said first");
    down = false; await next({ timings: { spin: 6000, card: 6000 } });
  }

  console.log("\n[long names on the wheel]");
  {
    // every name drawn, with the size of the font it was drawn in
    const drawn = () => { let font = ""; const out = {}; ctxLog.forEach(([k, v]) => { if (k === "font") font = v; if (k === "fillText") out[v] = parseFloat(/([\d.]+)px/.exec(font)[1]); }); return out; };
    const show = async (names, ov) => { ctxLog.length = 0; await load(fresh({ entries: names.map(n => who(n)) }), ov); return drawn(); };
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
    await load();
    ok(scale() === 0.5, "in a narrow box the whole wheel shrinks to its width (" + scale() + ")");
    Object.assign(box, { clientWidth: 1920, clientHeight: 200 }); await load();
    ok(scale() === 0.5, "in a short one, to its height (" + scale() + ")");
    Object.assign(box, { clientWidth: 1304, clientHeight: 900 }); await load();
    ok(scale() === 2, "and in a big one it grows (" + scale() + ")");
    ok(elements["wheel-canvas"].width === 1240, "drawn with more pixels so it stays sharp (" + elements["wheel-canvas"].width + ")");
    Object.assign(box, { clientWidth: 326, clientHeight: 800 }); await load();
    ok(elements["wheel-canvas"].width === 620, "and fewer again when it shrinks");
    const outer = () => frame.style["--outer"];
    await load();
    ok(outer() === "0px", "there is no extra outer padding unless asked for (" + outer() + ")");
    await load(fresh(), { wheelPadding: 40 });
    ok(outer() === "40px", "the Outer padding setting puts space round the whole wheel (" + outer() + ")");
    await load(fresh(), { wheelPadding: 5000 });
    ok(outer() === "200px", "up to a limit");
    await load();
    Object.assign(box, { clientWidth: 1304, clientHeight: 400 }); await load();
    frame.offsetHeight = 500; await next({ entries: [who("taller")] });
    ok(scale() === 0.8, "when what is in it grows taller, it refits without waiting to be told of the new size (" + scale() + ")");
    frame.offsetHeight = 400;
    ["clientWidth", "clientHeight"].forEach(k => delete box[k]); ["offsetWidth", "offsetHeight"].forEach(k => { frame[k] = 0; });
  }

  console.log("\n[what it never does]");
  const source = fs.readFileSync(ROOT + "/widget/widget.js", "utf8");
  ok(!/SE_API|listener === "message"|\.open\("(POST|PUT|DELETE)/.test(source), "it reads no chat, keeps no list of its own and never writes to the service");
  await load(fresh({ entries: [who("ann")] }));
  window.dispatchEvent(new CustomEvent("onEventReceived", { detail: { listener: "message", event: { data: { text: "!giveaway spin", badges: [{ type: "broadcaster" }] } } } }));
  await wait(3000);
  ok(!card(), "so a chat command does nothing here");
  elements["winner-name"].textContent = "";
  audioLog.length = 0;
  window.dispatchEvent(new CustomEvent("onEventReceived", { detail: { listener: "widget-button", event: { field: "btnSoundWin" } } }));
  ok(audioLog.length === 0, "the sound test with no sound chosen is silent");
  await load(fresh(), { winSound: "data:audio/wav;base64,AAAA" });
  window.dispatchEvent(new CustomEvent("onEventReceived", { detail: { listener: "widget-button", event: { field: "btnSoundWin" } } }));
  ok(audioLog.length === 1, "and with one chosen it plays");

  console.log("\n=== " + pass + " passed, " + fail + " failed ===");
  process.exit(fail ? 1 : 0);
})();
