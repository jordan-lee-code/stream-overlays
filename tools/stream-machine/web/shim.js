/* Copyright (c) 2026 Jordan Lee (https://ko-fi.com/journeyingjordan). Released under the MIT licence: this notice must be kept in copies and substantial portions of the code. See LICENSE. */
/* Gives an overlay what StreamElements would: SE_API.store, then onWidgetLoad with the settings, then onEventReceived for each
 * thing that happens. The overlay itself is not changed.
 *
 * A page opened as a preview, inside the dashboard, only hears what the dashboard sends it, and keeps what it saves to itself, so
 * trying something out can never add to a real goal or end a real giveaway. */
(function () {
  "use strict";
  var cfg = window.__streamMachine;
  var page = Math.random().toString(36).slice(2, 12);
  var loaded = false;

  function fire(type, detail) { window.dispatchEvent(new CustomEvent(type, { detail: detail })); }
  function copy(v) { return v === undefined || v === null ? null : JSON.parse(JSON.stringify(v)); }

  // ---- what the overlay keeps ----------------------------------------------------------------------------------------
  var memory = {}, queue = {};
  function read(key) {
    return fetch("/api/store/" + encodeURIComponent(key)).then(function (r) { return r.json(); }).then(function (d) { return d.value === undefined ? null : d.value; });
  }
  window.SE_API = {
    store: {
      get: function (key) {
        if (cfg.preview && Object.prototype.hasOwnProperty.call(memory, key)) return Promise.resolve(copy(memory[key]));
        return (queue[key] || Promise.resolve()).then(function () { return read(key); }).catch(function () { return null; });
      },
      set: function (key, value) {
        var kept = copy(value);
        if (cfg.preview) { memory[key] = kept; return Promise.resolve(); }
        var body = JSON.stringify({ value: kept, from: page });
        // One save of a name at a time, so an older value can never land after a newer one.
        queue[key] = (queue[key] || Promise.resolve()).then(function () {
          return fetch("/api/store/" + encodeURIComponent(key), { method: "POST", headers: { "Content-Type": "application/json" }, body: body, keepalive: body.length < 60000 });
        }).catch(function () { /* it carries on unsaved */ });
        return queue[key];
      }
    }
  };

  function load(fieldData) {
    loaded = true;
    fire("onWidgetLoad", { fieldData: fieldData, channel: cfg.channel, session: { data: {} }, overlay: { isEditorMode: false } });
  }

  // ---- the preview ---------------------------------------------------------------------------------------------------
  function preview() {
    window.addEventListener("message", function (e) {
      if (e.origin !== window.location.origin || e.source !== window.parent || !e.data) return;
      if (e.data.t === "load") load(e.data.fieldData);
      else if (e.data.t === "pretend") { if (window.__pretend) window.__pretend(e.data.action); }
      else if (e.data.t === "event") fire("onEventReceived", { listener: e.data.listener, event: e.data.event });
    });
    // Inside the dashboard it waits to be loaded with the settings being edited. Opened by itself, it loads as saved.
    // A canvas's picture of itself has no settings being edited, so it loads as saved too.
    if (window.parent === window || /[?&]own=1/.test(window.location.search)) return load(cfg.fieldData);
    window.parent.postMessage({ t: "preview-ready", id: cfg.id }, window.location.origin);
  }

  // ---- on stream ------------------------------------------------------------------------------------------------------
  var socket = null, wait = 1000, settled = false, waiting = [], busy = false, last = 0;

  function say(message) { if (socket && socket.readyState === 1) socket.send(JSON.stringify(message)); }

  // What was missed while the source was closed arrives all at once, so it is handed over a few at a time, and anything new
  // waits its turn behind it.
  function next() {
    if (busy || !waiting.length) return;
    var m = waiting.shift();
    if (m.seq === undefined || m.seq > last) {
      if (m.seq !== undefined) last = m.seq;
      try { fire("onEventReceived", { listener: m.listener, event: m.event }); } catch (e) { if (window.console) window.console.error(e); }
      // Said a moment later, so the overlay has had time to save what the event changed.
      if (m.seq !== undefined) setTimeout(function () { say({ t: "done", seq: m.seq }); }, 1500);
    }
    if (m.missed) { busy = true; setTimeout(function () { busy = false; next(); }, 150); } else next();
  }

  function connect() {
    socket = new WebSocket((window.location.protocol === "https:" ? "wss://" : "ws://") + window.location.host + "/ws?overlay=" + encodeURIComponent(cfg.id));
    socket.onopen = function () { wait = 1000; if (settled) say({ t: "ready" }); };
    socket.onmessage = function (e) {
      var m = JSON.parse(e.data);
      if (m.t === "hello") { if (m.rev !== cfg.rev) window.location.reload(); }
      else if (m.t === "beat") { if (window.__beat) window.__beat(m); }
      else if (m.t === "event" && !(m.from && m.from === page)) { waiting.push(m); next(); }
    };
    socket.onclose = function () { setTimeout(connect, wait); wait = Math.min(wait * 2, 10000); };
  }

  function live() {
    load(cfg.fieldData);
    connect();
    // An overlay reads back what it kept just after loading. Events wait for that, so they are added to the old count and not lost under it.
    setTimeout(function () { settled = true; say({ t: "ready" }); }, 1500);
  }

  var start = function () { if (!loaded) { if (cfg.preview) preview(); else live(); } };
  if (document.readyState === "complete") setTimeout(start, 0); else window.addEventListener("load", start);
}());
