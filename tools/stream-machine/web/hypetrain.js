/* Copyright (c) 2026 Jordan Lee (https://ko-fi.com/journeyingjordan). Released under the MIT licence: this notice must be kept in copies and substantial portions of the code. See LICENSE. */
/* The Hype Train page: how things stand now, the trains seen, the browser source, and the channel's own rules for starting one. */
(function () {
  "use strict";
  function hypetrain(ui) {
    var el = ui.el, button = ui.button, api = ui.api, view = ui.view;
    function card(title, kids) { return el("div", { "class": "card", style: "margin-top:12px" }, [el("h2", { text: title })].concat(kids)); }
    function soft(text) { return el("p", { "class": "soft", text: text }); }
    function row(kids) { return el("div", { "class": "row", style: "margin-top:6px" }, kids); }
    function number(value, label) { return el("input", { type: "number", value: value, "aria-label": label, style: "width:90px" }); }
    function tick(label, on) { var box = el("input", { type: "checkbox", checked: on }); return { box: box, node: el("label", { "class": "row" }, [box, el("span", { text: label })]) }; }
    view.appendChild(el("h2", { text: "Hype Train" }));
    var now = el("div"), past = el("div"), rules = el("div");
    view.appendChild(card("Right now", [now]));
    var stream = el("div");
    view.appendChild(card("On stream", [soft("The Hype Train overlay shows the train, how close chat is to starting one and the wait until it can. It has themes, settings and a preview like any other overlay, on the Overlays page, and can go on a canvas."), stream]));
    function overlays() {
      stream.textContent = "";
      var mine = ui.state().overlays.filter(function (o) { return o.overlay === "hype-train"; });
      mine.forEach(function (o) {
        stream.appendChild(row([el("strong", { "class": "grow", text: o.name }), button("Copy address", function () { ui.copyText(o.url); }),
          ui.state().remote ? null : button("Add to OBS", function () { ui.addToObs(o.id, 600, 200); })]));
      });
      if (!mine.length) stream.appendChild(row([button("Make the overlay", function () {
        api("overlays", { overlay: "hype-train" }).then(function (r) { return ui.dressNew(r.id); }).then(function () { ui.toast("Made. It is on the Overlays page too."); return ui.load(); }).catch(ui.failed);
      }, "primary")]));
    }
    overlays();
    view.appendChild(card("Trains seen", [past]));
    view.appendChild(card("Your channel's rules", [soft("Twitch does not tell apps how you have set these in the Creator Dashboard, under Monetisation, Community Settings, so enter the same here. When a train ends Twitch says exactly when the next can start, and that is used; the wait below is only for when it has not said."), rules]));
    api("hypetrain").then(function (d) {
      var s = d.settings, needed = number(s.needed, "Different people to start one"), within = number(s.window, "Within, minutes"), wait = number(s.cooldown, "Minutes between trains"), bits = number(s.bits, "Smallest cheer that counts");
      var tips = tick("Count tips from Ko-fi, StreamElements or Streamlabs towards the start", s.tips), say = tick("Say in chat when a train can start again", s.say);
      rules.appendChild(row([el("span", { text: "Different people to start one" }), needed, el("span", { text: "within minutes" }), within]));
      rules.appendChild(row([el("span", { text: "Smallest cheer that counts, bits" }), bits, el("span", { text: "Usual wait between trains, minutes" }), wait]));
      rules.appendChild(tips.node); rules.appendChild(soft("Twitch does not see those tips, so they will not move its train. Leave this off to keep the count true to Twitch.")); rules.appendChild(say.node);
      rules.appendChild(row([button("Save the rules", function () {
        api("hypetrain", { needed: parseInt(needed.value, 10), window: parseInt(within.value, 10), cooldown: parseInt(wait.value, 10), bits: parseInt(bits.value, 10), tips: tips.box.checked, say: say.box.checked }).then(function () { ui.toast("Saved."); }).catch(ui.failed);
      }, "primary")]));
    }).catch(ui.failed);
    function draw(d) {
      now.textContent = "";
      now.appendChild(el("p", { style: "font-size:18px;font-weight:700", text: d.words }));
      if (d.problem) now.appendChild(el("p", { style: "color:var(--bad)", text: d.problem }));
      if (d.phase === "running" && d.train.top.length) d.train.top.forEach(function (c) { now.appendChild(row([el("span", { "class": "grow", text: c.name }), el("span", { "class": "soft", text: c.type + " " + c.total.toLocaleString() })])); });
      if (d.phase === "building") d.kickoff.who.forEach(function (p) { now.appendChild(row([el("span", { "class": "grow", text: p.name }), el("span", { "class": "soft", text: p.what })])); });
      if (!d.seen && d.phase !== "running") now.appendChild(soft("No train has ended since the app began watching, so it cannot yet know whether a cooldown is running."));
      past.textContent = "";
      past.appendChild(soft((d.best ? "Channel best: level " + d.best.level + ". " : "") + "This stream: " + d.stream.trains + (d.stream.trains === 1 ? " train" : " trains") + (d.stream.level ? ", highest level " + d.stream.level : "") + "."));
      d.past.forEach(function (p) { past.appendChild(row([el("span", { "class": "grow", text: new Date(p.ended * 1000).toLocaleString() }), el("span", { text: "Level " + p.level }), el("span", { "class": "soft", text: p.total.toLocaleString() + " points" })])); });
    }
    (function poll() {
      api("hypetrain").then(function (d) { if (!now.isConnected) return; draw(d); setTimeout(poll, 2000); }, function () { if (now.isConnected) setTimeout(poll, 5000); });
    }());
  }
  window.StreamViews = window.StreamViews || {};
  window.StreamViews.hypetrain = hypetrain;
}());
