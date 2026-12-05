/* Copyright (c) 2026 Jordan Lee (https://ko-fi.com/journeyingjordan). Released under the MIT licence: this notice must be kept in copies and substantial portions of the code. See LICENSE. */
/* The Cards board of a Unified Bar: its six parts, side by side or stacked as the bar itself runs, with the cards in each. Cards are dragged between parts, or moved
 * with their arrows, added from the list and taken out. It edits the bar's own settings, so the preview follows at once and nothing
 * reaches the stream until it is saved. */
(function () {
  "use strict";
  var BUILT_IN = [["hype", "Hype Train"], ["goal", "Bits and sub goals"], ["bitgoal", "Bits goal"], ["subgoal", "Sub goal"], ["topbits", "Top bits supporter"],
    ["topgifter", "Top gifter"], ["latest", "Latest event"], ["tier3", "Tier 3 supporters"], ["music", "Music"], ["queue", "Song queue"], ["clock", "Clock"], ["message", "Your message"]];
  var PARTS = 6;

  function board(ui, draft, overlays, change) {
    var el = ui.el, node = el("div", { "class": "card", style: "margin-bottom:12px" }), dragged = null;
    function others() { return overlays().filter(function (o) { return o.overlay !== "unified-bar" && o.overlay !== "live-bar"; }); }
    function label(card) {
      var built = BUILT_IN.filter(function (b) { return b[0] === card; })[0];
      if (built) return built[1];
      var m = /^overlay:\s*(.+)$/.exec(card), found = m && others().filter(function (o) { return o.id === m[1]; })[0];
      return found ? "Overlay: " + found.name : card;
    }
    function read() {
      var d = draft(), lists = [];
      for (var i = 1; i <= PARTS; i++) lists.push(String(d["slot" + i] || "").split(",").map(function (w) { return w.trim(); }).filter(Boolean));
      return lists;
    }
    function write(lists) {
      lists.forEach(function (list, i) { var text = list.join(", "); if (text !== String(draft()["slot" + (i + 1)] || "")) change("slot" + (i + 1), text); });
      draw();
    }
    function move(from, at, to, before) {
      var lists = read(), card = lists[from].splice(at, 1)[0];
      if (card === undefined) return;
      if (before === undefined) before = lists[to].length; else if (from === to && at < before) before -= 1;
      if (from !== to && lists[to].indexOf(card) !== -1) { draw(); return; }
      lists[to].splice(before, 0, card);
      write(lists);
    }
    function drop(target, to, before) {
      target.addEventListener("dragover", function (e) { if (dragged) { e.preventDefault(); e.stopPropagation(); } });
      target.addEventListener("drop", function (e) { if (!dragged) return; e.preventDefault(); e.stopPropagation(); var d = dragged; dragged = null; move(d[0], d[1], to, before); });
    }
    function small(text, name, press, off) { var b = el("button", { type: "button", "class": "quiet", text: text, title: name, "aria-label": name, onclick: press }); b.disabled = !!off; return b; }
    function draw() {
      var lists = read(), down = draft().direction === "down", back = down ? "above" : "before", on = down ? "below" : "after";
      node.textContent = "";
      node.appendChild(el("h2", { text: "Cards" }));
      node.appendChild(el("p", { "class": "soft", text: "Drag cards between the parts of the " + (down ? "column, which run from the top down" : "bar, which run from left to right") + ", or use their arrows. Cards sharing a part take turns, and an empty part is left off. Save to stream when the preview looks right." }));
      var grid = el("div", { "class": "bar-parts" + (down ? " down" : "") });
      lists.forEach(function (list, i) {
        var column = el("div", { "class": "bar-part", "data-part": i + 1 }, [el("strong", { text: "Part " + (i + 1) })]);
        drop(column, i);
        list.forEach(function (card, at) {
          var chip = el("div", { "class": "bar-chip", draggable: "true" }, [el("span", { "class": "grow", text: label(card) }),
            small(down ? "▲" : "◀", "Move " + label(card) + " to the part " + back, function () { move(i, at, i - 1); }, i === 0),
            small(down ? "◀" : "▲", "Show " + label(card) + " earlier", function () { move(i, at, i, at - 1); }, at === 0),
            small(down ? "▼" : "▶", "Move " + label(card) + " to the part " + on, function () { move(i, at, i + 1); }, i === PARTS - 1),
            small("✕", "Take " + label(card) + " out", function () { var l = read(); l[i].splice(at, 1); write(l); })]);
          chip.addEventListener("dragstart", function (e) { dragged = [i, at]; if (e.dataTransfer) e.dataTransfer.setData("text/plain", card); });
          chip.addEventListener("dragend", function () { dragged = null; });
          drop(chip, i, at);
          column.appendChild(chip);
        });
        var choose = el("select", { "aria-label": "Add a card to part " + (i + 1) }, [el("option", { value: "", text: "Add a card…" })]);
        BUILT_IN.concat(others().map(function (o) { return ["overlay:" + o.id, "Overlay: " + o.name]; })).forEach(function (c) {
          if (list.indexOf(c[0]) === -1) choose.appendChild(el("option", { value: c[0], text: c[1] }));
        });
        choose.addEventListener("change", function () { if (!choose.value) return; var l = read(); l[i].push(choose.value); write(l); });
        column.appendChild(choose);
        grid.appendChild(column);
      });
      node.appendChild(grid);
    }
    draw();
    return { node: node, draw: draw };
  }

  window.StreamBar = { board: board };
}());
