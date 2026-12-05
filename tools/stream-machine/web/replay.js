/* Copyright (c) 2026 Jordan Lee (https://ko-fi.com/journeyingjordan). Released under the MIT licence: this notice must be kept in copies and substantial portions of the code. See LICENSE. */
/* What a live version of an overlay runs on. It keeps nothing. When it loads, the app plays it everything its count covers out
 * of the central record, on a clock that runs through that time again, with the sound off, and it arrives where it would be had
 * it been open all along. After that it hears each thing as it happens.
 *
 * The overlay's own script is run unchanged, so this stands where the clock, the timers and the chance it uses come from, and
 * is loaded before it. */
(function () {
  "use strict";
  var cfg = window.__streamMachine;
  var real = { now: Date.now.bind(Date), set: window.setTimeout.bind(window), clear: window.clearTimeout.bind(window),
    every: window.setInterval.bind(window), stop: window.clearInterval.bind(window), random: Math.random,
    frame: window.requestAnimationFrame && window.requestAnimationFrame.bind(window),
    unframe: window.cancelAnimationFrame && window.cancelAnimationFrame.bind(window),
    perf: window.performance && window.performance.now.bind(window.performance),
    play: window.HTMLMediaElement && window.HTMLMediaElement.prototype.play };
  var virtual = null;              // the moment being played again, or null when the clock is the real one
  var waiting = [], made = 0, repeating = [], perfBase = 0;
  var MOST_TIMERS = 200000;        // a stop for anything that would keep setting itself for ever

  Date.now = function () { return virtual === null ? real.now() : virtual; };
  if (real.perf) window.performance.now = function () { return virtual === null ? real.perf() : perfBase + virtual; };

  function later(fn, ms, args) {
    var timer = { id: "v" + (++made), at: virtual + Math.max(0, Number(ms) || 0), fn: fn, args: args, real: null };
    waiting.push(timer);
    return timer.id;
  }
  window.setTimeout = function (fn, ms) {
    var args = Array.prototype.slice.call(arguments, 2);
    if (virtual === null || typeof fn !== "function") return real.set.apply(null, [fn, ms].concat(args));
    return later(fn, ms, args);
  };
  window.clearTimeout = function (id) {
    if (typeof id !== "string") return real.clear(id);
    waiting = waiting.filter(function (t) { if (t.id !== id) return true; if (t.real !== null) real.clear(t.real); return false; });
  };
  if (real.frame) {
    window.requestAnimationFrame = function (fn) {
      if (virtual === null) return real.frame(fn);
      return later(function () { fn(window.performance.now()); }, 100, []);
    };
    window.cancelAnimationFrame = function (id) { if (typeof id === "string") window.clearTimeout(id); else real.unframe(id); };
  }
  window.setInterval = function (fn, ms) {
    var id = real.every.apply(null, arguments);
    if (typeof fn === "function") repeating.push({ id: id, fn: fn, ms: Math.max(50, Number(ms) || 0), next: 0 });
    return id;
  };
  window.clearInterval = function (id) { repeating = repeating.filter(function (r) { return r.id !== id; }); real.stop(id); };
  if (real.play) window.HTMLMediaElement.prototype.play = function () { return virtual === null ? real.play.apply(this, arguments) : Promise.resolve(); };

  // The same thing is given the same luck each time it is played, so a draw comes out as it did.
  function seeded(n) {
    var s = (n * 2654435761) >>> 0;
    return function () { s = (s + 0x6D2B79F5) >>> 0; var t = Math.imul(s ^ (s >>> 15), 1 | s); t ^= t + Math.imul(t ^ (t >>> 7), 61 | t); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  function safely(fn, args) { try { fn.apply(window, args || []); } catch (e) { if (window.console) window.console.error(e); } }

  // Runs what was due up to a moment, in order, and gives each repeating timer one turn.
  function advance(to) {
    var count = 0;
    while (count++ < MOST_TIMERS) {
      var first = null;
      waiting.forEach(function (t) { if (t.at <= to && (!first || t.at < first.at)) first = t; });
      if (!first) break;
      waiting.splice(waiting.indexOf(first), 1);
      virtual = Math.max(virtual, first.at);
      safely(first.fn, first.args);
    }
    virtual = Math.max(virtual, to);
    repeating.slice().forEach(function (r) { if (virtual >= r.next) { r.next = virtual + r.ms; safely(r.fn); } });
  }

  function fire(type, detail) { window.dispatchEvent(new CustomEvent(type, { detail: detail })); }
  function hear(m) {
    if (m.n !== undefined) Math.random = seeded(m.n);
    safely(function () { fire("onEventReceived", { listener: m.listener, event: m.event }); });
    Math.random = real.random;
  }

  function replay(facts) {
    if (!facts.length) return;
    virtual = facts[0].at * 1000;
    repeating.forEach(function (r) { r.next = virtual; });
    facts.forEach(function (f) { advance(f.at * 1000); hear(f); });
    advance(real.now());
    virtual = null;
    // What is still to come is set on the real clock, for the time it has left.
    waiting.forEach(function (t) {
      t.real = real.set(function () { waiting.splice(waiting.indexOf(t), 1); safely(t.fn, t.args); }, Math.max(0, t.at - real.now()));
    });
  }

  // ---- what the overlay is given in place of StreamElements -----------------------------------------------------------
  var memory = {};
  function copy(v) { return v === undefined || v === null ? null : JSON.parse(JSON.stringify(v)); }
  window.SE_API = { store: {
    get: function (key) { return Promise.resolve(copy(memory[key])); },
    set: function (key, value) { memory[key] = copy(value); return Promise.resolve(); } } };

  var wait = 1000, played = false;
  function connect() {
    var socket = new WebSocket((window.location.protocol === "https:" ? "wss://" : "ws://") + window.location.host + "/ws?overlay=" + encodeURIComponent(cfg.id));
    socket.onopen = function () { wait = 1000; socket.send(JSON.stringify({ t: "ready" })); };
    socket.onmessage = function (e) {
      var m = JSON.parse(e.data);
      if (m.t === "hello") { if (m.rev !== cfg.rev) window.location.reload(); }
      else if (m.t === "ledger") { if (played) return; played = true; replay(m.facts); }
      else if (m.t === "event") hear(m);
      else if (m.t === "beat" && window.__beat) window.__beat(m);
    };
    // A line that dropped may have missed something, so the page starts over and is played the record again.
    socket.onclose = function () { if (played) real.set(function () { window.location.reload(); }, 2000); else { real.set(connect, wait); wait = Math.min(wait * 2, 10000); } };
  }
  function start() {
    fire("onWidgetLoad", { fieldData: cfg.fieldData, channel: cfg.channel, session: { data: {} }, overlay: { isEditorMode: false } });
    real.set(connect, 60);          // a moment for the overlay to finish loading
  }
  if (document.readyState === "complete") real.set(start, 0); else window.addEventListener("load", function () { real.set(start, 0); });
}());
