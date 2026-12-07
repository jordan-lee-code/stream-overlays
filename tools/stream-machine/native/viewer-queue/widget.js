/* Copyright (c) 2026 Jordan Lee (https://ko-fi.com/journeyingjordan). Released under the MIT licence: this notice must be kept in copies and substantial portions of the code. See LICENSE. */
/* Viewer Queue: shows who is playing and who is up. The app keeps the queue; this draws what it is told. */
(function () {
  "use strict";
  var cfg = { most: 8, how: true, empty: true };

  // ---- other ways to show it, shared by every overlay in this set ----
  // Pictures an overlay can draw in place of its usual bars, rows or digits. The overlay keeps its own numbers and hands them
  // over as items ({ label, text, value, max, color }), so a picture never changes what is counted. Each is one SVG that scales
  // with the box, and viewers' words only ever go in as text.
  var VIEW_CSS = ".ov{display:flex;justify-content:center;align-items:center;width:100%;flex:0 0 auto}" +
    ".ov svg{display:block;width:100%;height:auto;max-height:54vh;overflow:visible;fill:currentColor;font-weight:700}" +
    ".ov text{text-anchor:middle;dominant-baseline:middle}.ov .m{transition:transform .6s cubic-bezier(.3,.9,.4,1),opacity .4s ease,stroke-dasharray .6s ease}" +
    ".ov .track{opacity:.18}.ov .soft{opacity:.75}.ov .a{fill:var(--ov-accent)}.ov .as{fill:none;stroke:var(--ov-accent)}.ov .ls{fill:none;stroke:currentColor}" +
    ".ov .bob{animation:ov-bob .5s ease-in-out infinite alternate}.ov .flicker{animation:ov-flicker .35s ease-in-out infinite alternate;transform-box:fill-box;transform-origin:50% 100%}" +
    ".ov .rise{animation:ov-rise 1.4s linear infinite}.ov .flip{animation:ov-flip .45s ease-out;transform-box:fill-box;transform-origin:50% 50%}" +
    ".ov .squat{animation:ov-squat .9s ease-in-out}.ov .legs{animation:ov-legs .9s ease-in-out}" +
    "@keyframes ov-bob{to{transform:translateY(-2px)}}@keyframes ov-flicker{to{transform:scale(.85,1.12)}}" +
    "@keyframes ov-rise{from{transform:translateY(6px);opacity:.9}to{transform:translateY(-14px);opacity:0}}" +
    "@keyframes ov-flip{0%{transform:scaleY(.05)}100%{transform:scaleY(1)}}@keyframes ov-squat{50%{transform:translateY(22px)}}@keyframes ov-legs{50%{transform:scaleY(.55)}}" +
    "@media (prefers-reduced-motion:reduce){.ov *{animation:none!important;transition:none!important}}";
  var VIEW_COLOURS = ["#ff6b8a", "#ffb84d", "#5ad1a4", "#5aa9ff", "#b48cff", "#ffd84d", "#4fd0e0", "#ff8f5a"];

  function viewNode(parent, tag, attrs, text) {
    var made = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (var name in attrs) if (attrs.hasOwnProperty(name)) made.setAttribute(name, attrs[name]);
    if (text !== undefined) made.textContent = text;
    if (parent) parent.appendChild(made);
    return made;
  }
  function viewShare(item) {
    var max = Number(item.max) || 0, value = Number(item.value) || 0;
    return max > 0 ? Math.max(0, Math.min(1, value / max)) : 0;
  }
  function viewShort(text, most) { text = String(text === undefined || text === null ? "" : text); return text.length > most ? text.slice(0, most - 1) + "…" : text; }
  function viewMove(node, transform) { node.style.transform = transform; }
  function viewGrow(node, scale, origin) { node.style.transformOrigin = origin; node.style.transform = "scale(" + scale + ")"; }
  function viewColour(item, i) { return item.color || VIEW_COLOURS[i % VIEW_COLOURS.length]; }
  function viewBurst(node, name) {
    node.classList.remove(name);
    if (node.getBoundingClientRect) node.getBoundingClientRect();
    node.classList.add(name);
  }

  // ---- pictures of how far along something is: each takes a 120 by 112 space and returns how to set it ----------------------
  var VIEW_FILLS = {
    ring: function (g) {
      viewNode(g, "circle", { cx: 60, cy: 56, r: 44, "class": "ls track", "stroke-width": 13 });
      var arc = viewNode(g, "circle", { cx: 60, cy: 56, r: 44, "class": "as m", "stroke-width": 13, "stroke-linecap": "round", pathLength: 100, transform: "rotate(-90 60 56)" });
      var middle = viewNode(g, "text", { x: 60, y: 57, "font-size": 21 });
      return function (f) { arc.style.strokeDasharray = f * 100 + " 100"; arc.style.opacity = f > 0 ? 1 : 0; middle.textContent = Math.floor(f * 100) + "%"; };
    },
    column: function (g) {
      viewNode(g, "rect", { x: 40, y: 4, width: 40, height: 104, rx: 12, "class": "track" });
      var fill = viewNode(g, "rect", { x: 44, y: 8, width: 32, height: 96, rx: 8, "class": "a m" });
      return function (f) { fill.style.transformBox = "fill-box"; fill.style.transformOrigin = "50% 100%"; fill.style.transform = "scaleY(" + f + ")"; };
    },
    jar: function (g) {
      viewNode(g, "rect", { x: 36, y: 2, width: 48, height: 10, rx: 3, "class": "soft" });
      viewNode(g, "path", { d: "M40 13 C24 22 20 28 20 40 L20 96 Q20 110 36 110 L84 110 Q100 110 100 96 L100 40 C100 28 96 22 80 13", "class": "ls soft", "stroke-width": 4 });
      var coins = [];
      for (var i = 0; i < 40; i++) {
        var row = Math.floor(i / 5), x = 30 + (i % 5) * 15 + (row % 2 ? 2 : -2), y = 102 - row * 10.5;
        var coin = viewNode(g, "g", { "class": "m" });
        viewNode(coin, "ellipse", { cx: x, cy: y, rx: 8, ry: 5.6, fill: "#ffc83d", stroke: "#9a6a00", "stroke-width": 1.2 });
        coins.push(coin);
      }
      return function (f) {
        var shown = f > 0 ? Math.max(1, Math.round(f * coins.length)) : 0;
        coins.forEach(function (coin, at) { coin.style.opacity = at < shown ? 1 : 0; viewMove(coin, at < shown ? "translateY(0)" : "translateY(-30px)"); });
      };
    },
    rocket: function (g) {
      viewNode(g, "line", { x1: 60, y1: 24, x2: 60, y2: 108, "class": "ls track", "stroke-width": 3, "stroke-dasharray": "2 7" });
      viewNode(g, "circle", { cx: 60, cy: 13, r: 13, fill: "#f4ecc2" });
      [[56, 9, 3], [65, 17, 2.4], [62, 6, 1.5]].forEach(function (c) { viewNode(g, "circle", { cx: c[0], cy: c[1], r: c[2], fill: "#d8cd93" }); });
      var ship = viewNode(g, "g", { "class": "m" }), shake = viewNode(ship, "g", { "class": "bob" });
      var flame = viewNode(shake, "path", { d: "M54 103 L60 118 L66 103 Z", fill: "#ff9a3d", "class": "flicker" });
      viewNode(shake, "path", { d: "M60 70 C70 78 70 92 67 102 L53 102 C50 92 50 78 60 70 Z", fill: "#f2f2f7", stroke: "#33334a", "stroke-width": 1.5 });
      viewNode(shake, "path", { d: "M53 90 L45 106 L54 102 Z M67 90 L75 106 L66 102 Z", "class": "a" });
      viewNode(shake, "circle", { cx: 60, cy: 86, r: 4.5, fill: "#5aa9ff", stroke: "#33334a", "stroke-width": 1.5 });
      return function (f) { viewMove(ship, "translateY(" + -62 * f + "px)"); flame.style.display = f > 0 && f < 1 ? "" : "none"; };
    },
    dial: function (g) {
      var path = "M14 78 A46 46 0 0 1 106 78";
      viewNode(g, "path", { d: path, "class": "ls track", "stroke-width": 15 });
      var arc = viewNode(g, "path", { d: path, "class": "as m", "stroke-width": 15, pathLength: 100 });
      var needle = viewNode(g, "g", { "class": "m" });
      viewNode(needle, "path", { d: "M57 78 L60 36 L63 78 Z" });
      viewNode(g, "circle", { cx: 60, cy: 78, r: 7 });
      var middle = viewNode(g, "text", { x: 60, y: 100, "font-size": 17 });
      return function (f) {
        arc.style.strokeDasharray = f * 100 + " 100"; arc.style.opacity = f > 0 ? 1 : 0;
        needle.style.transformOrigin = "60px 78px"; viewMove(needle, "rotate(" + (f * 180 - 90) + "deg)");
        middle.textContent = Math.floor(f * 100) + "%";
      };
    },
    tower: function (g) {
      var lights = [];
      for (var i = 0; i < 10; i++) lights.push(viewNode(g, "rect", { x: 48, y: 96 - i * 8, width: 24, height: 6, rx: 2, "class": "m" }));
      viewNode(g, "rect", { x: 36, y: 104, width: 48, height: 8, rx: 3, "class": "soft" });
      var bell = viewNode(g, "path", { d: "M46 20 C46 2 74 2 74 20 Z", "class": "m" });
      var ring = viewNode(g, "path", { d: "M36 12 L28 8 M37 20 L28 20 M84 12 L92 8 M83 20 L92 20", "class": "as m", "stroke-width": 3, "stroke-linecap": "round" });
      return function (f) {
        lights.forEach(function (light, at) {
          var on = f * 10 >= at + 0.5;
          light.style.opacity = on ? 1 : 0.18;
          light.style.fill = on ? (at > 7 ? "#ff5a5a" : at > 4 ? "#ffb84d" : "#5ad1a4") : "";
        });
        bell.style.fill = f >= 1 ? "#ffd84d" : ""; bell.style.opacity = f >= 1 ? 1 : 0.4; ring.style.opacity = f >= 1 ? 1 : 0;
      };
    },
    kettle: function (g) {
      viewNode(g, "path", { d: "M34 38 C34 8 86 8 86 38", "class": "ls soft", "stroke-width": 6 });
      viewNode(g, "path", { d: "M92 58 L110 40 L114 46 L94 76 Z", "class": "soft" });
      var water = viewNode(g, "rect", { x: 29, y: 41, width: 62, height: 63, rx: 8, "class": "a m" });
      var bubbles = viewNode(g, "g", { "class": "m" });
      [[42, 92, 3.5], [58, 80, 2.6], [72, 96, 3], [78, 76, 2]].forEach(function (c, at) {
        var one = viewNode(bubbles, "circle", { cx: c[0], cy: c[1], r: c[2], fill: "#fff", "class": "rise" });
        one.style.animationDelay = at * 0.3 + "s";
      });
      viewNode(g, "rect", { x: 26, y: 38, width: 68, height: 70, rx: 12, "class": "ls", "stroke-width": 4 });
      var steam = viewNode(g, "g", { "class": "m" });
      [104, 114].forEach(function (x, at) {
        var puff = viewNode(steam, "path", { d: "M" + x + " 34 q-6 -7 0 -13 q6 -7 0 -13", "class": "ls rise", "stroke-width": 3, "stroke-linecap": "round" });
        puff.style.animationDelay = at * 0.6 + "s";
      });
      return function (f) {
        water.style.transformBox = "fill-box"; water.style.transformOrigin = "50% 100%"; water.style.transform = "scaleY(" + f + ")";
        bubbles.style.opacity = f > 0.55 ? 1 : 0; steam.style.opacity = f > 0.85 ? 1 : 0;
      };
    },
    // For the two clocks, how far along is how much time has gone.
    hourglass: function (g) {
      viewNode(g, "path", { d: "M28 4 H92 M28 108 H92", "class": "ls", "stroke-width": 7, "stroke-linecap": "round" });
      var upper = viewNode(g, "path", { d: "M36 14 H84 L60 54 Z", "class": "a m" });
      var stream = viewNode(g, "line", { x1: 60, y1: 54, x2: 60, y2: 102, "class": "as", "stroke-width": 2, "stroke-dasharray": "3 3" });
      var pile = viewNode(g, "path", { d: "M34 102 H86 L60 62 Z", "class": "a m" });
      viewNode(g, "path", { d: "M32 9 C32 36 56 46 56 56 C56 66 32 76 32 103 M88 9 C88 36 64 46 64 56 C64 66 88 76 88 103", "class": "ls soft", "stroke-width": 3 });
      return function (f) {
        viewGrow(upper, Math.sqrt(1 - f), "60px 54px"); viewGrow(pile, Math.sqrt(f), "60px 102px");
        stream.style.display = f > 0 && f < 1 ? "" : "none";
      };
    },
    candle: function (g) {
      var wax = viewNode(g, "rect", { x: 44, y: 34, width: 32, height: 70, rx: 4, fill: "#f6ead2", "class": "m" });
      var top = viewNode(g, "g", { "class": "m" });
      viewNode(top, "line", { x1: 60, y1: 34, x2: 60, y2: 26, "class": "ls", "stroke-width": 2 });
      var flame = viewNode(top, "g", { "class": "flicker" });
      viewNode(flame, "path", { d: "M60 4 C70 17 68 27 60 27 C52 27 50 17 60 4 Z", fill: "#ff9a3d" });
      viewNode(flame, "path", { d: "M60 13 C65 20 64 26 60 26 C56 26 55 20 60 13 Z", fill: "#ffe27a" });
      viewNode(g, "rect", { x: 30, y: 104, width: 60, height: 8, rx: 4, "class": "soft" });
      return function (f) {
        var left = 1 - 0.88 * f;
        wax.style.transformBox = "fill-box"; wax.style.transformOrigin = "50% 100%"; wax.style.transform = "scaleY(" + left + ")";
        viewMove(top, "translateY(" + 70 * (1 - left) + "px)"); flame.style.display = f >= 1 ? "none" : "";
      };
    }
  };

  // ---- whole pictures: each builds an SVG for a list of items and returns how to bring it up to date -------------------------
  var VIEW_BOARDS = {
    fills: function (svg, items, kind) {
      var across = Math.min(4, items.length || 1), rows = Math.ceil((items.length || 1) / across);
      // One picture on its own is given room either side, so it does not fill a whole wide box.
      var wide = Math.max(2, across) * 124, spare = (wide - across * 124) / 2;
      svg.setAttribute("viewBox", "0 0 " + wide + " " + rows * 152);
      var cells = items.map(function (item, i) {
        var g = viewNode(svg, "g", { transform: "translate(" + (spare + (i % across) * 124 + 2) + " " + (Math.floor(i / across) * 152 + 4) + ")" });
        return { set: VIEW_FILLS[kind](g), name: viewNode(g, "text", { x: 60, y: 126, "font-size": 14 }), under: viewNode(g, "text", { x: 60, y: 142, "font-size": 12, "class": "soft" }) };
      });
      return function (now) {
        now.forEach(function (item, i) {
          if (!cells[i]) return;
          cells[i].set(viewShare(item));
          cells[i].name.textContent = viewShort(item.label, 18);
          cells[i].under.textContent = viewShort(item.text, 22);
        });
      };
    },
    columns: function (svg, items) {
      var each = 78, wide = Math.max(4, items.length) * each, spare = (wide - items.length * each) / 2;
      svg.setAttribute("viewBox", "0 0 " + wide + " 176");
      var cells = items.map(function (item, i) {
        var x = spare + i * each;
        viewNode(svg, "rect", { x: x + 17, y: 22, width: 44, height: 116, rx: 8, "class": "track" });
        var bar = viewNode(svg, "rect", { x: x + 17, y: 22, width: 44, height: 116, rx: 8, "class": "m", fill: viewColour(item, i) });
        bar.style.fill = viewColour(item, i);
        return { bar: bar, over: viewNode(svg, "text", { x: x + 39, y: 11, "font-size": 13 }), name: viewNode(svg, "text", { x: x + 39, y: 152, "font-size": 13 }), under: viewNode(svg, "text", { x: x + 39, y: 168, "font-size": 11, "class": "soft" }) };
      });
      return function (now) {
        var top = 0;
        now.forEach(function (item) { top = Math.max(top, Number(item.value) || 0); });
        now.forEach(function (item, i) {
          var c = cells[i];
          if (!c) return;
          c.bar.style.transformBox = "fill-box"; c.bar.style.transformOrigin = "50% 100%"; c.bar.style.transform = "scaleY(" + (top ? (item.value || 0) / top : 0) + ")";
          c.over.textContent = viewShort(item.text, 12); c.name.textContent = viewShort(item.label, 10); c.under.textContent = viewShort(item.under, 12);
          c.bar.style.opacity = item.lost ? 0.35 : 1;
        });
      };
    },
    donut: function (svg, items) {
      var tall = Math.max(150, items.length * 30 + 14);
      svg.setAttribute("viewBox", "0 0 380 " + tall);
      var cy = tall / 2;
      viewNode(svg, "circle", { cx: 75, cy: cy, r: 52, "class": "ls track", "stroke-width": 28 });
      var parts = items.map(function (item, i) {
        var arc = viewNode(svg, "circle", { cx: 75, cy: cy, r: 52, fill: "none", "stroke-width": 28, pathLength: 100, "class": "m" });
        arc.style.stroke = viewColour(item, i);
        var y = cy - (items.length - 1) * 15 + i * 30;
        var dot = viewNode(svg, "rect", { x: 158, y: y - 8, width: 16, height: 16, rx: 4 });
        dot.style.fill = viewColour(item, i);
        var name = viewNode(svg, "text", { x: 182, y: y + 1, "font-size": 15 });
        name.style.textAnchor = "start";
        var count = viewNode(svg, "text", { x: 376, y: y + 1, "font-size": 13, "class": "soft" });
        count.style.textAnchor = "end";
        return { arc: arc, name: name, count: count };
      });
      var middle = viewNode(svg, "text", { x: 75, y: cy + 1, "font-size": 20 });
      return function (now) {
        var total = 0, at = 0;
        now.forEach(function (item) { total += Number(item.value) || 0; });
        now.forEach(function (item, i) {
          var p = parts[i], share = total ? (item.value || 0) / total * 100 : 0;
          if (!p) return;
          p.arc.style.strokeDasharray = share + " " + (100 - share);
          p.arc.style.strokeDashoffset = 25 - at;
          p.arc.style.opacity = share ? 1 : 0;
          at += share;
          p.name.textContent = viewShort(item.label, 17); p.count.textContent = viewShort(item.text, 12);
        });
        middle.textContent = total ? String(total) : "";
      };
    },
    // Horses along a track. The finish stays a little ahead of whoever leads, so there is always a race to run.
    race: function (svg, items) {
      var tall = items.length * 46 + 8;
      svg.setAttribute("viewBox", "0 0 400 " + tall);
      for (var f = 0; f < tall - 8; f += 8) viewNode(svg, "rect", { x: 366 + (f / 8 % 2 ? 6 : 0), y: 4 + f, width: 6, height: 8, "class": "soft" });
      var lanes = items.map(function (item, i) {
        var y = i * 46 + 4;
        viewNode(svg, "rect", { x: 0, y: y + 2, width: 400, height: 40, rx: 8, "class": "track" });
        var name = viewNode(svg, "text", { x: 8, y: y + 13, "font-size": 12 });
        name.style.textAnchor = "start";
        var runner = viewNode(svg, "g", { "class": "m" }), bob = viewNode(runner, "g", { "class": "bob" }), horse = viewNode(bob, "g", { transform: "translate(0 " + (y + 10) + ")" });
        horse.style.fill = viewColour(item, i);
        bob.style.animationDelay = i * 0.13 + "s";
        viewNode(horse, "path", { d: "M6 14 C0 12 -2 20 1 24 C2 18 4 17 8 17 C9 12 13 11 18 12 L28 12 L34 2 L37 5 L37 1 L40 6 L46 10 L44 14 L38 12 L35 22 C34 25 31 25 28 24 L14 24 C10 24 7 21 6 14 Z", stroke: "#1c1c28", "stroke-width": 1 });
        viewNode(horse, "path", { d: "M12 23 L8 32 M17 24 L19 32 M28 23 L26 32 M33 22 L38 31", fill: "none", stroke: "#1c1c28", "stroke-width": 2.6, "stroke-linecap": "round" });
        var count = viewNode(runner, "text", { x: -6, y: y + 31, "font-size": 12 });
        count.style.textAnchor = "end";
        return { runner: runner, name: name, count: count };
      });
      return function (now) {
        var top = 0;
        now.forEach(function (item) { top = Math.max(top, Number(item.value) || 0); });
        var line = Math.max(5, top * 1.12);
        now.forEach(function (item, i) {
          var lane = lanes[i];
          if (!lane) return;
          viewMove(lane.runner, "translateX(" + (34 + (item.value || 0) / line * 286) + "px)");
          lane.name.textContent = viewShort(item.label, 22); lane.count.textContent = viewShort(item.text, 10);
          lane.runner.style.opacity = item.lost ? 0.35 : 1;
        });
      };
    },
    // Two sides and a rope: the knot is dragged toward whoever is ahead.
    tug: function (svg, items) {
      svg.setAttribute("viewBox", "0 0 400 130");
      viewNode(svg, "line", { x1: 200, y1: 34, x2: 200, y2: 112, "class": "ls track", "stroke-width": 3, "stroke-dasharray": "6 6" });
      var pull = viewNode(svg, "g", { "class": "m" });
      viewNode(pull, "line", { x1: 74, y1: 74, x2: 326, y2: 74, stroke: "#c89b5a", "stroke-width": 7, "stroke-linecap": "round" });
      viewNode(pull, "circle", { cx: 200, cy: 74, r: 10, "class": "a", stroke: "#1c1c28", "stroke-width": 2 });
      var sides = [0, 1].map(function (i) {
        var turn = i ? "translate(400 0) scale(-1 1)" : "";
        var who = viewNode(pull, "g", { transform: turn });
        who.style.fill = who.style.stroke = viewColour(items[i] || {}, i);
        viewNode(who, "circle", { cx: 50, cy: 52, r: 10, stroke: "none" });
        viewNode(who, "path", { d: "M52 62 L66 86 M54 68 L82 74 M66 86 L60 108 M66 86 L84 106", fill: "none", "stroke-width": 7, "stroke-linecap": "round" });
        var name = viewNode(svg, "text", { x: i ? 396 : 4, y: 14, "font-size": 16 });
        name.style.textAnchor = i ? "end" : "start";
        var count = viewNode(svg, "text", { x: i ? 396 : 4, y: 123, "font-size": 13, "class": "soft" });
        count.style.textAnchor = i ? "end" : "start";
        return { name: name, count: count };
      });
      return function (now) {
        var a = Number(now[0] && now[0].value) || 0, b = Number(now[1] && now[1].value) || 0;
        viewMove(pull, "translateX(" + (a + b ? (b - a) / (a + b) * 44 : 0) + "px)");
        sides.forEach(function (side, i) { if (now[i]) { side.name.textContent = viewShort(now[i].label, 18); side.count.textContent = viewShort(now[i].text, 14); } });
      };
    },
    podium: function (svg) {
      svg.setAttribute("viewBox", "0 0 360 190");
      var places = [{ x: 126, tall: 92, c: "#ffd24d" }, { x: 14, tall: 66, c: "#d4dae4" }, { x: 238, tall: 48, c: "#e0995e" }];
      var made = places.map(function (p, i) {
        var g = viewNode(svg, "g", { "class": "m" });
        var step = viewNode(g, "rect", { x: p.x, y: 186 - p.tall, width: 108, height: p.tall, rx: 8 });
        step.style.fill = p.c;
        viewNode(g, "text", { x: p.x + 54, y: 186 - p.tall / 2, "font-size": 28, fill: "#1c1c28" }, String(i + 1)).style.fill = "#1c1c28";
        return { g: g, name: viewNode(g, "text", { x: p.x + 54, y: 186 - p.tall - 28, "font-size": 15 }), score: viewNode(g, "text", { x: p.x + 54, y: 186 - p.tall - 11, "font-size": 12, "class": "soft" }) };
      });
      return function (now) {
        made.forEach(function (m, i) {
          m.name.textContent = now[i] ? viewShort(now[i].label, 13) : ""; m.score.textContent = now[i] ? viewShort(now[i].text, 14) : "";
          m.g.style.opacity = now[i] ? 1 : 0.35;
        });
      };
    },
    // A race of names: each keeps its own bar, which slides up or down the lanes as people overtake.
    lanes: function (svg) {
      var held = {};
      return function (now) {
        var top = 0, seen = {};
        now.forEach(function (item) { top = Math.max(top, Number(item.value) || 0); });
        svg.setAttribute("viewBox", "0 0 400 " + Math.max(1, now.length) * 34);
        now.forEach(function (item, i) {
          var key = "n:" + item.label, row = held[key];
          if (!row) {
            row = held[key] = { g: viewNode(svg, "g", { "class": "m" }) };
            viewNode(row.g, "rect", { x: 0, y: 3, width: 400, height: 28, rx: 14, "class": "track" });
            row.bar = viewNode(row.g, "rect", { x: 0, y: 3, width: 400, height: 28, rx: 14, "class": "m" });
            row.bar.style.fill = VIEW_COLOURS[i % VIEW_COLOURS.length];
            row.bar.style.opacity = 0.55;
            row.name = viewNode(row.g, "text", { x: 14, y: 18, "font-size": 15 });
            row.name.style.textAnchor = "start";
            row.score = viewNode(row.g, "text", { x: 386, y: 18, "font-size": 13 });
            row.score.style.textAnchor = "end";
          }
          seen[key] = true;
          viewMove(row.g, "translateY(" + i * 34 + "px)");
          row.bar.style.width = Math.max(28, top ? (item.value || 0) / top * 400 : 28) + "px";
          row.name.textContent = (i + 1) + ". " + viewShort(item.label, 24); row.score.textContent = viewShort(item.text, 14);
        });
        for (var key in held) if (held.hasOwnProperty(key) && !seen[key]) { svg.removeChild(held[key].g); delete held[key]; }
      };
    },
    // Seats round a lobby, filled in the order people will play.
    seats: function (svg, items) {
      var across = Math.min(5, items.length || 1), rows = Math.ceil((items.length || 1) / across), wide = Math.max(4, across) * 80;
      var spare = (wide - across * 80) / 2;
      svg.setAttribute("viewBox", "0 0 " + wide + " " + rows * 92);
      var seats = items.map(function (item, i) {
        var g = viewNode(svg, "g", { transform: "translate(" + (spare + (i % across) * 80) + " " + Math.floor(i / across) * 92 + ")" });
        var chair = viewNode(g, "path", { d: "M18 30 V12 Q18 4 26 4 H54 Q62 4 62 12 V30 M10 34 H70 V52 H10 Z M18 52 V66 M62 52 V66", "class": "ls m", "stroke-width": 5, "stroke-linejoin": "round", "stroke-linecap": "round" });
        var sitter = viewNode(g, "g", { "class": "m" });
        var head = viewNode(sitter, "circle", { cx: 40, cy: 27, r: 18 });
        return { chair: chair, sitter: sitter, head: head, initial: viewNode(sitter, "text", { x: 40, y: 28, "font-size": 17 }), name: viewNode(g, "text", { x: 40, y: 80, "font-size": 12 }) };
      });
      return function (now) {
        seats.forEach(function (seat, i) {
          var item = now[i] || {}, taken = !!item.label;
          seat.chair.style.opacity = taken ? 0.8 : 0.28;
          seat.sitter.style.opacity = taken ? 1 : 0;
          viewMove(seat.sitter, taken ? "translateY(0)" : "translateY(-14px)");
          seat.head.style.fill = item.playing ? "#5ad1a4" : VIEW_COLOURS[(i + 3) % VIEW_COLOURS.length];
          seat.initial.style.fill = "#14141f";
          seat.initial.textContent = taken ? String(item.label).charAt(0).toUpperCase() : "";
          seat.name.textContent = taken ? viewShort(item.label, 11) : String(i + 1);
          seat.name.style.opacity = taken ? 1 : 0.4;
        });
      };
    },
    flip: function (svg, items) {
      var text = String(items[0] && items[0].text || ""), x = 0;
      var cards = text.split("").map(function (ch) {
        var narrow = !/[0-9A-Za-z]/.test(ch), wide = narrow ? 26 : 62;
        var g = viewNode(svg, "g", { transform: "translate(" + x + " 0)" }), card = viewNode(g, "g", {});
        x += wide + 6;
        if (!narrow) viewNode(card, "rect", { x: 0, y: 0, width: wide, height: 92, rx: 10, fill: "#1d1d29" }).style.fill = "#1d1d29";
        var digit = viewNode(card, "text", { x: wide / 2, y: 49, "font-size": 62 });
        if (!narrow) { digit.style.fill = "#fff"; viewNode(card, "line", { x1: 0, y1: 46, x2: wide, y2: 46, stroke: "#000", "stroke-width": 2 }); }
        return { card: card, digit: digit, was: null };
      });
      var wide = Math.max(1, x - 6), room = Math.max(wide, 330);
      svg.setAttribute("viewBox", (wide - room) / 2 + " -2 " + room + " 96");
      return function (now) {
        String(now[0] && now[0].text || "").split("").forEach(function (ch, i) {
          var c = cards[i];
          if (!c || c.was === ch) return;
          if (c.was !== null) viewBurst(c.card, "flip");
          c.was = ch; c.digit.textContent = ch;
        });
      };
    },
    // Marks in fives, as on a chalk board. Past a hundred there is only room for the number.
    tally: function (svg) {
      var drawn = null;
      return function (now) {
        var n = Math.floor(Number(now[0] && now[0].value) || 0);
        if (n === drawn) return;
        drawn = n;
        while (svg.firstChild) svg.removeChild(svg.firstChild);
        if (n <= 0 || n > 100) {
          svg.setAttribute("viewBox", "0 0 300 70");
          viewNode(svg, "text", { x: 150, y: 37, "font-size": 56 }, String(n));
          return;
        }
        var groups = Math.ceil(n / 5), across = Math.min(5, groups), rows = Math.ceil(groups / across), wide = Math.max(3, across) * 76, spare = (wide - across * 76) / 2;
        svg.setAttribute("viewBox", "0 0 " + wide + " " + rows * 70);
        for (var i = 0; i < n; i++) {
          var group = Math.floor(i / 5), x = spare + (group % across) * 76 + 8, y = Math.floor(group / across) * 70 + 8, at = i % 5;
          viewNode(svg, "line", at === 4 ? { x1: x - 2, y1: y + 42, x2: x + 56, y2: y + 10, "class": "as", "stroke-width": 6, "stroke-linecap": "round" }
            : { x1: x + 8 + at * 14, y1: y + (at % 2 ? 3 : 1), x2: x + 6 + at * 14, y2: y + 52, "class": "ls", "stroke-width": 6, "stroke-linecap": "round" });
        }
      };
    },
    // A little figure who does one squat every time the count moves.
    squatter: function (svg) {
      svg.setAttribute("viewBox", "0 0 300 150");
      viewNode(svg, "line", { x1: 30, y1: 142, x2: 150, y2: 142, "class": "ls soft", "stroke-width": 4, "stroke-linecap": "round" });
      var legs = viewNode(svg, "path", { d: "M90 90 L68 112 L76 142 M90 90 L112 112 L104 142", "class": "ls", "stroke-width": 9, "stroke-linecap": "round", "stroke-linejoin": "round" });
      legs.style.transformOrigin = "90px 142px";
      var body = viewNode(svg, "g", {});
      viewNode(body, "circle", { cx: 90, cy: 28, r: 17 });
      viewNode(body, "path", { d: "M90 46 L90 90 M90 58 L58 66 L40 52 M90 58 L122 66 L140 52", "class": "ls", "stroke-width": 9, "stroke-linecap": "round", "stroke-linejoin": "round" });
      viewNode(body, "path", { d: "M72 17 Q90 8 108 17", "class": "as", "stroke-width": 6 });
      var count = viewNode(svg, "text", { x: 226, y: 66, "font-size": 56 }), under = viewNode(svg, "text", { x: 226, y: 112, "font-size": 15, "class": "soft" }), was = null;
      return function (now) {
        var item = now[0] || {};
        if (was !== null && was !== item.value) { viewBurst(body, "squat"); viewBurst(legs, "legs"); }
        was = item.value;
        count.textContent = viewShort(item.text, 6); under.textContent = viewShort(item.label, 16);
      };
    },
    // An engine that picks up a carriage for each level, with the next one filling.
    train: function (svg) {
      var drawn = null, coming = null, note = null;
      return function (now) {
        var item = now[0] || {}, level = Math.max(0, Math.floor(item.level || 0)), cars = Math.min(6, level), key = cars + "|" + level;
        if (key !== drawn) {
          drawn = key;
          while (svg.firstChild) svg.removeChild(svg.firstChild);
          svg.setAttribute("viewBox", "0 0 520 118");
          viewNode(svg, "line", { x1: 0, y1: 92, x2: 520, y2: 92, "class": "ls track", "stroke-width": 4 });
          var wheels = function (g, x) { [x + 12, x + 46].forEach(function (cx) { viewNode(g, "circle", { cx: cx, cy: 83, r: 8, stroke: "#1c1c28", "stroke-width": 3 }); }); };
          var engine = viewNode(svg, "g", { "class": "bob" });
          viewNode(engine, "path", { d: "M448 74 V28 H478 V48 H508 Q516 48 516 58 V74 Z", "class": "a" });
          viewNode(engine, "rect", { x: 456, y: 36, width: 15, height: 13, rx: 2, fill: "#cfe8ff" }).style.fill = "#cfe8ff";
          viewNode(engine, "rect", { x: 492, y: 30, width: 12, height: 18, "class": "a" });
          wheels(engine, 454);
          [0, 1, 2].forEach(function (i) { var puff = viewNode(svg, "circle", { cx: 498 - i * 9, cy: 20 - i * 4, r: 5 + i * 2, "class": "rise" }); puff.style.animationDelay = i * 0.4 + "s"; });
          for (var i = 0; i < cars; i++) {
            var x = 448 - (i + 1) * 64, car = viewNode(svg, "g", { "class": "bob" });
            car.style.animationDelay = (i % 2) * 0.25 + "s";
            viewNode(car, "rect", { x: x, y: 44, width: 58, height: 30, rx: 5 }).style.fill = VIEW_COLOURS[i % VIEW_COLOURS.length];
            viewNode(car, "text", { x: x + 29, y: 60, "font-size": 16 }, String(level - cars + i + 1)).style.fill = "#14141f";
            wheels(car, x);
          }
          var next = 448 - (cars + 1) * 64;
          coming = null;
          if (next >= 0) {
            viewNode(svg, "rect", { x: next, y: 44, width: 58, height: 30, rx: 5, "class": "ls soft", "stroke-width": 2, "stroke-dasharray": "5 4" });
            coming = viewNode(svg, "rect", { x: next, y: 44, width: 58, height: 30, rx: 5, "class": "a m" });
          }
          note = viewNode(svg, "text", { x: 260, y: 108, "font-size": 14 });
        }
        if (coming) { coming.style.transformOrigin = (448 - (cars + 1) * 64) + "px 60px"; coming.style.transform = "scaleX(" + viewShare(item) + ")"; }
        note.textContent = viewShort(item.text, 50);
      };
    }
  };

  // Draws `kind` just before `anchor` inside `app`, or takes it away again for "standard". Returns whether a picture is showing,
  // in which case `app` has the class has-view, for the stylesheet to put away what the picture replaces.
  function showView(app, anchor, kind, items) {
    if (!app) return false;
    var held = app._view;
    if (!kind || kind === "standard" || typeof document === "undefined" || !document.createElementNS || !(VIEW_FILLS[kind] || VIEW_BOARDS[kind])) {
      if (held) { if (held.host.parentNode) held.host.parentNode.removeChild(held.host); app._view = null; app.classList.remove("has-view"); }
      return false;
    }
    if (!document.getElementById("ov-style")) {
      var style = document.createElement("style");
      style.id = "ov-style"; style.textContent = VIEW_CSS;
      document.head.appendChild(style);
    }
    var sig = kind + "|" + (kind === "flip" ? String(items[0] && items[0].text || "").replace(/[0-9]/g, "0") : kind === "lanes" ? "" : items.length);
    if (!held || held.sig !== sig || !held.host.parentNode) {
      if (held && held.host.parentNode) held.host.parentNode.removeChild(held.host);
      var host = document.createElement("div");
      host.className = "ov";
      host.style.setProperty("--ov-accent", "var(--w-accent, var(--sa-accent, var(--accent, currentColor)))");
      var svg = viewNode(host, "svg", { role: "img", preserveAspectRatio: "xMidYMid meet" });
      var within = anchor && anchor.parentNode ? anchor.parentNode : app;
      within.insertBefore(host, anchor && anchor.parentNode ? anchor : null);
      held = app._view = { sig: sig, host: host, update: VIEW_FILLS[kind] ? VIEW_BOARDS.fills(svg, items, kind) : VIEW_BOARDS[kind](svg, items) };
      app.classList.add("has-view");
    }
    held.update(items);
    return true;
  }
  // ---- end of the views ----

  function el(id) { return document.getElementById(id); }
  function names(host, list) {
    host.textContent = "";
    list.forEach(function (name) { var li = document.createElement("li"); li.textContent = String(name); host.appendChild(li); });
  }
  function draw(state) {
    state = state || {};
    var waiting = state.waiting || [], playing = state.playing || [];
    el("vq-app").hidden = !state.on || (!cfg.empty && !state.open && !waiting.length && !playing.length);
    el("vq-title").textContent = String(state.title || "");
    el("vq-title").hidden = !state.title;
    names(el("vq-now"), playing);
    el("vq-playing").hidden = !playing.length;
    names(el("vq-list"), waiting.slice(0, cfg.most));
    el("vq-next-label").hidden = !waiting.length;
    el("vq-more").textContent = waiting.length > cfg.most ? "and " + (waiting.length - cfg.most) + " more" : "";
    el("vq-more").hidden = waiting.length <= cfg.most;
    el("vq-how").textContent = state.open ? "Type " + state.word + " join to play" : "The lobby is closed";
    el("vq-how").hidden = !cfg.how;
    var sat = playing.map(function (name) { return { label: String(name), playing: true }; }).concat(waiting.slice(0, cfg.most).map(function (name) { return { label: String(name) }; }));
    while (sat.length < Math.min(10, cfg.most)) sat.push({});
    showView(el("vq-app"), el("vq-more"), cfg.view, sat);
  }

  window.addEventListener("onWidgetLoad", function (e) {
    var f = (e.detail || {}).fieldData || {}, app = el("vq-app"), font = String(f.fontFamily || "Baloo 2").replace(/"/g, "");
    cfg = { most: Math.max(1, Math.min(30, Number(f.most) || 8)), how: f.showHow !== false, empty: f.showWhenEmpty !== false, view: f.view === "seats" ? "seats" : "standard" };
    app.style.setProperty("--s", String((Number(f.scale) || 100) / 100));
    app.style.setProperty("--text", String(f.cText || "#fff"));
    app.style.setProperty("--accent", String(f.cAccent || "#bf94ff"));
    app.style.setProperty("--panel", String(f.colorPanel || "#12101a"));
    app.style.setProperty("--round", (Number(f.radius) || 0) + "px");
    app.style.setProperty("--font", '"' + font + '"');
    var link = document.createElement("link");
    link.rel = "stylesheet"; link.href = "https://fonts.googleapis.com/css2?family=" + encodeURIComponent(font) + ":wght@400;700;800&display=swap";
    document.head.appendChild(link);
    draw(f.lobby);
  });
  window.addEventListener("onEventReceived", function (e) {
    var d = e.detail || {};
    if (d.listener === "lobby") draw(d.event);
  });
}());
