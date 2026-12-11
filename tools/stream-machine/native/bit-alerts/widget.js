/* Copyright (c) 2026 Jordan Lee (https://ko-fi.com/journeyingjordan). Released under the MIT licence: this notice must be kept in copies and substantial portions of the code. See LICENSE. */
/* Bit Alerts: each amount of bits has a folder of videos and pictures. A cheer of that amount plays one of them, picked at
 * random by the app, filling the browser source with who cheered and what they wrote.
 * One plays at a time. An amount with nothing in its folder shows nothing.
 * It can also be shown as a video feed on a phone, which swipes to each cheer's video. */
(function () {
  "use strict";

  var MOST_WAITING = 20;
  // Cheer words are how the bits are written in a message, not something to read.
  var CHEERMOTE = /(^|\s)(cheer|biblethump|cheerwhal|corgo|uni|showlove|party|seemsgood|pride|kappa|frankerz|heyguys|dansgame|elegiggle|trihard|kreygasm|4head|swiftrage|notlikethis|failfish|vohiyo|pjsalt|mrdestructoid|bday|ripcheer|shamrock|bitboss|streamlabs|muxy|holidaycheer|goal|anon)\d+(?=\s|$)/gi;
  var cfg = {}, rules = [], waiting = [], busy = false, timer = null, preview = false, shape = 0;      // width over height of what is playing
  var held = false, playing = null, voice = null, turn = 0, release = null;
  var library = [], slide = null, idle = null, current = null;      // what the video feed has on screen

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
      longest: num(f.longest, 60), picture: num(f.pictureSeconds, 8), volume: num(f.volume, 80),
      feed: f.view === "feed", flicks: f.feedScroll === "flick" ? Math.max(1, Math.min(6, Math.round(num(f.feedFlicks, 3)))) : 0 };
    if (cfg.feed) { cfg.fits = true; cfg.blur = false; }
    library = rules.reduce(function (all, r) { return all.concat(r.videos || []); }, []);
    el("bit-feed").hidden = !cfg.feed; el("feed-ui").hidden = !cfg.feed;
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
    // A feed goes round again, quietly, while the message is read.
    if (cfg.feed && current && current.play) { current.muted = true; current.loop = true; var round = current.play(); if (round) round.catch(function () {}); }
    var level = window.StreamLevel ? window.StreamLevel.apply(voice, heard) : Promise.resolve();
    var mine = voice;
    level.then(function () { if (voice !== mine) return; var said = mine.play(); if (said) said.catch(done); });
  }

  function isVideoFile(file) { return /\.(mp4|webm|mov)(\?|$)/i.test(file); }

  function leave() {
    var app = el("bit-app");
    window.clearTimeout(idle); idle = null;
    if (app.hidden) return;
    app.classList.add("leaving");
    window.clearTimeout(timer);
    timer = window.setTimeout(function () {
      app.hidden = true; app.classList.remove("leaving");
      if (window.StreamAvoid) window.StreamAvoid.hide();
      if (release) { release(); release = null; }              // only now it has gone is it the next one's turn
      el("bit-stage").textContent = ""; el("bit-feed").textContent = ""; slide = null; current = null;
      el("bit-back").removeAttribute("src"); el("bit-back").load();
      busy = false;
      next();
    }, 350);
  }

  function done() {
    if (!busy) { if (idle) leave(); return; }
    turn += 1;
    window.clearTimeout(timer);
    if (voice) { voice.pause(); voice = null; }
    playing = null;
    if (current && current.pause) current.pause();
    // With more waiting, the phone stays up and swipes on. If the next is slow to get its turn, it goes away meanwhile.
    if (cfg.feed && slide && waiting.length && !(held && !waiting[0].now)) {
      if (release) { release(); release = null; }
      busy = false;
      window.clearTimeout(idle);
      idle = window.setTimeout(function () {
        idle = null;
        el("bit-app").hidden = true; el("bit-feed").textContent = ""; slide = null; current = null;
        if (window.StreamAvoid) window.StreamAvoid.hide();
      }, 1500);
      return next();
    }
    leave();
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
    window.clearTimeout(idle); idle = null;
    var rule = playing || one.alert;
    var app = el("bit-app"), stage = el("bit-stage"), back = el("bit-back");
    var file = words(rule.media);
    var isVideo = isVideoFile(file);
    el("bit-card").classList.toggle("plain", !cfg.blur || !isVideo);
    el("bit-heading").textContent = words(rule.title); el("bit-title").hidden = !rule.title;
    el("bit-words").hidden = !rule.title && !cfg.who && !(cfg.message && one.message);
    el("bit-who").hidden = !cfg.who;
    el("bit-name").textContent = one.name;
    el("bit-amount").textContent = one.amount.toLocaleString() + " " + cfg.word;
    el("bit-said").textContent = cfg.message ? one.message : ""; el("bit-message").hidden = !el("bit-said").textContent;
    if (cfg.feed) { stage = document.createElement("div"); stage.className = "feed-slide"; }
    else stage.textContent = "";
    var media = document.createElement(isVideo ? "video" : "img");
    current = media;
    shape = 0;
    // The card is not shown until the shape is known, so it never jumps from one size to another.
    function shaped() {
      if (media.parentNode !== stage) return;
      var w = media.videoWidth || media.naturalWidth, h = media.videoHeight || media.naturalHeight;
      shape = cfg.feed ? 9 / 16 : w && h ? w / h : 0;
      if (cfg.feed) return;                                     // the phone comes up in swipe(), once there is a video on it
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
      media.addEventListener("timeupdate", function () { if (current === media && media.duration) el("feed-progress").firstChild.style.width = (100 * media.currentTime / media.duration) + "%"; });
      media.src = file;
      if (cfg.blur) { back.src = file; var behind = back.play(); if (behind) behind.catch(function () {}); }
    } else {
      media.alt = "";
      media.addEventListener("error", done);
      media.src = file;
    }
    stage.appendChild(media);
    fill(media);
    // Starts the video, and the clock that moves things on. In a feed this waits until it has been swiped to.
    function play() {
      timer = window.setTimeout(after, (isVideo ? cfg.longest : cfg.picture) * 1000);
      if (!isVideo) return;
      var even = window.StreamLevel ? window.StreamLevel.apply(media, file, num(rule.start, 0), num(rule.end, 0)) : Promise.resolve();
      even.then(function () {
        if (media.parentNode !== stage) return;
        var playing = media.play();
        // A browser that will not start sound by itself still shows the video.
        if (playing) playing.catch(function () { media.muted = true; var again = media.play(); if (again) again.catch(done); });
      });
    }
    if (!cfg.feed) return play();
    describe(one, rule, file);
    var mine = turn;
    swipe(stage, one, file, function () { return turn === mine; }, function () {
      el("feed-ui").classList.remove("passing");
      var heart = el("feed-heart");
      void heart.offsetWidth; heart.classList.add("liked");
      play();
    });
  }

  // A wide video keeps its black bars. One about as tall as a phone fills it, as it would on a real one.
  function fill(media) {
    function measure() {
      var w = media.videoWidth || media.naturalWidth, h = media.videoHeight || media.naturalHeight;
      media.classList.toggle("tall", !!(w && h) && w / h < 0.7);
    }
    media.addEventListener("loadedmetadata", measure);
    media.addEventListener("load", measure);
  }

  // The same words give the same number, so every open copy of the overlay shows the same feed.
  function mix(text) {
    var n = 2166136261;
    for (var i = 0; i < text.length; i += 1) n = Math.imul(n ^ text.charCodeAt(i), 16777619) >>> 0;
    return n;
  }
  function count(n) { return n >= 1000 ? (n / 1000).toFixed(1).replace(/\.0$/, "") + "K" : String(n); }

  function describe(one, rule, file) {
    var likes = 1200 + mix(file) % 240000;
    el("feed-likes").textContent = count(likes);
    el("feed-comments").textContent = count(40 + mix(file + "c") % 4000);
    el("feed-saves").textContent = count(20 + mix(file + "s") % 9000);
    el("feed-shares").textContent = count(10 + mix(file + "h") % 3000);
    el("feed-initial").textContent = cfg.who ? Array.from(one.name)[0].toUpperCase() : "";
    el("feed-name").textContent = cfg.who ? "@" + one.name : "";
    el("feed-amount").textContent = cfg.who ? one.amount.toLocaleString() + " " + cfg.word : "";
    el("feed-caption").textContent = [words(rule.title), cfg.message ? one.message : ""].filter(Boolean).join(" · ");
    el("feed-track").textContent = "original sound - " + (cfg.who ? one.name : "this stream");
    el("feed-progress").firstChild.style.width = "0";
    // Whose it is shows once its video has arrived, not over the ones going past.
    el("feed-ui").classList.add("passing");
    el("feed-heart").classList.remove("liked");
  }

  // Another video from the folders, to be swiped past. It never makes a sound.
  function passing(file) {
    var one = document.createElement("div");
    one.className = "feed-slide";
    if (!file) { one.classList.add("blank"); return one; }
    var media = document.createElement(isVideoFile(file) ? "video" : "img");
    if (isVideoFile(file)) { media.muted = true; media.playsInline = true; media.preload = "auto"; } else media.alt = "";
    fill(media);
    media.src = isVideoFile(file) ? file + "#t=0.5" : file;
    one.appendChild(media);
    return one;
  }

  // Brings the cheer's video up from below: after the one already showing, and past a few others when that is chosen.
  function swipe(wanted, one, file, still, arrived) {
    var feed = el("bit-feed"), app = el("bit-app"), card = el("bit-card");
    var others = library.filter(function (v) { return v !== file; });
    var seed = mix([one.name, one.amount, one.message, file].join("|"));
    function other(i) { return others.length ? others[(seed + i) % others.length] : ""; }
    var fresh = app.hidden || !slide;
    var between = [];
    for (var i = 0; i < cfg.flicks; i += 1) between.push(passing(other(i + 1)));
    var first = fresh ? passing(other(0)) : slide;
    var stack = [first].concat(between, [wanted]);
    if (fresh) { feed.textContent = ""; feed.appendChild(first); }
    function place(at, time) {
      stack.forEach(function (s, i) { s.style.setProperty("--swipe", time); s.style.transform = "translateY(" + (i - at) * 100 + "%)"; });
    }
    stack.slice(1).forEach(function (s) { feed.appendChild(s); });
    place(0, "0s");
    function step(at) {
      if (!still()) return;
      var last = at === stack.length - 1;
      var quick = !last && cfg.flicks;
      place(at, quick ? ".22s" : ".5s");
      var showing = stack[at].querySelector("video");
      if (showing && !last) { var going = showing.play(); if (going) going.catch(function () {}); }
      window.setTimeout(function () {
        if (!still()) return;
        if (!last) return step(at + 1);
        stack.slice(0, -1).forEach(function (s) { if (s.parentNode) s.parentNode.removeChild(s); });
        slide = wanted;
        arrived();
      }, quick ? 300 : 520);
    }
    function show() {
      if (!still()) return;
      if (fresh) {
        app.hidden = false;
        fit();
        card.classList.remove("in-pop", "in-fade", "in-slide");
        void card.offsetWidth;
        if (cfg.entrance !== "none") card.classList.add("in-" + cfg.entrance);
        if (window.StreamAvoid) window.StreamAvoid.show(card);
      }
      window.setTimeout(function () { step(1); }, fresh ? 650 : 150);
    }
    // Nothing moves until the videos have a picture to show, or two seconds have gone by.
    var loading = stack.map(function (s) { return s.querySelector("video, img"); }).filter(Boolean);
    var left = loading.length + 1, shown = false;
    function ready() { left -= 1; if (left <= 0 && !shown) { shown = true; show(); } }
    loading.forEach(function (m) {
      var video = m.tagName === "VIDEO";
      if (video ? m.readyState >= 2 : m.complete && m.naturalWidth) return ready();
      m.addEventListener(video ? "loadeddata" : "load", ready, { once: true });
      m.addEventListener("error", ready, { once: true });
    });
    window.setTimeout(function () { if (!shown) { shown = true; show(); } }, 2000);
    ready();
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
    ["below", "beside", "feed"].forEach(function (kind) { el("bit-app").classList.toggle("v-" + kind, f.view === kind); });
  });
}());
