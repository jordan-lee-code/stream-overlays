/* Copyright (c) 2026 Jordan Lee (https://ko-fi.com/journeyingjordan). Released under the MIT licence: this notice must be kept in copies and substantial portions of the code. See LICENSE. */
/* The chat bot's page: commands in their groups, a builder that goes through every choice a command has, with parts clicked
 * into the reply and what would be said shown as you go, the counters and variables commands share, timed messages and
 * shoutouts. */
(function () {
  "use strict";

  function chatbot(ui) {
    var el = ui.el, button = ui.button, api = ui.api, view = ui.view;
    function card(title, kids) { return el("div", { "class": "card", style: "margin-top:12px" }, [el("h2", { text: title })].concat(kids)); }
    function soft(text) { return el("p", { "class": "soft", text: text }); }
    function row(kids) { return el("div", { "class": "row", style: "margin-top:6px" }, kids); }
    function tick(label, on) { var box = el("input", { type: "checkbox", checked: on }); return { box: box, node: el("label", { "class": "row" }, [box, el("span", { text: label })]) }; }
    function number(value, min, max, label) { return el("input", { type: "number", value: value, min: min, max: max, "aria-label": label, style: "width:80px" }); }
    function text(value, label, more) { return el("input", Object.assign({ type: "text", value: value || "", "aria-label": label, placeholder: label }, more || {})); }

    view.appendChild(el("h2", { text: "Chat bot" }));
    view.appendChild(soft("It writes as the channel you signed in with. Press Build beside a reply to put one together with parts that fill themselves in."));

    api("chatbot").then(function (answer) {
      var d = answer.found, s = d.settings, commands = [], timers = [];

      // ---- the command builder -------------------------------------------------------------------------------------------
      var variables = d.variables;
      var WHO = [["everyone", "Everyone"], ["subscriber", "Subscribers and up"], ["vip", "VIPs and up"], ["mod", "Moderators and you"], ["broadcaster", "Only you"]];
      var HOWS = [["say", "Say"], ["mention", "Mention"], ["reply", "Reply"], ["whisper", "Whisper"]];
      function howPicker(value, label) { return el("select", { "aria-label": label }, HOWS.map(function (h) { return el("option", { value: h[0], text: h[1], selected: h[0] === value }); })); }
      var builtin = howPicker(s.builtinHow || "reply", "How the app's own commands answer");
      var WAIT = [[0, "No wait"], [10, "10 seconds"], [30, "30 seconds"], [60, "1 minute"], [300, "5 minutes"]];
      // Whole commands to start from, each showing one thing the parts can do.
      var STARTS = [
        ["A simple reply", "Hello {user}, lovely to see you!", "everyone"],
        ["A random answer", "{random:Yes|No|Maybe}, {user}.", "everyone"],
        ["Something about someone", "{user} sends {target} a cup of tea.", "everyone"],
        ["A dice or number", "{user} rolls a {number:1-20}.", "everyone"],
        ["Add to a counter", "That is number {add:NAME}.", "mod"],
        ["Show a counter", "The count is {or:{var:NAME}|0}.", "everyone"],
        ["Empty a counter", "{reset:NAME}Back to nought.", "mod"],
        ["Set some words", "{if:{arg}|{set:NAME|{arg}}Saved.|Type something after the command.}", "mod"],
        ["Show those words", "{if:{var:NAME}|{var:NAME}|Nothing saved yet.}", "everyone"],
        ["Count down to a day", "{until:" + (new Date().getFullYear()) + "-12-25} days to go!", "everyone"]
      ];
      function choose(list, current, pick, label) {
        var box = el("div", { "class": "row tests", role: "group", "aria-label": label });
        list.forEach(function (o) {
          box.appendChild(el("button", { type: "button", text: o[1], "aria-pressed": String(String(o[0]) === String(current)), onclick: function (e) {
            pick(o[0]);
            Array.prototype.forEach.call(box.children, function (b) { b.setAttribute("aria-pressed", String(b === e.target)); });
          } }));
        });
        return box;
      }
      function options(list, tag) { return el("datalist", { id: tag }, list.map(function (n) { return el("option", { value: n }); })); }
      // The sound a command plays. With one chosen, the reply may be left empty.
      function soundPicker(one) {
        var shown = el("input", { type: "text", "class": "grow", value: one.sound.value, placeholder: "No sound", "aria-label": "The sound it plays" });
        var loud = el("input", { type: "range", min: "0", max: "100", value: one.volume.value, "aria-label": "How loud" });
        var file = el("input", { type: "file", accept: ".mp3,.wav,.ogg,.m4a,.webm", style: "display:none", onchange: function () { if (file.files[0]) ui.upload(file.files[0], shown, keep, "sounds"); } });
        function keep() { one.sound.value = shown.value.trim(); one.badge.textContent = one.sound.value ? "\u266a sound" : ""; }
        shown.addEventListener("input", keep); loud.addEventListener("input", function () { one.volume.value = loud.value; });
        return el("div", {}, [row([shown, button("Add a file", function () { file.click(); }), ui.mine("sound", shown, keep, "sounds"), file, button("Hear it here", function () { if (!shown.value) return ui.toast("Choose a sound first.", true); var a = new Audio(shown.value); a.volume = loud.value / 100; a.play().catch(ui.failed); }),
          button("No sound", function () { shown.value = ""; keep(); })]), row([el("span", { text: "Volume" }), loud]),
          soft("On stream it plays through the stage browser source. See the Sounds page for how to hear it in OBS.")]);
      }

      function builder(one, done) {
        var box = el("textarea", { rows: "3", style: "width:100%", value: one.reply.value, "aria-label": "What it says" });
        var who = text("Alice", "Who uses it", { style: "width:130px" }), typed = text("@Bea", "What they type after it", { "class": "grow" });
        var said = el("p", { style: "font-weight:700" }), form = el("div"), timer;
        function preview() {
          clearTimeout(timer);
          timer = setTimeout(function () {
            api("chatbot/preview", { reply: box.value, user: who.value, arg: typed.value }).then(function (r) {
              said.textContent = r.problem || r.said || "(nothing would be said)"; said.style.color = r.problem ? "var(--bad)" : "";
            }).catch(function (e) { said.textContent = e.message; });
          }, 200);
        }
        function changed() { one.reply.value = box.value; preview(); }
        // Puts a piece in where the cursor is, in place of whatever is selected.
        function insert(piece) {
          var a = box.selectionStart, b = box.selectionEnd;
          if (a > 0 && !/[\s({|:"']/.test(box.value.charAt(a - 1))) piece = " " + piece;      // so that words do not run together
          box.value = box.value.slice(0, a) + piece + box.value.slice(b);
          box.focus(); box.selectionStart = box.selectionEnd = a + piece.length; changed();
        }
        function selected() { return box.value.slice(box.selectionStart, box.selectionEnd); }
        box.addEventListener("input", changed); who.addEventListener("input", preview); typed.addEventListener("input", preview);
        function ask(title, inputs, make, label) {
          form.textContent = "";
          form.appendChild(el("div", { "class": "card", style: "margin-top:8px" }, [el("strong", { text: title })].concat(inputs.map(function (i) { return row([el("span", { text: i.label, style: "min-width:150px" }), i.input]); }), [
            row([button(label || "Put it in", function () { var piece = make(inputs.map(function (i) { return i.input.value; })); if (piece === null) return; form.textContent = ""; if (label) { box.value = piece; changed(); } else insert(piece); }, "primary"), button("Cancel", function () { form.textContent = ""; })])])));
          var first = form.querySelector("input, textarea, select"); if (first) first.focus();
        }
        function field(label, value, more) { return { label: label, input: more && more.rows ? el("textarea", { rows: more.rows, style: "flex:1", value: value, "aria-label": label }) : text(value, label, Object.assign({ "class": "grow" }, more || {})) }; }
        // A bar typed into a box would divide the part in two, so it goes in as a slash.
        function safe(v) { return String(v).replace(/\|/g, "/"); }
        function named(v) { var n = String(v).trim().toLowerCase().replace(/[^a-z0-9_]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 30); if (!n) ui.toast("Give the variable a name.", true); return n; }
        function variableField() { return field("Variable name", Object.keys(variables)[0] || "deaths", { list: "bot-variables" }); }
        var parts = [
          ["Pick at random", "One of several lines", function () { ask("One of these, at random", [field("Choices, one a line", selected() || "yes\nno\nmaybe", { rows: "4" })], function (v) { return "{random:" + v[0].split("\n").map(function (x) { return safe(x.trim()); }).filter(Boolean).join("|") + "}"; }); }],
          ["Random number", "Between two numbers", function () { ask("A number between", [field("Lowest", "1", { type: "number" }), field("Highest", "20", { type: "number" })], function (v) { return "{number:" + (parseInt(v[0], 10) || 0) + "-" + (parseInt(v[1], 10) || 0) + "}"; }); }],
          ["If there is something", "One thing or another", function () {
            var test = el("select", { "aria-label": "If there is" }, [["arg", "they typed something"], ["uptime", "you are live"], ["followage", "they follow you"], ["game", "you have a category"]].map(function (o) { return el("option", { value: o[0], text: o[1] }); }));
            ask("Say one thing or another", [{ label: "If", input: test }, field("Then say", selected() || "You said {arg}"), field("Otherwise say", "Type something after the command")], function (v) { return "{if:{" + v[0] + "}|" + safe(v[1]) + "|" + safe(v[2]) + "}"; });
          }],
          ["Fall back", "When something is empty", function () { ask("The first that is not empty", [field("Try", "{arg}"), field("Otherwise", "nothing much")], function (v) { return "{or:" + safe(v[0]) + "|" + safe(v[1]) + "}"; }); }],
          ["Days until", "Count down to a date", function () { ask("Count down to a day", [field("Date", new Date().getFullYear() + "-12-25", { type: "date" })], function (v) { return "{until:" + v[0] + "}"; }); }]
        ];
        var kept = [
          ["Add to a counter", "Says the new total", function () { ask("Add to a counter", [variableField(), field("How much", "1")], function (v) { var n = named(v[0]); return n ? "{add:" + n + (v[1].trim() === "1" ? "" : "|" + safe(v[1].trim())) + "}" : null; }); }],
          ["Take from a counter", "Says the new total", function () { ask("Take away from a counter", [variableField(), field("How much", "1")], function (v) { var n = named(v[0]); return n ? "{sub:" + n + (v[1].trim() === "1" ? "" : "|" + safe(v[1].trim())) + "}" : null; }); }],
          ["Show a variable", "A counter or saved words", function () { ask("Show a variable", [variableField(), field("If it is empty, say", "0")], function (v) { var n = named(v[0]); return n ? (v[1] ? "{or:{var:" + n + "}|" + safe(v[1]) + "}" : "{var:" + n + "}") : null; }); }],
          ["Save into a variable", "Keeps words, says nothing", function () { ask("Save into a variable", [variableField(), field("What to keep", "{arg}")], function (v) { var n = named(v[0]); return n ? "{set:" + n + "|" + safe(v[1]) + "}" : null; }); }],
          ["Empty a variable", "Back to nothing", function () { ask("Empty a variable", [variableField()], function (v) { var n = named(v[0]); return n ? "{reset:" + n + "}" : null; }); }]
        ];
        function tiles(list) { return el("div", { "class": "tiles parts" }, list.map(function (p) { return el("button", { type: "button", "class": "card", onclick: p[2] }, [el("strong", { text: p[0] }), el("span", { "class": "soft", text: p[1] })]); })); }
        var starts = el("div", { "class": "row tests" }, STARTS.map(function (s) {
          return button(s[0], function () {
            function use(reply) { box.value = reply; one.access.value = s[2]; whoRow.textContent = ""; whoRow.appendChild(choose(WHO, s[2], function (v) { one.access.value = v; }, "Who can use it")); changed(); }
            if (s[1].indexOf("NAME") === -1) return use(s[1]);
            ask(s[0], [variableField()], function (v) { var n = named(v[0]); if (!n) return null; use(s[1].split("NAME").join(n)); return s[1].split("NAME").join(n); }, "Use it");
          });
        }));
        var nameBox = text(one.name.value, "!command", { style: "width:180px", oninput: function () { one.name.value = nameBox.value; } });
        var whoRow = el("div", {}, [choose(WHO, one.access.value, function (v) { one.access.value = v; }, "Who can use it")]);
        var onTick = tick("Switched on", one.on.box.checked);
        onTick.box.addEventListener("change", function () { one.on.box.checked = onTick.box.checked; one.on.box.dispatchEvent(new Event("change")); });
        preview();
        return el("div", { "class": "card builder", style: "margin:6px 0 12px" }, [
          el("h3", { text: "1. The word people type" }), nameBox,
          el("h3", { text: "2. Who can use it" }), whoRow,
          el("h3", { text: "3. Wait between uses (moderators never wait)" }), choose(WAIT, one.cooldown.value, function (v) { one.cooldown.value = v; }, "Wait between uses"),
          el("h3", { text: "4. Start from an idea (replaces the reply)" }), starts,
          el("h3", { text: "5. What it says" }), box,
          el("p", { "class": "soft", style: "margin:6px 0", text: "Click anything below to put it in where your cursor is." }),
          el("strong", { text: "Details that fill themselves in" }), el("div", { "class": "tiles parts" }, d.blanks.map(function (b) { return el("button", { type: "button", "class": "card", onclick: function () { insert("{" + b[0] + "}"); } }, [el("strong", { text: "{" + b[0] + "}" }), el("span", { "class": "soft", text: b[1] })]); })),
          el("strong", { text: "Chance and choices" }), tiles(parts),
          el("strong", { text: "Counters and variables" }), tiles(kept), options(Object.keys(variables), "bot-variables"), form,
          el("h3", { text: "6. A sound to play (optional)" }), soundPicker(one),
          el("h3", { text: "7. What would be said" }), row([el("span", { text: "If" }), who, el("span", { text: "typed" }), typed]), said,
          el("p", { "class": "soft", text: "Trying it here changes no counter or variable." }),
          el("details", {}, [el("summary", { text: "Every part, and how it is written" }), el("table", {}, d.blanks.concat(d.functions).map(function (b) { return el("tr", {}, [el("td", {}, [el("code", { text: "{" + b[0] + "}" })]), el("td", { "class": "soft", text: b[1] })]); }))]),
          row([onTick.node, el("span", { "class": "grow" }), button("Save this command", function () { done(true); }, "primary"), button("Close", function () { done(false); })])
        ]);
      }

      // ---- commands, in their groups -----------------------------------------------------------------------------------
      var groups = {}, host = el("div"), search = el("input", { type: "search", placeholder: "Find a command", "aria-label": "Find a command", style: "width:100%" });
      function groupBox(name) {
        if (groups[name]) return groups[name];
        var summary = el("summary"), inside = el("div"), box = el("details", {}, [summary, inside]);
        box.open = name === "Your own";
        groups[name] = { box: box, inside: inside, label: function () { var mine = commands.filter(function (c) { return c.group === name; }); summary.textContent = name + " (" + mine.filter(function (c) { return c.on.box.checked; }).length + " of " + mine.length + " on)"; } };
        host.appendChild(box);
        return groups[name];
      }
      function addCommand(c, opened) {
        var one = { group: c.group || "Your own", name: text(c.name, "!command", { style: "width:130px" }), reply: text(c.reply, "What it says", { "class": "grow", maxlength: "450" }),
          access: el("select", { "aria-label": "Who may use it" }, d.access.map(function (a) { return el("option", { value: a, text: a, selected: a === c.access }); })),
          cooldown: number(c.cooldown === undefined ? 10 : c.cooldown, 0, 3600, "Seconds between uses"), cost: number(c.cost || 0, 0, 1000000000, "Loyalty points it costs"), how: howPicker(c.how || "say", "How it answers"), on: tick("On", c.on !== false),
          sound: el("input", { type: "hidden", value: c.sound || "" }), volume: el("input", { type: "hidden", value: String(c.volume === undefined ? 70 : c.volume) }) };
        var building = el("div"), used = d.counts[c.name];
        function openBuilder() {
          building.textContent = "";
          building.appendChild(builder(one, function (keep) { if (!keep) { building.textContent = ""; return; } save().then(function () { building.textContent = ""; return refreshVariables(); }).catch(ui.failed); }));
        }
        one.badge = el("span", { "class": "soft", title: "Plays a sound", text: c.sound ? "\u266a sound" : "" });
        var line = row([one.on.node, one.name, one.reply, one.badge, button("Build", function () { if (building.firstChild) building.textContent = ""; else openBuilder(); }), one.how, one.access, one.cooldown, one.cost,
          used ? button("Count " + used + ", start again", function (e) { api("chatbot/reset", { name: c.name }).then(function () { e.target.remove(); }).catch(ui.failed); }) : null,
          button("Remove", function () { commands.splice(commands.indexOf(one), 1); one.node.remove(); groupBox(one.group).label(); }, "danger")]);
        one.node = el("div", {}, [line, building]);
        commands.push(one);
        var g = groupBox(one.group);
        g.inside.appendChild(one.node);
        one.on.box.addEventListener("change", g.label);
        g.label();
        if (opened) { g.box.open = true; openBuilder(); building.scrollIntoView({ block: "start" }); }
      }
      search.addEventListener("input", function () {
        var term = search.value.trim().toLowerCase();
        commands.forEach(function (c) { c.node.hidden = !!term && (c.name.value + " " + c.reply.value).toLowerCase().indexOf(term) === -1; });
        Object.keys(groups).forEach(function (n) {
          var any = commands.some(function (c) { return c.group === n && !c.node.hidden; });
          groups[n].box.hidden = !!term && !any;
          if (term) groups[n].box.open = any;
        });
      });

      // ---- variables and counters ----------------------------------------------------------------------------------------
      var variableHost = el("div");
      function drawVariables() {
        variableHost.textContent = "";
        var names = Object.keys(variables).sort();
        if (!names.length) variableHost.appendChild(soft("None yet. One appears the first time a command adds to it or saves into it."));
        names.forEach(function (n) {
          var value = text(variables[n], "Value of " + n, { "class": "grow", maxlength: "200" });
          variableHost.appendChild(row([el("code", { text: n, style: "min-width:140px" }), value, button("Set", function () { change(n, value.value); }),
            button("Remove", function () { if (window.confirm("Remove " + n + "?")) change(n, ""); }, "danger")]));
        });
        var newName = text("", "New variable's name"), newValue = text("0", "Starting value", { style: "width:140px" });
        variableHost.appendChild(row([newName, newValue, button("Create", function () { change(newName.value.trim().toLowerCase(), newValue.value); })]));
      }
      function refreshVariables() { return api("chatbot").then(function (a) { variables = a.found.variables; drawVariables(); }); }
      function change(name, value) { api("chatbot/variable", { name: name, value: value }).then(refreshVariables).catch(ui.failed); }

      // ---- the quote book ------------------------------------------------------------------------------------------------
      var quoteHost = el("div"), quotes = d.quotes;
      function drawQuotes() {
        quoteHost.textContent = "";
        if (!quotes.length) quoteHost.appendChild(soft("Nothing in the book yet."));
        quotes.slice().reverse().slice(0, 200).forEach(function (q) {
          quoteHost.appendChild(row([el("code", { text: "#" + q.n }), el("span", { "class": "grow", text: q.text }), el("span", { "class": "soft", text: [q.game, new Date(q.at * 1000).toLocaleDateString()].filter(Boolean).join(", ") }),
            button("Remove", function () { if (window.confirm("Remove quote " + q.n + "? Those after it move down a number.")) quote({ remove: q.n }); }, "danger")]));
        });
        var fresh = text("", "A new quote", { "class": "grow", maxlength: "300" });
        quoteHost.appendChild(row([fresh, button("Add it", function () { if (fresh.value.trim()) quote({ add: fresh.value }); })]));
      }
      function quote(sent) { api("chatbot/quote", sent).then(function () { return api("chatbot"); }).then(function (a) { quotes = a.found.quotes; drawQuotes(); }).catch(ui.failed); }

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
      api("tally").then(drawTally).catch(ui.failed);

      // ---- loyalty points and reading aloud ------------------------------------------------------------------------------
      var pointsHost = el("div"), speechHost = el("div");
      function whole(box) { return parseInt(box.value, 10); }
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
      function drawSpeech(v) {
        speechHost.textContent = "";
        if (!v.voice) speechHost.appendChild(soft("This computer has no voice Stream Machine can use. On Linux, install espeak-ng."));
        var on = tick("Read viewers' messages aloud with alerts", v.on), bits = number(v.bits, 0, 1000000, "Fewest bits"), tips = number(v.tips, 0, 1000000, "Smallest tip");
        var subs = tick("Resub messages", v.subs), rewards = tick("Messages sent with channel point rewards", v.points), blocked = text(v.blocked, "Words that stop a message being read, with commas between", { "class": "grow" });
        speechHost.appendChild(on.node);
        speechHost.appendChild(row([el("span", { text: "Cheers from" }), bits, el("span", { text: "bits, and tips from" }), tips]));
        speechHost.appendChild(subs.node); speechHost.appendChild(rewards.node); speechHost.appendChild(row([blocked]));
        function keep() { return api("speech", { on: on.box.checked, bits: whole(bits), tips: whole(tips), subs: subs.box.checked, points: rewards.box.checked, blocked: blocked.value }); }
        var sample = text("Alice says: what a lovely stream", "Something to hear", { "class": "grow" });
        speechHost.appendChild(row([button("Save reading aloud", function () { keep().then(function (r) { ui.toast("Saved."); drawSpeech(r); }).catch(ui.failed); })]));
        speechHost.appendChild(row([sample, button("Hear it here", function () { api("speech/try", { words: sample.value }).then(function (r) { return new Audio(r.url).play(); }).catch(ui.failed); })]));
        if (v.problem) speechHost.appendChild(el("p", { style: "color:var(--bad)", text: v.problem }));
      }
      api("points").then(drawPoints).catch(ui.failed);
      api("speech").then(drawSpeech).catch(ui.failed);

      // ---- timed messages and shoutouts --------------------------------------------------------------------------------
      var timerHost = el("div");
      function addTimer(t) {
        var one = { text: text(t.text, "What it says", { "class": "grow", maxlength: "450" }), minutes: number(t.minutes || 20, 5, 720, "Every so many minutes"),
          lines: number(t.lines === undefined ? 5 : t.lines, 0, 1000, "Chat messages needed since last time"), on: tick("On", t.on !== false) };
        one.node = row([one.text, el("span", { text: "every" }), one.minutes, el("span", { text: "min, after" }), one.lines, el("span", { text: "chat lines" }), one.on.node,
          button("Remove", function () { timers.splice(timers.indexOf(one), 1); one.node.remove(); }, "danger")]);
        timers.push(one); timerHost.appendChild(one.node);
      }
      var running = tick("The chat bot is running (the dock can start and stop it too)", d.on);
      running.box.addEventListener("change", function () { api("control/chatbot", { on: running.box.checked }).then(function () { ui.toast("Saved."); }).catch(ui.failed); });
      var live = tick("Only while the stream is live", s.liveOnly);
      var raid = tick("Shout out raiders", s.shoutout.raid), so = tick("Let moderators type !so @name", s.shoutout.command);
      var fewest = number(s.shoutout.minViewers, 0, 100000, "Fewest raiders");
      var first = tick("Shout out these people with their first message of a stream", s.shoutout.first);
      var arrivals = el("textarea", { rows: "3", style: "width:100%", "aria-label": "Twitch names to shout out as they arrive", placeholder: "Twitch names, with spaces, commas or new lines between" });
      arrivals.value = (s.shoutout.people || []).join(", ");
      var gameWords = text(s.shoutout.message, "When they were playing a game", { "class": "grow", maxlength: "450" });
      var noWords = text(s.shoutout.noGame, "When there is no category", { "class": "grow", maxlength: "450" });
      var categoryHost = el("div"), categories = [];
      function addCategory(c) {
        var one = { category: text(c.category, "Category, as Twitch names it", { style: "width:230px", maxlength: "100" }), message: text(c.message, "What to say", { "class": "grow", maxlength: "450" }) };
        one.node = row([one.category, one.message, button("Try", function () { tryIt(one.category.value.split(";")[0].trim()); }),
          button("Remove", function () { categories.splice(categories.indexOf(one), 1); one.node.remove(); }, "danger")]);
        categories.push(one); categoryHost.appendChild(one.node);
      }
      function shoutWords() { return { message: gameWords.value, noGame: noWords.value, categories: categories.map(function (c) { return { category: c.category.value, message: c.message.value }; }) }; }
      var tryName = text("", "A channel name (optional)", { style: "width:200px" }), tryGame = text("Stardew Valley", "A category to pretend", { style: "width:220px", list: "shout-categories" });
      var tried = el("p", { style: "font-weight:700" });
      function tryIt(game, login) {
        api("chatbot/shoutout", { shoutout: shoutWords(), game: game, login: login === undefined ? tryName.value : login }).then(function (r) {
          tried.textContent = (r.real ? "For their last category, " + (r.game || "none") + ": " : "") + (r.said || "(nothing would be announced)");
        }).catch(function (e) { tried.textContent = e.message; });
      }

      function everything() {
        return { commands: commands.map(function (c) { return { name: c.name.value, reply: c.reply.value, sound: c.sound.value, volume: parseInt(c.volume.value, 10), access: c.access.value, how: c.how.value, cooldown: parseInt(c.cooldown.value, 10), cost: parseInt(c.cost.value, 10) || 0, on: c.on.box.checked, group: c.group }; }),
          timers: timers.map(function (t) { return { text: t.text.value, minutes: parseInt(t.minutes.value, 10), lines: parseInt(t.lines.value, 10), on: t.on.box.checked }; }),
          liveOnly: live.box.checked, builtinHow: builtin.value,
          shoutout: Object.assign({ raid: raid.box.checked, command: so.box.checked, minViewers: parseInt(fewest.value, 10), first: first.box.checked, people: arrivals.value }, shoutWords()) };
      }
      function save() { return api("chatbot", everything()).then(function () { ui.toast("Saved."); }); }

      if (d.problem) view.appendChild(el("p", { style: "color:var(--bad)", text: d.problem }));
      view.appendChild(running.node);
      view.appendChild(row([button("Save the chat bot", function () { save().catch(ui.failed); }, "primary")]));
      view.appendChild(card("Commands", [soft("Say puts it in chat. Mention puts the asker's name on the front. Reply answers their message. Whisper sends it to them alone, which Twitch only allows from an account with a verified phone number, and limits."),
        row([el("span", { text: "The app's own commands, such as !points, !subs and !watchtime, answer with" }), builtin]), search, host, row([button("Build a new command", function () { addCommand({ name: "!", reply: "", group: "Your own" }, true); }, "primary"),
        button("Bring back ready-made ones", function () {
          save().then(function () { return api("chatbot/stock", {}); }).then(function (r) { ui.toast(r.added ? "Added " + r.added + "." : "They are all there already."); if (r.added) ui.go("chatbot"); }).catch(ui.failed);
        })])]));
      view.appendChild(card("Variables and counters", [soft("Shared by every command: {add:deaths} in one and {var:deaths} in another speak of the same number."), variableHost]));
      drawVariables();
      view.appendChild(card("Quote book", [soft("!quote says one at random, by number or by a word in it. Moderators add with !addquote and remove with !delquote."), quoteHost]));
      drawQuotes();
      view.appendChild(card("Subs and bits", [soft("Counted from now on, for each person: !subs, !bits or !watchtime for your own, with a name for somebody else's, and !topsubs or !topbits for the top ten. A sub counts for whoever paid for it. Watch time counts while you are live, for whoever is in chat."), tallyHost]));
      view.appendChild(card("Loyalty points", [soft("Kept on this computer. In chat: !points, !top, !givepoints name 50, and for moderators !addpoints name 50. Give a command a cost in its row above."), pointsHost]));
      view.appendChild(card("Reading messages aloud", [soft("Your computer's own voice reads them through the Alert Box, so nothing is sent anywhere. Skipping an alert stops the voice."), speechHost]));
      view.appendChild(card("Timed messages", [live.node, timerHost, row([button("Add a timed message", function () { addTimer({}); })])]));
      view.appendChild(card("Shoutouts", [raid.node, row([el("span", { text: "With at least" }), fewest, el("span", { text: "viewers" })]), so.node,
        first.node, arrivals, soft("The same shoutout raiders get, once a stream each, while you are live and the chat bot is running. Somebody who has already had one, by raiding in, !so or a walk-on, is not given it again."),
        soft("A shoutout posts your message as an announcement and gives Twitch's own /shoutout as well. When Twitch will not give that one, such as while you are offline or too soon after another, the announcement is made on its own."),
        soft("What it says depends on what they were last doing. Write {name}, {login}, {game}, {title} or {viewers}, and any part from the command builder, such as {random:a|b}."),
        el("h3", { text: "When they were playing a game" }), row([gameWords, button("Try", function () { tryIt("Stardew Valley"); })]),
        el("h3", { text: "Categories that are not games" }), soft("Matched on the category's name. Put several for one message with semicolons between."), categoryHost,
        row([button("Add a category", function () { addCategory({ category: "", message: "" }); })]),
        el("h3", { text: "When there is no category" }), row([noWords, button("Try", function () { tryIt("", ""); })]),
        el("h3", { text: "Try it, without sending anything" }),
        row([tryName, el("span", { text: "their last category, or pretend:" }), tryGame, el("datalist", { id: "shout-categories" }), button("Try", function () { tryIt(tryName.value.trim() ? "" : tryGame.value); }, "primary")]), tried]));
      s.shoutout.categories.forEach(addCategory);
      view.appendChild(row([button("Save the chat bot", function () { save().catch(ui.failed); }, "primary")]));
      s.commands.forEach(function (c) { addCommand(c); }); s.timers.forEach(addTimer);
    }).catch(ui.failed);
  }

  window.StreamViews.chatbot = chatbot;
}());
