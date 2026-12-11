/* Local dev harness for the Giveaway Wheel widget.
 *
 * It stands in for StreamElements and for your service: a pretend service answers the widget's
 * requests, so the exact widget files in ../widget can be tried in a plain browser with nothing
 * hosted. Serve the project root over http (e.g. `python3 -m http.server`) and open /dev/. */
(function () {
  "use strict";

  var PRETEND = "https://pretend-service.invalid";
  var drawId = 0, noticeId = 0, last = null, down = false;
  var service = { now: 0, open: true, locked: false, join: "!enter", checking: 0, entries: [], draw: null, replay: null, notice: null };
  window.XMLHttpRequest = function () {
    this.open = function () {};
    this.send = function () {
      var xhr = this;
      setTimeout(function () {
        xhr.status = down ? 0 : 200;
        xhr.responseText = down ? "" : JSON.stringify(service);
        xhr.onloadend();
      }, 100);
    };
  };

  var fieldData = {};
  var fieldDefs = {};

  function loadScript(src) {
    return new Promise(function (resolve, reject) {
      var s = document.createElement("script");
      s.src = src;
      s.onload = resolve;
      s.onerror = reject;
      document.body.appendChild(s);
    });
  }

  function buildFieldData(defs) {
    var out = {};
    Object.keys(defs).forEach(function (k) {
      if (defs[k] && defs[k].type !== "button") out[k] = defs[k].value;
    });
    return out;
  }

  function dispatchLoad() {
    var shown = {};
    Object.keys(fieldData).forEach(function (k) { shown[k] = fieldData[k]; });
    if (!shown.serverUrl) shown.serverUrl = PRETEND;
    window.dispatchEvent(new CustomEvent("onWidgetLoad", { detail: { fieldData: shown } }));
    syncLook();
  }

  // ---- Look and export: switch style presets quickly, and carry the settings to StreamElements ----
  // StreamElements takes each setting's starting value from `value` in fields.json, so the
  // export is fields.json with the current values filled in. Pasted into the Fields tab of a
  // new widget, it starts out looking the way it does here. (A widget that already has saved
  // settings keeps them, so use a new copy of the widget, or set the values by hand.)
  function exportText() {
    var out = {};
    Object.keys(fieldDefs).forEach(function (k) {
      var d = JSON.parse(JSON.stringify(fieldDefs[k]));
      // Test beeps are made up by this page, so a sound keeps its own default.
      if (d.type !== "button" && d.type !== "sound-input" && fieldData.hasOwnProperty(k)) d.value = fieldData[k];
      out[k] = d;
    });
    return JSON.stringify(out, null, 2) + "\n";
  }
  // The copy panel (copy-panel.js) reads the settings as they are configured here through this.
  window.__exportFields = exportText;
  // The design panel (design-panel.js) applies a saved design through this: only settings this overlay has, never a button.
  window.__importFields = function (values) {
    var n = 0;
    Object.keys(values || {}).forEach(function (k) {
      var d = fieldDefs[k];
      if (!d || d.type === "button" || d.type === "sound-input") return;
      fieldData[k] = values[k]; n++;
    });
    rebuildSettings();
    dispatchLoad()
    return n;
  };
  function syncLook() {
    var sel = document.getElementById("look-preset");
    if (sel && fieldData.themePreset !== undefined) sel.value = fieldData.themePreset;
    var box = document.getElementById("export-text");
    if (box) box.value = exportText();
  }
  function rebuildSettings() {
    var host = document.getElementById("all-settings");
    var open = [];
    Array.prototype.forEach.call(host.querySelectorAll("details"), function (d) {
      if (d.open) open.push(d.querySelector("summary").textContent);
    });
    host.innerHTML = "";
    buildSettings(host);
    Array.prototype.forEach.call(host.querySelectorAll("details"), function (d) {
      if (open.indexOf(d.querySelector("summary").textContent) !== -1) d.open = true;
    });
  }
  function buildLook(host) {
    var def = fieldDefs.themePreset;
    host.innerHTML =
      (def ? '<div class="row"><label for="look-preset">Style preset</label> <select id="look-preset"></select></div>' +
        '<p class="hint">The same twenty-two presets are in every overlay in this set. Custom uses the colour settings below.</p>' : '') +
      '<div class="row"><button id="export-download">Download fields.json</button>' +
      '<button id="export-copy" class="alt">Copy fields.json</button></div>' +
      '<p class="hint">Your current settings as a fields.json for StreamElements. Paste it into the Fields tab of a new custom widget and it starts out as you see it here.</p>' +
      '<p id="export-msg" class="hint"></p>' +
      '<details><summary>Show the JSON</summary><textarea id="export-text" readonly style="width:100%;height:110px;font-size:11px"></textarea></details>';
    var sel = document.getElementById("look-preset");
    if (sel) {
      Object.keys(def.options || {}).forEach(function (k) {
        var o = document.createElement("option"); o.value = k; o.textContent = def.options[k]; sel.appendChild(o);
      });
      sel.onchange = function () { fieldData.themePreset = sel.value; rebuildSettings(); dispatchLoad(); };
    }
    function say(t) { document.getElementById("export-msg").textContent = t; }
    document.getElementById("export-download").onclick = function () {
      var a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([exportText()], { type: "application/json" }));
      a.download = "fields.json";
      document.body.appendChild(a); a.click(); document.body.removeChild(a);
      say("Downloaded fields.json.");
    };
    document.getElementById("export-copy").onclick = function () {
      var text = exportText();
      var fallback = function () {
        var box = document.getElementById("export-text");
        box.value = text; box.select();
        try { document.execCommand("copy"); say("Copied fields.json."); } catch (e) { say("Select the JSON below and copy it."); }
      };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(function () { say("Copied fields.json."); }, fallback);
      } else fallback();
    };
    syncLook();
  }


  function sendButton(field) {
    window.dispatchEvent(new CustomEvent("onEventReceived", {
      detail: { listener: "widget-button", event: { field: field } }
    }));
  }

  var NAMES = ["GenerousViewer", "Marigold", "Sunny", "Pebble", "Clover", "Hazel", "Cosmo",
    "Juniper", "Saffron", "Bramble", "Poppy", "Indigo", "Fern", "Maple", "Wren",
    "Otter", "Dewdrop", "Basil", "Coral", "Sage", "Briar", "Tansy"];

  function say(text) { service.notice = { id: ++noticeId, text: text, at: Date.now() }; }
  function addPeople(n, slow) {
    for (var i = 0; i < n; i++) {
      var name = NAMES[Math.floor(Math.random() * NAMES.length)] + Math.floor(Math.random() * 900 + 10);
      var entry = { id: name + "-" + Math.random(), name: name, color: "", weight: 1 };
      if (!slow) { service.entries = service.entries.concat([entry]); continue; }
      service.checking++;
      (function (e, wait) {
        setTimeout(function () {
          if (!service.checking) return;
          service.checking--;
          service.entries = service.entries.concat([e]);
        }, wait);
      })(entry, 3000 + i * 1500);
    }
  }
  function drawSome(count) {
    if (service.locked) { say("The wheel is locked. Type !giveaway unlock first"); return; }
    if (service.checking) { say("Can't spin yet, still checking " + service.checking); return; }
    var left = service.entries.slice(), rounds = [];
    if (!left.length) { say("There is nobody on the wheel yet"); return; }
    for (var i = 0; i < count && left.length; i++) {
      var winner = left[Math.floor(Math.random() * left.length)];
      rounds.push({ pool: left.slice(), winner: winner.id });
      left.splice(left.indexOf(winner), 1);
    }
    last = rounds[rounds.length - 1];
    service.draw = { id: ++drawId, at: Date.now(), rounds: rounds };
    service.entries = left;
  }

  // A short sine beep as a data: URL, so a sound field can be filled in locally
  // without any audio file. Each sound gets its own pitch to tell them apart.
  var BEEP_HZ = { enterSound: 784, tickSound: 1319, winSound: 1047 };
  function makeBeep(hz) {
    var rate = 22050, ms = 260, n = Math.round(rate * ms / 1000);
    var buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf);
    var w = function (o, str) { for (var i = 0; i < str.length; i++) v.setUint8(o + i, str.charCodeAt(i)); };
    w(0, "RIFF"); v.setUint32(4, 36 + n * 2, true); w(8, "WAVE"); w(12, "fmt ");
    v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true);
    v.setUint16(34, 16, true); w(36, "data"); v.setUint32(40, n * 2, true);
    for (var i = 0; i < n; i++) {
      var fade = Math.min(1, i / 400, (n - i) / 2500);
      v.setInt16(44 + i * 2, Math.round(Math.sin(2 * Math.PI * hz * i / rate) * 12000 * fade), true);
    }
    var bin = "", bytes = new Uint8Array(buf);
    for (var j = 0; j < bytes.length; j++) bin += String.fromCharCode(bytes[j]);
    return "data:audio/wav;base64," + btoa(bin);
  }

  // One control per field in fields.json, grouped as StreamElements groups them, so
  // every customisation can be tried here before it is relied on. Changing a value
  // re-applies the widget; a button sends the same widget-button event StreamElements does.
  function buildSettings(host) {
    var groups = {};
    var order = [];
    Object.keys(fieldDefs).forEach(function (key) {
      var def = fieldDefs[key];
      var g = def.group || "Other";
      if (!groups[g]) { groups[g] = []; order.push(g); }
      groups[g].push(key);
    });

    order.forEach(function (g) {
      var box = document.createElement("details");
      var sum = document.createElement("summary");
      sum.textContent = g;
      box.appendChild(sum);

      groups[g].forEach(function (key) {
        var def = fieldDefs[key];
        var row = document.createElement("div");
        row.className = "field";
        var label = document.createElement("label");
        label.textContent = def.label || key;
        var input;
        // The current value, not the default, so the panel can be rebuilt after a preset switch.
        var cur = fieldData.hasOwnProperty(key) ? fieldData[key] : def.value;

        if (def.type === "button") {
          input = document.createElement("button");
          input.className = "alt";
          input.textContent = def.value || key;
          input.onclick = function () { sendButton(key); };
          row.appendChild(label);
          row.appendChild(input);
          box.appendChild(row);
          return;
        }

        if (def.type === "dropdown") {
          input = document.createElement("select");
          Object.keys(def.options || {}).forEach(function (k) {
            var o = document.createElement("option");
            o.value = k; o.textContent = def.options[k];
            input.appendChild(o);
          });
          input.value = cur;
        } else if (def.type === "checkbox") {
          input = document.createElement("input");
          input.type = "checkbox";
          input.checked = !!cur;
        } else if (def.type === "sound-input") {
          // No file upload here: paste a URL, or use a generated test beep so the
          // sounds can be tried with nothing to hand.
          input = document.createElement("input");
          input.type = "text";
          input.value = cur || "";
          input.placeholder = "paste a sound URL";
          var beep = document.createElement("button");
          beep.className = "alt";
          beep.textContent = "Use a test beep";
          beep.onclick = function () {
            input.value = makeBeep(BEEP_HZ[key] || 800);
            fieldData[key] = input.value;
            dispatchLoad();
          };
          row.appendChild(label);
          row.appendChild(input);
          row.appendChild(beep);
          input.onchange = function () { fieldData[key] = input.value; dispatchLoad(); };
          box.appendChild(row);
          return;
        } else if (def.type === "colorpicker") {
          input = document.createElement("input");
          input.type = "color";
          input.value = String(cur).toLowerCase();
        } else if (def.type === "number") {
          input = document.createElement("input");
          input.type = "number";
          ["min", "max", "step"].forEach(function (a) { if (def[a] !== undefined) input[a] = def[a]; });
          input.value = cur;
        } else {
          input = document.createElement("input");
          input.type = "text";
          input.value = cur;
        }

        input.onchange = function () {
          if (def.type === "checkbox") fieldData[key] = input.checked;
          else if (def.type === "number") fieldData[key] = input.value === "" ? cur : parseFloat(input.value);
          else fieldData[key] = input.value;
          dispatchLoad();
        };

        if (def.type === "checkbox") { row.className += " check"; row.appendChild(input); row.appendChild(label); }
        else { row.appendChild(label); row.appendChild(input); }
        box.appendChild(row);
      });

      host.appendChild(box);
    });
  }

  // ---- controls UI ----
  function buildControls() {
    var c = document.getElementById("controls");
    c.innerHTML =
      '<h1>Giveaway Wheel Overlay</h1>' +
      '<p class="hint">A pretend service stands in for yours here, so nothing needs hosting. On stream, your service reads chat, checks who may enter and picks the winners.</p>' +
      '<h2>Look and export</h2>' +
      '<div id="look-panel"></div>' +
      '<h2>People joining</h2>' +
      '<div class="row">' +
        '<button class="alt" data-add="1">+1</button>' +
        '<button class="alt" data-add="5">+5</button>' +
        '<button class="alt" data-add="20">+20</button>' +
        '<button class="alt" id="slow">+5 being checked</button>' +
      '</div>' +
      '<h2>Draw</h2>' +
      '<div class="row">' +
        '<button id="draw1" class="go">!giveaway spin</button>' +
        '<button id="draw3" class="go">!giveaway spin 3</button>' +
        '<button id="again" class="alt">!giveaway show winner</button>' +
      '</div>' +
      '<div class="row">' +
        '<button id="toggle" class="alt">Open or close entries</button>' +
        '<button id="lock" class="alt">Lock or unlock the wheel</button>' +
        '<button id="clear" class="alt">!giveaway clear</button>' +
      '</div>' +
      '<h2>When something is wrong</h2>' +
      '<div class="row"><label><input type="checkbox" id="down"> the service can\'t be reached</label></div>' +

      '<div class="divider"></div>' +
      '<h2>Every setting (re-applies on change)</h2>' +
      '<p class="hint">Generated from <code>fields.json</code>, so it is exactly what StreamElements will offer. Buttons here are the Manual controls.</p>' +
      '<div id="all-settings"></div>';

    c.querySelectorAll("[data-add]").forEach(function (b) {
      b.onclick = function () { addPeople(parseInt(b.getAttribute("data-add"), 10)); };
    });
    document.getElementById("slow").onclick = function () { addPeople(5, true); };
    document.getElementById("draw1").onclick = function () { drawSome(1); };
    document.getElementById("draw3").onclick = function () { drawSome(3); };
    document.getElementById("again").onclick = function () {
      if (last) service.replay = { id: ((service.replay && service.replay.id) || 0) + 1, winner: last };
    };
    document.getElementById("toggle").onclick = function () { service.open = !service.open; };
    document.getElementById("lock").onclick = function () { service.locked = !service.locked; say(service.locked ? "The wheel is locked" : "The wheel is unlocked"); };
    document.getElementById("clear").onclick = function () { service.entries = []; service.checking = 0; };
    document.getElementById("down").onchange = function () { down = this.checked; };

    buildSettings(document.getElementById("all-settings"));
    buildLook(document.getElementById("look-panel"));
  }


  // ---- boot ----
  Promise.all([
    fetch("../widget/widget.html", { cache: "no-cache" }).then(function (r) { return r.text(); }),
    fetch("../widget/fields.json", { cache: "no-cache" }).then(function (r) { return r.json(); })
  ]).then(function (res) {
    document.getElementById("stage").innerHTML = res[0];
    fieldDefs = res[1];
    fieldData = buildFieldData(fieldDefs);
    return loadScript("../widget/widget.js?v=" + Date.now());
  }).then(function () {
    buildControls();
    dispatchLoad();
  }).catch(function (err) {
    document.getElementById("controls").innerHTML =
      '<p style="color:#b00">Failed to load widget files. Serve the project root over http ' +
      'and open /dev/ (not file://). ' + String(err) + '</p>';
  });
})();
