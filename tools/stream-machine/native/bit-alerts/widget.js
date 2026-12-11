/* Copyright (c) 2026 Jordan Lee (https://ko-fi.com/journeyingjordan). Released under the MIT licence: this notice must be kept in copies and substantial portions of the code. See LICENSE. */
/* Bit Alerts: each amount of bits has a folder of videos and pictures. A cheer of that amount plays one of them, picked at
 * random by the app, filling the browser source with who cheered and what they wrote.
 * One plays at a time. An amount with nothing in its folder shows nothing.
 * It can also be shown as one of several pretend screens: a video feed, a LIVE, a group chat, an old TV, pop-up windows or
 * a VHS tape. */
(function () {
  "use strict";

  var MOST_WAITING = 20;
  // Cheer words are how the bits are written in a message, not something to read.
  var CHEERMOTE = /(^|\s)(cheer|biblethump|cheerwhal|corgo|uni|showlove|party|seemsgood|pride|kappa|frankerz|heyguys|dansgame|elegiggle|trihard|kreygasm|4head|swiftrage|notlikethis|failfish|vohiyo|pjsalt|mrdestructoid|bday|ripcheer|shamrock|bitboss|streamlabs|muxy|holidaycheer|goal|anon)\d+(?=\s|$)/gi;
  var cfg = {}, rules = [], waiting = [], busy = false, timer = null, preview = false, shape = 0;      // width over height of what is playing
  var held = false, playing = null, voice = null, turn = 0, release = null;
  var library = [], slide = null, idle = null, current = null;      // what a pretend screen has on it
  var chatter = [], channel = "", ending = false;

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

  function readableOn(colour) {
    var parts = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(colour);
    var light = !!parts && 0.299 * parseInt(parts[1], 16) + 0.587 * parseInt(parts[2], 16) + 0.114 * parseInt(parts[3], 16) > 140;
    return light ? "#140d22" : "#ffffff";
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
      flicks: f.feedScroll === "flick" ? Math.max(1, Math.min(6, Math.round(num(f.feedFlicks, 3)))) : 0,
      channels: Math.max(0, Math.min(5, Math.round(num(f.tvChannels, 2)))), liveName: words(f.liveName).trim(), chatName: words(f.chatName).trim() || "the group chat",
      look: Object.prototype.hasOwnProperty.call(looks, f.view) ? looks[f.view] : null };
    channel = words((detail.channel || {}).username);
    // A pretend screen has its own shape, and one that draws its own edges takes no frame.
    if (cfg.look) { cfg.fits = true; cfg.blur = false; if (cfg.look.bare) cfg.thick = 0; }
    library = rules.reduce(function (all, r) { return all.concat(r.videos || []); }, []);
    el("bit-feed").hidden = cfg.look !== looks.feed; el("feed-ui").hidden = cfg.look !== looks.feed;
    var app = el("bit-app"), font = words(f.fontFamily) || "Baloo 2";
    app.style.setProperty("--scale", String(num(f.scale, 100) / 100));
    app.style.setProperty("--look-scale", String(num(f.lookScale, 100) / 100));
    app.style.setProperty("--frame-colour", words(f.borderColor) || "#bf94ff");
    el("bit-words").className = cfg.place + " shade-" + (/^(box|full|none)$/.test(f.shade) ? f.shade : "line");
    app.style.setProperty("--text", words(f.cText) || "#fff");
    app.style.setProperty("--accent", words(f.cAccent) || "#bf94ff");
    // Writing that sits on a chosen colour is dark or white, whichever can be read there.
    app.style.setProperty("--on-accent", readableOn(words(f.cAccent) || "#bf94ff"));
    [["--theirs", words(f.chatBubble) || "#262832"], ["--cheer", words(f.chatCheerBubble) || "#5b3fa6"]].forEach(function (pair) {
      app.style.setProperty(pair[0], pair[1]);
      app.style.setProperty("--on-" + pair[0].slice(2), readableOn(pair[1]));
    });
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
    // A pretend screen's video goes round again, quietly, while the message is read.
    if (cfg.look && current && current.play) { current.muted = true; current.loop = true; var round = current.play(); if (round) round.catch(function () {}); }
    var level = window.StreamLevel ? window.StreamLevel.apply(voice, heard) : Promise.resolve();
    var mine = voice;
    level.then(function () { if (voice !== mine) return; var said = mine.play(); if (said) said.catch(done); });
  }

  function isVideoFile(file) { return /\.(mp4|webm|mov)(\?|$)/i.test(file); }

  function empty() {
    if (cfg.look) cfg.look.clear();
    el("bit-stage").textContent = ""; slide = null; current = null; ending = false;
    el("bit-back").removeAttribute("src"); el("bit-back").load();
  }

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
      empty();
      busy = false;
      next();
    }, 350);
  }

  function done() {
    if (!busy) { if (idle) leave(); return; }
    if (ending) return;
    turn += 1;
    window.clearTimeout(timer);
    if (voice) { voice.pause(); voice = null; }
    playing = null;
    if (current && current.pause) current.pause();
    var look = cfg.look;
    function another() { return !!(look && waiting.length && !(held && !waiting[0].now)); }
    // With more waiting, a pretend screen stays up for it. If the next is slow to get its turn, it goes away meanwhile.
    function away() {
      ending = false;
      if (!another() || el("bit-app").hidden) return leave();
      if (release) { release(); release = null; }
      busy = false;
      window.clearTimeout(idle);
      idle = window.setTimeout(function () {
        idle = null;
        el("bit-app").hidden = true; empty();
        if (window.StreamAvoid) window.StreamAvoid.hide();
      }, 1500);
      next();
    }
    if (look && look.finish && !el("bit-app").hidden) { ending = true; return look.finish(another(), away); }
    away();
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

  // Brings the card up, with the chosen entrance, and tells the camera what to keep clear of.
  function up(claim) {
    var app = el("bit-app"), card = el("bit-card"), fresh = app.hidden;
    if (fresh) {
      app.hidden = false;
      fit();
      card.classList.remove("in-pop", "in-fade", "in-slide");
      void card.offsetWidth;                                    // so that the same entrance plays again
      if (cfg.entrance !== "none") card.classList.add("in-" + cfg.entrance);
    }
    if (window.StreamAvoid && (fresh || claim)) window.StreamAvoid.show(claim || card);
    return fresh;
  }

  function present(one) {
    window.clearTimeout(idle); idle = null;
    var rule = playing || one.alert, look = cfg.look;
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
    if (look) { shape = look.aspect || (window.innerWidth / window.innerHeight); stage = look.holder(one, rule, file); }
    else { stage.textContent = ""; shape = 0; }
    var media = document.createElement(isVideo ? "video" : "img");
    current = media;
    // The card is not shown until the shape is known, so it never jumps from one size to another.
    function shaped() {
      if (look || media.parentNode !== stage) return;          // a pretend screen brings itself up
      var w = media.videoWidth || media.naturalWidth, h = media.videoHeight || media.naturalHeight;
      shape = w && h ? w / h : 0;
      app.hidden = true;
      up();
    }
    media.addEventListener(isVideo ? "loadedmetadata" : "load", shaped);
    if (isVideo) {
      media.playsInline = true;
      media.volume = Math.max(0, Math.min(1, (rule.volume === undefined ? cfg.volume : rule.volume) / 100));
      media.addEventListener("ended", after);
      media.addEventListener("error", done);
      if (look && look.progress) media.addEventListener("timeupdate", function () { if (current === media && media.duration) look.progress(media); });
      media.src = file;
      if (cfg.blur) { back.src = file; var behind = back.play(); if (behind) behind.catch(function () {}); }
    } else {
      media.alt = "";
      media.addEventListener("error", done);
      media.src = file;
    }
    stage.appendChild(media);
    fill(media);
    // Starts the video, and the clock that moves things on. A pretend screen waits until the video has arrived on it.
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
    if (!look) return play();
    var mine = turn;
    look.arrive(stage, one, rule, file, function () { return turn === mine; }, play);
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

  // Nothing moves until these have a picture to show, or two seconds have gone by.
  function whenReady(nodes, then) {
    var media = nodes.map(function (s) { return s.querySelector("video, img"); }).filter(Boolean);
    var left = media.length + 1, told = false;
    function tell() { if (told) return; told = true; then(); }
    function one() { left -= 1; if (left <= 0) tell(); }
    media.forEach(function (m) {
      var video = m.tagName === "VIDEO";
      if (video ? m.readyState >= 2 : m.complete && m.naturalWidth) return one();
      m.addEventListener(video ? "loadeddata" : "load", one, { once: true });
      m.addEventListener("error", one, { once: true });
    });
    window.setTimeout(tell, 2000);
    one();
  }

  // Brings the cheer's video up from below: after the one already showing, and past a few others when that is chosen.
  function swipe(wanted, one, file, still, arrived) {
    var feed = el("bit-feed"), app = el("bit-app");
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
    whenReady(stack, function () {
      if (!still()) return;
      up();
      window.setTimeout(function () { step(1); }, fresh ? 650 : 150);
    });
  }

  // ---- the pretend screens ---------------------------------------------------------------------------------------------
  // Each has a shape of its own (0 fills the source), a holder that the video goes into, a way of arriving that ends by
  // calling play, and a way to be cleared. Some also see the video's progress, or have something to do on the way out.

  function make(tag, kind, text) {
    var node = document.createElement(tag);
    if (kind) node.className = kind;
    if (text !== undefined) node.textContent = text;
    return node;
  }
  function inside(node, children) { children.forEach(function (c) { if (c) node.appendChild(c); }); return node; }
  function initial(name) { return Array.from(name || "?")[0].toUpperCase(); }
  function amountOf(one) { return one.amount.toLocaleString() + " " + cfg.word; }
  function saidBy(one) { return cfg.message ? one.message : ""; }
  function whoIs(one) { return cfg.who ? one.name : "Someone"; }
  // What the look has drawn, made afresh when there is none.
  function drawn(build) {
    var box = el("bit-look"), made = box.firstElementChild;
    if (!made) { made = build(); box.appendChild(made); }
    return made;
  }
  var ticking = [];
  function every(ms, work) { ticking.push(window.setInterval(work, ms)); }
  function wipe() {
    ticking.forEach(window.clearInterval); ticking = [];
    el("bit-look").textContent = "";
  }
  // Does each of these in turn, for as long as the same alert is still the one showing.
  function inTurn(still, steps) {
    (function step(i) {
      if (!still() || i >= steps.length) return;
      steps[i][1]();
      window.setTimeout(function () { step(i + 1); }, steps[i][0]);
    }(0));
  }
  function chime(video) { var going = video && video.play(); if (going) going.catch(function () {}); }

  var looks = {};

  looks.feed = {
    aspect: 9 / 16,
    holder: function () { return make("div", "feed-slide"); },
    progress: function (media) { el("feed-progress").firstChild.style.width = (100 * media.currentTime / media.duration) + "%"; },
    arrive: function (holder, one, rule, file, still, play) {
      describe(one, rule, file);
      swipe(holder, one, file, still, function () {
        el("feed-ui").classList.remove("passing");
        var heart = el("feed-heart");
        void heart.offsetWidth; heart.classList.add("liked");
        play();
      });
    },
    clear: function () { el("bit-feed").textContent = ""; }
  };

  // Your chat, as the pretend LIVE and the group chat show it. Emotes are drawn where their names are written.
  function written(entry) {
    var into = make("span"), pictures = {};
    (entry.emotes || []).forEach(function (e) {
      var url = e && e.urls && (e.urls["2"] || e.urls["1"] || e.urls["4"]);
      if (e.name && typeof url === "string" && url.indexOf("https://") === 0) pictures["$" + e.name] = url;
    });
    entry.text.split(/(\s+)/).forEach(function (part) {
      var url = pictures["$" + part];
      if (!url) return into.appendChild(document.createTextNode(part));
      var img = make("img", "emote"); img.src = url; img.alt = part; into.appendChild(img);
    });
    return into;
  }
  function from(node, entry) { node.dataset.msg = entry.id || ""; node.dataset.user = entry.user || ""; return node; }
  function named(entry) {
    var name = make("b", "", entry.name);
    if (entry.color) name.style.color = "color-mix(in srgb, " + entry.color + " 70%, #fff)";
    return name;
  }
  // A pretend broadcast: the cheer arrives as a gift and a comment, and your real chat carries on underneath.
  function say(entry, gift) {
    var list = document.querySelector(".live-chat");
    if (!list) return;
    var line = from(make("div", "live-line" + (gift ? " gift" : "")), entry);
    list.appendChild(inside(line, [make("span", "face", initial(entry.name)), inside(make("p"), [named(entry), written(entry)])]));
    while (list.children.length > 8) list.removeChild(list.firstChild);
  }
  // The group chat's other messages. The video being watched stays in view: once chat would push it off the top, what
  // arrives goes above it instead.
  var watching = null;
  function reply(entry) {
    var list = document.querySelector(".gc-list");
    if (!list) return;
    var row = from(make("div", "gc-row other"), entry);
    inside(row, [make("span", "face", initial(entry.name)), inside(make("div", "gc-stack"), [named(entry), inside(make("div", "gc-bubble"), [written(entry)])])]);
    list.appendChild(row);
    var media = watching && watching.parentNode === list && watching.querySelector(".gc-media");
    if (media && media.getBoundingClientRect().top < list.getBoundingClientRect().top) list.insertBefore(row, watching);
    while (list.children.length > 14 && list.firstChild !== watching) list.removeChild(list.firstChild);
  }
  function chatted(data) {
    var text = words(data.text);
    // A cheer is already shown as the cheer itself.
    if (!text || (data.tags && data.tags.bits)) return;
    var entry = { name: words(data.displayName || data.nick) || "viewer", text: text.slice(0, 160), emotes: data.emotes || [],
      color: /^#[0-9a-f]{6}$/i.test(data.displayColor) ? data.displayColor : "", id: words(data.msgId), user: words(data.userId) };
    chatter = chatter.concat([entry]).slice(-8);
    say(entry);
    reply(entry);
  }
  // A moderator's delete, timeout or ban takes the words off the screen too.
  function unsay(key, value) {
    if (!value) return;
    chatter = chatter.filter(function (c) { return c[key === "msg" ? "id" : "user"] !== value; });
    Array.prototype.slice.call(el("bit-look").querySelectorAll("[data-" + key + "]")).forEach(function (n) {
      if (n.dataset[key] === value) n.parentNode.removeChild(n);
    });
  }

  looks.live = {
    aspect: 9 / 16,
    build: function () {
      var host = cfg.liveName || channel || "My stream";
      var live = make("div", "live");
      var top = inside(make("div", "live-top"), [inside(make("div", "live-host"), [make("span", "face", initial(host)), inside(make("p"), [make("b", "", host), make("span", "live-likes")]), make("em", "", "+ Follow")]), make("span", "live-viewers"), make("span", "live-close", "\u00d7")]);
      var bottom = inside(make("div", "live-bottom"), [make("span", "live-say", "Add comment"), make("i", "rose"), make("i", "present"), make("i", "send")]);
      inside(live, [make("div", "live-video"), top, make("div", "live-badge", "LIVE"), make("div", "live-chat"), make("div", "live-gift"), make("div", "live-hearts"), bottom]);
      return live;
    },
    holder: function () { return make("div", "live-slide"); },
    arrive: function (holder, one, rule, file, still, play) {
      var fresh = !el("bit-look").firstElementChild, live = drawn(looks.live.build);
      var video = live.querySelector(".live-video"), old = Array.prototype.slice.call(video.children);
      holder.style.opacity = "0"; video.appendChild(holder);
      if (fresh) {
        var seed = mix(one.name + file), viewers = 800 + seed % 90000, likes = 5000 + seed % 400000;
        var show = function () { live.querySelector(".live-viewers").textContent = count(viewers); live.querySelector(".live-likes").textContent = "\u2665 " + count(likes); };
        show();
        every(1500, function () { viewers = Math.max(1, viewers + Math.round(Math.random() * 120 - 45)); likes += Math.round(Math.random() * 900); show(); });
        every(280, function () {
          var hearts = live.querySelector(".live-hearts"), heart = make("i", "", "\u2665");
          heart.style.setProperty("--drift", (Math.random() * 14 - 7) + "cqw");
          heart.style.color = ["#ff2d55", "#ff7aa8", "#ffd166", "var(--accent)"][Math.floor(Math.random() * 4)];
          hearts.appendChild(heart);
          if (hearts.children.length > 14) hearts.removeChild(hearts.firstChild);
        });
        chatter.slice(-5).forEach(function (c) { say(c); });
      }
      whenReady([holder], function () {
        if (!still()) return;
        up();
        old.forEach(function (n) { video.removeChild(n); });
        holder.style.opacity = "1";
        var gift = live.querySelector(".live-gift");
        gift.textContent = "";
        if (cfg.who) inside(gift, [make("span", "face", initial(one.name)), inside(make("p"), [make("b", "", one.name), make("span", "", "sent " + amountOf(one))]), make("i", "rose")]);
        gift.classList.remove("in"); void gift.offsetWidth; if (cfg.who) gift.classList.add("in");
        var text = [words(rule.title), saidBy(one)].filter(Boolean).join(" \u00b7 ") || "sent " + amountOf(one);
        say({ name: whoIs(one), text: text }, true);
        play();
      });
    },
    clear: wipe
  };

  // A group chat: somebody is typing, and then the video lands as their message.
  looks.chat = {
    aspect: 9 / 16,
    build: function () {
      var head = inside(make("div", "gc-head"), [make("i", "gc-back", "\u2039"), make("span", "face", initial(cfg.chatName)), inside(make("p"), [make("b", "", cfg.chatName), make("span", "", "active now")])]);
      var bar = inside(make("div", "gc-bar"), [make("span", "", "Message"), make("i", "", "\u27a4")]);
      return inside(make("div", "gc"), [head, make("div", "gc-list"), bar]);
    },
    holder: function () { return make("div", "gc-media"); },
    arrive: function (holder, one, rule, file, still, play) {
      var fresh = !el("bit-look").firstElementChild, chat = drawn(looks.chat.build), list = chat.querySelector(".gc-list");
      if (fresh) chatter.slice(-4).forEach(reply);
      var row = make("div", "gc-row cheer"), stack = make("div", "gc-stack");
      var dots = inside(make("div", "gc-bubble gc-dots"), [make("i"), make("i"), make("i")]);
      holder.hidden = true;
      inside(stack, [make("b", "", whoIs(one)), dots, holder]);
      inside(row, [make("span", "face", initial(whoIs(one))), stack]);
      var steps = [[900, function () { up(); watching = row; list.appendChild(row); while (list.children.length > 14) list.removeChild(list.firstChild); }],
        [450, function () {
          stack.removeChild(dots);
          holder.hidden = false;
          var media = holder.firstElementChild;
          holder.classList.toggle("narrow", (media.videoWidth || media.naturalWidth) < (media.videoHeight || media.naturalHeight));
          play();
        }],
        [900, function () {
          var text = [words(rule.title), saidBy(one)].filter(Boolean).join(" \u00b7 ");
          if (text) stack.appendChild(make("div", "gc-bubble", text));
          if (cfg.who) stack.appendChild(make("small", "", amountOf(one)));
        }],
        [0, function () { stack.insertBefore(make("span", "gc-react", "\u2764\ufe0f 3"), stack.querySelector("small")); }]];
      whenReady([holder], function () { if (still()) inTurn(still, steps); });
    },
    clear: function () { watching = null; wipe(); }
  };

  // An old television: a burst of static between channels, until it lands on the cheer's.
  var snow = null;
  function static_(tv, on) {
    var canvas = tv.querySelector("canvas");
    canvas.hidden = !on;
    window.clearInterval(snow);
    if (!on) return;
    var pen = canvas.getContext("2d"), grain = pen.createImageData(canvas.width, canvas.height);
    var draw = function () {
      for (var i = 0; i < grain.data.length; i += 4) { var v = Math.random() * 255; grain.data[i] = grain.data[i + 1] = grain.data[i + 2] = v; grain.data[i + 3] = 255; }
      pen.putImageData(grain, 0, 0);
    };
    draw();
    snow = window.setInterval(draw, 50);
  }
  looks.tv = {
    aspect: 4 / 3, bare: true,
    build: function () {
      var canvas = make("canvas"); canvas.width = 160; canvas.height = 120;
      var screen = inside(make("div", "tv-screen"), [make("div", "tv-picture"), canvas, make("div", "tv-lines"), make("div", "tv-channel"), make("div", "tv-banner"), make("div", "tv-sub")]);
      var side = inside(make("div", "tv-side"), [make("i", "knob"), make("i", "knob"), make("i", "grille")]);
      var body = inside(make("div", "tv-body"), [screen, side]);
      return inside(make("div", "tv"), [make("i", "aerial left"), make("i", "aerial right"), body, make("i", "leg left"), make("i", "leg right")]);
    },
    holder: function () { return make("div", "tv-show"); },
    arrive: function (holder, one, rule, file, still, play) {
      var tv = drawn(looks.tv.build), picture = tv.querySelector(".tv-picture");
      var label = tv.querySelector(".tv-channel"), banner = tv.querySelector(".tv-banner"), sub = tv.querySelector(".tv-sub");
      var others = library.filter(function (v) { return v !== file; }), seed = mix([one.name, one.message, file].join("|"));
      var channels = [];
      for (var i = 0; i < cfg.channels; i += 1) channels.push(passing(others.length ? others[(seed + i) % others.length] : ""));
      function tune(node, number) {
        picture.textContent = ""; if (node) picture.appendChild(node);
        label.textContent = number === null ? "" : "CH " + number;
        static_(tv, !node);
      }
      var steps = [];
      channels.forEach(function (c, i) {
        steps.push([320, function () { tune(null, null); }]);
        steps.push([520, function () { tune(c, 2 + (seed + i * 7) % 60); chime(c.querySelector("video")); }]);
      });
      steps.push([420, function () { tune(null, null); }]);
      steps.push([0, function () {
        tune(holder, one.amount);
        banner.textContent = cfg.who ? one.name + "  \u2022  " + amountOf(one) : "";
        sub.textContent = [words(rule.title), saidBy(one)].filter(Boolean).join(" \u00b7 ");
        play();
      }]);
      // The video loads out of sight, behind the others.
      holder.classList.add("waiting"); picture.appendChild(holder);
      whenReady([holder].concat(channels), function () {
        if (!still()) return;
        holder.classList.remove("waiting");
        banner.textContent = ""; sub.textContent = "";
        tv.classList.remove("off");
        up();
        inTurn(still, steps);
      });
    },
    finish: function (staying, then) {
      if (staying) return then();
      var tv = el("bit-look").firstElementChild;
      if (!tv) return then();
      static_(tv, false);
      tv.classList.add("off");
      window.setTimeout(then, 500);
    },
    clear: function () { window.clearInterval(snow); wipe(); }
  };

  // Windows on an old computer: every cheer opens another, and they pile up while more are waiting.
  var SPOTS = [[.5, .5], [.12, .18], [.88, .78], [.84, .12], [.15, .84], [.56, .06], [.06, .52], [.94, .46]];
  var opened = 0;
  looks.windows = {
    aspect: 0, bare: true,
    holder: function () { return make("div", "win-body"); },
    arrive: function (holder, one, rule, file, still, play) {
      var desk = drawn(function () { opened = 0; return make("div", "desk"); });
      var bar = inside(make("div", "win-bar"), [make("b", "", (cfg.who ? one.name + " - " + amountOf(one) : "New video")), make("i", "", "_"), make("i", "", "\u25a1"), make("i", "", "\u00d7")]);
      var text = [words(rule.title), saidBy(one)].filter(Boolean).join(" \u00b7 ");
      var win = inside(make("div", "win waiting"), [bar, holder, make("div", "win-foot", text || "1 object")]);
      desk.appendChild(win);
      whenReady([holder], function () {
        if (!still()) { if (win.parentNode) desk.removeChild(win); return; }
        var media = holder.firstElementChild;
        var ratio = Math.max(.56, Math.min(1.9, (media.videoWidth || media.naturalWidth || 16) / (media.videoHeight || media.naturalHeight || 9)));
        var wide = window.innerWidth, high = window.innerHeight, w = Math.max(wide * .26, Math.min(wide * .56, high * .62 * ratio));
        up(win);                                                // measuring needs the card to be there
        win.style.width = w + "px";
        holder.style.height = Math.min(high * .8, holder.clientWidth / ratio) + "px";
        Array.prototype.forEach.call(desk.children, function (other) { if (other !== win) other.classList.add("behind"); });
        win.classList.remove("waiting");
        var spot = SPOTS[opened % SPOTS.length]; opened += 1;
        win.style.left = Math.max(0, (wide - w) * spot[0]) + "px";
        win.style.top = Math.max(0, (high - win.offsetHeight) * spot[1]) + "px";
        while (desk.children.length > SPOTS.length) desk.removeChild(desk.firstChild);
        if (window.StreamAvoid) window.StreamAvoid.show(win);
        play();
      });
    },
    // The last one out closes every window, one after another.
    finish: function (staying, then) {
      var desk = el("bit-look").firstElementChild;
      if (staying || !desk) return then();
      var open = Array.prototype.slice.call(desk.children).reverse();
      open.forEach(function (w, i) { window.setTimeout(function () { w.classList.add("closing"); }, i * 110); });
      window.setTimeout(then, open.length * 110 + 200);
    },
    clear: wipe
  };

  // A tape goes into the player, the picture wobbles into place, and it is wound back on the way out.
  looks.vhs = {
    aspect: 4 / 3, bare: true,
    build: function () {
      var screen = inside(make("div", "vhs-screen"), [make("div", "vhs-picture"), make("div", "vhs-tracking"), make("div", "vhs-osd"), make("div", "vhs-time"), make("div", "vhs-sub")]);
      var tape = inside(make("div", "vhs-tape"), [make("i"), inside(make("p"), [make("b"), make("span")]), make("i")]);
      var deck = inside(make("div", "vhs-deck"), [make("div", "vhs-slot"), make("div", "vhs-display", "12:00")]);
      return inside(make("div", "vhs"), [screen, deck, tape]);
    },
    holder: function () { return make("div", "vhs-show"); },
    progress: function (media) {
      var at = Math.floor(media.currentTime), time = document.querySelector(".vhs-time");
      if (time) time.textContent = "0:" + String(Math.floor(at / 60)).padStart(2, "0") + ":" + String(at % 60).padStart(2, "0");
    },
    arrive: function (holder, one, rule, file, still, play) {
      var vhs = drawn(looks.vhs.build), picture = vhs.querySelector(".vhs-picture"), tape = vhs.querySelector(".vhs-tape");
      var osd = vhs.querySelector(".vhs-osd"), display = vhs.querySelector(".vhs-display"), sub = vhs.querySelector(".vhs-sub");
      picture.textContent = ""; sub.textContent = ""; vhs.querySelector(".vhs-time").textContent = "";
      holder.classList.add("waiting"); picture.appendChild(holder);
      tape.querySelector("b").textContent = whoIs(one);
      tape.querySelector("span").textContent = cfg.who ? amountOf(one) : "";
      var steps = [[250, function () { vhs.classList.remove("playing", "rewinding"); tape.className = "vhs-tape"; osd.textContent = ""; display.textContent = "12:00"; up(); }],
        [1500, function () { tape.classList.add("show"); }],
        [650, function () { tape.classList.add("in"); }],
        [350, function () { display.textContent = "LOAD"; }],
        [0, function () {
          holder.classList.remove("waiting");
          vhs.classList.add("playing");
          osd.textContent = "PLAY \u25b6"; display.textContent = "PLAY";
          sub.textContent = [words(rule.title), saidBy(one)].filter(Boolean).join(" \u00b7 ");
          play();
        }]];
      whenReady([holder], function () { if (still()) inTurn(still, steps); });
    },
    finish: function (staying, then) {
      var vhs = el("bit-look").firstElementChild;
      if (!vhs) return then();
      vhs.classList.remove("playing"); vhs.classList.add("rewinding");
      vhs.querySelector(".vhs-osd").textContent = "\u25c0\u25c0 REW";
      vhs.querySelector(".vhs-display").textContent = "REW";
      // Out it comes again, long enough to be seen.
      window.setTimeout(function () { var tape = vhs.querySelector(".vhs-tape"); tape.className = "vhs-tape show"; }, 600);
      window.setTimeout(then, 1700);
    },
    clear: wipe
  };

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
    else if (detail.listener === "message") chatted((detail.event || {}).data || {});
    else if (detail.listener === "delete-message") unsay("msg", words((detail.event || {}).msgId));
    else if (detail.listener === "delete-messages") unsay("user", words((detail.event || {}).userId));
    else if (detail.listener === "bit-control") control((detail.event || {}).verb);
    else if (detail.listener === "stream-stop") { waiting = []; done(); }
  });
  // Another arrangement of the same thing, chosen under How it's shown.
  window.addEventListener("onWidgetLoad", function (e) {
    var f = (e.detail || {}).fieldData || {};
    ["below", "beside"].concat(Object.keys(looks)).forEach(function (kind) { el("bit-app").classList.toggle("v-" + kind, f.view === kind); });
    el("bit-app").classList.toggle("has-look", !!cfg.look);
    el("bit-app").classList.toggle("bare", !!(cfg.look && cfg.look.bare));
  });
}());
