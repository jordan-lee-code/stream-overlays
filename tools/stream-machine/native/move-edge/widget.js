/* Copyright (c) 2026 Jordan Lee (https://ko-fi.com/journeyingjordan). Released under the MIT licence: this notice must be kept in copies and substantial portions of the code. See LICENSE. */
/* Move Edge: draws along the seam of a scene move. The app says where the seam is at each step of the slide, so the edge
 * stays with the pictures OBS is moving. */
(function () {
  "use strict";
  var style = "pull", lines = [], standing = {}, scene = "", swiping = false;

  // The colours of each style preset, the same table every overlay carries, so the edge wears your theme.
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

  function el() { return document.getElementById("me-app"); }
  function solid(colour) {
    var found = /rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/.exec(colour);
    return found ? "rgb(" + found[1] + ", " + found[2] + ", " + found[3] + ")" : colour;
  }
  function draw(found) {
    var host = el(), shown = (found && found.lines) || [];
    while (lines.length < shown.length) { var made = document.createElement("div"); made.appendChild(document.createElement("i")); host.appendChild(made); lines.push(made); }
    while (lines.length > shown.length) host.removeChild(lines.pop());
    shown.forEach(function (one, i) {
      var line = lines[i], at = Number(one.at) || 0, set = line.style;
      set.left = set.top = set.width = set.height = set.transform = "";
      if (one.grab) {                                       // something being carried: lifted off the screen, with a pointer
        line.className = "me-grab" + (one.held ? " held" : "") + (one.pointer === false ? " alone" : "");
        set.left = one.grab[0] * 100 + "%"; set.top = one.grab[1] * 100 + "%";
        set.width = one.grab[2] * 100 + "%"; set.height = one.grab[3] * 100 + "%";
        set.transform = "rotate(" + (Number(one.turn) || 0) + "deg)";
        line.hidden = false;
        return;
      }
      if (one.box) {                                        // a frame round a small picture
        line.className = "me-box s-" + style;
        set.left = one.box[0] * 100 + "%"; set.top = one.box[1] * 100 + "%";
        set.width = one.box[2] * 100 + "%"; set.height = one.box[3] * 100 + "%";
        line.hidden = one.box[2] < 0.01 || one.box[3] < 0.01;
        return;
      }
      if (one.lip) {                                        // along one side of the whole screen, for a swipe between scenes
        var flat = one.lip === "top" || one.lip === "bottom";
        line.className = "me-line s-" + style + " lip-" + one.lip + (flat ? " flat" : "") + (one.lip === "bottom" || one.lip === "right" ? " before" : "");
        line.hidden = false;
        return;
      }
      line.className = "me-line s-" + style + (one.flat ? " flat" : "") + (one.before ? " before" : "");
      set.left = one.flat ? "0" : at * 100 + "%";
      set.top = one.flat ? at * 100 + "%" : "0";
      line.hidden = at <= 0.002 || at >= 0.998;          // an edge at the very side of the screen has left it
    });
  }
  // A layout stays until another is asked for, and so does its edge, but only in the scene it belongs to. One source can be
  // in many scenes, so OBS is asked which is showing.
  function heard(said) {
    said = said || {};
    standing = said.standing || standing;
    var moving = said.lines || [];
    swiping = !!(moving[0] && moving[0].lip);
    if (said.scene && !window.obsstudio) scene = said.scene;
    if (swiping || (moving.length && (!scene || said.scene === scene))) draw({ lines: moving });
    else draw({ lines: standing[scene || said.scene] || [] });
  }
  function nowShowing(name) {
    scene = String(name || "");
    if (!swiping) draw({ lines: standing[scene] || [] });
  }
  if (window.obsstudio) {
    window.addEventListener("obsSceneChanged", function (e) { nowShowing(e.detail && e.detail.name); });
    if (window.obsstudio.getCurrentScene) window.obsstudio.getCurrentScene(function (found) { nowShowing(found && found.name); });
  }
  window.addEventListener("onWidgetLoad", function (e) {
    var f = (e.detail || {}).fieldData || {}, app = el();
    style = /^(pull|glow|ribbon|film|torn|shadow)$/.test(f.style) ? f.style : "pull";
    app.style.setProperty("--wide", Math.max(2, Math.min(80, Number(f.thickness) || 18)) + "px");
    // The bar takes the theme's accent, and the marks on it the colour the theme puts behind things, which is made to be
    // told apart from it. A theme of your own gives its colours directly.
    var preset = PRESETS[String(f.themePreset || "glass")];
    app.style.setProperty("--one", preset ? preset.accent : String(f.cAccent || "#ffffff"));
    app.style.setProperty("--two", solid(preset ? preset.panel : String(f.colorPanel || "#000000")));
    if (f.edge) heard(f.edge); else draw(null);
  });
  window.addEventListener("onEventReceived", function (e) {
    var d = e.detail || {};
    if (d.listener === "move-edge") heard(d.event);
  });
}());
