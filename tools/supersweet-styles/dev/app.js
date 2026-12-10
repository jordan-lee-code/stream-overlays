/* Copyright (c) 2026 Jordan Lee (https://ko-fi.com/journeyingjordan). Released under the MIT licence: this notice must be kept in copies and substantial portions of the code. See LICENSE. */
/* The style maker's page: brings a design in, shows what it makes, and builds the three stylesheets. The work of reading a design and
 * putting it into a stylesheet is in mapping.js, which is tested. Everything a design holds is shown with textContent, never as markup. */
(function () {
  "use strict";
  var M = window.SSBMapping;
  var FILES = [{ file: "supersweet-timer.css", title: "Timer" }, { file: "supersweet-info.css", title: "Info panels" }, { file: "supersweet-task-list.css", title: "Task list" }];
  var KEY = "supersweet-styles-design";
  var presets = [], base = {}, design = { themePreset: "midnight" }, from = "", mapped = null, fontLink = null;
  var $ = function (id) { return document.getElementById(id); };

  function say(text) { $("loaded").textContent = text; }
  function text(tag, value, cls) { var n = document.createElement(tag); n.textContent = value; if (cls) n.className = cls; return n; }

  function setDesign(settings, label, quiet) {
    design = settings; from = label || "";
    try { localStorage.setItem(KEY, JSON.stringify({ settings: settings, from: from })); } catch (e) { /* the page still works without a place to remember */ }
    if (!quiet) say(label ? "Using " + label + "." : "Using that design.");
    $("preset").value = presets.some(function (p) { return p.key === settings.themePreset; }) ? settings.themePreset : "";
    refresh();
  }

  function option() { return { sparkles: $("sparkles").value === "on" ? true : $("sparkles").value === "off" ? false : undefined, lowercase: $("lowercase").checked }; }

  function row(label, value, swatch) {
    var d = document.createElement("div");
    if (swatch) { var s = document.createElement("span"); s.className = "sw"; s.style.background = swatch; d.appendChild(s); }
    d.appendChild(text("span", label, "k")); d.appendChild(text("span", value, "v"));
    d.title = value;
    return d;
  }

  function refresh() {
    if (!presets.length) return;
    mapped = M.map(design, presets);
    var v = mapped.values, box = $("values");
    box.textContent = "";
    box.appendChild(row("Font", mapped.fontFamily || "your system's font"));
    box.appendChild(row("Weight", v.headingWeight + " headings, " + v.weight + " words"));
    box.appendChild(row("Box", v.panel, v.panel));
    box.appendChild(row("Words", v.text, v.text));
    box.appendChild(row("Accent", v.accent, v.accent));
    box.appendChild(row("Lines", v.line, v.line));
    box.appendChild(row("Corners", Math.round(v.radiusRatio * M.DEFAULT_RADIUS) + " (as in the overlays)"));
    var o = option(), sparkles = o.sparkles === undefined ? v.sparkles === "block" : o.sparkles;
    box.appendChild(row("Sparkles", sparkles ? "on, " + v.sparkleColor : "off"));
    var notes = $("notes"); notes.textContent = "";
    mapped.notes.forEach(function (n) { notes.appendChild(text("li", n)); });

    var s = $("sketch").style;
    s.setProperty("--ss-text", v.text); s.setProperty("--ss-panel", v.panel); s.setProperty("--ss-accent", v.accent); s.setProperty("--ss-line", v.line);
    s.setProperty("--ss-font", v.font); s.setProperty("--ss-weight", v.weight); s.setProperty("--ss-heading-weight", v.headingWeight);
    s.setProperty("--ss-sparkles", sparkles ? "block" : "none"); s.setProperty("--ss-sparkle-color", v.sparkleColor); s.setProperty("--ss-sparkle-opacity", v.sparkleOpacity);
    s.setProperty("--ratio", v.radiusRatio);
    var shape = M.SHAPES[v.shape];
    ["bar", "underline", "heading-case", "tick-corner", "ring-corner"].forEach(function (n) { s.setProperty("--ss-" + n, shape[n]); });
    s.setProperty("--ss-heading-band", v.band);
    $("sketch").classList.toggle("lower", o.lowercase);
    if (mapped.fontImport) {
      if (!fontLink) { fontLink = document.createElement("link"); fontLink.rel = "stylesheet"; document.head.appendChild(fontLink); }
      if (fontLink.href !== mapped.fontImport) fontLink.href = mapped.fontImport;
    }
    build();
  }

  function download(name, body) {
    var a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([body], { type: "text/css" })); a.download = name;
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
  }
  function copy(box, button) {
    var done = function () { button.textContent = "Copied"; setTimeout(function () { button.textContent = "Copy"; }, 1500); };
    var fallback = function () { box.select(); try { document.execCommand("copy"); done(); } catch (e) { button.textContent = "Select and copy"; } };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(box.value).then(done, fallback); else fallback();
  }

  var outputs = {};
  function build() {
    var host = $("outputs"), problem = $("problem");
    host.textContent = ""; outputs = {}; problem.hidden = true;
    FILES.forEach(function (f) {
      var wrap = document.createElement("div"); wrap.className = "output";
      wrap.appendChild(text("h3", f.title + " (" + f.file + ")"));
      var box = document.createElement("textarea"); box.readOnly = true; box.spellcheck = false; box.setAttribute("aria-label", f.title + " stylesheet");
      try { box.value = M.apply(base[f.file] || "", mapped, option()); outputs[f.file] = box.value; }
      catch (e) { box.value = ""; problem.hidden = false; problem.textContent = base[f.file] === undefined ? "The plain stylesheets could not be loaded here. Open this page from the website, or from a web server in the tool's folder (python3 -m http.server)." : "Could not build " + f.file + ": " + e.message; }
      wrap.appendChild(box);
      var copyButton = text("button", "Copy"); copyButton.type = "button"; copyButton.addEventListener("click", function () { copy(box, copyButton); });
      var saveButton = text("button", "Download"); saveButton.type = "button"; saveButton.style.marginLeft = "8px";
      saveButton.addEventListener("click", function () { if (box.value) download(f.file, box.value); });
      wrap.appendChild(copyButton); wrap.appendChild(saveButton);
      host.appendChild(wrap);
    });
  }

  function useText(body, label) {
    var r = M.read(body);
    if (r.error) { say(r.error); return false; }
    setDesign(r.settings, r.from ? (label ? label + ", from " + r.from : r.from) : label);
    return true;
  }

  function listProfiles(entries) {
    var box = $("profiles"); box.textContent = ""; box.hidden = !entries.length;
    entries.forEach(function (e) {
      var b = document.createElement("button"); b.type = "button";
      b.appendChild(document.createTextNode(e.name));
      b.appendChild(text("small", (e.from || "a design") + " · " + (e.settings.themePreset || "no preset")));
      b.addEventListener("click", function () {
        Array.prototype.forEach.call(box.children, function (c) { c.classList.remove("on"); });
        b.classList.add("on"); setDesign(e.settings, e.name);
      });
      box.appendChild(b);
    });
  }

  function chooseFolder() {
    window.showDirectoryPicker({ id: "stream-overlays-profiles" }).then(function (dir) {
      var work = [];
      var it = dir.values();
      var next = function () {
        return it.next().then(function (step) {
          if (step.done) return;
          var h = step.value;
          if (h.kind === "file" && /\.json$/i.test(h.name)) {
            work.push(h.getFile().then(function (f) { return f.size < 200000 ? f.text() : ""; }).then(function (t) {
              var r = M.read(t);
              return r.error ? null : { name: h.name.replace(/\.json$/i, ""), settings: r.settings, from: r.from };
            }).catch(function () { return null; }));
          }
          return next();
        });
      };
      return next().then(function () { return Promise.all(work); }).then(function (all) {
        var found = all.filter(Boolean).sort(function (a, b) { return a.name < b.name ? -1 : 1; });
        listProfiles(found);
        say(found.length ? "Found " + found.length + " design" + (found.length === 1 ? "" : "s") + " in " + dir.name + ". Choose one." : "There are no designs in " + dir.name + ".");
      });
    }).catch(function (e) { if (e && e.name !== "AbortError") say("Could not open that folder: " + e.message); });
  }

  function start() {
    Promise.all([
      fetch("presets.json").then(function (r) { return r.json(); }),
      Promise.all(FILES.map(function (f) { return fetch("../" + f.file).then(function (r) { if (!r.ok) throw new Error(f.file); return r.text(); }).then(function (t) { base[f.file] = t; }).catch(function () { /* said under the stylesheets */ }); }))
    ]).then(function (got) {
      presets = got[0];
      var select = $("preset"); select.textContent = "";
      var custom = document.createElement("option"); custom.value = ""; custom.textContent = "A design you brought in"; select.appendChild(custom);
      presets.forEach(function (p) { var o = document.createElement("option"); o.value = p.key; o.textContent = p.label; select.appendChild(o); });
      var saved = null;
      try { saved = JSON.parse(localStorage.getItem(KEY) || "null"); } catch (e) { saved = null; }
      if (saved && saved.settings && typeof saved.settings === "object") { setDesign(saved.settings, saved.from, true); say("Using the design from last time" + (saved.from ? " (" + saved.from + ")" : "") + "."); }
      else setDesign({ themePreset: "midnight" }, "", true);
    }).catch(function () { say("Could not load the style presets. Open this page from the website, or from a web server in the tool's folder."); });
  }

  $("preset").addEventListener("change", function () { if ($("preset").value) setDesign({ themePreset: $("preset").value }, "the " + $("preset").selectedOptions[0].textContent + " preset"); });
  $("sparkles").addEventListener("change", refresh);
  $("lowercase").addEventListener("change", refresh);
  $("file").addEventListener("click", function () { $("file-input").click(); });
  $("file-input").addEventListener("change", function () {
    var f = $("file-input").files[0]; if (!f) return;
    if (f.size > 200000) { say("That file is too big to be a design."); return; }
    f.text().then(function (t) { useText(t, f.name.replace(/\.json$/i, "")); });
    $("file-input").value = "";
  });
  $("use-paste").addEventListener("click", function () { useText($("paste").value, "the pasted design"); });
  $("all").addEventListener("click", function () {
    FILES.forEach(function (f, i) { setTimeout(function () { if (outputs[f.file]) download(f.file, outputs[f.file]); }, i * 350); });
  });
  if (typeof window.showDirectoryPicker === "function") $("folder").addEventListener("click", chooseFolder);
  else { $("folder").hidden = true; $("folder-hint").textContent = "Your browser cannot open a folder, so choose one design file instead. A Chromium browser, such as Chrome or Edge, can open the profiles folder."; }
  start();
})();
