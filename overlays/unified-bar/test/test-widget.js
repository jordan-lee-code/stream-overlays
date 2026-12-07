/* Headless test for the Unified Bar overlay. Runs the real widget/widget.js against a small mock
   of the page and StreamElements, with a clock the test controls. */
const make = () => require("./mock")(require("path").join(__dirname, ".."));
const env = make();
const { ok, section, load } = env;
const T0 = Date.UTC(2026, 11, 5, 20, 0, 0);
// `w` is the browser source being looked at. A fresh one has nothing stored; a reload keeps the store and starts the script again.
let w = make();
const open = async (fields, kept, at, inApp) => {
  w = make(); w.fake = at; Object.assign(w.storeData, kept);
  if (inApp) w.window.__streamMachine = { preview: false };
  await w.load(fields, true);
};
const fresh = (fields, inApp) => open(fields || {}, {}, T0, inApp);
const reload = fields => open(fields || {}, JSON.parse(JSON.stringify(w.storeData)), w.fake);
const E = id => w.E(id);
const se = (listener, event) => w.ev(listener, event);
const chat = (text, role) => role === "viewer" ? w.chat(text) : w.boss(text);
const shown = () => !E("ub-root").hidden;
const slots = () => E("ub-app").children.filter(c => c.className.indexOf("ub-slot") === 0);
const part = (node, cls) => { for (const c of node.children) { if (String(c.className).split(" ")[0] === cls) return c; const d = part(c, cls); if (d) return d; } return null; };
const texts = () => slots().filter(s => !s.hidden).map(s => part(s, "ub-card").hidden ? "[" + s.children.filter(c => c.tagName === "iframe" && !c.hidden).map(c => c.src).join() + "]" : part(s, "ub-head").textContent);
const subOf = i => part(slots().filter(s => !s.hidden)[i], "ub-sub").textContent;
const only = (list, more) => Object.assign({ slot1: list, slot2: "", slot3: "", slot4: "" }, more);

