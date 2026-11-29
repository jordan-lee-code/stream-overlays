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
const REQUEST_TIMEOUT_MS = 15000;
const VALIDATE_MS = 3600000;       // Twitch asks for a sign-in to be checked every hour
const QUIET_MS = 360000;           // Twitch pings every five minutes or so
const DRAWS_KEPT = 20;
// The overlay asks for news every couple of seconds, so on average it starts a spin about a second after the draw.
const OVERLAY_LAG_MS = 1000;
const REMEMBERED = 500;
const CHATTERS_KEPT = 5000;

const MESSAGES = {
  notFollowing: "{names} sorry, you need to be following to enter this giveaway.",
  tooLate: "{names} sorry, you need to have followed on or before {date} to enter this giveaway.",
  notSubscriber: "{names} sorry, this giveaway is for subscribers.",
  winner: "Congratulations {names}, you won the giveaway! \ud83c\udf89"
};

function readConfig(env) {
  const text = (k, d) => String(env[k] === undefined ? d : env[k]).trim();
  const flag = (k, d) => /^(1|true|yes|on)$/i.test(text(k, d ? "1" : "0"));
  const whole = (k, d, min) => { const n = Math.floor(Number(text(k, d))); return Number.isFinite(n) && n >= min ? n : d; };
  const seconds = (k, d) => { const n = Number(text(k, d) || d); return (Number.isFinite(n) && n >= 0 ? n : d) * 1000; };
  const words = (k, d) => (text(k, d) || d).toLowerCase().split(/[\s,]+/).filter(Boolean);
  const cfg = {
    channel: text("WHEEL_CHANNEL", "").replace(/^[@#]/, "").toLowerCase(),
    clientId: text("WHEEL_TWITCH_CLIENT_ID", ""),
    basePath: tidyPath(text("WHEEL_PATH", "")),
    seToken: text("WHEEL_SE_TOKEN", ""),
    who: text("WHEEL_WHO", "followers").toLowerCase(),
    followedBy: text("WHEEL_FOLLOWED_BY", ""),
    command: text("WHEEL_COMMAND", "!spin").toLowerCase() || "!spin",
    joinWords: words("WHEEL_JOIN_WORDS", "!enter, !join"),
    whoCanSpin: text("WHEEL_WHO_CAN_SPIN", "mods").toLowerCase(),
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
      winner: text("WHEEL_SAY_WINNER", MESSAGES.winner)
    }
  };
  // A rule that cannot be understood stops the service, because guessing could let the wrong people in.
  const problems = [];
  if (!/^[a-z0-9_]{1,25}$/.test(cfg.channel)) problems.push("Set WHEEL_CHANNEL to the Twitch channel's login name.");
  if (!cfg.clientId) problems.push("Set WHEEL_TWITCH_CLIENT_ID to your Twitch app's Client ID.");
  if (["anyone", "followers", "subscribers"].indexOf(cfg.who) === -1) problems.push("WHEEL_WHO has to be anyone, followers or subscribers.");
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
      saved = { access: r.body.access_token, refresh: r.body.refresh_token };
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
    if (r.status === 200) { writeJson(file, { access: r.body.access_token, refresh: r.body.refresh_token }); say("Signed in. The sign-in is saved in " + file); return; }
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
function chatMessage(line) {
  const t = line.tags, login = line.prefix.split("!")[0].toLowerCase();
  const badges = String(t.badges || "").split(",").map((b) => b.split("/")[0]);
  return {
    id: t.id || "", userId: t["user-id"] || "", login, name: t["display-name"] || login, color: /^#[0-9a-f]{6}$/i.test(t.color || "") ? t.color : "",
    text: line.text.trim(),
    broadcaster: badges.indexOf("broadcaster") !== -1,
    mod: t.mod === "1" || badges.indexOf("moderator") !== -1 || badges.indexOf("lead_moderator") !== -1,
    sub: t.subscriber === "1" || badges.indexOf("subscriber") !== -1 || badges.indexOf("founder") !== -1,
    vip: t.vip !== undefined || badges.indexOf("vip") !== -1
  };
}

function createChat({ channel, auth, connect, onMessage, onStatus, log, timers }) {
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
      quiet = timers.setTimeout(() => { send("PING :wheel"); quiet = timers.setTimeout(() => drop(s), 15000); }, QUIET_MS);
    };
    s.setEncoding("utf8");
    s.on("connect-ready", () => {
      send("CAP REQ :twitch.tv/tags twitch.tv/commands");
      send("PASS oauth:" + auth.token());
      send("NICK " + who.login);
      send("JOIN #" + channel);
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
        else if (line.command === "PRIVMSG" && line.params[0] === "#" + channel) {
          try { onMessage(chatMessage(line)); } catch (e) { log("A chat message could not be handled: " + e.message); }
        }
      });
    });
    s.on("error", (e) => log("Chat connection: " + e.message));
    s.on("close", () => drop(s));
  }
  function drop(s) {
    if (socket !== s) return;
    socket = null;
    timers.clearTimeout(quiet);
    s.destroy();
    onStatus(false, "Reconnecting to chat.");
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
  const waiting = [], urgent = [], told = new Map();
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

  function add(reason, user) {
    const key = reason + ":" + user.userId;
    if (!cfg.messages[reason] || (told.has(key) && now() - told.get(key) < REPLY_AGAIN_MS)) return;
    told.set(key, now());
    if (told.size > 5000) told.delete(told.keys().next().value);
    if (waiting.length >= 200) waiting.shift();
    waiting.push({ reason, name: user.name });
    schedule();
  }

  function compose() {
    const reason = waiting[0].reason, names = [];
    const fill = (list) => cfg.messages[reason].replace(/\{names?\}/g, list.map((n) => "@" + n).join(" ")).replace(/\{date\}/g, dayInWords(cfg.followedBy));
    for (let i = 0; i < waiting.length;) {
      if (waiting[i].reason !== reason) { i++; continue; }
      if (names.length && fill(names.concat(waiting[i].name)).length > REPLY_LENGTH) break;
      names.push(waiting.splice(i, 1)[0].name);
    }
    return fill(names).slice(0, 500);
  }

  // A congratulation is only worth saying at its moment, so if the bot cannot speak now it is not saved for later.
  function congratulate(name) {
    if (!cfg.messages.winner || !channelId) return;
    urgent.push(cfg.messages.winner.replace(/\{names?\}/g, "@" + name).slice(0, 500));
    timers.clearTimeout(timer); timer = null;
    schedule();
  }

  function schedule() {
    if (timer || sending || !channelId || !(urgent.length || waiting.length)) return;
    timer = timers.setTimeout(send, Math.max(urgent.length ? 0 : REPLY_GATHER_MS, lastSent + REPLY_GAP_MS - now()));
  }

  // A message that fails is not sent again, because it may have arrived, and saying it twice is worse than not at all.
  async function send() {
    timer = null;
    if (!(urgent.length || waiting.length)) return;
    sending = true;
    const message = urgent.length ? urgent.shift() : compose();
    try {
      const r = await fetchImpl("https://api.streamelements.com/kappa/v2/bot/" + encodeURIComponent(channelId) + "/say", { method: "POST", headers: headers(), body: JSON.stringify({ message }), signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
      problem = r.status === 200 ? "" : "StreamElements did not post a reply (" + r.status + ").";
    } catch (e) { problem = "StreamElements could not be reached: " + e.message; }
    if (problem) log(problem);
    lastSent = now();
    sending = false;
    schedule();
  }

  return { check, add, congratulate, problem: () => problem, ready: () => !!channelId, forget() { waiting.length = 0; urgent.length = 0; told.clear(); }, stop() { timers.clearTimeout(timer); timer = null; waiting.length = 0; urgent.length = 0; } };
}

// ---- the giveaway ----
function createGiveaway({ cfg, auth, replies, file, fetchImpl, log, timers, now, random }) {
  const data = readJson(file, null) || { open: cfg.startOpen, people: {}, draws: [], drawId: 0, notice: null, noticeId: 0 };
  const busy = new Set(), seen = [], chatters = new Map();
  let showingUntil = 0, announcements = [];
  let broadcasterId = "", pausedUntil = 0, wake = null, lookupProblem = "", stopped = false;
  const lastDay = cfg.followedBy ? deadline(cfg.followedBy) : Infinity;

  const save = () => writeJson(file, data);
  const people = () => Object.keys(data.people).map((k) => data.people[k]);
  const entered = () => people().filter((p) => p.status === "in").sort((a, b) => a.order - b.order);
  const checking = () => people().filter((p) => p.status === "checking").sort((a, b) => a.order - b.order);
  let order = people().reduce((n, p) => Math.max(n, p.order || 0), 0);
  const notice = (text) => { data.notice = { id: ++data.noticeId, text, at: now() }; };

  const needsLookup = (p) => !p.broadcaster && (cfg.followedBy ? true : cfg.who === "followers" && !p.sub);

  function accept(p) {
    if (cfg.maxEntries && entered().length >= cfg.maxEntries) { delete data.people[p.userId]; return; }
    p.status = "in"; delete p.reason; delete p.tries; delete p.retryAt;
    p.weight = Math.max(1, p.sub ? cfg.subWeight : 1, p.vip ? cfg.vipWeight : 1);
  }
  function reject(p, reason) {
    p.status = "out"; p.reason = reason; p.checkedAt = now(); delete p.tries; delete p.retryAt;
    // Badges only arrive with someone's own messages. Where a subscription could have let in someone
    // the service has never heard from, they are not told they don't qualify, because it can't know.
    const unsure = p.unseen && (reason === "notSubscriber" || (reason === "notFollowing" && !cfg.followedBy));
    // The reason stays off the overlay: whoever entered them only needs to know it didn't happen.
    if (p.behalf) notice(p.name + " wasn't added" + (unsure ? ". If they subscribe, ask them to chat and try again" : ""));
    if (!unsure) replies.add(reason, p);
  }

  const record = (who, extra) => Object.assign({ userId: who.userId, login: who.login, name: who.name, color: who.color, sub: who.sub, vip: who.vip, broadcaster: who.broadcaster, status: "checking", order: ++order, at: now() }, extra);

  function decide(p) {
    if (cfg.who === "subscribers" && !(p.sub || p.broadcaster)) reject(p, "notSubscriber");
    else if (!needsLookup(p)) accept(p);
  }

  function join(m) {
    if (!data.open || !m.userId) return;
    const was = data.people[m.userId];
    if (was && !canAsk(was)) return;
    if (was && was.status === "out" && now() - was.checkedAt < RECHECK_MS) return;
    decide(data.people[m.userId] = record(m));
    save();
    pump();
  }

  // Someone turned away can ask again, and so can a winner once entries have been opened again since they won.
  const canAsk = (p) => p.status === "out" || (p.status === "won" && !!p.released);

  const already = (p) => notice(p.name + (p.status === "won" ? " has already won" : p.status === "in" ? " is already on the wheel" : " is already being checked"));

  // The broadcaster or a moderator entering someone else. They have to qualify like anyone.
  function enterFor(logins) {
    if (!data.open) { notice("Entries are closed"); save(); return; }
    logins.forEach((login) => {
      const known = chatters.get(login);
      const was = byName(login);
      if (was && !canAsk(was)) return already(was);
      if (known) {
        decide(data.people[known.userId] = record(known, { behalf: true }));
        return;
      }
      // Not heard from yet, so Twitch has to be asked who they are. They wait on the list meanwhile, which holds the draw.
      const id = "login:" + login;
      data.people[id] = record({ userId: id, login, name: login, color: "", sub: false, vip: false, broadcaster: login === cfg.channel }, { behalf: true, unseen: true, unresolved: true });
    });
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
    if (!user) { notice("There's no Twitch account called " + p.login); return false; }
    const was = data.people[user.id];
    if (was && !canAsk(was)) { already(was); return false; }
    p.userId = user.id; p.name = user.display_name || p.login;
    delete p.unresolved;
    data.people[p.userId] = p;
    decide(p);
    return p.status === "checking";
  }

  async function check(p) {
    const key = p.userId;
    busy.add(key);
    const still = () => data.people[p.userId] === p && p.status === "checking";
    try {
      if (p.unresolved && !(await resolve(p, still))) return;
      const since = await lookup(p);
      lookupProblem = "";
      if (!still()) return;
      if (since === null) reject(p, "notFollowing");
      else if (!(since < lastDay)) reject(p, "tooLate");
      else { p.followedAt = since; accept(p); }
    } catch (e) {
      // No answer is not a "no". They stay on the list as waiting, and are asked about again.
      lookupProblem = e.message;
      log(e.message);
      if (!still()) return;
      if (!e.paused) { p.tries = (p.tries || 0) + 1; p.retryAt = now() + RETRY_MS[Math.min(p.tries, RETRY_MS.length) - 1]; }
    } finally {
      busy.delete(key);
      if (!stopped) { save(); pump(); }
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

  const stillShowing = () => now() < showingUntil;
  const dropAnnouncements = () => { announcements.forEach((t) => timers.clearTimeout(t)); announcements = []; };

  // Each winner is congratulated a few seconds after the overlay shows them, and not when they are picked,
  // which is before the wheel has moved.
  function announce(winners) {
    const each = cfg.spinMs + cfg.cardMs;
    showingUntil = now() + OVERLAY_LAG_MS + winners.length * each;
    dropAnnouncements();
    announcements = winners.map((p, i) => timers.setTimeout(() => replies.congratulate(p.login), OVERLAY_LAG_MS + i * each + cfg.spinMs + cfg.winnerAfterMs));
  }

  function draw(count) {
    // The overlay cannot show a second draw while the first is on screen, so one is not made.
    if (stillShowing()) { notice("Still showing the last draw, try again in a moment"); return false; }
    const waiting = checking().length;
    if (waiting) { notice("Can't spin yet, still checking " + waiting); return false; }
    let pool = entered();
    if (!pool.length) { notice("There is nobody on the wheel yet"); return false; }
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
    announce(winners);
    return true;
  }

  function reroll() {
    if (stillShowing()) { notice("Still showing the last draw, try again in a moment"); return; }
    const waiting = checking().length;
    if (waiting) { notice("Can't spin yet, still checking " + waiting); return; }
    const last = data.draws[data.draws.length - 1];
    if (!last) return;
    const winner = data.people[last.rounds[last.rounds.length - 1].winner];
    if (winner && winner.status === "won") winner.status = "in";
    draw(1);
  }

  function byName(name) {
    const key = String(name).replace(/^@/, "").toLowerCase();
    return people().find((p) => p.login === key || p.name.toLowerCase() === key);
  }

  function empty() { data.people = {}; replies.forget(); dropAnnouncements(); }

  function manage(verb, arg) {
    if (/^\d*$/.test(verb) && !arg) draw(Number(verb) || 1);
    else if (verb === "open") {
      data.open = true;
      // Opening entries lets earlier winners ask to join again. They are not put back by it.
      people().forEach((p) => { if (p.status === "won") p.released = true; });
    }
    else if (verb === "close") data.open = false;
    else if (verb === "clear") empty();
    // Clear, and the past goes too. The numbering carries on, so that an open overlay still shows what comes next.
    // Only the bare word does it, since there is no undoing it.
    else if (verb === "wipe" && !arg) { empty(); data.draws = []; delete data.replay; data.notice = null; chatters.clear(); }
    else if (verb === "remove" && arg) { const p = byName(arg); if (p) delete data.people[p.userId]; }
    else if (verb === "add") arg.split(",").map((n) => n.trim().replace(/^@/, "")).filter(Boolean).forEach((name) => {
      if (byName(name)) { const p = byName(name); if (p.status !== "in") accept(p); return; }
      const id = "added:" + name.toLowerCase();
      accept(data.people[id] = { userId: id, login: name.toLowerCase(), name, color: "", order: ++order, at: now() });
    });
    else if (verb === "reroll") reroll();
    else if (verb === "winner") { const last = data.draws[data.draws.length - 1]; if (last) data.replay = { id: ((data.replay && data.replay.id) || 0) + 1, draw: last.id, at: now() }; }
    else return;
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
      const verb = (parts[1] || "").toLowerCase(), arg = parts.slice(2).join(" ");
      manage(verb, arg);
    } else if (cfg.joinWords.indexOf(first) !== -1) {
      // Only names written with an @ count, so "!enter please" still enters whoever typed it.
      const others = parts.slice(1).filter((w) => /^@[a-z0-9_]{1,25},?$/i.test(w)).map((w) => w.replace(/[@,]/g, "").toLowerCase());
      if (others.length && (m.broadcaster || m.mod)) enterFor(Array.from(new Set(others)));
      else join(m);
    }
  }

  // Everything here is already public in chat. Why someone was turned away is not sent.
  function publicState() {
    const last = data.draws[data.draws.length - 1] || null;
    const replay = data.replay && data.draws.find((d) => d.id === data.replay.draw);
    return {
      now: now(), open: data.open, join: cfg.joinWords[0], checking: checking().length,
      entries: entered().map(slice),
      draw: last && { id: last.id, at: last.at, rounds: last.rounds },
      replay: replay ? { id: data.replay.id, at: data.replay.at, winner: replay.rounds[replay.rounds.length - 1] } : null,
      notice: data.notice
    };
  }

  return {
    message, publicState, connect,
    counts: () => ({ entries: entered().length, checking: checking().length, turnedAway: people().filter((p) => p.status === "out").length }),
    problem: () => (broadcasterId ? lookupProblem : lookupProblem || "Not yet connected to Twitch."),
    setProblem: (text) => { lookupProblem = text; },
    connected: () => !!broadcasterId,
    stop() { stopped = true; timers.clearTimeout(wake); dropAnnouncements(); }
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
  let chatUp = false, chatProblem = "Not yet connected to chat.", connecting = null, hourly = null, stopped = false, tries = 0;
  const chat = createChat({
    channel: cfg.channel, auth, connect: options.connect || twitchSocket, log, timers,
    onMessage: giveaway.message,
    onStatus: (up, why) => { if (up !== chatUp || why !== chatProblem) log(up ? "Listening to #" + cfg.channel : why); chatUp = up; chatProblem = why; }
  });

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
      const problems = [giveaway.problem(), chatUp ? "" : chatProblem, replies.problem()].filter(Boolean);
      return send(200, Object.assign({ ok: !problems.length, channel: cfg.channel, chat: chatUp, replies: replies.ready(), problems }, giveaway.counts()));
    }
    send(404, { error: "Nothing here." });
  });

  return {
    server, giveaway, replies, auth,
    async start() {
      await Promise.all([reach(), replies.check()]);
      if (replies.problem()) log(replies.problem());
      await chat.start();
      everyHour();
    },
    stop() { stopped = true; timers.clearTimeout(connecting); timers.clearTimeout(hourly); chat.stop(); replies.stop(); giveaway.stop(); server.close(); }
  };
}

module.exports = { createService, createAuth, login, readConfig, parseLine, chatMessage, deadline, dayInWords, MESSAGES, SCOPES };

if (require.main === module) {
  const dir = process.env.WHEEL_DATA || __dirname;
  const { cfg, problems } = readConfig(process.env);
  if (process.argv[2] === "login") {
    if (!cfg.clientId) { console.error("Set WHEEL_TWITCH_CLIENT_ID to your Twitch app's Client ID."); process.exit(1); }
    login({ clientId: cfg.clientId, file: path.join(dir, "twitch-token.json"), fetchImpl: fetch, say: (t) => console.log(t), sleep: (ms) => new Promise((r) => setTimeout(r, ms)) })
      .catch((e) => { console.error(e.message); process.exit(1); });
  } else {
    if (problems.length) { problems.forEach((p) => console.error(p)); process.exit(1); }
    const service = createService({ cfg, dir });
    const port = process.env.WHEEL_PORT === undefined ? 8098 : Number(process.env.WHEEL_PORT);
    // Only this machine by default: a tunnel or a reverse proxy running here is what lets the internet in.
    service.server.listen(port, process.env.WHEEL_HOST || "127.0.0.1", () => { console.log("Giveaway Wheel service for #" + cfg.channel + " on port " + service.server.address().port); service.start(); });
    ["SIGINT", "SIGTERM"].forEach((s) => process.on(s, () => { service.stop(); process.exit(0); }));
  }
}
