# Stream Machine

Stream Machine runs on your streaming computer and serves these overlays to OBS as browser sources. Subs, gifts, cheers, Power-ups, follows, raids, channel points and chat come straight from Twitch, and tips come from StreamElements, Streamlabs or Ko-fi, so there is no second service sitting between what your viewers did and what your overlays show. Song requests for Spotify, alerts, a chat bot, an OBS dock and more are built in.

The overlays are the same ones you may already use in StreamElements, with the same settings, and nothing about them is rewritten. This is the first version, so please compare it with what you use now for a stream or two before you rely on it.

## Its own window

Installed with the Windows installer, the dashboard opens in a window of Stream Machine's own, with no browser involved. It is drawn by WebView2, which comes with Windows 11 and almost every Windows 10. Run from the zip, or on Linux and macOS, the window is drawn by Edge, Chrome, Chromium or Brave without tabs or an address bar, or in an ordinary tab if there is none.

## Getting started

**On Windows**, a release also has `stream-machine-<version>-setup.exe`. It needs nothing installed first, since it brings its own Python, installs for you alone without asking for an administrator, and the app then updates itself as usual. It is not code signed, so Windows SmartScreen will ask you to confirm (**More info**, then **Run anyway**). Uninstalling leaves your `data` folder behind. The steps below are for the zip.

1. Install Python 3.9 or newer, if you do not have it. On Windows, tick **Add python.exe to PATH** in the installer.
2. Unzip the download and open `Open-Stream-Machine.cmd` on Windows, or run `./start.sh` on Linux or macOS.
3. The dashboard opens in a window of its own, with no address bar or tabs. It uses Edge, Chrome, Chromium or Brave, whichever the computer has; with none of those it opens as a tab in your usual browser, as `--browser` also does.

Closing the window **minimises Stream Machine to the taskbar** (the Dock on a Mac), where it carries on; click it to open the dashboard again or to quit. Under **Settings** you can have closing quit instead, though never while you are live. **Quit** at the top of the window always stops everything. The window's own minimise button works as usual. Sharing one game or window on a call or stream does not include the app, but sharing your whole screen does, so minimise it first.

The taskbar entry needs Python's Tkinter: it comes with the Windows and python.org Mac installers, and on Linux is the `python3-tk` package. Without it the app still carries on after closing, and opening it again brings the window back.

## Signing in to Twitch

Twitch asks each app to be registered, which takes a couple of minutes and only happens once.

