# Song Request Bot

A standalone Windows bot for Twitch chat and Spotify Premium. It sends replies from the Twitch channel owner's account. Keep Spotify's desktop player open with your PC selected as the active playback device.

## Open the app

**Already started setup?** Stop the old bot window. Extract the files from this update into your existing bot folder and accept replacements for matching filenames. The update does not ship a `config.json`, login files, or request state. Keep those files in the folder so the app can use your saved setup. Open **Open-Song-Requests.cmd**.

In **Setup**, use **Check connections** if you already signed in. If either connection is missing, enter the developer app details and use **Connect Spotify** and **Connect Twitch**. Each opens the appropriate browser sign-in. The redirect URLs shown in the app are copyable. Once both connections are ready, click **Start bot**. The status bar and activity log show whether it connects to chat.

In **Commands**, select a command to edit its trigger, permission, enabled state and reply templates. The text below each reply shows its available placeholders. A blank reply suppresses that chat message. Choose **Save changes**. A running bot picks the new commands up within a second, so there is no need to restart it. Disabling the song request command also disables reward-based song requests. A configured Channel Points reward is open to people who can redeem it on Twitch and is independent of the typed chat command's role setting.

You can create a new optional Channel Points reward from the **Setup** tab with the bot stopped.

## Opening the app each time

Double-click **Open-Song-Requests.cmd**. For a shortcut, open the **Setup** tab and use **Shortcuts**: **Add to desktop**, and **Add to Start menu** (Windows), **Add to applications menu** (Linux) or **Add to Applications folder** (Mac). **Remove shortcuts** takes away only the ones the app made. Each shortcut has the music note icon and starts the app from this folder, so keep the folder where it is. An update never breaks one. (**Create-Desktop-Shortcut.cmd** still works on Windows for a desktop shortcut without opening the app.)

If Python is missing, or was installed without Tkinter, the launcher says so, opens the Python download page and lists the steps: tick **Add python.exe to PATH** and leave **tcl/tk and IDLE** ticked. On Linux or macOS, `./start.sh` checks the same things and tells you the command to install what is missing, such as `sudo apt install python3-tk`.

## The queue feed

While the bot runs it shares the current song and the queue, with who asked for each song and how long until it plays, at `http://127.0.0.1:8784/queue.json`, for the app's **Queue** tab. It answers only to this computer, and only to the app: a web page, such as an OBS browser source, is refused, and the log says so. The Song Queue overlay can no longer read it.

The bot only asks Spotify for the queue while the app is asking, which is about every 20 seconds while the **Queue** tab is showing and the window is not minimised. Each refresh asks Spotify for the queue, and for the player about once a minute, because how far into the song it is comes from the clock in between. While chat is busy, the queue view waits a moment (see **Spotify requests while chat is busy** under Limits). Spotify limits how often it can be asked, so leave the app on another tab, or close it, when you are not using the queue.

If another program already uses port 8784, add `"feed_port": 8790` (or any free port) to `config.json`, or `"feed_port": 0` to turn the feed off, which also turns the Queue tab off. Restart the bot after changing it. Chat requests are never affected if the feed cannot start.

## Stream Deck buttons

The **Stream Deck** tab gives you five buttons for your Stream Deck, to control Spotify through the bot: previous song, play and pause, next song, volume down and volume up. Stream Deck has to be on the same computer as the bot, and the bot has to be running.

**The plugin** is the best way to have them. Press **Install plugin** and Stream Deck asks whether to add it, or press **Save plugin file** and open the file yourself. Its five actions then appear in Stream Deck's list under **Song Requests**, ready to drag onto keys. It needs Stream Deck 6.4 or newer.

- The volume keys show Spotify's volume, such as `60%`, and update after each press. The bot learns the volume with one read of Spotify's player when the keys appear, and from then on from what it sets.
- While Spotify has the bot waiting, every key gets a red circle and shows the minutes left, such as `33m`, and goes back by itself when the wait ends. A press during the wait does nothing and the key shows a warning.
- The plugin asks the bot for its status every few seconds. That is answered from what the bot already holds, so it costs Spotify nothing. A key press asks Spotify once or twice.
- It holds the bot's address and a secret, so nothing is typed in. If you press **Make new addresses**, install the plugin again.

