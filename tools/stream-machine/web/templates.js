/* Copyright (c) 2026 Jordan Lee (https://ko-fi.com/journeyingjordan). Released under the MIT licence: this notice must be kept in copies and substantial portions of the code. See LICENSE. */
/* Designs to start from. Each is only a design like any other, to change as you like. */
(function () {
  "use strict";
  function box(x, y, w, h, more) { return Object.assign({ x: x, y: y, w: w, h: h }, more || {}); }
  function text(x, y, w, h, words, more) { return box(x, y, w, h, Object.assign({ type: "text", text: words, size: 6 }, more || {})); }
  function panel(x, y, w, h, more) { return box(x, y, w, h, Object.assign({ type: "shape", fill: "#12101ae6", radius: 30, border: 3 }, more || {})); }
  window.StreamTemplates = [
    { name: "Latest follower card", w: 700, h: 220, layers: [panel(2, 5, 96, 90),
      text(5, 14, 90, 28, "Newest friend", { size: 15, color: "#bf94ff" }), text(5, 46, 90, 40, "{latest.follower}", { size: 28, weight: 800 })] },
    { name: "Goal bar", w: 900, h: 200, layers: [panel(1, 4, 98, 92),
      text(4, 10, 92, 34, "Bits goal", { size: 18, align: "left" }), box(4, 52, 92, 34, { type: "bar", value: "{stream.bits}", of: "{goal.bits.target}", label: "{value} of {target}", size: 15, radius: 80 })] },
    { name: "Top cheerers", w: 600, h: 600, layers: [panel(3, 3, 94, 94),
      text(8, 7, 84, 12, "Top cheerers", { size: 8, color: "#bf94ff" }), box(10, 22, 80, 70, { type: "list", source: "topcheers", item: "{name}: {amount}", count: 5, size: 7, empty: "Be the first!" })] },
    { name: "Raid welcome (appears on a raid)", w: 1920, h: 1080, layers: [panel(20, 30, 60, 36, { show: "raid", anim: "pop", seconds: 10 }),
      text(22, 34, 56, 14, "RAID!", { show: "raid", anim: "pop", seconds: 10, size: 11, weight: 900, color: "#bf94ff" }),
      text(22, 50, 56, 12, "{event.name} is here with {event.amount} friends", { show: "raid", anim: "slide-up", seconds: 10, size: 5 })] },
    { name: "Starting soon", w: 1920, h: 1080, layers: [panel(0, 0, 100, 100, { fill: "#12101a", radius: 0, border: 0 }),
      text(10, 28, 80, 18, "Starting soon", { size: 12, weight: 900 }), box(25, 50, 50, 20, { type: "timer", mode: "countdown", minutes: 5, done: "Here we go!", size: 14, color: "#bf94ff" }),
      text(10, 80, 80, 8, "Latest follower: {latest.follower}", { size: 3.5, opacity: 80 })] },
    { name: "Stream ticker", w: 1920, h: 90, layers: [panel(0, 0, 100, 100, { radius: 0, border: 0 }),
      text(1, 10, 32, 80, "Follower: {latest.follower}", { size: 42 }), text(34, 10, 32, 80, "Sub: {latest.sub}", { size: 42 }), text(67, 10, 32, 80, "Cheer: {latest.cheer} {latest.cheer.amount}", { size: 42 })] },
    { name: "Counter", w: 500, h: 200, layers: [panel(2, 5, 96, 90), text(5, 12, 90, 30, "Deaths", { size: 18, color: "#bf94ff" }), text(5, 44, 90, 46, "{counter.deaths}", { size: 36, weight: 900 })] }
  ];
}());
