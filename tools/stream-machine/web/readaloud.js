/* Copyright (c) 2026 Jordan Lee (https://ko-fi.com/journeyingjordan). Released under the MIT licence: this notice must be kept in copies and substantial portions of the code. See LICENSE. */
/* Reading viewers' messages aloud, as a card on the Sounds page. */
(function () {
  "use strict";

  window.StreamReadAloud = function (ui) {
    var el = ui.el, button = ui.button, api = ui.api;
    function soft(text) { return el("p", { "class": "soft", text: text }); }
    function row(kids) { return el("div", { "class": "row", style: "margin-top:6px" }, kids); }
    function tick(label, on) { var box = el("input", { type: "checkbox", checked: on }); return { box: box, node: el("label", { "class": "row" }, [box, el("span", { text: label })]) }; }
    function number(value, min, max, label) { return el("input", { type: "number", value: value, min: min, max: max, "aria-label": label, style: "width:80px" }); }
    function text(value, label, more) { return el("input", Object.assign({ type: "text", value: value || "", "aria-label": label, placeholder: label }, more || {})); }
    function whole(box) { return parseInt(box.value, 10); }
    function card(title, kids) { return el("div", { "class": "card", style: "margin-top:12px" }, [el("h2", { text: title })].concat(kids)); }
    var speechHost = el("div");
      function drawSpeech(v) {
        speechHost.textContent = "";
        if (!v.voice) speechHost.appendChild(soft("This computer has no voice Stream Machine can use. On Linux, install espeak-ng."));
        var on = tick("Read viewers' messages aloud with alerts", v.on), bits = number(v.bits, 0, 1000000, "Fewest bits"), tips = number(v.tips, 0, 1000000, "Smallest tip");
        var subs = tick("Resub messages", v.subs), rewards = tick("Messages sent with channel point rewards", v.points), blocked = text(v.blocked, "Words that stop a message being read, with commas between", { "class": "grow" });
        speechHost.appendChild(on.node);
        speechHost.appendChild(row([el("span", { text: "Cheers from" }), bits, el("span", { text: "bits, and tips from" }), tips]));
        speechHost.appendChild(subs.node); speechHost.appendChild(rewards.node); speechHost.appendChild(row([blocked]));
        function keep() { return api("speech", { on: on.box.checked, bits: whole(bits), tips: whole(tips), subs: subs.box.checked, points: rewards.box.checked, blocked: blocked.value }); }
        var sample = text("Alice says: what a lovely stream", "Something to hear", { "class": "grow" });
        speechHost.appendChild(row([button("Save reading aloud", function () { keep().then(function (r) { ui.toast("Saved."); drawSpeech(r); }).catch(ui.failed); })]));
        speechHost.appendChild(row([sample, button("Hear it here", function () { api("speech/try", { words: sample.value }).then(function (r) { return new Audio(r.url).play(); }).catch(ui.failed); })]));
        if (v.problem) speechHost.appendChild(el("p", { style: "color:var(--bad)", text: v.problem }));
      }
    api("speech").then(drawSpeech).catch(ui.failed);
    return card("Reading messages aloud", [soft("Your computer's own voice reads them through the Alert Box, so nothing is sent anywhere. Skipping an alert stops the voice."), speechHost]);
  };
}());
