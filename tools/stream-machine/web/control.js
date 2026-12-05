/* Copyright (c) 2026 Jordan Lee (https://ko-fi.com/journeyingjordan). Released under the MIT licence: this notice must be kept in copies and substantial portions of the code. See LICENSE. */
/* Running a stream while it is running: the song queue, each overlay's buttons and commands, chat, and what just happened.
 * The same page is the OBS dock and, with less on it, the moderators' page. Names and messages are only ever put on it as text. */
(function () {
  "use strict";
  var mod = window.location.pathname !== "/dock", key = window.location.hash.slice(1), shown = {}, choosing = false;

  function el(tag, attrs, kids) {
    var e = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      if (k === "text") e.textContent = attrs[k];
      else if (k.slice(0, 2) === "on") e.addEventListener(k.slice(2), attrs[k]);
      else e.setAttribute(k, attrs[k]);
    });
    (kids || []).forEach(function (c) { if (c) e.appendChild(c); });
    return e;
  }
  function button(label, fn) { return el("button", { type: "button", text: label, onclick: fn }); }
  function say(text, bad) { var s = document.getElementById("said"); s.textContent = text; s.className = bad ? "bad" : ""; }
  function ask(path, body) {
    var options = { method: body ? "POST" : "GET", headers: {} };
    if (body) { options.body = JSON.stringify(body); options.headers["Content-Type"] = "application/json"; }
    if (mod) options.headers["X-Mod-Key"] = key;
    return fetch(path, options).then(function (r) { return r.json().then(function (d) { if (!r.ok) throw new Error(d.error || "That did not work."); return d; }); });
  }
  function act(what, sent, words) {
    var work = mod ? ask("/api/mod/do", Object.assign({ action: what }, sent))
      : what === "song" ? ask("/api/songs/queue", { action: sent.what, uri: sent.uri, label: sent.label })
      : ask("/api/control/" + what, sent);
    return work.then(function (r) { say(r.sent === 0 ? "Nothing is open to receive that." : words || "Done.", r.sent === 0); refresh(); return r; }).catch(function (e) { say(e.message, true); });
  }
  // A part of the page is rebuilt only when what it shows has changed, so nothing moves under a finger or loses what is typed.
  function draw(part, what, build) {
    var text = JSON.stringify(what);
    if (shown[part] === text) return;
    shown[part] = text;
    var host = document.querySelector("#" + part + " > div");
    host.textContent = "";
    build(host);
  }

  function songs(s, show) {
    document.getElementById("songs").hidden = !s.on || !show.songs;
    var q = s.queue || {};
    draw("songs", [s.state, q.now && q.now.uri, q.queue, show.queue], function (host) {
      host.appendChild(el("div", { "class": "row" }, [el("span", { "class": "grow", text: q.now ? q.now.artist + " - " + q.now.title : s.state === "connected" ? "Waiting for Spotify." : "The song bot is not running." }),
        button("Skip", function () { act("song", { what: "skip" }, "Skipping."); })]));
      if (show.queue) (q.queue || []).slice(0, 10).forEach(function (t) {
        host.appendChild(el("div", { "class": "row" }, [el("span", { "class": "grow", text: t.artist + " - " + t.title + (t.requested_by ? " (" + t.requested_by + ")" : "") }),
          button("Remove", function () { act("song", { what: "remove", uri: t.uri, label: t.artist + " - " + t.title }, "It will be skipped."); })]));
      });
    });
  }
  function overlays(list, show) {
    document.getElementById("alerts").hidden = !show.overlays;
    var wanted = list.map(function (o) { return Object.assign({}, o, { buttons: o.buttons.filter(function (b) { return b.show; }), command: o.showCommand ? o.command : "" }); })
      .filter(function (o) { return o.buttons.length || o.command; });
    draw("alerts", wanted, function (host) {
      if (!wanted.length) host.appendChild(el("p", { "class": "soft", text: mod ? "No Alert Box is set up." : "Nothing chosen. Add overlays, or switch their buttons on in the dock's settings." }));
      wanted.sort(function (a, b) { return (b.overlay === "alert-box") - (a.overlay === "alert-box"); }).forEach(function (o) {
        var box = el("div", { "class": "one" }, [el("div", { "class": "dot " + (o.open ? "good" : "warn"), text: o.name + (o.open ? "" : " (not open)") })]);
        if (o.buttons.length) box.appendChild(el("div", { "class": "row" }, o.buttons.map(function (b) {
          return button(b.label, function () {
            if (/reset|clear|cancel|forfeit|strike|veto|start again|bin /i.test(b.field + " " + b.label) && !window.confirm(b.label + " on " + o.name + "?")) return;
            act("press", { id: o.id, field: b.field });
          });
        })));
        if (o.command) {
          var words = el("input", { type: "text", value: o.command + " ", "aria-label": "A command for " + o.name });
          box.appendChild(el("form", { "class": "row", onsubmit: function (e) { e.preventDefault(); act("command", { id: o.id, text: words.value }, "Sent to " + o.name + "."); } }, [words, el("button", { type: "submit", text: "Send" })]));
        }
        host.appendChild(box);
      });
    });
  }
  // The dock's settings: a tick for each part, and for each overlay's buttons. Kept by the app, so OBS and the dashboard agree.
  function settings(d) {
    draw("settings", [d.sections, d.overlays.map(function (o) { return [o.id, o.name, o.buttons, o.showCommand, o.command]; })], function (host) {
      var open = shown.open || (shown.open = {});
      function tick(label, key, on) {
        var box = el("input", { type: "checkbox" }); box.checked = on;
        box.addEventListener("change", function () { ask("/api/control/dock", { key: key, on: box.checked }).then(refresh).catch(function (e) { say(e.message, true); }); });
        return el("label", { "class": "tick" }, [box, el("span", { text: label })]);
      }
      host.appendChild(el("div", { "class": "one" }, [el("strong", { text: "Show in the dock" })].concat(d.sections.map(function (s) { return tick(s.label, "section:" + s.key, s.show); }))));
      d.overlays.forEach(function (o) {
        if (!o.buttons.length && !o.command) return;
        var box = el("details", { "class": "one" }, [el("summary", { text: o.name })].concat(o.buttons.map(function (b) { return tick(b.label, "button:" + o.id + ":" + b.field, b.show); })));
        if (o.command) box.appendChild(tick("A box for typing " + o.command + " commands", "command:" + o.id, o.showCommand));
        box.open = !!open[o.id];
        box.addEventListener("toggle", function () { open[o.id] = box.open; });
        host.appendChild(box);
      });
      host.appendChild(el("div", { "class": "row" }, [button("Back to how it comes", function () { ask("/api/control/dock", { reset: true }).then(refresh).catch(function (e) { say(e.message, true); }); })]));
    });
  }
  function chat(problem, show) {
    document.getElementById("chat").hidden = mod || !show.chat;
    if (mod) return;
    draw("chat", problem, function (host) {
      function form(label, path, name, words) {
        var input = el("input", { type: "text", "aria-label": label, placeholder: label, maxlength: "450" });
        host.appendChild(el("form", { "class": "row", onsubmit: function (e) { e.preventDefault(); if (!input.value.trim()) return; var sent = {}; sent[name] = input.value; act(path, sent, words).then(function () { input.value = ""; }); } }, [input, el("button", { type: "submit", text: "Go" })]));
      }
      form("Say something in chat", "say", "text", "Sent to chat.");
      form("Shout out a channel", "shout", "login", "Shouting them out.");
      if (problem) host.appendChild(el("p", { "class": "soft", text: problem }));
    });
  }
  var SAID = {
    "follower-latest": function (e) { return e.name + " followed"; },
    "subscriber-latest": function (e) { return e.isCommunityGift ? "" : e.bulkGifted ? e.sender + " gifted " + e.amount : e.gifted ? e.sender + " gifted " + e.name : e.name + " subscribed"; },
    "cheer-latest": function (e) { return e.name + ", " + e.amount + " bits"; },
    "tip-latest": function (e) { return e.name + " tipped " + e.amount + " " + (e.currency || ""); },
    "raid-latest": function (e) { return e.name + " raided with " + e.amount; },
    "redemption-latest": function (e) { return e.name + " redeemed " + e.title; }
  };
  function recent(list, show) {
    document.getElementById("recent").hidden = !show.recent;
    var rows = list.filter(function (x) { return SAID[x.listener] && SAID[x.listener](x.event); }).slice(0, 15);
    draw("recent", rows.map(function (x) { return x.id; }), function (host) {
      if (!rows.length) host.appendChild(el("p", { "class": "soft", text: "Nothing yet." }));
      rows.forEach(function (x) {
        host.appendChild(el("div", { "class": "row" }, [el("span", { "class": "grow", text: SAID[x.listener](x.event) }), button("Replay", function () { act("replay", { event: x.id }, "Showing it again."); })]));
      });
    });
  }
  function refresh() {
    return ask(mod ? "/api/mod/state" : "/api/control").then(function (d) {
      var s = d.found, status = document.getElementById("status");
      var good = s.twitch.state === "connected";
      status.textContent = good ? "Connected" : s.twitch.signedIn ? "Connecting to Twitch" : "Not signed in to Twitch";
      status.className = "dot " + (good ? "good" : s.twitch.signedIn ? "warn" : "bad");
      document.getElementById("live").hidden = !s.live;
      var show = {};
      s.sections.forEach(function (x) { show[x.key] = x.show; });
      document.getElementById("main").hidden = choosing;
      document.getElementById("settings").hidden = !choosing;
      songs(s.songs, show); overlays(s.overlays, show); chat(s.chatbot.problem, show); recent(s.activity, show);
      if (choosing) settings(s);
    }).catch(function (e) {
      var status = document.getElementById("status");
      status.textContent = mod ? e.message : "Stream Machine is not running"; status.className = "dot bad";
    });
  }
  var gear = document.getElementById("gear");
  gear.hidden = mod;
  gear.addEventListener("click", function () {
    choosing = !choosing;
    gear.textContent = choosing ? "Done" : "Settings";
    gear.setAttribute("aria-expanded", String(choosing));
    refresh();
  });
  refresh();
  setInterval(refresh, 2500);
}());
