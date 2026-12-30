# Hype Train Overlay

A card that follows Twitch's Hype Trains, for the stream where chat would love to know how close they are to one. It shows the train's level while it runs, how many people are in while one is building, and the wait until the next can start.

<p align="center"><img src="docs/default.png" alt="A card reading Golden Kappa Hype Train level 3 with the time left, a progress bar, and 60% to the next level" width="420"></p>

**It needs something to tell it about Hype Trains.** StreamElements does not tell widgets about them, so pasted into StreamElements on its own this card stays empty. It draws what it is sent in an event called `hype-train`, so it is here for anybody with an app of their own that listens to Twitch. `dev/harness.js` has an example of each.

## Other ways to show it

**How it's shown**, in the Look settings, swaps the usual picture for another. What is counted, and every command, stays the same.

| Choice | What you see |
|---|---|
| As it is now | The overlay as it has always looked |
| A train with carriages | An engine that gains a carriage each level |

## Features

- While running: the level, the progress to the next, the time left, the top contributor, and Golden Kappa, Treasure and Mythic trains.
- While building: how many different people are in, who they are, and how long they still count for.
- Between trains: a countdown to when the next can start, and the channel's best level.
- Afterwards: a thank you with the level reached.
- Each of those can be switched off, so it can show only when something is happening, and every line is in your own words.
- Sounds for a train starting and for each new level.
- All twenty-two style presets, the outer frame, decorations, and text that scales with the box.

## Screenshots

Building towards a train, and the wait between trains.

<p><img src="docs/building.png" alt="Hype Train 2 of 3, with a bar two thirds full and the names of the two people in" width="420"></p>
<p><img src="docs/cooldown.png" alt="Next Hype Train with a countdown of nearly an hour, in the Midnight blue preset" width="420"></p>

Every preset:

<p><img src="docs/presets.png" alt="The card in every style preset"></p>

## Size

A box of about 600 by 200 suits it.

## Developing

Serve the folder (`npm run dev`) and open `dev/` to try each moment of a train, and run `npm test`.
