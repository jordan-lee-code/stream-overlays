/* Copyright (c) 2026 Jordan Lee (https://ko-fi.com/journeyingjordan). Released under the MIT licence: this notice must be kept in copies and substantial portions of the code. See LICENSE. */
/* Moves a music overlay in time with the music, from the app's side: the overlay itself is not changed. The app says how loud
 * it is, when a beat falls and at what tempo; this draws whatever has been chosen to move. */
(function () {
  "use strict";
  var cfg = window.__streamMachine, BARS = 28;
  var PLACES = { "now-playing": { panel: "np-app", art: "np-art-wrap", picture: "np-art", title: "np-title", progress: "np-fill" },
    "song-queue": { panel: "sq-app", art: "sq-now", title: "sq-title" } };
  var where = PLACES[cfg.overlay], settings = cfg.beat || {};
  if (!where) return;
  var pulse = 0, level = 0, target = 0, active = 0, history = [], heard = -1e9, last = 0, running = false, demo;
  var bpm = 0, hits = 0, side = 1, lean = 0, hue = 0, hueShown = 0, turn = 0, phase = 0, flashed = -1e9, made = null;

  function find(id) { return id ? document.getElementById(id) : null; }
  function layer(name, style, parent) {
    var node = document.createElement(name === "wave" ? "canvas" : "div");
    node.setAttribute("data-beat", name);
    node.style.cssText = "position:absolute;pointer-events:none;" + style;
    parent.appendChild(node);
    return node;
  }
  function parts() {
    var panel = find(where.panel);
    if (!panel) return null;
    if (window.getComputedStyle(panel).position === "static") panel.style.position = "relative";
    if (!made || !panel.contains(made.glow)) {
      made = { flash: layer("flash", "inset:0;border-radius:inherit;opacity:0;background:var(--w-accent,#fff)", panel),
        wave: layer("wave", "left:0;bottom:0;width:100%;height:42%;border-radius:inherit;opacity:0.55", panel),
        bars: layer("bars", "left:6%;right:6%;bottom:0;height:34%;display:flex;align-items:flex-end;gap:1.2%;opacity:0.45", panel),
        glow: layer("glow", "inset:0;border-radius:inherit;opacity:0", panel),
        extras: layer("extras", "inset:0;border-radius:inherit;overflow:hidden", panel) };
      for (var i = 0; i < BARS; i++) { var bar = document.createElement("i"); bar.style.cssText = "flex:1;height:0"; made.bars.appendChild(bar); }
    }
    return { panel: panel, art: find(where.art), picture: find(where.picture), title: find(where.title), progress: find(where.progress) };
  }
  function strength() { return (settings.strength || 60) / 100; }
  function colour(share) { return settings.colour === "rainbow" ? "hsl(" + Math.round((share * 300 + hueShown + turn / 3) % 360) + ",90%,65%)" : "var(--w-accent,#fff)"; }
  function style(node, values) { if (node) Object.keys(values).forEach(function (k) { node.style[k] = values[k]; }); }
  function rest() {
    var found = parts();
    if (!found) return;
    style(found.panel, { scale: "", rotate: "", filter: "" });
    style(found.art, { scale: "", rotate: "" });
    style(found.picture, { borderRadius: "" });
    style(found.title, { scale: "", transformOrigin: "" });
    if (found.progress) style(found.progress.parentNode, { scale: "", boxShadow: "" });
    made.glow.style.opacity = made.flash.style.opacity = "0";
    Array.prototype.forEach.call(made.bars.children, function (b) { b.style.height = "0"; });
    made.wave.width = made.wave.width;                                           // setting a canvas's width clears it
  }

  // A ring that spreads from the cover, and specks that rise from the foot of the card. Each takes itself away when done.
  function burst(node, frames, ms) {
    if (!node.animate) { node.remove(); return; }
    node.animate(frames, { duration: ms, easing: "ease-out", fill: "forwards" }).onfinish = function () { node.remove(); };
  }
  function ripple(found) {
    if (made.extras.childElementCount > 40) return;
    var from = found.art && found.art.offsetWidth ? found.art : null, panel = found.panel;
    var size = from ? Math.max(from.offsetHeight, 20) : panel.offsetHeight * 0.5;
    var x = from ? from.offsetLeft + from.offsetWidth / 2 : panel.offsetWidth / 2, y = from ? from.offsetTop + from.offsetHeight / 2 : panel.offsetHeight / 2;
    var ring = layer("ring", "left:" + (x - size / 2) + "px;top:" + (y - size / 2) + "px;width:" + size + "px;height:" + size + "px;border-radius:50%;border:3px solid " + colour(Math.random()), made.extras);
    burst(ring, [{ transform: "scale(0.85)", opacity: 0.9 * strength() + 0.1 }, { transform: "scale(" + (1.6 + strength()) + ")", opacity: 0 }], 600);
  }
  function sparks(found) {
    var count = Math.round(4 + 8 * strength());
    for (var i = 0; i < count && made.extras.childElementCount < 60; i++) {
      var size = 4 + Math.random() * 7, speck = layer("spark", "bottom:0;left:" + (Math.random() * 100).toFixed(1) + "%;width:" + size + "px;height:" + size + "px;border-radius:50%;background:" + colour(Math.random()), made.extras);
      burst(speck, [{ transform: "translate(0,0)", opacity: 1 }, { transform: "translate(" + ((Math.random() - 0.5) * 60).toFixed(0) + "px,-" + Math.round(found.panel.offsetHeight * (0.35 + Math.random() * 0.6)) + "px)", opacity: 0 }], 600 + Math.random() * 500);
    }
  }
  function struck(time) {
    hits += 1;
    if (hits % (settings.every || 1)) return;
    pulse = 1; side = -side; hue = (hue + 40) % 360;
    // Never more than three washes of colour a second, however fast the song, which is the most that is safe to flash.
    if (settings.flash && time - flashed >= 340) flashed = time;
    var found = parts();
    if (!found) return;
    if (settings.ripple) ripple(found);
    if (settings.sparks) sparks(found);
  }

  function bars(quiet, k) {
    var kind = settings.barStyle || "mirror";
    Array.prototype.forEach.call(made.bars.children, function (b, i) {
      // Mirrored, the newest loudness is in the middle and travels out to both sides. In a row it travels from the right.
      var age = kind === "row" ? BARS - 1 - i : Math.abs(i - (BARS - 1) / 2) | 0, value = history[history.length - 1 - age] || 0;
      var height = quiet ? 0 : Math.pow(value, 1.4) * 100 * Math.min(1, k + 0.35);
      b.style.background = colour(i / BARS);
      if (kind === "dots") { b.style.height = "0.45em"; b.style.borderRadius = "50%"; b.style.transform = "translateY(-" + (height * made.bars.offsetHeight / 100).toFixed(1) + "px)"; b.style.opacity = quiet ? "0" : "1"; }
      else { b.style.height = height.toFixed(1) + "%"; b.style.borderRadius = "3px 3px 0 0"; b.style.transform = ""; b.style.opacity = "1"; }
    });
  }
  function wave(quiet, k) {
    var canvas = made.wave, w = canvas.offsetWidth, h = canvas.offsetHeight;
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    var pen = canvas.getContext("2d");
    pen.clearRect(0, 0, w, h);
    if (quiet) return;
    var accent = settings.colour === "rainbow" ? "hsl(" + Math.round((hueShown + turn / 3) % 360) + ",90%,65%)" : window.getComputedStyle(canvas.parentNode).getPropertyValue("--w-accent").trim() || "#fff";
    [[1, 1, 0], [0.6, 1.7, 2]].forEach(function (line) {
      pen.beginPath(); pen.strokeStyle = accent; pen.lineWidth = 2 + 2 * k * line[0]; pen.globalAlpha = line[0];
      for (var x = 0; x <= w; x += 4) {
        var y = h * 0.6 - Math.sin(x / w * Math.PI * 2 * 2.2 * line[1] + phase + line[2]) * h * 0.38 * level * (0.4 + k * 0.6) * line[0] * Math.sin(x / w * Math.PI);
        if (x) pen.lineTo(x, y); else pen.moveTo(x, y);
      }
      pen.stroke();
    });
    pen.globalAlpha = 1;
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
      var k = strength(), ease = pulse * pulse;
      // A record turns once every four beats, or at an easy pace until the tempo is known.
      if (settings.spin && !quiet && target) turn = (turn + dt * (bpm ? bpm / 60 * 90 : 120)) % 1080;
      lean += (side * active - lean) * Math.min(1, dt * 9);
      hueShown += (hue - hueShown + (hue < hueShown - 180 ? 360 : 0)) * Math.min(1, dt * 10); hueShown %= 360;
      phase += dt * (bpm ? bpm / 60 * Math.PI : 4);
      // The card sits a touch smaller while music plays and springs out on the beat, so it never grows past its box.
      style(found.panel, {
        scale: settings.card || settings.sway ? String(1 - (settings.card ? 0.04 * k * active * (1 - ease) : 0) - (settings.sway ? 0.025 * k * active : 0)) : "",
        rotate: settings.sway ? (lean * 1.6 * k).toFixed(2) + "deg" : "",
        filter: settings.hue ? "hue-rotate(" + Math.round(hueShown * k) + "deg)" : "" });
      style(found.art, { scale: settings.art ? String(1 + 0.14 * k * ease) : "", rotate: settings.spin && found.picture ? turn.toFixed(1) + "deg" : "" });
      style(found.picture, { borderRadius: settings.spin ? "50%" : "" });
      style(found.title, { transformOrigin: "left center", scale: settings.title ? String(1 + 0.09 * k * ease) : "" });
      if (found.progress && settings.progress) style(found.progress.parentNode, { scale: "1 " + (1 + 1.2 * k * ease).toFixed(2), boxShadow: "0 0 " + (1.2 * k * ease).toFixed(2) + "em " + colour(0.5) });
      else if (found.progress) style(found.progress.parentNode, { scale: "", boxShadow: "" });
      made.glow.style.boxShadow = "inset 0 0 " + (2.2 * k + 0.4).toFixed(2) + "em " + colour(0.2);
      made.glow.style.opacity = settings.glow ? String((ease * 0.85 * k + 0.1 * level * k).toFixed(3)) : "0";
      made.flash.style.background = colour(0.7);
      made.flash.style.opacity = settings.flash ? String((Math.max(0, 1 - (time - flashed) / 280) * 0.28 * k).toFixed(3)) : "0";
      made.bars.style.display = settings.bars ? "flex" : "none";
      if (settings.bars) bars(quiet, k);
      made.wave.style.display = settings.wave ? "block" : "none";
      if (settings.wave) wave(quiet, k);
    }
    window.requestAnimationFrame(frame);
  }
  function beat(message) {
    heard = window.performance.now();
    target = Number(message.l) || 0;
    bpm = Number(message.b) || 0;
    history.push(target); if (history.length > BARS) history.shift();
    if (!running) { running = true; last = heard; window.requestAnimationFrame(frame); }
    if (message.h) struck(heard);
  }
  window.__beat = function (message) { if (settings.on) beat(message); };

  // In the dashboard's preview there is no music, so a steady one is pretended when asked for.
  if (cfg.preview) window.addEventListener("message", function (e) {
    if (e.origin !== window.location.origin || e.source !== window.parent || !e.data) return;
    if (e.data.t === "beat-config") { settings = e.data.beat || {}; if (running) rest(); }
    if (e.data.t !== "beat-demo") return;
    if (e.data.beat) settings = e.data.beat;
    var step = 0;
    window.clearInterval(demo);
    demo = window.setInterval(function () {
      var on = step % 10 === 0;
      beat({ l: Math.max(0.15, (on ? 1 : 0.75 - (step % 10) * 0.06) - Math.random() * 0.15), h: on, b: 120 });
      if (++step > 160) { window.clearInterval(demo); demo = 0; }
    }, 50);
  });
}());