1. Open the [Twitch developer console](https://dev.twitch.tv/console/apps) and register an application.
2. Give it any name, put `http://localhost` as the redirect address, and set the client type to **Public**.
3. The client type matters: a Confidential application without its secret signs in and then stops working after about four hours.
4. Copy its Client ID into **Connections** on the dashboard and press **Sign in**.
5. Approve the code on Twitch's page, signed in as the channel the stream is on. The app asks to read your chat, bits, followers and goals, to write in chat, to make announcements and give shoutouts, to change your title and category, to run polls, predictions and ads, to see who is in chat for loyalty points, to check subscriptions before a walk-on, to send whispers if a command asks for one, to follow Hype Trains, to manage channel point rewards, and to make clips and stream markers.

With a **Public** application there is no client secret to keep. If you already have a **Confidential** one, such as the Song Request Bot's, you can use it instead: choose the bot's `config.json` under **Connections**, or paste the Client ID and client secret. The secret is then kept in `logins.json` with the sign-in. Either way you approve a new code, since Stream Machine asks for more permissions than the bot did. If the app is not opened for 30 days, Twitch ends the sign-in and you approve a new code.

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

The music fades down before a pause or a skip and up again after, from chat, the keys, the page's own buttons, and the pause made around walk-ons and bit alerts. It costs several Spotify requests each time, so **Fade the music around pause, play and skips** under **Limits** turns it off.

If you already use the separate bot, close it first or chat is answered twice. **Coming from the Song Request Bot** brings across your commands, limits, reward, Spotify sign-in and blocked songs. Once Stream Machine has used that Spotify sign-in, the old bot may need connecting again.

`!sversion` says which version of Stream Machine is running, and `!supdate` from a moderator updates Stream Machine itself. While you are live it only downloads, and the new version goes in the next time the app is opened, so your overlays are never taken down mid-stream.

A **Song Queue** overlay added here reads its queue from the app by itself while song requests are on. What each command does is listed in the [bot's README](../song-requests/).

## Addresses that stay put

Every overlay has an address of its own on one port, `http://127.0.0.1:8920/o/` followed by its name, and it keeps that address through renames, updates and restores. The port is remembered from the first start and the app never changes it by itself, so OBS does not need setting up again. If another program has `8920` the very first time, a spare one is chosen and then kept. If something takes your port later, the app says so and stops rather than moving.

## Alerts

Add **Alert Box** for follows, subs, resubs, gifts, bits, tips, raids and channel point redemptions, one at a time, with your own words, and pictures and sounds from your computer. A browser source that opens late is only given the last two minutes, so nobody sits through yesterday's.

## OBS

- **The dock.** In OBS, open **Docks**, **Custom Browser Docks**, and paste `http://127.0.0.1:8920/dock` (the **Control** page shows your exact address). From it you can skip and remove songs, press any overlay's buttons, send an overlay a command without writing in chat, say something in chat, shout somebody out, and replay an alert. A replay only goes to Alert Boxes, so nothing is counted twice.

  It starts with only what is likely to be wanted mid-stream. From the start it can **start and stop** the song bot and the chat bot, close song requests, pause the music, hold every alert, mark a moment in the stream and make a clip.

  **Title and category** can be changed from the dock without opening Twitch, and the categories you use are kept in a drop down there, most used first.

  **PlusPoints** can be kept in the title as `PP: 12/50`. Under the title box, set the points so far and the goal, or press `+1`, `-1` or `+5`. Only the `PP: x/y` part of the title is rewritten, and it is added to the end if the title has none.

  **Settings** at the top of the dock switches on more: polls and predictions (which Twitch allows affiliates and partners), ad breaks, reward sounds, viewers and time live, the moderators' page, chat and shoutouts, any other button of any overlay, and a box for typing an overlay's commands. Test and demo buttons are never in it.
- **Adding sources.** In OBS, enable **Tools**, **WebSocket Server Settings**, and give the app the password under **OBS**. **Add** then makes the browser source in the scene you choose, at the size you give.
- **Ready check** shows what is connected and which overlays are open, and can send a test alert.

## Chat bot

Under **Chat bot** it comes stocked with commands in groups: about the stream (`!uptime`, `!game`, `!followage`), fun (`!hug`, `!8ball`, `!dice`), looking after each other (`!lurk`, `!hydrate`, `!breathe`), counters for moderators (`!deaths`, `!wins`) and your own links (`!discord`, `!socials`, `!schedule`). **The ones that need nothing from you are on from the start**, so if another bot already answers the same words, switch one of the two off. The link commands stay off until you replace the part in square brackets.

**Build a new command**, or **Build** beside one, opens the command builder. It goes through the word, who can use it and how often, offers whole replies to start from, and lets you click any part into the reply while showing what would be said:

| Part | What it says |
| --- | --- |
| `{user}`, `{target}`, `{arg}` | Who used it, who they named (or "chat"), and what they typed |
| `{channel}`, `{game}`, `{title}`, `{uptime}`, `{viewers}` | About you and the stream |
| `{followage}`, `{count}`, `{time}`, `{date}`, `{commands}` | How long they have followed, times used, the time, the date, and the commands anyone can use |
| `{random:a\|b\|c}`, `{number:1-20}` | One of several, or a number |
| `{if:{arg}\|yes\|no}`, `{or:{arg}\|nothing}` | One thing or another |
| `{until:2026-12-25}` | Days until a date |

**Variables and counters** are shared by every command, and have their own list on the page where you can see, set or remove them:

| Part | What it does |
| --- | --- |
| `{add:deaths}`, `{add:jar\|5}` | Adds to a counter and says the new total |
| `{sub:deaths}` | Takes away and says the new total |
| `{var:deaths}` | Says what it holds |
| `{set:today\|{arg}}` | Keeps words in it, saying nothing |
| `{reset:deaths}` | Empties it, saying nothing |

The samples include a death counter (`!died`, `!deathcount`, `!deathundo`, `!deathreset`), a scoreboard (`!win`, `!loss`, `!score`), a plan for the day (`!settoday`, `!today`), a jar, bonks and a saved quote.

Parts can sit inside one another. Only your reply is read for them: what a viewer types is put in as plain words, so nobody can make the bot work something out for them.

It also has timed messages that wait for chat to be talking and, unless you say otherwise, for you to be live, and shoutouts for raiders, by `!so @name` or from the dock, and for people as they arrive. A shoutout posts your message as an **announcement** and gives Twitch's own `/shoutout` too; when Twitch will not give that one, such as offline or too soon after another, the announcement is made on its own.

All of it is on the **Shoutouts** page. Press **Build** beside any message there to put it together by clicking in details such as their name and last category, random lines and either-or parts, with what would be said shown as you go. `{lastcategory}` is the category they were last in: the one on their channel, or, when Twitch shows none, the one their newest clip was made in. **Default** puts the team message back to how it started. Besides raiders, it can shout people out with their first message of a stream, with no entrance or sound:

- **People you name,** each with a message of their own if you like. Leave it empty and they get the usual wording.
- **Anyone in your stream team.** The app asks Twitch which teams your channel is in and who is in them, and you can untick a team. A new teammate is picked up within ten minutes. There is one message for teammates, with `{team}` for the team's name. Somebody who also has a message of their own gets that one.

These words are for arriving by chatting. Somebody who raids in first gets the raid shoutout instead, and is not shouted out again when they chat; `!so` also uses the usual words.

Arrivals are shouted out once a stream each, while you are live and the chat bot is running, and somebody who has already had one by raiding in or by `!so` is not given it twice. A walk-on is separate from all this: a teammate with one gets both their shoutout and their entrance. A big team arriving at once means several announcements, and Twitch limits how often its own `/shoutout` can be given.

What it says depends on what the other streamer was last doing. A game is named ("They were last playing Stardew Valley!"). Categories that are not games, such as Just Chatting, Pools, Hot Tubs, and Beaches, ASMR, Music, Art or Food & Drink, each have their own words, which you can change, remove or add to, and a channel with no category gets a message that needs none. Messages can use `{name}`, `{login}`, `{game}`, `{title}`, `{viewers}` and any part from the builder, and you can try one against a real channel or a pretend category without sending anything. It writes as your channel. Moderation is left to Twitch's AutoMod and your usual tools.

**Sharing commands.** **Export commands** saves them to a file to give to a friend or keep, and **Import commands** adds somebody's file. Imported ones arrive switched off for you to look over, one whose word you already use is left out, and sounds are not included since they are files on your computer.

## Playing with viewers

**Viewer queue** in the sidebar is for playing with chat. Switch it on, open it, and viewers type `!lobby join`. **Next player** (or `!lobby next`) moves the next few to playing and names them in chat. Subscribers can be set to go ahead, and the **Viewer Queue** overlay shows who is playing and who is up. The word can be changed; it is not `!queue`, which is the song queue's.

## Rewards

Under **Rewards**, a channel point reward can play a sound, show a picture and words, change OBS scene (and change back), and say something in chat. Sounds and pictures play on the **stage**, one more browser source: make it the size of your canvas and put it above the rest.

## Streams and reports

**Streams** keeps each stream that happened while the app was running. When one ends, the dashboard opens its report, and the dock shows the short version.

- **Figures** for viewers, chat, subs, bits, follows and raids, each beside an average you choose: the last 5, 10 or 20 streams, the last 7, 30 or 90 days, or every stream kept. It needs two earlier streams in that span.
- **What stands out**, in a few sentences: the busiest stretch of chat, what did better or worse than usual, what a raid did to your viewers, and how many people chatted who had not lately.
- **Charts** over the length of the stream, which you can point at for figures or read as a table.
- **Busiest moments**, as places to look for clips, and your top supporters and chatters.

**Streams** opens with averages per stream over the span you choose, beside the span before it, with totals, hours live and a chart of each figure stream by stream. The app keeps your last 100 streams.

Viewers are counted once a minute. For chat, only who spoke and when is kept, never what they said, and all of it stays on this computer. Anything that happened while the app was closed is not in the report. Each stream also downloads as a spreadsheet.

## Tunnels

A moderator's link and Ko-fi need a way in from the internet. With Cloudflare's `cloudflared` installed, **Start a tunnel for me** under **Settings**, **Moderators**, or **Start a tunnel for Ko-fi** under **Connections**, runs a quick tunnel to that one address and fills it in. Quick tunnels need no account and get a new address each time, so Ko-fi has to be told again; a named tunnel of your own stays put. The app does not install `cloudflared` for you.

## Moderators

Under **Settings**, **Moderators**, put your tunnel's address in and **Copy the whole link**.

**Full access** is a second link, off until you switch it on, for a moderator you trust to set things up and help while you are live. Whoever has it gets your dashboard with the private parts left out: they can change overlays and themes and save them to your stream, run the bots, the song queue, the chat bot and rewards, and **write in chat as you**. They cannot see or change sign-ins, keys or tokens, connect accounts, reach OBS setup, upload files, remove overlays, make backups, update or quit the app, or change who has access. Switching it off ends their access at once.


Off unless you turn it on under **Settings**. It opens a second address, port `8922`, to point a tunnel at. Whoever has the link, which holds a secret, can see the song queue and what just happened, skip and remove songs, replay an alert, and skip, hold or clear alerts. They cannot change settings, send commands or reach the dashboard. Send the link privately, and make a new one if it gets out.

## Extra emotes

7TV, BetterTTV and FrankerFaceZ can each be switched on under **Settings**. Asking them tells that service your channel's number.

## Backup

Backups leave out sign-ins, and the keys some overlays hold (for Last.fm, Pear, Spotify or DecAPI, and Two Truths' secret key), so those need typing in again after a restore. A backup is also made by itself when the app opens and once a day, with the last fourteen kept in `data/backups` and listed under **Settings**, **Backup**, to download or restore. **Download a backup** puts your overlays, themes, counts, past streams, sounds, pictures and song settings in one file. Sign-ins are never in it. **Restore from a backup** replaces what is there and keeps the replaced files in `data/before-restore`.

## Quote book

You and your moderators add a quote with who said it: `!quote add "Hello There" - @journeyingjordan`. The name is checked with Twitch, and the quote is kept against that person, so it stays theirs if they change their name. Leave the `- @name` off and it is kept with nobody named. `!quote remove 3` takes one out, and those after it move down a number.

Anyone can ask: `!quote` for one at random, `!quote 3` by number, `!quote pizza` for one with that word in it, or `!quote @journeyingjordan` for something that person said. The reply names them, which on Twitch also lets them know. Quotes can be added and removed on the **Quote book** page too, where each name links to the channel. `!addquote` and `!delquote` still work.

## How commands answer

Each command on the **Chat bot** page is set to **Say** (into chat), **Mention** (with the asker's name on the front), **Reply** (to their message) or **Whisper** (to them alone). The ready-made ones that answer a question, such as `!uptime`, `!followage` and your links, reply; the ones meant for everybody, such as `!hug` and the counters, are said. The app's own commands (`!points`, `!subs`, `!watchtime` and the like) reply unless you choose otherwise. Whispers need signing in again and a verified phone number on the account, Twitch limits them, and one that cannot be sent is never put in chat instead.

## Tags

On the **Tags** page, give each category you stream its own tags. They go on your channel when you change to that category, whether you change it here, from the dock or on Twitch itself, and they replace the tags that were there. Tick the box on a category to top it up to Twitch's 10 with tags picked at random from your own list, freshly each time. Twitch takes only letters and numbers in a tag, so `cozy gaming` becomes `CozyGaming`. A category with nothing set up leaves your tags as they are.

If you signed in to Twitch before this, nothing needs doing: it uses the same permission as changing the title.

## Subs, bits and watch time

The **Supporters** page shows who has given what and watched how long. The app counts who has given how many, and chat can ask: `!subs` and `!bits` (or `!bit`) for your own count, or with a name for somebody else's, and `!topsubs` and `!topbits` for the top ten of each. A sub counts for whoever paid for it, their own or one they gave; anything anonymous counts for nobody. `!watchtime` (or with a name) says how long somebody has watched: while you are live, everybody in chat is credited about once a minute, leaving out you and the bots listed under loyalty points. `!followage` is one of the ready-made commands. The lists, all time and this stream, are on the **Supporters** page, where the commands can be switched off.

Counting starts when the app does. **Fill in past bits from Twitch** brings in Twitch's all-time top hundred for bits; Twitch offers nothing like it for subs given. Bits spent in extensions are counted from now on too. A command of your own by one of these words takes its place.

## Bit alerts

Add the **Bit Alerts** overlay, then set up amounts on the **Bit alerts** page. An amount can be exact or "that many or more", an exact one winning, with a heading and volume of its own.

**How it's shown** also has some pretend screens for the video to turn up on, each with the cheer's name and message worked in:

- **A video feed, like a phone:** swipes up to the video, or flicks past a few of your others first. A wide video gets black bars.
- **A pretend LIVE, with your chat:** the cheer arrives as a gift and a comment, with your real chat underneath and hearts floating up. The viewer count is made up.
- **A group chat:** somebody types, and the video lands as their message.
- **Channel surfing on an old TV:** static, a few other channels, then the cheer's video.
- **Pop-up chaos:** each cheer opens another window on an old computer, and they pile up while more are waiting. Give this one a large browser source, such as the whole screen.
- **A VHS tape:** the tape goes in, the picture wobbles into place, and it rewinds on the way out.

Their settings are under **Pretend screens** and **Video feed**, including a text size of their own.

Each amount has a folder named after it, `Bit alerts/101`. Everything in it can play: a cheer of that amount picks one at random, never the same one twice running while there is another. There is nothing to select. Add files from the page, several at once if you like, or drop them into the folder, which **Open its folder** shows. A file added while you are live counts from the next cheer, and an amount with an empty folder shows nothing.

Make the browser source the area you want alerts in: each video is framed at its own shape, as large as fits there, and never cropped. The heading, who cheered and their message sit over it at the **top**, **middle** or **bottom**, at the size you set, both chosen on the page. The words grow and shrink with the video, and the size is a percentage of that. The shade behind them is as wide as each line of text unless you choose one box round them all, a band across the video, or none. The overlay's settings also have the frame's thickness, colour and roundness, or can fill the whole source with a blurred copy behind. Pictures and GIFs work too. Cheers play one at a time. Add the source in OBS at the size you want the video and tick **Control audio via OBS** to hear it. If you also run the Alert Box, a cheer sets off both.

**Firing and replaying.** **Play it** fires an amount's alert as if somebody had cheered, with a name and message of your own if you like. **Recent cheers** lists the last thirty that played something, and **Play again** shows one exactly as it was, same video and all. Both are on the page and in the OBS dock, and neither counts towards anything.

**Loudness is evened out.** Each video is listened through once and turned up or down to the same level before it plays, never so far that its loudest moment distorts, so a quiet clip and a loud one sound alike. The volume you set still applies on top. The same is done for everything the stage plays: walk-ons, reward and redeem sounds and videos, and chat command sounds. Web addresses play as they are, and sounds built into other overlays, such as the Alert Box, are not changed.

**Skip and hold.** **Skip this one** stops the alert that is playing. **Hold new alerts** keeps new cheers waiting, for a serious moment, until you **Release** them. Both are on the page and in the dock, and moderators can type `!bits skip`, `!bits hold` and `!bits release` while the chat bot runs. One you fire by hand plays even while the rest are held. The cheers still count towards your goals.

**With the Alert Box.** A cheer that has its own video here does not set off the Alert Box too, unless you untick that, and only while a Bit Alerts source is open. While one is open, the Alert Box never reads that cheer aloud, whatever is ticked, so nothing is said twice. **Read the message aloud** speaks it after the video, with the same voice and blocked words as other messages.

Drag videos onto an amount, or use **Add files**, and each goes through the import wizard described under **Adding sounds and videos**. You can also see a small picture of each, and choose how an alert arrives: popping, fading or sliding in. The ready check warns about an amount with an empty folder.

## Loyalty points

Switched on at the top of **Loyalty points**, viewers gather points while you are live, a little more for chatting, and some for subbing. In chat they use `!points`, `!top` and `!givepoints name 50`, and moderators `!addpoints name 50` or `!addpoints everyone 50`. Points stay on your computer.

**Redeems** are what points are spent on, each with a command of its own such as `!airhorn`, a price, a wait between uses, a limit each stream and who can use it. One can play a sound, show a picture and words, set off a screen effect, switch an OBS scene for a while, say something in chat, read the viewer's message aloud, change a counter, skip the song, or ask you to do something. A few are there to start from, switched off.

Points are only kept when the thing can happen: with the stage closed, song requests stopped or OBS not answering, the viewer keeps them. What asks you to do something waits on the page and in the OBS dock, where you press **Done** or **Refund**.

**Balances** lists who has what. Search for somebody, set their balance, remove them, or gift points to one person or to everybody in chat. You can still give any chat bot command a cost.

## One word, one thing

A command word belongs to one thing. Saving a chat bot command, a redeem, an overlay's command word, the wheel's words or a song command that something else already answers to is refused, saying what has it. Adding a second copy of an overlay gives it a word of its own, such as `!count2`. Words that already clashed before this keep working and are pointed out under **Your commands**.

## Stream Machine's colours

At the top of **Themes**, choose how the app itself looks: Violet as it comes, Rose, Ocean, Forest, Ember, Candy, Slate, or two colours of your own. The primary colours buttons and highlights and tints the backgrounds, and the accent colours outlines, icons and links. Shades are adjusted so text can still be read. It applies to the dashboard, the OBS dock and the moderators' page, and leaves your overlays alone.

## Adding sounds and videos

Every sound, picture and video goes through the same wizard, wherever you add it:

1. **Name it.** It is saved in kebab case, such as `Walk-ons/mossy/blow-music.mp3`.
2. **Trim it,** for sounds and videos. A timeline shows the frames, or how loud it is, with a handle at each end, and the clip plays round to try it. Only the start and stop are kept, so the file stays whole, and everything in the app plays just that part.

After trimming you are asked whether to store the file trimmed too, which makes it smaller and lighter to play. The whole original is moved to a hidden `.originals` folder rather than deleted. This uses FFmpeg: your computer's, or one the app offers to download.

You can also put files straight into your folders with your file manager. With the dashboard open they are noticed within a few seconds and go through the same two steps, and are put to use where you put them:

- a new folder under `Walk-ons` named after somebody's Twitch login gives them a walk-on, and the first track and picture in it become theirs;
- a new number folder under `Bit alerts` adds that amount;
- a sound under `Sounds` can be given a chat command as you name it.

Files that were already there when the folder was first looked at are left as they are.

**Later changes.** **Edit** lets you try a file, trim it again, rename it or delete it. It is on the **Files** page, in **My files** beside any file box, and under each bit alert video. Renaming keeps everything that used the file pointing at it, and deleting removes it from those places too.

## Thank-yous in chat

On the **Shoutouts** page, the chat bot can thank people for a sub, a resub, gifted subs, bits, a tip or a raid, each with its own message, its own switch and, for the last three, a smallest amount. A gift to the whole crowd is thanked once, and only a handful go out in any half minute.

## New followers

On the **Shoutouts** page, under **New followers**, choose whether followers appear on stream **by name** or **without it**. Without it, every alert and overlay uses a stand-in such as "A new friend", while your **Activity** page and dock still show who it was. This is also a quiet way to stop follow bots putting their names on your stream.

The chat bot can thank them too, by name or with one general line. A thank you waits a few seconds so several can be thanked together, never more than one goes out in half a minute, and somebody who unfollows and follows again is not announced twice.

## One thing at a time

Walk-ons, redeems, command sounds, bit alerts and the Alert Box take turns, so nothing plays over anything else, even though they are separate browser sources. Each lasts as long as its sound or video does. **Stop everything**, at the top of the dashboard and the OBS dock, stops what is playing and drops what is waiting.

## Music pauses while something plays

With Spotify connected, it pauses while a walk-on, bit alert, redeem or Alert Box alert with a sound plays, and carries on afterwards. Only music that was playing is paused. The choices are on the **Sounds** page, where command sounds can be added too. Spotify only lets Premium accounts be paused this way.

## Text to speech

**Text to speech** in the sidebar is one place for everything that speaks: alerts, bit alerts and point redeems that read a message out. Voices are made on this computer, so nothing a viewer typed is sent anywhere, and they play through your browser sources, which is how OBS hears them.

**Names and unusual words.** Words that are not in the voices' dictionary, which includes most usernames, are sounded out. Whether a message starts with "Alex says" is a tick box.

**Natural voices.** Until you download them, your computer's own voice is used. The natural ones ([Kokoro](https://huggingface.co/hexgrad/Kokoro-82M), run by sherpa-onnx) are the same on Windows, Linux and macOS. The full set, about 380 MB, is the one to choose; the small set, about 160 MB, can take twice as long to speak. Both come from those projects' own releases, and each file is checked against a known fingerprint before it is used.

**Staying out of your game's way.** They run on the processor and never the graphics card, at low priority, one message at a time, on two cores unless you say otherwise. The voice is loaded once and kept ready, which uses several hundred megabytes of memory, and is let go after twenty minutes with nothing to say. **Try it** says how long a message took to make, so you can judge for yourself.

**Alerts wait for the voice.** An alert, bit alert or redeem that reads a message holds back until the voice is made, so the two start together, and the ones behind it queue. If a voice cannot be made within a minute, the alert goes ahead without it.

**Femme, masc and neutral.** A viewer's messages are read in the voice that goes with the pronouns they set at pr.alejo.io: she is femme, he is masc, and anything else, including both or none, is neutral. Looking that up sends their Twitch name to that service, and you can switch it off. Viewers can type `!tts voice femme`, `masc` or `neutral` to choose for themselves, and `!tts voice default` to go back. Kokoro has no neutral voice of its own, so that one is a mix of your femme and masc voices, and you can lean it either way.

**Reading alerts aloud.** The Alert Box can read cheers, tips, resubs and channel point messages. Addresses are not spelled out, and a message with a word on your blocked list is not read aloud or shown on stream, though the alert still appears. These are read by the Alert Box, or by the stage when no Alert Box is showing them; a cheer with its own bit alert video is left to Bit alerts. The list starts with common slurs and the worst language, so you do not have to think of them yourself, and you can add or remove words. `!alert skip` stops it. Viewers type these words, so try it before trusting it on stream. Your computer's own voice is built into Windows and macOS, and on Linux is `espeak-ng`. To hear stage sounds from redeems, have the stage source open in OBS.

## Setting up

The first time it opens, a guide along the top walks through signing in to Twitch, adding an overlay, putting it in OBS, song requests and tips, ticking each off as it is done. **Setup guide** at the top of the window opens it again at any time, starting at the first thing still to do, and any step can be picked from its row.

## Now Playing and Spotify

Once Spotify is connected on the **Song requests** page, a **Now Playing** overlay with its source set to Spotify reads through that one connection. There is no client ID or refresh token to type into the overlay, the overlay never holds the sign-in, and it cannot sign the song bot out by renewing the same key.

## Moving with the music

The **Now Playing** and **Song Queue** overlays can move in time with what is playing. On the beat: the cover and title pulsing, the card bouncing or swaying, a glow, rings spreading from the cover, rising sparks, a soft wash of colour, shifting colours and a pulsing progress bar. All the while: level bars (from the middle, from the right, or as dots), a flowing wave, and the cover turning like a record. Choose a starting mood (Calm, Lively, Record player or Party), react to every beat or every second or fourth, and use the overlay's accent colour or a rainbow. Flashing effects can be unsafe for some viewers; the wash never exceeds three a second, and is off until you choose it. Open one, and under **Move with the music** switch it on and choose the audio source in OBS that plays your music.

It works the same on Windows, macOS and Linux, because OBS does the listening: it needs OBS open with its WebSocket server on. The app works out the tempo and keeps time from it, which takes a few seconds with each new song, and falls back to following loud moments where a song has no steady beat. It knows how loud the music is, not its separate notes, so the bars follow loudness and are not a true equaliser. Choose a source that carries only your music if you can. It is Stream Machine's own addition, so the overlays used elsewhere are unchanged.

## Search

The box along the top finds anything in the dashboard: pages and the parts on them, your overlays and every one of their settings, canvases, overlays you could add, chat commands, variables, quotes, themes and rewards. Press **Ctrl+K** (or `/`), type, and choose a result to be taken there with it pointed out.

## Your own code

**Your own code**, under the overlays in the sidebar, runs an overlay you write in HTML, CSS and JavaScript, or a **StreamElements custom widget** pasted into its four boxes (HTML, CSS, JS and Fields). It gets `onWidgetLoad`, `onEventReceived` and `SE_API.store`, with `{{field}}` filled in as StreamElements does, and a sandboxed preview with pretend events.

It can go on a canvas like any overlay. Tick **This is an alert** (the usual) and it waits its turn behind whatever else is playing, even a widget that knows nothing of turns, and hands the turn on after the seconds you give it or when it calls `SE_API.resumeQueue()`.

It is sealed off from the app by the browser's sandbox: it cannot read or change your settings, files or sign-ins, and the app refuses anything it sends. It can see what happens on stream, chat included, and reach the internet, so only paste code from someone you trust. Not everything StreamElements offers exists here, so try a widget before relying on it.

## Clip shoutouts and the emote wall

**Clip Shoutout** plays one of their clips when you shout somebody out, for a raid or `!so`, picked from their most watched of the last few months and in its turn with everything else. The **Shoutouts** page can play any channel's, to try it. It uses Twitch's own player.

**Raid Welcome** is a big hello for raiders: their name and how many they brought, their picture, what they were playing, confetti and a sound of your choosing. While it is open, the Alert Box leaves raids to it.

**Chat Aquarium** gives everybody who chats a fish in their own colour, which says what they said in a bubble. A raid arrives as a shoal, bits drop food the fish swim to, and a sub turns that person's fish golden. It can sit see-through over your stream, or fill the screen with water for a break scene.

**Emote Wall** shows the emotes chat uses, floating, raining, bouncing or popping, with a shower for raids, subs and bits, and a limit on how many are on screen.

## Designing your own overlay

Add **Design your own** from **Add an overlay** and you get an editor: add pieces, drag and resize them on the stage, and save when you like it. Nothing changes on stream until you do.

- **Pieces:** text, pictures and video, shapes, progress bars, lists and timers, each with fonts, colours, corners, borders and turning.
- **Live values** such as `{latest.follower}`, `{stream.bits}`, `{top.cheer}`, `{counter.deaths}` or the viewer queue go in any text. The editor lists them all with what they hold now.
- **Appearing on events:** a piece can stay on screen, or arrive when someone follows, subs, cheers, tips, raids or redeems, or when you or a moderator type a word, with an entrance, a time on screen, an amount to reach and a sound. It takes its turn with everything else.
- **Goals of your own:** name a target such as a new microphone, say what each bit, tip, sub or follow counts for, and show it with a bar. It keeps counting until you start it again.
- **Templates** to start from, including a goal bar, a raid welcome and a starting soon screen.

A design is only data and uses only your own files, so nothing in it can run code. It can be placed on a canvas like any overlay.

## Canvases

**New canvas** makes one browser source of whatever size you like, 1080p to begin with, and several overlays placed on it, which suits the things that are always there. Drag them about on the picture, where they snap to the canvas's sides and middle and to each other (and to a grid, if you pick one; hold Alt to place freely), nudge them a pixel at a time with the arrow keys or the buttons beneath, zoom in with Ctrl and the mouse wheel, or type their position and size. The chosen overlay can be lined up with another or with the canvas (sides, centres, tops, middles), given the same width or height, or put right beside it. Its handles stretch it one way or both, with Shift keeping its proportions, and it can be scaled by a percentage. Normally an overlay lays itself out afresh to suit its box; **Stretch as a picture** instead draws it as it is and stretches that, text and all. Then then use the canvas's address or **Add to OBS**. They are grouped under the canvas in the list on the left, which folds away.

An overlay on a canvas is the same overlay everywhere, with one set of settings and counts, and is on a canvas only once. To have a canvas in several scenes, add the same source to each (**Add to OBS** does this, as does OBS's **Add Existing**), and it runs once. Two *different* canvases are two browser sources, so an overlay on both runs in each; the ready check points that out when both are open.

## Hype Trains

The **Hype Train** page, the OBS dock, `!hypetrain` in chat and the [Hype Train overlay](../../overlays/hype-train), themed and set up like any other, show where things stand:

- **Running:** the level, progress to the next, time left, top contributors, and Golden Kappa, Treasure, Mythic or shared trains.
- **Cooling down:** when the next can start. After a train ends Twitch says this exactly; before the app has seen one end, it cannot know.
- **Ready or building:** how many different people have subbed, gifted or cheered 100 bits or more within the window, and how long they still count for.

Twitch does not tell apps how a channel has set its kickoff, so enter the number of people (3 to begin with) and the window (5 minutes) as they are in your Creator Dashboard. The people count is therefore the app's reckoning, and a train has only started when Twitch says so. Tips taken outside Twitch do not move a Twitch Hype Train, and are only counted if you ask. It needs signing in to Twitch again once.

## Sounds

Any chat command can play a sound, with or without saying something. Make one on the **Sounds** page, or choose a file in the command builder. That page and the dock also have a button for each sound, a **Stop** button, a master volume and a gap between sounds so chat cannot stack them up.

**Hearing them in OBS.** Sounds play through the stage, `/stage`, which is a browser source. Stream Machine itself makes no noise and has no audio output, so there is no application audio of its own to capture.

1. Press **Add to OBS** on the Sounds page. This ticks **Control audio via OBS**, so the stage has its own fader in the Audio Mixer and goes out on stream.
2. To hear it yourself, open **Advanced Audio Properties** and set the stage's **Audio Monitoring** to **Monitor and Output**.
3. Put the same stage source in every scene where sounds should be heard.

If you added the stage by hand, tick **Control audio via OBS** in its properties.

## Chat protection and chat modes

The **Chat protection** page removes links (apart from sites you allow), messages mostly in capitals, long runs of one character, and words you list. Repeat offenders can be timed out. Moderators and you are never touched, VIPs are left alone unless you say otherwise, and `!permit name` allows a link for 90 seconds. It is all off until switched on.

Slow mode, followers only, subscribers only, emotes only, no repeats, Shield Mode and clearing chat are one press each, there and in the dock. These need signing in to Twitch again once.

## When things happen

**When things happen** in the sidebar runs your own rules: when the stream starts or ends, on a follow, sub, gift, bits, tip, raid or Hype Train, when someone chats for the first time or first speaks in a stream, and when ads start or end. A rule can say something in chat, post to Discord through a webhook, play a sound, show a picture or words on stream, or switch an OBS scene for a while. A rush sets a rule off once, not over and over, and nobody is pinged on Discord unless the rule says it may ping everyone.

## Ads

**Ads** shows how long until the next scheduled break, lets you snooze it by five minutes (as often as Twitch allows), and can warn chat beforehand and say when it starts and ends. The dock shows the countdown with a snooze button. It needs two permissions the app did not ask for before, so sign out of Twitch and in again.

## Shortcuts

**Shortcuts** in the sidebar gives Stop everything, skipping and holding alerts, clips, markers, the next player, skipping a song and each of your sounds a key and an address.

- **Keys** work while any program has the keyboard, on Windows and on Linux with X11. They need Ctrl, Alt or the Windows key, so they never take an ordinary key from your game.
- **Stream Deck:** add the Website action, paste an action's address, and tick GET request in background. The address holds a secret made on your computer, so keep it to yourself.
- **Wayland and macOS** do not let an app listen for keys everywhere, so make a shortcut in the system's settings that runs `curl -s` with the address.

## The dock

Five tabs of large buttons: **Live**, **Sounds**, **Overlays**, **Stream** and **Feed**. A switched thing is green when on and red when held or stopped, and says what pressing it will do. **Settings** chooses what appears.

## Your commands

**Your commands**, at the top beside **Settings**, lists what chat can type: every overlay you have made, from the moment you make it, the games, `!totals`, and the chat bot and song requests while they are on. Press one to copy it. A dot marks what viewers can use. Where an overlay would not hear yet, because its source is not open or its game is switched off, its card says so. Overlays the app counts for hear their commands even while their sources are closed.

## Counting, and This stream

Wherever an overlay counts or keeps something, Stream Machine does it, and the overlay draws what the app holds. Two of them can never disagree, and one added halfway through a stream is right straight away. Decorative overlays, and those the app already feeds (the Hype Train, Now Playing, Song Queue, alerts, chat and the games), are as they were.

| Overlay | What it is | Size in OBS |
| --- | --- | --- |
| **Unified Bar** | The bar's cards across the screen | 1920 by 120 |
| **Unified Bar**, added down | The same, stacked for the side of the screen | 480 by 600 |
| **Goals Column** | The bits goal and sub goal, one above the other | 480 by 300 |
| **Stream Goals**, **Sub Goals**, **Subathon**, **Leaderboard**, **Recent Activity**, **End Credits**, **Rage Bar**, **Hype Meter**, **Spin Wheel**, **Squat Tracker**, **Counter**, **Task List and Schedule**, **Reminder**, **Chat Poll**, **Two Truths and a Lie** | Each is the overlay of that name, fed from the app's central record | As that overlay |

The bars have a Cards board, themes and `!bar` commands, and a change made from chat shows on the board.

The app keeps one record of every sub, gift, cheer, tip, raid, follow and redemption, with the commands given in chat and who has spoken. What ordinary chat said is never kept, with one exception: while a Chat Poll or a Two Truths vote is open, a message that is a vote (an option's words, its number or its letter) is, so the votes can be counted again. An overlay fed from the record runs unchanged: when its source loads it is played its part of the record, quietly, and then follows along. So closing OBS loses nothing, and one added halfway through a stream is complete. Under **Counting** in its settings, each counts **this stream** or **across streams until you start it again**; Subathon, Counter, Task List, Reminder and Two Truths come set to the second, and what those are built from is never tidied out of the record. The Hype Meter drains all the time and ordinary chat is not recorded, so after reloading it can differ a little from one left open.

The **This stream** page holds their numbers:

- **Goals are per stream.** Bits and subs start from nothing with each new stream. They stay up for 15 minutes after a stream ends, and anything that arrives while you are getting ready is carried into the next one.
- **Goals for every stream** sets the usual targets, how far each moves on when reached, and whether the bits goal is counted from your Twitch bits goal.
- **Put a count right** fixes it everywhere at once. You and your moderators can do the same from chat with `!totals set bits 2000`, `!totals set subs 12`, `!totals set bitsgoal 8000`, `!totals set subsgoal 20` and `!totals reset`.

The stream reports and `!subs` and `!bits` count the same things, including what arrived while you were getting ready. Stream Goals also takes its sub and bit goals, and whether to follow your Twitch bits goal, from **This stream**; its tips and follows goals stay its own. Turning a Stream Goals or a Unified Bar live carries its sub and bit goals there, if you have not set any yet. A count put right there is passed to the bars and Stream Goals; the others are corrected with their own commands. Overlays that are not live versions still count for themselves, as they do in StreamElements.

## The Unified Bar and Tier 3 Spotlight

Both are ordinary overlays, which also work in StreamElements. The app reads your subscriber list every ten minutes, and soon after a new Tier 3 sub, so only people subscribed now are shown. Your own channel is left out. While a bar is open and Spotify is connected, it is also told what is playing.

The [Unified Bar](../../overlays/unified-bar) has a **Cards** board above its settings for dropping cards and other overlays into its parts. To count bits from your Twitch bits goal, tick that on the bar's page, as for Stream Goals.

The bar's card under **Add an overlay** offers it two ways: across, or down as a column for the side of the screen, which goes into OBS at about 480 by 600. The bar is the app's own, drawn from **This stream**.

## Files

**Only files on your computer are used, never web links,** because a link can go away without warning. That covers walk-ons, rewards, redeems, command sounds, bit alerts and overlay sound and picture settings. Settings brought from StreamElements leave their media links out: add the files themselves.

One folder holds your sounds, pictures and videos, and it is where the app looks whenever a file is wanted. Choose where it is on the **Files** page, which is also a step of the setup guide. Until you do, it sits inside the app's own data.

| Folder | What goes in it |
| --- | --- |
| `Sounds` | Sounds for chat commands |
| `Pictures`, `Videos` | Anything to use anywhere |
| `Walk-ons` | A folder for each person with a walk-on, named after them |
| `Rewards` | What channel point rewards play and show |
| `Bit alerts` | A folder for each amount of bits, holding what plays for it |
| `Overlays` | A folder for each overlay you have given a file of its own |

- **Add** buttons around the app keep a file in the right folder under its own name. **Open the folder**, wherever files are used, shows that folder in your file manager so you can manage what is in it. **My files** picks from what is already there, with the folder for what you are doing first: a person's own on their walk-on, and `Bit alerts` on that page.
- You can drop files into any of these folders yourself and pick them straight away.
- Choosing another folder can copy your files across. Nothing in either folder is moved, renamed or deleted, and a file already there is never written over.
- If the folder is on a drive that is unplugged, the ready check says so, and the app does not make a new one in its place.
- Backups carry the files too, up to the backup's size limit, so keep your own copy of a large collection.

## Walk-ons

On the **Walk-ons** page you give people an entrance of their own, played with their first message of a stream. Every walk-on belongs to a person. **Who gets walk-ons**, at the top, is either Tier 3 subscribers only or Tier 2 and Tier 3, and a walk-on goes with its owner as their subscription goes up or down. Somebody below that tier keeps theirs on the page, ready for when they are back.

Each one can have:

- **A track** from your computer, played from any point for as long as you say, with a gentle fade.
- **A video or picture**, filling the screen or placed and sized, **an effect** (confetti, sparkles, rising hearts or a spotlight), **a layer** (one of your canvases or overlays, shown as it is set up) and **words** on stream.
- Optionally **an announcement** in chat in words of their own, with `{user}` and `{tier}`. A walk-on never gives Twitch's `/shoutout`; that is for the **Shoutouts** page.

They play on the **stage** browser source, one at a time. Nobody walks on twice in a stream, even if the app is restarted, and **Hold walk-ons** in the OBS dock stops them. Before anything plays, the app asks Twitch what that person is subscribed at right then, so a walk-on stops when a subscription ends or drops below the tier you chose, and starts again when it comes back. This needs you to sign in to Twitch again once, and until the app can check, no walk-on plays.

## Games

The **Giveaway Wheel** and **Two Truths and a Lie** run inside Stream Machine, with nothing else to install or host. Add the overlay, then switch the game on from the overlay's page or the **Games** page. There is no server address or key to type in: the overlay is pointed at the app.

- The wheel reads chat and replies as the channel you signed in with. Its commands are the ones described with the overlay, such as `!giveaway open`, `!giveaway spin`, `!giveaway ban @name` and `!enter`.
- Two Truths can **import a CSV file** whose first row names the columns `Twitch Username`, `Truth 1`, `Truth 2` and `Lie`. People keep their order, and where each lie sits among A, B and C is shuffled so that the letters come up evenly, never the same one three times running, and never A, B, C straight through. Importing replaces the running order and starts from the top, without showing you the answers.
- Each step of a Two Truths round is written into the app's record, so its source can be closed or reloaded without losing the round, the votes or the leaderboard.
- Two Truths takes its running order from the page, which keeps the answers hidden until you ask for them. Moderators with full access never see it.
- Stream Machine's games are its own, separate from the wheel and answer servers that can be hosted for the overlays elsewhere, and neither touches the other. Only have one of them answering in any one channel's chat.

## Themes

To make your own, choose a style preset and then change what you like: picking **Custom**, or changing a custom colour or the font, carries on from the preset you were on. Save it under a name of its own.

A theme is a look: the style preset, font, colours, shape, frame and decorations. The dashboard loads the same files the overlays' dev pages save, so a profile you made there can be used here.

- On an overlay, choose **Load theme files**, or pick one already loaded beside **Theme**. It goes into the preview, and **Save to stream** puts it on stream.
- Under **Themes**, **Set as default** makes a theme the one every overlay you add from then on starts with. Overlays you already have keep their look.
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
- Extra emotes from 7TV, BetterTTV and FrankerFaceZ are named for overlays that draw emotes, such as Chat Feed, once switched on.

## Overlays that need something else too

- **Song Queue** needs song requests switched on, as above.
- **Now Playing** with Spotify asks you to sign in again, because the overlay is at a new address.

## Starting by itself

Under **Settings**, **General**, Stream Machine can start when you sign in to the computer, quietly in the taskbar. For starting with OBS instead, it writes a small script to add under **Tools**, **Scripts** in OBS.

## Updates

The app looks for a new version when it opens and about every hour. When there is one, the dashboard says so at the top, and **Settings** has **Update and restart**. With **Download new versions by itself** ticked, as it comes, a new version is also downloaded quietly and put in place the next time you open the app, so a stream is never interrupted.

- An update is only taken from this project's own releases, over HTTPS, and only when it matches the SHA-256 published beside it. The releases are not separately signed, so this rests on trust in the project.
- Your `data` folder is never written to by an update.
- One earlier version is kept. **Go back a version** restores it, and a new version that cannot start is put back by itself.
- Updating from the dashboard needs the app opened with `Open-Stream-Machine.cmd` or `./start.sh`. A copy of the project never updates itself.

**Settings**, at the top of the window, has **Add a desktop shortcut** and **Add to the Start menu** (or applications menu, or Applications folder).

## Your files

Everything of yours is in the `data` folder beside the app: your overlays and their settings, themes, what they have counted, your files folder until you choose another (see [Files](#files)), song request settings and blocked songs in `data/songs`, and your sign-ins, which only your own user account can read on Linux and macOS.

The dashboard answers only this computer. If another program already uses port 8920, start the app with `--port` and a different number, and the overlay addresses change to match.
