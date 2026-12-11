/* Copyright (c) 2026 Jordan Lee (https://ko-fi.com/journeyingjordan). Released under the MIT licence: this notice must be kept in copies and substantial portions of the code. See LICENSE. */
/* The Quote book page: the things said on stream, who said them, and adding or removing one by hand. */
(function () {
  "use strict";

  function quotebook(ui) {
    var el = ui.el, button = ui.button, api = ui.api, view = ui.view;
    function soft(text) { return el("p", { "class": "soft", text: text }); }
    function row(kids) { return el("div", { "class": "row", style: "margin-top:6px" }, kids); }
    function text(value, label, more) { return el("input", Object.assign({ type: "text", value: value || "", "aria-label": label, placeholder: label }, more || {})); }
    var host = el("div");

    view.appendChild(el("h2", { text: "Quote book" }));
    view.appendChild(soft('!quote says one at random, by number, by a word in it, or by @name for something that person said. You and your moderators add with !quote add "Hello there" - @name and remove with !quote remove 3. The chat bot needs to be running.'));
    view.appendChild(host);

    function draw(quotes) {
      host.textContent = "";
      var fresh = text("", "A new quote", { "class": "grow", maxlength: "300" }), by = text("", "Who said it (Twitch name)", { style: "width:220px", maxlength: "26" });
      var list = el("div", {}, quotes.slice().reverse().slice(0, 200).map(function (q) {
        return row([el("code", { text: "#" + q.n }), el("span", { "class": "grow", text: q.text }),
          q.by ? el("a", { href: "https://www.twitch.tv/" + encodeURIComponent(q.by.login), target: "_blank", rel: "noopener noreferrer", text: "@" + q.by.name }) : null,
          el("span", { "class": "soft", text: [q.game, new Date(q.at * 1000).toLocaleDateString()].filter(Boolean).join(", ") }),
          button("Remove", function () { if (window.confirm("Remove quote " + q.n + "? Those after it move down a number.")) change({ remove: q.n }); }, "danger")]);
      }));
      host.appendChild(el("div", { "class": "card" }, [row([fresh, by, button("Add it", function () { if (fresh.value.trim()) change({ add: fresh.value, by: by.value }); }, "primary")])]));
      host.appendChild(el("div", { "class": "card", style: "margin-top:12px" }, [quotes.length ? list : soft("Nothing in the book yet.")]));
    }
    function load() { return api("chatbot").then(function (answer) { draw(answer.found.quotes); }); }
    function change(sent) { api("chatbot/quote", sent).then(load).catch(ui.failed); }
    load().catch(ui.failed);
  }

  window.StreamViews.quotebook = quotebook;
}());
