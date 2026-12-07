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

    view.appendChild(el("h2", { text: "Shoutouts" }));
    view.appendChild(soft("A shoutout posts your message as an announcement and gives Twitch's own /shoutout as well. When Twitch will not give that one, such as while you are offline or too soon after another, the announcement is made on its own."));

    api("shoutouts").then(function (answer) {
      var d = answer.found, s = d.shoutout;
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
        var line = row([one.login, one.message, button("Try", function () { hear(said, { message: one.message.value, shoutout: words(), login: one.login.value, game: "" }); }),
          button("Remove", function () { people.splice(people.indexOf(one), 1); line.remove(); said.remove(); }, "danger")]);
        people.push(one); arrivals.appendChild(line); arrivals.appendChild(said);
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
      var teamLine = row([teamWords, button("Try", function () {
        hear(teamSaid, { message: teamWords.value || d.teamDefault, team: d.teams.length ? d.teams[0].display : "your team", game: "Stardew Valley", login: "" });
      })]);
      var teamNote = d.teamProblem ? bad(d.teamProblem) : !d.signedIn ? soft("Sign in to Twitch, under Connections, and your teams are listed here.")
        : !d.teams.length ? soft("Twitch says your channel is not in a stream team at the moment.") : null;

      var gameWords = text(s.message, "When they were playing a game", { "class": "grow", maxlength: "450" });
      var noWords = text(s.noGame, "When there is no category", { "class": "grow", maxlength: "450" });
      var categoryHost = el("div"), categories = [];
      function addCategory(c) {
        var one = { category: text(c.category, "Category, as Twitch names it", { style: "width:230px", maxlength: "100" }), message: text(c.message, "What to say", { "class": "grow", maxlength: "450" }) };
        one.node = row([one.category, one.message, button("Try", function () { tryIt(one.category.value.split(";")[0].trim()); }),
          button("Remove", function () { categories.splice(categories.indexOf(one), 1); one.node.remove(); }, "danger")]);
        categories.push(one); categoryHost.appendChild(one.node);
      }
      function words() { return { message: gameWords.value, noGame: noWords.value, categories: categories.map(function (c) { return { category: c.category.value, message: c.message.value }; }) }; }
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
        soft("One message for any teammate who arrives by chatting. Write {team} for the team's name, besides {name}, {login}, {game}, {title} and {viewers}. Somebody with a message of their own above gets that instead."), teamLine, teamSaid,
        soft("Arrivals are shouted out once a stream each, while you are live. Somebody who has already had one, by raiding in or !so, is not given it again. A walk-on is separate: it plays as well, and has an announcement of its own on the Walk-ons page.")])));
      view.appendChild(card("What it says", [soft("It depends on what they were last doing. Write {name}, {login}, {game}, {title} or {viewers}, and any part from the command builder, such as {random:a|b}."),
        el("h3", { text: "When they were playing a game" }), row([gameWords, button("Try", function () { tryIt("Stardew Valley"); })]),
        el("h3", { text: "Categories that are not games" }), soft("Matched on the category's name. Put several for one message with semicolons between."), categoryHost,
        row([button("Add a category", function () { addCategory({ category: "", message: "" }); })]),
        el("h3", { text: "When there is no category" }), row([noWords, button("Try", function () { tryIt("", ""); })])]));
      view.appendChild(card("Try it", [soft("Nothing is sent."), row([tryName, el("span", { text: "their last category, or pretend:" }), tryGame,
        button("Try", function () { tryIt(tryName.value.trim() ? "" : tryGame.value); }, "primary")]), tried]));
      s.categories.forEach(addCategory);
      s.people.forEach(addPerson);
      view.appendChild(row([save()]));
    }).catch(ui.failed);
  }

  window.StreamViews.shoutouts = shoutouts;
}());
