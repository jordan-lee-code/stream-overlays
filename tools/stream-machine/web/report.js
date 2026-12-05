/* Copyright (c) 2026 Jordan Lee (https://ko-fi.com/journeyingjordan). Released under the MIT licence: this notice must be kept in copies and substantial portions of the code. See LICENSE. */
/* The report on a stream: its figures beside the recent average, what stands out, a chart for each thing that was seen, the
 * busiest moments and the people who made them. Each chart shows one thing on one scale, can be pointed at for its figures,
 * and has the same figures as a table. Names are only ever put on the page as text. */
(function () {
  "use strict";
  var SVG = "http://www.w3.org/2000/svg";

  function svg(tag, attrs) {
    var e = document.createElementNS(SVG, tag);
    Object.keys(attrs || {}).forEach(function (k) { e.setAttribute(k, attrs[k]); });
    return e;
  }
  function stamp(minutes) { var h = Math.floor(minutes / 60), m = minutes % 60; return h + ":" + (m < 10 ? "0" : "") + m; }
  // A round number at or above the largest value whose half is round too, since both are written beside a gridline.
  function ceiling(most) {
    for (var p = 1; ; p *= 10) {
      var found = [2, 4, 6, 10].filter(function (k) { return k * p >= most; })[0];
      if (found) return found * p;
    }
  }

  // `name` says what each point is: a time into a stream, or the day of one.
  function chart(ui, what, name, title) {
    var el = ui.el, W = 720, H = 150, L = 46, R = 8, T = 10, B = 20;
    var values = what.values, n = values.length, most = ceiling(Math.max.apply(null, values.map(function (v) { return v || 0; })));
    var step = (W - L - R) / n;
    function x(i) { return L + step * i + step / 2; }
    function y(v) { return T + (H - T - B) * (1 - v / most); }
    var picture = svg("svg", { viewBox: "0 0 " + W + " " + H, "class": "plot", role: "img", "aria-label": what.title + " over the stream. The figures are in the table below." });
    [0, 0.5, 1].forEach(function (f) {
      picture.appendChild(svg("line", { x1: L, x2: W - R, y1: y(most * f), y2: y(most * f), "class": "grid" }));
      var label = svg("text", { x: L - 6, y: y(most * f) + 4, "text-anchor": "end" });
      label.textContent = Math.round(most * f).toLocaleString();
      picture.appendChild(label);
    });
    [0, Math.floor((n - 1) / 2), n - 1].filter(function (v, i, all) { return all.indexOf(v) === i; }).forEach(function (i) {
      var label = svg("text", { x: x(i), y: H - 5, "text-anchor": i === 0 && n > 1 ? "start" : i === n - 1 && n > 1 ? "end" : "middle" });
      label.textContent = name(i);
      picture.appendChild(label);
    });
    if (what.form === "line") {
      var path = "", drawing = false;
      values.forEach(function (v, i) { if (v === null) { drawing = false; return; } path += (drawing ? "L" : "M") + x(i) + " " + y(v) + " "; drawing = true; });
      picture.appendChild(svg("path", { d: path, "class": "line" }));
      values.forEach(function (v, i) { if (v !== null && n < 3) picture.appendChild(svg("circle", { cx: x(i), cy: y(v), r: 4, "class": "mark" })); });
    } else {
      var wide = Math.max(1, Math.min(24, step - 2));
      values.forEach(function (v, i) {
        if (!v) return;
        var left = x(i) - wide / 2, top = Math.min(y(v), y(0) - 1), r = Math.min(4, wide / 2, y(0) - top);
        picture.appendChild(svg("path", { "class": "mark", d: "M" + left + " " + y(0) + "V" + (top + r) + "Q" + left + " " + top + " " + (left + r) + " " + top + "H" + (left + wide - r) + "Q" + (left + wide) + " " + top + " " + (left + wide) + " " + (top + r) + "V" + y(0) + "Z" }));
      });
    }
    var hair = svg("line", { y1: T, y2: H - B, "class": "hair", visibility: "hidden" }), tip = el("div", { "class": "tip", hidden: "hidden" });
    picture.appendChild(hair);
    values.forEach(function (v, i) {
      var zone = svg("rect", { x: L + step * i, y: T, width: step, height: H - T - B, fill: "transparent", tabindex: "0" });
      function on() {
        hair.setAttribute("x1", x(i)); hair.setAttribute("x2", x(i)); hair.setAttribute("visibility", "visible");
        tip.textContent = name(i, true) + ": " + (v === null ? "not seen" : v.toLocaleString());
        tip.hidden = false; tip.style.left = Math.min(85, Math.max(5, x(i) / W * 100)) + "%";
      }
      function off() { hair.setAttribute("visibility", "hidden"); tip.hidden = true; }
      zone.addEventListener("mouseenter", on); zone.addEventListener("focus", on);
      zone.addEventListener("mouseleave", off); zone.addEventListener("blur", off);
      picture.appendChild(zone);
    });
    return el("div", { "class": "card chart", style: "margin-top:12px" }, [el("h2", { text: title || what.title }),
      el("div", { "class": "frame" }, [picture, tip])]);
  }

  // The span chosen is remembered by the browser, for the next look and the next report.
  function remembered(key, usual) { try { return window.localStorage.getItem(key) || usual; } catch (e) { return usual; } }
  function remember(key, value) { try { window.localStorage.setItem(key, value); } catch (e) { /* it is only a convenience */ } }
  function spans(ui, windows, chosen, label, change) {
    var pick = ui.el("select", { "aria-label": label }, windows.map(function (w) { return ui.el("option", { value: w.key, text: w.label, selected: w.key === chosen }); }));
    pick.addEventListener("change", function () { change(pick.value); });
    return ui.el("label", { "class": "row" }, [ui.el("span", { text: label }), pick]);
  }
  function against(ui, value, was, words) {
    if (was === null || was === undefined) return "";
    if (value === was) return "same as " + words;
    return (value > was ? "▲ " : "▼ ") + words + " " + was.toLocaleString();
  }
  function day(seconds, long) { return new Date(seconds * 1000).toLocaleDateString(undefined, long ? { weekday: "short", day: "numeric", month: "short" } : { day: "numeric", month: "short" }); }

  function trends(ui, host) {
    var el = ui.el;
    function load(key) {
      ui.api("history/trends", { window: key }).then(function (d) {
        var t = d.found;
        host.textContent = "";
        host.appendChild(spans(ui, t.windows, t.window, "Averages over", function (v) { remember("sm-trend", v); load(v); }));
        if (!t.streams) { host.appendChild(el("p", { "class": "soft", text: "No finished streams in " + t.words + "." })); return; }
        host.appendChild(el("p", { "class": "soft", text: t.streams + " stream" + (t.streams === 1 ? "" : "s") + ", " + t.hours + " hours live. Each figure is the average for one stream." + (t.previous >= 2 ? " \"Before\" is the " + t.previous + " in the same span before this one." : "") }));
        host.appendChild(el("div", { "class": "tiles" }, t.measures.map(function (m) {
          var under = [against(ui, m.average, m.before, "before"), m.total !== null ? m.total.toLocaleString() + " in all" : "", m.from < t.streams ? "seen in " + m.from : ""].filter(Boolean).join(" · ");
          return el("div", { "class": "card tile" }, [el("span", { "class": "soft", text: m.label }), el("strong", { text: m.average.toLocaleString() }), el("span", { "class": "soft", text: under })]);
        })));
        if (!t.charts.length) return;
        function name(i, long) { return day(t.starts[i], long); }
        var show = el("select", { "aria-label": "Chart" }, t.charts.map(function (c) { return el("option", { value: c.key, text: c.title }); }));
        var drawn = el("div");
        function pick() {
          var c = t.charts.filter(function (x) { return x.key === show.value; })[0] || t.charts[0];
          remember("sm-trend-chart", c.key);
          drawn.textContent = "";
          drawn.appendChild(chart(ui, c, name, c.title + ", stream by stream"));
        }
        show.value = remembered("sm-trend-chart", t.charts[0].key);
        if (!show.value) show.value = t.charts[0].key;
        show.addEventListener("change", pick);
        host.appendChild(el("label", { "class": "row" }, [el("span", { text: "Chart" }), show]));
        host.appendChild(drawn);
        pick();
        host.appendChild(el("details", { style: "margin-top:12px" }, [el("summary", { text: "Stream by stream, as a table" }),
          el("table", {}, [el("tr", {}, [el("th", { text: "Stream" })].concat(t.charts.map(function (c) { return el("th", { text: c.title }); })))].concat(
            t.starts.map(function (_, i) { return el("tr", {}, [el("td", { text: name(i, true) })].concat(t.charts.map(function (c) { return el("td", { text: c.values[i] === null ? "" : c.values[i] }); }))); })))]));
      }).catch(function (e) { if (key !== "n5") { remember("sm-trend", "n5"); load("n5"); } else host.textContent = e.message; });
    }
    load(remembered("sm-trend", "n10"));
  }

  function draw(ui, r) {
    var el = ui.el, view = ui.view;
    view.textContent = "";
    view.appendChild(el("div", { "class": "row" }, [ui.button("All streams", function () { ui.go("streams"); }), el("span", { "class": "grow" }),
      ui.button("Download as a spreadsheet", function () {
        ui.api("history/sheet", { index: r.index }).then(function (d) { ui.save("stream-" + new Date(r.started * 1000).toISOString().slice(0, 10) + ".csv", new Blob([d.csv], { type: "text/csv" })); }).catch(ui.failed);
      })]));
    view.appendChild(el("h2", { text: (r.ended ? "Stream on " : "This stream, so far: ") + new Date(r.started * 1000).toLocaleString(), style: "margin-top:12px" }));
    view.appendChild(el("p", { "class": "soft", text: [r.length + " live", r.category, r.title].filter(Boolean).join(" · ") }));
    view.appendChild(spans(ui, r.windows, r.compare, "Compare with the average of", function (v) { remember("sm-compare", v); show(ui, r.id, v); }));
    view.appendChild(el("div", { "class": "tiles", style: "margin-top:8px" }, r.measures.map(function (m) {
      var more = m.usual === m.value ? "same as usual" : against(ui, m.value, m.usual, "usually");
      return el("div", { "class": "card tile" }, [el("span", { "class": "soft", text: m.label }), el("strong", { text: m.value.toLocaleString() }), el("span", { "class": "soft", text: more })]);
    })));
    var tips = Object.keys(r.tips).map(function (c) { return r.tips[c] + " " + c; }).join(", ");
    view.appendChild(el("p", { "class": "soft", text: [r.gifted + " of the subs were gifts", r.raiders + " viewers came in raids", r.redemptions + " redemptions", tips ? "tips: " + tips : ""].filter(Boolean).join(" · ") + (r.compared >= 2 ? " · \"Usually\" is the average of " + r.compared + " streams before this one." : " · Fewer than two earlier streams fall in that span, so there is nothing to compare with.") }));
    if (r.notes.length) view.appendChild(el("div", { "class": "card" }, [el("h2", { text: "What stands out" }), el("ul", {}, r.notes.map(function (n) { return el("li", { text: n }); }))]));
    r.charts.forEach(function (c) {
      view.appendChild(chart(ui, c, function (i, long) { return stamp(i * r.bucket) + (long ? " in" : ""); },
        c.title + (c.form === "line" ? "" : ", every " + (r.bucket === 1 ? "minute" : r.bucket + " minutes"))));
    });
    if (r.moments.length) view.appendChild(el("div", { "class": "card", style: "margin-top:12px" }, [el("h2", { text: "Busiest moments, worth a look for clips" }),
      el("table", {}, r.moments.map(function (m) { return el("tr", {}, [el("td", { text: m.at + " in" }), el("td", { text: m.messages + " messages in " + m.minutes + " min" }), el("td", { "class": "soft", text: m.happened })]); }))]));
    var lists = [["gift", "Top gifters"], ["bits", "Top cheerers"], ["tip", "Top tippers"], ["chat", "Most talkative"]].filter(function (k) { return r.top[k[0]]; });
    if (lists.length) view.appendChild(el("div", { "class": "cards", style: "margin-top:12px" }, lists.map(function (k) {
      return el("div", { "class": "card" }, [el("h2", { text: k[1] }), el("table", {}, r.top[k[0]].map(function (x) { return el("tr", {}, [el("td", { text: x[0] }), el("td", { text: x[1].toLocaleString() })]); }))]);
    })));
    if (r.charts.length) view.appendChild(el("details", { style: "margin-top:12px" }, [el("summary", { text: "The charts as a table" }),
      el("table", {}, [el("tr", {}, [el("th", { text: "Time in" })].concat(r.charts.map(function (c) { return el("th", { text: c.title }); })))].concat(
        r.charts[0].values.map(function (_, i) { return el("tr", {}, [el("td", { text: stamp(i * r.bucket) })].concat(r.charts.map(function (c) { return el("td", { text: c.values[i] === null ? "" : c.values[i] }); }))); })))]));
  }

  function show(ui, id, compare) {
    var sent = { compare: compare || remembered("sm-compare", "n5") };
    if (id) sent.id = id;
    ui.api("history/report", sent).then(function (d) {
      if (!ui.view.isConnected) return;
      draw(ui, d.found); ui.load();
    }).catch(function (e) { ui.view.textContent = e.message; });
  }

  window.StreamViews.report = function (ui) { show(ui, ui.wanted()); };
  window.StreamTrends = trends;
}());
