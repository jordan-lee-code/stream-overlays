/* Copyright (c) 2026 Jordan Lee (https://ko-fi.com/journeyingjordan). Released under the MIT licence: this notice must be kept in copies and substantial portions of the code. See LICENSE. */
/* The Shortcuts page: a key for each thing, and an address a Stream Deck button can call. */
(function () {
  "use strict";
  var NAMES = { " ": "space", ArrowLeft: "left", ArrowRight: "right", ArrowUp: "up", ArrowDown: "down", PageUp: "pageup", PageDown: "pagedown", Insert: "insert", Delete: "delete", Home: "home", End: "end" };

  // The combination a key press stands for, or nothing while only Ctrl and the like are down.
  function combo(e) {
    var key = /^Key[A-Z]$/.test(e.code) ? e.code.slice(3).toLowerCase() : /^Digit\d$/.test(e.code) ? e.code.slice(5) : /^Numpad\d$/.test(e.code) ? "numpad" + e.code.slice(6)
      : /^F\d{1,2}$/.test(e.key) ? e.key.toLowerCase() : NAMES[e.key];
    if (!key) return "";
    return [e.ctrlKey ? "ctrl" : "", e.altKey ? "alt" : "", e.shiftKey ? "shift" : "", e.metaKey ? "super" : "", key].filter(Boolean).join("+");
  }

  function shortcuts(ui) {
    var el = ui.el, button = ui.button, api = ui.api, view = ui.view;
    function soft(text) { return el("p", { "class": "soft", text: text }); }
    view.appendChild(el("h2", { text: "Shortcuts" }));
    view.appendChild(soft("Do things without coming back to the dashboard: with a key while your game has the keyboard, or from a Stream Deck button."));
    var host = el("div");
    view.appendChild(host);
    function draw(d) {
      host.textContent = "";
      var boxes = {};
      host.appendChild(el("div", { "class": "card", style: "margin-top:12px" }, [el("h2", { text: "On a Stream Deck" }),
        soft("Add the Website action to a button, paste one of the addresses below, and tick GET request in background. Keep the addresses to yourself: anyone on this computer with one can press that button.")]));
      var keys = el("div", { "class": "card", style: "margin-top:12px" }, [el("h2", { text: "Keys and addresses" }),
        soft(d.everywhere ? "Click a box and press the keys you want. They work while any program has the keyboard. Escape or Backspace clears one."
          : "This system does not let an app listen for keys everywhere. Make a shortcut in your system's own settings that runs: curl -s followed by the address.")]);
      d.actions.forEach(function (a) {
        var box = el("input", { type: "text", value: d.keys[a.id] || "", readonly: "readonly", placeholder: "No key", "aria-label": "Key for " + a.label, style: "width:180px", disabled: !d.everywhere });
        box.addEventListener("keydown", function (e) {
          if (e.key === "Tab") return;
          e.preventDefault();
          if (e.key === "Escape" || e.key === "Backspace") { box.value = ""; return; }
          var found = combo(e);
          if (found) box.value = found;
        });
        boxes[a.id] = box;
        keys.appendChild(el("div", { "class": "row", style: "margin-top:6px" }, [el("span", { "class": "grow", text: a.label }), box,
          d.failed.indexOf(a.id) >= 0 ? el("span", { style: "color:var(--bad)", text: "That key could not be taken: another program has it, or your keyboard has none" }) : null,
          button("Copy address", function () { ui.copyText(a.url); })]));
      });
      if (d.problem) keys.appendChild(el("p", { style: "color:var(--bad)", text: d.problem }));
      if (d.everywhere) keys.appendChild(el("div", { "class": "row", style: "margin-top:10px" }, [button("Save the keys", function () {
        var sent = {};
        Object.keys(boxes).forEach(function (id) { if (boxes[id].value) sent[id] = boxes[id].value; });
        api("shortcuts", { keys: sent }).then(function () { ui.toast("Saved."); window.setTimeout(load, 800); }).catch(ui.failed);
      }, "primary")]));
      host.appendChild(keys);
    }
    function load() { api("shortcuts").then(draw).catch(ui.failed); }
    load();
  }
  window.StreamViews = window.StreamViews || {};
  window.StreamViews.shortcuts = shortcuts;
}());
