/* Copyright (c) 2026 Jordan Lee (https://ko-fi.com/journeyingjordan). Released under the MIT licence: this notice must be kept in copies and substantial portions of the code. See LICENSE. */
/* Plays only the part of a sound or video that was kept when it was trimmed, whatever is doing the playing. The file is
 * left whole, so this watches every player on the page: it starts at the start, and at the end it stops and says so, the
 * same way a file that has run out does. */
(function () {
  "use strict";
  var trims = {};

  function plain(url) { try { return decodeURIComponent(new URL(url, window.location.href).pathname); } catch (e) { return ""; } }
  function load() {
    fetch("/trims.json").then(function (r) { return r.json(); }).then(function (found) {
      var next = {};
      Object.keys(found).forEach(function (url) { next[plain(url)] = found[url]; });
      trims = next;
    }).catch(function () {});
  }
  function of(url) { return url ? trims[plain(url)] || null : null; }
  function found(media) { return media.untrimmed ? null : of(media.currentSrc || media.src); }

  function begin(media) {
    var t = found(media);
    if (t && media.readyState && (media.currentTime < t[0] - 0.05 || (t[1] && media.currentTime >= t[1] - 0.05))) media.currentTime = t[0];
  }
  function check(media) {
    var t = found(media);
    if (!t || media.paused) return;
    if (t[0] && media.currentTime < t[0] - 0.3) media.currentTime = t[0];
    if (t[1] && media.currentTime >= t[1]) {
      if (media.loop) { media.currentTime = t[0]; return; }
      media.clipEnded = true;
      media.pause();
      media.dispatchEvent(new Event("ended"));
    }
  }
  function guard(media) {
    if (media.guarded) return;
    media.guarded = true;
    var timer = 0;
    media.addEventListener("loadedmetadata", function () { begin(media); });
    media.addEventListener("playing", function () { window.clearInterval(timer); timer = window.setInterval(function () { check(media); }, 40); });
    media.addEventListener("pause", function () { window.clearInterval(timer); });
    media.addEventListener("emptied", function () { window.clearInterval(timer); });
  }

  var play = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function () {
    guard(this);
    this.clipEnded = false;
    begin(this);
    return play.apply(this, arguments);
  };
  // One that starts by itself never calls play.
  document.addEventListener("play", function (e) { if (!e.target.guarded) { guard(e.target); begin(e.target); } }, true);
  window.StreamClips = { of: of, load: load };
  load();
  window.setInterval(load, 3000);
}());
/* One thing at a time. A player asks for its turn before it begins, and gives it up with what it is given back. `key` says
 * what is being shown, so two sources showing the same thing share a turn. `kind` lets the app pause the music for the ones
 * that make a sound. Previews, and a page that cannot reach the app, begin straight away. */
(function () {
  "use strict";
  var going = {};

  function ask(body) {
    return fetch("/api/turn", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), keepalive: true }).then(function (r) { return r.json(); });
  }
  window.StreamTurn = function (kind, key, begin) {
    if (window.__streamMachine && window.__streamMachine.preview) { begin(); return function () {}; }
    var id = Math.random().toString(36).slice(2, 14), begun = false, timer = 0;
    function start() { if (!begun) { begun = true; begin(); } }
    function again(go) {
      if (!going[id]) return;
      if (go) start();
      timer = window.setTimeout(poll, begun ? 4000 : 200);
    }
    function poll() { ask({ id: id, kind: kind, key: kind + " " + key }).then(function (r) { again(r.go !== false); }, function () { again(true); }); }
    function release() {
      if (!going[id]) return;
      delete going[id];
      window.clearTimeout(timer);
      ask({ id: id, done: true }).catch(function () {});
    }
    going[id] = release;
    poll();
    return release;
  };
  window.addEventListener("pagehide", function () { Object.keys(going).forEach(function (id) { going[id](); }); });
}());

/* Tells the app where on screen a card is while it shows, so that the camera can step out of its way. The place is given as
 * shares of the source's own size, so it holds however big that source is in OBS. */
(function () {
  "use strict";
  var last = "", again = null;
  function say(rect, force) {
    var cfg = window.__streamMachine;
    if (!cfg || cfg.preview || !cfg.id) return;
    var text = JSON.stringify(rect);
    if (text === last && !force) return;
    last = text;
    fetch("/api/avoid", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ overlay: cfg.id, rect: rect }), keepalive: true }).catch(function () { /* the app is not there to be told */ });
  }
  // A card is a claim on part of the screen, which lapses unless it is said again now and then, so a card that goes without being taken
  // down, because OBS refreshed its source, cannot keep the camera away.
  window.StreamAvoid = {
    show: function (node) {
      // A moment on, so that a card that grows into place is measured at its size and not at its smallest.
      window.setTimeout(function () {
        var box = node.getBoundingClientRect(), wide = window.innerWidth || 1, high = window.innerHeight || 1;
        if (node.hidden || !box.width) return;
        var rect = [Math.max(0, box.left / wide), Math.max(0, box.top / high), Math.min(1, box.width / wide), Math.min(1, box.height / high)];
        say(rect);
        window.clearInterval(again);
        again = window.setInterval(function () { say(rect, true); }, 5000);
      }, 450);
    },
    hide: function () { window.clearInterval(again); again = null; if (last && last !== "null") say(null); else last = ""; }
  };
}());
