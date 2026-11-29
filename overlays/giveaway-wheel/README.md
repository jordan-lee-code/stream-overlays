# Giveaway Wheel Overlay

A StreamElements custom widget backed by a service you run. Viewers type `!enter` or `!join`, **the service keeps collecting them even while your overlay is closed**, checks with Twitch who may enter, and has your StreamElements bot tell anyone who can't. When you type `!spin`, it picks the winner and the wheel shows it.

<p align="center"><img src="docs/card.png" alt="A semicircle wheel in shades of white and grey with viewer names and status pills" width="480"></p>

It is for giveaways that run longer than one stream, or that need rules applied and explained. If you want a wheel with nothing to host, or forfeits and chat questions, use the [Spin Wheel](../spin-wheel).

## How it works

1. Someone types `!enter`. The service saves them straight away.
2. It checks them against your rules, asking Twitch about follows where it needs to. If Twitch can't answer, they stay waiting and are asked about again. **Nobody is told they aren't eligible because a check failed.**
3. If they qualify, they join the list. If not, the bot says why, grouping people turned away at the same moment into one message.
4. You type `!spin`. The service picks the winner from its list, and every open copy of the widget shows the same result.
5. About 3 seconds after the wheel shows the winner, the bot congratulates them by name. It needs the same StreamElements token as the other replies.

The service can't see the overlay, so it works the timing out from the spin and winner reveal lengths in [its settings](server/README.md#settings). **If you change either in the widget, change it on the service too**, or the message could arrive early and give the winner away. The overlay checks for news every couple of seconds, so expect the message 2 to 4 seconds after the winner appears, if you leave that setting as it is. A new draw or re-roll is refused until the last one has finished showing.

## Clear or wipe

Both empty the wheel, let everyone ask to join again, past winners included, and leave entries open or closed as they were.

- **`!spin clear`** keeps the recent draws, so `!spin winner` can still show the last winner. The service keeps up to 20 of them, with the names that were on the wheel, and the latest can be read at its `/state` address.
- **`!spin wipe`** removes those too, along with any message on the wheel and the badges the service remembers from chat. No name from before is left in its saved list or at `/state`. **It can't be undone.** It doesn't reach copies you have made of the files, or what chat and your stream have already shown.

Neither changes your settings or the Twitch sign-in.

## Entering someone else

The broadcaster and moderators can type `!enter @Alice` (or `!join @Alice`) for someone who can't. **Alice is checked just like anyone else**, and the draw waits for the check. Use `!spin add` only when you mean to skip the checks.

Twitch only shows someone's subscriber badge on their own messages. The service remembers badges from chat it has heard since it last started. If it hasn't heard from someone and a subscription could have let them in, it leaves them off, the bot says nothing to them, and the wheel suggests they chat and you try again. With subscribers only, that means anyone it hasn't heard from.

## Drawing

A draw is refused while anyone is still being checked, and the wheel shows a **Checking** pill until they're done. Type `!spin close` first, so new people don't keep it waiting.

## Screenshots

<p><img src="docs/decorations.png" alt="Giveaway wheel with stars in the Cosy summer pastel preset" width="420"></p>

## Style presets

One setting picks the look, from the same twenty-three presets as every overlay in this set.

<p><img src="docs/presets.png" alt="A grid of this overlay in each of the twenty-three style presets" width="760"></p>

## Size

**Outer padding**, in the widget settings, adds space round the whole wheel inside its box. **The whole widget scales with the box you give it in StreamElements**, larger or smaller. Resize the box to change the size. Decorations are drawn on the wheel itself, over the slices and under the pointer, hub and winner card, and never outside it. If they are hard to see or get in the way of names, change their colour, size, number or opacity.

## Quick start

1. Set up the service by following [the hosting guide](server/README.md). **It takes more setting up than most overlays here.**
2. Add the widget to StreamElements as a custom widget, copying in the four files from [`widget/`](widget).
3. Put your service's address in **Service, Your service's address**.

## Chat commands

The service reads these, so they work whether or not the overlay is open. The words are settings on the service.

| Command | Who | What it does |
| --- | --- | --- |
| `!enter` or `!join` | anyone | Joins the giveaway, while entries are open. |
| `!enter @Alice` | broadcaster, mods | Enters someone else, who still has to qualify. Several names can follow, each with an `@`. |
| `!spin` | broadcaster, mods | Draws a winner. |
| `!spin 3` | broadcaster, mods | Draws several different winners in turn. |
| `!spin open` | broadcaster, mods | Opens entries, and lets earlier winners join again. |
| `!spin close` | broadcaster, mods | Closes entries. People already waiting are still checked. |
| `!spin clear` | broadcaster, mods | Starts a new giveaway with an empty list. Keeps the history of recent draws. |
| `!spin wipe` | broadcaster, mods | Resets completely: the list and the history of draws. It can't be undone. |
| `!spin remove Alice` | broadcaster, mods | Removes one person. |
| `!spin add Alice, Bob` | broadcaster, mods | Adds people by hand, without checking them. |
| `!spin reroll` | broadcaster, mods | Puts the last winner back and draws again. |
| `!spin winner` | broadcaster, mods | Shows the most recent winner again. |

## Settings

**Who may enter, the odds and the bot's wording are settings on the service**, listed in [the hosting guide](server/README.md#settings). The widget's own settings cover the service address, how it looks, its wording, animation and sounds.

## Local development

From this folder, run `python3 -m http.server` and open `/dev/`. A pretend service stands in for yours, so you can try joining, checking, drawing and a lost connection without hosting anything.

## Testing

```sh
npm test
```

The tests drive the widget with a pretend service, and the service with a pretend Twitch chat, Twitch API and StreamElements. Nothing in them reaches the internet.

## Compatibility and limitations

- Twitch only, one channel to each running copy of the service.
- **The service has taken a real entry from Twitch chat and drawn it, but not yet a whole giveaway with several people, and its replies have never been sent through the real StreamElements.** Treat your first giveaway as a trial and try it with a friend first. StreamElements lists the address the bot posts through in its API file, and says little more about it.
- Chat sent while the service is offline is not read later.
- People are checked once, when they join. Someone who unfollows afterwards stays on the list.
- The widget has no spin or clear buttons, because it can't change anything on the service. Use chat.
- It works with Mix It Up as a widget that reads your service, though that has not been tried.

## License

[MIT](../../LICENSE)
