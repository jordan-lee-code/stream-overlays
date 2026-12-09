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
      songKeys();
    }
    // Saves a file the app makes, as the page's other downloads do.
    function download(path) {
      var link = el("a", { href: path, download: "" });
      document.body.appendChild(link);
      link.click();
      link.remove();
    }
    // The Stream Deck keys: one for nearly everything the app can do, drawn in the colours of an overlay theme.
    function songKeys() {
      api("deck").then(function (d) { drawDeck(d); }).catch(function () { /* nothing to offer */ });
    }
    function drawDeck(d) {
      var old = host.querySelector(".deck-card");
      var card = el("div", { "class": "card deck-card", style: "margin-top:12px" }, [el("h2", { text: "Stream Deck keys" }),
        soft("A key for nearly everything here: alerts, clips, the song, scene moves, camera spots, swipes and your sounds. They are drawn in the colours of one of your overlay themes, so the deck looks like the stream.")]);
      var settings = d.settings;
      function field(label, node) { return el("label", { style: "display:flex;gap:6px;align-items:center" }, [el("span", { text: label }), node]); }
      var theme = el("select", { "aria-label": "Overlay theme for the keys" }, [el("option", { value: "", text: "The app's own colours" })].concat(
        d.themes.map(function (name) { return el("option", { value: name, text: name }); })));
      theme.value = settings.theme;
      var shape = el("select", { "aria-label": "Key shape" }, d.shapes.map(function (name) { return el("option", { value: name, text: name }); }));
      shape.value = settings.shape;
      var groups = el("input", { type: "checkbox" });
      groups.checked = settings.groups;
      var labels = el("input", { type: "checkbox" });
      labels.checked = settings.labels;
      function save() {
        api("deck", { theme: theme.value, shape: shape.value, groups: groups.checked, labels: labels.checked }).then(drawDeck).catch(ui.failed);
      }
      [theme, shape, groups, labels].forEach(function (node) { node.addEventListener("change", save); });
      card.appendChild(el("div", { "class": "row", style: "margin-top:8px;flex-wrap:wrap;gap:14px" }, [field("Theme", theme), field("Shape", shape),
        field("A colour for each kind of key", groups), field("Names on the keys", labels)]));
      card.appendChild(soft("A theme that only picks a style preset, and names no colours of its own, gives the app's colours instead."));
      card.appendChild(el("div", { "class": "row", style: "margin-top:10px;flex-wrap:wrap" }, [
        button("Make the Stream Deck plugin", function () { download("/deck/plugin"); }, "primary"),
        button("Save the button pictures", function () { download("/deck/pictures"); })]));
      card.appendChild(soft("Open the plugin file on the computer that has the Stream Deck, and every key appears under Stream Machine. It carries this app's address and secret, so it only works on this computer. Your scene moves and sounds appear on numbered Scene move and Sound keys that the app fills in as you add them, and a new theme repaints the keys, so the plugin does not need making again. The pictures and addresses below are for keys made by hand with a Website action."));
      if (d.song && d.waiting) card.appendChild(el("p", { style: "color:var(--warn)", text: "Spotify has the bot waiting, so the music keys do nothing until it is over." }));
      else if (d.song && !d.running) card.appendChild(soft("The song bot is not running at the moment, so the music keys will say so until it is."));
      // Which keys show, what each is called and the order, for the dock, the plugin and the pictures alike.
      function keep(list) {
        var label = {};
        list.forEach(function (k) { if (k.label !== k.auto) label[k.id] = k.label; });
        api("deck", { buttons: { order: list.map(function (k) { return k.id; }), hide: list.filter(function (k) { return k.hidden; }).map(function (k) { return k.id; }), label: label } })
          .then(drawDeck).catch(ui.failed);
      }
      d.groups.forEach(function (group) {
        var mine = d.keys.filter(function (k) { return k.group === group.id; });
        if (!mine.length) return;
        card.appendChild(el("h3", { text: group.name }));
        var grid = el("div", { style: "display:flex;flex-wrap:wrap;gap:12px;margin-top:6px" });
        mine.forEach(function (k, at) {
          function move(by) {
            var list = d.keys.slice(), from = list.indexOf(k), to = list.indexOf(mine[at + by]);
            list.splice(from, 1); list.splice(to, 0, k);
            keep(list);
          }
          var name = el("input", { type: "text", value: k.label, maxlength: "14", "aria-label": "Name for " + k.title, style: "width:96px" });
          name.addEventListener("change", function () { k.label = name.value.trim() || k.auto; keep(d.keys); });
          var show = el("input", { type: "checkbox", checked: !k.hidden, "aria-label": "Show " + k.title });
          show.addEventListener("change", function () { k.hidden = !show.checked; keep(d.keys); });
          var left = button("\u25C0", function () { move(-1); }), right = button("\u25B6", function () { move(1); });
          left.disabled = at === 0; right.disabled = at === mine.length - 1;
          left.setAttribute("aria-label", "Earlier"); right.setAttribute("aria-label", "Later");
          grid.appendChild(el("div", { style: "width:120px;text-align:center" + (k.hidden ? ";opacity:.45" : "") }, [
            el("img", { src: "/deck/icon/" + encodeURIComponent(k.slug) + ".png?" + Date.now(), width: "72", height: "72", alt: k.title, title: k.title }),
            el("div", { "class": "soft", style: "font-size:12px", text: k.title }), name,
            el("label", { "class": "row", style: "justify-content:center" }, [show, el("span", { text: "Show" })]),
            el("div", { "class": "row", style: "justify-content:center" }, [left, right]),
            button("Copy address", function () { ui.copyText(k.address); })]));
        });
        card.appendChild(grid);
      });
      if (old) old.replaceWith(card); else host.insertBefore(card, host.children[1] || null);
    }
    function load() { api("shortcuts").then(draw).catch(ui.failed); }
    load();
  }
  window.StreamViews = window.StreamViews || {};
  window.StreamViews.shortcuts = shortcuts;
}());
