/* Copyright (c) 2026 Jordan Lee (https://ko-fi.com/journeyingjordan). Released under the MIT licence: this notice must be kept in copies and substantial portions of the code. See LICENSE. */
/* Draws an overlay that was designed in the app. The same code draws it in the editor, so what is arranged there is what
 * appears on stream. A design is only data: everything typed in it is shown as words, never read as markup. */
(function () {
  "use strict";
  var MOVING = /\.(mp4|webm)(\?|#|$)/i;
  var CSS = ".mo-canvas{position:absolute;overflow:hidden}.mo-piece{position:absolute;box-sizing:border-box;display:flex;overflow:hidden}" +
    ".mo-piece[hidden]{display:none}.mo-words{white-space:pre-wrap;overflow-wrap:break-word;line-height:1.15;max-width:100%}" +
    ".mo-piece img,.mo-piece video{width:100%;height:100%;display:block}.mo-list{list-style:none;margin:0;padding:0;width:100%;line-height:1.3}" +
    ".mo-list li{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.mo-track{position:relative;width:100%;height:100%;overflow:hidden}" +
    ".mo-fill{position:absolute;left:0;bottom:0;height:100%;width:100%;transform-origin:left bottom;transition:transform .6s ease}" +
    ".mo-label{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;white-space:nowrap}" +
    ".mo-in-fade{animation:mo-fade .45s ease}.mo-in-pop{animation:mo-pop .45s cubic-bezier(.2,1.4,.4,1)}.mo-in-slide-up{animation:mo-up .45s ease-out}" +
    ".mo-in-slide-left{animation:mo-left .45s ease-out}.mo-in-slide-right{animation:mo-right .45s ease-out}.mo-out{transition:opacity .35s ease;opacity:0!important}" +
    "@keyframes mo-fade{from{opacity:0}}@keyframes mo-pop{from{opacity:0;scale:.6}}@keyframes mo-up{from{opacity:0;translate:0 40%}}" +
    "@keyframes mo-left{from{opacity:0;translate:40% 0}}@keyframes mo-right{from{opacity:0;translate:-40% 0}}";

  function make(tag, className) { var node = document.createElement(tag); if (className) node.className = className; return node; }
  function num(v, fallback) { return typeof v === "number" && isFinite(v) ? v : fallback; }
  function fonts(list) {
    list.forEach(function (name) {
      var id = "mo-font-" + name.replace(/ /g, "-");
      if (document.getElementById(id)) return;
      var link = make("link");
      link.id = id; link.rel = "stylesheet"; link.href = "https://fonts.googleapis.com/css2?family=" + encodeURIComponent(name) + ":wght@400;700;800;900&display=swap";
      document.head.appendChild(link);
    });
  }

  // `{latest.follower}` and the like. In the editor, something with no value yet is shown by its name.
  function filler(live, event, editing) {
    return function (text) {
      return String(text === undefined ? "" : text).replace(/\{([a-z0-9._-]+)\}/gi, function (all, key) {
        var found = key.indexOf("event.") === 0 ? (event || {})[key.slice(6)] : (live.values || {})[key.toLowerCase()];
        if (found === undefined || found === null || found === "") return editing ? key.replace(/^(latest|event|stream|top)\./, "") : "";
        return typeof found === "number" ? found.toLocaleString() : String(found);
      });
    };
  }
  function amount(text) { var n = parseFloat(String(text).replace(/,/g, "")); return isFinite(n) ? n : 0; }

  function stage(root, design, options) {
    options = options || {};
    if (!document.getElementById("mo-style")) { var style = make("style"); style.id = "mo-style"; style.textContent = CSS; document.head.appendChild(style); }
    var canvas = make("div", "mo-canvas"), live = { values: {}, lists: {} }, pieces = [], began = Date.now(), tick = 0, event = null;
    root.appendChild(canvas);
    var used = [];
    (design.layers || []).forEach(function (layer, index) {
      var node = make("div", "mo-piece"), part = { layer: layer, node: node, since: began };
      node.style.zIndex = index + 1;
      node.setAttribute("data-id", layer.id);
      build(part);
      canvas.appendChild(node);
      pieces.push(part);
      if (layer.font && used.indexOf(layer.font) < 0) used.push(layer.font);
    });
    fonts(used.length ? used : ["Baloo 2"]);

    function build(part) {
      var l = part.layer, node = part.node;
      node.textContent = "";
      if (l.type === "text" || l.type === "timer") { part.words = make("div", "mo-words"); node.appendChild(part.words); }
      if (l.type === "media") {
        if (!l.src) { if (options.editor) { part.words = make("div", "mo-words"); part.words.textContent = "Choose a picture or video"; node.appendChild(part.words); } }
        else if (MOVING.test(l.src)) {
          part.media = make("video");
          part.media.muted = options.editor || l.muted === true || l.show === "always";
          part.media.loop = l.loop !== false; part.media.playsInline = true; part.media.src = l.src;
          part.media.volume = Math.max(0, Math.min(1, num(l.volume, 60) / 100));
          node.appendChild(part.media);
        } else { part.media = make("img"); part.media.alt = ""; part.media.src = l.src; node.appendChild(part.media); }
        if (part.media) part.media.style.objectFit = l.fit || "contain";
      }
      if (l.type === "bar") {
        var track = make("div", "mo-track");
        part.fill = make("div", "mo-fill"); part.label = make("div", "mo-label");
        track.appendChild(part.fill); track.appendChild(part.label); node.appendChild(track);
        track.style.background = l.track || "#2b2640";
        part.fill.style.background = l.fill || "#bf94ff";
      }
      if (l.type === "list") { part.list = make("ul", "mo-list"); node.appendChild(part.list); }
    }

    // Everything is placed as a share of the canvas, which is fitted into whatever box the source has.
    function resize() {
      var wide = root.clientWidth || design.w, high = root.clientHeight || design.h, scale = Math.min(wide / design.w, high / design.h);
      var w = design.w * scale, h = design.h * scale;
      canvas.style.width = w + "px"; canvas.style.height = h + "px";
      canvas.style.left = (wide - w) / 2 + "px"; canvas.style.top = (high - h) / 2 + "px";
      pieces.forEach(function (part) { place(part, h); });
    }
    function place(part, high) {
      var l = part.layer, s = part.node.style;
      high = high || parseFloat(canvas.style.height) || design.h;
      s.left = num(l.x, 10) + "%"; s.top = num(l.y, 10) + "%"; s.width = num(l.w, 40) + "%"; s.height = num(l.h, 15) + "%";
      s.transform = l.rot ? "rotate(" + l.rot + "deg)" : "";
      s.opacity = num(l.opacity, 100) / 100;
      s.fontSize = high * num(l.size, 6) / 100 + "px";
      s.fontFamily = '"' + (l.font || "Baloo 2") + '", "Segoe UI", sans-serif';
      s.fontWeight = num(l.weight, 700);
      s.color = l.color || "#fff";
      s.textAlign = l.align || "center";
      s.justifyContent = { left: "flex-start", right: "flex-end" }[l.align] || "center";
      s.alignItems = l.type === "media" || l.type === "bar" ? "stretch" : { top: "flex-start", bottom: "flex-end" }[l.valign] || "center";
      s.padding = l.pad ? high * l.pad / 100 + "px" : "0";
      var round = l.type === "shape" && l.shape === "circle" ? "50%" : high * num(l.radius, 0) / 1000 + "px";
      s.borderRadius = round;
      s.background = l.type === "shape" ? l.fill || "#bf94ff" : l.type !== "bar" && l.back ? l.back : "transparent";
      s.border = l.border ? high * l.border / 1000 + "px solid " + (l.borderColor || "#bf94ff") : "none";
      var shadow = l.shadow === "none" ? "none" : l.shadow === "outline" ? "-.05em 0 #000,.05em 0 #000,0 -.05em #000,0 .05em #000" : "0 .06em .18em rgba(0,0,0,.75)";
      s.textShadow = l.type === "shape" || l.type === "media" ? "none" : shadow;
    }

    function clock(l, since) {
      var two = function (n) { return (n < 10 ? "0" : "") + n; };
      if (l.mode === "clock") { var now = new Date(); return two(now.getHours()) + ":" + two(now.getMinutes()); }
      var gone = (Date.now() - since) / 1000;
      var left = l.mode === "countup" ? Math.floor(gone) : Math.max(0, Math.ceil(num(l.minutes, 5) * 60 - gone));
      if (l.mode !== "countup" && !left && l.done) return l.done;
      var h = Math.floor(left / 3600), m = Math.floor(left / 60) % 60;
      return (h ? h + ":" + two(m) : m) + ":" + two(left % 60);
    }

    function draw(part) {
      var l = part.layer, say = filler(live, part.layer.show !== "always" ? event : null, options.editor);
      if (l.type === "text") part.words.textContent = say(l.text === undefined ? "Your words here" : l.text);
      if (l.type === "timer") part.words.textContent = (l.label ? say(l.label) + " " : "") + clock(l, part.since);
      if (l.type === "bar") {
        var value = amount(filler(live, event, false)(l.value || "{stream.bits}")), of = amount(filler(live, event, false)(l.of || "{goal.bits.target}")) || num(l.target, 100);
        var share = Math.max(0, Math.min(1, of ? value / of : 0));
        if (options.editor && !value) share = 0.6;
        part.fill.style.transform = l.up ? "scaleY(" + share + ")" : "scaleX(" + share + ")";
        // Its own three are put in first, or they would be taken for live values that are not there.
        part.label.textContent = say(String(l.label || "").replace("{percent}", Math.round(share * 100) + "%").replace("{value}", value.toLocaleString()).replace("{target}", of.toLocaleString()));
      }
      if (l.type === "list") {
        var rows = ((live.lists || {})[l.source || "follows"] || []).slice(0, num(l.count, 5));
        if (options.editor && !rows.length) rows = [{ name: "Mossy", amount: 500 }, { name: "Pip", amount: 250 }, { name: "Bramble", amount: 100 }].slice(0, num(l.count, 5));
        part.list.textContent = "";
        rows.forEach(function (row) {
          var li = make("li");
          li.textContent = (l.item || "{name}").replace("{name}", row.name).replace("{amount}", typeof row.amount === "number" ? row.amount.toLocaleString() : row.amount);
          part.list.appendChild(li);
        });
        if (!rows.length && l.empty) { var none = make("li"); none.textContent = say(l.empty); part.list.appendChild(none); }
      }
    }
    function drawAll() { pieces.forEach(draw); }

    // ---- pieces that come and go -------------------------------------------------------------------------------------
    var waiting = [], showing = false, timer = 0, release = null, sounds = [], turn = 0;
    function enter(part) {
      part.node.hidden = false;
      part.node.classList.remove("mo-out", "mo-in-fade", "mo-in-pop", "mo-in-slide-up", "mo-in-slide-left", "mo-in-slide-right");
      void part.node.offsetWidth;
      if (part.layer.anim !== "none") part.node.classList.add("mo-in-" + (part.layer.anim || "fade"));
      part.since = Date.now();
      draw(part);
      if (part.media && part.media.tagName === "VIDEO") { part.media.currentTime = 0; var p = part.media.play(); if (p) p.catch(function () {}); }
      if (part.layer.sound && !options.editor) {
        var audio = new Audio(part.layer.sound);
        audio.volume = Math.max(0, Math.min(1, num(part.layer.volume, 60) / 100));
        var said = audio.play(); if (said) said.catch(function () {});
        sounds.push(audio);
      }
    }
    function leave(parts) {
      var mine = turn;
      parts.forEach(function (part) { part.node.classList.add("mo-out"); });
      timer = window.setTimeout(function () {
        if (turn !== mine) return;
        parts.forEach(function (part) { part.node.hidden = true; if (part.media && part.media.pause) part.media.pause(); });
        sounds.forEach(function (a) { a.pause(); }); sounds = [];
        if (release) { release(); release = null; }
        showing = false;
        next();
      }, 380);
    }
    function next() {
      if (showing || !waiting.length) return;
      showing = true;
      var one = waiting.shift(), mine = ++turn;
      function begin() {
        if (turn !== mine) return;
        event = one.event;
        var longest = 0;
        one.parts.forEach(function (part) { enter(part); longest = Math.max(longest, num(part.layer.seconds, 6)); });
        timer = window.setTimeout(function () { leave(one.parts); }, longest * 1000);
      }
      if (!window.StreamTurn || options.editor) return begin();
      var loud = one.parts.some(function (p) { return p.layer.sound || (p.media && p.media.tagName === "VIDEO" && !p.media.muted); });
      release = window.StreamTurn(loud ? "alerts" : "silent", [one.what, one.event.name, one.event.amount, one.event.message].join("|"), function () { window.setTimeout(begin, 0); });
    }
    // Something happened: whatever is set to appear for it does.
    function happen(what, detail) {
      var parts = pieces.filter(function (part) {
        var l = part.layer;
        if ((l.show || "always") !== what || (detail.amount || 0) < num(l.least, 0)) return false;
        return what !== "command" || String(detail.message || "").trim().toLowerCase() === String(l.word || "").trim().toLowerCase() && !!l.word;
      });
      if (!parts.length || waiting.length >= 20) return;
      waiting.push({ what: what, parts: parts, event: detail });
      next();
    }
    function stop() {
      turn += 1; waiting = []; showing = false;
      window.clearTimeout(timer);
      sounds.forEach(function (a) { a.pause(); }); sounds = [];
      pieces.forEach(function (part) { if (part.layer.show && part.layer.show !== "always") { part.node.hidden = true; if (part.media && part.media.pause) part.media.pause(); } });
      if (release) { release(); release = null; }
    }

    pieces.forEach(function (part) {
      if (!options.editor && part.layer.show && part.layer.show !== "always") part.node.hidden = true;
      else if (part.media && part.media.tagName === "VIDEO") { var p = part.media.play(); if (p) p.catch(function () {}); }
    });
    resize();
    drawAll();
    if (pieces.some(function (p) { return p.layer.type === "timer"; })) tick = window.setInterval(function () { pieces.forEach(function (p) { if (p.layer.type === "timer") draw(p); }); }, 250);

    return {
      canvas: canvas, pieces: pieces, resize: resize, happen: happen, stop: stop,
      update: function (now) { if (now && now.values) { live = now; drawAll(); } },
      redraw: function (part) { place(part); draw(part); },
      destroy: function () { stop(); window.clearInterval(tick); canvas.remove(); }
    };
  }

  window.StreamPieces = { stage: stage };

  // ---- as an overlay on stream -------------------------------------------------------------------------------------
  var root = document.getElementById("mo-root");
  if (!root) return;                                   // the editor loads this for `stage` alone
  var shown = null;
  var KINDS = { "follower-latest": "follow", "cheer-latest": "cheer", "tip-latest": "tip", "raid-latest": "raid", "redemption-latest": "redemption" };
  window.addEventListener("onWidgetLoad", function (e) {
    var f = (e.detail || {}).fieldData || {}, design = { w: 1920, h: 1080, layers: [] };
    try { if (f.design) design = JSON.parse(f.design); } catch (error) { /* an unreadable design shows nothing */ }
    if (shown) shown.destroy();
    shown = stage(root, design, {});
    shown.update(f.live);
  });
  window.addEventListener("resize", function () { if (shown) shown.resize(); });
  window.addEventListener("onEventReceived", function (e) {
    var d = e.detail || {}, ev = d.event || {};
    if (!shown) return;
    if (d.listener === "values") return shown.update(ev);
    if (d.listener === "stream-stop") return shown.stop();
    var what = KINDS[d.listener];
    if (d.listener === "subscriber-latest") {
      if (ev.isCommunityGift) return;
      what = ev.gifted ? "gift" : "sub";
      if (ev.gifted) ev = { name: ev.sender || ev.name, amount: ev.bulkGifted ? ev.amount : 1, message: ev.message };
    }
    if (what) return shown.happen(what, { name: ev.name || "", amount: ev.amount || 0, message: ev.message || ev.item || "" });
    if (d.listener === "message") {
      var data = ev.data || {}, badges = (data.badges || []).map(function (b) { return b.type; });
      if (badges.indexOf("broadcaster") >= 0 || badges.indexOf("moderator") >= 0) shown.happen("command", { name: data.displayName || data.nick || "", message: data.text || "" });
    }
  });
}());
