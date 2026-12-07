# Stream Goals Overlay

A StreamElements custom widget that shows this stream's goals, such as 50 new subs and 5,000 bits, with a bar for each. It starts again by itself for every new stream, so you never have to remember to reset it, and when a goal is reached it can raise itself to a stretch goal.

<p align="center"><img src="docs/default.png" alt="A soft black rounded card titled Stream goals with a sub goal at 37 of 50, a bits goal at 3,200 of 5,000 and a tip goal named new pc at $1,250 of $5,000, each with a bar" width="380"></p>

It is a single self-contained widget in plain JavaScript, with no dependencies and nothing to install. For named goals that unlock rewards, such as "15 subs unlocks chat confessions", see the [Sub Goals Overlay](../sub-goals).

## Other ways to show it

**How it's shown**, in the Look settings, swaps the usual picture for another. What is counted, and every command, stays the same.

| Choice | What you see |
|---|---|
| As it is now | The overlay as it has always looked |
| Rings | A ring that closes as each goal fills |
| Upright bars | A bar for each goal, filling upward |
| Jars of coins | A jar for each goal |
| Rockets to the moon | A rocket that climbs as the goal fills |

## Features

- Stays put in OBS: the panel is always as tall as the box you draw, with its content in the middle, so it does not grow or shrink as entries come and go. Untick Fill the height of the box for a panel as tall as its content.
- Starts again for each stream: it notices a quiet gap between streams and begins afresh, or it can reset only when you ask, or on every load (see [Starting again](#starting-again)).
- Subs and bits: with optional tip and follow goals, each with its own label, goal and bar, and each switched on or off as you need, so only the goals you want take up room on screen.
- A donation goal: switch on the tip goal and name it for what it is for, such as "Tip goal: new pc". It counts money written your way: the symbol before or after the amount, a comma or a point for the decimal, and cents shown or not. Switch off the others if the donation goal is all you want.
- Gift bombs counted once: a gift of 10 counts 10, not once per recipient (see [How counting works](#how-counting-works)).
- Stretch goals and levels: when a goal is reached it celebrates, then raises itself by an amount you choose for each goal, and carries on. A small level beside the goal, such as "Level 2", counts the raises, and its wording is a setting. Each goal can also grow its raise by a multiple, so with a raise of 25 and a growth of 1.5 the goal climbs by 25, then 38, then 56, and so on.
- Sub points: optionally count tier 2 as 2 and tier 3 as 6, as Twitch does.
- Chat control: set or adjust a count, reset, pause and resume from chat.
- Wording: the labels, how a count reads and the reached text are settings, and each goal can be named for what it is for, so it reads "Tip goal: new pc".
- Sounds: optional sounds for progress and for a goal being reached.
- Customisable: around 55 settings cover the goals, wording, sizes, shape, outline, colours, fonts, sounds and animation.
- Saved: the counts survive a browser-source refresh.
- Tests and a dev harness: a local harness with a time machine and an automated test script, so a new stream can be simulated in a click.
- An outer frame in the accent colour, on by default in every preset, and switched off with one checkbox (the flag's stripes in the pride presets).
- Decorations: sparkles, hearts, stars, flowers, moons, snowflakes, bubbles, butterflies, clouds, leaves, paw prints, music notes or bows behind the words, scattered, along the edges, in the corners, a little way in from the corners or on the border, in the accent colour, a pride flag's colours or a colour of your own, twinkling, drifting or still. Off by default.

## Screenshots

**Reaching a goal.** A goal that is reached says so, and then raises itself if you have set a stretch amount.

<p><img src="docs/reached.png" alt="The sub goal showing Goal reached with a full bar, above a bits goal part way" width="380"></p>

**Your own look.** Choose Custom for the style preset and every colour, the font, the outline and the wording are settings.

<p><img src="docs/custom.png" alt="A pink stream goals card in a script font, with a tip goal named new pc" width="380"></p>

**Decorations.** A mix of sparkles, hearts and stars behind the words, here in the Trans pride preset.

<p><img src="docs/decorations.png" alt="Stream goals with a mix of sparkles, hearts and stars in the Trans pride preset" width="380"></p>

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
3. Click **Done**. The settings are grouped into Commands, Resetting, Subs goal, Bits goal, Tips goal, Follows goal, Counting, Sizes, Manual controls, Look, Custom colours, Sounds and Troubleshooting.
4. Size and position the widget. The text and bars scale with the box, and the card grows with the number of goals you show. If the box is too short for everything, the card shrinks to fit instead of running off the bottom (untick **Shrink to fit the box** under Look to turn that off).

The widget reads Twitch chat and events through StreamElements, so it works as soon as it is on an active overlay.

## How counting works

- **Subs.** A new sub, a resub and a gifted sub each count one. A resub counts once however many months it was for. Tick **Count Twitch sub points** if you would rather tier 2 counted 2 and tier 3 counted 6.
- **Gift bombs.** StreamElements reports a gift bomb as one announcement where `amount` is the real number of subs, then one follow-up per recipient where `amount` is a streak or lifetime figure (for example 170). The widget counts only the announcement, so a gift of 10 counts 10.
- **Bits.** Every cheer adds its bits. Bits spent through Blerp are counted too (see below).
- **Tips and follows.** Tips add their amount, in the currency of your StreamElements account, and each follow adds one. Both are switched off until you show their goals. Tips are kept to the cent, so a run of small ones adds up to exactly what was given, and there is no conversion between currencies: a tip in another one counts at the amount StreamElements reports. Bits, subs, follows and raids never count towards the tip goal.

Tick **debug** in Troubleshooting to log every event to the browser-source console.

## Starting again

A StreamElements widget cannot tell when you go live, so it works it out from quiet. While it is running it notes every 30 seconds that it is alive. When it loads, if it was last seen more than the **quiet gap** ago (6 hours by default), that was a different stream and the goals start at zero. If the overlay is simply left open between streams, the first event after a gap that long starts the new stream first, then counts.

That means a refresh in the middle of a stream, or OBS restarting, keeps your counts, while the next day's stream starts fresh. If you would rather decide yourself, set **When the goals start again** to *Only when I reset them*, or to *Every time the widget loads*. `!goals reset` and the **Start every goal again** button work in every mode.

## Stretch goals

Each goal has a **raise** amount. When the goal is reached it shows the reached text for a few seconds, then the goal goes up by that amount and the bar continues. A gift big enough to pass several goals at once raises it past all of them. Set the raise to 0 and the goal stays reached, with the bar full.

## Chat commands

The command word is a setting. Viewers can type `!goals show` to make the title pop, and everything else needs the broadcaster or, by default, a moderator.

| Command | What it does |
| --- | --- |
| `!goals set subs 30` | Sets a count. Use `subs`, `bits`, `tips` or `follows`. |
| `!goals add bits 500` | Adds to a count, with the bar filling, the sound and the celebration, as a real cheer does. A negative number takes some off without any celebration. |
| `!goals add tips 5.50` | Adds money to the tip goal. |
| `!goals reset` | Starts every goal again. |
| `!goals pause` and `!goals resume` | Stops and starts counting, for example before you go live. |
| `!goals show snapshot` and `!goals hide snapshot` | Shows, or hides, a snapshot for troubleshooting (see [Troubleshooting with a snapshot](#troubleshooting-with-a-snapshot)). |

An amount is a number: `500`, `5.50` or `5,50`. For tips it can also have a currency sign in front or behind, such as `$5`, or the symbol you set for tips, such as `5 kr`. Anything else is refused and changes nothing, and is never guessed at. That includes `1,250` (a comma could mean a thousands separator or a decimal, and a wrong guess would add the wrong number), `1e3` and `1k`.

## Every way bits can count

The bits goal adds up bits from each of these, and a cheer that arrives by more than one is counted once.

| Where the bits come from | How they reach the goal |
|---|---|
| A cheer, with or without a cheermote such as `Cheer100` or `RIPCheer15` | StreamElements sends it as a cheer. If it does not, the bits tag on the chat message is read instead (see below). |
| Blerp | Read from the message Blerp says in chat (see Blerp below). |
| Tangia | Through Mix It Up, with the `TangiaBits` function (see the README at the top of the repository). |
| Mix It Up's own Twitch bits | Passed on as cheers by the Mix It Up adapter. |
| Gigantify an Emote and Message Effects | Read from their chat messages, using your price for each (see below). |
| Anything else, by hand | `!goals add bits 500` in chat, or the editor buttons. |

## Gigantify an Emote and Message Effects

These two Power-ups are bits spent without a cheer. **Bits for each Gigantify an Emote** and **Bits for each Message Effect** are how many bits one of each adds to the goal. Both start at 100. The price can be different from one channel to another, so check yours and change the settings to match, or the goal will be quietly wrong. If you change a price on Twitch, change it here too. Set one to 0 to stop counting it by price.

Their chat messages are marked `gigantified-emote-message` and `animated-message`, which other chat tools report but Twitch does not describe, so this could change. If a message ever says how many bits were paid, that number is counted in place of your price. If StreamElements also sends a cheer of the same size from the same person, it counts once.

This has been tested against the shape those tools report and **not against live traffic**. Spend one of each and check the goal moved by what you paid. If it did not, turn on the `debug` setting, spend one again, and the log will show what arrived.

I cannot promise On-Screen Celebration in StreamElements, and this does not count it.

## Cheermotes in chat

A cheer such as `RIPCheer15` should reach the widget as a cheer from StreamElements, and then it counts as bits as it always has. If StreamElements does not send one, the chat message that carries it still says how many bits were spent, so the goal reads that as well.

Twitch puts a `bits` tag on a chat message only when bits were really spent on it, so a viewer typing `RIPCheer15` for nothing adds nothing. The message waits about four seconds for its cheer, and whichever arrives first counts while the other is dropped, so a cheer StreamElements sends both ways is never counted twice. A cheer counted this way fills the bar, pops the number and celebrates a reached goal like any other, and it is not counted while the goals are paused.

**Count a cheer from its chat message** switches it off. Nothing in the StreamElements documentation says for certain what a cheermote's message carries, so if bits still do not count, turn on the `debug` setting and cheer once: the log shows the raw events, and what it shows would tell me what to read.

## Blerp

Bits spent through the Blerp extension do not reach StreamElements as cheers, so nothing counts them by itself. What does show is the message Blerp says in chat, so the goal reads that instead.

Blerp says something like `blerp: Borgdorf shared 33 Max Verstappen for 100 bits (sound)`. The bits it names (100, not the 33) are added to the bits goal. Only a message from Blerp's own account counts, so a viewer typing the same words adds nothing. The account name is a setting (`blerp` to start), and **Count bits spent through Blerp** switches it off. They count like a cheer does, so the bar fills and a reached goal celebrates, and they are not counted while the goals are paused.

If your channel already shows Blerp's bits as cheers in StreamElements, switch the setting off so they are not counted twice.

Tangia is not read from chat. Its message does not say what an interaction cost, and I could not find any way to get that amount out of Tangia for StreamElements.

## Configuration

Every setting has a plain label in StreamElements, grouped as follows.

| Group | What it covers |
| --- | --- |
| Commands | The command word and who may use it. |
| Resetting | When the goals start again, and how many quiet hours mean a new stream. |
| Subs goal, Bits goal, Tips goal, Follows goal | Whether to show it, its label, what it is for (shown after the label), its goal and its raise amount. |
| Counting | Whether Blerp bits count and Blerp's chat account name, whether a cheer counts from its chat message when StreamElements sends none, your prices for Gigantify an Emote and Message Effects, sub points, how a count reads, the currency symbol and where it goes, the decimal and whether cents show, the reached text and how long it shows before a raise. |
| Sizes | Text, title and bar sizes, and the space between goals. |
| Manual controls | Buttons to start again, pause and resume. |
| Look | Title, the style preset, font, boldness, corners, padding, outer frame, outline, shadow, Animate and whether it fills the height of the box and whether it shrinks to fit it. |
| Custom colours | Panel, text, accent, bar and alert colours, used when the style preset is Custom. A checkbox there also lets the Panel opacity apply to any preset, not only Custom. |
| Decorations | The shape, where they go, how many, how big, how solid (the Decoration opacity, which is its own setting and not the panel's, and 1 is fully solid), their colour, and how they move. |
| Sounds | A sound and volume for progress and for a goal being reached, with Test buttons and a master mute. |
| Troubleshooting | A debug log of every event to the browser-source console, and a button that shows a snapshot of the settings and counts. |

The **outer frame** is a border round the widget in the preset's accent colour, on by default in every preset. Untick **An outer frame** under Look for none, or set the outline thickness to change how thick it is, since at 0 it has a default thickness that grows with the box. With the frame unticked, the outline is whatever you set, as before, in the outline colour. In a pride preset the frame is the flag's stripes, as a ring that follows the panel's corners.

The **decorations** are small shapes drawn behind the words: sparkles, hearts, stars, flowers, moons, snowflakes, bubbles, butterflies, clouds, leaves, paw prints, music notes, bows, or a mix of sparkles, hearts and stars. Choose one under **Decorations**, then where they go (scattered, along the inside of the edges, in the corners, a little way in from the corners (a couple of small shapes dotted near the top right and bottom right is a gentle look), or on the border with half of each outside it), how many (up to 24), how big, how solid, and whether they twinkle in place, drift upwards or stay still. They take the accent colour, or in a pride preset the colours of the flag in turn, or you can ask for the text colour, both in turn, or a colour of your own. On the border they need a little room round the widget in its box, since StreamElements shows only what is inside the box, and a panel that fills its box has none. Twinkling dips a little and drifting fades in and out, so choose Stay still, or turn Animate off, to keep them fully solid. With Animate off they stay still. They are off by default.

The full list, with defaults, is in [`widget/fields.json`](widget/fields.json). The colour and font pickers apply only when the style preset is **Custom**.

## Using it with Mix It Up

This overlay runs unchanged with Mix It Up. Choose Mix It Up at the top of [the website](https://jordan-lee-code.github.io/stream-overlays/) and set the overlay up there. The steps, and what differs from StreamElements, are in the [root README](../../README.md#using-an-overlay-with-mix-it-up).

## Local development

There is no build step and no dependencies. Serve this overlay's folder and open the dev harness:

```sh
npm run dev
# then open http://localhost:8000/dev/
```

The harness stands in for StreamElements. It sends subs, gifted subs, gift bombs of any size (with the per-recipient follow-ups StreamElements sends), bits, tips and follows, and chat commands as a viewer, moderator or broadcaster. A **time machine** skips the clock forward, so you can check how a long gap starts a new stream. Its **Every setting** section is generated from `widget/fields.json`, so it offers exactly what StreamElements will.

At the top of the harness, **Look and export** switches the style preset on the live widget, and can download or copy a `fields.json` with your current settings as its defaults. Paste that into the Fields tab of a new custom widget in StreamElements and it starts out looking the way it does here.

The **Design** panel under the copy buttons carries a look from one overlay to the next, so it only has to be set up once. Set the style preset, font, colours, shape, frame and decorations here, press **Save this design**, then open another overlay's dev page and press **Use saved design**. It can also be copied, downloaded as `design.json` or pasted in, and **Use my saved design whenever I open an overlay** applies it for you. Only the design travels, so each overlay's own wording and behaviour settings are left as they are, and anything an overlay does not have is skipped.

The **box-size bar** at the bottom of the stage sets the size of the widget's box in pixels, from two number boxes or a list of common sizes, and remembers it for next time. A StreamElements widget fills whatever box you draw for it, so drawing it in different boxes is the quickest way to see how it behaves. It is the same bar on every overlay's dev page.

The harness must be served over http (opening it as a file will not work), and fonts come from Google Fonts. It also shows a Ko-fi support button in the corner. That button belongs to the harness only and is not part of the widget, so it never appears on stream.

## Troubleshooting with a snapshot

When something looks wrong on stream, you can bring it into the dev page exactly as it was, settings, counts and time included, so it can be looked at calmly and tried again.

1. On the overlay, press **Show a snapshot for troubleshooting** under Troubleshooting, or type `!goals show snapshot` as a moderator. A box of text appears over the widget, already selected. It is also copied to the clipboard where the browser allows it, and written to the browser console, so it can be copied from there as well. In OBS, right-click the source and choose Interact to select and copy it. It hides again by itself after three minutes, or with `!goals hide snapshot`.
2. On the dev page, paste it into the **Troubleshooting import** panel and press **Load this**. The settings and the saved counts are put back, and the page's clock is set to when the snapshot was taken, so a goal part way through a stream is not treated as the start of a new one. A whole line copied from the console works as it is.

If the button shows nothing, or the browser will not let it copy, the **Data** tab of the StreamElements widget editor works too. Copy everything in it and paste it into the same panel. It brings across the settings only, with no counts and no clock, and leaves the counts on the dev page as they were. A Data tab that holds the settings of another widget changes nothing.

The same panel copies a snapshot of the dev page itself, to hand to someone else. A snapshot holds your settings, which can include the web address of a sound, and no passwords or tokens.

## Testing

```sh
npm test
```

This runs the real `widget/widget.js` headlessly against a small mock of the page and StreamElements, with a clock the test controls, and exits non-zero on any failure. It covers every way of counting including the gift bomb case, reaching and raising goals, starting again after a gap, in manual mode and on every load, every chat command and permission, saving across a refresh, every look setting and the sounds. It also checks the style presets against the shared palette, and that every setting in `fields.json` is read by the widget and every button does something.

## Project layout

```
widget/   the widget: HTML, CSS, JS and the StreamElements fields
dev/      the local dev harness, with its panels
test/     the automated tests
docs/     screenshots used in this README
```

## Compatibility and limitations

The widget uses the StreamElements events `onWidgetLoad` and `onEventReceived` with `message`, `subscriber-latest`, `cheer-latest`, `tip-latest`, `follower-latest` and `widget-button`, and `SE_API.store`.

It cannot see when a stream starts, so a new stream is recognised by a quiet gap. If you stream twice within the gap (two sessions in one day, say), the second continues the first's counts unless you reset it, or shorten the gap, with `!goals reset`. The gap only has to be shorter than the time between your streams and longer than any pause inside one.

Time only counts while the widget is running. A browser source that is closed does not note that it is alive, which is what lets the next load see the gap.

A StreamElements widget can read chat but cannot write to it, so `!goals show` makes the title pop instead of replying.

The JavaScript is plain ES5, so it can be pasted straight into the StreamElements editor.

## Related overlays

These overlays share the same default look and the same twenty-three style presets, so they sit together on one stream.

- [Sub Goals Overlay](../sub-goals): sub and bits goals that fill as chat reaches them.
- [Subathon Overlay](../subathon): a subathon clock with a cap, power-ups and sub goals.
- [Spin Wheel Overlay](../spin-wheel): a wheel for giveaways, raffles and forfeits.
- [Chat Poll Overlay](../chat-poll): quick polls voted on by typing an option.
- [Squat Tracker Overlay](../squat-tracker): a running count driven by gifted sub bombs.
- [Rage Bar Overlay](../rage-bar): a bar chat fills with subs, bits and channel points.
- [Chat Counter Overlay](../counter): a counter chat commands change, for deaths, wins and anything else.
- [Leaderboard Overlay](../leaderboard): top gifters, cheerers and tippers.
- [Hype Meter Overlay](../hype-meter): a meter that chat activity fills, with levels.
- [Recent Activity Overlay](../recent-activity): the latest subs, gifts, bits, tips, follows and raids.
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
