# Giveaway Wheel Overlay

A StreamElements custom widget backed by a service you run. Viewers type `!enter` or `!join`, **the service keeps collecting them even while your overlay is closed**, checks with Twitch who may enter, and has your StreamElements bot tell anyone who can't. When you type `!giveaway spin`, it picks the winner and the wheel shows it.

<p align="center"><img src="docs/card.png" alt="A semicircle wheel in shades of white and grey with viewer names and status pills" width="480"></p>

It is for giveaways that run longer than one stream, or that need rules applied and explained. If you want a wheel with nothing to host, or forfeits and chat questions, use the [Spin Wheel](../spin-wheel).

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

## How it works

1. Someone types `!enter`. The service saves them straight away.
2. It checks them against your rules, asking Twitch about follows where it needs to. If Twitch can't answer, they stay waiting and are asked about again. **Nobody is told they aren't eligible because a check failed.**
3. If they qualify, they join the list. If not, the bot says why, grouping people turned away at the same moment into one message.
4. You type `!giveaway spin`. The service picks the winner from its list, and every open copy of the widget shows the same result.
5. About 3 seconds after the wheel shows the winner, the bot congratulates them by name. It needs the same StreamElements token as the other replies.

The service can't see the overlay, so it works the timing out from the spin and winner reveal lengths in [its settings](server/README.md#settings). **If you change either in the widget, change it on the service too**, or the message could arrive early and give the winner away. The wheel shows a **Timing mismatch** pill, which your viewers can see, until the two match. The overlay checks for news every couple of seconds, so expect the message 2 to 4 seconds after the winner appears, if you leave that setting as it is. **A spin or re-roll typed early waits its turn.** The wheel and bot say "A !spin is in the queue, one moment", and it runs by itself about 2 seconds after the last draw has finished, which with the standard timings is about 15 seconds after that spin. Only one waits: another typed meanwhile takes its place, so typing it twice doesn't draw twice. `!giveaway clear` and `!giveaway wipe` drop it, and so does restarting the service. `!giveaway close` leaves it waiting.

## Clear or wipe

Both empty the wheel, let everyone ask to join again, past winners included, and leave entries open or closed as they were.

