# Song Queue Overlay

> **This overlay no longer works with the song request bot.** From song request app 1.4.1 the bot's queue feed is for the app's own Queue tab only and refuses browser sources, so this widget can only show its waiting message. It is kept here for anyone running a bot older than 1.4.1.

A StreamElements custom widget that shows your song request queue: the song that is playing, the ones coming next, who asked for each, and roughly how long until each one plays. It reads the queue from the [song request bot](../../tools/song-requests), which has to be running on the same computer as OBS.

<p align="center"><img src="docs/default.png" alt="A soft black rounded card titled Up next, with the song playing above a list of four queued songs, each with its artist, who requested it and a small pill saying how long until it plays" width="380"></p>

It is a single self-contained widget in plain JavaScript, with no dependencies and nothing to install. I made it because requesting a song is a small way of being part of the stream, and it is nice for someone to see their name come up the list.

## Other layouts

**How it's shown**, in the Look settings, rearranges the card. What it says and every command stay the same.

| Choice | What you see |
|---|---|
| As it is now | The overlay as it has always looked |
| Tickets | Each request as a torn ticket stub |
| Now playing record | The current song beside a turning record |

## Features

- Who is next: the song playing, then the queue in the order it will play, with each artist.
- Each viewer's name: "requested by" their Twitch name, so people see their own request arrive and move up. A song you queued yourself says nobody asked for it, or can be left out.
- Roughly when: a small pill such as "in 7 min" on each song, worked out by the bot from the songs ahead.
- Calm when things go wrong: if the bot is not running, the card says it is waiting, and a list that was showing is not blanked for one missed answer.
- Stays put in OBS: the panel is always as tall as the box you draw, its list starts at the top, and the song playing keeps its place between songs, so nothing jumps.
- Your wording: the title, the labels and every sentence are settings.
- Customisable: the same style presets, Custom colours, fonts, shape, outer frame and decorations as every other overlay in this set.
- Tests and a dev harness: a page that pretends to be the bot, and an automated test script, so nothing needs a live stream.

## Quick start

1. Run the [song request bot](../../tools/song-requests) on the computer you stream from, and start it. While it runs it shares its queue at `http://127.0.0.1:8784/queue.json`, for that computer only.
2. In StreamElements, add a **Custom Widget** to your overlay and paste each file from this overlay's `widget/` folder into the matching tab: `widget.html` into HTML, `widget.css` into CSS, `widget.js` into JS and `fields.json` into Fields.
3. Add that overlay as a **browser source** in OBS on the same computer. Request a song in chat and it appears within a few seconds.

If you changed `feed_port` in the bot's `config.json`, put the same port in the widget's **Feed** setting.

## How it reads the queue

The widget asks the bot's address every five seconds (a setting) and shows what it is told. The bot only asks Spotify for the queue while something is asking it, so a closed overlay costs Spotify nothing, and nothing is saved by the widget, because the bot is the one that knows the queue.

- One missed answer, or two, leaves the list as it was. The third shows the waiting message, so a bot that has been closed is not shown as if it were still there.
- An answer that is not what was expected shows nothing odd: rows without a title are skipped, and names are always shown as typed, never as markup.
- The address only works from the computer the bot is on. The widget has to run in a browser source on that computer, not on a different PC or in a browser on another device.

## Wording

Every piece of text is a setting. `{name}` in the requested-by wording is the viewer's Twitch name, and `{time}` in the wait wording is a length such as `4 min`, `1 h 5 min` or `less than a minute`. Blank a wording and that piece is left out, for example a blank wait wording shows no pills.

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

## Configuration

Every setting is in the editor's fields, in groups.

- **Feed**: the bot's address, how often to ask, how many songs to list, whether to show the song playing, and whether to leave out songs nobody requested.
- **Song details**: show the artist, who requested it and how long until it plays.
- **Wording**: the labels and sentences, and the messages for an empty queue and for a bot that cannot be reached.
- **Size**: the text size, the title's size and the space between songs.
- **Look**: the title, the style preset and the font, weight, corners, padding, outer frame, outline, shadow, animation, fitting and filling the box.
- **Custom colours**, **Decorations** and **Troubleshooting**: as in every overlay in this set.

## Using it with Mix It Up

