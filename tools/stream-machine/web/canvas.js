/* Copyright (c) 2026 Jordan Lee (https://ko-fi.com/journeyingjordan). Released under the MIT licence: this notice must be kept in copies and substantial portions of the code. See LICENSE. */
/* The browser source for a canvas: each overlay on it in a frame of its own, where it was put. A change of layout moves the
 * frames without loading them again. Frames are layered by number and never reordered in the page, since moving one would
 * restart its overlay. */
(function () {
  "use strict";
  var ident = window.location.pathname.split("/").pop(), preview = /[?&]preview=1/.test(window.location.search);
  var root = document.getElementById("canvas"), frames = {}, layout = null, wait = 1000;

  function fit() {
    if (!layout) return;
    var k = Math.min(window.innerWidth / layout.width, window.innerHeight / layout.height) || 1;
    root.style.transform = "scale(" + k + ")";
  }
  function show(next) {
    layout = next;
    root.style.width = next.width + "px"; root.style.height = next.height + "px";
    var wanted = {};
    next.items.forEach(function (item, depth) {
      wanted[item.overlay] = true;
      var frame = frames[item.overlay];
      if (!frame) {
        frame = frames[item.overlay] = document.createElement("iframe");
        frame.title = item.overlay;
        frame.setAttribute("allow", "autoplay");
        // One made of your own code has its own sealed page.
        var sealed = item.overlay.indexOf("code-") === 0;
        frame.src = (sealed ? "/custom/" : "/o/") + encodeURIComponent(item.overlay) + (preview ? "?preview=1&own=1" : "");
        root.appendChild(frame);
      }
      // Stretched as a picture, it is laid out at one size and drawn at another. Neither loads it again.
      frame.style.left = item.x + "px"; frame.style.top = item.y + "px"; frame.style.width = (item.sw || item.w) + "px"; frame.style.height = (item.sh || item.h) + "px";
      frame.style.transform = item.sw ? "scale(" + item.w / item.sw + "," + item.h / item.sh + ")" : "none";
      frame.style.zIndex = String(depth + 1);
    });
    Object.keys(frames).forEach(function (k) { if (!wanted[k]) { frames[k].remove(); delete frames[k]; } });
    fit();
  }
  function connect() {
    var socket = new WebSocket("ws://" + window.location.host + "/ws?overlay=" + encodeURIComponent(ident));
    socket.onopen = function () { wait = 1000; };
    socket.onmessage = function (e) { var m = JSON.parse(e.data); if (m.t === "layout") show(m.canvas); };
    socket.onclose = function () { setTimeout(connect, wait); wait = Math.min(wait * 2, 10000); };
  }
  window.addEventListener("resize", fit);
  if (preview) fetch("/api/canvases/" + encodeURIComponent(ident)).then(function (r) { return r.json(); }).then(function (d) { show(d.canvas); });
  else connect();
}());
