# Spin Wheel Overlay

A StreamElements custom widget: a spinning wheel for giveaways, raffles and forfeits. Viewers type `!enter` or `!join` to put their name on the wheel, and the streamer types `!wheel spin` to draw a winner live.

<p align="center"><img src="docs/raffle.png" alt="A semicircle wheel in shades of white and grey with nine viewer names, status pills and a toast saying fern joined" width="480"></p>

It started as a raffle and grew into a wheel that also runs forfeit spins, weighted odds for subscribers, a "Truth or..." question round, and a wheel that spins itself when a goal is reached. It is one self-contained widget in plain JavaScript, with no dependencies and nothing to install.

## Other ways to show a draw

**How a draw is shown**, under the Wheel settings, swaps the wheel for something else. The winner is chosen the same way, with the same odds, whichever you pick.

| Choice | What you see |
|---|---|
| Wheel | The spinning wheel, as before |
| Slot machine | Three reels that stop one after another on the winner |
| Name reel | One drum of names rolling to a stop |
| Case opening | A strip of cards sliding past a marker |
| Name board | Every name at once, with a light hopping between them |
| Mystery cards | Face down cards shuffle, then one turns over |
| Plinko board | A ball bounces down through pegs into the winner's slot |
| Marble race | Marbles roll along their lanes, and the winner's crosses first |

The name board shows up to 48 names, the cards up to 12, plinko up to 9 and the marble race up to 8; with more entries the winner is still drawn from all of them.

## Features

- Giveaway raffle: viewers join with `!enter` or `!join`, their name lands on the wheel with a small toast, and `!wheel spin` draws a winner with a reveal and confetti.
- Forfeits mode: a wheel of things chat makes you do, starting empty and built live from chat. Forfeits can be crossed off as they are landed on, and the wheel can spin itself on a bits, subs, follows or donation trigger.
- Truth or... mode: chat submits questions, the wheel draws one, and it stays on screen while it is answered. A set number of lifelines lets the streamer skip questions, and moderators can delete an inappropriate one for free.
- Entry limits: keep a giveaway to followers and subscribers, and ask for a follow by a date you choose.
- Subscriber-weighted odds: give subscribers and VIPs extra slots, reflected both in the maths and in how wide their slice is.
- Goal auto-spin: spin on each new sub, every N followers, or when cumulative bits or tips cross a threshold, with an optional progress bar.
- Multi-winner draws: `!wheel spin 3` draws several distinct winners in a row.
- Entry countdown: optionally close entries automatically after a set number of seconds.
- Recent-winner cooldown: keep the last few winners out of the next draws.
- Re-roll and re-show: put the last winner back and draw again, or re-show the most recent winner.
- Chat colours and idle drift: slices can use each viewer's chat colour, and the wheel drifts slowly while it waits.
- A shared look: the default is a see-through black theme with white and grey slices and BioRhyme text, the same as the other overlays in this set.
- Customisable: around 180 settings cover the wording of every label, the shape and colours of every part, the text, sounds and animation.
- Saved: entrants, mode, recent winners, lifelines and a running countdown are saved, so a refresh mid-giveaway loses nothing.
- Testable offline: a local dev harness and an automated test script.
- An outer frame: the wheel's rim, in the accent colour, on by default, and switched off with one checkbox.
- Decorations: sparkles, hearts, stars, flowers, moons, snowflakes, bubbles, butterflies, clouds, leaves, paw prints, music notes or bows behind the words, scattered, along the edges, in the corners, a little way in from the corners or on the border, in the accent colour, a pride flag's colours or a colour of your own, twinkling, drifting or still. Off by default.

## Screenshots

**Forfeits mode.** A wheel of forfeits built live with `!wheel add forfeit`, shown here as a full circle. Long labels are made smaller to fit, shortened only if they still do not, and shown in full in the reveal.

<p><img src="docs/forfeits.png" alt="A full circle wheel with six forfeits in shades of white and grey" width="420"></p>

