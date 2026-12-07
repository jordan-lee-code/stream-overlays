/* Copyright (c) 2026 Jordan Lee (https://ko-fi.com/journeyingjordan). Released under the MIT licence: this notice must be kept in copies and substantial portions of the code. See LICENSE. */
/* Be Right Back Overlay. StreamElements custom widget logic. */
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

  var STORE_KEY = "be_right_back_v1";
  var TICK_MS = 250;
  var MAX_MS = 48 * 3600000;
  var MAX_MESSAGE = 140;
  var el = {};
  var lineListening = false;
  var cfg = {};
  var state = blankState();
  var loaded = false;
  var msgIndex = 0;
  var msgSince = 0;

  // since is the moment the break began, and until is the moment you said you would be back (0 for no set time). Both 0 means
  // no break is on.
  function blankState() { return { since: 0, until: 0, meeting: false, message: "", asked: false }; }
  function now() { return Date.now(); }

  // "15m", "1h30m", "90s", "1:30:00", "5:00" (minutes and seconds) or a bare number of
  // minutes. Returns milliseconds, or NaN when it is not a length of time at all.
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
  // A time of day: "20:30", "8pm" or "8:30 pm". A bare number is not one, since that is minutes elsewhere.
  function parseClock(text) {
    var m = /^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/.exec(String(text === undefined || text === null ? "" : text).replace(/^\s+|\s+$/g, "").toLowerCase());
    if (!m || (m[2] === undefined && !m[3])) return null;
    var h = parseInt(m[1], 10), min = m[2] === undefined ? 0 : parseInt(m[2], 10);
    if (min > 59) return null;
    if (m[3]) { if (h < 1 || h > 12) return null; h = h % 12 + (m[3] === "pm" ? 12 : 0); }
    else if (h > 23) return null;
    return { h: h, m: min };
  }
  // The next time that time of day comes round on this computer's clock.
  function nextAt(c) {
    var d = new Date(now());
    d.setHours(c.h, c.m, 0, 0);
    if (d.getTime() <= now()) d.setDate(d.getDate() + 1);
    return d.getTime();
  }
  // Counting down rounds up, so the clock says 00:01 until the very last moment, and counting up rounds down, so it says 00:00 to begin with.
  function clockText(ms, up) {
    var s = Math.max(0, up ? Math.floor(ms / 1000) : Math.ceil(ms / 1000));
    var h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
    return h > 0 ? h + ":" + pad2(m) + ":" + pad2(s % 60) : pad2(m) + ":" + pad2(s % 60);
  }
  function timeOfDay(ms) {
    var d = new Date(ms), h = d.getHours();
    if (cfg.clock24) return pad2(h) + ":" + pad2(d.getMinutes());
    return (h % 12 || 12) + ":" + pad2(d.getMinutes()) + " " + (h < 12 ? "am" : "pm");
  }
  function splitList(text) {
    return String(text || "").split("|").map(function (s) { return s.replace(/^\s+|\s+$/g, ""); }).filter(function (s) { return s; });
  }

  function readConfig(f) {
    f = f || {};
    var c = readCommon(f, { command: "!brb", title: "Be right back" });
    c.fit = false;                                       // the card is the whole box, so there is nothing to shrink
    c.startMs = clamp(num(f.startMinutes, 0), 0, 2880) * 60000;
    c.meetingTitle = txt(f.meetingTitle, "Currently in a meeting, be back soon <3");
    c.showClock = bool(f.showClock, true);
    c.meetingClock = bool(f.meetingClock, true);
    c.lateTitle = txt(f.lateTitle, "Back any moment now");
    c.countLabel = txt(f.countLabel, "Back in");
    c.awayLabel = txt(f.awayLabel, "Away for");
    c.returnPrefix = txt(f.returnPrefix, "Back at");
    c.showReturn = bool(f.showReturn, true);
    c.clock24 = bool(f.clock24, true);
    c.showBar = bool(f.showBar, true);
    c.messages = splitList(txt(f.messages, ""));
    c.messageMs = Math.max(2, num(f.messageSeconds, 8)) * 1000;
    c.clockSize = Math.max(2, num(f.clockSize, 15));
    c.titleSize = Math.max(1, num(f.titleSize, 5.5));
    c.labelSize = Math.max(1, num(f.labelSize, 3));
    c.messageSize = Math.max(1, num(f.messageSize, 2.6));
    c.atSize = Math.max(1, num(f.atSize, 2.6));
    c.barSize = Math.max(0.2, num(f.barSize, 1.2));
    c.gap = Math.max(0, num(f.gap, 1.6));
    return c;
  }

  // idle: no break is on, so the overlay is hidden. away: a break with no set time, counting up. count: a break
  // with a time you said you would be back, counting down. late: that time has passed and you are not back yet.
  function phase() {
    if (!state.since) return "idle";
    if (!state.until) return "away";
    return now() >= state.until ? "late" : "count";
  }

  // ---------------------------------------------------------------------------
  // The break
  // ---------------------------------------------------------------------------
  // A break back in `ms`, or with no set time when `ms` is 0.
  function begin(ms, kind) {
    if (ms < 0 || ms > MAX_MS || isNaN(ms)) return false;
    state.since = now(); state.until = ms > 0 ? now() + ms : 0; state.meeting = !!(kind && kind.meeting); state.message = (kind && kind.message) || ""; state.asked = !!(kind && kind.asked);
    save(); render();
    return true;
  }
  function beginAt(text, kind) {
    var c = parseClock(text);
    if (!c) return false;
    return begin(nextAt(c) - now(), kind);
  }
  // Moves the time you will be back. Adding to a break that has no time, or that is not on, gives it one from now, and taking time off
  // a break that is not counting down is ignored.
  function shift(ms, sign, kind) {
    if (!(ms > 0)) return;
    var p = phase();
    if (p === "idle") { if (sign > 0) begin(ms, kind); return; }
    // A break with no set time is given one from now, and keeps the moment it began.
    if (p === "away") { if (sign > 0) { state.until = now() + ms; state.asked = true; save(); render(); } return; }
    var base = p === "late" ? now() : state.until;
    var until = base + sign * ms;
    if (until - now() > MAX_MS) return;
    state.until = Math.max(now(), until);
    if (sign > 0) state.asked = true;
    save(); render();
  }
  function stop() { state = blankState(); save(); render(); }

  // Phones often turn typed quote marks into curly ones, so both kinds are taken off.
  function customMessage(text) {
    var t = String(text || "").replace(/^\s+|\s+$/g, ""), quoted = /^["\u201C]([\s\S]*)["\u201D]$/.exec(t);
    if (quoted) t = quoted[1].replace(/^\s+|\s+$/g, "");
    return t.slice(0, MAX_MESSAGE).replace(/[\uD800-\uDBFF]$/, "");   // so the cut never leaves half an emoji
  }

  // ---------------------------------------------------------------------------
  // Chat and buttons
  // ---------------------------------------------------------------------------
  function handleChat(data) {
    data = data || {};
    var text = String(data.text || "").replace(/^\s+|\s+$/g, "");
    var base = cfg.command.toLowerCase(), low = text.toLowerCase();
    if (low !== base && low.indexOf(base + " ") !== 0) return;
    var m = /^(\S+)\s*(.*)$/.exec(text.slice(base.length).replace(/^\s+|\s+$/g, ""));
    if (!m) return;                                         // the word on its own does nothing: an action always follows it
    var verb = m[1].toLowerCase(), more = m[2].replace(/^\s+|\s+$/g, "");
    if (verb === "show") { popTitle(); return; }            // anyone can ask to see it, and only managers can change it
    if (!canManage(cfg, rolesOf(data))) return;
    if (verb === "stop") { stop(); return; }
    if (verb === "add") {
      var forMeeting = /^meeting\s+/i.test(more);            // !brb add meeting 5m starts a meeting if nothing is on
      shift(parseDuration(more.replace(/^meeting\s+/i, "")), 1, { meeting: forMeeting, asked: true });
      return;
    }
    if (verb === "subtract") { shift(parseDuration(more), -1); return; }
    if (verb !== "start") return;
    var meeting = /^meeting(\s|$)/i.test(more);
    if (meeting) more = more.slice(7).replace(/^\s+/, "");
    var kind = { meeting: meeting };
    var asked = { meeting: meeting, asked: true };          // a time typed in chat shows the clock, whatever the settings say
    var usualMs = meeting ? 0 : cfg.startMs;                // a meeting rarely lasts as long as your usual break
    if (!more) { begin(usualMs, kind); return; }
    var part = /^(\S+)\s*(.*)$/.exec(more), first = part[1].toLowerCase();
    if (first === "at") beginAt(part[2], asked);
    else if (first === "custom") { var message = customMessage(part[2]); if (message && !meeting) begin(0, { message: message }); }
    else { var dur = parseDuration(more); if (!isNaN(dur) && dur > 0) begin(dur, asked); }
  }
  function handleButton(field) {
    switch (field) {
      case "btnStart": begin(cfg.startMs); break;
      case "btnAdd5": shift(300000, 1, { asked: true }); break;
      case "btnLess1": shift(60000, -1); break;
      case "btnStop": stop(); break;
    }
  }

  // ---------------------------------------------------------------------------
  // Storage and drawing
  // ---------------------------------------------------------------------------
  function save() { storeSave(STORE_KEY, state); }
  function restore(saved) {
    var s = blankState();
    if (saved && typeof saved === "object") {
      var since = Number(saved.since), until = Number(saved.until);
      if (isFinite(since) && since > 0) {
        s.since = since;
        s.until = isFinite(until) && until > 0 ? until : 0;
        s.meeting = saved.meeting === true;
        s.message = typeof saved.message === "string" ? saved.message : "";
        s.asked = saved.asked === true;
      }
    }
    return s;
  }
  function setText(node, s) { if (node.textContent !== s) node.textContent = s; }
  // While the card is up, a line whose setting is on keeps its place even when it has nothing to show.
  function keep(node, on) { if (node.classList) node.classList.toggle("keep", !!on); }

  function render() {
    if (!el.app) return;
    var p = phase(), t = now(), left = Math.max(0, state.until - t);
    el.app.hidden = p === "idle";
    el.app.classList.toggle("idle", p === "idle");
    el.app.classList.toggle("away", p === "away");
    el.app.classList.toggle("count", p === "count");
    el.app.classList.toggle("late", p === "late");
    var title = p === "late" ? cfg.lateTitle : state.message || (state.meeting ? cfg.meetingTitle : cfg.title);
    setText(el.title, title);
    el.title.hidden = !cfg.showTitle || !title;
    var timed = (state.asked && state.until > 0) || (cfg.showClock && (!state.meeting || cfg.meetingClock));
    var label = !timed ? "" : p === "count" ? cfg.countLabel : p === "away" ? cfg.awayLabel : "";
    setText(el.label, label);
    el.label.hidden = !label;
    el.clock.hidden = !timed || (p !== "count" && p !== "away");
    if (p === "count") setText(el.clock, clockText(left, false));
    if (p === "away") setText(el.clock, clockText(t - state.since, true));
    el.bar.hidden = !timed || p !== "count" || !cfg.showBar;
    var total = state.until - state.since;
    el.fill.style.width = (total > 0 ? Math.round(clamp(1 - left / total, 0, 1) * 1000) / 10 : 100) + "%";
    el.at.hidden = !timed || p !== "count" || !cfg.showReturn;
    if (p === "count") setText(el.at, (cfg.returnPrefix ? cfg.returnPrefix + " " : "") + timeOfDay(state.until));
    fitLine(el.title);
    var line = cfg.messages.length ? cfg.messages[msgIndex % cfg.messages.length] : "";
    el.msg.hidden = !line;
    keep(el.label, cfg.showClock && (cfg.countLabel || cfg.awayLabel));
    keep(el.clock, cfg.showClock);
    keep(el.bar, cfg.showClock && cfg.showBar);
    keep(el.at, cfg.showClock && cfg.showReturn);
    keep(el.msg, cfg.messages.length);
    if (el.msg.textContent !== line) {
      el.msg.textContent = line;
      el.msg.classList.remove("swap"); void el.msg.offsetWidth; el.msg.classList.add("swap");
      fitLine(el.msg);
    }
  }
  function rotate() {
    if (cfg.messages.length < 2 || now() - msgSince < cfg.messageMs) return;
    msgSince = now(); msgIndex = (msgIndex + 1) % cfg.messages.length;
  }
  function popTitle() {
    if (!el.title || !el.title.classList) return;
    el.title.classList.remove("pop"); void el.title.offsetWidth; el.title.classList.add("pop");
  }
  function applyLook() {
    applyCommonTheme(cfg, el.root, el.app, "br-font-link");
    var s = el.app.style;
    s.setProperty("--br-clock", cfg.clockSize);
    s.setProperty("--br-title", cfg.titleSize);
    s.setProperty("--br-label", cfg.labelSize);
    s.setProperty("--br-msg", cfg.messageSize);
    s.setProperty("--br-at", cfg.atSize);
    s.setProperty("--br-bar", cfg.barSize);
    s.setProperty("--br-gap", cfg.gap);
  }
  function bind() {
    var ids = { root: "br-root", app: "br-app", title: "br-title", label: "br-label", clock: "br-clock", bar: "br-bar", fill: "br-fill", at: "br-at", msg: "br-msg" };
    for (var k in ids) { if (ids.hasOwnProperty(k)) el[k] = byId(ids[k]); }
  }

  setInterval(function () {
    if (!loaded) return;
    rotate();
    render();
  }, TICK_MS);

  // Another arrangement of the same card, chosen under How it's shown.
  window.addEventListener("onWidgetLoad", function (obj) {
    var f = (obj && obj.detail && obj.detail.fieldData) || {}, card = document.getElementById("br-app");
    if (card && card.classList) ["corner", "lower", "side"].forEach(function (kind) { card.classList[f.view === kind ? "add" : "remove"]("v-" + kind); });
  });

  window.addEventListener("onWidgetLoad", function (obj) {
    cfg = readConfig((obj && obj.detail && obj.detail.fieldData) || {});
    bind();
    if (!lineListening) {
      lineListening = true;
      var refit = function () { fitLine(el.title); fitLine(el.msg); };
      if (window.addEventListener) window.addEventListener("resize", refit);
      if (document.fonts && document.fonts.ready) document.fonts.ready.then(refit);
      if (document.fonts && document.fonts.addEventListener) document.fonts.addEventListener("loadingdone", refit);
    }
    if (!el.app) return;
    applyLook();
    storeLoad(STORE_KEY, function (saved) {
      state = restore(saved);
      loaded = true; msgIndex = 0; msgSince = now();
      render();
      if (!saved) save();
    });
  });
  window.addEventListener("onEventReceived", function (obj) {
    var d = obj && obj.detail;
    if (!d || !loaded) return;
    var ev = d.event || {};
    debugLog(cfg, "brb", d.listener, ev);
    if (d.listener === "message") handleChat(ev.data);
    else if (d.listener === "widget-button") handleButton(ev.field);
  });
})();
