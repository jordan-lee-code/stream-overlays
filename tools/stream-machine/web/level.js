/* Copyright (c) 2026 Jordan Lee (https://ko-fi.com/journeyingjordan). Released under the MIT licence: this notice must be kept in copies and substantial portions of the code. See LICENSE. */
/* Evens out how loud things play, so that one clip is not a whisper and the next a shout. Each file is listened through once,
 * its loudness worked out, and it is turned up or down to the same level, never so far that its loudest moment would
 * distort. The volume you set for it still applies on top. The file itself is not changed. */
(function () {
  "use strict";

  var TARGET = -18;             // how loud everything is brought to, in decibels below full
  var MOST_UP = 18, MOST_DOWN = -24, PATIENCE = 1500, LARGEST = 220 * 1024 * 1024;
  var context = null, found = {}, wired = typeof WeakMap === "function" ? new WeakMap() : null;

  function audio() {
    var Kind = window.AudioContext || window.webkitAudioContext;
    if (!context && Kind && wired) context = new Kind();
    return context;
  }
  function ours(url) { return typeof url === "string" && url.charAt(0) === "/" && url.charAt(1) !== "/"; }

  // The loudness of the parts that have something in them: silence between words does not make a clip quieter.
  function measure(buffer, from, to) {
    var size = Math.max(1, Math.floor(buffer.sampleRate * 0.4)), blocks = [], peak = 0, c, i;
    var first = Math.max(0, Math.floor((from || 0) * buffer.sampleRate)), last = to ? Math.min(buffer.length, Math.ceil(to * buffer.sampleRate)) : buffer.length;
    var channels = [];
    for (c = 0; c < buffer.numberOfChannels; c++) channels.push(buffer.getChannelData(c));
    for (var start = first; start < last; start += size) {
      var sum = 0, count = 0, end = Math.min(last, start + size);
      for (c = 0; c < channels.length; c++) {
        var data = channels[c];
        for (i = start; i < end; i++) { var v = data[i]; sum += v * v; count++; if (v > peak) peak = v; else if (-v > peak) peak = -v; }
      }
      blocks.push(count ? sum / count : 0);
    }
    function mean(list) { return list.reduce(function (a, b) { return a + b; }, 0) / (list.length || 1); }
    var heard = blocks.filter(function (b) { return b > 1e-5; });                 // above -50 decibels
    if (!heard.length || !peak) return 1;
    var floor = mean(heard) / 10;
    var loudness = 10 * Math.log10(mean(heard.filter(function (b) { return b >= floor; })));
    var change = Math.max(MOST_DOWN, Math.min(MOST_UP, TARGET - loudness, 20 * Math.log10(0.97 / peak)));
    return Math.pow(10, change / 20);
  }

  // How much to turn a file up or down. 1 when it cannot be told, such as a video with no sound.
  function gainFor(url, from, to) {
    var ctx = audio();
    if (!ctx || !ours(url)) return Promise.resolve(1);
    var key = url + "|" + (from || 0) + "|" + (to || 0);          // a trimmed part is as loud as itself, not the whole file
    if (!found[key]) {
      // The address is built again on this page's own origin, so nothing can send the request anywhere else.
      var here = new URL(url, window.location.origin);
      var address = window.location.origin + "/" + here.pathname.replace(/^\/+/, "") + here.search;
      // Working one out means decoding the whole file, which a game can feel. So the answer is remembered between visits,
      // against the file's size: one byte is asked for to learn that, and the file itself only when it is new.
      found[key] = fetch(address, { headers: { Range: "bytes=0-0" } }).then(function (r) {
        var size = Number((r.headers.get("Content-Range") || "").split("/")[1]) || 0, name = "sm-gain:" + key + "|" + size, kept = null;
        try { kept = parseFloat(window.localStorage.getItem(name)); } catch (e) { /* no memory, so it is worked out */ }
        if (size && kept > 0) return kept;
        if (!r.ok || size > LARGEST) throw new Error("not measured");
        return fetch(address).then(function (whole) { return whole.arrayBuffer(); }).then(function (bytes) {
          return new Promise(function (resolve, reject) {
            var also = ctx.decodeAudioData(bytes, resolve, reject);     // newer browsers say so twice, and both are heard
            if (also && also.catch) also.catch(function () {});
          });
        }).then(function (buffer) {
          var gain = measure(buffer, from, to);
          try { if (size) window.localStorage.setItem(name, String(gain)); } catch (e) { /* full, so worked out again */ }
          return gain;
        });
      }).catch(function () { return 1; });
    }
    return found[key];
  }

  function within(promise, ms, otherwise) {
    return new Promise(function (resolve) {
      var done = false;
      function finish(v) { if (!done) { done = true; resolve(v); } }
      window.setTimeout(function () { finish(otherwise); }, ms);
      promise.then(finish, function () { finish(otherwise); });
    });
  }

  // Call before playing an audio or video element. Resolves when its level is set, or soon after if measuring is slow, in
  // which case the level is set as soon as it is known. Never leaves something silent that would otherwise be heard.
  function apply(element, url, from, to) {
    var kept = window.StreamClips && window.StreamClips.of(url);     // a trimmed file is levelled on the part that plays
    if (kept && !from && !to) { from = kept[0]; to = kept[1]; }
    var ctx = audio();
    if (!ctx || !ours(url)) {
      var held = wired && wired.get(element);
      if (held) held.gain.value = 1;
      return Promise.resolve();
    }
    var running = ctx.state === "running" ? Promise.resolve() : ctx.resume();
    return within(running, 300, null).then(function () {
      // A browser that has not been clicked may refuse to run this. Then the element plays by itself, as it is.
      if (ctx.state !== "running") return null;
      var node = wired.get(element);
      if (!node) {
        node = ctx.createGain();
        ctx.createMediaElementSource(element).connect(node);
        node.connect(ctx.destination);
        wired.set(element, node);
      }
      node.gain.value = 1;
      return within(gainFor(url, from, to).then(function (gain) { node.gain.value = gain; }), PATIENCE, null);
    });
  }

  // Measure ahead of time, so that the first play is already even: one after another with a breath between, and not in the
  // first moments, when a source that has just opened has enough to do.
  function ready(urls) {
    function pause(ms) { return new Promise(function (resolve) { window.setTimeout(resolve, ms); }); }
    (urls || []).slice(0, 100).reduce(function (chain, url) { return chain.then(function () { return gainFor(url); }).then(function () { return pause(300); }); }, pause(4000));
  }

  window.StreamLevel = { apply: apply, ready: ready, gainFor: gainFor, measure: measure };
}());