This overlay runs unchanged with Mix It Up. Choose Mix It Up at the top of [the website](https://jordan-lee-code.github.io/stream-overlays/) and set the overlay up there. The steps, and what differs from StreamElements, are in the [root README](../../README.md#using-an-overlay-with-mix-it-up).

## Local development

There is no build step and no dependencies. Serve this overlay's folder and open the dev harness:

```sh
npm run dev
# then open http://localhost:8000/dev/
```

The harness stands in for StreamElements. It sends subs, resubs, gifted subs, gift bombs of any size (with the per-recipient follow-ups StreamElements sends), bits, tips, follows and raids, and chat commands as a viewer, moderator or broadcaster. A **time machine** skips the clock forward so you can watch events fade out. Its **Every setting** section is generated from `widget/fields.json`, so it offers exactly what StreamElements will.

At the top of the harness, **Look and export** switches the style preset on the live widget, and can download or copy a `fields.json` with your current settings as its defaults. Paste that into the Fields tab of a new custom widget in StreamElements and it starts out looking the way it does here.

The **Design** panel under the copy buttons carries a look from one overlay to the next, so it only has to be set up once. Set the style preset, font, colours, shape, frame and decorations here, press **Save this design**, then open another overlay's dev page and press **Use saved design**. It can also be copied, downloaded as `design.json` or pasted in, and **Use my saved design whenever I open an overlay** applies it for you. Only the design travels, so each overlay's own wording and behaviour settings are left as they are, and anything an overlay does not have is skipped.

The **Troubleshooting import** panel brings a problem seen on stream into the dev page. In the StreamElements widget editor open the **Data** tab, copy everything in it, paste it into the panel and press **Load this**: the settings come across as they are on stream, and anything the Data tab does not hold stays as it was. A Data tab that holds another widget's settings changes nothing.

The **box-size bar** at the bottom of the stage sets the size of the widget's box in pixels, from two number boxes or a list of common sizes, and remembers it for next time. A StreamElements widget fills whatever box you draw for it, so drawing it in different boxes is the quickest way to see how it behaves. It is the same bar on every overlay's dev page.

The harness must be served over http (opening it as a file will not work), and fonts come from Google Fonts. It also shows a Ko-fi support button in the corner. That button belongs to the harness only and is not part of the widget, so it never appears on stream.

## Testing

```sh
npm test
```

This runs the real `widget/widget.js` headlessly against a small mock of the page and StreamElements, with a pretend network standing in for the bot and a clock the test controls, and exits non-zero on any failure. It covers the queue, the timing, who asked, the empty and offline messages, answers that are not what was expected, and every setting.

## Project layout

```
widget/   the widget: HTML, CSS, JS and the StreamElements fields
dev/      the local dev harness, which pretends to be the bot
test/     the automated tests
docs/     screenshots used in this README
```

## Compatibility and limitations

The widget reads the bot over `http://127.0.0.1`. Browsers allow a page loaded from the internet, such as StreamElements' overlay page, to read an address on the same computer, and the bot answers the extra check that newer Chromium versions make first. If the card stays on the waiting message while the bot is running, turn on **Troubleshooting** to see what it is asking, and check the address in the bot's log.

It shows the queue as it is now, and does not remember anything between loads. It does not show a song's cover art.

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
- [Stream Goals Overlay](../stream-goals): sub and bits goals that start again for each stream.
- [Reminder Overlay](../reminder): reminders you set from chat, which stay on screen until cleared.
- [Chat Feed Overlay](../chat-feed): on-screen chat with profile pictures and pronouns.
- [Camera Overlay](../camera): a framed window for your camera with a nameplate, and a cover that you and your moderators control from chat.
- [Now Playing Overlay](../now-playing): what you are playing, from Last.fm, Tuna, Spotify or Pear Desktop, with album art and a progress bar.
- [Recent Activity Overlay](../recent-activity): the latest subs, gifts, bits, tips, follows and raids, with stream totals.

## Support

If this saves you time, you can support its development on Ko-fi:

[![Support on Ko-fi](https://img.shields.io/badge/Ko--fi-Support%20me-ff38b8?logo=ko-fi&logoColor=white)](https://ko-fi.com/journeyingjordan)

Thanks for using it.

## Contributing

Contributions are welcome. See [CONTRIBUTING.md](../../CONTRIBUTING.md).

## License

[MIT](../../LICENSE). The copyright notice, including the Ko-fi link, must be kept in copies and substantial portions of the code.
