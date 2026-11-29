/* The service, driven by a pretend Twitch chat, Twitch API and StreamElements on a pretend clock.
   Nothing here reaches the internet; only the service's own addresses are really served. */
"use strict";
const fs = require("fs"), os = require("os"), path = require("path");
const { EventEmitter } = require("events");
const S = require("../server/wheel-server");
const createClock = require("./clock");

let pass = 0, fail = 0;
function ok(cond, msg) { if (cond) { pass++; console.log("  PASS " + msg); } else { fail++; console.log("  FAIL " + msg); } }
const reply = (status, body, headers) => ({ status, json: async () => body, headers: { get: (k) => (headers || {})[k] || null } });
const day = (y, m, d, h, min) => new Date(y, m - 1, d, h || 0, min || 0).toISOString();

function world(env, opts) {
  opts = opts || {};
  const clock = createClock(new Date(2026, 11, 10, 12).getTime());
  const dir = opts.dir || fs.mkdtempSync(path.join(os.tmpdir(), "wheel-"));
  if (!opts.signedOut) fs.writeFileSync(path.join(dir, "twitch-token.json"), JSON.stringify({ access: "access-0", refresh: "refresh-0" }));
  const w = {
    clock, dir, said: [], lookups: [], renewals: [], logs: [], sockets: [],
    followers: { 1: day(2025, 3, 1), 2: day(2026, 11, 1, 23, 59), 3: day(2026, 11, 2) },
    seName: "streamer", answer: null, follow: null, canSee: true, access: "access-0"
  };
  async function fetchImpl(url, o) {
    o = o || {};
    const u = new URL(url);
    if (u.pathname === "/oauth2/validate") return o.headers.Authorization === "OAuth " + w.access ? reply(200, { login: "modperson", scopes: S.SCOPES.slice() }) : reply(401, {});
    if (u.pathname === "/oauth2/token") {
      const form = new URLSearchParams(o.body);
      w.renewals.push(form.get("refresh_token"));
      w.access = "access-" + w.renewals.length;
      return reply(200, { access_token: w.access, refresh_token: "refresh-" + w.renewals.length });
    }
    if (u.pathname === "/helix/users") {
      const login = u.searchParams.get("login");
      if (login === "streamer") return reply(200, { data: [{ id: "900", display_name: "Streamer" }] });
      if (w.users) { const r = await w.users(login); if (r) return r; }
      const n = /^user(\d+)$/.exec(login);
      return reply(200, { data: n ? [{ id: n[1], display_name: "User" + n[1] }] : [] });
    }
    if (u.pathname === "/helix/channels/followers") {
      if (!u.searchParams.has("user_id")) return reply(200, { total: 3, data: w.canSee ? [{}] : [] });
      const id = u.searchParams.get("user_id");
      w.lookups.push({ id, broadcaster: u.searchParams.get("broadcaster_id"), auth: o.headers.Authorization, client: o.headers["Client-Id"] });
      if (w.follow) { const r = await w.follow(id, o); if (r) return r; }
      if (o.headers.Authorization !== "Bearer " + w.access) return reply(401, {});
      return reply(200, { total: 3, data: w.followers[id] ? [{ user_id: id, followed_at: w.followers[id] }] : [] });
    }
    if (u.pathname === "/kappa/v2/channels/me") return reply(200, { _id: "se-id", username: w.seName });
    if (u.pathname === "/kappa/v2/bot/se-id/say") { w.said.push(JSON.parse(o.body).message); return reply(w.sayStatus || 200, {}); }
    throw new Error("unexpected request " + url);
  }
  function connect() {
    const s = new EventEmitter();
    s.sent = []; s.write = (t) => s.sent.push(t.replace(/\r\n$/, "")); s.setEncoding = () => {}; s.destroyed = false;
    s.destroy = () => { s.destroyed = true; };
    w.sockets.push(s);
    clock.setTimeout(() => { s.emit("connect-ready"); s.emit("data", ":tmi.twitch.tv ROOMSTATE #streamer\r\n"); }, 1);
    return s;
  }
  const { cfg, problems } = S.readConfig(Object.assign({ WHEEL_CHANNEL: "Streamer", WHEEL_TWITCH_CLIENT_ID: "client", WHEEL_SE_TOKEN: "se-secret", WHEEL_START_OPEN: "1" }, env || {}));
  w.problems = problems;
  w.service = S.createService({ cfg, dir, fetch: fetchImpl, connect, timers: clock, now: clock.now, random: opts.random || (() => 0), log: (t) => w.logs.push(t) });
  let n = 0;
  w.line = (raw) => w.sockets[w.sockets.length - 1].emit("data", raw + "\r\n");
  w.chat = async (login, text, o) => {
    o = o || {};
    const badges = ["broadcaster", "moderator", "subscriber", "vip"].filter((b) => o[b]).map((b) => b + "/1").join(",");
    w.line("@badges=" + badges + ";color=#FF0000;display-name=" + (o.name || login) + ";id=" + (o.msg || "m" + ++n) + ";mod=" + (o.moderator ? 1 : 0) + ";subscriber=" + (o.subscriber ? 1 : 0) +
      ";user-id=" + (o.id || login.replace(/\D/g, "") || "x" + login) + " :" + login + "!" + login + "@" + login + ".tmi.twitch.tv PRIVMSG #streamer :" + text);
    await clock.advance(2);
  };
  w.boss = (text) => w.chat("streamer", text, { broadcaster: true, id: "900" });
  w.state = () => w.service.giveaway.publicState();
  w.names = () => w.state().entries.map((e) => e.name).join();
  w.go = async () => { await w.service.start(); await clock.advance(10); return w; };
  return w;
}

