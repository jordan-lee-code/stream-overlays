/* Copyright (c) 2026 Jordan Lee (https://ko-fi.com/journeyingjordan). Released under the MIT licence: this notice must be kept in copies and substantial portions of the code. See LICENSE. */
/* The browser source that plays what a channel point reward sets off: one at a time, each for as long as it was given. */
(function () {
  "use strict";
  var waiting = [], busy = false, wait = 1000;
  var picture = document.getElementById("picture"), words = document.getElementById("words");

  function next() {
    if (busy || !waiting.length) return;
    busy = true;
    var one = waiting.shift(), audio = null;
    var moving = /\.(mp4|webm)(\?|#|$)/i.test(one.picture || ""), video = document.getElementById("video");
    picture.hidden = !one.picture || moving; if (one.picture && !moving) picture.src = one.picture;
    video.hidden = !moving; if (moving) { video.src = one.picture; video.volume = Math.max(0, Math.min(1, one.volume / 100)); var v = video.play(); if (v) v.catch(function () {}); }
    words.hidden = !one.words; words.textContent = one.words || "";
    if (one.sound) {
      try { audio = new Audio(one.sound); audio.volume = Math.max(0, Math.min(1, one.volume / 100)); var p = audio.play(); if (p) p.catch(function () {}); } catch (e) { /* a sound that will not play stops nothing */ }
    }
    setTimeout(function () {
      if (audio) audio.pause();
      picture.hidden = true; picture.removeAttribute("src"); words.hidden = true;
      var video = document.getElementById("video"); video.pause(); video.hidden = true; video.removeAttribute("src");
      setTimeout(function () { busy = false; next(); }, 300);
    }, Math.max(1, one.seconds || 8) * 1000);
  }
  function connect() {
    var socket = new WebSocket("ws://" + window.location.host + "/ws?overlay=stage");
    socket.onopen = function () { wait = 1000; socket.send(JSON.stringify({ t: "ready" })); };
    socket.onmessage = function (e) { var m = JSON.parse(e.data); if (m.t === "play" && waiting.length < 20) { waiting.push(m); next(); } };
    socket.onclose = function () { setTimeout(connect, wait); wait = Math.min(wait * 2, 10000); };
  }
  connect();
}());
