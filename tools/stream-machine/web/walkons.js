/* Copyright (c) 2026 Jordan Lee (https://ko-fi.com/journeyingjordan). Released under the MIT licence: this notice must be kept in copies and substantial portions of the code. See LICENSE. */
/* The Walk-ons page: for Tier 2 and for Tier 3, the tier's own entrance and personal ones for anybody named under it. */
(function () {
  "use strict";
  var PLACES = { full: "Filling the screen", centre: "In the middle", bottom: "At the bottom", top: "At the top", "bottom-left": "Bottom left", "bottom-right": "Bottom right", "top-left": "Top left", "top-right": "Top right" };
  var EFFECTS = { none: "No effect", confetti: "Confetti", sparkles: "Sparkles", hearts: "Rising hearts", spotlight: "Spotlight" };

  var TIERS = { "2": "Tier 2 walk-ons", "3": "Tier 3 walk-ons" };

  function walkons(ui) {
    var el = ui.el, button = ui.button, api = ui.api, view = ui.view;
    function card(title, kids) { return el("div", { "class": "card", style: "margin-top:12px" }, [el("h2", { text: title })].concat(kids)); }
    function soft(text) { return el("p", { "class": "soft", text: text }); }
    function row(kids) { return el("div", { "class": "row", style: "margin-top:6px" }, kids); }
    function tick(label, on) { var box = el("input", { type: "checkbox", checked: on }); return { box: box, node: el("label", { "class": "row" }, [box, el("span", { text: label })]) }; }
    function text(value, label, more) { return el("input", Object.assign({ type: "text", value: value || "", "aria-label": label, placeholder: label }, more || {})); }
    function number(value, min, max, label, step) { return el("input", { type: "number", value: value, min: min, max: max, step: step || 1, "aria-label": label, style: "width:80px" }); }
    function pick(value, choices, label) { return el("select", { "aria-label": label }, Object.keys(choices).map(function (k) { return el("option", { value: k, text: choices[k], selected: k === value }); })); }
    function chooser(input, accept, label) {
      var file = el("input", { type: "file", accept: accept, style: "display:none", "aria-label": label + " file", onchange: function () { if (file.files[0]) ui.upload(file.files[0], input, function () {}); file.value = ""; } });
      return [button(label, function () { file.click(); }), file];
    }

    view.appendChild(el("h2", { text: "Walk-ons" }));
    view.appendChild(soft("When a Tier 2 or Tier 3 subscriber says their first thing in a stream, they make an entrance. Each tier is switched on by itself, with a walk-on of its own and personal ones for the people you name under it. Twitch is asked what they are subscribed at before anything plays, and nobody walks on twice in a stream."));
    var host = el("div");
    view.appendChild(host);

    // One walk-on's choices. `read` gives them back as the app keeps them.
    function editor(walk) {
      var sound = text(walk.sound, "Track", { "class": "grow" }), start = number(walk.start, 0, 3600, "Start at, seconds", 0.1), seconds = number(walk.seconds, 1, 60, "Lasts, seconds"), volume = number(walk.volume, 0, 100, "Volume");
      var fade = tick("Fade in and out", walk.fade);
      var picture = text(walk.picture, "Video or picture", { "class": "grow" }), place = pick(walk.place, PLACES, "Where it goes"), size = number(walk.size, 10, 100, "Size, percent of the screen");
      var effect = pick(walk.effect, EFFECTS, "Effect"), layers = { "": "No layer" };
      ui.state().canvases.forEach(function (c) { layers[c.id] = "Canvas: " + c.name; });
      ui.state().overlays.forEach(function (o) { layers[o.id] = "Overlay: " + o.name; });
      var layer = pick(walk.layer, layers, "A layer of their own");
      var words = text(walk.words, "Words on stream, such as: Here comes {user}!", { "class": "grow", maxlength: "200" });
      var message = text(walk.message, "Say in chat (optional): Welcome in, {user}!", { "class": "grow", maxlength: "450" });
      var shout = tick("Give them a shoutout too", walk.shoutout);
      var heard = null;
      var nodes = [
        row([sound].concat(chooser(sound, ".mp3,.wav,.ogg,.m4a,.webm", "Choose a track"), [button("Hear it", function () {
          if (heard) { heard.pause(); heard = null; return; }
          if (!sound.value) return ui.toast("Choose a track first.", true);
          heard = new Audio(sound.value); heard.volume = Math.max(0, Math.min(1, (parseInt(volume.value, 10) || 0) / 100));
          var from = parseFloat(start.value) || 0, mine = heard;
          heard.addEventListener("loadedmetadata", function () { mine.currentTime = from; }, { once: true });
          heard.play().catch(function () { ui.toast("That track could not be played.", true); });
          setTimeout(function () { mine.pause(); if (heard === mine) heard = null; }, (parseInt(seconds.value, 10) || 8) * 1000);
        })])),
        row([el("span", { text: "Play from" }), start, el("span", { text: "seconds in, for" }), seconds, el("span", { text: "seconds, volume" }), volume, fade.node]),
        row([picture].concat(chooser(picture, ".mp4,.webm,.png,.jpg,.jpeg,.gif,.webp", "Choose a video or picture"))),
        row([place, el("span", { text: "size %" }), size, effect, layer]),
        row([words]), row([message]), row([shout.node])];
      return { nodes: nodes, read: function () {
        return { sound: sound.value, start: parseFloat(start.value) || 0, seconds: parseInt(seconds.value, 10), volume: parseInt(volume.value, 10), fade: fade.box.checked,
          picture: picture.value, place: place.value, size: parseInt(size.value, 10), effect: effect.value, layer: layer.value, words: words.value, message: message.value, shoutout: shout.box.checked };
      } };
    }

    function draw(d) {
      host.textContent = "";
      var master = tick("Walk-ons are on", d.on), live = tick("Only while the stream is live", d.liveOnly), tiers = {};
      var stage = ui.state().stage;
      host.appendChild(card("Where they show", [soft("They play on the stage, a browser source of its own, shared with reward sounds. Make it the size of your canvas and put it above everything else."),
        row([text(stage.url, "Stage address", { readonly: "readonly", "class": "url" }), button("Copy", function () { ui.copyText(stage.url); }), ui.state().remote ? null : button("Add to OBS", function () { ui.addToObs("stage"); }), el("span", { "class": "soft", text: d.stage ? "Open." : "Not open yet." })]),
        row([master.node, live.node]),
        row([el("span", { "class": "soft", text: d.walked + (d.walked === 1 ? " person has" : " people have") + " walked on this stream." }), button("Let everybody walk on again", function () { api("walkons/again", {}).then(draw).catch(ui.failed); })]),
        d.problem ? el("p", { style: "color:var(--bad)", text: d.problem }) : null]));

      function readPerson(p) { return Object.assign(p.editor.read(), { login: p.login.value.trim().replace(/^@/, "").toLowerCase(), on: p.on.box.checked }); }
      function everything() {
        var out = {};
        ["2", "3"].forEach(function (t) { out[t] = Object.assign(tiers[t].editor.read(), { on: tiers[t].on.box.checked, people: tiers[t].people.map(readPerson) }); });
        return { on: master.box.checked, liveOnly: live.box.checked, tiers: out };
      }
      function save() { return api("walkons", everything()).then(function (r) { ui.toast("Saved."); return r; }); }
      function tryOne(tier, login) { save().then(function () { return api("walkons/test", { tier: tier, login: login || "" }); }).then(function (r) { ui.toast(r.stage ? "Playing on the stage." : "Played, though the stage is not open anywhere.", !r.stage); }).catch(ui.failed); }

      // Somebody's own walk-on, under one tier. `opened` shows it unfolded, as when it has just been added.
      function add(t, person, opened) {
        var mine = tiers[t], other = t === "2" ? "3" : "2";
        var login = text(person.login, "Their Twitch name", { style: "width:200px" }), on = tick("On", person.on !== false), e = editor(person), summary = el("summary");
        function name() { summary.textContent = (login.value || "A new person") + (on.box.checked ? "" : " (off)"); }
        var one = { login: login, on: on, editor: e };
        var box = el("details", {}, [summary].concat([row([login, on.node])], e.nodes, [row([
          button("Save and test it", function () { tryOne(t, readPerson(one).login); }),
          button("Copy to Tier " + other, function () {
            var copy = readPerson(one);
            if (!copy.login) return ui.toast("Give them their Twitch name first.", true);
            if (tiers[other].people.some(function (p) { return readPerson(p).login === copy.login; })) return ui.toast(copy.login + " already has one on Tier " + other + ".", true);
            add(other, copy, true); ui.toast("Copied to Tier " + other + ". Change what you like, then save.");
          }),
          button("Remove", function () { mine.people.splice(mine.people.indexOf(one), 1); box.remove(); }, "danger")])]));
        login.addEventListener("input", name); on.box.addEventListener("change", name); name();
        box.open = !!opened; mine.people.push(one); mine.list.appendChild(box);
      }

      ["2", "3"].forEach(function (t) {
        var on = tick("Tier " + t + " walk-ons are on", d.tiers[t].on), e = editor(d.tiers[t]);
        tiers[t] = { on: on, editor: e, people: [], list: el("div") };
        // A tier that is off folds away to its tick. It can still be unfolded to be set up before it is switched on.
        var inside = el("details", { "class": "tier" }, [el("summary"), soft("What a Tier " + t + " subscriber gets, unless they have one of their own below. Write {user} or {tier} in the words.")].concat(e.nodes, [
          row([button("Save and test it", function () { tryOne(t); })]),
          el("h3", { text: "Walk-ons of their own" }), soft("Somebody named here gets this on Tier " + t + " in place of the one above. Switched off, they get the one above."), tiers[t].list,
          // A new one starts as a copy of the tier's, ready to be made theirs.
          row([button("Add a person to Tier " + t, function () { add(t, Object.assign({}, tiers[t].editor.read(), { login: "", on: true }), true); })])]));
        function label() {
          var mine = tiers[t].people.length;
          inside.firstChild.textContent = "Tier " + t + " entrance and people" + (mine ? " (" + mine + (mine === 1 ? " person" : " people") + " of their own)" : "") + (on.box.checked ? "" : ", off");
        }
        inside.open = d.tiers[t].on;
        on.box.addEventListener("change", function () { inside.open = on.box.checked; label(); });
        inside.addEventListener("toggle", label);
        host.appendChild(card(TIERS[t], [row([on.node]), inside]));
        d.tiers[t].people.forEach(function (p) { add(t, p, false); });
        label();
      });
      host.appendChild(row([button("Save walk-ons", function () { save().then(draw).catch(ui.failed); }, "primary")]));
    }
    api("walkons").then(draw).catch(ui.failed);
  }

  window.StreamViews = window.StreamViews || {};
  window.StreamViews.walkons = walkons;
}());
