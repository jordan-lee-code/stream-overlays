/* Copyright (c) 2026 Jordan Lee (https://ko-fi.com/journeyingjordan). Released under the MIT licence: this notice must be kept in copies and substantial portions of the code. See LICENSE. */
/* Choosing the part of a video or sound that plays: a timeline of its frames, or of how loud it is, with a handle at each
 * end of the clip, a playhead to scrub with, and the clip played round and round to try it. Only the start and stop are kept. */
(function () {
  "use strict";
  var SHORTEST = 0.5, FRAMES = 12, HIGH = 64;

  function clock(seconds) {
    var m = Math.floor(seconds / 60), rest = (seconds - m * 60).toFixed(1);
    return m + ":" + (rest < 10 ? "0" : "") + rest;
  }

  // `what` is { name, url, kept: {start, end}, step, done }.
  window.StreamTrim = function (ui, what) {
    var el = ui.el, button = ui.button, api = ui.api;
    var length = 0, from = 0, to = 0, looping = false, raf = 0, closed = false;
    var sound = /\.(mp3|wav|ogg|m4a)$/i.test(what.name);
    var video = el("video", { src: what.url, preload: "auto", playsinline: "playsinline", style: "width:100%;max-height:42vh;background:#000;border-radius:8px;cursor:pointer" });
    video.untrimmed = true;                                   // the whole of it, however it was trimmed before
    if (sound) video.style.display = "none";
    var strip = el("canvas", { width: 960, height: HIGH, style: "position:absolute;inset:0;width:100%;height:100%;display:block" });
    function layer(style) { return el("div", { style: "position:absolute;top:0;bottom:0;" + style }); }
    var before = layer("left:0;background:rgba(0,0,0,.68)"), beyond = layer("right:0;background:rgba(0,0,0,.68)");
    var chosen = layer("border-top:3px solid var(--accent,#bf94ff);border-bottom:3px solid var(--accent,#bf94ff);pointer-events:none");
    var head = layer("width:2px;margin-left:-1px;background:#fff;box-shadow:0 0 4px #000;pointer-events:none");
    function handle(label) {
      return el("div", { role: "slider", tabindex: "0", "aria-label": label,
        style: "position:absolute;top:-4px;bottom:-4px;width:14px;margin-left:-7px;border-radius:5px;background:var(--accent,#bf94ff);cursor:ew-resize;box-shadow:0 0 6px #000;z-index:2;touch-action:none" });
    }
    var left = handle("Start of the clip"), right = handle("End of the clip");
    var line = el("div", { "class": "trim-line", style: "position:relative;height:" + HIGH + "px;margin:10px 8px;background:#14101f;border-radius:6px;cursor:pointer;user-select:none;touch-action:none" },
      [strip, before, beyond, chosen, head, left, right]);
    var times = el("p", { "class": "soft" });
    var playing = button("Play the clip", toggle);

    function percent(t) { return (length ? 100 * t / length : 0) + "%"; }
    function draw() {
      left.style.left = percent(from); right.style.left = percent(to);
      before.style.width = percent(from); beyond.style.width = percent(length - to);
      chosen.style.left = percent(from); chosen.style.width = percent(to - from);
      head.style.left = percent(video.currentTime || 0);
      [[left, from], [right, to]].forEach(function (p) { p[0].setAttribute("aria-valuemin", "0"); p[0].setAttribute("aria-valuemax", String(length)); p[0].setAttribute("aria-valuenow", p[1].toFixed(1)); p[0].setAttribute("aria-valuetext", clock(p[1])); });
      times.textContent = "From " + clock(from) + " to " + clock(to) + ": a clip of " + (to - from).toFixed(1) + " seconds, out of " + length.toFixed(1) + ". Now at " + clock(video.currentTime || 0) + ".";
    }
    function seek(t) { video.currentTime = Math.max(0, Math.min(length, t)); draw(); }
    // The clip goes round and round while it is being watched.
    function follow() {
      if (closed) return;
      if (looping && (video.currentTime >= to - 0.02 || video.ended)) { video.currentTime = from; var again = video.play(); if (again) again.catch(function () {}); }
      draw();
      if (!video.paused) raf = window.requestAnimationFrame(follow);
    }
    function pause() { looping = false; video.pause(); window.cancelAnimationFrame(raf); playing.textContent = "Play the clip"; }
    function toggle() {
      if (looping) return pause();
      looping = true; playing.textContent = "Pause";
      if (video.currentTime < from || video.currentTime >= to - 0.05) video.currentTime = from;
      var started = video.play();
      if (started) started.catch(function () {});
      raf = window.requestAnimationFrame(follow);
    }
    function setFrom(t) { from = Math.max(0, Math.min(t, to - SHORTEST)); pause(); seek(from); }
    function setTo(t) { to = Math.min(length, Math.max(t, from + SHORTEST)); pause(); seek(to); }

    function at(e) { var box = line.getBoundingClientRect(); return Math.max(0, Math.min(1, (e.clientX - box.left) / box.width)) * length; }
    line.addEventListener("pointerdown", function (e) {
      e.preventDefault();
      var move = e.target === left ? setFrom : e.target === right ? setTo : function (t) { pause(); seek(t); };
      move(at(e));
      function moved(ev) { move(at(ev)); }
      function up() { window.removeEventListener("pointermove", moved); window.removeEventListener("pointerup", up); }
      window.addEventListener("pointermove", moved); window.addEventListener("pointerup", up);
    });
    [[left, function () { return from; }, setFrom], [right, function () { return to; }, setTo]].forEach(function (p) {
      p[0].addEventListener("keydown", function (e) {
        var step = (e.shiftKey ? 1 : 0.1) * (e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0);
        if (step) { e.preventDefault(); p[2](p[1]() + step); }
      });
    });
    video.addEventListener("click", toggle);
    video.addEventListener("seeked", draw);

    // The frames along the timeline, taken one after another from a second copy so the preview is not disturbed.
    function frames() {
      var source = document.createElement("video"), paint = strip.getContext("2d"), n = 0, wide = strip.width / FRAMES;
      source.untrimmed = true; source.muted = true; source.preload = "auto"; source.src = what.url;
      source.addEventListener("loadeddata", function () { source.currentTime = length / (FRAMES * 2); });
      source.addEventListener("seeked", function () {
        if (closed) return;
        var scale = Math.max(wide / source.videoWidth, HIGH / source.videoHeight), w = source.videoWidth * scale, h = source.videoHeight * scale;
        paint.save(); paint.beginPath(); paint.rect(n * wide, 0, wide, HIGH); paint.clip();
        paint.drawImage(source, n * wide + (wide - w) / 2, (HIGH - h) / 2, w, h); paint.restore();
        n += 1;
        strip.setAttribute("data-frames", String(n));
        if (n < FRAMES) source.currentTime = length * (n + 0.5) / FRAMES; else { source.removeAttribute("src"); source.load(); }
      });
    }

    // A sound is drawn as how loud it is along its length.
    function wave() {
      var Context = window.AudioContext || window.webkitAudioContext;
      if (!Context) return;
      var context = new Context();
      fetch(what.url).then(function (r) { return r.arrayBuffer(); }).then(function (bytes) { return context.decodeAudioData(bytes); }).then(function (buffer) {
        var paint = strip.getContext("2d"), data = buffer.getChannelData(0), per = Math.max(1, Math.floor(data.length / strip.width));
        paint.fillStyle = getComputedStyle(document.documentElement).getPropertyValue("--accent") || "#bf94ff";
        for (var x = 0; x < strip.width; x++) {
          var peak = 0;
          for (var i = x * per; i < Math.min(data.length, (x + 1) * per); i += 8) peak = Math.max(peak, Math.abs(data[i]));
          var tall = Math.max(1, peak * (HIGH - 4));
          paint.fillRect(x, (HIGH - tall) / 2, 1, tall);
        }
        strip.setAttribute("data-wave", "drawn");
      }).catch(function () {}).then(function () { context.close(); });
    }

    video.addEventListener("loadedmetadata", function () {
      if (!isFinite(video.duration) || !video.duration) { times.textContent = "This file does not say how long it is, so it cannot be trimmed here."; return; }
      length = video.duration;
      from = Math.min((what.kept || {}).start || 0, Math.max(0, length - SHORTEST));
      to = (what.kept || {}).end ? Math.min(what.kept.end, length) : length;
      seek(from);
      if (sound) wave(); else frames();
    });

    function key(e) { if (e.key === "Escape") close(); }
    function close() {
      closed = true; pause(); video.removeAttribute("src"); video.load(); shade.remove(); document.removeEventListener("keydown", key);
      if (what.done) what.done();
    }
    function keep(start, end) {
      api("media/trim", { url: what.url, start: start, end: end }).then(function () {
        if (window.StreamClips) window.StreamClips.load();
        if (start || end) return offerCut(start, end);
        ui.toast("All of it will play."); close();
      }).catch(ui.failed);
    }
    // Having chosen a part, ask whether the file itself should become that part.
    function offerCut(start, end) {
      pause();
      api("media/cutter").then(function (cutter) {
        var said = el("p", { "class": "soft" }), buttons = el("div", { "class": "row" });
        panel.textContent = "";
        panel.appendChild(el("h2", { text: "Store the trimmed version?" }));
        panel.appendChild(el("p", { text: "The clip is saved either way. Cutting the file as well makes it smaller and lighter to play. The whole original is moved to a hidden .originals folder in your files folder, not deleted." }));
        panel.appendChild(said);
        panel.appendChild(buttons);
        function later() { ui.toast("Trimmed."); close(); }
        function draw(c) {
          buttons.textContent = "";
          if (c.ready) buttons.appendChild(button("Yes, cut the file", function () {
            said.textContent = "Cutting. A long video can take a little while...";
            buttons.textContent = "";
            api("media/cut", { url: what.url, start: start, end: end }).then(function () {
              if (window.StreamClips) window.StreamClips.load();
              ui.toast("Stored trimmed."); close();
            }).catch(function (e) { said.textContent = ""; ui.failed(e); draw(c); });
          }, "primary"));
          else if (c.state) { said.textContent = "Downloading FFmpeg... " + Math.round(100 * c.done / (c.total || 1)) + "%"; window.setTimeout(function () { if (!closed) api("media/cutter").then(draw).catch(ui.failed); }, 800); }
          else if (c.offered && !ui.state().remote) { said.textContent = c.problem || "Cutting needs FFmpeg, which this computer does not have."; buttons.appendChild(button("Download FFmpeg (" + c.offered + " MB)", function () { api("media/cutter", {}).then(draw).catch(ui.failed); })); }
          else said.textContent = "Cutting needs FFmpeg, which this computer does not have.";
          buttons.appendChild(button("No, keep the whole file", later, c.ready ? "" : "primary"));
        }
        draw(cutter);
      }).catch(function () { ui.toast("Trimmed."); close(); });
    }
    var panel = el("div", { "class": "picker card", role: "dialog", "aria-modal": "true", "aria-label": "Trim " + what.name, style: "width:min(760px, 94vw);overflow:auto" }, [
      el("h2", { text: "Trim " + what.name + (what.step || "") }),
      el("p", { "class": "soft", text: "Drag the two handles to the start and end of the part you want, and click along the timeline to look. Your file is not changed." }),
      video, line, times,
      el("div", { "class": "row" }, [playing, button("Start here", function () { setFrom(video.currentTime); }), button("End here", function () { setTo(video.currentTime); })]),
      el("div", { "class": "row", style: "margin-top:10px" }, [
        button("Save the clip", function () { keep(+from.toFixed(2), to >= length - 0.05 ? 0 : +to.toFixed(2)); }, "primary"),
        button("Use all of it", function () { keep(0, 0); }), button("Cancel", close)])]);
    var shade = el("div", { "class": "shade" }, [panel]);
    document.body.appendChild(shade);
    document.addEventListener("keydown", key);
  };
}());
