/* Copyright (c) 2026 Jordan Lee (https://ko-fi.com/journeyingjordan). Released under the MIT licence: this notice must be kept in copies and substantial portions of the code. See LICENSE. */
/* The Text to speech page: the voices, how they are used, and which alerts read messages aloud. Everything in the app that
 * speaks is set up here. */
(function () {
  "use strict";

  function tts(ui) {
    var el = ui.el, button = ui.button, api = ui.api, view = ui.view;
    function soft(text) { return el("p", { "class": "soft", text: text }); }
    function bad(text) { return el("p", { style: "color:var(--bad)", text: text }); }
    function row(kids) { return el("div", { "class": "row", style: "margin-top:6px" }, kids); }
    function tick(label, on) { var box = el("input", { type: "checkbox", checked: on }); return { box: box, node: el("label", { "class": "row" }, [box, el("span", { text: label })]) }; }
    function number(value, min, max, label) { return el("input", { type: "number", value: value, min: min, max: max, "aria-label": label, style: "width:80px" }); }
    function text(value, label, more) { return el("input", Object.assign({ type: "text", value: value || "", "aria-label": label, placeholder: label }, more || {})); }
    function whole(box) { return parseInt(box.value, 10); }
    function card(title, kids) { return el("div", { "class": "card", style: "margin-top:12px" }, [el("h2", { text: title })].concat(kids)); }
    function select(value, label, options) { return el("select", { "aria-label": label }, options.map(function (o) { return el("option", { value: o[0], text: o[1], selected: o[0] === value }); })); }
    function slider(value, min, max, label) { return el("input", { type: "range", min: min, max: max, value: value, "aria-label": label }); }
    var voicesHost = el("div"), soundHost = el("div"), tryHost = el("div"), speechHost = el("div"), timer = 0;
    var KINDS = [["femme", "Femme"], ["masc", "Masc"], ["neutral", "Neutral"]];

    function drawVoices(v) {
      var n = v.natural || {};
      voicesHost.textContent = "";
      window.clearTimeout(timer);
      if (n.state) {
        voicesHost.appendChild(soft((n.state === "unpacking" ? "Unpacking" : "Downloading") + "... " + Math.round(100 * n.done / (n.total || 1)) + "%. You can leave this page."));
        voicesHost.appendChild(el("progress", { max: n.total, value: n.done, style: "width:100%" }));
        timer = window.setTimeout(function () { if (document.body.contains(voicesHost)) api("speech").then(function (r) { drawVoices(r); if (!r.natural.state) drawRest(r); }).catch(ui.failed); }, 1000);
        return;
      }
      if (n.problem) voicesHost.appendChild(bad(n.problem));
      if (n.outdated) {
        voicesHost.appendChild(bad("The voices need a small update (" + n.update + " MB). The engine they came with leaves out any word it does not know, such as most names. Your computer's own voice is used until then."));
        if (ui.state().remote) voicesHost.appendChild(soft("It is updated from the streamer's own computer."));
        else voicesHost.appendChild(row([button("Update the voices", function () { api("speech/voices", { size: n.outdated }).then(drawVoices).catch(ui.failed); }, "primary")]));
        return;
      }
      if (n.installed) {
        voicesHost.appendChild(soft("The natural voices are here (" + n.installed + "). They run on your processor, never your graphics card."));
        if (!ui.state().remote) voicesHost.appendChild(row([button("Remove them", function () { api("speech/voices", { remove: true }).then(draw).catch(ui.failed); })]));
        return;
      }
      voicesHost.appendChild(soft(v.voice ? "For now your computer's own voice is used. The natural voices sound far more human, are the same on every computer, and are what femme, masc and neutral choose between."
        : "This computer has no voice of its own to use, so download the natural voices."));
      var offered = n.offered || {};
      if (!offered.small) voicesHost.appendChild(soft("There are no natural voices for this kind of computer yet."));
      else if (ui.state().remote) voicesHost.appendChild(soft("They are downloaded from the streamer's own computer."));
      else {
        voicesHost.appendChild(row(["full", "small"].map(function (size) {
          return button("Download the " + size + " voices (" + offered[size] + " MB)", function () { api("speech/voices", { size: size }).then(drawVoices).catch(ui.failed); }, size === "full" ? "primary" : "");
        })));
        voicesHost.appendChild(soft("The full voices are the ones to choose. The small ones save disk space and some memory, but can take twice as long to speak."));
      }
    }

    function drawSound(v) {
      var n = v.natural || {};
      soundHost.textContent = "";
      var named = function (list) { return list.map(function (id) { return [id, n.names[id]]; }); };
      var voice = select(v.voice, "Voice used unless a viewer chose another", KINDS), femme = select(v.femme, "Femme voice", named(n.femmes)), masc = select(v.masc, "Masc voice", named(n.mascs));
      var blend = slider(v.blend, 0, 100, "How the neutral voice leans"), speed = slider(v.speed, 50, 200, "Speed"), threads = number(v.threads, 1, 8, "Processor cores");
      var choose = tick("Let viewers choose with !tts voice femme, masc or neutral", v.choose);
      var pronouns = tick("Otherwise go by their pronouns: she is femme, he is masc, anything else or none is neutral", v.pronouns);
      soundHost.appendChild(pronouns.node);
      soundHost.appendChild(soft("Pronouns are the ones viewers set at pr.alejo.io. Looking one up sends their Twitch name there."));
      soundHost.appendChild(row([el("span", { text: "When there are no pronouns to go by, use the" }), voice, el("span", { text: "voice" })]));
      var says = tick("Say who it is from first, as in \u201cAlex says\u201d, before reading a message", v.says);
      soundHost.appendChild(says.node);
      soundHost.appendChild(choose.node);
      soundHost.appendChild(row([el("span", { text: "Femme is" }), femme, el("span", { text: "Masc is" }), masc]));
      soundHost.appendChild(row([el("span", { text: "Neutral is a mix of those two: more masc" }), blend, el("span", { text: "more femme" })]));
      soundHost.appendChild(row([el("span", { text: "Slower" }), speed, el("span", { text: "faster" })]));
      soundHost.appendChild(row([el("span", { text: "Use at most" }), threads, el("span", { text: "processor cores. Fewer leaves more for your game, and takes a little longer to speak." })]));
      if (v.choices) soundHost.appendChild(soft(v.choices + (v.choices === 1 ? " viewer has" : " viewers have") + " chosen a voice."));
      soundHost.appendChild(row([button("Save the voices", function () {
        api("speech", { voice: voice.value, choose: choose.box.checked, pronouns: pronouns.box.checked, says: says.box.checked, femme: femme.value, masc: masc.value, blend: whole(blend), speed: whole(speed), threads: whole(threads) })
          .then(function (r) { ui.toast("Saved."); drawRest(r); }).catch(ui.failed);
      }, "primary")]));
    }

    function drawTry(v) {
      tryHost.textContent = "";
      var words = text("Alice says: what a lovely stream", "Something to hear", { "class": "grow" }), kind = select(v.voice, "In which voice", KINDS), said = soft("");
      function hear(stream) {
        said.textContent = "Making it...";
        api("speech/test", { words: words.value, kind: kind.value, stream: stream }).then(function (r) {
          said.textContent = "Took " + r.took + " seconds to make " + r.lasts + " seconds of speech." + (stream ? (r.sent ? " Played on your stream." : " The stage source is not open, so OBS did not hear it.") : "");
          if (!stream) return new Audio(r.url).play();
        }).catch(function (e) { said.textContent = ""; ui.failed(e); });
      }
      tryHost.appendChild(row([words, kind]));
      tryHost.appendChild(row([button("Hear it here", function () { hear(false); }), button("Play it on stream", function () { hear(true); })]));
      tryHost.appendChild(said);
      if (v.problem) tryHost.appendChild(bad(v.problem));
    }

    function drawSpeech(v) {
      speechHost.textContent = "";
      var on = tick("Read viewers' messages aloud with alerts", v.on), bits = number(v.bits, 0, 1000000, "Fewest bits"), tips = number(v.tips, 0, 1000000, "Smallest tip");
      var subs = tick("Resub messages", v.subs), rewards = tick("Messages sent with channel point rewards", v.points), blocked = el("textarea", { "aria-label": "Words that stop a message being read, with commas between", rows: 8, style: "width:100%" });
      blocked.value = v.blocked;
      speechHost.appendChild(on.node);
      speechHost.appendChild(row([el("span", { text: "Cheers from" }), bits, el("span", { text: "bits, and tips from" }), tips]));
      speechHost.appendChild(subs.node); speechHost.appendChild(rewards.node);
      var count = v.blocked.split(/[,\n]/).filter(function (w) { return w.trim(); }).length;
      // Folded away, so these are only in front of you when you come looking for them.
      speechHost.appendChild(el("details", { style: "margin-top:8px" }, [
        el("summary", { text: "Blocked words (" + count + "). Contains offensive language." }),
        soft("It starts with common slurs and the worst language, so you do not have to think of them. Add or remove as you like, with commas between. Only whole words count, including stretched or spaced out spellings. A message with one is not read aloud or shown on stream: the alert still appears without it."),
        blocked,
        row([button("Add the starting list back", function () {
          var have = blocked.value.split(/[,\n]/).map(function (w) { return w.trim(); }).filter(Boolean);
          v.starter.split(", ").forEach(function (w) { if (have.indexOf(w) < 0) have.push(w); });
          blocked.value = have.join(", ");
          ui.toast("Added. Press Save reading aloud to keep it.");
        })])]));
      speechHost.appendChild(row([button("Save reading aloud", function () {
        api("speech", { on: on.box.checked, bits: whole(bits), tips: whole(tips), subs: subs.box.checked, points: rewards.box.checked, blocked: blocked.value })
          .then(function (r) { ui.toast("Saved."); drawSpeech(r); }).catch(ui.failed);
      })]));
    }

    function drawRest(v) { drawSound(v); drawTry(v); drawSpeech(v); }
    function draw(v) { drawVoices(v); drawRest(v); }
    view.appendChild(el("h1", { text: "Text to speech" }));
    view.appendChild(soft("One place for everything that speaks: alerts, bit alerts and point redeems. Voices are made on this computer, and OBS hears them through your browser sources."));
    view.appendChild(card("Natural voices", [voicesHost]));
    view.appendChild(card("How they sound", [soundHost]));
    view.appendChild(card("Try it", [tryHost]));
    view.appendChild(card("Reading alerts aloud", [soft("Read by the Alert Box, or by the stage source when no Alert Box is showing them. A cheer with its own bit alert video is left to Bit alerts, which has its own tick box, as do point redeems."), speechHost]));
    api("speech").then(draw).catch(ui.failed);
  }

  window.StreamViews = window.StreamViews || {};
  window.StreamViews.tts = tts;
}());
