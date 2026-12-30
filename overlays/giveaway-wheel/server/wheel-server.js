#!/usr/bin/env node
/* Copyright (c) 2026 Jordan Lee (https://ko-fi.com/journeyingjordan). Released under the MIT licence: this notice must be kept in copies and substantial portions of the code. See LICENSE. */
/* The Giveaway Wheel service. See README.md beside this file for hosting it.
 *
 * It listens to one Twitch channel's chat, saves everyone who asks to join, checks with Twitch
 * whether they may, and holds the one list the overlay draws from. It keeps going while the
 * overlay is closed. No dependencies, nothing to install beyond Node 18 or newer.
 *
 *   node wheel-server.js login    signs in to Twitch, once
 *   node wheel-server.js          runs the service
 *
 * The web addresses only read: /state for the overlay and /health for you. Everything that
 * changes the giveaway comes from chat, where Twitch says who is a moderator.
 */
"use strict";

const http = require("http");
const tls = require("tls");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const SCOPES = ["chat:read", "moderator:read:followers"];
const AT_ONCE = 4;
// How long to leave a check that failed before trying it again. The last one repeats.
const RETRY_MS = [5000, 15000, 60000, 300000];
const RECHECK_MS = 30000;          // someone turned away can try again after this, in case they have just followed
const REPLY_AGAIN_MS = 600000;     // nobody is told the same thing twice within this
const REPLY_GAP_MS = 2000;         // between the bot's messages
const REPLY_GATHER_MS = 1500;      // people turned away together share a message
const REPLY_LENGTH = 450;
const TOGETHER_WAIT_MS = 10000;    // several people entered at once are answered together, but not held longer than this
const REQUEST_TIMEOUT_MS = 15000;
const VALIDATE_MS = 3600000;       // Twitch asks for a sign-in to be checked every hour
const QUIET_MS = 360000;           // Twitch pings every five minutes or so
const DRAWS_KEPT = 20;
// The overlay asks for news every couple of seconds, so on average it starts a spin about a second after the draw.
const OVERLAY_LAG_MS = 1000;
const SETTLE_MS = 2000;            // the overlay can hear of a draw a few seconds late, so the next waits this much longer
const OWED_FOR_MS = 120000;        // a winner's message later than this would only confuse chat, so it is dropped
const OWED_RETRY_MS = 5000;
const SEEN_WAIT_MS = 20000;        // how long an accepted message has to show up in chat
const MISSED_AFTER_MS = 5000;      // chat out of reach for this long is worth asking people to enter again
const MISSED_AGAIN_MS = 300000;    // and it is not asked more often than this
const ALIVE_EVERY_MS = 30000;
const REMEMBERED = 500;
const CHATTERS_KEPT = 5000;

const MESSAGES = {
  missed: "I lost touch with chat for a bit. If you tried to enter and aren't on the wheel, please type {join} again.",
  entered: "{names} you're in the giveaway, good luck!",
  already: "{names} you're already in the giveaway, good luck!",
  left: "{names} you've left the giveaway.",
  notFollowing: "{names} sorry, you need to be following to enter this giveaway.",
  tooLate: "{names} sorry, you need to have followed on or before {date} to enter this giveaway.",
  notSubscriber: "{names} sorry, this giveaway is for subscribers.",
  winner: "Congratulations {names}, you won the giveaway! \ud83c\udf89",
  followDate: "To enter the giveaway you now need to have followed on or before {date}.",
  followOff: "The giveaway no longer has a follow date."
};

const WHO = ["anyone", "followers", "subscribers"];
const isLogin = (name) => /^[a-z0-9_]{1,25}$/.test(name);

// `signIn` is the saved Twitch sign-in, which remembers the Client ID it was made with.
function readConfig(env, signIn) {
  const text = (k, d) => String(env[k] === undefined ? d : env[k]).trim();
  const flag = (k, d) => /^(1|true|yes|on)$/i.test(text(k, d ? "1" : "0"));
  const whole = (k, d, min) => { const n = Math.floor(Number(text(k, d))); return Number.isFinite(n) && n >= min ? n : d; };
  const seconds = (k, d) => { const n = Number(text(k, d) || d); return (Number.isFinite(n) && n >= 0 ? n : d) * 1000; };
  const words = (k, d) => (text(k, d) || d).toLowerCase().split(/[\s,]+/).filter(Boolean);
  const cfg = {
    channel: text("WHEEL_CHANNEL", "").replace(/^[@#]/, "").toLowerCase(),
    clientId: text("WHEEL_TWITCH_CLIENT_ID", "") || String((signIn && signIn.clientId) || ""),
    basePath: tidyPath(text("WHEEL_PATH", "")),
    seToken: text("WHEEL_SE_TOKEN", ""),
    who: text("WHEEL_WHO", "followers").toLowerCase(),
    followedBy: text("WHEEL_FOLLOWED_BY", ""),
    command: text("WHEEL_COMMAND", "!giveaway").toLowerCase() || "!giveaway",
    joinWords: words("WHEEL_JOIN_WORDS", "!enter, !join"),
    leaveWords: words("WHEEL_LEAVE_WORDS", "!leave"),
    whoCanSpin: text("WHEEL_WHO_CAN_SPIN", "mods").toLowerCase(),
    confirm: flag("WHEEL_CONFIRM", true),
    removeWinner: flag("WHEEL_REMOVE_WINNER", true),
    subWeight: whole("WHEEL_SUB_WEIGHT", 1, 1),
    vipWeight: whole("WHEEL_VIP_WEIGHT", 1, 1),
    maxEntries: whole("WHEEL_MAX_ENTRIES", 0, 0),
    startOpen: flag("WHEEL_START_OPEN", false),
    // These two have to match the overlay's spin and winner reveal lengths, which the service cannot see.
    spinMs: seconds("WHEEL_SPIN_SECONDS", 6),
    cardMs: seconds("WHEEL_CARD_SECONDS", 6),
    winnerAfterMs: seconds("WHEEL_SAY_WINNER_AFTER", 3),
    messages: {
      notFollowing: text("WHEEL_SAY_NOT_FOLLOWING", MESSAGES.notFollowing),
      tooLate: text("WHEEL_SAY_TOO_LATE", MESSAGES.tooLate),
      notSubscriber: text("WHEEL_SAY_NOT_SUBSCRIBER", MESSAGES.notSubscriber),
      winner: text("WHEEL_SAY_WINNER", MESSAGES.winner),
      entered: text("WHEEL_SAY_ENTERED", MESSAGES.entered),
      already: text("WHEEL_SAY_ALREADY", MESSAGES.already),
      left: text("WHEEL_SAY_LEFT", MESSAGES.left),
      missed: text("WHEEL_SAY_MISSED", MESSAGES.missed),
      followDate: text("WHEEL_SAY_FOLLOW_DATE", MESSAGES.followDate),
      followOff: text("WHEEL_SAY_FOLLOW_OFF", MESSAGES.followOff)
    }
  };
  // A rule that cannot be understood stops the service, because guessing could let the wrong people in.
  const problems = [];
  if (cfg.channel ? !isLogin(cfg.channel) : !cfg.seToken) problems.push("Set WHEEL_SE_TOKEN to the channel's StreamElements JWT token, which also says which channel this is. Without replies, set WHEEL_CHANNEL to its Twitch login name instead.");
  if (!cfg.clientId) problems.push("Sign in to Twitch with: node wheel-server.js login your-client-id");
  if (WHO.indexOf(cfg.who) === -1) problems.push("WHEEL_WHO has to be anyone, followers or subscribers.");
  if (cfg.followedBy && deadline(cfg.followedBy) === null) problems.push("WHEEL_FOLLOWED_BY has to be a real day written as YYYY-MM-DD.");
  return { cfg, problems };
}

// The first moment that is too late: midnight at the end of the day, on this computer's clock.
function deadline(day) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!m) return null;
  const at = new Date(+m[1], +m[2] - 1, +m[3]);
  if (at.getMonth() !== +m[2] - 1 || at.getDate() !== +m[3]) return null;
  return new Date(+m[1], +m[2] - 1, +m[3] + 1).getTime();
}

function dayInWords(day) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  const months = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  return m ? Number(m[3]) + " " + months[Number(m[2]) - 1] + " " + m[1] : day;
}

// Where this service sits when several share one address, such as /yourchannel/giveaway-wheel. Cloudflare Tunnel
// passes the whole path on, so it is taken off here. A request without it is answered too, so an old address keeps working.
function underPath(pathname, base) {
  if (!base || (pathname !== base && pathname.indexOf(base + "/") !== 0)) return pathname;
  return pathname.slice(base.length) || "/";
}
const tidyPath = (p) => { const t = String(p || "").trim().replace(/^\/+|\/+$/g, ""); return t ? "/" + t : ""; };

