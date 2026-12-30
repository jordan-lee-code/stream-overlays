# Hosting the Giveaway Wheel service

The service is one JavaScript file with nothing to install beyond Node. It listens to one channel's chat, keeps the giveaway list, checks with Twitch who may enter, and tells the overlay what to draw. Because it runs by itself, **it goes on collecting entries while your overlay is closed**.

You will need:

- a machine that stays on for as long as the giveaway is open, with Node 18 or newer (`node --version`). A Raspberry Pi is plenty;
- a public `https` address for it. These steps use [Cloudflare Tunnel](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/), which opens no ports on your router. A permanent address needs a domain on your Cloudflare account;
- a Twitch account that is the channel's own or one of its moderators, with two-factor authentication on;
- for the bot's replies, **the channel's own StreamElements token**. If you moderate someone else's channel, only theirs will do. Without it the giveaway still works, and nobody gets a reply.

The service has automated tests against pretend versions of Twitch and StreamElements. On a Raspberry Pi it has signed in to the real Twitch, joined a channel's chat, been allowed to see its followers, and taken a real entry and drawn it. A reply from its bot has reached real chat through StreamElements, though not every command and reply has been tried there. **These steps have not been followed from start to finish on a fresh machine.** If something does not match what you see, trust the tool's own documentation, and try everything with a friend before a real giveaway.

## 1. Copy the files across

On your computer, open a terminal in the folder with these files: `wheel-server` if you unzipped the download, or `server` if you have the whole repository. Replace `YOURNAME@raspberrypi.local` with your own login:

```sh
ssh YOURNAME@raspberrypi.local 'mkdir -p ~/wheel-server'
scp wheel-server.js wheel.env.example wheel-server.service YOURNAME@raspberrypi.local:wheel-server/
```

Everything from here happens on that machine.

## 2. Register a Twitch app

