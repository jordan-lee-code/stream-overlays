/* Copyright (c) 2026 Jordan Lee (https://ko-fi.com/journeyingjordan). Released under the MIT licence: this notice must be kept in copies and substantial portions of the code. See LICENSE. */
/* The Tags page: the stream tags each category gets, and the list that random ones are drawn from. */
(function () {
  "use strict";

  function tags(ui) {
    var el = ui.el, button = ui.button, api = ui.api, view = ui.view;
    var host = el("div");
    function soft(text) { return el("p", { "class": "soft", text: text }); }
    function row(kids) { return el("div", { "class": "row", style: "margin-top:6px" }, kids); }
    function card(kids) { return el("div", { "class": "card", style: "margin-top:12px" }, kids); }
    function tick(checked, label, change) {
      var box = el("input", { type: "checkbox", onchange: function () { change(box.checked); } });
      box.checked = checked;
      return el("label", {}, [box, document.createTextNode(" " + label)]);
    }
    function send(sent, words) {
      return api("tags", sent).then(function (d) { if (words) ui.toast(words); draw(d); }).catch(ui.failed);
    }

    view.appendChild(el("h2", { text: "Tags" }));
    view.appendChild(soft("Give a category its tags, and they go on your channel when you change to it, from here, the dock or Twitch itself. They replace the tags you had. Twitch allows 10, each up to 25 letters and numbers, so “cozy gaming” becomes CozyGaming."));
    view.appendChild(host);

    function category(one, most) {
      var field = el("input", { type: "text", "class": "grow", value: one.tags.join(", "), placeholder: "Tags, separated by commas", "aria-label": "Tags for " + one.name });
      var random = one.random;
      function keep(words) { return send({ category: { id: one.id, name: one.name, tags: field.value, random: random } }, words); }
      return card([el("strong", { text: one.name }), row([field]),
        row([tick(one.random, "Top up to " + most + " with tags from the random list", function (on) { random = on; keep("Saved."); }),
          el("span", { "class": "grow" }),
          button("Save", function () { keep("Saved."); }, "primary"),
          button("Use now", function () { keep().then(function () { return api("tags/apply", { id: one.id }); }).then(function (d) { if (d) { ui.toast(d.said || "There are no tags to give."); draw(d); } }).catch(ui.failed); }),
          button("Remove", function () { if (window.confirm("Remove the tags kept for " + one.name + "?")) send({ remove: one.id }); }, "danger")])]);
    }

    function adder(d) {
      var search = el("input", { type: "text", "class": "grow", placeholder: "Find a category", "aria-label": "Find a category" });
      var found = el("div", { "class": "row", style: "margin-top:6px;flex-wrap:wrap" });
      var taken = d.categories.map(function (c) { return c.id; });
      function offer(rows) {
        found.textContent = "";
        rows.filter(function (c) { return taken.indexOf(c.id) === -1; }).forEach(function (c) {
          found.appendChild(button("Add " + c.name, function () { send({ category: { id: c.id, name: c.name, tags: [], random: false } }); }));
        });
      }
      function look() { if (search.value.trim()) api("stream/categories", { query: search.value }).then(function (r) { offer(r.found); }).catch(ui.failed); }
      search.addEventListener("keydown", function (e) { if (e.key === "Enter") look(); });
      offer(d.recent.slice(0, 8));
      return card([el("strong", { text: "Add a category" }), row([search, button("Find", look)]), found]);
    }

    function draw(d) {
      host.textContent = "";
      if (d.problem) host.appendChild(el("div", { "class": "card" }, [el("p", { text: d.problem })]));
      host.appendChild(row([tick(d.on, "Change my tags when the category changes", function (on) { send({ on: on }, "Saved."); })]));
      var pool = el("textarea", { rows: "5", style: "width:100%", "aria-label": "Random tags", placeholder: "One on each line, or separated by commas" });
      pool.value = d.pool.join("\n");
      host.appendChild(card([el("strong", { text: "Random tags" }), soft("Categories with the box ticked are topped up from these, picked afresh each time."), pool,
        row([el("span", { "class": "grow" }), button("Save the list", function () { send({ pool: pool.value }, "Saved."); }, "primary")])]));
      d.categories.forEach(function (one) { host.appendChild(category(one, d.most)); });
      host.appendChild(adder(d));
    }
    api("tags").then(draw).catch(ui.failed);
  }

  window.StreamViews.tags = tags;
}());
