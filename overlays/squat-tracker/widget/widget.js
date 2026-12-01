/* Copyright (c) 2026 Jordan Lee (https://ko-fi.com/journeyingjordan). Released under the MIT licence: this notice must be kept in copies and substantial portions of the code. See LICENSE. */
/* Squat Tracker. StreamElements custom widget logic.
 *
 * A tiny brown sticker that shows a running squat count in cream. Gifted-sub
 * bombs drive it: for
 * every whole block of subs (5 by default) it adds a block of squats (5 by
 * default), rounding down, so a 16-sub gift adds 15 and a 27-sub gift adds 25.
 * The streamer (or a trusted mod) can nudge the count from chat for partial corrections
 * with !squats +5 / !squats -5, or wipe it back to zero with !squatsreset. When
 * the squats are being worked off on stream, !squatslock stops new gifts adding
 * to the pile while manual corrections keep working, and !squatsunlock opens it
 * back up again.
 *
 * It leans on nothing beyond the two custom events and
 * SE_API.store, so dev/harness.js can drive the exact file in a plain browser.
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

  var STORE_KEY = "squat_tracker_v1";

  /* Style presets. The same twenty-two, with the same colours, in every overlay in this
     set, generated from one table so they cannot drift apart, so any preset looks
     like one family across a whole stream. The default, Soft black, is a see-through
     black panel with white text. */
  var PRESETS = {
    glass: { panel: "rgba(0, 0, 0, 0.55)", strong: "rgba(0, 0, 0, 0.7)", text: "#FFFFFF", accent: "#FFFFFF", font: "BioRhyme" },
    textonly: { panel: "rgba(0, 0, 0, 0)", strong: "rgba(0, 0, 0, 0.55)", text: "#FFFFFF", accent: "#FFFFFF", font: "BioRhyme" },
    frost: { panel: "rgba(255, 255, 255, 0.72)", strong: "rgba(255, 255, 255, 0.88)", text: "#1B2130", accent: "#1B2130", font: "BioRhyme" },
    midnight: { panel: "rgba(10, 18, 46, 0.72)", strong: "rgba(10, 18, 46, 0.88)", text: "#E8EEFF", accent: "#89AFFF", font: "BioRhyme" },
    sunset: { panel: "rgba(48, 18, 42, 0.72)", strong: "rgba(48, 18, 42, 0.88)", text: "#FFF1E6", accent: "#FF9A5A", font: "BioRhyme" },
    forest: { panel: "rgba(12, 36, 28, 0.72)", strong: "rgba(12, 36, 28, 0.88)", text: "#EAF7EE", accent: "#6FD6A0", font: "BioRhyme" },
    ocean: { panel: "rgba(6, 36, 50, 0.72)", strong: "rgba(6, 36, 50, 0.88)", text: "#E6F8FF", accent: "#4CD3E0", font: "BioRhyme" },
    rose: { panel: "rgba(58, 14, 34, 0.72)", strong: "rgba(58, 14, 34, 0.88)", text: "#FFE9F1", accent: "#FF98BE", font: "BioRhyme" },
    neon: { panel: "rgba(4, 4, 16, 0.82)", strong: "rgba(4, 4, 16, 0.92)", text: "#FFFFFF", accent: "#00F0FF", font: "BioRhyme" },
    cosycabin: { panel: "#F5ECD6", strong: "#F5ECD6", text: "#57442E", accent: "#7C6142", font: "Chicle" },
    pastel: { panel: "#FFF6E9", strong: "#FFF6E9", text: "#6B4F3A", accent: "#BF684C", font: "Baloo 2" },
    celestial: { panel: "#2E1A47", strong: "#2E1A47", text: "#F3ECFF", accent: "#E8C06B", font: "Cinzel" },
    pastelgoth: { panel: "#3A3340", strong: "#3A3340", text: "#F2E9F0", accent: "#C8B6E2", font: "Quicksand" },
    pastelpink: { panel: "#FFE3EC", strong: "#FFE3EC", text: "#6A2E4B", accent: "#BF5179", font: "Fredoka" },
    pastelsage: { panel: "#DEEBD8", strong: "#DEEBD8", text: "#2B4636", accent: "#4A7A5A", font: "Fredoka" },
    faegreen: { panel: "#2C4A36", strong: "#2C4A36", text: "#EEF5DA", accent: "#C9E265", font: "Almendra" },
    pride: { panel: "rgba(194, 168, 154, 0.9)", strong: "rgba(194, 168, 154, 0.96)", text: "#1A1426", accent: "#1A1426", font: "Fredoka", bgimg: "linear-gradient(rgba(255, 255, 255, 0.45), rgba(255, 255, 255, 0.45)), linear-gradient(135deg, #E50000, #FF8D00, #FFEE00, #028121, #004CFF, #770088)" },
    trans: { panel: "rgba(185, 201, 225, 0.9)", strong: "rgba(185, 201, 225, 0.96)", text: "#1A1426", accent: "#1A1426", font: "Fredoka", bgimg: "linear-gradient(135deg, #5BCEFA, #F5A9B8, #FFFFFF, #F5A9B8, #5BCEFA)" },
    bi: { panel: "rgba(117, 39, 142, 0.9)", strong: "rgba(117, 39, 142, 0.96)", text: "#FFFFFF", accent: "#FFFFFF", font: "Fredoka", bgimg: "linear-gradient(135deg, #D60270, #D60270, #9B4F96, #0038A8, #0038A8)" },
    pan: { panel: "rgba(181, 142, 132, 0.9)", strong: "rgba(181, 142, 132, 0.96)", text: "#1A1426", accent: "#1A1426", font: "Fredoka", bgimg: "linear-gradient(135deg, #FF218C, #FFD800, #21B1FF)" },
    enby: { panel: "rgba(212, 202, 192, 0.9)", strong: "rgba(212, 202, 192, 0.96)", text: "#1A1426", accent: "#2D2D2D", font: "Fredoka", bgimg: "linear-gradient(rgba(255, 255, 255, 0.45), rgba(255, 255, 255, 0.45)), linear-gradient(135deg, #FFF433, #FFFFFF, #9B59D0, #2D2D2D)" },
    lesbian: { panel: "rgba(232, 167, 169, 0.9)", strong: "rgba(232, 167, 169, 0.96)", text: "#1A1426", accent: "#1A1426", font: "Fredoka", bgimg: "linear-gradient(rgba(255, 255, 255, 0.40), rgba(255, 255, 255, 0.40)), linear-gradient(135deg, #D52D00, #EF7627, #FF9A56, #FFFFFF, #D162A4, #B55690, #A30262)" },
    ace: { panel: "rgba(202, 187, 202, 0.9)", strong: "rgba(202, 187, 202, 0.96)", text: "#1A1426", accent: "#000000", font: "Fredoka", bgimg: "linear-gradient(rgba(255, 255, 255, 0.55), rgba(255, 255, 255, 0.55)), linear-gradient(135deg, #000000, #A3A3A3, #FFFFFF, #800080)" }
  };
  var BASE = PRESETS.glass;

  // ---- runtime state ----
  var cfg = {};
  var squats = 0;
  var locked = false;
  var el = {};
  var saveTimer = null;
  var floatTimer = null;
  var carry = 0;            // gifted subs that have not yet filled a block

  function readConfig(f) {
    f = f || {};
    cfg = {
      decor: readDecor(f),
      cmd: str(f.command, "!squats").toLowerCase().trim(),
      whoCanManage: str(f.whoCanManage, "mods"),
      subsPerBlock: Math.max(1, Math.round(num(f.subsPerBlock, 5))),
      squatsPerBlock: Math.max(1, Math.round(num(f.squatsPerBlock, 5))),
      startCount: Math.max(0, Math.round(num(f.startCount, 0))),
      maxCount: Math.max(0, Math.round(num(f.maxCount, 0))),
      countSingleGifts: bool(f.countSingleGifts, true),
      countNewSubs: bool(f.countNewSubs, false),
      carryLeftover: bool(f.carryLeftover, false),
      debug: bool(f.debug, false),
      label: str(f.label, ""),
      showFloat: bool(f.showFloat, true),
      showLock: bool(f.showLock, true),
      floatPlus: str(f.floatPlus, "+"),
      floatSuffix: str(f.floatSuffix, ""),
      floatMs: Math.round(clamp(num(f.floatSeconds, 1.5), 0.3, 10) * 1000),
      themePreset: str(f.themePreset, "glass"),
      fontFamily: str(f.fontFamily, BASE.font),
      colors: {
        bg: str(f.cText, "#FFFFFF"),
        text: BASE.text,
        accent: str(f.colorPanel, "#000000"),
        blend: bool(f.usePanelGradient, false) ? str(f.panelGradient, "") : "",
        sway: bool(f.panelGradientSway, false) && bool(f.animate, true),
        count: str(f.colorCount, "#FFFFFF"),
        label: str(f.colorLabel, "#FFFFFF"),
        border: str(f.colorBorder, "#FFFFFF"),
        lock: str(f.colorLock, "#FFFFFF"),
        float: str(f.colorFloat, "#FFFFFF"),
        floatBg: str(f.colorFloatBg, "#000000")
      },
      panelOpacity: clamp(num(f.panelOpacity, 0.55), 0, 1),
      usePanelOpacity: bool(f.usePanelOpacity, false),
      look: {
        radius: clamp(num(f.radius, 14), 0, 50),
        padV: clamp(num(f.paddingV, 6), 0, 40),
        padH: clamp(num(f.paddingH, 12), 0, 40),
        gap: clamp(num(f.gap, 1), 0, 20),
        tilt: clamp(num(f.tilt, 0), -20, 20),
        borderW: Math.max(0, num(f.borderWidth, 0)), frame: bool(f.outerFrame, true),
        shadow: bool(f.shadow, false),
        textShadow: bool(f.textShadow, false),
        tail: bool(f.showTail, false),
        countScale: clamp(num(f.countScale, 1), 0.3, 2),
        labelScale: clamp(num(f.labelScale, 1), 0.3, 3),
        floatScale: clamp(num(f.floatScale, 1), 0.3, 3),
        countWeight: str(f.countWeight, "800"),
        labelWeight: str(f.labelWeight, "700"),
        floatWeight: str(f.floatWeight, "700"),
        labelOpacity: clamp(num(f.labelOpacity, 1), 0, 1),
        labelSpacing: clamp(num(f.labelSpacing, 0.03), 0, 0.5),
        popScale: clamp(num(f.popScale, 1.16), 1, 2),
        popMs: clamp(num(f.popSeconds, 0.42), 0.1, 3),
        animate: bool(f.animate, true)
      },
      sounds: {
        enabled: !bool(f.mute, false),
        gift: { url: str(f.giftSound, ""), vol: clamp(num(f.giftSoundVolume, 70), 0, 100) },
        lock: { url: str(f.lockSound, ""), vol: clamp(num(f.lockSoundVolume, 70), 0, 100) },
        unlock: { url: str(f.unlockSound, ""), vol: clamp(num(f.unlockSoundVolume, 70), 0, 100) }
      }
    };
  }

  // A sound is a file uploaded into the widget settings. Each play makes a fresh
  // Audio so quick gifts can overlap, and a browser that refuses to autoplay stays
  // quiet instead of erroring.
  function playSound(kind) {
    var s = cfg.sounds;
    if (!s || !s.enabled || !s[kind] || !s[kind].url) return;
    if (typeof Audio === "undefined") return;
    try {
      var a = new Audio(s[kind].url);
      a.volume = clamp(s[kind].vol / 100, 0, 1);
      var pr = a.play();
      if (pr && typeof pr.catch === "function") pr.catch(function () { /* autoplay refused */ });
    } catch (e) { /* sound is best-effort */ }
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
      return {
        bgimg: panelBlend(cfg.colors.blend, cfg.panelOpacity, cfg.colors.sway),
        bg: cfg.colors.bg, text: cfg.colors.text, accent: rgba(cfg.colors.accent, cfg.panelOpacity), font: cfg.fontFamily,
        count: cfg.colors.count, label: cfg.colors.label, border: cfg.colors.border, frame: cfg.colors.count,
        lock: cfg.colors.lock, float: cfg.colors.float, floatBg: rgba(cfg.colors.floatBg, cfg.panelOpacity)
      };
    }
    // A preset colours the whole sticker from its tones: the box is the panel, the
    // number, outline, padlock and floating text take the accent so each preset
    // reads as itself, and the caption takes the text colour.
    var p = PRESETS[cfg.themePreset] || BASE;
    var solid = cfg.usePanelOpacity ? cfg.panelOpacity : null;
    return {
      bg: p.text, text: p.text, accent: solid === null ? p.panel : colorAt(p.panel, solid), font: p.font,
      count: p.accent, label: p.text, border: p.accent, frame: p.accent, lock: p.accent, float: p.accent,
      floatBg: solid === null ? p.strong : colorAt(p.strong, solid),
      bgimg: solid === null || !p.bgimg ? (p.bgimg || "") : fadeImage(p.bgimg, solid), flagSrc: p.bgimg || ""
    };
  }

  // A pride preset's frame is its flag's stripes, top to bottom, in a ring over the panel's edge.
  function stripeGradient(stripes) {
    var n = stripes.length, parts = [];
    for (var i = 0; i < n; i++) parts.push(stripes[i] + " " + (i * 100 / n) + "% " + ((i + 1) * 100 / n) + "%");
    return "linear-gradient(180deg, " + parts.join(", ") + ")";
  }
  function stripesOf(bgimg) { return String(bgimg || "").match(/#[0-9A-Fa-f]{6}/g) || []; }

  function applyTheme() {
    var t = resolvedTheme();
    var root = el.app;
    root.style.setProperty("--bg", t.bg);
    root.style.setProperty("--text", t.text);
    root.style.setProperty("--accent", t.accent);
    root.style.setProperty("--box-img", t.bgimg || "none");
    swayPanels(t.bgimg);
    root.style.setProperty("--font", '"' + t.font + '", "Baloo 2", "Segoe UI", sans-serif');
    root.style.setProperty("--c-count", t.count);
    root.style.setProperty("--c-label", t.label);
    // The outer frame is a border in the accent colour; with it off, the outline is what the settings describe, if anything.
    // (The sticker is the other way round: its panel is the preset's text colour, and `t.accent` is its panel tone, so the accent is `frame`: a preset's accent, or in Custom the number's colour.)
    var stripes = cfg.look.frame && cfg.themePreset !== "custom" ? stripesOf(t.flagSrc || t.bgimg) : [];
    root.style.setProperty("--frame-img", stripes.length ? stripeGradient(stripes) : "none");
    root.style.setProperty("--c-border", cfg.look.frame ? (stripes.length ? "transparent" : t.frame) : t.border);
    root.style.setProperty("--c-lock", t.lock);
    root.style.setProperty("--c-float", t.float);
    root.style.setProperty("--c-float-bg", t.floatBg);

    var L = cfg.look;
    root.style.setProperty("--radius-pct", String(L.radius));
    root.style.setProperty("--pad-v", String(L.padV));
    root.style.setProperty("--pad-h", String(L.padH));
    root.style.setProperty("--gap", String(L.gap));
    root.style.setProperty("--tilt", L.tilt + "deg");
    root.style.setProperty("--border-w", (L.borderW > 0 ? L.borderW + "px" : (L.frame ? "max(2px, 0.6cqw)" : "0px")));
    root.style.setProperty("--shadow", L.shadow ? "0 8px 20px rgba(0, 0, 0, 0.28)" : "none");
    root.style.setProperty("--text-shadow", L.textShadow ? "0 0.06em 0.18em rgba(0, 0, 0, 0.55)" : "none");
    root.style.setProperty("--tail-display", L.tail ? "block" : "none");
    root.style.setProperty("--count-scale", String(L.countScale));
    root.style.setProperty("--label-scale", String(L.labelScale));
    root.style.setProperty("--float-scale", String(L.floatScale));
    root.style.setProperty("--count-w", L.countWeight);
    root.style.setProperty("--label-w", L.labelWeight);
    root.style.setProperty("--float-w", L.floatWeight);
    root.style.setProperty("--label-opacity", String(L.labelOpacity));
    root.style.setProperty("--label-spacing", L.labelSpacing + "em");
    root.style.setProperty("--pop-scale", String(L.popScale));
    root.style.setProperty("--pop-s", L.popMs + "s");
    root.style.setProperty("--float-s", cfg.floatMs / 1000 + "s");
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
    applyDecor(cfg.decor, el.sticker, cfg.themePreset !== "custom" && stripesOf(t.flagSrc || t.bgimg).length ? stripesOf(t.flagSrc || t.bgimg) : [t.frame], L.animate, t.count);
    document.body.style.background = "transparent";
    loadFont(t.font);
  }

  // BioRhyme is a variable font, so ask for its whole weight range and every
  // boldness the settings offer is drawn for real. Other families are requested
  // plainly because single-weight ones (such as Chicle) reject a weight axis.
  var FONT_WEIGHTS = { "BioRhyme": ":wght@200..800" };

  function loadFont(name) {
    if (!name) return;
    var id = "squat-font-link";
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
      try { SE_API.store.set(STORE_KEY, { squats: squats, locked: locked, carry: carry }); }
      catch (e) { /* store is best-effort */ }
    }, 300);
  }
  function restoreState(done) {
    if (!hasStore() || typeof SE_API.store.get !== "function") { done(false); return; }
    try {
      Promise.resolve(SE_API.store.get(STORE_KEY)).then(function (saved) {
        if (saved && typeof saved === "object" && typeof saved.squats === "number") {
          squats = Math.max(0, Math.round(saved.squats));
          // Saves from before the lock existed have no `locked` key, and an
          // unlocked counter is the kinder thing to come back to.
          locked = saved.locked === true;
          carry = Math.max(0, Math.round(num(saved.carry, 0)));
          done(true);
        } else {
          done(false);
        }
      }).catch(function () { done(false); });
    } catch (e) { done(false); }
  }

  function canManage(roles) {
    if (roles.broadcaster) return true;
    return cfg.whoCanManage === "mods" && roles.mod;
  }

  // ---------------------------------------------------------------------------
  // Squat maths
  // ---------------------------------------------------------------------------
  // Reading the sub count out of a StreamElements subscriber event is fiddly,
  // because a community gift arrives as several events and only one of them holds
  // the real number. The shape (per the StreamElements event reference) is:
  //   - event.bulkGifted        the bomb announcement; event.amount is how many
  //                             subs were gifted, which is the number we want.
  //   - event.isCommunityGift   one recipient inside that bomb, fired once each;
  //                             its amount is a months/streak figure, NOT a count,
  //                             so it must be skipped or the total balloons. This
  //                             is exactly the "+170" a lifetime streak caused.
  //   - event.gifted (alone)    a single targeted gift, which is one sub.
  //   - anything else           a self-sub or resub (no sender): not a gift.
  function giftCount(event) {
    if (bool(event.bulkGifted, false)) return Math.max(0, Math.round(num(event.amount, 0)));
    if (bool(event.isCommunityGift, false) || bool(event.playedAsCommunityGift, false)) return 0;
    if (bool(event.gifted, false)) return cfg.countSingleGifts ? 1 : 0;
    return cfg.countNewSubs ? 1 : 0;       // a self-sub or resub, if the setting says so
  }
  // Whole blocks only, rounded down: 16 subs over blocks of 5 is 3 blocks, so 15
  // squats; 27 is 5 blocks, so 25; anything under a full block adds nothing.
  function squatsForGift(count) {
    return Math.floor(count / cfg.subsPerBlock) * cfg.squatsPerBlock;
  }

  function setSquats(next, kind) {
    next = Math.max(0, Math.round(next));
    if (cfg.maxCount > 0) next = Math.min(next, cfg.maxCount);
    if (kind === "reset") carry = 0;
    var delta = next - squats;
    squats = next;
    saveState();
    render();
    pop();
    var quiet = kind === "load" || kind === "reset" || kind === "set";
    if (cfg.showFloat && !quiet && delta !== 0) {
      floatToast((delta > 0 ? cfg.floatPlus : "") + delta + cfg.floatSuffix);
    }
  }

  // Locking is for the part of the stream where the squats are actually being
  // done: the pile stops growing when chat gifts, but every manual control keeps
  // working so the count can come down as the squats are done.
  function setLocked(next) {
    var was = locked;
    locked = !!next;
    saveState();
    render();
    if (was !== locked) {
      pop();
      playSound(locked ? "lock" : "unlock");
    }
  }

  function handleGift(event) {
    event = event || {};
    if (cfg.debug && typeof console !== "undefined" && console.log) {
      // So a surprising payload on a real stream can be read straight from the
      // browser-source console, instead of being guessed at from the outside.
      try { console.log("[squat-tracker] subscriber-latest", JSON.stringify(event)); }
      catch (e) { console.log("[squat-tracker] subscriber-latest", event); }
    }
    if (locked) return;
    var count = giftCount(event);
    if (count <= 0) return;
    var add;
    if (cfg.carryLeftover) {
      // Subs short of a block are kept, so 3 gifted and then 3 more make a block.
      var total = carry + count;
      var blocks = Math.floor(total / cfg.subsPerBlock);
      carry = total - blocks * cfg.subsPerBlock;
      add = blocks * cfg.squatsPerBlock;
      if (add <= 0) { saveState(); return; }
    } else {
      add = squatsForGift(count);
      if (add <= 0) return;
    }
    setSquats(squats + add, "gift");
    playSound("gift");
  }

  // Partial corrections from chat: "+5" / "-5" (or a bare "5") adjust relative to
  // the current count; "set 30" / "=30" put it to an exact number.
  function applyAdjustment(rest) {
    var m = String(rest).trim().match(/^(set\s+|=\s*)?([+-]?\d+)$/i);
    if (!m) return;
    var n = parseInt(m[2], 10);
    if (isNaN(n)) return;
    if (m[1]) setSquats(n, "set");
    else setSquats(squats + n, "adjust");
  }

  // ---------------------------------------------------------------------------
  // Event handling
  // ---------------------------------------------------------------------------
  function handleMessage(data) {
    if (!data) return;
    var text = String(data.text || "").trim();
    if (!text) return;
    var first = text.toLowerCase().split(/\s+/)[0];
    var rest = text.replace(/^\S+\s*/, "").trim();
    var roles = rolesOf(data);

    if (first !== cfg.cmd) return;
    if (!rest) { pop(); return; }             // a plain !squats just draws the eye to it
    if (!canManage(roles)) return;
    // One command word with verbs after it: !squats reset, !squats lock, !squats unlock, or an adjustment.
    switch (rest.toLowerCase()) {
      case "reset": setSquats(0, "reset"); break;
      case "lock": setLocked(true); break;
      case "unlock": setLocked(false); break;
      default: applyAdjustment(rest);
    }
  }

  function handleButton(field) {
    switch (field) {
      case "btnGiftBomb": handleGift({ bulkGifted: true, amount: 16 }); break;
      case "btnPlus": setSquats(squats + cfg.squatsPerBlock, "adjust"); break;
      case "btnMinus": setSquats(squats - cfg.squatsPerBlock, "adjust"); break;
      case "btnReset": setSquats(0, "reset"); break;
      case "btnLock": setLocked(!locked); break;
      case "btnSoundGift": playSound("gift"); break;
      case "btnSoundLock": playSound("lock"); break;
      case "btnSoundUnlock": playSound("unlock"); break;
    }
  }

  // ---------------------------------------------------------------------------
  // Rendering
  // ---------------------------------------------------------------------------
  function render() {
    if (el.count) el.count.textContent = String(squats);
    if (el.label) {
      var has = !!(cfg.label && cfg.label.length);
      el.label.hidden = !has;
      el.label.textContent = has ? cfg.label : "";
    }
    if (el.lock) el.lock.hidden = !(locked && cfg.showLock);
    fitWords();
  }

  var fitListening = false;
  // The sticker keeps its size, so what is on it shrinks until it fits across.
  function fitWords() {
    shrinkToFit(el.count, "--count-fit");
    shrinkToFit(el.label, "--label-fit");
  }
  function shrinkToFit(node, property) {
    if (!node || !node.style || !node.style.setProperty) return;
    node.style.setProperty(property, "1");
    var have = node.clientWidth, want = node.scrollWidth;
    // A DOM with no layout reports nothing, and nothing is changed.
    if (!(have > 0) || !(want > have)) return;
    var size = have / want;
    node.style.setProperty(property, size.toFixed(3));
    for (var i = 0; i < 8 && node.scrollWidth > node.clientWidth; i++) {
      size *= 0.95;
      node.style.setProperty(property, size.toFixed(3));
    }
  }
  function pop() {
    if (!el.sticker) return;
    el.sticker.classList.remove("pop");
    void el.sticker.offsetWidth; // reflow so the animation retriggers
    el.sticker.classList.add("pop");
  }
  function floatToast(txt) {
    if (!el.float) return;
    el.float.textContent = txt;
    el.float.hidden = false;
    el.float.style.animation = "none";
    void el.float.offsetWidth;
    el.float.style.animation = "";
    if (floatTimer) clearTimeout(floatTimer);
    floatTimer = setTimeout(function () { el.float.hidden = true; }, cfg.floatMs);
  }

  window.addEventListener("onEventReceived", function (obj) {
    if (!obj || !obj.detail) return;
    var listener = obj.detail.listener;
    var event = obj.detail.event || {};
    if (listener === "message") handleMessage(event.data || {});
    else if (listener === "widget-button") handleButton(event.field);
    else if (listener === "subscriber-latest") handleGift(event);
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

  window.addEventListener("onWidgetLoad", function (obj) {
    var fieldData = (obj && obj.detail && obj.detail.fieldData) || {};
    readConfig(fieldData);

    squats = 0;
    carry = 0;
    locked = false;
    el.app = document.getElementById("squat-app");
    el.sticker = document.getElementById("squat-sticker");
    el.count = document.getElementById("squat-count");
    el.label = document.getElementById("squat-label");
    if (!fitListening && typeof window.addEventListener === "function") {
      fitListening = true;
      window.addEventListener("resize", fitWords);
      if (typeof document !== "undefined" && document.fonts) {
        if (document.fonts.ready) document.fonts.ready.then(fitWords);
        if (document.fonts.addEventListener) document.fonts.addEventListener("loadingdone", fitWords);
      }
    }
    el.lock = document.getElementById("squat-lock");
    el.float = document.getElementById("squat-float");

    applyTheme();

    // The starting count only applies the first time, when the store had nothing
    // to restore; after that a browser-source refresh keeps whatever we counted.
    restoreState(function (restored) {
      if (!restored) squats = cfg.startCount;
      render();
    });
  });
})();
