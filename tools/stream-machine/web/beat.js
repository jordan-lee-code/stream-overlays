/* Copyright (c) 2026 Jordan Lee (https://ko-fi.com/journeyingjordan). Released under the MIT licence: this notice must be kept in copies and substantial portions of the code. See LICENSE. */
/* Moves a music overlay in time with the music, from the app's side: the overlay itself is not changed. The app says how loud
 * it is and when a beat falls; this draws the pulse. */
(function () {
  "use strict";
  var cfg = window.__streamMachine, BARS = 28;
  var PLACES = { "now-playing": { panel: "np-app", art: "np-art-wrap" }, "song-queue": { panel: "sq-app", art: "sq-now" } };
  var where = PLACES[cfg.overlay], settings = cfg.beat || {};
  if (!where) return;
  var pulse = 0, level = 0, target = 0, active = 0, history = [], heard = -1e9, last = 0, running = false, glow, bars, demo;

  function parts() {
    var panel = document.getElementById(where.panel);
    if (!panel) return null;
    if (window.getComputedStyle(panel).position === "static") panel.style.position = "relative";
    if (!glow || !panel.contains(glow)) {
      glow = document.createElement("div");
      glow.setAttribute("data-beat", "glow");
      glow.style.cssText = "position:absolute;inset:0;border-radius:inherit;pointer-events:none;opacity:0";
      bars = document.createElement("div");
      bars.setAttribute("data-beat", "bars");
      bars.style.cssText = "position:absolute;left:6%;right:6%;bottom:0;height:34%;display:flex;align-items:flex-end;gap:1.2%;pointer-events:none;opacity:0.42";
      for (var i = 0; i < BARS; i++) { var b = document.createElement("i"); b.style.cssText = "flex:1;height:0;border-radius:3px 3px 0 0;background:var(--w-accent,#fff)"; bars.appendChild(b); }
      panel.appendChild(bars); panel.appendChild(glow);
    }
    return { panel: panel, art: document.getElementById(where.art) };
  }
  function rest() {
    var found = parts();
    if (!found) return;
    found.panel.style.scale = ""; if (found.art) found.art.style.scale = "";
    glow.style.opacity = "0"; Array.prototype.forEach.call(bars.children, function (b) { b.style.height = "0"; });
  }
  function frame(time) {
    var found = parts(), dt = Math.min(0.1, (time - last) / 1000 || 0.016), quiet = time - heard > 600;
    last = time;
    pulse = Math.max(0, pulse - dt / 0.3);
    level += ((quiet ? 0 : target) - level) * Math.min(1, dt * 18);
    active += ((quiet || !target ? 0 : 1) - active) * Math.min(1, dt * 4);
    if (!settings.on && !demo) { rest(); running = false; return; }
    if (quiet && active < 0.02 && pulse === 0) { rest(); running = false; return; }
    if (found) {
      var k = (settings.strength || 60) / 100, ease = pulse * pulse;
      // The card sits a touch smaller while music plays and springs out on the beat, so it never grows past its box.
      found.panel.style.scale = settings.card ? String(1 - 0.04 * k * active * (1 - ease)) : "";
      if (found.art) found.art.style.scale = settings.art ? String(1 + 0.14 * k * ease) : "";
      glow.style.boxShadow = "inset 0 0 " + (2.2 * k + 0.4).toFixed(2) + "em var(--w-accent,#fff)";
      glow.style.opacity = settings.glow ? String((ease * 0.85 * k + 0.1 * level * k).toFixed(3)) : "0";
      bars.style.display = settings.bars ? "flex" : "none";
      if (settings.bars) Array.prototype.forEach.call(bars.children, function (b, i) {
        // The newest loudness is in the middle and travels out to both sides.
        var age = Math.abs(i - (BARS - 1) / 2) | 0, value = history[history.length - 1 - age] || 0;
        b.style.height = (quiet ? 0 : Math.pow(value, 1.4) * 100 * Math.min(1, k + 0.35)).toFixed(1) + "%";
      });
    }
    window.requestAnimationFrame(frame);
  }
  function beat(message) {
    heard = window.performance.now();
    target = Number(message.l) || 0;
    history.push(target); if (history.length > BARS) history.shift();
    if (message.h) pulse = 1;
    if (!running) { running = true; last = heard; window.requestAnimationFrame(frame); }
  }
  window.__beat = function (message) { if (settings.on) beat(message); };

  // In the dashboard's preview there is no music, so a steady one is pretended when asked for.
  if (cfg.preview) window.addEventListener("message", function (e) {
    if (e.origin !== window.location.origin || e.source !== window.parent || !e.data) return;
    if (e.data.t === "beat-config") settings = e.data.beat || {};
    if (e.data.t !== "beat-demo") return;
    if (e.data.beat) settings = e.data.beat;
    var step = 0;
    window.clearInterval(demo);
    demo = window.setInterval(function () {
      var on = step % 10 === 0;
      beat({ l: Math.max(0.15, (on ? 1 : 0.75 - (step % 10) * 0.06) - Math.random() * 0.15), h: on });
      if (++step > 120) { window.clearInterval(demo); demo = 0; }
    }, 50);
  });
}());
