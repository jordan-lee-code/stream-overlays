/* Copyright (c) 2026 Jordan Lee (https://ko-fi.com/journeyingjordan). Released under the MIT licence: this notice must be kept in copies and substantial portions of the code. See LICENSE. */
/* The Scene moves page: saying which OBS sources are which, trying each move, and choosing what sets one off. */
(function () {
  "use strict";
  var NAMES = { split: "Split screen", stack: "Stacked", pip: "Picture in picture", squeeze: "TV squeeze", drop: "Drop down",
    tiny: "Tiny", upside: "Upside down", spin: "Spin" };
  // A drop down of the moves, for the other pages that can set one off.
  function chooser(el, chosen, none) {
    return el("select", { "aria-label": "Scene move" }, [el("option", { value: "", text: none || "No scene move" })].concat(Object.keys(NAMES).map(function (key) {
      return el("option", { value: key, text: NAMES[key], selected: key === chosen });
    })));
  }
  function movesView(ui) {
    var el = ui.el, button = ui.button, api = ui.api, view = ui.view;
    function soft(text) { return el("p", { "class": "soft", text: text }); }
    function row(kids) { return el("div", { "class": "row", style: "margin-top:6px;flex-wrap:wrap" }, kids); }
    function card(title, kids) { return el("div", { "class": "card", style: "margin-top:12px" }, [el("h2", { text: title })].concat(kids)); }
    var state = el("div"), tries = el("div"), setup = el("div");
    view.appendChild(el("h2", { text: "Scene moves" }));
    view.appendChild(soft("OBS slides one source aside to bring in another, then puts everything back where it was. A and B can be any two sources in your scene. It needs OBS connected, on the OBS page."));
    view.appendChild(card("Try one", [state, tries]));
    view.appendChild(card("Your sources and what sets a move off", [setup]));

    function showState(d) {
      state.textContent = "";
      var words = d.playing ? NAMES[d.playing] + " is on." : d.waiting ? "The scene still needs putting back." : "Everything is where you left it.";
      state.appendChild(row([button("Put the scene back", function () { api("moves/back", {}).then(showState).catch(ui.failed); }, d.playing || d.waiting ? "primary" : ""), el("span", { "class": "soft", text: words })]));
      if (d.problem) state.appendChild(el("p", { style: "color:var(--bad)", text: d.problem }));
    }
    // A list of the scene's sources, keeping one already chosen even if this scene does not have it.
    function picker(names, chosen, none, label) {
      var list = names.slice();
      if (chosen && list.indexOf(chosen) === -1) list.push(chosen);
      return el("select", { "aria-label": label }, [el("option", { value: "", text: none })].concat(list.map(function (name) { return el("option", { value: name, text: name, selected: name === chosen }); })));
    }
    function showTries(d, found) {
      var names = found ? found.sources : [], chosen = {};
      tries.textContent = "";
      tries.appendChild(soft("Each runs for five seconds on the scene OBS is showing now. Try them before you are live. A move can have its own A and B, or use the usual pair below."));
      function keep() {
        var pairs = {};
        Object.keys(chosen).forEach(function (key) { pairs[key] = { a: chosen[key].a.value, b: chosen[key].b.value }; });
        return api("moves", { pairs: pairs }).then(function (r) { d.config.pairs = r.config.pairs; return r; });
      }
      d.moves.forEach(function (m) {
        var own = d.config.pairs[m.id] || {}, a = picker(names, own.a || "", "Usual A", m.id + " A"), b = picker(names, own.b || "", "Usual B", m.id + " B");
        var alone = ["tiny", "upside", "spin"].indexOf(m.id) !== -1;
        chosen[m.id] = { a: a, b: b };
        a.addEventListener("change", function () { keep().catch(ui.failed); });
        b.addEventListener("change", function () { keep().catch(ui.failed); });
        tries.appendChild(row([button("Try", function () { keep().then(function () { return api("moves/try", { move: m.id }); }).then(showState).catch(ui.failed); }),
          el("span", { style: "min-width:340px", text: m.label }), a, alone ? null : b]));
      });
    }
    function showSetup(d, found, trouble) {
      var config = d.config, names = found ? found.sources : [];
      setup.textContent = "";
      function source(key, none) { return picker(names, config[key], none, key); }
      function line(label, control, more) { return row([el("span", { style: "min-width:210px", text: label }), control].concat(more || [])); }
      function choose(label, values, chosen) {
        return el("select", { "aria-label": label }, values.map(function (v) { return el("option", { value: v, text: v.charAt(0).toUpperCase() + v.slice(1).replace("-", " "), selected: v === chosen }); }));
      }
      function tick(label, on) { var box = el("input", { type: "checkbox", checked: on }); return { box: box, node: el("label", { "class": "row" }, [box, el("span", { text: label })]) }; }
      setup.appendChild(soft(found ? "Connected. Sources listed are those in the scene " + found.scene + ". Switch scene in OBS and reopen this page to see another's." : trouble || "Asking OBS what is in your scene."));
      var a = source("a", "Choose a source"), b = source("b", "Nothing");
      setup.appendChild(line("Usual source A", a, [el("span", { "class": "soft", text: "The one that makes room" })]));
      setup.appendChild(line("Usual source B", b, [el("span", { "class": "soft", text: "The one pulled in. Any source: a video, a camera, a chat window" })]));
      var side = choose("Side for A", ["left", "right"], config.side), corner = choose("Corner", d.corners, config.corner), fill = tick("Trim each picture to fill its space, so there are no black bars", config.fill);
      setup.appendChild(soft("Wherever a move leaves space with nothing to fill it, what is underneath shows. The Background overlay, at the bottom of your scene, is made for that."));
      var seconds = el("input", { type: "number", min: 3, max: 600, value: config.seconds, "aria-label": "Seconds", style: "width:80px" });
      setup.appendChild(line("In split screen, A goes", side));
      setup.appendChild(line("Small picture goes", corner));
      setup.appendChild(fill.node);
      var edged = ui.state().overlays.some(function (o) { return o.overlay === "move-edge"; });
      setup.appendChild(row([el("span", { "class": "soft", text: edged ? "The Move Edge overlay draws along the seam. Keep its source over the whole canvas, above both pictures." :
        "For an edge that looks to pull the new picture across, add the Move Edge overlay over your whole canvas, above both pictures." }),
        edged ? null : button("Add the edge", function () { api("overlays", { overlay: "move-edge" }).then(function () { return ui.load(); }).then(function () { ui.toast("Added. Put it in OBS from its page, as large as the canvas."); ui.go("moves"); }).catch(ui.failed); })]));
      setup.appendChild(line("A move lasts", seconds, [el("span", { text: "seconds" })]));
      var bits = chooser(el, config.bits), clips = chooser(el, config.clips);
      var bitsB = source("bitsB", "The usual B"), clipsB = source("clipsB", "The usual B");
      setup.appendChild(line("While a bit alert plays", bits, [el("span", { text: "bringing in" }), bitsB]));
      setup.appendChild(line("While a clip shoutout plays", clips, [el("span", { text: "bringing in" }), clipsB]));
      var on = tick("You and moderators can type a command in chat", config.on);
      var word = el("input", { type: "text", value: config.word, "aria-label": "Chat word", style: "width:120px" });
      setup.appendChild(row([on.node, word]));
      setup.appendChild(soft("For example " + config.word + " split, " + config.word + " pip 60 or " + config.word + " back. Channel point rewards and When things happen can make a move too, and so can the Shortcuts page."));
      setup.appendChild(row([button("Save", function () {
        api("moves", { a: a.value, b: b.value, side: side.value, corner: corner.value, fill: fill.box.checked, seconds: parseInt(seconds.value, 10),
          bits: bits.value, clips: clips.value, bitsB: bitsB.value, clipsB: clipsB.value, on: on.box.checked, word: word.value })
          .then(function (r) { ui.toast("Saved."); showState(r); showSetup(r, found); }).catch(ui.failed);
      }, "primary")]));
    }
    api("moves").then(function (d) {
      showState(d); showTries(d, null); showSetup(d, null);
      api("moves/sources").then(function (found) { showTries(d, found); showSetup(d, found); }).catch(function (e) { showSetup(d, null, e.message); });
    }).catch(ui.failed);
    ui.onRefresh(function () { api("moves").then(showState).catch(function () {}); });
  }
  window.StreamViews = window.StreamViews || {};
  window.StreamViews.moves = movesView;
  window.StreamMoveChooser = chooser;
}());
