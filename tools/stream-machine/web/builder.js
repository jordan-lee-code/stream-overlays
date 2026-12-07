/* Copyright (c) 2026 Jordan Lee (https://ko-fi.com/journeyingjordan). Released under the MIT licence: this notice must be kept in copies and substantial portions of the code. See LICENSE. */
/* The editor for an overlay of your own: pieces are added, dragged and resized on a stage drawn by the same code that
 * draws them on stream, and each has its settings beside it. Nothing changes on stream until you save. */
(function () {
  "use strict";
  var TYPES = [["text", "Text"], ["media", "Picture or video"], ["shape", "Shape"], ["bar", "Bar"], ["list", "List"], ["timer", "Timer"]];
  var SHOWS = [["always", "All the time"], ["follow", "When someone follows"], ["sub", "On a sub"], ["gift", "On gifted subs"], ["cheer", "On bits"], ["tip", "On a tip"], ["raid", "On a raid"], ["redemption", "On a channel point reward"], ["command", "When you or a mod type a word"]];
  var ANIMS = [["fade", "Fades in"], ["pop", "Pops in"], ["slide-up", "Slides up"], ["slide-left", "Slides in from the right"], ["slide-right", "Slides in from the left"], ["none", "Just appears"]];
  var LISTS = [["follows", "Recent followers"], ["subs", "Recent subs"], ["cheers", "Recent cheers"], ["tips", "Recent tips"], ["raids", "Recent raids"], ["topcheers", "Top cheerers"], ["topgifts", "Top gifters"], ["queue", "Viewer queue, waiting"], ["playing", "Viewer queue, playing"]];
  var SIZES = [["1920x1080", "Whole screen, 1920 by 1080"], ["1080x1920", "Tall screen, 1080 by 1920"], ["900x200", "Bar, 900 by 200"], ["700x220", "Card, 700 by 220"], ["600x600", "Square, 600 by 600"]];

  function builder(ui, id, data) {
    var el = ui.el, button = ui.button, api = ui.api, view = ui.view;
    var design, chosen = null, drawn = null, dirty = false, live = { values: {}, lists: {} };
    try { design = JSON.parse(data.fieldData.design || ""); } catch (e) { design = { w: 1920, h: 1080, layers: [] }; }

    function soft(text) { return el("p", { "class": "soft", text: text }); }
    function row(kids) { return el("div", { "class": "row", style: "margin-top:6px;flex-wrap:wrap" }, kids); }
    function card(title, kids) { return el("div", { "class": "card", style: "margin-top:12px" }, [el("h2", { text: title })].concat(kids)); }
    function select(value, label, options, change) {
      var node = el("select", { "aria-label": label }, options.map(function (o) { return el("option", { value: o[0], text: o[1], selected: String(value) === String(o[0]) }); }));
      node.addEventListener("change", function () { change(node.value); });
      return node;
    }
    function newId() { return Math.random().toString(36).slice(2, 9) + "x"; }

    var name = el("input", { type: "text", value: data.instance.name, "aria-label": "Name", style: "width:220px", maxlength: 60 });
    var mark = el("span", { "class": "soft" });
    function changed() { dirty = true; mark.textContent = "Not saved yet"; }
    function save() {
      return api("overlays/" + encodeURIComponent(id), { name: name.value, settings: { design: JSON.stringify(design) } }).then(function () {
        dirty = false; mark.textContent = "Saved. Your stream has it."; return ui.load();
      }).catch(ui.failed);
    }
    name.addEventListener("input", changed);

    var holder = el("div", { style: "position:relative;width:100%;background:repeating-conic-gradient(#2b2638 0 25%,#342e44 0 50%) 0 0/26px 26px;border-radius:10px;overflow:hidden;touch-action:none" });
    var layerList = el("div"), panel = el("div"), sizeBox = el("span");

    // ---- the stage ---------------------------------------------------------------------------------------------------
    function redraw() {
      if (drawn) drawn.destroy();
      var wide = holder.clientWidth || 800;
      holder.style.height = Math.min(wide * design.h / design.w, window.innerHeight * 0.6) + "px";
      drawn = window.StreamPieces.stage(holder, design, { editor: true });
      drawn.update(live);
      drawn.pieces.forEach(handle);
      choose(chosen);
    }
    function handle(part) {
      var node = part.node;
      node.style.cursor = "move";
      node.style.outline = "1px dashed rgba(255,255,255,.25)";
      node.addEventListener("pointerdown", function (e) { e.preventDefault(); e.stopPropagation(); choose(part.layer.id); drag(e, part, e.target.getAttribute("data-grow") ? "size" : "move"); });
    }
    function drag(e, part, how) {
      var box = drawn.canvas.getBoundingClientRect(), l = part.layer, from = { x: e.clientX, y: e.clientY, lx: l.x || 0, ly: l.y || 0, w: l.w || 40, h: l.h || 15 };
      function snap(v) { return Math.round(v * 2) / 2; }
      function move(ev) {
        var dx = 100 * (ev.clientX - from.x) / box.width, dy = 100 * (ev.clientY - from.y) / box.height;
        if (how === "size") { l.w = Math.max(1, snap(from.w + dx)); l.h = Math.max(1, snap(from.h + dy)); }
        else { l.x = snap(from.lx + dx); l.y = snap(from.ly + dy); }
        drawn.redraw(part);
        changed();
      }
      function up() { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); panelFor(); }
      window.addEventListener("pointermove", move); window.addEventListener("pointerup", up);
    }
    function found() { return design.layers.filter(function (l) { return l.id === chosen; })[0]; }
    function part() { return drawn.pieces.filter(function (p) { return p.layer.id === chosen; })[0]; }
    function choose(layerId) {
      chosen = layerId;
      drawn.pieces.forEach(function (p) {
        var mine = p.layer.id === chosen, grip = p.node.querySelector("[data-grow]");
        p.node.style.outline = mine ? "2px solid var(--accent)" : "1px dashed rgba(255,255,255,.25)";
        p.node.style.overflow = mine ? "visible" : "hidden";
        if (grip) grip.remove();
        if (mine) p.node.appendChild(el("i", { "data-grow": "1", title: "Drag to resize", style: "position:absolute;right:-7px;bottom:-7px;width:14px;height:14px;border-radius:4px;background:var(--accent);cursor:nwse-resize;z-index:3" }));
      });
      list(); panelFor();
    }

    // ---- the list of pieces ------------------------------------------------------------------------------------------
    function label(l) {
      var kind = TYPES.filter(function (t) { return t[0] === l.type; })[0][1];
      var more = l.type === "text" ? l.text : l.type === "list" ? l.source : l.type === "media" && l.src ? decodeURIComponent(l.src.split("/").pop()) : "";
      return kind + (more ? ": " + String(more).slice(0, 24) : "") + (l.show && l.show !== "always" ? " (on " + l.show + ")" : "");
    }
    function list() {
      layerList.textContent = "";
      if (!design.layers.length) layerList.appendChild(soft("Nothing yet. Add a piece above, or start from a template."));
      design.layers.slice().reverse().forEach(function (l) {
        var i = design.layers.indexOf(l);
        function swap(j) { if (j < 0 || j >= design.layers.length) return; design.layers.splice(i, 1); design.layers.splice(j, 0, l); changed(); redraw(); }
        layerList.appendChild(el("div", { "class": "row", style: "margin-top:4px" }, [
          el("button", { type: "button", "class": "grow", style: "text-align:left", "aria-pressed": String(l.id === chosen), text: label(l), onclick: function () { choose(l.id); } }),
          button("↑", function () { swap(i + 1); }), button("↓", function () { swap(i - 1); }),
          button("Copy", function () { var c = Object.assign({}, l, { id: newId(), x: (l.x || 0) + 3, y: (l.y || 0) + 3 }); design.layers.push(c); chosen = c.id; changed(); redraw(); }),
          button("×", function () { design.layers.splice(design.layers.indexOf(l), 1); if (chosen === l.id) chosen = null; changed(); redraw(); }, "danger")]));
      });
    }
    function add(type) {
      // Text is a share of the canvas height, so a short canvas needs a bigger share to be read.
      var made = { id: newId(), type: type, x: 25, y: 35, w: 50, h: 20, size: design.h < 300 ? 18 : design.h < 700 ? 9 : 6 };
      if (type === "text") made.text = "Your words here";
      if (type === "bar") Object.assign(made, { value: "{stream.bits}", of: "{goal.bits.target}", label: "{value} of {target}", h: 10, radius: 40 });
      if (type === "list") Object.assign(made, { source: "follows", item: "{name}", count: 5, h: 45 });
      if (type === "timer") Object.assign(made, { mode: "countdown", minutes: 5, done: "Here we go!" });
      if (type === "shape") Object.assign(made, { fill: "#12101ae6", radius: 30 });
      design.layers.push(made);
      chosen = made.id; changed(); redraw();
    }

    // ---- the chosen piece's settings ---------------------------------------------------------------------------------
    function panelFor() {
      var l = found();
      panel.textContent = "";
      if (!l) return panel.appendChild(soft("Choose a piece to change it."));
      function set(key, value, again) { l[key] = value; changed(); if (again) redraw(); else drawn.redraw(part()); }
      function line(name2, node) { panel.appendChild(el("div", { "class": "row", style: "margin-top:6px" }, [el("span", { style: "min-width:120px", text: name2 }), node])); }
      function words(name2, key, more) { var n = el("input", Object.assign({ type: "text", value: l[key] || "", "aria-label": name2, "class": "grow" }, more || {})); n.addEventListener("input", function () { set(key, n.value); }); line(name2, n); return n; }
      function number(name2, key, usual, step) { var n = el("input", { type: "number", value: l[key] === undefined ? usual : l[key], step: step || 1, "aria-label": name2, style: "width:100px" }); n.addEventListener("input", function () { var v = parseFloat(n.value); if (isFinite(v)) set(key, v); }); line(name2, n); }
      function colour(name2, key, usual) {
        var value = String(l[key] || usual), plain = /^#[0-9a-f]{6}/i.test(value) ? value.slice(0, 7) : "#000000";
        var pick = el("input", { type: "color", value: plain, "aria-label": name2, style: "width:48px;padding:1px;flex:0 0 auto" });
        var written = el("input", { type: "text", value: value, "aria-label": name2 + " as a code", style: "width:110px" });
        pick.addEventListener("input", function () { written.value = pick.value; set(key, pick.value); });
        written.addEventListener("input", function () { set(key, written.value); });
        line(name2, el("div", { "class": "row" }, [pick, written, button("None", function () { written.value = "transparent"; set(key, "transparent"); })]));
      }
      function pickOne(name2, key, usual, options, again) { line(name2, select(l[key] || usual, name2, options, function (v) { set(key, v, again); })); }
      function tick(name2, key, usual) { var n = el("input", { type: "checkbox", checked: l[key] === undefined ? usual : l[key], "aria-label": name2 }); n.addEventListener("change", function () { set(key, n.checked, true); }); line(name2, n); }
      function file(name2, key, accept, kind) {
        var n = el("input", { type: "text", value: l[key] || "", "aria-label": name2, readonly: "readonly", "class": "grow", placeholder: "None" });
        var chosenFile = el("input", { type: "file", accept: accept, style: "display:none", onchange: function () { if (chosenFile.files[0]) ui.upload(chosenFile.files[0], n, function (url) { set(key, url, true); panelFor(); }, "overlay:" + id); } });
        line(name2, el("div", { "class": "row grow" }, [n, button("Add", function () { chosenFile.click(); }), ui.mine(kind, n, function (url) { set(key, url, true); panelFor(); }, "overlay:" + id), l[key] ? button("Remove", function () { set(key, "", true); panelFor(); }) : null, chosenFile]));
      }

      if (l.type === "text") { var t = el("textarea", { rows: 2, "aria-label": "Words", "class": "grow" }); t.value = l.text || ""; t.addEventListener("input", function () { set("text", t.value); }); line("Words", t); panel.appendChild(soft("Live values go in curly brackets, such as {latest.follower}. See the list below.")); }
      if (l.type === "media") { file("File", "src", ".png,.jpg,.jpeg,.gif,.webp,.mp4,.webm", "picture"); pickOne("Fit", "fit", "contain", [["contain", "All of it shows"], ["cover", "Fills the box"], ["fill", "Stretched"]]); tick("Loop a video", "loop", true); tick("Silent", "muted", false); }
      if (l.type === "shape") { pickOne("Shape", "shape", "box", [["box", "Box"], ["circle", "Circle"]]); colour("Fill", "fill", "#bf94ff"); }
      if (l.type === "bar") { words("Counts", "value"); words("Towards", "of"); words("Label", "label"); panel.appendChild(soft("The label can use {value}, {target} and {percent}.")); colour("Bar colour", "fill", "#bf94ff"); colour("Empty colour", "track", "#2b2640"); tick("Fills upwards", "up", false); }
      if (l.type === "list") { pickOne("List of", "source", "follows", LISTS); words("Each line", "item"); number("How many", "count", 5); words("When empty", "empty"); }
      if (l.type === "timer") { pickOne("Kind", "mode", "countdown", [["countdown", "Counts down"], ["countup", "Counts up"], ["clock", "The time of day"]]); number("Minutes", "minutes", 5, 0.5); words("Before the time", "label"); words("At nought", "done"); }
      if (l.type !== "shape" && l.type !== "media") {
        words("Font", "font", { placeholder: "Baloo 2, or any Google font" });
        number("Text size (% of height)", "size", 6, 0.5);
        colour("Text colour", "color", "#ffffff");
        pickOne("Weight", "weight", 700, [[400, "Normal"], [700, "Bold"], [900, "Heavy"]]);
        pickOne("Across", "align", "center", [["left", "Left"], ["center", "Middle"], ["right", "Right"]]);
        pickOne("Down", "valign", "middle", [["top", "Top"], ["middle", "Middle"], ["bottom", "Bottom"]]);
        pickOne("Shadow", "shadow", "soft", [["soft", "Soft"], ["outline", "Outline"], ["none", "None"]]);
      }
      if (l.type !== "shape" && l.type !== "bar") colour("Behind it", "back", "transparent");
      number("Corner roundness", "radius", 0);
      number("Border", "border", 0);
      colour("Border colour", "borderColor", "#bf94ff");
      number("Left %", "x", 10, 0.5); number("Top %", "y", 10, 0.5); number("Width %", "w", 40, 0.5); number("Height %", "h", 15, 0.5);
      number("Turned, degrees", "rot", 0);
      number("Solidness %", "opacity", 100);
      pickOne("Shows", "show", "always", SHOWS, true);
      if (l.show && l.show !== "always") {
        if (l.show === "command") words("The word", "word", { placeholder: "!hype" });
        else if (["cheer", "tip", "raid", "gift", "sub"].indexOf(l.show) >= 0) number("At least", "least", 0);
        pickOne("Arrives", "anim", "fade", ANIMS);
        number("Stays, seconds", "seconds", 6);
        file("Sound as it appears", "sound", ".mp3,.wav,.ogg,.m4a,.webm", "sound");
        number("Volume", "volume", 60);
        panel.appendChild(soft("{event.name}, {event.amount} and {event.message} are about what set it off. Pieces for the same thing appear together."));
      }
    }

    // ---- the page ----------------------------------------------------------------------------------------------------
    view.appendChild(el("h2", { text: "Design your own" }));
    view.appendChild(row([name, button("Save", save, "primary"), mark, button("Copy its address for OBS", function () { ui.copyText(data.url); }),
      ui.state().remote ? null : button("Add to OBS", function () { save().then(function () { ui.addToObs(id, design.w, design.h); }); }),
      button("Remove this overlay", function () { if (window.confirm("Remove " + name.value + "?")) api("overlays/" + encodeURIComponent(id), undefined, "DELETE").then(ui.load).then(function () { ui.go("home"); }).catch(ui.failed); }, "danger")]));
    var templates = select("", "Start from a template", [["", "Start from a template..."]].concat(window.StreamTemplates.map(function (t, i) { return [i, t.name]; })), function (v) {
      if (v === "") return;
      if (design.layers.length && !window.confirm("Replace what is on the canvas with this template?")) return;
      var t = window.StreamTemplates[v];
      design = { w: t.w, h: t.h, layers: t.layers.map(function (l) { return Object.assign({ id: newId() }, JSON.parse(JSON.stringify(l))); }) };
      chosen = null; changed(); drawSize(); redraw();
      templates.value = "";
    });
    function drawSize() {
      sizeBox.textContent = "";
      var current = design.w + "x" + design.h, options = SIZES.slice();
      if (!options.some(function (s) { return s[0] === current; })) options.unshift([current, design.w + " by " + design.h]);
      sizeBox.appendChild(select(current, "Size of the canvas", options, function (v) { var p = v.split("x"); design.w = +p[0]; design.h = +p[1]; changed(); redraw(); }));
    }
    drawSize();
    view.appendChild(row(TYPES.map(function (t) { return button("+ " + t[1], function () { add(t[0]); }); }).concat([templates, sizeBox])));
    view.appendChild(el("div", { style: "margin-top:10px" }, [holder]));
    var tryRow = [el("span", { "class": "soft", text: "Try what appears:" })].concat([["follow", "Follow"], ["sub", "Sub"], ["gift", "Gift"], ["cheer", "Bits"], ["tip", "Tip"], ["raid", "Raid"], ["redemption", "Reward"], ["command", "Word"]].map(function (k) {
      return button(k[1], function () {
        var waiting = design.layers.filter(function (l) { return l.show === k[0]; });
        if (!waiting.length) return ui.toast("No piece is set to appear for that.", true);
        if (drawn) drawn.destroy();
        var show = window.StreamPieces.stage(holder, design, {});
        show.update(live);
        show.happen(k[0], { name: "Mossy", amount: 500, message: waiting[0].word || "lovely stream" });
        window.setTimeout(function () { show.destroy(); drawn = null; redraw(); }, Math.max.apply(null, waiting.map(function (l) { return l.seconds || 6; })) * 1000 + 600);
        drawn = show;
      });
    }));
    view.appendChild(row(tryRow));
    view.appendChild(el("div", { style: "display:flex;gap:12px;flex-wrap:wrap;align-items:flex-start" }, [
      el("div", { style: "flex:1 1 280px;min-width:0" }, [card("Pieces (top is in front)", [layerList])]),
      el("div", { style: "flex:2 1 380px;min-width:0" }, [card("This piece", [panel])])]));

    // ---- goals of your own, and the values there are -----------------------------------------------------------------
    var goalHost = el("div"), valueHost = el("div");
    view.appendChild(card("Goals of your own", [soft("A target in your own words, counted from what arrives. Show one with a bar: counts {mygoal.new-microphone}, towards {mygoal.new-microphone.target}."), goalHost]));
    view.appendChild(card("Live values you can use", [valueHost]));
    function drawGoals(goals) {
      goalHost.textContent = "";
      var rows = [];
      function addGoal(g) {
        var n = el("input", { type: "text", value: g.name || "", "aria-label": "Goal name", placeholder: "New microphone", maxlength: 40 });
        function num(v, label2, w) { return el("input", { type: "number", value: v, min: 0, step: "any", "aria-label": label2, style: "width:" + (w || 80) + "px" }); }
        var target = num(g.target || 100, "Target"), unit = el("input", { type: "text", value: g.unit || "", "aria-label": "Unit", placeholder: "£", style: "width:50px" }), count = num(g.count || 0, "So far");
        var worth = g.worth || { bits: 0.01, tips: 1, subs: 2.5, follows: 0 };
        var boxes = { bits: num(worth.bits, "Each bit counts"), tips: num(worth.tips, "Each tip unit counts"), subs: num(worth.subs, "Each sub counts"), follows: num(worth.follows, "Each follow counts") };
        var node = el("div", { "class": "card", style: "margin-top:8px" }, [
          row([n, el("span", { text: "aim" }), target, unit, el("span", { text: "so far" }), count, button("Start again", function () { count.value = 0; }), button("Remove", function () { rows.splice(rows.indexOf(one), 1); node.remove(); }, "danger")]),
          row([el("span", { "class": "soft", text: "Each bit counts" }), boxes.bits, el("span", { "class": "soft", text: "each tip unit" }), boxes.tips, el("span", { "class": "soft", text: "each sub" }), boxes.subs, el("span", { "class": "soft", text: "each follow" }), boxes.follows])]);
        var one = { read: function () { var w = {}; Object.keys(boxes).forEach(function (k) { w[k] = parseFloat(boxes[k].value) || 0; }); return { id: g.id, name: n.value, target: parseFloat(target.value), unit: unit.value, count: parseFloat(count.value) || 0, worth: w }; } };
        rows.push(one);
        goalHost.insertBefore(node, bar);
      }
      var bar = row([button("Add a goal", function () { addGoal({}); }), button("Save the goals", function () {
        api("goals", { goals: rows.map(function (r) { return r.read(); }) }).then(function (r) { ui.toast("Saved."); drawGoals(r.goals); look(); }).catch(ui.failed);
      })]);
      goalHost.appendChild(bar);
      goals.forEach(addGoal);
    }
    function drawValues() {
      valueHost.textContent = "";
      valueHost.appendChild(soft("Click one to copy it. The words beside it are what it holds now."));
      valueHost.appendChild(el("div", { style: "max-height:260px;overflow:auto;display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:4px" },
        Object.keys(live.values).sort().map(function (key) {
          return el("button", { type: "button", style: "text-align:left;overflow:hidden;white-space:nowrap;text-overflow:ellipsis", title: String(live.values[key]), onclick: function () { ui.copyText("{" + key + "}"); } },
            [el("code", { text: "{" + key + "}" }), el("span", { "class": "soft", text: " " + live.values[key] })]);
        })));
    }
    function look() { return api("values").then(function (d) { live = { values: d.values, lists: d.lists }; drawValues(); if (drawn) drawn.update(live); return d; }); }
    redraw();
    look().then(function (d) { drawGoals(d.goals); }).catch(ui.failed);
    ui.leaving(function () {
      if (dirty && !window.confirm("Leave without saving this design?")) return false;
      if (drawn) drawn.destroy();
      return true;
    });
  }

  window.StreamBuilder = builder;
}());
