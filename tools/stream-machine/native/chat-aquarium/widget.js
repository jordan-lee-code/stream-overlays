/* Copyright (c) 2026 Jordan Lee (https://ko-fi.com/journeyingjordan). Released under the MIT licence: this notice must be kept in copies and substantial portions of the code. See LICENSE. */
/* Chat Aquarium: everybody who chats gets a fish in their own colour, which carries what they said in a bubble. A raid
 * arrives as a shoal, bits drop food the fish swim to, and a sub turns that person's fish golden. A quiet fish swims off. */
(function () {
  "use strict";

  var SHOAL = 40, PELLETS = 30;
  var COLOURS = ["#ff8a5c", "#ffd166", "#6fd6a0", "#4cd3e0", "#89afff", "#bf94ff", "#ff98be", "#ff6b6b"];
  var cfg = {}, fish = [], food = [], last = 0, weedy = null;

  function el(id) { return document.getElementById(id); }
  function words(v) { return String(v === undefined || v === null ? "" : v); }
  function num(v, fallback) { var n = parseFloat(v); return isNaN(n) ? fallback : n; }
  function hue(name) {
    for (var i = 0, n = 0; i < name.length; i += 1) n = (n * 31 + name.charCodeAt(i)) >>> 0;
    return COLOURS[n % COLOURS.length];
  }
  function wide() { return window.innerWidth || 1920; }
  function high() { return window.innerHeight || 1080; }
  function between(a, b) { return a + Math.random() * (b - a); }

  function drawing(colour) {
    return '<svg viewBox="0 0 100 60" aria-hidden="true"><g fill="' + colour + '">' +
      '<path class="tail" d="M32 30 L4 8 Q12 30 4 52 Z"/><path d="M46 14 Q60 -2 72 13 Z" opacity=".8"/>' +
      '<ellipse cx="60" cy="30" rx="34" ry="21"/></g>' +
      '<path d="M52 36 Q60 48 70 39 Z" fill="#000" opacity=".18"/><circle cx="78" cy="24" r="6" fill="#fff"/><circle cx="80" cy="24" r="3" fill="#14101f"/>' +
      '<path d="M88 36 q-5 4 -9 1" stroke="#14101f" stroke-width="2" fill="none" stroke-linecap="round"/></svg>';
  }

  // A fish comes in from one side, and then wanders.
  function add(key, name, colour, little) {
    var node = document.createElement("div"), fromLeft = Math.random() < 0.5;
    node.className = "fish" + (little ? " little" : "");
    var long = (little ? 38 : between(80, 105)) * cfg.size;
    node.style.setProperty("--long", long + "px");
    node.innerHTML = drawing(/^#[0-9a-f]{6}$/i.test(colour) ? colour : hue(name));
    if (cfg.names && name && !little) { var label = document.createElement("b"); label.textContent = name; node.appendChild(label); }
    el("aq-fish").appendChild(node);
    var one = { key: key, node: node, long: long, x: fromLeft ? -long * 1.5 : wide() + long * 0.5, y: between(high() * 0.12, high() * 0.8), speed: between(40, 90) * (little ? 2 : 1),
      vx: (fromLeft ? 40 : -40), vy: 0, face: fromLeft ? 1 : -1, heading: fromLeft ? 1 : -1, to: null, heard: Date.now(), until: little ? Date.now() + between(14000, 22000) : 0, leaving: false, said: null, hush: 0, bob: between(0, 6) };
    aim(one);
    fish.push(one);
    return one;
  }
  function aim(one) {
    one.to = { x: between(wide() * 0.03, wide() * 0.97 - one.long), y: between(high() * 0.1, high() * 0.82) };
  }
  function remove(one) {
    var at = fish.indexOf(one);
    if (at >= 0) fish.splice(at, 1);
    if (one.node.parentNode) one.node.parentNode.removeChild(one.node);
  }
  function leave(one) {
    if (one.leaving) return;
    one.leaving = true;
    one.to = { x: one.x < wide() / 2 ? -one.long * 2 : wide() + one.long, y: one.y };
    one.speed *= 2;
  }
  function find(key) { return fish.filter(function (f) { return f.key === key && !f.leaving; })[0]; }

  // Their own fish, made the first time they say anything. When the tank is full, the one quiet longest swims off.
  function theirs(user, name, colour) {
    var key = "u:" + (user || name.toLowerCase()), one = find(key);
    if (one) return one;
    var staying = fish.filter(function (f) { return f.key.indexOf("u:") === 0 && !f.leaving; }).sort(function (a, b) { return a.heard - b.heard; });
    if (staying.length >= cfg.most) leave(staying[0]);
    return add(key, name, colour, false);
  }

  function say(one, text, emotes, id) {
    if (!cfg.messages || !text) return;
    if (one.said) one.node.removeChild(one.said);
    var bubble = document.createElement("p"), pictures = {};
    (emotes || []).forEach(function (e) {
      var url = e && e.urls && (e.urls["2"] || e.urls["1"] || e.urls["4"]);
      if (e.name && typeof url === "string" && url.indexOf("https://") === 0) pictures["$" + e.name] = url;
    });
    text.slice(0, 120).split(/(\s+)/).forEach(function (part) {
      if (!pictures["$" + part]) return bubble.appendChild(document.createTextNode(part));
      var img = document.createElement("img"); img.src = pictures["$" + part]; img.alt = part; bubble.appendChild(img);
    });
    bubble.dataset.msg = id || "";
    one.node.appendChild(bubble);
    one.said = bubble;
    window.clearTimeout(one.hush);
    one.hush = window.setTimeout(function () { hush(one); }, 6000);
  }
  function hush(one) {
    if (one.said && one.said.parentNode) one.node.removeChild(one.said);
    one.said = null;
  }

  function chatted(data) {
    var name = words(data.displayName || data.nick), text = words(data.text);
    if (!name || !text || text.charAt(0) === "!") return;
    var one = theirs(words(data.userId), name, words(data.displayColor));
    one.heard = Date.now();
    say(one, text, data.emotes, words(data.msgId));
  }

  function feed(amount) {
    var count = Math.max(4, Math.min(PELLETS, Math.round(amount / 20)));
    for (var i = 0; i < count && food.length < PELLETS * 3; i += 1) {
      var node = document.createElement("div");
      node.className = "pellet";
      el("aq-food").appendChild(node);
      food.push({ node: node, x: between(wide() * 0.1, wide() * 0.9), y: -between(10, 200), speed: between(35, 70) });
    }
  }

  function event(listener, data) {
    if (listener === "message") return chatted(data.data || {});
    if (listener === "delete-message") {
      return fish.forEach(function (f) { if (f.said && data.msgId && f.said.dataset.msg === String(data.msgId)) hush(f); });
    }
    if (listener === "delete-messages") {
      var gone = data.userId && find("u:" + data.userId);
      return gone ? remove(gone) : undefined;
    }
    if (listener === "raid-latest" && cfg.raid) {
      var many = Math.max(3, Math.min(SHOAL, Math.round(num(data.amount, 3)))), colour = COLOURS[Math.floor(Math.random() * COLOURS.length)];
      for (var i = 0; i < many; i += 1) add("shoal", "", colour, true);
      var leader = add("lead:" + words(data.name), words(data.name), colour, false);
      leader.until = Date.now() + 20000;
      return say(leader, "we brought " + many + " friends!", [], "");
    }
    if (listener === "cheer-latest" && cfg.cheer) return feed(num(data.amount, 0));
    if (listener === "subscriber-latest" && cfg.sub && !data.isCommunityGift) {
      var name = words(data.sender || data.name);
      if (!name) return;
      var mine = fish.filter(function (f) { return f.node.querySelector("b") && f.node.querySelector("b").textContent.toLowerCase() === name.toLowerCase(); })[0] || theirs("", name, "");
      mine.heard = Date.now();
      mine.node.classList.add("golden");
    }
  }

  function swim(now) {
    var step = Math.min(0.1, (now - last) / 1000 || 0), time = Date.now();
    last = now;
    for (var p = food.length - 1; p >= 0; p -= 1) {
      var bit = food[p];
      bit.y += bit.speed * step;
      bit.node.style.transform = "translate3d(" + bit.x + "px," + bit.y + "px,0)";
      if (bit.y > high()) { el("aq-food").removeChild(bit.node); food.splice(p, 1); }
    }
    fish.slice().forEach(function (one) {
      if (!one.leaving && ((one.until && time > one.until) || (!one.until && time - one.heard > cfg.quiet))) leave(one);
      var to = one.to, speed = one.speed, keen = 1.2;                  // how quickly it can change its mind
      // Hungry fish go for the nearest food instead, once it has sunk a way, so they do not all crowd the top.
      if (!one.leaving && food.length) {
        var near = null, best = Infinity;
        food.forEach(function (bit) {
          if (bit.y < high() * 0.3) return;
          var d = Math.hypot(bit.x - one.x - one.long / 2, bit.y - one.y - one.long * 0.3);
          if (d < best) { best = d; near = bit; }
        });
        if (near) {
          to = { x: near.x - one.long / 2, y: near.y - one.long * 0.3 };
          speed *= 2.2; keen = 2.5;
          if (best < one.long * 0.35) { el("aq-food").removeChild(near.node); food.splice(food.indexOf(near), 1); }
        }
      }
      // It steers rather than jumps: the speed it wants is eased into, so every turn is a curve.
      var dx = to.x - one.x, dy = to.y - one.y, far = Math.hypot(dx, dy) || 1;
      var wanted = to === one.to && !one.leaving ? speed * Math.min(1, 0.35 + far / 220) : speed;
      var ease = 1 - Math.exp(-keen * step);
      one.vx += (dx / far * wanted - one.vx) * ease;
      one.vy += (dy / far * wanted - one.vy) * ease;
      one.x += one.vx * step; one.y += one.vy * step;
      if (one.leaving) { if (one.x < -one.long * 1.6 || one.x > wide() + one.long * 0.6) return remove(one); }
      else if (to === one.to && far < 70) aim(one);                    // somewhere new before it gets there, so it never stops
      // It only turns round once it is really going the other way, and then turns over a moment rather than flipping.
      if (Math.abs(one.vx) > 14) one.heading = one.vx < 0 ? -1 : 1;
      one.face += (one.heading - one.face) * (1 - Math.exp(-7 * step));
      var tilt = Math.max(-14, Math.min(14, one.vy / (Math.abs(one.vx) + 30) * 18)) * one.heading;
      one.node.style.transform = "translate3d(" + one.x + "px," + (one.y + Math.sin(now / 900 + one.bob) * 4) + "px,0)";
      one.node.firstElementChild.style.transform = "rotate(" + tilt + "deg) scaleX(" + one.face + ")";
    });
    window.requestAnimationFrame(swim);
  }

  function bubble() {
    var node = document.createElement("div"), size = between(5, 18);
    node.className = "bubble";
    node.style.width = node.style.height = size + "px";
    node.style.left = between(0, wide()) + "px";
    node.style.animationDuration = between(7, 14) + "s";
    node.addEventListener("animationend", function () { if (node.parentNode) node.parentNode.removeChild(node); });
    el("aq-bubbles").appendChild(node);
  }

  function plant() {
    var host = el("aq-weeds");
    host.textContent = "";
    if (!weedy) return;
    for (var x = 10; x < wide(); x += between(40, 140)) {
      var weed = document.createElement("div");
      weed.className = "weed";
      weed.style.left = x + "px";
      weed.style.height = between(high() * 0.05, high() * 0.2) + "px";
      weed.style.animationDuration = between(2.5, 5) + "s";
      host.appendChild(weed);
    }
  }

  window.addEventListener("onWidgetLoad", function (e) {
    var f = (e.detail || {}).fieldData || {}, tank = el("aq"), font = words(f.fontFamily).replace(/"/g, "") || "Baloo 2";
    cfg = { most: Math.max(1, Math.min(80, num(f.most, 24))), quiet: num(f.minutes, 10) * 60000, size: num(f.size, 100) / 100, names: f.showNames !== false,
      messages: f.showMessages !== false, raid: f.onRaid !== false, cheer: f.onCheer !== false, sub: f.onSub !== false };
    tank.classList.toggle("water", f.water === true);
    tank.style.setProperty("--water", words(f.colorWater) || "#0e4f74");
    tank.style.setProperty("--font", '"' + font + '"');
    weedy = f.weeds !== false;
    plant();
    var link = document.createElement("link");
    link.rel = "stylesheet"; link.href = "https://fonts.googleapis.com/css2?family=" + encodeURIComponent(font) + ":wght@400;700;800&display=swap";
    document.head.appendChild(link);
    window.setInterval(bubble, 900);
    window.requestAnimationFrame(swim);
  });
  window.addEventListener("onEventReceived", function (e) {
    var d = e.detail || {};
    if (cfg.most) event(d.listener, d.event || {});
  });
  window.addEventListener("resize", plant);
}());
