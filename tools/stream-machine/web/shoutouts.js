/* Copyright (c) 2026 Jordan Lee (https://ko-fi.com/journeyingjordan). Released under the MIT licence: this notice must be kept in copies and substantial portions of the code. See LICENSE. */
/* The Shoutouts page: who gets one, what it says, and trying the words without sending anything. */
(function () {
  "use strict";

  function shoutouts(ui) {
    var el = ui.el, button = ui.button, api = ui.api, view = ui.view;
    function card(title, kids) { return el("div", { "class": "card", style: "margin-top:12px" }, [el("h2", { text: title })].concat(kids)); }
    function soft(text) { return el("p", { "class": "soft", text: text }); }
    function bad(text) { return el("p", { style: "color:var(--bad)", text: text }); }
    function row(kids) { return el("div", { "class": "row", style: "margin-top:6px" }, kids); }
    function tick(label, on) { var box = el("input", { type: "checkbox", checked: on }); return { box: box, node: el("label", { "class": "row" }, [box, el("span", { text: label })]) }; }
    function text(value, label, more) { return el("input", Object.assign({ type: "text", value: value || "", "aria-label": label, placeholder: label }, more || {})); }

    var thankHost = el("div");
    var WHAT = [["sub", "A new sub", ""], ["resub", "A resub", ""], ["gift", "Gifted subs", ""], ["cheer", "Bits, from", "bits"], ["tip", "A tip, from", ""], ["raid", "A raid, from", "viewers"]];
    function drawThanks(d) {
      thankHost.textContent = "";
      var read = [];
      WHAT.forEach(function (w) {
        var k = d.kinds[w[0]], on = el("input", { type: "checkbox", checked: k.on, "aria-label": "Thank for: " + w[1] });
        var least = k.least === undefined ? null : el("input", { type: "number", value: k.least, min: 0, "aria-label": w[1] + " smallest amount", style: "width:90px" });
        var words = el("input", { type: "text", value: k.text, "aria-label": w[1] + " message", "class": "grow", maxlength: 400 });
        thankHost.appendChild(el("div", { "class": "row", style: "margin-top:6px" }, [el("label", { "class": "row", style: "min-width:130px" }, [on, el("span", { text: w[1] })]), least, w[2] ? el("span", { "class": "soft", text: w[2] }) : null, words]));
        read.push(function (sent) { sent[w[0]] = { on: on.checked, text: words.value }; if (least) sent[w[0]].least = parseFloat(least.value) || 0; });
      });
      thankHost.appendChild(el("p", { "class": "soft", text: "{user} is who, {amount} how many, {months} how long they have subscribed. A gift to everyone is thanked once." }));
      if (!d.botOn) thankHost.appendChild(el("p", { "class": "soft", text: "The chat bot is not running, so nothing is said in chat until it is." }));
      thankHost.appendChild(el("div", { "class": "row" }, [button("Save thank-yous", function () {
        var sent = {};
        read.forEach(function (f) { f(sent); });
        api("thanks", sent).then(function (r) { ui.toast("Saved."); drawThanks(r); }).catch(ui.failed);
      })]));
    }
    // New followers sit here too, since both are about saying hello.
    var followHost = el("div");
    function drawFollows(d) {
      followHost.textContent = "";
      function tick(label, on) { var box = el("input", { type: "checkbox", checked: on }); return { box: box, node: el("label", { "class": "row" }, [box, el("span", { text: label })]) }; }
      function line(value, label) { return el("input", { type: "text", value: value, "aria-label": label, "class": "grow", maxlength: 400 }); }
      var how = el("select", { "aria-label": "How followers appear" }, [["name", "By name"], ["anonymous", "Without their name"]].map(function (o) { return el("option", { value: o[0], text: o[1], selected: (o[0] === "anonymous") === d.anonymous }); }));
      var stand = el("input", { type: "text", value: d.standIn, "aria-label": "What an unnamed follower is called", maxlength: 40, style: "width:200px" });
      var chat = tick("Thank followers in chat", d.chat), named = line(d.named, "Thank you with names"), general = line(d.general, "Thank you without names");
      var standRow = el("div", { "class": "row", style: "margin-top:6px" }, [el("span", { text: "On stream they are called" }), stand]);
      var namedRow = el("div", { "class": "row", style: "margin-top:6px" }, [el("span", { text: "Say" }), named]);
      var generalRow = el("div", { "class": "row", style: "margin-top:6px" }, [el("span", { text: "Say" }), general]);
      function shown() { var unnamed = how.value === "anonymous"; standRow.hidden = !unnamed; namedRow.hidden = unnamed || !chat.box.checked; generalRow.hidden = !unnamed || !chat.box.checked; }
      how.addEventListener("change", shown); chat.box.addEventListener("change", shown);
      followHost.appendChild(el("div", { "class": "row" }, [el("span", { text: "Show new followers on stream" }), how]));
      followHost.appendChild(standRow);
      followHost.appendChild(el("p", { "class": "soft", text: "Without their name, alerts and overlays use the stand-in, and only you see who it was, under Activity. {user} in a thank you becomes their name, or several names when a few arrive together." }));
      followHost.appendChild(chat.node);
      followHost.appendChild(namedRow); followHost.appendChild(generalRow);
      if (!d.botOn) followHost.appendChild(el("p", { "class": "soft", text: "The chat bot is not running, so nothing is said in chat until it is." }));
      followHost.appendChild(el("div", { "class": "row", style: "margin-top:6px" }, [button("Save new followers", function () {
        api("follows", { anonymous: how.value === "anonymous", standIn: stand.value, chat: chat.box.checked, named: named.value, general: general.value })
          .then(function (r) { ui.toast("Saved."); drawFollows(r); }).catch(ui.failed);
      })]));
      shown();
    }
    view.appendChild(el("h2", { text: "Shoutouts" }));
    view.appendChild(soft("A shoutout posts your message as an announcement and gives Twitch's own /shoutout as well. When Twitch will not give that one, such as while you are offline or too soon after another, the announcement is made on its own."));

    api("shoutouts").then(function (answer) {
      var d = answer.found, s = d.shoutout;

      // ---- the builder, for any message on this page ---------------------------------------------------------------------
      var open = null;
      function builder(input, about, close) {
        var box = el("textarea", { rows: "3", style: "width:100%", value: input.value, "aria-label": "Building the message" });
        var said = el("p", { style: "font-weight:700" }), form = el("div"), timer;
        var from = about();
        var name = text(from.login, "A channel to try it on (optional)", { style: "width:230px" });
        var game = text(from.game, "A category to pretend", { style: "width:220px" });
        function preview() {
          clearTimeout(timer);
          timer = setTimeout(function () {
            if (!box.value.trim()) { said.textContent = "(empty, so the usual words are used)"; said.style.color = ""; return; }
            api("chatbot/shoutout", { message: box.value, team: about().team, login: name.value, game: game.value }).then(function (r) {
              said.textContent = r.said || "(nothing would be announced)"; said.style.color = "";
            }).catch(function (e) { said.textContent = e.message; said.style.color = "var(--bad)"; });
          }, 200);
        }
        function changed() { input.value = box.value; preview(); }
        // Puts a piece in where the cursor is, in place of whatever is selected.
        function insert(piece) {
          var a = box.selectionStart, b = box.selectionEnd;
          if (a > 0 && !/[\s({|:"']/.test(box.value.charAt(a - 1))) piece = " " + piece;      // so that words do not run together
          box.value = box.value.slice(0, a) + piece + box.value.slice(b);
          box.focus(); box.selectionStart = box.selectionEnd = a + piece.length; changed();
        }
        function selected() { return box.value.slice(box.selectionStart, box.selectionEnd); }
        // A bar typed into a box would divide the part in two, so it goes in as a slash.
        function safe(v) { return String(v).replace(/\|/g, "/"); }
        function field(label, value, more) { return { label: label, input: more && more.rows ? el("textarea", { rows: more.rows, style: "flex:1", value: value, "aria-label": label }) : text(value, label, Object.assign({ "class": "grow" }, more || {})) }; }
        function pick(label, options) { return { label: label, input: el("select", { "aria-label": label }, options.map(function (o) { return el("option", { value: o[0], text: o[1] }); })) }; }
        function ask(title, inputs, make) {
          form.textContent = "";
          form.appendChild(el("div", { "class": "card", style: "margin-top:8px" }, [el("strong", { text: title })].concat(inputs.map(function (i) { return row([el("span", { text: i.label, style: "min-width:150px" }), i.input]); }), [
            row([button("Put it in", function () { var piece = make(inputs.map(function (i) { return i.input.value; })); if (piece === null) return; form.textContent = ""; insert(piece); }, "primary"), button("Cancel", function () { form.textContent = ""; })])])));
          var first = form.querySelector("input, textarea, select"); if (first) first.focus();
        }
        function variable() { return field("Counter's name", Object.keys(d.variables)[0] || "shoutouts"); }
        function named(v) { var n = String(v).trim().toLowerCase().replace(/[^a-z0-9_]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 30); if (!n) ui.toast("Give it a name.", true); return n; }
        var parts = [
          ["Pick at random", "One of several lines", function () { ask("One of these, at random", [field("Choices, one a line", selected() || "Go and say hello!\nPay them a visit!\nThey are lovely!", { rows: "4" })], function (v) { return "{random:" + v[0].split("\n").map(function (x) { return safe(x.trim()); }).filter(Boolean).join("|") + "}"; }); }],
          ["If there is something", "One thing or another", function () {
            ask("Say one thing or another", [pick("If there is", [["lastcategory", "a last category"], ["title", "a last title"], ["viewers", "a raid size"], ["team", "a stream team"]]), field("Then say", selected() || "They were last in {lastcategory}."), field("Otherwise say", "")],
              function (v) { return "{if:{" + v[0] + "}|" + safe(v[1]) + "|" + safe(v[2]) + "}"; });
          }],
          ["Fall back", "When something is empty", function () { ask("The first that is not empty", [field("Try", "{lastcategory}"), field("Otherwise", "all sorts")], function (v) { return "{or:" + safe(v[0]) + "|" + safe(v[1]) + "}"; }); }],
          ["Random number", "Between two numbers", function () { ask("A number between", [field("Lowest", "1", { type: "number" }), field("Highest", "20", { type: "number" })], function (v) { return "{number:" + (parseInt(v[0], 10) || 0) + "-" + (parseInt(v[1], 10) || 0) + "}"; }); }],
          ["Days until", "Count down to a date", function () { ask("Count down to a day", [field("Date", new Date().getFullYear() + "-12-25", { type: "date" })], function (v) { return "{until:" + v[0] + "}"; }); }],
          ["Add to a counter", "Says the new total", function () { ask("Add one to a counter", [variable()], function (v) { var n = named(v[0]); return n ? "{add:" + n + "}" : null; }); }],
          ["Show a variable", "A counter or saved words", function () { ask("Show a variable", [variable()], function (v) { var n = named(v[0]); return n ? "{var:" + n + "}" : null; }); }]
        ];
        function tiles(list) { return el("div", { "class": "tiles parts" }, list.map(function (p) { return el("button", { type: "button", "class": "card", onclick: p[2] }, [el("strong", { text: p[0] }), el("span", { "class": "soft", text: p[1] })]); })); }
        var starts = [["Warm and simple", "Go and show {name} some love at https://twitch.tv/{login}"],
          ["With their category", "Go and show {name} some love! {if:{lastcategory}|They were last in {lastcategory}.|} https://twitch.tv/{login}"],
          ["A random greeting", "{random:Look who it is!|A friend appears!|Make some noise!} {name} was last in {or:{lastcategory}|all sorts}: https://twitch.tv/{login}"]];
        box.addEventListener("input", changed); name.addEventListener("input", preview); game.addEventListener("input", preview);
        preview();
        return el("div", { "class": "card builder", style: "margin:6px 0 12px" }, [
          el("h3", { text: "Start from an idea (replaces the message)" }), el("div", { "class": "row tests" }, starts.map(function (s) { return button(s[0], function () { box.value = s[1]; changed(); }); })),
          el("h3", { text: "What it says" }), box,
          el("p", { "class": "soft", style: "margin:6px 0", text: "Click anything below to put it in where your cursor is." }),
          el("strong", { text: "Details that fill themselves in" }), el("div", { "class": "tiles parts" }, d.blanks.map(function (b) { return el("button", { type: "button", "class": "card", onclick: function () { insert("{" + b[0] + "}"); } }, [el("strong", { text: "{" + b[0] + "}" }), el("span", { "class": "soft", text: b[1] })]); })),
          el("strong", { text: "Chance, choices and counters" }), tiles(parts), form,
          el("h3", { text: "What would be said" }), row([name, el("span", { text: "or pretend they were in" }), game]), said,
          el("p", { "class": "soft", text: "Nothing is sent, and no counter changes. A real channel is looked up when the category is left empty. Remember to save." }),
          row([el("span", { "class": "grow" }), button("Close", close)])
        ]);
      }
      // A Build button for a message, and the place beneath where the builder opens. One is open at a time.
      function building(input, about) {
        var host = el("div"), mine = { close: function () { host.textContent = ""; if (open === mine) open = null; } };
        return { host: host, button: button("Build", function () {
          if (host.firstChild) return mine.close();
          if (open) open.close();
          open = mine;
          host.appendChild(builder(input, about, mine.close));
        }) };
      }
      function pretend(game, login, team) { return function () { return { game: game, login: login || "", team: team || "" }; }; }
      var running = tick("The chat bot is running. Raiders and arrivals are only shouted out while it is", d.on);
      running.box.addEventListener("change", function () { api("control/chatbot", { on: running.box.checked }).then(function () { ui.toast("Saved."); }).catch(ui.failed); });

      var raid = tick("Shout out raiders", s.raid), so = tick("Let moderators type !so @name", s.command);
      var fewest = el("input", { type: "number", value: s.minViewers, min: 0, max: 100000, "aria-label": "Fewest raiders", style: "width:80px" });
      var first = tick("Shout out these people with their first message of a stream", s.first);
      var arrivals = el("div"), people = [];
      var added = el("div", { "class": "row", style: "margin-top:6px" }, [button("Add a person", function () { addPerson({}); })]);
      function addPerson(p) {
        var one = { login: text(p.login, "Twitch name", { style: "width:190px", maxlength: "26" }), message: text(p.message, "Their own message (empty for the usual one)", { "class": "grow", maxlength: "450" }) };
        var said = el("p", { style: "font-weight:700" });
        var make = building(one.message, function () { return { game: "", login: one.login.value.trim(), team: "" }; });
        var line = row([one.login, one.message, make.button, button("Try", function () { hear(said, { message: one.message.value, shoutout: words(), login: one.login.value, game: "" }); }),
          button("Remove", function () { people.splice(people.indexOf(one), 1); line.remove(); said.remove(); make.host.remove(); }, "danger")]);
        people.push(one); arrivals.appendChild(line); arrivals.appendChild(make.host); arrivals.appendChild(said);
      }
      function hear(where, sent) {
        api("chatbot/shoutout", sent).then(function (r) { where.textContent = r.said || "(nothing would be announced)"; }).catch(function (e) { where.textContent = e.message; });
      }
      var team = tick("Shout out anyone in your stream team with their first message of a stream", s.team);
      var mine = d.teams.map(function (t) {
        var one = tick(t.display + " (" + t.members + (t.members === 1 ? " member)" : " members)"), s.skipTeams.indexOf(t.name) === -1);
        one.name = t.name; one.node.style.marginLeft = "26px";
        return one;
      });
      var teamWords = text(s.teamMessage || d.teamDefault, "What to say for a teammate", { "class": "grow", maxlength: "450" });
      var teamSaid = el("p", { style: "font-weight:700" });
      var teamMake = building(teamWords, function () { return { game: "Stardew Valley", login: "", team: d.teams.length ? d.teams[0].display : "your team" }; });
      var teamLine = row([teamWords, teamMake.button, button("Try", function () {
        hear(teamSaid, { message: teamWords.value || d.teamDefault, team: d.teams.length ? d.teams[0].display : "your team", game: "Stardew Valley", login: "" });
      }), button("Default", function () {
        if (teamMake.host.firstChild) teamMake.button.click();          // the builder would still be holding the old words
        teamWords.value = d.teamDefault; teamSaid.textContent = "";
        ui.toast("Back to the default. Press Save shoutouts to keep it.");
      })]);
      var teamNote = d.teamProblem ? bad(d.teamProblem) : !d.signedIn ? soft("Sign in to Twitch, under Connections, and your teams are listed here.")
        : !d.teams.length ? soft("Twitch says your channel is not in a stream team at the moment.") : null;

      var gameWords = text(s.message, "When they were playing a game", { "class": "grow", maxlength: "450" });
      var noWords = text(s.noGame, "When there is no category", { "class": "grow", maxlength: "450" });
      var categoryHost = el("div"), categories = [];
      function addCategory(c) {
        var one = { category: text(c.category, "Category, as Twitch names it", { style: "width:230px", maxlength: "100" }), message: text(c.message, "What to say", { "class": "grow", maxlength: "450" }) };
        var make = building(one.message, function () { return { game: one.category.value.split(";")[0].trim(), login: "", team: "" }; });
        one.node = el("div", {}, [row([one.category, one.message, make.button, button("Try", function () { tryIt(one.category.value.split(";")[0].trim()); }),
          button("Remove", function () { categories.splice(categories.indexOf(one), 1); one.node.remove(); }, "danger")]), make.host]);
        categories.push(one); categoryHost.appendChild(one.node);
      }
      function words() { return { message: gameWords.value, noGame: noWords.value, categories: categories.map(function (c) { return { category: c.category.value, message: c.message.value }; }) }; }
      var gameMake = building(gameWords, pretend("Stardew Valley")), noMake = building(noWords, pretend(""));
      var tryName = text("", "A channel name (optional)", { style: "width:200px" }), tryGame = text("Stardew Valley", "A category to pretend", { style: "width:220px" });
      var tried = el("p", { style: "font-weight:700" });
      function tryIt(game, login) {
        api("chatbot/shoutout", { shoutout: words(), game: game, login: login === undefined ? tryName.value : login }).then(function (r) {
          tried.textContent = (r.real ? "For their last category, " + (r.game || "none") + ": " : "") + (r.said || "(nothing would be announced)");
        }).catch(function (e) { tried.textContent = e.message; });
      }

      function everything() {
        // A team that is not listed, because Twitch could not be asked just now, stays as it was.
        var listed = mine.map(function (t) { return t.name; });
        var skipped = (s.skipTeams || []).filter(function (n) { return listed.indexOf(n) === -1; })
          .concat(mine.filter(function (t) { return !t.box.checked; }).map(function (t) { return t.name; }));
        return Object.assign({ teamMessage: teamWords.value === d.teamDefault ? "" : teamWords.value, raid: raid.box.checked, command: so.box.checked, minViewers: parseInt(fewest.value, 10), first: first.box.checked,
          people: people.map(function (p) { return { login: p.login.value, message: p.message.value }; }), team: team.box.checked, skipTeams: skipped }, words());
      }
      function save() { return button("Save shoutouts", function () { api("shoutouts", { shoutout: everything() }).then(function () { ui.toast("Saved."); }).catch(ui.failed); }, "primary"); }

      if (d.problem) view.appendChild(bad(d.problem));
      view.appendChild(running.node);
      view.appendChild(row([save()]));
      view.appendChild(card("Who gets one", [raid.node, row([el("span", { text: "With at least" }), fewest, el("span", { text: "viewers" })]), so.node,
        first.node, arrivals, added, team.node].concat(mine.map(function (t) { return t.node; }), teamNote ? [teamNote] : [], [
        soft("One message for any teammate who arrives by chatting. Write {team} for the team's name, besides {name}, {login}, {lastcategory}, {title} and {viewers}. Somebody with a message of their own above gets that instead."), teamLine, teamMake.host, teamSaid,
        soft("Arrivals are shouted out once a stream each, while you are live. Somebody who has already had one, by raiding in or !so, is not given it again. A walk-on is separate: it plays as well, and has an announcement of its own on the Walk-ons page.")])));
      view.appendChild(card("What it says", [soft("It depends on what they were last doing. Write {name}, {login}, {lastcategory}, {game}, {title} or {viewers}, and any part from the command language, such as {random:a|b}. Press Build beside a message to put one together."),
        el("h3", { text: "When they were playing a game" }), row([gameWords, gameMake.button, button("Try", function () { tryIt("Stardew Valley"); })]), gameMake.host,
        el("h3", { text: "Categories that are not games" }), soft("Matched on the category's name. Put several for one message with semicolons between."), categoryHost,
        row([button("Add a category", function () { addCategory({ category: "", message: "" }); })]),
        el("h3", { text: "When there is no category" }), row([noWords, noMake.button, button("Try", function () { tryIt("", ""); })]), noMake.host]));
      var who = el("input", { type: "text", "aria-label": "Whose clip to play", placeholder: "A channel name", maxlength: 26 });
      view.appendChild(card("A clip with the shoutout", [soft("Add the Clip Shoutout overlay and a shoutout for a raid or !so also plays one of their clips. Try it with any channel."),
        el("div", { "class": "row" }, [who, button("Play a clip of theirs", function () { api("clip", { login: who.value }).then(function () { ui.toast("Playing."); }).catch(ui.failed); })])]));
      view.appendChild(card("Thank-yous in chat", [thankHost]));
      api("thanks").then(drawThanks).catch(ui.failed);
      view.appendChild(card("New followers", [followHost]));
      api("follows").then(drawFollows).catch(ui.failed);
      view.appendChild(card("Try it", [soft("Nothing is sent."), row([tryName, el("span", { text: "their last category, or pretend:" }), tryGame,
        button("Try", function () { tryIt(tryName.value.trim() ? "" : tryGame.value); }, "primary")]), tried]));
      s.categories.forEach(addCategory);
      s.people.forEach(addPerson);
      view.appendChild(row([save()]));
    }).catch(ui.failed);
  }

  window.StreamViews.shoutouts = shoutouts;
}());
