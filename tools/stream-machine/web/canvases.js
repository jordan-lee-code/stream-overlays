/* Copyright (c) 2026 Jordan Lee (https://ko-fi.com/journeyingjordan). Released under the MIT licence: this notice must be kept in copies and substantial portions of the code. See LICENSE. */
/* The canvas editor: its size, the overlays on it, and a picture of it where they can be dragged about and resized. */
(function () {
  "use strict";
  var SIZES = [["1920x1080", "1080p (1920 x 1080)"], ["2560x1440", "1440p (2560 x 1440)"], ["1280x720", "720p (1280 x 720)"], ["3840x2160", "4K (3840 x 2160)"], ["1080x1920", "Tall 1080p (1080 x 1920)"], ["", "Another size"]];

  // Zooms offered, and how near in screen pixels something has to come to a line to jump to it.
  var ZOOMS = [0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4], REACH = 8;

  /* Where one side of a dragged overlay should land, along one axis. `edges` are the places on it that may line up (its
   * start, middle and end, or only its end while resizing), `lines` the places they can line up with. The nearest pair
   * within reach wins. With none, a grid moves the first edge to its nearest step. */
  function snap(edges, lines, reach, grid) {
    var best = null;
    edges.forEach(function (edge) {
      lines.forEach(function (line) {
        var by = line - edge;
        if (Math.abs(by) <= reach && (!best || Math.abs(by) < Math.abs(best.by))) best = { by: by, line: line };
      });
    });
    if (best) return best;
    return { by: grid ? Math.round(edges[0] / grid) * grid - edges[0] : 0, line: null };
  }
  function kept(key, usual) { var v = window.localStorage.getItem("stream-machine-canvas-" + key); return v === null ? usual : v; }
  function keep(key, value) { window.localStorage.setItem("stream-machine-canvas-" + key, value); }

  function canvasView(ui, id) {
    var el = ui.el, button = ui.button, api = ui.api, view = ui.view;
    api("canvases/" + encodeURIComponent(id)).then(function (d) { if (ui.here("canvas:" + id)) edit(d.canvas, d.url); }).catch(ui.failed);

    function edit(canvas, address) {
      var saved = JSON.stringify(canvas), draft = JSON.parse(saved), boxes = {}, chosen = null, scale = 1, watcher;
      var zoom = 0, snapping = kept("snap", "on") === "on", grid = parseInt(kept("grid", "0"), 10) || 0;      // a zoom of 0 fits the room there is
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

      var down = el("div", { "class": "guide down", hidden: "hidden" }), across = el("div", { "class": "guide across", hidden: "hidden" });
      var board = el("div", { "class": "board" }, [down, across]), holder = el("div", { "class": "holder" }, [board]), stage = el("div", { "class": "stage board-stage" }, [holder]);
      var list = el("div"), nudges = el("div", { "class": "row", style: "margin-top:6px" });

      var zoomPick = el("select", { "aria-label": "Zoom" });
      zoomPick.addEventListener("change", function () { zoomTo(parseFloat(zoomPick.value)); });
      var snapTick = el("input", { type: "checkbox", checked: snapping, "aria-label": "Snap to edges and centres" });
      snapTick.addEventListener("change", function () { snapping = snapTick.checked; keep("snap", snapping ? "on" : "off"); });
      var gridPick = el("select", { "aria-label": "Grid" }, [[0, "No grid"], [5, "5 px grid"], [10, "10 px grid"], [20, "20 px grid"], [40, "40 px grid"], [80, "80 px grid"]].map(function (g) { return el("option", { value: g[0], text: g[1], selected: g[0] === grid }); }));
      gridPick.addEventListener("change", function () { grid = parseInt(gridPick.value, 10); keep("grid", grid); position(); });
      view.appendChild(el("div", { "class": "row", style: "margin-top:12px" }, [button("\u2212", function () { step(-1); }), zoomPick, button("+", function () { step(1); }),
        el("label", { "class": "row" }, [snapTick, el("span", { text: "Snap to edges and centres" })]), gridPick]));
      view.appendChild(stage);
      view.appendChild(nudges);
      view.appendChild(el("p", { "class": "soft", text: "Drag an overlay to move it, or its corner to resize it; hold Alt while dragging to stop it snapping. With one chosen, the arrow keys move it a pixel, or ten with Shift, and with Alt they resize it. Zoom with Ctrl and the mouse wheel, and drag the empty canvas to look around. Overlays lower in the list sit in front." }));
      view.appendChild(list);

      function fitted() { return Math.min(1, Math.max(200, stage.clientWidth - 26) / draft.width, (stage.clientHeight - 26) / draft.height); }
      // `at` is a point on the screen that should stay over the same part of the canvas; without one it is the middle.
      function zoomTo(next, at) {
        var room = stage.getBoundingClientRect(), point = at || { x: room.left + room.width / 2, y: room.top + room.height / 2 };
        var was = board.getBoundingClientRect(), onX = (point.x - was.left) / scale, onY = (point.y - was.top) / scale;
        zoom = next ? Math.max(0.1, Math.min(4, next)) : 0;
        position();
        var now = board.getBoundingClientRect();
        stage.scrollLeft += now.left + onX * scale - point.x; stage.scrollTop += now.top + onY * scale - point.y;
      }
      function step(by) {
        var next = by > 0 ? ZOOMS.filter(function (z) { return z > scale + 0.001; })[0] : ZOOMS.filter(function (z) { return z < scale - 0.001; }).pop();
        if (next) zoomTo(next);
      }
      function zooms() {
        var choices = [[0, "Fit (" + Math.round(fitted() * 100) + "%)"]].concat(ZOOMS.map(function (z) { return [z, z * 100 + "%"]; }));
        if (zoom && ZOOMS.indexOf(zoom) === -1) choices.push([zoom, Math.round(zoom * 100) + "%"]);
        var now = choices.map(function (c) { return c.join(); }).join(";");
        if (zoomPick.getAttribute("data-choices") !== now) {
          zoomPick.setAttribute("data-choices", now); zoomPick.textContent = "";
          choices.forEach(function (c) { zoomPick.appendChild(el("option", { value: c[0], text: c[1] })); });
        }
        zoomPick.value = String(zoom);
      }
      stage.addEventListener("wheel", function (e) {
        if (!e.ctrlKey && !e.metaKey) return;
        e.preventDefault();
        zoomTo(scale * Math.exp(-e.deltaY / 500), { x: e.clientX, y: e.clientY });
      }, { passive: false });
      stage.addEventListener("pointerdown", function (e) {
        if (e.target !== stage && e.target !== board && e.target !== holder) return;
        var fromX = e.clientX + stage.scrollLeft, fromY = e.clientY + stage.scrollTop;
        stage.setPointerCapture(e.pointerId);
        function move(m) { stage.scrollLeft = fromX - m.clientX; stage.scrollTop = fromY - m.clientY; }
        function done() { stage.removeEventListener("pointermove", move); stage.removeEventListener("pointerup", done); }
        stage.addEventListener("pointermove", move); stage.addEventListener("pointerup", done);
      });

      function position() {
        stage.style.height = Math.max(300, window.innerHeight - 400) + "px";
        scale = zoom || fitted();
        zooms();
        var lines = grid && grid * scale >= 4;
        board.style.backgroundImage = lines ? "linear-gradient(to right, rgba(255,255,255,0.09) " + 1 / scale + "px, transparent 0), linear-gradient(to bottom, rgba(255,255,255,0.09) " + 1 / scale + "px, transparent 0)" : "none";
        board.style.backgroundSize = grid + "px " + grid + "px";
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
      function limit(item) {
        item.w = Math.max(20, Math.min(7680, Math.round(item.w))); item.h = Math.max(20, Math.min(7680, Math.round(item.h)));
        item.x = Math.max(-7680, Math.min(7680, Math.round(item.x))); item.y = Math.max(-7680, Math.min(7680, Math.round(item.y)));
      }
      // The places along an axis that something can line up with: the canvas's sides and middle, and everybody else's.
      function linesFor(item, at, size, whole) {
        var out = [0, whole / 2, whole];
        draft.items.forEach(function (other) { if (other !== item) out.push(other[at], other[at] + other[size] / 2, other[at] + other[size]); });
        return out;
      }
      function guide(node, key, line) { node.hidden = line === null; if (line !== null) node.style[key] = line + "px"; }
      function settle(item, was, resizing, free) {
        [["x", "w", "width", down, "left"], ["y", "h", "height", across, "top"]].forEach(function (axis) {
          var at = axis[0], size = axis[1], found = { by: 0, line: null };
          if (snapping && !free) {
            var edges = resizing ? [item[at] + item[size]] : [item[at], item[at] + item[size] / 2, item[at] + item[size]];
            found = snap(edges, linesFor(item, at, size, draft[axis[2]]), REACH / scale, grid);
          } else if (grid && !free) found = snap([resizing ? item[at] + item[size] : item[at]], [], 0, grid);
          item[resizing ? size : at] += found.by;
          guide(axis[3], axis[4], found.line);
        });
        limit(item);
      }
      function drag(box, item, resizing, e) {
        e.preventDefault();
        var fromX = e.clientX, fromY = e.clientY, was = { x: item.x, y: item.y, w: item.w, h: item.h }, moving = false;
        box.setPointerCapture(e.pointerId);
        function move(m) {
          // A click that wobbles must not move anything, least of all by snapping it somewhere.
          if (!moving && Math.abs(m.clientX - fromX) < 3 && Math.abs(m.clientY - fromY) < 3) return;
          moving = true;
          var dx = (m.clientX - fromX) / scale, dy = (m.clientY - fromY) / scale;
          if (resizing) { item.w = was.w + dx; item.h = was.h + dy; } else { item.x = was.x + dx; item.y = was.y + dy; }
          settle(item, was, resizing, m.altKey);
          position(); mark();
        }
        function done() { box.removeEventListener("pointermove", move); box.removeEventListener("pointerup", done); down.hidden = across.hidden = true; rows(); }
        box.addEventListener("pointermove", move); box.addEventListener("pointerup", done);
      }
      function nudge(item, dx, dy, resizing) {
        if (resizing) { item.w += dx; item.h += dy; } else { item.x += dx; item.y += dy; }
        limit(item); position(); rows(); mark();
      }
      // Buttons for the smallest changes to the chosen overlay, for when a drag is too coarse.
      function fine() {
        var item = draft.items.filter(function (i) { return i.overlay === chosen; })[0];
        nudges.textContent = "";
        if (!item) return nudges.appendChild(el("span", { "class": "soft", text: "Choose an overlay on the canvas to fine tune it." }));
        function press(label, words, dx, dy, resizing) {
          var b = button(label, function (e) { var by = e.shiftKey ? 10 : 1; nudge(item, dx * by, dy * by, resizing); var again = nudges.querySelector('[aria-label="' + words + '"]'); if (again) again.focus(); });
          b.setAttribute("aria-label", words); b.title = words + " by 1 pixel, or 10 with Shift";
          return b;
        }
        [el("strong", { text: (names()[item.overlay] || {}).name || item.overlay }), el("span", { "class": "soft", text: "Move" }),
          press("\u2190", "Move left", -1, 0), press("\u2192", "Move right", 1, 0), press("\u2191", "Move up", 0, -1), press("\u2193", "Move down", 0, 1),
          el("span", { "class": "soft", text: "Width" }), press("\u2212", "Narrower", -1, 0, true), press("+", "Wider", 1, 0, true),
          el("span", { "class": "soft", text: "Height" }), press("\u2212", "Shorter", 0, -1, true), press("+", "Taller", 0, 1, true),
          button("Centre across", function () { item.x = (draft.width - item.w) / 2; limit(item); all(); }),
          button("Centre down", function () { item.y = (draft.height - item.h) / 2; limit(item); all(); }),
          el("span", { "class": "soft", text: item.x + ", " + item.y + " at " + item.w + " x " + item.h })].forEach(function (n) { nudges.appendChild(n); });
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
          box.addEventListener("pointerdown", function (e) { chosen = item.overlay; position(); fine(); drag(box, mine(), e.target === grip, e); box.focus({ preventScroll: true }); });
          box.addEventListener("focus", function () { if (chosen !== item.overlay) { chosen = item.overlay; position(); fine(); } });
          box.addEventListener("keydown", function (e) {
            var by = e.shiftKey ? 10 : 1, to = { ArrowLeft: [-by, 0], ArrowRight: [by, 0], ArrowUp: [0, -by], ArrowDown: [0, by] }[e.key];
            if (!to) return;
            e.preventDefault(); chosen = item.overlay; nudge(mine(), to[0], to[1], e.altKey);
          });
          boxes[item.overlay] = box; board.appendChild(box);
        });
        Object.keys(boxes).forEach(function (k) { if (!wanted[k]) { boxes[k].remove(); delete boxes[k]; } });
      }
      function rows() {
        fine();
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

  canvasView.snap = snap;
  window.StreamCanvas = canvasView;
}());
