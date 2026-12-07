/* Copyright (c) 2026 Jordan Lee (https://ko-fi.com/journeyingjordan). Released under the MIT licence: this notice must be kept in copies and substantial portions of the code. See LICENSE. */
/* The first page: whether everything is ready, what needs a hand and where to put it right, and big ways into the things used
 * most. */
(function () {
  "use strict";

  function home(ui) {
    var el = ui.el, view = ui.view, api = ui.api;
    function tile(icon, title, words, press) {
      return el("button", { type: "button", "class": "big", onclick: press }, [el("span", { "class": "icon", "aria-hidden": "true", text: icon }), el("strong", { text: title }), el("span", { "class": "soft", text: words })]);
    }
    function go(name, id) { return function () { ui.go(name, id); }; }
    // Where each line of the ready check is put right.
    function place(name) {
      var mine = ui.state().overlays.filter(function (o) { return o.name === name; })[0];
      if (mine) return go("overlay", mine.id);
      var pages = { "Twitch": "connections", "Song requests": "songs", "Chat bot": "chatbot", "Shoutouts": "shoutouts", "Stage": "sounds", "Reward actions": "rewards", "Walk-ons": "walkons", "Chat protection": "moderation", "OBS": "obs", "Overlays": "add", "StreamElements tips": "connections", "Streamlabs tips": "connections" };
      return pages[name] ? go(pages[name]) : null;
    }
    view.appendChild(el("h2", { text: "Home" }));
    var todo = el("div", { "class": "card" }, [el("p", { "class": "soft", text: "Looking things over." })]);
    view.appendChild(todo);
    view.appendChild(el("h3", { text: "While you stream" }));
    view.appendChild(el("div", { "class": "bigs" }, [
      tile("▶", "Control", "The big buttons, here and as an OBS dock", go("control")),
      tile("♪", "Sounds", "Play a sound, or make a command that does", go("sounds")),
      tile("✔", "Ready check", "Everything looked over before you go live", go("ready")),
      tile("★", "Hype Train", "Whether one can start, and how far it gets", go("hypetrain")),
      tile("∑", "This stream", "Goals and counts for your live overlays", go("totals"))]));
    view.appendChild(el("h3", { text: "Setting things up" }));
    view.appendChild(el("div", { "class": "bigs" }, [
      tile("＋", "Add an overlay", "Goals, alerts, a unified bar and more", go("add")),
      tile("❝", "Chat bot", "Your commands, counters and timers", go("chatbot")),
      tile("✉", "Shoutouts", "Raiders, teammates and favourite people", go("shoutouts")),
      tile("⛨", "Chat protection", "Links, shouting and unwelcome words", go("moderation")),
      ui.state().remote ? null : tile("⚭", "Connections", "Twitch, tips and the rest", go("connections"))]));
    api("ready", {}).then(function (d) {
      if (!todo.isConnected) return;
      var wanting = d.found.filter(function (x) { return x.state === "warn" || x.state === "bad"; });
      todo.textContent = "";
      todo.appendChild(el("h2", { text: wanting.length ? wanting.length + (wanting.length === 1 ? " thing could do with a look" : " things could do with a look") : "Everything is ready" }));
      if (!wanting.length) todo.appendChild(el("p", { "class": "soft", text: "Nothing needs you. Have a lovely stream." }));
      wanting.sort(function (a, b) { return (a.state === "bad" ? 0 : 1) - (b.state === "bad" ? 0 : 1); }).forEach(function (x) {
        var fix = place(x.name);
        todo.appendChild(el("div", { "class": "row todo" }, [el("span", { "class": "dot " + x.state }), el("strong", { text: x.name }), el("span", { "class": "soft grow", text: x.detail }), fix ? ui.button("Take me there", fix) : null]));
      });
    }).catch(ui.failed);
  }
  window.StreamViews = window.StreamViews || {};
  window.StreamViews.home = home;
}());
