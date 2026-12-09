/* Copyright (c) 2026 Jordan Lee (https://ko-fi.com/journeyingjordan). Released under the MIT licence: this notice must be kept in copies and substantial portions of the code. See LICENSE. */
/* Alert Box Overlay. StreamElements custom widget logic. */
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


  var STORE_KEY = "alert_box_v1";
  var KEEP = 30, MOST_WAITING = 50, FOLLOW_AGAIN_MS = 12 * 3600000;
  var KINDS = ["follow", "sub", "resub", "gift", "bits", "tip", "raid", "redemption"];
  var DEFAULT_TEXT = {
    follow: "{name} followed!", sub: "{name} subscribed!", resub: "{name} subscribed for {months} months!",
    gift: "{name} gifted {amount} subs!", bits: "{name} cheered {amount} bits!", tip: "{name} tipped {amount}!",
    raid: "{name} is raiding with {amount}!", redemption: "{name} redeemed {item}"
  };
  var el = {};
  var cfg = {};
  var rawFields = {};
  var state = blankState();
  var loaded = false;
  var waiting = [], current = null, timer = 0, followed = {};
  var reading = null, readingTimer = 0, LONGEST_READING_MS = 30000, ringing = null, giveUp = null;

  function blankState() { return { history: [], paused: false }; }
  function now() { return Date.now(); }

  function readConfig(f) {
    f = f || {};
    var c = readCommon(f, { command: "!alert", title: "" });
    c.durationMs = clamp(num(f.duration, 6), 1, 60) * 1000;
    c.gapMs = clamp(num(f.gap, 0.6), 0, 30) * 1000;
    c.showMessage = bool(f.showMessage, true);
    c.maxMessage = clamp(Math.floor(num(f.maxMessage, 160)), 10, 500);
    c.textSize = Math.max(2, num(f.textSize, 6));
    c.messageScale = Math.max(0.3, num(f.messageScale, 0.7));
    c.imageHeight = clamp(num(f.imageHeight, 30), 5, 90);
    c.currency = txt(f.currency, "£");
    c.currencyAfter = bool(f.currencyAfter, false);
    c.minBits = Math.max(1, Math.floor(num(f.minBits, 1)));
    c.minTip = Math.max(0, num(f.minTip, 0));
    c.minRaid = Math.max(0, Math.floor(num(f.minRaid, 1)));
    c.rewards = str(f.rewardNames, "").toLowerCase().split(",").map(function (s) { return s.replace(/^\s+|\s+$/g, ""); }).filter(function (s) { return s; });
    function kind(name, on, text, image, sound, volume) {
      return { on: bool(on, name !== "redemption"), text: txt(text, DEFAULT_TEXT[name]), image: str(image, ""), sound: str(sound, ""), volume: num(volume, 70) };
    }
    c.kinds = {
      follow: kind("follow", f.showFollow, f.textFollow, f.imageFollow, f.soundFollow, f.soundFollowVol),
      sub: kind("sub", f.showSub, f.textSub, f.imageSub, f.soundSub, f.soundSubVol),
      resub: kind("resub", f.showResub, f.textResub, f.imageResub, f.soundResub, f.soundResubVol),
      gift: kind("gift", f.showGift, f.textGift, f.imageGift, f.soundGift, f.soundGiftVol),
      bits: kind("bits", f.showBits, f.textBits, f.imageBits, f.soundBits, f.soundBitsVol),
      tip: kind("tip", f.showTip, f.textTip, f.imageTip, f.soundTip, f.soundTipVol),
      raid: kind("raid", f.showRaid, f.textRaid, f.imageRaid, f.soundRaid, f.soundRaidVol),
      redemption: kind("redemption", f.showRedemption, f.textRedemption, f.imageRedemption, f.soundRedemption, f.soundRedemptionVol)
    };
    function variation(on, min, text, image, sound, volume) {
      return { kind: str(on, "off"), min: Math.max(0, num(min, 0)), text: txt(text, ""), image: str(image, ""), sound: str(sound, ""), volume: num(volume, 70) };
    }
    c.variations = [
      variation(f.v1Kind, f.v1Min, f.v1Text, f.v1Image, f.v1Sound, f.v1SoundVol),
      variation(f.v2Kind, f.v2Min, f.v2Text, f.v2Image, f.v2Sound, f.v2SoundVol),
      variation(f.v3Kind, f.v3Min, f.v3Text, f.v3Image, f.v3Sound, f.v3SoundVol),
      variation(f.v4Kind, f.v4Min, f.v4Text, f.v4Image, f.v4Sound, f.v4SoundVol),
      variation(f.v5Kind, f.v5Min, f.v5Text, f.v5Image, f.v5Sound, f.v5SoundVol),
      variation(f.v6Kind, f.v6Min, f.v6Text, f.v6Image, f.v6Sound, f.v6SoundVol)
    ].filter(function (v) { return KINDS.indexOf(v.kind) !== -1; });
    c.readAloud = bool(f.readAloud, true);
    c.speechVol = num(f.speechVol, 80);
    return c;
  }

  function money(n) {
    var v = Math.round(n * 100) / 100, text = v === Math.floor(v) ? String(v) : v.toFixed(2);
    return cfg.currencyAfter ? text + cfg.currency : cfg.currency + text;
  }
  function withCommas(n) { return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ","); }
  function nameOf(event) { return String(event.displayName || event.name || "Someone").slice(0, 40); }

  // ---------------------------------------------------------------------------
  // What happened, as an alert, or nothing
  // ---------------------------------------------------------------------------
  function fromFollow(e) {
    var name = nameOf(e), key = name.toLowerCase();
    // Followers welcomed without being named share one stand-in, so each is still news. Stream Machine says which these are.
    if (e.anonymous !== true && followed.hasOwnProperty(key) && now() - followed[key] < FOLLOW_AGAIN_MS) return null;   // following again is not news
    followed[key] = now();
    return { kind: "follow", values: { name: name } };
  }
  function fromSub(e) {
    // A gift bomb is one announcement with the real size, then one follow-up per recipient. Only the announcement alerts.
    if (e.isCommunityGift || e.playedAsCommunityGift) return null;
    if (bool(e.bulkGifted, false)) {
      var many = Math.floor(num(e.amount, 0));
      return many > 0 ? { kind: "gift", amount: many, values: { name: String(e.sender || e.name || "Someone"), amount: withCommas(many), recipient: "" }, message: e.message } : null;
    }
    if (bool(e.gifted, false)) return { kind: "gift", amount: 1, values: { name: String(e.sender || "Someone"), amount: "1", recipient: nameOf(e) } };
    var months = Math.floor(num(e.amount, 1));
    return { kind: months > 1 ? "resub" : "sub", amount: Math.max(1, months), speech: e.speech, values: { name: nameOf(e), months: String(Math.max(1, months)) }, message: e.message };
  }
  function fromCheer(e) {
    var n = Math.floor(num(e.amount, 0));
    return n >= cfg.minBits ? { kind: "bits", amount: n, speech: e.speech, values: { name: nameOf(e), amount: withCommas(n) }, message: e.message } : null;
  }
  function fromTip(e) {
    var n = num(e.amount, 0);
    return n > 0 && n >= cfg.minTip ? { kind: "tip", amount: n, speech: e.speech, values: { name: nameOf(e), amount: money(n) }, message: e.message } : null;
  }
  function fromRaid(e) {
    var n = Math.floor(num(e.amount, 0));
    return n >= cfg.minRaid ? { kind: "raid", amount: n, values: { name: nameOf(e), amount: withCommas(n) } } : null;
  }
  function fromRedemption(e) {
    var item = String(e.item || e.title || "");
    if (cfg.rewards.length && cfg.rewards.indexOf(item.toLowerCase()) === -1) return null;
    return { kind: "redemption", amount: Math.floor(num(e.amount, 0)), speech: e.speech, values: { name: nameOf(e), item: item, amount: withCommas(Math.floor(num(e.amount, 0))) }, message: e.message };
  }
  function sample(kind) {
    var values = { follow: { name: "Alice" }, sub: { name: "Bea" }, resub: { name: "Cass", months: "14" }, gift: { name: "Dev", amount: "5" },
      bits: { name: "Eli", amount: "500" }, tip: { name: "Fern", amount: money(5) }, raid: { name: "Gus", amount: "42" }, redemption: { name: "Hana", item: "Hydrate" } }[kind];
    var amounts = { gift: 5, resub: 14, bits: 500, tip: 5, raid: 42, redemption: 500 };
    return { kind: kind, amount: amounts[kind] || 1, values: values, message: kind === "resub" || kind === "bits" || kind === "tip" ? "Love the stream!" : "", test: true };
  }

  // ---------------------------------------------------------------------------
  // One at a time
  // ---------------------------------------------------------------------------
  // A test and a replay show even for a kind that is switched off or while paused, since somebody asked to see them.
  function add(alert, asked) {
    if (!alert) return;
    if (!asked && !cfg.kinds[alert.kind].on) return;
    if (alert.message !== undefined) alert.message = String(alert.message || "").slice(0, cfg.maxMessage);
    alert.asked = !!asked;
    if (asked) waiting.unshift(alert); else waiting.push(alert);
    while (waiting.length > MOST_WAITING) waiting.shift();
    next();
  }
  function next() {
    if (current || timer || !waiting.length) return;
    var at = 0;
    if (state.paused) {
      for (at = 0; at < waiting.length; at++) if (waiting[at].asked) break;
      if (at === waiting.length) return;
    }
    current = waiting.splice(at, 1)[0];
    if (!current.test && !current.replay) {
      state.history.push({ kind: current.kind, amount: current.amount || 0, values: current.values, message: current.message || "" });
      while (state.history.length > KEEP) state.history.shift();
      save();
    }
    var picked = current;
    var begin = function () { show(picked); timer = setTimeout(timeUp, cfg.durationMs); };
    // Where whatever runs the overlay keeps one thing on stream at a time, as Stream Machine does, wait for a turn.
    var enter = function () {
      if (!window.StreamTurn) return begin();
      var look = lookFor(picked);
      var sounds = !cfg.mute && (look.sound || isVideo(look.image) || spoken(picked));
      giveUp = window.StreamTurn(sounds ? "alerts" : "silent", [picked.kind, JSON.stringify(picked.values), picked.message || ""].join("|"), function () {
        setTimeout(function () { if (current === picked) begin(); }, 0);
      });
    };
    if (!spoken(picked)) return enter();
    whenSpoken(picked.speech, function (arrived) {
      if (current !== picked) return;                         // skipped or cleared while it was being made
      if (!arrived) picked.speech = "";
      enter();
    });
  }
  // A voice takes a few seconds to make, so it is asked for first and nothing is shown until it has arrived. If it never
  // does, the alert goes ahead without it after a minute rather than holding up everything behind it.
  function whenSpoken(url, then) {
    if (typeof fetch !== "function") return then(true);
    var told = false, limit = setTimeout(function () { tell(false); }, 60000);
    function tell(arrived) { if (told) return; told = true; clearTimeout(limit); then(arrived); }
    fetch(url).then(function (answer) { tell(answer.ok); }, function () { tell(false); });     // answered only once it is made
  }
  // An alert whose message is still being read out stays until it has been, for half a minute at the very most.
  function timeUp() {
    // Taking turns, a sound longer than the alert is waited for too, so the next thing does not start over it.
    if (!reading && ringing && !ringing.ended && !ringing.paused) {
      var kept = current;
      ringing.addEventListener("ended", function () { if (current === kept) finish(); });
      timer = setTimeout(finish, LONGEST_READING_MS);
      return;
    }
    if (!reading) return finish();
    var waited = current;
    reading.onended = function () { if (current === waited) finish(); };
    timer = setTimeout(finish, LONGEST_READING_MS);
  }
  function finish() {
    clearTimeout(timer);
    current = null;
    quiet();
    hide();
    if (giveUp) { giveUp(); giveUp = null; }
    timer = setTimeout(function () { timer = 0; next(); }, cfg.gapMs);
  }
  function skip() { if (current) finish(); }
  function clearWaiting() { waiting = []; skip(); }
  function replay() {
    var last = state.history[state.history.length - 1];
    if (last) add({ kind: last.kind, amount: last.amount, values: last.values, message: last.message, replay: true }, true);
  }
  function pause(on) { state.paused = on; save(); if (!on) next(); }

  // ---------------------------------------------------------------------------
  // Chat and buttons
  // ---------------------------------------------------------------------------
  function handleChat(data) {
    data = data || {};
    var text = String(data.text || "").replace(/^\s+|\s+$/g, "");
    var base = cfg.command.toLowerCase(), low = text.toLowerCase();
    if (low !== base && low.indexOf(base + " ") !== 0) return;
    var args = low.slice(base.length).replace(/^\s+|\s+$/g, "").split(/\s+/);
    if (!args[0] || !canManage(cfg, rolesOf(data))) return;      // the bare word is safe for anyone and does nothing
    if (args[0] === "skip") skip();
    else if (args[0] === "replay") replay();
    else if (args[0] === "pause") pause(true);
    else if (args[0] === "resume") pause(false);
    else if (args[0] === "clear") clearWaiting();
    else if (args[0] === "test") { var kind = args[1] || "follow"; if (KINDS.indexOf(kind) !== -1) add(sample(kind), true); }
  }
  function playVariation(n) { var f = rawFields; playUrl(cfg, str(f["v" + n + "Sound"], ""), num(f["v" + n + "SoundVol"], 70)); }
  function playKind(k) { playUrl(cfg, cfg.kinds[k].sound, cfg.kinds[k].volume); }
  function handleButton(field) {
    switch (field) {
      case "btnSkip": skip(); break;
      case "btnReplay": replay(); break;
      case "btnPause": pause(true); break;
      case "btnResume": pause(false); break;
      case "btnClear": clearWaiting(); break;
      case "testFollow": add(sample("follow"), true); break;
      case "test_v1Sound": playVariation(1); break;
      case "test_v2Sound": playVariation(2); break;
      case "test_v3Sound": playVariation(3); break;
      case "test_v4Sound": playVariation(4); break;
      case "test_v5Sound": playVariation(5); break;
      case "test_v6Sound": playVariation(6); break;
      case "test_soundFollow": playKind("follow"); break;
      case "testSub": add(sample("sub"), true); break;
      case "test_soundSub": playKind("sub"); break;
      case "testResub": add(sample("resub"), true); break;
      case "test_soundResub": playKind("resub"); break;
      case "testGift": add(sample("gift"), true); break;
      case "test_soundGift": playKind("gift"); break;
      case "testBits": add(sample("bits"), true); break;
      case "test_soundBits": playKind("bits"); break;
      case "testTip": add(sample("tip"), true); break;
      case "test_soundTip": playKind("tip"); break;
      case "testRaid": add(sample("raid"), true); break;
      case "test_soundRaid": playKind("raid"); break;
      case "testRedemption": add(sample("redemption"), true); break;
      case "test_soundRedemption": playKind("redemption"); break;
    }
  }

  // ---------------------------------------------------------------------------
  // Storage and drawing
  // ---------------------------------------------------------------------------
  function save() { storeSave(STORE_KEY, state); }
  function restore(saved) {
    var s = blankState();
    if (saved && typeof saved === "object") {
      var list = saved.history || [];
      for (var i = 0; i < list.length && i < KEEP; i++) {
        var h = list[i];
        if (h && KINDS.indexOf(h.kind) !== -1 && h.values && typeof h.values === "object") s.history.push({ kind: h.kind, amount: num(h.amount, 0), values: h.values, message: String(h.message || "") });
      }
      s.paused = bool(saved.paused, false);
    }
    return s;
  }
  function clear(node) { while (node.firstChild) node.removeChild(node.firstChild); }
  function span(cls, text) { var s = document.createElement("span"); s.className = cls; s.textContent = text; return s; }
  // The headline, with what was filled in picked out in the accent colour. Everything is put on the page as text.
  function headline(template, values) {
    clear(el.head);
    String(template).split(/(\{[a-z]+\})/).forEach(function (part) {
      var m = /^\{([a-z]+)\}$/.exec(part);
      if (m && values.hasOwnProperty(m[1])) el.head.appendChild(span("ab-value", String(values[m[1]])));
      else if (part) el.head.appendChild(span("ab-words", part));
    });
  }
  function usable(url) { return /^(https?:\/\/|\/media\/|data:(image|video)\/)/i.test(url); }
  function isVideo(url) { return /^data:video\/|\.(mp4|webm)(\?|#|$)/i.test(url); }
  // The look an alert gets: its kind's, changed by the variation that suits its size. Of the variations it reaches, the one
  // asking the most wins, and one of those asking the same is picked at random. Anything a variation leaves empty stays.
  function lookFor(alert) {
    var base = cfg.kinds[alert.kind], fits = [], most = -1;
    cfg.variations.forEach(function (v) {
      if (v.kind !== alert.kind || num(alert.amount, 0) < v.min || v.min < most) return;
      if (v.min > most) { most = v.min; fits = []; }
      fits.push(v);
    });
    if (!fits.length) return base;
    var v = fits[Math.floor(Math.random() * fits.length)];
    return { text: v.text || base.text, image: v.image || base.image, sound: v.sound || base.sound, volume: v.sound || isVideo(v.image) ? v.volume : base.volume };
  }
  function showPicture(look) {
    var video = usable(look.image) && isVideo(look.image), picture = usable(look.image) && !video;
    el.image.hidden = !picture;
    if (picture) el.image.src = look.image;
    el.video.hidden = !video;
    if (!video) return;
    el.video.src = look.image;
    el.video.muted = !!cfg.mute;
    el.video.volume = clamp(look.volume / 100, 0, 1);
    var playing = el.video.play && el.video.play();
    if (playing && typeof playing.catch === "function") playing.catch(function () {});
  }
  // A message read aloud, when whatever runs the overlay has made it into sound, as Stream Machine can.
  function spoken(alert) {
    var url = String(alert.speech || "");
    return !!url && cfg.readAloud && !cfg.mute && !alert.replay && typeof Audio !== "undefined" && usable(url.replace(/^\/speech\//, "/media/"));
  }
  function readOut(alert, afterMs) {
    var url = String(alert.speech || "");
    if (!spoken(alert)) return;
    var voice;
    try { voice = new Audio(url); voice.volume = clamp(cfg.speechVol / 100, 0, 1); } catch (e) { return; }
    reading = voice;
    var gone = function () { if (reading === voice) reading = null; };
    voice.onended = gone;
    voice.onerror = gone;
    readingTimer = setTimeout(function () { try { var p = voice.play(); if (p && typeof p.catch === "function") p.catch(gone); } catch (e) { gone(); } }, afterMs);
  }
  function ring(look) {
    if (cfg.mute || !look.sound) return null;
    var a = new Audio(look.sound);
    a.volume = clamp(look.volume / 100, 0, 1);
    var p = a.play();
    if (p && typeof p.catch === "function") p.catch(function () {});
    return a;
  }
  function quiet() {
    if (ringing) { ringing.pause(); ringing = null; }
    clearTimeout(readingTimer);
    if (reading) { try { reading.pause(); } catch (e) { /* it had not started */ } reading = null; }
    if (el.video && !el.video.hidden) { try { el.video.pause(); } catch (e2) { /* nothing was playing */ } el.video.hidden = true; el.video.removeAttribute("src"); }
  }
  function show(alert) {
    var look = lookFor(alert);
    var template = look.text;
    // One gift to one person says who it went to, unless the wording already does.
    if (alert.kind === "gift" && alert.values.recipient && template === DEFAULT_TEXT.gift) template = "{name} gifted a sub to {recipient}!";
    headline(template, alert.values);
    var message = cfg.showMessage ? String(alert.message || "") : "";
    el.message.textContent = message; el.message.hidden = !message;
    quiet();
    showPicture(look);
    el.root.setAttribute("data-kind", alert.kind);
    el.root.hidden = false;
    if (window.StreamAvoid) window.StreamAvoid.show(el.app);
    el.app.classList.remove("in"); void el.app.offsetWidth; el.app.classList.add("in");
    if (window.StreamTurn) ringing = ring(look); else playUrl(cfg, look.sound, look.volume);
    readOut(alert, look.sound ? 1200 : 300);
  }
  function hide() { el.root.hidden = true; if (window.StreamAvoid) window.StreamAvoid.hide(); }
  function applyLook() {
    applyCommonTheme(cfg, el.root, el.app, "ab-font-link");
    var s = el.app.style;
    s.setProperty("--ab-size", cfg.textSize + "cqw");
    s.setProperty("--ab-message", cfg.messageScale);
    s.setProperty("--ab-image", cfg.imageHeight + "cqw");
  }
  function bind() {
    var ids = { root: "ab-root", app: "ab-app", image: "ab-image", video: "ab-video", head: "ab-head", message: "ab-message" };
    for (var k in ids) { if (ids.hasOwnProperty(k)) el[k] = byId(ids[k]); }
  }

  // Another arrangement of the same card, chosen under How it's shown.
  window.addEventListener("onWidgetLoad", function (obj) {
    var f = (obj && obj.detail && obj.detail.fieldData) || {}, card = document.getElementById("ab-app");
    if (card && card.classList) ["banner", "polaroid", "headline"].forEach(function (kind) { card.classList[f.view === kind ? "add" : "remove"]("v-" + kind); });
  });

  window.addEventListener("onWidgetLoad", function (obj) {
    rawFields = (obj && obj.detail && obj.detail.fieldData) || {};
    cfg = readConfig(rawFields);
    bind();
    if (!el.app) return;
    applyLook();
    clearTimeout(timer); timer = 0; current = null; waiting = []; followed = {};
    quiet();
    hide();
    storeLoad(STORE_KEY, function (saved) {
      state = restore(saved);
      loaded = true;
      if (!saved) save();
    });
  });
  window.addEventListener("onEventReceived", function (obj) {
    var d = obj && obj.detail;
    if (!d || !loaded) return;
    var ev = d.event || {};
    debugLog(cfg, "alert-box", d.listener, ev);
    switch (d.listener) {
      case "message": handleChat(ev.data); break;
      case "stream-stop": clearWaiting(); break;      // Stream Machine's "Stop everything"
      case "follower-latest": add(fromFollow(ev)); break;
      case "subscriber-latest": add(fromSub(ev)); break;
      case "cheer-latest": add(fromCheer(ev)); break;
      case "tip-latest": add(fromTip(ev)); break;
      case "raid-latest": add(fromRaid(ev)); break;
      case "redemption-latest": add(fromRedemption(ev)); break;
      case "widget-button": handleButton(ev.field); break;
    }
  });
})();
