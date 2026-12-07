/* Copyright (c) 2026 Jordan Lee (https://ko-fi.com/journeyingjordan). Released under the MIT licence: this notice must be kept in copies and substantial portions of the code. See LICENSE. */
/* Bit Alerts: each amount of bits has a folder of videos and pictures. A cheer of that amount plays one of them, picked at
 * random by the app, filling the browser source with who cheered and what they wrote.
 * One plays at a time. An amount with nothing in its folder shows nothing. */
(function () {
  "use strict";

  var MOST_WAITING = 20;
  // Cheer words are how the bits are written in a message, not something to read.
  var CHEERMOTE = /(^|\s)(cheer|biblethump|cheerwhal|corgo|uni|showlove|party|seemsgood|pride|kappa|frankerz|heyguys|dansgame|elegiggle|trihard|kreygasm|4head|swiftrage|notlikethis|failfish|vohiyo|pjsalt|mrdestructoid|bday|ripcheer|shamrock|bitboss|streamlabs|muxy|holidaycheer|goal|anon)\d+(?=\s|$)/gi;
  var cfg = {}, rules = [], waiting = [], busy = false, timer = null, preview = false;

  function el(id) { return document.getElementById(id); }
  function num(v, fallback) { var n = parseFloat(v); return isNaN(n) ? fallback : n; }
  function words(v) { return String(v === undefined || v === null ? "" : v); }

  // The app picks which video each cheer plays. Only the preview on the dashboard has nobody to pick for it.
  function standIn(amount) {
    var ready = rules.filter(function (r) { return r.videos && r.videos.length && (r.more ? amount >= r.amount : r.amount === amount); });
    ready.sort(function (a, b) { return (a.more ? 1 : 0) - (b.more ? 1 : 0) || b.amount - a.amount; });
    return ready.length ? { media: ready[0].videos[0], title: ready[0].title, volume: ready[0].volume } : null;
  }

  function load(detail) {
    var f = detail.fieldData || {};
    rules = f.rules || [];
    preview = !!(window.__streamMachine && window.__streamMachine.preview);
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
    var one = waiting.shift(), rule = one.alert, app = el("bit-app"), stage = el("bit-stage"), back = el("bit-back");
    var file = words(rule.media);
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

  function cheer(event) {
    var amount = Math.floor(num(event.amount, 0)), alert = event.alert || (preview ? standIn(amount) : null);
    if (!alert || !alert.media || waiting.length >= MOST_WAITING) return;
    var message = words(event.message).replace(CHEERMOTE, " ").replace(/\s+/g, " ").trim().slice(0, 400);
    waiting.push({ alert: alert, name: words(event.name) || "Anonymous", amount: amount, message: message });
    next();
  }

  window.addEventListener("onWidgetLoad", function (e) { load(e.detail || {}); });
  window.addEventListener("onEventReceived", function (e) {
    var detail = e.detail || {};
    if (detail.listener === "cheer-latest") cheer(detail.event || {});
  });
}());
