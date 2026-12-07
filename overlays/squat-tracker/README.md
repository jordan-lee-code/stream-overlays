# Squat Tracker Overlay

A StreamElements custom widget that keeps a running squat count, driven by gifted sub bombs. For every whole block of gifted subs (5 by default) it adds a block of squats (5 by default), and the streamer or a moderator can adjust it from chat.

<p align="center"><img src="docs/default.png" alt="A soft black rounded sticker showing the number 15 and the caption squats" width="340"></p>

It is a single self-contained widget in plain JavaScript, with no dependencies and nothing to install.

## Other ways to show it

**How it's shown**, in the Look settings, swaps the usual picture for another. What is counted, and every command, stays the same.

| Choice | What you see |
|---|---|
| As it is now | The overlay as it has always looked |
| A little squatting figure | A figure who squats each time the count changes |

## Features

- Gift bombs become squats: counted in whole blocks and rounded down, so a gift of 16 subs adds 15 squats and a gift of 27 adds 25.
- Gift bombs counted once: not once per recipient (see [How counting works](#how-counting-works)).
- Chat control: adjust, set, reset, lock and unlock the count from chat, for the broadcaster or moderators.
- A lock for the workout: stop new gifts adding to the pile while squats are being done, while manual changes keep working.
- Scales to its box: the number fills whatever size you draw the widget in StreamElements.
- A shared look: the default is a see-through black panel with white text in BioRhyme, the same as the other overlays in this set.
- Customisable: around 60 settings cover the shape, spacing, outline, shadows, tilt, sizes, weights and colours of every part of the sticker, the floating text, sounds and animation.
- Counting options: carry leftover subs between gifts, count single gifts, new subs and resubs, and cap the count.
- Sounds: optional sounds when a gift adds squats and when the count is locked or unlocked.
- Saved: the count and the lock survive a browser-source refresh.
- Testable offline: a local dev harness and an automated test script, no live stream needed.
- An outer frame in the accent colour, on by default in every preset, and switched off with one checkbox (the flag's stripes in the pride presets).
- Decorations: sparkles, hearts, stars, flowers, moons, snowflakes, bubbles, butterflies, clouds, leaves, paw prints, music notes or bows behind the words, scattered, along the edges, in the corners, a little way in from the corners or on the border, in the accent colour, a pride flag's colours or a colour of your own, twinkling, drifting or still. Off by default.

## Screenshots

**Locked.** `!squats lock` stops new gifts adding to the count and shows a padlock, so chat can see why a bomb did not move the number.

<p><img src="docs/locked.png" alt="The sticker with a small padlock in its corner" width="340"></p>

**Your own look.** Every part is a setting. This one uses custom colours, an outline, rounder corners, a tilt, a lighter caption and a tail. You can also pick any of the twenty-three [style presets](#style-presets) with one setting.

<p><img src="docs/custom.png" alt="A pink sticker with a light outline, a tilt and the caption squats today" width="340"></p>

**Decorations.** Hearts on the sticker's border, half of each outside it, here in the Pastel pink preset.

<p><img src="docs/decorations.png" alt="The squat sticker in the Pastel pink preset with small hearts round its border, half of each outside it" width="300"></p>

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
3. Click **Done**. The settings are grouped into Commands, Squat rule, Look, Sticker, Text, Look, Custom colours, Animation, Sounds and Manual controls.
4. Size and position the widget. The number scales with the box.

The widget reads Twitch chat and sub events through StreamElements, so the counting and commands work as soon as it is on an active overlay.

If you would rather import, `npm run build` writes `dist/squat-tracker.overlay.json`. StreamElements does not document its overlay import format, so pasting the files in (above) is the reliable route.

## How counting works

Gifted subs are counted in whole blocks and rounded down:

- a gift of **5** subs adds **5** squats
- a gift of **16** subs adds **15** squats (three whole blocks of five)
- a gift of **27** subs adds **25** squats (five whole blocks)
- a gift of **4** subs, or a single gifted sub, adds nothing, because it has not filled a block

Both numbers are settings. Only **gifted** subs move the counter. Someone subscribing themselves, or resubbing, leaves the count where it is.

StreamElements reports a gift bomb as several events: one announcement where `amount` is the real number of subs, then one follow-up per recipient where `amount` is a streak or lifetime figure (for example 170). The widget counts only the announcement, so a gift of 16 adds 15 squats once. Tick **debug** in the Squat rule group to log every event to the browser-source console.

## Chat commands

Every command word is configurable. The defaults are:

| Command | Who | What it does |
| --- | --- | --- |
| `!squats show` | anyone | Gives the sticker a small pop. It is always on screen. |
| `!squats subtract 5` | broadcaster, mods | Takes 5 off. |
| `!squats add 5` or `!squats add 5` | broadcaster, mods | Adds 5. |
| `!squats set 30` or `!squats set 30` | broadcaster, mods | Sets the count to an exact number. |
| `!squats reset` | broadcaster, mods | Puts the count back to zero. |
| `!squats lock` | broadcaster, mods | Stops gifted subs adding to the count. |
| `!squats unlock` | broadcaster, mods | Lets gifted subs count again. |

Any whole number works after `add`, `subtract` or `set`. Whether moderators can adjust, lock and reset, or only the broadcaster, is a setting.

## Locking the count

While locked, gifted subs add nothing and a small padlock appears on the sticker. Everything done by hand keeps working: `!squats subtract 5` takes squats off as they are completed, `!squats set 20` corrects the number, and `!squats reset` clears it. `!squats unlock` lets the pile grow again. The lock is saved with the count, and the padlock can be hidden in the Look group while the lock still holds.

## Configuration

Every setting has a plain label in StreamElements, grouped as follows.

| Group | What it covers |
| --- | --- |
| Commands | The command words and who may use them. |
| Squat rule | Subs per block, squats per block, a starting count and an upper limit, whether leftover subs carry over, whether single gifts and new subs or resubs count, and a debug log. |
| Look | A caption under the number, the floating `+N` (its prefix, suffix and how long it stays), the padlock, and the tail. |
| Sticker | The size of the number, caption and floating text, corner roundness, padding, the gap between number and caption, tilt, an outer frame, an outline and shadows. |
| Text | The boldness of the number, caption and floating text, and the caption's opacity and letter spacing. |
| Look and Custom colours | One of the twenty-three shared style presets (Soft black by default) or Custom colours and font, with separate colours for the box, number, caption, outline, padlock and floating text, and an opacity for the box. A checkbox in Custom colours also lets the Panel opacity apply to any preset, not only Custom. |
| Decorations | The shape, where they go, how many, how big, how solid (the Decoration opacity, which is its own setting and not the panel's, and 1 is fully solid), their colour, and how they move. |
| Animation | One switch for all animation, how far the sticker swells when the count changes, and how long that takes. |
| Sounds | A sound and volume for a gift adding squats, for locking and for unlocking, plus a master mute. |
| Manual controls | Buttons to simulate a gift, adjust, lock and reset, and to test each sound. |

The **outer frame** is a border round the sticker in the accent colour, on by default in every preset. Untick **An outer frame** under Sticker for none, or set the outline thickness to change how thick it is, since at 0 it has a default thickness that grows with the box. In Custom the frame takes the colour of the number, which is the sticker's accent. With the frame unticked, the outline is whatever you set, as before, in the outline colour. In a pride preset the frame is the flag's stripes, as a ring that follows the panel's corners.

The **decorations** are small shapes drawn behind the words: sparkles, hearts, stars, flowers, moons, snowflakes, bubbles, butterflies, clouds, leaves, paw prints, music notes, bows, or a mix of sparkles, hearts and stars. Choose one under **Decorations**, then where they go (scattered, along the inside of the edges, in the corners, a little way in from the corners (a couple of small shapes dotted near the top right and bottom right is a gentle look), or on the border with half of each outside it), how many (up to 24), how big, how solid, and whether they twinkle in place, drift upwards or stay still. They take the accent colour, or in a pride preset the colours of the flag in turn, or you can ask for the text colour, both in turn, or a colour of your own. On the border they need a little room round the widget in its box, since StreamElements shows only what is inside the box, and a panel that fills its box has none. Twinkling dips a little and drifting fades in and out, so choose Stay still, or turn Animate off, to keep them fully solid. With Animate off they stay still. They are off by default. They go on the sticker.

The full list, with defaults, is in [`widget/fields.json`](widget/fields.json). The colour and font pickers apply only when the style preset is **Custom**.

## Chat replies and reminders

A StreamElements widget can read chat but cannot write to it, so `!squats show` only shows a pop on the sticker, with no reply. If you would like chat to see the number, add a StreamElements **chatbot command** with the same name that reads it out.

A recurring reminder such as "It's time for 20 squats!" also comes from the chatbot, as a **Timer** under Chatbot, Timers, with an interval of 60 minutes. A Timer fires on an interval from when the bot is active, so it lands roughly every hour of stream, not on the clock hour.

## Using it with Mix It Up

This overlay runs unchanged with Mix It Up. Choose Mix It Up at the top of [the website](https://jordan-lee-code.github.io/stream-overlays/) and set the overlay up there. The steps, and what differs from StreamElements, are in the [root README](../../README.md#using-an-overlay-with-mix-it-up).

## Local development

There is no build step and no dependencies. Serve this overlay's folder and open the dev harness:

```sh
npm run dev
# then open http://localhost:8000/dev/
```

The harness stands in for StreamElements. It can gift bombs of any size and send chat commands as a viewer, moderator or broadcaster. Its **Every setting** section is generated from `widget/fields.json`, so it offers exactly what StreamElements will, and each sound setting has a **Use a test beep** button. It must be served over http (opening it as a file will not work), and fonts come from Google Fonts. The local dev page also shows a Ko-fi support button in the corner. That button belongs to the harness only and is not part of the widget, so it never appears on stream.

At the top of the harness, **Look and export** switches the style preset on the live widget, and can download or copy a `fields.json` with your current settings as its defaults. Paste that into the Fields tab of a new custom widget in StreamElements and it starts out looking the way it does here.

The **Design** panel under the copy buttons carries a look from one overlay to the next, so it only has to be set up once. Set the style preset, font, colours, shape, frame and decorations here, press **Save this design**, then open another overlay's dev page and press **Use saved design**. It can also be copied, downloaded as `design.json` or pasted in, and **Use my saved design whenever I open an overlay** applies it for you. Only the design travels, so each overlay's own wording and behaviour settings are left as they are, and anything an overlay does not have is skipped.

The **Troubleshooting import** panel brings a problem seen on stream into the dev page. In the StreamElements widget editor open the **Data** tab, copy everything in it, paste it into the panel and press **Load this**: the settings come across as they are on stream, and anything the Data tab does not hold stays as it was. A Data tab that holds another widget's settings changes nothing.

The **box-size bar** at the bottom of the stage sets the size of the widget's box in pixels, from two number boxes or a list of common sizes, and remembers it for next time. A StreamElements widget fills whatever box you draw for it, so drawing it in different boxes is the quickest way to see how it behaves. It is the same bar on every overlay's dev page.

## Testing

```sh
npm test
```

This runs the real `widget/widget.js` headlessly against a small mock of the page and StreamElements, and exits non-zero on any failure. It covers the gift maths, the no-double-counting guard, every chat command, permissions, the lock, persistence, themes and the caption, every counting option, every look setting, the sounds and the animation switch. It also checks that every field in `fields.json` is read by the widget.

## Project layout

```
widget/   the widget: HTML, CSS, JS and the StreamElements fields
dev/      the local dev harness
test/     the automated test script
build/    builds the optional overlay import file into dist/
docs/     screenshots used in this README
```

## Compatibility and limitations

The widget uses the StreamElements events `onWidgetLoad`, `onEventReceived` with `subscriber-latest`, `message` and `widget-button`, and `SE_API.store`. Gift counting follows the `bulkGifted` announcement event, so a client that never sent it would undercount. StreamElements does send it.

The JavaScript is plain ES5, so it can be pasted straight into the StreamElements editor.

## Related overlays

These overlays share the same default look and the same twenty-three style presets, so they sit together on one stream.

- [Sub Goals Overlay](../sub-goals): sub and bits goals that fill as chat reaches them.
- [Subathon Overlay](../subathon): a subathon clock with a cap, power-ups and sub goals.
- [Spin Wheel Overlay](../spin-wheel): a wheel for giveaways, raffles and forfeits.
- [Chat Poll Overlay](../chat-poll): quick polls voted on by typing an option.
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
