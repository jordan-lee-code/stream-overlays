/* Copyright (c) 2026 Jordan Lee (https://ko-fi.com/journeyingjordan). Released under the MIT licence: this notice must be kept in copies and substantial portions of the code. See LICENSE. */
/* The Scene moves page: a list of moves for each OBS scene, built from the sources that scene really has, and what sets
 * one off. */
(function () {
  "use strict";
  var KINDS = { split: "Split screen", stack: "Stacked", pip: "Picture in picture", squeeze: "TV squeeze" };
  var SPOTS = ["top-left", "top", "top-right", "left", "middle", "right", "bottom-left", "bottom", "bottom-right"];
  function spotName(spot) { return spot.replace("-", " "); }

  // A drop down of the moves by name, for the other pages that can set one off.
  function chooser(ui, chosen, none) {
    var el = ui.el, list = el("select", { "aria-label": "Scene move" });
    function fill(names) {
      var value = list.value || chosen || "";
      list.textContent = "";
      list.appendChild(el("option", { value: "", text: none || "No scene move" }));
      names.forEach(function (name) { list.appendChild(el("option", { value: name, text: name })); });
      SPOTS.forEach(function (spot) { list.appendChild(el("option", { value: "cam-" + spot, text: "Camera to the " + spotName(spot) })); });
      ["up", "down", "left", "right"].forEach(function (way) { list.appendChild(el("option", { value: "swipe-" + way, text: "Swipe scene " + way })); });
      list.value = value;
    }
    list.offer = fill;
    fill(chosen ? [chosen] : []);
    ui.api("moves").then(function (d) { fill(chosen && !/^(swipe|cam)-/.test(chosen) && d.names.indexOf(chosen) === -1 ? d.names.concat(chosen) : d.names); }).catch(function () {});
    return list;
  }

  function movesView(ui) {
    var el = ui.el, button = ui.button, api = ui.api, view = ui.view;
    function soft(text) { return el("p", { "class": "soft", text: text }); }
    function row(kids) { return el("div", { "class": "row", style: "margin-top:6px;flex-wrap:wrap" }, kids); }
    function card(title, kids) { return el("div", { "class": "card", style: "margin-top:12px" }, [el("h2", { text: title })].concat(kids)); }
    function labelled(text, control) { return el("label", { "class": "row", style: "gap:4px" }, [el("span", { "class": "soft", text: text }), control]); }
    function select(values, chosen, label) {
      return el("select", { "aria-label": label }, values.map(function (v) { return el("option", { value: v[0], text: v[1], selected: v[0] === chosen }); }));
    }
    var state = el("div"), listing = el("div"), setup = el("div"), feed = el("div");
    var data = null, found = null, asked = "", seen = "", choosers = [], dragging = false;
    view.appendChild(el("h2", { text: "Scene moves" }));
    view.appendChild(soft("OBS slides one source aside to bring in another, and the new layout stays until you ask for something else. Each scene has its own moves, made from the sources in it. It needs OBS connected, on the OBS page."));
    view.appendChild(state);
    var panes = [["This scene", card("Main content, camera and moves", [listing])], ["Switching scenes", card("Swiping between scenes", [feed])],
      ["Setting moves off", card("From alerts, chat and elsewhere", [setup])]];
    var tabs = panes.map(function (pane, i) {
      var tab = button(pane[0], function () { open(i); });
      tab.setAttribute("role", "tab");
      return tab;
    });
    function open(i) {
      panes.forEach(function (pane, n) {
        pane[1].hidden = n !== i;
        tabs[n].className = n === i ? "primary" : "";
        tabs[n].setAttribute("aria-selected", n === i);
      });
    }
    view.appendChild(el("div", { "class": "row", role: "tablist", style: "margin-top:12px" }, tabs));
    panes.forEach(function (pane) { view.appendChild(pane[1]); });
    open(0);

    function showState(d) {
      state.textContent = "";
      var moved = Object.keys(d.moved);
      var words = moved.length ? "Moved: " + moved.map(function (scene) { return scene + " (" + d.moved[scene] + ")"; }).join(", ") + "." : "Every scene is as you set it up.";
      function back(every) { return function () { api("moves/back", { every: every }).then(function () { window.setTimeout(function () { api("moves").then(showState); }, 900); }).catch(ui.failed); }; }
      state.appendChild(row([button("Put this scene back", back(false), moved.length ? "primary" : ""), moved.length > 1 ? button("Put every scene back", back(true)) : null,
        el("span", { "class": "soft", text: words })]));
      if (d.problem) state.appendChild(el("p", { style: "color:var(--bad)", text: d.problem }));
    }

    function look(scene) {
      asked = scene || "";
      return api("moves/sources" + (asked ? "?scene=" + encodeURIComponent(asked) : "")).then(function (d) {
        found = d; seen = JSON.stringify(d);
        showList(); showSetup(); showFeed();
      }).catch(function (e) { found = null; seen = ""; showList(e.message); showFeed(); });
    }

    function showList(trouble) {
      listing.textContent = "";
      var made = data.config.scenes;
      if (!found) {
        listing.appendChild(soft(trouble || "Asking OBS what is in your scenes."));
        Object.keys(made).forEach(function (scene) { listing.appendChild(soft(scene + ": " + made[scene].map(function (r) { return r.name; }).join(", "))); });
        return;
      }
      var scene = found.scene, here = scene === found.current, rows = [];
      var picker = select(found.scenes.map(function (s) {
        return [s, s + (s === found.current ? " (showing now)" : "") + (made[s] ? ", " + made[s].length + (made[s].length === 1 ? " move" : " moves") : "")];
      }), scene, "Scene");
      picker.addEventListener("change", function () { look(picker.value === found.current ? "" : picker.value); });
      listing.appendChild(row([el("span", { text: "Scene" }), picker, button("Look again", function () { look(asked); })]));
      listing.appendChild(soft("Sources in " + scene + ": " + (found.sources.join(", ") || "none") + "."));
      var gone = Object.keys(Object.assign({}, made, data.config.stage)).filter(function (s) { return found.scenes.indexOf(s) === -1; });
      gone.forEach(function (name) {
        listing.appendChild(row([el("span", { style: "color:var(--warn)", text: "Settings are saved for " + name + ", which is no longer a scene in OBS." }),
          button("Use them for " + scene, function () { api("moves", { rename: name, to: scene }).then(function (d) { data = d; showList(); }).catch(ui.failed); }),
          button("Forget them", function () { api("moves", { forget: name }).then(function (d) { data = d; showList(); }).catch(ui.failed); }, "danger")]));
      });
      if (!made[scene]) listing.appendChild(showSetupScene(scene, data.config.stage[scene] || {}));
      showStage(scene, here);
      listing.appendChild(el("h3", { text: "Moves" }));
      var host = el("div");
      listing.appendChild(host);

      function save() {
        return api("moves", { scene: scene, rows: rows.map(function (r) { return r.read(); }) }).then(function (d) {
          data = d;
          choosers.forEach(function (list) { list.offer(d.names); });
          return d;
        });
      }
      var main = (data.config.stage[scene] || {}).main;
      function sources(chosen, none, label) {
        var values = [["", none]].concat(found.sources.map(function (s) { return [s, s]; }));
        if (chosen && found.sources.indexOf(chosen) === -1) values.push([chosen, chosen + " (not in this scene)"]);
        return select(values, chosen, label);
      }
      function add(one) {
        var name = el("input", { type: "text", value: one.name, "aria-label": "Name", style: "width:120px", maxlength: 30 });
        var move = select(Object.keys(KINDS).map(function (k) { return [k, KINDS[k]]; }), one.move, "Kind of move");
        var a = sources(one.a, main ? "Main content (" + main + ")" : "Choose A", "Source A"), b = sources(one.b, "Nothing", "Source B");
        var side = select([["left", "A on the left"], ["right", "A on the right"]], one.side, "Side");
        var corner = select(data.corners.map(function (c) { return [c, "A " + c.replace("-", " ")]; }), one.corner, "Corner");
        var cam = select([["", "stays put"]].concat(SPOTS.map(function (spot) { return [spot, spotName(spot)]; })), one.cam || "", "Camera goes to");
        var camWrap = labelled("Camera", cam);
        var bWrap = labelled("B", b), node;
        function shape() {
          camWrap.hidden = !(data.config.stage[scene] || {}).camera;
          side.hidden = move.value !== "split";
          corner.hidden = move.value !== "pip";
        }
        var held = { read: function () {
          return { name: name.value, move: move.value, a: a.value, b: b.value, side: side.value, corner: corner.value, cam: cam.value };
        } };
        var tryIt = button("Try", function () { save().then(function () { return api("moves/try", { move: held.read().name.trim().toLowerCase().replace(/ /g, "-") }); }).then(showState).catch(ui.failed); });
        tryIt.disabled = !here;
        node = el("div", { style: "padding:8px 0;border-bottom:1px solid var(--rule)" }, [
          row([labelled("Name", name), move, labelled("A", a), bWrap, side, corner, camWrap, tryIt,
            button("Remove", function () { rows.splice(rows.indexOf(held), 1); node.remove(); save().then(showList.bind(null, "")).catch(ui.failed); }, "danger")])]);
        [name, move, a, b, side, corner, cam].forEach(function (control) {
          control.addEventListener("change", function () { shape(); save().then(showState).catch(ui.failed); });
        });
        shape();
        rows.push(held);
        host.appendChild(node);
      }
      (made[scene] || []).forEach(add);
      if (!rows.length) host.appendChild(soft("No moves in this scene yet."));
      listing.appendChild(row([button("Add a move", function () {
        var names = rows.map(function (r) { return r.read().name; }), name = "split", n = 2;
        while (names.indexOf(name) !== -1) name = "split" + n++;
        add({ name: name, move: "split", a: "", b: "", side: "left", corner: data.corners[0], cam: "" });
        save().then(function () { showList(); }).catch(ui.failed);
      }, "primary")]));
      listing.appendChild(soft(here ? "Changes are kept as you make them. A move stays until you ask for another or put the scene back. Try really makes the move, so use it before you are live." :
        "Changes are kept as you make them. To try these, switch OBS to " + scene + " and press Look again."));
    }

    // One go for a new scene: its main content, the usual moves between that and a second source, and the two overlays that
    // go with them.
    function showSetupScene(scene, stage) {
      var host = el("div");
      var main = select([["", "Main content"]].concat(found.sources.map(function (s) { return [s, s]; })), stage.main, "Set up: main content");
      var other = select([["", "Second source"]].concat(found.sources.map(function (s) { return [s, s]; })), "", "Set up: second source");
      host.appendChild(soft("Start here for a new scene. This adds split, stacked, picture in picture and TV squeeze between the two, and puts the Move Edge overlay on top and the Background underneath."));
      host.appendChild(row([labelled("Main content", main), labelled("Brings in", other), button("Set up this scene", function () {
        if (!main.value || !other.value || main.value === other.value) { ui.toast("Choose two different sources first.", true); return; }
        function overlay(kind) {
          var have = ui.state().overlays.filter(function (o) { return o.overlay === kind; })[0];
          return have ? Promise.resolve(have.id) : api("overlays", { overlay: kind }).then(function (r) {
            return ui.dressNew(r.id).then(function () { return ui.load(); }).then(function () { return r.id; });
          });
        }
        overlay("move-edge").then(function (edge) {
          return overlay("background").then(function (back) { return api("moves/setup", { scene: scene, main: main.value, other: other.value, edge: edge, background: back }); });
        }).then(function (d) { data = d; ui.toast(scene + " is set up."); look(asked); }).catch(ui.failed);
      }, "primary")]));
      return host;
    }

    // A small picture of the screen: the main content filling it, and the camera to drag to any of nine spots.
    function board(stage, here, drop) {
      var at = { "top-left": [0, 0], top: [1, 0], "top-right": [2, 0], left: [0, 1], middle: [1, 1], right: [2, 1], "bottom-left": [0, 2], bottom: [1, 2], "bottom-right": [2, 2] };
      var wide = Math.max(18, Math.min(40, stage.size)), gap = 2;
      var screen = el("div", { role: "group", "aria-label": "Where the camera sits", style: "position:relative;width:min(480px,100%);aspect-ratio:" + found.width + "/" + found.height +
        ";background:var(--rule);border-radius:10px;overflow:hidden;touch-action:none;user-select:none" + (here ? "" : ";opacity:.55") });
      var behind = el("div", { "class": "soft", style: "position:absolute;inset:0;display:flex;align-items:center;justify-content:center;pointer-events:none", text: stage.main || "Main content" });
      screen.appendChild(behind);
      // The scene as OBS draws it now, behind the spots, so they are placed on the real picture.
      api("moves/preview?scene=" + encodeURIComponent(found.scene)).then(function (r) {
        if (!r.image) return;
        screen.style.background = "var(--rule) center / cover no-repeat url(" + r.image + ")";
        behind.hidden = true;
      }).catch(function () { /* the plain board is still there */ });
      function place(node, spot) {
        node.style.left = [gap, 50 - wide / 2, 100 - wide - gap][at[spot][0]] + "%";
        node.style.top = [gap * 16 / 9, 50 - wide / 2, 100 - wide - gap * 16 / 9][at[spot][1]] + "%";
      }
      function zone(spot) {
        var z = el("button", { type: "button", "aria-label": "Camera to the " + spotName(spot), title: spotName(spot),
          style: "position:absolute;width:" + wide + "%;height:" + wide + "%;border:1px dashed var(--soft);background:transparent;border-radius:6px;padding:0;min-width:0" });
        place(z, spot);
        z.disabled = !here;
        z.addEventListener("click", function () { settle(spot); });
        screen.appendChild(z);
        return z;
      }
      var zones = SPOTS.map(zone);
      var tile = el("div", { text: stage.camera, style: "position:absolute;width:" + wide + "%;height:" + wide + "%;box-sizing:border-box;border:2px solid var(--accent, #bf94ff);border-radius:6px;background:var(--card, #1d1930);" +
        "display:flex;align-items:center;justify-content:center;overflow:hidden;white-space:nowrap;cursor:" + (here ? "grab" : "default") +
        ";box-shadow:0 2px 6px rgba(0,0,0,.4);transition:left .35s cubic-bezier(.3,1.4,.5,1),top .35s cubic-bezier(.3,1.4,.5,1),transform .15s ease,box-shadow .15s ease" });
      place(tile, stage.spot);
      screen.appendChild(tile);
      function lift(up) {
        tile.style.transform = up ? "scale(1.12) rotate(-2deg)" : "";
        tile.style.boxShadow = up ? "0 14px 26px rgba(0,0,0,.6)" : "0 2px 6px rgba(0,0,0,.4)";
        tile.style.cursor = up ? "grabbing" : "grab";
      }
      function settle(spot) {
        stage.spot = spot;
        lift(false);
        place(tile, spot);
        drop(spot);
      }
      function nearest(x, y) { return SPOTS[Math.min(2, Math.floor(y * 3)) * 3 + Math.min(2, Math.floor(x * 3))]; }
      var held = null;
      tile.addEventListener("pointerdown", function (e) {
        if (!here) return;
        var box = tile.getBoundingClientRect();
        held = { dx: e.clientX - box.left, dy: e.clientY - box.top };
        dragging = true;
        tile.setPointerCapture(e.pointerId);
        tile.style.transition = "transform .15s ease, box-shadow .15s ease";
        lift(true);
        e.preventDefault();
      });
      function over(e) {
        var r = screen.getBoundingClientRect();
        return nearest(Math.max(0, Math.min(0.999, (e.clientX - r.left) / r.width)), Math.max(0, Math.min(0.999, (e.clientY - r.top) / r.height)));
      }
      tile.addEventListener("pointermove", function (e) {
        if (!held) return;
        var r = screen.getBoundingClientRect();
        tile.style.left = (e.clientX - held.dx - r.left) / r.width * 100 + "%";
        tile.style.top = (e.clientY - held.dy - r.top) / r.height * 100 + "%";
        var spot = over(e);
        zones.forEach(function (z, i) { z.style.background = SPOTS[i] === spot ? "rgba(191,148,255,.28)" : "transparent"; });
      });
      function release(e, cancelled) {
        if (!held) return;
        held = null;
        dragging = false;
        tile.style.transition = "left .35s cubic-bezier(.3,1.4,.5,1),top .35s cubic-bezier(.3,1.4,.5,1),transform .15s ease,box-shadow .15s ease";
        zones.forEach(function (z) { z.style.background = "transparent"; });
        if (cancelled) { lift(false); place(tile, stage.spot); } else settle(over(e));
      }
      tile.addEventListener("pointerup", function (e) { release(e, false); });
      tile.addEventListener("pointercancel", function (e) { release(e, true); });
      return screen;
    }

    function showStage(scene, here) {
      var stage = Object.assign({ main: "", camera: "", size: 25, spot: "bottom-right" }, data.config.stage[scene]);
      function pick(chosen, none, label) {
        var values = [["", none]].concat(found.sources.map(function (s) { return [s, s]; }));
        if (chosen && found.sources.indexOf(chosen) === -1) values.push([chosen, chosen + " (not in this scene)"]);
        return select(values, chosen, label);
      }
      var main = pick(stage.main, "Choose it", "Main content"), camera = pick(stage.camera, "No camera", "Camera");
      var size = el("input", { type: "number", min: 8, max: 60, value: stage.size, "aria-label": "Camera size", style: "width:70px" });
      function keep() {
        return api("moves", { scene: scene, stage: { main: main.value, camera: camera.value, size: parseInt(size.value, 10) } })
          .then(function (d) { data = d; showList(); }).catch(function (e) { ui.failed(e); showList(); });
      }
      [main, camera, size].forEach(function (c) { c.addEventListener("change", keep); });
      listing.appendChild(el("h3", { text: "What this scene is built round" }));
      var fill = button("Fill the screen with it", function () { api("moves/fill", {}).then(showState).catch(ui.failed); });
      fill.disabled = !here || !stage.main;
      listing.appendChild(row([labelled("Main content", main), fill]));
      listing.appendChild(row([labelled("Camera", camera), labelled("Size, percent of the width", size)]));
      if (!stage.camera) return;
      var others = found.sources.filter(function (s) { return s !== stage.main && s !== stage.camera; });
      if (others.length || (stage.dodgers || []).length) {
        var chosen = {};
        var boxes = (stage.dodgers || []).concat(others.filter(function (s) { return (stage.dodgers || []).indexOf(s) < 0; })).map(function (s) {
          var box = el("input", { type: "checkbox", checked: (stage.dodgers || []).indexOf(s) >= 0 });
          chosen[s] = box;
          box.addEventListener("change", function () {
            api("moves", { scene: scene, stage: { dodgers: Object.keys(chosen).filter(function (n) { return chosen[n].checked; }) } })
              .then(function (d) { data = d; ui.toast("Saved."); }).catch(function (e) { ui.failed(e); box.checked = !box.checked; });
          });
          return el("label", { "class": "row" }, [box, el("span", { text: s })]);
        });
        listing.appendChild(el("details", {}, [el("summary", { text: "Other sources that step out of the way too" })].concat(
          [soft("Each moves to the nearest spot that is free, as the camera does, and never onto another.")], boxes)));
      }
      var others2 = found.scenes.filter(function (s) { return s !== scene; });
      if (others2.length) {
        var copyTo = {};
        listing.appendChild(el("details", {}, [el("summary", { text: "Use this scene's camera rules in other scenes" }),
          soft("Copies the camera, its size and spot, and the sources that step aside. Each scene keeps its own main content.")].concat(
          others2.map(function (s) { copyTo[s] = el("input", { type: "checkbox" }); return el("label", { "class": "row" }, [copyTo[s], el("span", { text: s })]); }),
          [button("Copy to the ticked scenes", function () {
            var to = Object.keys(copyTo).filter(function (s) { return copyTo[s].checked; });
            if (!to.length) return ui.toast("Tick a scene first.");
            api("moves", { copyStage: { from: scene, to: to } }).then(function (d) { data = d; ui.toast("Copied to " + to.length + (to.length === 1 ? " scene." : " scenes.")); }).catch(ui.failed);
          })])));
      }
      listing.appendChild(soft(here ? "Drag the camera to any of the nine spots, or click one. On stream it is picked up, carried there and dropped." :
        "To move the camera, switch OBS to " + scene + " and press Look again."));
      listing.appendChild(board(stage, here, function (spot) {
        api("moves/camera", { spot: spot }).then(function (d) { showState(d); window.setTimeout(function () { api("moves").then(function (r) { data = r; showState(r); }); }, 1500); }).catch(ui.failed);
      }));
    }

    function showFeed() {
      var config = data.config;
      feed.textContent = "";
      feed.appendChild(soft("Slides the whole screen from one scene to the next, like flicking through a video feed. Up and left go on to the next scene, down and right go back."));
      if (!found) return;
      if (!found.slide) feed.appendChild(el("p", { style: "color:var(--warn)", text: "One step first: in OBS, under Scene Transitions, press + and choose Slide. Then press Look again above." }));
      var boxes = found.scenes.map(function (name) {
        var box = el("input", { type: "checkbox", checked: !config.feed.length || config.feed.indexOf(name) !== -1 });
        return { name: name, box: box, node: el("label", { "class": "row", style: "gap:6px;margin-right:14px" }, [box, el("span", { text: name })]) };
      });
      var ms = el("input", { type: "number", min: 150, max: 3000, step: 50, value: config.swipeMs, "aria-label": "Swipe milliseconds", style: "width:90px" });
      function keep() {
        var ticked = boxes.filter(function (b) { return b.box.checked; }).map(function (b) { return b.name; });
        return api("moves", { feed: ticked, swipeMs: parseInt(ms.value, 10) }).then(function (d) { data = d; return d; });
      }
      boxes.forEach(function (b) { b.box.addEventListener("change", function () { keep().catch(ui.failed); }); });
      ms.addEventListener("change", function () { keep().catch(ui.failed); });
      feed.appendChild(el("p", { "class": "soft", text: "Scenes in the feed, in the order OBS lists them:" }));
      feed.appendChild(row(boxes.map(function (b) { return b.node; })));
      feed.appendChild(row([el("span", { text: "Each swipe takes" }), ms, el("span", { text: "milliseconds" })]));
      var edge = ui.state().overlays.filter(function (o) { return o.overlay === "move-edge"; })[0];
      feed.appendChild(row([el("span", { "class": "soft", text: "For the divider to ride between two scenes, the Move Edge source has to be in each of them, on top." }),
        button("Put the edge in these scenes", function () {
          var scenes = boxes.filter(function (b) { return b.box.checked; }).map(function (b) { return b.name; });
          if (!window.confirm("Add the Move Edge source, on top, to these OBS scenes: " + scenes.join(", ") + "?")) return;
          var made = edge ? Promise.resolve(edge.id) : api("overlays", { overlay: "move-edge" }).then(function (r) { return ui.dressNew(r.id).then(function () { return ui.load(); }).then(function () { return r.id; }); });
          made.then(function (id) {
            return scenes.reduce(function (done, scene) { return done.then(function () { return api("obs/add", { id: id, scene: scene, width: found.width, height: found.height }); }); }, Promise.resolve());
          }).then(function () { ui.toast("The edge is in " + scenes.length + " scenes."); look(""); }).catch(ui.failed);
        })]));
      feed.appendChild(row([["up", "\u2191 Up"], ["down", "\u2193 Down"], ["left", "\u2190 Left"], ["right", "\u2192 Right"]].map(function (way) {
        var b = button(way[1], function () { keep().then(function () { return api("moves/swipe", { direction: way[0] }); }).then(function () { window.setTimeout(function () { look(""); api("moves").then(showState); }, parseInt(ms.value, 10) + 600); }).catch(ui.failed); });
        b.disabled = !found.slide;
        return b;
      })));
      feed.appendChild(soft("These really change scene, so use them before you are live. In chat, " + config.word + " swipe up, or add a scene's name to go straight there. Shortcuts, rewards and When things happen can swipe too."));
    }

    function showSetup() {
      var config = data.config;
      setup.textContent = "";
      function tick(label, on) { var box = el("input", { type: "checkbox", checked: on }); return { box: box, node: el("label", { "class": "row" }, [box, el("span", { text: label })]) }; }
      var bits = chooser(ui, config.bits), clips = chooser(ui, config.clips);
      choosers = [bits, clips];
      var on = tick("You and moderators can type a command in chat", config.on);
      var dodge = tick("The camera steps out of the way of alerts, then comes back", config.dodge);
      var word = el("input", { type: "text", value: config.word, "aria-label": "Chat word", style: "width:120px" });
      setup.appendChild(row([el("span", { style: "min-width:210px", text: "While a bit alert plays" }), bits]));
      setup.appendChild(row([el("span", { style: "min-width:210px", text: "While a clip shoutout plays" }), clips]));
      setup.appendChild(soft("Those make the move of that name in whichever scene is showing, for as long as the alert or clip plays, then return it to how it was. A scene without one stays as it is."));
      setup.appendChild(dodge.node);
      setup.appendChild(soft("This works for bit alerts, clip shoutouts and raid welcomes, and the Alert Box, wherever their source is in the scene showing."));
      var passive = {};
      setup.appendChild(el("h3", { text: "Keep the camera clear of sources in OBS" }));
      setup.appendChild(soft("Whenever one of these is showing in the scene, the camera stays out of its way, with nothing else needing to be set up. It is looked at every couple of seconds."));
      (config.keepClearSources || []).concat((found ? found.sources : []).filter(function (s) { return (config.keepClearSources || []).indexOf(s) < 0; })).forEach(function (s) {
        passive[s] = tick(s, (config.keepClearSources || []).indexOf(s) >= 0);
        setup.appendChild(passive[s].node);
      });
      setup.appendChild(soft("Other programs, such as Streamer.bot, can claim part of the screen too: send a POST to /api/claim on this app with name, rect (left, top, width and height as shares of the screen, 0 to 1) and seconds, and send rect as null to release it."));
      var others = ui.state().overlays.filter(function (o) { return ["alert-box", "bit-alerts", "raid-welcome", "clip-shoutout", "move-edge", "background", "transitions"].indexOf(o.overlay) < 0; });
      var clear = {};
      if (others.length) {
        setup.appendChild(el("h3", { text: "Keep the camera clear of these too" }));
        setup.appendChild(soft("Tick an overlay that only shows now and then, such as a poll or a wheel, and the camera moves out of the way of whatever it has on screen, and back when it has gone. Leave out any that stay up all stream."));
        others.forEach(function (o) {
          clear[o.id] = tick(o.name, (config.keepClear || []).indexOf(o.id) >= 0);
          setup.appendChild(clear[o.id].node);
        });
      }
      setup.appendChild(row([on.node, word]));
      setup.appendChild(soft("For example " + config.word + " split, " + config.word + " split 60 to have it undo itself, or " + config.word + " back. Channel point rewards, When things happen and Shortcuts can make a move too."));
      var edged = ui.state().overlays.some(function (o) { return o.overlay === "move-edge"; });
      setup.appendChild(row([el("span", { "class": "soft", text: edged ? "The Move Edge overlay draws along the seam. Keep its source over the whole canvas, above both pictures." :
        "For an edge that looks to pull the new picture across, add the Move Edge overlay over your whole canvas, above both pictures." }),
        edged ? null : button("Add the edge", function () { api("overlays", { overlay: "move-edge" }).then(function (r) { return ui.dressNew(r.id); }).then(function () { return ui.load(); }).then(function () { ui.toast("Added. Put it in OBS from its page, as large as the canvas."); ui.go("moves"); }).catch(ui.failed); })]));
      setup.appendChild(soft("Wherever a move leaves space with nothing to fill it, what is underneath shows. The Background overlay, at the bottom of your scene, is made for that."));
      setup.appendChild(row([button("Save", function () {
        api("moves", { bits: bits.value, clips: clips.value, on: on.box.checked, dodge: dodge.box.checked, word: word.value,
          keepClearSources: Object.keys(passive).filter(function (s) { return passive[s].box.checked; }), keepClear: Object.keys(clear).filter(function (id) { return clear[id].box.checked; }).concat((config.keepClear || []).filter(function (id) { return !clear[id]; })) })
          .then(function (r) { data = r; ui.toast("Saved."); showState(r); showSetup(); }).catch(ui.failed);
      }, "primary")]));
    }

    api("moves").then(function (d) {
      data = d;
      showState(d); showList(); showSetup(); showFeed(); look("");
    }).catch(ui.failed);
    // Follows OBS: a source added or the scene changed shows up by itself, but never while a box is being filled in.
    ui.onRefresh(function () {
      api("moves").then(showState).catch(function () {});
      if (!data || dragging || listing.contains(document.activeElement)) return;
      api("moves/sources" + (asked ? "?scene=" + encodeURIComponent(asked) : "")).then(function (d) {
        if (JSON.stringify(d) !== seen && !dragging && !listing.contains(document.activeElement)) { found = d; seen = JSON.stringify(d); showList(); }
      }).catch(function () {});
    });
  }
  window.StreamViews = window.StreamViews || {};
  window.StreamViews.moves = movesView;
  window.StreamMoveChooser = chooser;
}());
