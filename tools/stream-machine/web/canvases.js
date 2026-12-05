/* Copyright (c) 2026 Jordan Lee (https://ko-fi.com/journeyingjordan). Released under the MIT licence: this notice must be kept in copies and substantial portions of the code. See LICENSE. */
/* The canvas editor: its size, the overlays on it, and a picture of it where they can be dragged about and resized. */
(function () {
  "use strict";
  var SIZES = [["1920x1080", "1080p (1920 x 1080)"], ["2560x1440", "1440p (2560 x 1440)"], ["1280x720", "720p (1280 x 720)"], ["3840x2160", "4K (3840 x 2160)"], ["1080x1920", "Tall 1080p (1080 x 1920)"], ["", "Another size"]];

  function canvasView(ui, id) {
    var el = ui.el, button = ui.button, api = ui.api, view = ui.view;
    api("canvases/" + encodeURIComponent(id)).then(function (d) { if (ui.here("canvas:" + id)) edit(d.canvas, d.url); }).catch(ui.failed);

    function edit(canvas, address) {
      var saved = JSON.stringify(canvas), draft = JSON.parse(saved), boxes = {}, chosen = null, scale = 1, watcher;
      var remote = ui.state().remote;
      function names() { var out = {}; ui.state().overlays.forEach(function (o) { out[o.id] = o; }); return out; }
      function number(value, label, change) {
        var box = el("input", { type: "number", value: value, "aria-label": label, style: "width:85px" });
        box.addEventListener("change", function () { var n = parseInt(box.value, 10); if (!isNaN(n)) change(n); });
        return box;
      }
      var name = el("input", { "class": "name", type: "text", value: draft.name, maxlength: "60", "aria-label": "Canvas name" });
      name.addEventListener("input", function () { draft.name = name.value; mark(); });
      var save = button("Save the canvas", function () {
        api("canvases/" + id, { name: draft.name, width: draft.width, height: draft.height, items: draft.items }).then(function (r) {
          saved = JSON.stringify(r.canvas); draft = JSON.parse(saved); name.value = draft.name; mark(); ui.toast("Saved. Open sources have moved to match."); return ui.load();
        }).catch(ui.failed);
      }, "primary");
      var discard = button("Discard changes", function () { draft = JSON.parse(saved); name.value = draft.name; sizes(); all(); });
      function mark() { var same = JSON.stringify(draft) === saved; save.disabled = same; discard.disabled = same; }
      var url = el("input", { "class": "url", type: "text", readonly: "readonly", value: address, "aria-label": "Browser source address", onfocus: function () { url.select(); } });

      view.appendChild(el("div", { "class": "top" }, [
        el("div", { "class": "row" }, [name, save, discard, el("span", { "class": "grow" }), button("Remove canvas", function () {
          if (!window.confirm("Remove " + draft.name + "? The overlays on it stay.")) return;
          api("canvases/" + id, undefined, "DELETE").then(function () { saved = JSON.stringify(draft); mark(); return ui.load().then(function () { ui.go("add"); }); }).catch(ui.failed);
        }, "danger")]),
        remote ? null : el("div", { "class": "row", style: "margin-top:8px" }, [el("span", { text: "Browser source:" }), url, button("Copy", function () { ui.copyText(address); }),
          button("Add to OBS", function () { if (!save.disabled) return ui.toast("Save the canvas first.", true); ui.addToObs(id, draft.width, draft.height); })]),
        remote ? null : el("p", { "class": "soft", text: "To show this canvas in more scenes, switch OBS to each and press Add to OBS again, or use OBS's Add Existing. It is then one source, and runs once." })]));

      var sizeHost = el("div", { "class": "row" });
      function sizes() {
        sizeHost.textContent = "";
        var now = draft.width + "x" + draft.height, known = SIZES.some(function (s) { return s[0] === now; });
        var pick = el("select", { "aria-label": "Canvas size" }, SIZES.map(function (s) { return el("option", { value: s[0], text: s[1], selected: s[0] === (known ? now : "") }); }));
        pick.addEventListener("change", function () { if (!pick.value) return; var p = pick.value.split("x"); draft.width = +p[0]; draft.height = +p[1]; sizes(); all(); });
        [el("span", { text: "Size" }), pick, number(draft.width, "Canvas width in pixels", function (n) { draft.width = n; sizes(); all(); }), el("span", { text: "x" }),
          number(draft.height, "Canvas height in pixels", function (n) { draft.height = n; sizes(); all(); })].forEach(function (c) { sizeHost.appendChild(c); });
      }
      view.appendChild(sizeHost);

      var adding = el("select", { "aria-label": "Overlay to add" });
      function choices() {
        var s = ui.state(), on = {}, taken = {};
        draft.items.forEach(function (i) { on[i.overlay] = true; });
        s.overlays.forEach(function (o) { if (on[o.id]) taken[o.name.toLowerCase()] = true; });
        adding.textContent = "";
        var mine = s.overlays.filter(function (o) { return !on[o.id] && !taken[o.name.toLowerCase()]; });
        if (mine.length) adding.appendChild(el("optgroup", { label: "Overlays you have" }, mine.map(function (o) { return el("option", { value: "have:" + o.id, text: o.name }); })));
        // One you already have by the usual name is used again, not made a second time.
        var fresh = s.library.filter(function (l) { return !s.overlays.some(function (o) { return o.overlay === l.name && o.name === l.title; }); });
        adding.appendChild(el("optgroup", { label: "A new one" }, fresh.map(function (l) { return el("option", { value: "new:" + l.name, text: l.title }); })));
      }
      function place(ident) {
        var w = Math.min(640, draft.width), h = Math.min(360, draft.height), step = (draft.items.length % 8) * 30;
        draft.items.push({ overlay: ident, x: step, y: step, w: w, h: h });
        chosen = ident; all();
      }
      view.appendChild(el("div", { "class": "row", style: "margin-top:8px" }, [adding, button("Add to the canvas", function () {
        var parts = adding.value.split(":");
        if (parts[0] === "have") return place(parts[1]);
        if (parts[0] === "new") api("overlays", { overlay: parts[1] }).then(function (made) {
          return ui.dress(made.id).catch(function () { ui.toast("Added, though the default theme could not be put on it.", true); }).then(ui.load).then(function () { place(made.id); });
        }).catch(ui.failed);
      })]));

      var board = el("div", { "class": "board" }), holder = el("div", { "class": "holder" }, [board]), stage = el("div", { "class": "stage", style: "margin-top:12px" }, [holder]);
      var list = el("div");
      view.appendChild(stage);
      view.appendChild(el("p", { "class": "soft", text: "Drag an overlay to move it, or its corner to resize it. Arrow keys move the chosen one a pixel, or ten with Shift. Overlays lower in the list sit in front." }));
      view.appendChild(list);

      function position() {
        scale = Math.min(1, Math.max(200, stage.clientWidth - 24) / draft.width, Math.max(240, window.innerHeight - 380) / draft.height);
        board.style.width = draft.width + "px"; board.style.height = draft.height + "px"; board.style.transform = "scale(" + scale + ")";
        board.style.setProperty("--k", String(1 / scale));
        holder.style.width = draft.width * scale + "px"; holder.style.height = draft.height * scale + "px";
        draft.items.forEach(function (item, depth) {
          var box = boxes[item.overlay];
          if (!box) return;
          box.style.left = item.x + "px"; box.style.top = item.y + "px"; box.style.width = item.w + "px"; box.style.height = item.h + "px"; box.style.zIndex = String(depth + 1);
          box.classList.toggle("chosen", item.overlay === chosen);
        });
      }
      function drag(box, item, resizing, e) {
        e.preventDefault();
        var fromX = e.clientX, fromY = e.clientY, was = { x: item.x, y: item.y, w: item.w, h: item.h };
        box.setPointerCapture(e.pointerId);
        function move(m) {
          var dx = Math.round((m.clientX - fromX) / scale), dy = Math.round((m.clientY - fromY) / scale);
          if (resizing) { item.w = Math.max(20, Math.min(7680, was.w + dx)); item.h = Math.max(20, Math.min(7680, was.h + dy)); }
          else { item.x = Math.max(-7680, Math.min(7680, was.x + dx)); item.y = Math.max(-7680, Math.min(7680, was.y + dy)); }
          position(); mark();
        }
        function done() { box.removeEventListener("pointermove", move); box.removeEventListener("pointerup", done); rows(); }
        box.addEventListener("pointermove", move); box.addEventListener("pointerup", done);
      }
      function draw() {
        var known = names(), wanted = {};
        draft.items.forEach(function (item) {
          wanted[item.overlay] = true;
          if (boxes[item.overlay]) return;
          var label = (known[item.overlay] || {}).name || item.overlay;
          var grip = el("span", { "class": "grip", "aria-hidden": "true" });
          var box = el("div", { "class": "placed", tabindex: "0", role: "group", "aria-label": label }, [
            el("iframe", { title: "Preview of " + label, src: "/o/" + encodeURIComponent(item.overlay) + "?preview=1&own=1", tabindex: "-1" }), el("span", { "class": "tag", text: label }), grip]);
          function mine() { return draft.items.filter(function (i) { return i.overlay === item.overlay; })[0]; }
          box.addEventListener("pointerdown", function (e) { chosen = item.overlay; position(); drag(box, mine(), e.target === grip, e); box.focus(); });
          box.addEventListener("keydown", function (e) {
            var by = e.shiftKey ? 10 : 1, to = { ArrowLeft: [-by, 0], ArrowRight: [by, 0], ArrowUp: [0, -by], ArrowDown: [0, by] }[e.key];
            if (!to) return;
            e.preventDefault(); chosen = item.overlay; mine().x += to[0]; mine().y += to[1]; position(); rows(); mark();
          });
          boxes[item.overlay] = box; board.appendChild(box);
        });
        Object.keys(boxes).forEach(function (k) { if (!wanted[k]) { boxes[k].remove(); delete boxes[k]; } });
      }
      function rows() {
        var known = names();
        list.textContent = "";
        if (!draft.items.length) list.appendChild(el("p", { "class": "soft", text: "Nothing on it yet." }));
        draft.items.forEach(function (item, depth) {
          function set(key) { return function (n) { item[key] = n; position(); mark(); }; }
          function shift(by) { draft.items.splice(depth, 1); draft.items.splice(depth + by, 0, item); all(); }
          var back = button("Back", function () { shift(-1); }), front = button("Forward", function () { shift(1); });
          back.disabled = depth === 0; front.disabled = depth === draft.items.length - 1;
          list.appendChild(el("div", { "class": "row", style: "margin-top:6px" }, [el("strong", { "class": "grow", text: (known[item.overlay] || {}).name || item.overlay }),
            el("span", { text: "Left" }), number(item.x, "Left", set("x")), el("span", { text: "Top" }), number(item.y, "Top", set("y")),
            el("span", { text: "Width" }), number(item.w, "Width", set("w")), el("span", { text: "Height" }), number(item.h, "Height", set("h")),
            button("Fill", function () { item.x = 0; item.y = 0; item.w = draft.width; item.h = draft.height; all(); }), back, front,
            button("Settings", function () { ui.go("overlay", item.overlay); }),
            button("Take off", function () { draft.items.splice(depth, 1); all(); }, "danger")]));
        });
      }
      function all() { choices(); draw(); position(); rows(); mark(); }
      sizes(); all();
      if (window.ResizeObserver) { watcher = new ResizeObserver(function () { if (!stage.isConnected) return watcher.disconnect(); position(); }); watcher.observe(stage); }
      ui.leaving(function () { return save.disabled || window.confirm("Leave without saving this canvas?"); });
    }
  }

  window.StreamCanvas = canvasView;
}());
