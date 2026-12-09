"""The Stream Deck plugin the app makes: a file to open on the computer that has Stream Deck, which adds five actions, previous, play and
pause, next, volume down and volume up, that control Spotify through the bot and show the volume and a red circle on the keys themselves.

Stream Deck only lets a plugin change a key's picture, so this is the way the keys can show anything. The plugin is made here, from
what this app knows (the bot's address and its secret), so nothing is typed in. It has no dependencies: the plugin is plain Node, which
Stream Deck runs itself, and it speaks to Stream Deck over a small WebSocket client of its own. It is kept in this file as text, because the
app's updates only accept certain kinds of file and a JavaScript file is not one of them."""
import io
import json
import zipfile

import deck_icons

PLUGIN_UUID = "uk.co.lee-it.songrequests"
FOLDER = PLUGIN_UUID + ".sdPlugin"
ACTIONS = {
    "previous": ("Previous song", "Go back to the previous song."),
    "playpause": ("Play / pause", "Play the music, or pause it."),
    "next": ("Next song", "Skip to the next song."),
    "volume-down": ("Volume down", "Turn Spotify's volume down. The key shows the volume."),
    "volume-up": ("Volume up", "Turn Spotify's volume up. The key shows the volume."),
}

PLUGIN_JS = r"""'use strict';
// The Song Requests plugin for Stream Deck. It talks to the song request bot on this computer, and to Stream Deck. No dependencies.
const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const config = JSON.parse(fs.readFileSync(path.join(__dirname, 'config.json'), 'utf8'));
const POLL_MS = Number(process.env.SONG_REQUESTS_POLL_MS) || 3000;
const PREFIX = 'uk.co.lee-it.songrequests.';
const NAMES = ['previous', 'playpause', 'next', 'volume-down', 'volume-up'];
const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

function argument(name) {
  const at = process.argv.indexOf('-' + name);
  return at > 0 ? process.argv[at + 1] : undefined;
}

// A WebSocket client, which is all Stream Deck needs from a plugin: a handshake, then JSON in text frames.
function frame(opcode, payload) {
  const mask = crypto.randomBytes(4);
  let header;
  if (payload.length < 126) {
    header = Buffer.from([0x80 | opcode, 0x80 | payload.length]);
  } else if (payload.length < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x80 | opcode;
    header[1] = 0x80 | 126;
    header.writeUInt16BE(payload.length, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x80 | opcode;
    header[1] = 0x80 | 127;
    header.writeBigUInt64BE(BigInt(payload.length), 2);
  }
  const body = Buffer.alloc(payload.length);
  for (let i = 0; i < payload.length; i++) body[i] = payload[i] ^ mask[i % 4];
  return Buffer.concat([header, mask, body]);
}

function connect(port, onOpen, onMessage, onClose) {
  const key = crypto.randomBytes(16).toString('base64');
  const request = http.request({
    host: '127.0.0.1', port,
    headers: { Connection: 'Upgrade', Upgrade: 'websocket', 'Sec-WebSocket-Key': key, 'Sec-WebSocket-Version': '13' },
  });
  request.on('upgrade', (response, socket, head) => {
    const expected = crypto.createHash('sha1').update(key + GUID).digest('base64');
    if (response.headers['sec-websocket-accept'] !== expected) {
      socket.destroy();
      return onClose();
    }
    let buffer = head && head.length ? Buffer.from(head) : Buffer.alloc(0);
    let text = '';
    const drain = () => {
      for (;;) {
        if (buffer.length < 2) return;
        const fin = (buffer[0] & 0x80) !== 0;
        const opcode = buffer[0] & 0x0f;
        const masked = (buffer[1] & 0x80) !== 0;
        let length = buffer[1] & 0x7f;
        let offset = 2;
        if (length === 126) {
          if (buffer.length < 4) return;
          length = buffer.readUInt16BE(2);
          offset = 4;
        } else if (length === 127) {
          if (buffer.length < 10) return;
          length = Number(buffer.readBigUInt64BE(2));
          offset = 10;
        }
        const maskLength = masked ? 4 : 0;
        if (buffer.length < offset + maskLength + length) return;
        let payload = buffer.subarray(offset + maskLength, offset + maskLength + length);
        if (masked) {
          const maskKey = buffer.subarray(offset, offset + 4);
          payload = Buffer.from(payload.map((byte, i) => byte ^ maskKey[i % 4]));
        }
        buffer = buffer.subarray(offset + maskLength + length);
        if (opcode === 0x8) { socket.end(); return; }
        if (opcode === 0x9) { socket.write(frame(0xA, payload)); continue; }
        if (opcode === 0x1 || opcode === 0x0) {
          text += payload.toString('utf8');
          if (fin) {
            const message = text;
            text = '';
            try { onMessage(JSON.parse(message)); } catch (error) { /* not for us */ }
          }
        }
      }
    };
    socket.on('data', (chunk) => { buffer = Buffer.concat([buffer, chunk]); drain(); });
    socket.on('close', onClose);
    socket.on('error', () => {});
    onOpen({ send: (object) => socket.write(frame(0x1, Buffer.from(JSON.stringify(object)))) });
    drain();
  });
  request.on('error', onClose);
  request.end();
}

// What the bot says. These never reach Spotify except a press, and the status is answered from what the bot already holds.
function ask(pathname, timeout) {
  return new Promise((resolve, reject) => {
    const request = http.get(config.base + pathname, { timeout }, (response) => {
      let text = '';
      response.setEncoding('utf8');
      response.on('data', (piece) => { text += piece; });
      response.on('end', () => {
        let body = null;
        try { body = JSON.parse(text); } catch (error) { /* no body */ }
        resolve({ status: response.statusCode, body });
      });
    });
    request.on('timeout', () => request.destroy(new Error('timeout')));
    request.on('error', reject);
  });
}
const control = (action) => '/control/' + config.token + '/' + action;

const keys = new Map(); // context -> { name, state, title }
let socket = null;
let lastLookup = 0;

function say(event, context, payload) {
  if (socket) socket.send(payload ? { event, context, payload } : { event, context });
}

function show(key, context, status) {
  const waiting = status && status.waiting > 0;
  const state = waiting ? 1 : 0;
  let title = '';
  if (waiting) {
    title = status.waiting >= 5400 ? Math.ceil(status.waiting / 3600) + 'h' : Math.max(1, Math.ceil(status.waiting / 60)) + 'm';
  } else if (status && key.name.startsWith('volume-') && status.volume !== null && status.volume !== undefined) {
    title = status.volume + '%';
  }
  if (key.state !== state) {
    key.state = state;
    say('setState', context, { state });
  }
  if (key.title !== title) {
    key.title = title;
    say('setTitle', context, { title, target: 0 });
  }
}

const showAll = (status) => keys.forEach((key, context) => show(key, context, status));

async function refresh() {
  if (!keys.size) return;
  try {
    const answer = await ask(control('status'), 4000);
    if (answer.status !== 200 || !answer.body) throw new Error('status ' + answer.status);
    showAll(answer.body);
    // A volume key can only show the volume once the bot knows it, so ask once, and not again for a minute.
    const wantsVolume = [...keys.values()].some((key) => key.name.startsWith('volume-'));
    if (wantsVolume && answer.body.volume === null && answer.body.waiting === 0 && Date.now() - lastLookup > 60000) {
      lastLookup = Date.now();
      const looked = await ask(control('volume'), 12000);
      if (looked.body) showAll(looked.body);
    }
  } catch (error) {
    showAll(null); // the bot is not running, so nothing is claimed about it
  }
}

async function press(context) {
  const key = keys.get(context);
  if (!key) return;
  try {
    const answer = await ask(control(key.name), 12000);
    if (answer.body) showAll(answer.body);
    say(answer.status === 200 ? 'showOk' : 'showAlert', context);
  } catch (error) {
    say('showAlert', context);
  }
}

function onMessage(message) {
  const name = typeof message.action === 'string' && message.action.startsWith(PREFIX) ? message.action.slice(PREFIX.length) : null;
  if (message.event === 'willAppear' && NAMES.includes(name)) {
    keys.set(message.context, { name, state: null, title: null });
    refresh();
  } else if (message.event === 'willDisappear') {
    keys.delete(message.context);
  } else if (message.event === 'keyDown') {
    press(message.context);
  }
}

const port = argument('port');
const pluginUUID = argument('pluginUUID');
const registerEvent = argument('registerEvent');
if (!port || !pluginUUID || !registerEvent) {
  console.error('Stream Deck did not say how to connect.');
  process.exit(1);
}
connect(port, (opened) => {
  socket = opened;
  socket.send({ event: registerEvent, uuid: pluginUUID });
  setInterval(refresh, POLL_MS);
}, onMessage, () => process.exit(0));
"""