**Without the plugin**, use a Website action for each button. Their pictures never change, and the red circle only shows on this tab.

1. Press **Save pictures** and choose a folder. The pictures are drawn from the app's theme, so a change to `theme.json` changes them.
2. In Stream Deck, drag a **Website** action (in the System group) onto a key, press **Copy address** beside that button in the app and paste it in, and tick **GET request in background**.
3. Click the key's picture, choose **Set from file**, and pick its picture from the folder.

Each button's address, and the plugin, hold a secret that only this computer knows. A web page cannot press a button even if it has the address, and an address with the wrong secret does nothing. If one gets out, press **Make new addresses**. The buttons use the queue feed's port, so they do not work if `feed_port` is `0`.

Each press goes through the same Spotify wait as everything else, so none is sent while Spotify has the bot waiting, and the log says why. On Windows with Spotify open, previous, next, play and pause use no Spotify request at all when the fade around them is off (see **Spotify on the same Windows computer**), and volume uses one for a whole run of taps, or two when the volume is not known yet. Tap a volume button as many times as you like and the key shows each step at once, but Spotify is only told the volume you reached, about a second after you stop, so going from 90 to 40 is one request, or four small ones, a third of a second apart, when the volume fade is on, which it is for changes of 20 points or more. Otherwise each uses one, and a play and pause press uses two for the first press after a pause. Volume changes by 10 percent a tap, which the **Limits** tab can change. Spotify's own "previous" goes back to the start of the song when you are more than a few seconds in. A different Stream Deck plugin that shows the song or the volume asks Spotify every few seconds on its own, and those requests are not counted in the bot's log, so if your Spotify limit keeps being hit, try without such a plugin.

## Spotify on the same Windows computer

When the bot runs on Windows and the Spotify desktop app is open on that computer, the bot presses previous, next, play and pause in the app itself, through Windows' own media session, the one behind the volume pop-up's song card, and reads the song playing and how far into it from there. None of that goes to Spotify's web service, so it costs nothing against its rate limits, and the buttons and `!snext`, `!splay` and `!spause` keep working while the bot is waiting out a limit. Nothing needs setting up: no sign-in, no extra program and no change to Spotify.

Only the Spotify session is touched, never another player or the keyboard's media keys. If Spotify is not open on that computer, or Windows does not answer, the bot goes back to the web service for that press, as it always has. A skip is the one thing it will not send a second way when it cannot tell whether the first reached Spotify, because that could skip two songs. If Windows refuses three presses in a row the bot stops trying it until it is restarted, and the log says so.

Volume, searching and the queue are not available this way, so they still use the web service, and so does everything on Linux and Mac. The **Limits** tab has a setting to turn this off. The bot starts one small PowerShell helper with no window for it, and the log says when it is in use. Reading the song from Windows is matched to Spotify's by title and artist, since Windows gives no link.

## Running the tests

From the repository root, `npm test` runs the bot's tests with everything else. To run only them, use `node scripts/test-all.js song-requests`, or `python3 tools/song-requests/test/run.py` if you don't have Node. They use small fakes for Spotify and Twitch, so they need no accounts, no network and none of your own files.

## Managing the queue

The **Queue** tab shows the song playing and the songs waiting, with who asked for each and roughly when it plays, It is the tab the app opens on once setup is complete, and the app takes you there when the bot connects, unless you have already chosen a tab. Select one or more songs and press **Remove selected** (or the Delete key), and **Skip this song** moves on from the one playing. A song you queued yourself can be removed too.

Spotify cannot take a song out of its queue, so the bot marks a removed song and skips it the moment it starts, which is also how `!sremove`, a moderator's `!sdrop` and a blocked song work. The queue only shows while the bot is running. The app asks the bot for it every few seconds while the tab is showing, and leaves the bot a small file for each removal, which the bot picks up within a second or so and deletes.

## Starting the bot

The bot starts by itself when the app opens, once setup is complete: your channel, the Spotify and Twitch app details and both sign-ins. A new install that has not been set up is left alone. Untick **Start the bot when the app opens** under **Start-up** on the Setup tab, and press **Save changes**, if you would rather press **Start bot** yourself. After an update restarts the app, a bot that was running starts again whatever this is set to.

