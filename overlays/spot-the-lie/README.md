# Two Truths and a Lie Overlay

A StreamElements custom widget for a round of Two Truths and a Lie. You read out three statements, chat types A, B or C, and when the lie is revealed the card lights it up and says how many people spotted it.

<p align="center"><img src="docs/poll-open.png" alt="A soft black card with the options A, B and C, a countdown and vote bars" width="340"></p>

It has two parts. The **overlay** is a self-contained widget that works on its own. The **answer server** in [`server/`](server) is optional, and the website has it as a download with its [hosting steps](https://lee-it.co.uk/stream-overlays/spot-the-lie/hosting.html): it keeps your running order, answers your chatbot one reveal at a time, and lets the overlay reveal the lie by itself. It is built from the [Chat Poll](../chat-poll) overlay, so voting, undo, sounds and style settings work the same way.

<p><img src="docs/result.png" alt="A finished vote with option C lit under the label The lie was C" width="340"></p>

## Other layouts

**How it's shown**, in the Look settings, rearranges the card. What it says and every command stay the same.

| Choice | What you see |
|---|---|
| As it is now | The overlay as it has always looked |
| Cards side by side | Each statement on its own upright card |
| Case file | Statements typed on paper, like evidence |

## Running a round

**With the answer server and all three statements in your running order**, run `!lie next`. The card shows "Name's Answers" over "Spot the lie..", with a statement on each of A, B and C, and chat can vote at once. The answers stay up, even after the clock stops, until you run `!lie next` again to light the lie. You do not need `!lie start` first.

**Otherwise:**

1. Type `!lie start` as the streamer or a moderator. A vote opens on A, B and C. Use `!lie start 60s` for a longer one, or `!lie start Statement one, Statement two, Statement three` to put the words on screen.
2. Read the statements out. Chat votes with a letter or a number, one vote each, and can change it until the clock stops.
3. Reveal the lie in one of two ways:
   - **By hand:** type `!lie reveal B`.
   - **With the answer server:** run `!lie next` once for who it was, and again for the lie. The overlay puts the name in its heading, then marks the lie.

Five seconds after the reveal, the card changes to **Well Done** and the names of everyone whose vote was on the lie roll up like end credits, one to a line. The card leaves after ten seconds however long the list is, and the roll speeds up or slows down so the last name has gone by then. The heading, both timings and whether it happens at all are settings.

## Leaderboard

Everyone whose vote is on the lie when it is revealed earns a point. After **Well Done**, the card rests on the leaderboard until the next round starts. People level on points share a place. Use `!lie hide` to take it off the screen.

The points are saved with the widget, so they are still there after a refresh, **and next stream too**. Run `!lie clear scores`, or press **Clear leaderboard** in the editor, before a new game and after a practice round. `!lie reset` does not clear them, so an accidental one loses nothing. Taking a reveal back with `!lie back` or `!lie undo` takes its points with it.

A reveal ends the vote if it is still open. It also brings the card back if the result has already left the screen, so there is no rush to get to it before it hides.

## Answer server commands

These need the [answer server](server/README.md). The overlay runs them when it has your secret key, or your chatbot can.

| Command | What it does |
| --- | --- |
| `!lie next` | Takes the next step: first someone's three answers, then which one was the lie. |
| `!lie skip` | Skips whoever is up, or just their lie if their answers are showing. Nothing more is revealed. |
| `!lie back` | Goes back one step. Voting stays closed, and chat will have seen what was shown. |
| `!lie reset` | Goes back to the first person. The leaderboard is left as it is. |
| `!lie reload` | Reloads your running order and keeps your place. |

## Commands

| Command | What it does |
| --- | --- |
| `A`, `B` or `2` | Anyone: votes for that statement while voting is open. |
| `!lie start` | Opens a vote on A, B and C. |
| `!lie start 60s` | The same, with its own length. |
| `!lie start One, Two, Three` | A vote with the statements on screen. |
| `!lie reveal B` | Reveals B as the lie. A number works too. |
| `!lie end` | Stops voting without revealing. |
| `!lie add 20` | Adds 20 seconds. |
| `!lie restart` | Same options, votes wiped. |
| `!lie cancel` | Takes the vote down. |
| `!lie show results` / `!lie hide` | Shows or hides the result. |
| `!lie undo` | Steps back, including from a mistaken reveal. |
| `!lie show scores` | Shows the leaderboard again, once a lie has been revealed. |
| `!lie clear scores` | Starts the leaderboard again. |

Undo changes the card only. It does not move the answer server's place in the running order. It answers to `!lie` and Chat Poll to `!poll`, so the two can be on one stream.

## Quick start

1. In StreamElements, edit your overlay and add **+ Add Widget, Static/Custom, Custom Widget**.
2. Select the widget, open **Settings, Open Editor**, and paste each file from `widget/` into the matching tab: `widget.html` into HTML, `widget.css` into CSS, `widget.js` into JS, and `fields.json` into Fields.
3. Click **Done**.
4. To reveal from the answer server, [set it up](server/README.md), then put its address in **Reveals, Answer server address**.

## How the overlay stays free of spoilers

The overlay asks the server for one address, `/state`, every two seconds while an address is set. That address holds only what has already been read out: nothing before the first `!lie next`, then a name and their three statements, then which one was the lie. The upcoming answers are only reachable with your secret key. The overlay does not need the key to follow along. You can give it one in **Reveals, Secret key** so that it runs `!lie next` and the other server commands from chat itself, with no chatbot commands to set up. It still only draws what has been read out, but the key is then saved in the widget's settings, so [read what that means](server/README.md#6-add-the-chat-commands) first.

Anyone who learns the address can read `/state`, so treat it as being as public as your stream. If the server cannot be reached, voting carries on and `!lie reveal` still works.

If something goes wrong, `!lie back` undoes the last server step, and takes it off the card, while `!lie skip` skips a person. All the server commands are in [server/README.md](server/README.md).

A browser source that reloads does not replay the last reveal. If it reloads at the very moment of a reveal, use `!lie reveal` to put it on screen.

## Style presets

One setting picks the look. The same twenty-three presets, with the same colours, are in every overlay in this set, so overlays from this set match whichever you choose. This is how each one looks in this overlay. The presets are defined once, in the [kit](../../kit), and a test keeps this overlay in step with it.

<p><img src="docs/presets.png" alt="A grid of this overlay in each of the twenty-three style presets: Soft black, Text only, Soft white, Midnight blue, Sunset, Forest, Ocean, Rose, Neon, Cosy cabin, Cosy summer pastel, Celestial, Pastel goth, Pastel pink, Pastel sage, Fae green, Rainbow pride, Trans pride, Bi pride, Pan pride, Non-binary pride, Lesbian pride and Ace pride" width="760"></p>

| Preset | Look |
| --- | --- |
| Soft black (default) | See-through black with white text. |
| Text only (no box) | No box, frame or shadow: just the words, with a soft dark halo so they read over any picture. |
| Soft white | Frosted white with dark text. |
| Midnight blue | Deep navy with a periwinkle accent. |
| Sunset | Deep plum with orange and coral. |
| Forest | Deep green with a mint accent. |
| Ocean | Deep teal with an aqua accent. |
| Rose | Deep berry with a pink accent. |
| Neon | Near black with cyan and magenta. |
| Cosy cabin | Cream and brown, in Chicle. |
| Cosy summer pastel | Warm cream and coral, in Baloo 2. |
| Celestial | Deep purple and gold, in Cinzel. |
| Pastel goth | Charcoal and lilac, in Quicksand. |
| Pastel pink | Soft blush pink with rose, in Fredoka. |
| Pastel sage | Soft sage green with deep green, in Fredoka. |
| Fae green | Mossy green with a firefly lime accent, in Almendra. |
| Rainbow pride | A soft wash of the six rainbow stripes, in Fredoka. |
| Trans pride | Light blue, pink and white. |
| Bi pride | Magenta, purple and blue, with white text. |
| Pan pride | Pink, yellow and light blue. |
| Non-binary pride | Yellow, white, purple and black, softened so the text stays readable. |
| Lesbian pride | The orange to pink stripes. |
| Ace pride | Black, grey, white and purple, softened so the text stays readable. |

The last seven are pride presets, built from the stripes of the rainbow, trans, bi, pan, non-binary, lesbian and ace flags. The card or panel wears the flag as its background, with only as much of a wash over it as the text needs to stay readable, so flags with a black stripe come out softer. A bar is striped like the flag where an overlay has one, and the slices of a wheel and the options of a poll take their colours from the stripes in order. The colours follow each flag's published design.

Choose **Custom** to use the colour pickers and font instead. They are ignored while a preset is chosen.

## Dev harness

```sh
npm run dev
# then open http://localhost:8000/dev/
```

## Testing

```sh
npm test
```

`test/test-widget.js` drives the widget against a mock of the page, StreamElements and the answer server, covering voting, both ways of revealing and everything inherited from the chat poll. `test/test-server.js` runs the real server on a spare port with made-up answers, and checks that nothing unrevealed can be read without the key. `test/test-layout.js` renders the widget in headless Chromium, and skips itself if there is no browser.

## Compatibility and limitations

- None of this has been run against a live StreamElements overlay yet, so try a round off air first. The `debug` setting logs a failed request to the browser console.
- StreamElements shows the widget over `https`, so the answer server needs an `https` address too. The hosting steps use a Cloudflare Tunnel for that.
- Votes are counted per chat username, so a second account is a second vote.
- A reveal belongs to the latest vote that has not had one. If you skip a reveal, the next one lands on that card, so open a new vote for each person.
- Built for Twitch.

## Related overlays

These overlays share the same default look and the same twenty-three style presets, so they sit together on one stream.

- [Chat Poll Overlay](../chat-poll): quick polls voted on by typing an option.
- [Sub Goals Overlay](../sub-goals): sub and bits goals that fill as chat reaches them.
- [Subathon Overlay](../subathon): a subathon clock with a cap, power-ups and sub goals.
- [Spin Wheel Overlay](../spin-wheel): a wheel for giveaways, raffles and forfeits.
- [Squat Tracker Overlay](../squat-tracker): a running count driven by gifted sub bombs.
- [Rage Bar Overlay](../rage-bar): a bar chat fills with subs, bits and channel points.
- [Chat Counter Overlay](../counter): a counter chat commands change, for deaths, wins and anything else.
- [Leaderboard Overlay](../leaderboard): top gifters, cheerers and tippers.
- [Hype Meter Overlay](../hype-meter): a meter that chat activity fills, with levels.
- [Recent Activity Overlay](../recent-activity): the latest subs, gifts, bits, tips, follows and raids.
- [Stream Goals Overlay](../stream-goals): sub and bits goals that start again for each stream.
- [Reminder Overlay](../reminder): reminders you set from chat, which stay on screen until cleared.
- [Chat Feed Overlay](../chat-feed): on-screen chat with profile pictures and pronouns.
- [Camera Overlay](../camera): a framed window for your camera with a nameplate, and a cover that you and your moderators control from chat.
- [Now Playing Overlay](../now-playing): what you are playing, from Last.fm, Tuna, Spotify or Pear Desktop, with album art and a progress bar.

## Support

If this saves you time, you can support its development on Ko-fi:

[![Support on Ko-fi](https://img.shields.io/badge/Ko--fi-Support%20me-ff38b8?logo=ko-fi&logoColor=white)](https://ko-fi.com/journeyingjordan)

Thanks for using it.

## Contributing

Contributions are welcome. See [CONTRIBUTING.md](../../CONTRIBUTING.md).

## License

[MIT](../../LICENSE). The copyright notice, including the Ko-fi link, must be kept in copies and substantial portions of the code.
