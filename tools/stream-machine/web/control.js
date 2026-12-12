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

  // A big button: a mark, what it does and, under it, how things stand. `mood` is "on" or "off" for something switched.
  function tile(icon, label, under, mood, fn) {
    return el("button", { type: "button", "class": "tile" + (mood ? " " + mood : ""), onclick: fn }, [el("i", { "aria-hidden": "true", text: icon }), el("strong", { text: label }), under ? el("small", { text: under }) : null]);
  }
  function tiles(list) { return el("div", { "class": "tiles" }, list); }
  function toggle(on, startWords, stopWords, fn) {
    var b = button(on ? stopWords : startWords, fn);
    b.className = on ? "stop" : "go";
    return b;
  }
  // Redeems that ask you to do something wait here until you say they are done, or give the points back.
  function asked(list) {
    if (!part("asked", list.length)) return;
    draw("asked", list.map(function (r) { return r.id; }), function (host) {
      list.forEach(function (r) {
        function settle(refund) {
          return function () { ask("/api/loyalty/request", { id: r.id, refund: refund }).then(function () { say(refund ? "Points given back." : "Done."); refresh(); }).catch(function (e) { say(e.message, true); }); };
        }
        host.appendChild(el("div", { "class": "one" }, [el("strong", { text: r.user + ": " + r.command }), r.said ? el("div", { text: r.said }) : null,
          el("div", { "class": "row" }, [button("Done", settle(false)), button("Refund " + r.cost, settle(true))])]));
      });
    });
  }
  // Play an amount's alert, or a recent cheer again.
  // The next ad, counted down, with a button to put it off. Nothing shows while there is nothing to say.
  function adBreak(a) {
    var section = document.getElementById("adbreak");
    if (!section) return;
    section.hidden = !a || !a.live || (a.nextIn === null && !a.runningFor && !a.problem);
    if (section.hidden) return;
    var host = section.querySelector("div"), left = a.runningFor || a.nextIn || 0;
    var clock = Math.floor(left / 60) + ":" + (left % 60 < 10 ? "0" : "") + (left % 60);
    host.textContent = "";
    host.appendChild(el("div", { "class": "row" }, [el("span", { "class": "grow", text: a.problem || (a.runningFor ? "Ads running, " + clock + " left" : "Next ad in " + clock) }),
      a.nextIn !== null && !a.runningFor ? button("Snooze" + (a.snoozes ? " (" + a.snoozes + ")" : ""), function () { ask("/api/ads/snooze", {}).then(function () { say("Put off 5 minutes."); refresh(); }).catch(function (e) { say(e.message, true); }); }) : null]));
  }

  function bitFire(b) {
    if (!part("bitfire", b && (b.amounts.length || b.recent.length))) return;
    draw("bitfire", b, function (host) {
      function fire(path, sent) {
        return function () { ask("/api/bitalerts/" + path, sent).then(function (r) { say(r.sent ? "Playing." : "The Bit Alerts source is not open.", !r.sent); }).catch(function (e) { say(e.message, true); }); };
      }
      function control(verb, words) { return function () { ask("/api/bitalerts/control", { verb: verb }).then(function () { say(words); refresh(); }).catch(function (e) { say(e.message, true); }); }; }
      host.appendChild(el("div", { "class": "row" }, [button("Skip", control("skip", "Skipped.")),
        b.held ? button("Release" + (b.waiting ? " " + b.waiting : ""), control("release", "Released.")) : button("Hold", control("hold", "Holding new alerts."))]));
      host.appendChild(el("div", { "class": "row" }, b.amounts.map(function (n) { return button("Play " + n.toLocaleString(), fire("test", { amount: n })); })));
      b.recent.forEach(function (r) {
        host.appendChild(el("div", { "class": "row" }, [el("span", { "class": "grow", text: r.name + ", " + r.amount.toLocaleString() + " bits" }), button("Play again", fire("replay", { id: r.id }))]));
      });
    });
  }
  function part(id, wanted) { document.getElementById(id).hidden = mod || !wanted; return !mod && wanted; }
  function after(r, show) {
    if (!part("after", show.after && r)) return;
    draw("after", [r.id, r.notes], function (host) {
      var figures = r.measures.map(function (m) { return m.label + " " + m.value.toLocaleString(); });
      host.appendChild(el("div", { "class": "one" }, [el("strong", { text: r.length + " live" }), el("div", { text: figures.join(" · ") })]
        .concat(r.notes.slice(0, 3).map(function (n) { return el("p", { "class": "soft", text: n }); }))
        .concat([el("p", { "class": "soft", text: "The full report, with charts, is on the dashboard under Streams." })])));
    });
  }
  function bots(b, show) {
    if (!part("bots", show.bots)) return;
    draw("bots", b, function (host) {
      var s = b.song, list = [];
      list.push(tile("\u275d", "Chat bot", b.chat.on ? "Running, press to stop" : "Stopped, press to start", b.chat.on ? "on" : "off", function () { act("chatbot", { on: !b.chat.on }, b.chat.on ? "The chat bot is quiet." : "The chat bot is back."); }));
      if (s.available) {
        list.push(tile("\u266b", "Song bot", !s.on ? "Stopped, press to start" : s.state === "connected" ? "Running, press to stop" : s.detail || s.state, s.on ? "on" : "off", function () { act("songbot", { on: !s.on }, s.on ? "Stopping the song bot." : "Starting the song bot."); }));
        if (s.state === "connected") {
          list.push(tile("\u2709", "Requests", s.requests ? "Open" : "Closed", s.requests ? "on" : "off", function () { act("requests", { on: !s.requests }, s.requests ? "Closing requests." : "Opening requests."); }));
          list.push(tile(s.playing ? "\u2759\u2759" : "\u25b6", s.playing ? "Pause music" : "Play music", "", "", function () { act("music", { on: !s.playing }, s.playing ? "Pausing." : "Playing."); }));
        }
      }
      host.appendChild(tiles(list));
      if (b.chat.problem) host.appendChild(el("p", { "class": "soft", text: b.chat.problem }));
    });
  }
  function train(h, show) {
    if (!part("hypetrain", show.hypetrain && h)) return;
    draw("hypetrain", [h.words], function (host) { host.appendChild(el("p", { text: h.words })); });
  }
  function quick(a, show, walk, sounds) {
    if (!part("quick", show.quick)) return;
    draw("quick", [a, walk, sounds && sounds.on], function (host) {
      var list = [tile("\u2702", "Clip it", "The last moments", "", function () {
        act("clip", {}, "Twitch is making the clip.").then(function (r) {
          var said = document.getElementById("said");
          if (r && r.link) said.appendChild(el("a", { href: r.link, target: "_blank", rel: "noopener", text: " Open it" }));
        });
      }), tile("\u2691", "Mark", "This moment", "", function () { act("marker", {}, "Marked."); })];
      if (a.boxes) list.push(tile("\u2757", "Alerts", a.held ? "Held, press to show" : "Showing, press to hold", a.held ? "off" : "on", function () { act("alerts", { hold: !a.held }, a.held ? "Alerts are showing again." : "Alerts are held."); }));
      if (walk && walk.set) list.push(tile("\u2728", "Walk-ons", walk.on ? "Playing, press to hold" : "Held, press to play", walk.on ? "on" : "off", function () { act("walkons", { on: !walk.on }, walk.on ? "Walk-ons are held." : "Walk-ons will play."); }));
      if (sounds && sounds.names.length) list.push(tile("\u25a0", "Stop sounds", "Right now", "", function () { act("quiet", {}, "Quiet."); }));
      host.appendChild(tiles(list));
    });
  }
  // The same keys a Stream Deck would have, with the same pictures, for anyone without one.
  var KINDS = { music: "Music", alerts: "Alerts and the stream", scenes: "Scenes and camera", sounds: "Sounds" };
  function deck(keys, show) {
    if (!part("deck", show.deck && keys && keys.length)) return;
    draw("deck", keys, function (host) {
      Object.keys(KINDS).forEach(function (group) {
        var mine = keys.filter(function (k) { return k.group === group; });
        if (!mine.length) return;
        host.appendChild(el("h3", { text: KINDS[group] }));
        host.appendChild(tiles(mine.map(function (k) {
          var b = el("button", { type: "button", "class": "tile", title: k.title, onclick: function () { act("deck", { id: k.id }, k.title + "."); } },
            [el("img", { src: "/deck/icon/" + encodeURIComponent(k.slug) + ".png", width: "48", height: "48", alt: "" }), el("strong", { text: k.label })]);
          return b;
        })));
      });
    });
  }
  function board(s, show) {
    if (!part("sounds", show.sounds && s)) return;
    draw("sounds", s, function (host) {
      if (!s.names.length) return host.appendChild(el("p", { "class": "soft", text: "No sounds yet. Add some on the dashboard's Sounds page." }));
      if (!s.open) host.appendChild(el("p", { "class": "soft", text: "The stage is not open in OBS, so nothing will be heard." }));
      host.appendChild(tiles(s.names.map(function (n) { return tile("\u266a", n, "", "", function () { act("sound", { name: n }, "Playing " + n + "."); }); }).concat([
        tile("\u25a0", "Stop", "Every sound", "", function () { act("quiet", {}, "Quiet."); }),
        tile(s.on ? "\u2714" : "\u2716", "Sounds", s.on ? "On, press to mute" : "Muted, press for on", s.on ? "on" : "off", function () { act("sounds", { on: !s.on }, s.on ? "Sounds are muted." : "Sounds are on."); })])));
    });
  }
  function rewards(list, show) {
    if (!part("rewards", show.rewards)) return;
    draw("rewards", list, function (host) {
      if (!list.length) host.appendChild(el("p", { "class": "soft", text: "No reward actions set up." }));
      host.appendChild(tiles(list.map(function (name, i) { return tile("\u25c6", name, "", "", function () { act("reward", { index: i }, "Playing " + name + "."); }); })));
    });
  }
  var modeAt = 0, modeFound = null, modeTrouble = "";
  var MODES = [["slow", "\u23f3", "Slow mode"], ["followers", "\u2665", "Followers only"], ["subscribers", "\u2605", "Subs only"], ["emotes", "\u263a", "Emotes only"], ["unique", "\u2260", "No repeats"], ["shield", "\u26e8", "Shield mode"]];
  function drawModes() {
    draw("modes", [modeFound, modeTrouble], function (host) {
      if (!modeFound) return host.appendChild(el("p", { "class": "soft", text: modeTrouble || "Asking Twitch." }));
      host.appendChild(tiles(MODES.map(function (m) {
        var is = !!modeFound[m[0]];
        return tile(m[1], m[2], is ? "On" : "Off", is ? "on" : "", function () {
          if (m[0] === "shield" && !is && !window.confirm("Switch Shield Mode on? Twitch applies your strictest settings at once.")) return;
          twitch("chat", { mode: m[0], on: !is }).then(function (r) { if (r) { modeFound = r.modes; drawModes(); } });
        });
      }).concat([tile("\u2718", "Clear chat", "Every message", "", function () { if (window.confirm("Clear every message from chat?")) twitch("clear"); })])));
    });
  }
  function modes(show, signedIn) {
    if (!part("modes", show.modes && signedIn)) return;
    if (Date.now() - modeAt > 20000) {
      modeAt = Date.now();
      ask("/api/stream/chat").then(function (r) { modeFound = r.modes; modeTrouble = ""; drawModes(); }, function (e) { modeFound = null; modeTrouble = e.message; drawModes(); });
    } else drawModes();
  }
  function moderators(on, show) {
    if (!part("mod", show.mod)) return;
    draw("mod", on, function (host) {
      host.appendChild(el("div", { "class": "row" }, [el("span", { "class": "grow", text: on ? "Their page is open." : "Their page is closed." }),
        toggle(on, "Open it", "Close it", function () { ask("/api/mod", { on: !on }).then(refresh).catch(function (e) { say(e.message, true); }); })]));
    });
  }
  function numbers(n, show) {
    var box = document.getElementById("numbers");
    box.hidden = mod || !show.numbers || !n;
    if (box.hidden) return;
    var minutes = Math.max(0, Math.floor((Date.now() - Date.parse(n.since)) / 60000));
    box.textContent = n.viewers + " watching · " + Math.floor(minutes / 60) + "h " + (minutes % 60) + "m";
  }
  // ---- title, category, polls, predictions and ads -------------------------------------------------------------------
  var streamAt = 0, stream = null, streamTrouble = "";
  function twitch(path, body, words) {
    return ask("/api/stream/" + path, body || {}).then(function (r) { say(r.said || words || "Done."); streamAt = 0; refresh(); return r; }).catch(function (e) { say(e.message, true); });
  }
  // A part being typed in is not redrawn under the person typing.
  function busy(id) { var a = document.activeElement; return a && /INPUT|TEXTAREA|SELECT/.test(a.tagName) && document.getElementById(id).contains(a); }
  function titles() {
    if (busy("stream")) return;
    draw("stream", [stream && stream.title, stream && stream.game, stream && stream.recent, stream && stream.plus, streamTrouble], function (host) {
      if (!stream) { host.appendChild(el("p", { "class": "soft", text: streamTrouble || "Asking Twitch." })); return; }
      var title = el("input", { type: "text", value: stream.title, maxlength: "140", "aria-label": "Stream title" });
      host.appendChild(el("form", { "class": "row", onsubmit: function (e) { e.preventDefault(); title.blur(); twitch("info", { title: title.value }, "Title changed."); } }, [title, el("button", { type: "submit", text: "Set title" })]));
      var now = stream.plus, sofar = el("input", { type: "number", min: "0", max: "999999", value: now ? now.current : "0", "aria-label": "PlusPoints so far", style: "max-width:90px" });
      var goal = el("input", { type: "number", min: "1", max: "999999", value: now ? now.goal : "", placeholder: "Goal", "aria-label": "PlusPoints goal", style: "max-width:90px" });
      host.appendChild(el("p", { "class": "soft", text: now ? "PlusPoints in the title: PP: " + now.current + "/" + now.goal : "No PlusPoints in the title. Set a goal to add PP: x/y to it." }));
      host.appendChild(el("form", { "class": "row", onsubmit: function (e) {
        e.preventDefault(); document.activeElement.blur();
        twitch("plus", { current: parseInt(sofar.value, 10), goal: parseInt(goal.value, 10) }, "PlusPoints set.");
      } }, [sofar, el("span", { "class": "soft", text: "of" }), goal, el("button", { type: "submit", text: "Set PP" })]));
      if (now) host.appendChild(el("div", { "class": "row" }, [-1, 1, 5].map(function (n) {
        return button((n > 0 ? "+" : "") + n + " PP", function () { twitch("plus", { add: n }, "PlusPoints changed."); });
      })));
      var game = el("input", { type: "text", placeholder: stream.game || "Category", "aria-label": "Find a category" }), found = el("div", { "class": "row" });
      host.appendChild(el("p", { "class": "soft", text: "Category: " + (stream.game || "none") }));
      if (stream.recent.length) {
        var used = el("select", { "aria-label": "Categories you have used, most used first" }, [el("option", { value: "", text: "Your categories, most used first" })].concat(stream.recent.map(function (c) {
          return el("option", { value: c.id, text: c.name + (c.id === stream.gameId ? " (now)" : "") });
        })));
        used.addEventListener("change", function () {
          var chosen = stream.recent.filter(function (c) { return c.id === used.value; })[0];
          used.blur();
          if (chosen && chosen.id !== stream.gameId) twitch("info", { gameId: chosen.id }, "Category changed to " + chosen.name + ".");
          else used.value = "";
        });
        host.appendChild(el("div", { "class": "row" }, [used]));
      }
      host.appendChild(el("form", { "class": "row", onsubmit: function (e) {
        e.preventDefault();
        ask("/api/stream/categories", { query: game.value }).then(function (r) {
          found.textContent = "";
          if (!r.found.length) say("No category by that name.", true);
          r.found.forEach(function (c) { found.appendChild(button(c.name, function () { document.activeElement.blur(); twitch("info", { gameId: c.id }, "Category changed to " + c.name + "."); })); });
        }).catch(function (er) { say(er.message, true); });
      } }, [game, el("button", { type: "submit", text: "Find" })]));
      host.appendChild(found);
    });
  }
  function asking(host, label, path, usual, least) {
    var title = el("input", { type: "text", placeholder: label, "aria-label": label }), options = el("textarea", { rows: "3", placeholder: "One choice a line", "aria-label": label + " choices" });
    var length = el("input", { type: "number", value: usual, min: least, max: "1800", "aria-label": "Seconds", style: "max-width:90px" });
    host.appendChild(el("div", { "class": "one" }, [el("strong", { text: label }), el("div", { "class": "row" }, [title]), el("div", { "class": "row" }, [options]),
      el("div", { "class": "row" }, [length, el("span", { "class": "soft", text: "seconds" }), button("Start", function () { twitch(path, { title: title.value, choices: options.value.split("\n"), seconds: parseInt(length.value, 10) }); })])]));
  }
  function polls() {
    if (busy("polls")) return;
    draw("polls", [stream && stream.poll, stream && stream.prediction, stream && stream.trouble, streamTrouble], function (host) {
      if (!stream) { host.appendChild(el("p", { "class": "soft", text: streamTrouble || "Asking Twitch." })); return; }
      if (stream.trouble) host.appendChild(el("p", { "class": "soft", text: stream.trouble }));
      var p = stream.poll, g = stream.prediction;
      if (p) host.appendChild(el("div", { "class": "one" }, [el("strong", { text: "Poll: " + p.title })].concat(p.choices.map(function (c) { return el("div", { text: c.title + ": " + c.votes }); }), [el("div", { "class": "row" }, [button("End the poll", function () { twitch("poll/end"); })])])));
      else asking(host, "New poll", "poll", "60", "15");
      if (g) host.appendChild(el("div", { "class": "one" }, [el("strong", { text: "Prediction: " + g.title + (g.status === "LOCKED" ? " (locked)" : "") })].concat(g.choices.map(function (c) {
        return el("div", { "class": "row" }, [el("span", { "class": "grow", text: c.title }), button("This happened", function () { if (window.confirm("Pay out for " + c.title + "?")) twitch("prediction/resolve", { outcome: c.id }); })]);
      }), [el("div", { "class": "row" }, [g.status === "ACTIVE" ? button("Lock guesses", function () { twitch("prediction/lock"); }) : null, button("Call it off", function () { if (window.confirm("Call off the prediction and return the points?")) twitch("prediction/cancel"); })])])));
      else asking(host, "New prediction", "prediction", "120", "30");
    });
  }
  function ads() {
    draw("ads", 1, function (host) {
      host.appendChild(tiles([30, 60, 90, 180].map(function (n) { return tile("\u25b6", n + " sec", "Run an ad", "", function () { if (window.confirm("Run a " + n + " second ad now?")) twitch("ad", { length: n }); }); })));
    });
  }
  function twitchParts(show, signedIn) {
    var wanted = part("stream", show.stream && signedIn), polling = part("polls", show.polls && signedIn);
    if (part("ads", show.ads && signedIn)) ads();
    if (!wanted && !polling) return;
    if (Date.now() - streamAt > 15000) {
      streamAt = Date.now();
      ask("/api/stream").then(function (r) { stream = r.found; streamTrouble = ""; if (wanted) titles(); if (polling) polls(); })
        .catch(function (e) { stream = null; streamTrouble = e.message; if (wanted) titles(); if (polling) polls(); });
    } else { if (wanted) titles(); if (polling) polls(); }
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
  // A mark for an overlay's button, from what it says it does.
  function mark(words) {
    var found = [[/skip|next/i, "\u23ed"], [/pause|hold/i, "\u2759\u2759"], [/resume|start|live|roll|spin|open/i, "\u25b6"], [/stop|end|close|hide|off/i, "\u25a0"], [/reset|again|replay/i, "\u21bb"],
      [/clear|cancel|nope|bin/i, "\u2718"], [/plus|add|\+/i, "\uff0b"], [/minus|take|remove/i, "\u2212"], [/show|\bon\b/i, "\u25ce"]].filter(function (m) { return m[0].test(words); })[0];
    return found ? found[1] : "\u25cf";
  }
  function overlays(list, show) {
    document.getElementById("alerts").hidden = !show.overlays;
    var wanted = list.map(function (o) { return Object.assign({}, o, { buttons: o.buttons.filter(function (b) { return b.show; }), command: o.showCommand ? o.command : "" }); })
      .filter(function (o) { return o.buttons.length || o.command; });
    draw("alerts", wanted, function (host) {
      if (!wanted.length) host.appendChild(el("p", { "class": "soft", text: mod ? "No Alert Box is set up." : "Nothing chosen. Add overlays, or switch their buttons on in the dock's settings." }));
      wanted.sort(function (a, b) { return (b.overlay === "alert-box") - (a.overlay === "alert-box"); }).forEach(function (o) {
        var box = el("div", { "class": "one" }, [el("div", { "class": "dot " + (o.open ? "good" : ""), text: o.name + (o.open ? "" : " (not open)") })]);
        if (o.buttons.length) box.appendChild(tiles(o.buttons.map(function (b) {
          // The label's own aside, in brackets, goes under it in small words, so the button itself reads at a glance.
          var parts = /^(.*?)\s*(?:\((.*)\))?$/.exec(b.label);
          return tile(mark(b.field + " " + parts[1]), parts[1], parts[2] || "", "", function () {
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
        host.appendChild(el("div", { "class": "row" }, [el("span", { "class": "grow", text: x.who ? x.who + " followed (unnamed on stream)" : SAID[x.listener](x.event) }), button("Replay", function () { act("replay", { event: x.id }, "Showing it again."); })]));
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
      guest = s.remote === true;
      gear.hidden = mod || guest;
      var show = {};
      s.sections.forEach(function (x) { show[x.key] = x.show; });
      document.getElementById("main").hidden = choosing;
      document.getElementById("settings").hidden = !choosing;
      adBreak(s.ads);
      if (!mod) { after(s.report, show); asked(s.requests || []); bitFire(s.bits); bots(s.bots, show); quick(s.alerts, show, s.walkons, s.sounds); board(s.sounds, show); deck(s.deck, show); train(s.hypetrain, show); rewards(s.rewards, show); moderators(s.mod, show); modes(show, s.twitch.signedIn); }
      else ["after", "bots", "quick", "sounds", "deck", "modes", "hypetrain", "rewards", "mod"].forEach(function (id) { document.getElementById(id).hidden = true; });
      numbers(s.numbers, show);
      if (!mod) twitchParts(show, s.twitch.signedIn); else ["stream", "polls", "ads"].forEach(function (id) { document.getElementById(id).hidden = true; });
      songs(s.songs, show); overlays(s.overlays, show); chat(s.chatbot.problem, show); recent(s.activity, show);
      tabs();
      if (choosing) settings(s);
    }).catch(function (e) {
      var status = document.getElementById("status");
      status.textContent = mod ? e.message : "Stream Machine is not running"; status.className = "dot bad";
    });
  }
  // A tab with nothing on it is left off, and the one last looked at is come back to.
  var on = "live";
  try { on = window.localStorage.getItem("stream-machine-tab") || "live"; } catch (e) { /* remembered only until it is closed */ }
  function tabs() {
    var buttons = Array.prototype.slice.call(document.querySelectorAll("#tabs button"));
    var used = buttons.filter(function (b) { return Array.prototype.some.call(document.querySelectorAll('section[data-tab="' + b.getAttribute("data-tab") + '"]'), function (s) { return !s.hidden; }); });
    var shownTab = used.some(function (b) { return b.getAttribute("data-tab") === on; }) ? on : used.length ? used[0].getAttribute("data-tab") : "live";
    buttons.forEach(function (b) { b.hidden = used.indexOf(b) === -1; b.setAttribute("aria-selected", String(b.getAttribute("data-tab") === shownTab)); });
    document.getElementById("tabs").hidden = choosing || used.length < 2;
    document.getElementById("main").setAttribute("data-on", shownTab);
  }
  Array.prototype.forEach.call(document.querySelectorAll("#tabs button"), function (b) {
    b.addEventListener("click", function () { on = b.getAttribute("data-tab"); try { window.localStorage.setItem("stream-machine-tab", on); } catch (e) { /* as above */ } tabs(); window.scrollTo(0, 0); });
  });
  document.getElementById("stop-all").addEventListener("click", function () { ask("/api/stop", {}).then(function () { say("Stopped."); }).catch(function (e) { say(e.message, true); }); });
  var gear = document.getElementById("gear");
  gear.hidden = mod;
  var guest = false;                     // a moderator with full access: what the dock shows stays the streamer's choice
  gear.addEventListener("click", function () {
    choosing = !choosing;
    gear.textContent = choosing ? "Done" : "Settings";
    gear.setAttribute("aria-expanded", String(choosing));
    refresh();
  });
  refresh();
  setInterval(refresh, 2500);
}());
