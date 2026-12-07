/* Copyright (c) 2026 Jordan Lee (https://ko-fi.com/journeyingjordan). Released under the MIT licence: this notice must be kept in copies and substantial portions of the code. See LICENSE. */
/* The Walk-ons page: who may use them, and each person's own entrance. */
(function () {
  "use strict";
  var PLACES = { full: "Filling the screen", centre: "In the middle", bottom: "At the bottom", top: "At the top", "bottom-left": "Bottom left", "bottom-right": "Bottom right", "top-left": "Top left", "top-right": "Top right" };
  var EFFECTS = { none: "No effect", confetti: "Confetti", sparkles: "Sparkles", hearts: "Rising hearts", spotlight: "Spotlight" };

  function walkons(ui) {
    var el = ui.el, button = ui.button, api = ui.api, view = ui.view;
    function card(title, kids) { return el("div", { "class": "card", style: "margin-top:12px" }, [el("h2", { text: title })].concat(kids)); }
    function soft(text) { return el("p", { "class": "soft", text: text }); }
    function row(kids) { return el("div", { "class": "row", style: "margin-top:6px" }, kids); }
    function tick(label, on) { var box = el("input", { type: "checkbox", checked: on }); return { box: box, node: el("label", { "class": "row" }, [box, el("span", { text: label })]) }; }
    function text(value, label, more) { return el("input", Object.assign({ type: "text", value: value || "", "aria-label": label, placeholder: label }, more || {})); }
    function number(value, min, max, label, step) { return el("input", { type: "number", value: value, min: min, max: max, step: step || 1, "aria-label": label, style: "width:80px" }); }
    function pick(value, choices, label) { return el("select", { "aria-label": label }, Object.keys(choices).map(function (k) { return el("option", { value: k, text: choices[k], selected: k === value }); })); }
    // `whose` names the person's own folder, from the name as it stands in the box.
    function chooser(input, accept, label, kind, whose) {
      var file = el("input", { type: "file", accept: accept, style: "display:none", "aria-label": label + " file", onchange: function () { if (file.files[0]) ui.upload(file.files[0], input, function () {}, whose); file.value = ""; } });
      return [button(label, function () { file.click(); }), ui.mine(kind, input, function () {}, whose), file];
    }

    view.appendChild(el("h2", { text: "Walk-ons" }));
    view.appendChild(soft("Give a subscriber an entrance of their own, played with their first message of a stream. It goes with them as their subscription goes up or down. Twitch is asked what they are subscribed at before anything plays, and nobody walks on twice in a stream."));
    var host = el("div");
    view.appendChild(host);

    // One walk-on's choices. `read` gives them back as the app keeps them.
    function editor(walk, whose) {
      var sound = text(walk.sound, "Track", { "class": "grow" }), start = number(walk.start, 0, 3600, "Start at, seconds", 0.1), seconds = number(walk.seconds, 1, 60, "Lasts, seconds"), volume = number(walk.volume, 0, 100, "Volume");
      var fade = tick("Fade in and out", walk.fade);
      var picture = text(walk.picture, "Video or picture", { "class": "grow" }), place = pick(walk.place, PLACES, "Where it goes"), size = number(walk.size, 10, 100, "Size, percent of the screen");
      var effect = pick(walk.effect, EFFECTS, "Effect"), layers = { "": "No layer" };
      ui.state().canvases.forEach(function (c) { layers[c.id] = "Canvas: " + c.name; });
      ui.state().overlays.forEach(function (o) { layers[o.id] = "Overlay: " + o.name; });
      var layer = pick(walk.layer, layers, "A layer of their own");
      var words = text(walk.words, "Words on stream, such as: Here comes {user}!", { "class": "grow", maxlength: "200" });
      var message = text(walk.message, "Announce in chat (optional): Welcome in, {user}!", { "class": "grow", maxlength: "450" });
      var heard = null;
      var nodes = [
        row([sound].concat(chooser(sound, ".mp3,.wav,.ogg,.m4a,.webm", "Add a track", "sound", whose), [button("Hear it", function () {
          if (heard) { heard.pause(); heard = null; return; }
          if (!sound.value) return ui.toast("Add or pick a track first.", true);
          heard = new Audio(sound.value); heard.volume = Math.max(0, Math.min(1, (parseInt(volume.value, 10) || 0) / 100));
          var from = parseFloat(start.value) || 0, mine = heard;
          heard.addEventListener("loadedmetadata", function () { mine.currentTime = from; }, { once: true });
          heard.play().catch(function () { ui.toast("That track could not be played.", true); });
          setTimeout(function () { mine.pause(); if (heard === mine) heard = null; }, (parseInt(seconds.value, 10) || 8) * 1000);
        })])),
        row([el("span", { text: "Play from" }), start, el("span", { text: "seconds in, for" }), seconds, el("span", { text: "seconds, volume" }), volume, fade.node]),
        row([picture].concat(chooser(picture, ".mp4,.webm,.png,.jpg,.jpeg,.gif,.webp", "Add a video or picture", "picture", whose))),
        row([ui.folder(whose, "Open their folder")]),
        row([place, el("span", { text: "size %" }), size, effect, layer]),
        row([words]), row([message])];
      return { nodes: nodes, read: function () {
        return { sound: sound.value, start: parseFloat(start.value) || 0, seconds: parseInt(seconds.value, 10), volume: parseInt(volume.value, 10), fade: fade.box.checked,
          picture: picture.value, place: place.value, size: parseInt(size.value, 10), effect: effect.value, layer: layer.value, words: words.value, message: message.value };
      } };
    }

    function draw(d) {
      host.textContent = "";
      var master = tick("Walk-ons are on", d.on), live = tick("Only while the stream is live", d.liveOnly), people = [], list = el("div"), none = soft("Nobody has one yet.");
      var who = pick(d.tier2 ? "2" : "3", { "3": "Tier 3 subscribers only", "2": "Tier 2 and Tier 3 subscribers" }, "Who gets walk-ons");
      var stage = ui.state().stage;
      host.appendChild(card("Who gets walk-ons", [row([who]), row([master.node, live.node]),
        soft("Anybody below that tier keeps their walk-on here, ready for when they are back."),
        row([el("span", { "class": "soft", text: d.walked + (d.walked === 1 ? " person has" : " people have") + " walked on this stream." }), button("Let everybody walk on again", function () { api("walkons/again", {}).then(draw).catch(ui.failed); })]),
        d.problem ? el("p", { style: "color:var(--bad)", text: d.problem }) : null]));
      host.appendChild(card("Where they show", [soft("They play on the stage, a browser source of its own, shared with reward sounds. Make it the size of your canvas and put it above everything else."),
        row([text(stage.url, "Stage address", { readonly: "readonly", "class": "url" }), button("Copy", function () { ui.copyText(stage.url); }), ui.state().remote ? null : button("Add to OBS", function () { ui.addToObs("stage"); }), el("span", { "class": "soft", text: d.stage ? "Open." : "Not open yet." })])]));

      function readPerson(p) { return Object.assign(p.editor.read(), { login: p.login.value.trim().replace(/^@/, "").toLowerCase(), on: p.on.box.checked }); }
      function everything() { return { on: master.box.checked, liveOnly: live.box.checked, tier2: who.value === "2", people: people.map(readPerson) }; }
      function save() { return api("walkons", everything()).then(function (r) { ui.toast("Saved."); return r; }); }
      function tryOne(login) { save().then(function () { return api("walkons/test", { login: login }); }).then(function (r) { ui.toast(r.stage ? "Playing on the stage." : "Played, though the stage is not open anywhere.", !r.stage); }).catch(ui.failed); }

      // One person's walk-on. `opened` shows it unfolded, as when it has just been added.
      function add(person, opened) {
        var login = text(person.login, "Their Twitch name", { style: "width:200px" }), on = tick("On", person.on !== false), e = editor(person, function () { return "walkons:" + login.value.trim(); }), summary = el("summary");
        function name() { summary.textContent = (login.value || "A new person") + (on.box.checked ? "" : " (off)"); }
        var one = { login: login, on: on, editor: e };
        var box = el("details", {}, [summary].concat([row([login, on.node])], e.nodes, [row([
          button("Save and test it", function () { tryOne(readPerson(one).login); }),
          button("Remove", function () { people.splice(people.indexOf(one), 1); box.remove(); none.hidden = people.length > 0; }, "danger")])]));
        login.addEventListener("input", name); on.box.addEventListener("change", name); name();
        box.open = !!opened; people.push(one); list.appendChild(box); none.hidden = true;
      }

      host.appendChild(card("People", [soft("Write {user} or {tier} in the words. Each person's tracks and videos are kept in a folder with their name, inside Walk-ons."), row([ui.folder("walkons")]), none, list,
        row([button("Add a person", function () { add({ login: "", on: true, sound: "", start: 0, seconds: 8, volume: 70, fade: true, picture: "", place: "centre", size: 60, effect: "none", layer: "", words: "", message: "" }, true); })])]));
      d.people.forEach(function (p) { add(p, false); });
      host.appendChild(row([button("Save walk-ons", function () { save().then(draw).catch(ui.failed); }, "primary")]));
    }
    api("walkons").then(draw).catch(ui.failed);
  }

  window.StreamViews = window.StreamViews || {};
  window.StreamViews.walkons = walkons;
}());
