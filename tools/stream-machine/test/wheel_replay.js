/* Plays scenarios to the standalone wheel service, on a pretend clock, Twitch and StreamElements, and prints what it said and
 * showed after every step, for test_games.py to compare with the wheel inside the app. Reads {env, followers, scenarios}. */
"use strict";
const fs = require("fs"), os = require("os"), path = require("path");
const { EventEmitter } = require("events");
const S = require("../../../overlays/giveaway-wheel/server/wheel-server");
const createClock = require("../../../overlays/giveaway-wheel/test/clock");

async function play(job, steps) {
  const clock = createClock(job.start), dir = fs.mkdtempSync(path.join(os.tmpdir(), "wheel-replay-"));
  fs.writeFileSync(path.join(dir, "twitch-token.json"), JSON.stringify({ access: "a", refresh: "r" }));
  let said = [], socket = null, turn = 0, n = 0;
  const reply = (status, body) => ({ status, json: async () => body, headers: { get: () => null } });
  async function fetchImpl(url, o) {
    const u = new URL(url);
    if (u.pathname === "/oauth2/validate") return reply(200, { login: "streamer", scopes: S.SCOPES.slice() });
    if (u.pathname === "/helix/users") {
      const login = u.searchParams.get("login");
      if (login === "streamer") return reply(200, { data: [{ id: "900", display_name: "Streamer" }] });
      const m = /^user(\d+)$/.exec(login);
      return reply(200, { data: m ? [{ id: m[1], display_name: "User" + m[1] }] : [] });
    }
    if (u.pathname === "/helix/channels/followers") {
      const id = u.searchParams.get("user_id");
      if (!id) return reply(200, { total: 3, data: [{}] });
      return reply(200, { total: 3, data: job.followers[id] ? [{ followed_at: job.followers[id] }] : [] });
    }
    if (u.pathname === "/kappa/v2/channels/me") return reply(200, { _id: "se", username: "streamer", provider: "twitch" });
    if (u.pathname === "/kappa/v2/bot/se/say") { const m = JSON.parse(o.body).message; said.push(m); return reply(200, {}); }
    throw new Error("unexpected " + url);
  }
  function connect() {
    const s = socket = new EventEmitter();
    s.write = () => {}; s.setEncoding = () => {}; s.destroy = () => {};
    clock.setTimeout(() => { s.emit("connect-ready"); s.emit("data", ":tmi.twitch.tv ROOMSTATE #streamer\r\n"); }, 1);
    return s;
  }
  const { cfg } = S.readConfig(job.env);
  const service = S.createService({ cfg, dir, fetch: fetchImpl, connect, timers: clock, now: clock.now, random: () => job.chance[turn++ % job.chance.length], log: () => {} });
  await service.start(); await clock.advance(10);
  said = [];
  const seen = [];
  for (const step of steps) {
    if (step[0] === "advance") {
      // A real Twitch chat is never silent for long, and a service that hears nothing for minutes rightly thinks it has lost it.
      for (let left = step[1]; left > 0; left -= 60000) {
        await clock.advance(Math.min(left, 60000));
        if (left > 60000) socket.emit("data", "PING :still-here\r\n");
      }
      socket.emit("data", "PING :still-here\r\n");
      await clock.flush();
    }
    else {
      const [, who, text, roles] = step;
      const badges = ["broadcaster", "moderator", "subscriber", "vip"].filter((b) => roles[b]).map((b) => b + "/1").join(",");
      // StreamElements' replies are echoed in chat on the real thing; here only the person speaks.
      socket.emit("data", "@badges=" + badges + ";color=#FF0000;display-name=" + who.name + ";id=m" + ++n + ";mod=" + (roles.moderator ? 1 : 0) + ";subscriber=" + (roles.subscriber ? 1 : 0) +
        (roles.vip ? ";vip=1" : "") + ";user-id=" + who.id + " :" + who.login + "!x@x PRIVMSG #streamer :" + text + "\r\n");
      await clock.advance(2);
    }
    const state = service.giveaway.publicState(); delete state.now;
    seen.push({ said, state }); said = [];
  }
  service.stop();
  fs.rmSync(dir, { recursive: true, force: true });
  return seen;
}

(async () => {
  const job = JSON.parse(fs.readFileSync(0, "utf8")), out = [];
  for (const steps of job.scenarios) out.push(await play(job, steps));
  process.stdout.write(JSON.stringify(out), () => process.exit(0));          // only once it has all been taken
})().catch((e) => { process.stderr.write(e.stack); process.exit(1); });
