/* Copyright (c) 2026 Jordan Lee (https://ko-fi.com/journeyingjordan). Released under the MIT licence: this notice must be kept in copies and substantial portions of the code. See LICENSE. */
/* The pretend buttons under each overlay's preview: only things that overlay reacts to, with its own commands. They follow the
 * overlays' dev pages. A command word changed in the settings is used in place of the usual one.
 *
 * Each button is a list of steps: a chat message, an event, a press of one of the overlay's buttons, a change to a stand-in
 * (see pretend.js), or a setting tried in the preview only. */
(function () {
  "use strict";
  var NAMES = ["Alice", "Bea", "Cass", "Dev", "Eli", "Fern", "Gus", "Hana"], turn = 0;
  function who() { return NAMES[turn++ % NAMES.length]; }
  var said = 0;

  // ---- steps -----------------------------------------------------------------------------------------------------------
  function message(text, as, nick, more) {
    return function (to, fields) {
      var name = nick || (as === "viewer" ? who() : as === "mod" ? "Marlow" : "Streamer");
      var data = { text: text.replace(/\{cmd:([a-zA-Z]+)\|([^}]*)\}/g, function (_, key, usual) { return String(fields[key] || usual).split(",")[0].trim(); }),
        nick: name.toLowerCase(), displayName: name, userId: "u-" + name.toLowerCase(), msgId: "preview-" + (++said), emotes: [], tags: { mod: as === "viewer" ? "0" : "1" },
        badges: as === "viewer" ? [] : [{ type: as === "mod" ? "moderator" : "broadcaster", version: "1", url: "" }] };
      Object.keys(more || {}).forEach(function (k) { data[k] = more[k]; });
      to.event("message", { data: data });
    };
  }
  function chat(text, as, nick) { return message(text, as || "broadcaster", nick); }
  function event(listener, make) { return function (to, fields) { to.event(listener, make(fields)); }; }
  function sub(extra) {
    return event("subscriber-latest", function () { var e = { type: "subscriber", name: who(), amount: 1, tier: "1000", gifted: false }; Object.keys(extra || {}).forEach(function (k) { e[k] = extra[k]; }); return e; });
  }
  function gift() { return event("subscriber-latest", function () { var g = who(); return { type: "subscriber", name: who(), sender: g, amount: 1, tier: "1000", gifted: true }; }); }
  function bomb(n) {
    return function (to) {
      var g = who();
      to.event("subscriber-latest", { type: "subscriber", name: g, sender: g, amount: n, tier: "1000", gifted: true, bulkGifted: true });
      for (var i = 0; i < n; i++) to.event("subscriber-latest", { type: "subscriber", name: "Recipient" + i, sender: g, amount: 170, tier: "1000", gifted: true, isCommunityGift: true });
    };
  }
  function bits(n, words) { return event("cheer-latest", function () { return { type: "cheer", name: who(), amount: n, message: words || "" }; }); }
  function tip(n) { return event("tip-latest", function () { return { type: "tip", name: who(), amount: n, currency: "GBP", message: "for the snacks" }; }); }
  function follow() { return event("follower-latest", function () { return { type: "follower", name: who() + (said++) }; }); }
  function lobby(open, playing, waiting) { return event("lobby", function () { return { on: true, open: open, word: "!lobby", title: "Play with me", playing: playing, waiting: waiting }; }); }
  function raid(n) { return event("raid-latest", function () { return { type: "raid", name: who(), amount: n }; }); }
  // A redemption as the app delivers it, named for the reward the overlay's settings ask for.
  function redeem(key, usual, cost) {
    return event("redemption-latest", function (fields) {
      var title = String((key && fields[key]) || usual).split(",")[0].trim(), name = who();
      var price = cost || 500, raw = { redemption: { user_name: name, reward: { title: title, cost: price } } };
      return { type: "redemption", name: name, title: title, item: title, amount: price, message: "", raw: raw, data: { title: title, cost: price, username: name, userInput: "", raw: raw } };
    });
  }
  function press(field) { return function (to) { to.event("widget-button", { field: field }); }; }
  function pretend(action) { return function (to) { to.pretend(action); }; }
  function set(changes) { return function (to) { to.set(changes); }; }
  function votes(n) {
    return function (to, fields) {
      for (var i = 0; i < n; i++) message(String(1 + (i % 7 === 0 ? 2 : i % 3 === 0 ? 1 : 0)), "viewer", "voter" + (said + i))(to, fields);
    };
  }
  function times(n, step) { return function (to, fields) { for (var i = 0; i < n; i++) step(to, fields); }; }
  function all(steps) { return function (to, fields) { steps.forEach(function (s) { s(to, fields); }); }; }
  function emote(name, id) {
    var url = "https://static-cdn.jtvnw.net/emoticons/v2/" + id + "/default/dark/";
    return { type: "twitch", name: name, id: id, urls: { "1": url + "1.0", "2": url + "2.0", "4": url + "3.0" } };
  }
  function commands(key, usual, list) { return list.map(function (c) { var words = usual + (c ? " " + c : ""); return [words, chat("{cmd:" + key + "|" + usual + "}" + (c ? " " + c : ""))]; }); }
  function cmd(usual, list) { return commands("command", usual, list); }

  var SUBS = [["Sub", sub()], ["Gift a sub", gift()], ["Gift 5 subs", bomb(5)]];
  var COMMON = {
    follow: ["Follow", follow()], resub: ["Resub with a message", sub({ amount: 14, message: "still here!" })], tier3: ["Tier 3 sub", sub({ tier: "3000" })],
    bits100: ["100 bits", bits(100)], bits1000: ["1,000 bits", bits(1000)], tip5: ["Tip 5", tip(5)], raid: ["Raid of 40", raid(40)]
  };
  function happens(list) { return ["Something happens", list]; }
  function types(list) { return ["Chat commands", list]; }
  var NOW = { lastfmUser: "demo", lastfmKey: "demo", spotifyClientId: "demo", spotifyRefreshToken: "demo", pollSeconds: 2 };

  // A moment in a Hype Train, as the app tells it. The times are counted from the moment of the press.
  function train(phase, more) {
    return event("hype-train", function () {
      var n = Date.now() / 1000, e = { phase: phase, kickoff: { count: 0, needed: 3, window: 5, who: [] }, best: { level: 7 }, settings: { cooldown: 60, bits: 100 }, past: [] };
      var made = more ? more(n) : {};
      Object.keys(made).forEach(function (k) { e[k] = made[k]; });
      return e;
    });
  }
  function building(names) { return train("building", function (n) { return { kickoff: { count: names.length, needed: 3, window: 5, drops: n + 240, who: names.map(function (x) { return { name: x }; }) } }; }); }
  function running(level, progress, secs, kind) { return train("running", function (n) { return { train: { id: "preview", level: level, progress: progress, goal: 2300, expires: n + secs, type: kind || "regular", top: [{ name: "Mossy" }] } }; }); }
  var ready = train("ready");

  function roster() { return event("tier3-roster", function () { return { people: [{ name: "Mossy_Fern" }, { name: "PipTheBrave", gift: true }, { name: "Juniper" }] }; }); }
  function waiting(list) { return event("bar-queue", function () { return { songs: list }; }); }
  var QUEUED = [{ title: "The next song along", artist: "The Hearth", by: "Pip" }, { title: "Another after that", artist: "Lamplight" }];
  function song(playing) { return event("bar-music", function () { return { playing: playing, title: playing ? "A song for the evening" : "", artist: playing ? "The Hearth" : "", at: 40, length: 210 }; }); }

  var OVERLAYS = {
    "tier3-spotlight": { start: roster(), sections: [happens([["A new Tier 3 sub", sub({ tier: "3000" })], ["A gifted Tier 3 sub", event("subscriber-latest", function () { var g = who(); return { type: "subscriber", name: who() + (said++), sender: g, amount: 1, tier: "3000", gifted: true }; })], ["Twitch's list", roster()]]), types(cmd("!tier3", ["next", "add Rowan", "remove Rowan", "clear"]))] },
    "unified-bar": { start: all([ready, roster(), song(false), waiting(QUEUED), bits(500), bomb(3)]), sections: [happens([["Hype Train building", building(["Pip", "Mossy"])], ["Hype Train running", running(3, 900, 250)], ["Hype Train ready", ready], COMMON.bits100, COMMON.bits1000, SUBS[0], COMMON.tier3, SUBS[2], COMMON.follow, ["A song", song(true)], ["Music stops", song(false)], ["A song queue", waiting(QUEUED)], ["Queue empties", waiting([])]]), types(cmd("!bar", ["next", "add clock 4", "remove clock", "show topbits", "reset", "hide", "show"]))] },
    "live-bar": { start: all([ready, roster(), song(false), waiting(QUEUED), bits(500), bomb(3)]), sections: [happens([["Hype Train building", building(["Pip", "Mossy"])], ["Hype Train running", running(3, 900, 250)], ["Hype Train ready", ready], COMMON.bits100, COMMON.bits1000, SUBS[0], COMMON.tier3, SUBS[2], COMMON.follow, ["A song", song(true)], ["Music stops", song(false)], ["A song queue", waiting(QUEUED)], ["Queue empties", waiting([])]])] },
    "hype-train": { start: ready, sections: [["A moment in a train", [["Ready", ready], ["1 person in", building(["Pip"])], ["2 people in", building(["Pip", "Mossy"])], ["Train level 1", running(1, 400, 290)], ["Level 2", running(2, 900, 250)],
      ["Golden Kappa, nearly out of time", running(5, 2000, 45, "golden_kappa")], ["Train over", train("cooldown", function (n) { return { until: n + 3600, past: [{ id: "preview", level: 5 }] }; })]]]] },
    "clip-shoutout": { sections: [["A shoutout (the real one plays the clip)", [["Show it", event("clip", function () { return { id: "PretendClip", name: "Mossy", title: "That boss fight", seconds: 6 }; })]]]] },
    "move-edge": { sections: [["Where a seam would be (a real move slides it)", [["Split screen", event("move-edge", function () { return { lines: [{ flat: false, before: false, at: 0.5 }] }; })],
      ["Stacked", event("move-edge", function () { return { lines: [{ flat: true, before: false, at: 0.5 }] }; })], ["Take it away", event("move-edge", function () { return { lines: [] }; })]]]] },
    "chat-aquarium": { sections: [["Something happens", [["Somebody chats", message("hello everyone!", "viewer", "Pip")], ["Somebody else", message("look at the little guys", "viewer", "Rowan")], ["500 bits of food", bits(500)], ["Raid of 25", raid(25)], ["A sub", sub()]]]] },
    "emote-wall": { sections: [["Emotes", [["A message with emotes", message("Kappa Kappa", "viewer", null, { emotes: [emote("Kappa", "25"), emote("Kappa", "25")] })], ["A raid shower", raid(25)]]]] },
    "raid-welcome": { sections: [["A raid", [["25 raiders", raid(25)], ["One friend", raid(1)], ["A big one", raid(500)]]]] },
    "my-overlay": { sections: [["Something happens", [["Follow", follow()], ["Raid", raid(25)], ["500 bits", bits(500, "lovely stream")]]]] },
    "viewer-queue": { sections: [["A pretend queue", [["Open, with people waiting", lobby(true, ["Mossy"], ["Pip", "Bramble", "Fern", "Wren"])], ["Somebody new playing", lobby(true, ["Pip"], ["Bramble", "Fern", "Wren"])], ["Closed and empty", lobby(false, [], [])]]]] },
    "bit-alerts": { sections: [["A cheer (set up amounts on the Bit alerts page)", [["100 bits", bits(100, "Cheer100 lovely stream")], ["101 bits", bits(101, "Cheer101 this one is for you")], ["1,000 bits", bits(1000, "huge!")]]]] },
    "alert-box": { sections: [happens([COMMON.follow, SUBS[0], COMMON.resub, SUBS[1], SUBS[2], ["500 bits", bits(500, "lovely stream")], COMMON.tip5, COMMON.raid, ["Redemption", press("testRedemption")], ["5,000 bits", bits(5000, "huge!")], ["Raid of 200", raid(200)]]), types(cmd("!alert", ["skip", "replay", "pause", "resume", "clear"]))] },
    "be-right-back": { sections: [types(cmd("!brb", ["start", "start 5m", "start 90s", "add 5m", "subtract 1m", "start meeting 30m", "stop"]))] },
    "camera": { sections: [types(cmd("!camera", ["hide", "show", "cover brb 5m", "cover away 10m", "cover Doorbell!"]))] },
    "chat-feed": { sections: [["Chat messages", [
      ["A viewer says hello", message("hello, lovely to be here", "viewer")],
      ["With an emote", message("that was great Kappa", "viewer", null, { emotes: [emote("Kappa", "25")] })],
      ["A moderator", message("remember to hydrate, everyone", "mod")],
      ["A long message", message("this is a much longer message than usual, to see how the feed wraps it onto more than one line without spilling out of the box you gave it", "viewer")],
      ["An action (/me)", message("waves at the camera", "viewer", null, { isAction: true })]]], types(cmd("!chatfeed", ["clear"]))] },
    "chat-poll": { sections: [["A poll", cmd("!poll", ["start Cats, Dogs, Both"]).concat([["20 people vote", votes(20)]])], types(cmd("!poll", ["add 20", "end", "restart", "undo", "cancel", "show results", "hide"]))] },
    "spot-the-lie": { sections: [["A round", cmd("!lie", ["start Truth A, Truth B, The lie"]).concat([["20 people vote", votes(20)]])], types(cmd("!lie", ["add 20", "end", "reveal C", "restart", "cancel", "undo", "hide"]))] },
    "counter": { sections: [types(cmd("!count", ["add 1", "subtract 1", "add 5", "set 50", "undo", "reset", "lock", "unlock"]))] },
    "end-credits": { sections: [["Things for the credits (nothing shows until they roll)", [COMMON.follow, SUBS[0], SUBS[1], SUBS[2], COMMON.bits100, COMMON.tip5, COMMON.raid, ["A viewer chats", message("hello everyone", "viewer")]]], types(cmd("!credits", ["start", "test", "stop", "reset"]))] },
    "giveaway-wheel": { needs: { serverUrl: "https://pretend-service.invalid" }, sections: [["The pretend wheel service", [["1 person enters", pretend("add1")], ["5 people enter", pretend("add5")], ["Spin", pretend("spin")], ["Spin for 3", pretend("spin3")], ["Show the winner again", pretend("winner")], ["Open or close entries", pretend("toggle")], ["Lock or unlock", pretend("lock")], ["Clear the wheel", pretend("clear")], ["Service goes offline", pretend("offline")], ["Service comes back", pretend("online")]]]] },
    "hype-meter": { sections: [happens([SUBS[0], COMMON.tier3, SUBS[1], SUBS[2], ["Gift 20 subs", bomb(20)], COMMON.bits100, COMMON.bits1000, COMMON.tip5, COMMON.follow, COMMON.raid]), types(cmd("!hype", ["add 25", "set level 3", "pause", "resume", "reset"]))] },
    "leaderboard": { sections: [happens([SUBS[1], SUBS[2], ["Gift 10 subs", bomb(10)], ["100 bits", all([bits(100), chat("{cmd:command|!leaderboard} show bits")])], ["1,000 bits", all([bits(1000), chat("{cmd:command|!leaderboard} show bits")])], ["Tip 5", all([tip(5), chat("{cmd:command|!leaderboard} show tips")])]]), types(cmd("!leaderboard", ["show gifts", "show bits", "show tips", "resume", "reset"]))] },
    "local-time": { sections: [["Try a timezone (preview only)", [["London", set({ timezone: "Europe/London" })], ["New York", set({ timezone: "America/New_York" })], ["Tokyo", set({ timezone: "Asia/Tokyo" })], ["Sydney", set({ timezone: "Australia/Sydney" })]]]] },
    "now-playing": { needs: NOW, sections: [["The pretend player", [["Next track", pretend("next")], ["Previous track", pretend("prev")], ["Play or pause", pretend("toggle")], ["A very long title", pretend("long")], ["Stop", pretend("stop")], ["Player goes offline (shows after a little while)", pretend("offline")], ["Player comes back", all([pretend("online"), press("btnRefresh")])]]], types(cmd("!nowplaying", ["hide", "show"]))] },
    "rage-bar": { sections: [happens([["Redeem: Lock the Bar", redeem("lockRewardTitle", "Lock the Bar", 5000)], SUBS[0], SUBS[2], COMMON.bits1000, COMMON.tip5, ["Redeem: Fill the Bar", redeem("fillRewardTitle", "Fill the Bar", 10000)], ["Redeem: Push Back", redeem("pushBackRewardTitle", "Push Back the Bar", 10000)]]), types(cmd("!rage", ["add 10", "set 45", "fill", "nope", "lock 60", "unlock", "reset", "hide", "show"]))] },
    "recent-activity": { sections: [happens([COMMON.follow, SUBS[0], SUBS[1], SUBS[2], COMMON.bits100, COMMON.tip5, COMMON.raid]), types(cmd("!activity", ["clear", "reset"]))] },
    "reminder": { sections: [types(cmd("!reminder", ["add 1s drink some water", "add 15m clean room", "snooze 5m", "remove 1", "clear", "clear all"]))] },
    "rotating-panel": { sections: [types(cmd("!panel", ["next", "back", "show 3", "pause", "resume", "hide", "show"]))] },
    "socials-bar": { sections: [["Try a look (preview only)", [["Rotate the left side", set({ rotate: true })], ["All side by side", set({ rotate: false })], ["Right side off", set({ showRight: false })], ["Right side on", set({ showRight: true })], ["Logos only", set({ showNames: false })], ["Handles shown", set({ showNames: true })], ["Each site's own colour", set({ iconColor: "brand" })], ["Accent colour", set({ iconColor: "accent" })]]]] },
    "song-queue": { needs: { pollSeconds: 2 }, sections: [["The pretend song bot", [["A viewer requests a song", pretend("add")], ["A song you queued", pretend("own")], ["Next song starts", pretend("next")], ["Empty the queue", pretend("clear")], ["Bot goes offline", pretend("offline")], ["Bot comes back", pretend("online")]]]] },
    "spin-wheel": { sections: [["A draw", [["8 people enter", times(8, message("!enter", "viewer"))]].concat(cmd("!wheel", ["spin", "spin 3", "reroll", "show winner"]))], types(cmd("!wheel", ["close", "open", "clear"]))] },
    "squat-tracker": { sections: [happens([["Gift a sub (they add up to a block)", gift()], SUBS[2], ["Gift 20 subs", bomb(20)]]), types(cmd("!squats", ["add 5", "subtract 5", "lock", "unlock", "reset"]))] },
    "start-countdown": { sections: [types(cmd("!countdown", ["start 10m", "start 90s", "add 5m", "subtract 1m", "end", "stop"]))] },
    "stream-goals": { sections: [happens([SUBS[0], COMMON.tier3, SUBS[1], SUBS[2], COMMON.bits100, COMMON.bits1000, COMMON.tip5, COMMON.follow]), types(cmd("!goals", ["set subs 45", "add bits 4000", "pause", "resume", "reset"]))] },
    "sub-goals": { sections: [["Set up", cmd("!subgoals", ["add incentive 5 karaoke", "add incentive 10 playing a game"])], happens([SUBS[0], SUBS[2], COMMON.bits1000, COMMON.tip5]), types(cmd("!subgoals", ["add subs 1", "show incentives", "remove incentive 1", "stop subs", "start subs", "reset subs", "clear incentives"]))] },
    "subathon": { sections: [happens([SUBS[0], SUBS[2], COMMON.bits1000, COMMON.tip5]), ["The clock", commands("tmCommand", "!subathon", ["add 30m", "subtract 10m", "pause", "resume", "set powerup 2 30m", "set powerup off", "sleep", "wake", "lock", "unlock"])], ["Goals", cmd("!subathon", ["add incentive 5 karaoke", "add subs 1"])]] },
    "task-list": { sections: [types(cmd("!task", ["add say hello", "add play the new game", "done 1", "clear", "add stretch", "done 1", "undo 1", "remove 1", "clear all"]))] }
  };

  window.StreamPreviews = { of: function (overlay) { return OVERLAYS[overlay] || OVERLAYS[overlay.replace(/^live-/, "")] || { sections: [] }; }, names: Object.keys(OVERLAYS) };
}());
