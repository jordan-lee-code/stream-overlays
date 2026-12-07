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
    var el = ui.el, button = ui.button, api = ui.api, view = ui.view;
    function soft(text) { return el("p", { "class": "soft", text: text }); }
    function bad(text) { return el("p", { style: "color:var(--bad)", text: text }); }
    function row(kids) { return el("div", { "class": "row", style: "margin-top:6px" }, kids); }
    function card(title, kids) { return el("div", { "class": "card", style: "margin-top:12px" }, [el("h2", { text: title })].concat(kids)); }
    function tick(label, on) { var box = el("input", { type: "checkbox", checked: on }); return { box: box, node: el("label", { "class": "row" }, [box, el("span", { text: label })]) }; }
    function number(value, min, max, label) { return el("input", { type: "number", value: value, min: min, max: max, "aria-label": label, title: label, style: "width:90px" }); }
    function text(value, label, more) { return el("input", Object.assign({ type: "text", value: value || "", "aria-label": label, placeholder: label }, more || {})); }
    function whole(box) { return parseInt(box.value, 10); }
    function pick(value, options, label) { return el("select", { "aria-label": label }, options.map(function (o) { return el("option", { value: o[0], text: o[1], selected: o[0] === value }); })); }
    var pointsHost = el("div"), redeemHost = el("div"), askedHost = el("div"), peopleHost = el("div"), warnings = el("div"), redeems = [], data = null, search = "";

    view.appendChild(el("h2", { text: "Loyalty points" }));
    view.appendChild(soft("Kept on this computer. In chat: !points, !top, !givepoints name 50, and for moderators !addpoints name 50 or !addpoints everyone 50."));
    var running = tick("Loyalty points are on: viewers gather them while you are live, and can spend them", false);
    running.box.addEventListener("change", function () {
      api("points", { on: running.box.checked }).then(function () { ui.toast(running.box.checked ? "Points are on." : "Points are off."); return load(); }).catch(ui.failed);
    });
    view.appendChild(running.node);
    view.appendChild(warnings);
    view.appendChild(card("How points are gathered", [pointsHost]));
    view.appendChild(card("Waiting for you", [askedHost]));
    view.appendChild(card("Redeems", [soft("What viewers can spend points on, each with a command of its own. {user} is whoever redeemed it and {input} what they typed after the command. Points are only kept when it can happen. Their sounds and pictures are kept in the Rewards folder of your files."), row([ui.folder("rewards")]), redeemHost]));
    view.appendChild(card("Balances", [soft("Gift points to one person or to everybody in chat, and put anybody's balance right."), peopleHost]));

      function drawPoints(p) {
        var c = p.settings;
        pointsHost.textContent = "";
        var name = text(c.name, "What they are called", { style: "width:160px" });
        var every = number(c.every, 1, 120, "Minutes between payments"), amount = number(c.amount, 0, 100000, "Paid each time"), chat = number(c.chat, 0, 100000, "Extra for chatting"), sub = number(c.sub, 0, 1000000, "For a sub or gift");
        var ignore = text(c.ignore, "Names that gather nothing", { "class": "grow" });
        pointsHost.appendChild(row([el("span", { text: "Called" }), name, el("span", { text: "every" }), every, el("span", { text: "minutes pay" }), amount]));
        pointsHost.appendChild(row([el("span", { text: "Extra for having chatted" }), chat, el("span", { text: "for a sub or each gift" }), sub]));
        pointsHost.appendChild(row([el("span", { text: "Never pay" }), ignore]));
        pointsHost.appendChild(row([button("Save points", function () {
          api("points", { name: name.value, every: whole(every), amount: whole(amount), chat: whole(chat), sub: whole(sub), ignore: ignore.value }).then(function () { ui.toast("Saved."); return load(); }).catch(ui.failed);
        })]));
      }

      // ---- redeems ----------------------------------------------------------------------------------------------------
      var WHO = [["everyone", "Everyone"], ["subscriber", "Subscribers and up"], ["vip", "VIPs and up"], ["mod", "Moderators and you"]];
      function addRedeem(r, open) {
        var one = { command: text(r.command, "!command", { style: "width:150px" }), cost: number(r.cost, 0, 1000000000, "Price"), on: tick("On", r.on),
          who: pick(r.who, WHO, "Who can redeem it"), cooldown: number(r.cooldown, 0, 86400, "Seconds between uses"), perStream: number(r.perStream, 0, 1000, "Times a stream, 0 for no limit"),
          words: text(r.words, "Words on stream", { "class": "grow", maxlength: "200" }), message: text(r.message, "Say in chat", { "class": "grow", maxlength: "450" }),
          sound: text(r.sound, "Sound", { "class": "grow" }), volume: number(r.volume, 0, 100, "Volume"), picture: text(r.picture, "Picture or video", { "class": "grow" }),
          seconds: number(r.seconds, 1, 120, "Seconds it lasts"), effect: pick(r.effect, data.effects.map(function (e) { return [e, e === "none" ? "No effect" : e]; }), "Screen effect"),
          scene: text(r.scene, "OBS scene to switch to", { style: "width:220px" }), back: tick("Switch back afterwards", r.back), aloud: tick("Read their message aloud", r.aloud),
          counter: text(r.counter, "Counter to change", { style: "width:180px" }), step: number(r.step, -1000000, 1000000, "Change it by"), skip: tick("Skip the song", r.skip),
          ask: tick("Ask me to do it: it waits above until I press Done or Refund", r.ask) };
        var details = el("details", {}, [el("summary", { text: "What it does" }),
          row([one.words]), row([one.message]),
          row([one.sound, ui.mine("sound", one.sound, function () {}, "rewards"), el("span", { text: "volume" }), one.volume]),
          row([one.picture, ui.mine("picture", one.picture, function () {}, "rewards")]),
          row([one.effect, el("span", { text: "for" }), one.seconds, el("span", { text: "seconds" })]),
          row([one.scene, one.back.node]), row([one.counter, el("span", { text: "by" }), one.step]),
          one.aloud.node, one.skip.node, one.ask.node]);
        details.open = !!open;
        one.node = el("div", { "class": "card", style: "margin-top:8px" }, [
          row([one.on.node, one.command, el("span", { text: "costs" }), one.cost, one.who, el("span", { text: "seconds between" }), one.cooldown, el("span", { text: "limit each stream (0 for none)" }), one.perStream,
            button("Try it", function () { api("loyalty/test", { command: one.command.value.trim().toLowerCase() }).then(function () { ui.toast("Played on the stage."); }).catch(ui.failed); }),
            button("Remove", function () { redeems.splice(redeems.indexOf(one), 1); one.node.remove(); }, "danger")]), details]);
        redeems.push(one);
        redeemHost.insertBefore(one.node, redeemHost.lastChild);
      }
      function everything() {
        return redeems.map(function (r) {
          return { command: r.command.value, cost: whole(r.cost), on: r.on.box.checked, who: r.who.value, cooldown: whole(r.cooldown), perStream: whole(r.perStream), words: r.words.value, message: r.message.value,
            sound: r.sound.value, volume: whole(r.volume), picture: r.picture.value, seconds: whole(r.seconds), effect: r.effect.value, scene: r.scene.value, back: r.back.box.checked,
            aloud: r.aloud.box.checked, counter: r.counter.value, step: whole(r.step), skip: r.skip.box.checked, ask: r.ask.box.checked };
        });
      }
      function drawRedeems() {
        redeemHost.textContent = ""; redeems = [];
        redeemHost.appendChild(row([button("New redeem", function () { addRedeem({ command: "!", cost: 100, on: true, who: "everyone", cooldown: 30, perStream: 0, volume: 70, seconds: 8, effect: "none", back: true, step: 1 }, true); }),
          button("Save redeems", function () { api("loyalty/redeems", { redeems: everything() }).then(function () { ui.toast("Saved."); return load(); }).catch(ui.failed); }, "primary")]));
        data.redeems.forEach(function (r) { addRedeem(r); });
      }

      // ---- what is waiting, and balances --------------------------------------------------------------------------------
      function drawAsked() {
        askedHost.textContent = "";
        if (!data.requests.length) return askedHost.appendChild(soft("Nothing waiting. Redeems that ask you to do something show here and in the OBS dock."));
        data.requests.forEach(function (r) {
          function settle(refund) { return function () { api("loyalty/request", { id: r.id, refund: refund }).then(load).catch(ui.failed); }; }
          askedHost.appendChild(row([el("code", { text: r.command }), el("span", { "class": "grow", text: r.user + (r.said ? ": " + r.said : "") }), button("Done", settle(false), "primary"), button("Refund " + r.cost, settle(true))]));
        });
      }
      function drawPeople() {
        var list = peopleHost.querySelector(".people");
        if (!list) {
          peopleHost.textContent = "";
          var who = text("", "Twitch name", { style: "width:200px" }), many = number(100, 1, 1000000000, "How many to gift");
          function gift(name) {
            api("loyalty/give", { who: name, amount: whole(many) }).then(function (r) { ui.toast("Gifted to " + r.given + (r.given === 1 ? " person." : " people.")); return load(); }).catch(ui.failed);
          }
          peopleHost.appendChild(row([el("span", { text: "Gift" }), many, el("span", { text: "to" }), who, button("Gift", function () { if (who.value.trim()) gift(who.value); }, "primary"),
            ui.state().remote ? null : button("Gift to everyone in chat", function () { if (window.confirm("Gift " + many.value + " to everybody in chat now?")) gift("everyone"); })]));
          var find = el("input", { type: "search", placeholder: "Find somebody", "aria-label": "Find somebody", style: "width:100%;margin-top:8px", oninput: function () { search = find.value; load(true); } });
          peopleHost.appendChild(find);
          list = el("div", { "class": "people" });
          peopleHost.appendChild(list);
        }
        list.textContent = "";
        if (!data.people.length) return list.appendChild(soft(search ? "Nobody by that name has any." : "Nobody has any yet."));
        data.people.forEach(function (p) {
          var amount = number(p.points, 0, 1000000000000, "Balance of " + p.name);
          list.appendChild(row([el("span", { "class": "grow", text: p.name }), amount,
            button("Set", function () { api("loyalty/set", { id: p.id, amount: whole(amount) }).then(function () { ui.toast("Saved."); }).catch(ui.failed); }),
            button("Remove", function () { if (window.confirm("Remove " + p.name + " and their points?")) api("loyalty/forget", { id: p.id }).then(function () { return load(); }).catch(ui.failed); }, "danger")]));
        });
        if (data.points.people > data.people.length && !search) list.appendChild(soft("The " + data.people.length + " with the most, of " + data.points.people + ". Search for anybody else."));
      }
      function load(peopleOnly) {
        return api("loyalty?search=" + encodeURIComponent(search)).then(function (answer) {
          data = answer.found || answer;
          if (peopleOnly === true) return drawPeople();
          warnings.textContent = "";
          if (!data.points.settings.on) warnings.appendChild(bad("Points are off, so nothing is gathered or redeemed."));
          if (!data.botOn) warnings.appendChild(bad("The chat bot is not running, so redeems are not heard."));
          if (data.points.problem) warnings.appendChild(bad(data.points.problem));
          if (data.problem) warnings.appendChild(bad(data.problem));
          running.box.checked = !!data.points.settings.on;
          drawPoints(data.points); drawRedeems(); drawAsked(); drawPeople();
        });
      }
      load().catch(ui.failed);
  }

  window.StreamViews.supporters = supporters;
  window.StreamViews.loyalty = loyalty;
}());
