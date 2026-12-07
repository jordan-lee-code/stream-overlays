/* Copyright (c) 2026 Jordan Lee (https://ko-fi.com/journeyingjordan). Released under the MIT licence: this notice must be kept in copies and substantial portions of the code. See LICENSE. */
/* Viewer Queue: shows who is playing and who is up. The app keeps the queue; this draws what it is told. */
(function () {
  "use strict";
  var cfg = { most: 8, how: true, empty: true };

  function el(id) { return document.getElementById(id); }
  function names(host, list) {
    host.textContent = "";
    list.forEach(function (name) { var li = document.createElement("li"); li.textContent = String(name); host.appendChild(li); });
  }
  function draw(state) {
    state = state || {};
    var waiting = state.waiting || [], playing = state.playing || [];
    el("vq-app").hidden = !state.on || (!cfg.empty && !state.open && !waiting.length && !playing.length);
    el("vq-title").textContent = String(state.title || "");
    el("vq-title").hidden = !state.title;
    names(el("vq-now"), playing);
    el("vq-playing").hidden = !playing.length;
    names(el("vq-list"), waiting.slice(0, cfg.most));
    el("vq-next-label").hidden = !waiting.length;
    el("vq-more").textContent = waiting.length > cfg.most ? "and " + (waiting.length - cfg.most) + " more" : "";
    el("vq-more").hidden = waiting.length <= cfg.most;
    el("vq-how").textContent = state.open ? "Type " + state.word + " join to play" : "The lobby is closed";
    el("vq-how").hidden = !cfg.how;
  }

  window.addEventListener("onWidgetLoad", function (e) {
    var f = (e.detail || {}).fieldData || {}, app = el("vq-app"), font = String(f.fontFamily || "Baloo 2").replace(/"/g, "");
    cfg = { most: Math.max(1, Math.min(30, Number(f.most) || 8)), how: f.showHow !== false, empty: f.showWhenEmpty !== false };
    app.style.setProperty("--s", String((Number(f.scale) || 100) / 100));
    app.style.setProperty("--text", String(f.cText || "#fff"));
    app.style.setProperty("--accent", String(f.cAccent || "#bf94ff"));
    app.style.setProperty("--panel", String(f.colorPanel || "#12101a"));
    app.style.setProperty("--round", (Number(f.radius) || 0) + "px");
    app.style.setProperty("--font", '"' + font + '"');
    var link = document.createElement("link");
    link.rel = "stylesheet"; link.href = "https://fonts.googleapis.com/css2?family=" + encodeURIComponent(font) + ":wght@400;700;800&display=swap";
    document.head.appendChild(link);
    draw(f.lobby);
  });
  window.addEventListener("onEventReceived", function (e) {
    var d = e.detail || {};
    if (d.listener === "lobby") draw(d.event);
  });
}());
