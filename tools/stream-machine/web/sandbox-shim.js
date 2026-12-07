/* Copyright (c) 2026 Jordan Lee (https://ko-fi.com/journeyingjordan). Released under the MIT licence: this notice must be kept in copies and substantial portions of the code. See LICENSE. */
/* What a custom code overlay is given in place of StreamElements. It runs inside the browser's sandbox, cut off from the
 * app, with one connection of its own for what happens on stream and for what it keeps. */
(function () {
  "use strict";
  var cfg = window.__streamMachine, socket = null, asked = new Map(), number = 0, held = {}, ready = false, wait = 1000, loaded = false;

  function fire(type, detail) { window.dispatchEvent(new CustomEvent(type, { detail: detail })); }
  function copy(v) { return v === undefined || v === null ? null : JSON.parse(JSON.stringify(v)); }
  function send(message) { if (socket && socket.readyState === 1) socket.send(JSON.stringify(message)); }

  // ---- one thing at a time ---------------------------------------------------------------------------------------
  // The app is asked for a turn over this overlay's own connection, and told when it is done with it.
  var turns = new Map(), turnNumber = 0, line = [], current = null;
  function turn(kind, key, begin) {
    if (cfg.preview) { begin(); return function () {}; }
    var id = ++turnNumber, one = { kind: kind, key: String(key), begin: begin, begun: false, timer: 0 };
    function ask() { if (!turns.has(id)) return; send({ t: "turn", id: id, kind: one.kind, key: one.key }); one.timer = window.setTimeout(ask, one.begun ? 4000 : 250); }
    turns.set(id, one);
    ask();
    return function () { if (!turns.delete(id)) return; window.clearTimeout(one.timer); send({ t: "done", id: id }); };
  }
  window.StreamTurn = function (kind, key, begin) { return turn(kind === "silent" ? "silent" : "alerts", key, begin); };

  // Alerts are held here until it is their turn, so a widget that knows nothing of turns still waits for its own.
  var ALERTS = ["follower-latest", "subscriber-latest", "cheer-latest", "tip-latest", "raid-latest", "redemption-latest"];
  function finished() {
    if (!current) return;
    window.clearTimeout(current.timer);
    current.release();
    current = null;
    next();
  }
  function next() {
    if (current || !line.length) return;
    var detail = line.shift(), mine = current = { timer: 0, release: function () {} };
    mine.release = turn(cfg.quietMusic ? "alerts" : "silent", detail.listener + " " + JSON.stringify(detail.event), function () {
      window.setTimeout(function () {
        if (current !== mine) return;
        fire("onEventReceived", detail);
        mine.timer = window.setTimeout(finished, cfg.turnSeconds * 1000);
      }, 0);
    });
  }
  function happened(listener, event) {
    if (listener === "stream-stop") { line = []; finished(); }
    if (cfg.turns && !cfg.preview && ALERTS.indexOf(listener) >= 0) { if (line.length < 30) line.push({ listener: listener, event: event }); next(); return; }
    fire("onEventReceived", { listener: listener, event: event });
  }

  window.SE_API = {
    store: {
      get: function (key) {
        if (cfg.preview) return Promise.resolve(copy(held[key]));
        return new Promise(function (resolve) {
          var n = ++number;
          asked.set(n, resolve);
          var ask = function () { if (!asked.has(n)) return; if (ready) send({ t: "get", n: n, key: String(key) }); else window.setTimeout(ask, 100); };
          ask();
          window.setTimeout(function () { if (asked.delete(n)) resolve(null); }, 4000);
        });
      },
      set: function (key, value) {
        if (cfg.preview) held[key] = copy(value); else send({ t: "set", key: String(key), value: copy(value) });
        return Promise.resolve();
      }
    },
    counters: { get: function () { return Promise.resolve({ value: 0 }); } },
    sanitize: function (data) { return Promise.resolve({ skip: false, result: data }); },
    cheerFilter: function (text) { return Promise.resolve(String(text || "")); },
    getOverlayStatus: function () { return { isEditorMode: false, muted: false }; },
    resumeQueue: function () { finished(); },          // as in StreamElements: done with this alert, the next may come
    setField: function () {}
  };

  function load() {
    if (loaded) return;
    loaded = true;
    fire("onWidgetLoad", { fieldData: copy(cfg.fieldData), channel: cfg.channel, session: { data: cfg.session }, currency: { code: "GBP", symbol: "\u00a3", name: "Pound" }, overlay: { isEditorMode: false } });
    fire("onSessionUpdate", { session: cfg.session });
  }
  function connect() {
    socket = new WebSocket("ws://" + new URL(document.URL).host + "/custom/" + cfg.id + "/ws?t=" + encodeURIComponent(cfg.token));
    socket.onopen = function () { wait = 1000; ready = true; load(); send({ t: "ready" }); };
    socket.onmessage = function (e) {
      var m = JSON.parse(e.data);
      if (m.t === "hello" && m.rev !== cfg.rev) window.location.reload();
      else if (m.t === "event") happened(m.listener, m.event);
      else if (m.t === "go" && turns.has(m.id) && !turns.get(m.id).begun) { var granted = turns.get(m.id); granted.begun = true; granted.begin(); }
      else if (m.t === "got" && asked.has(m.n)) { var answer = asked.get(m.n); asked.delete(m.n); answer(m.value); }
    };
    socket.onclose = function () { ready = false; window.setTimeout(connect, wait); wait = Math.min(wait * 2, 10000); };
  }

  // After the widget's own code has had the chance to listen.
  window.setTimeout(function () {
    if (!cfg.preview) return connect();
    window.addEventListener("message", function (e) {
      if (e.source !== window.parent || !e.data) return;
      if (e.data.t === "event") fire("onEventReceived", { listener: e.data.listener, event: e.data.event });
    });
    load();
    if (window.parent !== window) window.parent.postMessage({ t: "preview-ready", id: cfg.id }, "*");
  }, 0);
}());
