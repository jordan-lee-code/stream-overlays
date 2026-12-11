/* Headless test for the Transitions overlay. Runs the real widget/widget.js against a small mock of the page and
   StreamElements, with a clock the test controls. */
const make = () => require("./mock")(require("path").join(__dirname, ".."));
const env = make();
const { ok, section } = env;
let w = make();
const fresh = async fields => { w = make(); w.fake = Date.UTC(2026, 11, 5, 20, 0, 0); await w.load(fields || {}, true); };
const E = id => w.E(id);
const has = name => E("tn-app").classList.contains(name);
const kind = () => E("tn-cover").className;
const KINDS = ["curtains", "wipe", "swoosh", "iris", "blinds", "pixels", "static"];

(async () => {
  section("playing one");
  await fresh({ hold: 2, speed: 0.5 });
  ok(!has("on"), "nothing shows until it is asked for");
  w.boss("!transition");
  await w.clock.advance(100); ok(has("on") && has("closed") && kind() === "tn-cover k-curtains", "the usual one closes (" + kind() + ")");
  await w.clock.advance(2500); ok(has("opening") && !has("closed"), "then opens");
  await w.clock.advance(800); ok(!has("on"), "and is gone");

  section("every kind");
  for (const k of KINDS) {
    await fresh({ hold: 1, speed: 0.2 });
    w.boss("!transition show " + k);
    await w.clock.advance(100); ok(has("closed") && kind() === "tn-cover k-" + k, k + " closes");
    await w.clock.advance(2000); ok(!has("on"), k + " opens again");
  }

  section("staying closed");
  await fresh({ speed: 0.2 });
  w.boss("!transition close iris");
  await w.clock.advance(30000); ok(has("closed") && kind() === "tn-cover k-iris", "close stays closed");
  w.boss("!transition open"); await w.clock.advance(500); ok(!has("on"), "until told to open");
  w.boss("!transition close"); await w.clock.advance(601000); ok(!has("on"), "and never for ever, in case that is forgotten");

  section("who and what sets it off");
  await fresh({});
  w.chat("!transition wipe"); await w.clock.advance(100); ok(!has("on"), "a viewer cannot");
  w.ev("raid-latest", { name: "Pip" }); await w.clock.advance(100); ok(!has("on"), "a raid does nothing unless asked to");
  await fresh({ onRaid: "swoosh" });
  w.ev("raid-latest", { name: "Pip" }); await w.clock.advance(100); ok(kind() === "tn-cover k-swoosh", "and plays the one chosen when it is");
  await fresh({ title: "<b>soon</b>" });
  ok(E("tn-title").textContent === "<b>soon</b>", "words are shown as written, never as markup");
  await fresh({ showTitle: false }); ok(E("tn-title").hidden, "or not at all");
  await fresh({});
  w.ev("widget-button", { field: "closeButton" }); await w.clock.advance(100); ok(has("closed"), "the buttons work");
  w.ev("widget-button", { field: "openButton" }); await w.clock.advance(1200); ok(!has("on"), "both ways");

  section("looks");
  await env.checkPresets("tn-app");
  await env.checkDecor("tn-app");

  section("every setting is wired up");
  env.checkWired();
  env.checkNotice();
  env.finish();
})();
