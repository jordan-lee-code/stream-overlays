/* Copyright (c) 2026 Jordan Lee (https://ko-fi.com/journeyingjordan). Released under the MIT licence: this notice must be kept in copies and substantial portions of the code. See LICENSE. */
/* The import wizard every sound, picture and video goes through: a name, saved in kebab case, and then for a sound or video
 * the part to play. It is the same whether a file was added in the app or turned up in a folder. */
(function () {
  "use strict";
  var EVERY = 3000;

  // As the app will save it: lower case with hyphens between words.
  function kebab(text) {
    return text.normalize("NFKD").replace(/[\u0300-\u036f'\u2019]/g, "").replace(/([a-z0-9])(?=[A-Z])/g, "$1-").toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "").slice(0, 60).replace(/-+$/, "");
  }
  function extension(name) { return (/\.[a-z0-9]+$/i.exec(name) || [""])[0].toLowerCase(); }
  function kindOf(name) { var e = extension(name); return /^\.(mp4|webm)$/.test(e) ? "video" : /^\.(mp3|wav|ogg|m4a)$/.test(e) ? "sound" : "picture"; }

  // `what` is { title, file, url, yes, no, keep, command, done }. `done` is given {name, command}, or nothing if it was put
  // off. With `keep`, the name it has can be kept, which gives {name: ""}.
  function ask(ui, what) {
    var el = ui.el, button = ui.button;
    var ext = extension(what.file), kind = kindOf(what.file);
    var preview = kind === "picture" ? el("img", { src: what.url, alt: "" }) : el(kind === "video" ? "video" : "audio", { src: what.url, controls: "controls", preload: "metadata", playsinline: "playsinline" });
    preview.untrimmed = true;
    preview.style.cssText = kind === "sound" ? "width:100%" : "width:100%;max-height:34vh;object-fit:contain;background:#000;border-radius:8px";
    var name = el("input", { type: "text", value: kebab(what.file.slice(0, what.file.length - ext.length)), "aria-label": "Name", "class": "grow", maxlength: 80 });
    var command = what.command ? el("input", { type: "text", "aria-label": "Chat command", placeholder: "Chat command to play it, such as !airhorn (optional)", "class": "grow", maxlength: 26 }) : null;
    var saved = el("p", { "class": "soft" });
    function show() { var k = kebab(name.value); saved.textContent = k ? "It will be saved as " + k + ext : "Give it a name."; yes.disabled = !k; }
    function close(result) { if (preview.pause) preview.pause(); shade.remove(); what.done(result); }
    function take() { var k = kebab(name.value); if (k) close({ name: k + ext, command: command ? command.value.trim() : "" }); }
    var yes = button(what.yes, take, "primary");
    name.addEventListener("input", show);
    name.addEventListener("keydown", function (e) { if (e.key === "Enter") take(); if (e.key === "Escape") close(null); });
    var panel = el("div", { "class": "picker card", role: "dialog", "aria-modal": "true", "aria-label": what.title, style: "width:min(560px, 94vw);overflow:auto" }, [
      el("h2", { text: what.title }), el("p", { "class": "soft", text: what.file }), preview, el("div", { "class": "row" }, [name]), saved,
      command ? el("div", { "class": "row" }, [command]) : null,
      el("div", { "class": "row" }, [yes, what.keep ? button("Keep its name", function () { close({ name: "", command: command ? command.value.trim() : "" }); }) : null,
        button(what.no, function () { close(null); })])]);
    var shade = el("div", { "class": "shade" }, [panel]);
    document.body.appendChild(shade);
    show();
    name.focus();
    name.select();
  }

  // Step two, for anything with a length.
  function trim(ui, url, done) {
    var name = decodeURIComponent(url.split("/").pop());
    if (kindOf(name) === "picture") return done();
    window.StreamTrim(ui, { name: name, url: url, kept: {}, step: ", step 2 of 2", done: done });
  }

  // A file chosen or dragged in. `kept` is given its address once the wizard is done, `left` is called if it is left out,
  // and `over` always, at the end.
  function add(ui, file, purpose, kept, left, over) {
    var address = URL.createObjectURL(file), kind = kindOf(file.name);
    function stop() { if (left) left(); over(); }
    ask(ui, {
      title: kind === "picture" ? "Name this picture" : "Step 1 of 2: name this " + kind, file: file.name, url: address,
      yes: kind === "picture" ? "Add it" : "Next: trim it", no: "Leave it out",
      done: function (result) {
        URL.revokeObjectURL(address);
        if (!result) return stop();
        fetch("/api/media?for=" + encodeURIComponent(purpose) + "&name=" + encodeURIComponent(result.name), { method: "POST", headers: { "Content-Type": "application/octet-stream" }, body: file })
          .then(function (r) { return r.json().then(function (x) { if (!r.ok) throw new Error(x.error); return x.url; }); })
          .then(function (url) { trim(ui, url, function () { kept(url); over(); }); })
          .catch(function (e) { ui.failed(e); stop(); });
      }
    });
  }

  // Looks now and then for files put straight into the folders, and takes each through the same steps. It waits its turn
  // behind anything else that is open, while something is being typed, and while the page it belongs to has changes on it.
  function watch(ui) {
    var later = {}, asking = false, dirty = false;
    var view = document.getElementById("view");
    function touched() { dirty = true; }
    view.addEventListener("input", touched);
    view.addEventListener("change", touched);
    document.addEventListener("click", function (e) { if (e.target.closest && e.target.closest("nav [data-view], header button")) dirty = false; }, true);
    function busy() {
      var on = document.activeElement;
      return asking || !!document.querySelector(".shade") || !!(on && /^(INPUT|TEXTAREA|SELECT)$/.test(on.tagName) && !/^(button|checkbox|range)$/.test(on.type));
    }
    function title(one) {
      return one.section === "walkons" ? "A new walk-on file for " + one.who : one.section === "bitalerts" ? "A new file for " + Number(one.who).toLocaleString() + " bits"
        : one.section === "sounds" ? "A new sound" : "A new file";
    }
    window.setInterval(function () {
      if (busy() || !ui.state() || ui.state().remote) return;
      ui.api("media/new").then(function (answer) {
        var files = answer.files || answer.found || [];
        var one = files.filter(function (f) { return !later[f.url] && !(dirty && ui.here(f.section)); })[0];
        if (!one || busy()) return;
        asking = true;
        var kind = kindOf(one.name);
        function finished() {
          asking = false;
          if (ui.here(one.section) && !dirty) ui.go(one.section);
        }
        ask(ui, {
          title: title(one) + (kind === "picture" ? "" : ", step 1 of 2: name it"), file: one.name, url: one.url, command: one.section === "sounds",
          yes: kind === "picture" ? "Save with this name" : "Next: trim it", keep: true, no: "Not now",
          done: function (result) {
            if (!result) { later[one.url] = true; asking = false; return; }
            ui.api("media/finish", { url: one.url, to: result.name, command: result.command }).then(function (r) {
              ui.toast(r.said || "Saved as " + r.name + ".");
              trim(ui, r.url, finished);
            }).catch(function (e) { later[one.url] = true; asking = false; ui.failed(e); });
          }
        });
      }).catch(function () {});                       // the dashboard says for itself when the app has stopped
    }, EVERY);
  }

  window.StreamNaming = { ask: ask, add: add, watch: watch, kebab: kebab };
}());
