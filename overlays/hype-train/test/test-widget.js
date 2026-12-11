/* Headless test for the Hype Train overlay. Runs the real widget/widget.js against a small mock
   of the page and StreamElements, with a clock the test controls. */
const env = require("./mock")(require("path").join(__dirname, ".."));
const { ok, section, load, E } = env;
const T0 = Date.UTC(2026, 11, 5, 20, 0, 0), at = s => T0 / 1000 + s;
const text = id => E(id).hidden ? "" : E(id).textContent;
const title = () => text("ht-title"), time = () => text("ht-time"), line = () => text("ht-line"), more = () => text("ht-more");
const shown = () => !E("ht-root").hidden;
const tell = event => env.window.dispatchEvent({ type: "onEventReceived", detail: { listener: "hype-train", event } });
const running = (level, progress, extra) => ({ phase: "running", train: Object.assign({ id: "a", level, progress, goal: 2000, expires: at(300), type: "regular", top: [{ name: "Ann" }] }, extra), best: { level: 7 }, kickoff: {}, settings: { cooldown: 60 } });
const building = (count, extra) => ({ phase: "building", kickoff: Object.assign({ count, needed: 3, window: 5, drops: at(200), who: [{ name: "Pip" }, { name: "Bo" }].slice(0, count) }, extra), best: null, settings: { bits: 100 } });
const cooling = (extra) => Object.assign({ phase: "cooldown", until: at(3600), kickoff: {}, best: { level: 7 }, settings: { cooldown: 60 } }, extra);
const ready = { phase: "ready", kickoff: { count: 0, needed: 3, window: 5 }, best: { level: 7 }, settings: { bits: 100 } };
const fresh = async fields => { env.fake = T0; await load(fields || {}); };

(async () => {
  section("before anything is heard");
  await fresh();
  ok(!shown(), "nothing is shown until Stream Machine says how things stand");

  section("a train running");
  tell(running(3, 1200));
  ok(shown() && title() === "Hype Train level 3" && line() === "60% to the next level", "the level and the way to the next (" + title() + ", " + line() + ")");
  ok(time() === "5:00" && E("ht-fill").style.width === "60%", "the time left, and the bar (" + time() + ", " + E("ht-fill").style.width + ")");
  ok(more() === "Top: Ann  \u00b7  Best: level 7", "the top contributor and the best (" + more() + ")");
  await env.advance(250000);
  ok(time() === "0:50" && E("ht-app").classList.contains("warn"), "it counts down, and warns near the end (" + time() + ")");
  await fresh(); tell(running(1, 0, { type: "golden_kappa" }));
  ok(title() === "Golden Kappa Hype Train level 1", "a special train is named (" + title() + ")");
  tell(running(2, 9999));
  ok(line() === "100% to the next level", "progress never goes past full");

  section("sounds and thanks");
  await fresh({ startSound: "start.mp3", levelSound: "level.mp3", endSeconds: 10 });
  const before = env.audioLog.length;
  tell(running(2, 100));
  ok(env.audioLog.length === before, "a train already running when the source loads makes no noise");
  tell(running(3, 100));
  ok(env.audioLog.length === before + 1 && env.audioLog[before].src === "level.mp3" && E("ht-app").classList.contains("flash"), "a new level sounds and flashes");
  tell(running(3, 500));
  ok(env.audioLog.length === before + 1, "progress alone is quiet");
  tell(cooling({ past: [{ id: "a", level: 4 }] }));
  ok(title() === "Hype Train reached level 4!" && line() === "Thank you, everyone", "afterwards, thanks with the level it finished on (" + title() + ")");
  await env.advance(11000);
  ok(title() === "Next Hype Train", "and then the wait (" + title() + ")");
  tell(ready); tell(running(1, 10, { id: "b" }));
  ok(env.audioLog[env.audioLog.length - 1].src === "start.mp3", "a train starting sounds");
  await fresh({ startSound: "start.mp3", mute: true }); tell(ready); const quiet = env.audioLog.length; tell(running(1, 10, { id: "c" }));
  ok(env.audioLog.length === quiet, "mute silences it");
  await fresh({ endSeconds: 0 }); tell(running(2, 1)); tell(cooling());
  ok(title() === "Next Hype Train", "the thanks can be switched off");

  section("building and waiting");
  await fresh(); tell(building(2));
  ok(title() === "Hype Train 2 of 3" && line() === "1 more to start it" && time() === "3:20", "how many are in, and for how long (" + title() + ", " + line() + ", " + time() + ")");
  ok(more() === "Pip, Bo", "and who (" + more() + ")");
  tell(building(2, { count: 5 }));
  ok(title() === "Hype Train 3 of 3" && line() === "Waiting for Twitch to start it", "a full count waits for Twitch (" + title() + ")");
  tell(cooling());
  ok(title() === "Next Hype Train" && time() === "1:00:00" && line() === "Cooling down", "the wait counts down (" + time() + ")");
  tell(cooling({ estimated: true, until: at(90) }));
  ok(time() === "~1:30", "a wait reckoned here is marked as about (" + time() + ")");
  await env.advance(91000);
  ok(title() === "Hype Train ready" && line() === "3 people within 5 minutes", "when the wait is over it is ready, without being told (" + title() + ", " + line() + ")");

  section("showing only what is wanted");
  await fresh({ showBuilding: false, showCooldown: false, showReady: false });
  tell(building(1)); ok(!shown(), "building can be hidden");
  tell(cooling()); ok(!shown(), "and the wait");
  tell(ready); ok(!shown(), "and ready");
  tell(running(1, 1)); ok(shown(), "while a train always shows");
  await fresh({ showTime: false, showBar: false, showNames: false, showBest: false });
  tell(running(1, 1)); ok(time() === "" && E("ht-bar").hidden && more() === "", "each part can be left off");
  await fresh({ textRunning: "<b>{level}</b> {nonsense}" }); tell(running(2, 1));
  ok(title() === "<b>2</b> {nonsense}", "words are shown as typed, never as markup (" + title() + ")");
  tell(null); tell({}); ok(shown(), "a report with nothing in it is ignored");
  tell({ phase: "running", train: { level: "x", goal: 0, top: "no" } }); ok(line() === "0% to the next level", "and odd values do no harm");

  section("sizes");
  await fresh({ textSize: -3, titleScale: 99, lineScale: 0, barHeight: 99 });
  const v = env.vars("ht-app");
  ok(v["--ht-size"] === "1cqw" && v["--ht-title"] === 4 && v["--ht-line"] === 0.3 && v["--ht-bar"] === 3, "sizes are settings, within limits");

  section("looks");
  await load({ animate: false }); ok(E("ht-root").classList.contains("no-motion"), "Animate off stops motion");
  await env.checkPresets("ht-app");
  await env.checkFrame("ht-app");
  await env.checkFill("ht-root");
  await env.checkDecor("ht-app");

  section("every setting is wired up");
  env.checkWired();
  env.checkNotice();
  env.finish();
})();
