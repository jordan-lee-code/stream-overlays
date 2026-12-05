/* Copyright (c) 2026 Jordan Lee (https://ko-fi.com/journeyingjordan). Released under the MIT licence: this notice must be kept in copies and substantial portions of the code. See LICENSE. */
/* The Games page: the Giveaway Wheel's rules and Two Truths and a Lie's running order, each with a switch that runs its service. */
(function () {
  "use strict";

  function games(ui) {
    var el = ui.el, button = ui.button, api = ui.api, view = ui.view;
    function card(title, kids) { return el("div", { "class": "card", style: "margin-top:12px" }, [el("h2", { text: title })].concat(kids)); }
    function soft(text) { return el("p", { "class": "soft", text: text }); }
    function row(kids) { return el("div", { "class": "row", style: "margin-top:6px" }, kids); }
    function tick(label, on) { var box = el("input", { type: "checkbox", checked: on }); return { box: box, node: el("label", { "class": "row" }, [box, el("span", { text: label })]) }; }
    function text(value, label, more) { return el("input", Object.assign({ type: "text", value: value || "", "aria-label": label, placeholder: label }, more || {})); }
    function number(value, label) { return el("input", { type: "number", value: value, "aria-label": label, style: "width:80px" }); }
    function pick(value, choices, label) { return el("select", { "aria-label": label }, choices.map(function (c) { return el("option", { value: c[0], text: c[1], selected: c[0] === value }); })); }
    function labelled(label, node) { return row([el("span", { style: "min-width:240px", text: label }), node]); }

    view.appendChild(el("h2", { text: "Games" }));
    view.appendChild(soft("The Giveaway Wheel and Two Truths and a Lie each need a small service running. Switch one on here and add its overlay: an overlay with no server address of its own is pointed at it. If you already run one somewhere else, leave it off here, or both will answer chat."));
    var host = el("div");
    view.appendChild(host);

    function state(game, found) {
      var on = tick("Run it", found.on);
      on.box.addEventListener("change", function () { api("games/" + game + "/on", { on: on.box.checked }).then(function () { ui.toast(on.box.checked ? "Started." : "Stopped."); setTimeout(load, 1500); }).catch(function (e) { on.box.checked = !on.box.checked; ui.failed(e); }); });
      var h = found.health, words = !found.on ? "Off." : !found.running ? (found.problem || "Not running. It is tried again every minute.")
        : !h ? "Starting." : game === "lie" ? h : h.ok ? "Listening to chat, " + h.entries + " on the wheel." : h.problems.join(" ");
      var kids = [on.node, soft(words)];
      if (found.on && found.log.length) kids.push(el("details", {}, [el("summary", { text: "What the service has been saying" }), el("pre", { style: "white-space:pre-wrap", text: found.log.join("\n") })]));
      return kids;
    }

    function wheel(found) {
      var r = found.rules, who = pick(r.who, [["followers", "Followers and subscribers"], ["subscribers", "Subscribers"], ["anyone", "Anyone"]], "Who can enter");
      var spins = pick(r.whoCanSpin, [["mods", "Moderators and you"], ["broadcaster", "Only you"]], "Who can run it");
      var day = el("input", { type: "date", value: r.followedBy, "aria-label": "Followed on or before" });
      var command = text(r.command, "Command", { style: "width:140px" }), join = text(r.joinWords, "Words that join", { style: "width:220px" });
      var confirm = tick("Answer your commands in chat", r.confirm), remove = tick("Take a winner off the wheel", r.removeWinner);
      var sub = number(r.subWeight, "A subscriber's chances"), vip = number(r.vipWeight, "A VIP's chances"), most = number(r.maxEntries, "Most entries");
      var spin = number(r.spinSeconds, "Spin seconds"), shown = number(r.cardSeconds, "Winner card seconds");
      function n(box) { return parseInt(box.value, 10); }
      return card("Giveaway Wheel", state("wheel", found).concat([
        soft("In chat: " + r.command + " open, " + r.command + " to draw, " + r.command + " close and " + r.command + " clear. It reads chat and replies as you."),
        labelled("Who can enter", who), labelled("Followed on or before (optional)", day), labelled("Who can run it", spins),
        labelled("Command", command), labelled("Words that join", join), labelled("A subscriber's chances", sub), labelled("A VIP's chances", vip),
        labelled("Most entries (0 for no limit)", most), labelled("Spin length, as in the overlay", spin), labelled("Winner card length, as in the overlay", shown),
        confirm.node, remove.node,
        row([button("Save the wheel's rules", function () {
          api("games/wheel", { who: who.value, whoCanSpin: spins.value, followedBy: day.value, command: command.value, joinWords: join.value, confirm: confirm.box.checked, removeWinner: remove.box.checked,
            subWeight: n(sub), vipWeight: n(vip), maxEntries: n(most), spinSeconds: n(spin), cardSeconds: n(shown) }).then(function () { ui.toast("Saved."); setTimeout(load, 1500); }).catch(ui.failed);
        })])]));
    }

    function lie(found) {
      var order = el("div"), rows = [], said = soft("");
      var source = text(found.source, "An https address of a running order (optional)", { "class": "grow" });
      function add(r) {
        var one = { number: number(r.number || rows.length + 1, "Number"), username: text(r.username, "Their name", { style: "width:160px" }),
          a: text(r.a, "Statement A", { "class": "grow" }), b: text(r.b, "Statement B", { "class": "grow" }), c: text(r.c, "Statement C", { "class": "grow" }),
          letter: pick(r.letter || "A", [["A", "A is the lie"], ["B", "B is the lie"], ["C", "C is the lie"]], "Which is the lie") };
        one.node = el("div", { "class": "card", style: "margin-top:8px" }, [row([one.number, one.username, one.letter, button("Remove", function () { rows.splice(rows.indexOf(one), 1); one.node.remove(); }, "danger")]), row([one.a]), row([one.b]), row([one.c])]);
        rows.push(one); order.appendChild(one.node);
      }
      function show() {
        api("games/order").then(function (r) {
          order.textContent = ""; rows = [];
          r.rows.forEach(add);
          order.appendChild(row([button("Add a person", function () { add({}); order.appendChild(order.querySelector(".row.keep")); }), button("Save the running order", save, "primary")]));
          order.lastChild.classList.add("keep");
        }).catch(ui.failed);
      }
      function save() {
        api("games/order", { rows: rows.map(function (r) { return { number: parseInt(r.number.value, 10), username: r.username.value, a: r.a.value, b: r.b.value, c: r.c.value, letter: r.letter.value }; }) })
          .then(function () { ui.toast("Saved."); show(); }).catch(ui.failed);
      }
      var file = el("input", { type: "file", accept: ".csv,text/csv", style: "display:none", "aria-label": "CSV file" });
      file.addEventListener("change", function () {
        var chosen = file.files[0];
        file.value = "";
        if (!chosen) return;
        if (chosen.size > 1000000) return ui.toast("That file is too large.", true);
        chosen.arrayBuffer().then(function (bytes) {
          var text;
          // Excel on Windows often saves CSV in its older lettering, which would otherwise lose accents and curly quotes.
          try { text = new TextDecoder("utf-8", { fatal: true }).decode(bytes); } catch (e) { text = new TextDecoder("windows-1252").decode(bytes); }
          if (!window.confirm("Replace the running order with " + chosen.name + " and start the game from the top?")) return;
          return api("games/order/import", { csv: text }).then(function (r) {
            order.textContent = ""; rows = [];
            imported.textContent = "Imported " + r.imported + (r.imported === 1 ? " person" : " people") + ", with the lies shuffled. The running order is still hidden.";
          });
        }).catch(ui.failed);
      });
      var imported = soft("");
      function run(what) { api("games/lie/command", { what: what }).then(function (r) { said.textContent = r.said; }).catch(ui.failed); }
      return card("Two Truths and a Lie", state("lie", found).concat([
        soft("In chat, you and your moderators use !lie, !lieprev, !lienext, !liereset and !lierefresh."),
        row([button("!lie", function () { run("step"); }), button("Back", function () { run("prev"); }), button("Skip", function () { run("next"); }), button("To the top", function () { if (window.confirm("Start the running order again?")) run("reset"); })]), said,
        row([source, button("Save the source", function () { api("games/lie", { source: source.value }).then(function () { ui.toast("Saved."); }).catch(ui.failed); })]),
        el("h3", { text: "Import from a CSV file" }),
        soft("The first row needs these column names: Twitch Username, Truth 1, Truth 2, Lie. Other columns are ignored. People keep the order they are in, and where each lie sits among A, B and C is shuffled, evenly, never the same letter three times running and never A, B, C straight through."),
        row([button("Import a CSV file", function () { file.click(); }, "primary"), button("Download an empty one", function () { ui.save("two-truths-and-a-lie.csv", new Blob(["Twitch Username,Truth 1,Truth 2,Lie\r\n"], { type: "text/csv" })); }), file]), imported,
        el("h3", { text: "Running order" }), soft("It holds the answers, so it stays hidden until you ask. Do not open it while sharing your screen."),
        row([button("Show the running order", show)]), order]));
    }

    function load() {
      if (!host.isConnected) return;
      api("games").then(function (g) {
        host.textContent = "";
        if (!g.node) host.appendChild(el("p", { style: "color:var(--bad)", text: "These need Node.js, which was not found. " + g.how }));
        host.appendChild(wheel(g.wheel));
        host.appendChild(lie(g.lie));
      }).catch(ui.failed);
    }
    load();
  }

  window.StreamViews = window.StreamViews || {};
  window.StreamViews.games = games;
}());