(async () => {
  console.log("\n[settings]");
  const bad = (env) => S.readConfig(Object.assign({ WHEEL_CHANNEL: "a", WHEEL_TWITCH_CLIENT_ID: "c" }, env)).problems.length > 0;
  ok(!bad({}), "a channel and a Client ID are enough");
  ok(bad({ WHEEL_CHANNEL: "" }) && bad({ WHEEL_TWITCH_CLIENT_ID: "" }) && bad({ WHEEL_WHO: "follower" }), "a missing channel or Client ID, or a rule that is not one, stops it");
  ok(bad({ WHEEL_FOLLOWED_BY: "29/11/2026" }) && bad({ WHEEL_FOLLOWED_BY: "2026-11-31" }) && !bad({ WHEEL_FOLLOWED_BY: "2026-11-29" }), "so does a date that is not a real day written as YYYY-MM-DD");

  console.log("\n[chat and followers]");
  let w = await world().go();
  const sent = w.sockets[0].sent;
  ok(sent.join("|") === "CAP REQ :twitch.tv/tags twitch.tv/commands|PASS oauth:access-0|NICK modperson|JOIN #streamer", "it signs in to chat and joins the channel");
  w.line("PING :tmi.twitch.tv");
  ok(sent[sent.length - 1] === "PONG :tmi.twitch.tv", "it answers Twitch's ping");
  await w.chat("user1", "!enter"); await w.chat("user9", "!JOIN please"); await w.chat("user4", "!entered"); await w.chat("user4", "say !enter");
  ok(w.names() === "user1" && w.lookups.length === 2, "a follower gets in, someone who does not follow does not, and only a join word counts (" + w.names() + ")");
  ok(w.lookups[0].broadcaster === "900" && w.lookups[0].id === "1" && w.lookups[0].client === "client", "Twitch is asked about that viewer on that channel, by their ids");
  await w.clock.advance(3000);
  ok(w.said.join() === "@user9 sorry, you need to be following to enter this giveaway.", "the bot tells the one who was turned away (" + w.said.join(" / ") + ")");
  await w.chat("user9", "!enter"); await w.clock.advance(40000); await w.chat("user9", "!enter"); await w.clock.advance(3000);
  ok(w.lookups.length === 3 && w.said.length === 1, "asking again is checked again after a while, without the bot repeating itself");
  w.followers[9] = day(2026, 12, 10); await w.clock.advance(40000); await w.chat("user9", "!enter");
  ok(w.names() === "user1,user9", "and someone who has since followed gets in");
  await w.chat("user1", "!enter"); await w.chat("user2", "!enter", { msg: "same" }); await w.chat("user2", "!enter", { msg: "same" });
  ok(w.names() === "user1,user9,user2" && w.lookups.length === 5, "one entry each, and a repeated chat line is only handled once");
  await w.chat("subby", "!enter", { subscriber: true, id: "77" });
  ok(w.names().endsWith("subby") && w.lookups.length === 5, "a subscriber gets in on their badge");
  const open = JSON.stringify(w.state());
  ok(!/notFollowing|turned|followedAt|se-secret|access-|refresh-/.test(open), "what the overlay can read has no reasons, follow dates or tokens");
  w.service.stop();

  console.log("\n[follow date]");
  w = await world({ WHEEL_FOLLOWED_BY: "2026-11-01" }).go();
  await w.chat("user1", "!enter"); await w.chat("user2", "!enter"); await w.chat("user3", "!enter");
  await w.chat("subby3", "!enter", { subscriber: true, id: "55" });
  await w.chat("streamer", "!enter", { broadcaster: true, id: "900" });
  ok(w.names() === "user1,user2,streamer", "by the end of the day counts, the next day does not, and subscribers must meet it too (" + w.names() + ")");
  await w.clock.advance(8000);
  ok(w.said.length === 2 && w.said[0] === "@user3 sorry, you need to have followed on or before 1 November 2026 to enter this giveaway." && /@subby3 sorry, you need to be following/.test(w.said[1]), "each is told which of the two it was (" + w.said.join(" / ") + ")");
  w.service.stop();

  console.log("\n[subscribers only, and nobody turned away]");
  w = await world({ WHEEL_WHO: "subscribers" }).go();
  await w.chat("user1", "!enter"); await w.chat("subby", "!enter", { subscriber: true });
  await w.clock.advance(3000);
  ok(w.names() === "subby" && w.lookups.length === 0 && w.said.join() === "@user1 sorry, this giveaway is for subscribers.", "subscribers only needs no lookups");
  w.service.stop();
  w = await world({ WHEEL_WHO: "anyone" }).go();
  await w.chat("user9", "!enter"); await w.boss("!spin close"); await w.chat("user8", "!enter");
  await w.clock.advance(3000);
  ok(w.names() === "user9" && w.said.length === 0, "closed entries add nobody, and say nothing");
  w.service.stop();

  console.log("\n[many turned away at once]");
  w = await world().go();
  for (let i = 100; i < 160; i++) await w.chat("viewer" + i, "!enter");
  await w.clock.advance(60000);
  const mentioned = w.said.join(" ").match(/@viewer\d+/g) || [];
  ok(mentioned.length === 60 && new Set(mentioned).size === 60 && w.said.length < 12 && w.said.every((m) => m.length <= 500), "they share a few messages, each short enough for chat, with nobody twice (" + w.said.length + " messages)");
  w.service.stop();

  console.log("\n[the bot's own channel]");
  w = world(); w.seName = "someoneelse"; await w.go();
  await w.chat("user9", "!enter"); await w.clock.advance(5000);
  ok(w.said.length === 0 && !w.service.replies.ready() && /belongs to someoneelse/.test(w.service.replies.problem()), "a StreamElements token from another channel is never used to post");
  w.service.stop();
  w = await world({ WHEEL_SE_TOKEN: "" }).go();
  await w.chat("user9", "!enter"); await w.chat("user1", "!enter"); await w.clock.advance(5000);
  ok(w.said.length === 0 && w.names() === "user1", "with no token the giveaway still runs, without replies");
  w.service.stop();
  w = world(); w.sayStatus = 500; await w.go();
  await w.chat("user9", "!enter"); await w.clock.advance(60000);
  ok(w.said.length === 1, "a reply that fails is not sent again, in case it arrived");
  w.service.stop();

  console.log("\n[when Twitch cannot answer]");
  w = await world().go();
  let broken = true;
  w.follow = () => (broken ? reply(503, {}) : null);
  await w.chat("user1", "!enter"); await w.clock.advance(3000);
  ok(w.state().checking === 1 && w.names() === "" && w.said.length === 0, "no answer keeps them waiting, and nobody is told they are not eligible");
  await w.boss("!spin");
  ok(!w.state().draw && w.state().notice.text === "Can't spin yet, still checking 1", "a spin is refused while anyone is waiting");
  await w.clock.advance(25000);
  ok(w.lookups.length >= 3 && w.lookups.length < 6, "it tries again, leaving longer each time (" + w.lookups.length + ")");
  broken = false; await w.clock.advance(70000);
  ok(w.names() === "user1" && w.state().checking === 0, "and lets them in once Twitch answers");
  let limited = true;
  w.follow = () => (limited ? (limited = false, reply(429, {}, { "Ratelimit-Reset": String(Math.ceil(w.clock.now() / 1000) + 30) })) : null);
  const before = w.lookups.length;
  await w.chat("user2", "!enter"); await w.chat("user3", "!enter"); await w.clock.advance(20000);
  const during = w.lookups.length - before;
  await w.clock.advance(15000);
  ok(during <= 2 && w.names() === "user1,user2,user3", "told to slow down, it waits until Twitch says and then carries on (" + during + " asked while waiting)");
  w.service.stop();

  w = await world().go();
  const held = [];
  w.follow = () => new Promise((r) => held.push(r));
  for (let i = 1; i <= 10; i++) await w.chat("user" + i, "!enter");
  ok(held.length === 4, "four checks at a time");
  await w.boss("!spin clear"); held.splice(0).forEach((r) => r(null)); await w.clock.advance(100);
  ok(w.state().checking === 0 && w.names() === "", "clearing drops the checks that were waiting");
  w.service.stop();

  w = world(); w.canSee = false; await w.go();
  await w.chat("user1", "!enter");
  ok(w.lookups.length === 0 && w.state().checking === 1 && /cannot see streamer's followers/.test(w.service.giveaway.problem()), "a sign-in that cannot see followers checks nobody, so an empty reply is never read as not following");
  w.canSee = true; await w.clock.advance(400000);
  ok(w.names() === "user1", "and they are checked once it can");
  w.service.stop();

  console.log("\n[the sign-in]");
  w = await world().go();
  w.access = "expired-elsewhere";
  await w.chat("user1", "!enter"); await w.chat("user2", "!enter"); await w.clock.advance(100);
  const kept = JSON.parse(fs.readFileSync(path.join(w.dir, "twitch-token.json"), "utf8"));
  ok(w.names() === "user1,user2" && w.renewals.join() === "refresh-0" && kept.refresh === "refresh-1", "an expired sign-in is renewed once, and the new renewal token is saved (" + w.renewals.join() + ")");
  ok((fs.statSync(path.join(w.dir, "twitch-token.json")).mode & 0o077) === 0, "in a file only its owner can read");
  w.access = "gone-again"; await w.clock.advance(3600000);
  ok(w.renewals.join() === "refresh-0,refresh-1", "the hourly check renews it with the newest token");
  w.service.stop();

  w = await world().go();
  w.line(":tmi.twitch.tv RECONNECT"); await w.clock.advance(3000);
  ok(w.sockets.length === 2 && w.sockets[0].destroyed, "when Twitch asks, it reconnects");
  w.sockets[1].emit("close"); await w.clock.advance(5000);
  ok(w.sockets.length === 3, "and after a dropped connection");
  await w.clock.advance(361000);
  ok(w.sockets[2].sent.indexOf("PING :wheel") !== -1 && w.sockets.length === 3, "after six quiet minutes it checks the line");
  w.line(":tmi.twitch.tv PONG tmi.twitch.tv :wheel"); await w.clock.advance(20000);
  ok(w.sockets.length === 3, "keeps it if Twitch answers");
  await w.clock.advance(400000);
  ok(w.sockets.length === 4 && w.sockets[2].destroyed, "and starts again if nothing comes back");
  w.service.stop();

  {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wheel-login-"));
    let polls = 0; const shown = [];
    await S.login({ clientId: "c", file: path.join(dir, "t.json"), say: (t) => shown.push(t), sleep: async () => {},
      fetchImpl: async (url, o) => (/device$/.test(url) ? reply(200, { device_code: "d", user_code: "ABCD", verification_uri: "https://www.twitch.tv/activate", expires_in: 100, interval: 5 })
        : ++polls < 3 ? reply(400, { message: "authorization_pending" }) : reply(200, { access_token: "secret-a", refresh_token: "secret-r" })) });
    ok(JSON.parse(fs.readFileSync(path.join(dir, "t.json"))).refresh === "secret-r" && /ABCD/.test(shown.join()) && !/secret-/.test(shown.join()), "signing in shows the code, saves the sign-in and never prints it");
  }

  console.log("\n[drawing]");
  w = await world({ WHEEL_WHO: "anyone", WHEEL_SUB_WEIGHT: "3" }, { random: () => 0.5 }).go();
  await w.chat("ann", "!enter"); await w.chat("ben", "!enter", { subscriber: true }); await w.chat("cat", "!enter");
  await w.chat("fan", "!spin"); await w.chat("moddy", "!spin go", { moderator: true });
  ok(!w.state().draw, "a viewer cannot draw, and neither can a word that is not a number");
  ok(w.state().entries[1].weight === 3, "a subscriber's extra odds are on the list");
  await w.chat("moddy", "!spin", { moderator: true });
  let d = w.state().draw;
  ok(d.id === 1 && d.rounds.length === 1 && d.rounds[0].winner === "xben" && d.rounds[0].pool.length === 3, "the service picks the winner, by weight, and keeps who was on the wheel for it");
  ok(w.names() === "ann,cat", "the winner comes off the list");
  await w.chat("ben", "!enter", { subscriber: true });
  ok(w.names() === "ann,cat", "and cannot walk straight back on");
  await w.clock.advance(15000);
  await w.boss("!spin reroll");
  ok(w.state().draw.id === 2 && w.state().draw.rounds[0].pool.length === 3 && w.state().entries.length === 2, "a re-roll puts them back and draws again");
  await w.clock.advance(15000);
  await w.boss("!spin winner");
  ok(w.state().replay.winner.winner === w.state().draw.rounds[0].winner, "the last winner can be shown again");
  await w.boss("!spin add @Dee, Eve"); await w.boss("!spin remove eve"); await w.boss("!spin 9");
  d = w.state().draw;
  ok(d.rounds.length === 3 && new Set(d.rounds.map((r) => r.winner)).size === 3 && w.state().entries.length === 0, "several winners are all different, and no more than there are");
  await w.clock.advance(60000);
  await w.boss("!spin");
  ok(w.state().draw.id === 3 && /nobody on the wheel/.test(w.state().notice.text), "an empty wheel says so");
  await w.boss("!spin clear"); await w.chat("ben", "!enter");
  ok(w.names() === "ben", "after clearing, anyone can join again");
  w.service.stop();
  w = await world({ WHEEL_WHO: "anyone", WHEEL_WHO_CAN_SPIN: "broadcaster", WHEEL_REMOVE_WINNER: "0", WHEEL_MAX_ENTRIES: "2", WHEEL_COMMAND: "!draw", WHEEL_JOIN_WORDS: "!raffle" }).go();
  await w.chat("a", "!raffle"); await w.chat("b", "!raffle"); await w.chat("c", "!raffle"); await w.chat("m", "!draw", { moderator: true });
  ok(w.names() === "a,b" && !w.state().draw, "the words, the cap and who may draw are settings");
  await w.boss("!draw");
  ok(w.state().draw.id === 1 && w.names() === "a,b", "and winners can be left on");
  w.service.stop();

  console.log("\n[winners joining again]");
  {
    w = await world().go();
    const ann = () => w.chat("user1", "!enter");
    await w.boss("!spin open"); await ann(); await w.boss("!spin"); await w.clock.advance(15000);
    await ann();
    ok(w.names() === "", "a winner can't walk straight back on");
    await w.boss("!spin open");
    ok(w.names() === "", "opening entries does not put them back by itself");
    const looked = w.lookups.length;
    await ann(); await w.clock.advance(100);
    ok(w.names() === "user1" && w.lookups.length === looked + 1, "after !spin open they can join again, and are checked again");
    await w.boss("!spin"); await w.clock.advance(15000); await ann();
    ok(w.names() === "", "winning again blocks them again until entries are opened again");
    await w.boss("!spin open"); delete w.followers[1]; await ann(); await w.clock.advance(100);
    ok(w.names() === "", "a winner who has since unfollowed does not get back in");
    w.followers[1] = day(2025, 3, 1); await w.clock.advance(40000);
    await w.chat("moddy", "!enter @user1", { moderator: true, id: "500" }); await w.clock.advance(100);
    ok(w.names() === "user1", "and a moderator can enter a released winner who qualifies");
    await w.boss("!spin"); await w.clock.advance(15000); await w.boss("!spin close"); await w.boss("!spin open"); await w.boss("!spin reroll");
    ok(w.state().draw.rounds[0].pool.length === 1, "a re-roll after reopening still puts the last winner back");
    w.service.stop();
    w = await world().go();
    await ann(); await w.boss("!spin"); await w.clock.advance(15000); await w.boss("!spin open");
    w.service.stop();
    const again = world({}, { dir: w.dir }); await again.go();
    await again.chat("user1", "!enter"); await again.clock.advance(100);
    ok(again.names() === "user1", "being let back in is kept through a restart");
    again.service.stop();
  }

  console.log("\n[clearing and wiping]");
  {
    const saved = () => fs.readFileSync(path.join(w.dir, "wheel-state.json"), "utf8");
    const busy = async () => {
      w = await world().go();
      await w.chat("user1", "!enter", { name: "OldWinner" }); await w.boss("!spin"); await w.clock.advance(15000);
      await w.chat("user2", "!enter", { name: "OldEntrant" }); await w.chat("user9", "!enter", { name: "OldStranger" }); await w.clock.advance(100);
      await w.boss("!spin winner"); await w.chat("moddy", "!enter @user2", { moderator: true, id: "500" });
    };
    await busy();
    await w.boss("!spin clear");
    ok(w.names() === "" && w.state().draw && /OldWinner/.test(JSON.stringify(w.state())), "!spin clear empties the wheel and keeps the history of draws");
    await w.clock.advance(1000); await w.boss("!spin winner");
    ok(w.state().replay.winner.winner === "1", "so the last winner can still be shown");
    w.service.stop();

    await busy();
    const before = w.state();
    await w.chat("fan", "!spin wipe"); await w.boss("!spin wipe everything");
    ok(w.state().draw && w.names() !== "", "a viewer can't wipe, and nor can the word with anything after it");
    await w.boss("!spin wipe");
    const after = w.state();
    ok(!after.entries.length && !after.checking && after.draw === null && after.replay === null && after.notice === null, "!spin wipe leaves nothing on the wheel, and no draw, replay or message");
    ok(!/Old(Winner|Entrant|Stranger)|user\d/i.test(JSON.stringify(after) + saved()), "no name is left in what the overlay can read or in the saved list (" + saved() + ")");
    ok(after.open === before.open, "it leaves entries open or closed as they were");
    await w.boss("!spin winner"); await w.boss("!spin reroll");
    ok(!w.state().draw && !w.state().replay, "there is no earlier winner to show or re-roll");
    await w.chat("user1", "!enter", { name: "NewName" }); await w.clock.advance(100);
    ok(w.names() === "NewName", "an earlier winner can join again");
    await w.boss("!spin");
    ok(w.state().draw.id > before.draw.id, "the next draw is numbered on, so an open overlay shows it");
    await w.clock.advance(60000);
    w.service.stop();

    await busy(); await w.boss("!spin wipe");
    const said = w.said.length;
    await w.clock.advance(60000);
    ok(w.said.length === said, "messages waiting to be sent are dropped");
    w.service.stop();
    await busy(); await w.chat("subpal", "hi", { subscriber: true, id: "77" }); await w.boss("!spin wipe");
    await w.chat("moddy", "!enter @subpal", { moderator: true, id: "500" }); await w.clock.advance(200);
    ok(w.names() === "", "and what the service had heard from chatters is forgotten too");
    w.service.stop();
  }

  console.log("\n[congratulating the winner]");
  {
    const won = () => w.said.filter((m) => /Congratulations/.test(m));
    w = await world({ WHEEL_WHO: "anyone" }).go();
    await w.chat("ann", "!enter", { name: "Ann" }); await w.chat("ben", "!enter"); await w.chat("cat", "!enter");
    await w.boss("!spin");
    await w.clock.advance(9500);
    ok(won().length === 0, "nothing is said while the wheel may still be spinning, or in the moment after");
    await w.clock.advance(1000);
    ok(won().join() === "Congratulations @ann, you won the giveaway! \ud83c\udf89", "then the winner is congratulated by their login, ten seconds after the draw (" + won().join() + ")");
    await w.clock.advance(60000);
    ok(won().length === 1, "once");

    await w.boss("!spin"); await w.clock.advance(5000);
    const first = w.state().draw.id;
    await w.boss("!spin"); await w.boss("!spin reroll");
    ok(w.state().draw.id === first && /Still showing/.test(w.state().notice.text), "while a draw is on screen, no other draw or re-roll is made, so nobody wins unseen");
    await w.clock.advance(9000);
    await w.boss("!spin reroll");
    ok(w.state().draw.id === first + 1, "and once it has gone, one is");
    await w.clock.advance(3000); await w.boss("!spin winner"); await w.clock.advance(60000);
    ok(won().length === 3, "a re-rolled winner is congratulated, and showing a winner again says nothing (" + won().length + ")");

    await w.boss("!spin clear"); await w.boss("!spin open"); await w.chat("dee", "!enter"); await w.boss("!spin"); await w.clock.advance(4000);
    await w.boss("!spin clear"); await w.clock.advance(60000);
    ok(won().length === 3, "clearing before the message is due cancels it");
    w.service.stop();

    w = await world({ WHEEL_WHO: "anyone" }).go();
    await w.chat("ann", "!enter"); await w.chat("ben", "!enter"); await w.chat("cat", "!enter");
    await w.boss("!spin 3");
    const at = []; let said = 0;
    for (let t = 1; t <= 45; t++) { await w.clock.advance(1000); if (won().length > said) { said = won().length; at.push(t); } }
    ok(said === 3 && at.join() === "10,22,34", "several winners are each congratulated as their turn is shown (" + at.join() + " seconds)");
    ok(new Set(won()).size === 3, "each by name");
    w.service.stop();

    w = await world({ WHEEL_WHO: "anyone", WHEEL_SPIN_SECONDS: "2", WHEEL_CARD_SECONDS: "4", WHEEL_SAY_WINNER_AFTER: "0", WHEEL_SAY_WINNER: "Well done {names}!" }).go();
    await w.chat("ann", "!enter"); await w.boss("!spin"); await w.clock.advance(2800);
    const early = w.said.length;
    await w.clock.advance(400);
    ok(early === 0 && w.said.join() === "Well done @ann!", "the wording and all the timings are settings");
    w.service.stop();

    w = await world({ WHEEL_WHO: "anyone", WHEEL_SAY_WINNER: "" }).go();
    await w.chat("ann", "!enter"); await w.boss("!spin"); await w.clock.advance(30000);
    ok(w.said.length === 0, "an empty message turns it off");
    w.service.stop();

    w = await world({ WHEEL_WHO: "anyone", WHEEL_SE_TOKEN: "" }).go();
    await w.chat("ann", "!enter"); await w.boss("!spin"); await w.clock.advance(30000);
    ok(w.said.length === 0 && w.state().draw.id === 1, "with no StreamElements token the draw works and nothing is posted");
    w.service.stop();

    w = await world().go();
    await w.boss("!spin add Zed");
    for (let i = 100; i < 120; i++) await w.chat("viewer" + i, "!enter");
    await w.boss("!spin"); await w.clock.advance(10500);
    ok(won().join().indexOf("@zed") !== -1, "a winner added by hand is congratulated too, without waiting behind other replies");
    w.service.stop();
  }

  console.log("\n[a moderator entering someone else]");
  w = await world().go();
  const mod = { moderator: true, id: "500" };
  const said = () => (w.state().notice ? w.state().notice.text : "");
  await w.chat("moddy", "!enter @User1", mod); await w.clock.advance(100);
  ok(w.names() === "User1" && w.lookups.map((l) => l.id).join() === "1", "a follower they name is checked and added, and the moderator is not (" + w.names() + ")");
  await w.chat("moddy", "!join @user9", mod); await w.clock.advance(8000);
  ok(w.names() === "User1" && /wasn't added\. If they subscribe/.test(said()), "someone who doesn't follow is not added, and as they may subscribe the moderator is told to have them chat (" + said() + ")");
  ok(w.said.length === 0, "and the bot does not tell them they can't enter, because it can't know");
  await w.chat("subpal", "hello there", { subscriber: true, id: "77", name: "SubPal" });
  await w.chat("moddy", "!enter @subpal", mod);
  ok(w.names() === "User1,SubPal", "a subscriber it has heard from gets in on the badge from their own message");
  await w.chat("user8", "just chatting");
  await w.chat("moddy", "!enter @user8", mod); await w.clock.advance(8000);
  ok(said() === "user8 wasn't added" && w.said.join() === "@user8 sorry, you need to be following to enter this giveaway.", "someone it has heard from, who neither follows nor subscribes, is told by the bot as usual (" + w.said.join() + ")");
  ok(!/follow|subscri/.test(said()), "and the overlay does not say why");
  await w.chat("moddy", "!enter @nosuchperson", mod); await w.clock.advance(100);
  ok(/no Twitch account called nosuchperson/.test(said()) && w.state().checking === 0, "a name with no account says so and holds nothing up");
  await w.chat("moddy", "!enter @user1", mod);
  ok(/User1 is already on the wheel/.test(said()) && w.state().entries.length === 2, "nobody goes on twice");
  await w.chat("streamer", "!enter @user2, @user3 @user2", { broadcaster: true, id: "900" }); await w.clock.advance(200);
  ok(w.names() === "User1,SubPal,User2,User3", "the broadcaster can name several at once (" + w.names() + ")");
  const asked = w.lookups.length;
  w.followers[4] = day(2025, 1, 1);
  await w.chat("user4", "!enter @user5"); await w.clock.advance(100);
  ok(w.names().endsWith("user4") && w.lookups.length === asked + 1, "a viewer naming someone else only enters themselves");
  await w.chat("moddy", "!enter please", mod); await w.clock.advance(100);
  ok(w.lookups[w.lookups.length - 1].id === "500", "a moderator without an @ name enters themselves");
  await w.boss("!spin close"); await w.chat("moddy", "!enter @user6", mod); await w.clock.advance(100);
  ok(said() === "Entries are closed" && !w.names().includes("User6"), "closed means closed for moderators too");
  w.service.stop();

  w = await world().go();
  const who = [];
  w.users = () => new Promise((r) => who.push(r));
  await w.chat("moddy", "!enter @user1", mod);
  await w.boss("!spin");
  ok(w.state().checking === 1 && /still checking 1/.test(w.state().notice.text), "while Twitch is being asked who they are, the draw waits");
  w.users = null; await w.chat("user1", "!enter"); who[0](reply(200, { data: [{ id: "1", display_name: "User1" }] })); await w.clock.advance(200);
  ok(w.state().entries.length === 1 && w.state().checking === 0, "if they join themselves meanwhile, they are still on once");
  w.users = () => reply(503, {});
  await w.chat("moddy", "!enter @user2", mod); await w.clock.advance(3000);
  ok(w.state().checking === 1 && w.said.length === 0, "if Twitch can't say who they are, they keep waiting");
  w.users = null; await w.clock.advance(70000);
  ok(w.state().entries.length === 2 && w.state().checking === 0, "and are added once it can");
  w.service.stop();

  w = await world({ WHEEL_WHO: "subscribers" }).go();
  await w.chat("moddy", "!enter @user1", mod); await w.clock.advance(8000);
  ok(w.names() === "" && /ask them to chat/.test(w.state().notice.text) && w.said.length === 0, "with subscribers only, an unheard-of name waits to be heard from, without a refusal from the bot");
  await w.chat("user1", "hi", { subscriber: true }); await w.chat("moddy", "!enter @user1", mod);
  ok(w.names() === "user1", "and gets in once their badge has been seen, straight away");
  w.service.stop();

  w = await world({ WHEEL_FOLLOWED_BY: "2026-11-01" }).go();
  await w.chat("moddy", "!enter @user3 @user9", mod); await w.clock.advance(12000);
  ok(w.names() === "" && w.said.length === 2 && /1 November 2026/.test(w.said.join(" ")) && /following/.test(w.said.join(" ")), "with a follow date everyone must meet it, so the bot can say why (" + w.said.join(" / ") + ")");
  w.service.stop();

  console.log("\n[restarting]");
  w = await world().go();
  w.follow = () => new Promise(() => {});
  await w.chat("user1", "!enter");
  w.follow = null; await w.chat("user2", "!enter");
  w.service.stop();
  const next = world({}, { dir: w.dir, signedOut: true });
  ok(next.state().entries.length === 1 && next.state().checking === 1, "the list and the people still waiting are kept");
  await next.go();
  ok(next.names() === "user1,user2" && next.state().checking === 0, "and the waiting ones are checked after the restart, in the order they asked");
  next.service.stop();
  fs.writeFileSync(path.join(w.dir, "wheel-state.json"), "{broken");
  let threw = false; try { world({}, { dir: w.dir }); } catch (e) { threw = true; }
  ok(threw, "a damaged list stops the service, and is not quietly replaced with an empty one");

  console.log("\n[addresses]");
  w = await world().go();
  await new Promise((r) => w.service.server.listen(0, "127.0.0.1", r));
  const base = "http://127.0.0.1:" + w.service.server.address().port;
  const get = async (p, o) => { const r = await fetch(base + p, o); return { status: r.status, cors: r.headers.get("access-control-allow-origin"), text: await r.text() }; };
  const state = await get("/state"), health = await get("/health");
  ok(state.status === 200 && state.cors === "*" && JSON.parse(state.text).entries.length === 0, "the overlay can read /state from anywhere");
  ok(JSON.parse(health.text).ok === true && JSON.parse(health.text).problems.length === 0 && !/se-secret|access-|refresh-/.test(health.text), "/health says it is well, without any token");
  ok((await get("/state", { method: "POST" })).status === 405 && (await get("/?q=spin")).status === 404 && (await get("/twitch-token.json")).status === 404, "there is nothing to write to, and no file is served");
  w.service.stop();

  w = await world({ WHEEL_PATH: "yourchannel/giveaway-wheel/" }).go();
  await new Promise((r) => w.service.server.listen(0, "127.0.0.1", r));
  const root = "http://127.0.0.1:" + w.service.server.address().port;
  const code = async (p) => (await fetch(root + p)).status;
  ok(await code("/yourchannel/giveaway-wheel/state") === 200 && await code("/yourchannel/giveaway-wheel/health") === 200, "given a path of its own on a shared address, it answers under it");
  ok(await code("/state") === 200, "and still without it, so an old address keeps working");
  ok(await code("/otherchannel/giveaway-wheel/state") === 404 && await code("/yourchannel/giveaway-wheel-two/state") === 404 && await code("/yourchannel/giveaway-wheel") === 404, "but not under anyone else's");
  w.service.stop();

  console.log("\n=== " + pass + " passed, " + fail + " failed ===");
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.log("  FAIL " + e.stack); console.log("\n=== " + pass + " passed, " + (fail + 1) + " failed ==="); process.exit(1); });
