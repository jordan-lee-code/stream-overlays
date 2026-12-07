/* Copyright (c) 2026 Jordan Lee (https://ko-fi.com/journeyingjordan). Released under the MIT licence: this notice must be kept in copies and substantial portions of the code. See LICENSE. */
/* Stream Goals Overlay. StreamElements custom widget logic. */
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


  var STORE_KEY = "stream_goals_v1";
  var KINDS = ["subs", "bits", "tips", "follows"];
  var BEAT_MS = 30000;
  var el = {};
  var cfg = {};
  var state = blankState();
  var loaded = false;
  var raiseTimers = {};
  var lastBeat = 0;

  function now() { return Date.now(); }
  function zeros() { return { subs: 0, bits: 0, tips: 0, follows: 0 }; }
  function blankState() {
    return { counts: zeros(), stage: zeros(), reached: { subs: false, bits: false, tips: false, follows: false }, paused: false, lastSeen: 0, lastEvent: 0 };
  }

  function readConfig(f) {
    f = f || {};
    var c = readCommon(f, { command: "!goals", title: "Stream goals" });
    c.resetMode = str(f.resetMode, "gap");
    c.gapMs = Math.max(1, num(f.gapHours, 6)) * 3600000;
    c.show = { subs: bool(f.showSubs, true), bits: bool(f.showBits, true), tips: bool(f.showTips, false), follows: bool(f.showFollows, false) };
    c.label = { subs: txt(f.labelSubs, "Sub goal"), bits: txt(f.labelBits, "Bits goal"), tips: txt(f.labelTips, "Tip goal"), follows: txt(f.labelFollows, "Follow goal") };
    c.name = { subs: txt(f.nameSubs, ""), bits: txt(f.nameBits, ""), tips: txt(f.nameTips, ""), follows: txt(f.nameFollows, "") };
    c.base = { subs: Math.max(1, num(f.targetSubs, 50)), bits: Math.max(1, num(f.targetBits, 5000)), tips: Math.max(1, num(f.targetTips, 50)), follows: Math.max(1, num(f.targetFollows, 100)) };
    c.raise = { subs: Math.max(0, num(f.raiseSubs, 25)), bits: Math.max(0, num(f.raiseBits, 2500)), tips: Math.max(0, num(f.raiseTips, 0)), follows: Math.max(0, num(f.raiseFollows, 50)) };
    c.subPoints = bool(f.subPoints, false);
    c.blerpBits = bool(f.blerpBits, true);
    c.chatBits = bool(f.chatBits, true);
    c.gigantifyBits = clamp(Math.floor(num(f.gigantifyBits, 100)), 0, 100000);
    c.effectBits = clamp(Math.floor(num(f.effectBits, 100)), 0, 100000);
    c.blerpName = txt(f.blerpName, "blerp");
    c.format = str(f.format, "{n} / {target}");
    c.currency = txt(f.currency, "£");
    c.currencyAfter = bool(f.currencyAfter, false);
    c.decimalComma = bool(f.decimalComma, false);
    c.decimals = str(f.decimals, "auto");
    c.reachedText = txt(f.reachedText, "Goal reached!");
    c.growth = { subs: clamp(num(f.growthSubs, 1), 0.1, 10), bits: clamp(num(f.growthBits, 1), 0.1, 10), tips: clamp(num(f.growthTips, 1), 0.1, 10), follows: clamp(num(f.growthFollows, 1), 0.1, 10) };
    c.showLevel = bool(f.showLevel, true); c.levelText = str(f.levelText, "Level {level}");
    c.raiseDelayMs = Math.max(1, num(f.raiseDelay, 6)) * 1000;
    c.textSize = Math.max(2, num(f.textSize, 5.5));
    c.titleScale = Math.max(0.5, num(f.titleScale, 1.2));
    c.barHeight = Math.max(0.2, num(f.barHeight, 0.55));
    c.rowGap = Math.max(0, num(f.rowGap, 0.7));
    c.sounds = { progress: str(f.soundProgress, ""), reached: str(f.soundReached, "") };
    c.volumes = { progress: num(f.soundProgressVol, 50), reached: num(f.soundReachedVol, 80) };
    c.goalView = /^(ring|column|jar|rocket)$/.test(String(f.goalView || "")) ? String(f.goalView) : "standard";
    return c;
  }

  function sound(kind) { playUrl(cfg, cfg.sounds[kind], cfg.volumes[kind]); }
  // Raise number 1 is the amount you set, and each one after is that many times the one before, so with a growth of
  // 1.5 the raises are 25, 38, 56 and so on. Counts are whole numbers (never less than 1), tips keep their cents.
  function targetAt(k, stage) {
    var t = cfg.base[k], step = cfg.raise[k], g = cfg.growth[k], money = k === "tips";
    for (var i = 0; i < stage; i++) {
      t += money ? Math.max(0.01, Math.round(step * 100) / 100) : Math.max(1, Math.round(step));
      step *= g;
    }
    return money ? Math.round(t * 100) / 100 : t;
  }
  function targetOf(k) { return targetAt(k, state.stage[k]); }

  // ---------------------------------------------------------------------------
  // Counting
  // ---------------------------------------------------------------------------
  function newStream() {
    for (var k in raiseTimers) if (raiseTimers.hasOwnProperty(k)) { clearTimeout(raiseTimers[k]); }
    raiseTimers = {};
    state = blankState();
    state.lastSeen = now();
  }
  // An app that runs the overlay itself can say that a goal is fed from a goal set on Twitch, as Stream Machine does for bits. The
  // goal then goes up by what Twitch's goal goes up by, and the cheers and messages that would otherwise add to it are left alone, so
  // nothing is counted twice. Adding or setting by hand works as it always does. StreamElements never says this.
  var fedBy = {};
  function onGoalFeed(event) {
    var kind = String((event && event.kind) || "");
    if (KINDS.indexOf(kind) !== -1) fedBy[kind] = event.on === true;
  }
  function onGoalBits(event) {
    if (fedBy.bits) count("bits", Math.floor(num(event && event.amount, 0)), false, true);
  }
  // `manual` is an amount added by hand from chat. It counts exactly as a real one does, with the bar filling, the number
  // popping, the sound and the celebration, but it is not held back by Pause and it never decides that this is a new stream.
  function count(kind, amount, manual, fromGoal) {
    if ((state.paused && !manual) || !(amount > 0) || (fedBy[kind] && !manual && !fromGoal)) return;
    // The overlay may have been left open between streams, so a long quiet gap before an
    // event means this is a new stream, and it starts the goals afresh first.
    if (!manual && cfg.resetMode === "gap" && state.lastEvent && now() - state.lastEvent > cfg.gapMs) newStream();
    var wasReached = state.reached[kind];
    state.counts[kind] = Math.round((state.counts[kind] + amount) * 100) / 100;
    state.lastEvent = state.lastSeen = now();
    checkReached(kind);
    save(); render(); bump(kind);
    sound(!wasReached && state.reached[kind] ? "reached" : "progress");
  }
  function checkReached(kind) {
    if (state.reached[kind] || state.counts[kind] < targetOf(kind)) return;
    state.reached[kind] = true;
    if (cfg.raise[kind] > 0) {
      raiseTimers[kind] = setTimeout(function () { delete raiseTimers[kind]; raise(kind); }, cfg.raiseDelayMs);
    }
  }
  function raise(kind) {
    if (cfg.raise[kind] <= 0) return;
    while (state.counts[kind] >= targetOf(kind)) state.stage[kind]++;
    state.reached[kind] = false;
    swapAsk[kind] = true;                                   // the words fade out and in on a raise
    save(); render();
  }
  function setCount(kind, n) {
    state.counts[kind] = Math.max(0, Math.round(n * 100) / 100);
    state.reached[kind] = false;
    if (raiseTimers[kind] !== undefined) { clearTimeout(raiseTimers[kind]); delete raiseTimers[kind]; }
    // A correction by hand picks the stage the new number belongs to, without a celebration.
    var s = 0;
    if (cfg.raise[kind] > 0 && state.counts[kind] >= cfg.base[kind]) { s = 1; while (targetAt(kind, s) <= state.counts[kind]) s++; }
    state.stage[kind] = s;
    checkReached(kind);
    save(); render();
  }

  function onSub(event) {
    event = event || {};
    // A gift bomb is one announcement with the real size, then one follow-up per recipient
    // carrying a streak figure such as 170. Only the announcement counts.
    if (event.isCommunityGift || event.playedAsCommunityGift) return;
    var t = String(event.tier || "").toLowerCase();
    var each = cfg.subPoints ? (t === "3000" || t === "3" ? 6 : (t === "2000" || t === "2" ? 2 : 1)) : 1;
    if (bool(event.bulkGifted, false)) { count("subs", each * Math.max(0, Math.floor(num(event.amount, 0)))); return; }
    count("subs", each);
  }
  // A cheer should arrive as a cheer-latest event. When one does not (a cheermote such as RIPCheer15 can reach the chat without it), the
  // chat message that carries it still says how many bits were spent: Twitch puts a bits tag on a message only when bits were really
  // spent on it, so a viewer typing RIPCheer15 for nothing adds nothing. The message waits a few seconds for its cheer event, and
  // whichever is first counts and the other is dropped, so a cheer that is sent both ways is never counted twice.
  var CHEER_WAIT = 4000, CHEER_KEEP = 20000;
  var seenCheers = [], waitingCheers = [];
  function lowerName(n) { return String(n || "").replace(/^@/, "").toLowerCase(); }
  function namesOf(list) { var out = []; for (var i = 0; i < list.length; i++) { var n = lowerName(list[i]); if (n) out.push(n); } return out; }
  // The same cheer when the bits match and, if both say who, the name does too.
  function sameCheer(a, b) {
    if (a.amount !== b.amount) return false;
    if (!a.names.length || !b.names.length) return true;
    for (var i = 0; i < a.names.length; i++) if (b.names.indexOf(a.names[i]) !== -1) return true;
    return false;
  }
  function onCheer(event) {
    event = event || {};
    var amount = Math.floor(num(event.amount, 0)), mine = { amount: amount, names: namesOf([event.name, event.username, event.displayName]), at: now() };
    for (var i = 0; i < waitingCheers.length; i++) {
      if (sameCheer(waitingCheers[i], mine)) { clearTimeout(waitingCheers[i].timer); waitingCheers.splice(i, 1); break; }
    }
    if (amount > 0) {
      seenCheers = seenCheers.filter(function (c) { return mine.at - c.at < CHEER_KEEP; });
      seenCheers.push(mine);
    }
    count("bits", amount);
  }
  function bitsOfMessage(data) {
    var t = (data && data.tags) || {}, n = Math.floor(num(t.bits !== undefined ? t.bits : data && data.bits, 0));
    return n > 0 ? n : 0;
  }
  // These Power-ups are bits spent without a cheer. Twitch marks each one's chat message with a msg-id, and nothing documents
  // that the message says what was paid, so when it does not, the price set for the channel is what counts.
  var POWER_UPS = {
    "gigantified-emote-message": { price: "gigantifyBits", name: "Gigantify an Emote" },
    "animated-message": { price: "effectBits", name: "Message Effects" }
  };
  function powerUpOf(data) {
    var t = data.tags || {}, id = String(t["msg-id"] || data.msgType || "");
    return Object.prototype.hasOwnProperty.call(POWER_UPS, id) ? POWER_UPS[id] : null;
  }
  function onCheerMessage(data) {
    if (!data) return;
    var powerUp = powerUpOf(data);
    var amount = cfg.chatBits ? bitsOfMessage(data) : 0;
    if (powerUp && !amount) {
      amount = cfg[powerUp.price];
      if (!amount && cfg.debug && typeof console !== "undefined" && console.log) {
        console.log("[stream-goals] not counted, because the bits for " + powerUp.name + " are set to 0");
      }
    }
    if (!amount) return;
    var t = data.tags || {}, mine = { amount: amount, names: namesOf([data.displayName, data.nick, data.username, t["display-name"]]), at: now() };
    for (var i = 0; i < seenCheers.length; i++) {
      if (now() - seenCheers[i].at < CHEER_KEEP && sameCheer(seenCheers[i], mine)) { seenCheers.splice(i, 1); return; }
    }
    mine.timer = setTimeout(function () {
      var at = waitingCheers.indexOf(mine);
      if (at !== -1) waitingCheers.splice(at, 1);
      count("bits", mine.amount);
    }, CHEER_WAIT);
    waitingCheers.push(mine);
  }
  // Blerp takes bits through a Twitch extension, which StreamElements does not see as a cheer, so the only sign of them is the message
  // Blerp says in chat, which names the bits ("... for 100 bits (sound)"). A message only counts when it is from Blerp's own account, so a
  // viewer typing the same words adds nothing.
  function sameName(a, b) { return String(a || "").replace(/^@/, "").toLowerCase() === String(b || "").replace(/^@/, "").toLowerCase() && String(b || "") !== ""; }
  function onBlerpMessage(data) {
    if (!cfg.blerpBits || !data) return;
    var from = [data.nick, data.displayName, data.username], isBlerp = false;
    for (var i = 0; i < from.length; i++) if (sameName(from[i], cfg.blerpName)) isBlerp = true;
    if (!isBlerp) return;
    var m = /(\d[\d,]*)\s*bits?\b/i.exec(String(data.text || ""));
    var bits = m ? Math.floor(num(m[1].replace(/,/g, ""), 0)) : 0;
    if (bits > 0) count("bits", bits);
  }
  function onTip(event) { count("tips", Math.round(num(event && event.amount, 0) * 100) / 100); }

  // ---------------------------------------------------------------------------
  // Chat and buttons
  // ---------------------------------------------------------------------------
  // An amount typed in chat is a number. For tips it can also have a currency sign in front or behind: a sign
  // that is not a letter or digit ($, an euro or pound sign), or exactly the symbol set for tips (5 kr). So 5,
  // 5.50, 5,50, $5, 5 kr, +3 and -3 are amounts. Anything else is refused and not guessed at, including 1,250 (a
  // comma could mean a separator or a decimal), 1e3 and 1k, because a wrong guess adds the wrong number.
  // Returns NaN for something that is not an amount.
  function parseAmount(text, money) {
    var sym = "";
    if (money) {
      var own = String(cfg.currency || "").replace(/^\s+|\s+$/g, "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      sym = "(?:[^\\w\\s+\\-.,]{1,3}" + (own ? "|" + own : "") + ")?";
    }
    var m = new RegExp("^\\s*([+-]?)\\s*" + sym + "\\s*(\\d+(?:[.,]\\d{1,2})?)\\s*" + sym + "\\s*$", "i").exec(String(text === undefined || text === null ? "" : text));
    if (!m) return NaN;
    var n = parseFloat(m[2].replace(",", "."));
    return m[1] === "-" ? -n : n;
  }
  function handleChat(data) {
    data = data || {};
    var text = String(data.text || "").replace(/^\s+|\s+$/g, "");
    var base = cfg.command.toLowerCase(), low = text.toLowerCase();
    if (low !== base && low.indexOf(base + " ") !== 0) return;
    var args = text.slice(base.length).replace(/^\s+|\s+$/g, "").split(/\s+/);
    var verb = (args.shift() || "").toLowerCase();
    var kind = (args[0] || "").toLowerCase();
    if (verb === "show" && !kind) { popTitle(); return; }  // anyone can ask to see it
    if (!verb || !canManage(cfg, rolesOf(data))) return;
    if (KINDS.indexOf(kind) === -1) kind = "";
    var n = parseAmount(args.slice(1).join(" "), kind === "tips");
    switch (verb) {
      case "reset": newStream(); save(); render(); break;
      case "set": if (kind && !isNaN(n)) setCount(kind, n); break;
      case "add":
        if (!kind || isNaN(n)) break;
        if (n > 0) count(kind, n, true);                       // adding fills and celebrates like a real event
        break;
      case "pause": state.paused = true; save(); render(); break;
      case "resume": state.paused = false; save(); render(); break;
      case "subtract": if (kind && n > 0) setCount(kind, state.counts[kind] - n); break;
      case "show": if ((args[0] || "").toLowerCase() === "snapshot") showSnapshot(); break;
      case "hide": if ((args[0] || "").toLowerCase() === "snapshot") hideSnapshot(); break;
    }
  }
  // A snapshot is the settings and the saved counts as they are right now, as one line of text, so a problem seen on stream can be
  // looked at again in the dev page. It goes to the console, to the clipboard where the browser allows it, and onto the widget in a box
  // that can be selected and copied (in OBS, through Interact on the source). It hides again by itself.
  var rawFields = {}, snapTimer = 0;
  function snapshot() {
    var fields = {}, k;
    for (k in rawFields) if (rawFields.hasOwnProperty(k)) fields[k] = rawFields[k];
    return { overlay: "stream-goals", version: 1, takenAt: now(), fields: fields, state: state };
  }
  function hideSnapshot() {
    clearTimeout(snapTimer);
    if (el.snap) el.snap.hidden = true;
  }
  function showSnapshot() {
    var text = JSON.stringify(snapshot());
    try { console.log("[stream-goals snapshot] " + text); } catch (e) { /* no console, no matter */ }
    try { if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).catch(function () {}); } catch (e2) { /* the box below is the way in that always works */ }
    // The box is in widget.html, but a widget whose HTML tab has not been updated yet would show nothing, so make it here when it is missing.
    if (!el.snap && el.root) {
      el.snap = document.createElement("textarea");
      el.snap.id = "sg-snap"; el.snap.readOnly = true;
      el.snap.style.cssText = "position:absolute;left:0;top:0;width:100%;height:100%;z-index:5;margin:0;padding:6px;border:0;resize:none;background:#000;color:#9fe8a8;font:11px/1.3 monospace;box-sizing:border-box";
      el.root.appendChild(el.snap);
    }
    if (!el.snap) return;
    el.snap.value = text; el.snap.hidden = false;
    try { el.snap.focus(); el.snap.select(); } catch (e3) { /* selecting is only a convenience */ }
    clearTimeout(snapTimer);
    snapTimer = setTimeout(hideSnapshot, 180000);
  }
  function handleButton(field) {
    switch (field) {
      case "btnReset": newStream(); save(); render(); break;
      case "btnPause": state.paused = true; save(); render(); break;
      case "btnResume": state.paused = false; save(); render(); break;
      case "btnSnapshot": showSnapshot(); break;
      case "test_soundProgress": sound("progress"); break;
      case "test_soundReached": sound("reached"); break;
    }
  }

  // ---------------------------------------------------------------------------
  // Storage and drawing
  // ---------------------------------------------------------------------------
  function save() { storeSave(STORE_KEY, state); }
  function restore(saved) {
    var s = blankState();
    if (saved && typeof saved === "object") {
      for (var i = 0; i < KINDS.length; i++) {
        var k = KINDS[i];
        s.counts[k] = Math.max(0, num(saved.counts && saved.counts[k], 0));
        s.stage[k] = Math.max(0, Math.floor(num(saved.stage && saved.stage[k], 0)));
        s.reached[k] = bool(saved.reached && saved.reached[k], false);
      }
      s.paused = bool(saved.paused, false);
      s.lastSeen = num(saved.lastSeen, 0);
      s.lastEvent = num(saved.lastEvent, 0);
    }
    return s;
  }
  // A goal can be named for what it is for, which is written after its label: "Tip goal: new pc". With no
  // label, the name stands alone, and a name of only spaces is no name.
  function labelOf(kind) {
    var label = cfg.label[kind], name = cfg.name[kind].replace(/^\s+|\s+$/g, "");
    if (!name) return label;
    return label ? label + ": " + name : name;
  }
  function withCommas(n) { return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ","); }
  // A tip is money. The symbol goes before the amount (£5) or after it (5 kr, 5\u20ac): a lone sign sits
  // tight against the number and a word gets a space that does not break the line. The decimal can
  // be a comma (5,50), and the thousands then use a point. Cents show when there are some, always,
  // or never.
  function money(n) {
    var neg = n < 0, c = Math.round(Math.abs(n) * 100);
    var whole = cfg.decimals === "none" ? Math.round(c / 100) : Math.floor(c / 100), frac = cfg.decimals === "none" ? 0 : c % 100;
    var body = String(whole).replace(/\B(?=(\d{3})+(?!\d))/g, cfg.decimalComma ? "." : ",");
    if (cfg.decimals === "always" || (cfg.decimals !== "none" && frac !== 0)) body += (cfg.decimalComma ? "," : ".") + (frac < 10 ? "0" : "") + frac;
    if (neg) body = "-" + body;
    var sym = cfg.currency;
    if (!sym) return body;
    if (!cfg.currencyAfter) return sym + body;
    return body + (/^[A-Za-z\u00c0-\u024f]/.test(sym) ? "\u00a0" : "") + sym;
  }
  function shown(kind, n) {
    return kind === "tips" ? money(n) : withCommas(n);
  }
  function bump(kind) {
    var row = el.rows[kind];
    if (row && row.classList) { row.classList.remove("bump"); void row.offsetWidth; row.classList.add("bump"); }
  }
  function popTitle() {
    if (!el.title || !el.title.classList) return;
    el.title.classList.remove("pop"); void el.title.offsetWidth; el.title.classList.add("pop");
  }
  // A goal's label and its count share one line. When the count gets wider, as "Goal reached!" does, the label used to wrap onto a
  // second line, the row grew taller, and in a short box the card ran out of room. So a row stays on one line and its text shrinks
  // a little until it fits, by no more than a third. Only a label too long even for that is let wrap, and the card then fits the
  // box as a whole.
  var MIN_ROW_SCALE = 0.67, rowWatching = false;
  // Too wide when the label has been squeezed narrower than its own text (it can shrink, so it overflows into the gap) or when
  // the whole line runs past its row.
  function tooWide(top) {
    var name = top.children[0];
    return top.scrollWidth > top.clientWidth + 1 || (name && name.scrollWidth > name.clientWidth + 1);
  }
  function fitRows() {
    for (var i = 0; i < KINDS.length; i++) {
      var row = el.rows[KINDS[i]], top = row && row.children && row.children[0];
      if (!top || !top.style || row.hidden || typeof top.scrollWidth !== "number") continue;
      var s = 1;
      top.style.fontSize = ""; top.classList.add("one");
      while (tooWide(top) && s > MIN_ROW_SCALE) { s = Math.round((s - 0.03) * 100) / 100; top.style.fontSize = (s * 100) + "%"; }
      if (tooWide(top)) { top.classList.remove("one"); top.style.fontSize = ""; }
    }
    if (el.app && el.app.__fitSoon) el.app.__fitSoon();
  }
  function watchRows() {
    if (rowWatching) return;
    rowWatching = true;
    if (typeof ResizeObserver === "function" && el.root) new ResizeObserver(function () { fitRows(); }).observe(el.root);
    if (typeof document !== "undefined" && document.fonts && document.fonts.ready) document.fonts.ready.then(fitRows);
  }
  var SWAP_MS = 350, swapTimers = {}, swapAsk = {};
  function render() {
    if (!el.app) return;
    el.title.textContent = cfg.title; el.title.hidden = !cfg.showTitle || !cfg.title;
    for (var i = 0; i < KINDS.length; i++) {
      var k = KINDS[i], row = el.rows[k], target = targetOf(k), n = state.counts[k];
      row.hidden = !cfg.show[k];
      var lv = cfg.showLevel && cfg.raise[k] > 0 && cfg.levelText ? cfg.levelText.split("{level}").join(state.stage[k] + 1) : "";
      var done = state.reached[k];
      // When a reached goal is raised its words fade out, change, and fade back in, instead of snapping. The bar eases on its own.
      if (swapAsk[k] && row.classList.contains("reached") && !done && cfg.animate) {
        if (!swapTimers[k]) {
          row.classList.add("swap");
          swapTimers[k] = setTimeout(function (kind) { return function () { swapTimers[kind] = 0; swapAsk[kind] = false; render(); }; }(k), SWAP_MS);
        }
        continue;
      }
      swapAsk[k] = false;
      el.labels[k].textContent = labelOf(k);
      el.levels[k].textContent = lv; el.levels[k].hidden = !lv;
      row.classList.remove("swap");
      el.fills[k].style.width = clamp(n / target * 100, 0, 100) + "%";
      el.counts[k].textContent = done && cfg.reachedText ? cfg.reachedText : cfg.format.split("{n}").join(shown(k, n)).split("{target}").join(shown(k, target));
      row.classList.toggle("reached", done);
    }
    fitRows();
    var pictured = KINDS.filter(function (kind) { return cfg.show[kind]; }).map(function (kind) {
      return { label: labelOf(kind), text: el.counts[kind].textContent, value: state.reached[kind] ? 1 : state.counts[kind], max: state.reached[kind] ? 1 : targetOf(kind) };
    });
    showView(el.app, el.rows[KINDS[0]], cfg.goalView, pictured);
    el.app.classList.toggle("paused", state.paused);
    el.status.textContent = state.paused ? "paused" : ""; el.status.hidden = !state.paused;
    if (el.status.classList) el.status.classList.toggle("keep", !!(true));
  }
  function applyLook() {
    applyCommonTheme(cfg, el.root, el.app, "sg-font-link");
    var s = el.app.style;
    s.setProperty("--sg-size", cfg.textSize + "cqw");
    s.setProperty("--sg-title", cfg.titleScale);
    s.setProperty("--sg-bar", cfg.barHeight + "em");
    s.setProperty("--sg-gap", cfg.rowGap + "em");
  }
  function bind() {
    el.snap = byId("sg-snap"); if (el.snap) el.snap.hidden = true; el.root = byId("sg-root"); el.app = byId("sg-app"); el.title = byId("sg-title"); el.status = byId("sg-status");
    el.rows = {}; el.labels = {}; el.levels = {}; el.counts = {}; el.fills = {};
    for (var i = 0; i < KINDS.length; i++) {
      var k = KINDS[i];
      el.rows[k] = byId("sg-row-" + k); el.labels[k] = byId("sg-label-" + k);
      el.levels[k] = byId("sg-level-" + k); el.counts[k] = byId("sg-count-" + k); el.fills[k] = byId("sg-fill-" + k);
    }
  }

  setInterval(function () {
    if (!loaded) return;
    var t = now();
    if (t - lastBeat >= BEAT_MS) { lastBeat = t; state.lastSeen = t; save(); }
  }, 1000);

  window.addEventListener("onWidgetLoad", function (obj) {
    rawFields = (obj && obj.detail && obj.detail.fieldData) || {};
    cfg = readConfig(rawFields);
    bind();
    if (!el.app) return;
    applyLook(); watchRows();
    storeLoad(STORE_KEY, function (saved) {
      for (var k in raiseTimers) if (raiseTimers.hasOwnProperty(k)) clearTimeout(raiseTimers[k]);
      for (var w = 0; w < waitingCheers.length; w++) clearTimeout(waitingCheers[w].timer);
      waitingCheers = []; seenCheers = [];
      raiseTimers = {};
      fedBy = {};
      state = restore(saved);
      // A widget last seen long ago, or one set to start fresh every load, means a new stream.
      var stale = saved && state.lastSeen && now() - state.lastSeen > cfg.gapMs;
      if (cfg.resetMode === "load" || (cfg.resetMode === "gap" && stale)) newStream();
      state.lastSeen = lastBeat = now();
      loaded = true;
      for (var i = 0; i < KINDS.length; i++) checkReached(KINDS[i]);
      render();
      save();
    });
  });
  window.addEventListener("onEventReceived", function (obj) {
    var d = obj && obj.detail;
    if (!d || !loaded) return;
    var ev = d.event || {};
    debugLog(cfg, "stream-goals", d.listener, ev);
    switch (d.listener) {
      case "message": onBlerpMessage(ev.data); onCheerMessage(ev.data); handleChat(ev.data); break;
      case "subscriber-latest": onSub(ev); break;
      case "cheer-latest": onCheer(ev); break;
      case "tip-latest": onTip(ev); break;
      case "follower-latest": count("follows", 1); break;
      case "goal-feed": onGoalFeed(ev); break;
      case "goal-bits": onGoalBits(ev); break;
      case "widget-button": handleButton(ev.field); break;
    }
  });
})();
