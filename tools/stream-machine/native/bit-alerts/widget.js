/* Copyright (c) 2026 Jordan Lee (https://ko-fi.com/journeyingjordan). Released under the MIT licence: this notice must be kept in copies and substantial portions of the code. See LICENSE. */
/* Bit Alerts: each amount of bits has a folder of videos and pictures. A cheer of that amount plays one of them, picked at
 * random by the app, filling the browser source with who cheered and what they wrote.
 * One plays at a time. An amount with nothing in its folder shows nothing. */
(function () {
  "use strict";

  var MOST_WAITING = 20;
  // Cheer words are how the bits are written in a message, not something to read.
  var CHEERMOTE = /(^|\s)(cheer|biblethump|cheerwhal|corgo|uni|showlove|party|seemsgood|pride|kappa|frankerz|heyguys|dansgame|elegiggle|trihard|kreygasm|4head|swiftrage|notlikethis|failfish|vohiyo|pjsalt|mrdestructoid|bday|ripcheer|shamrock|bitboss|streamlabs|muxy|holidaycheer|goal|anon)\d+(?=\s|$)/gi;
  var cfg = {}, rules = [], waiting = [], busy = false, timer = null, preview = false, shape = 0;      // width over height of what is playing
  var held = false, playing = null, voice = null, turn = 0, release = null;

  function el(id) { return document.getElementById(id); }
  function num(v, fallback) { var n = parseFloat(v); return isNaN(n) ? fallback : n; }
  function words(v) { return String(v === undefined || v === null ? "" : v); }

  // The app picks which video each cheer plays. Only the preview on the dashboard has nobody to pick for it.
  function standIn(amount) {
    var ready = rules.filter(function (r) { return r.videos && r.videos.length && (r.more ? amount >= r.amount : r.amount === amount); });
    ready.sort(function (a, b) { return (a.more ? 1 : 0) - (b.more ? 1 : 0) || b.amount - a.amount; });
    return ready.length ? { media: ready[0].videos[0], title: ready[0].title, volume: ready[0].volume } : null;
  }

  // The frame takes the shape of what is playing, as large as fits in the browser source, in the middle of it. Thickness and
  // roundness are for a frame 420 wide, and grow with it, as in the other overlays.
  function fit() {
    var card = el("bit-card"), wide = window.innerWidth, high = window.innerHeight;
    if (!wide || !high) return;
    var w = wide, h = high;
    if (cfg.fits && shape > 0) { if (wide / high > shape) w = high * shape; else h = wide / shape; }
    var thick = cfg.thick * w / 420;
    if (cfg.fits && shape > 0 && thick > 0) {                          // the frame goes round the video, not over it
      var room = 2 * thick, iw = Math.min(wide - room, (high - room) * shape);
      w = iw + room; h = iw / shape + room;
    }
    card.style.width = w + "px"; card.style.height = h + "px";
    card.style.left = (wide - w) / 2 + "px"; card.style.top = (high - h) / 2 + "px";
    card.style.setProperty("--frame", thick + "px");
    card.style.setProperty("--round", (cfg.round * w / 420) + "px");
  }

  function load(detail) {
    var f = detail.fieldData || {};
    rules = f.rules || [];
    held = f.held === true;
    preview = !!(window.__streamMachine && window.__streamMachine.preview);
    if (window.StreamLevel) window.StreamLevel.ready(rules.reduce(function (all, r) { return all.concat(r.videos || []); }, []).filter(function (v) { return /\.(mp4|webm|mov)(\?|$)/i.test(v); }));
    var fits = f.shape !== "source", place = f.textPlace === "top" || f.textPlace === "middle" ? f.textPlace : "bottom";
    cfg = { message: f.showMessage !== false, who: f.showWho !== false, word: words(f.bitsWord) || "bits", fits: fits, blur: !fits, place: place,
      thick: Math.max(0, num(f.borderWidth, 6)), round: Math.max(0, num(f.radius, 12)),
      entrance: /^(fade|slide|none)$/.test(f.entrance) ? f.entrance : "pop",
      longest: num(f.longest, 60), picture: num(f.pictureSeconds, 8), volume: num(f.volume, 80) };
    var app = el("bit-app"), font = words(f.fontFamily) || "Baloo 2";
    app.style.setProperty("--scale", String(num(f.scale, 100) / 100));
    app.style.setProperty("--frame-colour", words(f.borderColor) || "#bf94ff");
    el("bit-words").className = cfg.place + " shade-" + (/^(box|full|none)$/.test(f.shade) ? f.shade : "line");
    app.style.setProperty("--text", words(f.cText) || "#fff");
    app.style.setProperty("--accent", words(f.cAccent) || "#bf94ff");
    app.style.setProperty("--panel", words(f.colorPanel) || "#12101a");
    app.style.setProperty("--font", '"' + font.replace(/"/g, "") + '", "Segoe UI", sans-serif');
    var link = document.createElement("link");
    link.rel = "stylesheet"; link.href = "https://fonts.googleapis.com/css2?family=" + encodeURIComponent(font) + ":wght@400;700;800&display=swap";
    document.head.appendChild(link);
  }

  // What follows the video: the message read aloud, when that is wanted, and then the card goes.
  function after() {
    if (!busy || voice) return;
    var heard = playing && playing.speech;
    if (!heard) return done();
    window.clearTimeout(timer);
    voice = new Audio(heard);
    voice.addEventListener("ended", done);
    voice.addEventListener("error", done);
    timer = window.setTimeout(done, 30000);
    var level = window.StreamLevel ? window.StreamLevel.apply(voice, heard) : Promise.resolve();
    var mine = voice;
    level.then(function () { if (voice !== mine) return; var said = mine.play(); if (said) said.catch(done); });
  }

  function done() {
    var app = el("bit-app");
    if (!busy) return;
    turn += 1;
    window.clearTimeout(timer);
    if (voice) { voice.pause(); voice = null; }
    playing = null;
    var video = document.querySelector("#bit-stage video");
    if (video) video.pause();
    app.classList.add("leaving");
    timer = window.setTimeout(function () {
      app.hidden = true; app.classList.remove("leaving");
      if (window.StreamAvoid) window.StreamAvoid.hide();
      if (release) { release(); release = null; }              // only now it has gone is it the next one's turn
      el("bit-stage").textContent = ""; el("bit-back").removeAttribute("src"); el("bit-back").load();
      busy = false;
      next();
    }, 350);
  }

  function next() {
    if (busy || !waiting.length || (held && !waiting[0].now)) return;
    busy = true;
    var one = waiting.shift(), mine = ++turn;
    playing = one.alert;
    // Its turn comes after whatever else is playing on stream.
    function enter() {
      if (!window.StreamTurn) return present(one);
      var sounds = /\.(mp4|webm|mov)(\?|$)/i.test(words(playing.media)) || playing.speech;
      release = window.StreamTurn(sounds ? "bitalerts" : "silent", "bits|" + [one.name, one.amount, one.message, playing.media].join("|"), function () {
        window.setTimeout(function () { if (turn === mine) present(one); }, 0);
      });
    }
    if (!one.alert.speech) return enter();
    whenSpoken(one.alert.speech, function (arrived) {
      if (turn !== mine) return;                              // skipped while it was being made
      if (!arrived) playing = Object.assign({}, playing, { speech: "" });
      enter();
    });
  }

  // A voice takes a few seconds to make, so it is asked for first and nothing is shown until it has arrived. If it never
  // does, the alert goes ahead without it after a minute rather than holding up everything behind it.
  function whenSpoken(url, then) {
    if (typeof fetch !== "function") return then(true);
    var told = false, limit = setTimeout(function () { tell(false); }, 60000);
    function tell(arrived) { if (told) return; told = true; clearTimeout(limit); then(arrived); }
    fetch(url).then(function (answer) { tell(answer.ok); }, function () { tell(false); });     // answered only once it is made
  }

  function present(one) {
    var rule = playing || one.alert;
    var app = el("bit-app"), stage = el("bit-stage"), back = el("bit-back");
    var file = words(rule.media);
    var isVideo = /\.(mp4|webm|mov)(\?|$)/i.test(file);
    el("bit-card").classList.toggle("plain", !cfg.blur || !isVideo);
    el("bit-heading").textContent = words(rule.title); el("bit-title").hidden = !rule.title;
    el("bit-words").hidden = !rule.title && !cfg.who && !(cfg.message && one.message);
    el("bit-who").hidden = !cfg.who;
    el("bit-name").textContent = one.name;
    el("bit-amount").textContent = one.amount.toLocaleString() + " " + cfg.word;
    el("bit-said").textContent = cfg.message ? one.message : ""; el("bit-message").hidden = !el("bit-said").textContent;
    stage.textContent = "";
    var media = document.createElement(isVideo ? "video" : "img");
    shape = 0;
    // The card is not shown until the shape is known, so it never jumps from one size to another.
    function shaped() {
      if (media.parentNode !== stage) return;
      var w = media.videoWidth || media.naturalWidth, h = media.videoHeight || media.naturalHeight;
      shape = w && h ? w / h : 0;
      app.hidden = false;
      fit();
      var card = el("bit-card");
      card.classList.remove("in-pop", "in-fade", "in-slide");
      void card.offsetWidth;                                  // so that the same entrance plays again
      if (cfg.entrance !== "none") card.classList.add("in-" + cfg.entrance);
      if (window.StreamAvoid) window.StreamAvoid.show(card);
    }
    media.addEventListener(isVideo ? "loadedmetadata" : "load", shaped);
    if (isVideo) {
      media.playsInline = true;
      media.volume = Math.max(0, Math.min(1, (rule.volume === undefined ? cfg.volume : rule.volume) / 100));
      media.addEventListener("ended", after);
      media.addEventListener("error", done);
      media.src = file;
      if (cfg.blur) { back.src = file; var behind = back.play(); if (behind) behind.catch(function () {}); }
      timer = window.setTimeout(after, cfg.longest * 1000);
    } else {
      media.alt = "";
      media.addEventListener("error", done);
      media.src = file;
      timer = window.setTimeout(after, cfg.picture * 1000);
    }
    stage.appendChild(media);
    if (isVideo) {
      var even = window.StreamLevel ? window.StreamLevel.apply(media, file, num(rule.start, 0), num(rule.end, 0)) : Promise.resolve();
      even.then(function () {
        if (media.parentNode !== stage) return;
        var playing = media.play();
        // A browser that will not start sound by itself still shows the video.
        if (playing) playing.catch(function () { media.muted = true; var again = media.play(); if (again) again.catch(done); });
      });
    }
  }

  function cheer(event) {
    var amount = Math.floor(num(event.amount, 0)), alert = event.alert || (preview ? standIn(amount) : null);
    if (!alert || !alert.media || waiting.length >= MOST_WAITING) return;
    var message = words(event.message).replace(CHEERMOTE, " ").replace(/\s+/g, " ").trim().slice(0, 400);
    var one = { alert: alert, name: words(event.name) || "Anonymous", amount: amount, message: message, now: event.now === true };
    // One asked for by hand goes to the front, and plays even while the rest are held.
    if (one.now) waiting.unshift(one); else waiting.push(one);
    next();
  }

  function control(verb) {
    if (verb === "skip") done();
    else if (verb === "hold") held = true;
    else if (verb === "release") { held = false; next(); }
  }

  window.addEventListener("resize", fit);
  window.addEventListener("onWidgetLoad", function (e) { load(e.detail || {}); });
  window.addEventListener("onEventReceived", function (e) {
    var detail = e.detail || {};
    if (detail.listener === "cheer-latest") cheer(detail.event || {});
    else if (detail.listener === "bit-control") control((detail.event || {}).verb);
    else if (detail.listener === "stream-stop") { waiting = []; done(); }
  });
  // Another arrangement of the same thing, chosen under How it's shown.
  window.addEventListener("onWidgetLoad", function (e) {
    var f = (e.detail || {}).fieldData || {};
    ["below", "beside"].forEach(function (kind) { el("bit-app").classList.toggle("v-" + kind, f.view === kind); });
  });
}());
