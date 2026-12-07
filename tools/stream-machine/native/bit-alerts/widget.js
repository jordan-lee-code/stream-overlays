/* Copyright (c) 2026 Jordan Lee (https://ko-fi.com/journeyingjordan). Released under the MIT licence: this notice must be kept in copies and substantial portions of the code. See LICENSE. */
/* Bit Alerts: each amount of bits has a folder of videos and pictures. A cheer of that amount plays one of them, picked at
 * random and never the same one twice running while there is another, filling the browser source with who cheered and what
 * they wrote. One plays at a time. An amount with nothing in its folder shows nothing. */
(function () {
  "use strict";

  var MOST_WAITING = 20;
  // Cheer words are how the bits are written in a message, not something to read.
  var CHEERMOTE = /(^|\s)(cheer|biblethump|cheerwhal|corgo|uni|showlove|party|seemsgood|pride|kappa|frankerz|heyguys|dansgame|elegiggle|trihard|kreygasm|4head|swiftrage|notlikethis|failfish|vohiyo|pjsalt|mrdestructoid|bday|ripcheer|shamrock|bitboss|streamlabs|muxy|holidaycheer|goal|anon)\d+(?=\s|$)/gi;
  var cfg = {}, rules = [], waiting = [], busy = false, timer = null, last = {}, MEMORY = "bitalerts_last";

  function el(id) { return document.getElementById(id); }
  function num(v, fallback) { var n = parseFloat(v); return isNaN(n) ? fallback : n; }
  function words(v) { return String(v === undefined || v === null ? "" : v); }

  // The amount set exactly, or failing that the highest "this many or more" that the cheer reaches.
  function pick(amount) {
    var ready = rules.filter(function (r) { return r.videos && r.videos.length; });
    var exact = ready.filter(function (r) { return !r.more && r.amount === amount; })[0];
    if (exact) return exact;
    return ready.filter(function (r) { return r.more && amount >= r.amount; }).sort(function (a, b) { return b.amount - a.amount; })[0];
  }

  // What is in the folders now, which may have changed since this source loaded. If the app cannot be asked, what it
  // was given at the start still plays.
  function latest(then) {
    if (typeof fetch !== "function") return then();
    fetch("/bitalerts.json", { cache: "no-store" }).then(function (r) { return r.ok ? r.json() : null; }).then(function (found) {
      if (found && found.rules) rules = found.rules;
      then();
    }, then);
  }

  // One at random, leaving out the one this amount played last whenever there is another to play.
  function choose(rule) {
    var key = rule.amount + (rule.more ? "+" : ""), all = rule.videos || [];
    var others = all.filter(function (v) { return v !== last[key]; });
    var from = others.length ? others : all;
    var chosen = from[Math.floor(Math.random() * from.length)];
    last[key] = chosen;
    if (window.SE_API && window.SE_API.store) window.SE_API.store.set(MEMORY, last);
    return chosen;
  }

  function load(detail) {
    var f = detail.fieldData || {};
    rules = f.rules || [];
    if (window.SE_API && window.SE_API.store) window.SE_API.store.get(MEMORY).then(function (kept) { if (kept && typeof kept === "object") last = kept; });
    cfg = { message: f.showMessage !== false, who: f.showWho !== false, word: words(f.bitsWord) || "bits", blur: f.blurSides !== false,
      longest: num(f.longest, 60), picture: num(f.pictureSeconds, 8), volume: num(f.volume, 80) };
    var app = el("bit-app"), font = words(f.fontFamily) || "Baloo 2";
    app.style.setProperty("--scale", String(num(f.scale, 100) / 100));
    app.style.setProperty("--radius", String(num(f.radius, 12)));
    app.style.setProperty("--text", words(f.cText) || "#fff");
    app.style.setProperty("--accent", words(f.cAccent) || "#bf94ff");
    app.style.setProperty("--panel", words(f.colorPanel) || "#12101a");
    app.style.setProperty("--font", '"' + font.replace(/"/g, "") + '", "Segoe UI", sans-serif');
    var link = document.createElement("link");
    link.rel = "stylesheet"; link.href = "https://fonts.googleapis.com/css2?family=" + encodeURIComponent(font) + ":wght@400;700;800&display=swap";
    document.head.appendChild(link);
  }

  function done() {
    var app = el("bit-app");
    if (!busy) return;
    window.clearTimeout(timer);
    app.classList.add("leaving");
    timer = window.setTimeout(function () {
      app.hidden = true; app.classList.remove("leaving");
      el("bit-stage").textContent = ""; el("bit-back").removeAttribute("src"); el("bit-back").load();
      busy = false;
      next();
    }, 350);
  }

  function next() {
    if (busy || !waiting.length) return;
    busy = true;
    var one = waiting.shift(), rule = one.rule, app = el("bit-app"), stage = el("bit-stage"), back = el("bit-back");
    var file = choose(rule);
    var isVideo = /\.(mp4|webm|mov)(\?|$)/i.test(file);
    el("bit-card").classList.toggle("plain", !cfg.blur || !isVideo);
    el("bit-title").textContent = words(rule.title); el("bit-title").hidden = !rule.title;
    el("bit-words").hidden = !cfg.who && !(cfg.message && one.message);
    el("bit-who").hidden = !cfg.who;
    el("bit-name").textContent = one.name;
    el("bit-amount").textContent = one.amount.toLocaleString() + " " + cfg.word;
    el("bit-message").textContent = cfg.message ? one.message : "";
    stage.textContent = "";
    var media = document.createElement(isVideo ? "video" : "img");
    app.hidden = false;
    if (isVideo) {
      media.playsInline = true;
      media.volume = Math.max(0, Math.min(1, (rule.volume === undefined ? cfg.volume : rule.volume) / 100));
      media.addEventListener("ended", done);
      media.addEventListener("error", done);
      media.src = file;
      if (cfg.blur) { back.src = file; var behind = back.play(); if (behind) behind.catch(function () {}); }
      timer = window.setTimeout(done, cfg.longest * 1000);
    } else {
      media.alt = "";
      media.addEventListener("error", done);
      media.src = file;
      timer = window.setTimeout(done, cfg.picture * 1000);
    }
    stage.appendChild(media);
    if (isVideo) {
      var playing = media.play();
      // A browser that will not start sound by itself still shows the video.
      if (playing) playing.catch(function () { media.muted = true; var again = media.play(); if (again) again.catch(done); });
    }
  }

  var asking = Promise.resolve();          // cheers keep the order they came in, however long each look takes
  function cheer(event) {
    asking = asking.then(function () {
      return new Promise(function (done) {
        latest(function () {
          var amount = Math.floor(num(event.amount, 0)), rule = pick(amount);
          if (rule && waiting.length < MOST_WAITING) {
            var message = words(event.message).replace(CHEERMOTE, " ").replace(/\s+/g, " ").trim().slice(0, 400);
            waiting.push({ rule: rule, name: words(event.name) || "Anonymous", amount: amount, message: message });
            next();
          }
          done();
        });
      });
    });
  }

  window.addEventListener("onWidgetLoad", function (e) { load(e.detail || {}); });
  window.addEventListener("onEventReceived", function (e) {
    var detail = e.detail || {};
    if (detail.listener === "cheer-latest") cheer(detail.event || {});
  });
}());
