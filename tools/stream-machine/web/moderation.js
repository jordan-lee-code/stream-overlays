/* Copyright (c) 2026 Jordan Lee (https://ko-fi.com/journeyingjordan). Released under the MIT licence: this notice must be kept in copies and substantial portions of the code. See LICENSE. */
/* Chat protection: which messages are removed, who is left alone, what was taken down lately, and chat's own modes. Names and
 * messages are only ever put on the page as text. */
(function () {
  "use strict";

  function moderation(ui) {
    var el = ui.el, button = ui.button, view = ui.view, api = ui.api;
    function card(title, kids) { return el("div", { "class": "card", style: "margin-top:12px" }, [el("h2", { text: title })].concat(kids)); }
    function soft(text) { return el("p", { "class": "soft", text: text }); }
    function row(kids) { return el("div", { "class": "row", style: "margin-top:6px" }, kids); }
    function tick(label, on) { var box = el("input", { type: "checkbox", checked: on }); return { box: box, node: el("label", { "class": "row", style: "margin-top:6px" }, [box, el("span", { text: label })]) }; }
    function number(value, low, high, label) { return el("input", { type: "number", value: value, min: low, max: high, "aria-label": label, style: "width:90px" }); }
    var MODES = [["slow", "Slow mode"], ["followers", "Followers only"], ["subscribers", "Subscribers only"], ["emotes", "Emotes only"], ["unique", "Unique messages"], ["shield", "Shield mode"]];

    view.appendChild(el("h2", { text: "Chat protection" }));
    view.appendChild(soft("Messages that break a rule are removed. You and your moderators are never touched."));
    var rules = el("div"), modes = el("div"), removed = el("div");
    view.appendChild(card("Rules", [rules]));
    view.appendChild(card("Chat modes", [modes]));
    view.appendChild(card("Removed lately", [removed]));

    function drawRemoved(d) {
      removed.textContent = "";
      if (d.problem) removed.appendChild(el("p", { style: "color:var(--bad)", text: d.problem }));
      if (!d.removed.length) return removed.appendChild(soft("Nothing since the app was opened."));
      d.removed.forEach(function (r) { removed.appendChild(row([el("strong", { text: r.name }), el("span", { "class": "grow", text: r.text }), el("span", { "class": "soft", text: r.why + (r.timedOut ? ", timed out" : "") })])); });
    }
    function drawRules(d) {
      var s = d.settings;
      rules.textContent = "";
      var on = tick("Protect my chat", s.on), links = tick("Remove links", s.links), allowed = el("input", { type: "text", "class": "grow", value: s.allowed, "aria-label": "Sites that are fine, separated by commas" });
      var caps = tick("Remove messages that are mostly capitals", s.caps), share = number(s.capsPercent, 40, 100, "Percent in capitals"), length = number(s.capsLength, 5, 500, "Letters before it counts");
      var repeats = tick("Remove long runs of one character", s.repeats), count = number(s.repeatCount, 5, 100, "Repeats allowed");
      var words = el("textarea", { rows: "4", style: "width:100%", value: s.words, "aria-label": "Words and phrases that are not welcome, one a line" });
      var vips = tick("Leave VIPs alone", s.vips), subs = tick("Leave subscribers alone", s.subs), warn = tick("Say why, in chat", s.warn);
      var strikes = number(s.strikes, 0, 20, "Removals before a time out"), timeout = number(s.timeout, 1, 86400, "Seconds of time out");
      [on.node, links.node, row([el("span", { text: "Sites that are fine" }), allowed]), soft("A moderator can type !permit name to let someone post a link for 90 seconds."),
        caps.node, row([el("span", { text: "When" }), share, el("span", { text: "percent are capitals, with at least" }), length, el("span", { text: "letters" })]),
        repeats.node, row([el("span", { text: "More than" }), count, el("span", { text: "of the same in a row" })]),
        el("h3", { text: "Words and phrases that are not welcome" }), words, soft("One a line. Only whole words are matched, so a short one will not catch a longer word it happens to sit inside."),
        el("h3", { text: "Who and what next" }), vips.node, subs.node, warn.node,
        row([el("span", { text: "After" }), strikes, el("span", { text: "removals in ten minutes (0 for never), time them out for" }), timeout, el("span", { text: "seconds" })]),
        row([button("Save the rules", function () {
          api("moderation", { on: on.box.checked, links: links.box.checked, allowed: allowed.value, caps: caps.box.checked, capsPercent: parseInt(share.value, 10), capsLength: parseInt(length.value, 10),
            repeats: repeats.box.checked, repeatCount: parseInt(count.value, 10), words: words.value, vips: vips.box.checked, subs: subs.box.checked, warn: warn.box.checked,
            strikes: parseInt(strikes.value, 10), timeout: parseInt(timeout.value, 10) }).then(function (r) { ui.toast("Saved."); drawRules(r); drawRemoved(r); }).catch(ui.failed);
        }, "primary")])].forEach(function (n) { rules.appendChild(n); });
    }
    function drawModes(found, trouble) {
      modes.textContent = "";
      if (trouble) return modes.appendChild(soft(trouble));
      var grid = el("div", { "class": "bigs" });
      MODES.forEach(function (m) {
        var is = !!found[m[0]];
        grid.appendChild(el("button", { type: "button", "class": "big", "aria-pressed": String(is), onclick: function () {
          if (m[0] === "shield" && !is && !window.confirm("Switch Shield Mode on? Twitch applies your strictest settings at once.")) return;
          api("stream/chat", { mode: m[0], on: !is }).then(function (r) { ui.toast(r.said); drawModes(r.modes); }).catch(ui.failed);
        } }, [el("strong", { text: m[1] }), el("span", { "class": "soft", text: is ? "On" : "Off" })]));
      });
      modes.appendChild(grid);
      modes.appendChild(row([button("Clear chat", function () { if (window.confirm("Clear every message from chat?")) api("stream/clear", {}).then(function (r) { ui.toast(r.said); }).catch(ui.failed); }, "danger")]));
    }
    api("moderation").then(function (d) { drawRules(d); drawRemoved(d); }).catch(ui.failed);
    api("stream/chat").then(function (d) { drawModes(d.modes); }).catch(function (e) { drawModes({}, e.message); });
    (function poll() { setTimeout(function () { if (!removed.isConnected) return; api("moderation").then(drawRemoved, function () {}).then(poll); }, 4000); }());
  }
  window.StreamViews = window.StreamViews || {};
  window.StreamViews.moderation = moderation;
}());
