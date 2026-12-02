/* Headless test for the song queue. Runs the real widget/widget.js against a small mock of the page and
   StreamElements, with a pretend network standing in for the song request bot and a clock the test controls. */
const env = require("./mock")(require("path").join(__dirname, ".."));
const { ok, section, load, wait, E, fetchLog } = env;

const song = (title, artist, by, wait_seconds) => ({ title, artist, requested_by: by, wait_seconds });
const NOW = { title: "Dreams", artist: "Fleetwood Mac", requested_by: "Alice", playing: true };
const feed = (queue, over) => Object.assign({ ok: true, updated: 1, now: NOW, queue }, over || {});
let answer = feed([]);
const net = json => { answer = json; env.net(() => ({ json: answer })); };
const offline = () => env.net(() => { throw new Error("offline"); });

const rowEls = () => E("sq-list").children;
const parts = li => li.children.map(c => c.children.length ? c.children.map(x => x.textContent).join("/") : c.textContent);
const rows = () => rowEls().map(li => parts(li).join(" | "));
const note = () => E("sq-note").hidden ? "" : E("sq-note").textContent;
const nowLine = () => E("sq-now").hidden ? "" : [E("sq-now-label"), E("sq-now-song"), E("sq-now-sub")].filter(n => !n.hidden).map(n => n.textContent).join(" | ");
const settle = () => wait(20);
const start = async over => { await load(over); await settle(); };

