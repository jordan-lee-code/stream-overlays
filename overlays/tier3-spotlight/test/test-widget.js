/* Headless test for the Tier 3 Spotlight overlay. Runs the real widget/widget.js against a small mock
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
const shown = () => !E("ts-root").hidden;
const name = () => E("ts-name").textContent, line = () => E("ts-line").textContent, count = () => E("ts-count").hidden ? "" : E("ts-count").textContent;
const sub = (who, extra) => se("subscriber-latest", Object.assign({ name: who, tier: "3000", amount: 1 }, extra));
const list = (...names) => se("tier3-roster", { people: names.map(n => ({ name: n })) });

(async () => {
  section("taking turns");
  await fresh({ seconds: 5 });
  ok(!shown(), "with nobody to show, the card is hidden");
  list("Ann", "Bo", "Cy");
  ok(shown() && name() === "Ann" && count() === "1 of 3" && line() === "Thank you for your support", "the list is shown from the start (" + name() + ", " + count() + ")");
  await w.advance(5100); ok(name() === "Bo", "then the next (" + name() + ")");
  await w.advance(5000); ok(name() === "Cy", "and the next");
  await w.advance(5000); ok(name() === "Ann", "and round again (" + name() + ")");
  chat("!tier3 next"); await w.advance(300); ok(name() === "Bo", "or when asked (" + name() + ")");
  chat("!tier3 next", "viewer"); await w.advance(300); ok(name() === "Bo", "but not by a viewer");
  list("Cy"); await w.advance(300); ok(name() === "Cy" && count() === "1 of 1", "someone who has lapsed drops off (" + name() + ")");
  list(); await w.advance(300); ok(!shown(), "and with nobody left it hides");

  section("new supporters");
  await fresh({ seconds: 5, newSound: "hello.mp3" });
  list("Ann");
  const heard = w.audioLog.length;
  sub("Dee");
  await w.advance(300);
  ok(name() === "Dee" && line() === "New Tier 3 supporter!" && w.audioLog.length === heard + 1, "a new one goes to the front, with a sound (" + name() + ", " + line() + ")");
  await w.advance(10200); ok(line() === "Thank you for your support", "then takes their turn with the rest");
  sub("Ann", { amount: 7 }); await w.advance(300); ok(w.audioLog.length === heard + 1, "a resub from someone already there is not new");
  sub("Eve", { tier: "1000" }); sub("Gifter", { bulkGifted: true, amount: 5 }); await w.advance(300);
  ok(w.audioLog.length === heard + 1, "other tiers and the giver of a bundle are not Tier 3 subscribers");

  section("without a list from Stream Machine");
  await fresh({ seconds: 5 });
  sub("Fay", { gifted: true, isCommunityGift: true }); await w.advance(10500);
  ok(name() === "Fay" && line() === "Gifted a Tier 3 sub", "the ones seen are remembered, gifts too (" + name() + ", " + line() + ")");
  await reload({ seconds: 5 }); ok(name() === "Fay", "after a reload as well");
  w.fake += 32 * 86400000; await w.advance(300); ok(!shown(), "and forgotten after the days set");

  section("names from settings and chat");
  await fresh({ extraNames: "@Gil, Hal , gil", hiddenNames: "hal" });
  ok(name() === "Gil" && count() === "1 of 1", "typed names are shown once, and hidden ones never (" + count() + ")");
  chat("!tier3 add Ivy"); await w.advance(300); ok(count() === "1 of 2", "chat can add");
  chat("!tier3 remove gil"); await w.advance(300); ok(name() === "Ivy" && count() === "1 of 1", "and remove (" + name() + ")");
  chat("!tier3 clear"); await w.advance(300); ok(name() === "Gil", "and clear what chat did");
  await fresh({ hideEmpty: false }); ok(shown() && name() === "Be our first Tier 3 supporter", "the card can stay when empty");
  await fresh({ order: "az", extraNames: "zed, amy" }); ok(name() === "amy", "A to Z (" + name() + ")");
  await fresh({ order: "newest", extraNames: "old, new" }); ok(name() === "new", "newest first");
  await fresh({ extraNames: "<img src=x>" }); ok(name() === "<img src=x>", "a name is shown as written, never as markup");
  await fresh({ showTitle: false, showCount: false, extraNames: "a" }); ok(E("ts-title").hidden && count() === "", "the title and count can be left off");

  section("sizes");
  await fresh({ textSize: -3, nameScale: 99, lineScale: 0 });
  const v = w.vars("ts-app");
  ok(v["--ts-size"] === "1cqw" && v["--ts-name"] === 5 && v["--ts-line"] === 0.3, "sizes are settings, within limits");

  section("looks");
  await load({ animate: false }); ok(env.E("ts-root").classList.contains("no-motion"), "Animate off stops motion");
  await env.checkPresets("ts-app");
  await env.checkFrame("ts-app");
  await env.checkFill("ts-root");
  await env.checkDecor("ts-app");

  section("every setting is wired up");
  env.checkWired();
  env.checkNotice();
  env.finish();
})();
