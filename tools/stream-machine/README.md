# Stream Machine

Stream Machine runs on your streaming computer and serves these overlays to OBS as browser sources. Subs, gifts, bits, Power-ups, follows, raids, channel points and chat come straight from Twitch, and tips come from StreamElements, Streamlabs or Ko-fi, so there is no second service sitting between what your viewers did and what your overlays show.

The overlays are the same ones you may already use in StreamElements, with the same settings, and nothing about them is rewritten. This is the first version, so please compare it with what you use now for a stream or two before you rely on it.

## Getting started

1. Install Python 3.8 or newer, if you do not have it. On Windows, tick **Add python.exe to PATH** in the installer.
2. Unzip the download and open `Open-Stream-Machine.cmd` on Windows, or run `./start.sh` on Linux or macOS.
3. Your browser opens the dashboard at `http://127.0.0.1:8920/`. Leave the app's window open while you stream.

## Signing in to Twitch

Twitch asks each app to be registered, which takes a couple of minutes and only happens once.

1. Open the [Twitch developer console](https://dev.twitch.tv/console/apps) and register an application.
2. Give it any name, put `http://localhost` as the redirect address, and set the client type to **Public**.
3. Copy its Client ID into **Connections** on the dashboard and press **Sign in**.
4. Approve the code on Twitch's page, signed in as the channel the stream is on.

There is no client secret to keep. If the app is not opened for 30 days, Twitch ends the sign-in and you approve a new code.

## Adding an overlay

1. Press **Add an overlay** and choose one.
2. Change its settings. The preview beside them follows as you go, and the buttons under it pretend a follow, a sub, a gift, bits, a tip, a raid, a redemption or a chat message.
3. Press **Save to stream**.
4. In OBS, add a **Browser** source, paste the overlay's address into **URL**, and give it the width and height of the box you want.

Nothing you try in the preview reaches your stream or your real counts. **Duplicate** gives you a second copy with its own address and settings. As in StreamElements, two copies of one overlay share what they have counted unless their settings give them different storage names.

## Coming from StreamElements

In StreamElements, open the widget's settings, choose **Open Editor**, and copy everything on its **Data** tab. On the same overlay in Stream Machine, open **Bring settings across from StreamElements**, paste it, check the preview and save. Counts and goals already reached in StreamElements do not come across, so set those with the overlay's own commands.

## When a browser source was closed

Each sub, gift, cheer, tip, follow, raid and redemption is written down as it arrives. A browser source that was hidden or closed is given what it missed when it comes back, for up to 12 hours. Chat is never kept, so an old command cannot run twice.

This only covers the time the app itself is running. Twitch does not send anything again for the time the app was closed, so start it before you go live.

## Tips

Twitch has no tips of its own, so connect whichever pages you use, under **Connections**.

- **StreamElements**: paste the JWT token from your StreamElements channel settings.
- **Streamlabs**: paste the Socket API Token from Settings, API Settings, API Tokens.
- **Ko-fi**: Ko-fi can only send tips to an address on the internet. Point a tunnel, such as a Cloudflare Tunnel, at `http://127.0.0.1:8921` and nothing else, give Ko-fi that address with `/kofi` on the end, and paste Ko-fi's verification token into the app.

Those tokens are as good as a password, so never show that page on stream.

## What Twitch does not tell anyone

- A resub is only announced when the viewer shares it in chat. A renewal they say nothing about is not sent to any app, this one included.
- Tangia and Blerp spend bits in their own ways, so they behave as each overlay's settings describe.
- 7TV, BetterTTV and FrankerFaceZ emotes are not drawn yet. Twitch's own emotes and badges are.

## Overlays that need something else too

- **Giveaway Wheel** and **Two Truths and a Lie** still use the services you host for them, set in their settings as before.
- **Song Queue** reads the [song request bot](../song-requests/), which for now is still its own app. Song requests are due to move into Stream Machine next.
- **Now Playing** with Spotify asks you to sign in again, because the overlay is at a new address.

## Your files

Everything is in the `data` folder beside the app: your overlays and their settings, what they have counted, the sounds you added, and your sign-ins in `logins.json`, which only your own user account can read on Linux and macOS. To move to a new version, copy the `data` folder across. The app does not update itself yet.

The dashboard answers only this computer. If another program already uses port 8920, start the app with `--port` and a different number, and the overlay addresses change to match.
