/* Copyright (c) 2026 Jordan Lee (https://ko-fi.com/journeyingjordan). Released under the MIT licence: this notice must be kept in copies and substantial portions of the code. See LICENSE. */
/* Sounds played by chat commands: a board of big buttons to play them, a quick way to make a new one, and how they are heard
 * in OBS. */
(function () {
  "use strict";

  function sounds(ui) {
    var el = ui.el, button = ui.button, view = ui.view, api = ui.api;
    function card(title, kids) { return el("div", { "class": "card", style: "margin-top:12px" }, [el("h2", { text: title })].concat(kids)); }
    function soft(text) { return el("p", { "class": "soft", text: text }); }
    function row(kids) { return el("div", { "class": "row", style: "margin-top:6px" }, kids); }
    var WHO = [["everyone", "Everyone"], ["subscriber", "Subscribers and up"], ["vip", "VIPs and up"], ["mod", "Moderators and you"], ["broadcaster", "Only you"]];
    function who(value) { return el("select", { "aria-label": "Who can use it" }, WHO.map(function (w) { return el("option", { value: w[0], text: w[1], selected: w[0] === value }); })); }
    function hear(url, volume) { var a = new Audio(url); a.volume = volume / 100; a.play().catch(ui.failed); }

    view.appendChild(el("h2", { text: "Sounds" }));
    view.appendChild(soft("Sounds that chat commands play on your stream. Press one below to play it yourself."));
    var board = el("div"), master = el("div"), obs = el("div"), adding = el("div");
    view.appendChild(card("Your sounds", [board]));
    view.appendChild(card("Add a sound", [adding]));
    view.appendChild(card("Hearing them in OBS", [obs]));
    view.appendChild(card("All sounds", [master]));
    var music = el("div");
    if (!ui.state().remote) view.appendChild(card("Pause Spotify while something plays", [music]));
    function drawMusic(d) {
      music.textContent = "";
      music.appendChild(soft("The music carries on afterwards. Spotify needs to be connected on the Song requests page, and pausing it needs Premium."));
      [["walkons", "Walk-ons"], ["bitalerts", "Bit alerts"], ["redeems", "Point redeems and rewards"], ["alerts", "Alert Box alerts with sound, video or a voice"], ["commands", "Command sounds"]].forEach(function (k) {
        var box = el("input", { type: "checkbox", checked: d[k[0]] });
        box.addEventListener("change", function () { var sent = {}; sent[k[0]] = box.checked; api("ducking", sent).then(function () { ui.toast("Saved."); }).catch(ui.failed); });
        music.appendChild(el("label", { "class": "row" }, [box, el("span", { text: k[1] })]));
      });
      if (d.problem) music.appendChild(el("p", { style: "color:var(--bad)", text: d.problem }));
    }
    if (!ui.state().remote) api("ducking").then(drawMusic).catch(ui.failed);

    function send(path, body, words) { return api(path, body).then(function (d) { if (words) ui.toast(words); draw(d); return d; }).catch(ui.failed); }

    function drawBoard(d) {
      board.textContent = "";
      if (!d.sounds.length) return board.appendChild(soft("None yet. Add one below, or give any command a sound in the chat bot's builder."));
      var grid = el("div", { "class": "bigs" });
      d.sounds.forEach(function (s) {
        grid.appendChild(el("div", { "class": "sound" }, [
          el("button", { type: "button", "class": "big", onclick: function () { api("control/sound", { name: s.name }).then(function () { ui.toast("Playing " + s.name + " on stream."); }).catch(ui.failed); } },
            [el("span", { "class": "icon", "aria-hidden": "true", text: "♪" }), el("strong", { text: s.name }), el("span", { "class": "soft", text: s.on ? "Play on stream" : "Off in chat" })]),
          row([button("Hear it here", function () { hear(s.sound, s.volume); }), button("Remove", function () { if (window.confirm("Take the sound off " + s.name + "?")) send("sounds/command", { name: s.name, remove: true }, "Removed."); }, "danger")])]));
      });
      board.appendChild(grid);
    }

    function drawAdding() {
      adding.textContent = "";
      var url = el("input", { type: "text", "class": "grow", placeholder: "Choose a file", "aria-label": "The sound" });
      var name = el("input", { type: "text", placeholder: "!command", "aria-label": "The command that plays it", style: "width:170px" });
      var access = who("everyone"), wait = el("input", { type: "number", min: "0", max: "3600", value: "30", "aria-label": "Seconds between uses", style: "width:90px" });
      var loud = el("input", { type: "range", min: "0", max: "100", value: "70", "aria-label": "How loud" });
      var file = el("input", { type: "file", accept: ".mp3,.wav,.ogg,.m4a,.webm", style: "display:none", onchange: function () {
        if (!file.files[0]) return;
        if (!name.value) name.value = "!" + file.files[0].name.replace(/\.[^.]*$/, "").toLowerCase().replace(/[^a-z0-9_]+/g, "").slice(0, 30);
        ui.upload(file.files[0], url, function () {}, "sounds");
      } });
      adding.appendChild(row([button("Add a file", function () { file.click(); }, "primary"), ui.mine("sound", url, function () {
        if (!name.value) name.value = "!" + decodeURIComponent(url.value.split("/").pop()).replace(/\.[^.]*$/, "").toLowerCase().replace(/[^a-z0-9_]+/g, "").slice(0, 30);
      }, "sounds"), ui.folder("sounds"), file, url]));
      adding.appendChild(row([el("span", { text: "Typed as" }), name, el("span", { text: "by" }), access, el("span", { text: "waiting" }), wait, el("span", { text: "seconds between" })]));
      adding.appendChild(row([el("span", { text: "Volume" }), loud, button("Hear it here", function () { if (url.value) hear(url.value, loud.value); else ui.toast("Choose a sound first.", true); })]));
      adding.appendChild(row([button("Add this sound", function () {
        api("sounds/command", { name: name.value, sound: url.value, access: access.value, cooldown: parseInt(wait.value, 10), volume: parseInt(loud.value, 10) }).then(function (d) { ui.toast("Added."); drawAdding(); draw(d); }).catch(ui.failed);
      }, "primary")]));
      adding.appendChild(soft("A word that is already a command keeps what it says, and plays the sound as well."));
    }

    function drawObs(d) {
      obs.textContent = "";
      obs.appendChild(el("p", { text: "Sounds play through the stage, a browser source of the app's own. That is the way to hear them: Stream Machine makes no noise itself, so there is no application audio of its own to capture." }));
      obs.appendChild(el("ol", {}, [
        el("li", { text: "Add the stage to OBS once, with the button below. It ticks Control audio via OBS, so it gets its own fader in the Audio Mixer and goes out on stream like any other audio." }),
        el("li", { text: "To hear it yourself, open the mixer's Advanced Audio Properties and set the stage's Audio Monitoring to Monitor and Output." }),
        el("li", { text: "Keep the stage in every scene where sounds should be heard. One source shared between scenes is enough." })]));
      obs.appendChild(row([el("input", { type: "text", "class": "url", readonly: "readonly", value: d.url, "aria-label": "Stage address" }), button("Copy", function () { ui.copyText(d.url); }),
        ui.state().remote ? null : button("Add to OBS", function () { ui.addToObs("stage"); }, "primary"), el("span", { "class": "pill " + (d.open ? "good" : "warn"), text: d.open ? "The stage is open" : "The stage is not open" })]));
      obs.appendChild(soft("If you added the stage to OBS by hand, tick Control audio via OBS in its properties."));
    }

    function drawMaster(d) {
      master.textContent = "";
      var c = d.settings;
      var on = el("input", { type: "checkbox", checked: c.on }), loud = el("input", { type: "range", min: "0", max: "100", value: c.volume, "aria-label": "Volume of all sounds" });
      var gap = el("input", { type: "number", min: "0", max: "600", value: c.gap, "aria-label": "Seconds between any two sounds", style: "width:90px" });
      master.appendChild(el("label", { "class": "row" }, [on, el("span", { text: "Sounds are on" })]));
      master.appendChild(row([el("span", { text: "Volume of them all" }), loud]));
      master.appendChild(row([el("span", { text: "Seconds between any two sounds from chat (moderators never wait)" }), gap]));
      master.appendChild(row([button("Save", function () { send("sounds", { on: on.checked, volume: parseInt(loud.value, 10), gap: parseInt(gap.value, 10) }, "Saved."); }, "primary"),
        button("Stop every sound now", function () { api("control/quiet", {}).then(function () { ui.toast("Quiet."); }).catch(ui.failed); })]));
    }

    function draw(d) { drawBoard(d); drawObs(d); drawMaster(d); }
    drawAdding();
    api("sounds").then(draw).catch(ui.failed);
  }
  window.StreamViews = window.StreamViews || {};
  window.StreamViews.sounds = sounds;
}());
