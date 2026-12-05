/* Copyright (c) 2026 Jordan Lee (https://ko-fi.com/journeyingjordan). Released under the MIT licence: this notice must be kept in copies and substantial portions of the code. See LICENSE. */
/* The panel on every overlay's dev page that carries a look from one overlay to the next, so it only has to be set up once.
 *
 * Only the design settings travel: the style preset, font, colours, shape, frame and decorations. An overlay's own wording
 * and behaviour are left alone, and so is anything this overlay does not have. A design can be saved in the browser, which every
 * dev page on the same site shares, copied or downloaded as a small JSON file, and applied from a pasted or chosen file.
 *
 * It can also keep several designs as profiles, one file each in a folder on your own computer. Choosing
 * a profile puts its look on this overlay, and on every other dev page opened after it. A browser that can open a folder
 * (Chromium, Chrome and Edge) reads and saves the files there. In any other, the files are loaded and downloaded by hand.
 * No profile names are part of these pages: the names are only ever the names of your files.
 *
 * The page's own script gives it two hooks: `window.__exportFields()`, which returns fields.json with the current values, and
 * `window.__importFields(values)`, which sets those values, rebuilds the settings and reloads the widget. The panel adds
 * itself once the page has built its controls. */
(function () {
  "use strict";

  var STORE_KEY = "stream-overlays-design";
  var AUTO_KEY = "stream-overlays-design-auto";
  var MARK = "stream-overlays-design";

  // What counts as design. Behaviour (animate, fit, mute, debug) and wording stay with each overlay.
  var DESIGN_KEYS = [
    "themePreset", "fontFamily", "weight", "radius", "pad", "outerFrame", "borderWidth", "borderColor", "shadow",
    "colorPanel", "usePanelGradient", "panelGradient", "panelGradientSway", "usePanelOpacity", "panelOpacity", "cText", "cAccent", "cTrack", "cWarn",
    "decoration", "decorationCount", "decorationSize", "decorationMotion", "decorationPlacement", "decorationColor", "decorationTint", "decorationOpacity"
  ];

  // Settings known to be wording or behaviour. A design file never carries these, and one that does is not obeyed, so a file that was
  // edited by hand cannot change an overlay's commands or title. A setting this list has never heard of is allowed through.
  var NOT_DESIGN = ["command", "whoCanManage", "title", "showTitle", "animate", "fit", "fillBox", "mute", "debug"];

  // Every decoration setting is design, including any that are added later, so a new one travels without this list changing.
  var DESIGN_PREFIXES = ["decoration"];
  function isDesign(k) {
    if (DESIGN_KEYS.indexOf(k) !== -1) return true;
    for (var i = 0; i < DESIGN_PREFIXES.length; i++) { if (k.indexOf(DESIGN_PREFIXES[i]) === 0) return true; }
    return false;
  }
  // A key that could reach into an object's own plumbing is never a setting.
  function safeKey(k) { return k !== "__proto__" && k !== "constructor" && k !== "prototype"; }

  // The design in a fields.json, the file the page exports: each setting's current value.
  function pick(fields) {
    var out = {};
    Object.keys(fields || {}).forEach(function (k) {
      var d = fields[k];
      if (safeKey(k) && isDesign(k) && d && typeof d === "object" && d.type !== "button" && d.value !== undefined) out[k] = d.value;
    });
    return out;
  }

  // Reads what was pasted or chosen. It can be a design file, a plain object of settings, or a whole fields.json.
  // A design file was written by this panel, so everything in it is design, including settings this version of the panel has never
  // heard of: a design saved by a newer overlay still works here, and what this overlay lacks is left alone. A plain object or a
  // fields.json could hold anything, so only the settings known to be design are taken from those.
  function parse(text) {
    var data, bad = { error: "That is not a design. It should be the text from Copy design, or a design.json file." };
    try { data = JSON.parse(String(text || "").replace(new RegExp("^" + String.fromCharCode(0xFEFF)), "")); } catch (e) { return bad; }
    if (!data || typeof data !== "object" || Array.isArray(data)) return bad;
    var isFile = !!data[MARK] && data.settings && typeof data.settings === "object" && !Array.isArray(data.settings);
    var from = typeof data.from === "string" ? data.from : "";
    var src = isFile ? data.settings : data;
    var settings = {};
    Object.keys(src).forEach(function (k) {
      if (!safeKey(k) || NOT_DESIGN.indexOf(k) !== -1 || (!isFile && !isDesign(k))) return;
      var v = src[k];
      // A fields.json setting is an object with its value inside.
      if (v && typeof v === "object" && !Array.isArray(v) && Object.prototype.hasOwnProperty.call(v, "value")) v = v.value;
      if (v === null || typeof v === "object" || v === undefined) return;
      settings[k] = v;
    });
    if (!Object.keys(settings).length) return { error: "There are no design settings in that, such as a style preset, colours or decorations." };
    return { settings: settings, from: from };
  }

  // Which of the settings suit this overlay, in the form its setting wants. Anything it does not have is counted and left
  // alone, and a value its setting cannot take (a preset it lacks, a number that is not one) is skipped and named.
  function choose(settings, defs) {
    var values = {}, missing = 0, skipped = [];
    Object.keys(settings).forEach(function (k) {
      var d = defs && Object.prototype.hasOwnProperty.call(defs, k) && defs[k], v = settings[k];
      if (!d || d.type === "button") { missing++; return; }
      if (d.type === "dropdown") {
        if (d.options && Object.prototype.hasOwnProperty.call(d.options, String(v))) values[k] = String(v); else skipped.push(k);
      } else if (d.type === "checkbox") {
        if (v === true || v === "true" || v === 1) values[k] = true; else if (v === false || v === "false" || v === 0) values[k] = false; else skipped.push(k);
      } else if (d.type === "number" || d.type === "slider") {
        var n = typeof v === "number" ? v : (typeof v === "string" && v.trim() !== "" ? Number(v) : NaN);
        if (!isFinite(n)) { skipped.push(k); return; }
        if (typeof d.min === "number") n = Math.max(d.min, n);
        if (typeof d.max === "number") n = Math.min(d.max, n);
        values[k] = n;
      } else {
        values[k] = String(v);
      }
    });
    return { values: values, missing: missing, skipped: skipped };
  }

  function describe(from, applied, r) {
    var s = "Applied " + applied + " design setting" + (applied === 1 ? "" : "s") + (from ? " from " + from : "") + ".";
    if (r.missing) s += " " + r.missing + " " + (r.missing === 1 ? "is" : "are") + " not in this overlay, so " + (r.missing === 1 ? "it was" : "they were") + " left out.";
    if (r.skipped.length) s += " " + r.skipped.join(", ") + " could not be used here, so " + (r.skipped.length === 1 ? "it was" : "they were") + " left as it was.";
    return s;
  }

  // ---- profiles ----
  // A name is also a file name, so it is kept to what is safe as one, which covers every Twitch name.
  function validName(n) { return typeof n === "string" && /^[A-Za-z0-9_-]{1,40}$/.test(n) && safeKey(n); }

  // One profile's file: a design file that may not have a design in it yet. Null for a file that is something else.
  function readProfile(fileName, text) {
    var m = /^(.+)\.json$/i.exec(String(fileName || ""));
    if (!m || !validName(m[1])) return null;
    var data;
    try { data = JSON.parse(String(text || "").replace(new RegExp("^" + String.fromCharCode(0xFEFF)), "")); } catch (e) { return null; }
    if (!data || typeof data !== "object" || !data[MARK] || !data.settings || typeof data.settings !== "object" || Array.isArray(data.settings)) return null;
    var read = Object.keys(data.settings).length ? parse(text) : { settings: {} };
    return { name: m[1], settings: read.settings || {}, from: typeof data.from === "string" ? data.from : "", savedAt: Number(data.savedAt) || 0 };
  }

  function profileText(p) {
    var o = {}; o[MARK] = 1; o.from = p.from || ""; o.savedAt = p.savedAt || 0; o.settings = p.settings || {};
    return JSON.stringify(o, null, 2) + "\n";
  }

  // What saving keeps. No overlay has every setting, so what this one lacks stays as it was saved from another.
  function merge(kept, current) {
    var out = {};
    [kept, current].forEach(function (src) { Object.keys(src || {}).forEach(function (k) { if (safeKey(k)) out[k] = src[k]; }); });
    return out;
  }

  // What choosing a design sets: the overlay's own defaults, with the design over them, so that nothing of the last one is left.
  function lookFor(defaults, settings) { return merge(defaults, settings); }

  function sameLook(a, b) {
    var ka = Object.keys(a || {}).sort(), kb = Object.keys(b || {}).sort();
    return ka.length === kb.length && ka.every(function (k, i) { return k === kb[i] && String(a[k]) === String(b[k]); });
  }

  // ---- the parts some overlays colour one by one ----
  // A design carries the main colours only. A few overlays also give separate parts a colour of their own, white to begin
  // with, which vanishes on a pale panel. For a Custom design these are filled in from the main colours. They are listed
  // overlay by overlay, since one name can mean something else elsewhere. Writing on a filled shape is the panel colour on
  // the text colour, which reads as well as the design's text does on its panel.
  function pollParts() {
    return {
      colorTitle: "cAccent", colorBorder: "cAccent", colorLabel: "cText", colorCount: "cText", colorFoot: "cText",
      colorRow: "cTrack", colorPillBg: "cText", colorPill: "colorPanel", colorEyebrowBg: "cText", colorEyebrow: "colorPanel",
      colorWinBg: "cText", colorWin: "colorPanel", colorOnAccent: "colorPanel", colorKey: "colorPanel",
      colorSegA: "cText", colorSegB: "cText", colorSegC: "cText", colorSegD: "cText", colorSegE: "cText", colorSegF: "cText", colorSegG: "cText", colorSegH: "cText"
    };
  }
  // A wheel's pills, toast and winner card are its panels, as in its own presets. A name on a slice is drawn in the
  // darker or the lighter of two colours, picked by how bright the slice is, so those take whichever of the design's
  // colours is darkest and lightest.
  function wheelParts(more) {
    var map = {
      colorSegA: "cAccent", colorSegB: "colorPanel", colorSegC: "cTrack", colorSegD: "cText", colorSegE: "colorPanel", colorSegF: "cTrack",
      colorLabelDark: "darkest", colorLabelLight: "lightest", colorDivider: "cTrack", colorPointer: "cText", colorHub: "colorPanel", colorHubRing: "cText",
      colorPillBg: "colorPanel", colorPill: "cText", colorToastBg: "colorPanel", colorToast: "cText", colorCardBg: "colorPanel", colorCard: "cText",
      colorEyebrowBg: "cText", colorEyebrow: "colorPanel", colorBorder: "cAccent", colorIdle: "cText"
    };
    Object.keys(more || {}).forEach(function (k) { map[k] = more[k]; });
    return map;
  }
  function brightness(hex) {
    var m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(String(hex));
    return m ? 0.299 * parseInt(m[1], 16) + 0.587 * parseInt(m[2], 16) + 0.114 * parseInt(m[3], 16) : null;
  }
  function endOf(look, lightest) {
    var found;
    ["cText", "colorPanel", "cTrack"].forEach(function (k) {
      var b = brightness(look[k]);
      if (b !== null && (found === undefined || (lightest ? b > brightness(found) : b < brightness(found)))) found = look[k];
    });
    return found;
  }

  var SUB_GOALS = { colorTitle: "cAccent", colorTotal: "cText", colorWaiting: "cText", colorDone: "cText", colorGlow: "cAccent", colorThanks: "cText" };
  function subathonParts() {
    var map = { tmText: "cText", tmAccent: "cAccent", tmTrack: "cTrack", tmWarnColour: "cWarn" };
    Object.keys(SUB_GOALS).forEach(function (k) { map[k] = SUB_GOALS[k]; });
    return map;
  }

  var PARTS = {
    "spin-wheel": wheelParts({ colorSpent: "cWarn", colorGoal: "cText", colorGoalTrack: "cTrack", colorGoalFrom: "cAccent", colorGoalTo: "cText" }),
    "giveaway-wheel": wheelParts(),
    "chat-poll": pollParts(),
    "spot-the-lie": pollParts(),
    "rage-bar": {
      colorTitle: "cAccent", colorBorder: "cAccent", colorTimer: "cText", colorReadout: "cText", colorNote: "cText",
      colorFillFrom: "cAccent", colorFillTo: "cText", colorLock: "cText", colorLockHole: "colorPanel", colorFloat: "colorPanel", colorFloatBg: "cText",
      colorAlarm: "cWarn", colorAlert: "colorPanel", colorAlertFill: "colorPanel"
    },
    "sub-goals": SUB_GOALS,
    "subathon": subathonParts(),
    "squat-tracker": { colorCount: "cText", colorLabel: "cText", colorBorder: "cAccent", colorLock: "cText", colorFloat: "colorPanel", colorFloatBg: "cText" }
  };

  function overlayOf(path) { var m = /\/([a-z0-9-]+)\/dev\/(?:index\.html)?$/.exec(String(path || "")); return m ? m[1] : ""; }

  // What to set this overlay's parts to for a look. A Custom look colours them from itself. Any other look puts them back
  // to the overlay's own (`own`), so that one design's colours aren't left behind for the next.
  function partsFor(overlay, look, own) {
    var map = Object.prototype.hasOwnProperty.call(PARTS, overlay) ? PARTS[overlay] : {}, out = {};
    Object.keys(map).forEach(function (part) {
      var from, source = map[part];
      if (look && look.themePreset === "custom") from = source === "darkest" || source === "lightest" ? endOf(look, source === "lightest") : look[source];
      if (from !== undefined && from !== "") out[part] = from;
      else if (own && own[part] !== undefined) out[part] = own[part];
    });
    return out;
  }

  // The colours the parts are filled from. An overlay need not have every main colour as a setting of its own (the
  // Rage Bar has no warning colour), so the design's are kept even where `applied`, which the overlay took, lacks them.
  function coloursFor(standing, design, applied) { return merge(merge(standing, design), applied); }

  // This overlay's parts as its fields.json has them.
  function ownParts(overlay, fields) {
    var out = {};
    Object.keys(Object.prototype.hasOwnProperty.call(PARTS, overlay) ? PARTS[overlay] : {}).forEach(function (k) {
      if (fields && fields[k] && fields[k].value !== undefined) out[k] = fields[k].value;
    });
    return out;
  }

  // Every profile's file in a folder. Other files are left alone, and counted so that it can be said.
  function readFolder(dir) {
    var profiles = {}, others = [];
    var entries = dir.values();
    function step() {
      return entries.next().then(function (r) {
        if (r.done) return { profiles: profiles, others: others };
        var h = r.value;
        if (h.kind !== "file" || !/\.json$/i.test(h.name)) return step();
        return h.getFile().then(function (f) { return f.text(); }).then(function (text) {
          var p = readProfile(h.name, text);
          if (p) profiles[p.name] = p; else others.push(h.name);
          return step();
        });
      });
    }
    return step();
  }

  // Writes one profile's file. A file of that name which is not a design is never written over. The browser puts the new
  // contents in place only once they are all written.
  function writeProfile(dir, p) {
    var file = p.name + ".json";
    if (!validName(p.name)) return Promise.reject(new Error("A name can use letters, numbers, - and _, up to 40 of them."));
    return dir.getFileHandle(file).then(function (h) { return h.getFile(); }).then(function (f) { return f.text(); }).then(function (text) {
      if (text.trim() && !readProfile(file, text)) throw new Error(file + " is in the folder and is not a design, so it was left alone.");
    }, function (e) { if (!e || e.name !== "NotFoundError") throw e; }).then(function () {
      return dir.getFileHandle(file, { create: true });
    }).then(function (h) { return h.createWritable(); }).then(function (w) {
      return w.write(profileText(p)).then(function () { return w.close(); });
    });
  }

  var api = { coloursFor: coloursFor, PARTS: PARTS, overlayOf: overlayOf, partsFor: partsFor, ownParts: ownParts, validName: validName, readProfile: readProfile, profileText: profileText, merge: merge, lookFor: lookFor, sameLook: sameLook, readFolder: readFolder, writeProfile: writeProfile, DESIGN_KEYS: DESIGN_KEYS, NOT_DESIGN: NOT_DESIGN, isDesign: isDesign, pick: pick, parse: parse, choose: choose, describe: describe, STORE_KEY: STORE_KEY };
  if (typeof module === "object" && module.exports) { module.exports = api; return; }

  var STYLE = "#design-panel { margin: 0 0 14px; padding: 12px; border: 2px solid #9fd8c8; border-radius: 12px; background: #f2fbf8; }" +
    "#design-panel h2 { margin-top: 0; }" +
    "#profile-panel { margin: 0 0 14px; padding-bottom: 8px; border-bottom: 1px solid rgba(127, 127, 127, 0.4); }" +
    "#profile-panel select, #profile-panel input[type=text] { font: inherit; padding: 5px 8px; margin: 0 6px 6px 0; max-width: 100%; }" +
    "#profile-panel #profile-msg { min-height: 1.3em; font-size: 12px; margin: 4px 0 0; }" +
    "#profile-panel #profile-where { font-size: 12px; margin: 0; }" +
    "#design-panel .hint { margin: 0 0 8px; }" +
    "#design-panel button { margin: 0 4px 6px 0; }" +
    "#design-panel button[disabled] { opacity: 0.5; cursor: default; }" +
    "#design-panel textarea { display: block; width: 100%; height: 70px; margin: 6px 0; font-size: 11px; box-sizing: border-box; }" +
    "#design-panel label.auto { display: block; font-size: 12px; margin: 4px 0 8px; }" +
    "#design-panel #design-msg { min-height: 1.3em; font-size: 12px; margin: 6px 0 0; }" +
    "#design-panel #design-saved { font-size: 12px; margin: 0 0 8px; }" +
    "html:not([data-theme=\"light\"]) #design-panel { border-color: #3f8a73; background: #17302a; }" +
    "html:not([data-theme=\"light\"]) #design-panel textarea { background: #15121d; color: inherit; border: 1px solid #443a63; }";

  function title() { var h = document.querySelector("#controls h1"); return h ? h.textContent.replace(/\s+Overlay$/, "") : ""; }
  function saved() { try { var s = JSON.parse(localStorage.getItem(STORE_KEY) || "null"); return s && s.settings ? s : null; } catch (e) { return null; } }
  function defs() {
    try { return JSON.parse(window.__exportFields()); } catch (e) { return {}; }
  }
  function current() { return { from: title(), settings: pick(defs()) }; }
  function fileText(d) {
    var o = {}; o[MARK] = 1; o.from = d.from; o.settings = d.settings;
    return JSON.stringify(o, null, 2) + "\n";
  }
  function apply(d, say) {
    if (typeof window.__importFields !== "function") { say("This page is not ready yet."); return; }
    var r = choose(d.settings, defs());
    if (!Object.keys(r.values).length) { say("None of those design settings are in this overlay."); return; }
    var look = coloursFor(pick(defs()), d.settings, r.values);
    window.__importFields(look.themePreset === "custom" ? merge(r.values, partsFor(overlayOf(location.pathname), look)) : r.values);
    say(describe(d.from, Object.keys(r.values).length, r));
  }

  var ACTIVE_KEY = "stream-overlays-profile", CACHE_KEY = "stream-overlays-profiles";
  function keep(key, value) { try { if (value === null) localStorage.removeItem(key); else localStorage.setItem(key, value); } catch (e) {} }
  function kept(key) { try { return localStorage.getItem(key); } catch (e) { return null; } }

  // The folder you chose is remembered by the browser itself. Only IndexedDB can hold on to it.
  function folderStore(mode, run) {
    return new Promise(function (resolve, reject) {
      var open = indexedDB.open("stream-overlays-designs", 1);
      open.onupgradeneeded = function () { open.result.createObjectStore("folder"); };
      open.onerror = function () { reject(open.error); };
      open.onsuccess = function () {
        var t = open.result.transaction("folder", mode), req = run(t.objectStore("folder"));
        t.oncomplete = function () { resolve(req && req.result); open.result.close(); };
        t.onerror = function () { reject(t.error); };
      };
    });
  }
  function allowed(dir, ask) {
    var how = ask ? "requestPermission" : "queryPermission";
    if (typeof dir[how] !== "function") return Promise.resolve(true);
    return dir[how]({ mode: "readwrite" }).then(function (state) { return state === "granted"; });
  }

  // `defaults` is this overlay's look as the page opened, before any design was put on it.
  function buildProfiles(defaults, own) {
    var overlay = overlayOf(location.pathname);
    var canFolder = typeof window.showDirectoryPicker === "function" && typeof indexedDB !== "undefined";
    var box = document.createElement("div"); box.id = "profile-panel";
    function el(tag, text, id) { var n = document.createElement(tag); if (text) n.textContent = text; if (id) n.id = id; return n; }
    function btn(label, fn, id) { var b = el("button", label, id); b.type = "button"; b.addEventListener("click", fn); return b; }
    box.appendChild(el("h2", "Profiles"));
    var hint = el("p", canFolder
      ? "Keep several looks as profiles, saved as files in a folder on your computer. Choose one and it goes on this overlay and on each one you open next."
      : "Keep several looks as profiles, saved as files on your computer. This browser can't save into a folder, so load the files here, and move each saved download back over the old file. Chromium can do both for you.");
    hint.className = "hint"; box.appendChild(hint);

    var profiles = {}, folder = null, ready = false, active = kept(ACTIVE_KEY) || "", baseline = null;
    try {
      var cache = JSON.parse(kept(CACHE_KEY) || "{}");
      Object.keys(cache).forEach(function (n) { var p = readProfile(n + ".json", profileText(cache[n])); if (p) profiles[n] = p; });
    } catch (e) {}

    var msg = el("p", "", "profile-msg");
    var say = function (t) { msg.textContent = t; };
    var where = el("p", "", "profile-where");
    var pick1 = el("select", "", "profile-pick"); pick1.setAttribute("aria-label", "Profile");
    var now = function () { return pick(defs()); };
    // Changed since the look was last chosen or saved, so choosing another would lose something.
    var unsaved = function () { return !sameLook(now(), baseline || defaults); };

    function remember() { keep(CACHE_KEY, JSON.stringify(profiles)); }
    function list() {
      pick1.textContent = "";
      var none = el("option", "No profile"); none.value = ""; pick1.appendChild(none);
      Object.keys(profiles).sort().forEach(function (n) {
        var o = el("option", n + (Object.keys(profiles[n].settings).length ? "" : " (no design yet)")); o.value = n; pick1.appendChild(o);
      });
      pick1.value = profiles[active] ? active : "";
      save.disabled = !profiles[active];
      save.textContent = profiles[active] ? "Save this look for " + active : "Save this look";
      where.textContent = folder ? (ready ? "Saving to the folder " + folder.name + "." : "The folder " + folder.name + " needs your permission again before anything can be saved.")
        : canFolder ? "No folder chosen yet." : Object.keys(profiles).length ? "Using the files you loaded." : "No files loaded yet.";
      if (allow) allow.hidden = !folder || ready;
    }

    function put(settings) {
      if (typeof window.__importFields !== "function") return { values: {}, missing: 0, skipped: [] };
      var r = choose(lookFor(defaults, settings), defs());
      window.__importFields(merge(r.values, partsFor(overlay, coloursFor(defaults, settings, r.values), own)));
      baseline = now();
      return r;
    }
    // `from` is the profile chosen before. An empty design leaves the look alone, so that it can be saved to this one, unless the look
    // is another profile's, which must not carry over.
    function show(name, from) {
      var p = profiles[name];
      if (!p) { if (from) put({}); baseline = null; say(""); return; }
      if (!Object.keys(p.settings).length) {
        if (from && from !== name) put({}); else baseline = now();
        say(name + " has no design yet. Set the look, then save it.");
        return;
      }
      var r = choose(p.settings, defs()); put(p.settings);
      say("Showing " + name + "'s design." + (r.skipped.length ? " " + r.skipped.join(", ") + " could not be used here." : ""));
    }

    function fromFolder() {
      return readFolder(folder).then(function (found) {
        profiles = found.profiles; remember();
        return found.others;
      });
    }
    var left = function (others) { return others.length ? " Left alone, as not designs: " + others.join(", ") + "." : ""; };

    // The folder is read afresh each time, so a file changed or added since is what gets used.
    function opened() {
      ready = true;
      var wasUnsaved = unsaved(), had = profiles[active] && profiles[active].settings;
      return fromFolder().then(function (others) {
        var have = profiles[active] && profiles[active].settings;
        if (have && !wasUnsaved && !sameLook(had || {}, have)) show(active, active);
        list();
        if (!Object.keys(profiles).length) say("There are no designs in that folder yet. Add a profile below." + left(others));
        else if (others.length) say(left(others).trim());
      });
    }
    function failed(e) { say(e && e.message ? e.message : "That did not work."); list(); }

    pick1.addEventListener("change", function () {
      var name = pick1.value, before = active;
      var losing = unsaved() && (before || (profiles[name] && Object.keys(profiles[name].settings).length));
      if (losing && !window.confirm("This look has changes that aren't saved. Switch anyway and lose them?")) { pick1.value = before; return; }
      var go = function () { active = name; keep(ACTIVE_KEY, name || null); show(name, before); list(); };
      if (ready) fromFolder().then(go, failed); else go();
    });
    box.appendChild(pick1);

    var save = btn("Save this look", function () {
      var name = active;
      if (!profiles[name]) return;
      if (canFolder && !ready) { say(folder ? "Press Allow access first." : "Choose your designs folder first."); return; }
      var look = now();
      var write = function () {
        var p = { name: name, from: title(), savedAt: Date.now(), settings: merge(profiles[name] && profiles[name].settings, look) };
        // Put on again once saved, so that parts coloured from the main colours follow any change to them.
        var done = function (t) { profiles[name] = p; remember(); put(p.settings); list(); say(t); };
        if (ready) return writeProfile(folder, p).then(function () { done("Saved " + name + "'s design to " + name + ".json."); });
        var a = document.createElement("a");
        a.href = URL.createObjectURL(new Blob([profileText(p)], { type: "application/json" }));
        a.download = name + ".json"; document.body.appendChild(a); a.click(); document.body.removeChild(a);
        done("Downloaded " + name + ".json. Move it over the old one to keep it.");
      };
      // Saved on top of what the file holds now, not what it held when the page opened.
      (ready ? fromFolder().then(write) : Promise.resolve().then(write)).catch(failed);
    }, "profile-save");
    box.appendChild(save);

    var row = el("div");
    var input = el("input", "", "profile-new"); input.type = "text"; input.placeholder = "New profile name"; input.setAttribute("aria-label", "New profile name");
    row.appendChild(input);
    row.appendChild(btn("Add profile", function () {
      var name = input.value.trim();
      if (!validName(name)) { say("A name can use letters, numbers, - and _, up to 40 of them."); return; }
      if (Object.keys(profiles).some(function (n) { return n.toLowerCase() === name.toLowerCase(); })) { say(name + " is already in the list."); return; }
      if (canFolder && !ready) { say(folder ? "Press Allow access first." : "Choose your designs folder first."); return; }
      var p = { name: name, from: "", savedAt: 0, settings: {} }, before = active;
      if (before && unsaved() && !window.confirm("This look has changes that aren't saved. Switch anyway and lose them?")) return;
      (ready ? writeProfile(folder, p) : Promise.resolve()).then(function () {
        profiles[name] = p; remember(); active = name; keep(ACTIVE_KEY, name); input.value = ""; show(name, before); list();
      }).catch(failed);
    }, "profile-add"));
    box.appendChild(row);

    var allow = null;
    if (canFolder) {
      box.appendChild(btn("Choose designs folder", function () {
        window.showDirectoryPicker({ id: "stream-overlay-designs", mode: "readwrite" }).then(function (dir) {
          return allowed(dir, false).then(function (yes) { return yes || allowed(dir, true); }).then(function (yes) {
            folder = dir; ready = false;
            folderStore("readwrite", function (s) { return s.put(dir, "chosen"); }).catch(function () {});
            if (!yes) { list(); return; }
            var before = active;
            ready = true;
            return fromFolder().then(function (others) {
              show(profiles[active] ? active : "", before); list();
              if (!Object.keys(profiles).length) say("There are no designs in that folder yet. Add a profile below." + left(others));
              else if (others.length) say(msg.textContent + left(others));
            });
          });
        }).catch(function (e) { if (!e || e.name !== "AbortError") failed(e); });
      }, "profile-folder"));
      allow = btn("Allow access", function () {
        allowed(folder, true).then(function (yes) { if (yes) return opened(); say("The folder wasn't opened."); }).catch(failed);
      }, "profile-allow");
      allow.hidden = true; box.appendChild(allow);
    } else {
      var files = el("input", "", "profile-files"); files.type = "file"; files.accept = ".json,application/json"; files.multiple = true; files.hidden = true;
      files.addEventListener("change", function () {
        var chosen = Array.prototype.slice.call(files.files || []), others = [];
        Promise.all(chosen.map(function (f) {
          return f.text().then(function (text) { var p = readProfile(f.name, text); if (p) profiles[p.name] = p; else others.push(f.name); });
        })).then(function () {
          remember(); files.value = "";
          if (profiles[active]) show(active, active);
          list();
          say("Loaded " + (chosen.length - others.length) + " design file" + (chosen.length - others.length === 1 ? "" : "s") + "." + left(others));
        }).catch(failed);
      });
      box.appendChild(btn("Load design files", function () { files.click(); }, "profile-load"));
      box.appendChild(files);
    }
    box.appendChild(where); box.appendChild(msg);
    list();

    window.addEventListener("beforeunload", function (e) {
      if (profiles[active] && unsaved()) { e.preventDefault(); e.returnValue = ""; }
    });

    return {
      panel: box,
      // The chosen profile's look goes on straight away, from what was last read, and the folder is then checked for anything newer.
      start: function () {
        if (profiles[active]) show(active, "");
        if (!canFolder) return;
        folderStore("readonly", function (s) { return s.get("chosen"); }).then(function (dir) {
          if (!dir) return;
          folder = dir;
          return allowed(dir, false).then(function (yes) { if (yes) return opened(); list(); });
        }).catch(function () {});
      },
      active: function () { return profiles[active] ? active : ""; }
    };
  }

  function build() {
    var opening = defs();
    var chooser = buildProfiles(pick(opening), ownParts(overlayOf(location.pathname), opening));
    var panel = document.createElement("div");
    panel.id = "design-panel";
    panel.appendChild(chooser.panel);
    var h = document.createElement("h2"); h.textContent = "Design: set it once"; panel.appendChild(h);
    var hint = document.createElement("p"); hint.className = "hint";
    hint.textContent = "Set the look in one overlay, save it, then apply it in the others. Only the design travels: style preset, font, colours, shape, frame and decorations. Wording and behaviour stay as they are.";
    panel.appendChild(hint);
    var msg = document.createElement("p"); msg.id = "design-msg";
    var say = function (t) { msg.textContent = t; };
    var info = document.createElement("p"); info.id = "design-saved";
    function btn(label, fn) { var b = document.createElement("button"); b.type = "button"; b.textContent = label; b.addEventListener("click", fn); return b; }

    var use, forget;
    function refresh() {
      var s = saved();
      info.textContent = s ? "Saved design: from " + (s.from || "another overlay") + (s.savedAt ? ", " + new Date(s.savedAt).toLocaleDateString() : "") + "." : "No design saved yet.";
      use.disabled = forget.disabled = !s;
    }
    var save = btn("Save this design", function () {
      var d = current();
      if (!Object.keys(d.settings).length) { say("There is no design to save yet."); return; }
      d.savedAt = Date.now();
      try { localStorage.setItem(STORE_KEY, JSON.stringify(d)); say("Saved this look. Open any other overlay and press Use saved design."); } catch (e) { say("This browser would not keep it. Use Copy design instead."); }
      refresh();
    });
    use = btn("Use saved design", function () { var s = saved(); if (s) apply(s, say); });
    forget = btn("Forget it", function () { try { localStorage.removeItem(STORE_KEY); } catch (e) {} say("Forgot the saved design."); refresh(); });
    panel.appendChild(save); panel.appendChild(use); panel.appendChild(forget); panel.appendChild(info);

    var auto = document.createElement("label"); auto.className = "auto";
    var cb = document.createElement("input"); cb.type = "checkbox";
    try { cb.checked = localStorage.getItem(AUTO_KEY) === "1"; } catch (e) {}
    cb.addEventListener("change", function () {
      try { if (cb.checked) localStorage.setItem(AUTO_KEY, "1"); else localStorage.removeItem(AUTO_KEY); } catch (e) {}
      if (cb.checked && saved()) apply(saved(), say);
    });
    auto.appendChild(cb); auto.appendChild(document.createTextNode(" Use my saved design whenever I open an overlay"));
    panel.appendChild(auto);

    var box = document.createElement("textarea"); box.placeholder = "Paste a design here to apply it";
    panel.appendChild(btn("Copy design", function () {
      var text = fileText(current());
      var fallback = function () { box.value = text; box.select(); try { document.execCommand("copy"); say("Copied this design."); } catch (e) { say("Select the text in the box and copy it."); } };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(function () { say("Copied this design."); }, fallback); else fallback();
    }));
    panel.appendChild(btn("Download design.json", function () {
      var a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([fileText(current())], { type: "application/json" }));
      a.download = "design.json"; document.body.appendChild(a); a.click(); document.body.removeChild(a);
      say("Downloaded design.json.");
    }));
    panel.appendChild(box);
    var fromText = function (text) { var p = parse(text); if (p.error) say(p.error); else apply(p, say); };
    panel.appendChild(btn("Apply pasted design", function () { fromText(box.value); }));
    var file = document.createElement("input"); file.type = "file"; file.accept = ".json,application/json"; file.hidden = true;
    file.addEventListener("change", function () {
      var f = file.files && file.files[0]; if (!f) return;
      var r = new FileReader(); r.onload = function () { fromText(String(r.result)); file.value = ""; }; r.readAsText(f);
    });
    panel.appendChild(btn("Choose a design.json", function () { file.click(); }));
    panel.appendChild(file);
    panel.appendChild(msg);
    refresh();
    // A chosen profile comes first: the one saved design is only put on by itself when no profile is chosen.
    return { panel: panel, auto: function () { var s = saved(); if (chooser.active()) chooser.start(); else { if (cb.checked && s) apply(s, say); chooser.start(); } } };
  }

  var autoDone = false;
  function place() {
    var c = document.getElementById("controls");
    if (!c || !c.querySelector("h2") || document.getElementById("design-panel") || typeof window.__importFields !== "function") return;
    var made = build();
    // Straight after the copy panel, which comes after the page's title and its introduction.
    var after = document.getElementById("copy-panel");
    if (after) c.insertBefore(made.panel, after.nextSibling);
    else { var first = c.firstChild, ref = first; if (first && first.tagName === "H1") { ref = first.nextSibling; if (ref && ref.className && /hint/.test(ref.className)) ref = ref.nextSibling; } c.insertBefore(made.panel, ref); }
    if (!autoDone) { autoDone = true; made.auto(); }
  }

  function start() {
    var s = document.createElement("style"); s.textContent = STYLE; document.head.appendChild(s);
    var c = document.getElementById("controls");
    if (!c) return;
    place();
    if (typeof MutationObserver === "function") new MutationObserver(place).observe(c, { childList: true });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
}());