def manifest(name="Song Requests"):
    """The plugin's manifest. Each action has two states: the key as it is, and the key with a red circle for when Spotify has the bot waiting."""
    actions = []
    for kind, (title, tip) in ACTIONS.items():
        actions.append({
            "Name": title, "UUID": f"{PLUGIN_UUID}.{kind}", "Icon": f"imgs/actions/{kind}", "Tooltip": tip,
            "Controllers": ["Keypad"],
            "States": [{"Image": f"imgs/keys/{kind}", "TitleAlignment": "bottom", "FontSize": 12, "ShowTitle": True},
                       {"Image": f"imgs/keys/{kind}-limited", "TitleAlignment": "bottom", "FontSize": 12, "ShowTitle": True}],
        })
    return {
        "$schema": "https://schemas.elgato.com/streamdeck/plugins/manifest.json",
        "UUID": PLUGIN_UUID, "Name": name, "Version": "1.0.0.0", "Author": name,
        "Description": "Control Spotify through the song request bot, with the volume and a red circle shown on the keys.",
        "Category": name, "CategoryIcon": "imgs/plugin/category", "Icon": "imgs/plugin/icon",
        "CodePath": "bin/plugin.js", "SDKVersion": 2, "Nodejs": {"Version": "20"},
        "Software": {"MinimumVersion": "6.4"},
        "OS": [{"Platform": "windows", "MinimumVersion": "10"}, {"Platform": "mac", "MinimumVersion": "12"}],
        "Actions": actions,
    }


