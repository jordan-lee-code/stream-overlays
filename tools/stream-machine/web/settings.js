/* Copyright (c) 2026 Jordan Lee (https://ko-fi.com/journeyingjordan). Released under the MIT licence: this notice must be kept in copies and substantial portions of the code. See LICENSE. */
/* The app's own settings: shortcuts and its window, updates, emotes, the moderators' page and backups. */
(function () {
  "use strict";
  var tab = "General";

  function settings(ui) {
    var el = ui.el, button = ui.button, api = ui.api, view = ui.view, body = el("div"), update = null;
    var wanted = ui.wanted("settings");
    if (wanted) tab = wanted;
    function card(title, kids) { return el("div", { "class": "card", style: "margin-top:12px" }, [el("h2", { text: title })].concat(kids.filter(Boolean))); }
    function soft(text) { return el("p", { "class": "soft", text: text }); }
    function row(kids) { return el("div", { "class": "row", style: "margin-top:6px" }, kids); }
    function tick(label, on) { var box = el("input", { type: "checkbox", checked: on }); return { box: box, node: el("label", { "class": "row" }, [box, el("span", { text: label })]) }; }
    function text(value, label, more) { return el("input", Object.assign({ type: "text", value: value || "", "aria-label": label, "class": "url" }, more || {})); }

    var pages = {
      "General": function (s) {
        var had = el("p", { "class": "soft" }), menu = s.menu;
        function shortcut(action, kind) {
          api("shortcut", { action: action, kind: kind }).then(function (r) { ui.toast(r.said); return ui.load(); }).catch(ui.failed);
        }
        var desktop = button("Add a desktop shortcut", function () { shortcut("add", "desktop"); }, "primary");
        var entry = button("Add to the " + menu, function () { shortcut("add", "menu"); }, "primary");
        body.appendChild(card("Shortcuts", [soft("Open Stream Machine like any other app, with its own icon. A shortcut starts it from the folder it is in now, so keep the folder where it is."),
          row([desktop, entry, button("Remove shortcuts", function () { shortcut("remove"); }, "danger")]), had]));
        var close = el("select", { "aria-label": "When I close the window" }, [["taskbar", "Minimise to the taskbar and keep running"], ["quit", "Quit Stream Machine"]].map(function (o) { return el("option", { value: o[0], text: o[1], selected: s.window.close === o[0] }); }));
        close.addEventListener("change", function () { api("window", { close: close.value }).then(function () { ui.toast("Saved."); return ui.load(); }).catch(ui.failed); });
        body.appendChild(card("The app's window", [el("label", { "class": "row" }, [el("span", { text: "When I close the window" }), close]),
          soft("While you are live, closing always goes to the taskbar, so your overlays stay up. The window's own minimise button works as usual, and Quit at the top stops everything."),
          s.window.taskbar ? null : soft("This Python has no Tkinter, so there is no taskbar entry: the app carries on out of sight, and opening it again brings the window back. On Linux install python3-tk, or on a Mac use Python from python.org."),
          soft("Sharing a single game or window does not include Stream Machine, but sharing your whole screen does, so minimise it first.")]));
        var auto = tick("Start Stream Machine when this computer is signed in to", s.startup.on), script = el("p", { "class": "soft" });
        auto.box.addEventListener("change", function () { api("startup", { on: auto.box.checked }).then(function () { ui.toast("Saved."); return ui.load(); }).catch(function (e) { auto.box.checked = !auto.box.checked; ui.failed(e); }); });
        body.appendChild(card("Setting up", [soft("Walk through Twitch, an overlay, OBS, song requests and tips again."), row([button("Open the setup guide", function () { ui.setUp(); })])]));
        body.appendChild(card("Starting by itself", [auto.node, soft("It starts quietly in the taskbar, with no window."),
          row([button("Make a script that starts it with OBS", function () {
            api("startup/obs", {}).then(function (r) { script.textContent = "In OBS, open Tools, then Scripts, press +, and choose " + r.path; }).catch(ui.failed);
          })]), script]));
        body.appendChild(card("Addresses", [soft("Your overlays are at http://127.0.0.1:" + s.port + "/o/ followed by their names. The port is remembered and never changes by itself, so OBS does not need setting up again, even after an update or a restore. If something else takes it, the app says so and does not move.")]));
        return function (now) {
          var there = now.shortcuts, words = [];
          if (there.desktop !== null) words.push("Desktop shortcut: " + (there.desktop ? "added" : "not added") + ".");
          if (there.menu !== null) words.push("In the " + menu + ": " + (there.menu ? "yes" : "no") + ".");
          had.textContent = words.join(" ");
        };
      },
      "Updates": function () {
        var line = el("p"), more = soft(""), auto = el("input", { type: "checkbox", id: "auto-update" });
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
        body.appendChild(card("Updates", [line, more, row([button("Check now", function () { ask("check"); }), now, back]),
          row([auto, el("label", { "for": "auto-update", text: "Download new versions by itself. They go in the next time the app is opened, never in the middle of a stream." })])]));
        var WORDS = { unknown: "Not checked yet.", current: "This is the newest version.", available: "A newer version is out.", ready: "A newer version is downloaded.", checkout: "", error: "The check did not work." };
        return function (s) {
          var u = s.update;
          line.textContent = "Version " + u.version + ". " + (WORDS[u.state] || "") + (u.latest ? " (" + u.latest + ")" : "");
          more.textContent = u.message || (u.canRestart ? "" : "To update from here, open the app with Open-Stream-Machine or start.sh.");
          now.hidden = !(u.state === "ready" || u.state === "available"); now.disabled = !u.canRestart;
          back.hidden = !u.canGoBack; back.disabled = !u.canRestart; auto.checked = u.auto;
        };
      },
      "Emotes": function () {
        var boxes = [["7tv", "7TV"], ["bttv", "BetterTTV"], ["ffz", "FrankerFaceZ"]].map(function (k) { return { key: k[0], tick: tick(k[1], false) }; });
        var count = soft("");
        boxes.forEach(function (b) {
          b.tick.box.addEventListener("change", function () { var sent = {}; boxes.forEach(function (x) { sent[x.key] = x.tick.box.checked; }); api("emotes", sent).then(function () { ui.toast("Saved. They load in a moment."); return ui.load(); }).catch(ui.failed); });
        });
        body.appendChild(card("Extra emotes in chat", [soft("Switching one on asks that service for its emotes and your channel's, which tells it your channel's number.")].concat(boxes.map(function (b) { return b.tick.node; }), [count])));
        return function (s) {
          boxes.forEach(function (b) { b.tick.box.checked = s.emotes[b.key]; });
          count.textContent = s.emotes.count + " extra emotes loaded. " + s.emotes.note;
        };
      },
      "Moderators": function (s) {
        var mod = tick("Let moderators open a control page", s.mod.on), host = el("div"), drawn = "";
        function tunnelRow(which) {
          var t = ui.state().tunnels[which], line = soft(""), start = button("Start a tunnel for me", function () { run(true); }, "primary"), stop = button("Stop the tunnel", function () { run(false); });
          function run(on) {
            api("tunnel/" + which, { on: on }).then(function () { ui.toast(on ? "Starting the tunnel." : "Stopped."); setTimeout(function () { ui.load().then(function () { drawn = ""; draw(ui.state().mod); }); }, on ? 6000 : 300); }).catch(ui.failed);
          }
          start.hidden = t.running; stop.hidden = !t.running; start.disabled = !t.installed;
          line.textContent = !t.installed ? "To have the app start the tunnel, install Cloudflare's cloudflared. " + t.how
            : t.running ? (t.address || t.note) : "A quick tunnel needs no account, and gets a new address each time it is started.";
          return el("div", {}, [row([start, stop]), line]);
        }
        function change(sent) { return api("mod", sent).then(function (m) { draw(m); return ui.load(); }).catch(ui.failed); }
        function linkRow(m, label, whole, ending) {
          var box = text(whole || ending, label, { type: "password", readonly: "readonly" });
          return row([el("span", { text: label }), box,
            button("Copy the whole link", function () {
              if (!whole) { ui.toast("Put your tunnel's address in above first, and the whole link can be copied.", true); return; }
              ui.copyText(whole);
            }, "primary"),
            button("Copy the ending only", function () { ui.copyText(ending); })]);
        }
        function draw(m) {
          var now = JSON.stringify(m);
          if (now === drawn) return;
          drawn = now;
          host.textContent = "";
          if (!m.on) return;
          if (m.problem) host.appendChild(el("p", { style: "color:var(--bad)", text: m.problem }));
          var address = text(m.address, "Your tunnel's address", { placeholder: "https://example.trycloudflare.com" });
          host.appendChild(tunnelRow("mod"));
          host.appendChild(el("ol", { "class": "soft" }, [el("li", {}, [el("span", { text: "Point a tunnel, such as a Cloudflare Tunnel, at " }), el("code", { text: "http://127.0.0.1:" + m.port }), el("span", { text: " only." })]),
            el("li", { text: "Put the tunnel's address in the box below and save it." }),
            el("li", { text: "Copy a whole link and send it to your moderator privately." })]));
          host.appendChild(row([el("span", { text: "Tunnel address" }), address, button("Save", function () { change({ address: address.value }).then(function () { ui.toast("Saved."); }); })]));
          host.appendChild(el("h3", { text: "Control page" }));
          host.appendChild(linkRow(m, "Link", m.link, m.path));
          host.appendChild(soft("The song queue and what just happened, skipping and removing songs, replaying an alert, and skipping, holding or clearing alerts. Nothing else."));
          host.appendChild(el("h3", { text: "Full access" }));
          var full = tick("Also give a full access link, for a moderator you would trust with your stream", m.full);
          full.box.addEventListener("change", function () {
            if (full.box.checked && !window.confirm("Full access lets whoever has the link change your overlays, run the bots and write in chat as you. Switch it on?")) { full.box.checked = false; return; }
            change({ full: full.box.checked });
          });
          host.appendChild(full.node);
          if (m.full) {
            host.appendChild(linkRow(m, "Full access link", m.fullLink, m.fullPath));
            host.appendChild(soft("They can add and change overlays and themes and save them to your stream, press overlay buttons and send commands, start and stop the bots, run the song queue and its commands and limits, edit the chat bot and rewards, write in chat and shout out as you, make clips and markers, and read your stream reports."));
            host.appendChild(soft("They cannot see or change any sign-in, key or token, connect or disconnect accounts, reach OBS setup, update, restart or quit the app, make or restore backups, upload files, remove overlays, or change who has access. Switching this off ends their access at once, and switching it on again makes a new link."));
          }
          host.appendChild(row([button("Make new links", function () {
            if (window.confirm("Make new links? The old ones stop working.")) api("mod/newkey", {}).then(draw).catch(ui.failed);
          }, "danger")]));
        }
        mod.box.addEventListener("change", function () { change({ on: mod.box.checked }); });
        body.appendChild(card("Moderators", [mod.node, host]));
        draw(s.mod);
      },
      "Backup": function () {
        var autoHost = el("div");
        function fetchFile(path, sent, name) {
          return fetch("/api/" + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(sent) })
            .then(function (r) { if (!r.ok) throw new Error("The backup could not be made."); return r.blob(); }).then(function (b) { ui.save(name, b); });
        }
        function drawAuto(a) {
          autoHost.textContent = "";
          var on = tick("Back up by itself when the app opens and once a day, keeping the last fourteen", a.on);
          on.box.addEventListener("change", function () { api("backups/auto", { on: on.box.checked }).then(drawAuto).catch(ui.failed); });
          autoHost.appendChild(on.node);
          if (a.problem) autoHost.appendChild(el("p", { style: "color:var(--bad)", text: a.problem }));
          autoHost.appendChild(row([button("Make one now", function () { api("backups/now", {}).then(drawAuto).catch(ui.failed); })]));
          a.kept.forEach(function (k) {
            autoHost.appendChild(row([el("span", { "class": "grow", text: new Date(k.at * 1000).toLocaleString() + " (" + Math.max(1, Math.round(k.size / 1024)) + " KB)" }),
              button("Download", function () { fetchFile("backups/get", { name: k.name }, k.name).catch(ui.failed); }),
              button("Restore", function () {
                if (window.confirm("Replace what is set up here with this backup? Stream Machine restarts.")) api("backups/restore", { name: k.name }).then(function (d) { ui.toast(d.restarting ? "Restoring and restarting." : "Ready. Open Stream Machine again to finish."); }).catch(ui.failed);
              })]));
          });
        }
        api("backups").then(drawAuto).catch(ui.failed);
        var file = el("input", { type: "file", accept: ".zip", style: "display:none", onchange: function () {
          if (!file.files[0] || !window.confirm("Replace what is set up here with what is in that backup? Stream Machine restarts.")) return;
          fetch("/api/restore", { method: "POST", headers: { "Content-Type": "application/octet-stream" }, body: file.files[0] }).then(function (r) { return r.json().then(function (d) { if (!r.ok) throw new Error(d.error); ui.toast(d.restarting ? "Restoring and restarting." : "Ready. Open Stream Machine again to finish."); }); }).catch(ui.failed);
        } });
        body.appendChild(card("Backup", [soft("Overlays, themes, counts, past streams, sounds, pictures and song settings in one file. Sign-ins are never in it, so you sign in again on a new computer."),
          row([button("Download a backup", function () {
            fetch("/api/backup", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" }).then(function (r) { if (!r.ok) throw new Error("The backup could not be made.");
              var left = parseInt(r.headers.get("X-Left-Out"), 10) || 0;
              if (left) ui.toast(left + (left === 1 ? " file was" : " files were") + " too big to fit and " + (left === 1 ? "is" : "are") + " not in this backup. Copy your files folder as well.", true);
              return r.blob(); })
              .then(function (b) { ui.save("stream-machine-backup-" + new Date().toISOString().slice(0, 10) + ".zip", b); }).catch(ui.failed);
          }, "primary"), button("Restore from a backup", function () { file.click(); }), file])]));
        body.appendChild(card("Automatic backups", [autoHost]));
      }
    };

    var tabs = el("div", { "class": "row", role: "group", "aria-label": "Settings" });
    function open(name) {
      tab = pages[name] ? name : "General";
      Array.prototype.forEach.call(tabs.children, function (b) { b.setAttribute("aria-pressed", String(b.textContent === tab)); });
      body.textContent = "";
      update = pages[tab](ui.state()) || null;
      if (update) update(ui.state());
    }
    Object.keys(pages).forEach(function (name) { tabs.appendChild(el("button", { type: "button", text: name, onclick: function () { open(name); } })); });
    view.appendChild(el("h2", { text: "Settings" }));
    view.appendChild(tabs);
    view.appendChild(body);
    ui.onRefresh(function () { if (update) update(ui.state()); });
    open(tab);
  }

  window.StreamViews.app = settings;
}());