## Updates

The app looks for a new version a few seconds after it opens and then about every hour. It first reads a tiny file from the project's website, which has no request limit, and only asks GitHub's release list if the website cannot say. Both are asked in a way that costs nothing when nothing has changed, the hour is spread out a little so apps opened together do not all ask together, and after an error the wait grows, up to six hours, and never undercuts what GitHub asked for. When one is found a bar appears under the title saying so, with **Update now** and **Later**. **Update now** saves your settings, restarts the app and puts the new version in place. If the bot was running, it starts again by itself about ten seconds later.

With **Update the app automatically** ticked (the default), a new version is also downloaded in the background and put in place the next time the app is opened with the bot stopped, so a stream is never interrupted. Untick it and nothing is downloaded until you press **Update now**.

- **Going back:** one earlier version is kept after an update. **Go back a version** on the Setup tab restores it, and that update is not offered again. A new version that stops within moments of starting is put back by itself.
- **Your files are safe:** an update replaces only the app's own files. Your settings, sign-ins, blocked songs, theme and anything else you added are never touched, and a theme file is only added if you do not have one.
- **How it is checked:** the app only downloads from this repository's own releases, over HTTPS, and only a file that matches the SHA-256 digest published beside it. It refuses anything that holds a file it should not, or a version that does not match its release. This protects against a damaged or swapped download, but it rests on trust in the repository itself, because the releases are not separately signed.
- **Privacy:** the check sends no name, settings or identifier, only the usual request to the website or GitHub.
- **A copy of the repository** never updates itself, so working on the code is safe.

## Making it your own

The name, icon, colours and fonts all come from `theme.json` in the app folder, so you can rebrand the app without touching any code. Edit the file, save it and open the app again.

- `name` is the title in the window and the banner.
- `icon` is a PNG in this folder, used as the window icon and beside the title. Replace `icon.png` or point this at your own picture, and replace `icon.ico` too if you want the desktop shortcut to match.
- `colours` holds `background`, `panel`, `field`, `track`, `text`, `muted`, `accent` (the "connected to chat" line in the log), `problem` (warnings in the log) and the status light's `green`, `amber` and `red`. Each is a six-digit hex colour such as `#1a1a1a`.
- `fonts` lists font families in order of preference, and the first one installed is used. To ship a font with the app, put the file in this folder, name it in `font_file`, and list its family first. A bundled font is loaded on Windows only, and other systems use the next family in your list.
- `lowercase` writes every word in the app in lowercase, and `sparkles` adds the drifting sparkles in the banner.

A value the app does not understand is ignored, the default is used instead, and a note at the bottom of the window says which one. If you update the app by extracting a new ZIP over this folder, keep your own `theme.json`.

## First-time account setup

