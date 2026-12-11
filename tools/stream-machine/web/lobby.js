/* Copyright (c) 2026 Jordan Lee (https://ko-fi.com/journeyingjordan). Released under the MIT licence: this notice must be kept in copies and substantial portions of the code. See LICENSE. */
/* The Viewer queue page: switching it on, opening and closing it, and taking the next players. */
(function () {
  "use strict";
  function lobby(ui) {
    var el = ui.el, button = ui.button, api = ui.api, view = ui.view;
    function soft(text) { return el("p", { "class": "soft", text: text }); }
    function row(kids) { return el("div", { "class": "row", style: "margin-top:6px;flex-wrap:wrap" }, kids); }
    function card(title, kids) { return el("div", { "class": "card", style: "margin-top:12px" }, [el("h2", { text: title })].concat(kids)); }
    var now = el("div"), setup = el("div"), drawn = "";
    view.appendChild(el("h2", { text: "Viewer queue" }));
    view.appendChild(soft("A queue for playing with your viewers. They join in chat, you or a moderator take the next few, and the Viewer Queue overlay shows who is up."));
    view.appendChild(card("Now", [now]));
    view.appendChild(card("How it works", [setup]));
    function act(verb, more) { return function () { api("lobby/act", Object.assign({ verb: verb }, more || {})).then(draw).catch(ui.failed); }; }
    function draw(d) {
      drawn = JSON.stringify(d);
      now.textContent = "";
      if (!d.on) return now.appendChild(soft("Switched off. Turn it on below."));
      now.appendChild(row([button(d.open ? "Close the queue" : "Open the queue", act(d.open ? "close" : "open"), d.open ? "" : "primary"),
        button("Next " + (d.take > 1 ? d.take : "player"), act("next"), "primary"), button("Empty it", function () { if (window.confirm("Empty the queue?")) act("clear")(); }, "danger"),
        el("span", { "class": "soft", text: d.open ? "Open: viewers can type " + d.word + " join." : "Closed to new people." })]));
      function list(title, names) {
        if (!names.length) return;
        now.appendChild(el("h3", { text: title }));
        names.forEach(function (name, i) { now.appendChild(row([el("span", { "class": "grow", text: (title === "Waiting" ? (i + 1) + ". " : "") + name }), button("Remove", act("remove", { name: name }))])); });
      }
      list("Playing now", d.playing);
      list("Waiting", d.waiting);
      if (!d.waiting.length && !d.playing.length) now.appendChild(soft("Nobody yet."));
    }
    function drawSetup(d) {
      setup.textContent = "";
      function tick(label, on) { var box = el("input", { type: "checkbox", checked: on }); return { box: box, node: el("label", { "class": "row" }, [box, el("span", { text: label })]) }; }
      var on = tick("The viewer queue is on", d.on), subs = tick("Subscribers go ahead of those who are not", d.subsFirst);
      var word = el("input", { type: "text", value: d.word, "aria-label": "The chat word", style: "width:140px" }), title = el("input", { type: "text", value: d.title, "aria-label": "Heading on stream", style: "width:220px", maxlength: 40 });
      var take = el("input", { type: "number", value: d.take, min: 1, max: 20, "aria-label": "Players at a time", style: "width:70px" });
      setup.appendChild(on.node);
      setup.appendChild(row([el("span", { text: "Chat word" }), word, el("span", { text: "Heading on stream" }), title, el("span", { text: "Take" }), take, el("span", { text: "at a time" })]));
      setup.appendChild(subs.node);
      setup.appendChild(soft("Viewers type " + d.word + " join, " + d.word + " leave, or " + d.word + " to see their place. You and moderators can also type open, close, next, remove <name> and clear."));
      setup.appendChild(row([button("Save", function () {
        api("lobby", { on: on.box.checked, word: word.value, title: title.value, take: parseInt(take.value, 10), subsFirst: subs.box.checked }).then(function (r) { ui.toast("Saved."); draw(r); drawSetup(r); }).catch(ui.failed);
      }, "primary"), ui.state().overlays.some(function (o) { return o.overlay === "viewer-queue"; }) ? null : button("Add the overlay", function () {
        api("overlays", { overlay: "viewer-queue" }).then(function (r) { return ui.dressNew(r.id); }).then(function () { return ui.load(); }).then(function () { ui.toast("Added. Put its address in OBS."); ui.go("lobby"); }).catch(ui.failed);
      })]));
    }
    function look() { return api("lobby").then(function (d) { if (JSON.stringify(d) !== drawn) draw(d); return d; }); }
    look().then(drawSetup).catch(ui.failed);
    ui.onRefresh(function () { look().catch(function () {}); });
  }
  window.StreamViews = window.StreamViews || {};
  window.StreamViews.lobby = lobby;
}());
