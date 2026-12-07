/* Copyright (c) 2026 Jordan Lee (https://ko-fi.com/journeyingjordan). Released under the MIT licence: this notice must be kept in copies and substantial portions of the code. See LICENSE. */
/* The Commands page: everything chat can type that would be answered right now, and what is quiet and why. */
(function () {
  "use strict";

  function commands(ui) {
    var el = ui.el, button = ui.button, api = ui.api, view = ui.view;
    var find = el("input", { type: "search", placeholder: "Find a command or overlay", "aria-label": "Find a command or overlay", style: "width:100%;max-width:420px", oninput: function () { draw(); } });
    var host = el("div"), found = null;

    view.appendChild(el("h2", { text: "Commands" }));
    view.appendChild(el("p", { "class": "soft", text: "What would be answered in chat right now. Press one to copy it. Words in <angle brackets> are yours to fill in, and those in [square ones] can be left off. A dot marks the ones viewers can use too." }));
    view.appendChild(el("div", { "class": "row" }, [find, button("Refresh", load)]));
    view.appendChild(host);

    function copy(text) {
      if (!navigator.clipboard) return ui.toast("This window cannot copy for you.", true);
      navigator.clipboard.writeText(text).then(function () { ui.toast("Copied " + text); }).catch(ui.failed);
    }
    function chip(c) {
      var about = [c.does, c["for"] && "For: " + c["for"], c.anyone && "Viewers can use this"].filter(Boolean).join("\n");
      return el("button", { type: "button", title: about || "Press to copy", style: "font-family:monospace", onclick: function () { copy(c.type); } },
        [el("span", { text: (c.anyone ? "• " : "") + c.type })]);
    }
    function draw() {
      if (!found) return;
      var term = find.value.trim().toLowerCase();
      host.textContent = "";
      if (!found.connected) host.appendChild(el("p", { style: "color:var(--bad)", text: "Stream Machine is not connected to Twitch chat, so none of these are being heard at the moment. See Connections." }));
      var shown = 0;
      found.groups.forEach(function (g) {
        var whole = !term || g.title.toLowerCase().indexOf(term) !== -1;
        var some = g.commands.filter(function (c) { return whole || (c.type + " " + (c.does || "")).toLowerCase().indexOf(term) !== -1; });
        if (!some.length) return;
        shown += 1;
        host.appendChild(el("div", { "class": "card", style: "margin-top:12px" }, [
          el("h2", { text: g.title }), g.who ? el("p", { "class": "soft", text: g.who + (some.some(function (c) { return c.anyone; }) ? ", and viewers for those with a dot" : "") }) : null,
          el("div", { "class": "row tests" }, some.map(chip))]));
      });
      if (!shown) host.appendChild(el("p", { "class": "soft", text: term ? "No command matches that." : "Nothing is answering at the moment." }));
      if (found.idle.length) host.appendChild(el("details", { style: "margin-top:16px" }, [el("summary", { text: "Not answering at the moment (" + found.idle.length + ")" })].concat(found.idle.map(function (i) {
        return el("p", { "class": "soft", text: i.title + ": " + i.why });
      }))));
    }
    function load() { api("commands").then(function (answer) { found = answer.found || answer; draw(); }).catch(ui.failed); }
    load();
  }

  window.StreamViews.commands = commands;
}());
