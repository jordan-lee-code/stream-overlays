/* Copyright (c) 2026 Jordan Lee (https://ko-fi.com/journeyingjordan). Released under the MIT licence: this notice must be kept in copies and substantial portions of the code. See LICENSE. */
/* Unified Bar Overlay. StreamElements custom widget logic. */
(function () {
  "use strict";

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
  // The settings every overlay in this set shares. Each widget adds its own on top.
  function readCommon(f, d) {
    f = f || {}; d = d || {};
    return {
      command: str(f.command, d.command || "!command"),
      whoCanManage: str(f.whoCanManage, "mods"),
      title: txt(f.title, d.title || ""),
      showTitle: bool(f.showTitle, true),
      themePreset: str(f.themePreset, "glass"),
      colorPanel: str(f.colorPanel, "#000000"),
      panelGradient: bool(f.usePanelGradient, false) ? str(f.panelGradient, "") : "",
      panelSway: bool(f.panelGradientSway, false) && bool(f.animate, true),
      panelOpacity: num(f.panelOpacity, 0.55),
      usePanelOpacity: bool(f.usePanelOpacity, false),
      cText: str(f.cText, "#FFFFFF"),
      cAccent: str(f.cAccent, "#FFFFFF"),
      cTrack: str(f.cTrack, "#444444"),
      cWarn: str(f.cWarn, "#D64545"),
      fontFamily: str(f.fontFamily, "BioRhyme"),
      radius: Math.max(0, num(f.radius, 24)),
      borderWidth: Math.max(0, num(f.borderWidth, 0)),
      borderColor: str(f.borderColor, "#FFFFFF"),
      outerFrame: bool(f.outerFrame, true),
      shadow: bool(f.shadow, false),
      pad: Math.max(0, num(f.pad, 0.5)),
      weight: clamp(num(f.weight, 800), 100, 900),
      animate: bool(f.animate, true),
      fit: bool(f.fit, true),
      fillBox: bool(f.fillBox, true),
      mute: bool(f.mute, false),
      debug: bool(f.debug, false),
      decor: readDecor(f)
    };
  }
  // A preset's panel colour and its background picture, made as solid as the Panel opacity setting says. A colour (hex or rgb) takes that
  // opacity outright. A picture, such as a flag, has each of its colours made that much more see-through, so the stripes fade too.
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
  function withOpacity(p, a) {
    var out = {}, k;
    for (k in p) { if (p.hasOwnProperty(k)) out[k] = p[k]; }
    out.panel = colorAt(p.panel, a);
    if (p.strong) out.strong = colorAt(p.strong, a);
    if (p.bgimg) out.bgimg = fadeImage(p.bgimg, a);
    return out;
  }
  function clearPanel(t) {
    if (t.bgimg) return false;
    var m = /^rgba\(\s*[\d.]+\s*,\s*[\d.]+\s*,\s*[\d.]+\s*,\s*([\d.]+)\s*\)$/.exec(String(t.panel || "").trim());
    return !!m && parseFloat(m[1]) < 0.05;
  }
  function haloFor(color) {
    var m = /^#?([0-9a-f]{6})$/i.exec(String(color || "").trim()), n = m ? parseInt(m[1], 16) : 0xFFFFFF;
    var light = (((n >> 16) & 255) * 299 + ((n >> 8) & 255) * 587 + (n & 255) * 114) / 1000 > 140;
    var h = light ? "0, 0, 0" : "255, 255, 255";
    return "0 0 0.1em rgba(" + h + ", 0.9), 0 0.04em 0.35em rgba(" + h + ", 0.75)";
  }
  function themeOf(c) {
    var p = c.themePreset !== "custom" ? PRESETS[c.themePreset] : null;
    if (p) return c.usePanelOpacity ? withOpacity(p, clamp(c.panelOpacity, 0, 1)) : p;
    return { panel: rgba(c.colorPanel, c.panelOpacity), text: c.cText, accent: c.cAccent, track: c.cTrack, alarm: c.cWarn, font: c.fontFamily, bgimg: panelBlend(c.panelGradient, c.panelOpacity, c.panelSway) };
  }
  function loadFont(linkId, name) {
    if (!name || typeof document === "undefined" || !document.head) return;
    var link = byId(linkId);
    if (!link) {
      link = document.createElement("link");
      link.id = linkId; link.rel = "stylesheet";
      document.head.appendChild(link);
    }
    link.href = "https://fonts.googleapis.com/css2?family=" + encodeURIComponent(name).replace(/%20/g, "+") + ":wght@400;700;800&display=swap";
  }
  // A flag is a list of stripes, top to bottom. A bar can wear it as horizontal bands.
  function flagGradient(stripes) {
    var n = stripes.length, parts = [];
    for (var i = 0; i < n; i++) parts.push(stripes[i] + " " + (i * 100 / n) + "% " + ((i + 1) * 100 / n) + "%");
    return "linear-gradient(180deg, " + parts.join(", ") + ")";
  }
  function applyCommonTheme(c, root, app, fontLinkId) {
    var t = themeOf(c), s = app.style;
    s.setProperty("--w-bg", t.panel);
    s.setProperty("--w-text", t.text);
    s.setProperty("--w-accent", t.accent);
    s.setProperty("--w-track", t.track);
    s.setProperty("--w-alarm", t.alarm);
    s.setProperty("--w-flag", t.flag ? flagGradient(t.flag) : t.accent);
    s.setProperty("--w-bgimg", t.bgimg || "none");
    swayPanels(t.bgimg);
    s.setProperty("--w-edge", t.flag ? "inset 0 0 0 1px rgba(20, 16, 38, 0.38)" : "none");
    s.setProperty("--w-font", '"' + t.font + '", Georgia, serif');
    // The radius is the size it has in a box 420 wide, and grows and shrinks with the box, as the text and the frame do.
    s.setProperty("--w-radius", "calc(" + c.radius + " * 100cqw / 420)");
    s.setProperty("--w-pad", c.pad);
    s.setProperty("--w-weight", c.weight);
    // The outer frame: a border round the widget in the accent colour, as thick as the Outline setting says, or, left at 0,
    // a default that grows with the box. With the frame off it is the plain outline the settings describe, if there is one.
    // A preset with no box (Text only) has no frame or shadow either, since they would draw the box it is meant to be without,
    // unless an outline thickness has been set on purpose.
    var bare = clearPanel(t) && c.themePreset !== "custom", frame = c.outerFrame && !bare;
    var bw = c.borderWidth > 0 ? c.borderWidth + "px" : (frame ? "max(2px, 0.6cqw)" : "0px");
    // A pride preset draws the frame in its flag's stripes, as a ring on the panel (see the stylesheet), and the border is then
    // only the room it takes.
    var stripes = frame && t.flag;
    s.setProperty("--w-border", bw + " solid " + (frame ? (stripes ? "transparent" : t.accent) : c.borderColor));
    s.setProperty("--w-frame-w", bw);
    s.setProperty("--w-frame-img", stripes ? flagGradient(t.flag) : "none");
    s.setProperty("--w-shadow", c.shadow && !bare ? "0 0.3em 1.2em rgba(0, 0, 0, 0.45)" : "none");
    // With no box behind the words (a clear panel) they get a soft halo, dark round light words and light round dark ones,
    // so they stay readable over whatever the stream is showing.
    app.style.textShadow = clearPanel(t) ? haloFor(t.text) : "";
    // In StreamElements the widget is the whole page of a frame the size of its box, but that page is only as tall as its content, so
    // "100% of the box" came out as "as tall as the card": nothing could fill the box, and a card whose text grew went past it
    // without shrinking to fit. The height of the frame's viewport is the box, so inside a frame it is used. A widget that is not in a
    // frame (the dev page, which draws it in a box of its own inside a bigger page) keeps the box it was given.
    var framed = false;
    try { framed = window.self !== window.top; } catch (e) { framed = true; }
    if (framed) {
      root.style.height = "100vh";
      // The frame is the box, so nothing in it scrolls: a card a fraction of a pixel too tall must not bring up a scrollbar.
      if (document.body && document.body.style) { document.body.style.margin = "0"; document.body.style.overflow = "hidden"; }
      if (document.documentElement && document.documentElement.style) document.documentElement.style.overflow = "hidden";
    }
    root.classList.toggle("no-motion", !c.animate);
    // The panel is as tall as the box, so it stays where it was put as entries come and go. The stylesheet does the rest.
    root.classList.toggle("fill", !!c.fillBox);
    applyDecor(c.decor, app, t.flag || [t.accent], c.animate, t.text);
    watchFit(root, app, c.fit);
    loadFont(fontLinkId, t.font);
    return t;
  }
  function canManage(c, roles) {
    if (roles.broadcaster) return true;
    return c.whoCanManage === "mods" && roles.mod;
  }
  function playUrl(c, url, volume) {
    if (c.mute || !url || typeof Audio === "undefined") return;
    try {
      var a = new Audio(url);
      a.volume = clamp(volume / 100, 0, 1);
      var p = a.play();
      if (p && typeof p.catch === "function") p.catch(function () {});
    } catch (e) { /* a sound that will not play is never worth breaking the widget */ }
  }
  function hasStore() {
    return typeof SE_API !== "undefined" && SE_API && SE_API.store && typeof SE_API.store.set === "function";
  }
  function storeSave(key, value) {
    if (!hasStore()) return;
    try { SE_API.store.set(key, value); } catch (e) { /* it still works unsaved */ }
  }
  function storeLoad(key, done) {
    if (!hasStore() || typeof SE_API.store.get !== "function") { done(null); return; }
    var got = SE_API.store.get(key);
    if (got && typeof got.then === "function") got.then(done, function () { done(null); });
    else done(got);
  }
  function debugLog(c, tag, listener, event) {
    if (!c.debug || typeof console === "undefined" || !console.log) return;
    try { console.log("[" + tag + "]", listener, JSON.stringify(event)); } catch (e) { /* unprintable payloads are skipped */ }
  }
  // ---- end of the shared settings and theme ----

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

  var TICK_MS = 250, SLOTS = 6;
  // In Stream Machine each bar and column keeps its own counts and cards. The first one keeps the plain name.
  function keyName() {
    var app = window.__streamMachine;
    return "unifiedbar_v1" + (app && app.id && app.id !== "unified-bar" ? "_" + app.id : "");
  }
  var el = {}, cfg = {};
  var state = null, loaded = false, waiting = [];
  var feeds = { hype: null, roster: null, music: null, goalFed: false };
  var slots = [];                  // what is on screen: one for each part of the bar that has cards
  var urgent = {};                 // card -> until when it goes to the front
  var hidden = false;

  var NAMES = { hype: 1, goal: 1, bitgoal: 1, subgoal: 1, topbits: 1, topgifter: 1, latest: 1, tier3: 1, music: 1, queue: 1, clock: 1, message: 1 };
  var ALIASES = { hypetrain: "hype", goals: "goal", bits: "bitgoal", subs: "subgoal", top: "topbits", gifter: "topgifter", last: "latest", spotify: "music", nowplaying: "music", songqueue: "queue", songs: "queue", nextsong: "queue", time: "clock" };
  var KINDS = { golden_kappa: "Golden Kappa ", treasure: "Treasure ", mythic: "Mythic " };

  function now() { return Date.now(); }

  // ---------------------------------------------------------------------------
  // Settings
  // ---------------------------------------------------------------------------
  function readConfig(f) {
    f = f || {};
    var c = readCommon(f, { title: "", command: "!bar" }), i;
    var usual = ["hype", "goal", "topbits, topgifter, latest, tier3", "music", "", ""];
    var typed = [f.slot1, f.slot2, f.slot3, f.slot4, f.slot5, f.slot6];
    c.slots = [];
    for (i = 0; i < SLOTS; i++) c.slots.push(cardsIn(txt(typed[i], usual[i])));
    c.rotateSeconds = clamp(num(f.rotateSeconds, 8), 2, 600);
    c.urgentSeconds = clamp(num(f.urgentSeconds, 10), 0, 600);
    c.showIcons = bool(f.showIcons, true);
    c.showDividers = bool(f.showDividers, true);
    c.bitsTarget = Math.max(1, num(f.bitsTarget, 5000));
    c.bitsStep = Math.max(0, num(f.bitsStep, 500));
    c.bitsStart = Math.max(0, num(f.bitsStart, 0));
    c.subsTarget = Math.max(1, num(f.subsTarget, 50));
    c.subsStep = Math.max(0, num(f.subsStep, 10));
    c.subsStart = Math.max(0, num(f.subsStart, 0));
    c.gapMs = clamp(num(f.newStreamHours, 6), 0.5, 72) * 3600000;
    c.tier3Names = txt(f.tier3Names, "");
    c.musicEmpty = txt(f.musicEmpty, "No music playing");
    c.queueShow = clamp(Math.floor(num(f.queueShow, 3)), 1, 10);
    c.queueRequestsOnly = bool(f.queueRequestsOnly, false);
    c.queueEmpty = txt(f.queueEmpty, "No songs queued");
    c.messageTitle = txt(f.messageTitle, "Welcome in");
    c.messageLine = txt(f.messageLine, "Grab a drink and get comfy");
    c.hour24 = bool(f.hour24, true);
    c.textSize = Math.max(0.5, num(f.textSize, 1.15));
    c.column = f.direction === "down";
    c.column = f.direction === "down";
    c.headScale = clamp(num(f.headScale, 1.5), 0.5, 4);
    c.lineScale = clamp(num(f.lineScale, 0.9), 0.3, 3);
    return c;
  }

  // A card is one of the built in names, or "overlay:" and the end of another overlay's browser source address.
  function cardName(word) {
    var w = String(word).replace(/^\s+|\s+$/g, "").toLowerCase();
    var m = /^overlay:\s*([a-z0-9][a-z0-9-]{0,60})$/.exec(w);
    if (m) return m[1].indexOf("unified-bar") === 0 ? "" : "overlay:" + m[1];      // a bar inside itself would never end
    w = w.replace(/[\s_-]/g, "");
    if (ALIASES.hasOwnProperty(w)) w = ALIASES[w];
    return NAMES.hasOwnProperty(w) ? w : "";
  }
  function cardsIn(text) {
    var out = [];
    String(text).split(",").forEach(function (w) { var n = cardName(w); if (n && out.indexOf(n) === -1) out.push(n); });
    return out;
  }

  // ---------------------------------------------------------------------------
  // What is kept
  // ---------------------------------------------------------------------------
  function freshState() {
    return { bits: cfg.bitsStart, subs: cfg.subsStart, bitsTarget: cfg.bitsTarget, subsTarget: cfg.subsTarget, setup: setup(),
      session: { bits: 0, cheers: {}, gifts: {}, latest: null }, t3: {}, slots: null, from: "", hidden: false, lastSeen: now() };
  }
  function setup() { return [cfg.bitsTarget, cfg.subsTarget, cfg.bitsStart, cfg.subsStart].join("/"); }
  function settled() {
    // A change to the goals' settings sets the goals afresh from them.
    if (state.setup !== setup()) { state.bits = cfg.bitsStart; state.subs = cfg.subsStart; state.bitsTarget = cfg.bitsTarget; state.subsTarget = cfg.subsTarget; state.setup = setup(); }
    // Cards moved from chat hold until the cards are changed in the settings.
    if (state.slots && state.from !== JSON.stringify(cfg.slots)) state.slots = null;
    if (now() - state.lastSeen > cfg.gapMs) state.session = { bits: 0, cheers: {}, gifts: {}, latest: null };
    state.lastSeen = now();
    raise();
  }
  function raise() {
    if (cfg.bitsStep > 0) while (state.bits >= state.bitsTarget) state.bitsTarget += cfg.bitsStep;
    if (cfg.subsStep > 0) while (state.subs >= state.subsTarget) state.subsTarget += cfg.subsStep;
  }
  function save() { if (loaded) { state.lastSeen = now(); storeSave(keyName(), state); } }
  function wanted() { return state && state.slots ? state.slots : cfg.slots; }

  // ---------------------------------------------------------------------------
  // The cards
  // ---------------------------------------------------------------------------
  function two(n) { return n < 10 ? "0" + n : String(n); }
  function clockWords(seconds) {
    seconds = Math.max(0, Math.floor(seconds));
    var h = Math.floor(seconds / 3600), m = Math.floor(seconds % 3600 / 60);
    return (h ? h + ":" + two(m) : String(m)) + ":" + two(seconds % 60);
  }
  function commas(n) { return String(Math.floor(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ","); }
  function leader(table) {
    var best = null;
    Object.keys(table).forEach(function (k) { if (!best || table[k].total > best.total) best = table[k]; });
    return best;
  }
  function tier3People() {
    var out = [], have = {};
    function add(n) { n = String(n || "").replace(/^\s+|\s+$/g, ""); if (n && !have[n.toLowerCase()]) { have[n.toLowerCase()] = true; out.push(n); } }
    if (feeds.roster) feeds.roster.forEach(function (p) { if (p) add(p.name); });
    else Object.keys(state.t3).forEach(function (k) { if (now() - state.t3[k].at < 31 * 86400000) add(state.t3[k].name); });
    cfg.tier3Names.split(",").forEach(add);
    return out;
  }

  function hypeCard() {
    var h = feeds.hype;
    if (!h) return null;
    var t = now() / 1000, k = h.kickoff || {}, level = h.stream ? num(h.stream.level, 0) : 0;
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

  // A column is too narrow to say this as well without the line being cut short.
  function thisStream() { return cfg.column ? "" : " · This stream"; }

  function card(name, slot) {
    var s = state.session, top, e;
    if (name === "hype") return hypeCard();
    if (name === "goal") return { icon: "gem", head: Math.floor(state.bits) + "/" + Math.floor(state.bitsTarget), sub: commas(s.bits) + " Bits today · Subs " + Math.floor(state.subs) + "/" + Math.floor(state.subsTarget), fill: clamp(state.bits / state.bitsTarget, 0, 1) };
    if (name === "bitgoal") return { icon: "gem", head: Math.floor(state.bits) + "/" + Math.floor(state.bitsTarget), sub: "Bits goal", fill: clamp(state.bits / state.bitsTarget, 0, 1) };
    if (name === "subgoal") return { icon: "star", head: Math.floor(state.subs) + "/" + Math.floor(state.subsTarget), sub: "Sub goal", fill: clamp(state.subs / state.subsTarget, 0, 1) };
    if (name === "topbits") { top = leader(s.cheers); return top ? { icon: "circles", head: top.name, sub: "Top Bits supporter · " + commas(top.total) + " Bits" + thisStream() } : null; }
    if (name === "topgifter") { top = leader(s.gifts); return top ? { icon: "gift", head: top.name, sub: "Top gifter · " + commas(top.total) + (top.total === 1 ? " sub" : " subs") + thisStream() } : null; }
    if (name === "latest") { e = s.latest; return e ? { icon: "heart", head: e.name, sub: e.what } : null; }
    if (name === "tier3") {
      var people = tier3People();
      if (!people.length) return null;
      return { icon: "crown", head: people[(slot.turns.tier3 || 0) % people.length], sub: "Tier 3 supporter" };
    }
    if (name === "music") {
      var m = feeds.music;
      if (!m) return null;
      return m.playing && m.title ? { icon: "note", head: String(m.title), sub: String(m.artist || ""), fill: num(m.length, 0) > 0 ? clamp((num(m.at, 0) + (now() - m.heard) / 1000) / m.length, 0, 1) : undefined }
        : cfg.musicEmpty ? { icon: "note", head: cfg.musicEmpty, sub: "" } : null;
    }
    if (name === "queue") {
      var q = feeds.queue;
      if (!q) return null;
      var songs = q.songs.filter(function (one) { return !cfg.queueRequestsOnly || one.by; });
      if (!songs.length) return cfg.queueEmpty ? { icon: "list", head: cfg.queueEmpty, sub: "", idle: true } : null;
      var at = (slot.turns.queue || 0) % Math.min(songs.length, cfg.queueShow), song = songs[at];
      var place = at ? "#" + (at + 1) + " in the queue" : "Up next";
      return { icon: "list", head: song.title, sub: place + (song.by ? " \u00b7 for " + song.by : song.artist ? " \u00b7 " + song.artist : "") };
    }
    if (name === "clock") { var d = new Date(now()), hr = d.getHours(); return { icon: "clock", head: (cfg.hour24 ? two(hr) : String(hr % 12 || 12)) + ":" + two(d.getMinutes()) + (cfg.hour24 ? "" : hr < 12 ? " AM" : " PM"), sub: "Local time" }; }
    if (name === "message") return cfg.messageTitle || cfg.messageLine ? { icon: "megaphone", head: cfg.messageTitle, sub: cfg.messageLine } : null;
    return null;
  }
  // Another overlay can only be shown inside this one where both come from the same place, which is Stream Machine.
  function canFrame() { return !!(window.__streamMachine); }
  function available(name, slot) { return name.indexOf("overlay:") === 0 ? canFrame() : !!card(name, slot); }
  function pressing(name) { return urgent[name] > now() || (name === "hype" && !!feeds.hype && (feeds.hype.phase === "running" || feeds.hype.phase === "building")); }
  function push(name) { if (cfg.urgentSeconds > 0) urgent[name] = now() + cfg.urgentSeconds * 1000; }

  // ---------------------------------------------------------------------------
  // Building the bar
  // ---------------------------------------------------------------------------
  function made(tag, className, parent) {
    var node = document.createElement(tag);
    node.className = className;
    if (parent) parent.appendChild(node);
    return node;
  }
  function address(name) {
    var preview = window.__streamMachine && window.__streamMachine.preview;
    return "/o/" + encodeURIComponent(name.slice(8)) + (preview ? "?preview=1&own=1" : "");
  }
  // The bar is only rebuilt when its cards change, so that an overlay inside it is loaded once and carries on.
  function build() {
    var lists = wanted(), shape = JSON.stringify(lists);
    if (el.shape === shape) return;
    el.shape = shape;
    slots.forEach(function (s) { el.app.removeChild(s.node); });
    slots = [];
    lists.forEach(function (list, i) {
      if (!list.length) return;
      var node = made("div", "ub-slot" + (list.some(function (n) { return n.indexOf("overlay:") === 0; }) && canFrame() ? " framed" : ""), el.app), face = made("div", "ub-card", node);
      var slot = { number: i + 1, cards: list.slice(), node: node, face: face, current: "", since: now(), turns: {}, frames: {}, key: "" };
      slot.icon = made("div", "ub-icon", face);
      slot.badge = made("span", "ub-badge", slot.icon);
      var body = made("div", "ub-body", face);
      slot.head = made("div", "ub-head", body);
      slot.bar = made("div", "ub-bar", body);
      slot.fill = made("div", "ub-fill", slot.bar);
      slot.sub = made("div", "ub-sub", body);
      list.forEach(function (name) {
        if (name.indexOf("overlay:") !== 0 || !canFrame()) return;
        var frame = made("iframe", "ub-frame", node);
        frame.setAttribute("scrolling", "no");
        frame.setAttribute("title", name.slice(8));
        frame.src = address(name);
        frame.hidden = true;
        slot.frames[name] = frame;
      });
      slots.push(slot);
    });
  }

  // Which card a part of the bar shows now. One with something pressing goes to the front; otherwise they take turns, and
  // one with nothing to say is passed over.
  function choose(slot) {
    var open = slot.cards.filter(function (n) { return available(n, slot); });
    // An empty queue only says so where its part would otherwise have nothing, so that it does not take turns with real news.
    if (open.length > 1 && open.indexOf("queue") !== -1 && card("queue", slot).idle) open.splice(open.indexOf("queue"), 1);
    if (!open.length) return "";
    // A train is the one thing that will not wait, so it comes before any other news.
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
    var name = choose(slot);
    var changed = name !== slot.current;
    slot.current = name;
    slot.node.hidden = !name;
    if (!name) { slot.key = ""; return false; }
    var framed = name.indexOf("overlay:") === 0;
    slot.face.hidden = framed;
    Object.keys(slot.frames).forEach(function (n) { slot.frames[n].hidden = n !== name; });
    if (changed) { slot.node.classList.remove("in"); void slot.node.offsetWidth; slot.node.classList.add("in"); }
    if (framed) return true;
    var v = card(name, slot);
    var key = [name, v.icon, v.badge, v.head, v.sub, v.fill].join("|");
    if (key === slot.key) return true;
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
    fitLine(slot.head); fitLine(slot.sub);
    return true;
  }

  function render() {
    if (!el.app || !state) return;
    build();
    var shown = 0;
    slots.forEach(function (s) { if (draw(s)) shown += 1; });
    el.root.hidden = state.hidden || !shown;
    el.app.classList.toggle("lines", !!cfg.showDividers);
  }

  // ---------------------------------------------------------------------------
  // What happens
  // ---------------------------------------------------------------------------
  function tally(table, name, amount) {
    var low = name.toLowerCase(), before = leader(table);
    var kept = table[low] || (table[low] = { name: name, total: 0 });
    kept.total += amount;
    var after = leader(table);
    return !before || after.name !== before.name;
  }
  function latest(name, what) { if (name) { state.session.latest = { name: String(name).slice(0, 40), what: what }; push("latest"); } }
  function addBits(n) { state.bits += n; state.session.bits += n; raise(); push("goal"); push("bitgoal"); }

  function onSub(e) {
    var name = String(e.name || ""), tier = String(e.tier);
    if (tier === "3000" && !e.bulkGifted && name) {
      var low = name.toLowerCase(), known = tier3People().some(function (n) { return n.toLowerCase() === low; });
      state.t3[low] = { name: name.slice(0, 40), at: now() };
      if (feeds.roster && !known) feeds.roster.push({ name: name });
      if (!known) push("tier3");
    }
    if (e.isCommunityGift) return;                                   // counted already, with the gift as a whole
    var count = e.bulkGifted ? Math.max(0, Math.floor(num(e.amount, 0))) : 1;
    state.subs += count; raise(); push("subgoal");
    if (e.bulkGifted || e.gifted) {
      var giver = String(e.sender || e.name || "").slice(0, 40);
      if (giver && count) { if (tally(state.session.gifts, giver, count)) push("topgifter"); latest(giver, count === 1 ? "Gifted a sub" : "Gifted " + count + " subs"); }
    } else latest(name, num(e.amount, 1) > 1 ? "Resubscribed · " + Math.floor(e.amount) + " months" : "Subscribed");
  }
  function onCheer(e) {
    var n = Math.floor(num(e.amount, 0)), name = String(e.name || "").slice(0, 40);
    if (!(n > 0)) return;
    if (!feeds.goalFed) addBits(n);
    if (name) { if (tally(state.session.cheers, name, n)) push("topbits"); latest(name, "Cheered " + commas(n) + " Bits"); }
  }

  function onChat(event) {
    var d = (event && event.data) || {};
    var words = String(d.text || "").replace(/^\s+|\s+$/g, "").split(/\s+/);
    if (words[0].toLowerCase() !== cfg.command.toLowerCase() || !canManage(cfg, rolesOf(d))) return;
    var verb = String(words[1] || "").toLowerCase(), slot, name, lists;
    if (verb === "hide") state.hidden = true;
    else if (verb === "show" && !words[2]) state.hidden = false;
    else if (verb === "next") slots.forEach(function (s) { s.since = 0; });
    else if (verb === "reset") { state.slots = null; state.hidden = false; }
    else if (verb === "add") {
      slot = parseInt(words[words.length - 1], 10);                  // !bar add clock 2: what, then where
      name = cardName(words.slice(2, -1).join(""));
      if (!name || !(slot >= 1 && slot <= SLOTS)) return;
      lists = JSON.parse(JSON.stringify(wanted()));
      if (lists[slot - 1].indexOf(name) === -1) lists[slot - 1].push(name);
      state.slots = lists; state.from = JSON.stringify(cfg.slots); push(name);
    } else if (verb === "remove" || verb === "clear") {
      var part = parseInt(words[words.length - 1], 10), where = !isNaN(part) && words.length > 2;
      name = verb === "remove" ? cardName(words.slice(2, where ? -1 : words.length).join("")) : "";
      if (verb === "remove" ? !name : !(where && words.length === 3)) return;
      lists = wanted().map(function (list, i) {
        if (where && i !== part - 1) return list.slice();
        return name ? list.filter(function (n) { return n !== name; }) : [];
      });
      state.slots = lists; state.from = JSON.stringify(cfg.slots);
    } else if (verb === "show") {
      name = cardName(words.slice(2).join(""));
      if (!name) return;
      urgent[name] = now() + Math.max(cfg.urgentSeconds, cfg.rotateSeconds) * 1000;
    } else if (verb === "set") {
      var what = cardName(words[2] || ""), value = parseFloat(words[3]), goal = /goal$/i.test(String(words[2] || ""));
      if (!(value >= 0)) return;
      if (/^bits?goal$/i.test(words[2]) && value > 0) state.bitsTarget = value;
      else if (/^subs?goal$/i.test(words[2]) && value > 0) state.subsTarget = value;
      else if (what === "bitgoal" && !goal) state.bits = value;
      else if (what === "subgoal" && !goal) state.subs = value;
      else return;
      raise();
    } else return;
    save(); render();
  }

  function listOf(v) { return Object.prototype.toString.call(v) === "[object Array]" ? v : null; }
  function handle(listener, event) {
    var e = event || {};
    if (listener === "message") { onChat(e); return; }
    if (listener === "subscriber-latest") onSub(e);
    else if (listener === "cheer-latest") onCheer(e);
    else if (listener === "follower-latest") latest(e.name, "Followed");
    else if (listener === "tip-latest") latest(e.name, "Tipped " + (e.currency ? e.currency + " " : "") + num(e.amount, 0));
    else if (listener === "raid-latest") latest(e.name, "Raided with " + commas(num(e.amount, 0)));
    else if (listener === "hype-train") { feeds.hype = e.phase ? e : null; render(); return; }
    else if (listener === "tier3-roster") { feeds.roster = listOf(e.people) ? e.people.slice() : null; render(); return; }
    else if (listener === "bar-music") {
      var was = feeds.music;
      feeds.music = { playing: e.playing === true, title: String(e.title || ""), artist: String(e.artist || ""), at: num(e.at, 0), length: num(e.length, 0), heard: now() };
      if (was && feeds.music.playing && was.title !== feeds.music.title) push("music");
      render(); return;
    }
    else if (listener === "bar-queue") {
      feeds.queue = { songs: (listOf(e.songs) || []).filter(function (one) { return one && one.title; }).map(function (one) {
        return { title: String(one.title), artist: String(one.artist || ""), by: String(one.by || "") };
      }) };
      render(); return;
    }
    else if (listener === "goal-feed") { if (e.kind === "bits") feeds.goalFed = e.on === true; return; }
    else if (listener === "goal-bits") { if (feeds.goalFed && num(e.amount, 0) > 0) addBits(Math.floor(e.amount)); }
    else return;
    save(); render();
  }

  function applyLook() {
    applyCommonTheme(cfg, el.root, el.app, "ub-font-link");
    var s = el.app.style;
    // Sizes are shares of the width, and a column is about a quarter as wide as a bar.
    s.setProperty("--ub-size", Math.round(cfg.textSize * (cfg.column ? 4 : 1) * 1000) / 1000 + "cqw");
    el.app.classList.toggle("column", cfg.column);
    s.setProperty("--ub-head", cfg.headScale);
    s.setProperty("--ub-line", cfg.lineScale);
    // A bar is wide and low, so the frame that grows with the box would be far too heavy on it unless a thickness has been asked for.
    el.app.classList.toggle("slim", cfg.outerFrame && !(cfg.borderWidth > 0));
  }
  function bind() { el.root = byId("ub-root"); el.app = byId("ub-app"); }

  var saved = 0;
  setInterval(function () {
    if (!loaded) return;
    render();
    // Written down now and then, so that a quiet hour with the source open is not taken for a new stream.
    if (now() - saved > 60000) { saved = now(); save(); }
  }, TICK_MS);

  // Another arrangement of the same card, chosen under How it's shown.
  window.addEventListener("onWidgetLoad", function (obj) {
    var f = (obj && obj.detail && obj.detail.fieldData) || {}, card = document.getElementById("ub-app");
    if (card && card.classList) ["pills", "line"].forEach(function (kind) { card.classList[f.view === kind ? "add" : "remove"]("v-" + kind); });
  });

  window.addEventListener("onWidgetLoad", function (obj) {
    cfg = readConfig((obj && obj.detail && obj.detail.fieldData) || {});
    bind();
    if (!el.app) return;
    applyLook();
    if (loaded) { settled(); el.shape = ""; render(); return; }
    storeLoad(keyName(), function (kept) {
      state = kept && kept.session ? kept : freshState();
      settled();
      loaded = true;
      waiting.splice(0).forEach(function (w) { handle(w[0], w[1]); });
      render();
    });
  });
  window.addEventListener("onEventReceived", function (obj) {
    var d = (obj && obj.detail) || {};
    if (cfg.command === undefined) return;
    debugLog(cfg, "unifiedbar", d.listener, d.event);
    if (!loaded) { waiting.push([d.listener, d.event]); return; }
    handle(d.listener, d.event);
  });
})();
