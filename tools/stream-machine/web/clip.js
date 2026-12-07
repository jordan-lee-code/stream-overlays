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
/* Says when something with a sound of its own is playing, so the app can pause the music for it. A player calls this as it
 * starts and calls what it is given back when it stops. Previews say nothing. */
(function () {
  "use strict";
  var going = {};

  function tell(id, kind, on) {
    var body = JSON.stringify({ id: id, kind: kind, on: on });
    fetch("/api/playing", { method: "POST", headers: { "Content-Type": "application/json" }, body: body, keepalive: true }).catch(function () {});
  }
  window.StreamPlaying = function (kind) {
    if (window.__streamMachine && window.__streamMachine.preview) return function () {};
    var id = kind + "-" + Math.random().toString(36).slice(2, 12);
    going[id] = window.setInterval(function () { tell(id, kind, true); }, 4000);
    tell(id, kind, true);
    return function () {
      if (!going[id]) return;
      window.clearInterval(going[id]);
      delete going[id];
      tell(id, kind, false);
    };
  };
  window.addEventListener("pagehide", function () { Object.keys(going).forEach(function (id) { tell(id, "", false); }); });
}());
