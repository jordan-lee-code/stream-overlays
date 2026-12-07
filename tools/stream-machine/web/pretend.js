/* Copyright (c) 2026 Jordan Lee (https://ko-fi.com/journeyingjordan). Released under the MIT licence: this notice must be kept in copies and substantial portions of the code. See LICENSE. */
/* Stand-ins for the things some overlays get their content from, loaded only into a preview: a music player for Now Playing, the
 * song bot's queue for Song Queue, and the wheel service for the Giveaway Wheel. A preview never asks the real ones, and the
 * dashboard's pretend buttons change what these answer. The overlays' own dev pages have stand-ins like these. */
(function () {
  "use strict";
  var overlay = window.__streamMachine && window.__streamMachine.overlay;
  if (!window.__streamMachine || !window.__streamMachine.preview) return;
  var realFetch = window.fetch ? window.fetch.bind(window) : null;
  function reply(body, status) { return Promise.resolve(status === 204 ? new Response(null, { status: 204 }) : new Response(JSON.stringify(body), { status: status || 200, headers: { "Content-Type": "application/json" } })); }
  var NAMES = ["Marigold", "Sunny", "Pebble", "Clover", "Hazel", "Cosmo", "Juniper", "Saffron", "Bramble", "Poppy", "Indigo", "Maple", "Wren", "Otter", "Basil", "Coral"];
  var picked = 0;
  function name() { return NAMES[picked % NAMES.length] + (100 + (picked++ * 37) % 900); }

  if (overlay === "now-playing") {
    var tracks = [{ title: "Golden Hour", artist: "Mina and the Lanterns", album: "Soft Light", dur: 214000 }, { title: "Kettle Song", artist: "The Quiet Hours", album: "Rainy Window", dur: 187000 }, { title: "Paper Boats", artist: "June Harbour", album: "Low Tide", dur: 201000 }];
    var long = { title: "The Extraordinarily Long Title Of A Song That Could Never Fit On One Line Of This Card, Even In A Very Wide Box", artist: "The Quiet Hours, Mina and the Lanterns, Someone With A Long Name", album: "A Compilation With A Very Long Name", dur: 240000 };
    var player = { i: 0, special: null, playing: true, stopped: false, offline: false, pos: 45000, at: Date.now() };
    var track = function () { return player.special || tracks[player.i]; };
    var now = function () { var p = Math.min(player.playing ? player.pos + (Date.now() - player.at) : player.pos, track().dur); player.pos = p; player.at = Date.now(); return p; };
    window.__pretend = function (a) {
      now();
      if (a === "next" || a === "prev") { player.special = null; player.i = (player.i + (a === "next" ? 1 : tracks.length - 1)) % tracks.length; player.pos = 0; player.stopped = false; player.playing = true; }
      else if (a === "long") { player.special = long; player.pos = 0; player.stopped = false; player.playing = true; }
      else if (a === "toggle") { player.stopped = false; player.playing = !player.playing; }
      else if (a === "stop") player.stopped = true;
      else if (a === "skip") player.pos = Math.min(player.pos + 30000, track().dur - 1000);
      else if (a === "offline" || a === "online") player.offline = a === "offline";
    };
    window.fetch = function (url, options) {
      url = String(url);
      if (!/^(http:\/\/localhost:(1608|26538)\/|https:\/\/(ws\.audioscrobbler\.com|accounts\.spotify\.com|api\.spotify\.com)\/)/.test(url)) return realFetch(url, options);
      if (player.offline) return Promise.reject(new TypeError("Failed to fetch"));
      var t = track(), p = now(), playing = !player.stopped && player.playing, art = window.location.origin + "/icon.png";
      if (url.indexOf(":1608/") !== -1) return reply({ status: player.stopped ? "stopped" : playing ? "playing" : "paused", title: t.title, artists: t.artist.split(", "), album: t.album, cover_url: art, progress: p, duration: t.dur });
      if (url.indexOf(":26538/") !== -1) return player.stopped ? reply(null, 204) : reply({ title: t.title, artist: t.artist, album: t.album, imageSrc: art, isPaused: !playing, songDuration: Math.round(t.dur / 1000), elapsedSeconds: Math.round(p / 1000), videoId: "demo" + t.title });
      if (url.indexOf("audioscrobbler") !== -1) {
        var last = { name: t.title, artist: { "#text": t.artist }, album: { "#text": t.album }, image: [{ size: "extralarge", "#text": art }] };
        if (playing) last["@attr"] = { nowplaying: "true" };
        return reply({ recenttracks: { track: player.stopped ? [] : [last] } });
      }
      if (url.indexOf("accounts.spotify") !== -1) return reply({ access_token: "demo-token", expires_in: 3600 });
      if (player.stopped) return reply(null, 204);
      return reply({ is_playing: playing, progress_ms: p, currently_playing_type: "track", item: { id: "demo" + t.title, name: t.title, artists: t.artist.split(", ").map(function (n) { return { name: n }; }), album: { name: t.album, images: [{ url: art, width: 300 }] }, duration_ms: t.dur } });
    };
  }

  if (overlay === "song-queue") {
    var songs = [["Golden Hour", "Mina and the Lanterns"], ["Kettle Song", "The Quiet Hours"], ["Paper Boats", "June Harbour"], ["Small Weather", "The Allotments"], ["Night Bus", "Ada Finch"]];
    var bot = { offline: false, next: 3, playing: { title: songs[0][0], artist: songs[0][1], requested_by: "Marigold" }, queue: [{ title: songs[1][0], artist: songs[1][1], requested_by: "Sunny" }, { title: songs[2][0], artist: songs[2][1], requested_by: null }] };
    var add = function (by) { var s = songs[bot.next++ % songs.length]; bot.queue.push({ title: s[0], artist: s[1], requested_by: by }); };
    window.__pretend = function (a) {
      if (a === "add") add(name().replace(/\d+$/, ""));
      else if (a === "own") add(null);
      else if (a === "next") { bot.playing = bot.queue.shift() || null; }
      else if (a === "clear") bot.queue = [];
      else if (a === "offline" || a === "online") bot.offline = a === "offline";
    };
    window.fetch = function (url, options) {
      if (String(url).indexOf("queue.json") === -1) return realFetch(url, options);
      if (bot.offline) return Promise.reject(new TypeError("Failed to fetch"));
      var wait = 120;
      return reply({ ok: true, now: bot.playing && { title: bot.playing.title, artist: bot.playing.artist, requested_by: bot.playing.requested_by, playing: true },
        queue: bot.queue.map(function (s) { var row = { title: s.title, artist: s.artist, requested_by: s.requested_by, wait_seconds: wait }; wait += 200; return row; }) });
    };
  }

  if (overlay === "giveaway-wheel") {
    var service = { now: 0, open: true, locked: false, join: "!enter", checking: 0, entries: [], draw: null, replay: null, notice: null };
    var draws = 0, notices = 0, last = null, down = false;
    var say = function (text) { service.notice = { id: ++notices, text: text, at: Date.now() }; };
    var people = function (n) { for (var i = 0; i < n; i++) { var who = name(); service.entries = service.entries.concat([{ id: who + "-" + picked, name: who, color: "", weight: 1 }]); } };
    var draw = function (count) {
      if (service.locked) return say("The wheel is locked. Type !giveaway unlock first");
      var left = service.entries.slice(), rounds = [];
      if (!left.length) return say("There is nobody on the wheel yet");
      for (var i = 0; i < count && left.length; i++) {
        var winner = left[Math.floor(Math.random() * left.length)];
        rounds.push({ pool: left.slice(), winner: winner.id });
        left.splice(left.indexOf(winner), 1);
      }
      last = rounds[rounds.length - 1];
      service.draw = { id: ++draws, at: Date.now(), rounds: rounds };
      service.entries = left;
    };
    people(6);
    window.__pretend = function (a) {
      if (a === "add1") people(1); else if (a === "add5") people(5);
      else if (a === "spin") draw(1); else if (a === "spin3") draw(3);
      else if (a === "winner") { if (last) service.replay = { id: ((service.replay && service.replay.id) || 0) + 1, winner: last }; else say("Nobody has won yet"); }
      else if (a === "toggle") { service.open = !service.open; say(service.open ? "Entries are open" : "Entries are closed"); }
      else if (a === "lock") { service.locked = !service.locked; say(service.locked ? "The wheel is locked" : "The wheel is unlocked"); }
      else if (a === "clear") { service.entries = []; service.checking = 0; }
      else if (a === "offline" || a === "online") down = a === "offline";
    };
    window.XMLHttpRequest = function () {
      this.open = function () {};
      this.send = function () { var x = this; setTimeout(function () { x.status = down ? 0 : 200; x.responseText = down ? "" : JSON.stringify(service); x.onloadend(); }, 80); };
    };
  }
}());