(async () => {
  section("the queue");
  net(feed([song("Valerie", "Amy Winehouse", "Bea", 200), song("Heroes", "David Bowie", "Cass", 460)]));
  await start();
  ok(E("sq-title").textContent === "Up next", "the title starts as Up next");
  ok(rows().join(" ; ") === "Valerie/Amy Winehouse · requested by Bea | in 3 min ; Heroes/David Bowie · requested by Cass | in 8 min", "each song shows its artist, who asked and how long until it plays (" + rows().join(" ; ") + ")");
  ok(nowLine() === "Now playing | Dreams | Fleetwood Mac · requested by Alice", "the song playing is above the list (" + nowLine() + ")");
  ok(note() === "", "and there is no message while there is a queue");
  ok(fetchLog[0] === "http://127.0.0.1:8784/queue.json", "it asks the bot on this computer (" + fetchLog[0] + ")");

  section("asking again");
  net(feed([song("Valerie", "Amy Winehouse", "Bea", 200)]));
  const asked = fetchLog.length;
  await wait(4900); ok(fetchLog.length === asked, "it waits five seconds between questions");
  await wait(200); ok(fetchLog.length === asked + 1 && rows().length === 1, "then asks again and shows the change");
  await start({ pollSeconds: 10 }); const before = fetchLog.length; await wait(9000); ok(fetchLog.length === before, "the time between questions is a setting");
  await wait(1500); ok(fetchLog.length === before + 1, "it asks after that long");
  await start({ pollSeconds: 0 }); const quick = fetchLog.length; await wait(2100); ok(fetchLog.length === quick + 1, "never more often than every two seconds");
  await start({ feedUrl: "  http://127.0.0.1:9000/queue.json  " }); ok(fetchLog[fetchLog.length - 1] === "http://127.0.0.1:9000/queue.json", "the address is a setting, and spaces round it are ignored");
  await start({ feedUrl: "" }); ok(fetchLog[fetchLog.length - 1] === "http://127.0.0.1:8784/queue.json", "a blank address means the usual one");
  await start(); const stop = fetchLog.length; await start(); await wait(5100);
  ok(fetchLog.length - stop === 2, "loading again starts one run of questions, not two on top of each other (" + (fetchLog.length - stop) + " asks)");

  section("how long until a song plays");
  const waitOf = async seconds => { net(feed([song("S", "A", "B", seconds)])); await start(); return rowEls()[0].children[1] ? rowEls()[0].children[1].textContent : ""; };
  ok(await waitOf(20) === "in less than a minute", "under a minute is said so");
  ok(await waitOf(44) === "in less than a minute" && await waitOf(46) === "in 1 min", "and a minute starts at 45 seconds");
  ok(await waitOf(200) === "in 3 min", "minutes");
  ok(await waitOf(3900) === "in 1 h 5 min" && await waitOf(3600) === "in 1 h", "and hours");
  ok(await waitOf(null) === "", "a song with no time given, such as when playback is paused, shows none");
  net(feed([song("S", "A", "B", 200)])); await start({ showWait: false }); ok(rowEls()[0].children.length === 1, "the time can be turned off");
  await start({ waitText: "~{time}" }); ok(rowEls()[0].children[1].textContent === "~3 min", "and worded your own way");
  await start({ waitText: "" }); ok(rowEls()[0].children.length === 1, "a blank wording shows no time");

  section("who asked");
  net(feed([song("Mine", "Me", null, 100), song("Theirs", "Them", "Dan", 300)]));
  await start();
  ok(rows()[0] === "Mine/Me | in 2 min" && rows()[1].indexOf("requested by Dan") !== -1, "a song you queued yourself says nobody asked for it");
  await start({ onlyRequests: true }); ok(rowEls().length === 1 && rows()[0].indexOf("Theirs") === 0, "or leaves such songs out");
  await start({ showRequester: false }); ok(rows().join().indexOf("requested by") === -1 && nowLine().indexOf("requested by") === -1, "who asked can be hidden");
  await start({ requestedByText: "from {name}!" }); ok(rows()[1].indexOf("Them · from Dan!") !== -1, "and worded your own way");
  await start({ requestedByText: "" }); ok(rows()[1].indexOf("·") === -1, "a blank wording shows nobody");
  await start({ showArtist: false }); ok(rows()[1].indexOf("Them") === -1 && rows()[1].indexOf("requested by Dan") !== -1, "the artist can be hidden on its own");
  await start({ showArtist: false, showRequester: false }); ok(parts(rowEls()[0])[0] === "Mine" && E("sq-now-sub").hidden, "and with both hidden only the title is left");

  section("how many, and the song playing");
  const many = []; for (let i = 1; i <= 9; i++) many.push(song("Song " + i, "Artist", "V" + i, i * 100));
  net(feed(many)); await start(); ok(rowEls().length === 5, "five songs are shown to begin with");
  await start({ rows: 2 }); ok(rowEls().length === 2 && rows()[0].indexOf("Song 1") === 0, "the number is a setting, and it shows the next ones first");
  await start({ rows: 99 }); ok(rowEls().length === 9, "up to fifteen (" + rowEls().length + ")");
  await start({ showNow: false }); ok(E("sq-now").hidden, "the song playing can be hidden");
  await start({ nowLabel: "" }); ok(nowLine() === "Dreams | Fleetwood Mac · requested by Alice", "and its label removed");
  net(feed([song("S", "A", "B", 1)], { now: null })); await start();
  ok(E("sq-now").classList.contains("keep") && !E("sq-now").hidden, "when nothing is playing it keeps its place, so the list does not jump");
  await start({ showNow: false }); ok(E("sq-now").hidden && !E("sq-now").classList.contains("keep"), "unless it is turned off");

  section("an empty queue");
  net(feed([])); await start();
  ok(note() === "No requests yet. Type !sr and a song to add one." && rowEls().length === 0, "says so, and says how to add one (" + note() + ")");
  await start({ emptyText: "Nothing yet" }); ok(note() === "Nothing yet", "in words you choose");
  await start({ emptyText: "" }); ok(note() === "", "or nothing at all");

  section("when the bot cannot be reached");
  net(feed([song("Valerie", "Amy Winehouse", "Bea", 200)])); await start();
  offline(); await start();
  ok(note() === "Waiting for the song request bot..." && rowEls().length === 0 && nowLine().indexOf("Dreams") === -1, "before it has ever answered, the widget says it is waiting (" + note() + ")");
  await start({ offlineText: "" }); ok(note() === "" && rowEls().length === 0, "and shows nothing if you would rather");
  net(feed([song("Valerie", "Amy Winehouse", "Bea", 200)])); await start();
  offline(); await wait(5100);
  ok(rowEls().length === 1 && note() === "", "one missed answer does not blank a list that was showing");
  await wait(5100); ok(rowEls().length === 1, "nor two");
  await wait(5100); ok(rowEls().length === 0 && note() === "Waiting for the song request bot...", "the third does, so a bot that has gone is not shown as if it were there");
  net(feed([song("Heroes", "David Bowie", "Cass", 460)])); await wait(5100);
  ok(rows()[0].indexOf("Heroes") === 0 && note() === "", "and when it comes back the queue returns");
  env.net(() => ({ ok: false, status: 500 })); await start(); ok(note() !== "", "an answer that is an error counts as a missed one");
  net(feed([], { ok: false, now: null })); await start(); ok(note() === "Waiting for the song request bot...", "a bot that cannot reach Spotify and has nothing to show is treated the same");
  net(feed([song("Kept", "A", "B", 1)], { ok: false })); await start(); ok(rows()[0].indexOf("Kept") === 0, "but one that has the last queue still shows it");

  section("answers that are not what was expected");
  for (const [what, json] of [["nothing", null], ["a number", 7], ["a string", "hello"], ["a list", []], ["an empty object", {}]]) {
    net(json); await start();
    ok(rowEls().length === 0 && !E("sq-list").children.length, what + " shows no songs, and does not stop it working");
  }
  net({ ok: true, now: 5, queue: "no" }); await start(); ok(rowEls().length === 0 && note() !== "" || rowEls().length === 0, "a queue that is not a list shows no songs");
  net(feed([{ artist: "No title" }, null, 4, song("Fine", "A", "B", 10), { title: "" }])); await start();
  ok(rowEls().length === 1 && rows()[0].indexOf("Fine") === 0, "rows with no title are skipped and the rest are shown");
  net(feed([{ title: "T", artist: 5, requested_by: 7, wait_seconds: "soon" }])); await start();
  ok(rowEls().length === 1 && rowEls()[0].children.length === 1, "odd types are made into text, and a time that is not a number is dropped (" + rows()[0] + ")");
  net(feed([song("<b>Bold</b> & <img src=x onerror=alert(1)>", "<i>x</i>", "<script>", -5)])); await start();
  ok(rows()[0].indexOf("<b>Bold</b> & <img src=x onerror=alert(1)>") === 0 && rows()[0].indexOf("<i>x</i> · requested by <script>") !== -1, "names are shown as typed, never as markup");
  ok(rowEls()[0].children.length === 1, "and a negative time is dropped");

  section("look");
  net(feed([song("S", "A", "B", 200)]));
  await start({ textSize: 7, titleScale: 1.5, rowGap: 0.6, radius: 10, outerFrame: false, borderWidth: 2, borderColor: "#FF0000", shadow: true, weight: 600, pad: 1, animate: false });
  const v = env.vars("sq-app");
  ok(v["--sq-size"] === "7cqw" && v["--sq-title"] === 1.5 && v["--sq-gap"] === "0.6em", "the size and spacing settings apply");
  ok(v["--w-radius"] === "calc(10 * 100cqw / 420)" && v["--w-border"] === "2px solid #FF0000" && v["--w-weight"] === 600 && v["--w-pad"] === 1 && v["--w-shadow"] !== "none", "the corner, outline, weight, padding and shadow settings apply");
  ok(E("sq-root").classList.contains("no-motion"), "and Animate off stops motion");
  await start({ showTitle: false }); ok(E("sq-title").hidden, "the title can be hidden");
  await start({ title: "Requests" }); ok(E("sq-title").textContent === "Requests", "and renamed");
  await start({ title: "" }); ok(E("sq-title").hidden, "a blank title hides it");
  await env.checkPresets("sq-app");
  await env.checkFrame("sq-app");
  await env.checkFill("sq-root");
  await env.checkDecor("sq-app");

  section("every setting is wired up");
  env.checkWired();
  env.checkNotice();
  env.finish();
})();
