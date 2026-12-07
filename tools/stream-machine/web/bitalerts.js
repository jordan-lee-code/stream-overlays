/* Copyright (c) 2026 Jordan Lee (https://ko-fi.com/journeyingjordan). Released under the MIT licence: this notice must be kept in copies and substantial portions of the code. See LICENSE. */
/* The Bit alerts page: which video or picture each amount of bits plays, and trying one without a real cheer. */
(function () {
  "use strict";

  function bitalerts(ui) {
    var el = ui.el, button = ui.button, api = ui.api, view = ui.view;
    function soft(text) { return el("p", { "class": "soft", text: text }); }
    function bad(text) { return el("p", { style: "color:var(--bad)", text: text }); }
    function row(kids) { return el("div", { "class": "row", style: "margin-top:6px" }, kids); }
    function card(title, kids) { return el("div", { "class": "card", style: "margin-top:12px" }, [el("h2", { text: title })].concat(kids)); }
    function text(value, label, more) { return el("input", Object.assign({ type: "text", value: value || "", "aria-label": label, placeholder: label }, more || {})); }
    var sourceHost = el("div"), listHost = el("div"), rows = [];

    view.appendChild(el("h2", { text: "Bit alerts" }));
    view.appendChild(soft("Give an amount of bits a video or picture of its own. When somebody cheers that amount, it fills the Bit Alerts overlay with their name and message. An amount with nothing set shows nothing."));
    view.appendChild(card("On your stream", [sourceHost]));
    view.appendChild(card("Amounts", [soft("Each amount's video lives in a folder named after it, such as Bit alerts/101. Add a file here, or drop one into that folder and press Save. A file chosen from anywhere else is copied in."),
      ui.state().remote ? null : el("div", { "class": "row" }, [button("Open the folder", function () { api("assets/open", { "for": "bitalerts" }).then(function () { ui.toast("Opened in your file manager."); }).catch(ui.failed); })]),
      listHost]));

    function add(a, before) {
      var one = { amount: el("input", { type: "number", value: a.amount || "", min: 1, max: 1000000, "aria-label": "Bits", placeholder: "Bits", style: "width:110px" }),
        more: el("select", { "aria-label": "Exactly, or that many and up" }, [["", "bits exactly"], ["more", "bits or more"]].map(function (o) { return el("option", { value: o[0], text: o[1], selected: (a.more ? "more" : "") === o[0] }); })),
        media: text(a.media, "Video or picture (empty to use what is in the amount's folder)", { "class": "grow" }), title: text(a.title, "Heading (optional)", { style: "width:220px", maxlength: "80" }),
        volume: el("input", { type: "range", min: 0, max: 100, value: a.volume === undefined ? 80 : a.volume, "aria-label": "Volume" }) };
      // Everything for an amount lives in a folder named after it, so the amount is needed first.
      function home() { var n = parseInt(one.amount.value, 10); return n > 0 ? "bitalerts:" + n : "bitalerts"; }
      function amountFirst() { if (parseInt(one.amount.value, 10) > 0) return true; ui.toast("Type the number of bits first.", true); one.amount.focus(); return false; }
      var file = el("input", { type: "file", accept: ".mp4,.webm,.png,.jpg,.jpeg,.gif,.webp", style: "display:none", onchange: function () { if (file.files[0]) ui.upload(file.files[0], one.media, function () {}, home); file.value = ""; } });
      one.node = el("div", { "class": "card", style: "margin-top:8px" }, [
        row([one.amount, one.more, one.title, el("span", { text: "volume" }), one.volume,
          button("Try it", function () {
            api("bitalerts/test", { amount: parseInt(one.amount.value, 10) }).then(function (r) { ui.toast(r.sent ? "Sent. Save first if you have just changed it." : "The Bit Alerts source is not open, so there is nowhere to show it.", !r.sent); }).catch(ui.failed);
          }),
          button("Remove", function () { rows.splice(rows.indexOf(one), 1); one.node.remove(); }, "danger")]),
        row([one.media, button("Add a file", function () { if (amountFirst()) file.click(); }), ui.mine("picture", one.media, function () {}, home),
          ui.state().remote ? null : button("Open its folder", function () { if (amountFirst()) api("assets/open", { "for": home() }).then(function () { ui.toast("Opened in your file manager."); }).catch(ui.failed); }), file]),
        a.missing ? bad("There is nothing in the Bit alerts/" + a.amount + " folder, so this amount shows nothing.") : null]);
      rows.push(one);
      listHost.insertBefore(one.node, before || listHost.lastChild);
    }
    function save() {
      var sent = rows.map(function (r) { return { amount: parseInt(r.amount.value, 10), more: r.more.value === "more", media: r.media.value.trim(), title: r.title.value, volume: parseInt(r.volume.value, 10) }; });
      api("bitalerts", { alerts: sent }).then(function (found) { ui.toast("Saved."); draw(found); }).catch(ui.failed);
    }
    function draw(d) {
      sourceHost.textContent = "";
      if (!d.overlays.length) {
        sourceHost.appendChild(bad("You have not added the Bit Alerts overlay yet, so nothing can show."));
        sourceHost.appendChild(row([button("Add the overlay", function () { api("overlays", { overlay: "bit-alerts" }).then(function () { return ui.load(); }).then(load).catch(ui.failed); }, "primary")]));
      }
      d.overlays.forEach(function (o) {
        var url = text(o.url, "Browser source address", { "class": "grow", readonly: "readonly" });
        sourceHost.appendChild(row([url, button("Copy", function () { url.select(); if (navigator.clipboard) navigator.clipboard.writeText(o.url).then(function () { ui.toast("Copied."); }).catch(ui.failed); }),
          button("Its settings", function () { ui.go("overlay", o.id); })]));
        sourceHost.appendChild(soft(o.open ? "Open." : "Not open. Add it in OBS as a browser source at the size you want the video, such as 800 by 700, and tick Control audio via OBS to hear it."));
      });
      listHost.textContent = ""; rows = [];
      listHost.appendChild(row([button("Add an amount", function () { add({ volume: 80 }); }), button("Save bit alerts", save, "primary")]));
      d.alerts.forEach(function (a) { add(a); });
      if (!d.alerts.length) add({ volume: 80 });
    }
    function load() { return api("bitalerts").then(function (answer) { draw(answer.found || answer); }); }
    load().catch(ui.failed);
  }

  window.StreamViews.bitalerts = bitalerts;
}());
