/* Copyright (c) 2026 Jordan Lee (https://ko-fi.com/journeyingjordan). Released under the MIT licence: this notice must be kept in copies and substantial portions of the code. See LICENSE. */
/* Stream Machine's own colours, at the top of the Themes page: ready made pairs, or any two of the streamer's choosing. */
(function () {
  "use strict";

  window.StreamAppearance = function (ui) {
    var el = ui.el, button = ui.button, api = ui.api;
    var host = el("div", { "class": "card", style: "margin-top:10px" });

    function repaint() {
      var sheet = document.getElementById("appearance");
      if (sheet) sheet.href = "/web/appearance.css?" + Date.now();
    }
    function keep(primary, accent, said) {
      api("appearance", { primary: primary, accent: accent }).then(function (r) { repaint(); draw(r); if (said) ui.toast(said); }).catch(ui.failed);
    }
    function swatch(colour) { return el("span", { style: "display:inline-block;width:14px;height:14px;border-radius:4px;margin-right:4px;vertical-align:-2px;box-shadow:0 0 0 1px rgba(255,255,255,.55);background:" + colour }); }
    function draw(d) {
      host.textContent = "";
      host.appendChild(el("h2", { text: "Stream Machine's colours" }));
      host.appendChild(el("p", { "class": "soft", text: "How this app, its OBS dock and the moderators' page look. Your overlays are not changed; their themes are below." }));
      host.appendChild(el("div", { "class": "row", style: "flex-wrap:wrap" }, d.themes.map(function (t) {
        var one = button("", function () { keep(t.primary, t.accent, t.name + " it is."); });
        one.appendChild(swatch(t.primary)); one.appendChild(swatch(t.accent)); one.appendChild(el("span", { text: t.name }));
        one.setAttribute("aria-pressed", String(t.primary === d.primary && t.accent === d.accent));
        return one;
      })));
      function picker(value, label) { return el("input", { type: "color", value: value, "aria-label": label, style: "width:56px;height:34px;padding:2px;flex:0 0 auto" }); }
      var primary = picker(d.primary, "Primary colour"), accent = picker(d.accent, "Accent colour");
      primary.addEventListener("change", function () { keep(primary.value, accent.value); });
      accent.addEventListener("change", function () { keep(primary.value, accent.value); });
      host.appendChild(el("div", { "class": "row", style: "margin-top:10px;flex-wrap:wrap" }, [
        el("span", { text: "Or your own. Primary" }), primary, el("span", { "class": "soft", text: "buttons and highlights" }),
        el("span", { text: "Accent", style: "margin-left:16px" }), accent, el("span", { "class": "soft", text: "outlines, icons and links" })]));
    }
    api("appearance").then(draw).catch(ui.failed);
    return host;
  };
}());