- **`!giveaway clear`** keeps the recent draws, so `!giveaway show winner` can still show the last winner. The service keeps up to 20 of them, with the names that were on the wheel, and the latest can be read at its `/state` address.
- **`!giveaway wipe`** removes those too, along with any message on the wheel and the badges the service remembers from chat. No name from before is left in its saved list or at `/state`, apart from [bans](#banning-someone), which stay until you lift them. **It can't be undone.** It doesn't reach copies you have made of the files, or what chat and your stream have already shown.

Neither changes your settings or the Twitch sign-in.

## Entering someone else

The broadcaster and moderators can type `!enter @Alice` (or `!join @Alice`) for someone who can't. **Alice is checked just like anyone else**, and the draw waits for the check. Use `!giveaway add` only when you mean to skip the checks.

Twitch only shows someone's subscriber badge on their own messages. The service remembers badges from chat it has heard since it last started. If it hasn't heard from someone and a subscription could have let them in, it leaves them off, the bot says nothing to them, and the wheel suggests they chat and you try again. With subscribers only, that means anyone it hasn't heard from.

## Drawing

A draw is refused while anyone is still being checked, and the wheel shows a **Checking** pill until they're done. Type `!giveaway close` first, so new people don't keep it waiting.

## Screenshots

<p><img src="docs/decorations.png" alt="Giveaway wheel with stars in the Cosy summer pastel preset" width="420"></p>

## Style presets

One setting picks the look, from the same twenty-two presets as every overlay in this set.

<p><img src="docs/presets.png" alt="A grid of this overlay in each of the twenty-two style presets" width="760"></p>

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
| `!enter` or `!join` | anyone | Joins the giveaway, while entries are open. The bot confirms it if replies are on. |
| `!enter @Alice` | broadcaster, mods | Enters someone else, who still has to qualify. Several names can follow, each with an `@`. |
| `!giveaway spin` | broadcaster, mods | Draws a winner. |
| `!giveaway spin 3` | broadcaster, mods | Draws several different winners in turn. |
| `!giveaway lock` | broadcaster, mods | Stops `!giveaway spin`, `!giveaway spin 3` and `!giveaway reroll` from drawing, until you unlock it. |
| `!giveaway unlock` | broadcaster, mods | Lets the wheel be spun again. |
| `!giveaway open` | broadcaster, mods | Opens entries, and lets earlier winners join again. |
| `!giveaway close` | broadcaster, mods | Closes entries. People already waiting are still checked. |
| `!giveaway show entries` | broadcaster, mods | Lists everyone on the wheel in chat, without an `@`. A long list takes several messages. |
| `!giveaway set who followers` | broadcaster, mods | Changes who can enter to `followers`, `subscribers` or `anyone`, and checks everyone on the wheel again. |
| `!giveaway show who` | broadcaster, mods | Shows who can enter on the wheel. |
| `!giveaway set follows 20261128` | broadcaster, mods | Needs a follow on or before that day, and checks everyone on the wheel again. The bot confirms the date. `2026-11-28` works too. |
| `!giveaway set follows off` | broadcaster, mods | Removes the follow date. Your rule for who may enter still applies. |
| `!giveaway show follows` | broadcaster, mods | Shows the follow date on the wheel. |
| `!giveaway clear` | broadcaster, mods | Starts a new giveaway with an empty list. Keeps the history of recent draws. |
| `!giveaway wipe` | broadcaster, mods | Resets completely: the list and the history of draws. Bans are kept. It can't be undone. |
| `!giveaway remove Alice` | broadcaster, mods | Removes one person. They can join again. |
| `!giveaway ban @Alice` | broadcaster, mods | Removes someone and keeps them out until you unban them. Several names can follow. |
| `!giveaway unban @Alice` | broadcaster, mods | Lifts a ban, so they can join again. It doesn't put them back on the wheel. |
| `!giveaway add Alice, Bob` | broadcaster, mods | Adds people by hand, without checking them. |
| `!giveaway reroll` | broadcaster, mods | Puts the last winner back and draws again. |
| `!giveaway show winner` | broadcaster, mods | Shows the most recent winner again. |

## Banning someone

`!giveaway remove` takes someone off the wheel, but they can type `!enter` straight back in. **`!giveaway ban @name` keeps them out for good**, until you type `!giveaway unban @name`.

- They're taken off the wheel, and can't come back by typing a join word, by a moderator using `!enter @name`, or with `!giveaway add`. They get no reply when they try, so trying again and again gets them no attention.
- **A ban lasts** through `!giveaway clear`, `!giveaway wipe` and restarts. Only `!giveaway unban` lifts it.
- **Changing their username doesn't get round it.** It goes by Twitch's own account ID as soon as the service has seen it. Someone banned before they've ever chatted is matched by their username until then.
- You can ban someone who isn't on the wheel, including someone who has never joined, and several at once: `!giveaway ban @Alice @Bob`.
- The list of bans is never shown on your stream or put on the service's public address. It's kept on your service, with the list of entrants.
- A winner already drawn stays drawn. A ban applies from the next spin.

## Locking the wheel until the draw

If your giveaway runs for a while, type `!giveaway lock` so that a `!giveaway spin` sent by mistake can't pick a winner early. **Type `!giveaway unlock` when you're ready to draw.**

- **A badge beside the others under the wheel always shows where it stands:** **Locked** or **Unlocked**, which your viewers can see. Change either under **Wording**, or empty one to hide it.
- While it's locked, `!giveaway spin`, `!giveaway spin 3` and `!giveaway reroll` are refused, and a message on the wheel and from your bot, if replies are on, says why. Your viewers can see the message on the wheel.
- A spin already waiting its turn is dropped when you lock, and doesn't come back when you unlock.
- Everything else still works, including entries, `!giveaway show winner`, and `!giveaway clear` and `!giveaway wipe`. **The lock doesn't protect your list from those last two.**
- **It stays locked** through restarts, `!giveaway clear` and `!giveaway wipe`, until you unlock it. It doesn't unlock by itself on your giveaway date.

## Changing the rules from chat

`!giveaway show who` and `!giveaway show follows` change the rules without touching the service. A message on the wheel confirms each change, and [the bot answers in chat](#what-the-bot-says-back) if replies are on. Each time you type `!giveaway open` you are reminded of a follow date, and of who can enter if you have set that from chat.

- **Who can enter:** `followers` lets followers in, and subscribers get straight in. `subscribers` lets only subscribers in, going by their latest chat badge. `anyone` asks for neither.
- **The follow date** applies on top, to subscribers, VIPs and moderators too. With `anyone`, setting one means people have to follow to enter. The day ends at midnight on the clock of the computer running the service.
- **Everyone on the wheel is held to a new rule.** Where Twitch has to be asked about someone, they stay on the wheel while they're checked, the **Checking** pill counts them, and nothing can be drawn until it's done. Anyone who doesn't qualify comes off, and your bot tells them why if replies are on.
- The broadcaster and people added with `!giveaway add` stay. Earlier winners stay winners, and one who would be put back by `!giveaway reroll` is held to the new rule first. If that needs a check, type it again once the check is done.
- Anyone turned away before the change has to type `!enter` again.
- **A rule stays until you change it**, through restarts, `!giveaway clear` and `!giveaway wipe`. It wins over the settings file, even after `!giveaway set follows off`.

## What the bot says back

With replies on, **anyone who gets in with `!enter` or `!join` is told they're in.** Someone who has to be checked hears once they've passed, and when many join together each message names several of them. To turn this off, set `WHEEL_SAY_ENTERED` to nothing on the service.

**A winner who has been shown keeps their message.** `!giveaway clear` or `!giveaway wipe` before the wheel has shown a winner cancels it, but after that it's still sent. The wheel finishes a spin it has started even if you clear, so leave it to finish if you want that winner told. A winner's message still waiting when the service restarts is sent afterwards, unless it's more than about 2 minutes late.

**If chat is lost for a while** with entries open, the bot asks anyone who tried to enter and isn't on the wheel to try again, once chat is back. It covers 5 seconds or more out of reach, including a restart, and asks no more than once in 5 minutes.

**The service watches for each message in chat.** If StreamElements accepts one and it doesn't appear within 20 seconds, [the health page](server/README.md#if-something-is-wrong) says so.

The bot also answers what you and your moderators type, so you know it worked even with the overlay closed.

- **Opening and closing:** `!giveaway open` says how to join and who can enter, and `!giveaway close` says how many are on the wheel.
- **Locking:** `!giveaway lock` and `!giveaway unlock` say that the wheel is locked or unlocked.
- **Who's on the wheel:** `!giveaway show entries` gives the number and everyone's name, without an `@`, so nobody is pinged by it. Anyone still being checked is counted but not named. A long list is split into several messages, a couple of seconds apart.
- **Rules:** changing or asking with `!giveaway show who` and `!giveaway show follows` gets the rule in force.
- **Changing the list:** `!giveaway add`, `!giveaway remove`, `!giveaway ban`, `!giveaway unban`, `!giveaway clear` and `!giveaway wipe` say what they did.
- **Entering someone:** `!enter @name` says whether they're on the wheel or why not. Several names get one reply between them, once they've been checked. If a check is slow, the bot answers for the others after about 10 seconds and follows up.
- **When nothing happens:** a spin or re-roll that can't be done says why, as does a rule or date that isn't understood.

**Anyone can take themselves off with `!leave`**, even while entries are closed, and the bot tells them they've left, at most once in 10 minutes each. They can type `!enter` again for as long as entries are open. It only works for whoever types it, so to take someone else off, use `!giveaway remove`.

**Anyone already on the wheel who types `!enter` again is told they're already in**, at most once in 10 minutes each, so repeating it can't fill chat. To turn this off, set `WHEEL_SAY_ALREADY` to nothing on the service. `!enter` while entries are closed gets no reply. Anyone turned away is told why, and winners are congratulated. To stop the bot answering commands, set `WHEEL_CONFIRM=0` on the service.

## Settings

**The service only needs your StreamElements token.** Who may enter and the follow date are changed from chat, and the odds and the bot's wording have defaults you can change on the service, listed in [the hosting guide](server/README.md#settings). The widget's own settings cover the service address, how it looks, its wording, animation and sounds.

## Local development

From this folder, run `python3 -m http.server` and open `/dev/`. A pretend service stands in for yours, so you can try joining, checking, drawing and a lost connection without hosting anything.

## Testing

```sh
npm test
```

The tests drive the widget with a pretend service, and the service with a pretend Twitch chat, Twitch API and StreamElements. Nothing in them reaches the internet.

## Compatibility and limitations

- Twitch only, one channel to each running copy of the service.
- **The service has taken a real entry from Twitch chat and drawn it, and a reply from its bot has reached real chat through StreamElements. Not every command and reply has been tried there, and nor has a whole busy giveaway.** Treat your first giveaway as a trial and try it with a friend first. StreamElements lists the address the bot posts through in its API file, and says little more about it.
- Chat sent while the service is offline is not read later. The bot asks people to try again, as [described above](#what-the-bot-says-back), if replies are on.
- People are checked once, when they join. Someone who unfollows afterwards stays on the list.
- The widget has no spin or clear buttons, because it can't change anything on the service. Use chat.
- It works with Mix It Up as a widget that reads your service, though that has not been tried.

## License

[MIT](../../LICENSE)
