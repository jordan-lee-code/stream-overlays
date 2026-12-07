# Chat Poll Overlay

A StreamElements custom widget for quick chat polls. A moderator types one line, a countdown starts, the bars fill as chat votes by typing an option, and the widget declares what chat chose.

<p align="center"><img src="docs/poll-open.png" alt="A soft black poll card with three options, a countdown and vote bars" width="340"></p>

It was built for rounds like Two Truths and a Lie, but it suits any quick vote. It is one self-contained widget in plain JavaScript, with no dependencies and nothing to install.

## Other ways to show it

**How it's shown**, in the Look settings, swaps the usual picture for another. What is counted, and every command, stays the same.

| Choice | What you see |
|---|---|
| As it is now | The overlay as it has always looked |
| Columns | A column for each option |
| Donut | A ring split by share, with a key |
| Horse race | A horse for each option, running toward the finish |
| Tug of war (two options) | Two figures on a rope; with three or more options it becomes the horse race |

## Features

- One line opens a poll: `!poll start Pizza, Tacos, Sushi` puts the options on screen and starts the clock. Two to eight options.
- Flexible votes: the option text, its number or its letter all count.
- One person, one vote, with room to change your mind until the clock runs out.
- Live or blind: show the bars filling as votes land, or hide the counts until the poll ends.
- Declares a result: when the clock runs out or the poll is ended early. A tie is shown as a tie, or broken at random if you prefer.
- Rolling back: restart, extend, cancel and a multi-step undo, so a mistimed poll is a quick fix.
- Survives a refresh: the clock is stored as a wall-clock time, so a reloaded browser source returns with the same votes and the right time left.
- Stays one size: the card always fills its box, so nothing on stream moves when the words or counts change. Text too long for its space is made smaller.
- A shared look: the default is a see-through black card with white text in BioRhyme, the same as the other overlays in this set.
- Customisable: more than 100 settings cover the shape, spacing, text, colours and fonts of every part of the card, the wording, sounds and animation.
- Sounds: optional sounds when a poll opens, when a vote is counted, for each of the last seconds, and when the result is declared.
- Testable offline: a local dev harness and two automated test scripts.
- An outer frame in the accent colour, on by default in every preset, and switched off with one checkbox (the flag's stripes in the pride presets).
- Decorations: sparkles, hearts, stars, flowers, moons, snowflakes, bubbles, butterflies, clouds, leaves, paw prints, music notes or bows behind the words, scattered, along the edges, in the corners, a little way in from the corners or on the border, in the accent colour, a pride flag's colours or a colour of your own, twinkling, drifting or still. Off by default.

## Screenshots

**A result.** When the poll ends the winner is highlighted and the rest are dimmed.

<p><img src="docs/result.png" alt="A finished poll with the winning option highlighted under the label Chat says" width="340"></p>

**Your own look.** Every part of the card is a setting. This one uses custom colours, an outline, a different font for the heading and pink option colours. You can also pick any of the twenty-three [style presets](#style-presets) with one setting.

<p><img src="docs/custom.png" alt="A poll card in a customised pink theme with a script heading" width="340"></p>

**Decorations.** Stars behind the words, in the corners, here in the Neon preset.

<p><img src="docs/decorations.png" alt="Chat poll with stars, in the corners in the Neon preset" width="300"></p>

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

The last seven are pride presets, built from the stripes of the rainbow, trans, bi, pan, non-binary, lesbian and ace flags. The card or panel wears the flag as its background, with only as much of a wash over it as the text needs to stay readable, so flags with a black stripe come out softer. A bar is striped like the flag where an overlay has one, and the slices of a wheel and the options of a poll take their colours from the stripes in order. The colours follow each flag's published design,.

Choose **Custom** to use the colour pickers and font instead. They are ignored while a preset is chosen.

## Quick start

1. In StreamElements, edit your overlay and add **+ Add Widget, Static/Custom, Custom Widget**.
2. Select the widget, open **Settings, Open Editor**, and paste each file from `widget/` into the matching tab: `widget.html` into HTML, `widget.css` into CSS, `widget.js` into JS, and `fields.json` into Fields.
3. Click **Done**. The settings are grouped into Commands, Poll rules, Copy, Card, Text, Look, Custom colours, Animation, Sounds and Manual controls.
4. Size the widget box to however large you want the poll. **The card always fills the box and stays that size**, from a poll opening to its result, and it renders at full resolution at any size.

If you would rather import, `npm run build` writes `dist/chat-voting.overlay.json`. StreamElements does not document its overlay import format, so pasting the files in (above) is the reliable route.

## Chat commands

Every command word is configurable. The defaults are:

| Command | Who | What it does |
| --- | --- | --- |
| `!poll start Pizza, Tacos, Sushi` | broadcaster, mods | Opens a poll on those options. |
| `!poll start 60s Pizza, Tacos, Sushi` | broadcaster, mods | The same, with a 60 second clock for this poll only. |
| `!poll end` | broadcaster, mods | Stops now and declares the result. |
| `!poll add 20` | broadcaster, mods | Adds seconds to a running poll. Bare, it adds 15. |
| `!poll restart` | broadcaster, mods | Same options, votes wiped, full clock again. |
| `!poll cancel` | broadcaster, mods | Bins the poll and declares nothing. |
| `!poll undo` | broadcaster, mods | Rolls back the last thing that happened. |
| `!poll show results` | broadcaster, mods | Puts the last result back on screen. |
| `!poll hide` | broadcaster, mods | Takes the card off screen now. |
| `3`, `C` or `tacos` | anyone | Casts a vote. |

Whether moderators can run polls, or only the broadcaster, is a setting.

## How chat votes

A message counts as a vote only if the **whole message** is one of the options, its number or its letter. So `2`, `#2`, `B`, `b` and the option text all land on the same option, while "I think it's B but who knows" counts as nothing. That strictness is deliberate: in a chat where people discuss the options while they vote, counting every mention would turn conversation into votes. A setting switches to matching an option anywhere in a message if you want it generous.

In a letters-only poll such as `!poll start A, B, C` the labels are ignored when matching and only position counts, so `!poll start B, A, C` shows as A, B, C and a vote for `B` lands on the second row, the one chat can see. A poll like `!poll start A, B, Z` keeps all its labels.

## Taking a poll back

Polls go wrong in front of people: the poll opens while the rules are still being explained, or the clock runs out while half of chat is still reading. There are four ways back, and they mean different things.

| Command | What it does |
| --- | --- |
| `!poll restart` | Same options, votes wiped, full clock. For "hang on, nobody was ready". |
| `!poll add 20` | Adds time to a poll that is still running. |
| `!poll cancel` | Bins the poll completely. |
| `!poll undo` | Steps backwards through what just happened. |

Every step that changes or destroys a poll takes a snapshot first, so `!poll undo` can walk back through ending, cancelling or restarting a poll, and through a poll that was replaced because the next was opened too early. Press it repeatedly to climb back up the history, six deep.

Undoing a poll that was ended **early** gives back the time that was left on the clock. Undoing a poll that **ran out** reopens it on a short grace window instead (15 seconds by default), because restoring an expired clock would just end it again immediately.

## Configuration

Every setting has a plain label in StreamElements, grouped as follows.

| Group | What it covers |
| --- | --- |
| Commands | The command words and who may use them. |
| Poll rules | The default duration, changing your vote, exact or loose matching, live or blind results, tie handling, the undo grace window, how long a result stays on screen and how many seconds from the end the timer pulses. |
| Copy | The heading, the result and tie labels, the hint line, the words for vote and votes, and a troubleshooting overlay. |
| Card | **Text size**, corner roundness, padding, spacing, an outer frame, an outline, shadows, the tail and tilt of the timer and result label, and the size of each option's bar. |
| Text | The size and boldness of the heading, countdown, result label, options, letter chips, counts and footer, an own font for the heading, and the opacity of counts, footer and options that did not win. |
| Look and Custom colours | One of the twenty-three shared style presets (Soft black by default) or Custom colours and font, with a colour for every part and each of the eight options, and an opacity for the panel. A checkbox in Custom colours also lets the Panel opacity apply to any preset, not only Custom. |
| Decorations | The shape, where they go, how many, how big, how solid (the Decoration opacity, which is its own setting and not the panel's, and 1 is fully solid), their colour, and how they move. |
| Animation | One switch for all animation, and how long the bars, the card and the pulse take. |
| Sounds | A sound and volume for a poll opening, a vote, each of the last seconds and the result, plus a master mute. |
| Manual controls | Buttons to start a demo poll, add time, end, restart, cancel and undo, and to test each sound. |

The **outer frame** is a border round the widget in the preset's accent colour, on by default in every preset. Untick **An outer frame** under Card for none, or set the outline thickness to change how thick it is, since at 0 it has a default thickness that grows with the box. With the frame unticked, the outline is whatever you set, as before, in the outline colour. In a pride preset the frame is the flag's stripes, as a ring that follows the panel's corners.

The **decorations** are small shapes drawn behind the words: sparkles, hearts, stars, flowers, moons, snowflakes, bubbles, butterflies, clouds, leaves, paw prints, music notes, bows, or a mix of sparkles, hearts and stars. Choose one under **Decorations**, then where they go (scattered, along the inside of the edges, in the corners, a little way in from the corners (a couple of small shapes dotted near the top right and bottom right is a gentle look), or on the border with half of each outside it), how many (up to 24), how big, how solid, and whether they twinkle in place, drift upwards or stay still. They take the accent colour, or in a pride preset the colours of the flag in turn, or you can ask for the text colour, both in turn, or a colour of your own. On the border they need a little room round the widget in its box, since StreamElements shows only what is inside the box, and a panel that fills its box has none. Twinkling dips a little and drifting fades in and out, so choose Stay still, or turn Animate off, to keep them fully solid. With Animate off they stay still. They are off by default.

The full list, with defaults, is in [`widget/fields.json`](widget/fields.json). The colour and font pickers apply only when the style preset is **Custom**.

**Text size** can only make the text smaller than the largest that fits. The size of the card is the size of the widget box.

### Troubleshooting overlay

Tick **Troubleshooting** in the Copy group and a line of measurements appears along the bottom of the widget box: the room available, what the card wanted, the size setting and the factor it settled on, what the card became, and whether the font had loaded. `OVERFLOW` at the end means something is spilling past its container. It sits outside the card so that it does not change what it measures. Turn it off before going live.

## Chat bot messages

A StreamElements widget can read chat but cannot write to it, so the widget never confirms a vote in chat. The confirmation is the bar moving. If you would like chat to see instructions, add StreamElements **chatbot commands** with messages like these, each short enough for one Twitch message:

For moderators, for example as `!votecommands`:

```
Chat Voting - Mods start a poll: !poll start Pizza, Kebab, Coleslaw (45s by default, or !poll start 60s A, B, C for a different clock). Chat votes by typing the letter, the number, or the option itself. Running it: !vote end declares now | !vote extend 20 adds time | !vote restart same options fresh | !vote cancel bins it | !vote undo rolls back the last thing | !vote results re-shows | !vote hide clears it
```

For chatters, for example as `!votehelp`:

```
How to vote - When a poll is on screen, type the letter (A), the number (1), or the option itself (Coleslaw). It needs to be the whole message on its own, so "I reckon it's B" won't count. One vote each, and you can change your mind right up until the clock runs out, whichever you sent last is the one that counts.
```

Both quote the default command words, so edit them if you rename any.

## Using it with Mix It Up

This overlay runs unchanged with Mix It Up. Choose Mix It Up at the top of [the website](https://jordan-lee-code.github.io/stream-overlays/) and set the overlay up there. The steps, and what differs from StreamElements, are in the [root README](../../README.md#using-an-overlay-with-mix-it-up).

## Local development

There is no build step and no dependencies. Serve this overlay's folder and open the dev harness:

```sh
npm run dev
# then open http://localhost:8000/dev/
```

The harness stands in for StreamElements. It opens polls, can simulate a rush of voters (each with a distinct name, so the total can be checked exactly), and shows the widget box at half the real 1920 by 1080 size to start with, so what wraps in the preview wraps on stream. Its **Every setting** section is generated from `widget/fields.json`, so it offers exactly what StreamElements will, and each sound setting has a **Use a test beep** button. The local dev page also shows a Ko-fi support button in the corner. That button belongs to the harness only and is not part of the widget, so it never appears on stream.

At the top of the harness, **Look and export** switches the style preset on the live widget, and can download or copy a `fields.json` with your current settings as its defaults. Paste that into the Fields tab of a new custom widget in StreamElements and it starts out looking the way it does here.

The **Design** panel under the copy buttons carries a look from one overlay to the next, so it only has to be set up once. Set the style preset, font, colours, shape, frame and decorations here, press **Save this design**, then open another overlay's dev page and press **Use saved design**. It can also be copied, downloaded as `design.json` or pasted in, and **Use my saved design whenever I open an overlay** applies it for you. Only the design travels, so each overlay's own wording and behaviour settings are left as they are, and anything an overlay does not have is skipped.

The **Troubleshooting import** panel brings a problem seen on stream into the dev page. In the StreamElements widget editor open the **Data** tab, copy everything in it, paste it into the panel and press **Load this**: the settings come across as they are on stream, and anything the Data tab does not hold stays as it was. A Data tab that holds another widget's settings changes nothing.

The **box-size bar** at the bottom of the stage sets the size of the widget's box in pixels, from two number boxes or a list of common sizes, and remembers it for next time. A StreamElements widget fills whatever box you draw for it, so drawing it in different boxes is the quickest way to see how it behaves. It is the same bar on every overlay's dev page.

The harness must be served over http (opening it as a file will not work), and fonts come from Google Fonts.

## Testing

```sh
npm test
```

This runs two scripts. `test/test-widget.js` drives the real `widget/widget.js` headlessly against a small mock of the page and StreamElements. It covers option parsing, all three ways of voting, one vote per person, changing a vote, permissions, results and ties, blind and letters-only polls, every rollback command, refreshing mid-poll, the clock expiring, escaping HTML in options (option text comes from chat, so it is escaped before it is rendered), and a rush of two thousand voters counted exactly. It also covers every wording, look and colour setting, the sounds and the animation switch, and checks that every field in `fields.json` is read by the widget.

`test/test-layout.js` covers what a mock cannot see: it renders the real widget in headless Chromium across many combinations of box size, size setting and poll, and checks that no row overflows the card, nothing is cut off, no statement wraps past two lines, and the bars and counts line up. It needs a `chromium` on your `PATH` and downloads the font, and it skips itself cleanly if there is no browser.

Both exit non-zero on any failure.

## Project layout

```
widget/   the widget: HTML, CSS, JS and the StreamElements fields
dev/      the local dev harness
test/     the automated test scripts
build/    builds the optional overlay import file into dist/
docs/     screenshots used in this README
```

## Compatibility and limitations

- Votes are counted per chat username. Someone determined to vote twice from a second account can, and no overlay widget can see enough to stop that, so it suits a game round among friends better than a decision that matters.
- The card never changes size to suit its words. Each part keeps its place, even while empty, and long text is made smaller to fit its own space. Extremely long options in a small box can become small or be trimmed, so give the poll a bigger box if so.
- Eight options is the cap, because the letters run A to H.
- The poll and its undo history are saved to the StreamElements widget store, so a browser-source refresh mid-poll loses nothing. The saved payload grows with the number of voters (roughly 26 KB for two thousand), which has not been tested against a real store at much larger sizes.
- Built for Twitch.

The widget uses the StreamElements events `onWidgetLoad`, `onEventReceived` with `message` and `widget-button`, and `SE_API.store`. The JavaScript is plain ES5, so it can be pasted straight into the StreamElements editor.

## Related overlays

These overlays share the same default look and the same twenty-three style presets, so they sit together on one stream.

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