In the [Twitch developer console](https://dev.twitch.tv/console), register an application. Use `http://localhost` as the redirect address and choose **Public** as the client type. Copy its **Client ID**. There is no client secret.

## 3. Get the StreamElements token

Signed in to StreamElements **as the channel the giveaway is for**, open [your channel settings](https://streamelements.com/dashboard/account/channels), choose **Show secrets** and copy the **JWT Token**.

**This token gives wide access to that StreamElements account**, so treat it like a password. It goes in a file only your server's administrator can read, and nowhere else. **The service takes the channel's name from it**, so make sure it is the giveaway channel's token and not your own, if you moderate or edit for someone else.

## 4. Write the settings

```sh
cd ~/wheel-server
sudo cp wheel.env.example /etc/wheel-server.env
sudo chmod 600 /etc/wheel-server.env
sudo nano /etc/wheel-server.env
```

**Paste the token after `WHEEL_SE_TOKEN=`. It is the only setting you need to fill in.** The giveaway's rules are changed [from chat](../README.md#changing-the-rules-from-chat), and everything else has a default that is listed in the [table below](#settings).

To run without the bot's replies, leave the token empty and set `WHEEL_CHANNEL` to the channel's Twitch login name instead.

## 5. Sign in to Twitch

Run this once, with your own Client ID:

```sh
cd ~/wheel-server
node wheel-server.js login your-client-id
```

Open the address it shows, sign in as the channel or one of its moderators, and approve the code. It asks to read chat and to read followers. The sign-in is saved in `twitch-token.json` along with the Client ID, which only your account can read, and the service renews it by itself. If the service is off for more than 30 days, run this step again.

## 6. Run it as a service

Open `wheel-server.service` and change `YOURNAME` in all three places. Check that `which node` prints `/usr/bin/node`, and change `ExecStart` if it does not.

```sh
sudo cp wheel-server.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now wheel-server
curl http://localhost:8098/health
```

The last command should show `"ok":true`, with the giveaway channel as `"channel"`, `"chat":true` and `"replies":true`. If not, `problems` says why, and `journalctl -u wheel-server -n 30` shows more. The service starts again by itself after a reboot.

## 7. Give it a public address

Install `cloudflared` by following [Cloudflare's instructions](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/). **For a quick test**, this prints a temporary address:

```sh
cloudflared tunnel --url http://localhost:8098
```

**For streaming**, use a named tunnel so the address stays the same. First check whether this machine already runs one, with `systemctl status cloudflared`. **If it does, add to that tunnel and do not make a second service**, or you may take down whatever it already serves: add a public hostname that points to `http://localhost:8098`.

On a machine with no tunnel yet, with `wheel.example.com` standing in for a name on your own domain:

```sh
cloudflared tunnel login
cloudflared tunnel create wheel
cloudflared tunnel route dns wheel wheel.example.com
```

Put the tunnel ID and credentials file that were printed into `/etc/cloudflared/config.yml`:

```yaml
tunnel: THE-TUNNEL-ID
credentials-file: /etc/cloudflared/THE-TUNNEL-ID.json
ingress:
  - hostname: wheel.example.com
    service: http://localhost:8098
  - service: http_status:404
```

```sh
sudo mkdir -p /etc/cloudflared
sudo cp ~/.cloudflared/THE-TUNNEL-ID.json /etc/cloudflared/
sudo cloudflared service install
sudo systemctl enable --now cloudflared
```

Check from another network that `https://wheel.example.com/health` answers.

## Several services on one address

If this machine runs more than one of these services, or one for more than one channel, they can all share a hostname, each under a path of its own such as `overlays.example.com/yourchannel/giveaway-wheel`. One tunnel serves them all.

1. In this service's `/etc/wheel-server.env`, set `WHEEL_PATH=/yourchannel/giveaway-wheel` and restart it with `sudo systemctl restart wheel-server`. Each copy on the machine needs its own port, folder, settings file and service name.
2. Give the tunnel one rule for each service, all with the same hostname, above its final catch-all rule. Cloudflare passes the whole path on, which is why the service needs to know its own. The `(/|$)` stops one path from also matching a longer one.

   ```yaml
   ingress:
     - hostname: overlays.example.com
       path: ^/yourchannel/giveaway-wheel(/|$)
       service: http://localhost:8098
     - service: http_status:404
   ```

3. Check the rules before restarting the tunnel. The second command says which rule an address would use.

   ```sh
   cloudflared tunnel --config /etc/cloudflared/config.yml ingress validate
   cloudflared tunnel --config /etc/cloudflared/config.yml ingress rule https://overlays.example.com/yourchannel/giveaway-wheel/health
   sudo systemctl restart cloudflared
   ```

If your tunnel is managed in the Cloudflare dashboard, add a public hostname there for each service instead, with the same hostname, the path pattern from step 2 and that service's `http://localhost` address.

The service answers with or without its path, so an address you already use keeps working until you take its rule away. Once the new address answers, use it everywhere the old one appears.

## 8. Connect the overlay

In the widget's settings, put your service's address in **Service, Your service's address**: `https://wheel.example.com`, or with a shared address, `https://overlays.example.com/yourchannel/giveaway-wheel`. The widget needs no key or token.

## Before you go live

1. Check that nothing else on the channel answers `!enter`, `!join` or `!giveaway spin`, including the older Spin Wheel widget and any chatbot command.
2. Type `!giveaway clear`, then `!giveaway open`.
3. Ask someone who qualifies to type `!enter`. They should appear on the wheel.
4. Ask someone who does not. The bot should tell them why.
5. Type `!giveaway spin` to draw, then `!giveaway clear`.

## Settings

These go in `/etc/wheel-server.env`. Restart with `sudo systemctl restart wheel-server` after a change.

**You only need `WHEEL_SE_TOKEN`.** Change who may enter and the follow date [from chat](../README.md#changing-the-rules-from-chat), which checks everyone on the list again. Changing them in this file instead checks nobody again, so type `!giveaway clear` when you start a giveaway that way.

| Name | What it does |
| --- | --- |
| `WHEEL_SE_TOKEN` | The channel's StreamElements JWT token, which also says which channel this is. Empty means no replies, and then `WHEEL_CHANNEL` is needed. |
| `WHEEL_CHANNEL` | Optional. The channel's login name. If you set it as well as the token, replies stay off unless the two match. |
| `WHEEL_TWITCH_CLIENT_ID` | Optional. The Client ID is saved when you sign in, and this is used instead if you set it. |
| `WHEEL_WHO` | `followers` (the default, where subscribers get straight in), `subscribers` or `anyone`. Once `!giveaway show who` has been used with one of these, chat's choice is used and this setting is ignored. |
| `WHEEL_FOLLOWED_BY` | Optional, as `YYYY-MM-DD`. Everyone, subscribers, VIPs and moderators included, must have followed by the end of that day, on this computer's clock. The broadcaster is never checked. Once `!giveaway show follows` has been used with a date or `off`, chat's choice is used and this setting is ignored. |
| `WHEEL_START_OPEN` | `1` opens entries the first time the service runs. After that it remembers. |
| `WHEEL_REMOVE_WINNER` | `1` (the default) takes a winner off the list. They can join again after the next `!giveaway open` or `!giveaway clear`. |
| `WHEEL_SUB_WEIGHT`, `WHEEL_VIP_WEIGHT` | Slots for subscribers and VIPs, 1 unless you change them. |
| `WHEEL_MAX_ENTRIES` | The most entries, or 0 for no limit. |
| `WHEEL_WHO_CAN_SPIN` | `mods` (the default) or `broadcaster`. |
| `WHEEL_COMMAND`, `WHEEL_JOIN_WORDS`, `WHEEL_LEAVE_WORDS` | `!giveaway`, then `!enter, !join`, and `!leave`. |
| `WHEEL_SAY_NOT_FOLLOWING`, `WHEEL_SAY_TOO_LATE`, `WHEEL_SAY_NOT_SUBSCRIBER` | What the bot says. `{names}` is who it is for and `{date}` is the follow date. |
| `WHEEL_SAY_FOLLOW_DATE`, `WHEEL_SAY_FOLLOW_OFF` | What the bot says when `!giveaway show follows` sets or removes the date. `{date}` is the new date. Set one to nothing to say nothing. |
| `WHEEL_CONFIRM` | `1` (the default) has the bot [answer commands](../README.md#what-the-bot-says-back) from the broadcaster and moderators. `0` turns those answers off. Replies to people turned away, and to winners, carry on. |
| `WHEEL_SAY_ENTERED` | What the bot says to people who get in with a join word. `{names}` is who got in. Set it to nothing to say nothing. |
| `WHEEL_SAY_ALREADY` | What the bot says to people who type a join word when they're already on the wheel, at most once in 10 minutes each. `{names}` is who asked. Set it to nothing to say nothing. |
| `WHEEL_SAY_LEFT` | What the bot says to people who take themselves off the wheel, at most once in 10 minutes each. `{names}` is who left. Set it to nothing to say nothing. |
| `WHEEL_SAY_MISSED` | What the bot says after chat has been out of reach with entries open. `{join}` is the join word. Set it to nothing to say nothing. |
| `WHEEL_SAY_WINNER` | What the bot says to a winner. `{names}` is the winner. Set it to nothing to say nothing. |
| `WHEEL_SAY_WINNER_AFTER` | How many seconds after the wheel shows a winner to say it. 3 unless you change it. |
| `WHEEL_SPIN_SECONDS`, `WHEEL_CARD_SECONDS` | **Must match Spin length and Winner reveal length in the widget's settings**, in seconds, where the widget's are in milliseconds. Both are 6 unless you change them. The service cannot see the overlay, and times the message and the next draw by these. The wheel shows a warning if they differ. |
| `WHEEL_PATH` | The path this service sits under on a shared address, such as `/yourchannel/giveaway-wheel`. Empty means none. |
| `WHEEL_PORT`, `WHEEL_HOST` | `8098` and `127.0.0.1`, so only this machine, and a tunnel on it, can connect. |
| `WHEEL_DATA` | The folder for the list and the sign-in, which is the service's own folder unless you change it. |

## What it keeps, and what others can see

- `wheel-state.json` holds the list, including who was turned away and why, the recent draws, and anyone you have banned. Back it up if the giveaway matters. `!giveaway wipe` removes the names from it, apart from bans, which stay until `!giveaway unban`, and it doesn't reach copies you have made.
- `twitch-token.json` is your Twitch sign-in. Keep it private.
- `wheel-alive.json` notes when chat was last connected, so that a restart knows how long it was away.
- The log (`journalctl -u wheel-server`) shows each draw and each message StreamElements accepted, with viewers' names. A message can say why someone was turned away.
- `/state` is open to anyone with the address. It shows the names on the wheel, how many are being checked and the recent draw, and never why anyone was turned away, a follow date or a token.
- `/health` is open too, and shows the channel, counts and any problem.
- Neither address can change anything. Only chat can.

## If something is wrong

| What you see | What to check |
| --- | --- |
| "This sign-in cannot see the channel's followers" | Sign in again (step 5) as the channel or one of its moderators. |
| "Replies are off: the StreamElements token belongs to..." | The token is from another channel than `WHEEL_CHANNEL`. Use the giveaway channel's own. |
| "The channel isn't known yet" | The token was refused, isn't a Twitch channel's, or StreamElements couldn't be reached. The service keeps trying. Fix the token, then restart. |
| `/health` shows the wrong channel | The token is for another account. Replace it with the giveaway channel's own, then restart and type `!giveaway wipe`. |
| "A bot message that StreamElements accepted wasn't seen in chat" | `journalctl -u wheel-server \| grep "Not seen"` shows which. Check that the StreamElements bot isn't muted, timed out or being held by chat's filters. If you can see the message in chat, that is a fault in this check, so please report it. It clears when the next message is seen. |
| "StreamElements did not post a reply" | Check the StreamElements bot is in the channel's chat, and that the token is current. |
| "Twitch would not renew the sign-in" | Run step 5 again, then restart the service. |
| The wheel says it can't reach the service | Open the public `/health` address, then check `systemctl status wheel-server cloudflared`. |
| People are stuck being checked | `/health` says why. They are kept and checked once it is fixed. `!giveaway remove name` drops one. |

Chat sent while the service is off, or while its connection to Twitch is down, is not read later. If that happens during a giveaway, ask people to type `!enter` again: nobody gets a second entry.