1. Extract the ZIP to a folder you can keep. Install [Python 3.11 or newer](https://www.python.org/downloads/windows/) if needed. The bot uses Python's standard library, so there are no packages to install.
2. In the [Spotify Developer Dashboard](https://developer.spotify.com/dashboard), create an app with **Web API** selected. Set its redirect URI to `http://127.0.0.1:8783/callback`. Copy the Client ID. This app uses PKCE, so it does not need a Spotify client secret.
3. In the [Twitch Developer Console](https://dev.twitch.tv/console/apps), register a **Confidential** app with the redirect URL `http://localhost:8783/callback`. Twitch requires 2FA enabled for app registration. Copy the Client ID and generate a client secret.
4. Open **Open-Song-Requests.cmd** (on Linux or macOS, run `./start.sh`) and enter your app details in **Setup**. Keep the config and both login JSON files private. Leave the Reward ID blank for chat-only operation.
5. Click **Connect Spotify** and approve as the Premium account you play from, then **Connect Twitch** and approve as your **channel account**. The browser must be on the PC running setup so it can reach the local callback.
6. Start a playlist in Spotify on your PC. Click **Check connections**, then **Start bot** and look for the Twitch connection message. Turn off Songify's matching chat commands while testing to avoid processing a request twice.
7. In chat try `!song`, `!sr Artist - Title`, and `!pos`. Check the actual Spotify queue. Have a mod and a non-following viewer try `!svol` and `!sr` to verify your channel's permissions. If you revoke or change either authorization, reconnect that service in **Setup**.

## Chat commands

Type `help` after any command, such as `!sr help`, and the bot explains it to anyone allowed to use that command. To request a song actually called Help, include the artist, as in `!sr The Beatles - Help!`.

The broadcaster can use every command. Subscribers includes T1, T2, T3, and founders with a subscriber badge. A follower can use follower commands even without a sub or VIP badge.

| Command | Access | Behaviour |
| --- | --- | --- |
| `!sr <music link or Artist - Title>` | Mods, VIPs, subs, followers | Adds a track directly to Spotify's active playback queue, credits the requester and says roughly how long until it plays |
| `!pick <number>` | Everyone | Chooses one of the songs the bot offered after a typed `!sr` search. The offer lasts one minute and belongs to the viewer who searched |
| `!song` | Everyone | Shows the current track and credits the requester when known |
| `!next` | Mods, VIPs, subs, followers | Shows the next track, excluding tracks marked for skipping |
| `!snext` | Mods | Skips the current track |
| `!sremove` | Mods, VIPs, subs | Marks the user's most recent pending request to be skipped |
| `!sdrop <@name, number, link or song name>` | Mods | Removes someone else's song: that person's most recent pending request, the song at that number in `!queue`, or the one matching a link or part of its name. If several songs match, it lists them and removes none |
| `!pos` | Mods, VIPs, subs, followers | Shows the user's request positions in Spotify's visible queue |
| `!queue` | Mods, VIPs, subs, followers | Shows the first five tracks, excluding tracks marked for skipping |
| `!svol [0–100]` | Everyone to see it, mods to set it | `!svol` shows the active device's volume when Spotify reports one. `!svol 35` sets it, and only moderators and the broadcaster can. |
| `!splay` | Mods | Resumes playback |
| `!spause` | Mods | Pauses playback |
| `!sversion` | Mods | Says which version is running, so you can tell whether an update has gone in |
| `!supdate` | Mods | Downloads the newest version and restarts the app with the bot running, which takes about ten seconds. It needs the app opened with `Open-Song-Requests` or `start.sh` |
| `!togglesr` | Mods | Toggles requests and attempts to pause or resume the configured Twitch reward |
| `!playlist` | Everyone | Shows the current playlist's link and its name when Spotify makes the metadata available |
| `!sblock [link or Artist - Title]` | Mods | Blocks a song from being requested. With nothing after it, blocks the song that is playing and skips it |
| `!sunblock <link or part of the name>` | Mods | Lets a blocked song be requested again |
| `!scommands` | Everyone | Lists the commands the person asking can use |

## Limits and blocked songs

The **Limits** tab holds the numbers below. **Save changes** (top toolbar, or on the Commands tab) writes them to `config.json` and a running bot starts using them within a second. Only sign-in details (channel, client IDs, secret) need a stop and start.

- **Most requests waiting per VIP** (default 5, 0 for no limit) is the same limit for people with the VIP badge. Mods and the broadcaster stay unlimited.

- **Most requests waiting per viewer** (default 3, 0 for no limit) stops one person filling the queue. Requests from mods and the broadcaster ignore it, and so do Channel Points redemptions, because the viewer has already paid.
- **Minutes someone must have followed** (default 0, which is off) asks new followers to wait before using `!sr`. Subs, VIPs and mods are not held to it.
- **Options offered for a typed search** (default 3, 0 to queue the best match straight away, up to 5). When someone types `!sr Artist - Title`, the bot lists the closest matches in chat and they choose with `!pick 1`, `!pick 2` and so on. Karaoke, tribute and instrumental versions are ranked last unless the viewer asked for them. Links are queued straight away. Typed Channel Points requests ask the same question, and the viewer's pick skips the per-viewer limit.
- **Queue without asking when the match is certain** (default 1, 0 to always ask). When the top Spotify result has the same artist and title as the link or the typed `Artist - Title`, ignoring accents, punctuation, "feat." tails and "(Remastered)" tags, the song is queued at once. A live, remix, acoustic or karaoke version never counts as certain unless the viewer asked for one. Loose typed text must contain every word in one result and not also match another artist's song. Anything less certain asks as before, and the log line says which songs were queued without asking.
- **Spotify requests in 30 seconds above which the queue view waits** (default 12, 0 for never). While the app's Queue tab is open the bot asks Spotify for the queue every 20 seconds. If the bot has made this many requests in the last 30 seconds, which means chat is busy, that refresh waits until it has not, so chat commands and the Stream Deck buttons, which are never held back by this, come first. The log says when it waits and when it carries on.
- **Volume change for each Stream Deck volume button press** (default 10 percent, 1 to 50).
- **Steps in a volume fade for a change of 20 or more** (default 4, 1 to 10, 1 for no fade). A change of 20 points or more, from a run of taps or from `!svol`, is made in this many small steps a third of a second apart instead of one jump, and costs one Spotify request for each step. A smaller change, such as one tap, is still made at once, and the keys show where the fade is going.
- **Fade the music around pause, play and skips** (default 1, 0 for off). Pausing or skipping fades down first, and playing or the next song fades up, from chat, the Stream Deck buttons and the app alike. It uses the volume fade's shape, in **Steps in the fade around pause, play and skips** of its own (default 7, 2 to 12). More steps are smoother, and each is a Spotify request, so a skip with 7 costs about fifteen instead of one. The bot presses without a fade when it has been busy (see the queue view limit), when Spotify has it waiting, or when the device has no volume control, and it puts your volume back afterwards, trying again if Spotify refuses.
- **Shape of a volume fade** (default 1, a smooth curve, or 0 for a straight line). With the curve the first and last steps are small and the middle ones bigger, so the volume eases in and lands gently, such as 90 to 40 going 82, 65, 48, 40. More steps make the curve smoother.
- **Use Spotify on this computer for play, pause, skip and the song playing** (default 1, 0 for no, Windows only). See **Spotify on the same Windows computer**.
- **Wait after a Spotify rate limit that gives no time** (default 5 minutes, 1 to 60). When Spotify says how long to wait, which can be hours, the bot waits exactly that long, because asking again early keeps the limit going. When it says nothing, the bot waits this long, and twice as long each time it happens again, up to an hour. Chat replies say how long is left, and the log says when the wait ends.

Blocked songs are kept in `blacklist.json` and shown on the **Blocked songs** tab, where you can remove them. A song is blocked by its Spotify link and also by its Artist - Title, so a re-release of the same song is caught as well. Blocking a song also marks any pending request for it to be skipped. The request and block replies can be edited under **Commands**.

If you signed in to Spotify before this update, click **Connect Spotify** once more. The bot now asks for `user-read-private` so Spotify can hide tracks that aren't playable in your country. Until you reconnect, it keeps working without that check.

## Log file

The bot writes everything it does to `bot.log` in its folder, including the full reason whenever a command fails. Click **Open log file** in the app, or open it in Notepad. It is capped at about 1.5 MB in total. If a command ever answers "the bot couldn't complete that", the lines in this file say why. It starts with the version, your settings and which commands are on, notes every Spotify rate limit with the reason, the time Spotify asked for and when the wait ends, says once a minute how many times Spotify was asked and for what, and with each rate limit how many times in the 30 seconds and 5 minutes before, and notes when the queue feed starts and stops being read. When you ask for help, send the lines from around the problem. It holds chat messages that were sent to the bot as commands and no passwords or tokens, but look it over before sharing it.

## Optional Channel Points reward

Stop the bot and run `.\Run-Bot.cmd create-reward --reward-cost 500`. This creates a Twitch reward called **Spotify Song Request** that requires text input, then saves its ID in your config. Add `--reward-title "Your own title"` to choose a different title. Set the cost before running the command. Rewards accept a Spotify track link or Artist - Title. Point redemptions are managed in Twitch's reward queue, where you can refund failed requests manually.

An existing text-input reward can be used by supplying its ID in `config.json`. Twitch only allows the app that created a reward to pause or resume it through the API. To get the full toggle behavior, create the reward using this bot. The bot still toggles chat and reward request handling on its side if Twitch rejects a reward update.

## Links from other music services

`!sr` accepts links from Spotify, YouTube, YouTube Music, Apple Music, Deezer and SoundCloud. For anything that isn't Spotify the bot reads the song's title and artist from the service's own public lookup, which needs no account or key, removes noise such as "(Official Video)", searches Spotify, and offers the closest matches for the viewer to choose with `!pick`, the same as a typed search. The viewer is asked to confirm unless the match is certain (see **Queue without asking** above), even when **Options offered for a typed search** is 0, because matching a song across services is a guess. If `!pick` is turned off, the best match is queued straight away.

- **YouTube and YouTube Music:** `youtube.com`, `music.youtube.com`, `youtu.be`, and Shorts links.
- **Apple Music:** a song link, or an album link with `?i=` on the end, which is what Apple's share button gives.
- **Deezer:** `deezer.com/.../track/...` links, and Deezer's short share links.
- **SoundCloud:** `soundcloud.com/artist/track` links, and `on.soundcloud.com` share links.
- **Not supported:** Tidal and Amazon Music have no public way to read a song's name without an account and a developer key. Those links, and any other site, get a reply listing what does work and explaining how to get a Spotify link without logging in. The wording is the `unsupported` reply under **Commands**.

Album, playlist and artist links get "Send a link to a single song". The bot only sends the other service the song's id, or for SoundCloud its address, and never the text the viewer typed. Share links are followed one step at a time and only to these services' own addresses. Private tracks can't be read, and songs that aren't on Spotify won't be found.

## Spotify behaviour

- **How often Spotify is asked.** A song request takes about three or four Spotify requests: the search, a read of the queue, the add, and the player when it has not been read in the last minute. Information commands such as `!song`, `!queue`, `!next` and `!pos` share one read for ten seconds. How far into the song it is comes from the clock between reads, and a new read is made when the song changes, should have ended, or has not been read for a minute. On Windows with Spotify open, the song and how far into it come from the Spotify app itself, so the player is only read again when the song changes. Pausing, playing and changing the volume update what is held without asking again. The once-a-minute line in `bot.log` shows what was actually asked.
- The wait time in the request reply adds up what is left of the current song and the length of every queued song ahead of the request, skipping songs marked for removal. It is worked out from the queue just before the song was added, because Spotify puts an added song after the ones queued before it, so it costs no extra request. It is an estimate: skips, pauses and tracks you queue by hand after the last request will change it, and nothing is said while playback is paused. Edit or blank the wording in the `eta` reply under **Commands**.

- Requests go directly into Spotify's queue. Spotify has no Web API endpoint to delete an individual queued track, so `!sremove` marks it for auto-skip once Spotify reports it playing. You may hear part of the track, especially after a manual skip or if Spotify throttles the bot. The bot checks playback in the background only while a skip is pending. Keep it running for those skips.
- An existing queue entry, including a track already playing, blocks duplicates so that the bot can match requests to tracks. Spotify reports a limited upcoming queue and identifies tracks by URI, so manual changes can affect positions and requester attribution.
- The bot caches repeated searches and recent playback reads. It waits after a Spotify 429 using the Retry-After header when provided. Spotify Development Mode apps registered to the same developer account share the same quota, including old apps that are still running.
- To control play/pause or next/previous from Stream Deck without using the Spotify Web API at all, use Elgato's **System → Multimedia** actions. Windows chooses the media session, and the volume it changes is the computer's, not Spotify's. For buttons that control Spotify itself, see **Stream Deck buttons** above.
- Use music you have permission to broadcast on Twitch. This bot controls your Spotify player's queue.


## The status light

The light at the top right of the app is green when the bot is connected and healthy, amber while it is starting, reconnecting, or Spotify is having trouble, and red when the bot is stopped, has stopped with an error, or needs you to sign in again.

## Blocking songs from the app

On the **Blocked songs** tab, paste one or more Spotify track links and press enter (or **Block pasted link**). The song is blocked straight away, even while the bot is running, unless Spotify has asked the bot to wait, when nothing is looked up until the wait is over. **Remove selected** undoes it.
