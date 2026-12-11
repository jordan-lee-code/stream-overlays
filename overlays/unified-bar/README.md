# Unified Bar Overlay

One bar in place of a screen full of cards. It is split into up to six parts, and each part holds as many cards as you like, which take turns, step forward when they have news and leave when they have nothing to say.

<p align="center"><img src="docs/default.png" alt="A wide dark bar in four parts: Hype Train Ready, a bits goal of 2000 out of 5000, the top bits supporter, and No music playing" width="100%"></p>

## Other layouts

**How it's shown**, in the Look settings, rearranges the card. What it says and every command stay the same.

| Choice | What you see |
|---|---|
| As it is now | The overlay as it has always looked |
| Separate pills | Each part floats in a pill of its own |
| Underline | Words only, with an accent line under them |

## The cards

| Card | What it shows | Needs Stream Machine |
| --- | --- | --- |
| `hype` | The Hype Train: ready, building, running or cooling down. It stays in front while one builds or runs | Yes |
| `goal` | The bits goal, with today's bits and the sub goal under it | No |
| `bitgoal`, `subgoal` | Either goal on its own | No |
| `topbits`, `topgifter` | This stream's top supporter by bits, or by gifted subs | No |
| `latest` | The latest follow, sub, gift, cheer, tip or raid | No |
| `tier3` | Tier 3 subscribers, one each turn | Only for the full list |
| `music` | What Spotify is playing | Yes |
| `queue` | The next songs in the queue, one each turn, with who asked | Yes |
| `clock`, `message` | The time, or two lines of your own | No |
| `overlay:its-address-ending` | Any other overlay you have set up, such as `overlay:counter` | Yes |

A card with nothing to show, such as a top supporter before anyone has cheered, is passed over. A part with nothing at all leaves the bar, and the others share its room.

## As a column

Set **Which way the parts run** to **Down** and the parts stack from the top, for the side of the screen. In Stream Machine, the Unified Bar's card under **Add an overlay** has a button for adding it that way. It holds the same cards, takes the same commands and uses the same text size number.

<p align="center"><img src="docs/column.png" alt="A tall dark column with four parts stacked: Hype Train Ready, a bits goal of 2000 out of 5000, the top bits supporter, and No music playing" width="360"></p>

If you want both a bar and a column, give one of them another `Chat command`, such as `!column`, so that you can change them separately from chat.

## Changing it

In Stream Machine, the bar has a **Cards** board above its settings: add cards to a part, drag them between parts and take them out, watch the preview, then **Save to stream**. In StreamElements, type the card names into the six **Cards** settings.

While live, you and your moderators can change it from chat:

| Command | What it does |
| --- | --- |
| `!bar add clock 2` | Drops a card into part 2 |
| `!bar remove clock` | Takes a card out of every part. `!bar remove clock 2` takes it from one, and `!bar clear 2` empties it |
| `!bar show topbits` | Brings a card to the front for a moment |
| `!bar next` | Moves every part on |
| `!bar hide`, `!bar show` | Hides the bar, and brings it back |
| `!bar reset` | Goes back to the cards in the settings |
| `!bar set bits 2000`, `!bar set bitsgoal 8000` | Corrects a count or a goal. `subs` and `subsgoal` work the same way |

## Music and the queue together

Put `music` in one part and `queue` in the next, and in a column they sit one above the other. The queue comes from Stream Machine's song requests, so it fills once you are signed in to Twitch and the song bot is running.

## Another overlay inside the bar

It is shown as it is set up, in the room one part gives it, so give it a plain look such as **Text only** and expect a tall card to be shrunk. It is a second copy of that overlay, so there is no need to have it in OBS as well.

## Size

A box about 1920 by 120 suits four parts across, and about 480 by 600 suits them stacked.

## Every preset

<p><img src="docs/presets.png" alt="The bar in every style preset"></p>

## Developing

Serve the folder (`npm run dev`), open `dev/`, and run `npm test`.
