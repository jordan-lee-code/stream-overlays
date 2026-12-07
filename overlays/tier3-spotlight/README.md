# Tier 3 Spotlight Overlay

A card that takes turns showing your Tier 3 subscribers, for the people who give the most to the stream and deserve to be seen for it.

<p align="center"><img src="docs/default.png" alt="A card headed Tier 3 supporters, showing the name Mossy_Fern with a line of thanks and 1 of 3" width="420"></p>

## Other layouts

**How it's shown**, in the Look settings, rearranges the card. What it says and every command stay the same.

| Choice | What you see |
|---|---|
| As it is now | The overlay as it has always looked |
| Theatre marquee | A ring of chasing light bulbs |
| Medallion | A round badge |
| Name strap | A slim strap with the name large |

## Where the names come from

- **In [Stream Machine](../../tools/stream-machine)**, the app asks Twitch for everyone subscribed at Tier 3 right now, so someone who has lapsed drops off. Your own channel is left out.
- **In StreamElements**, widgets cannot ask for that list, so the card remembers each person it sees subscribe at Tier 3, for 31 days by default. It starts empty and fills as subs and resubs happen.
- **Either way**, you can type names into the settings, or use chat.

## Features

- A new Tier 3 supporter goes straight to the front, with their own line and a sound if you choose one.
- As they come, newest first, A to Z or mixed up, with how long each is shown.
- Names you never want shown, and the option to hide the card while there is nobody.
- All twenty-three style presets, the outer frame, decorations, and text that scales with the box. A long name gets smaller instead of spilling.

## Chat commands

For you and your moderators:

| Command | What it does |
| --- | --- |
| `!tier3 next` | Moves on to the next name |
| `!tier3 add Name` | Adds a name |
| `!tier3 remove Name` | Takes a name off |
| `!tier3 clear` | Forgets everyone seen, added and removed |

## Every preset

<p><img src="docs/presets.png" alt="The card in every style preset"></p>

## Developing

Serve the folder (`npm run dev`), open `dev/`, and run `npm test`.