**Your own look.** Every part is a setting. This one uses custom slice colours, a thicker rim, white dividers, rounder pills and a pink theme. You can also pick any of the twenty-three [style presets](#style-presets) with one setting.

<p><img src="docs/custom.png" alt="A full circle wheel with pastel slices, a pink rim and pointer" width="420"></p>

**Decorations.** Stars behind the words, here in the Cosy summer pastel preset.

<p><img src="docs/decorations.png" alt="Spin wheel with stars in the Cosy summer pastel preset" width="420"></p>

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
3. Click **Done**. The settings are grouped into Commands, Rules, Odds, Truth or..., Goal auto-spin, Wording, Wheel, Pills and cards, Text, Look, Custom colours, Animation, Sounds and Manual controls.
4. Size and position the widget on the overlay. The wheel scales to the box.

The widget reads Twitch chat through StreamElements, so the commands work as soon as it is on an active overlay.

If you would rather import, `npm run build` writes `dist/spinning-wheel.overlay.json`. StreamElements does not document its overlay import format, so pasting the files in (above) is the reliable route.

## Chat commands

Viewers join a giveaway with `!enter` or `!join`. Everything else starts with `!wheel`. You can change the join words and the command word in the settings.

| Command | Who | What it does |
| --- | --- | --- |
| `!enter` or `!join` | anyone | Joins the giveaway (giveaway mode, while entries are open). |
| `!wheel spin` | broadcaster, mods | Spins and draws a winner. |
| `!wheel spin 3` | broadcaster, mods | Draws several winners in one go. |
| `!wheel open` | broadcaster, mods | Opens entries. |
| `!wheel close` | broadcaster, mods | Closes entries. |
| `!wheel clear` | broadcaster, mods | Removes everyone from the wheel. |
| `!wheel remove Alice` | broadcaster, mods | Removes one entrant. |
| `!wheel add Alice, Bob` | broadcaster, mods | Adds entrants by hand, comma separated. |
| `!wheel reroll` | broadcaster, mods | Puts the last winner back and draws again. |
| `!wheel show winner` | broadcaster, mods | Re-shows the most recent winner. |
| `!wheel set mode giveaway`, `forfeits` or `questions` | broadcaster, mods | Switches wheel mode. |
| `!wheel add forfeit Karaoke, Pyjama party` | broadcaster, mods | Forfeits: adds one or more, comma separated. |
| `!wheel remove forfeit Karaoke` | broadcaster, mods | Forfeits: removes one by name. |
| `!wheel clear forfeits` | broadcaster, mods | Forfeits: clears the wheel. |
| `!wheel ask What was your first job?` | anyone | Truth or...: submits a question. |
| `!wheel skip` | broadcaster, mods | Truth or...: skips the current question, spending a lifeline. |
| `!wheel delete` | mods | Truth or...: removes the current question for free. |
| `!wheel reset lives` | broadcaster, mods | Truth or...: tops the lifelines back up. |

Whether moderators can use the streamer commands, or only the broadcaster, is a setting.

## Followers and subscribers

Two settings under **Rules** control who can join a giveaway. Both are off to begin with.

- **Only followers and subscribers may enter.** Anyone with a subscriber badge gets straight in, and everyone else has to follow you.
- **Must have followed on or before this date.** Write it as `YYYY-MM-DD`, so `2026-11-29` lets in anyone who followed by the end of 29 November, on the clock of the computer showing the overlay. **Everyone has to meet it, subscribers, VIPs and moderators included.** Filling in a date asks for a follow even if the first setting is unticked.

If **Only subscribers may enter** is also ticked, it still applies, so an entrant has to pass both. A VIP or moderator who neither follows nor subscribes stays out of a followers-only giveaway. You can always get in with `!enter`, and names you add with `!wheel add` are not checked. These settings leave Truth or... mode alone.

### Setting up the follow check

Twitch's chat messages don't say who follows you, so the wheel asks [DecAPI](https://decapi.me), a free service run by someone else.

1. While logged into Twitch as yourself or one of your moderators, open [DecAPI's sign-in page](https://decapi.me/auth/twitch?redirect=followed&scopes=moderator:read:followers) and authorise it. It asks for permission to read followers.
2. Copy the token it shows you into **DecAPI token** under **Rules**.
3. On Mix It Up, or if the overlay says it can't check, also fill in **Your Twitch channel name**.
4. Before you go live, ask someone who follows you and someone who doesn't to type `!enter`.

**Keep the token private.** It is saved with the widget's settings, so don't show the settings on stream, don't share your overlay address, and take the token out before you share a copy of your settings.

For each person who needs checking, your channel name, their username and your token are sent to DecAPI. Nothing is sent while both settings are off, and subscribers aren't looked up unless you've set a date.

A name joins the wheel a moment after its `!enter` or `!join`. Most DecAPI answers have come in under a second, but some have taken more than 15. If there is no answer after 2 seconds, the wheel asks again, up to three times in all, and uses whichever answer arrives first. It waits up to 45 seconds for each, so give the last entrants a little while before you draw. DecAPI limits how fast it can be asked, so the wheel checks four people at a time and sends up to 90 requests a minute, repeats included. Anyone over that waits their turn. Someone who typed while entries were open still gets in if their check finishes after entries close.

While anyone is waiting, a **Checking** pill shows how many, and **a giveaway can't be drawn** until every check has finished. That covers `!wheel spin`, the Spin button and re-roll. `!wheel spin` doesn't queue itself, so run it again once the pill has gone. A goal spin waits and then runs by itself, and so does the next draw of a `!wheel spin 3` if someone joins part way through. **Close entries with `!wheel close` before you draw**, so new joiners can't keep the wheel waiting.

People who don't qualify are left off without any message. If the check itself fails, nobody who needs it is added, and the overlay shows **Can't check follows, see settings**. Look at the date, token and channel name first. They can type `!enter` again once it's sorted.

## Forfeits mode

Switch with `!wheel set mode forfeits`. The wheel starts empty and is built live: `!wheel add forfeit Karaoke hour, Pyjama party` adds one or more forfeits (each optionally `label|weight|#colour`), `!wheel remove forfeit` takes one out and `!wheel clear forfeits` empties the wheel. Forfeits are saved, so a refresh keeps what has been built. By default a forfeit is **crossed off** once it is landed on, so the wheel works like a bucket list to spin through. Turn that off if forfeits should stay and repeat.

The forfeit wheel can spin itself. In the **Goal auto-spin** group, turn on auto-spin and choose a trigger: each new subscriber, every N followers, bits or a StreamElements donation. For bits and donations, **Cumulative** adds them up until they reach the threshold and then spins, carrying the remainder. **Each** spins once for every individual cheer or donation that meets the threshold. Auto-spin works in any mode.

## Truth or... mode

Chat submits questions with `!wheel ask`, and the wheel draws one that stays on screen while it is answered. A set number of **lifelines** (4 by default) lets the streamer pass on a question with `!wheel skip`, and moderators can use `!wheel delete` on an inappropriate one without it costing a lifeline. Showing who asked is a toggle. What happens if a question is not answered is left to the streamer, and nothing in the widget names or encourages a consequence.

## Theming

The default look is *Soft black*: see-through black pills and cards, white text in BioRhyme, and slices in shades of white and grey. In the **Look** and **Custom colours** groups you can:

- Pick a **style preset**: one of the twenty-three shared presets (see [Style presets](#style-presets)). A preset sets the whole palette and font at once, and colours every part (pills, toast, winner card, goal bar, hub) from its own tones.
- Set the style preset to **Custom** to use your own colours and font. There is a colour picker for the panel (with an opacity), the text, the accent, the pointer, each of the six slices, and every individual part: pills, the joined toast, the winner card and its label, the empty-wheel message, the goal bar, the hub, the outline and the names on light and dark slices.
- Choose the **wheel shape**: *Semicircle* (the default) shows only the top half so it takes about half the height, which suits tucking it along an edge of a scene, and *Full circle* is the classic wheel. Both spin and draw the same way.

**Outer padding**, in the widget settings, adds space round the whole wheel inside its box. **The whole widget scales with the box you give it in StreamElements**, larger or smaller: the wheel, pills, winner card and decorations keep their proportions and stay inside it. Resize the box to change the size. Decorations are drawn on the wheel itself and never outside it.

## Configuration

Every setting has a plain label in StreamElements, grouped as follows.

| Group | What it covers |
| --- | --- |
| Commands | The command word and the words that join a giveaway. |
| Rules | Who can spin, the default mode, whether entries start open, one entry per user, subscriber-only entry, follower limits and the DecAPI token, the entry cap and the entry countdown. |
| Odds | Subscriber and VIP weights, removing winners, forfeit cross-off and the winner cooldown. |
| Truth or... | The lifeline count, anonymous questions and the maximum question length. |
| Goal auto-spin | The trigger type, count or threshold, and an optional goal bar. |
| Wording | The text of every badge, noun, toast, winner label, lifeline line, idle message and goal label, with the words in curly brackets filled in for you. |
| Wheel | The shape, idle drift, chat-colour slices, the rim and divider thickness, the size and boldness of the names, the hub ring and a shadow. |
| Pills and cards | The roundness, padding and tilt of pills, the toast and the winner card, the goal bar's thickness, an outer frame, an outline, tails and shadows. |
| Text | The size and boldness of the empty-wheel message, toast, pills, goal label, winner label, winner name, line under the winner and lifelines. |
| Look and Custom colours | One of the twenty-three shared style presets (Soft black by default) or Custom colours and font, with a colour for every part. A checkbox in Custom colours also lets the Panel opacity apply to any preset, not only Custom. |
| Decorations | The shape, where they go, how many, how big, how solid (the Decoration opacity, which is its own setting and not the panel's, and 1 is fully solid), their colour, and how they move. |
| Animation | One switch for all animation, the spin and winner display times, and how long the toast, card, goal bar and countdown pulse take. |
| Sounds | A sound and volume for someone joining, each tick and the winner, plus a master mute. |
| Manual controls | Buttons for spin, open, close, clear, switch mode, reroll, re-show and the Truth or... controls, and to test each sound. |

The **outer frame** is the wheel's rim, drawn in the accent colour and on by default. Untick **An outer frame** under Wheel for no rim, or change its thickness with the rim setting. The pills and the winner card are filled with the accent colour in the presets, so they have no frame of their own, and a winner card outline is a separate setting under Pills and cards. In a pride preset the rim stays the accent colour, since it turns with the wheel.

The **decorations** are small shapes drawn **on the wheel, and never outside it**: sparkles, hearts, stars, flowers, moons, snowflakes, bubbles, butterflies, clouds, leaves, paw prints, music notes, bows, or a mix of sparkles, hearts and stars. They lie over the slices, under the pointer, the hub and the winner card, and stay still while the wheel turns. Choose one under **Decorations**, then where they go (scattered over the wheel, along the inside of the rim, on the border, which puts them right up against the rim, towards the corners, or a little way in on the right and then the left), how many (up to 24), how big, how solid, and whether they twinkle, drift or stay still. They take the accent colour, or in a pride preset the colours of the flag in turn, or you can ask for the text colour, both in turn, or a colour of your own. **If they are hard to see on your slices, or get in the way of names,** change their colour, size, number or Decoration opacity. With Animate off they stay still. They are off by default.

The full list, with defaults, is in [`widget/fields.json`](widget/fields.json).

## Sounds

Sounds are off until you add them, and no audio is bundled so that the sounds on a stream, and their licensing, are the streamer's own choice. Each of the three has an upload box in the **Sounds** group, so there is nothing to host: **Join sound** (someone enters the wheel), **Tick sound** (plays as slices pass the pointer) and **Winner sound** (plays on the reveal). Each has its own volume. For clips that are free to use, [freesound.org](https://freesound.org) and [pixabay.com/sound-effects](https://pixabay.com/sound-effects/) are good places to look, and each clip's licence should be read before it goes on stream. StreamElements also lets you upload audio in the widget editor and gives you a URL to paste.

Fonts load from Google Fonts at run time and are chosen by the **Font** setting. Each style preset brings its own, and any Google font name works with Custom.

## Chat replies

A StreamElements widget can read chat but cannot write to it. When someone uses `!enter` or `!join` the confirmation is visual: their name lands on the wheel and the entry count rises. If you would like chat to see a reply as well, add a StreamElements **chatbot command** with the same name and a response message. The two sit side by side, both reacting to the same message.

## Using it with Mix It Up

This overlay runs unchanged with Mix It Up. Choose Mix It Up at the top of [the website](https://jordan-lee-code.github.io/stream-overlays/) and set the overlay up there. The steps, and what differs from StreamElements, are in the [root README](../../README.md#using-an-overlay-with-mix-it-up).

## Local development

There is no build step and no dependencies. Serve this overlay's folder and open the dev harness:

```sh
npm run dev
# then open http://localhost:8000/dev/
```

The harness stands in for StreamElements. Use its panel to send `!enter` as different users (toggling subscriber, VIP and moderator), spin, switch modes and fire goal events. Its **Who can enter** buttons and **follows, since** box try the follower limits against a pretend DecAPI, and **slow follow checks** shows the wait before a draw. Its **Every setting** section is generated from `widget/fields.json`, so it offers exactly what StreamElements will, and each sound setting has a **Use a test beep** button. The local dev page also shows a Ko-fi support button in the corner. That button belongs to the harness only and is not part of the widget, so it never appears on stream.

At the top of the harness, **Look and export** switches the style preset on the live widget, and can download or copy a `fields.json` with your current settings as its defaults. Paste that into the Fields tab of a new custom widget in StreamElements and it starts out looking the way it does here.

The **Design** panel under the copy buttons carries a look from one overlay to the next, so it only has to be set up once. Set the style preset, font, colours, shape, frame and decorations here, press **Save this design**, then open another overlay's dev page and press **Use saved design**. It can also be copied, downloaded as `design.json` or pasted in, and **Use my saved design whenever I open an overlay** applies it for you. Only the design travels, so each overlay's own wording and behaviour settings are left as they are, and anything an overlay does not have is skipped.

The **Troubleshooting import** panel brings a problem seen on stream into the dev page. In the StreamElements widget editor open the **Data** tab, copy everything in it, paste it into the panel and press **Load this**: the settings come across as they are on stream, and anything the Data tab does not hold stays as it was. A Data tab that holds another widget's settings changes nothing.

The **box-size bar** at the bottom of the stage sets the size of the widget's box in pixels, from two number boxes or a list of common sizes, and remembers it for next time. A StreamElements widget fills whatever box you draw for it, so drawing it in different boxes is the quickest way to see how it behaves. It is the same bar on every overlay's dev page.

The harness must be served over http (opening it as a file will not work), and fonts come from Google Fonts.

## Testing

```sh
npm test
```

This runs the real `widget/widget.js` headlessly against a small mock of the page, the canvas and StreamElements, and exits non-zero on any failure. It covers all three modes, draws and removal, moderator controls, multi-winner draws, the cooldown, reroll and re-show, the entry countdown, goal auto-spins, theming (including a regression for the StreamElements rgba colour format), persistence, the entry toast and forfeit cross-off. It also covers every wording, look and colour setting, what is drawn on the canvas (the rim, dividers and names), the sounds and the animation switch, and checks that every field in `fields.json` is read by the widget.

## Project layout

```
widget/   the widget: HTML, CSS, JS and the StreamElements fields
dev/      the local dev harness
test/     the automated test script
build/    builds the optional overlay import file into dist/
docs/     screenshots used in this README
```

## Compatibility and limitations

- Built for Twitch. The event handling is platform-neutral, so other platforms would be a small addition.
- With a very large entry list the names on the wheel thin out and some labels are hidden to stay readable. The winner is always shown clearly in the reveal card, so this is cosmetic and does not affect fairness.
- Entrants, mode, recent winners, lifelines and a running countdown are saved to the StreamElements widget store, so a browser-source refresh mid-giveaway loses nothing.

The widget uses the StreamElements events `onWidgetLoad`, `onEventReceived` (`message`, `subscriber-latest`, `follower-latest`, `cheer-latest`, `tip-latest`, `widget-button`) and `SE_API.store`, and takes your channel name from `onWidgetLoad`. Follower checks need DecAPI to be up, and have been tested against a pretend copy of it and its published replies, not with a real token on a live stream. The JavaScript is plain ES5, so it can be pasted straight into the StreamElements editor.

## Related overlays

These overlays share the same default look and the same twenty-three style presets, so they sit together on one stream.

- [Sub Goals Overlay](../sub-goals): sub and bits goals that fill as chat reaches them.
- [Subathon Overlay](../subathon): a subathon clock with a cap, power-ups and sub goals.
- [Chat Poll Overlay](../chat-poll): quick polls voted on by typing an option.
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
