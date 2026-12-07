/* Copyright (c) 2026 Jordan Lee (https://ko-fi.com/journeyingjordan). Released under the MIT licence: this notice must be kept in copies and substantial portions of the code. See LICENSE. */
/* Emote Wall: shows the emotes people use in chat. Each one is moved by the browser itself, so a busy chat costs a game
 * very little, and there is a limit to how many are on screen at once. */
(function () {
  "use strict";
  var cfg = {}, on = 0, recent = [];

  function el() { return document.getElementById("ew-app"); }
  function rand(a, b) { return a + Math.random() * (b - a); }
  function picture(emote) {
    var urls = emote.urls || {}, found = urls["4"] || urls["2"] || urls["1"] || "";
    return /^https:\/\//.test(found) ? found : "";
  }
  function show(url) {
    if (on >= cfg.most || !url) return;
    var host = el(), wide = window.innerWidth, high = window.innerHeight, size = cfg.size * rand(0.8, 1.2), img = document.createElement("img");
    img.src = url; img.alt = ""; img.style.width = size + "px"; img.style.height = size + "px"; img.style.objectFit = "contain";
    var x = rand(0, Math.max(1, wide - size)), ms = cfg.seconds * 1000 * rand(0.85, 1.15), frames, easing = "linear";
    function at(px, py, scale, turn) { return "translate(" + px + "px," + py + "px) scale(" + (scale || 1) + ") rotate(" + (turn || 0) + "deg)"; }
    if (cfg.style === "rain") frames = [{ transform: at(x, -size) }, { transform: at(x + rand(-60, 60), high, 1, rand(-90, 90)) }];
    else if (cfg.style === "bounce") {
      var floor = high - size;
      frames = [{ transform: at(x, -size), offset: 0 }, { transform: at(x + 20, floor), offset: 0.35 }, { transform: at(x + 40, floor - high * 0.3), offset: 0.55 },
        { transform: at(x + 60, floor), offset: 0.72 }, { transform: at(x + 72, floor - high * 0.1), offset: 0.85 }, { transform: at(x + 84, floor), opacity: 0, offset: 1 }];
      easing = "ease-in";
    } else if (cfg.style === "pop") {
      var y = rand(0, Math.max(1, high - size));
      frames = [{ transform: at(x, y, 0.1), opacity: 0 }, { transform: at(x, y, 1.25), opacity: 1, offset: 0.2 }, { transform: at(x, y, 1), opacity: 1, offset: 0.75 }, { transform: at(x, y, 0.6), opacity: 0 }];
    } else if (cfg.style === "fountain") {
      var from = wide / 2 - size / 2, reach = rand(-wide * 0.45, wide * 0.45), peak = high - size - rand(high * 0.45, high * 0.85);
      frames = [{ transform: at(from, high), offset: 0 }, { transform: at(from + reach * 0.5, peak, 1, reach / 4), offset: 0.45 }, { transform: at(from + reach, high, 1, reach / 2), offset: 1 }];
      easing = "cubic-bezier(.25,.6,.75,.4)";
    } else if (cfg.style === "across") {
      var lane = rand(0, Math.max(1, high - size));
      frames = [{ transform: at(-size, lane) }, { transform: at(wide * 0.5, lane + rand(-50, 50), 1, 12) }, { transform: at(wide, lane, 1, -12) }];
    } else frames = [{ transform: at(x, high), opacity: 1 }, { transform: at(x + rand(-40, 40), high * 0.55), opacity: 1 }, { transform: at(x + rand(-90, 90), -size), opacity: 0 }];
    host.appendChild(img);
    on += 1;
    var gone = function () { if (!img.parentNode) return; img.remove(); on -= 1; };
    img.onerror = gone;                                  // one that has been taken down is not shown as a broken square
    var move = img.animate(frames, { duration: ms, easing: easing, fill: "forwards" });
    move.onfinish = gone;
    window.setTimeout(gone, ms + 1000);
  }
  // A shower for something to celebrate, made of what chat has been using.
  function burst(count) {
    if (!recent.length) return;
    for (var i = 0; i < count; i++) window.setTimeout(function () { show(recent[Math.floor(Math.random() * recent.length)]); }, i * 60);
  }

  window.addEventListener("onWidgetLoad", function (e) {
    var f = (e.detail || {}).fieldData || {};
    cfg = { style: f.style || "float", size: Math.max(16, Math.min(300, Number(f.size) || 72)), seconds: Math.max(1, Math.min(20, Number(f.seconds) || 5)),
      most: Math.max(1, Math.min(200, Number(f.most) || 60)), each: Math.max(1, Math.min(20, Number(f.perMessage) || 5)),
      onRaid: f.onRaid !== false, onSub: f.onSub !== false, onCheer: f.onCheer !== false, shower: Math.max(1, Math.min(100, Number(f.shower) || 30)) };
  });
  window.addEventListener("onEventReceived", function (e) {
    var d = e.detail || {}, ev = d.event || {};
    if (d.listener === "stream-stop") { el().textContent = ""; on = 0; return; }
    if (d.listener === "message") {
      var emotes = (ev.data || {}).emotes || [];
      emotes.slice(0, cfg.each).forEach(function (emote) {
        var url = picture(emote);
        if (!url) return;
        recent.push(url); if (recent.length > 40) recent.shift();
        show(url);
      });
    } else if ((d.listener === "raid-latest" && cfg.onRaid) || (d.listener === "subscriber-latest" && cfg.onSub && !ev.isCommunityGift) || (d.listener === "cheer-latest" && cfg.onCheer)) burst(cfg.shower);
  });
}());
