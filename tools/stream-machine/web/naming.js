/* Copyright (c) 2026 Jordan Lee (https://ko-fi.com/journeyingjordan). Released under the MIT licence: this notice must be kept in copies and substantial portions of the code. See LICENSE. */
/* Naming a bit alert video. Every one is asked about once: as it is dragged in or added, or when it turns up in a folder
 * because it was put there with the file manager. */
(function () {
  "use strict";
  var EVERY = 3000;

  // As the app will save it: lower case with hyphens between words.
  function kebab(text) {
    return text.normalize("NFKD").replace(/[̀-ͯ'’]/g, "").replace(/([a-z0-9])(?=[A-Z])/g, "$1-").toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "").slice(0, 60).replace(/-+$/, "");
  }

  // `what` is { title, file, url, yes, no, done }. `done` is given the new file name, or nothing if it was put off.
  function ask(ui, what) {
    var el = ui.el, button = ui.button;
    var ext = (/\.[a-z0-9]+$/i.exec(what.file) || [""])[0].toLowerCase(), video = ext === ".mp4" || ext === ".webm";
    var preview = el(video ? "video" : "img", video ? { src: what.url, controls: "controls", muted: "muted", playsinline: "playsinline", preload: "metadata" } : { src: what.url, alt: "" });
    preview.style.cssText = "width:100%;max-height:36vh;object-fit:contain;background:#000;border-radius:8px";
    var name = el("input", { type: "text", value: kebab(what.file.slice(0, what.file.length - ext.length)), "aria-label": "Name", "class": "grow", maxlength: 80 });
    var saved = el("p", { "class": "soft" });
    function show() { var k = kebab(name.value); saved.textContent = k ? "It will be saved as " + k + ext : "Give it a name."; yes.disabled = !k; }
    function close(result) { if (video) preview.pause(); shade.remove(); what.done(result); }
    function take() { var k = kebab(name.value); if (k) close(k + ext); }
    var yes = button(what.yes, take, "primary");
    name.addEventListener("input", show);
    name.addEventListener("keydown", function (e) { if (e.key === "Enter") take(); if (e.key === "Escape") close(""); });
    var panel = el("div", { "class": "picker card", role: "dialog", "aria-modal": "true", "aria-label": what.title, style: "width:min(560px, 94vw);overflow:auto" }, [
      el("h2", { text: what.title }), el("p", { "class": "soft", text: what.file }), preview, el("div", { "class": "row" }, [name]), saved,
      el("div", { "class": "row" }, [yes, button(what.no, function () { close(""); })])]);
    var shade = el("div", { "class": "shade" }, [panel]);
    document.body.appendChild(shade);
    show();
    name.focus();
    name.select();
  }

  // Looks now and then for files put straight into the folders, and asks about each. It waits its turn behind anything else
  // that is open, and while something is being typed.
  function watch(ui) {
    var later = {}, asking = false;
    function busy() {
      var on = document.activeElement;
      return asking || !!document.querySelector(".shade") || !!(on && /^(INPUT|TEXTAREA|SELECT)$/.test(on.tagName) && !/^(button|checkbox|range)$/.test(on.type));
    }
    window.setInterval(function () {
      if (busy() || !ui.state() || ui.state().remote) return;
      ui.api("bitalerts/new").then(function (answer) {
        var one = (answer.found || answer.files || []).filter(function (f) { return !later[f.url]; })[0];
        if (!one || busy()) return;
        asking = true;
        var video = /\.(mp4|webm)$/i.test(one.name);
        function finished() { asking = false; if (window.StreamBitRefresh) window.StreamBitRefresh(); }
        ask(ui, {
          title: "A new file for " + one.amount.toLocaleString() + " bits" + (video ? ", step 1 of 2: name it" : ""), file: one.name, url: one.url,
          yes: video ? "Next: trim it" : "Save with this name", no: "Not now",
          done: function (to) {
            if (!to) { later[one.url] = true; asking = false; return; }
            ui.api("bitalerts/rename", { amount: one.amount, name: one.name, to: to }).then(function (r) {
              ui.toast("Saved as " + r.name + ".");
              if (!video) return finished();
              window.StreamTrim(ui, { amount: one.amount, name: r.name, url: r.url, kept: {}, step: ", step 2 of 2", done: finished });
            }).catch(function (e) { later[one.url] = true; asking = false; ui.failed(e); });
          }
        });
      }).catch(function () {});                       // the dashboard says for itself when the app has stopped
    }, EVERY);
  }

  window.StreamNaming = { ask: ask, watch: watch, kebab: kebab };
}());
