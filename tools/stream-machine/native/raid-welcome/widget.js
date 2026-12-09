/* Copyright (c) 2026 Jordan Lee (https://ko-fi.com/journeyingjordan). Released under the MIT licence: this notice must be kept in copies and substantial portions of the code. See LICENSE. */
/* Raid Welcome: a hello for raiders, one raid at a time and in its turn with everything else on stream. */
(function () {
  "use strict";
  var cfg = { head: "RAID!", line: "is here with {amount} friends", one: "is here", seconds: 12, least: 1, face: true, game: true, confetti: true, sound: "", volume: 70 };
  var waiting = [], busy = false, turn = 0, timer = 0, release = null, audio = null, extras = {};

  function el(id) { return document.getElementById(id); }
  function done() {
    if (!busy) return;
    turn += 1;
    window.clearTimeout(timer);
    if (audio) { audio.pause(); audio = null; }
    var app = el("rw-app"), mine = turn;
    app.classList.add("out");
    timer = window.setTimeout(function () {
      if (turn !== mine) return;
      app.hidden = true; app.classList.remove("in", "out");
      if (window.StreamAvoid) window.StreamAvoid.hide();
      el("rw-burst").textContent = "";
      if (release) { release(); release = null; }
      busy = false;
      next();
    }, 420);
  }
  function burst() {
    var host = el("rw-burst"), colours = ["#bf94ff", "#ffd166", "#7bdff2", "#f7a1c4", "#a8e6a3"];
    for (var i = 0; i < 70; i++) {
      var bit = document.createElement("i"), angle = Math.random() * Math.PI * 2, far = 25 + Math.random() * 45;
      bit.style.background = colours[i % colours.length];
      host.appendChild(bit);
      if (bit.animate) bit.animate([{ transform: "translate(0,0) rotate(0deg)", opacity: 1 }, { transform: "translate(" + Math.cos(angle) * far + "vw," + (Math.sin(angle) * far + 20) + "vh) rotate(" + (Math.random() * 720 - 360) + "deg)", opacity: 0 }],
        { duration: 1600 + Math.random() * 1400, easing: "cubic-bezier(.15,.6,.45,1)", fill: "forwards" });
    }
  }
  function extra(raid) {
    var found = extras[raid.name.toLowerCase()] || {}, face = el("rw-face");
    if (cfg.face && /^https:\/\/static-cdn\.jtvnw\.net\//.test(found.avatar || "")) { face.src = found.avatar; face.hidden = false; } else face.hidden = true;
    el("rw-game").textContent = cfg.game && found.game ? "They were playing " + found.game : "";
    el("rw-game").hidden = !el("rw-game").textContent;
  }
  function present(raid) {
    var app = el("rw-app");
    el("rw-head").textContent = cfg.head;
    el("rw-name").textContent = raid.name;
    el("rw-line").textContent = (raid.amount > 1 ? cfg.line : cfg.one).replace("{amount}", raid.amount.toLocaleString()).replace("{name}", raid.name);
    extra(raid);
    app.hidden = false;
    if (window.StreamAvoid) window.StreamAvoid.show(el("rw-card"));
    app.classList.remove("in", "out"); void app.offsetWidth; app.classList.add("in");
    busy = raid;
    if (cfg.confetti) burst();
    if (cfg.sound) { audio = new Audio(cfg.sound); audio.volume = Math.max(0, Math.min(1, cfg.volume / 100)); var p = audio.play(); if (p) p.catch(function () {}); }
    timer = window.setTimeout(done, cfg.seconds * 1000);
  }
  function next() {
    if (busy || !waiting.length) return;
    busy = true;
    var raid = waiting.shift(), mine = ++turn;
    if (!window.StreamTurn) return present(raid);
    release = window.StreamTurn("alerts", "raid|" + raid.name + "|" + raid.amount, function () { window.setTimeout(function () { if (turn === mine) present(raid); }, 0); });
  }

  window.addEventListener("onWidgetLoad", function (e) {
    var f = (e.detail || {}).fieldData || {}, app = el("rw-app"), font = String(f.fontFamily || "Baloo 2").replace(/"/g, "");
    var number = function (v, usual) { var n = Number(v); return isFinite(n) ? n : usual; };
    cfg = { head: String(f.headline === undefined ? "RAID!" : f.headline), line: String(f.line === undefined ? cfg.line : f.line), one: String(f.lineAlone === undefined ? "is here" : f.lineAlone),
      seconds: Math.max(3, Math.min(60, number(f.seconds, 12))), least: Math.max(0, number(f.least, 1)), face: f.showFace !== false, game: f.showGame !== false, confetti: f.confetti !== false,
      sound: String(f.sound || ""), volume: number(f.volume, 70) };
    app.style.setProperty("--s", String(number(f.scale, 100) / 100));
    app.style.setProperty("--text", String(f.cText || "#fff"));
    app.style.setProperty("--accent", String(f.cAccent || "#bf94ff"));
    app.style.setProperty("--panel", String(f.colorPanel || "#12101a"));
    app.style.setProperty("--thick", number(f.borderWidth, 6) + "px");
    app.style.setProperty("--round", number(f.radius, 28) + "px");
    app.style.setProperty("--font", '"' + font + '"');
    var link = document.createElement("link");
    link.rel = "stylesheet"; link.href = "https://fonts.googleapis.com/css2?family=" + encodeURIComponent(font) + ":wght@400;800;900&display=swap";
    document.head.appendChild(link);
  });
  window.addEventListener("onEventReceived", function (e) {
    var d = e.detail || {}, ev = d.event || {};
    if (d.listener === "stream-stop") { waiting = []; done(); return; }
    if (d.listener === "raid-extra") {                 // their picture and category, which take a moment to arrive
      extras[String(ev.name || "").toLowerCase()] = ev;
      if (busy && busy.name && busy.name.toLowerCase() === String(ev.name || "").toLowerCase()) extra(busy);
      return;
    }
    if (d.listener !== "raid-latest") return;
    var amount = Math.max(0, Math.floor(Number(ev.amount) || 0));
    if (amount < cfg.least || waiting.length >= 10) return;
    waiting.push({ name: String(ev.name || "A friend"), amount: amount });
    next();
  });
  // Another arrangement of the same thing, chosen under How it's shown.
  window.addEventListener("onWidgetLoad", function (e) {
    var f = (e.detail || {}).fieldData || {};
    ["banner", "shout"].forEach(function (kind) { el("rw-app").classList.toggle("v-" + kind, f.view === kind); });
  });
}());
