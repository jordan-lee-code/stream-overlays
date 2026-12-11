/* Headless test for the alert box. Runs the real widget/widget.js against a small mock of the page and StreamElements, with a
   clock the test controls. */
const env = require("./mock")(require("path").join(__dirname, ".."));
const { ok, section, load, reload, boss, chat, button, wait, E, storeData, audioLog } = env;
const skip = async ms => { env.fake += ms; await wait(400); };
const shown = () => !E("ab-root").hidden;
const head = () => E("ab-head").children.map(c => c.textContent).join("");
const fire = (l, e) => env.ev(l, e);
const L = o => load(Object.assign({ duration: 1, gap: 0 }, o));
const next = () => wait(1150);

(async () => {
  section("each kind of alert");
  const cases = [
    ["follower-latest", { name: "Alice" }, "Alice followed!"],
    ["subscriber-latest", { name: "Bea", amount: 1 }, "Bea subscribed!"],
    ["subscriber-latest", { name: "Cass", amount: 14, message: "hi" }, "Cass subscribed for 14 months!"],
    ["subscriber-latest", { gifted: true, bulkGifted: true, sender: "Dev", name: "Dev", amount: 5 }, "Dev gifted 5 subs!"],
    ["subscriber-latest", { gifted: true, sender: "Dev", name: "Eli", amount: 1 }, "Dev gifted a sub to Eli!"],
    ["cheer-latest", { name: "Eli", amount: 1500 }, "Eli cheered 1,500 bits!"],
    ["tip-latest", { name: "Fern", amount: 5.5 }, "Fern tipped \u00a35.50!"],
    ["raid-latest", { name: "Gus", amount: 42 }, "Gus is raiding with 42!"]];
  for (const [listener, event, words] of cases) {
    await L(); ok(!shown(), "nothing shows before anything happens");
    fire(listener, event); ok(shown() && head() === words, words + " (" + head() + ")");
  }
  await L(); fire("redemption-latest", { name: "Hana", item: "Hydrate" }); ok(!shown(), "redemptions are off until switched on");
  await L({ showRedemption: true }); fire("redemption-latest", { name: "Hana", item: "Hydrate" }); ok(head() === "Hana redeemed Hydrate", "and then alert (" + head() + ")");
  await L({ showRedemption: true, rewardNames: "Posture, stretch" }); fire("redemption-latest", { name: "H", item: "Hydrate" }); ok(!shown(), "only for the rewards named");
  fire("redemption-latest", { name: "H", item: "Stretch" }); ok(shown(), "matched whatever the capitals");

  section("what raises no alert");
  await L(); fire("subscriber-latest", { gifted: true, isCommunityGift: true, sender: "D", name: "R", amount: 170 }); ok(!shown(), "the follow-ups of a gift to a crowd");
  fire("cheer-latest", { amount: 0 }); fire("tip-latest", { amount: -1 }); fire("subscriber-latest", { gifted: true, bulkGifted: true, amount: 0 }); ok(!shown(), "empty amounts");
  await L({ minBits: 100, minTip: 3, minRaid: 10 }); fire("cheer-latest", { amount: 99 }); fire("tip-latest", { amount: 2 }); fire("raid-latest", { amount: 9 }); ok(!shown(), "anything under the smallest you set");
  await L({ showFollow: false }); fire("follower-latest", { name: "A" }); ok(!shown(), "a kind that is switched off");
  await L(); fire("follower-latest", { name: "A" }); await next(); fire("follower-latest", { name: "a" }); ok(!shown(), "the same person following again");

  section("one at a time");
  await L(); fire("follower-latest", { name: "One" }); fire("follower-latest", { name: "Two" }); ok(head() === "One followed!", "the first shows");
  await next(); ok(head() === "Two followed!" && shown(), "then the second (" + head() + ")");
  await next(); ok(!shown(), "and then nothing");
  await L({ duration: 30 }); fire("follower-latest", { name: "One" }); fire("follower-latest", { name: "Two" }); boss("!alert skip"); await wait(100); ok(head() === "Two followed!", "!alert skip moves on");
  boss("!alert replay"); boss("!alert skip"); await wait(100); ok(head() === "Two followed!" && shown(), "!alert replay shows the last one again");
  await L(); boss("!alert pause"); fire("follower-latest", { name: "Held" }); ok(!shown(), "paused, they wait");
  button("testRaid"); ok(shown() && head().indexOf("raiding") !== -1, "though a test still shows");
  await next(); ok(!shown(), "and the held one stays held");
  boss("!alert resume"); ok(head() === "Held followed!", "resume lets it through");
  await L(); boss("!alert pause"); fire("follower-latest", { name: "X" }); boss("!alert clear"); boss("!alert resume"); ok(!shown(), "!alert clear throws away what is waiting");
  await L(); chat("!alert test follow", { nick: "viewer" }); chat("!alert pause", { nick: "viewer" }); ok(!shown(), "a viewer cannot do any of that");
  fire("follower-latest", { name: "Z" }); await reload(); boss("!alert replay"); ok(head() === "Z followed!", "the last alert is still there after a refresh (" + head() + ")");

  section("messages, pictures and sounds");
  await L(); fire("cheer-latest", { name: "<b>x</b>", amount: 5, message: "<img src=x>" }); ok(head().indexOf("<b>x</b>") === 0 && E("ab-message").textContent === "<img src=x>", "names and messages are only ever text");
  await L({ showMessage: false }); fire("cheer-latest", { name: "A", amount: 5, message: "hello" }); ok(E("ab-message").hidden, "messages can be left off");
  await L({ imageBits: "https://example.com/a.gif" }); fire("cheer-latest", { name: "A", amount: 5 }); ok(!E("ab-image").hidden && E("ab-image").src === "https://example.com/a.gif", "a picture for a kind");
  await L({ imageBits: "javascript:alert(1)" }); fire("cheer-latest", { name: "A", amount: 5 }); ok(E("ab-image").hidden, "an address that is not a picture is left alone");
  await L({ soundTip: "https://example.com/t.mp3" }); audioLog.length = 0; fire("tip-latest", { name: "A", amount: 1 }); ok(audioLog.length === 1, "its sound plays");
  await L({ soundTip: "https://example.com/t.mp3", mute: true }); audioLog.length = 0; fire("tip-latest", { name: "A", amount: 1 }); ok(audioLog.length === 0, "unless muted");

  section("variations by size, and video");
  const tiers = { v1Kind: "bits", v1Min: 1000, v1Text: "{name} went big: {amount}!", v1Image: "https://example.com/big.mp4",
    v2Kind: "bits", v2Min: 5000, v2Text: "{name} broke the bank!", v3Kind: "raid", v3Min: 100, v3Text: "A huge raid from {name}!" };
  await L(tiers); fire("cheer-latest", { name: "A", amount: 100 }); ok(head() === "A cheered 100 bits!" && E("ab-video").hidden, "under every variation the usual alert shows (" + head() + ")");
  await L(tiers); fire("cheer-latest", { name: "B", amount: 1500 }); ok(head() === "B went big: 1,500!" && !E("ab-video").hidden && E("ab-video").src === "https://example.com/big.mp4" && E("ab-image").hidden, "a bigger one gets its variation, with a video (" + head() + ")");
  await L(tiers); fire("cheer-latest", { name: "C", amount: 9000 }); ok(head() === "C broke the bank!", "the one asking most wins (" + head() + ")");
  await L(tiers); fire("raid-latest", { name: "D", amount: 150 }); ok(head() === "A huge raid from D!", "each kind has its own (" + head() + ")");
  await L(tiers); fire("tip-latest", { name: "E", amount: 9000 }); ok(head().indexOf("E tipped") === 0, "and others are untouched");
  await L({ imageFollow: "https://example.com/a.webm?x=1" }); fire("follower-latest", { name: "v" }); ok(!E("ab-video").hidden, "a usual picture can be a video too");

  section("read aloud, where the app makes the sound");
  let made;
  env.net(() => new Promise(done => { made = done; }));
  await L(); audioLog.length = 0; fire("cheer-latest", { name: "Slow", amount: 5, message: "hi", speech: "/speech/slow" }); fire("follower-latest", { name: "Next" });
  await wait(5000); ok(!shown() && audioLog.length === 0, "the alert waits for its voice, and so does the one behind it");
  made({}); await wait(100); ok(shown() && head() === "Slow cheered 5 bits!", "and shows once it is made (" + head() + ")");
  await L({ duration: 30 }); fire("cheer-latest", { name: "Slow", amount: 5, speech: "/speech/slow" }); fire("follower-latest", { name: "Next" });
  await wait(100); boss("!alert skip"); await wait(100); ok(head() === "Next followed!", "one skipped while it waits never shows (" + head() + ")");
  made({}); await wait(100); ok(head() === "Next followed!", "even when its voice turns up later");
  env.net(() => { throw new Error("offline"); });
  await L(); audioLog.length = 0; fire("cheer-latest", { name: "A", amount: 5, speech: "/speech/gone" }); await wait(700); ok(shown() && audioLog.length === 0, "a voice that cannot be made does not lose the alert");
  env.net(() => ({}));
  await L(); audioLog.length = 0; fire("cheer-latest", { name: "A", amount: 5, message: "hi", speech: "/speech/abc" }); await wait(700); ok(audioLog.length === 1, "the message is read (" + audioLog.length + ")");
  await L({ readAloud: false }); audioLog.length = 0; fire("cheer-latest", { name: "A", amount: 5, speech: "/speech/abc" }); await wait(700); ok(audioLog.length === 0, "unless switched off");
  await L({ mute: true }); audioLog.length = 0; fire("tip-latest", { name: "A", amount: 5, speech: "/speech/abc" }); await wait(700); ok(audioLog.length === 0, "or muted");
  await L(); audioLog.length = 0; fire("tip-latest", { name: "A", amount: 5, speech: "javascript:alert(1)" }); await wait(700); ok(audioLog.length === 0, "an address that is not sound is left alone");

  await env.checkFill("ab-root");
  await env.checkDecor("ab-app");

  section("every setting is wired up");
  env.checkWired();
  env.checkNotice();
  env.finish();
})();
