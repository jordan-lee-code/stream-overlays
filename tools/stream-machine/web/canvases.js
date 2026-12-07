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
  /* Where an overlay goes to line up with something: another overlay, or the whole canvas. */
  function align(item, other, how) {
    var to = {
      left: ["x", other.x], centre: ["x", other.x + (other.w - item.w) / 2], right: ["x", other.x + other.w - item.w],
      top: ["y", other.y], middle: ["y", other.y + (other.h - item.h) / 2], bottom: ["y", other.y + other.h - item.h],
      before: ["x", other.x - item.w], after: ["x", other.x + other.w], above: ["y", other.y - item.h], below: ["y", other.y + other.h]
    }[how];
    if (to) item[to[0]] = Math.round(to[1]);
    if (how === "width" || how === "size") item.w = other.w;
    if (how === "height" || how === "size") item.h = other.h;
  }
  /* A new size for an overlay about its own middle. */
  function scaled(item, by) {
    var w = Math.max(20, Math.round(item.w * by)), h = Math.max(20, Math.round(item.h * by));
    item.x += Math.round((item.w - w) / 2); item.y += Math.round((item.h - h) / 2); item.w = w; item.h = h;
  }
  function kept(key, usual) { var v = window.localStorage.getItem("stream-machine-canvas-" + key); return v === null ? usual : v; }
  function keep(key, value) { window.localStorage.setItem("stream-machine-canvas-" + key, value); }

  function canvasView(ui, id) {
    var el = ui.el, button = ui.button, api = ui.api, view = ui.view;
    api("canvases/" + encodeURIComponent(id)).then(function (d) { if (ui.here("canvas:" + id)) edit(d.canvas, d.url); }).catch(ui.failed);

    function edit(canvas, address) {
      var saved = JSON.stringify(canvas), draft = JSON.parse(saved), boxes = {}, chosen = null, scale = 1, watcher;
      var lockShape = false, against = "", zoom = 0, snapping = kept("snap", "on") === "on", grid = parseInt(kept("grid", "0"), 10) || 0;      // a zoom of 0 fits the room there is
      var remote = ui.state().remote;
      function code() { return (ui.state().code || []).map(function (c) { return { id: c.id, name: c.name, overlay: "code" }; }); }
      function names() { var out = {}; ui.state().overlays.concat(code()).forEach(function (o) { out[o.id] = o; }); return out; }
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
        s.overlays.concat(code()).forEach(function (o) { if (on[o.id]) taken[o.name.toLowerCase()] = true; });
        adding.textContent = "";
        var mine = s.overlays.concat(code()).filter(function (o) { return !on[o.id] && !taken[o.name.toLowerCase()]; });
        if (mine.length) adding.appendChild(el("optgroup", { label: "Overlays you have" }, mine.map(function (o) { return el("option", { value: "have:" + o.id, text: o.name }); })));
        // One you already have by the usual name is used again, not made a second time.
        var gone = s.library.filter(function (l) { return l.replaced; }).map(function (l) { return l.name; });
        var fresh = s.library.concat(s.variants || []).filter(function (l) { return gone.indexOf(l.of || l.name) === -1 && !s.overlays.some(function (o) { return o.overlay === (l.of || l.name) && o.name === l.title; }); });
        adding.appendChild(el("optgroup", { label: "A new one" }, fresh.map(function (l) { return el("option", { value: "new:" + l.name, text: l.title }); })));
      }
      function place(ident) {
        // An overlay with a shape of its own, such as a bar or a column, arrives in it.
        var shape = ui.shape(ident) || [640, 360], w = Math.min(shape[0], draft.width), h = Math.min(shape[1], draft.height), step = (draft.items.length % 8) * 30;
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
      var list = el("div"), nudges = el("div");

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
      view.appendChild(el("p", { "class": "soft", text: "Drag an overlay to move it, or a handle to stretch it one way or both; Shift keeps its proportions, and Alt stops it snapping. With one chosen, the arrow keys move it a pixel, or ten with Shift, and with Alt they resize it. Zoom with Ctrl and the mouse wheel, and drag the empty canvas to look around. Overlays lower in the list sit in front." }));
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
          shape(box.querySelector("iframe"), item);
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
      // Stretched as a picture, the overlay keeps the size it was laid out at and is drawn to fill its place.
      function shape(frame, item) {
        frame.style.width = item.sw ? item.sw + "px" : "100%"; frame.style.height = item.sh ? item.sh + "px" : "100%";
        frame.style.transform = item.sw ? "scale(" + item.w / item.sw + "," + item.h / item.sh + ")" : "none";
      }
      // Along one axis, how far to adjust and which line was caught. `edges` are the places on the overlay that may line up.
      function caught(item, axis, edges, free) {
        var x = axis === "x";
        if (free) return { by: 0, line: null };
        if (snapping) return snap(edges, linesFor(item, axis, x ? "w" : "h", x ? draft.width : draft.height), REACH / scale, grid);
        return snap([edges[0]], [], 0, grid);
      }
      function show(found, across_) { guide(across_ ? across : down, across_ ? "top" : "left", found.line); }
      function move(item, was, dx, dy, free) {
        item.x = was.x + dx; item.y = was.y + dy;
        var fx = caught(item, "x", [item.x, item.x + item.w / 2, item.x + item.w], free), fy = caught(item, "y", [item.y, item.y + item.h / 2, item.y + item.h], free);
        item.x += fx.by; item.y += fy.by; show(fx, false); show(fy, true);
        limit(item);
      }
      // `side` names the handle: some of n, s, e and w. The opposite side stays where it is.
      function stretch(item, was, side, dx, dy, keepShape, free) {
        var sx = side.indexOf("e") !== -1 ? 1 : side.indexOf("w") !== -1 ? -1 : 0, sy = side.indexOf("s") !== -1 ? 1 : side.indexOf("n") !== -1 ? -1 : 0;
        var w = was.w + sx * dx, h = was.h + sy * dy, none = { by: 0, line: null };
        var fx = sx ? caught(item, "x", [sx > 0 ? was.x + w : was.x + was.w - w], free) : none;
        var fy = sy ? caught(item, "y", [sy > 0 ? was.y + h : was.y + was.h - h], free) : none;
        w = Math.max(20, w + sx * fx.by); h = Math.max(20, h + sy * fy.by);
        if (keepShape) {
          // One way leads and the other follows it: the one dragged, or of a corner, the one dragged further.
          var wide = sx && (!sy || Math.abs(w / was.w - 1) >= Math.abs(h / was.h - 1)), k = wide ? w / was.w : h / was.h;
          w = was.w * k; h = was.h * k;
          if (wide) fy = none; else fx = none;
        }
        item.w = w; item.h = h;
        item.x = sx < 0 ? was.x + was.w - w : sx ? was.x : was.x + (keepShape ? (was.w - w) / 2 : 0);
        item.y = sy < 0 ? was.y + was.h - h : sy ? was.y : was.y + (keepShape ? (was.h - h) / 2 : 0);
        show(fx, false); show(fy, true);
        limit(item);
      }
      function drag(box, item, side, e) {
        e.preventDefault();
        var fromX = e.clientX, fromY = e.clientY, was = { x: item.x, y: item.y, w: item.w, h: item.h }, moving = false;
        box.setPointerCapture(e.pointerId);
        function follow(m) {
          // A click that wobbles must not move anything, least of all by snapping it somewhere.
          if (!moving && Math.abs(m.clientX - fromX) < 3 && Math.abs(m.clientY - fromY) < 3) return;
          moving = true;
          var dx = (m.clientX - fromX) / scale, dy = (m.clientY - fromY) / scale;
          if (side) stretch(item, was, side, dx, dy, lockShape !== m.shiftKey, m.altKey); else move(item, was, dx, dy, m.altKey);
          position(); mark();
        }
        function done() { box.removeEventListener("pointermove", follow); box.removeEventListener("pointerup", done); down.hidden = across.hidden = true; rows(); }
        box.addEventListener("pointermove", follow); box.addEventListener("pointerup", done);
      }
      function nudge(item, dx, dy, resizing) {
        if (resizing) { item.w += dx; item.h += dy; } else { item.x += dx; item.y += dy; }
        limit(item); position(); rows(); mark();
      }
      // For the chosen overlay: the smallest changes, lining it up with another or with the canvas, and its size.
      function fine() {
        var item = draft.items.filter(function (i) { return i.overlay === chosen; })[0], known = names();
        nudges.textContent = "";
        if (!item) return nudges.appendChild(el("span", { "class": "soft", text: "Choose an overlay on the canvas to fine tune it, line it up or stretch it." }));
        function label(ident) { return (known[ident] || {}).name || ident; }
        function soft(words) { return el("span", { "class": "soft", text: words }); }
        function line(kids) { nudges.appendChild(el("div", { "class": "row", style: "margin-top:6px" }, kids)); }
        function named(b, words) { b.setAttribute("aria-label", words); b.title = words; return b; }
        function after(words) { return function () { limit(item); all(); var again = nudges.querySelector('[aria-label="' + words + '"]'); if (again) again.focus(); }; }
        function press(text, words, dx, dy, resizing) {
          return named(button(text, function (e) { var by = e.shiftKey ? 10 : 1; nudge(item, dx * by, dy * by, resizing); var again = nudges.querySelector('[aria-label="' + words + '"]'); if (again) again.focus(); }), words);
        }
        line([el("strong", { text: label(item.overlay) }), soft(item.x + ", " + item.y + " at " + item.w + " x " + item.h), soft("Move"),
          press("\u2190", "Move left", -1, 0), press("\u2192", "Move right", 1, 0), press("\u2191", "Move up", 0, -1), press("\u2193", "Move down", 0, 1),
          soft("Width"), press("\u2212", "Narrower", -1, 0, true), press("+", "Wider", 1, 0, true),
          soft("Height"), press("\u2212", "Shorter", 0, -1, true), press("+", "Taller", 0, 1, true)]);

        var others = draft.items.filter(function (i) { return i !== item; });
        if (against && !others.some(function (i) { return i.overlay === against; })) against = "";
        var pick = el("select", { "aria-label": "Line up with" }, [el("option", { value: "", text: "the canvas", selected: !against })].concat(others.map(function (i) { return el("option", { value: i.overlay, text: label(i.overlay), selected: i.overlay === against }); })));
        pick.addEventListener("change", function () { against = pick.value; fine(); });
        var other = others.filter(function (i) { return i.overlay === against; })[0] || { x: 0, y: 0, w: draft.width, h: draft.height };
        function lineUp(text, how, words) { return named(button(text, function () { align(item, other, how); after(words)(); }), words); }
        line([soft("Line up with"), pick, lineUp("Left", "left", "Line up left sides"), lineUp("Centre", "centre", "Line up centres"), lineUp("Right", "right", "Line up right sides"),
          lineUp("Top", "top", "Line up tops"), lineUp("Middle", "middle", "Line up middles"), lineUp("Bottom", "bottom", "Line up bottoms")]);
        line([soft("Match its"), lineUp("Width", "width", "Match width"), lineUp("Height", "height", "Match height"), lineUp("Both", "size", "Match size")].concat(
          against ? [soft("Put it"), lineUp("To the left", "before", "Put to the left of it"), lineUp("To the right", "after", "Put to the right of it"), lineUp("Above", "above", "Put above it"), lineUp("Below", "below", "Put below it")] : []));

        var lock = el("input", { type: "checkbox", checked: lockShape, "aria-label": "Keep proportions" });
        lock.addEventListener("change", function () { lockShape = lock.checked; });
        var percent = el("input", { type: "number", value: 100, min: 5, max: 1000, "aria-label": "Scale in percent", style: "width:80px" });
        var picture = el("input", { type: "checkbox", checked: !!item.sw, "aria-label": "Stretch as a picture" });
        picture.addEventListener("change", function () { if (picture.checked) { item.sw = item.w; item.sh = item.h; } else { delete item.sw; delete item.sh; } after("Stretch as a picture")(); });
        line([soft("Scale"), percent, soft("%"), named(button("Apply", function () { var by = parseFloat(percent.value) / 100; if (by > 0) { scaled(item, by); after("Apply the scale")(); } }), "Apply the scale"),
          named(button("Fit inside the canvas", function () { scaled(item, Math.min(draft.width / item.w, draft.height / item.h)); item.x = Math.round((draft.width - item.w) / 2); item.y = Math.round((draft.height - item.h) / 2); after("Fit inside the canvas")(); }), "Fit inside the canvas"),
          named(button("Stretch to fill", function () { item.x = 0; item.y = 0; item.w = draft.width; item.h = draft.height; after("Stretch to fill")(); }), "Stretch to fill"),
          el("label", { "class": "row" }, [lock, soft("Keep proportions")]),
          el("label", { "class": "row", title: "Off, the overlay lays itself out afresh to suit its box. On, it is drawn as it is now and stretched, text and all." }, [picture, soft("Stretch as a picture")])]);
        if (item.sw) line([soft("Laid out at " + item.sw + " x " + item.sh + ", drawn at " + Math.round(item.w / item.sw * 100) + "% across and " + Math.round(item.h / item.sh * 100) + "% down.")]);
      }
      function draw() {
        var known = names(), wanted = {};
        draft.items.forEach(function (item) {
          wanted[item.overlay] = true;
          if (boxes[item.overlay]) return;
          var label = (known[item.overlay] || {}).name || item.overlay;
          var grips = ["n", "s", "e", "w", "ne", "nw", "se", "sw"].map(function (side) { return el("span", { "class": "grip " + side, "data-side": side, "aria-hidden": "true" }); });
          var box = el("div", { "class": "placed", tabindex: "0", role: "group", "aria-label": label }, [
            el("iframe", { title: "Preview of " + label, src: (item.overlay.indexOf("code-") === 0 ? "/custom/" : "/o/") + encodeURIComponent(item.overlay) + "?preview=1&own=1", tabindex: "-1" }), el("span", { "class": "tag", text: label })].concat(grips));
          function mine() { return draft.items.filter(function (i) { return i.overlay === item.overlay; })[0]; }
          box.addEventListener("pointerdown", function (e) { chosen = item.overlay; position(); fine(); drag(box, mine(), e.target.getAttribute("data-side") || "", e); box.focus({ preventScroll: true }); });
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
  canvasView.align = align;
  window.StreamCanvas = canvasView;
}());
