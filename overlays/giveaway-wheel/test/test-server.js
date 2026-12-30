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
    seName: "streamer", seDown: opts.seDown, seStatus: opts.seStatus, seProvider: opts.seProvider, answer: null, follow: null, canSee: true, access: "access-0"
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
    if (u.pathname === "/kappa/v2/channels/me") {
      if (w.seDown) throw new Error("no route to StreamElements");
      return reply(w.seStatus || 200, { _id: "se-id", username: w.seName, provider: w.seProvider || "twitch" });
    }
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
  const { cfg, problems } = S.readConfig(Object.assign({ WHEEL_CHANNEL: "Streamer", WHEEL_TWITCH_CLIENT_ID: "client", WHEEL_SE_TOKEN: "se-secret", WHEEL_START_OPEN: "1", WHEEL_CONFIRM: "0", WHEEL_SAY_ENTERED: "" }, env || {}));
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

  console.log("\n[follow date from chat]");
  {
    // user1 followed in 2025, user2 on 1 November 2026 and user3 the day after.
    const mod = { moderator: true };
    w = await world({ WHEEL_CONFIRM: "1" }).go();
    const said = () => (w.state().notice || {}).text;
    await w.chat("user1", "!enter"); await w.chat("user2", "!enter"); await w.chat("user3", "!enter");
    await w.chat("viewer", "!giveaway set follows 20261101");
    ok(w.names() === "user1,user2,user3" && !w.state().notice, "a viewer cannot set the follow date");
    await w.boss("!giveaway show follows");
    ok(said() === "No follow date is set", "asking with none set says so");
    await w.clock.advance(5000); w.said.length = 0;
    let release; const held = new Promise((r) => { release = r; });
    w.follow = async (id) => { if (id === "3") await held; return null; };
    await w.chat("moddy", "!giveaway set follows 20261101", mod); await w.clock.advance(100);
    ok(said() === "Followed on or before 1 November 2026", "a moderator can, and the wheel confirms it (" + said() + ")");
    ok(w.names() === "user1,user2,user3" && w.state().checking === 1, "people stay on the wheel while they are checked again, so nobody seems to join twice (" + w.names() + ", " + w.state().checking + ")");
    await w.boss("!giveaway spin");
    ok(!w.state().draw && /still checking 1/.test(said()), "and nothing can be drawn until that is done");
    release(); await w.clock.advance(100); await w.clock.advance(8000);
    ok(w.names() === "user1,user2" && w.state().checking === 0, "then whoever followed too late comes off (" + w.names() + ")");
    ok(w.said.join(" / ") === "To enter the giveaway you now need to have followed on or before 1 November 2026. / Can't spin yet, still checking 1. / @user3 sorry, you need to have followed on or before 1 November 2026 to enter this giveaway.", "the bot confirms the new date first, then tells them which day it was (" + w.said.join(" / ") + ")");
    w.follow = null;
    await w.chat("moddy", "!giveaway set follows 2026-11-02", mod); await w.clock.advance(100);
    await w.chat("user3", "!enter"); await w.clock.advance(100);
    ok(w.names() === "user1,user2,user3", "after a later date, someone just turned away can enter again at once (" + w.names() + ")");
    for (const bad of ["20261131", "tomorrow", "2026-1101", "20261101 please"]) {
      await w.boss("!giveaway set follows " + bad);
      ok(said() === "That isn't a date. Try !giveaway set follows 20261128, or off" && w.state().checking === 0 && w.names() === "user1,user2,user3", "\"" + bad + "\" changes nothing");
    }
    await w.boss("!giveaway show follows");
    ok(said() === "Followed on or before 2 November 2026", "asking shows the date in force");
    const looked = w.lookups.length;
    await w.boss("!giveaway set follows 20261102");
    ok(w.lookups.length === looked, "setting the same date again checks nobody");
    await w.boss("!giveaway clear"); await w.boss("!giveaway wipe"); await w.boss("!giveaway close"); await w.boss("!giveaway open");
    ok(said() === "Followed on or before 2 November 2026", "it outlasts clear and wipe, and is shown when entries open");
    await w.boss("!giveaway set follows OFF");
    ok(said() === "Follow date removed", "off removes it");
    await w.boss("!giveaway close"); await w.boss("!giveaway open");
    ok(said() === "Follow date removed", "and opening then has no date to show");
    w.service.stop();

    w = await world().go();
    await w.chat("user1", "!enter"); await w.chat("user3", "!enter");
    await w.chat("subby3", "!enter", { subscriber: true, id: "55" });
    await w.chat("streamer", "!enter", { broadcaster: true, id: "900" });
    await w.chat("user2", "!enter"); await w.boss("!giveaway add user3, Handy");
    await w.boss("!giveaway set follows 20260101"); await w.clock.advance(200);
    ok(w.names() === "user1,user3,streamer,Handy", "subscribers must meet it too, while the broadcaster and anyone added by hand stay (" + w.names() + ")");
    w.service.stop();

    w = await world({ WHEEL_MAX_ENTRIES: "2" }).go();
    await w.chat("user1", "!enter"); await w.chat("user2", "!enter");
    await w.boss("!giveaway set follows 20261101"); await w.clock.advance(200);
    ok(w.names() === "user1,user2", "a full wheel keeps everyone who still qualifies (" + w.names() + ")");
    w.service.stop();

    w = await world().go();
    await w.chat("user3", "!enter"); await w.chat("user1", "!enter");
    await w.boss("!giveaway spin"); await w.clock.advance(15000);
    await w.boss("!giveaway set follows 20261101"); await w.clock.advance(200);
    const first = w.state().draw.id;
    await w.boss("!giveaway reroll"); await w.clock.advance(200);
    ok(w.state().draw.id === first && w.names() === "user1", "a re-roll checks an earlier winner against the new date before they can be drawn again (" + w.names() + ")");
    await w.boss("!giveaway reroll");
    ok(w.state().draw.id === first + 1 && w.state().draw.rounds[0].pool.map((e) => e.name).join() === "user1", "and the next one draws from those who qualify");
    w.service.stop();

    w = await world().go();
    w.follow = () => reply(500, {});
    await w.boss("!giveaway add Handy");
    w.follow = null; await w.chat("user1", "!enter");
    w.follow = () => reply(500, {});
    await w.boss("!giveaway set follows 20261101"); await w.clock.advance(200);
    ok(w.names() === "Handy,user1" && w.state().checking === 1, "if Twitch cannot answer, they are neither removed nor drawn");
    await w.boss("!giveaway set follows off");
    ok(w.state().checking === 1, "taking the date off still leaves the follow itself to be checked");
    w.follow = null; await w.clock.advance(120000);
    ok(w.names() === "Handy,user1" && w.state().checking === 0, "and it is, once Twitch answers");
    w.follow = () => new Promise(() => {});
    await w.boss("!giveaway set follows 20261101"); await w.clock.advance(100);
    w.service.stop();
    const again = world({ WHEEL_FOLLOWED_BY: "2026-10-01" }, { dir: w.dir, signedOut: true });
    ok(again.state().checking === 1, "a check still waiting is kept through a restart");
    await again.go(); await again.clock.advance(200); await again.boss("!giveaway show follows");
    ok(again.state().notice.text === "Followed on or before 1 November 2026" && again.names() === "Handy,user1", "and so is the date from chat, which wins over the settings file");
    again.service.stop();

    w = await world({ WHEEL_WHO: "anyone", WHEEL_FOLLOWED_BY: "2026-11-01" }).go();
    await w.boss("!giveaway set follows off");
    await w.chat("user9", "!enter"); await w.clock.advance(100);
    ok(w.names() === "user9" && w.lookups.length === 0, "off means no date even when the settings file has one");
    w.service.stop();
  }

  console.log("\n[confirming the follow date in chat]");
  {
    w = await world({ WHEEL_CONFIRM: "1" }).go();
    const heard = async () => { await w.clock.advance(10000); return w.said.splice(0).join(" / "); };
    await w.boss("!giveaway set follows 2026-11-28");
    ok(await heard() === "To enter the giveaway you now need to have followed on or before 28 November 2026.", "the bot says the new date");
    await w.boss("!giveaway set follows 20261128");
    ok(/28 November 2026/.test(await heard()), "and says it again if the same date is set again, so a command is never met with silence");
    await w.boss("!giveaway set follows off");
    ok(await heard() === "The giveaway no longer has a follow date.", "it says when the date is removed");
    await w.chat("user1", "!giveaway set follows 20261101");
    ok(await heard() === "", "a viewer's attempt says nothing in chat");
    await w.boss("!giveaway show follows");
    ok(await heard() === "There's no follow date.", "asking is answered in chat too");
    await w.boss("!giveaway set follows 20261131");
    ok(await heard() === "That isn't a date. Try !giveaway set follows 20261128, or off.", "and so is a date that isn't real");
    w.service.stop();
    w = await world({ WHEEL_CONFIRM: "1", WHEEL_SAY_FOLLOW_DATE: "Follow by {date}!", WHEEL_SAY_FOLLOW_OFF: "" }).go();
    await w.boss("!giveaway set follows 20261128"); await w.clock.advance(10000); await w.boss("!giveaway set follows off"); await w.clock.advance(10000);
    ok(w.said.join(" / ") === "Follow by 28 November 2026!", "the wording is a setting, and an empty one says nothing (" + w.said.join(" / ") + ")");
    w.service.stop();
    w = await world({ WHEEL_SE_TOKEN: "" }).go();
    await w.boss("!giveaway set follows 20261128"); await w.clock.advance(10000);
    ok(w.said.length === 0 && /28 November 2026/.test(w.state().notice.text), "with replies off the wheel still confirms it");
    w.service.stop();
  }

  console.log("\n[the bot answers commands]");
  {
    const mod = { moderator: true };
    ok(S.readConfig({ WHEEL_SE_TOKEN: "t" }, { clientId: "c" }).cfg.confirm === true, "confirmations are on unless turned off");
    w = await world({ WHEEL_CONFIRM: "1", WHEEL_START_OPEN: "0" }).go();
    const heard = async () => { await w.clock.advance(20000); return w.said.splice(0).join(" / "); };
    const says = async (command, text, msg) => { await w.boss(command); const got = await heard(); ok(got === text, msg + " (" + got + ")"); };
    await says("!giveaway spin", "There is nobody on the wheel yet.", "why a spin did nothing");
    await says("!giveaway reroll", "There has been no draw yet.", "a re-roll with nothing to re-roll");
    await says("!giveaway show winner", "There has been no draw yet.", "or no winner to show");
    await says("!giveaway open", "Giveaway entries are open, type !enter to join. Followers and subscribers can enter.", "opening says how to join and who can");
    await w.chat("user1", "!enter"); await w.chat("user2", "!enter");
    ok(await heard() === "", "viewers who get in are not answered");
    await says("!giveaway set who subscribers", "Only subscribers can enter. / @user1 @user2 sorry, this giveaway is for subscribers.", "a new rule is said before anyone it removes is told");
    await says("!giveaway show who", "Only subscribers can enter.", "asking who can enter");
    await says("!giveaway set who everyone", "Try !giveaway set who followers, subscribers or anyone.", "a rule that isn't one");
    await w.boss("!giveaway set who anyone"); await w.boss("!giveaway set follows 20261101"); await heard();
    await says("!giveaway open", "Giveaway entries are open, type !enter to join. To enter, you need to have followed on or before 1 November 2026.", "opening with a follow date");
    await w.boss("!giveaway set follows off"); await heard();
    await says("!giveaway add Handy, @Dee", "Added Handy, Dee to the wheel.", "who was added by hand");
    await says("!giveaway remove @dee", "Removed Dee from the giveaway.", "who was removed, without pinging them");
    await says("!giveaway remove nobody", "Nobody called nobody is in the giveaway.", "and a name that isn't there");
    for (const typed of ["!giveaway clear", "!enter", "/clear"]) await says("!giveaway remove " + typed, "Nobody called " + typed + " is in the giveaway.", "a reply never starts with what was typed, so the bot can't be made to run it");
    await w.chat("moddy", "!enter @user1", mod);
    ok(await heard() === "user1 is on the wheel.", "someone a moderator enters is confirmed");
    await w.chat("moddy", "!enter @user1", mod);
    ok(await heard() === "user1 is already on the wheel.", "or said to be on already");
    await w.chat("moddy", "!enter @nobodyhere", mod);
    ok(/There's no Twitch account called nobodyhere\./.test(await heard()), "or not to exist");
    await says("!giveaway close", "Giveaway entries are closed, with 2 on the wheel.", "closing says how many are on");
    await w.chat("moddy", "!enter @user2", mod);
    ok(await heard() === "Entries are closed.", "a moderator is told entries are closed");
    await w.chat("user2", "!enter");
    ok(await heard() === "", "a viewer is not, so closed entries can't fill chat");
    await w.boss("!giveaway spin"); await w.boss("!giveaway spin"); await w.boss("!giveaway spin"); await w.boss("!giveaway spin"); await w.clock.advance(60000);
    const burst = w.said.splice(0);
    ok(burst.filter((m) => /in the queue/.test(m)).length <= 2 && burst.filter((m) => /Congratulations/.test(m)).length === 2, "a command typed over and over is not answered each time, and queues one more draw only (" + burst.join(" / ") + ")");
    await says("!giveaway clear", "The wheel has been cleared. Entries are closed.", "clearing");
    await says("!giveaway wipe", "The giveaway has been reset, and its draw history removed.", "wiping");
    await w.chat("user1", "!giveaway open"); await w.chat("user1", "!giveaway nonsense"); await w.boss("!giveaway dance");
    ok(await heard() === "", "viewers' commands and words that aren't commands get nothing");
    w.service.stop();

    w = await world({ WHEEL_CONFIRM: "1", WHEEL_MAX_ENTRIES: "1" }).go();
    await w.boss("!giveaway add Ann, Ben"); await w.clock.advance(5000);
    ok(w.said.splice(0).join() === "Added Ann to the wheel. The wheel is full, so the rest weren't added.", "a full wheel is said");
    await w.chat("moddy", "!enter @user1", mod); await w.clock.advance(5000);
    ok(w.said.join() === "The wheel is full, so User1 wasn't added.", "for a moderator's entry too (" + w.said.join(" / ") + ")");
    w.service.stop();

    w = await world().go();
    await w.boss("!giveaway open"); await w.boss("!giveaway close"); await w.boss("!giveaway set follows 20261101"); await w.boss("!giveaway add Ann"); await w.clock.advance(20000);
    ok(w.said.length === 0, "with WHEEL_CONFIRM off the bot answers no commands");
    await w.boss("!giveaway spin"); await w.clock.advance(20000);
    ok(w.said.length === 1 && /Congratulations/.test(w.said[0]), "and still congratulates winners");
    w.service.stop();
  }

  console.log("\n[telling people they are in]");
  {
    const on = { WHEEL_SAY_ENTERED: undefined };
    const standard = "@user1 you're in the giveaway, good luck!";
    ok(S.readConfig({ WHEEL_SE_TOKEN: "t" }, { clientId: "c" }).cfg.messages.entered === "{names} you're in the giveaway, good luck!", "it is on unless turned off");
    w = await world(on).go();
    const heard = async () => { await w.clock.advance(20000); return w.said.splice(0).join(" / "); };
    await w.chat("user1", "!enter");
    let got = await heard();
    ok(got === standard, "someone who gets in is told, even with command answers off (" + got + ")");
    await w.chat("user1", "!enter");
    ok(await heard() === "@user1 you're already in the giveaway, good luck!", "asking again while on the wheel is told they are in already");
    await w.chat("user1", "!enter");
    ok(await heard() === "", "but not over and over");
    await w.clock.advance(600000); await w.chat("user1", "!join");
    ok((await heard()).indexOf("@user1 you're already in the giveaway, good luck!") !== -1, "and again once ten minutes have passed");
    await w.chat("subby", "!enter", { subscriber: true, id: "77" });
    ok(await heard() === "@subby you're in the giveaway, good luck!", "a subscriber let straight in is told too");
    await w.boss("!giveaway remove user1"); await w.chat("user1", "!enter");
    ok(await heard() === standard, "getting in again is said again, however soon");
    let release; const held = new Promise((r) => { release = r; });
    w.follow = async () => { await held; return null; };
    await w.chat("user2", "!enter");
    ok(await heard() === "", "nothing is said while someone is still being checked");
    release(); w.follow = null;
    ok(await heard() === "@user2 you're in the giveaway, good luck!", "only once they have passed");
    await w.chat("user9", "!enter");
    got = await heard();
    ok(got === "@user9 sorry, you need to be following to enter this giveaway.", "someone turned away is not told they are in (" + got + ")");
    await w.boss("!giveaway add Handy"); await w.boss("!giveaway set follows 20261101"); await w.boss("!giveaway set follows off");
    ok(await heard() === "", "adding by hand, and checking people again, tell nobody they are in");
    w.service.stop();

    w = await world(Object.assign({ WHEEL_WHO: "anyone" }, on)).go();
    for (let i = 100; i < 160; i++) await w.chat("viewer" + i, "!enter");
    await w.clock.advance(60000);
    const named = w.said.join(" ").match(/@viewer\d+/g) || [];
    ok(named.length === 60 && new Set(named).size === 60 && w.said.length < 12 && w.said.every((m) => m.length <= 500), "many joining at once share a few messages, each named once (" + w.said.length + " messages)");
    w.service.stop();

    w = await world(Object.assign({ WHEEL_WHO: "anyone" }, on)).go();
    await w.chat("user1", "!enter"); await w.boss("!giveaway remove user1"); await w.chat("user2", "!enter"); await w.boss("!giveaway set who subscribers");
    await w.clock.advance(20000);
    ok(!/you're in/.test(w.said.join()), "someone taken off before the bot spoke is not then told they are in (" + w.said.join(" / ") + ")");
    w.service.stop();

    w = await world(Object.assign({ WHEEL_WHO: "anyone" }, on)).go();
    await w.chat("user1", "!enter"); await w.chat("user1", "!enter"); await w.clock.advance(20000);
    ok(w.said.join(" / ") === standard, "twice before the bot spoke gets one answer (" + w.said.join(" / ") + ")");
    w.service.stop();

    w = await world({ WHEEL_WHO: "anyone", WHEEL_SAY_ALREADY: "" }).go();
    await w.chat("user1", "!enter"); await w.chat("user1", "!enter"); await w.clock.advance(20000);
    ok(w.said.length === 0, "it can be turned off");
    w.service.stop();

    w = await world({ WHEEL_SAY_ENTERED: "Welcome {names}!" }).go();
    await w.chat("moddy", "!enter @user1", { moderator: true }); await w.clock.advance(20000);
    ok(w.said.length === 0, "someone a moderator enters gets the moderator's answer instead, not this one too");
    await w.chat("user2", "!enter"); await w.clock.advance(20000);
    ok(w.said.join() === "Welcome @user2!", "the wording is a setting");
    w.service.stop();
  }

  console.log("\n[leaving]");
  {
    const env = { WHEEL_WHO: "anyone" };
    w = await world(env).go();
    const heard = async () => { await w.clock.advance(20000); return w.said.splice(0).join(" / "); };
    await w.chat("user1", "!enter"); await w.chat("user2", "!enter"); await w.chat("user1", "!LEAVE please");
    ok(w.names() === "user2", "!leave takes off whoever typed it, and nobody else (" + w.names() + ")");
    let got = await heard();
    ok(got === "@user1 you've left the giveaway.", "the bot tells them (" + got + ")");
    await w.chat("user1", "!leave"); await w.chat("user3", "!leave"); await w.chat("user2", "please !leave");
    ok(w.names() === "user2" && await heard() === "", "nothing happens for someone who isn't on the wheel, or away from the start of a message");
    await w.chat("user1", "!leave @user2"); await w.chat("user2", "!leave @user1"); await w.chat("moddy", "!leave @user2", { moderator: true });
    ok(w.names() === "user2" && await heard() === "", "naming somebody takes nobody off");
    await w.chat("user1", "!enter");
    ok(w.names() === "user2,user1", "they can enter again");
    await w.chat("user1", "!leave");
    ok(w.names() === "user2" && await heard() === "", "and leave again, without the bot repeating itself");
    await w.boss("!giveaway close"); await w.chat("user2", "!leave");
    ok(w.names() === "", "leaving works while entries are closed");
    await w.boss("!giveaway add User4"); await w.chat("user4", "!leave");
    ok(w.names() === "", "and for someone a moderator added by hand");
    w.service.stop();

    w = await world(env).go();
    await w.chat("user1", "!enter"); await w.chat("user2", "!enter"); await w.boss("!giveaway spin");
    const left = w.names(), winner = left === "user1" ? "user2" : "user1";
    await w.chat(winner, "!leave"); await w.chat(winner, "!enter");
    ok(w.names() === left, "a winner can't use it to get back on (" + w.names() + ")");
    w.service.stop();

    w = await world({ WHEEL_SAY_ENTERED: undefined }).go();
    let release; const held = new Promise((r) => { release = r; });
    w.follow = async () => { await held; return null; };
    await w.chat("user1", "!enter"); await w.chat("user1", "!leave"); release();
    got = await heard();
    ok(w.names() === "" && w.state().checking === 0 && got === "@user1 you've left the giveaway.", "someone still being checked can leave, and isn't put on afterwards (" + got + ")");
    w.service.stop();

    w = await world({ WHEEL_WHO: "anyone", WHEEL_LEAVE_WORDS: "!out", WHEEL_SAY_LEFT: "" }).go();
    await w.chat("user1", "!enter"); await w.chat("user1", "!leave");
    const stayed = w.names(); await w.chat("user1", "!out");
    ok(stayed === "user1" && w.names() === "" && await heard() === "", "the word and the reply are settings");
    w.service.stop();
  }

  console.log("\n[several entered at once]");
  {
    const mod = { moderator: true };
    const env = { WHEEL_CONFIRM: "1", WHEEL_SAY_ENTERED: undefined };
    w = await world(env).go();
    const heard = async (ms) => { await w.clock.advance(ms || 20000); return w.said.splice(0); };
    await w.chat("moddy", "!enter @user1 @user2 @user3", mod);
    let got = await heard();
    ok(got.length === 1 && got[0] === "@User1 @User2 @User3 are on the wheel.", "three names get one reply (" + got.join(" / ") + ")");
    await w.chat("moddy", "!enter @user1 @user2", mod);
    got = await heard();
    ok(got.length === 1 && got[0] === "Already on the wheel: User1, User2.", "so do ones already on (" + got.join(" / ") + ")");
    await w.boss("!giveaway set follows 20261101"); await heard();
    await w.boss("!giveaway clear"); await heard();
    await w.chat("moddy", "!enter @user1 @user3 @user9 @nobodyhere", mod);
    got = await heard();
    ok(got.length === 1 && got[0] === "@User1 is on the wheel. Not following: @User9. Followed after 1 November 2026: @User3. No Twitch account called nobodyhere.", "a mix of answers still makes one reply, with the reasons in it (" + got.join(" / ") + ")");
    await w.boss("!giveaway clear"); await w.boss("!giveaway set follows off"); await heard();
    let release; const held = new Promise((r) => { release = r; });
    w.follow = async (id) => { if (id === "2") await held; return null; };
    await w.chat("moddy", "!enter @user1 @user2", mod);
    ok((await heard(5000)).length === 0, "it waits for everyone to be checked");
    got = await heard(8000);
    ok(got.length === 1 && got[0] === "@User1 is on the wheel. Still checking: User2.", "but not for ever, and says who it is still waiting for (" + got.join(" / ") + ")");
    release();
    got = await heard();
    ok(got.length === 1 && got[0] === "@User2 is on the wheel.", "who is answered once checked (" + got.join(" / ") + ")");
    w.follow = () => new Promise(() => {});
    await w.boss("!giveaway clear"); await heard();
    await w.chat("moddy", "!enter @user1 @user2", mod); await w.boss("!giveaway clear");
    got = await heard(30000);
    ok(got.join() === "The wheel has been cleared. Entries are open.", "clearing the wheel drops an answer still waiting (" + got.join(" / ") + ")");
    w.follow = null;
    await w.chat("moddy", "!enter @user3", mod);
    got = await heard();
    ok(got.join() === "User3 is on the wheel.", "one name is answered as before (" + got.join(" / ") + ")");
    w.service.stop();

    w = await world(Object.assign({ WHEEL_WHO: "anyone" }, env)).go();
    await w.chat("moddy", "!enter " + Array.from({ length: 40 }, (x, i) => "@user" + (1000 + i)).join(" "), mod);
    await w.clock.advance(60000);
    const named = w.said.join(" ").match(/@User\d+/g) || [];
    ok(named.length === 40 && w.said.every((m) => m.length <= 500) && w.said.length <= 2, "a great many names are split only as far as chat needs (" + w.said.length + " messages)");
    w.service.stop();

    w = await world({ WHEEL_CONFIRM: "0" }).go();
    await w.chat("user8", "hello"); await w.chat("user9", "hello");
    await w.chat("moddy", "!enter @user8 @user9", mod); await w.clock.advance(20000);
    ok(w.said.join() === "@user8 @user9 sorry, you need to be following to enter this giveaway." || w.said.join() === "@User8 @User9 sorry, you need to be following to enter this giveaway.", "with command answers off, those turned away are still told why (" + w.said.join(" / ") + ")");
    w.service.stop();
  }

  console.log("\n[several entered at once, never seen in chat]");
  {
    w = await world({ WHEEL_CONFIRM: "1" }).go();
    await w.chat("moddy", "!enter @user1 @user8 @user9", { moderator: true }); await w.clock.advance(20000);
    ok(w.said.length === 1 && w.said[0] === "@User1 is on the wheel. Ask these to chat and try again if they subscribe: User8, User9.", "people who might be subscribers are not said to be turned away (" + w.said.join(" / ") + ")");
    w.service.stop();
  }

  console.log("\n[what the log shows]");
  {
    w = await world({ WHEEL_WHO: "anyone" }).go();
    await w.boss("!giveaway add Ann, Ben, Cat");
    await w.boss("!giveaway spin"); await w.clock.advance(20000); await w.boss("!giveaway spin"); await w.clock.advance(20000);
    const logged = () => w.logs.join("\n");
    ok(w.said.length === 2 && /Draw 1: Ann[\s\S]*accepted: Congratulations @ann[\s\S]*Draw 2: Ben[\s\S]*accepted: Congratulations @ben/.test(logged()), "two single spins in a row both congratulate, and the log shows each draw and message (" + w.said.join(" / ") + ")");
    ok(!/Not congratulating/.test(logged()), "nothing is said to be dropped when nothing was");
    await w.boss("!giveaway spin"); await w.clock.advance(5000); await w.boss("!giveaway clear"); await w.clock.advance(20000);
    ok(w.said.length === 2 && /Not congratulating cat, because the wheel was cleared/.test(logged()), "a message dropped by clearing too soon is logged");
    ok(!/se-secret|access-|refresh-/.test(logged()), "without any token");
    w.service.stop();
  }

  console.log("\n[a winner who has been shown keeps their message]");
  {
    // With the standard timings the wheel shows a winner about 7 seconds after the draw, and the bot speaks at 10.
    const go = async (env, opts) => { const x = await world(Object.assign({ WHEEL_WHO: "anyone" }, env || {}), opts).go(); return x; };
    const won = (x) => x.said.filter((m) => /Congratulations/.test(m)).map((m) => m.split(",")[0].replace("Congratulations ", "")).join();
    for (const verb of ["clear", "wipe"]) {
      w = await go(); await w.boss("!giveaway add Ann, Ben");
      await w.boss("!giveaway spin"); await w.clock.advance(8000); await w.boss("!giveaway " + verb); await w.clock.advance(20000);
      ok(won(w) === "@ann", "!giveaway " + verb + " just after the reveal still congratulates the winner (" + won(w) + ")");
      ok(!/ann/i.test(fs.readFileSync(path.join(w.dir, "wheel-state.json"), "utf8")) === (verb === "wipe"), verb === "wipe" ? "and after a wipe their name is gone once it is said" : "while a clear keeps the draw history as before");
      w.service.stop();
      w = await go(); await w.boss("!giveaway add Ann, Ben");
      await w.boss("!giveaway spin"); await w.clock.advance(5000); await w.boss("!giveaway " + verb); await w.clock.advance(20000);
      ok(won(w) === "" && /before it showed them/.test(w.logs.join()), "!giveaway " + verb + " before the reveal cancels it");
      w.service.stop();
    }
    w = await go(); await w.boss("!giveaway add Ann, Ben, Cat");
    await w.boss("!giveaway spin 3"); await w.clock.advance(9000); await w.boss("!giveaway clear"); await w.clock.advance(60000);
    ok(won(w) === "@ann", "of several, only those already shown are congratulated after a clear (" + won(w) + ")");
    w.service.stop();

    w = await go(); await w.boss("!giveaway add Ann, Ben"); await w.boss("!giveaway spin"); await w.clock.advance(2000);
    w.service.stop();
    let next = await go({}, { dir: w.dir }); await next.clock.advance(20000);
    ok(won(next) === "@ann", "a winner's message waiting through a restart is still sent (" + won(next) + ")");
    next.service.stop();
    next = await go({}, { dir: w.dir }); await next.clock.advance(200000);
    ok(won(next) === "", "and is not sent a second time after another");
    next.service.stop();

    w = await go(); await w.boss("!giveaway add Ann"); await w.boss("!giveaway spin"); await w.clock.advance(2000); w.service.stop();
    const file = path.join(w.dir, "wheel-state.json"), kept = JSON.parse(fs.readFileSync(file, "utf8"));
    kept.owed.forEach((o) => { o.at -= 600000; });
    fs.writeFileSync(file, JSON.stringify(kept));
    next = await go({}, { dir: w.dir }); await next.clock.advance(20000);
    ok(won(next) === "" && /too long after their draw/.test(next.logs.join()), "one from long ago is dropped, not sprung on chat");
    next.service.stop();

    w = await go(); await w.boss("!giveaway add Ann"); await w.boss("!giveaway spin"); await w.clock.advance(2000); w.service.stop();
    const owedNow = () => JSON.parse(fs.readFileSync(path.join(w.dir, "wheel-state.json"), "utf8")).owed.length;
    next = await go({}, { dir: w.dir, seStatus: 401 }); await next.clock.advance(30000);
    ok(won(next) === "" && owedNow() === 1, "while the bot cannot speak it stays owed");
    next.seStatus = 200; await next.service.replies.check(); await next.clock.advance(10000);
    ok(won(next) === "@ann" && owedNow() === 0, "and is sent once it can (" + won(next) + ")");
    next.service.stop();

    w = await go({ WHEEL_SE_TOKEN: "" }); await w.boss("!giveaway add Ann"); await w.boss("!giveaway spin"); await w.clock.advance(20000);
    ok(JSON.parse(fs.readFileSync(path.join(w.dir, "wheel-state.json"), "utf8")).owed.length === 0, "with replies off nothing is owed");
    ok(w.state().timings.spin === 6000 && w.state().timings.card === 6000, "the overlay can read the lengths the service times things by");
    w.service.stop();
    w = await go({ WHEEL_SPIN_SECONDS: "9", WHEEL_CARD_SECONDS: "4.5" });
    ok(w.state().timings.spin === 9000 && w.state().timings.card === 4500, "including changed ones");
    w.service.stop();
  }

  console.log("\n[checking messages reach chat]");
  {
    const health = async (x) => { if (!x.service.server.listening) await new Promise((r) => x.service.server.listen(0, "127.0.0.1", r)); return (await fetch("http://127.0.0.1:" + x.service.server.address().port + "/health")).json(); };
    const echo = (x, text) => x.chat("streamelements", text, { moderator: true, id: "se-bot" });
    w = await world().go();
    await w.chat("user9", "!enter"); await w.clock.advance(3000); await echo(w, w.said[0]); await w.clock.advance(30000);
    let h = await health(w);
    ok(h.ok && !/Not seen in chat/.test(w.logs.join()), "a message that shows up in chat raises nothing (" + h.problems.join() + ")");
    await w.chat("user8", "!enter"); await w.clock.advance(3000);
    ok((await health(w)).ok, "a message is given time to arrive");
    await w.clock.advance(25000); h = await health(w);
    ok(!h.ok && /wasn't seen in chat/.test(h.problems.join()), "one that never shows up is reported on /health");
    ok(!/user8|following/i.test(JSON.stringify(h)), "without its words, which can say why someone was turned away");
    ok(w.logs.some((l) => /^Not seen in chat: @user8 sorry/.test(l)), "the log has them");
    await w.chat("user7", "!enter"); await w.clock.advance(3000); await echo(w, "  " + w.said[2].replace(" ", "  ") + " \udb40\udc00"); await w.clock.advance(100);
    ok((await health(w)).ok, "and the next one seen clears it, whatever spacing or hidden characters chat adds");
    await w.chat("user6", "!enter"); await w.clock.advance(3000); w.sockets[w.sockets.length - 1].emit("close"); await w.clock.advance(40000);
    ok((await health(w)).ok, "nothing is claimed when chat dropped while it was waiting");
    w.sayStatus = 500; await w.chat("user5", "!enter"); await w.clock.advance(40000);
    ok(!/Not seen in chat: @user5/.test(w.logs.join()), "a message StreamElements refused is reported as refused, not as unseen");
    w.service.stop();
  }

  console.log("\n[asking again after chat was lost]");
  {
    const asked = (x) => x.said.filter((m) => /lost touch with chat/.test(m));
    const goQuiet = async (x) => { await x.clock.advance(420000); };
    w = await world().go();
    w.sockets[0].emit("close"); await w.clock.advance(10000);
    ok(w.sockets.length === 2 && asked(w).length === 0, "a reconnection of a second or so asks nothing");
    await goQuiet(w);
    ok(asked(w).length === 1 && asked(w)[0] === "I lost touch with chat for a bit. If you tried to enter and aren't on the wheel, please type !enter again.", "after longer out of reach it asks people to try again (" + w.said.join(" / ") + ")");
    w.service.stop();

    w = await world({ WHEEL_START_OPEN: "0" }).go();
    await goQuiet(w);
    ok(asked(w).length === 0, "not while entries are closed");
    w.service.stop();

    const restart = async (away, env) => {
      const first = await world(env).go(); first.service.stop();
      const note = path.join(first.dir, "wheel-alive.json");
      ok(fs.existsSync(note), "a stop notes when chat was last there");
      fs.writeFileSync(note, JSON.stringify({ at: createClock(new Date(2026, 11, 10, 12).getTime()).now() - away }));
      const second = world(env, { dir: first.dir });
      await second.go(); await second.clock.advance(10000);
      second.service.stop();
      return second;
    };
    ok(asked(await restart(60000)).length === 1, "a restart after a while away asks too");
    ok(asked(await restart(2000)).length === 0, "a quick restart does not");
    ok(asked(await restart(60000, { WHEEL_SAY_MISSED: "" })).length === 0, "and an empty message turns it off");
  }

  console.log("\n[repeats with hidden characters]");
  {
    // What chat tools add so that the same message can be sent twice.
    for (const [label, hidden] of [["a tag character", " \udb40\udc00"], ["a tag character with no space", "\udb40\udc00"], ["a zero width space", " \u200b"], ["a joining mark", " \u034f"]]) {
      w = await world({ WHEEL_WHO: "anyone" }).go();
      await w.boss("!giveaway add Ann, Ben, Cat"); await w.boss("!giveaway spin"); await w.clock.advance(30000);
      await w.boss("!giveaway spin" + hidden); await w.clock.advance(30000);
      ok(w.state().draw.id === 2 && w.said.length === 2, "a repeated !giveaway spin carrying " + label + " still draws and congratulates (" + w.said.length + ")");
      w.service.stop();
    }
    w = await world({ WHEEL_WHO: "anyone" }).go();
    const hidden = " \udb40\udc00";
    await w.boss("!giveaway close" + hidden);
    ok(w.state().open === false, "so does closing");
    await w.boss("!giveaway open" + hidden); await w.chat("user1", "!enter" + hidden);
    await w.chat("moddy", "!enter @user2" + hidden, { moderator: true }); await w.clock.advance(100);
    ok(w.state().open === true && w.names() === "user1,User2", "opening, joining and entering someone (" + w.names() + ")");
    await w.boss("!giveaway wipe" + hidden);
    ok(w.names() === "", "and a wipe, which takes nothing after it");
    ok(w.logs.some((l) => l === "Command: !giveaway close (sent with a hidden character, which was ignored)") && !w.logs.some((l) => /Command: !enter/.test(l)), "the log shows each command and says when something hidden came with it");
    await w.boss("!giveaway close");
    ok(w.logs.indexOf("Command: !giveaway close") !== -1, "and nothing of the sort for a plain one");
    w.service.stop();
  }

  console.log("\n[a spin typed early waits its turn]");
  {
    // With the standard timings a draw is on screen for 13 seconds, and the next waits 2 more.
    const env = { WHEEL_WHO: "anyone", WHEEL_CONFIRM: "1" };
    const start = async (extra, opts) => { const x = await world(Object.assign({}, env, extra || {}), opts).go(); await x.boss("!giveaway add Ann, Ben, Cat, Dee, Eve"); await x.clock.advance(5000); x.said.length = 0; return x; };
    const draws = (x) => (x.state().draw ? x.state().draw.id : 0);
    const won = (x) => x.said.filter((m) => /Congratulations/.test(m)).length;

    w = await start();
    await w.boss("!giveaway spin"); await w.clock.advance(11000); await w.boss("!giveaway spin");
    ok(draws(w) === 1 && w.state().notice.text === "A !giveaway spin is in the queue, one moment", "just after the winner is announced, the wheel says the spin is queued (" + w.state().notice.text + ")");
    await w.clock.advance(2000);
    ok(w.said.indexOf("A !giveaway spin is in the queue, one moment.") !== -1, "and so does the bot (" + w.said.join(" / ") + ")");
    await w.clock.advance(1900);
    ok(draws(w) === 1, "it is not made until the overlay has had time to finish");
    await w.clock.advance(200);
    ok(draws(w) === 2, "then it is, without being typed again");
    await w.clock.advance(60000);
    ok(draws(w) === 2 && won(w) === 2, "once, and that winner is congratulated too");
    w.service.stop();

    w = await start();
    await w.boss("!giveaway spin"); await w.clock.advance(1000);
    await w.boss("!giveaway spin"); await w.boss("!giveaway spin"); await w.boss("!giveaway spin 2"); await w.clock.advance(120000);
    ok(draws(w) === 2 && w.state().draw.rounds.length === 2 && won(w) === 3, "only one waits, and the latest takes its place (" + draws(w) + " draws, " + won(w) + " winners)");
    w.service.stop();

    w = await start();
    await w.boss("!giveaway spin"); await w.clock.advance(1000); await w.boss("!giveaway spin"); await w.clock.advance(14100);
    await w.boss("!giveaway spin");
    ok(draws(w) === 2, "one typed while the queued draw is on screen waits as well");
    await w.clock.advance(60000);
    ok(draws(w) === 3, "and follows it");
    w.service.stop();

    for (const verb of ["clear", "wipe"]) {
      w = await start();
      await w.boss("!giveaway spin"); await w.clock.advance(11000); await w.boss("!giveaway spin"); await w.boss("!giveaway " + verb);
      await w.boss("!giveaway add Fay"); await w.clock.advance(60000);
      ok(!w.said.some((m) => /Congratulations @fay/i.test(m)) && (verb === "wipe" ? !w.state().draw : draws(w) === 1), "!giveaway " + verb + " drops a waiting spin");
      w.service.stop();
    }

    w = await start();
    await w.boss("!giveaway spin"); await w.clock.advance(2000); await w.boss("!giveaway spin"); await w.boss("!giveaway close"); await w.clock.advance(60000);
    ok(draws(w) === 2, "closing entries does not");
    w.service.stop();

    w = await start();
    await w.boss("!giveaway spin"); await w.clock.advance(2000); await w.boss("!giveaway reroll"); await w.clock.advance(60000);
    ok(draws(w) === 2 && w.state().draw.rounds[0].pool.length === 5, "an early re-roll waits too, then puts the winner back and draws");
    w.service.stop();

    w = await start();
    await w.boss("!giveaway spin"); await w.clock.advance(2000); await w.boss("!giveaway spin");
    for (const n of ["ann", "ben", "cat", "dee", "eve"]) await w.boss("!giveaway remove " + n);
    await w.clock.advance(60000);
    ok(draws(w) === 1 && w.said.some((m) => /nobody on the wheel/.test(m)), "if there is nobody left when its turn comes, it says so");
    w.service.stop();

    w = await start();
    await w.boss("!giveaway spin"); await w.clock.advance(2000); await w.chat("viewer", "!giveaway spin"); await w.clock.advance(60000);
    ok(draws(w) === 1, "a viewer cannot queue one");
    w.service.stop();

    w = await start();
    await w.boss("!giveaway spin"); await w.clock.advance(2000); await w.boss("!giveaway spin"); w.service.stop();
    await w.clock.advance(60000);
    const next = await world(env, { dir: w.dir }).go(); await next.clock.advance(60000);
    ok(draws(next) === 1, "a restart does not spring a waiting spin on anyone");
    next.service.stop();

    w = await start({ WHEEL_CONFIRM: "0" });
    await w.boss("!giveaway spin"); await w.clock.advance(2000); await w.boss("!giveaway spin"); await w.clock.advance(60000);
    ok(draws(w) === 2 && !w.said.some((m) => /queue/.test(m)), "with command answers off it still queues, and only the wheel says so");
    w.service.stop();
  }

  console.log("\n[who may enter, from chat]");
  {
    const mod = { moderator: true };
    w = await world({ WHEEL_WHO: "anyone" }).go();
    const said = () => (w.state().notice || {}).text;
    await w.chat("user1", "!enter"); await w.chat("user9", "!enter"); await w.chat("subby", "!enter", { subscriber: true, id: "77" });
    await w.chat("streamer", "!enter", { broadcaster: true, id: "900" }); await w.boss("!giveaway add Handy");
    await w.chat("user9", "!giveaway set who subscribers");
    ok(w.names() === "user1,user9,subby,streamer,Handy", "a viewer cannot change who may enter");
    await w.boss("!giveaway show who");
    ok(said() === "Anyone can enter", "asking shows the rule in force (" + said() + ")");
    await w.chat("moddy", "!giveaway set who FOLLOWERS", mod); await w.clock.advance(3000);
    ok(said() === "Followers and subscribers can enter" && w.names() === "user1,subby,streamer,Handy", "a stricter rule checks the wheel again, and keeps subscribers, the broadcaster and anyone added by hand (" + w.names() + ")");
    ok(w.said.join() === "@user9 sorry, you need to be following to enter this giveaway.", "the one who comes off is told why (" + w.said.join(" / ") + ")");
    await w.chat("user1", "now subscribed", { subscriber: true });
    const looked = w.lookups.length;
    await w.boss("!giveaway set who subscribers"); await w.clock.advance(3000);
    ok(said() === "Only subscribers can enter" && w.names() === "user1,subby,streamer,Handy" && w.lookups.length === looked, "subscribers only goes by their latest badges, and needs no lookups (" + w.names() + ")");
    await w.chat("user2", "!enter"); await w.clock.advance(3000);
    ok(!/user2/.test(w.names()) && /@user2 sorry, this giveaway is for subscribers/.test(w.said.join()), "new entries follow the new rule");
    await w.boss("!giveaway set who anyone");
    await w.chat("user2", "!enter"); await w.clock.advance(100);
    ok(said() === "Anyone can enter" && /user2/.test(w.names()), "after loosening it, someone turned away can enter again at once");
    for (const bad of ["everyone", "followers please", "mods"]) {
      await w.boss("!giveaway set who " + bad);
      ok(said() === "Try !giveaway set who followers, subscribers or anyone", "\"" + bad + "\" is not a rule");
    }
    await w.boss("!giveaway set follows 20261101"); await w.boss("!giveaway set who subscribers");
    ok(said() === "Subscribers who followed on or before 1 November 2026", "with a follow date, both are said (" + said() + ")");
    await w.boss("!giveaway set follows off"); await w.boss("!giveaway wipe"); await w.boss("!giveaway close"); await w.boss("!giveaway open");
    ok(said() === "Only subscribers can enter", "the rule outlasts a wipe, and is shown when entries open");
    w.service.stop();
    const again = world({ WHEEL_WHO: "followers" }, { dir: w.dir, signedOut: true });
    await again.go(); await again.boss("!giveaway show who");
    ok(again.state().notice.text === "Only subscribers can enter", "and a restart, winning over the settings file");
    again.service.stop();

    w = await world({ WHEEL_WHO: "anyone" }).go();
    await w.chat("user9", "!enter"); await w.chat("user1", "!enter", { subscriber: false });
    await w.boss("!giveaway spin"); await w.clock.advance(15000);
    await w.boss("!giveaway set who subscribers"); await w.chat("subby", "!enter", { subscriber: true, id: "77" });
    await w.boss("!giveaway reroll");
    ok(w.state().draw.id === 2 && w.state().draw.rounds[0].pool.map((e) => e.name).join() === "subby", "a re-roll does not bring back an earlier winner the new rule leaves out");
    w.service.stop();
  }

  console.log("\n[the channel from the token]");
  {
    w = world(); w.access = "changed"; await w.go();
    ok(w.renewals.length === 1 && JSON.parse(fs.readFileSync(path.join(w.dir, "twitch-token.json"))).clientId === "client", "renewing the sign-in keeps the Client ID with it");
    w.service.stop();
    w = await world({ WHEEL_CHANNEL: "" }).go();
    await w.chat("user1", "!enter");
    ok(w.problems.length === 0 && w.sockets[0].sent.indexOf("JOIN #streamer") !== -1 && w.names() === "user1", "with only the token, it joins that channel's chat and takes entries");
    w.service.stop();
    const copy = fs.readFileSync(path.join(w.dir, "wheel-channel.json"), "utf8");
    ok(!/se-secret/.test(copy), "the kept copy of the channel does not hold the token");
    const offline = world({ WHEEL_CHANNEL: "" }, { dir: w.dir, seDown: true });
    await offline.go(); await offline.chat("user2", "!enter");
    ok(offline.names() === "user1,user2", "entries are still taken after a restart while StreamElements cannot be reached");
    offline.service.stop();
    const other = world({ WHEEL_CHANNEL: "", WHEEL_SE_TOKEN: "another" }, { dir: w.dir, seDown: true });
    await other.go();
    ok(other.sockets.length === 0, "but a different token is never assumed to be the same channel");
    other.seDown = false; await other.clock.advance(400000);
    ok(other.sockets.length >= 1, "and it connects once StreamElements answers");
    other.service.stop();
    for (const opts of [{ seStatus: 401 }, { seProvider: "youtube" }]) {
      const refused = world({ WHEEL_CHANNEL: "" }, opts);
      await refused.go(); await new Promise((r) => refused.service.server.listen(0, "127.0.0.1", r));
      const health = await (await fetch("http://127.0.0.1:" + refused.service.server.address().port + "/health")).json();
      ok(!health.ok && refused.sockets.length === 0 && /channel isn't known/.test(health.problems.join()) && !/se-secret/.test(JSON.stringify(health)), "a token that does not name a Twitch channel joins nothing, and /health says why (" + health.problems.join() + ")");
      refused.service.stop();
    }
    ok(S.readConfig({ WHEEL_SE_TOKEN: "t" }, { clientId: "saved" }).problems.length === 0, "after signing in, the token is the only setting needed");
    ok(S.readConfig({ WHEEL_SE_TOKEN: "t" }, { access: "a" }).problems.join().includes("login your-client-id"), "without a saved Client ID it says how to sign in");
    ok(S.readConfig({}, { clientId: "saved" }).problems.length === 1, "and without a token or a channel it will not start");
  }

  console.log("\n[subscribers only, and nobody turned away]");
  w = await world({ WHEEL_WHO: "subscribers" }).go();
  await w.chat("user1", "!enter"); await w.chat("subby", "!enter", { subscriber: true });
  await w.clock.advance(3000);
  ok(w.names() === "subby" && w.lookups.length === 0 && w.said.join() === "@user1 sorry, this giveaway is for subscribers.", "subscribers only needs no lookups");
  w.service.stop();
  w = await world({ WHEEL_WHO: "anyone" }).go();
  await w.chat("user9", "!enter"); await w.boss("!giveaway close"); await w.chat("user8", "!enter");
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
  await w.boss("!giveaway spin");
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
  await w.boss("!giveaway clear"); held.splice(0).forEach((r) => r(null)); await w.clock.advance(100);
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
    ok(JSON.parse(fs.readFileSync(path.join(dir, "t.json"))).clientId === "c", "and the Client ID is saved with it");
    ok(JSON.parse(fs.readFileSync(path.join(dir, "t.json"))).refresh === "secret-r" && /ABCD/.test(shown.join()) && !/secret-/.test(shown.join()), "signing in shows the code, saves the sign-in and never prints it");
  }

  console.log("\n[drawing]");
  w = await world({ WHEEL_WHO: "anyone", WHEEL_SUB_WEIGHT: "3" }, { random: () => 0.5 }).go();
  await w.chat("ann", "!enter"); await w.chat("ben", "!enter", { subscriber: true }); await w.chat("cat", "!enter");
  await w.chat("fan", "!giveaway spin"); await w.chat("moddy", "!giveaway go", { moderator: true });
  ok(!w.state().draw, "a viewer cannot draw, and neither can a word that is not a number");
  ok(w.state().entries[1].weight === 3, "a subscriber's extra odds are on the list");
  await w.chat("moddy", "!giveaway spin", { moderator: true });
  let d = w.state().draw;
  ok(d.id === 1 && d.rounds.length === 1 && d.rounds[0].winner === "xben" && d.rounds[0].pool.length === 3, "the service picks the winner, by weight, and keeps who was on the wheel for it");
  ok(w.names() === "ann,cat", "the winner comes off the list");
  await w.chat("ben", "!enter", { subscriber: true });
  ok(w.names() === "ann,cat", "and cannot walk straight back on");
  await w.clock.advance(15000);
  await w.boss("!giveaway reroll");
  ok(w.state().draw.id === 2 && w.state().draw.rounds[0].pool.length === 3 && w.state().entries.length === 2, "a re-roll puts them back and draws again");
  await w.clock.advance(15000);
  await w.boss("!giveaway show winner");
  ok(w.state().replay.winner.winner === w.state().draw.rounds[0].winner, "the last winner can be shown again");
  await w.boss("!giveaway add @Dee, Eve"); await w.boss("!giveaway remove eve"); await w.boss("!giveaway spin 9");
  d = w.state().draw;
  ok(d.rounds.length === 3 && new Set(d.rounds.map((r) => r.winner)).size === 3 && w.state().entries.length === 0, "several winners are all different, and no more than there are");
  await w.clock.advance(60000);
  await w.boss("!giveaway spin");
  ok(w.state().draw.id === 3 && /nobody on the wheel/.test(w.state().notice.text), "an empty wheel says so");
  await w.boss("!giveaway clear"); await w.chat("ben", "!enter");
  ok(w.names() === "ben", "after clearing, anyone can join again");
  w.service.stop();
  w = await world({ WHEEL_WHO: "anyone", WHEEL_WHO_CAN_SPIN: "broadcaster", WHEEL_REMOVE_WINNER: "0", WHEEL_MAX_ENTRIES: "2", WHEEL_COMMAND: "!draw", WHEEL_JOIN_WORDS: "!raffle" }).go();
  await w.chat("a", "!raffle"); await w.chat("b", "!raffle"); await w.chat("c", "!raffle"); await w.chat("m", "!draw", { moderator: true });
  ok(w.names() === "a,b" && !w.state().draw, "the words, the cap and who may draw are settings");
  await w.boss("!draw spin");
  ok(w.state().draw.id === 1 && w.names() === "a,b", "and winners can be left on");
  w.service.stop();

  console.log("\n[winners joining again]");
  {
    w = await world().go();
    const ann = () => w.chat("user1", "!enter");
    await w.boss("!giveaway open"); await ann(); await w.boss("!giveaway spin"); await w.clock.advance(15000);
    await ann();
    ok(w.names() === "", "a winner can't walk straight back on");
    await w.boss("!giveaway open");
    ok(w.names() === "", "opening entries does not put them back by itself");
    const looked = w.lookups.length;
    await ann(); await w.clock.advance(100);
    ok(w.names() === "user1" && w.lookups.length === looked + 1, "after !giveaway open they can join again, and are checked again");
    await w.boss("!giveaway spin"); await w.clock.advance(15000); await ann();
    ok(w.names() === "", "winning again blocks them again until entries are opened again");
    await w.boss("!giveaway open"); delete w.followers[1]; await ann(); await w.clock.advance(100);
    ok(w.names() === "", "a winner who has since unfollowed does not get back in");
    w.followers[1] = day(2025, 3, 1); await w.clock.advance(40000);
    await w.chat("moddy", "!enter @user1", { moderator: true, id: "500" }); await w.clock.advance(100);
    ok(w.names() === "user1", "and a moderator can enter a released winner who qualifies");
    await w.boss("!giveaway spin"); await w.clock.advance(15000); await w.boss("!giveaway close"); await w.boss("!giveaway open"); await w.boss("!giveaway reroll");
    ok(w.state().draw.rounds[0].pool.length === 1, "a re-roll after reopening still puts the last winner back");
    w.service.stop();
    w = await world().go();
    await ann(); await w.boss("!giveaway spin"); await w.clock.advance(15000); await w.boss("!giveaway open");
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
      await w.chat("user1", "!enter", { name: "OldWinner" }); await w.boss("!giveaway spin"); await w.clock.advance(15000);
      await w.chat("user2", "!enter", { name: "OldEntrant" }); await w.chat("user9", "!enter", { name: "OldStranger" }); await w.clock.advance(100);
      await w.boss("!giveaway show winner"); await w.chat("moddy", "!enter @user2", { moderator: true, id: "500" });
    };
    await busy();
    await w.boss("!giveaway clear");
    ok(w.names() === "" && w.state().draw && /OldWinner/.test(JSON.stringify(w.state())), "!giveaway clear empties the wheel and keeps the history of draws");
    await w.clock.advance(1000); await w.boss("!giveaway show winner");
    ok(w.state().replay.winner.winner === "1", "so the last winner can still be shown");
    w.service.stop();

    await busy();
    const before = w.state();
    await w.chat("fan", "!giveaway wipe"); await w.boss("!giveaway wipe everything");
    ok(w.state().draw && w.names() !== "", "a viewer can't wipe, and nor can the word with anything after it");
    await w.boss("!giveaway wipe");
    const after = w.state();
    ok(!after.entries.length && !after.checking && after.draw === null && after.replay === null && after.notice === null, "!giveaway wipe leaves nothing on the wheel, and no draw, replay or message");
    ok(!/Old(Winner|Entrant|Stranger)|user\d/i.test(JSON.stringify(after) + saved()), "no name is left in what the overlay can read or in the saved list (" + saved() + ")");
    ok(after.open === before.open, "it leaves entries open or closed as they were");
    await w.boss("!giveaway show winner"); await w.boss("!giveaway reroll");
    ok(!w.state().draw && !w.state().replay, "there is no earlier winner to show or re-roll");
    await w.chat("user1", "!enter", { name: "NewName" }); await w.clock.advance(100);
    ok(w.names() === "NewName", "an earlier winner can join again");
    await w.boss("!giveaway spin");
    ok(w.state().draw.id > before.draw.id, "the next draw is numbered on, so an open overlay shows it");
    await w.clock.advance(60000);
    w.service.stop();

    await busy(); await w.boss("!giveaway wipe");
    const said = w.said.length;
    await w.clock.advance(60000);
    ok(w.said.length === said, "messages waiting to be sent are dropped");
    w.service.stop();
    await busy(); await w.chat("subpal", "hi", { subscriber: true, id: "77" }); await w.boss("!giveaway wipe");
    await w.chat("moddy", "!enter @subpal", { moderator: true, id: "500" }); await w.clock.advance(200);
    ok(w.names() === "", "and what the service had heard from chatters is forgotten too");
    w.service.stop();
  }

  console.log("\n[congratulating the winner]");
  {
    const won = () => w.said.filter((m) => /Congratulations/.test(m));
    w = await world({ WHEEL_WHO: "anyone" }).go();
    await w.chat("ann", "!enter", { name: "Ann" }); await w.chat("ben", "!enter"); await w.chat("cat", "!enter");
    await w.boss("!giveaway spin");
    await w.clock.advance(9500);
    ok(won().length === 0, "nothing is said while the wheel may still be spinning, or in the moment after");
    await w.clock.advance(1000);
    ok(won().join() === "Congratulations @ann, you won the giveaway! \ud83c\udf89", "then the winner is congratulated by their login, ten seconds after the draw (" + won().join() + ")");
    await w.clock.advance(60000);
    ok(won().length === 1, "once");

    await w.boss("!giveaway spin"); await w.clock.advance(5000);
    const first = w.state().draw.id;
    await w.boss("!giveaway spin"); await w.boss("!giveaway reroll");
    ok(w.state().draw.id === first && /in the queue/.test(w.state().notice.text), "while a draw is on screen, no other is made yet, so nobody wins unseen");
    await w.clock.advance(11000);
    ok(w.state().draw.id === first + 1, "and the one waiting is made once it has gone");
    await w.clock.advance(12000);
    await w.clock.advance(3000); await w.boss("!giveaway show winner"); await w.clock.advance(60000);
    ok(won().length === 3, "a re-rolled winner is congratulated, and showing a winner again says nothing (" + won().length + ")");

    await w.boss("!giveaway clear"); await w.boss("!giveaway open"); await w.chat("dee", "!enter"); await w.boss("!giveaway spin"); await w.clock.advance(4000);
    await w.boss("!giveaway clear"); await w.clock.advance(60000);
    ok(won().length === 3, "clearing before the message is due cancels it");
    w.service.stop();

    w = await world({ WHEEL_WHO: "anyone" }).go();
    await w.chat("ann", "!enter"); await w.chat("ben", "!enter"); await w.chat("cat", "!enter");
    await w.boss("!giveaway spin 3");
    const at = []; let said = 0;
    for (let t = 1; t <= 45; t++) { await w.clock.advance(1000); if (won().length > said) { said = won().length; at.push(t); } }
    ok(said === 3 && at.join() === "10,22,34", "several winners are each congratulated as their turn is shown (" + at.join() + " seconds)");
    ok(new Set(won()).size === 3, "each by name");
    w.service.stop();

    w = await world({ WHEEL_WHO: "anyone", WHEEL_SPIN_SECONDS: "2", WHEEL_CARD_SECONDS: "4", WHEEL_SAY_WINNER_AFTER: "0", WHEEL_SAY_WINNER: "Well done {names}!" }).go();
    await w.chat("ann", "!enter"); await w.boss("!giveaway spin"); await w.clock.advance(2800);
    const early = w.said.length;
    await w.clock.advance(400);
    ok(early === 0 && w.said.join() === "Well done @ann!", "the wording and all the timings are settings");
    w.service.stop();

    w = await world({ WHEEL_WHO: "anyone", WHEEL_SAY_WINNER: "" }).go();
    await w.chat("ann", "!enter"); await w.boss("!giveaway spin"); await w.clock.advance(30000);
    ok(w.said.length === 0, "an empty message turns it off");
    w.service.stop();

    w = await world({ WHEEL_WHO: "anyone", WHEEL_SE_TOKEN: "" }).go();
    await w.chat("ann", "!enter"); await w.boss("!giveaway spin"); await w.clock.advance(30000);
    ok(w.said.length === 0 && w.state().draw.id === 1, "with no StreamElements token the draw works and nothing is posted");
    w.service.stop();

    w = await world().go();
    await w.boss("!giveaway add Zed");
    for (let i = 100; i < 120; i++) await w.chat("viewer" + i, "!enter");
    await w.boss("!giveaway spin"); await w.clock.advance(10500);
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
  await w.boss("!giveaway close"); await w.chat("moddy", "!enter @user6", mod); await w.clock.advance(100);
  ok(said() === "Entries are closed" && !w.names().includes("User6"), "closed means closed for moderators too");
  w.service.stop();

  w = await world().go();
  const who = [];
  w.users = () => new Promise((r) => who.push(r));
  await w.chat("moddy", "!enter @user1", mod);
  await w.boss("!giveaway spin");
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

  console.log("\n[listing who is on the wheel]");
  {
    w = await world({ WHEEL_CONFIRM: "1" }).go();
    const heard = async (ms) => { await w.clock.advance(ms || 60000); return w.said.splice(0); };
    await w.boss("!giveaway show entries");
    ok((await heard()).join() === "Nobody is on the wheel yet.", "an empty wheel says so");
    await w.boss("!giveaway add Ann, @Ben, !giveaway @clear"); await heard();
    await w.boss("!giveaway show entries");
    const small = await heard();
    ok(small.join(" / ") === "On the wheel (3): Ann, Ben, !giveaway clear", "everyone is named in order without an @, after fixed words (" + small.join(" / ") + ")");
    ok(w.state().notice.text === "3 on the wheel", "the wheel shows how many");
    await w.chat("viewer", "!giveaway show entries");
    ok((await heard()).length === 0, "a viewer cannot ask for the list");
    await w.chat("moddy", "!giveaway show entries", { moderator: true });
    ok((await heard()).length === 1, "a moderator can");
    const many = Array.from({ length: 80 }, (_, i) => "a_longer_name_" + (i + 10));
    await w.boss("!giveaway clear");
    for (let i = 0; i < many.length; i += 20) await w.boss("!giveaway add " + many.slice(i, i + 20).join(", "));
    await heard();
    await w.boss("!giveaway show entries"); await w.boss("!giveaway show entries");
    const long = await heard();
    const listed = long.map((m) => m.replace(/^(On the wheel \(80\)|Also on the wheel): /, "")).join(", ");
    ok(long.length > 1 && long.every((m) => m.length <= 450) && long.slice(1).every((m) => m.startsWith("Also on the wheel: ")), "a long list is split into messages chat will take (" + long.length + ")");
    ok(listed === many.join(", "), "with every name once, even when asked twice in a row");
    await w.boss("!giveaway show entries");
    ok((await heard()).join() === long.join(), "and it can be asked for again once it has all been said");
    let release; const held = new Promise((r) => { release = r; });
    await w.boss("!giveaway clear"); await heard();
    w.follow = async () => { await held; return null; };
    await w.boss("!giveaway add Ann"); await w.chat("user1", "!enter"); await heard(3000);
    await w.boss("!giveaway show entries");
    ok((await heard(3000)).join() === "On the wheel (1, plus 1 still being checked): Ann", "someone still being checked is counted but not named");
    release();
    w.service.stop();

    w = await world({ WHEEL_SE_TOKEN: "" }).go();
    await w.boss("!giveaway add Ann"); await w.boss("!giveaway show entries"); await w.clock.advance(10000);
    ok(w.said.length === 0 && w.state().notice.text === "1 on the wheel", "with replies off the wheel still shows the number");
    w.service.stop();
  }

  console.log("\n[locking the wheel]");
  {
    w = await world({ WHEEL_CONFIRM: "1" }).go();
    const heard = async (ms) => { await w.clock.advance(ms || 60000); return w.said.splice(0); };
    const drawn = () => (w.state().draw ? w.state().draw.id : 0);
    await w.boss("!giveaway add Ann, Ben, Cat"); await heard();
    await w.chat("viewer", "!giveaway lock"); await w.boss("!giveaway lock please");
    ok((await heard()).length === 0, "a viewer cannot lock it, and extra words do not");
    await w.boss("!giveaway lock");
    ok((await heard()).join() === "The wheel is locked, and nothing can be drawn until it's unlocked.", "locking is confirmed");
    ok(w.state().notice.text === "The wheel is locked", "and shown on the wheel");
    ok(w.state().locked === true, "which the overlay is told");
    for (const typed of ["!giveaway spin", "!giveaway spin 3", "!giveaway reroll"]) {
      await w.boss(typed);
      const said = await heard();
      ok(drawn() === 0 && said.join() === "The wheel is locked. Type !giveaway unlock first.", typed + " draws nothing and says why (" + said.join(" / ") + ")");
    }
    await w.chat("moddy", "!giveaway spin", { moderator: true }); await heard();
    ok(drawn() === 0, "nor does a moderator's spin");
    await w.boss("!giveaway clear"); await w.boss("!giveaway add Ann, Ben, Cat"); await w.boss("!giveaway wipe"); await w.boss("!giveaway add Ann, Ben, Cat"); await heard();
    await w.boss("!giveaway spin"); await heard();
    ok(drawn() === 0, "clear and wipe leave it locked");
    w.service.stop();
    const again = await world({ WHEEL_CONFIRM: "1" }, { dir: w.dir }).go();
    await again.boss("!giveaway spin"); await again.clock.advance(60000);
    ok(!again.state().draw, "and so does a restart");
    await again.boss("!giveaway unlock please"); await again.boss("!giveaway spin"); await again.clock.advance(60000);
    ok(!again.state().draw, "extra words do not unlock it");
    again.said.splice(0);
    await again.boss("!giveaway unlock"); await again.clock.advance(60000);
    ok(again.said.splice(0).join() === "The wheel is unlocked, and can be spun again." && again.state().notice.text === "The wheel is unlocked", "unlocking is confirmed");
    ok(!again.state().draw, "and does not spin by itself");
    ok(again.state().locked === false, "and the overlay is told it is unlocked");
    await again.boss("!giveaway spin");
    ok(again.state().draw.id === 1, "then a spin draws");
    const first = again.state().draw.id;
    await again.boss("!giveaway spin"); await again.boss("!giveaway lock"); await again.clock.advance(60000);
    ok(again.state().draw.id === first && again.said.some((m) => /The spin that was waiting has been dropped\.$/.test(m)), "locking drops a spin that was waiting, and says so");
    await again.boss("!giveaway unlock"); await again.clock.advance(60000);
    ok(again.state().draw.id === first, "which does not come back on unlocking");
    again.service.stop();
  }

  console.log("\n[banning]");
  {
    const mod = { moderator: true };
    w = await world({ WHEEL_CONFIRM: "1", WHEEL_WHO: "anyone" }).go();
    const heard = async () => { await w.clock.advance(60000); return w.said.splice(0).join(" / "); };
    const says = async (typed, expected, msg) => { await w.boss(typed); const got = await heard(); ok(got === expected, msg + " (" + got + ")"); };
    await w.chat("user1", "!enter"); await w.chat("user2", "!enter"); await heard();
    await w.boss("!giveaway remove user1"); await w.chat("user1", "!enter");
    ok(/user1/.test(w.names()), "someone only removed can join again, which is why a ban is needed");
    await heard();
    await says("!giveaway ban @user1", "Banned user1 from the giveaway.", "banning says who, without pinging them");
    ok(w.names() === "user2", "and takes them off the wheel (" + w.names() + ")");
    await w.chat("user1", "!enter"); await w.chat("user1", "!join");
    ok(w.names() === "user2" && await heard() === "", "they cannot join again, and get no reply for trying");
    await says("!giveaway ban user1", "Already banned: user1.", "banning twice says so");
    await w.chat("moddy", "!enter @user1", mod);
    ok(await heard() === "Banned, so not added: user1." && w.names() === "user2", "a moderator cannot enter them either");
    await says("!giveaway add user1, Handy", "Added Handy to the wheel. Banned, so not added: user1. Lift a ban with !giveaway unban first.", "nor can they be added by hand, and the rest are");
    await says("!giveaway add user1", "Banned, so not added: user1. Lift a ban with !giveaway unban first.", "and alone, it says why without claiming the wheel is full");
    await w.chat("moddy", "!enter @user1 @user3", mod);
    ok(/user3 is on the wheel\./i.test(await heard()) && !/user1/i.test(w.names()), "among several entered together, the banned one is left out");
    ok(!/user1/i.test(JSON.stringify(w.state().entries)) && JSON.stringify(w.state()).indexOf("bans") === -1, "the ban list is not on the public address");
    await w.boss("!giveaway clear"); await heard(); await w.chat("user1", "!enter");
    ok(!/user1/.test(w.names()), "a ban survives a clear");
    await w.boss("!giveaway wipe"); await heard(); await w.chat("user1", "!enter");
    ok(!/user1/.test(w.names()), "and a wipe");
    w.service.stop();

    const again = await world({ WHEEL_CONFIRM: "1", WHEEL_WHO: "anyone" }, { dir: w.dir }).go();
    w = again;
    await w.chat("user1", "!enter");
    ok(!/user1/.test(w.names()), "and a restart");
    await w.chat("renamed", "!enter", { id: "1" });
    ok(!/renamed/.test(w.names()), "changing username does not get round it, because it goes by Twitch's own id");
    await w.chat("moddy", "!giveaway unban user1", mod); const lifted = await heard();
    ok(lifted === "Unbanned user1. They can enter again.", "a moderator can lift it (" + lifted + ")");
    ok(!/user1/.test(w.names()), "which does not put them back on the wheel");
    await w.chat("user1", "!enter");
    ok(/user1/.test(w.names()), "and then they can join");
    await says("!giveaway unban user1", "Not banned: user1.", "lifting a ban that isn't there says so");

    await w.chat("viewer", "!giveaway ban user1");
    ok(/user1/.test(w.names()), "a viewer cannot ban anyone");
    await w.boss("!giveaway ban"); await w.boss("!giveaway unban");
    ok(await heard() === "", "the bare words do nothing");
    await says("!giveaway ban someoneNew", "Banned someoneNew from the giveaway.", "someone never seen can be banned ahead of time");
    await w.chat("someonenew", "!enter", { id: "x-fresh" });
    ok(!/someonenew/i.test(w.names()), "and is kept off when they turn up");
    await w.chat("anothername", "!enter", { id: "x-fresh" });
    ok(!/anothername/.test(w.names()), "once seen, their id is remembered too");
    await says("!giveaway ban @user2, @user3 @user3", "Banned user2, user3 from the giveaway.", "several can be banned at once, each said once");
    await says("!giveaway unban user2 user3 nobody", "Unbanned user2, user3. They can enter again. / Not banned: nobody.".replace(" / ", " "), "and unbanned together");
    await says("!giveaway ban streamer", "The channel itself can't be banned.", "the channel cannot ban itself");
    await says("!giveaway ban !clear /ban", "Not a Twitch name, so not banned: !clear, /ban.", "something that is not a name is refused, and a reply never starts with what was typed");
    await w.boss("!giveaway add Big Bob"); await heard();
    await says("!giveaway ban Big Bob", "Banned Big Bob from the giveaway.", "someone added by hand with a space in their name");
    ok(!/Big Bob/.test(w.names()), "is taken off");
    await says("!giveaway unban big bob", "Unbanned Big Bob. They can enter again.", "and can be unbanned by the name as typed");

    await w.boss("!giveaway wipe"); await heard();
    await w.boss("!giveaway ban ann"); await heard();
    await w.boss("!giveaway add Ben"); await w.boss("!giveaway spin"); await heard();
    ok(w.state().draw && w.state().draw.rounds[0].pool.every((p) => p.name !== "ann"), "a banned person is never in a draw");
    w.service.stop();

    // Someone a moderator enters before ever speaking is recognised once Twitch says who they are.
    w = await world({ WHEEL_CONFIRM: "1", WHEEL_WHO: "anyone" }).go();
    await w.chat("user5", "hello", { id: "5" });
    await w.boss("!giveaway ban user5"); await w.clock.advance(60000); w.said.splice(0);
    w.service.stop();
    const later = await world({ WHEEL_CONFIRM: "1", WHEEL_WHO: "anyone" }, { dir: w.dir }).go();
    later.users = async (login) => (login === "newname" ? reply(200, { data: [{ id: "5", display_name: "NewName" }] }) : null);
    await later.chat("moddy", "!enter @newname", mod); await later.clock.advance(60000);
    ok(!/newname/i.test(later.names()) && later.said.some((m) => /Banned, so not added: user5\./.test(m)), "a banned person entered under a new name is recognised by Twitch's answer (" + later.said.join(" / ") + ")");
    later.service.stop();
  }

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
