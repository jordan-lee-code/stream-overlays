/* Copyright (c) 2026 Jordan Lee (https://ko-fi.com/journeyingjordan). Released under the MIT licence: this notice must be kept in copies and substantial portions of the code. See LICENSE. */
/* The Live Bar: Stream Machine's own bar. It counts nothing and keeps nothing. The app tells it how things stand
 * (window.StreamData) and it draws that, in the look the shared theme code gives it (window.StreamLook). */
(function () {
  "use strict";
  var L = window.StreamLook, str = L.str, txt = L.txt, num = L.num, bool = L.bool, clamp = L.clamp;
  var SLOTS = 6;
  var NAMES = { hype: 1, goal: 1, bitgoal: 1, subgoal: 1, topbits: 1, topgifter: 1, latest: 1, tier3: 1, music: 1, queue: 1, clock: 1, message: 1 };
  var ALIASES = { hypetrain: "hype", goals: "goal", bits: "bitgoal", subs: "subgoal", top: "topbits", gifter: "topgifter", last: "latest", spotify: "music", nowplaying: "music", songqueue: "queue", songs: "queue", nextsong: "queue", time: "clock" };
  var KINDS = { golden_kappa: "Golden Kappa ", treasure: "Treasure ", mythic: "Mythic " };
  var cfg = null, data = null, hidden = false, slots = [], urgent = {}, seen = null, shape = "";
  var root = document.getElementById("ub-root"), app = document.getElementById("ub-app");

  function now() { return Date.now(); }
  function two(n) { return (n < 10 ? "0" : "") + n; }
  function commas(n) { return String(Math.floor(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ","); }
  function clockWords(seconds) {
    var s = Math.max(0, Math.round(seconds)), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60;
    return h ? h + ":" + two(m) + ":" + two(s % 60) : m + ":" + two(s % 60);
  }

  function cardName(word) {
    var w = String(word).replace(/^\s+|\s+$/g, "").toLowerCase();
    var m = /^overlay:\s*([a-z0-9][a-z0-9-]{0,60})$/.exec(w);
    if (m) { var self = window.__streamMachine && window.__streamMachine.id; return m[1] === self || /^(unified-bar|live-bar)/.test(m[1]) ? "" : "overlay:" + m[1]; }
    w = w.replace(/[\s_-]/g, "");
    if (ALIASES.hasOwnProperty(w)) w = ALIASES[w];
    return NAMES.hasOwnProperty(w) ? w : "";
  }
  function cardsIn(text) {
    var out = [];
    String(text).split(",").forEach(function (w) { var n = cardName(w); if (n && out.indexOf(n) === -1) out.push(n); });
    return out;
  }

  function readConfig(f) {
    var c = L.readCommon(f, { title: "", command: "!bar" }), usual = ["hype", "goal", "topbits, topgifter, latest, tier3", "music", "", ""];
    c.slots = [];
    for (var i = 0; i < SLOTS; i++) c.slots.push(cardsIn(txt(f["slot" + (i + 1)], usual[i])));
    c.column = f.direction === "down";
    c.rotateSeconds = clamp(num(f.rotateSeconds, 8), 2, 600);
    c.urgentSeconds = clamp(num(f.urgentSeconds, 10), 0, 600);
    c.showIcons = bool(f.showIcons, true);
    c.showDividers = bool(f.showDividers, true);
    c.musicEmpty = txt(f.musicEmpty, "No music playing");
    c.queueShow = clamp(Math.floor(num(f.queueShow, 3)), 1, 10);
    c.queueRequestsOnly = bool(f.queueRequestsOnly, false);
    c.queueEmpty = txt(f.queueEmpty, "No songs queued");
    c.messageTitle = txt(f.messageTitle, "Welcome in");
    c.messageLine = txt(f.messageLine, "Grab a drink and get comfy");
    c.tier3Names = txt(f.tier3Names, "");
    c.hour24 = bool(f.hour24, true);
    c.textSize = Math.max(0.5, num(f.textSize, 1.15));
    c.headScale = clamp(num(f.headScale, 1.5), 0.5, 4);
    c.lineScale = clamp(num(f.lineScale, 0.9), 0.3, 3);
    return c;
  }

  // ---- what each card says -------------------------------------------------------------------------------------------
  function tier3People() {
    var names = data.tier3 ? data.tier3.map(function (p) { return p.name; }) : (data.seenT3 || []).slice();
    cfg.tier3Names.split(",").forEach(function (n) {
      n = n.replace(/^\s+|\s+$/g, "");
      if (n && !names.some(function (o) { return o.toLowerCase() === n.toLowerCase(); })) names.push(n);
    });
    return names;
  }

  function hype() {
    var h = data.hype;
    if (!h || !h.phase) return null;
    var t = now() / 1000, k = h.kickoff || {}, level = h.stream && num(h.stream.level, 0);
    var sub = level ? "This stream: Level " + level : h.best && num(h.best.level, 0) ? "Best: Level " + num(h.best.level, 0) : "";
    var badge = h.stream && num(h.stream.trains, 0) ? String(num(h.stream.trains, 0)) : "";
    if (h.phase === "running" && h.train) {
      var r = h.train, share = num(r.goal, 0) > 0 ? clamp(num(r.progress, 0) / num(r.goal, 1), 0, 1) : 0;
      return { icon: "train", badge: badge, head: (KINDS[r.type] || "") + "Level " + num(r.level, 1) + (num(r.expires, 0) ? " · " + clockWords(r.expires - t) : ""), sub: "Hype Train · " + Math.floor(share * 100) + "% to the next", fill: share };
    }
    if (h.phase === "building") {
      var needed = Math.max(1, num(k.needed, 3)), count = Math.min(needed, num(k.count, 0));
      return { icon: "train", badge: badge, head: "Hype Train " + count + " of " + needed, sub: count >= needed ? "Waiting for Twitch" : (needed - count) + " more" + (num(k.drops, 0) ? " within " + clockWords(k.drops - t) : ""), fill: count / needed };
    }
    if (h.phase === "cooldown" && num(h.until, 0) > t) return { icon: "train", badge: badge, head: "Hype Train " + (h.estimated ? "~" : "") + clockWords(h.until - t), sub: sub || "Cooling down" };
    return { icon: "train", badge: badge, head: "Hype Train Ready", sub: sub };
  }

  function goal(what, icon, sub) {
    var g = data.goals[what];
    return { icon: icon, head: Math.floor(g.count) + "/" + Math.floor(g.target), sub: sub, fill: clamp(g.count / g.target, 0, 1) };
  }

  function card(name, slot) {
    if (name === "clock") { var d = new Date(now()), hr = d.getHours(); return { icon: "clock", head: (cfg.hour24 ? two(hr) : String(hr % 12 || 12)) + ":" + two(d.getMinutes()) + (cfg.hour24 ? "" : hr < 12 ? " AM" : " PM"), sub: "Local time" }; }
    if (name === "message") return cfg.messageTitle || cfg.messageLine ? { icon: "megaphone", head: cfg.messageTitle, sub: cfg.messageLine } : null;
    if (!data) return null;
    var top, here = cfg.column ? "" : " · This stream";
    if (name === "hype") return hype();
    if (name === "goal") return goal("bits", "gem", commas(data.totals.bits) + " Bits this stream · Subs " + data.goals.subs.count + "/" + data.goals.subs.target);
    if (name === "bitgoal") return goal("bits", "gem", "Bits goal");
    if (name === "subgoal") return goal("subs", "star", "Sub goal");
    if (name === "topbits") { top = data.top.bits; return top ? { icon: "circles", head: top.name, sub: "Top Bits supporter · " + commas(top.total) + " Bits" + here } : null; }
    if (name === "topgifter") { top = data.top.gifts; return top ? { icon: "gift", head: top.name, sub: "Top gifter · " + commas(top.total) + (top.total === 1 ? " sub" : " subs") + here } : null; }
    if (name === "latest") return data.latest ? { icon: "heart", head: data.latest.name, sub: data.latest.what } : null;
    if (name === "tier3") { var people = tier3People(); return people.length ? { icon: "crown", head: people[(slot.turns.tier3 || 0) % people.length], sub: "Tier 3 supporter" } : null; }
    if (name === "music") {
      var m = data.music;
      if (!m) return null;
      if (m.playing && m.title) return { icon: "note", head: String(m.title), sub: String(m.artist || ""), fill: num(m.length, 0) > 0 ? clamp((num(m.at, 0) + Math.max(0, now() / 1000 - m.heard)) / m.length, 0, 1) : undefined };
      return cfg.musicEmpty ? { icon: "note", head: cfg.musicEmpty, sub: "" } : null;
    }
    if (name === "queue") {
      if (!data.queue) return null;
      var songs = data.queue.filter(function (s) { return !cfg.queueRequestsOnly || s.by; });
      if (!songs.length) return cfg.queueEmpty ? { icon: "list", head: cfg.queueEmpty, sub: "", idle: true } : null;
      var at = (slot.turns.queue || 0) % Math.min(songs.length, cfg.queueShow), song = songs[at];
      return { icon: "list", head: song.title, sub: (at ? "#" + (at + 1) + " in the queue" : "Up next") + (song.by ? " · for " + song.by : song.artist ? " · " + song.artist : "") };
    }
    return null;
  }

  // ---- the bar -------------------------------------------------------------------------------------------------------
  function made(tag, cls, parent) {
    var node = document.createElement(tag);
    node.className = cls;
    parent.appendChild(node);
    return node;
  }
  function framed(name) { return name.indexOf("overlay:") === 0; }
  function build() {
    var wanted = JSON.stringify(cfg.slots);
    if (wanted === shape) return;
    shape = wanted;
    slots.forEach(function (s) { app.removeChild(s.node); });
    slots = [];
    cfg.slots.forEach(function (list) {
      if (!list.length) return;
      var node = made("div", "ub-slot" + (list.some(framed) ? " framed" : ""), app), face = made("div", "ub-card", node);
      var slot = { cards: list.slice(), node: node, face: face, current: "", since: now(), turns: {}, frames: {}, key: "" };
      slot.icon = made("div", "ub-icon", face);
      slot.badge = made("span", "ub-badge", slot.icon);
      var body = made("div", "ub-body", face);
      slot.head = made("div", "ub-head", body);
      slot.bar = made("div", "ub-bar", body);
      slot.fill = made("div", "ub-fill", slot.bar);
      slot.sub = made("div", "ub-sub", body);
      list.filter(framed).forEach(function (name) {
        var frame = made("iframe", "ub-frame", node), preview = window.__streamMachine && window.__streamMachine.preview;
        frame.setAttribute("scrolling", "no");
        frame.setAttribute("title", name.slice(8));
        frame.src = "/o/" + encodeURIComponent(name.slice(8)) + (preview ? "?preview=1&own=1" : "");
        frame.hidden = true;
        slot.frames[name] = frame;
      });
      slots.push(slot);
    });
  }

  function pressing(name) { return urgent[name] > now() || (name === "hype" && !!data && !!data.hype && (data.hype.phase === "running" || data.hype.phase === "building")); }
  function choose(slot) {
    var open = slot.cards.filter(function (n) { return framed(n) || !!card(n, slot); });
    // An empty queue only says so where its part would otherwise have nothing.
    if (open.length > 1 && open.indexOf("queue") !== -1 && card("queue", slot).idle) open.splice(open.indexOf("queue"), 1);
    if (!open.length) return "";
    var first = open.indexOf("hype") !== -1 && pressing("hype") ? "hype" : open.filter(pressing)[0];
    if (first) { if (slot.current !== first) slot.since = now(); return first; }
    var i = open.indexOf(slot.current);
    if (i === -1) { slot.since = now(); return open[0]; }
    if (now() - slot.since < cfg.rotateSeconds * 1000) return slot.current;
    slot.since = now();
    if (slot.current === "tier3" || slot.current === "queue") slot.turns[slot.current] = (slot.turns[slot.current] || 0) + 1;
    return open[(i + 1) % open.length];
  }

  function draw(slot) {
    var name = choose(slot), changed = name !== slot.current;
    slot.current = name;
    if (slot.node.hidden !== !name) slot.node.hidden = !name;
    if (!name) { slot.key = ""; return false; }
    if (changed) {
      slot.face.hidden = framed(name);
      Object.keys(slot.frames).forEach(function (n) { slot.frames[n].hidden = n !== name; });
      slot.node.classList.remove("in"); void slot.node.offsetWidth; slot.node.classList.add("in");
    }
    if (framed(name)) return true;
    var v = card(name, slot), key = [name, v.icon, v.badge, v.head, v.sub, v.fill].join("|");
    if (key === slot.key) return true;                       // nothing on the page is touched unless it reads differently
    slot.key = key;
    slot.icon.className = "ub-icon " + v.icon;
    slot.icon.hidden = !cfg.showIcons;
    slot.badge.textContent = v.badge || "";
    slot.badge.hidden = !v.badge;
    slot.head.textContent = v.head;
    slot.sub.textContent = v.sub || "";
    slot.sub.hidden = !v.sub;
    slot.bar.hidden = v.fill === undefined;
    slot.fill.style.width = Math.round((v.fill || 0) * 1000) / 10 + "%";
    L.fitLine(slot.head); L.fitLine(slot.sub);
    return true;
  }

  function render() {
    if (!cfg) return;
    build();
    var shown = 0;
    slots.forEach(function (s) { if (draw(s)) shown += 1; });
    root.hidden = hidden || !shown;
  }

  window.StreamData.start({
    load: function (fieldData) {
      cfg = readConfig(fieldData || {});
      L.applyCommonTheme(cfg, root, app, "ub-font-link");
      var s = app.style;
      s.setProperty("--ub-size", Math.round(cfg.textSize * (cfg.column ? 4 : 1) * 1000) / 1000 + "cqw");
      s.setProperty("--ub-head", cfg.headScale);
      s.setProperty("--ub-line", cfg.lineScale);
      app.classList.toggle("column", cfg.column);
      app.classList.toggle("lines", cfg.showDividers);
      app.classList.toggle("slim", cfg.outerFrame && !(cfg.borderWidth > 0));
      shape = "";
      render();
    },
    data: function (said, bar) {
      // What has news since last time comes forward. The first telling is only how things already are.
      var news = said.news || {};
      if (seen && cfg && cfg.urgentSeconds > 0) Object.keys(news).forEach(function (k) { if (news[k] > (seen[k] || 0)) urgent[k] = now() + cfg.urgentSeconds * 1000; });
      seen = news;
      data = said;
      hidden = !!(bar && bar.hidden);
      render();
    },
    does: function (m) {
      if (!cfg) return;
      if (m.verb === "next") slots.forEach(function (s) { s.since = 0; });
      else if (m.verb === "show") urgent[m.card] = now() + Math.max(cfg.urgentSeconds, cfg.rotateSeconds) * 1000;
      render();
    }
  });
  // Only for what moves by itself: the clock, countdowns, the song's progress and the cards taking turns.
  setInterval(render, 500);
}());
