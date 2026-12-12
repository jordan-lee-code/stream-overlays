/* Copyright (c) 2026 Jordan Lee (https://ko-fi.com/journeyingjordan). Released under the MIT licence: this notice must be kept in copies and substantial portions of the code. See LICENSE. */
/* The search along the top: pages and the parts on them, your overlays and every one of their settings, canvases, overlays
 * you could add, chat commands, variables, quotes, themes and rewards. Choosing a result goes there and points at it. */
(function () {
  "use strict";
  // Each page, its extra words, and the headings and switches on it, each with words somebody might type instead. A test
  // checks that every heading named here is still on a page.
  var PAGES = [
    { view: "home", title: "Home", words: "start overview", parts: [] },
    { view: "add", title: "Add an overlay", words: "new widget", parts: [] },
    { view: "sounds", title: "Sounds", words: "sound board soundboard audio alerts command noise", parts: [["Your sounds", "play board"], ["Add a sound", "upload command mp3"], ["Hearing them in OBS", "audio mixer stage monitor"], ["All sounds", "volume mute stop"], ["Pause Spotify while something plays", "music duck walk-on bit alert"]] },
    { view: "tts", title: "Text to speech", words: "tts voice read aloud speech femme masc neutral narrator", parts: [["Natural voices", "download kokoro"], ["How they sound", "femme masc neutral speed processor"], ["Try it", "test hear"], ["Reading alerts aloud", "bits tips resub messages blocked words"]] },
    { view: "moderation", title: "Chat protection", words: "moderation links caps spam banned words permit timeout", parts: [["Rules", "links caps words"], ["Chat modes", "slow followers subscribers emote shield clear"], ["Removed lately", "deleted messages"]] },
    { view: "ready", title: "Ready check", words: "go live problems before stream", parts: [] },
    { view: "control", title: "Control", words: "dock buttons obs dock", parts: [] },
    { view: "songs", title: "Song requests", words: "music spotify song bot queue", parts: [["Spotify", "connect client id sign in"], ["Coming from the Song Request Bot", "import bring config"], ["Channel Points reward (optional)", "redeem"]] },
    { view: "chatbot", title: "Chat bot", words: "commands replies", parts: [["Chat bot commands", "new command builder"], ["Variables and counters", "counter deaths jar"], ["Timed messages", "timers repeat"]] },
    { view: "commands", title: "Your commands", words: "chat command list what can i type", parts: [] },
    { view: "quotebook", title: "Quote book", words: "quote quotes addquote said by", parts: [] },
    { view: "supporters", title: "Supporters", words: "subs and bits topsubs topbits watchtime watch time leaderboard gifted cheers who has given", parts: [] },
    { view: "loyalty", title: "Loyalty points", words: "currency points viewers reward balance give", parts: [["Redeems", "spend airhorn command price"], ["Balances", "gift give everyone set remove"], ["Waiting for you", "requests refund done"], ["How points are gathered", "earn minutes sub on off switch"]] },
    { view: "code", title: "Your own code", words: "custom html css javascript widget streamelements import paste code overlay", parts: [["Your overlays", "new"]] },
    { view: "ads", title: "Ads", words: "ad break commercial snooze warn chat", parts: [["Next break", "snooze"], ["What chat is told", "warning start end"]] },
    { view: "tags", title: "Tags", words: "tag tags stream category random twitch discover", parts: [["Random tags", "pool list"]] },
    { view: "triggers", title: "When things happen", words: "event action trigger discord webhook live automation first time chatter stream start", parts: [["Discord", "webhook post"], ["Rules", "sound picture chat scene"]] },
    { view: "shortcuts", title: "Shortcuts", words: "hotkey keyboard stream deck keys address button stop clip", parts: [["On a Stream Deck", "website get request"], ["Keys and addresses", "hotkey global"]] },
    { view: "lobby", title: "Viewer queue", words: "play with viewers lobby join game queue next players", parts: [["Now", "open close next"], ["How it works", "word subscribers"]] },
    { view: "bitalerts", title: "Bit alerts", words: "bits cheer video alert amount clip", parts: [] },
    { view: "shoutouts", title: "Shoutouts", words: "raid raiders so announcement shout out team teammates follow follower thank anonymous", parts: [["New followers", "follow thank you chat name anonymous"], ["Thank-yous in chat", "sub resub gift bits cheer tip donation raid thank"], ["Who gets one", "raid first message arrive arrival auto stream team"], ["What it says", "message category game wording"], ["Try it", "preview test"]] },
    { view: "games", title: "Games", words: "wheel truths", streamer: true, parts: [["Giveaway Wheel", "spin raffle enter"], ["Two Truths and a Lie", "lie running order"], ["Import from a CSV file", "csv spreadsheet truths"], ["Running order", "answers"]] },
    { view: "walkons", title: "Walk-ons", words: "entrance intro tier subscriber theme song personal", parts: [["Who gets walk-ons", "tier 2 tier 3 subscriber"], ["Where they show", "stage"], ["People", "person personal custom"]] },
    { view: "files", title: "Files", words: "files folder assets sounds pictures videos media location", parts: [["Where your files live", "folder location choose browse"], ["What goes where", "sounds walk-ons rewards overlays"], ["In it now", "list my files"]] },
    { view: "totals", title: "This stream", words: "totals goals bits subs counts reset correct live dataset", parts: [["So far", "bits subs follows top latest"], ["Put a count right", "correct fix reset"], ["Goals for every stream", "bits goal sub goal step twitch"], ["Overlays drawing from this", "live bar column goals"]] },
    { view: "hypetrain", title: "Hype Train", words: "hypetrain level cooldown eligibility kickoff", parts: [["Right now", "hype train level"], ["Trains seen", "history best level"], ["Your channel's rules", "cooldown people window bits tips"]] },
    { view: "rewards", title: "Rewards", words: "channel points redemption sound picture video scene", parts: [] },
    { view: "streams", title: "Streams", words: "history report analytics averages spreadsheet", parts: [["Each stream", "past totals"]] },
    { view: "obs", title: "OBS", words: "websocket browser source scene", streamer: true, parts: [] },
    { view: "themes", title: "Themes", words: "look colours font design profile default colours colors primary accent appearance dark", parts: [["Paste one", "import design json"]] },
    { view: "connections", title: "Connections", words: "sign in accounts", streamer: true, parts: [["Twitch", "sign in login client id secret"], ["Ko-fi", "tips donations webhook"], ["StreamElements tips", "jwt token"], ["Streamlabs tips", "socket token"], ["Bits from extensions", "extension bits"], ["A tunnel for Ko-fi", "cloudflared"], ["Blerp", "bits sounds"], ["Tangia", "bits"]] },
    { view: "activity", title: "Activity", words: "recent events log alerts", parts: [] }
  ];
  var SETTINGS = [
    { tab: "General", parts: [["Shortcuts", "desktop start menu"], ["The app's window", "close minimise taskbar quit"], ["Setting up", "run again"], ["Starting by itself", "startup login boot obs script"], ["Addresses", "port url"]] },
    { tab: "Updates", parts: [["Updates", "version new release go back"]] },
    { tab: "Emotes", parts: [["Extra emotes in chat", "7tv bttv betterttv frankerfacez ffz"]] },
    { tab: "Moderators", parts: [["Control page", "mod link remote tunnel cloudflared"], ["Full access", "mod link support"]] },
    { tab: "Backup", parts: [["Backup", "restore download export"], ["Automatic backups", "restore daily"]] }
  ];
  var MOST = 14;

  function search(ui) {
    var el = ui.el, api = ui.api, box = document.getElementById("search"), list = document.getElementById("found");
    var fetched = [], fetchedAt = 0, results = [], chosen = 0, finding = null, fields = {};

    function entry(title, where, words, go) { return { title: title, where: where, words: (words || "") + "", go: go }; }

    // ---- going there ----------------------------------------------------------------------------------------------------
    function point(node) {
      for (var up = node.parentElement; up; up = up.parentElement) if (up.tagName === "DETAILS") up.open = true;
      node.scrollIntoView({ block: "center" });
      node.classList.add("pointed");
      setTimeout(function () { node.classList.remove("pointed"); }, 2600);
      if (/^(INPUT|SELECT|TEXTAREA|BUTTON|SUMMARY)$/.test(node.tagName)) node.focus({ preventScroll: true });
    }
    // Pages fill in as their answers arrive, so what is wanted is looked for over a few seconds.
    function await_(look) {
      clearInterval(finding);
      var tries = 0;
      finding = setInterval(function () {
        var node = look();
        if (node || ++tries > 40) clearInterval(finding);
        if (node) point(node);
      }, 150);
    }
    function byText(text) {
      return function () {
        var wanted = text.toLowerCase(), all = document.querySelectorAll("#view h2, #view h3, #view summary, #view label, #view strong, #view th, #view button, #view span, #view p");
        var exact = null, partly = null;
        Array.prototype.forEach.call(all, function (n) {
          var said = n.textContent.trim().toLowerCase();
          if (!exact && said === wanted) exact = n;
          if (!partly && said.indexOf(wanted) !== -1 && said.length < wanted.length + 80) partly = n;
        });
        return exact || partly;
      };
    }
    function to(view, id, look) {
      return function () {
        ui.go(view, id);
        if (!ui.here(id ? view + ":" + id : view)) return;        // staying, because something there is not saved
        if (look) await_(look);
      };
    }
    function setting(id, label) {
      return to("overlay", id, function () {
        var finder = document.querySelector('#view input[aria-label="Find a setting"]');
        if (!finder) return null;
        if (finder.value !== label) { finder.value = label; finder.dispatchEvent(new Event("input")); }
        return Array.prototype.filter.call(document.querySelectorAll("#view .field > label, #view .field > span"), function (n) { return n.textContent.trim() === label; })[0] || null;
      });
    }
    function command(name) {
      return to("chatbot", null, function () { return Array.prototype.filter.call(document.querySelectorAll('#view input[aria-label="!command"]'), function (i) { return i.value === name; })[0] || null; });
    }

    // ---- what can be found ----------------------------------------------------------------------------------------------
    function standing() {
      var s = ui.state(), out = [];
      PAGES.forEach(function (p) {
        if (p.streamer && s.remote) return;
        out.push(entry(p.title, "Page", p.words, to(p.view)));
        p.parts.forEach(function (part) { out.push(entry(part[0], p.title, part[1], to(p.view, null, byText(part[0])))); });
      });
      if (!s.remote) out.push(entry("Setup guide", "Walk through setting up", "wizard first time start again help", ui.setUp));
      if (!s.remote) SETTINGS.forEach(function (t) {
        out.push(entry(t.tab + " settings", "Settings", "settings options", function () { ui.openSettings(t.tab); }));
        t.parts.forEach(function (part) {
          out.push(entry(part[0], "Settings, " + t.tab, part[1], function () {
            ui.openSettings(t.tab);
            // Some parts only appear once something is switched on, so then the top of that tab is pointed at instead.
            var look = byText(part[0]), tries = 0;
            await_(function () { return look() || (++tries > 12 ? document.querySelector("#view .card") : null); });
          }));
        });
      });
      s.canvases.forEach(function (c) { out.push(entry(c.name, "Canvas", "canvas layout " + c.width + "x" + c.height, to("canvas", c.id))); });
      s.overlays.forEach(function (o) {
        out.push(entry(o.name, "Your overlay", o.overlay.replace(/-/g, " "), to("overlay", o.id)));
        var known = fields[o.overlay];
        if (!known) return;
        Object.keys(known).forEach(function (k) {
          var f = known[k];
          if (f.type === "hidden") return;
          var label = f.label || k;
          out.push(entry(label, o.name + ", " + (f.group || "Other"), k + " setting", setting(o.id, label)));
        });
      });
      if (!s.remote) s.overlays.forEach(function (o) {
        if (o.overlay === "now-playing" || o.overlay === "song-queue") out.push(entry("Move with the music", o.name, "beat pulse dance visualiser equaliser tempo", to("overlay", o.id, byText("Move with the music"))));
      });
      var gone = s.library.filter(function (l) { return l.replaced; }).map(function (l) { return l.name; });
      s.library.concat(s.variants || []).filter(function (l) { return gone.indexOf(l.of || l.name) === -1; }).forEach(function (l) {
        out.push(entry(l.title, "Add this overlay", l.description, to("add", null, function () { return Array.prototype.filter.call(document.querySelectorAll("#view .card strong"), function (n) { return n.textContent === (l.column ? s.library.filter(function (o) { return o.name === l.of; })[0].title : l.title); }).map(function (n) { return n.parentElement; })[0] || null; })));
      });
      return out.concat(fetched);
    }
    // What has to be asked for: each kind of overlay's settings once, and the lists that change, at most every few seconds.
    function gather() {
      var waits = [];
      ui.state().overlays.forEach(function (o) {
        if (fields[o.overlay] !== undefined) return;
        fields[o.overlay] = null;
        waits.push(api("fields/" + encodeURIComponent(o.overlay)).then(function (d) { fields[o.overlay] = d.fields; }, function () { delete fields[o.overlay]; }));
      });
      if (Date.now() - fetchedAt > 8000) {
        fetchedAt = Date.now();
        var next = [];
        function from(path, read) { return api(path).then(function (d) { read(d); }, function () { /* a part that will not answer is simply not searched */ }); }
        waits.push(Promise.all([
          from("chatbot", function (d) {
            d.found.settings.commands.forEach(function (c) { next.push(entry(c.name, "Chat command" + (c.on ? "" : ", off"), c.reply + " " + c.group, command(c.name))); });
            Object.keys(d.found.variables || {}).forEach(function (v) { next.push(entry(v, "Variable", "counter " + d.found.variables[v], to("chatbot", null, byText(v)))); });
            (d.found.quotes || []).forEach(function (q) { next.push(entry(q.text, "Quote " + q.n, "quote " + (q.game || ""), to("chatbot", null, byText(q.text)))); });
          }),
          from("themes", function (d) { Object.keys(d.themes).forEach(function (name) { next.push(entry(name, "Theme", "look design", to("themes", null, byText(name)))); }); }),
          from("actions", function (d) { d.found.rules.forEach(function (r) { next.push(entry(r.reward, "Reward action", r.words + " " + r.scene + " " + r.message, to("rewards", null, function () { return Array.prototype.filter.call(document.querySelectorAll("#view input"), function (i) { return i.value === r.reward; })[0] || null; }))); }); })
        ]).then(function () { fetched = next; }));
      }
      return waits.length ? Promise.all(waits) : null;
    }

    // Every word typed has to be somewhere in a result. A name that starts with what was typed comes first.
    function rank(all, typed) {
      var words = typed.toLowerCase().split(/\s+/).filter(Boolean), whole = words.join(" ");
      if (!words.length) return [];
      return all.map(function (e, i) {
        var title = e.title.toLowerCase(), where = e.where.toLowerCase(), rest = e.words.toLowerCase(), score = 0;
        for (var w = 0; w < words.length; w++) {
          if (title.indexOf(words[w]) !== -1) score += 10; else if (where.indexOf(words[w]) !== -1) score += 4; else if (rest.indexOf(words[w]) !== -1) score += 2; else return null;
        }
        if (title === whole) score += 100; else if (title.indexOf(whole) === 0) score += 40; else if (title.indexOf(whole) !== -1) score += 20;
        if (/^(Page|Canvas|Your overlay)$/.test(e.where)) score += 6;
        return { e: e, score: score, i: i };
      }).filter(Boolean).sort(function (a, b) { return b.score - a.score || a.e.title.length - b.e.title.length || a.i - b.i; }).slice(0, MOST).map(function (r) { return r.e; });
    }

    // ---- the box and its list -------------------------------------------------------------------------------------------
    function close() { list.hidden = true; box.setAttribute("aria-expanded", "false"); box.removeAttribute("aria-activedescendant"); }
    function mark(at) {
      chosen = at;
      Array.prototype.forEach.call(list.children, function (n, i) { n.setAttribute("aria-selected", String(i === at)); });
      if (list.children[at] && results.length) { box.setAttribute("aria-activedescendant", list.children[at].id); list.children[at].scrollIntoView({ block: "nearest" }); }
    }
    function pick(at) { var found = results[at]; if (!found) return; box.value = ""; close(); box.blur(); found.go(); }
    function draw() {
      if (!ui.state() || !box.value.trim()) return close();
      results = rank(standing(), box.value);
      list.textContent = "";
      results.forEach(function (r, i) {
        var row = el("li", { id: "found-" + i, role: "option" }, [el("span", { text: r.title }), el("small", { text: r.where })]);
        row.addEventListener("mousedown", function (e) { e.preventDefault(); pick(i); });
        row.addEventListener("mousemove", function () { if (chosen !== i) mark(i); });
        list.appendChild(row);
      });
      if (!results.length) list.appendChild(el("li", { "class": "soft", text: "Nothing by that name." }));
      list.hidden = false; box.setAttribute("aria-expanded", "true"); mark(0);
    }
    function refresh() { draw(); var more = ui.state() && gather(); if (more) more.then(function () { if (document.activeElement === box) draw(); }); }
    box.addEventListener("input", refresh);
    box.addEventListener("focus", refresh);
    box.addEventListener("blur", close);
    box.addEventListener("keydown", function (e) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); if (results.length) mark((chosen + (e.key === "ArrowDown" ? 1 : results.length - 1)) % results.length); }
      else if (e.key === "Enter") { e.preventDefault(); pick(chosen); }
      else if (e.key === "Escape") { e.preventDefault(); if (box.value) { box.value = ""; close(); } else box.blur(); }
    });
    document.addEventListener("keydown", function (e) {
      var typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement && document.activeElement.tagName);
      if (((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") || (e.key === "/" && !typing && !e.ctrlKey && !e.metaKey && !e.altKey)) { e.preventDefault(); box.focus(); box.select(); }
    });
  }

  search.pages = PAGES;
  window.StreamSearch = search;
}());