def files(base, token, colours, name="Song Requests"):
    """Every file in the plugin, as {path inside the plugin folder: bytes}."""
    out = {
        "manifest.json": json.dumps(manifest(name), indent=2).encode("utf-8"),
        "bin/plugin.js": PLUGIN_JS.encode("utf-8"),
        "bin/config.json": json.dumps({"base": base, "token": token}, indent=2).encode("utf-8"),
    }
    for kind in ACTIONS:
        for suffix, size in (("", 72), ("@2x", 144)):
            out[f"imgs/keys/{kind}{suffix}.png"] = deck_icons.render(kind, colours, size)
            out[f"imgs/keys/{kind}-limited{suffix}.png"] = deck_icons.render(kind, colours, size, limited=True)
        for suffix, size in (("", 20), ("@2x", 40)):
            out[f"imgs/actions/{kind}{suffix}.png"] = deck_icons.render(kind, colours, size, plain=True)
    for suffix, size in (("", 28), ("@2x", 56)):
        out[f"imgs/plugin/category{suffix}.png"] = deck_icons.render("playpause", colours, size, plain=True)
    for suffix, size in (("", 256), ("@2x", 512)):
        out[f"imgs/plugin/icon{suffix}.png"] = deck_icons.render("playpause", colours, size)
    return out


def build(base, token, colours, name="Song Requests"):
    """The plugin as the bytes of a .streamDeckPlugin file, which is a zip with the plugin's folder in it, and which Stream Deck installs
    when it is opened."""
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as archive:
        for path, body in sorted(files(base, token, colours, name).items()):
            info = zipfile.ZipInfo(f"{FOLDER}/{path}", (2026, 1, 1, 0, 0, 0))
            info.compress_type = zipfile.ZIP_DEFLATED
            info.external_attr = 0o644 << 16
            archive.writestr(info, body)
    return out.getvalue()
