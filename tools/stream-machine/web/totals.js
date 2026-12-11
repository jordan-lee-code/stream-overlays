/* Copyright (c) 2026 Jordan Lee (https://ko-fi.com/journeyingjordan). Released under the MIT licence: this notice must be kept in copies and substantial portions of the code. See LICENSE. */
/* The This stream page: the one set of numbers the live overlays are drawn from, with this stream's goals, and a way to put a
 * count right that fixes it everywhere at once. */
(function () {
  "use strict";
  function totals(ui) {
    var el = ui.el, button = ui.button, api = ui.api, view = ui.view;
    function card(title, kids) { return el("div", { "class": "card", style: "margin-top:12px" }, [el("h2", { text: title })].concat(kids)); }
    function soft(text) { return el("p", { "class": "soft", text: text }); }
    function row(kids) { return el("div", { "class": "row", style: "margin-top:6px" }, kids); }
    function number(value, label) { return el("input", { type: "number", min: "0", value: value, "aria-label": label, style: "width:110px" }); }
    function whole(box) { var n = parseInt(box.value, 10); return n >= 0 ? n : undefined; }
    view.appendChild(el("h2", { text: "This stream" }));
    view.appendChild(soft("Every live overlay draws from these numbers, so they always agree. They start from nothing with each new stream."));
    var counted = el("div"), fix = el("div"), goals = el("div"), shown = el("div"), filled = false;
    view.appendChild(card("So far", [counted]));
    view.appendChild(card("Put a count right", [fix]));
    view.appendChild(card("Goals for every stream", [goals]));
    view.appendChild(card("Overlays drawing from this", [shown]));

    function draw(d) {
      var s = d.data, t = s.totals;
      counted.textContent = "";
      var money = Object.keys(t.tips).map(function (c) { return c + " " + t.tips[c]; }).join(", ");
      counted.appendChild(el("p", { style: "font-size:18px;font-weight:700", text: "Bits goal " + s.goals.bits.count.toLocaleString() + " of " + s.goals.bits.target.toLocaleString() + " · Sub goal " + s.goals.subs.count + " of " + s.goals.subs.target }));
      counted.appendChild(soft(t.bits.toLocaleString() + " bits cheered · " + t.subs + " subs, " + t.gifted + " of them gifted · " + t.follows + " follows · " + t.raids + " raids" + (money ? " · tips " + money : "")));
      counted.appendChild(soft("Top bits: " + (s.top.bits ? s.top.bits.name + ", " + s.top.bits.total.toLocaleString() : "nobody yet") + " · Top gifter: " + (s.top.gifts ? s.top.gifts.name + ", " + s.top.gifts.total : "nobody yet") + " · Latest: " + (s.latest ? s.latest.name + ", " + s.latest.what : "nothing yet")));
      counted.appendChild(soft(s.stream.live ? "You are live." : "You are not live. Anything that arrives now is carried into your next stream."));
      shown.textContent = "";
      d.overlays.forEach(function (o) { shown.appendChild(row([el("span", { "class": "grow", text: o.name }), button("Open", function () { ui.go("overlay", o.id); })])); });
      if (!d.overlays.length) shown.appendChild(soft("None yet. Add a Unified Bar, across or down, or a Goals Column."));
      shown.appendChild(row([button("Add a live overlay", function () { ui.go("add"); }, "primary")]));
      if (!filled) { filled = true; forms(d); }
    }
    function send(body, words) { return api("totals", body).then(function (d) { filled = !body.goals && !body.reset && !body.correct; draw(d); ui.toast(words); }).catch(ui.failed); }
    function forms(d) {
      var s = d.data, g = d.goals;
      var bits = number(s.goals.bits.count, "Bits counted towards the goal"), bitsNow = number(s.goals.bits.target, "This stream's bits goal");
      var subs = number(s.goals.subs.count, "Subs counted towards the goal"), subsNow = number(s.goals.subs.target, "This stream's sub goal");
      fix.textContent = "";
      fix.appendChild(row([el("span", { text: "Bits so far" }), bits, el("span", { text: "towards" }), bitsNow, button("Set bits", function () {
        var sent = { bits: whole(bits) }; if (whole(bitsNow) !== s.goals.bits.target) sent.bitsTarget = whole(bitsNow); send({ correct: sent }, "Bits put right.");
      })]));
      fix.appendChild(row([el("span", { text: "Subs so far" }), subs, el("span", { text: "towards" }), subsNow, button("Set subs", function () {
        var sent = { subs: whole(subs) }; if (whole(subsNow) !== s.goals.subs.target) sent.subsTarget = whole(subsNow); send({ correct: sent }, "Subs put right.");
      })]));
      fix.appendChild(soft("Chat can do the same, for you and your moderators: !totals set bits 2000, !totals set subs 12, !totals set bitsgoal 8000, !totals set subsgoal 20, !totals reset."));
      fix.appendChild(row([button("Start this stream's counts again", function () { if (window.confirm("Put every count for this stream back to nothing?")) send({ reset: true }, "Started again."); }, "danger")]));
      var bt = number(g.bits.target, "Bits goal"), bs = number(g.bits.step, "Added to the bits goal when reached"), st = number(g.subs.target, "Sub goal"), ss = number(g.subs.step, "Added to the sub goal when reached");
      var follow = el("input", { type: "checkbox", checked: g.follow });
      goals.textContent = "";
      goals.appendChild(row([el("span", { text: "Bits goal" }), bt, el("span", { text: "then add, each time it is reached" }), bs]));
      goals.appendChild(row([el("span", { text: "Sub goal" }), st, el("span", { text: "then add, each time it is reached" }), ss]));
      goals.appendChild(el("label", { "class": "row", style: "margin-top:6px" }, [follow, el("span", { text: "Count the bits goal from my Twitch bits goal, while one is running" })]));
      goals.appendChild(soft(d.twitchGoal ? "Twitch's goal: " + d.twitchGoal.amount + " of " + d.twitchGoal.target + (d.twitchGoal.name ? ", " + d.twitchGoal.name : "") + "." : "No bits goal is running on Twitch just now, so cheers and Power-ups are counted."));
      goals.appendChild(row([button("Save the goals", function () {
        send({ goals: { bits: { target: whole(bt), step: whole(bs) }, subs: { target: whole(st), step: whole(ss) }, follow: follow.checked } }, "Goals saved.");
      }, "primary")]));
    }
    function look() { if (!ui.here("totals")) return window.clearInterval(timer); api("totals").then(draw).catch(function () { /* the next look may work */ }); }
    var timer = window.setInterval(look, 3000);
    api("totals").then(draw).catch(ui.failed);
  }
  window.StreamViews = window.StreamViews || {};
  window.StreamViews.totals = totals;
}());
