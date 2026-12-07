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
    window.StreamBitRefresh = function () { rows.forEach(function (r) { if (document.body.contains(r.node)) r.look(); }); };
    var sourceHost = el("div"), listHost = el("div"), recentHost = el("div"), controlHost = el("div"), optionHost = el("div"), rows = [];
    function drawControls(d) {
      controlHost.textContent = "";
      function send(verb) { return function () { api("bitalerts/control", { verb: verb }).then(function (r) {
        ui.toast(verb === "skip" ? "Skipped." : verb === "hold" ? "Holding new alerts." : r.released ? "Released " + r.released + "." : "Released.");
        return api("bitalerts").then(function (a) { drawControls(a.found || a); });
      }).catch(ui.failed); }; }
      controlHost.appendChild(row([button("Skip this one", send("skip")), d.held ? button("Release" + (d.waiting ? " " + d.waiting + " waiting" : ""), send("release"), "primary") : button("Hold new alerts", send("hold")),
        el("span", { "class": "soft", text: d.held ? "Held: new cheers wait until you release them." : "Moderators can type !bits skip, !bits hold and !bits release." })]));
    }
    function drawOptions(d) {
      optionHost.textContent = "";
      function option(key, label, on) {
        var box = el("input", { type: "checkbox", checked: on });
        box.addEventListener("change", function () { var sent = {}; sent[key] = box.checked; api("bitalerts/options", sent).then(function () { ui.toast("Saved."); }).catch(ui.failed); });
        optionHost.appendChild(el("label", { "class": "row" }, [box, el("span", { text: label })]));
      }
      option("quiet", "Keep the Alert Box quiet for a cheer that has its own video here", d.options.quiet);
      option("aloud", "Read the cheerer's message aloud after the video", d.options.aloud);
      if (!d.voice) optionHost.appendChild(soft("This computer has no voice Stream Machine can use. On Linux, install espeak-ng."));
    }
    function played(r) { ui.toast(r.sent ? "Playing on stream." : "The Bit Alerts source is not open, so there is nowhere to show it.", !r.sent); }

    view.appendChild(el("h2", { text: "Bit alerts" }));
    view.appendChild(soft("Give an amount of bits its videos. When somebody cheers that amount, one of them fills the Bit Alerts overlay with their name and message. An amount with an empty folder shows nothing."));
    view.appendChild(card("On your stream", [controlHost, sourceHost, optionHost]));
    var amount = el("input", { type: "number", min: 1, max: 1000000, "aria-label": "Bits to play", placeholder: "Bits", style: "width:110px" });
    var who = text("", "Name to show (optional)", { style: "width:200px", maxlength: "50" }), said = text("", "Message to show (optional)", { "class": "grow", maxlength: "400" });
    view.appendChild(card("Play one now", [soft("Fires the alert for an amount as if somebody had cheered it. It counts towards nothing."),
      row([amount, who, said, button("Play it", function () { api("bitalerts/test", { amount: parseInt(amount.value, 10), name: who.value, message: said.value }).then(played).catch(ui.failed); }, "primary")])]));
    view.appendChild(card("Recent cheers", [soft("Play one again, with the same video, name and message."), recentHost]));
    view.appendChild(card("Amounts", [soft("Each amount has a folder named after it, such as Bit alerts/101. Everything in it can play: one is picked at random each time, never the same one twice running while there is another. Add files here or straight into the folder."),
      ui.state().remote ? null : el("div", { "class": "row" }, [button("Open the folder", function () { api("assets/open", { "for": "bitalerts" }).then(function () { ui.toast("Opened in your file manager."); }).catch(ui.failed); })]),
      listHost]));

    function add(a, before) {
      var one = { amount: el("input", { type: "number", value: a.amount || "", min: 1, max: 1000000, "aria-label": "Bits", placeholder: "Bits", style: "width:110px" }),
        more: el("select", { "aria-label": "Exactly, or that many and up" }, [["", "bits exactly"], ["more", "bits or more"]].map(function (o) { return el("option", { value: o[0], text: o[1], selected: (a.more ? "more" : "") === o[0] }); })),
        title: text(a.title, "Heading (optional)", { style: "width:220px", maxlength: "80" }),
        volume: el("input", { type: "range", min: 0, max: 100, value: a.volume === undefined ? 80 : a.volume, "aria-label": "Volume" }) };
      // Everything for an amount lives in a folder named after it, so the amount is needed first.
      function amountFirst() { if (parseInt(one.amount.value, 10) > 0) return true; ui.toast("Type the number of bits first.", true); one.amount.focus(); return false; }
      function home() { return "bitalerts:" + parseInt(one.amount.value, 10); }
      var file = el("input", { type: "file", multiple: "multiple", accept: ".mp4,.webm,.png,.jpg,.jpeg,.gif,.webp", style: "display:none", onchange: function () {
        send(Array.prototype.slice.call(file.files));
        file.value = "";
      } });
      var held = el("p", { "class": "soft" }), thumbs = el("div", { "class": "row", style: "flex-wrap:wrap;align-items:flex-start" });
      // A small picture of each file, so you can tell them apart without playing them.
      function thumb(name, url, kept) {
        var video = /\.(mp4|webm)$/i.test(name);
        var picture = el(video ? "video" : "img", video ? { src: url + "#t=0.5", preload: "metadata", muted: "muted", playsinline: "playsinline" } : { src: url, alt: "", loading: "lazy" });
        picture.style.cssText = "width:120px;height:80px;object-fit:cover;border-radius:8px;background:#000;display:block";
        var trimmed = kept && (kept.start || kept.end);
        return el("figure", { style: "margin:0;width:120px" }, [picture, el("figcaption", { "class": "soft", title: name, text: name, style: "overflow:hidden;text-overflow:ellipsis;white-space:nowrap" }),
          video ? button(trimmed ? "Trimmed" : "Trim", function () { window.StreamTrim(ui, { amount: parseInt(one.amount.value, 10), name: name, url: url, kept: kept || {}, done: look }); }) : null]);
      }
      var showing = { files: [], urls: [], trims: [] };
      function show(files, urls, trims) {
        showing = { files: files, urls: urls, trims: trims || [] };
        held.textContent = files.length ? files.length + (files.length === 1 ? " file." : " files.") : "The folder is empty, so this amount shows nothing yet. Drop videos here.";
        thumbs.textContent = "";
        files.forEach(function (name, i) { thumbs.appendChild(thumb(name, urls[i], (trims || [])[i])); });
      }
      // Each is named first. Once added, each video can be trimmed there and then, one after another.
      function send(files) {
        var named = [], at = 0;
        (function ask() {
          if (at === files.length) return keep(named);
          var file = files[at];
          at += 1;
          var address = URL.createObjectURL(file);
          window.StreamNaming.ask(ui, {
            title: "Name this " + (/\.(mp4|webm)$/i.test(file.name) ? "video" : "picture") + (files.length > 1 ? " (" + at + " of " + files.length + ")" : ""),
            file: file.name, url: address, yes: "Add it", no: "Leave it out",
            done: function (name) {
              URL.revokeObjectURL(address);
              if (name) named.push(new File([file], name, { type: file.type }));
              ask();
            }
          });
        }());
      }
      function keep(chosen) {
        var left = chosen.length, added = [];
        if (!left) return;
        chosen.forEach(function (f) {
          var kept = el("input");
          ui.upload(f, kept, function (url) {
            added.push(url); left -= 1;
            if (left) return;
            ui.toast("Added " + chosen.length + (chosen.length === 1 ? " file." : " files.") + " Save to keep this amount.");
            var videos = added.filter(function (u) { return /\.(mp4|webm)$/i.test(u); });
            (function next() {
              if (!videos.length) return look();
              var url2 = videos.shift();
              window.StreamTrim(ui, { amount: parseInt(one.amount.value, 10), name: decodeURIComponent(url2.split("/").pop()), url: url2, kept: {}, done: next });
            }());
          }, home);
        });
      }
      // What is in the folder as it stands, for an amount that has been saved.
      function look() {
        var n = parseInt(one.amount.value, 10);
        if (!(n > 0)) return;
        api("bitalerts?amount=" + n).then(function (answer) { var d = answer.found || answer; show(d.files, d.urls, d.trims); }).catch(ui.failed);
      }
      if (a.files) show(a.files, a.urls, a.trims); else held.textContent = "Drop videos here once the number of bits is typed.";
      one.node = el("div", { "class": "card", style: "margin-top:8px" }, [
        row([one.amount, one.more, one.title, el("span", { text: "volume" }), one.volume,
          button("Play it", function () { api("bitalerts/test", { amount: parseInt(one.amount.value, 10) }).then(played).catch(ui.failed); }),
          button("Remove", function () { rows.splice(rows.indexOf(one), 1); one.node.remove(); }, "danger")]),
        row([button("Add files", function () { if (amountFirst()) file.click(); }),
          ui.state().remote ? null : button("Open its folder", function () { if (amountFirst()) api("assets/open", { "for": home() }).then(function () { ui.toast("Opened in your file manager."); }).catch(ui.failed); }),
          button("Look again", look), file]),
        held, thumbs]);
      // Files dragged onto an amount go into its folder.
      one.node.addEventListener("dragover", function (e) { e.preventDefault(); one.node.style.outline = "2px dashed var(--accent, #bf94ff)"; });
      one.node.addEventListener("dragleave", function (e) { if (!one.node.contains(e.relatedTarget)) one.node.style.outline = ""; });
      one.node.addEventListener("drop", function (e) {
        e.preventDefault(); one.node.style.outline = "";
        var dropped = Array.prototype.filter.call(e.dataTransfer.files, function (f) { return /\.(mp4|webm|png|jpe?g|gif|webp)$/i.test(f.name); });
        if (!dropped.length) return ui.toast("Drop a video or a picture: mp4, webm, png, jpg, gif or webp.", true);
        if (amountFirst()) send(dropped);
      });
      one.look = look;
      rows.push(one);
      listHost.insertBefore(one.node, before || listHost.lastChild);
    }
    function save() {
      var sent = rows.map(function (r) { return { amount: parseInt(r.amount.value, 10), more: r.more.value === "more", title: r.title.value, volume: parseInt(r.volume.value, 10) }; });
      api("bitalerts", { alerts: sent }).then(function (found) { ui.toast("Saved."); draw(found); }).catch(ui.failed);
    }
    function drawRecent(list) {
      recentHost.textContent = "";
      if (!list.length) recentHost.appendChild(soft("None yet. A cheer that plays an alert is listed here."));
      list.forEach(function (r) {
        recentHost.appendChild(row([el("code", { text: r.amount.toLocaleString() }), el("span", { "class": "grow", text: r.name + (r.message ? ": " + r.message : "") }),
          el("span", { "class": "soft", text: new Date(r.at * 1000).toLocaleTimeString() }),
          button("Play again", function () { api("bitalerts/replay", { id: r.id }).then(played).catch(ui.failed); })]));
      });
      recentHost.appendChild(row([button("Look again", function () { api("bitalerts").then(function (answer) { drawRecent((answer.found || answer).recent); }).catch(ui.failed); })]));
    }
    function draw(d) {
      drawRecent(d.recent || []);
      drawControls(d);
      drawOptions(d);
      sourceHost.textContent = "";
      if (!d.overlays.length) {
        sourceHost.appendChild(bad("You have not added the Bit Alerts overlay yet, so nothing can show."));
        sourceHost.appendChild(row([button("Add the overlay", function () { api("overlays", { overlay: "bit-alerts" }).then(function () { return ui.load(); }).then(load).catch(ui.failed); }, "primary")]));
      }
      d.overlays.forEach(function (o) {
        var url = text(o.url, "Browser source address", { "class": "grow", readonly: "readonly" });
        sourceHost.appendChild(row([url, button("Copy", function () { url.select(); if (navigator.clipboard) navigator.clipboard.writeText(o.url).then(function () { ui.toast("Copied."); }).catch(ui.failed); }),
          button("Its settings", function () { ui.go("overlay", o.id); })]));
        var place = el("select", { "aria-label": "Where the words sit over the video" }, [["top", "Top"], ["middle", "Middle"], ["bottom", "Bottom"]].map(function (x) { return el("option", { value: x[0], text: x[1], selected: x[0] === o.textPlace }); }));
        // Each is saved to the overlay as it is changed, and an open source loads again to show it.
        function keep(change, said) {
          api("overlays/" + o.id, { settings: Object.assign({}, o.settings, change) }).then(function () { Object.assign(o.settings, change); ui.toast(said); }).catch(ui.failed);
        }
        place.addEventListener("change", function () { keep({ textPlace: place.value }, "The words are now at the " + place.value + "."); });
        var size = el("input", { type: "range", min: 50, max: 250, step: 5, value: o.scale, "aria-label": "Size of the words" }), shown = el("span", { text: o.scale + "%" });
        size.addEventListener("input", function () { shown.textContent = size.value + "%"; });
        size.addEventListener("change", function () { keep({ scale: parseInt(size.value, 10) }, "Text size is " + size.value + "%."); });
        var shade = el("select", { "aria-label": "Shade behind the words" }, [["line", "Only as wide as each line"], ["box", "One box round them"], ["full", "Across the whole video"], ["none", "No shade"]].map(function (x) { return el("option", { value: x[0], text: x[1], selected: x[0] === o.shade }); }));
        shade.addEventListener("change", function () { keep({ shade: shade.value }, "Shade changed."); });
        sourceHost.appendChild(row([el("span", { text: "Words over the video" }), place, el("span", { text: "size" }), size, shown]));
        var entrance = el("select", { "aria-label": "How an alert arrives" }, [["pop", "Pops in"], ["fade", "Fades in"], ["slide", "Slides up"], ["none", "Just appears"]].map(function (x) { return el("option", { value: x[0], text: x[1], selected: x[0] === o.entrance }); }));
        entrance.addEventListener("change", function () { keep({ entrance: entrance.value }, "Saved."); });
        sourceHost.appendChild(row([el("span", { text: "Shade behind them" }), shade, el("span", { text: "Each alert" }), entrance]));
        sourceHost.appendChild(soft(o.open ? "Open." : "Not open. Add it in OBS as a browser source over the area you want it in: the frame fits each video inside that area. Tick Control audio via OBS to hear it."));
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
