/* Copyright (c) 2026 Jordan Lee (https://ko-fi.com/journeyingjordan). Released under the MIT licence: this notice must be kept in copies and substantial portions of the code. See LICENSE. */
/* Rage Bar. StreamElements custom widget logic.
 *
 * A bar on the overlay that chat fills with subs, bits and channel points while
 * the streamer climbs. When it fills, the run resets. Chat can spend points to lock the
 * bar for a few minutes, which buys them a stretch of quiet and turns away every
 * contribution that lands while the lock is up. When the bar does fill there is a
 * ninety second window in which any sub, or a dedicated channel point reward, will
 * nope the reset and hand the run back with the bar cleared to zero.
 *
 * Made for a streamer playing a punishing game such as Getting Over It, though
 * nothing here knows that, so it will do for whatever comes next.
 *
 * It leans on nothing beyond the custom events and SE_API.store,
 * so dev/harness.js can drive this exact file in a plain browser.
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

  var STORE_KEY = "rage_bar_v1";

  /* Every copy of this widget that loads gets its own id. Two of them running at
     once, which is what happens when the StreamElements overlay editor is left
     open beside OBS, both answer the same events and both write to the same saved
     state, and they will tread on each other. The id is here so that at
     least the second one can say so in the console instead of everybody wondering
     later why the bar went backwards. */
  var INSTANCE = Math.random().toString(36).slice(2, 10);

  /* Style presets. The same twenty-two, with the same colours, in every overlay in this
     set, generated from one table so they cannot drift apart, so any preset looks
     like one family across a whole stream. The default, Soft black, is a see-through
     black panel with white text. */
  var PRESETS = {
    glass: {
      bg: "rgba(0, 0, 0, 0.55)", text: "#FFFFFF", accent: "#FFFFFF", font: "BioRhyme",
      fillFrom: "#D9D9D9", fillTo: "#FFFFFF", alarm: "#D64545",
      parts: {"title": "#FFFFFF", "timer": "#FFFFFF", "readout": "#FFFFFF", "note": "#FFFFFF", "border": "#FFFFFF", "track": "rgba(255, 255, 255, 0.2)", "lock": "#FFFFFF", "lockHole": "rgba(0, 0, 0, 0.7)", "float": "#FFFFFF", "floatBg": "rgba(0, 0, 0, 0.7)", "alert": "#FFFFFF", "alertFill": "#FFFFFF", "alertTrack": "rgba(0, 0, 0, 0.22)"}
    },
    textonly: {
      bg: "rgba(0, 0, 0, 0)", text: "#FFFFFF", accent: "#FFFFFF", font: "BioRhyme",
      fillFrom: "#D9D9D9", fillTo: "#FFFFFF", alarm: "#FF6B6B",
      parts: {"title": "#FFFFFF", "timer": "#FFFFFF", "readout": "#FFFFFF", "note": "#FFFFFF", "border": "#FFFFFF", "track": "rgba(255, 255, 255, 0.28)", "lock": "#FFFFFF", "lockHole": "rgba(0, 0, 0, 0.55)", "float": "#FFFFFF", "floatBg": "rgba(0, 0, 0, 0.55)", "alert": "#FFFFFF", "alertFill": "#FFFFFF", "alertTrack": "rgba(0, 0, 0, 0.22)"}
    },
    frost: {
      bg: "rgba(255, 255, 255, 0.72)", text: "#1B2130", accent: "#1B2130", font: "BioRhyme",
      fillFrom: "#5B6478", fillTo: "#1B2130", alarm: "#C0392B",
      parts: {"title": "#1B2130", "timer": "#1B2130", "readout": "#1B2130", "note": "#1B2130", "border": "#1B2130", "track": "rgba(0, 0, 0, 0.14)", "lock": "#1B2130", "lockHole": "rgba(255, 255, 255, 0.88)", "float": "#1B2130", "floatBg": "rgba(255, 255, 255, 0.88)", "alert": "#FFFFFF", "alertFill": "#FFFFFF", "alertTrack": "rgba(0, 0, 0, 0.22)"}
    },
    midnight: {
      bg: "rgba(10, 18, 46, 0.72)", text: "#E8EEFF", accent: "#89AFFF", font: "BioRhyme",
      fillFrom: "#4F77D6", fillTo: "#A9C4FF", alarm: "#FF6B6B",
      parts: {"title": "#E8EEFF", "timer": "#E8EEFF", "readout": "#E8EEFF", "note": "#E8EEFF", "border": "#89AFFF", "track": "rgba(127, 168, 255, 0.22)", "lock": "#89AFFF", "lockHole": "rgba(10, 18, 46, 0.88)", "float": "#E8EEFF", "floatBg": "rgba(10, 18, 46, 0.88)", "alert": "#FFFFFF", "alertFill": "#FFFFFF", "alertTrack": "rgba(0, 0, 0, 0.22)"}
    },
    sunset: {
      bg: "rgba(48, 18, 42, 0.72)", text: "#FFF1E6", accent: "#FF9A5A", font: "BioRhyme",
      fillFrom: "#FF6B8A", fillTo: "#FFB36B", alarm: "#FF4D4D",
      parts: {"title": "#FFF1E6", "timer": "#FFF1E6", "readout": "#FFF1E6", "note": "#FFF1E6", "border": "#FF9A5A", "track": "rgba(255, 154, 90, 0.24)", "lock": "#FF9A5A", "lockHole": "rgba(48, 18, 42, 0.88)", "float": "#FFF1E6", "floatBg": "rgba(48, 18, 42, 0.88)", "alert": "#FFFFFF", "alertFill": "#FFFFFF", "alertTrack": "rgba(0, 0, 0, 0.22)"}
    },
    forest: {
      bg: "rgba(12, 36, 28, 0.72)", text: "#EAF7EE", accent: "#6FD6A0", font: "BioRhyme",
      fillFrom: "#3FAE7C", fillTo: "#9BEBC1", alarm: "#FF7A59",
      parts: {"title": "#EAF7EE", "timer": "#EAF7EE", "readout": "#EAF7EE", "note": "#EAF7EE", "border": "#6FD6A0", "track": "rgba(111, 214, 160, 0.22)", "lock": "#6FD6A0", "lockHole": "rgba(12, 36, 28, 0.88)", "float": "#EAF7EE", "floatBg": "rgba(12, 36, 28, 0.88)", "alert": "#FFFFFF", "alertFill": "#FFFFFF", "alertTrack": "rgba(0, 0, 0, 0.22)"}
    },
    ocean: {
      bg: "rgba(6, 36, 50, 0.72)", text: "#E6F8FF", accent: "#4CD3E0", font: "BioRhyme",
      fillFrom: "#2FA4B8", fillTo: "#8FEAF2", alarm: "#FF6B6B",
      parts: {"title": "#E6F8FF", "timer": "#E6F8FF", "readout": "#E6F8FF", "note": "#E6F8FF", "border": "#4CD3E0", "track": "rgba(76, 211, 224, 0.22)", "lock": "#4CD3E0", "lockHole": "rgba(6, 36, 50, 0.88)", "float": "#E6F8FF", "floatBg": "rgba(6, 36, 50, 0.88)", "alert": "#FFFFFF", "alertFill": "#FFFFFF", "alertTrack": "rgba(0, 0, 0, 0.22)"}
    },
    rose: {
      bg: "rgba(58, 14, 34, 0.72)", text: "#FFE9F1", accent: "#FF98BE", font: "BioRhyme",
      fillFrom: "#E0558C", fillTo: "#FFB3D1", alarm: "#FF4D6D",
      parts: {"title": "#FFE9F1", "timer": "#FFE9F1", "readout": "#FFE9F1", "note": "#FFE9F1", "border": "#FF98BE", "track": "rgba(255, 143, 184, 0.24)", "lock": "#FF98BE", "lockHole": "rgba(58, 14, 34, 0.88)", "float": "#FFE9F1", "floatBg": "rgba(58, 14, 34, 0.88)", "alert": "#FFFFFF", "alertFill": "#FFFFFF", "alertTrack": "rgba(0, 0, 0, 0.22)"}
    },
    neon: {
      bg: "rgba(4, 4, 16, 0.82)", text: "#FFFFFF", accent: "#00F0FF", font: "BioRhyme",
      fillFrom: "#FF2BD6", fillTo: "#00F0FF", alarm: "#FF3366",
      parts: {"title": "#FFFFFF", "timer": "#FFFFFF", "readout": "#FFFFFF", "note": "#FFFFFF", "border": "#00F0FF", "track": "rgba(0, 240, 255, 0.2)", "lock": "#00F0FF", "lockHole": "rgba(4, 4, 16, 0.92)", "float": "#FFFFFF", "floatBg": "rgba(4, 4, 16, 0.92)", "alert": "#FFFFFF", "alertFill": "#FFFFFF", "alertTrack": "rgba(0, 0, 0, 0.22)"}
    },
    cosycabin: {
      bg: "#F5ECD6", text: "#57442E", accent: "#7C6142", font: "Chicle",
      fillFrom: "#E2C79B", fillTo: "#7C6142", alarm: "#C05746",
      parts: {"title": "#57442E", "timer": "#57442E", "readout": "#57442E", "note": "#57442E", "border": "#7C6142", "track": "rgba(0, 0, 0, 0.11)", "lock": "#7C6142", "lockHole": "#F5ECD6", "float": "#57442E", "floatBg": "#F5ECD6", "alert": "#FFFFFF", "alertFill": "#FFFFFF", "alertTrack": "rgba(0, 0, 0, 0.22)"}
    },
    pastel: {
      bg: "#FFF6E9", text: "#6B4F3A", accent: "#BF684C", font: "Baloo 2",
      fillFrom: "#FFD1A9", fillTo: "#FF8A65", alarm: "#F4587A",
      parts: {"title": "#6B4F3A", "timer": "#6B4F3A", "readout": "#6B4F3A", "note": "#6B4F3A", "border": "#BF684C", "track": "rgba(0, 0, 0, 0.11)", "lock": "#BF684C", "lockHole": "#FFF6E9", "float": "#6B4F3A", "floatBg": "#FFF6E9", "alert": "#FFFFFF", "alertFill": "#FFFFFF", "alertTrack": "rgba(0, 0, 0, 0.22)"}
    },
    celestial: {
      bg: "#2E1A47", text: "#F3ECFF", accent: "#E8C06B", font: "Cinzel",
      fillFrom: "#8E7CC3", fillTo: "#E8C06B", alarm: "#B5495B",
      parts: {"title": "#F3ECFF", "timer": "#F3ECFF", "readout": "#F3ECFF", "note": "#F3ECFF", "border": "#E8C06B", "track": "rgba(255, 255, 255, 0.18)", "lock": "#E8C06B", "lockHole": "#2E1A47", "float": "#F3ECFF", "floatBg": "#2E1A47", "alert": "#FFFFFF", "alertFill": "#FFFFFF", "alertTrack": "rgba(0, 0, 0, 0.22)"}
    },
    pastelgoth: {
      bg: "#3A3340", text: "#F2E9F0", accent: "#C8B6E2", font: "Quicksand",
      fillFrom: "#D9A7C7", fillTo: "#C8B6E2", alarm: "#C96A8E",
      parts: {"title": "#F2E9F0", "timer": "#F2E9F0", "readout": "#F2E9F0", "note": "#F2E9F0", "border": "#C8B6E2", "track": "rgba(255, 255, 255, 0.18)", "lock": "#C8B6E2", "lockHole": "#3A3340", "float": "#F2E9F0", "floatBg": "#3A3340", "alert": "#FFFFFF", "alertFill": "#FFFFFF", "alertTrack": "rgba(0, 0, 0, 0.22)"}
    },
    pastelpink: {
      bg: "#FFE3EC", text: "#6A2E4B", accent: "#BF5179", font: "Fredoka",
      fillFrom: "#F7A8C6", fillTo: "#E0679A", alarm: "#D6456F",
      parts: {"title": "#6A2E4B", "timer": "#6A2E4B", "readout": "#6A2E4B", "note": "#6A2E4B", "border": "#BF5179", "track": "rgba(106, 46, 75, 0.14)", "lock": "#BF5179", "lockHole": "#FFE3EC", "float": "#6A2E4B", "floatBg": "#FFE3EC", "alert": "#FFFFFF", "alertFill": "#FFFFFF", "alertTrack": "rgba(0, 0, 0, 0.22)"}
    },
    pastelsage: {
      bg: "#DEEBD8", text: "#2B4636", accent: "#4A7A5A", font: "Fredoka",
      fillFrom: "#B3D3B8", fillTo: "#6FA283", alarm: "#C5533F",
      parts: {"title": "#2B4636", "timer": "#2B4636", "readout": "#2B4636", "note": "#2B4636", "border": "#4A7A5A", "track": "rgba(43, 70, 54, 0.14)", "lock": "#4A7A5A", "lockHole": "#DEEBD8", "float": "#2B4636", "floatBg": "#DEEBD8", "alert": "#FFFFFF", "alertFill": "#FFFFFF", "alertTrack": "rgba(0, 0, 0, 0.22)"}
    },
    faegreen: {
      bg: "#2C4A36", text: "#EEF5DA", accent: "#C9E265", font: "Almendra",
      fillFrom: "#8FB84E", fillTo: "#D7EE7A", alarm: "#E0805A",
      parts: {"title": "#EEF5DA", "timer": "#EEF5DA", "readout": "#EEF5DA", "note": "#EEF5DA", "border": "#C9E265", "track": "rgba(238, 245, 218, 0.2)", "lock": "#C9E265", "lockHole": "#2C4A36", "float": "#EEF5DA", "floatBg": "#2C4A36", "alert": "#FFFFFF", "alertFill": "#FFFFFF", "alertTrack": "rgba(0, 0, 0, 0.22)"}
    },
    pride: {
      bg: "rgba(194, 168, 154, 0.9)", text: "#1A1426", accent: "#1A1426", font: "Fredoka",
      bgimg: "linear-gradient(rgba(255, 255, 255, 0.45), rgba(255, 255, 255, 0.45)), linear-gradient(135deg, #E50000, #FF8D00, #FFEE00, #028121, #004CFF, #770088)",
      flag: ["#E50000", "#FF8D00", "#FFEE00", "#028121", "#004CFF", "#770088"],
      fillFrom: "#E50000", fillTo: "#004CFF", alarm: "#B3123A",
      parts: {"title": "#1A1426", "timer": "#1A1426", "readout": "#1A1426", "note": "#1A1426", "border": "#1A1426", "track": "rgba(26, 20, 38, 0.34)", "lock": "#1A1426", "lockHole": "rgba(194, 168, 154, 0.96)", "float": "#1A1426", "floatBg": "rgba(194, 168, 154, 0.96)", "alert": "#FFFFFF", "alertFill": "#FFFFFF", "alertTrack": "rgba(0, 0, 0, 0.22)"}
    },
    trans: {
      bg: "rgba(185, 201, 225, 0.9)", text: "#1A1426", accent: "#1A1426", font: "Fredoka",
      bgimg: "linear-gradient(135deg, #5BCEFA, #F5A9B8, #FFFFFF, #F5A9B8, #5BCEFA)",
      flag: ["#5BCEFA", "#F5A9B8", "#FFFFFF", "#F5A9B8", "#5BCEFA"],
      fillFrom: "#5BCEFA", fillTo: "#F5A9B8", alarm: "#B3123A",
      parts: {"title": "#1A1426", "timer": "#1A1426", "readout": "#1A1426", "note": "#1A1426", "border": "#1A1426", "track": "rgba(26, 20, 38, 0.34)", "lock": "#1A1426", "lockHole": "rgba(185, 201, 225, 0.96)", "float": "#1A1426", "floatBg": "rgba(185, 201, 225, 0.96)", "alert": "#FFFFFF", "alertFill": "#FFFFFF", "alertTrack": "rgba(0, 0, 0, 0.22)"}
    },
    bi: {
      bg: "rgba(117, 39, 142, 0.9)", text: "#FFFFFF", accent: "#FFFFFF", font: "Fredoka",
      bgimg: "linear-gradient(135deg, #D60270, #D60270, #9B4F96, #0038A8, #0038A8)",
      flag: ["#D60270", "#D60270", "#9B4F96", "#0038A8", "#0038A8"],
      fillFrom: "#D60270", fillTo: "#0038A8", alarm: "#FF6B6B",
      parts: {"title": "#FFFFFF", "timer": "#FFFFFF", "readout": "#FFFFFF", "note": "#FFFFFF", "border": "#FFFFFF", "track": "rgba(255, 255, 255, 0.24)", "lock": "#FFFFFF", "lockHole": "rgba(117, 39, 142, 0.96)", "float": "#FFFFFF", "floatBg": "rgba(117, 39, 142, 0.96)", "alert": "#FFFFFF", "alertFill": "#FFFFFF", "alertTrack": "rgba(0, 0, 0, 0.22)"}
    },
    pan: {
      bg: "rgba(181, 142, 132, 0.9)", text: "#1A1426", accent: "#1A1426", font: "Fredoka",
      bgimg: "linear-gradient(135deg, #FF218C, #FFD800, #21B1FF)",
      flag: ["#FF218C", "#FFD800", "#21B1FF"],
      fillFrom: "#FF218C", fillTo: "#21B1FF", alarm: "#B3123A",
      parts: {"title": "#1A1426", "timer": "#1A1426", "readout": "#1A1426", "note": "#1A1426", "border": "#1A1426", "track": "rgba(26, 20, 38, 0.34)", "lock": "#1A1426", "lockHole": "rgba(181, 142, 132, 0.96)", "float": "#1A1426", "floatBg": "rgba(181, 142, 132, 0.96)", "alert": "#FFFFFF", "alertFill": "#FFFFFF", "alertTrack": "rgba(0, 0, 0, 0.22)"}
    },
    enby: {
      bg: "rgba(212, 202, 192, 0.9)", text: "#1A1426", accent: "#2D2D2D", font: "Fredoka",
      bgimg: "linear-gradient(rgba(255, 255, 255, 0.45), rgba(255, 255, 255, 0.45)), linear-gradient(135deg, #FFF433, #FFFFFF, #9B59D0, #2D2D2D)",
      flag: ["#FFF433", "#FFFFFF", "#9B59D0", "#2D2D2D"],
      fillFrom: "#FFF433", fillTo: "#9B59D0", alarm: "#B3123A",
      parts: {"title": "#1A1426", "timer": "#1A1426", "readout": "#1A1426", "note": "#1A1426", "border": "#2D2D2D", "track": "rgba(26, 20, 38, 0.34)", "lock": "#2D2D2D", "lockHole": "rgba(212, 202, 192, 0.96)", "float": "#1A1426", "floatBg": "rgba(212, 202, 192, 0.96)", "alert": "#FFFFFF", "alertFill": "#FFFFFF", "alertTrack": "rgba(0, 0, 0, 0.22)"}
    },
    lesbian: {
      bg: "rgba(232, 167, 169, 0.9)", text: "#1A1426", accent: "#1A1426", font: "Fredoka",
      bgimg: "linear-gradient(rgba(255, 255, 255, 0.40), rgba(255, 255, 255, 0.40)), linear-gradient(135deg, #D52D00, #EF7627, #FF9A56, #FFFFFF, #D162A4, #B55690, #A30262)",
      flag: ["#D52D00", "#EF7627", "#FF9A56", "#FFFFFF", "#D162A4", "#B55690", "#A30262"],
      fillFrom: "#D52D00", fillTo: "#A30262", alarm: "#B3123A",
      parts: {"title": "#1A1426", "timer": "#1A1426", "readout": "#1A1426", "note": "#1A1426", "border": "#1A1426", "track": "rgba(26, 20, 38, 0.34)", "lock": "#1A1426", "lockHole": "rgba(232, 167, 169, 0.96)", "float": "#1A1426", "floatBg": "rgba(232, 167, 169, 0.96)", "alert": "#FFFFFF", "alertFill": "#FFFFFF", "alertTrack": "rgba(0, 0, 0, 0.22)"}
    },
    ace: {
      bg: "rgba(202, 187, 202, 0.9)", text: "#1A1426", accent: "#000000", font: "Fredoka",
      bgimg: "linear-gradient(rgba(255, 255, 255, 0.55), rgba(255, 255, 255, 0.55)), linear-gradient(135deg, #000000, #A3A3A3, #FFFFFF, #800080)",
      flag: ["#000000", "#A3A3A3", "#FFFFFF", "#800080"],
      fillFrom: "#A3A3A3", fillTo: "#800080", alarm: "#B3123A",
      parts: {"title": "#1A1426", "timer": "#1A1426", "readout": "#1A1426", "note": "#1A1426", "border": "#000000", "track": "rgba(26, 20, 38, 0.34)", "lock": "#000000", "lockHole": "rgba(202, 187, 202, 0.96)", "float": "#1A1426", "floatBg": "rgba(202, 187, 202, 0.96)", "alert": "#FFFFFF", "alertFill": "#FFFFFF", "alertTrack": "rgba(0, 0, 0, 0.22)"}
    }
  };
  var BASE = PRESETS.glass;

  // ---- runtime state ----
  var cfg = {};
  var el = {};

  var fill = 0;              // how full the bar is, in the same units as capacity
  var phase = "filling";     // "filling" | "pending" | "reset"
  var lockUntil = 0;         // wall clock ms; only meaningful while filling
  var nopeUntil = 0;         // wall clock ms; the ninety seconds to save the run
  var resetUntil = 0;        // wall clock ms; how long the reset banner stays up
  var nopePool = 0;          // everything chipped in to save the run, in bar units
  var nopeRedeems = 0;       // Save the Run redeems this window, five of which cancel it outright
  var subGraceUntil = 0;     // wall clock ms; subs do not count towards a save until then
  var lockBreakPool = 0;     // subs piled up against the current lock
  var resetBank = 0;         // arrived while the reset banner was up, owed to the next bar
  var overkill = false;      // this reset was bought outright and cannot be noped
  var cosplay = false;       // showing the joke banner in place of an outright reset
  var cosplayResumeFill = 0; // what the bar had before the banner, restored once it clears
  var ender = "";            // whoever ended it outright, for the note under the bar
  var pausedAt = 0;          // wall clock ms when !rage hide stopped time; 0 means on
  var resetCount = 0;        // successful resets so far, which is what makes each bar bigger

  var saveTimer = null;
  var floatTimer = null;
  var floatQueue = [];
  var floatBusy = false;
  var tickTimer = null;
  var loadToken = 0;

  function title(v) {
    return str(v, "").toLowerCase().trim();
  }
  function nowMs() {
    return (typeof Date !== "undefined" && Date.now) ? Date.now() : 0;
  }
  /* The clock the bar lives by. While the bar is switched off, time stands still
     at the moment it went off, so a lock or a nope window left running when the
     stream ended is still exactly where it was when the next one starts. Real
     time is only used for things that are about real time, like
     spotting a second copy of the widget. */
  function clockNow() {
    return pausedAt || nowMs();
  }

  // Fills {who}, {n} and {total} in a wording template.
  function tpl(text, vars) {
    return String(text).replace(/\{(who|n|total)\}/g, function (m, k) {
      return vars && vars[k] !== undefined ? vars[k] : m;
    });
  }

  function readConfig(f) {
    f = f || {};
    cfg = {
      decor: readDecor(f),
      view: /^(dial|tower|kettle)$/.test(String(f.view || "")) ? String(f.view) : "standard",
      // The first bar, in points. Every bar after it grows by capacityGrowth.
      capacity: Math.max(1, num(f.capacity, 100)),
      capacityGrowth: Math.max(1, num(f.capacityGrowth, 1.5)),
      subTier1: num(f.subTier1, 5),
      subTier2: num(f.subTier2, 7),
      subTier3: num(f.subTier3, 20),
      bitsPer100: num(f.bitsPer100, 2),
      // Direct donations, in whatever currency the channel takes them in. This is
      // how much counts as one tier 1 sub's worth, so twenty of them, or fifty, fill the first bar.
      tipPerSub: Math.max(0.01, num(f.tipPerSub, 2.5)),
      currencySymbol: txt(f.currencySymbol, "£"),
      fillRewardTitle: title(f.fillRewardTitle),
      pushBackRewardTitle: title(f.pushBackRewardTitle),
      // Zero switches the reward off. It grows with the bar, like the cost of a save.
      pushBackAmount: Math.max(0, num(f.pushBackAmount, 10)),
      fillRewardAmount: num(f.fillRewardAmount, 5),

      lockRewardTitle: title(f.lockRewardTitle),
      pointsPerLockedMinute: Math.max(1, num(f.pointsPerLockedMinute, 2000)),
      lockMinMinutes: Math.max(0.25, num(f.lockMinMinutes, 0.5)),
      lockMaxMinutes: Math.max(0.25, num(f.lockMaxMinutes, 15)),
      lockMaxTotalMinutes: Math.max(0.25, num(f.lockMaxTotalMinutes, 30)),
      manualLockMinutes: Math.max(0.25, num(f.manualLockMinutes, 5)),
      // In the same units as the bar, so a tier 3 counts double and a gift of
      // five breaks a lock in one go. Zero means a lock cannot be broken at all.
      lockBreakSubs: Math.max(0, num(f.lockBreakSubs, 25)),

      cmd: title(f.command) || "!rage",
      whoCanManage: str(f.whoCanManage, "mods"),

      nopeRewardTitle: title(f.nopeRewardTitle),
      /* The save is counted in the same units as the bar, so five means five subs'
         worth of anything at all: subs at their tier, bits at the same rate they
         fill the bar, and channel points converted at the rate below. Keeping one
         unit for the whole widget is what lets the line under the bar say "3 / 5
         to save" and have that mean something to everybody watching. */
      nopeTargetSubs: Math.max(1, num(f.nopeTargetSubs, 25)),
      nopePointsPerSub: Math.max(1, num(f.nopePointsPerSub, 2000)),
      // Zero switches the flat cancel off, leaving only the pot.
      nopeRedeemsToSave: Math.max(0, Math.floor(num(f.nopeRedeemsToSave, 5))),
      // Off makes Save the Run redeems the only way to save a run.
      moneySavesRun: bool(f.moneySavesRun, true),
      /* What the Save the Run reward costs on Twitch. The widget only ever learns a
         reward's price when somebody redeems it, so this is what lets the line under
         the bar say how many channel points are left to spend. Zero hides the figure. */
      saveRewardCost: Math.max(0, num(f.saveRewardCost, 10000)),
      // Zero switches the grace period off.
      saveGraceSeconds: Math.max(0, num(f.saveGraceSeconds, 10)),
      nopeSeconds: Math.max(5, num(f.nopeSeconds, 90)),
      resetHoldSeconds: Math.max(1, num(f.resetHoldSeconds, 10)),
      // Zero switches the extra time off.
      saveExtendSeconds: Math.max(0, num(f.saveExtendSeconds, 5)),
      // Zero switches the outright reset off entirely, so it does not make every
      // contribution an outright reset.
      overkillSubs: Math.max(0, num(f.overkillSubs, 500)),

      label: str(f.label, "THE BAR"),
      pendingTitle: str(f.pendingTitle, "SAVE THE RUN"),
      resetTitle: str(f.resetTitle, "Time to reset!"),
      overkillTitle: str(f.overkillTitle, "NO SAVING THIS ONE"),
      // On, a contribution big enough to end the run outright no longer does: it is
      // just an ordinary contribution with a joke acknowledging how big it was.
      overkillCosplay: bool(f.overkillCosplay, false),
      cosplayTitle: str(f.cosplayTitle, "You didn't get over it, time to cosplay"),
      manualStep: num(f.manualStep, 10),
      dreadFrom: Math.max(0, num(f.dreadFrom, 25)),

      enableSounds: bool(f.enableSounds, true),
      fullSound: str(f.fullSound, ""),
      fullVolume: clamp(num(f.fullVolume, 70), 0, 100) / 100,
      savedSound: str(f.savedSound, ""),
      savedVolume: clamp(num(f.savedVolume, 60), 0, 100) / 100,
      resetSound: str(f.resetSound, ""),
      resetVolume: clamp(num(f.resetVolume, 70), 0, 100) / 100,

      showFloat: bool(f.showFloat, true),
      fillBox: bool(f.fillBox, true),
      showLock: bool(f.showLock, true),
      hideWhenOff: bool(f.hideWhenOff, false),
      debug: bool(f.debug, true),

      themePreset: str(f.themePreset, "glass"),
      fontFamily: str(f.fontFamily, BASE.font),
      panelOpacity: clamp(num(f.panelOpacity, 0.55), 0, 1),
      usePanelOpacity: bool(f.usePanelOpacity, false),
      colors: {
        bg: str(f.colorPanel, "#000000"),
        blend: bool(f.usePanelGradient, false) ? str(f.panelGradient, "") : "",
        sway: bool(f.panelGradientSway, false) && bool(f.animate, true),
        text: str(f.cText, "#FFFFFF"),
        accent: str(f.cAccent, "#FFFFFF"),
        fillFrom: str(f.colorFillFrom, "#D9D9D9"),
        fillTo: str(f.colorFillTo, "#FFFFFF"),
        alarm: str(f.colorAlarm, "#D64545")
      },
      // Colours of the individual parts, used when the preset is Custom.
      parts: {
        title: str(f.colorTitle, "#FFFFFF"), timer: str(f.colorTimer, "#FFFFFF"),
        readout: str(f.colorReadout, "#FFFFFF"), note: str(f.colorNote, "#FFFFFF"),
        border: str(f.colorBorder, "#FFFFFF"), track: str(f.cTrack, "#FFFFFF"),
        lock: str(f.colorLock, "#FFFFFF"), lockHole: str(f.colorLockHole, "#111111"),
        float: str(f.colorFloat, "#FFFFFF"), floatBg: str(f.colorFloatBg, "#000000"),
        alert: str(f.colorAlert, "#FFFFFF"), alertFill: str(f.colorAlertFill, "#FFFFFF")
      },
      look: {
        radius: clamp(num(f.radius, 6), 0, 50), padV: clamp(num(f.paddingV, 5), 0, 40), padH: clamp(num(f.paddingH, 6), 0, 40),
        gap: clamp(num(f.gap, 2.5), 0, 20), tilt: clamp(num(f.tilt, 0), -20, 20), borderW: Math.max(0, num(f.borderWidth, 0)), frame: bool(f.outerFrame, true),
        shadow: bool(f.shadow, false), textShadow: bool(f.textShadow, false), tail: bool(f.showTail, false),
        trackHeight: clamp(num(f.trackHeight, 11), 3, 40), trackOpacity: clamp(num(f.trackOpacity, 0.2), 0, 1),
        titleScale: clamp(num(f.titleScale, 1), 0.4, 3), titleWeight: str(f.titleWeight, "800"),
        titleSpacing: clamp(num(f.titleSpacing, 0.06), 0, 0.5), titleUpper: bool(f.titleUppercase, true),
        timerScale: clamp(num(f.timerScale, 1), 0.4, 3), timerWeight: str(f.timerWeight, "700"),
        readoutScale: clamp(num(f.readoutScale, 1), 0.4, 3), readoutWeight: str(f.readoutWeight, "700"),
        readoutOpacity: clamp(num(f.readoutOpacity, 0.85), 0, 1),
        noteScale: clamp(num(f.noteScale, 1), 0.4, 3), noteWeight: str(f.noteWeight, "700"),
        noteOpacity: clamp(num(f.noteOpacity, 0.95), 0, 1),
        floatScale: clamp(num(f.floatScale, 1), 0.4, 3), floatWeight: str(f.floatWeight, "700"),
        lockedOpacity: clamp(num(f.lockedOpacity, 0.6), 0, 1), offOpacity: clamp(num(f.offOpacity, 0.55), 0, 1),
        popScale: clamp(num(f.popScale, 1.04), 1, 2),
        animate: bool(f.animate, true), fillMs: clamp(num(f.fillSeconds, 0.55), 0, 5),
        popMs: clamp(num(f.popSeconds, 0.42), 0.1, 3), floatMs: clamp(num(f.floatSeconds, 1.6), 0.3, 10),
        dreadMs: clamp(num(f.dreadSeconds, 2.2), 0.4, 10), panicMs: clamp(num(f.panicSeconds, 0.8), 0.2, 5),
        refuseMs: clamp(num(f.refuseSeconds, 0.42), 0.1, 3)
      },
      words: {
        sub: str(f.subWord, "sub"), subs: str(f.subsWord, "subs"), bits: str(f.bitsWord, "bits"),
        toGo: txt(f.toGoText, "to go"), toBreak: txt(f.toBreakText, "to break"), toSave: txt(f.toSaveText, "to save"),
        off: txt(f.offNote, "switched off"), endedBy: str(f.endedByText, "ended by {who}"),
        redeem: str(f.redeemWord, "redeem"), redeems: str(f.redeemsWord, "redeems"), points: str(f.pointsWord, "points"),
        seconds: txt(f.secondsSuffix, "s"),
        readoutBar: str(f.readoutBarText, "{n} / {total}"), readoutRedeems: str(f.readoutRedeemsText, "{n} / {total} redeems"),
        readoutPoints: str(f.readoutPointsText, "{n} / {total} points"),
        banked: txt(f.bankedText, "banked"),
        lockBrokenBy: str(f.lockBrokenByText, "LOCK BROKEN BY {who}"), lockBroken: str(f.lockBrokenText, "LOCK BROKEN"),
        lockedBy: str(f.lockedByText, "LOCKED BY {who}"), locked: str(f.lockedText, "LOCKED"),
        savedBy: str(f.savedByText, "SAVED BY {who}"), saved: str(f.savedText, "SAVED")
      },
      addSound: str(f.addSound, ""), addVolume: clamp(num(f.addVolume, 40), 0, 100) / 100,
      lockSound: str(f.lockSound, ""), lockVolume: clamp(num(f.lockVolume, 60), 0, 100) / 100,
      breakSound: str(f.breakSound, ""), breakVolume: clamp(num(f.breakVolume, 60), 0, 100) / 100
    };
    // A maximum lock shorter than the minimum would swallow every lock
    // chat bought, so the larger of the two wins, whatever order the fields are in.
    if (cfg.lockMaxMinutes < cfg.lockMinMinutes) cfg.lockMaxMinutes = cfg.lockMinMinutes;
    if (cfg.lockMaxTotalMinutes < cfg.lockMaxMinutes) cfg.lockMaxTotalMinutes = cfg.lockMaxMinutes;
  }

  function debugLog(what, payload) {
    if (!cfg.debug || typeof console === "undefined" || !console.log) return;
    // So a surprising payload on a real stream can be read straight from the
    // browser-source console, instead of being guessed at from the outside. This
    // matters most for channel points, whose shape is not documented anywhere.
    try { console.log("[rage-bar] " + what, JSON.stringify(payload)); }
    catch (e) { console.log("[rage-bar] " + what, payload); }
  }

  // ---------------------------------------------------------------------------
  // Theme
  // ---------------------------------------------------------------------------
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
  function resolvedTheme() {
    if (cfg.themePreset === "custom") {
      var q = cfg.parts;
      return {
        bgimg: panelBlend(cfg.colors.blend, cfg.panelOpacity, cfg.colors.sway),
        bg: rgba(cfg.colors.bg, cfg.panelOpacity), text: cfg.colors.text, accent: cfg.colors.accent,
        fillFrom: cfg.colors.fillFrom, fillTo: cfg.colors.fillTo,
        alarm: cfg.colors.alarm, font: cfg.fontFamily,
        parts: {
          title: q.title, timer: q.timer, readout: q.readout, note: q.note, border: q.border,
          track: rgba(q.track, cfg.look.trackOpacity), lock: q.lock, lockHole: q.lockHole,
          float: q.float, floatBg: rgba(q.floatBg, cfg.panelOpacity), alert: q.alert, alertFill: q.alertFill,
          alertTrack: "rgba(0, 0, 0, 0.22)"
        }
      };
    }
    var p = PRESETS[cfg.themePreset] || BASE;
    // A preset that does not name every part colours it from its own three tones.
    var parts = {
      title: p.text, timer: p.text, readout: p.text, note: p.text, border: p.accent,
      track: "rgba(0, 0, 0, 0.11)", lock: p.accent, lockHole: p.bg, float: p.bg, floatBg: p.accent,
      alert: p.bg, alertFill: p.bg, alertTrack: "rgba(0, 0, 0, 0.22)"
    };
    var over = p.parts || {};
    Object.keys(over).forEach(function (k) { parts[k] = over[k]; });
    var solid = cfg.usePanelOpacity ? cfg.panelOpacity : null;
    if (solid !== null) parts.floatBg = colorAt(parts.floatBg, solid);
    return {
      bg: solid === null ? p.bg : colorAt(p.bg, solid), text: p.text, accent: p.accent,
      fillFrom: p.fillFrom, fillTo: p.fillTo, alarm: p.alarm, font: p.font, parts: parts,
      bgimg: solid === null || !p.bgimg ? (p.bgimg || "") : fadeImage(p.bgimg, solid),
      flag: p.flag || null
    };
  }

  // A flag is a list of stripes, top to bottom. A bar can wear it as horizontal bands.
  function flagGradient(stripes) {
    var n = stripes.length, parts = [];
    for (var i = 0; i < n; i++) parts.push(stripes[i] + " " + (i * 100 / n) + "% " + ((i + 1) * 100 / n) + "%");
    return "linear-gradient(180deg, " + parts.join(", ") + ")";
  }

  function applyTheme() {
    var t = resolvedTheme();
    var root = el.app;
    if (!root) return;
    if (root.classList) root.classList[cfg.fillBox ? "add" : "remove"]("fill");
    root.style.setProperty("--bg", t.bg);
    root.style.setProperty("--bg-img", t.bgimg || "none");
    swayPanels(t.bgimg);
    root.style.setProperty("--text", t.text);
    root.style.setProperty("--accent", t.accent);
    // A flag preset fills the bar with the stripes of its flag, outlined so a pale one keeps its edge.
    root.style.setProperty("--flag-fill", t.flag ? flagGradient(t.flag) : "");
    root.style.setProperty("--flag-edge", t.flag ? "inset 0 0 0 1px rgba(20, 16, 38, 0.38)" : "none");
    root.style.setProperty("--fill-from", t.fillFrom);
    root.style.setProperty("--fill-to", t.fillTo);
    root.style.setProperty("--alarm", t.alarm);
    root.style.setProperty("--font", '"' + t.font + '", "Baloo 2", "Segoe UI", sans-serif');

    var P = t.parts, L = cfg.look;
    var set = function (k, v) { root.style.setProperty(k, v); };
    set("--c-title", P.title); set("--c-timer", P.timer); set("--c-readout", P.readout); set("--c-note", P.note);
    // The outer frame is a border in the accent colour; with it off, the outline is what the settings describe, if anything.
    var flagged = L.frame && t.flag;
    set("--frame-img", flagged ? flagGradient(t.flag) : "none");
    set("--c-border", L.frame ? (flagged ? "transparent" : t.accent) : P.border); set("--c-track", P.track); set("--c-lock", P.lock); set("--c-lock-hole", P.lockHole);
    set("--c-float", P.float); set("--c-float-bg", P.floatBg);
    set("--c-alert", P.alert); set("--c-alert-fill", P.alertFill); set("--c-alert-track", P.alertTrack);
    set("--radius-pct", String(L.radius)); set("--pad-v", String(L.padV)); set("--pad-h", String(L.padH));
    set("--gap", String(L.gap)); set("--tilt", L.tilt + "deg"); set("--border-w", (L.borderW > 0 ? L.borderW + "px" : (L.frame ? "max(2px, 0.6cqw)" : "0px")));
    set("--shadow", L.shadow ? "0 3cqmin 8cqmin rgba(0, 0, 0, 0.28)" : "none");
    set("--text-shadow", L.textShadow ? "0 0.06em 0.18em rgba(0, 0, 0, 0.55)" : "none");
    set("--tail-display", L.tail ? "block" : "none");
    set("--track-h", String(L.trackHeight));
    set("--title-scale", String(L.titleScale)); set("--title-w", L.titleWeight);
    set("--title-spacing", L.titleSpacing + "em"); set("--title-case", L.titleUpper ? "uppercase" : "none");
    set("--timer-scale", String(L.timerScale)); set("--timer-w", L.timerWeight);
    set("--readout-scale", String(L.readoutScale)); set("--readout-w", L.readoutWeight); set("--readout-opacity", String(L.readoutOpacity));
    set("--note-scale", String(L.noteScale)); set("--note-w", L.noteWeight); set("--note-opacity", String(L.noteOpacity));
    set("--float-scale", String(L.floatScale)); set("--float-w", L.floatWeight);
    set("--locked-opacity", String(L.lockedOpacity)); set("--off-opacity", String(L.offOpacity));
    set("--pop-scale", String(L.popScale));
    set("--fill-s", L.fillMs + "s"); set("--pop-s", L.popMs + "s"); set("--float-s", L.floatMs + "s");
    set("--dread-s", L.dreadMs + "s"); set("--panic-s", L.panicMs + "s"); set("--refuse-s", L.refuseMs + "s");
    if (L.animate) root.classList.remove("no-motion");
    else root.classList.add("no-motion");
    // Inside the StreamElements frame the page has no height of its own, so "100% of the box" came out as "as tall as the card".
    // The frame's viewport is the box, so inside a frame it is used. Outside one (the dev page, which draws the widget in a box of
    // its own) the box it was given is kept.
    var framed = false;
    try { framed = window.self !== window.top; } catch (e) { framed = true; }
    if (framed) {
      root.style.height = "100vh";
      root.style.minHeight = "100vh";
      if (document.body && document.body.style) { document.body.style.margin = "0"; document.body.style.overflow = "hidden"; }
      if (document.documentElement && document.documentElement.style) document.documentElement.style.overflow = "hidden";
    }

    applyDecor(cfg.decor, el.card, t.flag || [t.accent], L.animate, t.text);
    document.body.style.background = "transparent";
    loadFont(t.font);
  }

  // BioRhyme is a variable font, so ask for its whole weight range and every
  // boldness the settings offer is drawn for real. Other families are requested
  // plainly because single-weight ones (such as Chicle) reject a weight axis.
  var FONT_WEIGHTS = { "BioRhyme": ":wght@200..800" };

  function loadFont(name) {
    if (!name) return;
    var id = "rage-font-link";
    // Single-weight families (e.g. Chicle) reject a weight axis on the css2 API,
    // so request the family plainly and let the browser faux-bold as needed.
    var href = "https://fonts.googleapis.com/css2?family=" +
      encodeURIComponent(name).replace(/%20/g, "+") + (FONT_WEIGHTS[name] || "") + "&display=swap";
    var link = document.getElementById(id);
    if (!link) {
      link = document.createElement("link");
      link.id = id;
      link.rel = "stylesheet";
      document.head.appendChild(link);
    }
    if (link.href !== href) link.href = href;
  }

  // ---------------------------------------------------------------------------
  // Sounds
  // ---------------------------------------------------------------------------
  /* The streamer is playing a game that wants both hands and all of their
     attention, so they are not watching this. The bar filling is the one thing
     they cannot afford to miss and cannot see coming, and finding out because chat
     started shouting is a second or two later than is fair. */
  function playClip(url, vol) {
    if (!cfg.enableSounds || !url) return;
    try {
      var a = new Audio(url);
      a.volume = vol;
      var pr = a.play();
      if (pr && pr.catch) pr.catch(function () {});
    } catch (e) { /* no audio in this runtime, or the browser refused it */ }
  }

  // ---------------------------------------------------------------------------
  // Persistence
  // ---------------------------------------------------------------------------
  function hasStore() {
    return typeof SE_API !== "undefined" && SE_API && SE_API.store &&
      typeof SE_API.store.set === "function";
  }
  function saveState() {
    if (!hasStore()) return;
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(function () {
      try {
        SE_API.store.set(STORE_KEY, {
          fill: fill, phase: phase, lockUntil: lockUntil,
          nopeUntil: nopeUntil, resetUntil: resetUntil,
          nopePool: nopePool, nopeRedeems: nopeRedeems,
          lockBreakPool: lockBreakPool, resetBank: resetBank,
          pausedAt: pausedAt, resetCount: resetCount,
          overkill: overkill, cosplay: cosplay, cosplayResumeFill: cosplayResumeFill, ender: ender,
          instance: INSTANCE, writtenAt: nowMs()
        });
      } catch (e) { /* store is best-effort */ }
    }, 300);
  }

  /* Handed back, not installed, the way the voting widget does it, so the
     caller can decide whether a save that was in flight is older than what is
     already on screen. The deadlines are absolute wall-clock times on purpose:
     that is what lets a browser source refresh in the middle of the panic pick up
     at the right second instead of restarting the countdown or losing it. */
  function restoreState(done) {
    if (!hasStore() || typeof SE_API.store.get !== "function") { done(null); return; }
    try {
      Promise.resolve(SE_API.store.get(STORE_KEY)).then(function (saved) {
        if (!saved || typeof saved !== "object" || typeof saved.fill !== "number") {
          done(null);
          return;
        }
        done({
          fill: Math.max(0, saved.fill),
          phase: (saved.phase === "pending" || saved.phase === "reset") ? saved.phase : "filling",
          lockUntil: typeof saved.lockUntil === "number" ? saved.lockUntil : 0,
          nopeUntil: typeof saved.nopeUntil === "number" ? saved.nopeUntil : 0,
          resetUntil: typeof saved.resetUntil === "number" ? saved.resetUntil : 0,
          // Saves written before the pool existed simply have nobody chipped in yet.
          nopePool: typeof saved.nopePool === "number" ? Math.max(0, saved.nopePool) : 0,
          nopeRedeems: typeof saved.nopeRedeems === "number" ? Math.max(0, Math.floor(saved.nopeRedeems)) : 0,
          lockBreakPool: typeof saved.lockBreakPool === "number" ? Math.max(0, saved.lockBreakPool) : 0,
          resetBank: typeof saved.resetBank === "number" ? Math.max(0, saved.resetBank) : 0,
          pausedAt: typeof saved.pausedAt === "number" ? Math.max(0, saved.pausedAt) : 0,
          // Saves from before the bars grew are simply on their first bar.
          resetCount: typeof saved.resetCount === "number" ? Math.max(0, Math.floor(saved.resetCount)) : 0,
          instance: typeof saved.instance === "string" ? saved.instance : "",
          writtenAt: typeof saved.writtenAt === "number" ? saved.writtenAt : 0,
          overkill: saved.overkill === true,
          cosplay: saved.cosplay === true,
          cosplayResumeFill: typeof saved.cosplayResumeFill === "number" ? Math.max(0, saved.cosplayResumeFill) : 0,
          ender: typeof saved.ender === "string" ? saved.ender : ""
        });
      }).catch(function () { done(null); });
    } catch (e) { done(null); }
  }

  /* Coming back from a refresh, a deadline that has already passed has to be
     resolved before anything is drawn, or the bar shows a countdown at zero.
     A nope window that lapsed while the browser source was actually open should
     still show its reset, but one that lapsed because OBS was shut for twenty
     minutes should not: nobody wants to come back to a stale alarm. */
  function settleRestoredPhase() {
    var n = clockNow();
    if (phase === "pending" && n >= nopeUntil) {
      var missedBy = n - nopeUntil;
      nopeUntil = 0;
      if (missedBy <= cfg.resetHoldSeconds * 1000) {
        // Shut and reopened inside the banner: show whatever is left of it.
        nopePool = 0;
        nopeRedeems = 0;
        phase = "reset";
        resetUntil = n + (cfg.resetHoldSeconds * 1000 - missedBy);
      } else {
        /* Shut for longer than that, so the ninety seconds went by with nobody
           watching. The bar was full and full means something, so instead of
           emptying it and handing the streamer a run nobody paid for, it comes
           back full with a fresh window and whatever had already been chipped in.
           Chat gets their chance and the run gets resolved on stream, where it was
           always supposed to happen. A mod can wave it away with !bar reset. */
        phase = "pending";
        nopeUntil = n + cfg.nopeSeconds * 1000;
      }
    }
    if (phase === "reset" && n >= resetUntil) {
      phase = "filling";
      resetUntil = 0;
      if (cosplay) { fill = cosplayResumeFill; cosplay = false; ender = ""; }
      else { resetCount += 1; fill = 0; }
    }
    if (phase !== "filling") lockUntil = 0;
    if (!isLocked()) lockBreakPool = 0;
  }

  function canManage(roles) {
    if (roles.broadcaster) return true;
    return cfg.whoCanManage === "mods" && roles.mod;
  }

  /* "!rage lock 60" is a minute, not an hour. A bare number is seconds, which is the
     same reading the subathon timer uses, and anything else can be spelled out:
     90s, 5m, 1h, 1m30s. Nobody should have to remember which unit this particular
     widget decided on halfway through a tense climb. */
  function parseMinutes(rest, dflt) {
    var text = String(rest || "").trim().toLowerCase();
    if (!text) return dflt;
    if (/^\d+(\.\d+)?$/.test(text)) return num(text, 0) / 60;
    var parts = text.match(/\d+(?:\.\d+)?\s*[hms]/g);
    if (!parts) return dflt;
    var seconds = 0;
    for (var i = 0; i < parts.length; i++) {
      var n = num(parts[i], 0);
      var unit = parts[i].replace(/[^hms]/g, "");
      seconds += unit === "h" ? n * 3600 : (unit === "m" ? n * 60 : n);
    }
    return seconds > 0 ? seconds / 60 : dflt;
  }

  // ---------------------------------------------------------------------------
  // Counting what chat spends
  // ---------------------------------------------------------------------------
  /* How many subs a subscriber event actually represents. Reading this out of a
     StreamElements payload is fiddly, because a community gift arrives as several
     events and only one of them holds the real number. The shape is:
       - event.bulkGifted        the bomb announcement; event.amount is how many
                                 subs were gifted, which is the number we want.
       - event.isCommunityGift   one recipient inside that bomb, fired once each;
                                 its amount is a months/streak figure, NOT a count,
                                 so it must be skipped or the total balloons. This
                                 is exactly the "+170" a lifetime streak causes.
       - event.gifted (alone)    a single targeted gift, which is one sub.
       - anything else           a self-sub or a resub, which is one sub. Note it
                                 is one, not event.amount: on a resub that field
                                 is the month count, which is the same trap again
                                 wearing a different hat. */
  function subUnits(event) {
    if (bool(event.bulkGifted, false)) return Math.max(0, Math.round(num(event.amount, 0)));
    if (bool(event.isCommunityGift, false) || bool(event.playedAsCommunityGift, false)) return 0;
    return 1;
  }

  // Twitch sends the tier as "1000" / "2000" / "3000". Prime subs and anything
  // unrecognised fall through to tier one, which is the kind reading.
  function weightForTier(tier) {
    switch (parseInt(tier, 10)) {
      case 3000: return cfg.subTier3;
      case 2000: return cfg.subTier2;
      default: return cfg.subTier1;
    }
  }

  function nameOf(event) {
    // On a gift the person who spent the money is the sender, not the recipient.
    if (bool(event.gifted, false) || bool(event.bulkGifted, false)) {
      return str(event.sender, str(event.name, ""));
    }
    return str(event.name, "");
  }

  // ---------------------------------------------------------------------------
  // Channel point redemptions
  // ---------------------------------------------------------------------------
  /* Redemptions do not arrive with a listener of their own. StreamElements has
     never documented them for custom widgets (the official event reference still
     lists only follower/subscriber/cheer/tip/raid/message and friends), and the
     open request for it has no answer, so this is written against the shape a
     working community widget produces and confirmed on stream with debug on.
     The payload sits on the event as:
       event.type === "channelPoints"
       event.data  === { rewardId, title, cost, username, userInput, raw }
     with raw holding the whole Twitch redemption. Every read below falls through
     to raw, because the day SE changes the flat fields is the day this widget
     should keep working. */
  /* The first real redemption on a live channel did nothing, which is the thing
     this part of the widget was always most likely to get wrong, because
     StreamElements has never documented how a redemption reaches a custom
     widget. So recognising one is now deliberately generous: anything whose
     type or listener talks about channel points, redemptions or rewards is
     looked at, and the reward name is searched for wherever it happens to be in
     the payload. Being generous is safe here, because nothing happens unless the
     name found starts with one of the reward names in the Fields. */
  var KNOWN_LISTENERS = {
    "message": 1, "widget-button": 1, "subscriber-latest": 1, "cheer-latest": 1,
    "tip-latest": 1, "follower-latest": 1, "raid-latest": 1, "host-latest": 1,
    "kicks-latest": 1, "kvstore:update": 1, "bot:counter": 1, "delete-message": 1,
    "delete-messages": 1, "event:skip": 1, "alertService:toggleSound": 1
  };
  var LOOKS_LIKE_REDEMPTION = /channel.?points?|redemption|redeem|reward/i;
  function isRedemption(listener, event) {
    return LOOKS_LIKE_REDEMPTION.test(String((event && event.type) || "")) ||
      LOOKS_LIKE_REDEMPTION.test(String(listener || ""));
  }

  // Every string in the payload, the obvious places first, then one level into
  // anything nested, so an unfamiliar shape still has its reward name found.
  function candidateTitles(d) {
    var raw = d.raw || {};
    var red = raw.redemption || raw;
    var out = [d.title, (red.reward || {}).title, d.rewardTitle,
      typeof d.reward === "string" ? d.reward : (d.reward || {}).title,
      typeof d.redemption === "string" ? d.redemption : ((d.redemption || {}).reward || {}).title,
      d.item, d.message];
    var keys = Object.keys(d);
    for (var i = 0; i < keys.length; i++) {
      var v = d[keys[i]];
      if (typeof v === "string") out.push(v);
      else if (v && typeof v === "object") {
        var inner = Object.keys(v);
        for (var j = 0; j < inner.length; j++) {
          if (typeof v[inner[j]] === "string") out.push(v[inner[j]]);
        }
      }
    }
    return out.filter(function (t) { return typeof t === "string" && t.trim(); });
  }

  function readRedemption(event) {
    var d = (event && event.data) || {};
    var raw = d.raw || {};
    var red = raw.redemption || raw;
    var reward = red.reward || (d.reward && typeof d.reward === "object" ? d.reward : {});
    var user = red.user || {};
    var titles = candidateTitles(d);
    var wanted = [cfg.nopeRewardTitle, cfg.lockRewardTitle, cfg.fillRewardTitle, cfg.pushBackRewardTitle];
    var found = "";
    for (var i = 0; i < titles.length && !found; i++) {
      for (var j = 0; j < wanted.length; j++) {
        if (titleMatches(titles[i], wanted[j])) { found = titles[i]; break; }
      }
    }
    return {
      title: title(found || titles[0] || ""),
      cost: num(d.cost, num(reward.cost, num(d.price, num(d.points, num(d.amount, 0))))),
      user: str(d.username, str(d.displayName, str(user.display_name,
        str(user.login, str(d.name, "")))))
    };
  }

  /* Matched as a prefix so one setting of "Lock the Bar" catches "Lock the Bar
     (2 min)" and "Lock the Bar (10 min)", leaving the cost to decide the minutes.

     Leading decoration is stripped off both sides first, because streamers put
     emoji on the front of reward names and "🔒 Lock the Bar" does not start with
     "Lock the Bar" as far as indexOf is concerned. That would have been a whole
     stream of redemptions doing nothing at all, with no error anywhere to explain
     why, and plenty of real reward names have the emoji in them. */
  function bareTitle(v) {
    return String(v || "").toLowerCase().trim().replace(/^[^a-z0-9]+/, "");
  }
  function titleMatches(seen, want) {
    var w = bareTitle(want);
    return !!w && bareTitle(seen).indexOf(w) === 0;
  }

  // ---------------------------------------------------------------------------
  // The bar
  // ---------------------------------------------------------------------------
  function isLocked() {
    return phase === "filling" && lockUntil > clockNow();
  }

  /* Each successful reset makes the next bar bigger, and what it costs to save a
     run grows by the same factor, so nobody's money feels wasted on a larger bar.
     The rounding is done once, on the exact compounded value, not on the
     previous bar, so it never builds up: 100, 150, 225, 338, 506 and not 100, 150,
     225, 338, 507. Whole numbers all the way, because a bar that asks for 337.5
     points is not one anybody can keep count of. */
  function scaled(base) {
    return Math.max(1, Math.round(base * Math.pow(cfg.capacityGrowth, resetCount)));
  }
  function capacityNow() { return scaled(cfg.capacity); }
  function nopeTargetNow() { return scaled(cfg.nopeTargetSubs); }
  function redeemsNeeded() { return Math.max(1, cfg.nopeRedeemsToSave); }
  function redeemsLeftText() {
    var left = Math.max(0, redeemsNeeded() - nopeRedeems);
    return left + " " + (left === 1 ? cfg.words.redeem : cfg.words.redeems) +
      (cfg.saveRewardCost > 0 ? " / " + commas(left * cfg.saveRewardCost) + " " + cfg.words.points : "") + " " + cfg.words.toSave;
  }

  /* The amount that ends a run with no window to save it. It starts at a hundred
     tier 1 gifted subs and doubles every time the bar itself grows up to it, so
     the un-nopeable moment stays out of reach of an ordinary bar filling up.
     Zero means the outright reset is switched off. */
  function overkillAt() {
    if (!(cfg.overkillSubs > 0)) return 0;
    var at = cfg.overkillSubs;
    var cap = capacityNow();
    while (at <= cap) at *= 2;
    return at;
  }

  function addFill(amount, who, why) {
    if (!(amount > 0)) return;

    /* One person arriving with a hundred gifted subs' worth in a single go ends the
       run outright, with no window for anyone to save it, and it goes straight
       through a lock on the way. The lock part is deliberate: a gift of a hundred
       subs being eaten by a five minute lock would be badly unfair to the person
       giving them, and "unstoppable" is not much of a moment if a
       lock stops it.

       It only applies while the bar is filling, though. Somebody dropping a
       hundred subs during the ninety seconds is trying to save the run, because
       that is what subs do in that window, and ending it on them for being too
       generous would be unfair to them. */
    var outright = overkillAt();
    if (phase === "filling" && outright > 0 && amount >= outright) {
      if (cfg.overkillCosplay) enterCosplay(who);
      else enterOverkill(who);
      debugLog("outright amount reached by " + why, { amount: amount, who: who, cosplay: cfg.overkillCosplay });
      return;
    }

    /* The reset banner is up for ten seconds, and for a long time anything that
       arrived during them was thrown away without a word. That is a nasty little
       hole to have in a widget people are spending money into, so it is banked
       instead and lands on the fresh bar the moment the banner clears. */
    if (phase === "reset") {
      resetBank += amount;
      if (cfg.showFloat) floatToast("+" + round1(amount) + (who ? " " + who : "") + " " + cfg.words.banked);
      saveState();
      return;
    }

    // Nothing else fills the bar except while it is filling. During the nope
    // window the only thing that matters is whether someone saves it.
    if (phase !== "filling") return;

    /* A lock is a shield, not a wall. Subs pile up against it and once enough of
       them have landed it comes off, which gives chat something to do about a lock
       other than wait it out, and means the subs spent during one are working
       towards something visible instead of only earning a shake.

       Subs, cheers and donations can all do this, so the line under the bar can say
       what is left in any of the three. Channel points still bounce off, because
       a lock that anything at all could break would not be worth buying. */
    if (isLocked()) {
      if ((why !== "sub" && why !== "bits" && why !== "tip") || !(cfg.lockBreakSubs > 0)) { refuse(); return; }
      lockBreakPool += amount;
      if (cfg.showFloat) floatToast("+" + round1(amount) + (who ? " " + who : ""));
      pop();
      if (lockBreakPool < cfg.lockBreakSubs) { saveState(); render(); return; }

      // The lock only ever absorbs what it needed. Whatever is left over carries
      // on onto the bar, so a gift of twenty is not swallowed whole by a lock
      // that five subs would have opened.
      var spill = lockBreakPool - cfg.lockBreakSubs;
      lockBreakPool = 0;
      lockUntil = 0;
      saveState();
      render();
      if (cfg.showFloat) floatToast(who ? tpl(cfg.words.lockBrokenBy, { who: who }) : cfg.words.lockBroken);
      playClip(cfg.breakSound, cfg.breakVolume);
      if (spill > 0) addFill(spill, who, why);
      return;
    }

    fill = fill + amount;
    if (cfg.showFloat) floatToast("+" + round1(amount) + (who ? " " + who : ""));
    playClip(cfg.addSound, cfg.addVolume);
    pop();

    if (fill >= capacityNow()) enterPending();
    else { saveState(); render(); }
    debugLog("filled by " + why, { amount: amount, who: who, fill: fill });
  }

  function enterPending() {
    phase = "pending";
    lockUntil = 0;
    ender = "";
    overkill = false;
    nopePool = 0;
    nopeRedeems = 0;
    nopeUntil = clockNow() + cfg.nopeSeconds * 1000;
    subGraceUntil = clockNow() + cfg.saveGraceSeconds * 1000;
    saveState();
    startTicking();
    render();
    playClip(cfg.fullSound, cfg.fullVolume);
  }

  /* The one reward that takes points back off the bar. It grows with the bar in the
     same way the cost of a save does, so it stays worth its price on a big one. It
     only works while the bar is filling, because once it is full the only thing
     that matters is whether it gets saved, and pulling it below the top from under
     the countdown would cancel the whole window. A redeem it cannot use
     gives the card the same little shake a turned-away lock does. */
  function pushBack(who) {
    var amount = scaled(cfg.pushBackAmount);
    if (phase !== "filling" || !(cfg.pushBackAmount > 0) || !(fill > 0)) { refuse(); return; }
    var taken = Math.min(fill, amount);
    fill -= taken;
    if (cfg.showFloat) floatToast("-" + round1(taken) + (who ? " " + who : ""));
    saveState();
    render();
    pop();
    debugLog("pushed back", { taken: taken, who: who, fill: fill });
  }

  function nope(who) {
    if (phase !== "pending") return;
    phase = "filling";
    fill = 0;
    nopeUntil = 0;
    nopePool = 0;
    nopeRedeems = 0;
    saveState();
    render();
    pop();
    playClip(cfg.savedSound, cfg.savedVolume);
    // Whoever tipped the pot over gets the credit, which is a small unfairness
    // to the four people who did most of the work, but it is their moment too.
    if (cfg.showFloat) floatToast(who ? tpl(cfg.words.savedBy, { who: who }) : cfg.words.saved);
  }

  /* Everything chips in together, so no one person has to carry it.
     Subs, bits and channel points all pay into the same pot, counted in the same
     units as the bar, so five subs' worth of anything at all saves the run. On a
     small channel one person with fifty thousand points to spare is rare, but ten
     people with a few thousand each is an ordinary Tuesday, and a rescue that the
     whole chat does together is a much better ninety seconds than one that waits on
     whoever happens to be richest. */
  function chipIn(units, who) {
    if (phase !== "pending") return 0;
    units = Math.max(0, num(units, 0));
    if (units <= 0) return 0;
    nopePool += units;
    if (cfg.showFloat) floatToast("+" + round1(units) + (who ? " " + who : ""));
    if (nopePool >= nopeTargetNow()) { nope(who); return nopePool; }
    saveState();
    render();
    pop();
    return nopePool;
  }

  /* The gentler version of enterOverkill. It takes over the card exactly the same
     way, for exactly as long, but the run itself is untouched underneath: the bar
     simply carries on from wherever it already was once the banner clears, as
     though the gift had only ever been a very loud joke. */
  function enterCosplay(who) {
    phase = "reset";
    cosplay = true;
    cosplayResumeFill = fill;
    fill = capacityNow();
    lockUntil = 0;
    nopeUntil = 0;
    nopePool = 0;
    nopeRedeems = 0;
    ender = str(who, "");
    resetUntil = clockNow() + cfg.resetHoldSeconds * 1000;
    saveState();
    startTicking();
    render();
    pop();
    playClip(cfg.resetSound, cfg.resetVolume);
  }

  // The run ends here and no one gets a say in it.
  function enterOverkill(who) {
    phase = "reset";
    overkill = true;
    fill = capacityNow();
    lockUntil = 0;
    nopeUntil = 0;
    nopePool = 0;
    nopeRedeems = 0;
    ender = str(who, "");
    resetUntil = clockNow() + cfg.resetHoldSeconds * 1000;
    saveState();
    startTicking();
    render();
    pop();
    playClip(cfg.resetSound, cfg.resetVolume);
  }

  function enterReset() {
    phase = "reset";
    nopeUntil = 0;
    nopePool = 0;
    nopeRedeems = 0;
    resetUntil = clockNow() + cfg.resetHoldSeconds * 1000;
    saveState();
    render();
    playClip(cfg.resetSound, cfg.resetVolume);
  }

  /* The count only moves here, once the banner has cleared, so the card keeps
     showing the bar that just filled for as long as the reset is on screen instead
     of flickering to a new denominator half way through it. */
  function finishReset() {
    phase = "filling";
    resetUntil = 0;
    resetCount += 1;
    fill = 0;
    overkill = false;
    ender = "";
    var owed = resetBank;
    resetBank = 0;
    saveState();
    render();
    // Whatever arrived during the banner lands now, through the ordinary route, so
    // a bank big enough to refill the bar does exactly what that would normally do.
    if (owed > 0) addFill(owed, "", "banked");
  }

  /* The banner clears and the bar picks up exactly where it left off, since nothing
     about the run actually happened. No reset, so the escalation does not move. */
  function finishCosplay() {
    phase = "filling";
    resetUntil = 0;
    cosplay = false;
    ender = "";
    fill = cosplayResumeFill;
    cosplayResumeFill = 0;
    var owed = resetBank;
    resetBank = 0;
    saveState();
    render();
    if (owed > 0) addFill(owed, "", "banked");
  }

  /* Clears the bar but keeps how far the escalation has got, so a mod waving away
     a stale bar with !bar reset does not hand chat a smaller one. */
  function clearAll() {
    phase = "filling";
    fill = 0;
    lockUntil = 0;
    nopeUntil = 0;
    resetUntil = 0;
    nopePool = 0;
    nopeRedeems = 0;
    lockBreakPool = 0;
    resetBank = 0;
    overkill = false;
    cosplay = false;
    cosplayResumeFill = 0;
    ender = "";
    clearToasts();
    stopTicking();
    saveState();
    render();
  }

  /* Locks extend instead of replacing, so a second lock bought while the first is
     running adds to it instead of throwing away whatever was left. The running
     total is capped, because a bar chat can keep locked indefinitely stops being
     a bar and starts being a way to switch the whole bit off. */
  function applyLock(minutes, who, uncapped) {
    if (phase !== "filling") return 0;
    var n = clockNow();
    // The caps are there to stop chat pooling the bit into a coma. A mod typing a
    // number has already decided, so their lock is taken at face value.
    var ceiling = uncapped ? Infinity : n + cfg.lockMaxTotalMinutes * 60000;
    var from = Math.max(n, lockUntil);
    lockUntil = Math.min(ceiling, from + minutes * 60000);
    saveState();
    startTicking();
    render();
    if (cfg.showFloat) floatToast(who ? tpl(cfg.words.lockedBy, { who: who }) : cfg.words.locked);
    playClip(cfg.lockSound, cfg.lockVolume);
    return lockUntil - n;
  }

  function lockMinutesForCost(cost) {
    // A cost of zero is what an unreadable payload looks like, and the clamp
    // turns it into the shortest lock, not a lock of no time at all.
    return clamp(cost / cfg.pointsPerLockedMinute, cfg.lockMinMinutes, cfg.lockMaxMinutes);
  }

  /* The reward's own name is the length when it says one. The first real lock on
     a live channel was called "lock the bar (2 mins)" and came out as a minute,
     because the length was being worked out from the price and the price rate
     saved in StreamElements was not the one the reward had been priced against.
     A viewer who bought two minutes should get two minutes, and the name is the
     one thing they definitely read before they spent, so it wins over the price.
     The price is only used when the name has no time in it at all.

     Understood: "2 min", "2 mins", "5 minutes", "30 sec", "90s", "1 hour",
     "1m30s". A bare number is ignored, because "lock the bar 2" could mean
     anything and guessing wrong is worse than falling back to the price. */
  function minutesInTitle(t) {
    var text = String(t || "").toLowerCase();
    var re = /(\d+(?:\.\d+)?)\s*(hours?|hrs?|h|minutes?|mins?|m|seconds?|secs?|s)(?![a-z])/g;
    var seconds = 0, m;
    while ((m = re.exec(text)) !== null) {
      var n = num(m[1], 0);
      var u = m[2].charAt(0);
      seconds += u === "h" ? n * 3600 : (u === "m" ? n * 60 : n);
    }
    return seconds > 0 ? seconds / 60 : 0;
  }
  function lockMinutesFor(r) {
    var named = minutesInTitle(r.title);
    if (named > 0) return clamp(named, cfg.lockMinMinutes, cfg.lockMaxMinutes);
    return lockMinutesForCost(r.cost);
  }

  // ---------------------------------------------------------------------------
  // The clock
  // ---------------------------------------------------------------------------
  /* One interval drives all three deadlines. It runs only while something is
     actually counting down, so a bar sitting at 30 out of 100 is not waking
     the browser source up four times a second for no reason. */
  function needsTicking() {
    if (pausedAt) return false;
    return phase === "pending" || phase === "reset" || isLocked();
  }
  function startTicking() {
    if (tickTimer) return;
    tickTimer = setInterval(tick, 250);
  }
  function stopTicking() {
    if (tickTimer) { clearInterval(tickTimer); tickTimer = null; }
  }
  function tick() {
    var n = clockNow();
    if (phase === "pending" && n >= nopeUntil) { enterReset(); return; }
    if (phase === "reset" && n >= resetUntil) { if (cosplay) finishCosplay(); else finishReset(); }
    // A lock that ran its course takes the subs piled against it with it. They
    // were spent on getting rid of a lock that has gone of its own accord.
    if (lockBreakPool > 0 && !isLocked()) { lockBreakPool = 0; saveState(); }
    if (!needsTicking()) { stopTicking(); saveState(); }
    render();
  }

  // ---------------------------------------------------------------------------
  // Event handling
  // ---------------------------------------------------------------------------
  function handleSub(event) {
    event = event || {};
    debugLog("subscriber-latest", event);
    var units = subUnits(event);
    if (units <= 0) return;

    // During the window a sub is not filling anything, it is helping to buy the
    // run back, so it goes into the pot at exactly the value it would have had
    // going the other way.
    if (phase === "pending") {
      /* Subs that land in the moments after the bar fills were almost certainly meant
         for the bar, from people who hit subscribe before it was full. They are left
         to lapse, so that they do not save a run somebody was trying to end. */
      if (clockNow() < subGraceUntil) {
        debugLog("sub ignored in the grace period after the bar filled", { who: nameOf(event) });
        return;
      }
      if (!cfg.moneySavesRun) { refuse(); return; }
      extendWindow();
      chipIn(units * weightForTier(event.tier), nameOf(event));
      return;
    }

    addFill(units * weightForTier(event.tier), nameOf(event), "sub");
  }

  /* A sub, a cheer or a donation put in while chat is saving the run buys the run a
     little more time as well as chipping into the save. It goes on before the
     chip-in on purpose: if that contribution is the one that finishes the save the
     window is gone anyway, and if it is not, the countdown and the saved deadline
     both see the new time. A gift bomb is one event, so it earns the time once.
     Channel points chip in without it. */
  function extendWindow() {
    nopeUntil += cfg.saveExtendSeconds * 1000;
  }

  function handleCheer(event) {
    event = event || {};
    debugLog("cheer-latest", event);
    var bits = num(event.amount, 0);
    if (bits <= 0) return;
    // Kept fractional on purpose, so a small cheer is worth a little instead of
    // being silently worth nothing at all.
    var units = bits / 100 * cfg.bitsPer100;
    if (phase === "pending") {
      if (!cfg.moneySavesRun) { refuse(); return; }
      extendWindow();
      chipIn(units, str(event.name, ""));
      return;
    }
    addFill(units, str(event.name, ""), "bits");
  }

  function handleTip(event) {
    event = event || {};
    debugLog("tip-latest", event);
    var amount = num(event.amount, 0);
    if (amount <= 0) return;
    var units = amount / cfg.tipPerSub * cfg.subTier1;
    var who = str(event.name, "");
    if (phase === "pending") {
      if (!cfg.moneySavesRun) { refuse(); return; }
      extendWindow();
      chipIn(units, who);
      return;
    }
    addFill(units, who, "tip");
  }

  function handleRedemption(event) {
    debugLog("redemption arrived", event);
    var r = readRedemption(event);
    debugLog("redemption read as", r);
    if (!r.title) {
      if (cfg.debug && typeof console !== "undefined" && console.warn) {
        console.warn("[rage-bar] a redemption arrived with no readable title, ignoring it");
      }
      return;
    }
    // Nope is checked first so that saving the run always wins, whatever else a
    // reward title might also happen to start with.
    if (titleMatches(r.title, cfg.nopeRewardTitle)) {
      /* Five of these save the run, however big the bar has grown. This is the one
         thing that does not scale up with each reset: the pot gets dearer every
         time, and without this the channel points would matter less and less on a
         big bar, so it is the way they stay worth spending. It only counts while the
         window is open, because a redeem outside it saves nothing and its points are
         simply gone. Each one still chips into the pot as well, so whichever comes
         first saves the run. */
      if (!cfg.moneySavesRun) {
        /* With subs, cheers and donations switched off as ways to save, the redeems
           are the only way, so it is a plain count of them and the pot is not used at
           all. The count is never lower than one, or nothing could save the run. */
        if (phase !== "pending") return;
        nopeRedeems += 1;
        if (nopeRedeems >= redeemsNeeded()) { nope(r.user); return; }
        if (cfg.showFloat) floatToast("+1" + (r.user ? " " + r.user : ""));
        saveState();
        render();
        pop();
        return;
      }
      if (phase === "pending" && cfg.nopeRedeemsToSave > 0) {
        nopeRedeems += 1;
        if (nopeRedeems >= cfg.nopeRedeemsToSave) { nope(r.user); return; }
      }
      chipIn(r.cost / cfg.nopePointsPerSub, r.user);
      return;
    }
    if (titleMatches(r.title, cfg.pushBackRewardTitle)) {
      pushBack(r.user);
      return;
    }
    if (titleMatches(r.title, cfg.lockRewardTitle)) {
      applyLock(lockMinutesFor(r), r.user);
      return;
    }
    if (titleMatches(r.title, cfg.fillRewardTitle)) {
      addFill(cfg.fillRewardAmount, r.user, "redeem");
    }
  }

  /* Mod commands, for the times a redeem misfires or the streamer needs the bar out of
     the way right now. They are a hand on the wheel, not part of the game,
     so they skip the pooling and the caps that chat plays by. */
  function setFill(next) {
    var cap = capacityNow();
    next = clamp(next, 0, cap);

    /* Correcting the number while the clock is running is overruling the panic,
       not restarting it. Nudging a bar that is still full leaves the window and
       everything chat has chipped into it exactly where they were, because a mod
       typing "!rage add 1" should not hand back the ninety seconds and throw
       away four people's subs. Dropping it below the top is what actually calls
       the whole thing off. */
    if (phase !== "filling") {
      if (next >= cap) { fill = next; saveState(); render(); return; }
      phase = "filling";
      nopeUntil = 0;
      resetUntil = 0;
      nopePool = 0;
      nopeRedeems = 0;
      overkill = false;
      cosplay = false;
      cosplayResumeFill = 0;
      ender = "";
      stopTicking();
      if (needsTicking()) startTicking();
    }

    fill = next;
    if (fill >= cap) { enterPending(); return; }
    saveState();
    render();
    pop();
  }


  /* !rage test subs 5 pretends five tier 1 subs just arrived, for testing, and it goes
     through exactly the same door a real gift of five would. That is the point
     of it: !rage add 5 moves the number, but this fills the bar, chips into a save
     during the countdown, piles up against a lock, and a big enough number ends
     the run outright, so what you see is what a real gift would do. For the
     same reason it does nothing while the bar is switched off, because real
     subs do nothing then either. A tier can go on the end: !rage test subs 3 t3. */
  function testSubs(rest, who) {
    var parts = String(rest || "").trim().toLowerCase().split(/\s+/).filter(Boolean);
    var count = 1;
    var takingBack = false;
    if (parts.length && /^-\d+$/.test(parts[0])) {
      takingBack = true;
      count = parseInt(parts.shift().slice(1), 10);
    } else if (parts.length && /^\d+$/.test(parts[0])) count = parseInt(parts.shift(), 10);
    else if (parts.length && !/^(t(ier)?)?[123]$/.test(parts[0])) return;
    if (count <= 0) return;
    var tier = "1000";
    if (parts.length) {
      // "t3", "tier3" and "tier 3" all mean the same thing.
      var t = parts.join("").replace(/^t(ier)?/, "");
      if (t === "2") tier = "2000";
      else if (t === "3") tier = "3000";
      else if (t !== "1") return;
    }
    /* A negative count is a manual correction, for a sub that was refunded or a test
       that went one too far. It works while the bar is switched off, because
       correcting the bar is exactly what you do between streams. */
    if (takingBack) { takeBack(count * weightForTier(tier)); return; }
    if (pausedAt) {
      debugLog("!rage test subs while switched off, ignored the way a real sub would be", { count: count });
      return;
    }
    handleSub({ gifted: true, bulkGifted: true, amount: count, tier: tier, sender: who });
  }

  /* !bar bits 500 is a cheer of 500 bits that nobody sent, for a cheer that went
     missing or a test. It goes through exactly the route a real one does, so it fills
     the bar, chips into a save and counts against a lock, and like a real cheer it is
     ignored while the bar is switched off. A minus takes them back off as a
     correction, which does work while it is off. */
  function testBits(rest, who) {
    var m = /^(-?)(\d+)$/.exec(String(rest || "").trim().replace(/,/g, ""));
    if (!m) return;
    var bits = parseInt(m[2], 10);
    if (!(bits > 0)) return;
    if (m[1]) { takeBack(bits / 100 * cfg.bitsPer100); return; }
    if (pausedAt) {
      debugLog("!bar bits while switched off, ignored the way a real cheer would be", { bits: bits });
      return;
    }
    handleCheer({ amount: bits, name: who });
  }

  /* Takes points back off wherever a real sub would have landed right now: the bar
     while it is filling, the save pot while chat is saving the run, and the bank
     while the reset banner is up. Nothing goes below zero. */
  function takeBack(points) {
    if (!(points > 0)) return;
    if (phase === "pending") nopePool = Math.max(0, nopePool - points);
    else if (phase === "reset") resetBank = Math.max(0, resetBank - points);
    else fill = Math.max(0, fill - points);
    saveState();
    render();
    pop();
  }

  function handleMessage(data) {
    if (!data) return;
    var words = String(data.text || "").trim().split(/\s+/);
    if (words[0].toLowerCase() !== cfg.cmd) return;
    var verb = String(words[1] || "").toLowerCase(), what = String(words[2] || "").toLowerCase();
    var name = str(data.displayName, str(data.nick, ""));
    var roles = rolesOf(data);
    if (verb === "show") { if (canManage(roles)) switchOn(); pop(); return; }   // anyone can draw the eye to it
    if (!canManage(roles)) return;
    var amount = /^\d+(\.\d+)?$/.test(what) ? num(what, NaN) : NaN;
    switch (verb) {
      case "test":
        if (what === "subs") testSubs(words.slice(3).join(" "), name);
        else if (what === "bits") testBits(words.slice(3).join(" "), name);
        break;
      case "hide": switchOff(); break;
      case "add": setFill(fill + (what ? amount || 0 : 1)); break;
      case "subtract": setFill(fill - (what ? amount || 0 : 1)); break;
      case "set":
        /* !rage set level 1 goes back to the first bar and set level 3 jumps to the third, which is how a miscount is put right. */
        if (what === "level") { if (/^\d+$/.test(words[3] || "")) { resetCount = clamp(parseInt(words[3], 10), 1, 100) - 1; clearAll(); } }
        else if (!isNaN(amount)) setFill(amount);
        break;
      case "reset": clearAll(); break;
      case "unlock": lockUntil = 0; lockBreakPool = 0; saveState(); render(); break;
      case "lock": applyLock(parseMinutes(what, cfg.manualLockMinutes), name, true); break;
      case "nope": nope(name); break;
      case "fill": if (phase === "filling") { fill = capacityNow(); enterPending(); } break;
    }
  }

  /* !rage hide for the streams that are not this game. Subs and cheers keep coming
     in on those nights, and none of them were meant as a vote on a climb the streamer is
     not doing, so while it is off nothing chat spends reaches the bar at all.
     Mod commands and the settings panel still work, because correcting the bar
     is exactly the kind of thing you do between streams. */
  function switchOff() {
    if (pausedAt) return;
    pausedAt = nowMs();
    stopTicking();
    saveState();
    render();
  }
  function switchOn() {
    if (!pausedAt) return;
    // Everything that was counting down carries on from where it stopped.
    var slept = nowMs() - pausedAt;
    if (lockUntil) lockUntil += slept;
    if (nopeUntil) nopeUntil += slept;
    if (resetUntil) resetUntil += slept;
    pausedAt = 0;
    if (needsTicking()) startTicking();
    saveState();
    render();
    pop();
  }

  function handleButton(field) {
    switch (field) {
      case "btnSoundAdd": playClip(cfg.addSound, cfg.addVolume); break;
      case "btnSoundLock": playClip(cfg.lockSound, cfg.lockVolume); break;
      case "btnSoundBreak": playClip(cfg.breakSound, cfg.breakVolume); break;
      case "btnSoundFull": playClip(cfg.fullSound, cfg.fullVolume); break;
      case "btnSoundSaved": playClip(cfg.savedSound, cfg.savedVolume); break;
      case "btnSoundReset": playClip(cfg.resetSound, cfg.resetVolume); break;
      case "btnFillStep": addFill(cfg.manualStep, "", "button"); break;
      case "btnFillBar":
        if (phase === "filling" && !isLocked()) { fill = capacityNow(); enterPending(); }
        break;
      case "btnLock": applyLock(cfg.manualLockMinutes, ""); break;
      case "btnUnlock": lockUntil = 0; lockBreakPool = 0; saveState(); render(); break;
      case "btnNope": nope(""); break;
      case "btnReset": clearAll(); break;
      case "btnRestartEscalation": resetCount = 0; clearAll(); break;
      case "btnOn": switchOn(); break;
      case "btnOff": switchOff(); break;
    }
  }

  // ---------------------------------------------------------------------------
  // Rendering
  // ---------------------------------------------------------------------------
  function setClass(node, name, on) {
    if (!node) return;
    if (on) node.classList.add(name);
    else node.classList.remove(name);
  }

  /* The fill warms towards the alarm colour as the bar approaches the top, which
     is done here, not with CSS color-mix() because the browser source
     inside OBS can be several CEF versions behind and a colour that silently
     fails to parse is a bar that silently stops warning anybody.

     StreamElements hands colour Fields back in whatever format it likes, usually
     rgba instead of the hex we ship, so this reads both and gives up gracefully
     on anything it does not recognise. */
  function parseColor(v) {
    var t = String(v || "").trim();
    var m = t.match(/^#([0-9a-f]{3})$/i);
    if (m) {
      return [parseInt(m[1][0] + m[1][0], 16), parseInt(m[1][1] + m[1][1], 16),
              parseInt(m[1][2] + m[1][2], 16)];
    }
    m = t.match(/^#([0-9a-f]{6})$/i);
    if (m) {
      return [parseInt(m[1].slice(0, 2), 16), parseInt(m[1].slice(2, 4), 16),
              parseInt(m[1].slice(4, 6), 16)];
    }
    m = t.match(/^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/i);
    if (m) return [num(m[1], 0), num(m[2], 0), num(m[3], 0)];
    return null;
  }
  function mixColor(from, to, t) {
    var a = parseColor(from), b = parseColor(to);
    if (!a || !b) return null;
    var out = [];
    for (var i = 0; i < 3; i++) {
      out.push(Math.round(a[i] + (b[i] - a[i]) * clamp(t, 0, 1)));
    }
    return "rgb(" + out.join(", ") + ")";
  }

  // A sub is 1 and a tier 2 is 1.5, so a bare number is right more often than not.
  function round1(n) { return Math.round(n * 10) / 10; }

  function commas(n) {
    return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  }

  /* What is left, in the three things people actually give: subs, bits and money.
     Each is rounded up, because "12,000 bits to go" is only true if 12,000 bits
     really would finish it, and the small subtraction is there so a sum that lands
     exactly on a whole number in the maths is not pushed up by floating point. The
     same three are shown whether the bar is filling or being saved, and only the
     ending changes. */
  function remainingText(remaining, ending) {
    var parts = [];
    if (cfg.subTier1 > 0) {
      var subs = Math.ceil(remaining / cfg.subTier1 - 1e-9);
      parts.push(commas(subs) + " " + (subs === 1 ? cfg.words.sub : cfg.words.subs));
    }
    if (cfg.bitsPer100 > 0) {
      parts.push(commas(Math.ceil(remaining / cfg.bitsPer100 * 100 - 1e-6)) + " " + cfg.words.bits);
    }
    if (cfg.subTier1 > 0) {
      var pence = Math.ceil(remaining / cfg.subTier1 * cfg.tipPerSub * 100 - 1e-6);
      var whole = Math.floor(pence / 100);
      var rest = pence % 100;
      parts.push(cfg.currencySymbol + commas(whole) + "." + (rest < 10 ? "0" : "") + rest);
    }
    return (parts.length ? parts.join(" / ") : round1(remaining)) + " " + ending;
  }

  function clockText(msLeft) {
    var total = Math.max(0, Math.ceil(msLeft / 1000));
    var m = Math.floor(total / 60);
    var s = total % 60;
    return m + ":" + (s < 10 ? "0" + s : String(s));
  }

  function render() {
    if (!el.card) return;
    var n = clockNow();
    var locked = isLocked();

    var cap = capacityNow();
    /* While the run is up for saving, the bar is a different bar. The big one is
       full and that is why the clock is running, so what is worth watching is the
       little one filling up from empty as chat pays to buy the run back. */
    var saveTarget = nopeTargetNow();
    var redeemsOnly = phase === "pending" && !cfg.moneySavesRun;
    var pct = redeemsOnly
      ? clamp((nopeRedeems / redeemsNeeded()) * 100, 0, 100)
      : phase === "pending"
        ? clamp((nopePool / saveTarget) * 100, 0, 100)
        : clamp((fill / cap) * 100, 0, 100);
    if (el.fill) el.fill.style.width = pct + "%";
    if (el.fill) showView(el.card, el.fill.parentNode, cfg.view, [{ value: pct, max: 100 }]);

    /* How far into the last stretch the bar is, from 0 to 1. A bar at 10 of 50
       and a bar at 49 of 50 used to look the same apart from their width, which
       is a waste of the only thing on screen that anybody is watching. */
    var dread = phase === "filling" && cfg.dreadFrom > 0
      ? clamp((fill - (cap - cfg.dreadFrom)) / cfg.dreadFrom, 0, 1)
      : 0;
    if (el.app) {
      // Left exactly as the theme set it until there is actually something to
      // warn about, so the ordinary case never goes near the colour maths.
      var theme = resolvedTheme();
      var hot = dread > 0 ? mixColor(theme.fillTo, theme.alarm, dread) : null;
      el.app.style.setProperty("--fill-to", hot || theme.fillTo);
    }
    setClass(el.card, "is-close", dread > 0);
    setClass(el.card, "is-brink", dread >= 0.6);

    setClass(el.card, "is-locked", locked);
    setClass(el.card, "is-pending", phase === "pending");
    setClass(el.card, "is-reset", phase === "reset");

    if (el.lock) el.lock.hidden = !(locked && cfg.showLock);
    setClass(el.card, "is-off", !!pausedAt);
    setClass(el.app, "is-hidden", !!pausedAt && cfg.hideWhenOff);

    if (el.title) {
      el.title.textContent =
        phase === "pending" ? cfg.pendingTitle :
        phase === "reset" ? (cosplay ? cfg.cosplayTitle : (overkill ? cfg.overkillTitle : cfg.resetTitle)) : cfg.label;
    }

    if (el.timer) {
      if (phase === "pending") {
        el.timer.hidden = false;
        el.timer.textContent = Math.max(0, Math.ceil((nopeUntil - n) / 1000)) + cfg.words.seconds;
      } else if (locked) {
        el.timer.hidden = false;
        el.timer.textContent = clockText(lockUntil - n);
      } else {
        el.timer.hidden = true;
        el.timer.textContent = "";
      }
    }

    if (el.readout) {
      el.readout.textContent = redeemsOnly
        ? tpl(cfg.words.readoutRedeems, { n: Math.min(redeemsNeeded(), nopeRedeems), total: redeemsNeeded() })
        : phase === "pending"
          ? tpl(cfg.words.readoutPoints, { n: Math.min(saveTarget, Math.floor(nopePool)), total: saveTarget })
          : tpl(cfg.words.readoutBar, { n: Math.min(cap, Math.floor(fill)), total: cap });
    }

    /* The line under the bar always answers the same question, which is "what is
       the thing being counted towards right now and how far off is it". The goal
       changes with the state, so the line does too: filling towards a reset,
       piling up against a lock, or scraping together enough to buy the run back.
       Nobody arriving mid-panic should have to ask chat what is going on. */
    if (el.note) {
      var note = "";
      if (pausedAt) {
        note = cfg.words.off;
      } else if (phase === "pending") {
        note = redeemsOnly ? redeemsLeftText() : remainingText(Math.max(0, saveTarget - nopePool), cfg.words.toSave);
      } else if (phase === "reset") {
        note = overkill && ender ? tpl(cfg.words.endedBy, { who: ender }) : "";
      } else if (locked) {
        note = remainingText(Math.max(0, cfg.lockBreakSubs - lockBreakPool), cfg.words.toBreak);
      } else {
        note = remainingText(Math.max(0, cap - fill), cfg.words.toGo);
      }
      el.note.hidden = !note;
      el.note.textContent = note;
    }
  }

  function pop() {
    if (!el.card) return;
    el.card.classList.remove("pop");
    void el.card.offsetWidth; // reflow so the animation retriggers
    el.card.classList.add("pop");
  }

  function refuse() {
    if (!el.card) return;
    el.card.classList.remove("refused");
    void el.card.offsetWidth;
    el.card.classList.add("refused");
  }

  /* Queued, not overwritten. Five people chipping in to save a run fire
     five of these inside a second, and those are exactly the moments somebody
     wants to see their own name on the overlay, not that of whoever happened to
     click last. Capped at five deep so a busy minute cannot back up a queue that
     is still playing out long after the thing it described. */
  function floatToast(txt) {
    if (!el.float) return;
    floatQueue.push(txt);
    if (floatQueue.length > 5) floatQueue.shift();
    if (!floatBusy) nextToast();
  }
  function nextToast() {
    if (!el.float || !floatQueue.length) { floatBusy = false; return; }
    floatBusy = true;
    el.float.textContent = floatQueue.shift();
    el.float.hidden = false;
    el.float.style.animation = "none";
    void el.float.offsetWidth;
    el.float.style.animation = "";
    if (floatTimer) clearTimeout(floatTimer);
    floatTimer = setTimeout(function () {
      el.float.hidden = true;
      nextToast();
    }, Math.round(cfg.look.floatMs * 1000));
  }
  function clearToasts() {
    floatQueue.length = 0;
    floatBusy = false;
    if (floatTimer) { clearTimeout(floatTimer); floatTimer = null; }
    if (el.float) el.float.hidden = true;
  }

  // ---------------------------------------------------------------------------
  // Wiring
  // ---------------------------------------------------------------------------
  window.addEventListener("onEventReceived", function (obj) {
    if (!obj || !obj.detail) return;
    var listener = obj.detail.listener;
    var event = obj.detail.event || {};
    // Anything this widget does not otherwise understand is logged whole while
    // debugging is on. If a redemption ever arrives in a shape nobody expected,
    // this is the line in the console that says exactly what it looked like.
    if (!KNOWN_LISTENERS[listener]) debugLog("unrecognised event, listener " + listener, obj.detail);

    // Checked before the listener, because a redemption's listener is not
    // documented and cannot be relied on.
    if (isRedemption(listener, event)) {
      if (pausedAt) { debugLog("channelPoints while switched off, ignored", event); return; }
      handleRedemption(event);
      return;
    }
    if (listener === "message") handleMessage(event.data || {});
    else if (listener === "widget-button") handleButton(event.field);
    // Everything below is chat spending, and none of it counts while switched off.
    else if (pausedAt) return;
    else if (listener === "subscriber-latest") handleSub(event);
    else if (listener === "cheer-latest") handleCheer(event);
    else if (listener === "tip-latest") handleTip(event);
  });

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

  window.addEventListener("onWidgetLoad", function (obj) {
    var fieldData = (obj && obj.detail && obj.detail.fieldData) || {};
    readConfig(fieldData);

    el.app = document.getElementById("rage-app");
    el.card = document.getElementById("rage-card");
    el.title = document.getElementById("rage-title");
    el.timer = document.getElementById("rage-timer");
    el.fill = document.getElementById("rage-fill");
    el.readout = document.getElementById("rage-readout");
    el.note = document.getElementById("rage-note");
    el.lock = document.getElementById("rage-lock");
    el.float = document.getElementById("rage-float");

    applyTheme();
    // A queue left over from before the settings panel was saved is describing a
    // moment that has already passed, so it does not get to play out afterwards.
    clearToasts();

    /* StreamElements re-fires this event every time a field is saved, and the
       store write is debounced, so a second load can hand back values older than
       what is already on screen. The token drops a read that a newer load has
       overtaken, which is the guard the voting widget learned to want. */
    var token = ++loadToken;
    restoreState(function (saved) {
      if (token !== loadToken) return;
      if (saved) {
        if (saved.instance && saved.instance !== INSTANCE &&
            nowMs() - saved.writtenAt < 30000 &&
            typeof console !== "undefined" && console.warn) {
          console.warn("[rage-bar] another copy of this widget wrote to the saved " +
            "state moments ago, so two of them are probably running at once. The " +
            "StreamElements overlay editor counts as one. They will tread on each " +
            "other, so close one.");
        }
        fill = saved.fill;
        phase = saved.phase;
        lockUntil = saved.lockUntil;
        nopeUntil = saved.nopeUntil;
        resetUntil = saved.resetUntil;
        nopePool = saved.nopePool;
        nopeRedeems = saved.nopeRedeems;
        lockBreakPool = saved.lockBreakPool;
        resetBank = saved.resetBank;
        pausedAt = saved.pausedAt;
        resetCount = saved.resetCount;
        overkill = saved.overkill;
        cosplay = saved.cosplay;
        cosplayResumeFill = saved.cosplayResumeFill;
        ender = saved.ender;
        settleRestoredPhase();
      } else {
        fill = 0;
        phase = "filling";
        lockUntil = 0;
        nopeUntil = 0;
        resetUntil = 0;
        nopePool = 0;
        nopeRedeems = 0;
        lockBreakPool = 0;
        resetBank = 0;
        overkill = false;
        cosplay = false;
        cosplayResumeFill = 0;
        ender = "";
        pausedAt = 0;
        resetCount = 0;
      }
      stopTicking();
      if (needsTicking()) startTicking();
      render();
    });
  });
})();
