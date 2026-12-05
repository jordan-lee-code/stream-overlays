/* Copyright (c) 2026 Jordan Lee (https://ko-fi.com/journeyingjordan). Released under the MIT licence: this notice must be kept in copies and substantial portions of the code. See LICENSE. */
/* What a live overlay is built on: its settings, and the app's one dataset, as it stands. On stream the app sends the whole
 * picture whenever it changes. In a preview the pretend buttons' events are handed to the app to add up apart from the real
 * numbers, so nothing tried there can be counted. */
(function () {
  "use strict";
  var cfg = window.__streamMachine;

  function preview(on) {
    var events = [], asked = 0, shown = 0, timer;
    function ask() {
      var mine = ++asked;
      fetch("/api/totals/preview", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ events: events }) })
        .then(function (r) { return r.json(); })
        .then(function (d) { if (mine > shown && d.data) { shown = mine; on.data(d.data, {}); } })
        .catch(function () { /* the preview keeps what it has */ });
    }
    window.addEventListener("message", function (e) {
      if (e.origin !== window.location.origin || e.source !== window.parent || !e.data) return;
      if (e.data.t === "load") on.load(e.data.fieldData);
      else if (e.data.t === "event" && e.data.listener !== "message") { events.push([e.data.listener, e.data.event]); clearTimeout(timer); timer = setTimeout(ask, 60); }
    });
    ask();
    if (window.parent === window || /[?&]own=1/.test(window.location.search)) return on.load(cfg.fieldData);
    window.parent.postMessage({ t: "preview-ready", id: cfg.id }, window.location.origin);
  }

  function live(on) {
    var wait = 1000;
    on.load(cfg.fieldData);
    (function connect() {
      var socket = new WebSocket((window.location.protocol === "https:" ? "wss://" : "ws://") + window.location.host + "/ws?overlay=" + encodeURIComponent(cfg.id));
      socket.onopen = function () { wait = 1000; socket.send(JSON.stringify({ t: "ready" })); };
      socket.onmessage = function (e) {
        var m = JSON.parse(e.data);
        if (m.t === "hello") { if (m.rev !== cfg.rev) window.location.reload(); }
        else if (m.t === "data") on.data(m.data, m.bar);
        else if (m.t === "do") on.does(m);
        else if (m.t === "beat" && window.__beat) window.__beat(m);
      };
      socket.onclose = function () { setTimeout(connect, wait); wait = Math.min(wait * 2, 10000); };
    }());
  }

  window.StreamData = { start: function (on) { if (cfg.preview) preview(on); else live(on); } };
}());
