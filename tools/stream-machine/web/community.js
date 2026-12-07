/* Copyright (c) 2026 Jordan Lee (https://ko-fi.com/journeyingjordan). Released under the MIT licence: this notice must be kept in copies and substantial portions of the code. See LICENSE. */
/* Two pages about the people watching: who has given what and watched how long, and the loyalty points viewers gather. */
(function () {
  "use strict";

  function supporters(ui) {
    var el = ui.el, button = ui.button, api = ui.api;
    function soft(text) { return el("p", { "class": "soft", text: text }); }
    function row(kids) { return el("div", { "class": "row", style: "margin-top:6px" }, kids); }
    function tick(label, on) { var box = el("input", { type: "checkbox", checked: on }); return { box: box, node: el("label", { "class": "row" }, [box, el("span", { text: label })]) }; }
    var view = ui.view;
    view.appendChild(el("h2", { text: "Supporters" }));
    view.appendChild(soft("Counted from now on, for each person: !subs, !bits or !watchtime for your own, with a name for somebody else's, and !topsubs or !topbits for the top ten. A sub counts for whoever paid for it. Watch time counts while you are live, for whoever is in chat."));
      // ---- subs and bits -------------------------------------------------------------------------------------------------
      var tallyHost = el("div");
      function drawTally(t) {
        tallyHost.textContent = "";
        var on = tick("Answer !subs, !bits, !topsubs, !topbits and !watchtime in chat", t.on);
        on.box.addEventListener("change", function () { api("tally", { on: on.box.checked }).then(drawTally).catch(ui.failed); });
        tallyHost.appendChild(on.node);
        if (t.problem) tallyHost.appendChild(el("p", { style: "color:var(--bad)", text: t.problem }));
        [["subs", "Subs"], ["bits", "Bits"], ["watch", "Watch time"]].forEach(function (kind) {
          function amount(n) { return kind[0] !== "watch" ? n.toLocaleString() : (n >= 3600 ? Math.floor(n / 3600) + "h " : "") + Math.floor(n % 3600 / 60) + "m"; }
          var found = t[kind[0]];
          function list(title, rows) {
            return el("div", { "class": "grow", style: "min-width:220px" }, [el("h3", { text: title })].concat(rows.length ? rows.map(function (r, i) {
              return el("div", { "class": "row" }, [el("span", { "class": "grow", text: (i + 1) + ". " + r.name }), el("span", { text: amount(r.amount) })]);
            }) : [soft("None yet.")]));
          }
          tallyHost.appendChild(el("div", { "class": "row", style: "align-items:flex-start;gap:24px" }, [list(kind[1] + ", all time (" + amount(found.total) + ")", found.top), t.live ? list(kind[1] + ", this stream", found.now) : null]));
        });
        tallyHost.appendChild(row([button("Fill in past bits from Twitch", function () { api("tally/bits", {}).then(function (r) { ui.toast(r.changed ? "Filled in " + r.changed + "." : "Nothing to fill in."); drawTally(r); }).catch(ui.failed); }),
          ui.state().remote ? null : button("Start the counts again", function () { if (window.confirm("Forget every sub, bit and minute counted? This cannot be undone.")) api("tally/forget", {}).then(drawTally).catch(ui.failed); }, "danger")]));
      }

    view.appendChild(el("div", { "class": "card" }, [tallyHost]));
    api("tally").then(drawTally).catch(ui.failed);
  }

  function loyalty(ui) {
    var el = ui.el, button = ui.button, api = ui.api;
    function soft(text) { return el("p", { "class": "soft", text: text }); }
    function row(kids) { return el("div", { "class": "row", style: "margin-top:6px" }, kids); }
    function tick(label, on) { var box = el("input", { type: "checkbox", checked: on }); return { box: box, node: el("label", { "class": "row" }, [box, el("span", { text: label })]) }; }
    function number(value, min, max, label) { return el("input", { type: "number", value: value, min: min, max: max, "aria-label": label, style: "width:80px" }); }
    function text(value, label, more) { return el("input", Object.assign({ type: "text", value: value || "", "aria-label": label, placeholder: label }, more || {})); }
    function whole(box) { return parseInt(box.value, 10); }
    var view = ui.view, pointsHost = el("div");
    view.appendChild(el("h2", { text: "Loyalty points" }));
    view.appendChild(soft("Kept on this computer. In chat: !points, !top, !givepoints name 50, and for moderators !addpoints name 50. Give a command a cost in its row on the Chat bot page."));
      function drawPoints(p) {
        var c = p.settings;
        pointsHost.textContent = "";
        var on = tick("Viewers gather points while you are live", c.on), name = text(c.name, "What they are called", { style: "width:160px" });
        var every = number(c.every, 1, 120, "Minutes between payments"), amount = number(c.amount, 0, 100000, "Paid each time"), chat = number(c.chat, 0, 100000, "Extra for chatting"), sub = number(c.sub, 0, 1000000, "For a sub or gift");
        var ignore = text(c.ignore, "Names that gather nothing", { "class": "grow" });
        pointsHost.appendChild(on.node);
        pointsHost.appendChild(row([el("span", { text: "Called" }), name, el("span", { text: "every" }), every, el("span", { text: "minutes pay" }), amount]));
        pointsHost.appendChild(row([el("span", { text: "Extra for having chatted" }), chat, el("span", { text: "for a sub or each gift" }), sub]));
        pointsHost.appendChild(row([el("span", { text: "Never pay" }), ignore]));
        pointsHost.appendChild(row([button("Save points", function () {
          api("points", { on: on.box.checked, name: name.value, every: whole(every), amount: whole(amount), chat: whole(chat), sub: whole(sub), ignore: ignore.value }).then(function (r) { ui.toast("Saved."); drawPoints(r); }).catch(ui.failed);
        })]));
        if (p.problem) pointsHost.appendChild(el("p", { style: "color:var(--bad)", text: p.problem }));
        if (!p.top.length) return pointsHost.appendChild(soft("Nobody has any yet."));
        var who = text("", "A name from the list", { style: "width:180px" }), many = number(100, -1000000000, 1000000000, "How many, or less than nothing to take away");
        pointsHost.appendChild(row([who, many, button("Give", function () { api("points/give", { name: who.value, amount: whole(many) }).then(drawPoints).catch(ui.failed); })]));
        var list = el("details", {}, [el("summary", { text: "The top " + p.top.length + " of " + p.people })]);
        p.top.forEach(function (t, i) { list.appendChild(row([el("span", { "class": "grow", text: (i + 1) + ". " + t.name }), el("span", { text: String(t.points) })])); });
        pointsHost.appendChild(list);
      }
    view.appendChild(el("div", { "class": "card" }, [pointsHost]));
    api("points").then(drawPoints).catch(ui.failed);
  }

  window.StreamViews.supporters = supporters;
  window.StreamViews.loyalty = loyalty;
}());
