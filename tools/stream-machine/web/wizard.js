/* Copyright (c) 2026 Jordan Lee (https://ko-fi.com/journeyingjordan). Released under the MIT licence: this notice must be kept in copies and substantial portions of the code. See LICENSE. */
/* First-time setup: a guide along the top that walks through the app's own pages in order and says which are done. The forms
 * are the ones on those pages, so there is only one of each. */
(function () {
  "use strict";
  var STEPS = [
    { view: "connections", title: "Sign in to Twitch", words: "This is how the overlays and the bot hear your stream. Follow the Twitch card below.", done: function (s) { return s.twitch.signedIn; } },
    { view: "files", title: "Choose where your files live", words: "Pick the folder Stream Machine looks in for sounds, pictures and videos, such as walk-on music. Its folders are made for you.", done: function (s) { return !!(s.assets && s.assets.chosen && s.assets.there); } },
    { view: "add", title: "Add your first overlay", words: "Pick any one. You can add more, or take it away, whenever you like.", done: function (s) { return s.overlays.length > 0; } },
    { view: "obs", title: "Put it in OBS", words: "Connect to OBS and add the browser source from here, or copy an overlay's address into OBS yourself.", done: function (s) { return s.overlays.some(function (o) { return o.open; }); } },
    { view: "songs", title: "Song requests and Spotify", optional: true, words: "Only if you take song requests. Skip it if you do not.", done: function (s) { return s.songs.spotify; } },
    { view: "connections", find: "Ko-fi", title: "Tips", optional: true, words: "Connect whichever of Ko-fi, StreamElements or Streamlabs you take tips through, further down this page.", done: function (s) { return Object.keys(s.tips).some(function (k) { return s.tips[k].set; }); } },
    { view: "ready", title: "Check everything", words: "Anything still needing you is listed here. Run it before any stream." }
  ];

  function wizard(ui) {
    var el = ui.el, button = ui.button, bar = document.getElementById("wizard"), at = -1, drawn = "";
    function draw() {
      if (at < 0) return;
      var s = ui.state(), step = STEPS[at], done = !!(step.done && step.done(s)), key = at + ":" + done;
      if (key === drawn) return;                       // redrawn only when something changes, so a button keeps its focus
      drawn = key;
      bar.textContent = "";
      var dots = el("div", { "class": "row" }, STEPS.map(function (one, i) {
        var ok = one.done && one.done(s);
        return button((ok ? "✓ " : (i + 1) + ". ") + one.title, function () { show(i); }, i === at ? "primary" : "quiet");
      }));
      var last = at === STEPS.length - 1;
      bar.appendChild(el("div", { "class": "card", style: "margin-bottom:14px" }, [dots,
        el("h2", { text: "Setting up, step " + (at + 1) + " of " + STEPS.length + (step.optional ? " (optional)" : "") + ": " + step.title }),
        el("p", { text: done ? "Done. Carry on when you are ready." : step.words }),
        el("div", { "class": "row" }, [at ? button("Back", function () { show(at - 1); }) : null,
          last ? button("Finish", finish, "primary") : button(done ? "Next" : "Skip for now", function () { show(at + 1); }, done ? "primary" : ""),
          last ? null : button("Close the guide", finish, "quiet")])]));
    }
    function show(i) {
      at = i; drawn = "";
      ui.go(STEPS[i].view);
      draw();
      var wanted = STEPS[i].find;
      if (wanted) setTimeout(function () {
        var heading = Array.prototype.filter.call(document.querySelectorAll("#view h2"), function (h) { return h.textContent.indexOf(wanted) !== -1; })[0];
        if (heading) heading.scrollIntoView({ block: "start" });
      }, 400);
    }
    function finish() { at = -1; bar.textContent = ""; ui.api("setup", { done: true }).catch(ui.failed); }
    // Opened again later, it starts at the first thing still to do, or at the beginning when everything has been done.
    return { start: function () {
      var s = ui.state(), waiting = STEPS.map(function (one, i) { return one.done && !one.done(s) ? i : -1; }).filter(function (i) { return i >= 0; });
      show(waiting.length ? waiting[0] : 0);
    }, draw: draw };
  }

  window.StreamWizard = wizard;
}());
