/* Copyright (c) 2026 Jordan Lee (https://ko-fi.com/journeyingjordan). Released under the MIT licence: this notice must be kept in copies and substantial portions of the code. See LICENSE. */
/* The Files page, where the one folder for sounds, pictures and videos is chosen, and the picker that offers what is in it
 * wherever a file is wanted. */
(function () {
  "use strict";

  // A list of what is in the files folder, over the page, to pick from. `kind` is "sound", "picture" or "any".
  function picker(ui, kind, purpose, picked) {
    var el = ui.el, button = ui.button;
    var find = el("input", { type: "search", placeholder: "Find a file", "aria-label": "Find a file", "class": "grow" }), list = el("div", { "class": "picker-list" });
    var box = el("div", { "class": "picker card", role: "dialog", "aria-modal": "true", "aria-label": "Choose from your files" }, [
      el("div", { "class": "row" }, [el("h2", { "class": "grow", text: "Your files" }), button("Close", close)]),
      el("div", { "class": "row" }, [find]), list]);
    var shade = el("div", { "class": "shade" }, [box]), files = null, heard = null;
    function close() { if (heard) heard.pause(); shade.remove(); document.removeEventListener("keydown", key); }
    function key(e) { if (e.key === "Escape") close(); }
    function draw() {
      list.textContent = "";
      var term = find.value.trim().toLowerCase(), folder = null;
      var shown = files.filter(function (f) { return !term || (f.folder + " " + f.name).toLowerCase().indexOf(term) !== -1; }).slice(0, 300);
      shown.forEach(function (f) {
        if (f.folder !== folder) { folder = f.folder; list.appendChild(el("h3", { text: folder || "At the top" })); }
        var sound = /\.(mp3|wav|ogg|m4a)$/i.test(f.name);
        list.appendChild(el("div", { "class": "row" }, [el("span", { "class": "grow", text: f.name }),
          sound ? button("Hear it", function () { if (heard) heard.pause(); heard = new Audio(f.url); heard.play().catch(function () { ui.toast("That could not be played.", true); }); }) : null,
          ui.state().remote ? null : button("Edit", function () { if (heard) heard.pause(); window.StreamNaming.edit(ui, f.url, load); }),
          button("Use this", function () { picked(f.url); close(); }, "primary")]));
      });
      if (!shown.length) list.appendChild(el("p", { "class": "soft", text: files.length ? "Nothing by that name." : "Nothing in your files folder yet. Add a file here, or drop some into the folder: see the Files page." }));
    }
    find.addEventListener("input", function () { if (files) draw(); });
    shade.addEventListener("click", function (e) { if (e.target === shade) close(); });
    document.addEventListener("keydown", key);
    document.body.appendChild(shade);
    function load() { return ui.api("assets?kind=" + kind + "&for=" + encodeURIComponent(purpose || "")).then(function (d) { files = d.files; draw(); }).catch(function (e) { close(); ui.failed(e); }); }
    load().then(function () { find.focus(); });
  }

  function page(ui) {
    var el = ui.el, button = ui.button, api = ui.api, view = ui.view;
    function card(title, kids) { return el("div", { "class": "card", style: "margin-top:12px" }, [el("h2", { text: title })].concat(kids)); }
    function soft(text) { return el("p", { "class": "soft", text: text }); }
    function row(kids) { return el("div", { "class": "row", style: "margin-top:6px" }, kids); }
    view.appendChild(el("h2", { text: "Files" }));
    view.appendChild(soft("One folder for your sounds, pictures and videos, kept in order for you. It is where the app looks whenever a file is wanted."));
    var host = el("div");
    view.appendChild(host);
    var mine = el("div"), find = el("input", { type: "search", placeholder: "Find a file", "aria-label": "Find a file", "class": "grow" }), rows = el("div"), every = [];
    mine.appendChild(el("div", { "class": "row" }, [find]));
    mine.appendChild(rows);
    function shown() {
      rows.textContent = "";
      var term = find.value.trim().toLowerCase(), folder = null;
      var found = every.filter(function (f) { return !term || (f.folder + " " + f.name).toLowerCase().indexOf(term) !== -1; }).slice(0, 300);
      found.forEach(function (f) {
        if (f.folder !== folder) { folder = f.folder; rows.appendChild(el("h3", { text: folder || "At the top" })); }
        rows.appendChild(row([el("span", { "class": "grow", text: f.name }),
          ui.state().remote ? null : button("Edit", function () { window.StreamNaming.edit(ui, f.url, list); })]));
      });
      if (!found.length) rows.appendChild(soft(every.length ? "Nothing by that name." : "Nothing in your files folder yet."));
    }
    function list() { api("assets?kind=any&for=").then(function (d) { every = d.files; shown(); }).catch(ui.failed); }
    find.addEventListener("input", shown);

    function draw(d) {
      host.textContent = "";
      var path = el("input", { type: "text", "class": "grow", value: d.chosen ? d.folder : d.suggested, "aria-label": "The folder for your files" });
      var bring = el("input", { type: "checkbox", checked: true }), browser = el("div");
      function browse(at) {
        api("folders?path=" + encodeURIComponent(at)).then(function (f) {
          browser.textContent = "";
          var join = function (name) { return f.path.replace(/[\\/]$/, "") + f.separator + name; };
          path.value = f.path;
          browser.appendChild(row([el("strong", { "class": "grow", text: f.path }), f.parent ? button("Up a folder", function () { browse(f.parent); }) : null, button("Close", function () { browser.textContent = ""; })]));
          var inside = el("div", { "class": "picker-list" });
          f.folders.forEach(function (name) { inside.appendChild(row([el("span", { "class": "grow", text: name }), button("Open", function () { browse(join(name)); })])); });
          if (!f.folders.length) inside.appendChild(soft("No folders in here."));
          browser.appendChild(inside);
          var fresh = el("input", { type: "text", value: "Stream Machine", "aria-label": "A new folder in here", style: "width:200px" });
          browser.appendChild(row([el("span", { text: "Or make a new one in here" }), fresh, button("Use that name", function () { if (fresh.value.trim()) { path.value = join(fresh.value.trim()); browser.textContent = ""; } })]));
        }).catch(ui.failed);
      }
      function use(where) {
        api("assets/folder", { path: where, bring: bring.checked }).then(function (r) { ui.toast(r.copied ? "Ready, with " + r.copied + (r.copied === 1 ? " file" : " files") + " copied across." : "Ready."); draw(r); return ui.load(); }).catch(ui.failed);
      }
      host.appendChild(card("Where your files live", [
        el("p", { style: "font-weight:700", text: d.folder }),
        d.there ? soft(d.chosen ? "This is the folder you chose." : "This is the usual place, inside the app's own data. You can choose one that is easier to get to.") : el("p", { style: "color:var(--bad)", text: "That folder is not there. If it is on a drive, plug it back in, or choose another below." }),
        ui.state().remote ? soft("Only the streamer can choose the folder.") : el("div", {}, [
          row([path, button("Browse", function () { browse(path.value); })]), browser,
          el("label", { "class": "row", style: "margin-top:6px" }, [bring, el("span", { text: "Copy the files I already have into it" })]),
          row([button("Use this folder", function () { use(path.value); }, "primary"), d.chosen ? button("Go back to the usual place", function () { use(""); }) : null,
            d.there ? button("Open it", function () { api("assets/open", {}).catch(ui.failed); }) : null])])]));
      host.appendChild(card("What goes where", [
        soft("Sounds: sounds for chat commands. Pictures and Videos: anything to use anywhere. Walk-ons: a folder for each person, named after them. Rewards: what channel point rewards play and show. Bit alerts: the videos that play for amounts of bits. Overlays: a folder for each overlay you have given a file."),
        soft("Folders are made as they are needed. Drop files into them yourself, or add them from any page, and pick them with My files.")]));
      host.appendChild(card("In it now", [mine]));
      list();
    }
    api("assets/folder").then(draw).catch(ui.failed);
  }

  window.StreamFiles = { picker: picker };
  window.StreamViews = window.StreamViews || {};
  window.StreamViews.files = page;
}());
