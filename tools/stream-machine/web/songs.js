/* Copyright (c) 2026 Jordan Lee (https://ko-fi.com/journeyingjordan). Released under the MIT licence: this notice must be kept in copies and substantial portions of the code. See LICENSE. */
/* The dashboard's pages for song requests, and for the app itself: its updates and shortcuts. Names and song titles are only ever
 * put on the page as text. */
(function () {
  "use strict";
  var tab = "Setup";

  function songs(ui) {
    var el = ui.el, button = ui.button, api = ui.api, view = ui.view;
    var heading = el("p", { "class": "soft" }), body = el("div"), update = null, first = true;
    var tabs = el("div", { "class": "row", style: "margin-bottom:12px" });
    view.appendChild(el("h2", { text: "Song requests" }));
    view.appendChild(heading);
    view.appendChild(tabs);
    view.appendChild(body);
    var WORDS = { off: "Off.", waiting: "Not running yet.", starting: "Starting.", connected: "Listening to chat.", retrying: "Trying to reach chat again.", problem: "Stopped by a problem." };
    function say(d) { heading.textContent = !d.on ? "Song requests are off. Turn them on under Setup." : (WORDS[d.state] || d.state) + (d.detail ? " " + d.detail : ""); }
    function post(what, sent, words) { return api("songs/" + what, sent || {}).then(function (r) { if (words) ui.toast(words); redraw(); return r; }).catch(ui.failed); }
    function redraw() { first = true; refresh(); }
    function card(title, kids) { return el("div", { "class": "card", style: "margin-top:12px" }, [el("h2", { text: title })].concat(kids)); }

    var pages = {
      "Setup": function (d) {
        var on = el("input", { type: "checkbox", id: "songs-on", checked: d.on });
        on.addEventListener("change", function () { post("settings", { on: on.checked }, on.checked ? "Song requests are on." : "Song requests are off."); });
        body.appendChild(el("div", { "class": "row" }, [on, el("label", { "for": "songs-on", text: "Take song requests from chat" })]));
        body.appendChild(el("p", { "class": "soft", text: "It uses the Twitch sign-in under Connections and replies as that channel. Close the separate Song Request Bot first, or chat will be answered twice." }));
        var client = el("input", { type: "text", "class": "url", value: d.clientId, "aria-label": "Spotify Client ID", placeholder: "Spotify Client ID", autocomplete: "off" });
        var spotify = el("p", { "class": "soft" });
        body.appendChild(card("Spotify", [
          el("ol", { "class": "soft" }, [
            el("li", {}, ["In the ", el("a", { href: "https://developer.spotify.com/dashboard", target: "_blank", rel: "noopener", text: "Spotify developer dashboard" }), ", create an app with Web API ticked."]),
            el("li", {}, ["Give it this redirect address: ", el("code", { text: d.redirect })]),
            el("li", { text: "Paste its Client ID here, save it, then connect. Spotify Premium is needed." })]),
          el("div", { "class": "row" }, [client, button("Save", function () { post("settings", { clientId: client.value }, "Saved."); }),
            button("Connect Spotify", function () { post("connect"); }, "primary"), button("Disconnect", function () { post("disconnect"); }, "danger")]),
          spotify]));
        var files = el("input", { type: "file", accept: ".json", multiple: "multiple", style: "display:none" });
        files.addEventListener("change", function () {
          var read = {};
          Promise.all(Array.prototype.map.call(files.files, function (f) { return f.text().then(function (t) { read[f.name] = t; }); }))
            .then(function () { return post("bring", { files: read }).then(function (r) { if (r) ui.toast("Brought across " + r.taken.join(", ") + "."); }); });
        });
        body.appendChild(card("Coming from the Song Request Bot", [
          el("p", { "class": "soft", text: "Choose config.json, spotify-login.json and blacklist.json from its folder, all at once if you like. Your commands, limits, reward, Spotify sign-in and blocked songs come across. Its Twitch details are not read." }),
          button("Choose the files", function () { files.click(); }), files]));
        var reward = el("input", { type: "text", value: d.rewardId, "aria-label": "Reward ID", placeholder: "No reward", "class": "url" });
        var title = el("input", { type: "text", value: "Spotify Song Request", "aria-label": "Reward title" }), cost = el("input", { type: "number", value: "500", min: "1", style: "width:100px", "aria-label": "Reward cost" });
        body.appendChild(card("Channel Points reward (optional)", [
          el("div", { "class": "row" }, [reward, button("Save", function () { post("settings", { rewardId: reward.value }, "Saved."); })]),
          el("div", { "class": "row", style: "margin-top:8px" }, [title, cost, button("Create a reward", function () { post("reward", { title: title.value, cost: parseInt(cost.value, 10) }, "The reward is made."); })]),
          el("p", { "class": "soft", text: "Twitch only lets the app that made a reward pause it, so make a new one here if you want !togglesr to pause it too." })]));
        return function (now) { spotify.textContent = now.spotify.note || (now.spotify.connected ? "Spotify is connected." : "Spotify is not connected."); };
      },
      "Queue": function () {
        var now = el("p"), table = el("table"), shown = "";
        body.appendChild(el("div", { "class": "row" }, [button("Skip this song", function () { post("queue", { action: "skip" }, "Skipping."); })]));
        body.appendChild(now); body.appendChild(table);
        return function () {
          fetch("/queue.json").then(function (r) { return r.json(); }).then(function (q) {
            var key = JSON.stringify([q.ok, q.now && q.now.uri, q.queue]);
            if (key === shown) return;
            shown = key; table.textContent = "";
            now.textContent = q.now ? "Playing: " + q.now.artist + " - " + q.now.title + (q.now.requested_by ? " (asked for by " + q.now.requested_by + ")" : "") : "Nothing to show yet. The queue appears a few seconds after the bot connects, while Spotify is playing.";
            (q.queue || []).forEach(function (s, i) {
              table.appendChild(el("tr", {}, [el("td", { "class": "soft", text: i + 1 }), el("td", { text: s.artist + " - " + s.title }), el("td", { "class": "soft", text: s.requested_by || "" }),
                el("td", { "class": "soft", text: s.wait_seconds === null ? "" : "in about " + Math.round(s.wait_seconds / 60) + " min" }),
                el("td", {}, [button("Remove", function () { post("queue", { action: "remove", uri: s.uri, label: s.artist + " - " + s.title }, "It will be skipped when it comes up."); })])]));
            });
          }).catch(function () {});
        };
      },
      "Commands": function (d) {
        var inputs = {};
        body.appendChild(el("p", { "class": "soft", text: "A blank reply says nothing. A running bot picks up changes within a second." }));
        Object.keys(d.commands).forEach(function (key) {
          var c = d.commands[key], on = el("input", { type: "checkbox", checked: c.enabled, "aria-label": key + " enabled" });
          var name = el("input", { type: "text", value: c.name, "aria-label": key + " command", style: "width:150px" });
          var access = el("select", { "aria-label": key + " who may use it" }, d.access.map(function (a) { return el("option", { value: a, text: a, selected: a === c.access }); }));
          var replies = {};
          var box = el("details", {}, [el("summary", { text: key }), el("div", { "class": "row" }, [on, el("span", { text: "On" }), name, access])].concat(Object.keys(c.replies).map(function (r) {
            replies[r] = el("textarea", { rows: "2", style: "width:100%", value: c.replies[r], "aria-label": key + " reply " + r });
            var fields = d.placeholders[key][r];
            return el("div", { "class": "field wide" }, [el("label", { text: r + (fields.length ? ": " + fields.map(function (f) { return "{" + f + "}"; }).join(" ") : "") }), replies[r]]);
          })));
          inputs[key] = function () { var said = {}; Object.keys(replies).forEach(function (r) { said[r] = replies[r].value; }); return { name: name.value, access: access.value, enabled: on.checked, replies: said }; };
          body.appendChild(box);
        });
        body.appendChild(el("p", { style: "margin-top:12px" }, [button("Save commands", function () {
          var all = {}; Object.keys(inputs).forEach(function (k) { all[k] = inputs[k](); });
          api("songs/settings", { commands: all }).then(function () { ui.toast("Saved."); }).catch(ui.failed);
        }, "primary")]));
      },
      "Limits": function (d) {
        var inputs = {};
        d.limits.forEach(function (l) {
          inputs[l.key] = el("input", { type: "number", value: l.value, min: l.min, max: l.max, "aria-label": l.label });
          body.appendChild(el("div", { "class": "field" }, [el("label", { text: l.label }), el("div", { "class": "control" }, [inputs[l.key]])]));
        });
        body.appendChild(el("p", {}, [button("Save limits", function () {
          var all = {}; Object.keys(inputs).forEach(function (k) { all[k] = parseInt(inputs[k].value, 10); });
          api("songs/settings", { limits: all }).then(function () { ui.toast("Saved."); }).catch(ui.failed);
        }, "primary")]));
      },
      "Blocked songs": function () {
        var link = el("input", { type: "text", "class": "url", "aria-label": "Spotify track link", placeholder: "Paste a Spotify track link" }), table = el("table"), shown = null;
        body.appendChild(el("div", { "class": "row" }, [link, button("Block", function () { post("block", { links: link.value }).then(function (r) { if (r) ui.toast(r.said.join(" ")); }); }, "primary")]));
        body.appendChild(table);
        return function (d) {
          var key = JSON.stringify(d.blocked);
          if (key === shown) return;
          shown = key; table.textContent = "";
          if (!d.blocked.length) table.appendChild(el("tr", {}, [el("td", { "class": "soft", text: "Nothing is blocked." })]));
          d.blocked.forEach(function (b) { table.appendChild(el("tr", {}, [el("td", { text: b.label }), el("td", {}, [button("Unblock", function () { post("unblock", { uri: b.uri }); })])])); });
        };
      },
      "Log": function () {
        var out = el("pre", { "class": "soft", style: "white-space:pre-wrap" });
        body.appendChild(out);
        return function (d) { out.textContent = d.log.join("\n") || "Nothing yet."; };
      }
    };

    function refresh() {
      api("songs").then(function (d) {
        if (!body.isConnected) return;
        say(d);
        if (first) { first = false; body.textContent = ""; update = pages[tab](d) || null; }
        if (update) update(d);
      }).catch(function (e) { heading.textContent = e.message; });
    }
    Object.keys(pages).forEach(function (name) {
      tabs.appendChild(el("button", { type: "button", text: name, "aria-pressed": String(name === tab), onclick: function (e) {
        tab = name;
        Array.prototype.forEach.call(tabs.children, function (b) { b.setAttribute("aria-pressed", String(b === e.target)); });
        redraw();
      } }));
    });
    ui.onRefresh(refresh);
    refresh();
  }

  function app(ui) {
    var el = ui.el, button = ui.button, api = ui.api, view = ui.view;
    var line = el("p"), more = el("p", { "class": "soft" });
    var auto = el("input", { type: "checkbox", id: "auto-update" });
    function ask(what, sent) { return api("update/" + what, sent || {}).then(ui.load).catch(ui.failed); }
    var now = button("Update and restart", function () {
      if (!window.confirm("Update now? The overlays and song requests stop for a few seconds.")) return;
      api("update/now", {}).then(function () { ui.toast("Restarting with the new version."); }).catch(ui.failed);
    }, "primary");
    var back = button("Go back a version", function () {
      if (!window.confirm("Go back to the version before the last update? The app restarts.")) return;
      api("update/back", {}).then(function () { ui.toast("Going back."); }).catch(ui.failed);
    });
    auto.addEventListener("change", function () { ask("auto", { on: auto.checked }); });
    view.appendChild(el("h2", { text: "App and updates" }));
    view.appendChild(el("div", { "class": "card" }, [el("h2", { text: "Updates" }), line, more,
      el("div", { "class": "row" }, [button("Check now", function () { ask("check"); }), now, back]),
      el("div", { "class": "row", style: "margin-top:8px" }, [auto, el("label", { "for": "auto-update", text: "Download new versions by itself. They go in the next time the app is opened, never in the middle of a stream." })])]));
    var menu = ui.state().menu;
    function shortcut(action, kind) { api("shortcut", { action: action, kind: kind }).then(function (r) { ui.toast(r.said); }).catch(ui.failed); }
    view.appendChild(el("div", { "class": "card", style: "margin-top:12px" }, [el("h2", { text: "Shortcuts" }),
      el("div", { "class": "row" }, [button("Add to desktop", function () { shortcut("add", "desktop"); }), button("Add to " + menu, function () { shortcut("add", "menu"); }),
        button("Remove shortcuts", function () { shortcut("remove"); }, "danger")])]));
    var WORDS = { unknown: "Not checked yet.", current: "This is the newest version.", available: "A newer version is out.", ready: "A newer version is downloaded.", checkout: "", error: "The check did not work." };
    function draw() {
      var u = ui.state().update;
      line.textContent = "Version " + u.version + ". " + (WORDS[u.state] || "") + (u.latest ? " (" + u.latest + ")" : "");
      more.textContent = u.message || (u.canRestart ? "" : "To update from here, open the app with Open-Stream-Machine or start.sh.");
      now.hidden = !(u.state === "ready" || u.state === "available"); now.disabled = !u.canRestart;
      back.hidden = !u.canGoBack; back.disabled = !u.canRestart; auto.checked = u.auto;
    }
    if (window.StreamExtras) window.StreamExtras(ui);
    ui.onRefresh(draw);
    draw();
  }

  window.StreamViews = { songs: songs, app: app };
}());
