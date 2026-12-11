/* Copyright (c) 2026 Jordan Lee (https://ko-fi.com/journeyingjordan). Released under the MIT licence: this notice must be kept in copies and substantial portions of the code. See LICENSE. */
/* The When things happen page, and the Ads page. */
(function () {
  "use strict";
  function kit(ui) {
    var el = ui.el;
    return {
      soft: function (text) { return el("p", { "class": "soft", text: text }); },
      row: function (kids) { return el("div", { "class": "row", style: "margin-top:6px;flex-wrap:wrap" }, kids); },
      card: function (title, kids) { return el("div", { "class": "card", style: "margin-top:12px" }, [el("h2", { text: title })].concat(kids)); },
      text: function (value, label, more) { return el("input", Object.assign({ type: "text", value: value || "", "aria-label": label, placeholder: label, "class": "grow" }, more || {})); },
      number: function (value, label) { return el("input", { type: "number", value: value, min: 0, "aria-label": label, style: "width:90px" }); },
      tick: function (label, on) { var box = el("input", { type: "checkbox", checked: on }); return { box: box, node: el("label", { "class": "row" }, [box, el("span", { text: label })]) }; }
    };
  }

  function triggers(ui) {
    var el = ui.el, button = ui.button, api = ui.api, view = ui.view, k = kit(ui);
    view.appendChild(el("h2", { text: "When things happen" }));
    view.appendChild(k.soft("Choose what happens when something does: a line in chat, a Discord post, a sound, a picture or words on stream, or an OBS scene. Sounds and pictures play on the stage source, each in its turn."));
    var host = el("div");
    view.appendChild(host);
    function draw(d) {
      host.textContent = "";
      var webhook = k.text("", d.discord ? "A webhook is saved. Paste another to replace it" : "Discord webhook address (channel settings, Integrations)", { type: "password" });
      host.appendChild(k.card("Discord", [k.soft("To post to Discord, paste a webhook for the channel. It is kept with your sign-ins, never in a backup."),
        k.row([webhook, button("Save webhook", function () { api("triggers", { webhook: webhook.value }).then(function (r) { ui.toast(webhook.value ? "Saved." : "Removed."); draw(r); }).catch(ui.failed); })])]));
      var list = el("div"), rows = [];
      host.appendChild(k.card("Rules", [list, k.row([button("Add a rule", function () { add({ when: "stream-start", on: true, least: 0, volume: 70, seconds: 8 }); }), button("Save the rules", save, "primary")]),
        k.soft("{user} is who, {amount} how many. In a stream start post, {title}, {game} and {link} are filled in too. \"First time chatting\" means the first time this app has seen them.")]));
      if (d.problem) host.appendChild(el("p", { style: "color:var(--bad)", text: d.problem }));
      function add(rule) {
        var when = el("select", { "aria-label": "When" }, d.when.map(function (w) { return el("option", { value: w.id, text: w.label, selected: w.id === rule.when }); }));
        var on = k.tick("On", rule.on !== false), least = k.number(rule.least || 0, "At least"), unit = el("span", { "class": "soft" });
        var message = k.text(rule.message, "Say in chat"), discord = k.text(rule.discord, "Post to Discord"), everyone = k.tick("May ping @everyone", rule.everyone);
        var sound = k.text(rule.sound, "Sound"), picture = k.text(rule.picture, "Picture or video"), words = k.text(rule.words, "Words on stream");
        var scene = k.text(rule.scene, "OBS scene to switch to"), back = k.tick("Switch back after", rule.back), seconds = k.number(rule.seconds || 8, "Seconds");
        var volume = k.number(rule.volume === undefined ? 70 : rule.volume, "Volume"), move = window.StreamMoveChooser(ui, rule.move);
        function file(input, label, accept, kind) {
          var chosen = el("input", { type: "file", accept: accept, style: "display:none", onchange: function () { if (chosen.files[0]) ui.upload(chosen.files[0], input, function () {}, "rewards"); } });
          return [button(label, function () { chosen.click(); }), ui.mine(kind, input, function () {}, "rewards"), chosen];
        }
        function counted() {
          var found = d.when.filter(function (w) { return w.id === when.value; })[0];
          unit.textContent = found.counts ? "at least this many " + (found.counts === "tip" ? "in money" : found.counts) : "";
          least.hidden = unit.hidden = !found.counts;
        }
        when.addEventListener("change", counted);
        var node = el("div", { "class": "card", style: "margin-top:10px" }, [
          k.row([when, least, unit, on.node, button("Remove", function () { rows.splice(rows.indexOf(one), 1); node.remove(); }, "danger")]),
          k.row([message]), k.row([discord, everyone.node]),
          k.row([sound].concat(file(sound, "Add a sound", ".mp3,.wav,.ogg,.m4a,.webm", "sound"), [el("span", { text: "volume" }), volume])),
          k.row([picture].concat(file(picture, "Add a picture", ".png,.jpg,.jpeg,.gif,.webp,.mp4,.webm", "picture"))),
          k.row([words]), k.row([scene, back.node, seconds, el("span", { "class": "soft", text: "seconds" }), move])]);
        var one = { read: function () {
          return { when: when.value, on: on.box.checked, least: parseFloat(least.value) || 0, message: message.value, discord: discord.value, everyone: everyone.box.checked,
            sound: sound.value, volume: parseInt(volume.value, 10), picture: picture.value, words: words.value, scene: scene.value, back: back.box.checked, seconds: parseInt(seconds.value, 10), move: move.value };
        } };
        rows.push(one);
        list.appendChild(node);
        counted();
      }
      function save() { api("triggers", { rules: rows.map(function (r) { return r.read(); }) }).then(function (r) { ui.toast("Saved."); draw(r); }).catch(ui.failed); }
      d.rules.forEach(add);
      if (!d.rules.length) list.appendChild(k.soft("None yet."));
    }
    api("triggers").then(draw).catch(ui.failed);
  }

  function ads(ui) {
    var el = ui.el, button = ui.button, api = ui.api, view = ui.view, k = kit(ui);
    view.appendChild(el("h2", { text: "Ads" }));
    view.appendChild(k.soft("Know when an ad is coming, tell your chat, and put it off when the moment is wrong."));
    var now = el("div"), setup = el("div");
    view.appendChild(k.card("Next break", [now]));
    view.appendChild(k.card("What chat is told", [setup]));
    function clock(s) { return Math.floor(s / 60) + ":" + (s % 60 < 10 ? "0" : "") + (s % 60); }
    function drawNow(d) {
      now.textContent = "";
      now.appendChild(el("p", { text: d.runningFor ? "Ads are running: " + clock(d.runningFor) + " left." : !d.live ? "You are not live." : d.nextIn === null ? "No ad is scheduled." : "The next ad, " + d.length + " seconds long, is in " + clock(d.nextIn) + "." }));
      now.appendChild(k.row([button("Snooze 5 minutes" + (d.snoozes ? " (" + d.snoozes + " left)" : ""), function () { api("ads/snooze", {}).then(function (r) { ui.toast("Put off."); drawNow(r); }).catch(ui.failed); })]));
      if (d.problem) now.appendChild(el("p", { style: "color:var(--bad)", text: d.problem }));
    }
    function drawSetup(d) {
      setup.textContent = "";
      var warn = k.tick("Warn chat before a scheduled ad", d.warn), before = k.number(d.before, "Seconds ahead"), warnText = k.text(d.warnText, "Warning");
      var start = k.tick("Say when ads start", d.start), startText = k.text(d.startText, "At the start"), end = k.tick("Say when they are over", d.end), endText = k.text(d.endText, "At the end");
      setup.appendChild(k.row([warn.node, before, el("span", { "class": "soft", text: "seconds ahead" })])); setup.appendChild(k.row([warnText]));
      setup.appendChild(k.row([start.node])); setup.appendChild(k.row([startText]));
      setup.appendChild(k.row([end.node])); setup.appendChild(k.row([endText]));
      if (!d.botOn) setup.appendChild(k.soft("The chat bot is not running, so nothing is said in chat until it is."));
      setup.appendChild(k.row([button("Save", function () {
        api("ads", { warn: warn.box.checked, before: parseInt(before.value, 10), warnText: warnText.value, start: start.box.checked, startText: startText.value, end: end.box.checked, endText: endText.value })
          .then(function (r) { ui.toast("Saved."); drawSetup(r.config); }).catch(ui.failed);
      }, "primary")]));
    }
    api("ads").then(function (d) { drawNow(d.now); drawSetup(d.config); }).catch(ui.failed);
    ui.onRefresh(function () { api("ads").then(function (d) { drawNow(d.now); }).catch(function () {}); });
  }

  window.StreamViews = window.StreamViews || {};
  window.StreamViews.triggers = triggers;
  window.StreamViews.ads = ads;
}());
