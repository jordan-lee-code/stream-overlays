/* Copyright (c) 2026 Jordan Lee (https://ko-fi.com/journeyingjordan). Released under the MIT licence: this notice must be kept in copies and substantial portions of the code. See LICENSE. */
/* The browser source that plays what a channel point reward or a walk-on sets off: one at a time, each for as long as it was
 * given. A walk-on can also start partway into a track and fade, put its video where chosen, show a layer and add an effect. */
(function () {
  "use strict";
  var waiting = [], busy = false, wait = 1000, seen = "";    // the code this page was loaded with
  var picture = document.getElementById("picture"), words = document.getElementById("words"), video = document.getElementById("video");
  var layer = document.getElementById("layer"), effects = document.getElementById("effects");
  var FADE = 0.8;

  function moving(url) { return /\.(mp4|webm)(\?|#|$)/i.test(url || ""); }
  function loud(one) { return Math.max(0, Math.min(1, one.volume / 100)); }
  // Everything is brought to the same loudness before it starts, and then plays at the volume set for it.
  function level(element, url) { return window.StreamLevel ? window.StreamLevel.apply(element, url) : Promise.resolve(); }

  // A snippet of a track: from where it was asked to start, eased in and out so it never begins or ends with a click.
  function track(one) {
    var audio = new Audio(), timers = [];
    audio.preload = "auto";
    if (one.start) audio.addEventListener("loadedmetadata", function () { try { audio.currentTime = one.start; } catch (e) { /* too short a track plays from the top */ } }, { once: true });
    var stopped = false;
    audio.src = one.sound;
    audio.volume = one.fade ? 0 : loud(one);
    level(audio, one.sound).then(function () {
      if (stopped) return;
      var playing = audio.play();
      if (playing) playing.catch(function () {});
      if (one.fade) ramp(0, loud(one), 0.25);
    });
    function ramp(from, to, seconds) {
      var began = Date.now(), step = window.setInterval(function () {
        var part = Math.min(1, (Date.now() - began) / (seconds * 1000));
        audio.volume = Math.max(0, Math.min(1, from + (to - from) * part));
        if (part >= 1) window.clearInterval(step);
      }, 40);
      timers.push(step);
    }
    if (one.fade) {
      timers.push(window.setTimeout(function () { ramp(audio.volume, 0, FADE); }, Math.max(0, (one.seconds - FADE) * 1000)));
    }
    return { done: function () { return stopped || audio.ended || !!audio.clipEnded || !!audio.error; },
      stop: function () { stopped = true; timers.forEach(function (t) { window.clearInterval(t); window.clearTimeout(t); }); audio.pause(); audio.removeAttribute("src"); } };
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

  var hushed = 0;                                            // counts the times everything was stopped
  function next() {
    if (busy || !waiting.length) return;
    busy = true;
    var one = waiting.shift(), before = hushed;
    if (!spoken(one.sound)) return present(one);
    whenSpoken(one.sound, function (arrived) {
      if (hushed !== before) { busy = false; next(); return; }
      if (!arrived) one.sound = "";
      present(one);
    });
  }

  function present(one) {
    var sound = null, extra = null, clip = moving(one.picture);
    var said = (one.sound || clip) && window.StreamPlaying ? window.StreamPlaying(one.walk ? "walkons" : "redeems") : null;
    // A reward's picture sits in the middle as it always has. A walk-on's goes where it was put, at the size asked.
    document.body.setAttribute("data-place", one.walk ? one.place : "reward");
    document.body.style.setProperty("--size", one.walk ? String(one.size) : "");
    picture.hidden = !one.picture || clip; if (one.picture && !clip) picture.src = one.picture;
    video.hidden = !clip;
    if (clip) {
      video.muted = !!(one.walk && one.sound);                       // a walk-on with a track of its own plays that, not the clip's sound
      video.loop = !!one.walk;
      video.src = one.picture; video.volume = loud(one);
      var showing = one.picture;
      level(video, one.picture).then(function () {
        if (video.getAttribute("src") !== showing) return;
        var v = video.play(); if (v) v.catch(function () {});
      });
    }
    if (one.layer) { layer.src = (one.layer.indexOf("canvas-") === 0 ? "/c/" : "/o/") + encodeURIComponent(one.layer) + "?preview=1&own=1"; layer.hidden = false; }
    words.hidden = !one.words; words.textContent = one.words || "";
    if (one.sound) { try { sound = track(one); current = sound; } catch (e) { /* a sound that will not play stops nothing */ } }
    if (one.effect && one.effect !== "none") extra = effect(one.effect, one.seconds || 8);
    function finish() {
      if (said) said();
      if (sound) sound.stop();
      if (extra) extra.stop();
      picture.hidden = true; picture.removeAttribute("src"); words.hidden = true;
      video.pause(); video.hidden = true; video.removeAttribute("src");
      layer.hidden = true; layer.removeAttribute("src");
      window.setTimeout(function () { busy = false; next(); }, 300);
    }
    // A message being read is never cut off part way: it stays until the voice is done, for half a minute more at most.
    window.setTimeout(function () {
      if (!sound || !spoken(one.sound) || sound.done()) return finish();
      var waited = 0, check = window.setInterval(function () {
        waited += 200;
        if (sound.done() || waited >= 30000) { window.clearInterval(check); finish(); }
      }, 200);
    }, Math.max(1, one.seconds || 8) * 1000);
  }
  // A command's sound, or a button's: played at once, over whatever else is going on, so it never waits its turn behind a
  // picture. The same one is not stacked on itself, and only a few can sound together.
  var playing = {};
  function hush(url) { var one = playing[url]; if (!one) return; if (one.said) one.said(); window.clearTimeout(one.timer); one.audio.pause(); one.audio.removeAttribute("src"); delete playing[url]; }
  function ping(one) {
    if (!one.sound || playing[one.sound] || Object.keys(playing).length >= 4) return;
    try {
      var audio = new Audio(one.sound), url = one.sound;
      audio.volume = loud(one);
      playing[url] = { audio: audio, said: window.StreamPlaying ? window.StreamPlaying("commands") : null, timer: window.setTimeout(function () { hush(url); }, Math.max(1, one.max || 30) * 1000) };
      audio.addEventListener("ended", function () { hush(url); });
      audio.addEventListener("error", function () { hush(url); });
      level(audio, url).then(function () {
        if (!playing[url] || playing[url].audio !== audio) return;
        var started = audio.play(); if (started) started.catch(function () { hush(url); });
      });
    } catch (e) { /* a sound that will not play stops nothing */ }
  }
  var current = null;
  function quiet() { hushed += 1; Object.keys(playing).forEach(hush); waiting.length = 0; if (current) current.stop(); }

  function connect() {
    var socket = new WebSocket("ws://" + window.location.host + "/ws?overlay=stage");
    socket.onopen = function () { wait = 1000; socket.send(JSON.stringify({ t: "ready" })); };
    socket.onmessage = function (e) { var m = JSON.parse(e.data); if (m.t === "hello") { if (seen && m.rev !== seen) window.location.reload(); seen = m.rev; } else if (m.t === "play" && waiting.length < 20) { waiting.push(m); next(); } else if (m.t === "sound") ping(m); else if (m.t === "quiet") quiet(); };
    socket.onclose = function () { window.setTimeout(connect, wait); wait = Math.min(wait * 2, 10000); };
  }
  connect();
}());
