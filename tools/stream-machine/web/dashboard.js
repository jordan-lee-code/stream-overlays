/* Copyright (c) 2026 Jordan Lee (https://ko-fi.com/journeyingjordan). Released under the MIT licence: this notice must be kept in copies and substantial portions of the code. See LICENSE. */
/* The dashboard: which overlays are set up, each one's settings with a live preview, and the connections to Twitch and the tip
 * services. Names and messages from chat are only ever put on the page as text. */
(function () {
  "use strict";
  var view = document.getElementById("view"), state = null, current = { name: "" }, leaving = null, refresh = null;

  function el(tag, attrs, kids) {
    var e = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      var v = attrs[k];
      if (v === undefined || v === null) return;
      if (k === "text") e.textContent = v;
      else if (k.slice(0, 2) === "on") e.addEventListener(k.slice(2), v);
      else if (k === "value" || k === "checked" || k === "disabled" || k === "selected") e[k] = v;
      else e.setAttribute(k, v);
    });
    [].concat(kids || []).forEach(function (c) { if (c) e.appendChild(typeof c === "string" ? document.createTextNode(c) : c); });
    return e;
  }
  function button(label, fn, cls) { return el("button", { type: "button", "class": cls, text: label, onclick: fn }); }
  var toastTimer;
  function toast(text, bad) {
    var t = document.getElementById("toast");
    t.textContent = text; t.className = bad ? "bad" : "";
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.textContent = ""; }, bad ? 7000 : 3000);
  }
  function api(path, body, method) {
    var options = body === undefined ? { method: method || "GET" } : { method: method || "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) };
    return fetch("/api/" + path, options).then(function (r) {
      return r.json().then(function (d) { if (!r.ok) throw new Error(d.error || "That did not work."); return d; });
    }, function () { throw new Error("The app is not answering. Is it still running?"); });
  }
  function failed(e) { toast(e.message, true); }
  function copyText(text) {
    var fallback = function () { var a = el("textarea", { value: text }); document.body.appendChild(a); a.select(); document.execCommand("copy"); a.remove(); toast("Copied."); };
    if (navigator.clipboard) navigator.clipboard.writeText(text).then(function () { toast("Copied."); }, fallback); else fallback();
  }

  // ---- the frame around every view -----------------------------------------------------------------------------------
  function overall() {
    var found = state.update, newer = found.state === "ready" || found.state === "available", note = document.getElementById("update");
    document.getElementById("report").hidden = !state.report;
    note.hidden = !newer || state.remote; note.textContent = newer ? "Version " + found.latest + " is ready" : "";
    var s = document.getElementById("status"), t = state.twitch, ev = state.events;
    var some = (ev.events || []).some(function (e) { return !e.ok; });
    if (!t.signedIn) { s.textContent = "Not signed in to Twitch"; s.className = "pill bad"; }
    else if (ev.state === "connected") { s.textContent = t.name + (some ? ": some events missing" : ": connected"); s.className = "pill " + (some ? "warn" : "good"); }
    else { s.textContent = t.name + ": connecting to Twitch"; s.className = "pill warn"; }
    // A moderator with full access has the streamer's dashboard, without the parts that are the streamer's alone.
    if (state.remote) {
      ["connections", "obs", "games"].forEach(function (v) { var b = document.querySelector('nav [data-view="' + v + '"]'); if (b) b.hidden = true; });
      document.getElementById("settings").hidden = true; document.getElementById("quit").hidden = true; document.getElementById("guide").hidden = true;
      s.textContent = "Moderating for " + t.name; s.className = "pill " + (ev.state === "connected" ? "good" : "warn");
    }
  }
  function folded() { try { return JSON.parse(window.localStorage.getItem("stream-machine-folded")) || {}; } catch (e) { return {}; } }
  function newCanvas() {
    var n = 1;
    while (state.canvases.some(function (c) { return c.name === "Canvas " + n; })) n++;
    api("canvases", { name: "Canvas " + n }).then(function (made) { return load().then(function () { go("canvas", made.id); }); }).catch(failed);
  }
  function sidebar() {
    document.getElementById("settings").setAttribute("aria-pressed", String(current.name === "app"));
    document.getElementById("your-commands").setAttribute("aria-pressed", String(current.name === "commands"));
    var list = document.getElementById("mine"), focused = document.activeElement && document.activeElement.getAttribute("data-id");
    list.textContent = "";
    var byId = {}, placed = {}, closed = folded();
    state.overlays.forEach(function (o) { byId[o.id] = o; });
    function entry(key, name, open, here, label, press) {
      var b = el("button", { type: "button", "data-id": key, "aria-current": here ? "page" : null, title: open ? "Open as a browser source" : "Not open anywhere at the moment", onclick: press },
        [el("span", { "class": "dot" + (open ? " good" : "") }), el("span", { text: name })]);
      if (focused === key) setTimeout(function () { b.focus(); }, 0);
      return label ? el("li", {}, [label, b]) : el("li", {}, [b]);
    }
    function overlay(o, within) { return entry(within + o.id, o.name, o.open, current.name === "overlay:" + o.id, null, function () { go("overlay", o.id); }); }
    // Canvases come first, each with what is on it folding away beneath it. An overlay on several is listed under each, and is the same one.
    state.canvases.forEach(function (c) {
      var shut = !!closed[c.id], key = "fold:" + c.id;
      var fold = el("button", { type: "button", "class": "fold", "data-id": key, "aria-expanded": String(!shut), "aria-label": (shut ? "Show" : "Hide") + " what is on " + c.name, text: shut ? "\u25b8" : "\u25be",
        onclick: function () { var f = folded(); if (f[c.id]) delete f[c.id]; else f[c.id] = true; window.localStorage.setItem("stream-machine-folded", JSON.stringify(f)); sidebar(); } });
      if (focused === key) setTimeout(function () { fold.focus(); }, 0);
      var node = entry(c.id, c.name, c.open, current.name === "canvas:" + c.id, fold, function () { go("canvas", c.id); });
      node.className = "canvas";
      var inside = el("ul", {}, c.items.filter(function (i) { return byId[i]; }).map(function (i) { placed[i] = true; return overlay(byId[i], c.id + "/"); }));
      inside.hidden = shut;
      node.appendChild(inside);
      list.appendChild(node);
    });
    state.overlays.forEach(function (o) { if (!placed[o.id]) list.appendChild(overlay(o, "")); });
    Array.prototype.forEach.call(document.querySelectorAll("nav > button"), function (b) {
      if (b.getAttribute("data-view") === current.name) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current");
    });
  }
  function load() { return api("state").then(function (s) { state = s; overall(); sidebar(); if (refresh) refresh(); }); }

  function go(name, id) {
    if (leaving && !leaving()) return;
    leaving = null; refresh = null;
    current.name = id ? name + ":" + id : name;
    view.textContent = "";
    sidebar();
    view.scrollTop = 0;
    if (name === "canvas") window.StreamCanvas(ui, id); else if (name === "add") addView(); else if (name === "connections") connectionsView(); else if (name === "activity") activityView(); else if (window.StreamViews[name]) window.StreamViews[name](ui); else if (name === "themes") themesView(); else if (name === "theme") themeEditor(); else editorView(id);
  }

  // ---- adding ---------------------------------------------------------------------------------------------------------
  var CATEGORIES = [["goals", "Goals and counters"], ["chat", "Chat and viewers"], ["info", "On-screen info"], ["start-end", "Stream start and end"], ["games", "Games"], ["other", "Other"]];
  // Everything there is to add: each overlay, with its other forms straight after it. A column is not a card of its own: it
  // is the second button on the card of the bar it is.
  function offered(s) {
    return s.library.reduce(function (all, o) {
      if (o.replaced) return all;
      var forms = (s.variants || []).filter(function (v) { return v.of === o.name; });
      var column = forms.filter(function (v) { return v.column; })[0];
      return all.concat([column ? Object.assign({ down: column }, o) : o], forms.filter(function (v) { return !v.column; }));
    }, []);
  }
  function addView() {
    view.appendChild(el("h2", { text: "Add an overlay" }));
    view.appendChild(el("p", { "class": "soft", text: "Each one you add gets its own address to use as a browser source in OBS, and its own settings. Add the same overlay twice to have it two ways." }));
    var find = el("input", { type: "search", placeholder: "Find an overlay", "aria-label": "Find an overlay", style: "width:100%;max-width:420px", oninput: function () { list(); } }), host = el("div");
    view.appendChild(find);
    view.appendChild(host);
    list();
    function list() {
    var term = find.value.trim().toLowerCase();
    host.textContent = "";
    CATEGORIES.forEach(function (c) {
      var some = offered(state).filter(function (o) { return o.category === c[0] || (c[0] === "other" && !CATEGORIES.some(function (x) { return x[0] === o.category; })); })
        .filter(function (o) { return !term || (o.title + " " + o.description + (o.down ? " " + o.down.title + " " + o.down.description : "")).toLowerCase().indexOf(term) !== -1; });
      if (!some.length) return;
      host.appendChild(el("h3", { text: c[1] }));
      host.appendChild(el("div", { "class": "cards" }, some.map(function (o) {
        var picture = el("img", { src: "/card/" + encodeURIComponent(o.name) + ".png", alt: "", loading: "lazy" });
        picture.addEventListener("error", function () { picture.remove(); });
        function add(name) {
          api("overlays", { overlay: name }).then(function (made) {
            return dressNew(made.id).catch(function (e) { toast("Added, though the default theme could not be put on it. " + e.message, true); })
              .then(load).then(function () { go("overlay", made.id); });
          }).catch(failed);
        }
        var words = [picture, el("strong", { text: o.title }), el("span", { "class": "soft", text: o.description })];
        if (!o.down) return el("button", { type: "button", "class": "card", onclick: function () { add(o.name); } }, words);
        return el("div", { "class": "card" }, words.concat([el("div", { "class": "row", style: "margin-top:8px" }, [
          button("Add it across", function () { add(o.name); }, "primary"), button("Add it down, as a column", function () { add(o.down.name); })])]));
      })));
    });
    if (!host.firstChild) host.appendChild(el("p", { "class": "soft", text: "No overlay matches that." }));
    }
  }

  // ---- themes ---------------------------------------------------------------------------------------------------------
  function keepTheme(name, settings, from) {
    return api("themes", { name: name, text: window.StreamDesign.profileText({ from: from || "Stream Machine", savedAt: Date.now(), settings: settings }) });
  }
  // The look settings alone, out of a set of an overlay's settings and their values.
  function lookOf(fields, values) {
    var D = window.StreamDesign, out = D.pick(fields);
    Object.keys(out).forEach(function (k) { if (values && values[k] !== undefined) out[k] = values[k]; });
    return out;
  }
  function askName(suggested, every) {
    var name = (window.prompt("A name for the theme, in letters, numbers, - or _", suggested) || "").trim().replace(/[^A-Za-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
    if (name && every[name] && !window.confirm("There is already a theme called " + name + ". Replace it?")) return "";
    return name;
  }
  function download(name, theme) {
    var a = el("a", { href: URL.createObjectURL(new Blob([window.StreamDesign.profileText({ from: theme.from, savedAt: Date.now(), settings: theme.settings })], { type: "application/json" })), download: name + ".json" });
    document.body.appendChild(a); a.click(); a.remove();
  }
  var editing = { name: "", settings: {} };      // what the theme editor was opened with
  function openTheme(name, settings) { editing = { name: name, settings: settings }; go("theme", name || "new"); }

  // A colour as a style sheet has it, split into the solid colour and how solid it is.
  function solidAndAlpha(css) {
    var m = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+))?/.exec(String(css).trim());
    if (!m) return /^#[0-9a-f]{6}$/i.test(String(css).trim()) ? { colour: String(css).trim().toUpperCase(), alpha: 1 } : null;
    return { colour: "#" + [m[1], m[2], m[3]].map(function (n) { return ("0" + Number(n).toString(16)).slice(-2); }).join("").toUpperCase(), alpha: m[4] === undefined ? 1 : Number(m[4]) };
  }

  // The style presets' colours, out of the table that every overlay carries a copy of. The app hands it over as a script.
  var presets = window.StreamPresets || {};

  var CUSTOM_ONLY = ["fontFamily", "colorPanel", "usePanelGradient", "panelGradient", "panelGradientSway", "cText", "cAccent", "cTrack", "cWarn"];
  /* Deviating from a style preset, whether by choosing Custom or by changing one of the things only Custom reads, starts a
   * custom look from that preset, so that only what is then changed is different. Without this it would start from the
   * overlay's own custom colours, which looks like jumping back to the default. Returns the name of the preset left, or
   * nothing when no preset is being left. */
  function leavingPreset(draft, key, value, overlay, fields) {
    if (!fields.themePreset || draft.themePreset === "custom") return "";
    if (!(key === "themePreset" ? value === "custom" : CUSTOM_ONLY.indexOf(key) !== -1)) return "";
    var was = draft.themePreset, p = presets[was], D = window.StreamDesign;
    draft.themePreset = "custom";
    if (!p) return "";
    function take(name, found) { if (fields[name] && found !== undefined) draft[name] = found; }
    var panel = solidAndAlpha(p.panel);
    if (panel) { take("colorPanel", panel.colour); if (!draft.usePanelOpacity) take("panelOpacity", panel.alpha); }
    take("fontFamily", p.font);
    [["cText", p.text], ["cAccent", p.accent], ["cTrack", p.track], ["cWarn", p.alarm]].forEach(function (pair) {
      var c = solidAndAlpha(pair[1]);
      if (c) take(pair[0], c.alpha >= 1 ? c.colour : pair[1]);
    });
    take("usePanelGradient", false);
    // Overlays that colour separate parts, such as a wheel's slices, take those from the new custom colours too.
    Object.assign(draft, D.partsFor(overlay, draft, D.ownParts(overlay, fields)));
    return ((fields.themePreset.options || {})[was] || was);
  }
  function themeEditor() {
    var draft = {}, fields = {}, clean = true, every = {}, original = editing.name;
    var frame = el("iframe", { title: "Preview of the theme" }), host = el("div"), timer;
    var name = el("input", { "class": "name", type: "text", value: editing.name, placeholder: "Theme name", "aria-label": "Theme name", maxlength: "40", oninput: function () { touch(); } });
    var on = el("select", { "aria-label": "Preview it on" }, state.library.map(function (o) { return el("option", { value: o.name, text: o.title }); }));
    on.value = state.overlays.length ? state.overlays[0].overlay : "stream-goals";
    var save = button("Save theme", function () { store(); }, "primary");
    function touch() { clean = false; save.disabled = false; }
    function toFrame(message) { if (frame.contentWindow) frame.contentWindow.postMessage(message, window.location.origin); }
    function values() { var out = {}; Object.keys(fields).forEach(function (k) { out[k] = draft[k] !== undefined && fields[k].type !== "button" ? draft[k] : fields[k].value; }); return out; }
    function show() {
      clearTimeout(timer);
      timer = setTimeout(function () {
        var made = themed(on.value, fields, { settings: draft });
        toFrame({ t: "load", fieldData: window.StreamDesign.merge(values(), made.values) });
      }, 250);
    }
    var onReady = function (e) { if (e.origin === window.location.origin && e.source === frame.contentWindow && e.data && e.data.t === "preview-ready") show(); };
    window.addEventListener("message", onReady);
    function done() { window.removeEventListener("message", onReady); }
    leaving = function () {
      if (!clean && !window.confirm("This theme has changes that are not saved. Leave them behind?")) return false;
      done();
      return true;
    };
    function set(k, v) {
      var started = leavingPreset(draft, k, v, on.value, fields);
      draft[k] = v; touch(); show();
      if (started) { toast("This is now your own Custom look, starting from " + started + "."); rows(); }
    }
    var open = { "Look": true };
    function rows() {
      Array.prototype.forEach.call(host.querySelectorAll("details"), function (x) { open[x.getAttribute("data-group")] = x.open; });
      host.textContent = "";
      var look = window.StreamDesign.pick(fields), groups = {}, order = [];
      Object.keys(look).forEach(function (k) {
        var g = fields[k].group || "Look";
        if (fields[k].type === "hidden") return;
        if (!groups[g]) { groups[g] = []; order.push(g); }
        groups[g].push(k);
      });
      order.forEach(function (g) {
        var box = el("details", { "data-group": g }, [el("summary", { text: g })]);
        box.open = !!open[g];
        if (g === "Custom colours") box.appendChild(el("p", { "class": "soft", text: "These, and the font, are used by the Custom style preset. Choosing Custom, or changing one of these, starts from the preset you were on. A flag preset's stripes do not carry over." }));
        groups[g].forEach(function (k) {
          var f = fields[k], value = draft[k] !== undefined ? draft[k] : f.value;
          var inputs = control(k, f, value, function (v) { set(k, v); });
          if (k === "fontFamily") {
            inputs[0].setAttribute("list", "fonts");
            inputs.push(el("datalist", { id: "fonts" }, ["BioRhyme", "Baloo 2", "Chicle", "Quicksand", "Nunito", "Poppins", "Montserrat", "Fredoka", "Comfortaa", "Caveat", "Pacifico", "Bangers", "Press Start 2P", "Playfair Display", "Roboto Mono", "Almendra"].map(function (n) { return el("option", { value: n }); })));
          }
          box.appendChild(el("div", { "class": "field" }, [el("label", { text: f.label || k }), el("div", { "class": "control" }, inputs)]));
        });
        host.appendChild(box);
      });
    }
    function load() {
      return api("fields/" + encodeURIComponent(on.value)).then(function (d) {
        fields = d.fields;
        var look = window.StreamDesign.pick(fields);
        Object.keys(look).forEach(function (k) { if (draft[k] === undefined) draft[k] = look[k]; });
        rows(); frame.src = "/try/" + encodeURIComponent(on.value);
      });
    }
    function store(then) {
      var wanted = name.value.trim().replace(/[^A-Za-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
      if (!wanted) { toast("Give the theme a name first.", true); name.focus(); return; }
      if (wanted !== original && every[wanted] && !window.confirm("There is already a theme called " + wanted + ". Replace it?")) return;
      keepTheme(wanted, draft).then(function () {
        // A renamed default stays the default under its new name.
        var renamed = original && original !== wanted ? api("themes").then(function (a) {
          return (a["default"] === original ? api("themes/default", { name: wanted }) : Promise.resolve())
            .then(function () { return api("themes/" + encodeURIComponent(original), undefined, "DELETE"); });
        }) : Promise.resolve();
        return renamed.then(themeList).then(function (list) {
          every = list; original = wanted; name.value = wanted; clean = true; save.disabled = true;
          if (then) then(list[wanted]); else toast("Saved " + wanted + ". Overlays change when you put it on them.");
        });
      }).catch(failed);
    }
    var said = 0;
    function pretend() {
      var who = ["Alice", "Bea", "Cass", "Dev"][said++ % 4], send = function (listener, event) { toFrame({ t: "event", listener: listener, event: event }); };
      send("follower-latest", { type: "follower", name: who });
      send("subscriber-latest", { type: "subscriber", name: who, amount: 1, tier: "1000", gifted: false });
      send("cheer-latest", { type: "cheer", name: who, amount: 250, message: "" });
      send("message", { data: { text: "hello chat", nick: who.toLowerCase(), displayName: who, userId: "u-" + who, msgId: "m" + Date.now(), badges: [], emotes: [], tags: {} } });
    }
    on.addEventListener("change", function () { load().catch(failed); });
    save.disabled = !!original;
    clean = !!original;
    draft = JSON.parse(JSON.stringify(editing.settings));
    view.appendChild(el("div", { "class": "top" }, [el("div", { "class": "row" }, [name, save,
      button("Save and put on every overlay", function () {
        if (!state.overlays.length) { toast("Add an overlay first.", true); return; }
        if (!window.confirm("Put this theme on every overlay you have added? It changes what is on stream straight away.")) return;
        store(function (theme) { putOnAll(name.value, theme); });
      }), el("span", { "class": "grow" }), button("Back to themes", function () { go("themes"); })])]));
    view.appendChild(el("div", { "class": "editor" }, [el("section", { "aria-label": "Theme settings" }, [host]),
      el("section", { "class": "preview", "aria-label": "Preview" }, [
        el("div", { "class": "row", style: "margin-bottom:8px" }, [el("strong", { text: "Preview on" }), on, el("span", { "class": "grow" }), button("Pretend something happened", pretend)]),
        el("div", { "class": "stage" }, [frame])])]));
    frame.style.width = "100%"; frame.style.height = "480px";
    themeList().then(function (list) { every = list; }).then(load).catch(failed);
  }
  // What a theme sets on an overlay, worked out as choosing a profile on a dev page does: the overlay's own look first, so nothing
  // of the last theme is left, then the theme over it, then any parts the overlay colours one by one.
  function themed(overlay, fields, theme) {
    var D = window.StreamDesign, own = D.pick(fields);
    var fit = D.choose(D.lookFor(own, theme.settings), fields), said = D.choose(theme.settings, fields);
    var parts = D.partsFor(overlay, D.coloursFor(own, theme.settings, fit.values), D.ownParts(overlay, fields));
    return { values: D.merge(fit.values, parts), used: Object.keys(said.values).length, skipped: said.skipped };
  }
  function themeList() { return api("themes").then(function (d) { return d.themes; }); }
  // A newly added overlay is given the default theme, when there is one.
  function dressNew(id) {
    return api("themes").then(function (d) { return d["default"] && d.themes[d["default"]] ? putOn(id, d.themes[d["default"]]) : false; });
  }
  // Keeps each chosen file as a theme named after it. Gives back the names that were read.
  function readThemeFiles(files) {
    var names = [];
    return Array.prototype.reduce.call(files, function (before, file) {
      return before.then(function () { return file.text(); }).then(function (text) {
        return api("themes", { name: file.name, text: text }).then(function (r) { names.push(r.name); }, function (e) { toast(file.name + ": " + e.message, true); });
      });
    }, Promise.resolve()).then(function () { return names; });
  }
  function themePicker(done) {
    var file = el("input", { type: "file", accept: ".json,application/json", multiple: "multiple", style: "display:none", onchange: function () {
      readThemeFiles(file.files).then(function (names) { file.value = ""; if (names.length) done(names); }).catch(failed);
    } });
    return [button("Load theme files", function () { file.click(); }, "primary"), file];
  }
  // Saves a theme on one overlay, keeping its other settings.
  function putOn(id, theme) {
    return api("overlays/" + encodeURIComponent(id)).then(function (d) {
      var made = themed(d.instance.overlay, d.fields, theme);
      if (!made.used) return false;
      return api("overlays/" + encodeURIComponent(id), { settings: window.StreamDesign.merge(d.fieldData, made.values) }).then(function () { return true; });
    });
  }

  function putOnAll(n, theme) {
    return state.overlays.reduce(function (before, o) { return before.then(function (count) { return putOn(o.id, theme).then(function (did) { return count + (did ? 1 : 0); }); }); }, Promise.resolve(0))
      .then(function (count) { toast(n + " is on " + count + " overlay" + (count === 1 ? "" : "s") + "."); }).catch(failed);
  }

  function themesView() {
    view.appendChild(el("h2", { text: "Themes" }));
    if (!state.remote) view.appendChild(window.StreamAppearance(ui));
    view.appendChild(el("h3", { text: "Overlay themes" }));
    view.appendChild(el("p", { "class": "soft", text: "A theme is a look: the style preset, font, colours, shape, frame and decorations. Load the profile or design.json files saved from the overlays' dev pages. Wording, goals and commands are left as they are." }));
    view.appendChild(el("p", { "class": "soft", text: "The default theme goes on every overlay you add from then on. The ones you already have keep their look until you put it on them." }));
    var host = el("div"), name = el("input", { type: "text", "aria-label": "Name for the pasted theme", placeholder: "Name" });
    var pasted = el("textarea", { rows: "5", style: "width:100%", "aria-label": "A pasted theme", placeholder: "Or paste the text from Copy design here" });
    function draw() {
      api("themes").then(function (answer) {
        var every = answer.themes, usual = answer["default"];
        host.textContent = "";
        var names = Object.keys(every).sort();
        if (!names.length) host.appendChild(el("p", { "class": "soft", text: "No themes loaded yet." }));
        names.forEach(function (n) {
          var look = every[n].settings, chosen = n === usual;
          host.appendChild(el("div", { "class": "card" + (chosen ? " default" : ""), style: "margin-top:10px" }, [el("div", { "class": "row" }, [
            el("strong", { text: n }), chosen ? el("span", { "class": "pill good", text: "Default" }) : null,
            el("span", { "class": "soft grow", text: [look.themePreset, look.fontFamily].filter(Boolean).join(", ") }),
            button(chosen ? "Stop using as default" : "Set as default", function () {
              api("themes/default", { name: chosen ? "" : n }).then(function () {
                toast(chosen ? "New overlays now start as they come." : n + " is the default. Overlays you add from now on start with it.");
                draw();
              }).catch(failed);
            }, chosen ? undefined : "primary"),
            button("Put on every overlay", function () {
              if (!window.confirm("Put " + n + " on every overlay you have added? It changes what is on stream straight away.")) return;
              putOnAll(n, every[n]);
            }),
            button("Edit", function () { openTheme(n, every[n].settings); }),
            button("Duplicate", function () { var copy = askName(n + "-copy", every); if (copy) keepTheme(copy, every[n].settings, every[n].from).then(draw).catch(failed); }),
            button("Download", function () { download(n, every[n]); }),
            button("Remove", function () { api("themes/" + encodeURIComponent(n), undefined, "DELETE").then(draw).catch(failed); }, "danger")])]));
        });
      }).catch(failed);
    }
    var start = el("select", { "aria-label": "Start a new theme from" }, [el("option", { value: "", text: "the overlays as they come" })].concat(
      state.overlays.map(function (o) { return el("option", { value: o.id, text: o.name }); })));
    view.appendChild(el("div", { "class": "row" }, [button("New theme", function () {
      if (!start.value) return openTheme("", {});
      api("overlays/" + encodeURIComponent(start.value)).then(function (d) { openTheme("", lookOf(d.fields, d.fieldData)); }).catch(failed);
    }, "primary"), el("span", { text: "starting from" }), start, el("span", { "class": "grow" })].concat(
      themePicker(function (names) { toast("Loaded " + names.join(", ") + "."); draw(); }))));
    view.appendChild(host);
    view.appendChild(el("h3", { text: "Paste one" }));
    view.appendChild(pasted);
    view.appendChild(el("div", { "class": "row" }, [name, button("Keep this theme", function () {
      api("themes", { name: name.value, text: pasted.value }).then(function (r) { pasted.value = ""; name.value = ""; toast("Loaded " + r.name + "."); draw(); }).catch(failed);
    })]));
    draw();
  }

  // ---- one overlay ----------------------------------------------------------------------------------------------------
  var NAMES = ["Alice", "Bea", "Cass", "Dev", "Eli", "Fern", "Gus", "Hana"], turn = 0;
  function who() { return NAMES[turn++ % NAMES.length]; }
  var SIZES = {};
  var SHAPES = { "unified-bar": [1920, 120], "live-bar": [1920, 120], "hype-train": [600, 200], "tier3-spotlight": [420, 200] };
  function isBar(overlay) { return overlay === "unified-bar" || overlay === "live-bar"; }
  // A bar set to run down wants a tall box, as tall as its parts need.
  function shapeOf(overlay, down, parts) { return isBar(overlay) && down ? [480, 150 * Math.max(2, Math.min(4, parts || 4))] : SHAPES[overlay] ? SHAPES[overlay].slice() : [640, 480]; }
  function sizeOf(id) { var o = state.overlays.filter(function (x) { return x.id === id; })[0]; return SIZES[id] || (o ? shapeOf(o.replay ? o.base : o.overlay, o.down, o.parts) : [640, 480]); }

  function editorView(id) {
    api("overlays/" + encodeURIComponent(id)).then(function (d) {
      if (current.name !== "overlay:" + id) return;
      if (d.instance.overlay === "my-overlay") window.StreamBuilder(ui, id, d); else editor(id, d);
    }).catch(failed);
  }

  // A button that offers what is already in the files folder. `purpose` may be a function, for a name still being typed.
  function mine(kind, input, change, purpose) {
    return button("My files", function () {
      window.StreamFiles.picker(ui, kind, typeof purpose === "function" ? purpose() : purpose, function (url) { input.value = url; change(url); });
    });
  }
  // Opens the folder for what is being done in the computer's file manager. Only at the computer itself, so a moderator
  // with the dashboard is not shown it.
  function folder(purpose, label) {
    if (state && state.remote) return null;
    return button(label || "Open the folder", function () {
      api("assets/open", { "for": typeof purpose === "function" ? purpose() : purpose }).then(function () { toast("Opened in your file manager."); }).catch(failed);
    });
  }
  // Every file added anywhere goes through the import wizard, one at a time.
  var importing = Promise.resolve();
  function upload(chosen, input, change, purpose, gaveUp) {
    var home = (typeof purpose === "function" ? purpose() : purpose) || "";
    importing = importing.then(function () {
      return new Promise(function (over) {
        window.StreamNaming.add(ui, chosen, home, function (url) { input.value = url; change(url); }, gaveUp, over);
      });
    });
  }

  // The input for one setting, as its kind asks for. `change` is told each new value.
  function control(k, f, v, change, purpose) {
    var label = f.label || k, input;
    if (f.type === "checkbox") input = el("input", { type: "checkbox", checked: v === true || v === "true", onchange: function () { change(input.checked); } });
    else if (f.type === "dropdown") {
      var options = f.options || {};
      input = el("select", { onchange: function () { change(input.value === String(f.value) ? f.value : input.value); } },
        Object.keys(options).map(function (o) { return el("option", { value: o, text: options[o], selected: String(v) === o }); }));
    } else if (f.type === "number") {
      input = el("input", { type: "number", value: v, min: f.min, max: f.max, step: f.step === undefined ? "any" : f.step, onchange: function () { var n = parseFloat(input.value); change(isNaN(n) ? f.value : n); } });
    } else if (f.type === "slider") {
      var shown = el("span", { "class": "soft", text: v });
      input = el("input", { type: "range", value: v, min: f.min, max: f.max, step: f.step, oninput: function () { shown.textContent = input.value; change(parseFloat(input.value)); } });
      return [input, shown];
    } else if (f.type === "colorpicker") {
      var swatch = el("input", { type: "color", "aria-label": label + ", picker", value: /^#[0-9a-f]{6}$/i.test(v) ? v : "#000000", oninput: function () { input.value = swatch.value.toUpperCase(); change(input.value); } });
      input = el("input", { type: "text", value: v, onchange: function () { if (/^#[0-9a-f]{6}$/i.test(input.value)) swatch.value = input.value; change(input.value); } });
      input.setAttribute("aria-label", label);
      return [swatch, input];
    } else if (f.type === "image-input") {
      input = el("input", { type: "text", value: v || "", placeholder: "No picture", onchange: function () { change(input.value); } });
      var picture = el("input", { type: "file", accept: ".png,.jpg,.jpeg,.gif,.webp,.mp4,.webm", style: "display:none", onchange: function () {
        if (picture.files[0]) upload(picture.files[0], input, change, purpose);
      } });
      input.setAttribute("aria-label", label);
      return [input, button("Add a picture or video", function () { picture.click(); }), mine("picture", input, change, purpose), picture];
    } else if (f.type === "sound-input") {
      input = el("input", { type: "text", value: v || "", placeholder: "No sound", onchange: function () { change(input.value); } });
      var file = el("input", { type: "file", accept: ".mp3,.wav,.ogg,.m4a,.webm", style: "display:none", onchange: function () {
        if (file.files[0]) upload(file.files[0], input, change, purpose);
      } });
      input.setAttribute("aria-label", label);
      return [input, button("Add a file", function () { file.click(); }), mine("sound", input, change, purpose), button("Play", function () { if (input.value) new Audio(input.value).play().catch(function () { toast("That sound could not be played.", true); }); }), file];
    } else if (String(f.value || "").length > 70) {
      input = el("textarea", { rows: "3", value: v, onchange: function () { change(input.value); } });
    } else input = el("input", { type: "text", value: v === undefined || v === null ? "" : v, onchange: function () { change(input.value); } });
    input.setAttribute("aria-label", label);
    return [input];
  }

  // Moving with the music is the app's own addition to the music overlays. It is saved as it is changed.
  var MOVES = [["On the beat", [["art", "Pulse the cover or song"], ["title", "Pop the title"], ["card", "Bounce the card"], ["sway", "Sway the card"], ["glow", "Glow"], ["ripple", "Rings from the cover"], ["sparks", "Rising sparks"], ["flash", "Soft wash of colour"], ["hue", "Shift the colours"], ["progress", "Pulse the progress bar", "now-playing"]]],
    ["All the while", [["bars", "Level bars"], ["wave", "Flowing wave"], ["spin", "Turn the cover like a record", "now-playing"]]]];
  var MOODS = [["Calm", { art: true, glow: true, strength: 30, every: 2 }], ["Lively", { art: true, glow: true, bars: true, title: true, strength: 60 }],
    ["Record player", { spin: true, ripple: true, glow: true, wave: true, strength: 50 }], ["Party", { art: true, glow: true, bars: true, card: true, sway: true, ripple: true, sparks: true, flash: true, hue: true, progress: true, colour: "rainbow", strength: 85 }]];
  function beatCard(id, instance, frame) {
    var plain = { art: false, title: false, card: false, sway: false, glow: false, ripple: false, sparks: false, flash: false, hue: false, progress: false, bars: false, wave: false, spin: false, barStyle: "mirror", colour: "theme", every: 1 };
    var kept = Object.assign({}, plain, { on: false, strength: 60, art: true, glow: true, bars: true }, instance.beat), shown = [];
    function toPreview(message) { if (frame.contentWindow) frame.contentWindow.postMessage(message, window.location.origin); }
    function draw() { shown.forEach(function (fn) { fn(); }); }
    function change(sent) { return api("overlays/" + encodeURIComponent(id) + "/beat", sent).then(function (r) { kept = r.beat; draw(); toPreview({ t: "beat-config", beat: kept }); }).catch(failed); }
    function demo() { toPreview({ t: "beat-demo", beat: Object.assign({}, kept, { on: true }) }); }
    function tick(key, label) {
      var box = el("input", { type: "checkbox", checked: kept[key] });
      box.addEventListener("change", function () { var sent = {}; sent[key] = box.checked; change(sent); });
      shown.push(function () { box.checked = kept[key] === true; });
      return el("label", { "class": "row" }, [box, el("span", { text: label })]);
    }
    function pick(key, label, choices) {
      var box = el("select", { "aria-label": label }, choices.map(function (c) { return el("option", { value: c[0], text: c[1], selected: kept[key] === c[0] }); }));
      box.addEventListener("change", function () { var sent = {}; sent[key] = typeof choices[0][0] === "number" ? Number(box.value) : box.value; change(sent); });
      shown.push(function () { box.value = String(kept[key]); });
      return el("label", { "class": "row" }, [el("span", { text: label }), box]);
    }
    function line(kids) { return el("div", { "class": "row", style: "margin-top:6px" }, kids); }
    var moves = MOVES.map(function (group) {
      return el("div", {}, [el("h3", { text: group[0] }), line(group[1].filter(function (m) { return !m[2] || m[2] === instance.overlay; }).map(function (m) { return tick(m[0], m[1]); }))]);
    });
    var moods = line([el("span", { text: "Start from a mood" })].concat(MOODS.map(function (m) {
      return button(m[0], function () { change(Object.assign({}, plain, m[1])).then(demo); });
    })));
    var strength = el("input", { type: "range", min: "5", max: "100", value: kept.strength, "aria-label": "How strongly it moves", onchange: function () { change({ strength: parseInt(strength.value, 10) }); } });
    var source = el("select", { "aria-label": "The audio source in OBS that plays your music" });
    var offset = el("input", { type: "number", min: "-300", max: "300", step: "10", value: 0, "aria-label": "Timing in milliseconds", style: "width:90px" });
    var level = el("div", { style: "height:100%;width:0;background:var(--good)" });
    var meter = el("div", { style: "height:8px;width:160px;background:var(--field);border-radius:99px;overflow:hidden" }, [level]);
    var said = el("span", { "class": "soft" });
    source.addEventListener("change", function () { api("beat", { source: source.value }).catch(failed); });
    offset.addEventListener("change", function () { api("beat", { offset: parseInt(offset.value, 10) || 0 }).catch(failed); });
    var box = el("div", { "class": "card", style: "margin-bottom:14px" }, [
      el("h2", { text: "Move with the music" }),
      tick("on", "Move this overlay in time with the music"),
      line([el("span", { text: "Listen to" }), source, meter, said]),
      moods]
      .concat(moves, [
      line([pick("every", "React to", [[1, "every beat"], [2, "every other beat"], [4, "every fourth beat"]]), pick("barStyle", "Bars", [["mirror", "from the middle"], ["row", "from the right"], ["dots", "as dots"]]), pick("colour", "Colour", [["theme", "the overlay's accent"], ["rainbow", "rainbow"]])]),
      line([el("span", { text: "Strength" }), strength, el("span", { text: "Beat earlier (+) or later (-), ms" }), offset,
        button("Try it in the preview", demo)]),
      el("p", { "class": "soft", style: "margin:8px 0 0", text: "Flashing and fast colour changes can be uncomfortable, or unsafe, for some viewers, so use the wash of colour and the colour shift with care." }),
      el("p", { "class": "soft", style: "margin:8px 0 0", text: "It listens through OBS, so OBS has to be open with its WebSocket server on (see the OBS page). Pick the source that plays only your music if you can: with all your desktop audio, game sounds set it off too." })]));
    shown.push(function () { strength.value = kept.strength; });
    var first = true;
    function poll() {
      if (!first && !box.isConnected) return;
      first = false;
      api("beat").then(function (s) {
        if (document.activeElement !== source) {
          var names = s.sources.slice();
          if (s.source && names.indexOf(s.source) === -1) names.push(s.source);
          var now = JSON.stringify(names);
          if (source.getAttribute("data-names") !== now) {
            source.setAttribute("data-names", now); source.textContent = "";
            source.appendChild(el("option", { value: "", text: names.length ? "Choose an audio source" : "Waiting for OBS" }));
            names.forEach(function (n) { source.appendChild(el("option", { value: n, text: n })); });
          }
          source.value = s.source;
        }
        if (document.activeElement !== offset) offset.value = s.offset;
        level.style.width = Math.round(s.level * 100) + "%";
        said.textContent = s.problem ? s.problem : !s.listening ? "Not hearing OBS yet." : !s.source ? "" : s.bpm ? "Keeping time at " + s.bpm + " beats a minute." : s.level ? "Listening for the tempo." : "Quiet.";
        setTimeout(poll, 500);
      }, function () { setTimeout(poll, 3000); });
    }
    setTimeout(poll, 0);
    return box;
  }

  function editor(id, d) {
    var fields = d.fields, saved = d.fieldData, draft = JSON.parse(JSON.stringify(saved));
    var frame = el("iframe", { title: "Preview of " + d.instance.name, src: "/o/" + encodeURIComponent(id) + "?preview=1" });
    var save, discard, previewTimer;
    var plan = window.StreamPreviews.of(d.instance.overlay), tried = {};      // settings tried in the preview only
    function previewData() {
      var out = JSON.parse(JSON.stringify(draft));
      // What a stand-in needs in order to be asked, where the setting is empty, and a quicker look at it.
      Object.keys(plan.needs || {}).forEach(function (k) { if (k === "pollSeconds" || k === "serverUrl" || !out[k]) out[k] = plan.needs[k]; });
      Object.keys(tried).forEach(function (k) { out[k] = tried[k]; });
      return out;
    }
    function dirty() { return Object.keys(draft).some(function (k) { return draft[k] !== saved[k]; }); }
    function mark() { var is = dirty(); save.disabled = !is; discard.disabled = !is; }
    function toFrame(message) { if (frame.contentWindow) frame.contentWindow.postMessage(message, window.location.origin); }
    function show() { clearTimeout(previewTimer); previewTimer = setTimeout(function () { toFrame({ t: "load", fieldData: previewData() }); }, 250); }
    function event(listener, ev) { toFrame({ t: "event", listener: listener, event: ev }); }
    // A preview that loads while there are unsaved changes is told about them.
    var onReady = function (e) { if (e.origin === window.location.origin && e.source === frame.contentWindow && e.data && e.data.t === "preview-ready") {
      toFrame({ t: "load", fieldData: previewData() });
      if (plan.start) plan.start({ event: event }, previewData());      // something to look at before anything is pressed
    } };
    window.addEventListener("message", onReady);
    leaving = function () {
      if (dirty() && !window.confirm("You have changes that are not saved to the stream yet. Leave them behind?")) return false;
      window.removeEventListener("message", onReady);
      return true;
    };

    var name = el("input", { "class": "name", type: "text", value: d.instance.name, "aria-label": "Name", maxlength: "60", onchange: function () {
      api("overlays/" + id, { name: name.value }).then(load).catch(failed);
    } });
    save = button("Save to stream", function () {
      api("overlays/" + id, { settings: draft }).then(function () { saved = JSON.parse(JSON.stringify(draft)); rows(); mark(); toast("Saved. The browser source has been given the new settings."); }).catch(failed);
    }, "primary");
    discard = button("Discard changes", function () { draft = JSON.parse(JSON.stringify(saved)); rows(); mark(); show(); });
    var url = el("input", { "class": "url", type: "text", readonly: "readonly", value: d.url, "aria-label": "Browser source address", onfocus: function () { url.select(); } });

    view.appendChild(el("div", { "class": "top" }, [
      el("div", { "class": "row" }, [name, save, discard, el("span", { "class": "grow" }),
        button("Duplicate", function () { api("overlays", { copy: id }).then(function (made) { return load().then(function () { go("overlay", made.id); }); }).catch(failed); }),
        button("Remove", function () {
          if (!window.confirm("Remove " + name.value + "? Its settings are deleted, and its browser source will stop working.")) return;
          api("overlays/" + id, undefined, "DELETE").then(function () { leaving = null; window.removeEventListener("message", onReady); return load().then(function () { go("add"); }); }).catch(failed);
        }, "danger")].filter(function (b) { return !(state.remote && b.textContent === "Remove"); })),
      state.remote ? null : el("div", { "class": "row", style: "margin-top:8px" }, [el("span", { text: "Browser source:" }), url, button("Copy", function () { copyText(d.url); }),
        button("Add to OBS", function () { var s = sizeOf(id); ui.addToObs(id, s[0], s[1]); })])
    ]));

    if (d.instance.overlay === "now-playing" && state.songs.spotify) view.appendChild(el("div", { "class": "card", style: "margin-bottom:14px" }, [
      el("p", { style: "margin:0", text: "With the source set to Spotify, this reads through the app's own Spotify connection, from the Song requests page, so there is no client ID or token to enter here." })]));
    if (["now-playing", "song-queue"].indexOf(d.instance.overlay) !== -1 && !state.remote) view.appendChild(beatCard(id, d.instance, frame));

    // The two games run inside the app, so there is no address to give: only whether it is listening to chat.
    var game = { "giveaway-wheel": "wheel", "spot-the-lie": "lie", "live-spot-the-lie": "lie" }[d.instance.overlay];
    if (game && !state.remote) {
      var playing = el("input", { type: "checkbox", id: "play-game", checked: state.games[game] });
      playing.addEventListener("change", function () { api("games/" + game + "/on", { on: playing.checked }).then(load).catch(function (e) { playing.checked = !playing.checked; failed(e); }); });
      view.appendChild(el("div", { "class": "card", style: "margin-bottom:14px" }, [
        el("label", { "class": "row", "for": "play-game" }, [playing, el("strong", { text: "Switch the game on" })]),
        el("p", { "class": "soft", style: "margin:6px 0 0", text: "It runs inside Stream Machine, with nothing else to set up. Its rules and running order are on the Games page." }),
        el("div", { "class": "row" }, [button("Open the Games page", function () { go("games"); })])]));
    }

    // A live overlay counts nothing itself, so its goals and counts are on their own page.
    if (d.instance.overlay === "live-bar") view.appendChild(el("div", { "class": "card", style: "margin-bottom:14px" }, [
      el("p", { style: "margin:0", text: "This one is drawn from Stream Machine's own numbers. Its goals and counts are shared with your other live overlays." }),
      el("div", { "class": "row" }, [button("Goals and counts", function () { go("totals"); })])]));
    var here = state.overlays.filter(function (o) { return o.id === id; })[0] || {};
    function turned(path, words) {
      if (dirty()) return toast("Save or discard your changes first.", true);
      if (!window.confirm(words)) return;
      api("overlays/" + id + "/" + path, {}).then(function () { leaving = null; window.removeEventListener("message", onReady); return load().then(function () { go("overlay", id); }); }).catch(failed);
    }
    if (here.replay) view.appendChild(el("div", { "class": "card", style: "margin-bottom:14px" }, [
      el("p", { style: "margin:0", text: "Stream Machine counts for this one from its own record, so it is complete from the moment its source loads, and closing OBS loses nothing. How long it counts is under Counting in its settings." }),
      el("div", { "class": "row" }, [button("Start this one's count again", function () { turned("again", "Start " + d.instance.name + " again from nothing?"); }), button("This stream", function () { go("totals"); })])]));

    // Bits can be counted from a goal set on Twitch. It is the app's own choice, and takes effect at once.
    var listed = state.overlays.filter(function (o) { return o.id === id; })[0];
    if (listed && listed.followable) {
      var follow = el("input", { type: "checkbox", id: "follow-goal", checked: listed.follow }), goalLine = el("p", { "class": "soft", style: "margin:6px 0 0" });
      follow.addEventListener("change", function () { api("overlays/" + id + "/follow", { on: follow.checked }).then(load).catch(failed); });
      view.appendChild(el("div", { "class": "card", style: "margin-bottom:14px" }, [
        el("div", { "class": "row" }, [follow, el("label", { "for": "follow-goal", text: "Count bits from my Twitch bits goal" })]),
        el("p", { "class": "soft", style: "margin:6px 0 0", text: "The bits bar goes up by however much your Twitch bits goal goes up, in place of counting cheers, Power-ups, Blerp and Tangia one by one, so nothing counts twice. It keeps its own total, target and resets." }),
        goalLine]));
      refresh = function () {
        var g = state.goal.goal;
        goalLine.textContent = !state.twitch.signedIn ? "Sign in to Twitch under Connections first. Until then bits are counted as they happen."
          : state.goal.problem ? state.goal.problem
          : !g ? "No bits goal is running on Twitch" + (follow.checked ? ", so bits are counted as they happen until you make one." : ".")
          : "Your Twitch goal" + (g.name ? ", " + g.name + "," : "") + " stands at " + g.amount + " of " + g.target + ".";
      };
      refresh();
    }

    // A theme goes on the draft, so it can be seen in the preview before it is saved to the stream.
    var themeSelect = el("select", { "aria-label": "Theme" }), themes = {};
    function useTheme(n) {
      var made = themed(d.instance.overlay, fields, themes[n]);
      if (!made.used) { toast("Nothing in " + n + " is used by this overlay.", true); return; }
      Object.keys(made.values).forEach(function (k) { draft[k] = made.values[k]; });
      rows(); mark(); show();
      toast(n + " is in the preview. Save to stream to use it." + (made.skipped.length ? " " + made.skipped.join(", ") + " could not be used here." : ""));
    }
    function listThemes(chosen) {
      return themeList().then(function (every) {
        themes = every; themeSelect.textContent = "";
        themeSelect.appendChild(el("option", { value: "", text: Object.keys(every).length ? "Choose a theme" : "No themes loaded yet" }));
        Object.keys(every).sort().forEach(function (n) { themeSelect.appendChild(el("option", { value: n, text: n, selected: n === chosen })); });
      });
    }
    themeSelect.addEventListener("change", function () { if (themeSelect.value) useTheme(themeSelect.value); });
    view.appendChild(el("div", { "class": "row", style: "margin-bottom:14px" }, [el("span", { text: "Theme:" }), themeSelect].concat(
      themePicker(function (names) { listThemes(names[0]).then(function () { useTheme(names[0]); }).catch(failed); }),
      button("Save this look as a theme", function () {
        var wanted = askName(d.instance.name, themes);
        if (wanted) keepTheme(wanted, lookOf(fields, draft)).then(function () { toast("Saved " + wanted + "."); return listThemes(wanted); }).catch(failed);
      }))));
    listThemes().catch(failed);

    // The settings, grouped as the overlay groups them.
    var search = el("input", { type: "search", placeholder: "Find a setting", "aria-label": "Find a setting", style: "width:100%", oninput: function () { rows(); } });
    var host = el("div"), openGroups = {};
    var importBox = el("textarea", { rows: "6", style: "width:100%", "aria-label": "Settings from StreamElements", placeholder: "Paste the Data tab of the widget in StreamElements here" });
    var importer = el("details", {}, [el("summary", { text: "Bring settings across from StreamElements" }),
      el("p", { "class": "soft", text: "In StreamElements, open the widget's settings and choose Open Editor, then copy everything on its Data tab." }), importBox,
      button("Read these settings", function () {
        api("overlays/" + id + "/import", { text: importBox.value }).then(function (r) {
          Object.keys(r.settings).forEach(function (k) { draft[k] = r.settings[k]; });
          rows(); mark(); show();
          toast(Object.keys(r.settings).length + " settings read" + (r.skipped ? ", " + r.skipped + " not used by this overlay" : "") + ". Check the preview, then Save to stream.");
        }).catch(failed);
      })]);

    function set(k, v, row) {
      var started = leavingPreset(draft, k, v, d.instance.overlay, fields);
      draft[k] = v; if (row) row.classList.toggle("changed", v !== fields[k].value); mark(); show();
      if (started) { toast("This is now a Custom look, starting from " + started + "."); rows(); }
      if (k === "direction") reshape(v === "down");
    }

    function rows() {
      var term = search.value.trim().toLowerCase(), groups = {}, order = [];
      Array.prototype.forEach.call(host.querySelectorAll("details"), function (x) { if (!x.hasAttribute("data-searched")) openGroups[x.getAttribute("data-group")] = x.open; });
      host.textContent = "";
      Object.keys(fields).forEach(function (k) {
        var f = fields[k], g = f.group || "Other";
        if (f.type === "hidden") return;
        if (term && (g + " " + (f.label || k)).toLowerCase().indexOf(term) === -1) return;
        if (!groups[g]) { groups[g] = []; order.push(g); }
        groups[g].push(k);
      });
      order.forEach(function (g) {
        var box = el("details", { "data-group": g, "data-searched": term ? "1" : null }, [el("summary", { text: g })]);
        box.open = term ? true : !!openGroups[g];
        groups[g].forEach(function (k) {
          var f = fields[k];
          if (f.type === "button") {
            box.appendChild(el("div", { "class": "field" }, [el("span", { text: f.label || k }), el("div", { "class": "control" }, [
              button("Try in preview", function () { event("widget-button", { field: k }); }),
              button("Press on stream", function () {
                api("overlays/" + id + "/button", { field: k }).then(function (r) { toast(r.sent ? "Pressed on stream." : "Nothing is open to press it on. Is the browser source loaded?", !r.sent); }).catch(failed);
              })])]));
            return;
          }
          var row = el("div", { "class": "field" + (draft[k] !== f.value ? " changed" : "") + (f.type === "sound-input" || String(f.value || "").length > 70 ? " wide" : "") });
          row.appendChild(el("label", { text: f.label || k }));
          var holder = el("div", { "class": "control" }, control(k, f, draft[k], function (v) { set(k, v, row); }, "overlay:" + id));
          holder.appendChild(el("button", { type: "button", "class": "quiet", title: "Back to how it comes", "aria-label": "Reset " + (f.label || k), text: "↺", onclick: function () { draft[k] = f.value; rows(); mark(); show(); } }));
          row.appendChild(holder);
          box.appendChild(row);
        });
        host.appendChild(box);
      });
      if (!order.length) host.appendChild(el("p", { "class": "soft", text: "No setting matches that." }));
      if (cards) cards.draw();
    }

    // A Unified Bar's cards are arranged on a board of their own.
    var cards = isBar(d.instance.overlay) ? window.StreamBar.board({ el: el }, function () { return draft; },
      function () { return state.overlays; }, function (k, v) { set(k, v, null); }) : null;

    // One that takes files of its own has a folder for them.
    var takes = Object.keys(fields).some(function (k) { return fields[k].type === "sound-input" || fields[k].type === "image-input"; });
    var theirs = takes ? folder("overlay:" + id, "Open this overlay's folder") : null;
    var settings = el("section", { "aria-label": "Settings" }, [cards ? cards.node : null, search, importer, theirs, host,
      el("p", { style: "margin-top:12px" }, [button("Reset every setting", function () {
        if (!window.confirm("Put every setting back to how the overlay comes? Nothing changes on stream until you save.")) return;
        Object.keys(fields).forEach(function (k) { if (fields[k].type !== "button") draft[k] = fields[k].value; });
        rows(); mark(); show();
      }, "danger")])]);

    // The preview, with pretend events. None of it reaches the stream or the real counts.
    var size = sizeOf(id);
    var holder = el("div", { "class": "holder" }, [frame]), stage = el("div", { "class": "stage" }, [holder]), zoom = el("span", { "class": "soft" }), watcher;
    // The overlay is laid out at the size the browser source will be, then shrunk to what there is room for.
    function fit() {
      var room = stage.clientWidth ? stage.clientWidth - 24 : size[0], tall = Math.max(240, window.innerHeight - 380);
      var k = Math.min(1, room / size[0], tall / size[1]);
      frame.style.width = size[0] + "px"; frame.style.height = size[1] + "px"; frame.style.transform = "scale(" + k + ")";
      holder.style.width = size[0] * k + "px"; holder.style.height = size[1] * k + "px";
      zoom.textContent = k < 1 ? "shown at " + Math.round(k * 100) + "%" : "";
    }
    var sides = [];
    // Turned on its side, a bar wants a box of another shape, and its board turns with it.
    function reshape(down) { delete SIZES[id]; var at = state.overlays.filter(function (x) { return x.id === id; })[0]; size = shapeOf(d.instance.overlay, down, at && at.parts); sides.forEach(function (box, i) { box.value = size[i]; }); fit(); if (cards) cards.draw(); }
    function dimension(i, label) {
      return (sides[i] = el("input", { type: "number", min: "50", max: "3840", value: size[i], style: "width:90px", "aria-label": label, onchange: function (e) { var n = parseInt(e.target.value, 10); if (n >= 50 && n <= 3840) { size[i] = n; SIZES[id] = size; fit(); } } }));
    }
    var said = el("input", { type: "text", "class": "grow", value: "hello chat", "aria-label": "A pretend chat message" });
    function chat(role) {
      var name = who(), badges = role ? [{ type: role, version: "1", url: "" }] : [];
      event("message", { data: { text: said.value, nick: role === "broadcaster" ? "streamer" : name.toLowerCase(), displayName: name, userId: "u-" + name.toLowerCase(), msgId: "m" + Date.now(), badges: badges, emotes: [], tags: { mod: role ? "1" : "0" } } });
    }
    function tests(list) { return el("div", { "class": "row tests", style: "margin-bottom:8px" }, list); }
    // What a pretend button may do to the preview.
    var to = { event: event, pretend: function (action) { toFrame({ t: "pretend", action: action }); },
      set: function (changes) { Object.keys(changes).forEach(function (k) { tried[k] = changes[k]; }); show(); } };
    var pretends = [];
    plan.sections.forEach(function (section) {
      pretends.push(el("h3", { text: section[0] }));
      pretends.push(tests(section[1].map(function (b) { return button(b[0], function () { b[1](to, previewData()); }); })));
    });
    if (fields.command || fields.tmCommand) pretends.push(el("h3", { text: "Type your own" }), tests([said, button("Say as a viewer", function () { chat(""); }), button("as a mod", function () { chat("moderator"); }), button("as you", function () { chat("broadcaster"); })]));
    var preview = el("section", { "class": "preview", "aria-label": "Preview" }, [
      el("div", { "class": "row", style: "margin-bottom:8px" }, [el("strong", { text: "Preview" }), zoom, el("span", { "class": "grow" }), dimension(0, "Preview width"), "×", dimension(1, "Preview height"),
        button("Start again", function () { tried = {}; frame.src = frame.src; })]),
      stage,
      el("p", { "class": "soft", style: "margin:8px 0 0", text: "Pretend something happened. It all stays in this preview." })
    ].concat(pretends));
    view.appendChild(el("div", { "class": "editor" }, [settings, preview]));
    fit();
    if (window.ResizeObserver) { watcher = new ResizeObserver(function () { if (stage.isConnected) fit(); else watcher.disconnect(); }); watcher.observe(stage); }
    rows(); mark();
  }

  // ---- connections ----------------------------------------------------------------------------------------------------
  function connectionsView() {
    var twitch = el("div"), eventsList = el("div");
    var client = el("input", { type: "text", "class": "url", "aria-label": "Twitch Client ID", placeholder: "Client ID", value: state.twitch.clientId, autocomplete: "off" });
    view.appendChild(el("h2", { text: "Connections" }));
    view.appendChild(el("div", { "class": "card" }, [el("h2", { text: "Twitch" }), twitch, eventsList]));

    function drawTwitch() {
      var t = state.twitch, key = JSON.stringify([t.signedIn, t.name, t.code, t.problem]);
      if (twitch.getAttribute("data-key") !== key) {
        twitch.setAttribute("data-key", key);
        twitch.textContent = "";
        if (t.problem) twitch.appendChild(el("p", { style: "color:var(--bad)", text: t.problem }));
        if (t.code) {
          var link = /^https:\/\/(www\.)?twitch\.tv\//.test(t.code.verification_uri) ? t.code.verification_uri : "https://www.twitch.tv/activate";
          twitch.appendChild(el("p", {}, ["Open ", el("a", { href: link, target: "_blank", rel: "noopener", text: "Twitch's approval page" }), ", sign in as the channel the stream is on, and approve this code:"]));
          twitch.appendChild(el("p", { "class": "code", text: t.code.user_code }));
          twitch.appendChild(button("Cancel", function () { api("twitch/signout", {}).then(load).catch(failed); }));
        } else if (t.signedIn) {
          twitch.appendChild(el("p", {}, ["Signed in as ", el("strong", { text: t.name }), "."]));
          twitch.appendChild(button("Sign out", function () { api("twitch/signout", {}).then(load).catch(failed); }, "danger"));
        } else {
          twitch.appendChild(el("ol", {}, [
            el("li", {}, ["Open the ", el("a", { href: "https://dev.twitch.tv/console/apps", target: "_blank", rel: "noopener", text: "Twitch developer console" }), " and register an application."]),
            el("li", {}, ["Give it any name, put ", el("code", { text: "http://localhost" }), " as the redirect address, and set the client type to ", el("strong", { text: "Public" }), "."]),
            el("li", { text: "Copy its Client ID into the box below." })]));
          var secret = el("input", { type: "password", "class": "url", "aria-label": "Client secret, only for a Confidential application", placeholder: "Client secret (only if the type is Confidential)", autocomplete: "off" });
          function signIn(sent) { api("twitch/signin", sent).then(function () { secret.value = ""; return load(); }).catch(failed); }
          twitch.appendChild(el("div", { "class": "row" }, [client, secret, button("Sign in", function () { signIn({ clientId: client.value, clientSecret: secret.value }); }, "primary")]));
          var botFile = el("input", { type: "file", accept: ".json", style: "display:none", onchange: function () { if (botFile.files[0]) botFile.files[0].text().then(function (t) { signIn({ botConfig: t }); }); } });
          twitch.appendChild(el("div", { "class": "row", style: "margin-top:8px" }, [el("span", { "class": "soft", text: "Or use the application your Song Request Bot already has:" }), button("Choose its config.json", function () { botFile.click(); }), botFile]));
        }
      }
      eventsList.textContent = "";
      if (t.signedIn && state.events.detail) eventsList.appendChild(el("p", { "class": "soft", text: "Trying again. " + state.events.detail }));
      if ((state.events.events || []).length) eventsList.appendChild(el("table", {}, state.events.events.map(function (e) {
        return el("tr", {}, [el("td", {}, [el("span", { "class": "dot " + (e.ok ? "good" : "bad") }), e.name]), el("td", { "class": "soft", text: e.ok ? "Coming straight from Twitch" : e.problem })]);
      })));
    }

    var tipRows = [];
    function tipCard(key, title, help, label) {
      var input = el("input", { type: "password", "class": "url", "aria-label": label, autocomplete: "off" }), line = el("p", { "class": "soft" });
      var keep = button("Save", function () { if (!input.value.trim()) return; api("tips/" + key, { token: input.value }).then(function () { input.value = ""; toast("Saved."); return load(); }).catch(failed); }, "primary");
      var forget = button("Forget it", function () { api("tips/" + key, { token: "" }).then(load).catch(failed); }, "danger");
      view.appendChild(el("div", { "class": "card", style: "margin-top:12px" }, [el("h2", { text: title }), help, el("div", { "class": "row" }, [input, keep, forget]), line]));
      tipRows.push(function () {
        var s = state.tips[key];
        input.placeholder = s.set ? "Saved. Paste a new one to replace it" : label;
        forget.disabled = !s.set;
        if (key === "kofi") line.textContent = state.kofi.problem || s.detail || (s.set ? "Waiting for Ko-fi to send something." : "Not set up.");
        else line.textContent = !s.set ? "Not set up." : s.state === "connected" ? "Connected. Tips will arrive." : s.state === "retrying" ? "Trying again. " + s.detail : "Connecting.";
      });
    }
    tipCard("streamelements", "StreamElements tips", el("p", { "class": "soft", text: "From your StreamElements dashboard, open your channel settings, show the JWT token and paste it here. It gives access to your StreamElements account, so never show it on stream." }), "StreamElements JWT token");
    tipCard("streamlabs", "Streamlabs tips", el("p", { "class": "soft", text: "In Streamlabs, open Settings, API Settings, API Tokens, and paste your Socket API Token here. Never show it on stream." }), "Streamlabs Socket API Token");
    tipCard("kofi", "Ko-fi", el("div", { "class": "soft" }, [
      el("p", { text: "Ko-fi sends each tip to a web address on the internet, so it needs a tunnel to this computer, such as a Cloudflare Tunnel." }),
      el("p", {}, ["Point the tunnel at ", el("code", { text: "http://127.0.0.1:" + (state.kofi.port || 8921) }), " only, never at the dashboard. In Ko-fi's webhook settings, use the tunnel's address with ", el("code", { text: "/kofi" }), " on the end, and paste the verification token shown there here."])]), "Ko-fi verification token");

    view.appendChild(el("h2", { text: "Bits from extensions", style: "margin-top:20px" }));
    view.appendChild(el("p", { "class": "soft", text: "Twitch tells apps about cheers and Power-ups, but not about bits spent in extensions, so Blerp and Tangia are counted these ways. Each then counts as a cheer in every overlay." }));
    var tunnelLine = el("p", { "class": "soft" });
    function runTunnel(on) { api("tunnel/kofi", { on: on }).then(function () { toast(on ? "Starting the tunnel." : "Stopped."); setTimeout(load, 6000); }).catch(failed); }
    var tunnelStart = button("Start a tunnel for Ko-fi", function () { runTunnel(true); }), tunnelStop = button("Stop it", function () { runTunnel(false); });
    view.appendChild(el("div", { "class": "card", style: "margin-top:12px" }, [el("h2", { text: "A tunnel for Ko-fi" }), el("div", { "class": "row" }, [tunnelStart, tunnelStop]), tunnelLine]));
    var blerpOn = el("input", { type: "checkbox", checked: state.blerp.on, id: "blerp-on" }), blerpName = el("input", { type: "text", value: state.blerp.name, "aria-label": "Blerp's account name" }), blerpLine = el("p", { "class": "soft" });
    function saveBlerp() { api("blerp", { on: blerpOn.checked, name: blerpName.value }).then(function () { toast("Saved."); return load(); }).catch(failed); }
    blerpOn.addEventListener("change", saveBlerp); blerpName.addEventListener("change", saveBlerp);
    view.appendChild(el("div", { "class": "card" }, [el("h2", { text: "Blerp" }),
      el("p", { "class": "soft", text: "Read from the message Blerp's account says in chat, which names the bits. Blerp's chat messages need to be switched on in Blerp." }),
      el("div", { "class": "row" }, [blerpOn, el("label", { "for": "blerp-on", text: "Count Blerp, said in chat by" }), blerpName]), blerpLine]));
    var tangiaUrl = el("input", { type: "password", "class": "url", readonly: "readonly", value: state.tangia.url, "aria-label": "Tangia alert address" }), tangiaLine = el("p", { "class": "soft" });
    view.appendChild(el("div", { "class": "card", style: "margin-top:12px" }, [el("h2", { text: "Tangia" }),
      el("ol", { "class": "soft" }, [
        el("li", { text: "In Tangia, open Alerts and make an alert whose trigger is a viewer using an interaction. Leave the plain bits cheer trigger out, or cheers count twice." }),
        el("li", { text: "Add the action that shows a website in an iFrame, paste this address, and give it at least 5 seconds." }),
        el("li", { text: "Add ?debug=1 to the end while testing to see what arrived. Tangia's test button counts as a real one." })]),
      el("div", { "class": "row" }, [tangiaUrl, button("Copy", function () { copyText(state.tangia.url); })]),
      el("p", { "class": "soft", text: "The address holds a secret, so keep it off stream. If nothing arrives, OBS may be refusing to reach this computer from Tangia's page. Then use your tunnel's address (the one Ko-fi uses) followed by the part of this address from /tangia onwards." }),
      tangiaLine]));

    refresh = function () {
      drawTwitch(); tipRows.forEach(function (f) { f(); });
      var tk = state.tunnels.kofi;
      tunnelStart.hidden = tk.running; tunnelStop.hidden = !tk.running; tunnelStart.disabled = !tk.installed;
      tunnelLine.textContent = !tk.installed ? "Install Cloudflare's cloudflared to have the app do this. " + tk.how
        : tk.running ? (tk.address ? "In Ko-fi's webhook settings use " + tk.address + "/kofi. The address changes each time, so update Ko-fi when it does." : tk.note) : "Gives Ko-fi a way in without setting a tunnel up yourself.";
      blerpLine.textContent = state.blerp.last ? "Last counted: " + state.blerp.last : "Nothing from Blerp yet since the app started.";
      tangiaLine.textContent = state.tangia.last ? "Last from Tangia: " + state.tangia.last : "Nothing from Tangia yet since the app started.";
    };
    refresh();
  }

  // ---- activity -------------------------------------------------------------------------------------------------------
  var SAID = {
    "follower-latest": function (e) { return e.name + " followed"; },
    "subscriber-latest": function (e) {
      if (e.bulkGifted) return e.sender + " gifted " + e.amount + " subs";
      if (e.isCommunityGift) return e.name + " received one of " + e.sender + "'s gifts";
      if (e.gifted) return e.sender + " gifted a sub to " + e.name;
      return e.name + " subscribed" + (e.amount > 1 ? " for " + e.amount + " months" : "") + (e.tier === "prime" ? " with Prime" : "");
    },
    "cheer-latest": function (e) { return e.name + " used " + e.amount + " bits" + ({ powerup: " on a Power-up", blerp: " through Blerp", tangia: " through Tangia" }[e.source] || ""); },
    "goal-bits": function (e) { return "Your Twitch bits goal went up by " + e.amount; },
    "tip-latest": function (e) { return e.name + " tipped " + e.amount + " " + (e.currency || "") + " through " + (e.source || "a tip page"); },
    "raid-latest": function (e) { return e.name + " raided with " + e.amount; },
    "redemption-latest": function (e) { return e.name + " redeemed " + e.title; }
  };
  function activityView() {
    view.appendChild(el("h2", { text: "Activity" }));
    view.appendChild(el("p", { "class": "soft", text: "What has arrived, newest first, with the time it reached this computer. Chat is not kept." }));
    var table = el("table"); view.appendChild(table);
    refresh = function () {
      api("activity").then(function (d) {
        table.textContent = "";
        if (!d.events.length) table.appendChild(el("tr", {}, [el("td", { "class": "soft", text: "Nothing yet." })]));
        d.events.forEach(function (x) {
          table.appendChild(el("tr", {}, [el("td", { "class": "soft", text: new Date(x.at * 1000).toLocaleString() }), el("td", { text: x.who ? x.who + " followed (on stream: " + x.event.name + ")" : SAID[x.listener] ? SAID[x.listener](x.event) : x.listener })]));
        });
      }).catch(function () {});
    };
    refresh();
  }

  // What the views kept in their own files are given to work with.
  function saveFile(name, blob) {
    var a = el("a", { href: URL.createObjectURL(blob), download: name });
    document.body.appendChild(a); a.click(); a.remove();
  }
  // Adds one overlay to the scene OBS is showing, at the size given.
  function addToObs(id, width, height) {
    api("obs/look", {}).then(function (seen) {
      return api("obs/add", { id: id, scene: seen.current, width: width || seen.width, height: height || seen.height });
    }).then(function (r) { toast(r.said); }).catch(function (e) { toast(e.message + " See the OBS page.", true); });
  }
  var ui = { el: el, button: button, api: api, toast: toast, failed: failed, view: view, load: load, copyText: copyText, save: saveFile, upload: upload, mine: mine, folder: folder, addToObs: addToObs, dressNew: dressNew, shape: function (id) {
      var made = (state.code || []).filter(function (x) { return x.id === id; })[0];
      if (made) return [made.width, made.height];
      var o = state.overlays.filter(function (x) { return x.id === id; })[0]; return o && SHAPES[o.overlay] ? sizeOf(id) : null; },
    state: function () { return state; }, onRefresh: function (fn) { refresh = fn; } };
  var wantedReport = null, wantedTab = "";
  ui.go = go;
  ui.here = function (name) { return current.name === name; };
  ui.leaving = function (fn) { leaving = fn; };
  ui.dress = function (id) { return dressNew(id); };
  // What a view was asked to open at: a report, or a tab of the settings, which is only asked for once.
  ui.wanted = function (what) { if (what !== "settings") return wantedReport; var tab = wantedTab; wantedTab = ""; return tab; };
  document.getElementById("settings").addEventListener("click", function () { go("app"); });
  document.getElementById("your-commands").addEventListener("click", function () { go("commands"); });
  ui.openReport = function (id) { wantedReport = id; go("report"); };
  document.getElementById("report").addEventListener("click", function () { ui.openReport(state.report); });
  // In the app's own window, Twitch's and Spotify's pages open in your usual browser, where you are signed in to them.
  document.addEventListener("click", function (e) {
    var a = e.target.closest && e.target.closest('a[target="_blank"]');
    if (!a || !(state && state.window.own) || !/^https:/.test(a.href)) return;
    e.preventDefault();
    api("open", { url: a.href }).catch(failed);
  });
  // The app's own window says when it is closed, so the app can go to the taskbar or stop, as it is set to.
  if (/[?&]window=1/.test(window.location.search)) window.addEventListener("pagehide", function () {
    navigator.sendBeacon("/api/window", new Blob(['{"gone":true}'], { type: "application/json" }));
  });
  var updateButton = document.getElementById("update");
  updateButton.addEventListener("click", function () { wantedTab = "Updates"; go("app"); });

  Array.prototype.forEach.call(document.querySelectorAll("nav > button[data-view]"), function (b) { b.addEventListener("click", function () { go(b.getAttribute("data-view")); }); });
  document.getElementById("new-canvas").addEventListener("click", newCanvas);
  document.getElementById("quit").addEventListener("click", function () {
    if (!window.confirm("Stop Stream Machine? The overlays stop updating until it is opened again.")) return;
    api("quit", {}).then(function () { clearInterval(poll); document.body.textContent = "Stream Machine has stopped. You can close this window."; }).catch(failed);
  });
  window.addEventListener("beforeunload", function (e) { if (view.querySelector(".top button.primary:not(:disabled)")) { e.preventDefault(); e.returnValue = ""; } });
  ui.openSettings = function (tab) { wantedTab = tab; go("app"); };
  document.getElementById("stop-all").addEventListener("click", function () { api("stop", {}).then(function () { toast("Stopped."); }).catch(failed); });
  window.StreamSearch(ui);
  window.StreamNaming.watch(ui);
  var guide = window.StreamWizard(ui);
  ui.setUp = function () { guide.start(); };
  document.getElementById("guide").addEventListener("click", ui.setUp);
  var poll;
  load().then(function () { if (state.setup.offer) return guide.start(); if (state.report) return ui.openReport(state.report); go(state.overlays.length || state.twitch.signedIn || state.remote ? "home" : "connections"); }).catch(failed);
  poll = setInterval(function () { if (state) load().then(guide.draw).catch(function () { document.getElementById("status").textContent = "The app is not running"; document.getElementById("status").className = "pill bad"; }); }, 2000);
}());
