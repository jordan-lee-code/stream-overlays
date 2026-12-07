/* Copyright (c) 2026 Jordan Lee (https://ko-fi.com/journeyingjordan). Released under the MIT licence: this notice must be kept in copies and substantial portions of the code. See LICENSE. */
/* Subathon clock. StreamElements custom widget logic.
 *
 * A countdown that the stream keeps topping up. Subs, gifted subs, bits, tips, follows
 * and raids each add a set amount of time, a power-up can multiply what comes in for a
 * while, sleep mode can slow it overnight, and an optional cap holds the whole subathon
 * to the number of hours that was promised.
 *
 * Subs and bits are not read from StreamElements a second time. The Sub Incentives
 * module that sits underneath this widget has already worked out how many subs an event
 * was worth, and it announces that as "subgoals:counted", so the clock and the goals can
 * never disagree about a gift bomb. Tips, follows and raids come straight from their own
 * StreamElements events.
 *
 * Time that cannot go on the clock (because of the cap, a lock, or the clock having
 * ended) is banked, not thrown away, so nobody's money ever vanishes.
 */
(function () {
  "use strict";

  // ---- shared by every overlay in this set ----
  function str(v, d) { return (v === undefined || v === null || v === "") ? d : String(v); }
  // For wording where an empty field is a real choice (no tag, no currency symbol, no title).
  // StreamElements sends "" for a cleared field, which str() would turn back into the default.
  function txt(v, d) { return (v === undefined || v === null) ? d : String(v); }
  function num(v, d) { var n = parseFloat(v); return isNaN(n) ? d : n; }
  function bool(v, d) {
    if (v === undefined || v === null || v === "") return d;
    return v === true || v === "true" || v === 1 || v === "1" || v === "on";
  }
  function clamp(n, lo, hi) { return Math.max(lo, Math.min(hi, n)); }
  function pad2(n) { return (n < 10 ? "0" : "") + n; }
  function byId(id) { return document.getElementById(id); }
  function rgba(hex, opacity) {
    var m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(hex === undefined || hex === null ? "" : hex).trim());
    if (!m) return "rgba(0, 0, 0, " + clamp(opacity, 0, 1) + ")";
    var h = m[1];
    if (h.length === 3) h = h.replace(/./g, function (c) { return c + c; });
    var n = parseInt(h, 16);
    return "rgba(" + ((n >> 16) & 255) + ", " + ((n >> 8) & 255) + ", " + (n & 255) + ", " + clamp(opacity, 0, 1) + ")";
  }
  function panelBlend(hex, opacity, sways) {
    return hex ? "linear-gradient(" + (sways ? "var(--pg-angle, 128deg)" : "to bottom right") + ", " + rgba(hex, 0.3 * opacity) + ", " + rgba(hex, 0.78 * opacity) + ")" : "";
  }
  // The angle is moved on the page's own element, which every panel inherits it from, so that it never takes the place of a
  // panel's other animations.
  function swayPanels(image) {
    var page = typeof document !== "undefined" ? document.documentElement : null;
    if (page && page.classList) page.classList.toggle("pg-sway", String(image || "").indexOf("--pg-angle") !== -1);
  }
  function rolesOf(data) {
    var r = { broadcaster: false, mod: false, sub: false, vip: false };
    var badges = (data && data.badges) || [];
    for (var i = 0; i < badges.length; i++) {
      var t = String(badges[i].type || "").toLowerCase();
      if (t === "broadcaster") r.broadcaster = true;
      else if (t === "moderator") r.mod = true;
      else if (t === "subscriber" || t === "founder") r.sub = true;
      else if (t === "vip") r.vip = true;
    }
    var tags = (data && data.tags) || {};
    if (tags.mod === "1" || tags.mod === 1) r.mod = true;
    if (tags.subscriber === "1" || tags.subscriber === 1 || tags.subscriber === true) r.sub = true;
    if (tags.vip === "1" || tags.vip === 1) r.vip = true;
    if (typeof tags.badges === "string") {
      if (/broadcaster/.test(tags.badges)) r.broadcaster = true;
      if (/vip/.test(tags.badges)) r.vip = true;
    }
    return r;
  }
  // The colour of a panel with its transparency taken out, for something that has to be solid whatever the preset.
  function solid(css) {
    var m = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i.exec(String(css || "")) || /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(String(css || "").trim());
    if (!m) return "rgb(0, 0, 0)";
    var hex = m[0].charAt(0) === "#";
    return "rgb(" + (hex ? parseInt(m[1], 16) : +m[1]) + ", " + (hex ? parseInt(m[2], 16) : +m[2]) + ", " + (hex ? parseInt(m[3], 16) : +m[3]) + ")";
  }
  // Shrinks a line of words until it fits the width it has, through --line-fit on the line itself. The stylesheet
  // gives such a line one row of a fixed height, so long words get smaller and nothing around them moves.
  function fitLine(node) {
    if (!node || !node.style || !node.style.setProperty) return;
    node.style.setProperty("--line-fit", "1");
    var have = node.clientWidth, want = node.scrollWidth;
    // A DOM with no layout reports nothing, and nothing is changed.
    if (!(have > 0) || !(want > have)) return;
    var size = have / want;
    node.style.setProperty("--line-fit", String(Math.floor(size * 1000) / 1000));
    for (var i = 0; i < 8 && node.scrollWidth > node.clientWidth; i++) {
      size *= 0.95;
      node.style.setProperty("--line-fit", String(Math.floor(size * 1000) / 1000));
    }
  }
  // Shrinks a card until it fits the box it has been given, and never enlarges it. The text already scales with
  // the box's width, so this is for a box that is short for its width, where the card would run off the bottom.
  // CSS zoom keeps the card full width and scales its text, padding and corners together. The height does not
  // shrink in step with the zoom, because the text wraps differently as it gets smaller, so the zoom is searched
  // for and not calculated.
  // `share` is how much of the box the card may use: a number, or a function for a card that shares the box
  // with something that comes and goes.
  function fitToBox(root, app, share) {
    if (!root || !app || !app.style || typeof app.getBoundingClientRect !== "function") return;
    app.style.zoom = "";
    var room = root.clientHeight * (typeof share === "function" ? share() : (share || 1));
    if (!(room > 0) || app.getBoundingClientRect().height <= room + 0.5) return;
    var lo = 0.1, hi = 1;
    for (var i = 0; i < 9; i++) {
      var mid = (lo + hi) / 2;
      app.style.zoom = String(mid);
      if (app.getBoundingClientRect().height <= room + 0.5) lo = mid; else hi = mid;
    }
    app.style.zoom = String(Math.round(lo * 1000) / 1000);
  }
  // Keeps a card fitted as the box is resized, as its content changes, and once its font has loaded. A change of
  // class is left out on purpose: that is how a card pops when something happens, and measuring in the middle of
  // the pop would shrink it for good.
  // `opts.share` is passed on to fitToBox, `opts.also` is another element whose appearing or disappearing should
  // refit the card, and `opts.after` is called whenever the zoom actually changes, for something else that depends on
  // how much room is left.
  function watchFit(root, app, on, opts) {
    if (!root || !app) return;
    opts = opts || {};
    app.__fitShare = opts.share;
    app.__fitAfter = opts.after;
    app.__fitOn = !!on;
    if (!app.__fitWatching) {
      app.__fitWatching = true;
      var queued = false;
      app.__fitSoon = function () {
        if (queued) return;
        queued = true;
        // A timer and not an animation frame: measuring layout needs no frame, and a page that is hidden or has
        // nothing animating may not produce one.
        setTimeout(function () {
          queued = false;
          var was = app.__fitZoom || "";
          if (app.__fitOn) fitToBox(root, app, app.__fitShare); else if (app.style) app.style.zoom = "";
          app.__fitZoom = (app.style && app.style.zoom) || "";
          if (app.__fitZoom !== was && app.__fitAfter) app.__fitAfter();
        }, 30);
      };
      if (typeof ResizeObserver === "function") new ResizeObserver(app.__fitSoon).observe(root);
      if (typeof MutationObserver === "function") {
        new MutationObserver(app.__fitSoon).observe(app, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["hidden"] });
        if (opts.also) new MutationObserver(app.__fitSoon).observe(opts.also, { childList: true, subtree: true, attributes: true, attributeFilter: ["hidden"] });
      }
      if (typeof document !== "undefined" && document.fonts && document.fonts.ready) document.fonts.ready.then(app.__fitSoon);
    }
    app.__fitSoon();
  }
  // ---- end of the shared primitives ----

  var STORE_KEY = "subathon_v1";
  var TICK_MS = 200;

  var PRESETS = {
    glass: { panel: "rgba(0, 0, 0, 0.55)", text: "#FFFFFF", accent: "#FFFFFF", track: "rgba(255, 255, 255, 0.2)", alarm: "#D64545", font: "BioRhyme" },
    textonly: { panel: "rgba(0, 0, 0, 0)", text: "#FFFFFF", accent: "#FFFFFF", track: "rgba(255, 255, 255, 0.28)", alarm: "#FF6B6B", font: "BioRhyme" },
    frost: { panel: "rgba(255, 255, 255, 0.72)", text: "#1B2130", accent: "#1B2130", track: "rgba(0, 0, 0, 0.14)", alarm: "#C0392B", font: "BioRhyme" },
    midnight: { panel: "rgba(10, 18, 46, 0.72)", text: "#E8EEFF", accent: "#89AFFF", track: "rgba(127, 168, 255, 0.22)", alarm: "#FF6B6B", font: "BioRhyme" },
    sunset: { panel: "rgba(48, 18, 42, 0.72)", text: "#FFF1E6", accent: "#FF9A5A", track: "rgba(255, 154, 90, 0.24)", alarm: "#FF4D4D", font: "BioRhyme" },
    forest: { panel: "rgba(12, 36, 28, 0.72)", text: "#EAF7EE", accent: "#6FD6A0", track: "rgba(111, 214, 160, 0.22)", alarm: "#FF7A59", font: "BioRhyme" },
    ocean: { panel: "rgba(6, 36, 50, 0.72)", text: "#E6F8FF", accent: "#4CD3E0", track: "rgba(76, 211, 224, 0.22)", alarm: "#FF6B6B", font: "BioRhyme" },
    rose: { panel: "rgba(58, 14, 34, 0.72)", text: "#FFE9F1", accent: "#FF98BE", track: "rgba(255, 143, 184, 0.24)", alarm: "#FF4D6D", font: "BioRhyme" },
    neon: { panel: "rgba(4, 4, 16, 0.82)", text: "#FFFFFF", accent: "#00F0FF", track: "rgba(0, 240, 255, 0.2)", alarm: "#FF3366", font: "BioRhyme" },
    cosycabin: { panel: "#F5ECD6", text: "#57442E", accent: "#7C6142", track: "rgba(0, 0, 0, 0.11)", alarm: "#C05746", font: "Chicle" },
    pastel: { panel: "#FFF6E9", text: "#6B4F3A", accent: "#BF684C", track: "rgba(0, 0, 0, 0.11)", alarm: "#F4587A", font: "Baloo 2" },
    celestial: { panel: "#2E1A47", text: "#F3ECFF", accent: "#E8C06B", track: "rgba(255, 255, 255, 0.18)", alarm: "#B5495B", font: "Cinzel" },
    pastelgoth: { panel: "#3A3340", text: "#F2E9F0", accent: "#C8B6E2", track: "rgba(255, 255, 255, 0.18)", alarm: "#C96A8E", font: "Quicksand" },
    pastelpink: { panel: "#FFE3EC", text: "#6A2E4B", accent: "#BF5179", track: "rgba(106, 46, 75, 0.14)", alarm: "#D6456F", font: "Fredoka" },
    pastelsage: { panel: "#DEEBD8", text: "#2B4636", accent: "#4A7A5A", track: "rgba(43, 70, 54, 0.14)", alarm: "#C5533F", font: "Fredoka" },
    faegreen: { panel: "#2C4A36", text: "#EEF5DA", accent: "#C9E265", track: "rgba(238, 245, 218, 0.2)", alarm: "#E0805A", font: "Almendra" },
    pride: { panel: "rgba(194, 168, 154, 0.9)", text: "#1A1426", accent: "#1A1426", track: "rgba(26, 20, 38, 0.34)", alarm: "#B3123A", font: "Fredoka", flag: ["#E50000", "#FF8D00", "#FFEE00", "#028121", "#004CFF", "#770088"], bgimg: "linear-gradient(rgba(255, 255, 255, 0.45), rgba(255, 255, 255, 0.45)), linear-gradient(135deg, #E50000, #FF8D00, #FFEE00, #028121, #004CFF, #770088)" },
    trans: { panel: "rgba(185, 201, 225, 0.9)", text: "#1A1426", accent: "#1A1426", track: "rgba(26, 20, 38, 0.34)", alarm: "#B3123A", font: "Fredoka", flag: ["#5BCEFA", "#F5A9B8", "#FFFFFF", "#F5A9B8", "#5BCEFA"], bgimg: "linear-gradient(135deg, #5BCEFA, #F5A9B8, #FFFFFF, #F5A9B8, #5BCEFA)" },
    bi: { panel: "rgba(117, 39, 142, 0.9)", text: "#FFFFFF", accent: "#FFFFFF", track: "rgba(255, 255, 255, 0.24)", alarm: "#FF6B6B", font: "Fredoka", flag: ["#D60270", "#D60270", "#9B4F96", "#0038A8", "#0038A8"], bgimg: "linear-gradient(135deg, #D60270, #D60270, #9B4F96, #0038A8, #0038A8)" },
    pan: { panel: "rgba(181, 142, 132, 0.9)", text: "#1A1426", accent: "#1A1426", track: "rgba(26, 20, 38, 0.34)", alarm: "#B3123A", font: "Fredoka", flag: ["#FF218C", "#FFD800", "#21B1FF"], bgimg: "linear-gradient(135deg, #FF218C, #FFD800, #21B1FF)" },
    enby: { panel: "rgba(212, 202, 192, 0.9)", text: "#1A1426", accent: "#2D2D2D", track: "rgba(26, 20, 38, 0.34)", alarm: "#B3123A", font: "Fredoka", flag: ["#FFF433", "#FFFFFF", "#9B59D0", "#2D2D2D"], bgimg: "linear-gradient(rgba(255, 255, 255, 0.45), rgba(255, 255, 255, 0.45)), linear-gradient(135deg, #FFF433, #FFFFFF, #9B59D0, #2D2D2D)" },
    lesbian: { panel: "rgba(232, 167, 169, 0.9)", text: "#1A1426", accent: "#1A1426", track: "rgba(26, 20, 38, 0.34)", alarm: "#B3123A", font: "Fredoka", flag: ["#D52D00", "#EF7627", "#FF9A56", "#FFFFFF", "#D162A4", "#B55690", "#A30262"], bgimg: "linear-gradient(rgba(255, 255, 255, 0.40), rgba(255, 255, 255, 0.40)), linear-gradient(135deg, #D52D00, #EF7627, #FF9A56, #FFFFFF, #D162A4, #B55690, #A30262)" },
    ace: { panel: "rgba(202, 187, 202, 0.9)", text: "#1A1426", accent: "#000000", track: "rgba(26, 20, 38, 0.34)", alarm: "#B3123A", font: "Fredoka", flag: ["#000000", "#A3A3A3", "#FFFFFF", "#800080"], bgimg: "linear-gradient(rgba(255, 255, 255, 0.55), rgba(255, 255, 255, 0.55)), linear-gradient(135deg, #000000, #A3A3A3, #FFFFFF, #800080)" }
  };

  var el = {};
  var cfg = {};
  var theme = null;
  var state = blankState();
  var loaded = false;
  var feedTimer = null;
  var audioMuted = false;

  // ---------------------------------------------------------------------------
  // Small helpers
  // ---------------------------------------------------------------------------
  function now() { return Date.now(); }
  function pad(n) { return (n < 10 ? "0" : "") + n; }

  // "2h 30s", "10m", "1:30:00", "5:00" (minutes and seconds) or a bare number of
  // minutes. Returns milliseconds, or NaN when it is not a time at all.
  function parseDuration(text) {
    var t = String(text === undefined || text === null ? "" : text).replace(/^\s+|\s+$/g, "").toLowerCase();
    if (!t) return NaN;
    if (/^\d+(:\d+){1,2}$/.test(t)) {
      var p = t.split(":").map(Number);
      return p.length === 3 ? ((p[0] * 60 + p[1]) * 60 + p[2]) * 1000 : (p[0] * 60 + p[1]) * 1000;
    }
    if (/^\d+(\.\d+)?$/.test(t)) return Math.round(parseFloat(t) * 60000);
    var re = /(\d+(?:\.\d+)?)\s*(d|h|m|s)/g;
    var units = { d: 86400000, h: 3600000, m: 60000, s: 1000 };
    var total = 0, used = "", m;
    while ((m = re.exec(t))) { total += parseFloat(m[1]) * units[m[2]]; used += m[0]; }
    if (!used || used.replace(/\s/g, "") !== t.replace(/\s/g, "")) return NaN;
    return Math.round(total);
  }
  function durationField(v, d) {
    var ms = parseDuration(v);
    return isNaN(ms) ? d : ms;
  }
  // 100:00:00 style, hours not capped at a day, counting up to the next whole second so
  // the clock reads 00:00:00 only once it is truly empty.
  function formatClock(ms) {
    var s = Math.max(0, Math.ceil(ms / 1000));
    var h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
    return pad(h) + ":" + pad(m) + ":" + pad(s % 60);
  }
  // The same layout for time that has gone by, rounding down so it never runs ahead.
  function formatElapsed(ms) {
    var s = Math.max(0, Math.floor(ms / 1000));
    var h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
    return pad(h) + ":" + pad(m) + ":" + pad(s % 60);
  }
  // 5:00 or 1:30:00, for the short chips and the feed line.
  function formatShort(ms) {
    var s = Math.max(0, Math.round(ms / 1000));
    var h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
    return h > 0 ? h + ":" + pad(m) + ":" + pad(s % 60) : m + ":" + pad(s % 60);
  }
  function plural(n, one, many) { return n + " " + (n === 1 ? one : many); }
  function trimMult(m) { return String(Math.round(m * 100) / 100); }

  function blankState() {
    return {
      remaining: 0, at: 0, running: false, ended: false, locked: false,
      added: 0, capBase: 0, banked: 0, sleeping: false, power: null, last: null, elapsed: 0, day: 1, dayStamp: "", dayShift: 0
    };
  }

  // ---------------------------------------------------------------------------
  // The clock
  // ---------------------------------------------------------------------------
  function remainingNow() {
    if (!state.running) return state.remaining;
    return Math.max(0, state.remaining - (now() - state.at));
  }
  // How long the clock has actually been running, which is what a subathon's "hour 61"
  // means. Paused time does not count, and neither does anything after it reached zero.
  function elapsedNow() {
    if (!state.running) return state.elapsed;
    return state.elapsed + Math.max(0, Math.min(now() - state.at, state.remaining));
  }
  // Fold the time that has passed into the stored value, so a change starts from "now".
  function settle() {
    state.elapsed = elapsedNow();
    state.remaining = remainingNow();
    state.at = now();
  }
  function room() {
    if (!cfg.capEnabled || isNaN(cfg.capMs)) return Infinity;
    return Math.max(0, cfg.capMs - state.capBase - state.added);
  }
  function powerActive() {
    var p = state.power;
    if (!p) return false;
    if (p.until && now() >= p.until) { state.power = null; return false; }
    return true;
  }
  function multiplier() {
    var m = 1;
    if (powerActive()) m *= state.power.mult;
    if (state.sleeping) m *= cfg.sleepMult;
    return m;
  }

  // The day number. By default each calendar day the clock runs is a new day, so a
  // subathon streamed a few hours at a time over a week reads Day 1 to Day 7, and a day with
  // no streaming does not count. The new day starts at the rollover hour not at
  // midnight, so a stream that runs past midnight is still the same day.
  function dayStamp(t) {
    var d = new Date(t - cfg.dayRollover * 3600000);
    return d.getFullYear() + "-" + (d.getMonth() + 1) + "-" + d.getDate();
  }
  // Whole calendar days from one stamp to another. Built from UTC dates, so a clock change
  // in between cannot make a day 23 or 25 hours long.
  function daysBetween(from, to) {
    var a = from.split("-").map(Number), b = to.split("-").map(Number);
    return Math.round((Date.UTC(b[0], b[1] - 1, b[2]) - Date.UTC(a[0], a[1] - 1, a[2])) / 86400000);
  }
  function updateDay() {
    if (!state.running || (cfg.dayMode !== "calendar" && cfg.dayMode !== "date")) return;
    var stamp = dayStamp(now());
    if (!state.dayStamp) { state.dayStamp = stamp; save(); }
    else if (cfg.dayMode === "calendar" && stamp !== state.dayStamp) { state.day++; state.dayStamp = stamp; save(); }
  }
  function dayNumber() {
    if (cfg.dayMode === "elapsed") return Math.max(1, Math.floor(elapsedNow() / 86400000) + 1 + state.dayShift);
    // "date" counts calendar days from the day it was anchored, running or not.
    if (cfg.dayMode === "date" && state.dayStamp) return Math.max(1, state.day + daysBetween(state.dayStamp, dayStamp(now())));
    return state.day;
  }
  function setDay(n) {
    n = Math.max(1, Math.floor(n));
    // Counting by running time has no date to hold on to, so a day set by hand is kept as a shift.
    if (cfg.dayMode === "elapsed") state.dayShift = n - (Math.floor(elapsedNow() / 86400000) + 1);
    else { state.day = n; state.dayStamp = dayStamp(now()); }
    save(); render();
  }
  // "+1" and "-1" move from the number on screen, whichever way the day is being counted.
  function parseDay(text) {
    var m = /^([+-])(\d+)$/.exec(text);
    if (m) return dayNumber() + (m[1] === "-" ? -1 : 1) * parseInt(m[2], 10);
    return /^\d+$/.test(text) ? parseInt(text, 10) : NaN;
  }

  function credit(ms) {
    state.remaining += ms;
    state.added += ms;
    if (state.ended) { state.ended = false; state.running = true; state.at = now(); }
  }

  // Time that comes from an event. Subject to the multiplier, the lock and the cap.
  function earn(baseMs, text) {
    if (!(baseMs > 0)) return;
    var power = powerActive();
    var mult = multiplier();
    var ms = Math.round(baseMs * mult);
    if (ms <= 0) return;
    settle();
    var blocked = state.locked || (state.ended && cfg.lockAtZero);
    var take = 0;
    if (!blocked) take = Math.min(ms, room());
    if (take > 0) credit(take);
    if (ms - take > 0) state.banked += ms - take;
    if (power && state.power && state.power.left > 0) {
      state.power.left--;
      if (state.power.left <= 0) state.power = null;
    }
    state.last = { ms: ms, taken: take, text: text, mult: mult, at: now() };
    save(); render(); showFeed(); playSound("add");
  }

  // Time added or taken away by hand. The streamer is the authority, so it ignores the
  // lock and the cap, but it still counts against the cap's allowance.
  function adjust(ms, text) {
    if (!ms) return;
    settle();
    if (ms > 0) credit(ms);
    else {
      var cut = Math.min(-ms, state.remaining);
      state.remaining -= cut;
      state.added -= cut;
    }
    state.last = { ms: ms, taken: ms, text: text, mult: 1, at: now() };
    checkEnd();
    save(); render(); showFeed(); playSound("add");
  }

  function checkEnd() {
    if (state.running && remainingNow() <= 0) {
      state.elapsed += state.remaining;
      state.remaining = 0; state.running = false; state.ended = true; state.at = now();
      playSound("zero");
      save();
    } else if (!state.running && !state.ended && state.remaining <= 0 && loaded) {
      state.ended = true; save();
    }
  }

  function applyStart() {
    var start = durationField(cfg.start, 24 * 3600000);
    state.remaining = start; state.at = now(); state.running = false; state.ended = start <= 0;
    state.added = 0; state.capBase = start; state.banked = 0; state.power = null;
    state.sleeping = false; state.last = null; state.elapsed = 0; state.day = 1; state.dayStamp = ""; state.dayShift = 0;
    save(); render(); showFeed();
  }
  function resetCap() {
    settle();
    state.added = 0; state.capBase = state.remaining;
    save(); render();
  }
  function resume() {
    if (state.ended || state.running) return;
    settle();
    if (state.remaining <= 0) return;
    state.running = true; state.at = now();
    save(); render(); playSound("add");
  }
  function pause() {
    if (!state.running) return;
    settle(); state.running = false;
    save(); render();
  }
  function release() {
    settle();
    var give = Math.min(state.banked, room());
    if (!(give > 0)) return;
    state.banked -= give; credit(give);
    state.last = { ms: give, taken: give, text: "released from the bank", mult: 1, at: now() };
    save(); render(); showFeed(); playSound("add");
  }
  function startPower(mult, durMs, events) {
    if (!(mult > 0)) return;
    var until = durMs > 0 ? now() + durMs : 0;
    var left = events > 0 ? Math.floor(events) : 0;
    if (!until && !left) { until = now() + durationField(cfg.powerDuration, 1800000); }
    state.power = { mult: mult, until: until, left: left };
    save(); render(); playSound("power");
  }
  function stopPower() { state.power = null; save(); render(); }

  // ---------------------------------------------------------------------------
  // Events
  // ---------------------------------------------------------------------------
  function who(name, fallback) { return String(name || fallback); }

  function onCounted(detail) {
    if (!detail) return;
    if (detail.kind === "sub") {
      var n = Math.max(1, Math.floor(num(detail.count, 1)));
      var tier = detail.tier === 3 ? 3 : (detail.tier === 2 ? 2 : 1);
      var per = detail.gifted ? cfg.gift[tier - 1] : cfg.sub[tier - 1];
      var name = who(detail.who, "Someone");
      var text = detail.gifted ? name + " gifted " + plural(n, "sub", "subs") : name + " subscribed";
      earn(per * n, text);
    } else if (detail.kind === "bits") {
      var bits = num(detail.amount, 0);
      earn(cfg.bits * bits / 100, who(detail.who, "Someone") + " cheered " + bits + " bits");
    }
  }
  function onTip(event) {
    var amount = num(event && event.amount, 0);
    if (amount > 0) earn(cfg.tip * amount, who(event.name || event.username, "Someone") + " tipped");
  }
  function onFollow(event) {
    earn(cfg.follow, who(event && (event.name || event.username), "Someone") + " followed");
  }
  function onRaid(event) {
    earn(cfg.raid, who(event && (event.name || event.username), "Someone") + " raided");
  }

  function canManage(roles) {
    if (roles.broadcaster) return true;
    return cfg.whoCanManage === "mods" && roles.mod;
  }

  function handleChat(data) {
    data = data || {};
    var text = String(data.text || "").replace(/^\s+|\s+$/g, "");
    var base = cfg.command.toLowerCase();
    var low = text.toLowerCase();
    if (low !== base && low.indexOf(base + " ") !== 0) return;
    var roles = rolesOf(data);
    if (!canManage(roles)) return;
    var args = text.slice(base.length).replace(/^\s+|\s+$/g, "").split(/\s+/);
    var verb = (args.shift() || "").toLowerCase();
    var what = String(args[0] || "").toLowerCase();
    if (/^(incentive|incentives|subs|bits|tips)$/.test(what)) return;     // those are for the goals, which share the word
    var rest = args.join(" ");
    var ms;
    switch (verb) {
      case "show": showFeed(true); break;
      case "add": ms = parseDuration(rest); if (!isNaN(ms) && ms > 0) adjust(ms, "added by hand"); break;
      case "subtract": ms = parseDuration(rest); if (!isNaN(ms) && ms > 0) adjust(-ms, "taken off by hand"); break;
      case "set":
        if (what === "day") { var dn = parseDay(args[1] || ""); if (!isNaN(dn)) setDay(dn); break; }
        if (what === "powerup") {
          if (String(args[1] || "").toLowerCase() === "off") { stopPower(); break; }
          var mult = num(args[1], NaN);
          if (isNaN(mult)) mult = cfg.powerMult;
          var dur = args[2] !== undefined ? parseDuration(args[2]) : NaN;
          var ev = args[3] !== undefined ? parseInt(args[3], 10) : 0;
          startPower(mult, isNaN(dur) ? 0 : dur, isNaN(ev) ? 0 : ev);
          break;
        }
        ms = parseDuration(rest);
        if (!isNaN(ms)) { settle(); state.remaining = ms; state.ended = ms <= 0; if (ms <= 0) state.running = false; save(); render(); }
        break;
      case "pause": pause(); break;
      case "resume": resume(); break;
      case "lock": state.locked = true; save(); render(); break;
      case "unlock": state.locked = false; save(); render(); break;
      case "release": release(); break;
      case "reset":
        if (what === "cap") resetCap();
        else if (!what && roles.broadcaster) applyStart();
        break;
      case "sleep": state.sleeping = true; save(); render(); break;
      case "wake": state.sleeping = false; save(); render(); break;
    }
  }

  function handleButton(field) {
    var ms;
    switch (field) {
      case "tmApply": applyStart(); break;
      case "tmResume": resume(); break;
      case "tmPause": pause(); break;
      case "tmAdd": ms = durationField(cfg.manual, NaN); if (!isNaN(ms) && ms > 0) adjust(ms, "added by hand"); break;
      case "tmSubtract": ms = durationField(cfg.manual, NaN); if (!isNaN(ms) && ms > 0) adjust(-ms, "taken off by hand"); break;
      case "tmLock": state.locked = true; save(); render(); break;
      case "tmUnlock": state.locked = false; save(); render(); break;
      case "tmCapReset": resetCap(); break;
      case "tmRelease": release(); break;
      case "tmPowerGo":
        startPower(cfg.powerMult, durationField(cfg.powerDuration, 1800000), cfg.powerEvents);
        break;
      case "tmPowerStop": stopPower(); break;
      case "tmSleep": state.sleeping = true; save(); render(); break;
      case "tmWake": state.sleeping = false; save(); render(); break;
      case "tmDayNext": setDay(dayNumber() + 1); break;
      case "tmDayPrev": setDay(dayNumber() - 1); break;
      case "tmTestZero": playSound("zero"); break;
      case "tmTestAdd": playSound("add"); break;
      case "tmTestPower": playSound("power"); break;
    }
  }

  // ---------------------------------------------------------------------------
  // Sounds
  // ---------------------------------------------------------------------------
  function playSound(kind) {
    if (audioMuted || typeof Audio === "undefined") return;
    var url = cfg.sounds && cfg.sounds[kind];
    if (!url) return;
    try {
      var a = new Audio(url);
      a.volume = Math.max(0, Math.min(1, cfg.volumes[kind] / 100));
      var p = a.play();
      if (p && typeof p.catch === "function") p.catch(function () {});
    } catch (e) { /* a sound that will not play is never worth breaking the clock */ }
  }

  // ---------------------------------------------------------------------------
  // Storage
  // ---------------------------------------------------------------------------
  function hasStore() {
    return typeof SE_API !== "undefined" && SE_API && SE_API.store && typeof SE_API.store.set === "function";
  }
  function save() {
    if (!hasStore()) return;
    try { SE_API.store.set(STORE_KEY, state); } catch (e) { /* the clock still runs unsaved */ }
  }
  function restore(saved) {
    var s = blankState();
    if (saved && typeof saved === "object") {
      s.remaining = Math.max(0, num(saved.remaining, 0));
      s.at = num(saved.at, now());
      s.running = bool(saved.running, false);
      s.ended = bool(saved.ended, false);
      s.locked = bool(saved.locked, false);
      s.added = num(saved.added, 0);
      s.capBase = num(saved.capBase, s.remaining);
      s.banked = Math.max(0, num(saved.banked, 0));
      s.sleeping = bool(saved.sleeping, false);
      s.elapsed = Math.max(0, num(saved.elapsed, 0));
      s.day = Math.max(1, Math.floor(num(saved.day, 1)));
      s.dayStamp = str(saved.dayStamp, "");
      s.dayShift = Math.floor(num(saved.dayShift, 0));
      if (saved.power && num(saved.power.mult, 0) > 0) {
        s.power = { mult: num(saved.power.mult, 1), until: num(saved.power.until, 0), left: num(saved.power.left, 0) };
      }
      if (saved.last && typeof saved.last === "object") s.last = saved.last;
    } else {
      var start = durationField(cfg.start, 24 * 3600000);
      s.remaining = start; s.at = now(); s.capBase = start;
    }
    return s;
  }

  // A pride preset's frame is its flag's stripes, top to bottom, in a ring over the panel's edge.
  function stripeGradient(stripes) {
    var n = stripes.length, parts = [];
    for (var i = 0; i < n; i++) parts.push(stripes[i] + " " + (i * 100 / n) + "% " + ((i + 1) * 100 / n) + "%");
    return "linear-gradient(180deg, " + parts.join(", ") + ")";
  }
  // A preset's panel made as solid as the Panel opacity setting says, when the checkbox asks for it: a colour takes the opacity outright,
  // and a picture (a flag) has each of its colours made that much more see-through.
  function colorAt(css, a) {
    var m = /^#([0-9a-f]{6})$/i.exec(css), n;
    if (m) { n = parseInt(m[1], 16); return "rgba(" + ((n >> 16) & 255) + ", " + ((n >> 8) & 255) + ", " + (n & 255) + ", " + a + ")"; }
    m = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i.exec(css);
    return m ? "rgba(" + m[1] + ", " + m[2] + ", " + m[3] + ", " + a + ")" : css;
  }
  function fadeImage(css, a) {
    return String(css).replace(/#([0-9a-f]{6})\b|rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+))?\s*\)/gi, function (all, hex, r, g, b, al) {
      if (hex) return colorAt("#" + hex, a);
      return "rgba(" + r + ", " + g + ", " + b + ", " + Math.round((al === undefined ? 1 : parseFloat(al)) * a * 1000) / 1000 + ")";
    });
  }
  function themeColours() {
    var p = cfg.themePreset !== "custom" ? PRESETS[cfg.themePreset] : null;
    if (p && cfg.usePanelOpacity) {
      var a = clamp(cfg.panelOpacity, 0, 1), out = {}, k;
      for (k in p) { if (p.hasOwnProperty(k)) out[k] = p[k]; }
      out.panel = colorAt(p.panel, a);
      if (p.bgimg) out.bgimg = fadeImage(p.bgimg, a);
      return out;
    }
    if (p) return p;
    return {
      panel: rgba(cfg.colorPanel, cfg.panelOpacity), text: cfg.cText, accent: cfg.cAccent,
      track: cfg.cTrack, alarm: cfg.cWarn, font: cfg.fontFamily, bgimg: panelBlend(cfg.panelGradient, cfg.panelOpacity, cfg.panelSway)
    };
  }
  function loadFont(name) {
    if (!name || typeof document === "undefined" || !document.head) return;
    var link = byId("subathon-font-link");
    if (!link) {
      link = document.createElement("link");
      link.id = "subathon-font-link"; link.rel = "stylesheet";
      document.head.appendChild(link);
    }
    link.href = "https://fonts.googleapis.com/css2?family=" + encodeURIComponent(name).replace(/%20/g, "+") + ":wght@400;700;800&display=swap";
  }
  function applyTheme() {
    theme = themeColours();
    var s = el.app.style;
    s.setProperty("--sa-bg", theme.panel);
    s.setProperty("--sa-bgimg", theme.bgimg || "none");
    swayPanels(theme.bgimg);
    s.setProperty("--sa-text", theme.text);
    s.setProperty("--sa-accent", theme.accent);
    s.setProperty("--sa-track", theme.track);
    s.setProperty("--sa-alarm", theme.alarm);
    s.setProperty("--sa-font", '"' + theme.font + '", Georgia, serif');
    // As on every overlay: its size in a box 420 wide, growing with the box like the text.
    s.setProperty("--sa-radius", "calc(" + cfg.radius + " * 100cqw / 420)");
    s.setProperty("--sa-pad", cfg.pad + "em");
    s.setProperty("--sa-clock-size", cfg.clockSize + "cqw");
    s.setProperty("--sa-title-scale", cfg.titleScale);
    s.setProperty("--sa-status-scale", cfg.statusScale);
    s.setProperty("--sa-weight", cfg.weight);
    // The outer frame is a border in the accent colour; with it off, the outline is what the settings describe, if anything.
    s.setProperty("--sa-frame", cfg.outerFrame ? (cfg.borderWidth > 0 ? cfg.borderWidth + "px" : "max(2px, 0.6cqw)") : "0px");
    var flagged = cfg.outerFrame && theme.flag;
    s.setProperty("--sa-frame-img", flagged ? stripeGradient(theme.flag) : "none");
    s.setProperty("--sa-frame-c", flagged ? "transparent" : theme.accent);
    s.setProperty("--sa-border", (cfg.outerFrame ? "0" : cfg.borderWidth) + "px solid " + cfg.borderColor);
    s.setProperty("--sa-shadow", cfg.shadow ? "0 0.3em 1.2em rgba(0, 0, 0, 0.45)" : "none");
    var root = el.root.style;
    root.setProperty("--sa-gap", cfg.gap + "px");
    el.root.classList.toggle("goals-first", cfg.order === "goals");
    // In StreamElements the widget is the whole page of a frame the size of its box, but that page is only as tall as its content, so
    // "100% of the box" came out as "as tall as the card" and the shrink to fit never found the card too tall. Inside a frame the
    // height of its viewport is the box, so it is used, and nothing in the frame scrolls. Outside one (the dev page) the box is kept.
    var framed = false;
    try { framed = window.self !== window.top; } catch (e) { framed = true; }
    if (framed) {
      el.root.style.height = "100vh";
      if (document.body && document.body.style) { document.body.style.margin = "0"; document.body.style.overflow = "hidden"; }
      if (document.documentElement && document.documentElement.style) document.documentElement.style.overflow = "hidden";
    }
    el.root.classList.toggle("no-motion", !cfg.animate);
    applyDecor(cfg.decor, el.app, theme.flag || [theme.accent], cfg.animate, theme.text);
    // The clock card shrinks to fit the box, but leaves some of it for the goals while they are showing.
    watchFit(el.root, el.app, cfg.fit, {
      share: function () { var panel = byId("incentive-panel"); return panel && !panel.hidden ? 0.6 : 1; },
      also: byId("subathon-goals"),
      // The goals module fits itself to the room it has, and only looks again when the window is resized.
      after: function () { window.dispatchEvent(new CustomEvent("resize")); }
    });
    el.goals.hidden = !cfg.showGoals;
    loadFont(theme.font);
  }

  function showFeed(force) {
    if (!el.feed) return;
    var l = state.last;
    if (!l || (!force && now() - l.at > cfg.feedSeconds * 1000)) { el.feed.hidden = true; return; }
    var sign = l.ms >= 0 ? "+" : "-";
    var line = sign + formatShort(Math.abs(l.ms)) + " " + l.text;
    if (l.mult && l.mult !== 1) line += " (x" + trimMult(l.mult) + ")";
    if (l.taken !== undefined && l.ms > 0 && l.taken < l.ms) line += ", " + formatShort(l.ms - l.taken) + " banked";
    el.feed.textContent = line;
    el.feed.hidden = false;
    if (el.feed.classList) { el.feed.classList.remove("pop"); void el.feed.offsetWidth; el.feed.classList.add("pop"); }
    if (feedTimer) clearTimeout(feedTimer);
    feedTimer = setTimeout(function () { feedTimer = null; showFeed(); }, Math.max(500, cfg.feedSeconds * 1000));
  }

  function statusLine() {
    var bits = [];
    if (cfg.showDay) bits.push((cfg.dayLabel ? cfg.dayLabel + " " : "") + dayNumber());
    if (state.ended) { if (cfg.endedText) bits.push(cfg.endedText); }
    else if (!state.running) bits.push("paused");
    if (state.locked) bits.push("locked");
    if (powerActive()) {
      var p = state.power, extra = "";
      if (p.until) extra = " " + formatShort(Math.max(0, p.until - now()));
      else if (p.left) extra = " " + plural(p.left, "event", "events");
      bits.push("x" + trimMult(p.mult) + " power-up" + extra);
    }
    if (state.sleeping) bits.push("sleep x" + trimMult(cfg.sleepMult));
    if (state.banked > 0) bits.push("banked " + formatShort(state.banked));
    if (cfg.showCap && cfg.capEnabled && !isNaN(cfg.capMs)) bits.push("room " + formatShort(room() === Infinity ? 0 : room()));
    return bits.join(" · ");
  }

  var lastClockText = "";
  function render() {
    if (!el.app) return;
    var rem = remainingNow();
    if (state.running && rem <= 0) checkEnd();
    updateDay();
    var elapsedText = formatElapsed(elapsedNow());
    var remainingText = formatClock(rem);
    var showsElapsed = cfg.clockShows === "elapsed";
    var text = showsElapsed ? elapsedText : remainingText;
    if (text !== lastClockText) {
      el.clock.textContent = text;
      lastClockText = text;
    }
    el.elapsed.textContent = showsElapsed ? (cfg.remainingLabel ? cfg.remainingLabel + " " : "") + remainingText : (cfg.elapsedLabel ? cfg.elapsedLabel + " " : "") + elapsedText;
    el.elapsed.hidden = !cfg.showOther;
    // The hourglass and candle show how much of the whole stream has gone, so time added puts some sand back.
    var gone = elapsedNow(), whole = gone + Math.max(0, rem);
    showView(el.app, el.clock, cfg.tmView, [{ text: text, value: whole > 0 ? gone : 0, max: whole > 0 ? whole : 1 }]);
    el.app.classList.toggle("long", text.length > 8);
    el.app.classList.toggle("warn", !state.ended && cfg.warnMs > 0 && rem <= cfg.warnMs);
    el.app.classList.toggle("ended", state.ended);
    el.app.classList.toggle("paused", !state.running && !state.ended);
    var status = statusLine();
    el.status.textContent = status;
    el.status.hidden = !status || !cfg.showStatus;
    if (el.status.classList) el.status.classList.toggle("reserved", !!cfg.showStatus);
    if (el.feed && el.feed.classList) el.feed.classList.add("reserved");
    el.title.textContent = cfg.title;
    el.title.hidden = !cfg.title || !cfg.showTitle;
  }

  // ---------------------------------------------------------------------------
  // Settings
  // ---------------------------------------------------------------------------
  function readConfig(f) {
    f = f || {};
    cfg = {
      decor: readDecor(f),
      tmView: /^(flip|hourglass|candle)$/.test(String(f.tmView || "")) ? String(f.tmView) : "standard",
      command: str(f.tmCommand, "!subathon"),
      whoCanManage: str(f.tmWho, "mods"),
      start: str(f.tmStart, "24:00:00"),
      warnMs: durationField(f.tmWarn, 3600000),
      lockAtZero: bool(f.tmLockAtZero, true),
      endedText: txt(f.tmEndedText, "Time's up!"),
      capEnabled: bool(f.tmCapEnabled, false),
      capMs: durationField(f.tmCap, NaN),
      showCap: bool(f.tmShowCap, true),
      sub: [durationField(f.tmSub1, 300000), durationField(f.tmSub2, 600000), durationField(f.tmSub3, 1500000)],
      gift: [durationField(f.tmGift1, 300000), durationField(f.tmGift2, 600000), durationField(f.tmGift3, 1500000)],
      bits: durationField(f.tmBits, 60000),
      tip: durationField(f.tmTip, 60000),
      follow: durationField(f.tmFollow, 0),
      raid: durationField(f.tmRaid, 0),
      powerMult: num(f.tmPowerMult, 2),
      powerDuration: str(f.tmPowerDuration, "30m"),
      powerEvents: Math.max(0, Math.floor(num(f.tmPowerEvents, 0))),
      sleepMult: Math.max(0, num(f.tmSleepMult, 0.5)),
      manual: str(f.tmManual, "10m"),
      title: txt(f.tmTitle, "Subathon"),
      showTitle: bool(f.tmShowTitle, true),
      showStatus: bool(f.tmShowStatus, true),
      clockShows: str(f.tmClockShows, "remaining"),
      showOther: bool(f.tmShowOther, false),
      elapsedLabel: txt(f.tmElapsedLabel, "Elapsed"),
      remainingLabel: txt(f.tmRemainingLabel, "Remaining"),
      showDay: bool(f.tmShowDay, false),
      dayLabel: txt(f.tmDayLabel, "Day"),
      dayMode: str(f.tmDayMode, "calendar"),
      dayRollover: Math.max(0, Math.min(23, Math.floor(num(f.tmDayRollover, 4)))),
      showGoals: bool(f.tmShowGoals, true),
      order: str(f.tmOrder, "clock"),
      clockSize: Math.max(4, num(f.tmClockSize, 15)),
      titleScale: Math.max(0.2, num(f.tmTitleScale, 0.32)),
      statusScale: Math.max(0.1, num(f.tmStatusScale, 0.2)),
      weight: Math.max(100, Math.min(900, num(f.tmWeight, 800))),
      gap: Math.max(0, num(f.tmGap, 12)),
      pad: Math.max(0, num(f.tmPad, 0.12)),
      feedSeconds: Math.max(1, num(f.tmFeedSeconds, 6)),
      animate: bool(f.tmAnimate, true),
      fit: bool(f.tmFit, true),
      themePreset: str(f.themePreset, "glass"),
      colorPanel: str(f.colorPanel, "#000000"),
      panelGradient: bool(f.usePanelGradient, false) ? str(f.panelGradient, "") : "",
      panelSway: bool(f.panelGradientSway, false) && bool(f.animate, true),
      panelOpacity: num(f.panelOpacity, 0.55),
      usePanelOpacity: bool(f.usePanelOpacity, false),
      radius: Math.max(0, num(f.radius, 24)),
      borderWidth: Math.max(0, num(f.borderWidth, 0)),
      borderColor: str(f.borderColor, "#FFFFFF"),
      outerFrame: bool(f.outerFrame, true),
      shadow: bool(f.shadow, false),
      fontFamily: str(f.fontFamily, "BioRhyme"),
      cText: str(f.tmText, "#FFFFFF"),
      cAccent: str(f.tmAccent, "#FFFFFF"),
      cTrack: str(f.tmTrack, "rgba(255, 255, 255, 0.2)"),
      cWarn: str(f.tmWarnColour, "#D64545"),
      sounds: { add: str(f.tmSoundAdd, ""), zero: str(f.tmSoundZero, ""), power: str(f.tmSoundPower, "") },
      volumes: { add: num(f.tmVolAdd, 60), zero: num(f.tmVolZero, 80), power: num(f.tmVolPower, 60) },
      muted: bool(f.tmMute, false),
      debug: bool(f.tmDebug, false)
    };
    audioMuted = cfg.muted;
  }

  function bind() {
    var ids = { root: "subathon-root", app: "subathon-app", title: "subathon-title", clock: "subathon-clock",
      status: "subathon-status", elapsed: "subathon-elapsed", feed: "subathon-feed", goals: "subathon-goals" };
    for (var k in ids) { if (ids.hasOwnProperty(k)) el[k] = byId(ids[k]); }
  }

  function onLoad(detail) {
    readConfig((detail && detail.fieldData) || {});
    bind();
    if (!el.app) return;
    applyTheme();
    var finish = function (saved) {
      state = restore(saved);
      loaded = true;
      checkEnd();
      render(); showFeed();
      if (!saved) save();
    };
    if (hasStore() && typeof SE_API.store.get === "function") {
      var got = SE_API.store.get(STORE_KEY);
      if (got && typeof got.then === "function") got.then(finish, function () { finish(null); });
      else finish(got);
    } else finish(null);
  }

  // ---- decorations, shared by every overlay in this set ----
  // Small shapes (sparkles, hearts, stars and so on) drawn behind a panel's words, in the accent colour, or in a pride preset's
  // flag colours. They are placed by a fixed recipe and not at random, so they sit in the same places every time the widget loads.
  var DECOR_KINDS = { sparkles: 1, hearts: 1, stars: 1, flowers: 1, moons: 1, snowflakes: 1, snowfall: 1, bubbles: 1, butterflies: 1, clouds: 1, leaves: 1, paws: 1, notes: 1, bows: 1, mixed: 1 };
  var DECOR_MOTION = { twinkle: 1, drift: 1, still: 1 };
  var DECOR_PLACE = { scatter: 1, edges: 1, corners: 1, offset: 1, border: 1 };
  var DECOR_COLOR = { accent: 1, text: 1, mixed: 1, custom: 1 };
  function readDecor(f) {
    f = f || {};
    var kind = str(f.decoration, "none"), motion = str(f.decorationMotion, "twinkle"), place = str(f.decorationPlacement, "scatter"), color = str(f.decorationColor, "accent");
    return {
      kind: DECOR_KINDS[kind] === 1 ? kind : "none",
      count: clamp(Math.floor(num(f.decorationCount, 8)), 1, 24),
      size: clamp(num(f.decorationSize, 1), 0.3, 4),
      motion: DECOR_MOTION[motion] === 1 ? motion : "twinkle",
      place: DECOR_PLACE[place] === 1 ? place : "scatter",
      color: DECOR_COLOR[color] === 1 ? color : "accent",
      tint: str(f.decorationTint, "#FFB6D9"),
      opacity: clamp(num(f.decorationOpacity, 0.5), 0.1, 1)
    };
  }
  // `host` is the panel the shapes sit behind, `colors` the list of colours they take in turn (the accent, or a flag), `animate` whether they
  // move, and `text` the panel's text colour, for a setting that asks for it.
  function applyDecor(d, host, colors, animate, text) {
    if (!host || !host.children || typeof document === "undefined") return;
    for (var i = host.children.length - 1; i >= 0; i--) {
      if (host.children[i].className && String(host.children[i].className).indexOf("w-deco") === 0) host.removeChild(host.children[i]);
    }
    if (!d || d.kind === "none") { if (host.style) host.style.isolation = ""; return; }
    // Behind the words but above the panel's own background: the panel becomes its own stacking context.
    if (host.style) host.style.isolation = "isolate";
    var layer = document.createElement("div");
    var snow = d.kind === "snowfall";
    layer.className = "w-deco " + d.motion + (animate ? "" : " still") + (d.place === "border" && !snow ? " outside" : "");
    layer.setAttribute("aria-hidden", "true");
    if (layer.style) { layer.style.setProperty("--w-deco-size", d.size); layer.style.setProperty("--w-deco-opacity", d.opacity); }
    var mix = ["sparkles", "hearts", "stars"], pal = colors && colors.length ? colors : ["currentColor"];
    // Which colours the shapes take, in turn: the accent (or the flag), the text colour, both together, or one you pick.
    if (d.color === "text" && text) pal = [text];
    else if (d.color === "custom") pal = [d.tint];
    else if (d.color === "mixed" && text) pal = pal.concat([text]);
    // Snow takes several flakes to look like snow, so it draws four for each one asked for.
    for (var n = 0; n < d.count * (snow ? 4 : 1); n++) {
      var item = document.createElement("span");
      var frac = function (v) { return v - Math.floor(v); };
      var dur = d.motion === "drift" ? 7 + (n % 4) * 2 : 2.4 + (n % 5) * 0.7;
      item.className = "w-di " + (d.kind === "mixed" ? mix[n % 3] : d.kind);
      var x = frac(0.12 + n * 0.618034) * 92 + 2, y = frac(0.31 + n * 0.754878) * 88 + 4, s = 0.7 + frac(n * 0.37 + 0.2) * 0.6;
      if (d.place === "edges") {
        // Round the border of the panel, by the same kind of recipe: a point a fraction of the way round, on one of its four sides.
        var around = frac(0.07 + n * 0.618034) * 4, along = frac(around) * 88;
        if (around < 1) { x = along + 2; y = 3; } else if (around < 2) { x = 90; y = along + 4; } else if (around < 3) { x = 90 - along; y = 86; } else { x = 3; y = 86 - along; }
        s = 0.8 + frac(n * 0.37 + 0.2) * 0.4;
      } else if (d.place === "border") {
        // On the border itself, so that half of each shape is outside the panel. The stylesheet centres a shape on its point.
        var rim = frac(0.07 + n * 0.618034) * 4, run = frac(rim) * 100;
        if (rim < 1) { x = run; y = 0; } else if (rim < 2) { x = 100; y = run; } else if (rim < 3) { x = 100 - run; y = 100; } else { x = 0; y = 100 - run; }
        s = 0.8 + frac(n * 0.37 + 0.2) * 0.4;
      } else if (d.place === "offset") {
        // A little way in from the corners and not on them, as in a few small sparkles dotted round a card: top right and bottom right
        // first, then top left and bottom left, and a second ring further in once there are more than four.
        var step = Math.floor(n / 4), right = n % 4 < 2, top = n % 4 === 0 || n % 4 === 2;
        x = right ? 84 - step * 8 : 7 + step * 8;
        y = top ? 6 + step * 8 : 84 - step * 8;
        s = (n % 2 === 0 ? 0.9 : 1.1) - Math.min(step, 2) * 0.15;
      } else if (d.place === "corners") {
        // The four corners in turn, and a second ring a little further in once there are more than four.
        var ring = Math.floor(n / 4), cx = n % 4 < 2 ? 3 + ring * 9 : 88 - ring * 9, cy = n % 4 === 0 || n % 4 === 3 ? 4 + ring * 9 : 84 - ring * 9;
        x = cx; y = cy; s = 1.25 - Math.min(ring, 3) * 0.2;
      }
      if (snow) {
        // Falling snow covers the whole panel, wherever the other shapes are set to go. Most flakes are small, and each
        // starts part of the way down, so the panel is already full of them when it appears.
        var fallen = frac(0.31 + n * 0.754878);
        x = frac(0.12 + n * 0.618034) * 98 + 1;
        y = fallen * 100;
        s = 0.6 + Math.pow(frac(n * 0.414214 + 0.2), 1.6) * 1.6;
        dur = 13 + frac(n * 0.732051 + 0.5) * 13;
        item.style.setProperty("--a", (0.6 + frac(n * 0.236068 + 0.1) * 0.5).toFixed(2));
        item.style.setProperty("--sway", ((frac(n * 0.302776 + 0.7) - 0.5) * 4).toFixed(2) + "cqw");
      }
      item.style.setProperty("--x", x.toFixed(1) + "%");
      item.style.setProperty("--y", y.toFixed(1) + "%");
      item.style.setProperty("--s", s.toFixed(2));
      item.style.setProperty("--d", dur.toFixed(1) + "s");
      item.style.setProperty("--dl", "-" + (snow ? fallen * dur : (n * 1.37) % dur).toFixed(2) + "s");
      item.style.setProperty("--c", pal[n % pal.length]);
      layer.appendChild(item);
    }
    host.insertBefore(layer, host.firstChild);
  }
  // ---- end of the decorations ----

  // ---- other ways to show it, shared by every overlay in this set ----
  // Pictures an overlay can draw in place of its usual bars, rows or digits. The overlay keeps its own numbers and hands them
  // over as items ({ label, text, value, max, color }), so a picture never changes what is counted. Each is one SVG that scales
  // with the box, and viewers' words only ever go in as text.
  var VIEW_CSS = ".ov{display:flex;justify-content:center;align-items:center;width:100%;flex:0 0 auto}" +
    ".ov svg{display:block;width:100%;height:auto;max-height:54vh;overflow:visible;fill:currentColor;font-weight:700}" +
    ".ov text{text-anchor:middle;dominant-baseline:middle}.ov .m{transition:transform .6s cubic-bezier(.3,.9,.4,1),opacity .4s ease,stroke-dasharray .6s ease}" +
    ".ov .track{opacity:.18}.ov .soft{opacity:.75}.ov .a{fill:var(--ov-accent)}.ov .as{fill:none;stroke:var(--ov-accent)}.ov .ls{fill:none;stroke:currentColor}" +
    ".ov .bob{animation:ov-bob .5s ease-in-out infinite alternate}.ov .flicker{animation:ov-flicker .35s ease-in-out infinite alternate;transform-box:fill-box;transform-origin:50% 100%}" +
    ".ov .rise{animation:ov-rise 1.4s linear infinite}.ov .flip{animation:ov-flip .45s ease-out;transform-box:fill-box;transform-origin:50% 50%}" +
    ".ov .squat{animation:ov-squat .9s ease-in-out}.ov .legs{animation:ov-legs .9s ease-in-out}" +
    "@keyframes ov-bob{to{transform:translateY(-2px)}}@keyframes ov-flicker{to{transform:scale(.85,1.12)}}" +
    "@keyframes ov-rise{from{transform:translateY(6px);opacity:.9}to{transform:translateY(-14px);opacity:0}}" +
    "@keyframes ov-flip{0%{transform:scaleY(.05)}100%{transform:scaleY(1)}}@keyframes ov-squat{50%{transform:translateY(22px)}}@keyframes ov-legs{50%{transform:scaleY(.55)}}" +
    "@media (prefers-reduced-motion:reduce){.ov *{animation:none!important;transition:none!important}}";
  var VIEW_COLOURS = ["#ff6b8a", "#ffb84d", "#5ad1a4", "#5aa9ff", "#b48cff", "#ffd84d", "#4fd0e0", "#ff8f5a"];

  function viewNode(parent, tag, attrs, text) {
    var made = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (var name in attrs) if (attrs.hasOwnProperty(name)) made.setAttribute(name, attrs[name]);
    if (text !== undefined) made.textContent = text;
    if (parent) parent.appendChild(made);
    return made;
  }
  function viewShare(item) {
    var max = Number(item.max) || 0, value = Number(item.value) || 0;
    return max > 0 ? Math.max(0, Math.min(1, value / max)) : 0;
  }
  function viewShort(text, most) { text = String(text === undefined || text === null ? "" : text); return text.length > most ? text.slice(0, most - 1) + "…" : text; }
  function viewMove(node, transform) { node.style.transform = transform; }
  function viewGrow(node, scale, origin) { node.style.transformOrigin = origin; node.style.transform = "scale(" + scale + ")"; }
  function viewColour(item, i) { return item.color || VIEW_COLOURS[i % VIEW_COLOURS.length]; }
  function viewBurst(node, name) {
    node.classList.remove(name);
    if (node.getBoundingClientRect) node.getBoundingClientRect();
    node.classList.add(name);
  }

  // ---- pictures of how far along something is: each takes a 120 by 112 space and returns how to set it ----------------------
  var VIEW_FILLS = {
    ring: function (g) {
      viewNode(g, "circle", { cx: 60, cy: 56, r: 44, "class": "ls track", "stroke-width": 13 });
      var arc = viewNode(g, "circle", { cx: 60, cy: 56, r: 44, "class": "as m", "stroke-width": 13, "stroke-linecap": "round", pathLength: 100, transform: "rotate(-90 60 56)" });
      var middle = viewNode(g, "text", { x: 60, y: 57, "font-size": 21 });
      return function (f) { arc.style.strokeDasharray = f * 100 + " 100"; arc.style.opacity = f > 0 ? 1 : 0; middle.textContent = Math.floor(f * 100) + "%"; };
    },
    column: function (g) {
      viewNode(g, "rect", { x: 40, y: 4, width: 40, height: 104, rx: 12, "class": "track" });
      var fill = viewNode(g, "rect", { x: 44, y: 8, width: 32, height: 96, rx: 8, "class": "a m" });
      return function (f) { fill.style.transformBox = "fill-box"; fill.style.transformOrigin = "50% 100%"; fill.style.transform = "scaleY(" + f + ")"; };
    },
    jar: function (g) {
      viewNode(g, "rect", { x: 36, y: 2, width: 48, height: 10, rx: 3, "class": "soft" });
      viewNode(g, "path", { d: "M40 13 C24 22 20 28 20 40 L20 96 Q20 110 36 110 L84 110 Q100 110 100 96 L100 40 C100 28 96 22 80 13", "class": "ls soft", "stroke-width": 4 });
      var coins = [];
      for (var i = 0; i < 40; i++) {
        var row = Math.floor(i / 5), x = 30 + (i % 5) * 15 + (row % 2 ? 2 : -2), y = 102 - row * 10.5;
        var coin = viewNode(g, "g", { "class": "m" });
        viewNode(coin, "ellipse", { cx: x, cy: y, rx: 8, ry: 5.6, fill: "#ffc83d", stroke: "#9a6a00", "stroke-width": 1.2 });
        coins.push(coin);
      }
      return function (f) {
        var shown = f > 0 ? Math.max(1, Math.round(f * coins.length)) : 0;
        coins.forEach(function (coin, at) { coin.style.opacity = at < shown ? 1 : 0; viewMove(coin, at < shown ? "translateY(0)" : "translateY(-30px)"); });
      };
    },
    rocket: function (g) {
      viewNode(g, "line", { x1: 60, y1: 24, x2: 60, y2: 108, "class": "ls track", "stroke-width": 3, "stroke-dasharray": "2 7" });
      viewNode(g, "circle", { cx: 60, cy: 13, r: 13, fill: "#f4ecc2" });
      [[56, 9, 3], [65, 17, 2.4], [62, 6, 1.5]].forEach(function (c) { viewNode(g, "circle", { cx: c[0], cy: c[1], r: c[2], fill: "#d8cd93" }); });
      var ship = viewNode(g, "g", { "class": "m" }), shake = viewNode(ship, "g", { "class": "bob" });
      var flame = viewNode(shake, "path", { d: "M54 103 L60 118 L66 103 Z", fill: "#ff9a3d", "class": "flicker" });
      viewNode(shake, "path", { d: "M60 70 C70 78 70 92 67 102 L53 102 C50 92 50 78 60 70 Z", fill: "#f2f2f7", stroke: "#33334a", "stroke-width": 1.5 });
      viewNode(shake, "path", { d: "M53 90 L45 106 L54 102 Z M67 90 L75 106 L66 102 Z", "class": "a" });
      viewNode(shake, "circle", { cx: 60, cy: 86, r: 4.5, fill: "#5aa9ff", stroke: "#33334a", "stroke-width": 1.5 });
      return function (f) { viewMove(ship, "translateY(" + -62 * f + "px)"); flame.style.display = f > 0 && f < 1 ? "" : "none"; };
    },
    dial: function (g) {
      var path = "M14 78 A46 46 0 0 1 106 78";
      viewNode(g, "path", { d: path, "class": "ls track", "stroke-width": 15 });
      var arc = viewNode(g, "path", { d: path, "class": "as m", "stroke-width": 15, pathLength: 100 });
      var needle = viewNode(g, "g", { "class": "m" });
      viewNode(needle, "path", { d: "M57 78 L60 36 L63 78 Z" });
      viewNode(g, "circle", { cx: 60, cy: 78, r: 7 });
      var middle = viewNode(g, "text", { x: 60, y: 100, "font-size": 17 });
      return function (f) {
        arc.style.strokeDasharray = f * 100 + " 100"; arc.style.opacity = f > 0 ? 1 : 0;
        needle.style.transformOrigin = "60px 78px"; viewMove(needle, "rotate(" + (f * 180 - 90) + "deg)");
        middle.textContent = Math.floor(f * 100) + "%";
      };
    },
    tower: function (g) {
      var lights = [];
      for (var i = 0; i < 10; i++) lights.push(viewNode(g, "rect", { x: 48, y: 96 - i * 8, width: 24, height: 6, rx: 2, "class": "m" }));
      viewNode(g, "rect", { x: 36, y: 104, width: 48, height: 8, rx: 3, "class": "soft" });
      var bell = viewNode(g, "path", { d: "M46 20 C46 2 74 2 74 20 Z", "class": "m" });
      var ring = viewNode(g, "path", { d: "M36 12 L28 8 M37 20 L28 20 M84 12 L92 8 M83 20 L92 20", "class": "as m", "stroke-width": 3, "stroke-linecap": "round" });
      return function (f) {
        lights.forEach(function (light, at) {
          var on = f * 10 >= at + 0.5;
          light.style.opacity = on ? 1 : 0.18;
          light.style.fill = on ? (at > 7 ? "#ff5a5a" : at > 4 ? "#ffb84d" : "#5ad1a4") : "";
        });
        bell.style.fill = f >= 1 ? "#ffd84d" : ""; bell.style.opacity = f >= 1 ? 1 : 0.4; ring.style.opacity = f >= 1 ? 1 : 0;
      };
    },
    kettle: function (g) {
      viewNode(g, "path", { d: "M34 38 C34 8 86 8 86 38", "class": "ls soft", "stroke-width": 6 });
      viewNode(g, "path", { d: "M92 58 L110 40 L114 46 L94 76 Z", "class": "soft" });
      var water = viewNode(g, "rect", { x: 29, y: 41, width: 62, height: 63, rx: 8, "class": "a m" });
      var bubbles = viewNode(g, "g", { "class": "m" });
      [[42, 92, 3.5], [58, 80, 2.6], [72, 96, 3], [78, 76, 2]].forEach(function (c, at) {
        var one = viewNode(bubbles, "circle", { cx: c[0], cy: c[1], r: c[2], fill: "#fff", "class": "rise" });
        one.style.animationDelay = at * 0.3 + "s";
      });
      viewNode(g, "rect", { x: 26, y: 38, width: 68, height: 70, rx: 12, "class": "ls", "stroke-width": 4 });
      var steam = viewNode(g, "g", { "class": "m" });
      [104, 114].forEach(function (x, at) {
        var puff = viewNode(steam, "path", { d: "M" + x + " 34 q-6 -7 0 -13 q6 -7 0 -13", "class": "ls rise", "stroke-width": 3, "stroke-linecap": "round" });
        puff.style.animationDelay = at * 0.6 + "s";
      });
      return function (f) {
        water.style.transformBox = "fill-box"; water.style.transformOrigin = "50% 100%"; water.style.transform = "scaleY(" + f + ")";
        bubbles.style.opacity = f > 0.55 ? 1 : 0; steam.style.opacity = f > 0.85 ? 1 : 0;
      };
    },
    // For the two clocks, how far along is how much time has gone.
    hourglass: function (g) {
      viewNode(g, "path", { d: "M28 4 H92 M28 108 H92", "class": "ls", "stroke-width": 7, "stroke-linecap": "round" });
      var upper = viewNode(g, "path", { d: "M36 14 H84 L60 54 Z", "class": "a m" });
      var stream = viewNode(g, "line", { x1: 60, y1: 54, x2: 60, y2: 102, "class": "as", "stroke-width": 2, "stroke-dasharray": "3 3" });
      var pile = viewNode(g, "path", { d: "M34 102 H86 L60 62 Z", "class": "a m" });
      viewNode(g, "path", { d: "M32 9 C32 36 56 46 56 56 C56 66 32 76 32 103 M88 9 C88 36 64 46 64 56 C64 66 88 76 88 103", "class": "ls soft", "stroke-width": 3 });
      return function (f) {
        viewGrow(upper, Math.sqrt(1 - f), "60px 54px"); viewGrow(pile, Math.sqrt(f), "60px 102px");
        stream.style.display = f > 0 && f < 1 ? "" : "none";
      };
    },
    candle: function (g) {
      var wax = viewNode(g, "rect", { x: 44, y: 34, width: 32, height: 70, rx: 4, fill: "#f6ead2", "class": "m" });
      var top = viewNode(g, "g", { "class": "m" });
      viewNode(top, "line", { x1: 60, y1: 34, x2: 60, y2: 26, "class": "ls", "stroke-width": 2 });
      var flame = viewNode(top, "g", { "class": "flicker" });
      viewNode(flame, "path", { d: "M60 4 C70 17 68 27 60 27 C52 27 50 17 60 4 Z", fill: "#ff9a3d" });
      viewNode(flame, "path", { d: "M60 13 C65 20 64 26 60 26 C56 26 55 20 60 13 Z", fill: "#ffe27a" });
      viewNode(g, "rect", { x: 30, y: 104, width: 60, height: 8, rx: 4, "class": "soft" });
      return function (f) {
        var left = 1 - 0.88 * f;
        wax.style.transformBox = "fill-box"; wax.style.transformOrigin = "50% 100%"; wax.style.transform = "scaleY(" + left + ")";
        viewMove(top, "translateY(" + 70 * (1 - left) + "px)"); flame.style.display = f >= 1 ? "none" : "";
      };
    }
  };

  // ---- whole pictures: each builds an SVG for a list of items and returns how to bring it up to date -------------------------
  var VIEW_BOARDS = {
    fills: function (svg, items, kind) {
      var across = Math.min(4, items.length || 1), rows = Math.ceil((items.length || 1) / across);
      // One picture on its own is given room either side, so it does not fill a whole wide box.
      var wide = Math.max(2, across) * 124, spare = (wide - across * 124) / 2;
      svg.setAttribute("viewBox", "0 0 " + wide + " " + rows * 152);
      var cells = items.map(function (item, i) {
        var g = viewNode(svg, "g", { transform: "translate(" + (spare + (i % across) * 124 + 2) + " " + (Math.floor(i / across) * 152 + 4) + ")" });
        return { set: VIEW_FILLS[kind](g), name: viewNode(g, "text", { x: 60, y: 126, "font-size": 14 }), under: viewNode(g, "text", { x: 60, y: 142, "font-size": 12, "class": "soft" }) };
      });
      return function (now) {
        now.forEach(function (item, i) {
          if (!cells[i]) return;
          cells[i].set(viewShare(item));
          cells[i].name.textContent = viewShort(item.label, 18);
          cells[i].under.textContent = viewShort(item.text, 22);
        });
      };
    },
    columns: function (svg, items) {
      var each = 78, wide = Math.max(4, items.length) * each, spare = (wide - items.length * each) / 2;
      svg.setAttribute("viewBox", "0 0 " + wide + " 176");
      var cells = items.map(function (item, i) {
        var x = spare + i * each;
        viewNode(svg, "rect", { x: x + 17, y: 22, width: 44, height: 116, rx: 8, "class": "track" });
        var bar = viewNode(svg, "rect", { x: x + 17, y: 22, width: 44, height: 116, rx: 8, "class": "m", fill: viewColour(item, i) });
        bar.style.fill = viewColour(item, i);
        return { bar: bar, over: viewNode(svg, "text", { x: x + 39, y: 11, "font-size": 13 }), name: viewNode(svg, "text", { x: x + 39, y: 152, "font-size": 13 }), under: viewNode(svg, "text", { x: x + 39, y: 168, "font-size": 11, "class": "soft" }) };
      });
      return function (now) {
        var top = 0;
        now.forEach(function (item) { top = Math.max(top, Number(item.value) || 0); });
        now.forEach(function (item, i) {
          var c = cells[i];
          if (!c) return;
          c.bar.style.transformBox = "fill-box"; c.bar.style.transformOrigin = "50% 100%"; c.bar.style.transform = "scaleY(" + (top ? (item.value || 0) / top : 0) + ")";
          c.over.textContent = viewShort(item.text, 12); c.name.textContent = viewShort(item.label, 10); c.under.textContent = viewShort(item.under, 12);
          c.bar.style.opacity = item.lost ? 0.35 : 1;
        });
      };
    },
    donut: function (svg, items) {
      var tall = Math.max(150, items.length * 30 + 14);
      svg.setAttribute("viewBox", "0 0 380 " + tall);
      var cy = tall / 2;
      viewNode(svg, "circle", { cx: 75, cy: cy, r: 52, "class": "ls track", "stroke-width": 28 });
      var parts = items.map(function (item, i) {
        var arc = viewNode(svg, "circle", { cx: 75, cy: cy, r: 52, fill: "none", "stroke-width": 28, pathLength: 100, "class": "m" });
        arc.style.stroke = viewColour(item, i);
        var y = cy - (items.length - 1) * 15 + i * 30;
        var dot = viewNode(svg, "rect", { x: 158, y: y - 8, width: 16, height: 16, rx: 4 });
        dot.style.fill = viewColour(item, i);
        var name = viewNode(svg, "text", { x: 182, y: y + 1, "font-size": 15 });
        name.style.textAnchor = "start";
        var count = viewNode(svg, "text", { x: 376, y: y + 1, "font-size": 13, "class": "soft" });
        count.style.textAnchor = "end";
        return { arc: arc, name: name, count: count };
      });
      var middle = viewNode(svg, "text", { x: 75, y: cy + 1, "font-size": 20 });
      return function (now) {
        var total = 0, at = 0;
        now.forEach(function (item) { total += Number(item.value) || 0; });
        now.forEach(function (item, i) {
          var p = parts[i], share = total ? (item.value || 0) / total * 100 : 0;
          if (!p) return;
          p.arc.style.strokeDasharray = share + " " + (100 - share);
          p.arc.style.strokeDashoffset = 25 - at;
          p.arc.style.opacity = share ? 1 : 0;
          at += share;
          p.name.textContent = viewShort(item.label, 17); p.count.textContent = viewShort(item.text, 12);
        });
        middle.textContent = total ? String(total) : "";
      };
    },
    // Horses along a track. The finish stays a little ahead of whoever leads, so there is always a race to run.
    race: function (svg, items) {
      var tall = items.length * 46 + 8;
      svg.setAttribute("viewBox", "0 0 400 " + tall);
      for (var f = 0; f < tall - 8; f += 8) viewNode(svg, "rect", { x: 366 + (f / 8 % 2 ? 6 : 0), y: 4 + f, width: 6, height: 8, "class": "soft" });
      var lanes = items.map(function (item, i) {
        var y = i * 46 + 4;
        viewNode(svg, "rect", { x: 0, y: y + 2, width: 400, height: 40, rx: 8, "class": "track" });
        var name = viewNode(svg, "text", { x: 8, y: y + 13, "font-size": 12 });
        name.style.textAnchor = "start";
        var runner = viewNode(svg, "g", { "class": "m" }), bob = viewNode(runner, "g", { "class": "bob" }), horse = viewNode(bob, "g", { transform: "translate(0 " + (y + 10) + ")" });
        horse.style.fill = viewColour(item, i);
        bob.style.animationDelay = i * 0.13 + "s";
        viewNode(horse, "path", { d: "M6 14 C0 12 -2 20 1 24 C2 18 4 17 8 17 C9 12 13 11 18 12 L28 12 L34 2 L37 5 L37 1 L40 6 L46 10 L44 14 L38 12 L35 22 C34 25 31 25 28 24 L14 24 C10 24 7 21 6 14 Z", stroke: "#1c1c28", "stroke-width": 1 });
        viewNode(horse, "path", { d: "M12 23 L8 32 M17 24 L19 32 M28 23 L26 32 M33 22 L38 31", fill: "none", stroke: "#1c1c28", "stroke-width": 2.6, "stroke-linecap": "round" });
        var count = viewNode(runner, "text", { x: -6, y: y + 31, "font-size": 12 });
        count.style.textAnchor = "end";
        return { runner: runner, name: name, count: count };
      });
      return function (now) {
        var top = 0;
        now.forEach(function (item) { top = Math.max(top, Number(item.value) || 0); });
        var line = Math.max(5, top * 1.12);
        now.forEach(function (item, i) {
          var lane = lanes[i];
          if (!lane) return;
          viewMove(lane.runner, "translateX(" + (34 + (item.value || 0) / line * 286) + "px)");
          lane.name.textContent = viewShort(item.label, 22); lane.count.textContent = viewShort(item.text, 10);
          lane.runner.style.opacity = item.lost ? 0.35 : 1;
        });
      };
    },
    // Two sides and a rope: the knot is dragged toward whoever is ahead.
    tug: function (svg, items) {
      svg.setAttribute("viewBox", "0 0 400 130");
      viewNode(svg, "line", { x1: 200, y1: 34, x2: 200, y2: 112, "class": "ls track", "stroke-width": 3, "stroke-dasharray": "6 6" });
      var pull = viewNode(svg, "g", { "class": "m" });
      viewNode(pull, "line", { x1: 74, y1: 74, x2: 326, y2: 74, stroke: "#c89b5a", "stroke-width": 7, "stroke-linecap": "round" });
      viewNode(pull, "circle", { cx: 200, cy: 74, r: 10, "class": "a", stroke: "#1c1c28", "stroke-width": 2 });
      var sides = [0, 1].map(function (i) {
        var turn = i ? "translate(400 0) scale(-1 1)" : "";
        var who = viewNode(pull, "g", { transform: turn });
        who.style.fill = who.style.stroke = viewColour(items[i] || {}, i);
        viewNode(who, "circle", { cx: 50, cy: 52, r: 10, stroke: "none" });
        viewNode(who, "path", { d: "M52 62 L66 86 M54 68 L82 74 M66 86 L60 108 M66 86 L84 106", fill: "none", "stroke-width": 7, "stroke-linecap": "round" });
        var name = viewNode(svg, "text", { x: i ? 396 : 4, y: 14, "font-size": 16 });
        name.style.textAnchor = i ? "end" : "start";
        var count = viewNode(svg, "text", { x: i ? 396 : 4, y: 123, "font-size": 13, "class": "soft" });
        count.style.textAnchor = i ? "end" : "start";
        return { name: name, count: count };
      });
      return function (now) {
        var a = Number(now[0] && now[0].value) || 0, b = Number(now[1] && now[1].value) || 0;
        viewMove(pull, "translateX(" + (a + b ? (b - a) / (a + b) * 44 : 0) + "px)");
        sides.forEach(function (side, i) { if (now[i]) { side.name.textContent = viewShort(now[i].label, 18); side.count.textContent = viewShort(now[i].text, 14); } });
      };
    },
    podium: function (svg) {
      svg.setAttribute("viewBox", "0 0 360 190");
      var places = [{ x: 126, tall: 92, c: "#ffd24d" }, { x: 14, tall: 66, c: "#d4dae4" }, { x: 238, tall: 48, c: "#e0995e" }];
      var made = places.map(function (p, i) {
        var g = viewNode(svg, "g", { "class": "m" });
        var step = viewNode(g, "rect", { x: p.x, y: 186 - p.tall, width: 108, height: p.tall, rx: 8 });
        step.style.fill = p.c;
        viewNode(g, "text", { x: p.x + 54, y: 186 - p.tall / 2, "font-size": 28, fill: "#1c1c28" }, String(i + 1)).style.fill = "#1c1c28";
        return { g: g, name: viewNode(g, "text", { x: p.x + 54, y: 186 - p.tall - 28, "font-size": 15 }), score: viewNode(g, "text", { x: p.x + 54, y: 186 - p.tall - 11, "font-size": 12, "class": "soft" }) };
      });
      return function (now) {
        made.forEach(function (m, i) {
          m.name.textContent = now[i] ? viewShort(now[i].label, 13) : ""; m.score.textContent = now[i] ? viewShort(now[i].text, 14) : "";
          m.g.style.opacity = now[i] ? 1 : 0.35;
        });
      };
    },
    // A race of names: each keeps its own bar, which slides up or down the lanes as people overtake.
    lanes: function (svg) {
      var held = {};
      return function (now) {
        var top = 0, seen = {};
        now.forEach(function (item) { top = Math.max(top, Number(item.value) || 0); });
        svg.setAttribute("viewBox", "0 0 400 " + Math.max(1, now.length) * 34);
        now.forEach(function (item, i) {
          var key = "n:" + item.label, row = held[key];
          if (!row) {
            row = held[key] = { g: viewNode(svg, "g", { "class": "m" }) };
            viewNode(row.g, "rect", { x: 0, y: 3, width: 400, height: 28, rx: 14, "class": "track" });
            row.bar = viewNode(row.g, "rect", { x: 0, y: 3, width: 400, height: 28, rx: 14, "class": "m" });
            row.bar.style.fill = VIEW_COLOURS[i % VIEW_COLOURS.length];
            row.bar.style.opacity = 0.55;
            row.name = viewNode(row.g, "text", { x: 14, y: 18, "font-size": 15 });
            row.name.style.textAnchor = "start";
            row.score = viewNode(row.g, "text", { x: 386, y: 18, "font-size": 13 });
            row.score.style.textAnchor = "end";
          }
          seen[key] = true;
          viewMove(row.g, "translateY(" + i * 34 + "px)");
          row.bar.style.width = Math.max(28, top ? (item.value || 0) / top * 400 : 28) + "px";
          row.name.textContent = (i + 1) + ". " + viewShort(item.label, 24); row.score.textContent = viewShort(item.text, 14);
        });
        for (var key in held) if (held.hasOwnProperty(key) && !seen[key]) { svg.removeChild(held[key].g); delete held[key]; }
      };
    },
    // Seats round a lobby, filled in the order people will play.
    seats: function (svg, items) {
      var across = Math.min(5, items.length || 1), rows = Math.ceil((items.length || 1) / across), wide = Math.max(4, across) * 80;
      var spare = (wide - across * 80) / 2;
      svg.setAttribute("viewBox", "0 0 " + wide + " " + rows * 92);
      var seats = items.map(function (item, i) {
        var g = viewNode(svg, "g", { transform: "translate(" + (spare + (i % across) * 80) + " " + Math.floor(i / across) * 92 + ")" });
        var chair = viewNode(g, "path", { d: "M18 30 V12 Q18 4 26 4 H54 Q62 4 62 12 V30 M10 34 H70 V52 H10 Z M18 52 V66 M62 52 V66", "class": "ls m", "stroke-width": 5, "stroke-linejoin": "round", "stroke-linecap": "round" });
        var sitter = viewNode(g, "g", { "class": "m" });
        var head = viewNode(sitter, "circle", { cx: 40, cy: 27, r: 18 });
        return { chair: chair, sitter: sitter, head: head, initial: viewNode(sitter, "text", { x: 40, y: 28, "font-size": 17 }), name: viewNode(g, "text", { x: 40, y: 80, "font-size": 12 }) };
      });
      return function (now) {
        seats.forEach(function (seat, i) {
          var item = now[i] || {}, taken = !!item.label;
          seat.chair.style.opacity = taken ? 0.8 : 0.28;
          seat.sitter.style.opacity = taken ? 1 : 0;
          viewMove(seat.sitter, taken ? "translateY(0)" : "translateY(-14px)");
          seat.head.style.fill = item.playing ? "#5ad1a4" : VIEW_COLOURS[(i + 3) % VIEW_COLOURS.length];
          seat.initial.style.fill = "#14141f";
          seat.initial.textContent = taken ? String(item.label).charAt(0).toUpperCase() : "";
          seat.name.textContent = taken ? viewShort(item.label, 11) : String(i + 1);
          seat.name.style.opacity = taken ? 1 : 0.4;
        });
      };
    },
    flip: function (svg, items) {
      var text = String(items[0] && items[0].text || ""), x = 0;
      var cards = text.split("").map(function (ch) {
        var narrow = !/[0-9A-Za-z]/.test(ch), wide = narrow ? 26 : 62;
        var g = viewNode(svg, "g", { transform: "translate(" + x + " 0)" }), card = viewNode(g, "g", {});
        x += wide + 6;
        if (!narrow) viewNode(card, "rect", { x: 0, y: 0, width: wide, height: 92, rx: 10, fill: "#1d1d29" }).style.fill = "#1d1d29";
        var digit = viewNode(card, "text", { x: wide / 2, y: 49, "font-size": 62 });
        if (!narrow) { digit.style.fill = "#fff"; viewNode(card, "line", { x1: 0, y1: 46, x2: wide, y2: 46, stroke: "#000", "stroke-width": 2 }); }
        return { card: card, digit: digit, was: null };
      });
      var wide = Math.max(1, x - 6), room = Math.max(wide, 330);
      svg.setAttribute("viewBox", (wide - room) / 2 + " -2 " + room + " 96");
      return function (now) {
        String(now[0] && now[0].text || "").split("").forEach(function (ch, i) {
          var c = cards[i];
          if (!c || c.was === ch) return;
          if (c.was !== null) viewBurst(c.card, "flip");
          c.was = ch; c.digit.textContent = ch;
        });
      };
    },
    // Marks in fives, as on a chalk board. Past a hundred there is only room for the number.
    tally: function (svg) {
      var drawn = null;
      return function (now) {
        var n = Math.floor(Number(now[0] && now[0].value) || 0);
        if (n === drawn) return;
        drawn = n;
        while (svg.firstChild) svg.removeChild(svg.firstChild);
        if (n <= 0 || n > 100) {
          svg.setAttribute("viewBox", "0 0 300 70");
          viewNode(svg, "text", { x: 150, y: 37, "font-size": 56 }, String(n));
          return;
        }
        var groups = Math.ceil(n / 5), across = Math.min(5, groups), rows = Math.ceil(groups / across), wide = Math.max(3, across) * 76, spare = (wide - across * 76) / 2;
        svg.setAttribute("viewBox", "0 0 " + wide + " " + rows * 70);
        for (var i = 0; i < n; i++) {
          var group = Math.floor(i / 5), x = spare + (group % across) * 76 + 8, y = Math.floor(group / across) * 70 + 8, at = i % 5;
          viewNode(svg, "line", at === 4 ? { x1: x - 2, y1: y + 42, x2: x + 56, y2: y + 10, "class": "as", "stroke-width": 6, "stroke-linecap": "round" }
            : { x1: x + 8 + at * 14, y1: y + (at % 2 ? 3 : 1), x2: x + 6 + at * 14, y2: y + 52, "class": "ls", "stroke-width": 6, "stroke-linecap": "round" });
        }
      };
    },
    // A little figure who does one squat every time the count moves.
    squatter: function (svg) {
      svg.setAttribute("viewBox", "0 0 300 150");
      viewNode(svg, "line", { x1: 30, y1: 142, x2: 150, y2: 142, "class": "ls soft", "stroke-width": 4, "stroke-linecap": "round" });
      var legs = viewNode(svg, "path", { d: "M90 90 L68 112 L76 142 M90 90 L112 112 L104 142", "class": "ls", "stroke-width": 9, "stroke-linecap": "round", "stroke-linejoin": "round" });
      legs.style.transformOrigin = "90px 142px";
      var body = viewNode(svg, "g", {});
      viewNode(body, "circle", { cx: 90, cy: 28, r: 17 });
      viewNode(body, "path", { d: "M90 46 L90 90 M90 58 L58 66 L40 52 M90 58 L122 66 L140 52", "class": "ls", "stroke-width": 9, "stroke-linecap": "round", "stroke-linejoin": "round" });
      viewNode(body, "path", { d: "M72 17 Q90 8 108 17", "class": "as", "stroke-width": 6 });
      var count = viewNode(svg, "text", { x: 226, y: 66, "font-size": 56 }), under = viewNode(svg, "text", { x: 226, y: 112, "font-size": 15, "class": "soft" }), was = null;
      return function (now) {
        var item = now[0] || {};
        if (was !== null && was !== item.value) { viewBurst(body, "squat"); viewBurst(legs, "legs"); }
        was = item.value;
        count.textContent = viewShort(item.text, 6); under.textContent = viewShort(item.label, 16);
      };
    },
    // An engine that picks up a carriage for each level, with the next one filling.
    train: function (svg) {
      var drawn = null, coming = null, note = null;
      return function (now) {
        var item = now[0] || {}, level = Math.max(0, Math.floor(item.level || 0)), cars = Math.min(6, level), key = cars + "|" + level;
        if (key !== drawn) {
          drawn = key;
          while (svg.firstChild) svg.removeChild(svg.firstChild);
          svg.setAttribute("viewBox", "0 0 520 118");
          viewNode(svg, "line", { x1: 0, y1: 92, x2: 520, y2: 92, "class": "ls track", "stroke-width": 4 });
          var wheels = function (g, x) { [x + 12, x + 46].forEach(function (cx) { viewNode(g, "circle", { cx: cx, cy: 83, r: 8, stroke: "#1c1c28", "stroke-width": 3 }); }); };
          var engine = viewNode(svg, "g", { "class": "bob" });
          viewNode(engine, "path", { d: "M448 74 V28 H478 V48 H508 Q516 48 516 58 V74 Z", "class": "a" });
          viewNode(engine, "rect", { x: 456, y: 36, width: 15, height: 13, rx: 2, fill: "#cfe8ff" }).style.fill = "#cfe8ff";
          viewNode(engine, "rect", { x: 492, y: 30, width: 12, height: 18, "class": "a" });
          wheels(engine, 454);
          [0, 1, 2].forEach(function (i) { var puff = viewNode(svg, "circle", { cx: 498 - i * 9, cy: 20 - i * 4, r: 5 + i * 2, "class": "rise" }); puff.style.animationDelay = i * 0.4 + "s"; });
          for (var i = 0; i < cars; i++) {
            var x = 448 - (i + 1) * 64, car = viewNode(svg, "g", { "class": "bob" });
            car.style.animationDelay = (i % 2) * 0.25 + "s";
            viewNode(car, "rect", { x: x, y: 44, width: 58, height: 30, rx: 5 }).style.fill = VIEW_COLOURS[i % VIEW_COLOURS.length];
            viewNode(car, "text", { x: x + 29, y: 60, "font-size": 16 }, String(level - cars + i + 1)).style.fill = "#14141f";
            wheels(car, x);
          }
          var next = 448 - (cars + 1) * 64;
          coming = null;
          if (next >= 0) {
            viewNode(svg, "rect", { x: next, y: 44, width: 58, height: 30, rx: 5, "class": "ls soft", "stroke-width": 2, "stroke-dasharray": "5 4" });
            coming = viewNode(svg, "rect", { x: next, y: 44, width: 58, height: 30, rx: 5, "class": "a m" });
          }
          note = viewNode(svg, "text", { x: 260, y: 108, "font-size": 14 });
        }
        if (coming) { coming.style.transformOrigin = (448 - (cars + 1) * 64) + "px 60px"; coming.style.transform = "scaleX(" + viewShare(item) + ")"; }
        note.textContent = viewShort(item.text, 50);
      };
    }
  };

  // Draws `kind` just before `anchor` inside `app`, or takes it away again for "standard". Returns whether a picture is showing,
  // in which case `app` has the class has-view, for the stylesheet to put away what the picture replaces.
  function showView(app, anchor, kind, items) {
    if (!app) return false;
    var held = app._view;
    if (!kind || kind === "standard" || typeof document === "undefined" || !document.createElementNS || !(VIEW_FILLS[kind] || VIEW_BOARDS[kind])) {
      if (held) { if (held.host.parentNode) held.host.parentNode.removeChild(held.host); app._view = null; app.classList.remove("has-view"); }
      return false;
    }
    if (!document.getElementById("ov-style")) {
      var style = document.createElement("style");
      style.id = "ov-style"; style.textContent = VIEW_CSS;
      document.head.appendChild(style);
    }
    var sig = kind + "|" + (kind === "flip" ? String(items[0] && items[0].text || "").replace(/[0-9]/g, "0") : kind === "lanes" ? "" : items.length);
    if (!held || held.sig !== sig || !held.host.parentNode) {
      if (held && held.host.parentNode) held.host.parentNode.removeChild(held.host);
      var host = document.createElement("div");
      host.className = "ov";
      host.style.setProperty("--ov-accent", "var(--w-accent, var(--sa-accent, var(--accent, currentColor)))");
      var svg = viewNode(host, "svg", { role: "img", preserveAspectRatio: "xMidYMid meet" });
      var within = anchor && anchor.parentNode ? anchor.parentNode : app;
      within.insertBefore(host, anchor && anchor.parentNode ? anchor : null);
      held = app._view = { sig: sig, host: host, update: VIEW_FILLS[kind] ? VIEW_BOARDS.fills(svg, items, kind) : VIEW_BOARDS[kind](svg, items) };
      app.classList.add("has-view");
    }
    held.update(items);
    return true;
  }
  // ---- end of the views ----

  window.addEventListener("onWidgetLoad", function (obj) { onLoad(obj && obj.detail); });
  window.addEventListener("onEventReceived", function (obj) {
    var d = obj && obj.detail;
    if (!d || !loaded) return;
    var ev = d.event || {};
    if (cfg.debug && typeof console !== "undefined" && console.log) {
      try { console.log("[subathon]", d.listener, JSON.stringify(ev)); } catch (e) { /* unprintable payloads are skipped */ }
    }
    switch (d.listener) {
      case "message": handleChat(ev.data); break;
      case "tip-latest": onTip(ev); break;
      case "follower-latest": onFollow(ev); break;
      case "raid-latest": onRaid(ev); break;
      case "widget-button": handleButton(ev.field); break;
    }
  });
  window.addEventListener("subgoals:counted", function (obj) { if (loaded) onCounted(obj && obj.detail); });

  setInterval(function () { if (loaded) render(); }, TICK_MS);
})();
