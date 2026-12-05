# Stream Machine

Stream Machine runs on your streaming computer and serves these overlays to OBS as browser sources. Subs, gifts, cheers, Power-ups, follows, raids, channel points and chat come straight from Twitch, and tips come from StreamElements, Streamlabs or Ko-fi, so there is no second service sitting between what your viewers did and what your overlays show. Song requests for Spotify are built in.

The overlays are the same ones you may already use in StreamElements, with the same settings, and nothing about them is rewritten. This is the first version, so please compare it with what you use now for a stream or two before you rely on it.

## Getting started

1. Install Python 3.9 or newer, if you do not have it. On Windows, tick **Add python.exe to PATH** in the installer.
2. Unzip the download and open `Open-Stream-Machine.cmd` on Windows, or run `./start.sh` on Linux or macOS.
3. Your browser opens the dashboard at `http://127.0.0.1:8920/`. Leave the app's window open while you stream.

## Signing in to Twitch

Twitch asks each app to be registered, which takes a couple of minutes and only happens once.

1. Open the [Twitch developer console](https://dev.twitch.tv/console/apps) and register an application.
2. Give it any name, put `http://localhost` as the redirect address, and set the client type to **Public**.
3. The client type matters: a Confidential application signs in and then stops working after about four hours.
4. Copy its Client ID into **Connections** on the dashboard and press **Sign in**.
5. Approve the code on Twitch's page, signed in as the channel the stream is on. The app asks to read your chat, bits, followers and goals, to write in chat, and to manage channel point rewards, the last two for song requests.

There is no client secret to keep. If the app is not opened for 30 days, Twitch ends the sign-in and you approve a new code.

## Adding an overlay

1. Press **Add an overlay** and choose one.
2. Change its settings. The preview beside them follows as you go, and the buttons under it pretend a follow, a sub, a gift, bits, a tip, a raid, a redemption or a chat message.
3. Press **Save to stream**.
4. In OBS, add a **Browser** source, paste the overlay's address into **URL**, and give it the width and height of the box you want.

Nothing you try in the preview reaches your stream or your real counts. **Duplicate** gives you a second copy with its own address and settings. As in StreamElements, two copies of one overlay share what they have counted unless their settings give them different storage names.

## Song requests

The [Song Request Bot](../song-requests/) is built in, running its own code, so commands, limits, blocked songs and replies behave as they do there. Open **Song requests** on the dashboard.

1. Under **Setup**, create a Spotify app with **Web API** ticked, give it the redirect address the page shows, paste its Client ID and press **Connect Spotify**. Spotify Premium is needed.
2. Tick **Take song requests from chat**. It uses the Twitch sign-in under **Connections** and replies as that channel.
3. **Queue** shows what is playing and waiting, with **Skip this song** and **Remove**. **Commands**, **Limits**, **Blocked songs** and **Log** do what the bot's own tabs did.

If you already use the separate bot, close it first or chat is answered twice. **Coming from the Song Request Bot** brings across your commands, limits, reward, Spotify sign-in and blocked songs. Once Stream Machine has used that Spotify sign-in, the old bot may need connecting again.

A **Song Queue** overlay added here reads its queue from the app by itself while song requests are on. What each command does is listed in the [bot's README](../song-requests/).

## Themes

A theme is a look: the style preset, font, colours, shape, frame and decorations. The dashboard loads the same files the overlays' dev pages save, so a profile you made there can be used here.

- On an overlay, choose **Load theme files**, or pick one already loaded beside **Theme**. It goes into the preview, and **Save to stream** puts it on stream.
- Under **Themes**, **Put on every overlay** gives all of them the same look at once, straight away. There you can also paste the text from **Copy design**.
- **New theme** opens the theme editor, starting from the overlays as they come or from the look of one you have set up. **Edit** changes a theme you already have, and the preview can show it on any overlay. Changing a colour or the font while on a style preset starts a **Custom** look from the colours that preset had.
- On an overlay, **Save this look as a theme** keeps the look you have there.
- **Download** saves a theme as a file the overlays' dev pages can read.
- Saving a theme does not change overlays that already have it. **Save and put on every overlay** does both.
- Wording, goals, commands and sounds are left as they are. A theme replaces the whole look, so nothing of the previous one is left behind.

## Coming from StreamElements

In StreamElements, open the widget's settings, choose **Open Editor**, and copy everything on its **Data** tab. On the same overlay in Stream Machine, open **Bring settings across from StreamElements**, paste it, check the preview and save. Counts and goals already reached in StreamElements do not come across, so set those with the overlay's own commands.

## When a browser source was closed

Each sub, gift, cheer, tip, follow, raid and redemption is written down as it arrives. A browser source that was hidden or closed is given what it missed when it comes back, for up to 12 hours. Chat is never kept, so an old command cannot run twice.

This only covers the time the app itself is running. Twitch does not send anything again for the time the app was closed, so start it before you go live.

## Tips

Twitch has no tips of its own, so connect whichever pages you use, under **Connections**.

- **StreamElements**: paste the JWT token from your StreamElements channel settings.
- **Streamlabs**: paste the Socket API Token from Settings, API Settings, API Tokens.
- **Ko-fi**: Ko-fi can only send tips to an address on the internet. Point a tunnel, such as a Cloudflare Tunnel, at `http://127.0.0.1:8921` and never at the dashboard, give Ko-fi that address with `/kofi` on the end, and paste Ko-fi's verification token into the app.

Those tokens are as good as a password, so never show that page on stream.

## Bits: cheers, Power-ups, Blerp and Tangia

| Where the bits come from | How Stream Machine counts them |
| --- | --- |
| Cheers | Straight from Twitch, with the exact amount |
| Power-ups, including custom ones | Straight from Twitch, with the exact amount, so no prices to set. A Power-up you use for free in your own channel spends nothing and is not sent |
| Blerp | From the message Blerp says in chat, such as `Borgdorf shared 33 Max Verstappen for 100 bits (sound)` |
| Tangia | From a Tangia alert that opens an address of the app's |

Twitch leaves bits spent in extensions out of what it tells apps, which is why Blerp and Tangia need their own routes. Both are set up under **Connections**, and both then count as cheers in every overlay. While the app reads Blerp, Stream Goals is told not to read it as well, whatever its own setting says.

For Tangia, make an alert triggered by a viewer using an interaction (not the plain bits cheer, which Twitch already sends), add the iFrame action, paste the address from the dashboard and give it at least 5 seconds. Tangia does not publish the names of what it adds to the address, so the dashboard shows what arrived. Use Tangia's test button, check the amount is in bits, and remember that the test counts like a real one.

The Tangia route has been tested with stand-ins only. If nothing arrives, OBS may be refusing to let Tangia's page reach your computer, and the tunnel you use for Ko-fi can carry it instead.

## Counting bits from your Twitch goal

If you have a bits goal set up on Twitch, **Stream Goals** can measure bits with it. Open the overlay in the dashboard and tick **Count bits from my Twitch bits goal**. The bar then goes up by however much Twitch's goal goes up, and cheers, Power-ups, Blerp and Tangia are no longer added one by one, so nothing counts twice. It keeps its own total, target, raises and resets, so the goal on Twitch can run as long as you like.

Twitch describes that goal as counting the bits used on your channel. Whether that takes in bits spent through extensions has not been confirmed here yet, so try one small extension purchase and watch the figure.

- It needs your own sign-in. If you signed in before this was added, sign out and sign in again so the app may read your goals.
- It gives amounts only. Alerts and Recent Activity still hear about cheers, Power-ups, Blerp and Tangia in the usual ways.
- When no bits goal is running on Twitch, the bar goes back to counting what happens.
- Bits spent while the app was closed are counted when it comes back, if that is within 12 hours.

## What Twitch does not tell anyone

- A resub is only announced when the viewer shares it in chat. A renewal they say nothing about is not sent to any app, this one included.
- Bits spent in other extensions, such as Sound Alerts, are not counted yet.
- 7TV, BetterTTV and FrankerFaceZ emotes are not drawn yet. Twitch's own emotes and badges are.

## Overlays that need something else too

- **Giveaway Wheel** and **Two Truths and a Lie** still use the services you host for them, set in their settings as before.
- **Song Queue** needs song requests switched on, as above.
- **Now Playing** with Spotify asks you to sign in again, because the overlay is at a new address.

## Updates

The app looks for a new version when it opens and about every hour. When there is one, the dashboard says so at the top, and **App and updates** has **Update and restart**. With **Download new versions by itself** ticked, as it comes, a new version is also downloaded quietly and put in place the next time you open the app, so a stream is never interrupted.

- An update is only taken from this project's own releases, over HTTPS, and only when it matches the SHA-256 published beside it. The releases are not separately signed, so this rests on trust in the project.
- Your `data` folder is never written to by an update.
- One earlier version is kept. **Go back a version** restores it, and a new version that cannot start is put back by itself.
- Updating from the dashboard needs the app opened with `Open-Stream-Machine.cmd` or `./start.sh`. A copy of the project never updates itself.

**App and updates** can also put a shortcut on your desktop and in your applications or Start menu.

## Your files

Everything of yours is in the `data` folder beside the app: your overlays and their settings, themes, what they have counted, the sounds you added, song request settings and blocked songs in `data/songs`, and your sign-ins, which only your own user account can read on Linux and macOS.

The dashboard answers only this computer. If another program already uses port 8920, start the app with `--port` and a different number, and the overlay addresses change to match.