(async () => {
  section("the bar as it comes");
  await fresh();
  ok(shown() && JSON.stringify(texts()) === JSON.stringify(["0/5000"]), "only cards with something to say are there (" + texts() + ")");
  se("hype-train", { phase: "ready", kickoff: {}, stream: { trains: 1, level: 9 } });
  se("bar-music", { playing: false });
  se("cheer-latest", { name: "dogs", amount: 2000 });
  ok(JSON.stringify(texts()) === JSON.stringify(["Hype Train Ready", "2000/5000", "dogs", "No music playing"]), "and they drop in as there is something to show (" + texts() + ")");
  ok(subOf(0) === "This stream: Level 9" && subOf(2) === "Top Bits supporter \u00b7 2,000 Bits \u00b7 This stream", "with their second lines (" + subOf(2) + ")");

  section("goals");
  await fresh(only("goal", { bitsTarget: 1000, bitsStep: 500, subsTarget: 3, subsStep: 2 }));
  se("cheer-latest", { name: "a", amount: 1700 });
  ok(texts()[0] === "1700/2000", "a reached goal moves on by its step, as often as needed (" + texts() + ")");
  se("subscriber-latest", { name: "g", sender: "g", bulkGifted: true, amount: 3, tier: "1000" });
  se("subscriber-latest", { name: "r", sender: "g", gifted: true, isCommunityGift: true, tier: "1000" });
  ok(subOf(0) === "1,700 Bits today \u00b7 Subs 3/5", "a bundle of gifts is counted once (" + subOf(0) + ")");
  await reload(only("goal", { bitsTarget: 1000, bitsStep: 500, subsTarget: 3, subsStep: 2 }));
  ok(texts()[0] === "1700/2000", "and kept through a reload");
  chat("!bar set bits 100"); chat("!bar set bitsgoal 8000");
  ok(texts()[0] === "100/8000", "chat can correct a count and a goal (" + texts() + ")");
  await reload(only("goal", { bitsTarget: 900 })); ok(texts()[0] === "0/900", "changing the goal in the settings starts it from them");
  se("goal-feed", { kind: "bits", on: true }); se("cheer-latest", { name: "a", amount: 50 });
  ok(texts()[0] === "0/900", "while Twitch's goal is followed, cheers are not counted twice");
  se("goal-bits", { amount: 75 }); ok(texts()[0] === "75/900", "its bits are (" + texts() + ")");

  section("taking turns and stepping forward");
  await fresh(only("message, clock", { rotateSeconds: 5, urgentSeconds: 4 }));
  ok(texts()[0] === "Welcome in", "the first card");
  await w.advance(5200); ok(/^\d\d:\d\d$/.test(texts()[0]), "then the next (" + texts() + ")");
  await w.advance(5000); ok(texts()[0] === "Welcome in", "and round");
  await fresh(only("message, latest, hype", { rotateSeconds: 60, urgentSeconds: 4 }));
  se("follower-latest", { name: "newbie" }); ok(texts()[0] === "newbie" && subOf(0) === "Followed", "news goes to the front (" + texts() + ")");
  se("hype-train", { phase: "building", kickoff: { count: 2, needed: 3, drops: T0 / 1000 + 200 } });
  await w.advance(300); ok(texts()[0] === "Hype Train 2 of 3", "a train building comes first (" + texts() + ")");
  se("hype-train", { phase: "running", train: { level: 4, progress: 50, goal: 100, expires: T0 / 1000 + 100 }, kickoff: {} });
  await w.advance(70000); ok(/^Level 4/.test(texts()[0]), "and holds the front while it runs (" + texts() + ")");

  section("music and Tier 3");
  await fresh(only("music", { musicEmpty: "" })); ok(!shown(), "no music card until the app speaks");
  se("bar-music", { playing: true, title: "Song", artist: "Singer", at: 10, length: 100 });
  ok(texts()[0] === "Song" && subOf(0) === "Singer", "the song and who sings it");
  se("bar-music", { playing: false }); ok(!shown(), "an empty message leaves it out");
  await fresh(only("tier3, message", { rotateSeconds: 5, urgentSeconds: 0 }));
  se("tier3-roster", { people: [{ name: "Ann" }, { name: "Bo" }] });
  const seen = [];
  for (let k = 0; k < 6; k++) { await w.advance(5100); seen.push(texts()[0]); }
  ok(seen.indexOf("Ann") !== -1 && seen.indexOf("Bo") !== -1 && seen.indexOf("Welcome in") !== -1, "Tier 3 supporters take a name each turn, between the other cards (" + seen + ")");

  section("the song queue");
  await fresh(only("queue")); ok(!shown(), "no queue card until the app speaks");
  se("bar-queue", { songs: [] }); ok(texts()[0] === "No songs queued", "an empty queue says so (" + texts() + ")");
  await fresh(only("Song Queue", { rotateSeconds: 5, urgentSeconds: 0, queueShow: 2 }));
  se("bar-queue", { songs: [{ title: "One", artist: "A", by: "Pip" }, { title: "Two", artist: "B" }, { title: "Three", artist: "C" }] });
  ok(texts()[0] === "One" && subOf(0) === "Up next \u00b7 for Pip", "what is next, and who asked (" + subOf(0) + ")");
  await w.advance(5200); ok(texts()[0] === "Two" && subOf(0) === "#2 in the queue \u00b7 B", "then the one after (" + subOf(0) + ")");
  await w.advance(5000); ok(texts()[0] === "One", "as many as asked for, and round again (" + texts() + ")");
  await fresh(only("queue", { queueRequestsOnly: true })); se("bar-queue", { songs: [{ title: "Auto" }, { title: "Asked", by: "Bo" }] });
  ok(texts()[0] === "Asked", "or only the requests");
  await fresh(only("message, queue", { rotateSeconds: 5, urgentSeconds: 0 })); se("bar-queue", { songs: [] });
  await w.advance(5200); ok(texts()[0] === "Welcome in", "an empty queue takes no turn from another card");

  section("what is kept");
  await fresh(only("message"), true); chat("!bar add clock 2");
  ok(Object.keys(w.storeData).join() === "unifiedbar_v1", "the first bar keeps the plain name (" + Object.keys(w.storeData) + ")");
  w = make(); w.fake = T0; w.window.__streamMachine = { preview: false, id: "unified-bar-4669" };
  await w.load(only("message"), true); chat("!bar add clock 2");
  ok(Object.keys(w.storeData).join() === "unifiedbar_v1_unified-bar-4669", "and each other one its own (" + Object.keys(w.storeData) + ")");

  section("dropping cards in and out");
  await fresh(only("message"));
  chat("!bar add clock 3", "viewer"); ok(texts().length === 1, "a viewer cannot");
  chat("!bar add clock 3"); ok(texts().length === 2, "you can add a card to a part (" + texts() + ")");
  chat("!bar clear 1"); ok(texts().length === 1 && /:/.test(texts()[0]), "empty a part");
  await reload(only("message")); ok(texts().length === 1 && /:/.test(texts()[0]), "it is remembered");
  chat("!bar reset"); ok(texts()[0] === "Welcome in", "and reset");
  chat("!bar add clock 1"); chat("!bar remove message"); ok(/:/.test(texts()[0]), "a card can be taken from everywhere");
  await reload(only("message", { messageTitle: "Hi", slot2: "clock" })); ok(texts()[0] === "Hi", "changing the cards in the settings wins over chat (" + texts() + ")");
  chat("!bar hide"); ok(!shown(), "the bar can be hidden"); chat("!bar show"); ok(shown(), "and brought back");
  chat("!bar add clock 9"); chat("!bar add nonsense 1"); ok(slots().length === 2, "odd requests do nothing");
  await fresh(only("Hype Train, , HYPE")); se("hype-train", { phase: "ready" }); ok(slots().length === 1 && texts()[0] === "Hype Train Ready", "names are forgiving");
  await fresh(only("Bit Goal, bits")); ok(texts()[0] === "0/5000", "and have other names");

  section("other overlays inside it");
  await fresh(only("overlay:counter")); ok(!shown(), "outside Stream Machine another overlay cannot be shown");
  await fresh(only("overlay:counter, message", { rotateSeconds: 5 }), true);
  ok(texts()[0] === "[/o/counter]", "in Stream Machine it is shown from its own address (" + texts() + ")");
  const frame = slots()[0].children.filter(c => c.tagName === "iframe")[0];
  await w.advance(5200); ok(texts()[0] === "Welcome in" && frame.hidden, "it takes turns");
  await w.advance(5000); ok(slots()[0].children.filter(c => c.tagName === "iframe")[0] === frame, "and is loaded only once");
  await fresh(only("overlay:unified-bar, overlay:../x, overlay:https://example.com"), true); ok(!shown(), "a bar inside itself, or an address elsewhere, is refused");

  section("sizes");
  await fresh({ textSize: -3, headScale: 99, lineScale: 0 });
  const v = w.vars("ub-app");
  ok(v["--ub-size"] === "0.5cqw" && v["--ub-head"] === 4 && v["--ub-line"] === 0.3, "sizes are settings, within limits");

  section("as a column");
  await fresh({ direction: "down" });
  ok(E("ub-app").classList.contains("column") && w.vars("ub-app")["--ub-size"] === "4.6cqw", "the parts run down, with text to suit the narrower box (" + w.vars("ub-app")["--ub-size"] + ")");
  se("cheer-latest", { name: "dogs", amount: 2000 });
  ok(JSON.stringify(texts()) === JSON.stringify(["2000/5000", "dogs"]), "and hold the same cards (" + texts() + ")");
  ok(subOf(1) === "Top Bits supporter \u00b7 2,000 Bits", "with the longest lines kept short enough to read (" + subOf(1) + ")");
  await fresh({ direction: "sideways" });
  ok(!E("ub-app").classList.contains("column") && w.vars("ub-app")["--ub-size"] === "1.15cqw", "anything else is a bar");

  section("looks");
  await load({ animate: false }); ok(env.E("ub-root").classList.contains("no-motion"), "Animate off stops motion");
  await env.checkPresets("ub-app");
  await env.checkFrame("ub-app");
  await env.checkFill("ub-root");
  await env.checkDecor("ub-app");

  section("every setting is wired up");
  env.checkWired();
  env.checkNotice();
  env.finish();
})();
