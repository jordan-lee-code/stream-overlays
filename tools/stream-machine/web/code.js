/* Copyright (c) 2026 Jordan Lee (https://ko-fi.com/journeyingjordan). Released under the MIT licence: this notice must be kept in copies and substantial portions of the code. See LICENSE. */
/* The Your own code page: HTML, CSS, JavaScript and settings, in the shape of a StreamElements custom widget, with a
 * preview that runs in the same sandbox it runs in on stream. */
(function () {
  "use strict";
  var PRETEND = [["Follow", "follower-latest", { type: "follower", name: "Mossy" }], ["Sub", "subscriber-latest", { type: "subscriber", name: "Pip", amount: 3, tier: "1000", message: "love it here" }],
    ["Bits", "cheer-latest", { type: "cheer", name: "Bramble", amount: 500, message: "for you" }], ["Tip", "tip-latest", { type: "tip", name: "Fern", amount: 5, currency: "GBP", message: "" }],
    ["Raid", "raid-latest", { type: "raid", name: "Wren", amount: 25 }],
    ["Chat", "message", { data: { nick: "mossy", displayName: "Mossy", text: "hello there", badges: [], emotes: [], tags: {}, userId: "1", msgId: "1" } }]];

  function code(ui) {
    var el = ui.el, button = ui.button, api = ui.api, view = ui.view, chosen = null, frame = null, dirty = false;
    function soft(text) { return el("p", { "class": "soft", text: text }); }
    function row(kids) { return el("div", { "class": "row", style: "margin-top:6px;flex-wrap:wrap" }, kids); }
    function card(title, kids) { return el("div", { "class": "card", style: "margin-top:12px" }, [el("h2", { text: title })].concat(kids)); }
    view.appendChild(el("h2", { text: "Your own code" }));
    view.appendChild(soft("Write an overlay in HTML, CSS and JavaScript, or paste in a StreamElements custom widget. It runs sealed off from the app: it can see what happens on stream, chat included, but cannot touch your settings, files or sign-ins. Only paste code from someone you trust, since it can send what it sees to the internet."));
    var list = el("div"), edit = el("div");
    view.appendChild(card("Your overlays", [list]));
    view.appendChild(edit);

    function drawList(d) {
      list.textContent = "";
      d.overlays.forEach(function (o) {
        list.appendChild(row([el("button", { type: "button", "class": "grow", style: "text-align:left", "aria-pressed": String(o.id === chosen), text: o.name, onclick: function () { open(o.id); } })]));
      });
      list.appendChild(row([button("New code overlay", function () { api("code", {}).then(function (r) { open(r.id); }).catch(ui.failed); }, "primary")]));
    }
    function look() { return api("code").then(drawList).catch(ui.failed); }

    function open(ident) {
      if (dirty && !window.confirm("Leave without saving the code?")) return;
      dirty = false;
      chosen = ident;
      look();
      api("code/" + encodeURIComponent(ident)).then(draw).catch(ui.failed);
    }

    function draw(d) {
      edit.textContent = "";
      var name = el("input", { type: "text", value: d.name, "aria-label": "Name", maxlength: 60, style: "width:220px" });
      var width = el("input", { type: "number", value: d.width, "aria-label": "Width", style: "width:90px" }), height = el("input", { type: "number", value: d.height, "aria-label": "Height", style: "width:90px" });
      var boxes = {};
      function area(key, label) {
        var box = el("textarea", { rows: key === "js" ? 14 : 8, "aria-label": label, spellcheck: "false", style: "width:100%;font-family:ui-monospace,monospace;font-size:12px" });
        box.value = d[key];
        box.addEventListener("input", function () { dirty = true; });
        boxes[key] = box;
        return el("details", { open: key === "html" || key === "js" ? "open" : null, style: "margin-top:8px" }, [el("summary", { text: label }), box]);
      }
      var turns = el("input", { type: "checkbox", checked: d.turns }), quiet = el("input", { type: "checkbox", checked: d.quietMusic });
      var lasts = el("input", { type: "number", value: d.turnSeconds, min: 1, max: 120, "aria-label": "Seconds each alert lasts", style: "width:80px" });
      var turnRow = el("div", { style: "margin-top:8px" }, [
        el("div", { "class": "row", style: "flex-wrap:wrap" }, [el("label", { "class": "row" }, [turns, el("span", { text: "This is an alert: wait for its turn" })]), el("span", { text: "and give it" }), lasts, el("span", { text: "seconds each" }),
          el("label", { "class": "row" }, [quiet, el("span", { text: "pause the music for it" })])]),
        soft("Follows, subs, bits, tips, raids and rewards then reach it one at a time, after whatever else is playing. A widget that calls SE_API.resumeQueue() hands the turn on as soon as it is done. Untick this for something that only updates, such as a latest follower label.")]);
      var settings = el("div"), read = {};
      var fields = {};
      try { fields = JSON.parse(d.fields || "{}"); } catch (e) { /* said when saved */ }
      Object.keys(fields).forEach(function (key) {
        var f = fields[key], value = d.settings[key] === undefined ? f.value : d.settings[key];
        if (!f || f.type === "hidden" || f.type === "button") return;
        var input = f.type === "checkbox" ? el("input", { type: "checkbox", checked: value === true || value === "true" })
          : f.type === "dropdown" ? el("select", {}, Object.keys(f.options || {}).map(function (o) { return el("option", { value: o, text: f.options[o], selected: String(value) === o }); }))
          : el("input", { type: f.type === "number" || f.type === "slider" ? "number" : f.type === "colorpicker" && /^#[0-9a-f]{6}$/i.test(value) ? "color" : "text", value: value === undefined ? "" : value, "class": "grow" });
        input.setAttribute("aria-label", f.label || key);
        read[key] = function () { return input.type === "checkbox" ? input.checked : input.type === "number" ? parseFloat(input.value) || 0 : input.value; };
        settings.appendChild(el("div", { "class": "row", style: "margin-top:6px" }, [el("span", { style: "min-width:160px", text: f.label || key }), input]));
      });
      function save(withSettings) {
        var sent = { turns: turns.checked, quietMusic: quiet.checked, turnSeconds: parseInt(lasts.value, 10), name: name.value, width: parseInt(width.value, 10), height: parseInt(height.value, 10), html: boxes.html.value, css: boxes.css.value, js: boxes.js.value, fields: boxes.fields.value };
        if (withSettings) { sent.settings = {}; Object.keys(read).forEach(function (k) { sent.settings[k] = read[k](); }); }
        return api("code/" + encodeURIComponent(d.id), sent).then(function (r) { dirty = false; ui.toast("Saved."); look(); draw(r); }).catch(ui.failed);
      }
      frame = el("iframe", { src: "/custom/" + encodeURIComponent(d.id) + "?preview=1&r=" + d.rev, title: "Preview", sandbox: "allow-scripts", style: "width:100%;aspect-ratio:" + d.width + "/" + d.height + ";max-height:420px;border:1px dashed var(--rule);border-radius:10px;background:#2b2638;color-scheme:light" });
      edit.appendChild(card(d.name, [
        row([name, el("span", { text: "size" }), width, height, button("Save", function () { save(true); }, "primary"), button("Copy its address for OBS", function () { ui.copyText(d.url); }),
          button("Remove", function () { if (window.confirm("Remove " + d.name + " and its code?")) api("code/" + encodeURIComponent(d.id), undefined, "DELETE").then(function () { chosen = null; dirty = false; edit.textContent = ""; look(); }).catch(ui.failed); }, "danger")]),
        frame, turnRow,
        row([el("span", { "class": "soft", text: "Pretend:" })].concat(PRETEND.map(function (p) { return button(p[0], function () { if (frame.contentWindow) frame.contentWindow.postMessage({ t: "event", listener: p[1], event: p[2] }, "*"); }); }))),
        area("html", "HTML"), area("css", "CSS"), area("js", "JavaScript"), area("fields", "Fields (the settings it asks for)"),
        Object.keys(read).length ? el("h3", { text: "Its settings" }) : null, settings]));
    }
    look();
    ui.leaving(function () { return !dirty || window.confirm("Leave without saving the code?"); });
  }
  window.StreamViews = window.StreamViews || {};
  window.StreamViews.code = code;
}());
