/* Copyright (c) 2026 Jordan Lee (https://ko-fi.com/journeyingjordan). Released under the MIT licence: this notice must be kept in copies and substantial portions of the code. See LICENSE. */
/* Clip Shoutout: plays a clip of whoever was shouted out, in Twitch's own player, in its turn with everything else. */
(function () {
  "use strict";
  var cfg = { say: "Go and visit {name}", title: true, muted: false, arrivals: false }, waiting = [], busy = false, timer = 0, release = null, turn = 0, preview = false;

  function el(id) { return document.getElementById(id); }
  function done() {
    if (!busy) return;
    turn += 1;
    window.clearTimeout(timer);
    el("cs-app").hidden = true;
    if (window.StreamAvoid) window.StreamAvoid.hide();
    el("cs-player").textContent = "";
    if (release) { release(); release = null; }
    busy = false;
    next();
  }
  function present(clip) {
    el("cs-say").textContent = cfg.say.replace("{name}", clip.name);
    el("cs-head").hidden = !cfg.say;
    el("cs-title").textContent = clip.title || "";
    el("cs-title").hidden = !cfg.title || !clip.title;
    el("cs-player").textContent = "";
    if (!preview) {
      var frame = document.createElement("iframe");
      frame.allow = "autoplay; fullscreen";
      frame.src = "https://clips.twitch.tv/embed?clip=" + encodeURIComponent(clip.id) + "&parent=" + encodeURIComponent(window.location.hostname) + "&autoplay=true&muted=" + (cfg.muted ? "true" : "false");
      el("cs-player").appendChild(frame);
    }
    el("cs-app").hidden = false;
    if (window.StreamAvoid) window.StreamAvoid.show(el("cs-app"));
    // The player does not say when it ends, so the clip's own length is counted, with a moment for it to start.
    timer = window.setTimeout(done, (Math.min(120, Number(clip.seconds) || 30) + 3) * 1000);
  }
  function next() {
    if (busy || !waiting.length) return;
    busy = true;
    var clip = waiting.shift(), mine = ++turn;
    if (!window.StreamTurn) return present(clip);
    release = window.StreamTurn(cfg.muted ? "silent" : "alerts", "clip|" + clip.id, function () { window.setTimeout(function () { if (turn === mine) present(clip); }, 0); });
  }

  window.addEventListener("onWidgetLoad", function (e) {
    var f = (e.detail || {}).fieldData || {}, app = el("cs-app"), font = String(f.fontFamily || "Baloo 2").replace(/"/g, "");
    preview = !!(window.__streamMachine && window.__streamMachine.preview);
    cfg = { say: String(f.headline === undefined ? cfg.say : f.headline), title: f.showTitle !== false, muted: f.muted === true, arrivals: f.onArrivals === true };
    app.style.setProperty("--s", String((Number(f.scale) || 100) / 100));
    app.style.setProperty("--text", String(f.cText || "#fff"));
    app.style.setProperty("--accent", String(f.cAccent || "#bf94ff"));
    app.style.setProperty("--panel", String(f.colorPanel || "#12101a"));
    app.style.setProperty("--thick", (Number(f.borderWidth) || 0) + "px");
    app.style.setProperty("--round", (Number(f.radius) || 0) + "px");
    app.style.setProperty("--font", '"' + font + '"');
    var link = document.createElement("link");
    link.rel = "stylesheet"; link.href = "https://fonts.googleapis.com/css2?family=" + encodeURIComponent(font) + ":wght@400;700;800&display=swap";
    document.head.appendChild(link);
  });
  window.addEventListener("onEventReceived", function (e) {
    var d = e.detail || {}, ev = d.event || {};
    if (d.listener === "stream-stop") { waiting = []; done(); return; }
    if (d.listener !== "clip" || !ev.id || (ev.arriving && !cfg.arrivals) || waiting.length >= 3) return;
    waiting.push(ev);
    next();
  });
  // Another arrangement of the same thing, chosen under How it's shown.
  window.addEventListener("onWidgetLoad", function (e) {
    var f = (e.detail || {}).fieldData || {};
    ["full", "polaroid", "tv"].forEach(function (kind) { el("cs-app").classList.toggle("v-" + kind, f.view === kind); });
  });
}());
