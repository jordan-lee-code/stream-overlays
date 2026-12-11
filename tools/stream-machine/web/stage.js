/* Copyright (c) 2026 Jordan Lee (https://ko-fi.com/journeyingjordan). Released under the MIT licence: this notice must be kept in copies and substantial portions of the code. See LICENSE. */
/* The browser source that plays what a channel point reward, a walk-on or a sound command sets off, one at a time and each in
 * its turn with the rest of the stream, for as long as its sound or video lasts. A walk-on can also fade, put its video where
 * chosen, show a layer and add an effect. */
(function () {
  "use strict";
  var waiting = [], busy = false, wait = 1000, seen = "";    // the code this page was loaded with
  var picture = document.getElementById("picture"), words = document.getElementById("words"), video = document.getElementById("video");
  var layer = document.getElementById("layer"), effects = document.getElementById("effects");
  var FADE = 0.8;

  // Only the app's own files and voices are ever played. The address is built again from its parts, never used as it came.
  function local(url) {
    var found = /^\/(assets|speech)\/([^?#\\]+)$/.exec(typeof url === "string" ? url : "");
    if (!found) return "";
    try {
      var rest = found[2].split("/").map(function (part) { return encodeURIComponent(decodeURIComponent(part)); }).join("/");
      return (found[1] === "assets" ? "/assets/" : "/speech/") + rest;
    } catch (e) { return ""; }
  }
  function moving(url) { return /\.(mp4|webm)(\?|#|$)/i.test(url || ""); }
  function loud(one) { return Math.max(0, Math.min(1, one.volume / 100)); }
  // Everything is brought to the same loudness before it starts, and then plays at the volume set for it.
  function level(element, url) { return window.StreamLevel ? window.StreamLevel.apply(element, url) : Promise.resolve(); }

  // A track, brought up and down gently at the two ends of the part that plays so it never begins or ends with a click.
  function track(one) {
    var audio = new Audio(), timers = [], stopped = false, easing = false;
    audio.preload = "auto";
    audio.src = one.sound;
    audio.volume = one.fade ? 0 : loud(one);
    function ramp(from, to, seconds) {
      var began = Date.now(), step = window.setInterval(function () {
        var part = Math.min(1, (Date.now() - began) / (seconds * 1000));
        audio.volume = Math.max(0, Math.min(1, from + (to - from) * part));
        if (part >= 1) window.clearInterval(step);
      }, 40);
      timers.push(step);
    }
    if (one.fade) audio.addEventListener("timeupdate", function () {
      var kept = window.StreamClips && window.StreamClips.of(one.sound), end = (kept && kept[1]) || audio.duration;
      if (!easing && end && end - audio.currentTime <= FADE) { easing = true; ramp(audio.volume, 0, FADE); }
    });
    level(audio, one.sound).then(function () {
      if (stopped) return;
      var playing = audio.play();
      if (playing) playing.catch(function () { audio.dispatchEvent(new Event("error")); });
      if (one.fade) ramp(0, loud(one), 0.25);
    });
    return { element: audio, stop: function () { stopped = true; timers.forEach(function (t) { window.clearInterval(t); }); audio.pause(); audio.removeAttribute("src"); } };
  }

  function speck(style, frames, ms, text) {
    var node = document.createElement("i");
    node.style.cssText = "position:absolute;display:block;font-style:normal;pointer-events:none;" + style;
    if (text) node.textContent = text;
    effects.appendChild(node);
    if (!node.animate) { node.remove(); return; }
    node.animate(frames, { duration: ms, easing: "cubic-bezier(0.2,0.6,0.4,1)", fill: "forwards" }).onfinish = function () { node.remove(); };
  }
  function effect(kind, seconds) {
    var end = Date.now() + Math.max(500, seconds * 1000 - 1200), timer = null;
    function colour() { return "hsl(" + Math.floor(Math.random() * 360) + ",90%,62%)"; }
    function shower() {
      for (var i = 0; i < (kind === "confetti" ? 14 : 6) && effects.childElementCount < 220; i++) {
        var x = Math.random() * 100, ms = 1800 + Math.random() * 1600;
        if (kind === "confetti") speck("top:-3%;left:" + x + "%;width:" + (6 + Math.random() * 8) + "px;height:" + (10 + Math.random() * 12) + "px;background:" + colour(),
          [{ transform: "translate(0,0) rotate(0deg)", opacity: 1 }, { transform: "translate(" + (Math.random() * 160 - 80) + "px,108vh) rotate(" + (Math.random() * 900 - 450) + "deg)", opacity: 0.9 }], ms);
        else if (kind === "sparkles") speck("top:" + Math.random() * 100 + "%;left:" + x + "%;font-size:" + (3 + Math.random() * 6) + "vmin;color:#fff;text-shadow:0 0 0.4em " + colour(),
          [{ transform: "scale(0) rotate(0deg)", opacity: 0 }, { transform: "scale(1.2) rotate(90deg)", opacity: 1 }, { transform: "scale(0) rotate(180deg)", opacity: 0 }], ms * 0.6, "✦");
        else speck("top:104%;left:" + x + "%;font-size:" + (4 + Math.random() * 6) + "vmin;color:hsl(" + (330 + Math.random() * 40) + ",90%,65%)",
          [{ transform: "translate(0,0) scale(0.6)", opacity: 1 }, { transform: "translate(" + (Math.random() * 120 - 60) + "px,-112vh) scale(1.1)", opacity: 0.2 }], ms + 800, "♥");
      }
      if (Date.now() < end) timer = window.setTimeout(shower, 230);
    }
    if (kind === "spotlight") speck("inset:0;background:radial-gradient(circle at 50% 55%, transparent 22%, rgba(0,0,0,0.82) 62%)",
      [{ opacity: 0 }, { opacity: 1, offset: 0.12 }, { opacity: 1, offset: 0.88 }, { opacity: 0 }], seconds * 1000);
    else if (kind === "confetti" || kind === "sparkles" || kind === "hearts") shower();
    return { stop: function () { window.clearTimeout(timer); effects.textContent = ""; } };
  }

  function spoken(url) { return String(url || "").indexOf("/speech/") === 0; }
  // A voice takes a few seconds to make, so it is asked for first and nothing is shown until it has arrived. If it never
  // does, the alert goes ahead without it after a minute rather than holding up everything behind it.
  function whenSpoken(url, then) {
    if (typeof fetch !== "function") return then(true);
    var told = false, limit = setTimeout(function () { tell(false); }, 60000);
    function tell(arrived) { if (told) return; told = true; clearTimeout(limit); then(arrived); }
    fetch(url).then(function (answer) { tell(answer.ok); }, function () { tell(false); });     // answered only once it is made
  }

  var hushed = 0, endNow = null, showing = "";              // times everything was stopped, and what is on now
  function next() {
    if (busy || !waiting.length) return;
    busy = true;
    var one = waiting.shift(), before = hushed;
    showing = one.sound || "";
    function stopped() { if (hushed === before) return false; busy = false; showing = ""; next(); return true; }
    function turn() {
      var silent = !one.sound && !moving(one.picture);
      var kind = silent ? "silent" : one.kind ? one.kind : one.ping ? "commands" : one.walk ? "walkons" : "redeems";
      if (!window.StreamTurn) return present(one, function () {});
      var release = window.StreamTurn(kind, [one.sound, one.picture, one.words].join("|"), function () {
        // The turn can come at once, before there is anything to release it with.
        window.setTimeout(function () { if (stopped()) release(); else present(one, release); }, 0);
      });
    }
    if (!spoken(one.sound)) return turn();
    whenSpoken(one.sound, function (arrived) {
      if (stopped()) return;
      if (!arrived) one.sound = "";
      turn();
    });
  }

  function present(one, release) {
    var sound = null, extra = null, clip = moving(one.picture), over = false, timers = [];
    // A reward's picture sits in the middle as it always has. A walk-on's goes where it was put, at the size asked.
    document.body.setAttribute("data-place", one.walk ? one.place : "reward");
    document.body.style.setProperty("--size", one.walk ? String(one.size) : "");
    picture.hidden = !one.picture || clip; if (one.picture && !clip) picture.src = one.picture;
    video.hidden = !clip;
    if (one.layer) { layer.src = (one.layer.indexOf("canvas-") === 0 ? "/c/" : "/o/") + encodeURIComponent(one.layer) + "?preview=1&own=1"; layer.hidden = false; }
    words.hidden = !one.words; words.textContent = one.words || "";
    if (one.effect && one.effect !== "none") extra = effect(one.effect, one.seconds || 8);

    function finish() {
      if (over) return;
      over = true;
      endNow = null;
      timers.forEach(function (t) { window.clearTimeout(t); });
      if (sound) sound.stop();
      if (extra) extra.stop();
      picture.hidden = true; picture.removeAttribute("src"); words.hidden = true;
      video.onended = video.onerror = null;
      video.pause(); video.hidden = true; video.removeAttribute("src");
      layer.hidden = true; layer.removeAttribute("src");
      release();
      timers = [window.setTimeout(function () { busy = false; showing = ""; next(); }, 300)];
    }
    endNow = finish;

    // It lasts as long as what it plays. With nothing to play it stays for the time it was given.
    var left = 0, began = Date.now(), least = (one.picture || one.words) ? 3000 : 0;
    function counted() {
      var done = false;
      left += 1;
      return function () {
        if (done || over) return;
        done = true;
        left -= 1;
        if (!left) timers.push(window.setTimeout(finish, Math.max(0, least - (Date.now() - began))));
      };
    }
    if (one.sound) {
      try {
        sound = track(one);
        var heard = counted();
        sound.element.addEventListener("ended", heard);
        sound.element.addEventListener("error", heard);
      } catch (e) { sound = null; /* a sound that will not play stops nothing */ }
    }
    if (clip) {
      video.muted = !!(one.walk && one.sound);                       // a walk-on with a track of its own plays that, not the clip's sound
      video.loop = !!(one.walk && one.sound);
      if (!video.loop) { var seen = counted(); video.onended = seen; video.onerror = seen; }
      video.src = one.picture; video.volume = loud(one);
      var wanted = one.picture;
      level(video, one.picture).then(function () {
        if (video.getAttribute("src") !== wanted) return;
        var v = video.play(); if (v) v.catch(function () { if (video.onerror) video.onerror(); });
      });
    }
    timers.push(window.setTimeout(finish, left ? (one.max || 120) * 1000 : Math.max(1, one.seconds || 8) * 1000));
  }

  // A command's sound, or a button's. It waits its turn like everything else, and the same one is not stacked up.
  function ping(one) {
    if (!one.sound || showing === one.sound || waiting.some(function (w) { return w.sound === one.sound; })) return;
    if (waiting.filter(function (w) { return w.ping; }).length >= 4) return;
    waiting.push({ ping: true, sound: one.sound, volume: one.volume, max: one.max, picture: "", words: "" });
    next();
  }
  function quiet() { hushed += 1; waiting.length = 0; if (endNow) endNow(); }

  // What is to be played, taken from the message piece by piece, with every address built again.
  function wanted(m) {
    return { sound: local(m.sound), picture: local(m.picture), words: String(m.words || ""), walk: m.walk === true, kind: m.kind === "alerts" ? "alerts" : "",
      volume: Number(m.volume), seconds: Number(m.seconds) || 0, fade: m.fade === true, place: String(m.place || ""), size: Number(m.size) || 0,
      effect: String(m.effect || ""), layer: String(m.layer || "") };
  }

  function connect() {
    var socket = new WebSocket("ws://" + window.location.host + "/ws?overlay=stage");
    socket.onopen = function () { wait = 1000; socket.send(JSON.stringify({ t: "ready" })); };
    socket.onmessage = function (e) { var m = JSON.parse(e.data); if (m.t === "hello") { if (seen && m.rev !== seen) window.location.reload(); seen = m.rev; } else if (m.t === "play" && waiting.length < 20) { waiting.push(wanted(m)); next(); } else if (m.t === "sound") ping({ sound: local(m.sound), volume: Number(m.volume), max: Number(m.max) }); else if (m.t === "quiet") quiet(); };
    socket.onclose = function () { window.setTimeout(connect, wait); wait = Math.min(wait * 2, 10000); };
  }
  connect();
}());
