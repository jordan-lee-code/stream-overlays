/* Headless test for the Background overlay. Runs the real widget/widget.js against a small mock of the page and StreamElements. */
const make = () => require("./mock")(require("path").join(__dirname, ".."));
const env = make();
const { ok, section } = env;
let w = make();
const fresh = async fields => { w = make(); await w.load(fields || {}, true); };
const E = id => w.E(id);

(async () => {
  section("the background");
  await fresh({});
  ok(E("bg-layer").className === "bg-layer k-gradient" && E("bg-layer").children.length === 1, "it starts as the slow colour");
  const parts = { gradient: 1, glow: 3, bubbles: 14, stripes: 1, grid: 1, plain: 0 };
  for (const kind in parts) {
    await fresh({ style: kind });
    ok(E("bg-layer").className === "bg-layer k-" + kind && E("bg-layer").children.length === parts[kind], kind + " is drawn (" + E("bg-layer").children.length + ")");
  }
  await fresh({ style: "nonsense" }); ok(E("bg-layer").className === "bg-layer k-gradient", "an unknown one falls back");
  await fresh({ strength: 500, speed: 1, dim: -3 });
  const v = w.vars("bg-app");
  ok(v["--bg-strength"] === 1 && v["--bg-slow"] === 10 && v["--bg-dim"] === 0, "the sliders are kept within limits");

  section("a picture of your own");
  await fresh({}); ok(E("bg-picture").hidden, "no picture, none shown");
  await fresh({ picture: "https://example.com/room.png" });
  ok(!E("bg-picture").hidden && E("bg-picture").src === "https://example.com/room.png" && E("bg-layer").children.length === 0, "a picture takes the pattern's place");

  section("looks");
  await env.load({ animate: false }); ok(env.E("bg-root").classList.contains("no-motion"), "Animate off stops motion");
  await env.checkPresets("bg-app");
  await env.checkDecor("bg-app");

  section("every setting is wired up");
  env.checkWired();
  env.checkNotice();
  env.finish();
})();
