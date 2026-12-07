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
