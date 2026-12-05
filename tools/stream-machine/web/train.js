/* Copyright (c) 2026 Jordan Lee (https://ko-fi.com/journeyingjordan). Released under the MIT licence: this notice must be kept in copies and substantial portions of the code. See LICENSE. */
/* The Hype Train browser source: a running train's level and progress, how close chat is to starting one, and, unless the
 * address says otherwise, the wait until one can start. Add ?show=trains to show it only while building or running, and
 * ?demo=1 to see it with a made up train. */
(function () {
  "use strict";
  var asked = new URLSearchParams(window.location.search), only = asked.get("show") === "trains";
  var found = null, offset = 0;
  function el(id) { return document.getElementById(id); }
  function clock(seconds) { seconds = Math.max(0, Math.floor(seconds)); var h = Math.floor(seconds / 3600), m = Math.floor(seconds % 3600 / 60); return (h ? h + ":" + (m < 10 ? "0" : "") : "") + m + ":" + (seconds % 60 < 10 ? "0" : "") + seconds % 60; }
  var KINDS = { golden_kappa: "Golden Kappa ", treasure: "Treasure ", mythic: "Mythic " };
  function draw() {
    if (!found) return;
    var now = Date.now() / 1000 + offset, f = found, title = "", time = "", fill = 0, line = "", show = true;
    if (f.phase === "running") {
      var t = f.train;
      title = (KINDS[t.type] || "") + "Hype Train level " + t.level; time = t.expires ? clock(t.expires - now) : "";
      fill = t.goal ? t.progress / t.goal : 0;
      line = Math.round(fill * 100) + "% to the next level" + (f.best ? "  ·  best: level " + f.best.level : "") + (t.shared ? "  ·  shared" : "");
    } else if (f.phase === "building") {
      var k = f.kickoff;
      title = "Hype Train " + Math.min(k.count, k.needed) + " of " + k.needed; time = k.drops ? clock(k.drops - now) : ""; fill = k.count / k.needed;
      line = k.count >= k.needed ? "Waiting for Twitch to start it" : (k.needed - k.count) + " more to start it: " + k.who.map(function (p) { return p.name; }).join(", ");
    } else if (f.phase === "cooldown") {
      show = !only; title = "Next Hype Train"; time = (f.estimated ? "~" : "") + clock(f.until - now);
      fill = 1 - Math.min(1, Math.max(0, (f.until - now) / (f.settings.cooldown * 60))); line = f.best ? "Best so far: level " + f.best.level : "Cooling down";
    } else {
      show = !only; title = "Hype Train ready"; fill = 0;
      line = f.kickoff.needed + " people within " + f.kickoff.window + " minutes will start one" + (f.best ? "  ·  best: level " + f.best.level : "");
    }
    el("card").hidden = !show; el("title").textContent = title; el("time").textContent = time; el("line").textContent = line;
    el("fill").style.width = Math.min(100, fill * 100) + "%";
  }
  function take(f) { found = f; offset = f.now - Date.now() / 1000; draw(); }
  if (asked.get("demo")) {
    var n = Date.now() / 1000;
    take({ phase: "running", now: n, train: { level: 3, progress: 1400, goal: 2300, expires: n + 200, type: "regular", shared: false }, best: { level: 7 } });
  } else {
    (function poll() {
      fetch("/hypetrain/state", { cache: "no-store" }).then(function (r) { return r.json(); }).then(take, function () {}).then(function () { window.setTimeout(poll, 2000); });
    }());
  }
  window.setInterval(draw, 500);
}());
