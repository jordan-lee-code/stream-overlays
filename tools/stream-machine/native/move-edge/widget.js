/* Copyright (c) 2026 Jordan Lee (https://ko-fi.com/journeyingjordan). Released under the MIT licence: this notice must be kept in copies and substantial portions of the code. See LICENSE. */
/* Move Edge: draws along the seam of a scene move. The app says where the seam is at each step of the slide, so the edge
 * stays with the pictures OBS is moving. */
(function () {
  "use strict";
  var style = "pull", lines = [], gone = 0;

  function el() { return document.getElementById("me-app"); }
  function draw(found) {
    var host = el(), shown = (found && found.lines) || [];
    window.clearTimeout(gone);
    while (lines.length < shown.length) { var made = document.createElement("div"); made.appendChild(document.createElement("i")); host.appendChild(made); lines.push(made); }
    while (lines.length > shown.length) host.removeChild(lines.pop());
    shown.forEach(function (one, i) {
      var line = lines[i], at = Number(one.at) || 0, set = line.style;
      set.left = set.top = set.width = set.height = "";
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
    // Should the app stop talking part way, nothing is left across the screen for ever.
    if (shown.length) gone = window.setTimeout(function () { draw(null); }, 660000);
  }
  window.addEventListener("onWidgetLoad", function (e) {
    var f = (e.detail || {}).fieldData || {}, app = el();
    style = /^(pull|glow|ribbon|film|torn|shadow)$/.test(f.style) ? f.style : "pull";
    app.style.setProperty("--wide", Math.max(2, Math.min(80, Number(f.thickness) || 18)) + "px");
    app.style.setProperty("--one", String(f.cAccent || "#bf94ff"));
    app.style.setProperty("--two", String(f.cText || "#ffffff"));
    draw(null);
  });
  window.addEventListener("onEventReceived", function (e) {
    var d = e.detail || {};
    if (d.listener === "move-edge") draw(d.event);
    else if (d.listener === "stream-stop") draw(null);
  });
}());
