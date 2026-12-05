/* Copyright (c) 2026 Jordan Lee (https://ko-fi.com/journeyingjordan). Released under the MIT licence: this notice must be kept in copies and substantial portions of the code. See LICENSE. */
/* The dashboard's pages for getting ready, running the stream, the chat bot, past streams, rewards and OBS, and the parts of
 * the app's own page that are about moderators, emotes and backups. Names from chat are only ever put on the page as text. */
(function () {
  "use strict";

  function parts(ui) {
    var el = ui.el;
    return {
      card: function (title, kids) { return el("div", { "class": "card", style: "margin-top:12px" }, [el("h2", { text: title })].concat(kids)); },
      soft: function (text) { return el("p", { "class": "soft", text: text }); },
      row: function (kids) { return el("div", { "class": "row", style: "margin-top:6px" }, kids); },
      field: function (label, input) { return el("div", { "class": "field" }, [el("label", { text: label }), el("div", { "class": "control" }, [input])]); },
      tick: function (label, on) { var box = el("input", { type: "checkbox", checked: on }); return { box: box, node: el("label", { "class": "row" }, [box, el("span", { text: label })]) }; },
      number: function (value, min, max, label) { return el("input", { type: "number", value: value, min: min, max: max, "aria-label": label, style: "width:90px" }); },
      text: function (value, label, more) { return el("input", Object.assign({ type: "text", value: value || "", "aria-label": label, placeholder: label }, more || {})); },
      found: function (path) { return ui.api(path).then(function (d) { return d.found; }); }
    };
  }

  function ready(ui) {
    var el = ui.el, button = ui.button, view = ui.view, p = parts(ui), list = el("div");
    function show(found) {
      list.textContent = "";
      var order = { bad: 0, warn: 1, good: 2 };
      found.slice().sort(function (a, b) { return order[a.state] - order[b.state]; }).forEach(function (x) {
        list.appendChild(el("div", { "class": "row", style: "padding:6px 0;border-bottom:1px solid var(--rule)" }, [el("span", { "class": "dot " + x.state }), el("strong", { text: x.name }), el("span", { "class": "soft", text: x.detail })]));
      });
    }
    function check() { ui.api("ready", {}).then(function (d) { show(d.found); ui.toast("Checked."); }).catch(ui.failed); }
    view.appendChild(el("h2", { text: "Ready to go live?" }));
    view.appendChild(p.row([button("Check again, OBS too", check, "primary"), button("Show a test alert", function () {
      var boxes = ui.state().overlays.filter(function (o) { return o.overlay === "alert-box" && o.open; });
      if (!boxes.length) { ui.toast("No Alert Box is open in OBS.", true); return; }
      boxes.forEach(function (o) { ui.api("control/press", { id: o.id, field: "testFollow" }).catch(ui.failed); });
      ui.toast("Sent. Look for it on stream.");
    })]));
    view.appendChild(list);
    p.found("ready").then(show).catch(ui.failed);
  }

  function control(ui) {
    var el = ui.el, button = ui.button, view = ui.view, p = parts(ui);
    var address = "http://127.0.0.1:" + ui.state().port + "/dock";
    view.appendChild(el("h2", { text: "Control" }));
    view.appendChild(p.soft("Press Settings at its top to choose what it shows. This is also an OBS dock. In OBS, open Docks, then Custom Browser Docks, give it a name, paste this address and press Apply."));
    view.appendChild(p.row([p.text(address, "OBS dock address", { readonly: "readonly", "class": "url" }), button("Copy", function () { ui.copyText(address); })]));
    view.appendChild(el("iframe", { src: "/dock", title: "Control", style: "margin-top:12px;width:100%;max-width:640px;height:70vh;border:1px solid var(--rule);border-radius:12px" }));
  }

  function chatbot(ui) {
    var el = ui.el, button = ui.button, view = ui.view, p = parts(ui);
    view.appendChild(el("h2", { text: "Chat bot" }));
    view.appendChild(p.soft("It writes as the channel you signed in with. In a reply, {user} is who asked, {arg} is what they typed after the command, and {count} counts each use."));
    p.found("chatbot").then(function (d) {
      var s = d.settings, commands = [], timers = [];
      var running = p.tick("The chat bot is running (the dock can start and stop it too)", d.on);
      running.box.addEventListener("change", function () { ui.api("control/chatbot", { on: running.box.checked }).then(function () { ui.toast("Saved."); }).catch(ui.failed); });
      view.appendChild(running.node);
      if (d.problem) view.appendChild(el("p", { style: "color:var(--bad)", text: d.problem }));
      var commandHost = el("div"), timerHost = el("div");
      function addCommand(c) {
        var one = { name: p.text(c.name, "!command", { style: "width:130px" }), reply: p.text(c.reply, "What it says", { "class": "grow", maxlength: "450" }),
          access: el("select", { "aria-label": "Who may use it" }, d.access.map(function (a) { return el("option", { value: a, text: a, selected: a === c.access }); })),
          cooldown: p.number(c.cooldown === undefined ? 10 : c.cooldown, 0, 3600, "Seconds between uses"), on: p.tick("On", c.on !== false) };
        var used = d.counts[c.name];
        one.node = p.row([one.name, one.reply, one.access, one.cooldown, one.on.node,
          used ? button("Count " + used + ", start again", function (e) { ui.api("chatbot/reset", { name: c.name }).then(function () { e.target.remove(); }).catch(ui.failed); }) : null,
          button("Remove", function () { commands.splice(commands.indexOf(one), 1); one.node.remove(); }, "danger")]);
        commands.push(one); commandHost.appendChild(one.node);
      }
      function addTimer(t) {
        var one = { text: p.text(t.text, "What it says", { "class": "grow", maxlength: "450" }), minutes: p.number(t.minutes || 20, 5, 720, "Every so many minutes"),
          lines: p.number(t.lines === undefined ? 5 : t.lines, 0, 1000, "Chat messages needed since last time"), on: p.tick("On", t.on !== false) };
        one.node = p.row([one.text, el("span", { text: "every" }), one.minutes, el("span", { text: "min, after" }), one.lines, el("span", { text: "chat lines" }), one.on.node,
          button("Remove", function () { timers.splice(timers.indexOf(one), 1); one.node.remove(); }, "danger")]);
        timers.push(one); timerHost.appendChild(one.node);
      }
      var live = p.tick("Only while the stream is live", s.liveOnly);
      var raid = p.tick("Shout out raiders", s.shoutout.raid), official = p.tick("Use Twitch's own shoutout too", s.shoutout.official), so = p.tick("Let moderators type !so @name", s.shoutout.command);
      var fewest = p.number(s.shoutout.minViewers, 0, 100000, "Fewest raiders"), words = p.text(s.shoutout.message, "Shoutout message: {name} {login} {viewers}", { "class": "grow" });
      view.appendChild(p.card("Commands", [commandHost, p.row([button("Add a command", function () { addCommand({ name: "!", reply: "" }); })])]));
      view.appendChild(p.card("Timed messages", [live.node, timerHost, p.row([button("Add a timed message", function () { addTimer({}); })])]));
      view.appendChild(p.card("Shoutouts", [raid.node, p.row([el("span", { text: "With at least" }), fewest, el("span", { text: "viewers" })]), p.row([words]), official.node, so.node]));
      view.appendChild(p.row([button("Save the chat bot", function () {
        ui.api("chatbot", {
          commands: commands.map(function (c) { return { name: c.name.value, reply: c.reply.value, access: c.access.value, cooldown: parseInt(c.cooldown.value, 10), on: c.on.box.checked }; }),
          timers: timers.map(function (t) { return { text: t.text.value, minutes: parseInt(t.minutes.value, 10), lines: parseInt(t.lines.value, 10), on: t.on.box.checked }; }),
          liveOnly: live.box.checked,
          shoutout: { raid: raid.box.checked, official: official.box.checked, command: so.box.checked, minViewers: parseInt(fewest.value, 10), message: words.value }
        }).then(function () { ui.toast("Saved."); }).catch(ui.failed);
      }, "primary")]));
      s.commands.forEach(addCommand); s.timers.forEach(addTimer);
    }).catch(ui.failed);
  }

  function streams(ui) {
    var el = ui.el, button = ui.button, view = ui.view, p = parts(ui);
    view.appendChild(el("h2", { text: "Streams" }));
    view.appendChild(p.soft("What happened while each stream was live and the app was running. Subs include gifted ones."));
    var averages = el("div", { "class": "card", style: "margin-bottom:18px" });
    view.appendChild(averages);
    window.StreamTrends(ui, averages);
    view.appendChild(el("h2", { text: "Each stream" }));
    p.found("history").then(function (list) {
      if (!list.length) view.appendChild(p.soft("No streams yet. The first appears when you next go live with the app open."));
      list.forEach(function (s) {
        var tips = Object.keys(s.tips).map(function (c) { return s.tips[c] + " " + c; }).join(", ") || "none";
        var kids = [el("p", { text: "Subs " + s.subs + " (" + s.gifted + " gifted) · Bits " + s.bits + " · Tips " + tips + " · Follows " + s.follows + " · Raids " + s.raids + " (" + s.raiders + " viewers) · Redemptions " + s.redemptions })];
        [["gift", "Top gifters"], ["bits", "Top cheerers"], ["tip", "Top tippers"]].forEach(function (k) {
          if (s.top[k[0]]) kids.push(p.soft(k[1] + ": " + s.top[k[0]].map(function (x) { return x[0] + " " + x[1]; }).join(", ")));
        });
        kids.push(button("See the report", function () { ui.openReport(s.id); }, "primary"));
        kids.push(button("Download as a spreadsheet", function () {
          ui.api("history/sheet", { index: s.index }).then(function (d) { ui.save("stream-" + new Date(s.started * 1000).toISOString().slice(0, 10) + ".csv", new Blob([d.csv], { type: "text/csv" })); }).catch(ui.failed);
        }));
        view.appendChild(p.card(new Date(s.started * 1000).toLocaleString() + (s.ended ? "" : " (live)"), kids));
      });
    }).catch(ui.failed);
  }

  function rewards(ui) {
    var el = ui.el, button = ui.button, view = ui.view, p = parts(ui), rules = [], host = el("div");
    var stage = ui.state().stage;
    view.appendChild(el("h2", { text: "Rewards" }));
    view.appendChild(p.soft("What a channel point reward sets off. Sounds, pictures and words play on the stage, a browser source of its own: make it the size of your canvas, above everything else."));
    view.appendChild(p.row([p.text(stage.url, "Stage address", { readonly: "readonly", "class": "url" }), button("Copy", function () { ui.copyText(stage.url); }),
      button("Add to OBS", function () { ui.addToObs("stage"); }), el("span", { "class": "soft", text: stage.open ? "Open." : "Not open yet." })]));
    var scenes = el("datalist", { id: "scenes" });
    ui.api("obs/look", {}).then(function (d) { d.scenes.forEach(function (s) { scenes.appendChild(el("option", { value: s })); }); }).catch(function () {});
    function add(r) {
      var one = { reward: p.text(r.reward, "Reward name, exactly as on Twitch", { "class": "grow" }), words: p.text(r.words, "Words on stream: {user} {input} {reward}", { "class": "grow" }),
        message: p.text(r.message, "Say in chat: {user} {input} {reward}", { "class": "grow" }), sound: p.text(r.sound, "Sound", { "class": "grow" }), picture: p.text(r.picture, "Picture", { "class": "grow" }),
        scene: p.text(r.scene, "Change OBS to this scene", { list: "scenes", "class": "grow" }), volume: p.number(r.volume === undefined ? 70 : r.volume, 0, 100, "Volume"),
        seconds: p.number(r.seconds || 8, 1, 120, "Seconds"), back: p.tick("Change back afterwards", r.back), on: p.tick("On", r.on !== false) };
      function chooser(input, accept, label) {
        var file = el("input", { type: "file", accept: accept, style: "display:none", onchange: function () { if (file.files[0]) ui.upload(file.files[0], input, function () {}); } });
        return [button(label, function () { file.click(); }), file];
      }
      one.node = el("div", { "class": "card", style: "margin-top:12px" }, [p.row([one.reward, one.on.node]), p.row([one.words]),
        p.row([one.sound].concat(chooser(one.sound, ".mp3,.wav,.ogg,.m4a,.webm", "Choose a sound"), [el("span", { text: "volume" }), one.volume])),
        p.row([one.picture].concat(chooser(one.picture, ".png,.jpg,.jpeg,.gif,.webp", "Choose a picture"), [el("span", { text: "seconds" }), one.seconds])),
        p.row([one.scene, one.back.node]), p.row([one.message]),
        p.row([button("Test (save first)", function () {
          ui.api("actions/test", { index: rules.indexOf(one) }).then(function (d) { ui.toast(d.problem || (d.open ? "Played." : "The stage is not open."), !!d.problem || !d.open); }).catch(ui.failed);
        }), button("Remove", function () { rules.splice(rules.indexOf(one), 1); one.node.remove(); }, "danger")])]);
      rules.push(one); host.appendChild(one.node);
    }
    view.appendChild(scenes); view.appendChild(host);
    view.appendChild(p.row([button("Add a reward action", function () { add({}); }), button("Save", function () {
      ui.api("actions", { rules: rules.map(function (r) {
        return { reward: r.reward.value, words: r.words.value, message: r.message.value, sound: r.sound.value, picture: r.picture.value, scene: r.scene.value,
          volume: parseInt(r.volume.value, 10), seconds: parseInt(r.seconds.value, 10), back: r.back.box.checked, on: r.on.box.checked };
      }) }).then(function () { ui.toast("Saved."); }).catch(ui.failed);
    }, "primary")]));
    p.found("actions").then(function (d) { d.rules.forEach(add); if (d.problem) ui.toast(d.problem, true); }).catch(ui.failed);
  }

  function obs(ui) {
    var el = ui.el, button = ui.button, view = ui.view, p = parts(ui), list = el("div");
    view.appendChild(el("h2", { text: "OBS" }));
    view.appendChild(p.soft("In OBS, open Tools, WebSocket Server Settings, tick Enable WebSocket server, and copy its password. Then your overlays can be added from here."));
    p.found("obs").then(function (d) {
      var address = p.text(d.address, "OBS address", { "class": "url" });
      var password = el("input", { type: "password", "aria-label": "OBS WebSocket password", placeholder: d.password ? "Password saved" : "Password", autocomplete: "off" });
      view.appendChild(p.row([address, password, button("Save and connect", function () {
        var sent = { address: address.value }; if (password.value) sent.password = password.value;
        ui.api("obs", sent).then(function () { password.value = ""; look(); }).catch(ui.failed);
      }, "primary")]));
      view.appendChild(list);
      look();
    }).catch(ui.failed);
    function look() {
      list.textContent = "Looking for OBS.";
      ui.api("obs/look", {}).then(function (d) {
        list.textContent = "";
        var scene = el("select", { "aria-label": "Scene to add to" }, d.scenes.map(function (s) { return el("option", { value: s, text: s, selected: s === d.current }); }));
        list.appendChild(p.row([el("span", { text: "Add to the scene" }), scene]));
        var all = ui.state().overlays.map(function (o) { return { id: o.id, name: o.name, url: o.url, w: 640, h: 480 }; }).concat([{ id: "stage", name: "Stage (reward sounds and pictures)", url: ui.state().stage.url, w: d.width, h: d.height }]);
        all.forEach(function (o) {
          var w = p.number(o.w, 50, 7680, "Width"), h = p.number(o.h, 50, 7680, "Height"), there = d.addresses.indexOf(o.url) !== -1;
          list.appendChild(p.row([el("span", { "class": "dot " + (there ? "good" : "") }), el("span", { "class": "grow", text: o.name + (there ? " (in OBS)" : "") }), w, el("span", { text: "×" }), h,
            button(there ? "Update" : "Add", function () {
              ui.api("obs/add", { id: o.id, scene: scene.value, width: parseInt(w.value, 10), height: parseInt(h.value, 10) }).then(function (r) { ui.toast(r.said); look(); }).catch(ui.failed);
            })]));
        });
      }).catch(function (e) { list.textContent = e.message; });
    }
  }

  // The rest of "App and updates": addresses, moderators, emotes and backups.
  function extras(ui) {
    var el = ui.el, button = ui.button, view = ui.view, p = parts(ui), s = ui.state();
    view.appendChild(p.card("Addresses", [p.soft("Your overlays are at http://127.0.0.1:" + s.port + "/o/ followed by their names. The port is remembered and never changes by itself, so OBS does not need setting up again, even after an update or a restore. If something else takes it, the app says so and does not move.")]));
    var stops = p.tick("Closing the window stops Stream Machine (never while you are live)", s.window.stops);
    stops.box.addEventListener("change", function () { ui.api("window", { stops: stops.box.checked }).then(function () { ui.toast("Saved."); return ui.load(); }).catch(ui.failed); });
    view.appendChild(p.card("The app's window", [stops.node, p.soft("The dashboard opens in a window of its own, with no address bar. Sharing a single game or window does not include it, but sharing your whole screen does, so close or minimise it first. Opening Stream Machine again brings it back.")]));
    var emotes = ["7tv", "bttv", "ffz"].map(function (k) { return { key: k, tick: p.tick({ "7tv": "7TV", bttv: "BetterTTV", ffz: "FrankerFaceZ" }[k], s.emotes[k]) }; });
    var count = p.soft(s.emotes.count + " extra emotes loaded. " + s.emotes.note);
    view.appendChild(p.card("Extra emotes in chat", [p.soft("Switching one on asks that service for its emotes and your channel's, which tells it your channel's number.")].concat(emotes.map(function (e) {
      e.tick.box.addEventListener("change", function () { var sent = {}; emotes.forEach(function (x) { sent[x.key] = x.tick.box.checked; }); ui.api("emotes", sent).then(function () { ui.toast("Saved. They load in a moment."); }).catch(ui.failed); });
      return e.tick.node;
    }), [count])));
    var mod = p.tick("Let moderators open a control page", s.mod.on), modHost = el("div");
    function drawMod(m) {
      modHost.textContent = "";
      if (!m.on) return;
      if (m.problem) modHost.appendChild(el("p", { style: "color:var(--bad)", text: m.problem }));
      var link = p.text(m.path, "Moderator link ending", { type: "password", readonly: "readonly", "class": "url" });
      modHost.appendChild(el("ol", { "class": "soft" }, [el("li", {}, [el("span", { text: "Point a tunnel, such as a Cloudflare Tunnel, at " }), el("code", { text: "http://127.0.0.1:" + m.port }), el("span", { text: " only." })]),
        el("li", { text: "Send your moderator the tunnel's address with this ending on it, privately." })]));
      modHost.appendChild(p.row([link, button("Copy the ending", function () { ui.copyText(m.path); }), button("Make a new link", function () {
        if (window.confirm("Make a new link? The old one stops working.")) ui.api("mod/newkey", {}).then(drawMod).catch(ui.failed);
      }, "danger")]));
      modHost.appendChild(p.soft("With the link they can see the song queue and what just happened, skip and remove songs, replay an alert, and skip, hold or clear alerts. Nothing else."));
    }
    mod.box.addEventListener("change", function () { ui.api("mod", { on: mod.box.checked }).then(drawMod).catch(ui.failed); });
    view.appendChild(p.card("Moderators", [mod.node, modHost]));
    drawMod(s.mod);
    var file = el("input", { type: "file", accept: ".zip", style: "display:none", onchange: function () {
      if (!file.files[0] || !window.confirm("Replace what is set up here with what is in that backup? Stream Machine restarts.")) return;
      fetch("/api/restore", { method: "POST", headers: { "Content-Type": "application/octet-stream" }, body: file.files[0] }).then(function (r) { return r.json().then(function (d) { if (!r.ok) throw new Error(d.error); ui.toast(d.restarting ? "Restoring and restarting." : "Ready. Open Stream Machine again to finish."); }); }).catch(ui.failed);
    } });
    view.appendChild(p.card("Backup", [p.soft("Overlays, themes, counts, past streams, sounds, pictures and song settings in one file. Sign-ins are never in it, so you sign in again on a new computer."),
      p.row([button("Download a backup", function () {
        fetch("/api/backup", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" }).then(function (r) { if (!r.ok) throw new Error("The backup could not be made."); return r.blob(); })
          .then(function (b) { ui.save("stream-machine-backup-" + new Date().toISOString().slice(0, 10) + ".zip", b); }).catch(ui.failed);
      }, "primary"), button("Restore from a backup", function () { file.click(); }), file])]));
  }

  Object.assign(window.StreamViews, { ready: ready, control: control, chatbot: chatbot, streams: streams, rewards: rewards, obs: obs });
  window.StreamExtras = extras;
}());
