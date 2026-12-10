/* Copyright (c) 2026 Jordan Lee (https://ko-fi.com/journeyingjordan). Released under the MIT licence: this notice must be kept in copies and substantial portions of the code. See LICENSE. */
/* Turns a design from the overlays (a style preset, or the colours, font and corners somebody chose) into the settings at the top of
 * the Super Sweet Bot stylesheets, and puts them into a stylesheet's text. It runs in the page and in Node, so it is tested directly.
 *
 * A design file is text that anybody could have edited, so nothing in it is trusted: a colour is only used if it is a colour, a font
 * only if it is a plain font name, a number is kept inside its range, and anything else is ignored and said so. Nothing a design holds
 * is ever pasted into a stylesheet as it came. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(); else root.SSBMapping = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  var MARK = "stream-overlays-design";
  var HEX = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;
  var RGB = /^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*(?:,\s*(0|1|0?\.\d+|1\.0+)\s*)?\)$/;
  var FONT = /^[A-Za-z0-9][A-Za-z0-9 _-]{0,40}$/;
  var SYSTEM_FONT = "system-ui, -apple-system, \"Segoe UI\", Roboto, \"Helvetica Neue\", Arial, sans-serif";
  // Fonts that are not offered in the weights the widgets ask for, so the address has to say what they do have.
  var WEIGHTS = { Chicle: "", Almendra: ":wght@400;700" };
  // What the overlays' own corner setting means, so a corner here is as round, compared with the box, as it is there.
  var DEFAULT_RADIUS = 24;
  var CORNERS = { timer: { unit: 0.95 }, info: { unit: 0.0275 }, "task list": { unit: 0.029 } };

  // The shape of the boxes. A design gets the plain one unless its file asks for the soft one.
  var SHAPES = {
    plain: { bar: "0.35rem", underline: "0", "heading-case": "uppercase", "tick-corner": "50%", "ring-corner": "0",
      "sparkle-shape": "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Ccircle cx='12' cy='12' r='8'/%3E%3C/svg%3E\")" },
    soft: { bar: "0", underline: "0.2rem", "heading-case": "inherit", "tick-corner": "0.2rem", "ring-corner": "50%",
      "sparkle-shape": "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M12 0C13 8 16 11 24 12C16 13 13 16 12 24C11 16 8 13 0 12C8 11 11 8 12 0Z'/%3E%3C/svg%3E\")" }
  };

  function clamp(n, lo, hi) { return Math.max(lo, Math.min(hi, n)); }
  function num(v, d) { var n = typeof v === "number" ? v : (typeof v === "string" && v.trim() !== "" ? Number(v) : NaN); return isFinite(n) ? n : d; }

  // A colour as [r, g, b, a], or null when it is not one.
  function parseColor(value) {
    var v = typeof value === "string" ? value.trim() : "", m;
    if (v.toLowerCase() === "transparent") return [0, 0, 0, 0];
    if (HEX.test(v)) {
      var h = v.slice(1); if (h.length === 3) h = h.split("").map(function (c) { return c + c; }).join("");
      return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16), 1];
    }
    if ((m = RGB.exec(v))) {
      var c = [Number(m[1]), Number(m[2]), Number(m[3])];
      if (c.some(function (x) { return x > 255; })) return null;
      return c.concat([m[4] === undefined ? 1 : Number(m[4])]);
    }
    return null;
  }
  // How bright a colour looks, from 0 for black to 1 for white.
  function isDark(value) {
    var c = parseColor(value);
    if (!c) return false;
    var l = c.slice(0, 3).map(function (x) { x /= 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); });
    return 0.2126 * l[0] + 0.7152 * l[1] + 0.0722 * l[2] < 0.18;
  }
  function show(c) {
    var a = Math.round(c[3] * 100) / 100;
    return a >= 1 ? "#" + c.slice(0, 3).map(function (x) { return ("0" + x.toString(16)).slice(-2); }).join("").toUpperCase() : "rgba(" + c[0] + ", " + c[1] + ", " + c[2] + ", " + a + ")";
  }
  function color(value) { var c = parseColor(value); return c ? show(c) : null; }
  function withAlpha(value, a) { var c = parseColor(value); return c ? show([c[0], c[1], c[2], clamp(a, 0, 1)]) : null; }
  function fontName(value) { return typeof value === "string" && FONT.test(value.trim()) ? value.trim() : null; }

  // Reads a design from text: the design file the overlays save (and keep in the profiles folder), a plain object of settings, or a whole
  // fields.json. Returns {settings, from} or {error}.
  function read(text) {
    var data;
    try { data = JSON.parse(String(text || "").replace(/^﻿/, "")); } catch (e) { data = null; }
    if (!data || typeof data !== "object" || Array.isArray(data)) return { error: "That is not a design. It should be a profile or design.json file from the overlays, or the text from Copy design." };
    var isFile = !!data[MARK] && data.settings && typeof data.settings === "object" && !Array.isArray(data.settings);
    var src = isFile ? data.settings : data, settings = {};
    Object.keys(src).forEach(function (k) {
      if (k === "__proto__" || k === "constructor" || k === "prototype") return;
      var v = src[k];
      if (v && typeof v === "object" && !Array.isArray(v) && Object.prototype.hasOwnProperty.call(v, "value")) v = v.value;   // a fields.json setting
      if (v === null || v === undefined || typeof v === "object") return;
      settings[k] = v;
    });
    if (!Object.keys(settings).length) return { error: "There are no design settings in that, such as a style preset, colours or a font." };
    return { settings: settings, from: isFile && typeof data.from === "string" ? data.from.slice(0, 60) : "" };
  }

  // The settings the stylesheets take, from a design. `presets` is the table the overlays share.
  function map(design, presets) {
    var s = design || {}, notes = [], byKey = {};
    (presets || []).forEach(function (p) { byKey[p.key] = p; });
    var key = typeof s.themePreset === "string" ? s.themePreset : "midnight";
    var custom = key === "custom";
    var preset = custom ? byKey.midnight : byKey[key];
    if (!preset) { notes.push("The style preset " + JSON.stringify(String(key).slice(0, 30)) + " is not one this knows, so Midnight blue was used."); preset = byKey.midnight || {}; }

    var text = custom ? color(s.cText) : preset.text;
    var accent = custom ? color(s.cAccent) : preset.accent;
    var line = custom ? color(s.cTrack) : preset.track;
    var panel;
    if (custom) {
      var base = parseColor(s.colorPanel) || [0, 0, 0, 1];
      panel = show([base[0], base[1], base[2], clamp(num(s.panelOpacity, 0.55), 0, 1)]);
      if (!parseColor(s.colorPanel) && s.colorPanel !== undefined) notes.push("The panel colour was not a colour, so black was used.");
    } else if (preset.bgimg) {
      panel = preset.bgimg;                                                  // a flag: the stripes, under a veil that keeps the words readable
      notes.push("The flag is the box's background. Where a widget can only take one colour, it shows that colour instead.");
    } else {
      panel = preset.panel;
      if (s.usePanelOpacity === true || s.usePanelOpacity === "true") panel = withAlpha(preset.panel, num(s.panelOpacity, 0.55)) || panel;
    }
    if (preset.halo) notes.push("This style has no box, only a soft dark glow round the words. The glow is not included, so on a busy scene the words may be harder to read.");
    if (!text) { text = preset.text || "#FFFFFF"; notes.push("The text colour was not a colour, so the preset's was used."); }
    if (!accent) { accent = preset.accent || "#FFFFFF"; notes.push("The accent colour was not a colour, so the preset's was used."); }
    if (!line) { line = preset.track || "#444444"; notes.push("The bars and chips colour was not a colour, so the preset's was used."); }

    var family = custom ? fontName(s.fontFamily) : fontName(preset.font);
    if (custom && !family && s.fontFamily !== undefined && s.fontFamily !== "") notes.push("The font name was not a plain font name, so the system font is used.");
    var weight = clamp(Math.round(num(s.weight, 800) / 100) * 100, 100, 900);
    var shape = s.ssbShape === "soft" ? "soft" : "plain";
    // The plain boxes are square unless the design itself says how round to be.
    var radius = clamp(num(s.radius, shape === "soft" ? DEFAULT_RADIUS : 0), 0, 80);

    var sparkles = "none", sparkleColor = accent, sparkleOpacity = 0.84;
    var decoration = typeof s.decoration === "string" ? s.decoration : "none";
    if (decoration !== "none" && decoration !== "") {
      sparkles = "block";
      if (decoration !== "sparkles" && decoration !== "mixed") notes.push("Your design has " + decoration.slice(0, 20) + " as its decoration. These styles only have sparkles, so sparkles are used.");
      var how = s.decorationColor;
      sparkleColor = how === "text" ? text : how === "custom" ? (color(s.decorationTint) || accent) : accent;
      sparkleOpacity = clamp(num(s.decorationOpacity, 0.84), 0.1, 1);
    }

    return {
      values: {
        font: family ? "\"" + family + "\", " + SYSTEM_FONT : SYSTEM_FONT,
        weight: clamp(weight - 100, 300, 900), headingWeight: weight,
        text: text, panel: panel, accent: accent, line: line,
        radiusRatio: radius / DEFAULT_RADIUS,
        shape: shape,
        band: shape === "soft" ? "transparent" : withAlpha(accent, 0.18),
        sparkles: sparkles, sparkleColor: sparkleColor, sparkleOpacity: sparkleOpacity
      },
      fontFamily: family, fontImport: family ? fontUrl(family) : null,
      notes: notes
    };
  }

  function fontUrl(family) {
    var weights = Object.prototype.hasOwnProperty.call(WEIGHTS, family) ? WEIGHTS[family] : ":wght@400;700;800";
    return "https://fonts.googleapis.com/css2?family=" + encodeURIComponent(family).replace(/%20/g, "+") + weights + "&display=swap";
  }

  function corner(kind, ratio) {
    var unit = (CORNERS[kind] || CORNERS.info).unit, r = Math.round(unit * ratio * 10000) / 10000;
    if (ratio === 0) return "0";
    if (kind === "timer") return (Math.round(unit * ratio * 1000) / 1000) + "rem";
    if (kind === "task list") return "calc((100vw - 2 * var(--padding, 16px)) * " + r + ")";
    return "calc((100vw - 16px) * " + r + ")";
  }

  // The stylesheet's text with the settings put in. `css` is one of the three plain stylesheets, `mapped` is from map(), and `options`
  // can ask for lowercase words, or for sparkles to be switched on or off whatever the design said.
  function apply(css, mapped, options) {
    options = options || {};
    var text = String(css), v = mapped.values;
    var kind = (/Super Sweet Bot, (timer|info|task list)\b/.exec(text) || [])[1];
    var from = text.indexOf("CUSTOMISE */"), to = text.indexOf("end of CUSTOMISE");
    if (!kind || from === -1 || to === -1 || to < from) throw new Error("That is not one of the plain Super Sweet Bot stylesheets.");
    var set = {
      font: v.font, weight: String(v.weight), "heading-weight": String(v.headingWeight), "digit-weight": String(v.headingWeight), text: v.text, panel: v.panel, accent: v.accent, line: v.line,
      corner: corner(kind, v.radiusRatio),
      sparkles: options.sparkles === true ? "block" : options.sparkles === false ? "none" : v.sparkles,
      "sparkle-color": v.sparkleColor, "sparkle-opacity": String(v.sparkleOpacity),
      "bar-color": v.accent, "heading-band": v.band
    };
    Object.keys(SHAPES[v.shape]).forEach(function (name) { set[name] = SHAPES[v.shape][name]; });
    var block = text.slice(from, to);
    Object.keys(set).forEach(function (name) {
      block = block.replace(new RegExp("(^[ \\t]*--ss-" + name + ":[ \\t]*)(url\\(\"[^\"\\n]*\"\\)|[^;\\n]*)(;)", "m"), function (all, head, old, end) { return head + set[name] + end; });
    });
    text = text.slice(0, from) + block + text.slice(to);
    // A picture in an address cannot take a setting, so the tick's own colour is chosen here to show up on the accent.
    if (isDark(v.accent)) text = text.replace("stroke='%23000'", "stroke='%23fff'");
    if (mapped.fontImport) text = text.replace(/\nhtml \{/, "\n@import url(\"" + mapped.fontImport + "\");\n\nhtml {");
    if (options.lowercase) {
      text = text.replace(/\/\* Capital letters are left as Super Sweet Bot has them\.[\s\S]*?\*\/\s*$/, "/* All lowercase, as chosen in the style maker. */\nhtml, html * { text-transform: lowercase !important; }\n");
    }
    return text;
  }

  return { SHAPES: SHAPES, read: read, map: map, apply: apply, color: color, parseColor: parseColor, fontUrl: fontUrl, corner: corner, MARK: MARK, DEFAULT_RADIUS: DEFAULT_RADIUS, SYSTEM_FONT: SYSTEM_FONT };
});
