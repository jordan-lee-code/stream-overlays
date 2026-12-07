/* Local stand-in for StreamElements. Loads the widget files, mocks SE_API.store on
   localStorage, and lets you fire the same events StreamElements would send. */
(function () {
  "use strict";
  var CFG = {
  "title": "Chat Feed Overlay",
  "hint": "Type a real Twitch login below to see their actual profile picture and pronouns. The buttons use made up names, so they show initials.",
  "store": "chatfeed",
  "storeKey": "chatfeed_v1",
  "timeMachine": true,
  "chatter": {
    "hint": "A login is looked up on decapi.me for the picture and on pronouns.alejo.io for pronouns, just as it is on stream. Try your own.",
    "login": "twitch",
    "text": "Hello from the harness"
  },
  "sections": [
    {
      "title": "Example messages",
      "hint": "Each uses a made up name, so there is no picture or pronoun to find. Use Show example messages under Manual controls to see pronouns.",
      "buttons": [
        {
          "label": "Short message",
          "kind": "message",
          "message": {
            "nick": "demo_{who}",
            "name": "{who}",
            "text": "Hello everyone",
            "color": "#FF7BAC"
          }
        },
        {
          "label": "With an emote",
          "kind": "message",
          "message": {
            "nick": "demo_{who}",
            "name": "{who}",
            "text": "that was great Kappa",
            "color": "#5BC0FF",
            "emotes": [
              {
                "type": "twitch",
                "name": "Kappa",
                "id": "25",
                "start": 15,
                "end": 19,
                "urls": {
                  "1": "https://static-cdn.jtvnw.net/emoticons/v2/25/default/dark/1.0",
                  "2": "https://static-cdn.jtvnw.net/emoticons/v2/25/default/dark/2.0",
                  "4": "https://static-cdn.jtvnw.net/emoticons/v2/25/default/dark/3.0"
                }
              }
            ]
          }
        },
        {
          "label": "Moderator",
          "kind": "message",
          "message": {
            "nick": "demo_{who}",
            "name": "{who}",
            "text": "Please keep it kind in here",
            "color": "#8FE388",
            "badges": [
              {
                "type": "moderator",
                "url": "https://static-cdn.jtvnw.net/badges/v1/3267646d-33f0-4b17-b3df-f923a41db1d0/1",
                "description": "Moderator"
              }
            ]
          }
        },
        {
          "label": "Hard to read colour",
          "kind": "message",
          "message": {
            "nick": "demo_{who}",
            "name": "{who}",
            "text": "My colour is almost black",
            "color": "#101010"
          }
        },
        {
          "label": "Action (/me)",
          "kind": "message",
          "message": {
            "nick": "demo_{who}",
            "name": "{who}",
            "text": "waves at everyone",
            "action": true,
            "color": "#FFD36B"
          }
        },
        {
          "label": "GIF (Twitch's own example)",
          "kind": "message",
          "message": {
            "nick": "demo_{who}",
            "name": "{who}",
            "text": "[Y A Y Yes GIF by Djemilah Birnie]",
            "color": "#FF9A5A",
            "gifs": "0-33|joSNxeswxuc74Juo8X|https://media4.giphy.com/media/joSNxeswxuc74Juo8X/giphy.gif"
          }
        },
        {
          "label": "Long message",
          "kind": "message",
          "message": {
            "nick": "demo_{who}",
            "name": "{who}",
            "text": "This one goes on for quite a while so you can see how a long message wraps inside the box and keeps its picture and name tidy beside it",
            "color": "#C9A7FF"
          }
        }
      ]
    },
    {
      "title": "Quick commands",
      "buttons": [
        {
          "label": "!chatfeed show",
          "kind": "chat",
          "text": "!chatfeed show",
          "role": "viewer"
        },
        {
          "label": "!chatfeed clear",
          "kind": "chat",
          "text": "!chatfeed clear"
        },
        {
          "label": "!chatfeed hide demo_alice",
          "kind": "chat",
          "text": "!chatfeed hide demo_alice"
        },
        {
          "label": "!chatfeed show demo_alice",
          "kind": "chat",
          "text": "!chatfeed show demo_alice"
        }
      ]
    }
  ],
  "chatDefault": "!chatfeed clear"
};
  var PREFIX = "se_" + CFG.store + "_";
  var offsetMs = 0;
  var realNow = Date.now.bind(Date);
  Date.now = function () { return realNow() + offsetMs; };

  window.SE_API = {
    store: {
      set: function (k, v) { localStorage.setItem(PREFIX + k, JSON.stringify(v)); return Promise.resolve(); },
      get: function (k) { var s = localStorage.getItem(PREFIX + k); return Promise.resolve(s ? JSON.parse(s) : null); }
    }
  };

  var fieldDefs = {}, fieldData = {};
  function fire(type, detail) { window.dispatchEvent(new CustomEvent(type, { detail: detail })); }
  function se(listener, event) { fire("onEventReceived", { listener: listener, event: event }); }
  function chat(text, role) {
    var badges = role === "broadcaster" ? [{ type: "broadcaster" }] : role === "mod" ? [{ type: "moderator" }] : [];
    se("message", { data: { text: text, nick: "tester", displayName: "Tester", badges: badges, tags: { mod: role === "mod" ? "1" : "0" } } });
  }
  // A chat message with the extras a real one carries: colour, badges and emotes.
  var sent = 0;
  function message(o) {
    var nick = String(o.nick || "tester");
    se("message", { data: { text: o.text, nick: nick.toLowerCase(), displayName: o.name || nick, userId: "u-" + nick.toLowerCase(), msgId: "m" + (++sent),
      badges: o.badges || [], emotes: o.emotes || [], displayColor: o.color || "", tags: { color: o.color || "", mod: "0", gifs: o.gifs || "" }, isAction: !!o.action } });
  }
  var names = ["Alice", "Bea", "Cass", "Dev", "Eli", "Fern", "Gus", "Hana"];
  var n = 0; function who() { return names[n++ % names.length]; }
  function fill(obj, name) { return JSON.parse(JSON.stringify(obj).split("{who}").join(name)); }

  function load() { fire("onWidgetLoad", { fieldData: fieldData, channel: { username: "tester" } }); syncLook(); }

  // StreamElements takes each setting's starting value from `value` in fields.json, so the
  // export is fields.json with the current values filled in. A widget that already has saved
  // settings keeps them, so paste it into a new custom widget.
  function exportText() {
    var out = {};
    Object.keys(fieldDefs).forEach(function (k) {
      var d = JSON.parse(JSON.stringify(fieldDefs[k]));
      if (d.type !== "button" && d.type !== "sound-input" && fieldData.hasOwnProperty(k)) d.value = fieldData[k];
      out[k] = d;
    });
    return JSON.stringify(out, null, 2) + "\n";
  }
  // The copy panel (copy-panel.js) reads the settings as they are configured here through this.
  window.__exportFields = exportText;
  // The design panel (design-panel.js) applies a saved design through this: only settings this overlay has, never a button.
  window.__importFields = function (values) {
    var n = 0;
    Object.keys(values || {}).forEach(function (k) {
      var d = fieldDefs[k];
      if (!d || d.type === "button" || d.type === "sound-input") return;
      fieldData[k] = values[k]; n++;
    });
    rebuildSettings();
    load()
    return n;
  };
  function syncLook() {
    var sel = document.getElementById("look-preset");
    if (sel && fieldData.themePreset !== undefined) sel.value = fieldData.themePreset;
    var box = document.getElementById("export-text");
    if (box) box.value = exportText();
  }

  function el(tag, attrs, kids) {
    var e = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) { if (k === "text") e.textContent = attrs[k]; else e.setAttribute(k, attrs[k]); });
    (kids || []).forEach(function (c) { e.appendChild(c); });
    return e;
  }
  function btn(label, fn) { var b = el("button", { text: label }); b.addEventListener("click", fn); return b; }

  function renderSettings(host) {
    var groups = {};
    Object.keys(fieldDefs).forEach(function (k) { var g = fieldDefs[k].group || "Other"; (groups[g] = groups[g] || []).push(k); });
    Object.keys(groups).forEach(function (g) {
      var d = el("details", {}, [el("summary", { text: g })]);
      groups[g].forEach(function (k) {
        var f = fieldDefs[k], row = el("div", { "class": "row" });
        var cur = fieldData.hasOwnProperty(k) ? fieldData[k] : f.value;
        if (f.type === "button") {
          row.appendChild(btn(f.label || k, function () { se("widget-button", { field: k }); }));
        } else {
          row.appendChild(el("label", { text: f.label || k }));
          var input;
          if (f.type === "dropdown") {
            input = el("select");
            Object.keys(f.options || {}).forEach(function (o) { var op = el("option", { value: o, text: f.options[o] }); if (String(cur) === o) op.selected = true; input.appendChild(op); });
          } else if (f.type === "checkbox") {
            input = el("input", { type: "checkbox" }); input.checked = !!cur;
          } else if (f.type === "number" || f.type === "slider") {
            input = el("input", { type: "number" }); input.value = cur;
            if (f.step !== undefined) input.step = f.step;
          } else {
            input = el("input", { type: "text" }); input.value = cur === undefined ? "" : cur;
          }
          input.addEventListener("change", function () {
            fieldData[k] = f.type === "checkbox" ? input.checked : (f.type === "number" || f.type === "slider") ? parseFloat(input.value) : input.value;
            load();
          });
          row.appendChild(input);
        }
        d.appendChild(row);
      });
      host.appendChild(d);
    });
  }
  function rebuildSettings() {
    var host = document.getElementById("all-settings"), open = [];
    Array.prototype.forEach.call(host.querySelectorAll("details"), function (d) { if (d.open) open.push(d.querySelector("summary").textContent); });
    host.innerHTML = ""; renderSettings(host);
    Array.prototype.forEach.call(host.querySelectorAll("details"), function (d) { if (open.indexOf(d.querySelector("summary").textContent) !== -1) d.open = true; });
  }

  function build() {
    var c = document.getElementById("controls");
    c.innerHTML = "";
    c.appendChild(el("h1", { text: CFG.title }));
    c.appendChild(el("p", { "class": "hint", text: CFG.hint }));

    c.appendChild(el("h2", { text: "Look and export" }));
    if (fieldDefs.themePreset) {
      var row = el("div", { "class": "row" }, [el("label", { text: "Style preset" })]);
      var sel = el("select", { id: "look-preset" });
      Object.keys(fieldDefs.themePreset.options).forEach(function (k) { sel.appendChild(el("option", { value: k, text: fieldDefs.themePreset.options[k] })); });
      sel.addEventListener("change", function () { fieldData.themePreset = sel.value; rebuildSettings(); load(); });
      row.appendChild(sel); c.appendChild(row);
      c.appendChild(el("p", { "class": "hint", text: "The same twenty-two presets are in every overlay in this set. Custom uses the colour settings below." }));
    }
    var msg = el("p", { "class": "hint", id: "export-msg" });
    c.appendChild(btn("Download fields.json", function () {
      var a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([exportText()], { type: "application/json" }));
      a.download = "fields.json"; document.body.appendChild(a); a.click(); document.body.removeChild(a);
      msg.textContent = "Downloaded fields.json.";
    }));
    c.appendChild(btn("Copy fields.json", function () {
      var text = exportText(), box = document.getElementById("export-text");
      var fallback = function () { box.value = text; box.select(); try { document.execCommand("copy"); msg.textContent = "Copied fields.json."; } catch (e) { msg.textContent = "Select the JSON below and copy it."; } };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(function () { msg.textContent = "Copied fields.json."; }, fallback); else fallback();
    }));
    c.appendChild(el("p", { "class": "hint", text: "Your current settings as a fields.json for StreamElements. Paste it into the Fields tab of a new custom widget and it starts out as you see it here." }));
    c.appendChild(msg);
    var det = el("details", {}, [el("summary", { text: "Show the JSON" })]);
    det.appendChild(el("textarea", { id: "export-text", readonly: "readonly", style: "width:100%;height:110px;font-size:11px" }));
    c.appendChild(det);

    if (CFG.timeMachine) {
      c.appendChild(el("h2", { text: "Time machine" }));
      c.appendChild(el("p", { "class": "hint", text: "Skips time forward so you do not have to wait." }));
      [["+10 sec", 10000], ["+1 min", 60000], ["+10 min", 600000], ["+1 hour", 3600000]].forEach(function (x) {
        c.appendChild(btn(x[0], function () { offsetMs += x[1]; }));
      });
    }

    CFG.sections.forEach(function (sec) {
      c.appendChild(el("h2", { text: sec.title }));
      if (sec.hint) c.appendChild(el("p", { "class": "hint", text: sec.hint }));
      sec.buttons.forEach(function (b) {
        c.appendChild(btn(b.label, function () {
          if (b.kind === "chat") chat(b.text, b.role || "broadcaster");
          else if (b.kind === "message") message(JSON.parse(JSON.stringify(b.message).split("{who}").join(who())));
          else if (b.kind === "bomb") {
            var gifter = who();
            se("subscriber-latest", { gifted: true, bulkGifted: true, amount: b.n, tier: "1000", sender: gifter, name: gifter });
            for (var i = 0; i < b.n; i++) se("subscriber-latest", { gifted: true, isCommunityGift: true, amount: 170, tier: "1000", sender: gifter, name: "Recipient" + i });
          } else se(b.listener, fill(b.event, who()));
        }));
      });
    });

    if (CFG.chatter) {
      c.appendChild(el("h2", { text: "Say something as a chatter" }));
      c.appendChild(el("p", { "class": "hint", text: CFG.chatter.hint }));
      var login = el("input", { type: "text", id: "chatter-login", value: CFG.chatter.login });
      var line = el("input", { type: "text", id: "chatter-text", value: CFG.chatter.text });
      c.appendChild(login); c.appendChild(line);
      // Who they are on stream: a name colour and the badges they would wear.
      var colour = el("input", { type: "color", id: "chatter-colour", value: "#FF7BAC" });
      var BADGES = { broadcaster: "5527c58c-fb7d-422d-b71b-f309dcb85cc1", moderator: "3267646d-33f0-4b17-b3df-f923a41db1d0", vip: "b817aba4-fad8-49e2-b88a-7cc744dfa6ec", subscriber: "5d9f2208-5dd8-11e7-8513-2ff4adfae661" };
      var roles = el("div", { "class": "row" }, [el("label", { text: "Name colour" }), colour]);
      c.appendChild(roles);
      var ticks = el("div", { "class": "row" }), picked = {};
      Object.keys(BADGES).forEach(function (r) {
        var box = el("input", { type: "checkbox" });
        box.addEventListener("change", function () { picked[r] = box.checked; });
        ticks.appendChild(el("label", {}, [box, document.createTextNode(" " + r)]));
      });
      c.appendChild(ticks);
      var sendAs = function (action) {
        var badges = Object.keys(picked).filter(function (r) { return picked[r]; }).map(function (r) {
          return { type: r, version: "1", description: r.charAt(0).toUpperCase() + r.slice(1), url: "https://static-cdn.jtvnw.net/badges/v1/" + BADGES[r] + "/1" };
        });
        message({ nick: login.value.replace(/^\s+|\s+$/g, ""), text: line.value, color: colour.value.toUpperCase(), badges: badges, action: action });
      };
      c.appendChild(btn("Send", function () { sendAs(false); }));
      c.appendChild(btn("Send as /me", function () { sendAs(true); }));
    }

    c.appendChild(el("h2", { text: "Chat" }));
    var box = el("input", { type: "text", id: "chat-text", value: CFG.chatDefault });
    c.appendChild(box);
    ["broadcaster", "mod", "viewer"].forEach(function (r) { c.appendChild(btn("Send as " + r, function () { chat(box.value, r); })); });

    c.appendChild(el("h2", { text: "Saved state" }));
    var pre = el("pre", { id: "state" }); c.appendChild(pre);
    c.appendChild(btn("Reset saved state", function () {
      Object.keys(localStorage).filter(function (k) { return k.indexOf(PREFIX) === 0; }).forEach(function (k) { localStorage.removeItem(k); });
      offsetMs = 0; load();
    }));
    setInterval(function () {
      var s = localStorage.getItem(PREFIX + CFG.storeKey);
      pre.textContent = s ? JSON.stringify(JSON.parse(s), null, 1) : "(nothing saved yet)";
    }, 500);

    c.appendChild(el("h2", { text: "Every setting" }));
    c.appendChild(el("p", { "class": "hint", text: "Generated from widget/fields.json, so it offers exactly what StreamElements will. Changes apply at once. Buttons act as the editor buttons." }));
    var host = el("div", { id: "all-settings" }); c.appendChild(host);
    renderSettings(host);
    syncLook();
  }

  Promise.all(["../widget/widget.html", "../widget/widget.js", "../widget/fields.json"].map(function (u) {
    return fetch(u, { cache: "no-cache" }).then(function (r) { return u.slice(-5) === ".json" ? r.json() : r.text(); });
  })).then(function (res) {
    document.getElementById("stage").innerHTML = res[0];
    fieldDefs = res[2];
    Object.keys(fieldDefs).forEach(function (k) { if (fieldDefs[k].type !== "button") fieldData[k] = fieldDefs[k].value; });
    var s = document.createElement("script"); s.textContent = res[1]; document.body.appendChild(s);
    build();
    load();
  });
}());