// ---- files ----
function readJson(file, fallback) {
  let raw;
  try { raw = fs.readFileSync(file, "utf8"); } catch (e) { if (e.code === "ENOENT") return fallback; throw e; }
  return JSON.parse(raw);
}
// Written beside the file and then moved over it, so a power cut leaves the old copy or the new one.
function writeJson(file, value) {
  const next = file + ".new";
  fs.writeFileSync(next, JSON.stringify(value), { mode: 0o600 });
  fs.renameSync(next, file);
}

// ---- the Twitch sign-in ----
async function postForm(fetchImpl, url, form) {
  const r = await fetchImpl(url, { method: "POST", body: new URLSearchParams(form).toString(), headers: { "Content-Type": "application/x-www-form-urlencoded" }, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  let body = {};
  try { body = await r.json(); } catch (e) { /* an empty or broken reply is judged by its status */ }
  return { status: r.status, body };
}

function createAuth({ clientId, file, fetchImpl }) {
  let saved = readJson(file, null);
  let renewing = null;
  // A refresh token from this kind of sign-in works once, so there is only ever one renewal at a time
  // and the new one is on disk before anything else happens.
  function renew() {
    if (!renewing) renewing = (async () => {
      if (!saved || !saved.refresh) throw new Error("Not signed in to Twitch. Run: node wheel-server.js login");
      const r = await postForm(fetchImpl, "https://id.twitch.tv/oauth2/token", { client_id: clientId, grant_type: "refresh_token", refresh_token: saved.refresh });
      if (r.status !== 200) throw new Error("Twitch would not renew the sign-in (" + r.status + " " + (r.body.message || "") + "). Run: node wheel-server.js login");
      saved = { access: r.body.access_token, refresh: r.body.refresh_token, clientId };
      writeJson(file, saved);
      return saved.access;
    })().finally(() => { renewing = null; });
    return renewing;
  }
  async function validate() {
    if (!saved) await renew();
    const ask = () => fetchImpl("https://id.twitch.tv/oauth2/validate", { headers: { Authorization: "OAuth " + saved.access }, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
    let r = await ask();
    if (r.status === 401) { await renew(); r = await ask(); }
    if (r.status !== 200) throw new Error("Twitch would not confirm the sign-in (" + r.status + ").");
    const who = await r.json();
    const missing = SCOPES.filter((s) => (who.scopes || []).indexOf(s) === -1);
    if (missing.length) throw new Error("The sign-in is missing " + missing.join(" and ") + ". Run: node wheel-server.js login");
    return who;
  }
  return { renew, validate, token: () => saved && saved.access };
}

async function login({ clientId, file, fetchImpl, say, sleep }) {
  const start = await postForm(fetchImpl, "https://id.twitch.tv/oauth2/device", { client_id: clientId, scopes: SCOPES.join(" ") });
  if (start.status !== 200) throw new Error("Twitch would not start the sign-in (" + start.status + " " + (start.body.message || "") + ").");
  say("Open " + start.body.verification_uri + " and approve the code " + start.body.user_code + ".\nUse the channel's own account or one of its moderators. Waiting...");
  for (let waited = 0; waited < start.body.expires_in; waited += Math.max(5, start.body.interval || 5)) {
    await sleep(Math.max(5, start.body.interval || 5) * 1000);
    const r = await postForm(fetchImpl, "https://id.twitch.tv/oauth2/token", { client_id: clientId, scopes: SCOPES.join(" "), device_code: start.body.device_code, grant_type: "urn:ietf:params:oauth:grant-type:device_code" });
    if (r.status === 200) { writeJson(file, { access: r.body.access_token, refresh: r.body.refresh_token, clientId }); say("Signed in. The sign-in is saved in " + file); return; }
    if (r.body.message !== "authorization_pending") throw new Error("The sign-in failed (" + r.status + " " + (r.body.message || "") + ").");
  }
  throw new Error("The code ran out before it was approved. Run the login again.");
}

// ---- chat ----
function unescapeTag(v) { return v.replace(/\\(.)/g, (m, c) => (c === "s" ? " " : c === ":" ? ";" : c === "\\" ? "\\" : "")); }
function parseLine(line) {
  const out = { tags: {}, prefix: "", command: "", params: [], text: "" };
  let rest = line;
  if (rest[0] === "@") {
    const at = rest.indexOf(" ");
    rest.slice(1, at).split(";").forEach((pair) => { const eq = pair.indexOf("="); out.tags[pair.slice(0, eq)] = unescapeTag(pair.slice(eq + 1)); });
    rest = rest.slice(at + 1);
  }
  if (rest[0] === ":") { const at = rest.indexOf(" "); out.prefix = rest.slice(1, at); rest = rest.slice(at + 1); }
  const colon = rest.indexOf(" :");
  if (colon !== -1) { out.text = rest.slice(colon + 2); rest = rest.slice(0, colon); }
  const parts = rest.split(" ").filter(Boolean);
  out.command = parts.shift() || "";
  out.params = parts;
  return out;
}
// Some chat tools add a character you can't see when the same thing is typed twice, to get it past Twitch's block on
// repeats. Left in, it would turn "!giveaway spin" into a command nothing knows.
const HIDDEN = /[\u034f\u200b-\u200f\u2060\ufeff]|\udb40[\udc00-\udc7f]/g;
const withoutHidden = (text) => String(text).replace(HIDDEN, "").trim();

function chatMessage(line) {
  const t = line.tags, login = line.prefix.split("!")[0].toLowerCase();
  const badges = String(t.badges || "").split(",").map((b) => b.split("/")[0]);
  return {
    id: t.id || "", userId: t["user-id"] || "", login, name: t["display-name"] || login, color: /^#[0-9a-f]{6}$/i.test(t.color || "") ? t.color : "",
    text: withoutHidden(line.text), hadHidden: withoutHidden(line.text) !== line.text.trim(),
    broadcaster: badges.indexOf("broadcaster") !== -1,
    mod: t.mod === "1" || badges.indexOf("moderator") !== -1 || badges.indexOf("lead_moderator") !== -1,
    sub: t.subscriber === "1" || badges.indexOf("subscriber") !== -1 || badges.indexOf("founder") !== -1,
    vip: t.vip !== undefined || badges.indexOf("vip") !== -1
  };
}

function createChat({ channel, auth, connect, onMessage, onStatus, log, timers, now }) {
  let socket = null, stopped = false, attempts = 0, again = null, quiet = null;
  async function open() {
    again = null;
    if (stopped) return;
    let who;
    try { who = await auth.validate(); } catch (e) { onStatus(false, e.message); return later(); }
    if (stopped) return;
    let buffer = "";
    const s = socket = connect();
    const send = (l) => s.write(l + "\r\n");
    const alive = () => {
      timers.clearTimeout(quiet);
      // Silence for too long means the line has gone without saying so: ask once, then start again.
      const last = now();
      quiet = timers.setTimeout(() => { send("PING :wheel"); quiet = timers.setTimeout(() => drop(s, last), 15000); }, QUIET_MS);
    };
    s.setEncoding("utf8");
    s.on("connect-ready", () => {
      send("CAP REQ :twitch.tv/tags twitch.tv/commands");
      send("PASS oauth:" + auth.token());
      send("NICK " + who.login);
      send("JOIN #" + channel());
      alive();
    });
    s.on("data", (chunk) => {
      alive();
      buffer += chunk;
      const lines = buffer.split("\r\n");
      buffer = lines.pop();
      lines.forEach((raw) => {
        const line = parseLine(raw);
        if (line.command === "PING") send("PONG :" + line.text);
        else if (line.command === "RECONNECT") drop(s);
        else if (line.command === "NOTICE" && /authentication failed/i.test(line.text)) { onStatus(false, "Twitch chat refused the sign-in."); auth.renew().catch((e) => log(e.message)); drop(s); }
        else if (line.command === "NOTICE" && /^msg_(channel_suspended|banned)$/.test(line.tags["msg-id"] || "")) onStatus(false, line.text);
        else if (line.command === "ROOMSTATE" || line.command === "366") { attempts = 0; onStatus(true, ""); }
        else if (line.command === "PRIVMSG" && line.params[0] === "#" + channel()) {
          try { onMessage(chatMessage(line)); } catch (e) { log("A chat message could not be handled: " + e.message); }
        }
      });
    });
    s.on("error", (e) => log("Chat connection: " + e.message));
    s.on("close", () => drop(s));
  }
  // `since` is when the line was last known to work, which for one gone quiet is well before it is noticed.
  function drop(s, since) {
    if (socket !== s) return;
    socket = null;
    timers.clearTimeout(quiet);
    s.destroy();
    onStatus(false, "Reconnecting to chat.", since === undefined ? now() : since);
    later();
  }
  function later() {
    if (stopped || again) return;
    again = timers.setTimeout(open, Math.min(60000, 1000 * Math.pow(2, attempts++)));
  }
  return {
    start: open,
    stop() { stopped = true; timers.clearTimeout(again); timers.clearTimeout(quiet); if (socket) { const s = socket; socket = null; s.destroy(); } }
  };
}

function twitchSocket() {
  const s = tls.connect({ host: "irc.chat.twitch.tv", port: 6697, servername: "irc.chat.twitch.tv" }, () => s.emit("connect-ready"));
  return s;
}

// ---- the bot's replies, through StreamElements ----
function createReplies({ cfg, fetchImpl, log, timers, now }) {
  const waiting = [], urgent = [], told = new Map(), expected = [];
  let listening = false, unseen = "";
  let channelId = "", timer = null, sending = false, lastSent = 0, problem = cfg.seToken ? "StreamElements has not been checked yet." : "Replies are off: WHEEL_SE_TOKEN is empty.";
  const headers = () => ({ Authorization: "Bearer " + cfg.seToken, "Content-Type": "application/json", Accept: "application/json; charset=utf-8" });

  async function check() {
    if (!cfg.seToken) return;
    try {
      const r = await fetchImpl("https://api.streamelements.com/kappa/v2/channels/me", { headers: headers(), signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
      if (r.status !== 200) throw new Error("StreamElements refused the token (" + r.status + ").");
      const me = await r.json();
      // The token decides which chat the bot speaks in, so one from another channel is never used.
      if (String(me.username || "").toLowerCase() !== cfg.channel) { problem = "Replies are off: the StreamElements token belongs to " + (me.username || "another channel") + ", not " + cfg.channel + "."; channelId = ""; return; }
      channelId = me._id; problem = "";
      schedule();
    } catch (e) { problem = e.message; }
  }

  function add(reason, user, day) {
    const key = reason + ":" + user.userId;
    // Getting in is news each time, so only refusals are held back from being said again.
    if (!cfg.messages[reason] || (reason !== "entered" && told.has(key) && now() - told.get(key) < REPLY_AGAIN_MS)) return;
    // Someone who types twice before hearing they're in only needs the one answer.
    if (reason === "already" && waiting.some((w) => w.reason === "entered" && w.userId === user.userId)) return;
    if (reason !== "entered") told.set(key, now());
    if (told.size > 5000) told.delete(told.keys().next().value);
    if (waiting.length >= 200) waiting.shift();
    waiting.push({ reason, name: user.name, userId: user.userId, day });
    schedule();
  }

  function compose() {
    const { reason, day } = waiting[0], names = [];
    const fill = (list) => cfg.messages[reason].replace(/\{names?\}/g, list.map((n) => "@" + n).join(" ")).replace(/\{date\}/g, dayInWords(day));
    for (let i = 0; i < waiting.length;) {
      if (waiting[i].reason !== reason) { i++; continue; }
      if (names.length && fill(names.concat(waiting[i].name)).length > REPLY_LENGTH) break;
      names.push(waiting.splice(i, 1)[0].name);
    }
    return fill(names).slice(0, 500);
  }

  // Some things are only worth saying at their moment, so they go ahead of other replies, and if the bot cannot speak
  // now they are not saved here for later. A winner's message is the exception, which the giveaway holds on to itself.
  // A command typed over and over while the bot catches up is only answered once.
  function sayNow(message, winner, tried) {
    const text = String(message || "").slice(0, 500);
    if (!text || !channelId || (!winner && urgent.some((u) => u.text === text))) return false;
    urgent[winner ? "unshift" : "push"]({ text, winner: !!winner, tried });
    timers.clearTimeout(timer); timer = null;
    schedule();
    return true;
  }
  const stillToSay = (text) => urgent.some((u) => u.text === text);
  const congratulate = (name, tried) => sayNow(cfg.messages.winner.replace(/\{names?\}/g, "@" + name), true, tried);

  // StreamElements accepting a message does not prove chat showed it, so each one is watched for in the chat the service
  // is already reading. Some chat tools add invisible characters, which are ignored.
  const asRead = (text) => withoutHidden(text).replace(/\s+/g, " ");
  const dropExpected = (item) => { timers.clearTimeout(item.timer); const i = expected.indexOf(item); if (i !== -1) expected.splice(i, 1); };
  function heard(text) {
    const read = asRead(text), item = expected.find((e) => !e.seen && e.text === read);
    if (!item) return;
    item.seen = true;
    unseen = "";
    if (item.timer) dropExpected(item);
  }
  function watchFor(item, message) {
    if (item.seen || item.lost) return dropExpected(item);
    item.timer = timers.setTimeout(() => {
      dropExpected(item);
      // With chat out of reach for part of the wait, not seeing it says nothing.
      if (item.lost) return;
      // The words stay in the log. They can say why someone was turned away, and anyone can read /health.
      unseen = "A bot message that StreamElements accepted wasn't seen in chat at " + new Date(now()).toISOString() + ". The service's log has it.";
      log("Not seen in chat: " + message);
    }, SEEN_WAIT_MS);
  }
  function hearing(up) {
    listening = up;
    if (!up) expected.forEach((e) => { e.lost = true; });
  }

  // Answers to what the broadcaster or a moderator typed. Viewers joining get none, so that a busy giveaway can't fill chat.
  const confirm = (message) => { if (cfg.confirm) sayNow(message); };
  const followDateSet = (day) => confirm(day ? cfg.messages.followDate.replace(/\{date\}/g, dayInWords(day)) : cfg.messages.followOff);

  function schedule() {
    if (timer || sending || !channelId || !(urgent.length || waiting.length)) return;
    timer = timers.setTimeout(send, Math.max(urgent.length ? 0 : REPLY_GATHER_MS, lastSent + REPLY_GAP_MS - now()));
  }

  // A message that fails is not sent again, because it may have arrived, and saying it twice is worse than not at all.
  async function send() {
    timer = null;
    if (!(urgent.length || waiting.length)) return;
    sending = true;
    const next = urgent.length ? urgent.shift() : { text: compose() };
    const message = next.text;
    // From here it may reach chat whatever happens next, so it is never owed again.
    if (next.tried) next.tried();
    // Chat can show it before StreamElements has answered, so it is watched for from now.
    const item = { text: asRead(message), seen: false, lost: !listening, timer: null };
    expected.push(item);
    try {
      const r = await fetchImpl("https://api.streamelements.com/kappa/v2/bot/" + encodeURIComponent(channelId) + "/say", { method: "POST", headers: headers(), body: JSON.stringify({ message }), signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
      problem = r.status === 200 ? "" : "StreamElements did not post a reply (" + r.status + ").";
      // StreamElements accepting a message does not prove chat showed it, so this is what to compare chat against.
      if (!problem) { log("StreamElements accepted: " + message); watchFor(item, message); }
      else dropExpected(item);
    } catch (e) { problem = "StreamElements could not be reached: " + e.message; dropExpected(item); }
    if (problem) log(problem);
    lastSent = now();
    sending = false;
    schedule();
  }

  // Someone taken off before the bot got round to it is not then told they're in.
  function withdraw(user) {
    for (let i = waiting.length - 1; i >= 0; i--) if ((waiting[i].reason === "entered" || waiting[i].reason === "already") && waiting[i].userId === user.userId) waiting.splice(i, 1);
  }

  // Answers about who may enter belong to the rule they were judged against. Ones not yet said are dropped, and anyone may be told again.
  function newRule() {
    const about = (reason) => reason === "tooLate" || reason === "notFollowing" || reason === "notSubscriber";
    for (let i = waiting.length - 1; i >= 0; i--) if (about(waiting[i].reason)) waiting.splice(i, 1);
    Array.from(told.keys()).forEach((key) => { if (about(key.split(":")[0])) told.delete(key); });
  }

  // Clearing the wheel drops what is waiting to be said about it, but not a winner who has already been shown.
  function forget() {
    waiting.length = 0; told.clear();
    for (let i = urgent.length - 1; i >= 0; i--) if (!urgent[i].winner) urgent.splice(i, 1);
  }
  function stop() { timers.clearTimeout(timer); timer = null; waiting.length = 0; urgent.length = 0; expected.slice().forEach(dropExpected); }

  return { check, add, withdraw, newRule, sayNow, congratulate, confirm, followDateSet, heard, hearing, unseen: () => unseen, problem: () => problem, ready: () => !!channelId, forget, stop, stillToSay };
}

// ---- the giveaway ----
function createGiveaway({ cfg, auth, replies, file, fetchImpl, log, timers, now, random }) {
  const data = readJson(file, null) || { open: cfg.startOpen, people: {}, draws: [], drawId: 0, notice: null, noticeId: 0 };
  data.owed = data.owed || [];
  data.batches = data.batches || {};
  data.batchId = data.batchId || 0;
  data.bans = data.bans || [];
  const busy = new Set(), seen = [], chatters = new Map(), togetherTimers = [], owing = new Map();
  let showingUntil = 0;
  let broadcasterId = "", pausedUntil = 0, wake = null, lookupProblem = "", stopped = false;
  // A date set from chat is saved with the list and wins over the settings file. An empty one means no date.
  const followDay = () => (typeof data.followedBy === "string" ? data.followedBy : cfg.followedBy);
  const who = () => (WHO.indexOf(data.who) !== -1 ? data.who : cfg.who);

  const save = () => writeJson(file, data);
  const people = () => Object.keys(data.people).map((k) => data.people[k]);
  const entered = () => people().filter((p) => p.status === "in").sort((a, b) => a.order - b.order);
  // Someone being checked again after the follow date changed stays on the wheel until Twitch answers.
  const pending = (p) => p.status === "checking" || (p.status === "in" && !!p.recheck);
  const checking = () => people().filter(pending).sort((a, b) => a.order - b.order);
  let order = people().reduce((n, p) => Math.max(n, p.order || 0), 0);
  const notice = (text) => { data.notice = { id: ++data.noticeId, text, at: now() }; };
  // For answers that belong on the wheel and in chat alike.
  const answer = (text) => { notice(text); replies.confirm(text + (/[.!?]$/.test(text) ? "" : ".")); };

  const needsLookup = (p) => !p.broadcaster && (followDay() ? true : who() === "followers" && !p.sub);

  function accept(p) {
    if (cfg.maxEntries && entered().length >= cfg.maxEntries) {
      if (together(p)) report(p.batch, "full", p.name);
      else if (p.behalf) replies.confirm("The wheel is full, so " + p.name + " wasn't added.");
      delete data.people[p.userId];
      return;
    }
    if (together(p)) { report(p.batch, "in", p.name); delete p.behalf; delete p.batch; }
    else if (p.behalf) { replies.confirm(p.name + " is on the wheel."); delete p.behalf; }
    if (p.asked) { replies.add("entered", p); delete p.asked; }
    p.status = "in"; delete p.reason; delete p.tries; delete p.retryAt; delete p.recheck;
    p.weight = Math.max(1, p.sub ? cfg.subWeight : 1, p.vip ? cfg.vipWeight : 1);
  }
  function reject(p, reason) {
    p.status = "out"; p.reason = reason; p.checkedAt = now(); delete p.tries; delete p.retryAt; delete p.recheck; delete p.asked;
    replies.withdraw(p);
    // Badges only arrive with someone's own messages. Where a subscription could have let in someone
    // the service has never heard from, they are not told they don't qualify, because it can't know.
    const unsure = p.unseen && (reason === "notSubscriber" || (reason === "notFollowing" && !followDay()));
    // The reason stays off the overlay: whoever entered them only needs to know it didn't happen.
    if (p.behalf) {
      const text = p.name + " wasn't added" + (unsure ? ". If they subscribe, ask them to chat and try again" : "");
      // Anyone else turned away is told why in their own reply, which says enough.
      if (unsure && !together(p)) answer(text); else notice(text);
    }
    if (together(p)) { report(p.batch, unsure ? "unsure" : reason, p.name); delete p.batch; }
    else if (!unsure) replies.add(reason, p, followDay());
  }

  const record = (who, extra) => Object.assign({ userId: who.userId, login: who.login, name: who.name, color: who.color, sub: who.sub, vip: who.vip, broadcaster: who.broadcaster, status: "checking", order: ++order, at: now() }, extra);

  function decide(p) {
    if (who() === "subscribers" && !(p.sub || p.broadcaster)) reject(p, "notSubscriber");
    else if (!needsLookup(p)) accept(p);
  }

  // A ban is kept until it is lifted, through clearing and wiping. It goes by Twitch's own id as soon as that is known, so changing
  // a username does not get round it, and by login name until then. Stand-in ids, for names a moderator typed, are not Twitch's.
  const twitchId = (id) => (id && !/^(login|added):/.test(id) ? id : "");
  function bannedFor(who) {
    const id = twitchId(who.userId), login = String(who.login || "").toLowerCase();
    const ban = data.bans.find((b) => (id && b.userId === id) || (login && b.login === login));
    if (ban && id && !ban.userId) { ban.userId = id; save(); }
    return ban;
  }

  function join(m) {
    if (!data.open || !m.userId) return;
    // Nothing is said to someone banned, so that trying again and again gets them no attention.
    if (bannedFor(m)) return;
    const was = data.people[m.userId];
    if (was && !canAsk(was)) {
      if (was.status === "in") replies.add("already", m);
      return;
    }
    if (was && was.status === "out" && now() - was.checkedAt < RECHECK_MS) return;
    decide(data.people[m.userId] = record(m, { asked: true }));
    save();
    pump();
  }

  // Leaving works while entries are closed too. A winner's record stays, so that leaving is not a way back in after winning.
  // Someone a moderator typed the name of is listed under a stand-in id, and is matched by login name instead.
  function leave(m) {
    if (!m.userId) return;
    const mine = people().filter((p) => (p.status === "in" || p.status === "checking") && (p.userId === m.userId || (!twitchId(p.userId) && p.login === m.login)));
    if (!mine.length) return;
    mine.forEach((p) => { delete data.people[p.userId]; replies.withdraw(p); });
    replies.withdraw(m);
    replies.add("left", m);
    log("Left: " + m.name);
    answerFinished();
    save();
    pump();
  }

  // Someone turned away can ask again, and so can a winner once entries have been opened again since they won.
  const canAsk = (p) => p.status === "out" || (p.status === "won" && !!p.released);

  const already = (p, batch) => {
    const kind = p.status === "won" ? "won" : p.status === "in" ? "on" : "busy";
    const text = p.name + (kind === "won" ? " has already won" : kind === "on" ? " is already on the wheel" : " is already being checked");
    if (data.batches[batch]) { notice(text); report(batch, kind, p.name); }
    else answer(text);
  };

  // Several names after one join word get one answer between them. Checks finish at different times, so it waits until
  // nobody from that command is still being checked.
  const report = (batch, kind, name) => data.batches[batch].push({ kind, name });
  const together = (p) => !!data.batches[p.batch];

  function summary(results, still) {
    const names = (kind) => results.filter((r) => r.kind === kind).map((r) => r.name);
    const at = (list) => list.map((n) => "@" + n).join(" ");
    const say = (kind, words) => { const list = names(kind); return list.length ? words(list, list.length > 1) : ""; };
    return [
      say("in", (l, many) => at(l) + (many ? " are" : " is") + " on the wheel."),
      say("on", (l, many) => "Already on the wheel: " + l.join(", ") + "."),
      say("won", (l) => "Already won: " + l.join(", ") + "."),
      say("notFollowing", (l) => "Not following: " + at(l) + "."),
      say("tooLate", (l) => "Followed after " + dayInWords(followDay()) + ": " + at(l) + "."),
      say("notSubscriber", (l) => "Not subscribed: " + at(l) + "."),
      say("unsure", (l) => "Ask these to chat and try again if they subscribe: " + l.join(", ") + "."),
      say("unknown", (l) => "No Twitch account called " + l.join(", ") + "."),
      say("full", (l) => "The wheel is full, so these weren't added: " + l.join(", ") + "."),
      say("busy", (l) => "Already being checked: " + l.join(", ") + "."),
      say("banned", (l) => "Banned, so not added: " + l.join(", ") + "."),
      still.length ? "Still checking: " + still.join(", ") + "." : ""
    ].filter(Boolean);
  }

  // Longer than one chat message only with a great many names, and then it is split between sentences.
  function sayTogether(sentences) {
    let message = "";
    sentences.forEach((s) => {
      if (message && (message + " " + s).length > REPLY_LENGTH) { replies.confirm(message); message = ""; }
      message += (message ? " " : "") + s;
    });
    if (message) replies.confirm(message);
  }

  function answerTogether(batch, waitedEnough) {
    const results = data.batches[batch];
    if (!results) return;
    const left = people().filter((p) => p.batch === batch && pending(p)).map((p) => p.name);
    if (left.length && !waitedEnough) return;
    sayTogether(summary(results.splice(0), left));
    if (!left.length) delete data.batches[batch];
    save();
  }
  const answerFinished = () => Object.keys(data.batches).forEach((id) => answerTogether(Number(id)));

  // The broadcaster or a moderator entering someone else. They have to qualify like anyone.
  function enterFor(logins) {
    if (!data.open) { answer("Entries are closed"); save(); return; }
    // With the bot's answers off, each person turned away is still told why in the usual way.
    const batch = logins.length > 1 && cfg.confirm ? ++data.batchId : 0;
    if (batch) data.batches[batch] = [];
    logins.forEach((login) => {
      const known = chatters.get(login);
      const ban = bannedFor(known || { login });
      if (ban) {
        if (batch) report(batch, "banned", ban.name);
        else replies.confirm("Banned, so not added: " + ban.name + ".");
        return;
      }
      const was = byName(login);
      if (was && !canAsk(was)) return already(was, batch);
      const extra = batch ? { behalf: true, batch } : { behalf: true };
      if (known) {
        decide(data.people[known.userId] = record(known, extra));
        return;
      }
      // Not heard from yet, so Twitch has to be asked who they are. They wait on the list meanwhile, which holds the draw.
      const id = "login:" + login;
      data.people[id] = record({ userId: id, login, name: login, color: "", sub: false, vip: false, broadcaster: login === cfg.channel }, Object.assign({ unseen: true, unresolved: true }, extra));
    });
    if (batch) {
      answerTogether(batch);
      if (data.batches[batch]) togetherTimers.push(timers.setTimeout(() => answerTogether(batch, true), TOGETHER_WAIT_MS));
    }
    save();
    pump();
  }

  async function helix(query) {
    const ask = () => fetchImpl("https://api.twitch.tv/helix/" + query, { headers: { Authorization: "Bearer " + auth.token(), "Client-Id": cfg.clientId }, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
    let r = await ask();
    if (r.status === 401) { await auth.renew(); r = await ask(); }
    if (r.status === 429) {
      const reset = Number(r.headers.get("Ratelimit-Reset")) * 1000;
      pausedUntil = Math.max(pausedUntil, reset > now() ? reset : now() + 10000);
      const e = new Error("Twitch asked the service to slow down."); e.paused = true; throw e;
    }
    if (r.status !== 200) throw new Error("Twitch answered " + r.status + " while checking someone.");
    const body = await r.json();
    if (!Array.isArray(body.data)) throw new Error("Twitch sent a reply that could not be read.");
    return body;
  }

  async function lookup(p) {
    const body = await helix("channels/followers?" + new URLSearchParams({ broadcaster_id: broadcasterId, user_id: p.userId }));
    return body.data.length ? Date.parse(body.data[0].followed_at) : null;
  }

  // Puts a real Twitch account in place of a name a moderator typed. False when there is nothing more to check.
  async function resolve(p, still) {
    const user = (await helix("users?" + new URLSearchParams({ login: p.login }))).data[0];
    if (!still()) return false;
    delete data.people[p.userId];
    if (!user) {
      const text = "There's no Twitch account called " + p.login;
      if (together(p)) { notice(text); report(p.batch, "unknown", p.login); }
      else answer(text);
      return false;
    }
    // Someone banned under an earlier name is only recognised once Twitch says who this is.
    const ban = bannedFor({ userId: user.id, login: p.login });
    if (ban) {
      if (together(p)) report(p.batch, "banned", ban.name);
      else replies.confirm("Banned, so not added: " + ban.name + ".");
      return false;
    }
    const was = data.people[user.id];
    if (was && !canAsk(was)) { already(was, p.batch); return false; }
    p.userId = user.id; p.name = user.display_name || p.login;
    delete p.unresolved;
    data.people[p.userId] = p;
    decide(p);
    return p.status === "checking";
  }

  async function check(p) {
    const key = p.userId;
    busy.add(key);
    const still = () => data.people[p.userId] === p && pending(p);
    try {
      if (p.unresolved && !(await resolve(p, still))) return;
      const since = await lookup(p);
      lookupProblem = "";
      if (!still()) return;
      const day = followDay();
      if (since === null) reject(p, "notFollowing");
      else if (day && !(since < deadline(day))) reject(p, "tooLate");
      else {
        p.followedAt = since;
        // Someone checked again already has their place, so the limit on entries is not applied to them twice.
        if (p.status === "in") { delete p.recheck; delete p.tries; delete p.retryAt; }
        else accept(p);
      }
    } catch (e) {
      // No answer is not a "no". They stay on the list as waiting, and are asked about again.
      lookupProblem = e.message;
      log(e.message);
      if (!still()) return;
      if (!e.paused) { p.tries = (p.tries || 0) + 1; p.retryAt = now() + RETRY_MS[Math.min(p.tries, RETRY_MS.length) - 1]; }
    } finally {
      busy.delete(key);
      if (!stopped) { answerFinished(); save(); pump(); }
    }
  }

  function pump() {
    timers.clearTimeout(wake); wake = null;
    if (stopped || !broadcasterId) return;
    let next = Infinity;
    if (now() < pausedUntil) next = pausedUntil;
    else for (const p of checking()) {
      if (busy.has(p.userId)) continue;
      if (p.retryAt > now()) { next = Math.min(next, p.retryAt); continue; }
      if (busy.size >= AT_ONCE) break;
      check(p);
    }
    if (next !== Infinity) wake = timers.setTimeout(pump, Math.max(50, next - now()));
  }

  // Finds the channel, and makes sure this sign-in is allowed to see who follows it.
  async function connect() {
    await auth.validate();
    const get = async (query) => {
      const r = await fetchImpl("https://api.twitch.tv/helix/" + query, { headers: { Authorization: "Bearer " + auth.token(), "Client-Id": cfg.clientId }, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
      if (r.status !== 200) throw new Error("Twitch answered " + r.status + ". Check the sign-in belongs to " + cfg.channel + " or one of their moderators.");
      return r.json();
    };
    const user = (await get("users?" + new URLSearchParams({ login: cfg.channel }))).data[0];
    if (!user) throw new Error("There is no Twitch channel called " + cfg.channel + ".");
    // Without permission Twitch still answers, with a total and an empty list, which would look like nobody follows.
    const first = await get("channels/followers?" + new URLSearchParams({ broadcaster_id: user.id, first: "1" }));
    if (first.total > 0 && !(first.data && first.data.length)) throw new Error("This sign-in cannot see " + cfg.channel + "'s followers. Sign in as them or one of their moderators.");
    broadcasterId = user.id;
    lookupProblem = "";
    pump();
  }

  function pick(pool) {
    const total = pool.reduce((n, p) => n + p.weight, 0);
    let at = random() * total;
    for (const p of pool) { at -= p.weight; if (at < 0) return p; }
    return pool[pool.length - 1];
  }
  const slice = (p) => ({ id: p.userId, name: p.name, color: p.color, weight: p.weight });

  const stillShowing = () => now() < showingUntil + SETTLE_MS;

  // A spin asked for while the last is on screen waits its turn. Only one waits, and a newer one takes its place, so that
  // typing it twice never draws twice. It is not saved: after a restart nobody is expecting it.
  let waitingSpin = null, spinTimer = null;
  function dropSpin() { timers.clearTimeout(spinTimer); spinTimer = null; waitingSpin = null; }
  function holdSpin(run) {
    waitingSpin = run;
    answer("A " + cfg.command + " spin is in the queue, one moment");
    if (spinTimer) return;
    spinTimer = timers.setTimeout(() => {
      const next = waitingSpin;
      dropSpin();
      if (!next || stopped) return;
      next();
      answerFinished(); save(); pump();
    }, showingUntil + SETTLE_MS - now());
  }
  // Each winner is owed a message a few seconds after the overlay shows them, and not when they are picked, which is
  // before the wheel has moved. What is owed is saved with the list, so that a restart does not lose it.
  const settle = (owed) => {
    timers.clearTimeout(owing.get(owed.key)); owing.delete(owed.key);
    const i = data.owed.indexOf(owed);
    if (i !== -1) { data.owed.splice(i, 1); save(); }
  };
  function arm(owed, wait) {
    timers.clearTimeout(owing.get(owed.key));
    owing.set(owed.key, timers.setTimeout(() => pay(owed), wait === undefined ? Math.max(0, owed.at - now()) : wait));
  }
  function pay(owed) {
    if (data.owed.indexOf(owed) === -1) return;
    if (now() > owed.at + OWED_FOR_MS) { log("Not congratulating " + owed.name + ", because it is too long after their draw."); settle(owed); return; }
    if (!replies.congratulate(owed.name, () => settle(owed))) arm(owed, OWED_RETRY_MS);
  }
  // Clearing the wheel before a winner has been shown cancels their message. Once they have been seen, it is still sent.
  function cancelUnshown() {
    data.owed.slice().forEach((owed) => {
      if (now() >= owed.shownAt) return;
      log("Not congratulating " + owed.name + ", because the wheel was cleared before it showed them.");
      settle(owed);
    });
  }
  function announce(winners) {
    const each = cfg.spinMs + cfg.cardMs;
    showingUntil = now() + OVERLAY_LAG_MS + winners.length * each;
    if (!cfg.seToken || !cfg.messages.winner) return;
    winners.forEach((p, i) => {
      const shownAt = now() + OVERLAY_LAG_MS + i * each + cfg.spinMs;
      const owed = { key: data.drawId + "." + i + "." + now(), name: p.login, shownAt, at: shownAt + cfg.winnerAfterMs };
      data.owed.push(owed);
      arm(owed);
    });
  }
  data.owed.forEach((owed) => arm(owed));

  // Chat was out of reach, so someone may have typed a join word that nothing heard.
  let askedAgain = -Infinity;
  function missed() {
    if (!data.open || !cfg.messages.missed || now() - askedAgain < MISSED_AGAIN_MS) return;
    if (replies.sayNow(cfg.messages.missed.replace(/\{join\}/g, cfg.joinWords[0]))) askedAgain = now();
  }

  // A locked wheel refuses at once, so that nothing is left waiting to run when it is unlocked.
  function refusedAsLocked() {
    if (data.locked) answer("The wheel is locked. Type " + cfg.command + " unlock first");
    return !!data.locked;
  }

  function draw(count) {
    if (refusedAsLocked()) return false;
    // The overlay cannot show a second draw while the first is on screen, so it is made afterwards.
    if (stillShowing()) { holdSpin(() => draw(count)); return false; }
    const waiting = checking().length;
    if (waiting) { answer("Can't spin yet, still checking " + waiting); return false; }
    let pool = entered();
    if (!pool.length) { answer("There is nobody on the wheel yet"); return false; }
    const total = Math.min(Math.max(1, count), pool.length), rounds = [], removed = [], winners = [];
    for (let i = 0; i < total; i++) {
      const winner = pick(pool);
      rounds.push({ pool: pool.map(slice), winner: winner.userId });
      winners.push(winner);
      // Several winners are always different people.
      if (cfg.removeWinner || total > 1) {
        pool = pool.filter((p) => p !== winner);
        if (cfg.removeWinner) { removed.push(winner); winner.status = "won"; delete winner.released; }
      }
    }
    data.draws.push({ id: ++data.drawId, at: now(), rounds, removed: removed.map((p) => p.userId) });
    if (data.draws.length > DRAWS_KEPT) data.draws.shift();
    log("Draw " + data.drawId + ": " + winners.map((p) => p.name).join(", "));
    announce(winners);
    return true;
  }

  function reroll() {
    if (refusedAsLocked()) return;
    if (stillShowing()) { holdSpin(reroll); return; }
    const waiting = checking().length;
    if (waiting) { answer("Can't spin yet, still checking " + waiting); return; }
    const last = data.draws[data.draws.length - 1];
    if (!last) { answer("There has been no draw yet"); return; }
    const winner = data.people[last.rounds[last.rounds.length - 1].winner];
    if (winner && winner.status === "won") {
      winner.status = "in";
      if (winner.stale) holdToRules(winner, true);
      delete winner.stale;
    }
    draw(1);
  }

  function byName(name) {
    const key = String(name).replace(/^@/, "").toLowerCase();
    return people().find((p) => p.login === key || p.name.toLowerCase() === key);
  }

  const followRule = () => (followDay() ? "Followed on or before " + dayInWords(followDay()) : "No follow date is set");
  function whoRule() {
    const since = followDay() ? "followed on or before " + dayInWords(followDay()) : "";
    if (who() === "subscribers") return since ? "Subscribers who " + since : "Only subscribers can enter";
    if (since) return followRule();
    return who() === "followers" ? "Followers and subscribers can enter" : "Anyone can enter";
  }

  function ruleSentence() {
    const since = followDay() ? "followed on or before " + dayInWords(followDay()) : "";
    if (who() === "subscribers") return since ? "Only subscribers who " + since + " can enter." : "Only subscribers can enter.";
    if (since) return "To enter, you need to have " + since + ".";
    return who() === "followers" ? "Followers and subscribers can enter." : "Anyone can enter.";
  }

  // Everyone is held to the new rules, apart from winners and people added by hand. A winner is only checked if a re-roll
  // puts them back. `stricter` is whether someone who got in before might not now.
  function holdToRules(p, stricter) {
    if (p.byHand || p.userId.startsWith("added:")) return;
    // Their badges may be newer than the ones they joined with.
    const latest = chatters.get(p.login);
    if (latest) { p.sub = latest.sub; p.vip = latest.vip; delete p.unseen; }
    if (p.status === "checking") { if (!p.unresolved) decide(p); return; }
    // Their turn to be turned away is their own, even if a moderator entered them, so it does not cover the confirmation.
    delete p.behalf;
    if (who() === "subscribers" && !(p.sub || p.broadcaster)) reject(p, "notSubscriber");
    else if ((stricter || p.recheck) && needsLookup(p)) p.recheck = true;
    else delete p.recheck;
  }

  function changeRules(change, stricter) {
    change();
    replies.newRule();
    people().forEach((p) => {
      delete p.tries; delete p.retryAt;
      if (p.status === "out") p.checkedAt = 0;
      else if (p.status === "won") { if (stricter) p.stale = true; }
      else holdToRules(p, stricter);
    });
  }

  function follows(arg) {
    const typed = arg.trim().toLowerCase();
    if (!typed) { notice(followRule()); replies.confirm(followDay() ? "The follow date is " + dayInWords(followDay()) + "." : "There's no follow date."); return; }
    const m = /^(\d{4})(\d{2})(\d{2})$/.exec(typed) || /^(\d{4})-(\d{2})-(\d{2})$/.exec(typed);
    const day = typed === "off" ? "" : m ? m[1] + "-" + m[2] + "-" + m[3] : null;
    if (day === null || (day && deadline(day) === null)) { answer("That isn't a date. Try " + cfg.command + " set follows 20261128, or off"); return; }
    if (day !== followDay()) changeRules(() => { data.followedBy = day; }, !!day);
    notice(day ? followRule() : "Follow date removed");
    replies.followDateSet(day);
  }

  function setWho(arg) {
    const typed = arg.trim().toLowerCase();
    if (!typed) { notice(whoRule()); replies.confirm(ruleSentence()); return; }
    if (WHO.indexOf(typed) === -1) { answer("Try " + cfg.command + " set who followers, subscribers or anyone"); return; }
    const was = who();
    if (typed !== was) changeRules(() => { data.who = typed; }, typed === "subscribers" || (typed === "followers" && was === "anyone"));
    // Kept even when nothing changes, so that chat's choice stays if the settings file is edited later.
    data.who = typed;
    notice(whoRule());
    replies.confirm(ruleSentence());
  }

  // Names go without an @, so that nobody is pinged. A long list takes several messages, and each begins with fixed words,
  // for the same reason as the answer to a removal.
  function listEntries() {
    const names = entered().map((p) => p.name.replace(/@/g, ""));
    const waiting = checking().length, still = waiting ? waiting + " still being checked" : "";
    notice(names.length + " on the wheel" + (still ? ", " + still : ""));
    if (!names.length) { replies.confirm("Nobody is on the wheel yet" + (still ? ", with " + still : "") + "."); return; }
    const messages = [];
    let message = "On the wheel (" + names.length + (still ? ", plus " + still : "") + "): " + names[0];
    names.slice(1).forEach((name) => {
      if ((message + ", " + name).length > REPLY_LENGTH) { messages.push(message); message = "Also on the wheel: " + name; }
      else message += ", " + name;
    });
    messages.push(message);
    // Asking again while the list is still going out would repeat the part already said.
    if (!replies.stillToSay(message)) messages.forEach((m) => replies.confirm(m));
  }

  function empty() { data.people = {}; data.batches = {}; replies.forget(); cancelUnshown(); dropSpin(); }

  function addByHand(arg) {
    const names = arg.split(",").map((n) => n.trim().replace(/^@/, "")).filter(Boolean);
    const added = [], refused = [];
    names.forEach((name) => {
      let p = byName(name);
      const ban = bannedFor(p || chatters.get(name.toLowerCase()) || { login: name.toLowerCase() });
      if (ban) { refused.push(ban.name); return; }
      if (p) {
        p.byHand = true; delete p.recheck; delete p.stale; delete p.behalf; delete p.asked; delete p.batch;
        if (p.status !== "in") accept(p);
      } else {
        const id = "added:" + name.toLowerCase();
        accept(p = data.people[id] = { userId: id, login: name.toLowerCase(), name, color: "", order: ++order, at: now() });
      }
      if (data.people[p.userId] === p) added.push(p.name);
    });
    if (!names.length) return;
    const wanted = names.length - refused.length, said = [];
    if (wanted) said.push(added.length ? "Added " + added.join(", ") + " to the wheel." + (added.length < wanted ? " The wheel is full, so the rest weren't added." : "") : "The wheel is full, so nobody was added.");
    if (refused.length) said.push("Banned, so not added: " + refused.join(", ") + ". Lift a ban with " + cfg.command + " unban first.");
    replies.confirm(said.join(" "));
  }

  // The names in a ban or an unban. Somebody added by hand can have spaces in their name, so the whole of what was typed is
  // tried as one name first, and otherwise it is read as a list.
  const namesIn = (arg, whole) => Array.from(new Set((whole(arg) ? [arg] : arg.split(/[\s,]+/)).map((n) => n.trim().replace(/^@/, "")).filter(Boolean)));
  const bannedByName = (name) => {
    const key = String(name).replace(/^@/, "").toLowerCase();
    return data.bans.find((b) => b.login === key || b.name.toLowerCase() === key);
  };

  // Banning takes someone off the wheel and keeps them off. As with a removal, names are said without an @, and a reply never
  // begins with what was typed, so that the bot can't be made to run it.
  function ban(arg) {
    const done = [], before = [], unreadable = [];
    let channel = false;
    namesIn(arg, byName).forEach((name) => {
      const known = byName(name) || chatters.get(name.toLowerCase());
      const login = known ? known.login : name.toLowerCase();
      if (!known && !isLogin(login)) { unreadable.push(name); return; }
      if (login === cfg.channel) { channel = true; return; }
      const who = { userId: twitchId(known && known.userId), login };
      const old = bannedFor(who) || bannedByName(name);
      if (old) { before.push(old.name); return; }
      data.bans.push({ userId: who.userId, login, name: known ? known.name : name, at: now() });
      done.push(known ? known.name : name);
    });
    people().filter((p) => bannedFor(p)).forEach((p) => { delete data.people[p.userId]; replies.withdraw(p); });
    if (done.length) log("Banned: " + done.join(", "));
    replies.confirm([
      done.length ? "Banned " + done.join(", ") + " from the giveaway." : "",
      before.length ? "Already banned: " + before.join(", ") + "." : "",
      channel ? "The channel itself can't be banned." : "",
      unreadable.length ? "Not a Twitch name, so not banned: " + unreadable.join(", ") + "." : ""
    ].filter(Boolean).join(" "));
  }

  // Lifting a ban lets them ask to join again. It does not put them back on the wheel.
  function unban(arg) {
    const done = [], unknown = [];
    namesIn(arg, bannedByName).forEach((name) => {
      const old = bannedByName(name) || bannedFor(chatters.get(name.toLowerCase()) || { login: name.toLowerCase() });
      if (!old) { unknown.push(name); return; }
      data.bans.splice(data.bans.indexOf(old), 1);
      done.push(old.name);
    });
    if (done.length) log("Unbanned: " + done.join(", "));
    replies.confirm([
      done.length ? "Unbanned " + done.join(", ") + ". They can enter again." : "",
      unknown.length ? "Not banned: " + unknown.join(", ") + "." : ""
    ].filter(Boolean).join(" "));
  }

  function lock() {
    const dropped = waitingSpin ? " The spin that was waiting has been dropped." : "";
    dropSpin();
    data.locked = true;
    notice("The wheel is locked");
    replies.confirm("The wheel is locked, and nothing can be drawn until it's unlocked." + dropped);
  }

  function unlock() {
    delete data.locked;
    notice("The wheel is unlocked");
    replies.confirm("The wheel is unlocked, and can be spun again.");
  }

  /* Chat writes !giveaway, an action, then what it acts on. This says what that asks for inside, or null for anything else. */
  function asked(action, rest) {
    const words = rest.split(" "), what = (words[0] || "").toLowerCase(), more = words.slice(1).join(" ");
    if (action === "spin") return /^\d*$/.test(rest) ? [rest, ""] : null;
    if (action === "show") return !more && /^(entries|winner|who|follows)$/.test(what) ? [what, ""] : null;
    if (action === "set") return more && (what === "who" || what === "follows") ? [what, more] : null;
    return /^(open|close|lock|unlock|clear|wipe|remove|ban|unban|add|reroll)$/.test(action) ? [action, rest] : null;
  }

  function manage(verb, arg) {
    if (/^\d*$/.test(verb) && !arg) draw(Number(verb) || 1);
    else if (verb === "open") {
      data.open = true;
      // Opening entries lets earlier winners ask to join again. They are not put back by it.
      people().forEach((p) => { if (p.status === "won") p.released = true; });
      // A rule can be left over from the last giveaway, so one set from chat, or a date, is shown as each one opens.
      if (data.who || followDay()) notice(data.who ? whoRule() : followRule());
      replies.confirm("Giveaway entries are open, type " + cfg.joinWords[0] + " to join. " + ruleSentence());
    }
    else if (verb === "entries" && !arg) listEntries();
    else if (verb === "lock" && !arg) lock();
    else if (verb === "unlock" && !arg) unlock();
    else if (verb === "follows") follows(arg);
    else if (verb === "who") setWho(arg);
    else if (verb === "close") {
      data.open = false;
      const waiting = people().filter((p) => p.status === "checking").length;
      replies.confirm("Giveaway entries are closed, with " + entered().length + " on the wheel" + (waiting ? " and " + waiting + " still being checked" : "") + ".");
    }
    else if (verb === "clear") { empty(); replies.confirm("The wheel has been cleared. Entries are " + (data.open ? "open." : "closed.")); }
    // Clear, and the past goes too. The numbering carries on, so that an open overlay still shows what comes next.
    // Only the bare word does it, since there is no undoing it.
    else if (verb === "wipe" && !arg) { empty(); data.draws = []; delete data.replay; data.notice = null; chatters.clear(); replies.confirm("The giveaway has been reset, and its draw history removed."); }
    // Names are said without an @, so that nobody is pinged about being taken off. A reply never begins with what was
    // typed, because the bot is a moderator and a message starting with a command would be obeyed.
    else if (verb === "remove" && arg) {
      const p = byName(arg);
      if (p) { delete data.people[p.userId]; replies.withdraw(p); }
      replies.confirm(p ? "Removed " + p.name + " from the giveaway." : "Nobody called " + arg.replace(/^@/, "") + " is in the giveaway.");
    }
    else if (verb === "ban" && arg) ban(arg);
    else if (verb === "unban" && arg) unban(arg);
    else if (verb === "add") addByHand(arg);
    else if (verb === "reroll") reroll();
    else if (verb === "winner") {
      const last = data.draws[data.draws.length - 1];
      if (last) data.replay = { id: ((data.replay && data.replay.id) || 0) + 1, draw: last.id, at: now() };
      else answer("There has been no draw yet");
    }
    else return;
    // A rule change, or taking someone off, can be the last thing a shared answer was waiting for.
    answerFinished();
    save();
    pump();
  }

  function message(m) {
    if (m.id) {
      if (seen.indexOf(m.id) !== -1) return;
      seen.push(m.id);
      if (seen.length > REMEMBERED) seen.shift();
    }
    if (m.userId && m.login) {
      chatters.delete(m.login);
      chatters.set(m.login, { userId: m.userId, login: m.login, name: m.name, color: m.color, sub: m.sub, vip: m.vip, broadcaster: m.broadcaster });
      if (chatters.size > CHATTERS_KEPT) chatters.delete(chatters.keys().next().value);
    }
    const parts = m.text.split(/\s+/), first = (parts[0] || "").toLowerCase();
    if (first === cfg.command) {
      if (!(m.broadcaster || (cfg.whoCanSpin === "mods" && m.mod))) return;
      // So that a command that seems to have done nothing can be traced.
      log("Command: " + m.text + (m.hadHidden ? " (sent with a hidden character, which was ignored)" : ""));
      const verb = (parts[1] || "").toLowerCase(), arg = parts.slice(2).join(" ");
      const wanted = asked(verb, arg);
      if (wanted) manage(wanted[0], wanted[1]);
    } else if (cfg.joinWords.indexOf(first) !== -1) {
      // Only names written with an @ count, so "!enter please" still enters whoever typed it.
      const others = parts.slice(1).filter((w) => /^@[a-z0-9_]{1,25},?$/i.test(w)).map((w) => w.replace(/[@,]/g, "").toLowerCase());
      if (others.length && (m.broadcaster || m.mod)) enterFor(Array.from(new Set(others)));
      else join(m);
    } else if (cfg.leaveWords.indexOf(first) !== -1) {
      // It only ever takes off whoever typed it, so naming somebody else does nothing.
      if (!parts.slice(1).some((w) => /^@[a-z0-9_]{1,25},?$/i.test(w))) leave(m);
    }
  }

  // Everything here is already public in chat. Why someone was turned away is not sent.
  function publicState() {
    const last = data.draws[data.draws.length - 1] || null;
    const replay = data.replay && data.draws.find((d) => d.id === data.replay.draw);
    return {
      now: now(), open: data.open, locked: !!data.locked, join: cfg.joinWords[0], checking: checking().length,
      entries: entered().map(slice),
      draw: last && { id: last.id, at: last.at, rounds: last.rounds },
      // So that the overlay can say when its own lengths differ from the ones the service times things by.
      timings: { spin: cfg.spinMs, card: cfg.cardMs },
      replay: replay ? { id: data.replay.id, at: data.replay.at, winner: replay.rounds[replay.rounds.length - 1] } : null,
      notice: data.notice
    };
  }

  return {
    message, publicState, connect, missed,
    counts: () => ({ entries: entered().length, checking: checking().length, turnedAway: people().filter((p) => p.status === "out").length }),
    problem: () => (broadcasterId ? lookupProblem : lookupProblem || "Not yet connected to Twitch."),
    setProblem: (text) => { lookupProblem = text; },
    connected: () => !!broadcasterId,
    stop() { stopped = true; timers.clearTimeout(wake); dropSpin(); owing.forEach((t) => timers.clearTimeout(t)); owing.clear(); togetherTimers.forEach((t) => timers.clearTimeout(t)); }
  };
}

// ---- the whole service ----
function createService(options) {
  const cfg = options.cfg, dir = options.dir;
  const fetchImpl = options.fetch || fetch, log = options.log || ((t) => console.log(t));
  const timers = options.timers || { setTimeout, clearTimeout }, now = options.now || Date.now;
  const random = options.random || (() => crypto.randomInt(0, 2 ** 40) / 2 ** 40);
  const auth = createAuth({ clientId: cfg.clientId, file: path.join(dir, "twitch-token.json"), fetchImpl });
  const replies = createReplies({ cfg, fetchImpl, log, timers, now });
  const giveaway = createGiveaway({ cfg, auth, replies, file: path.join(dir, "wheel-state.json"), fetchImpl, log, timers, now, random });
  let chatUp = false, chatProblem = "Not yet connected to chat.", connecting = null, naming = null, hourly = null, stopped = false, tries = 0;
  // When chat was last heard from, kept so that a restart knows how long it was away. A clean stop writes the exact
  // moment. After a power cut it is at most one beat old.
  const aliveFile = path.join(dir, "wheel-alive.json");
  let lostAt = null, beat = null;
  try { const kept = readJson(aliveFile, null); if (kept && Number.isFinite(kept.at)) lostAt = kept.at; } catch (e) { /* without it, a restart simply asks nothing */ }
  const stillHere = () => { try { writeJson(aliveFile, { at: now() }); } catch (e) { log("Could not note that chat is connected: " + e.message); } };
  const keepBeating = () => { timers.clearTimeout(beat); beat = timers.setTimeout(() => { if (chatUp) stillHere(); keepBeating(); }, ALIVE_EVERY_MS); };
  function chatStatus(up, why, since) {
    if (up !== chatUp || why !== chatProblem) log(up ? "Listening to #" + cfg.channel : why);
    const was = chatUp;
    chatUp = up; chatProblem = why;
    replies.hearing(up);
    if (up && !was) {
      if (lostAt !== null && now() - lostAt >= MISSED_AFTER_MS) giveaway.missed();
      lostAt = null;
      stillHere();
    } else if (!up && was) lostAt = since === undefined ? now() : since;
  }
  const chat = createChat({
    channel: () => cfg.channel, auth, connect: options.connect || twitchSocket, log, timers, now,
    onMessage: (m) => { replies.heard(m.text); giveaway.message(m); },
    onStatus: chatStatus
  });

  // The token says which channel it belongs to. The answer is kept, so that entries are still collected after a restart
  // while StreamElements can't be reached. It is only trusted for the same token.
  let channelProblem = "", unnamed = 0;
  async function findChannel() {
    if (cfg.channel) return true;
    const file = path.join(dir, "wheel-channel.json"), mark = crypto.createHash("sha256").update(cfg.seToken).digest("hex");
    try {
      const r = await fetchImpl("https://api.streamelements.com/kappa/v2/channels/me", { headers: { Authorization: "Bearer " + cfg.seToken, Accept: "application/json; charset=utf-8" }, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
      if (r.status !== 200) throw new Error("StreamElements refused the token (" + r.status + ").");
      const me = await r.json();
      const name = String(me.username || "").toLowerCase();
      if ((me.provider && me.provider !== "twitch") || !isLogin(name)) throw new Error("The StreamElements token does not belong to a Twitch channel.");
      cfg.channel = name;
      writeJson(file, { channel: name, token: mark });
    } catch (e) {
      let kept = null;
      try { kept = readJson(file, null); } catch (broken) { /* it is only a copy, and is written again once StreamElements answers */ }
      if (!kept || kept.token !== mark || !isLogin(kept.channel)) { channelProblem = "The channel isn't known yet. " + e.message; return false; }
      cfg.channel = kept.channel;
    }
    channelProblem = "";
    return true;
  }
  async function begin() {
    if (stopped) return;
    if (!(await findChannel())) {
      log(channelProblem);
      naming = timers.setTimeout(begin, RETRY_MS[Math.min(unnamed++, RETRY_MS.length - 1)]);
      return;
    }
    if (stopped) return;
    log("This is the giveaway for #" + cfg.channel + ".");
    await Promise.all([reach(), replies.check()]);
    if (replies.problem()) log(replies.problem());
    await chat.start();
    everyHour();
    keepBeating();
  }

  async function reach() {
    if (stopped || giveaway.connected()) return;
    try { await giveaway.connect(); log("Follower checks are ready."); }
    catch (e) {
      giveaway.setProblem(e.message); log(e.message);
      connecting = timers.setTimeout(reach, RETRY_MS[Math.min(tries++, RETRY_MS.length - 1)]);
    }
  }
  function everyHour() {
    hourly = timers.setTimeout(async () => {
      try { await auth.validate(); } catch (e) { giveaway.setProblem(e.message); log(e.message); }
      if (!replies.ready() || replies.problem()) await replies.check();
      everyHour();
    }, VALIDATE_MS);
  }

  const server = http.createServer((req, res) => {
    const send = (status, body) => {
      res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "Access-Control-Allow-Origin": "*" });
      res.end(JSON.stringify(body));
    };
    const where = underPath(String(req.url).split("?")[0], cfg.basePath);
    if (req.method !== "GET") return send(405, { error: "This service only reads." });
    if (where === "/state") return send(200, giveaway.publicState());
    if (where === "/health") {
      const problems = (cfg.channel ? [giveaway.problem(), chatUp ? "" : chatProblem, replies.problem(), replies.unseen()] : [channelProblem || "The channel isn't known yet."]).filter(Boolean);
      return send(200, Object.assign({ ok: !problems.length, channel: cfg.channel, chat: chatUp, replies: replies.ready(), problems }, giveaway.counts()));
    }
    send(404, { error: "Nothing here." });
  });

  return {
    server, giveaway, replies, auth,
    start: begin,
    stop() { if (chatUp && !stopped) stillHere(); stopped = true; timers.clearTimeout(beat); timers.clearTimeout(naming); timers.clearTimeout(connecting); timers.clearTimeout(hourly); chat.stop(); replies.stop(); giveaway.stop(); server.close(); }
  };
}

module.exports = { createService, createAuth, login, readConfig, parseLine, chatMessage, deadline, dayInWords, MESSAGES, SCOPES };

if (require.main === module) {
  const dir = process.env.WHEEL_DATA || __dirname;
  const signInFile = path.join(dir, "twitch-token.json");
  let signIn = null;
  try { signIn = readJson(signInFile, null); } catch (e) { /* signing in again replaces a damaged one */ }
  const { cfg, problems } = readConfig(process.env, signIn);
  if (process.argv[2] === "login") {
    const clientId = String(process.argv[3] || cfg.clientId).trim();
    if (!clientId) { console.error("Add your Twitch app's Client ID: node wheel-server.js login your-client-id"); process.exit(1); }
    login({ clientId, file: path.join(dir, "twitch-token.json"), fetchImpl: fetch, say: (t) => console.log(t), sleep: (ms) => new Promise((r) => setTimeout(r, ms)) })
      .catch((e) => { console.error(e.message); process.exit(1); });
  } else {
    if (problems.length) { problems.forEach((p) => console.error(p)); process.exit(1); }
    const service = createService({ cfg, dir });
    const port = process.env.WHEEL_PORT === undefined ? 8098 : Number(process.env.WHEEL_PORT);
    // Only this machine by default: a tunnel or a reverse proxy running here is what lets the internet in.
    service.server.listen(port, process.env.WHEEL_HOST || "127.0.0.1", () => { console.log("Giveaway Wheel service on port " + service.server.address().port); service.start(); });
    ["SIGINT", "SIGTERM"].forEach((s) => process.on(s, () => { service.stop(); process.exit(0); }));
  }
}
