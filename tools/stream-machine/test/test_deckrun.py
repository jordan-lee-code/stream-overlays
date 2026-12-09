"""The app's Stream Deck plugin, run for real under Node against a pretend Stream Deck and the real app, so what is checked is what a key
shows and does. Only Stream Deck itself is not here. The pretend Stream Deck is the song bot's own test stand-in."""
import base64
import hashlib
import importlib
import io
import json
import os
import queue
import re
import shutil
import socket
import struct
import subprocess
import tempfile
import threading
import time
import unittest
import zipfile
from pathlib import Path

import helpers  # noqa: F401  puts the app on the path
import deck
from test_app import AppCase

GUID = b"258EAFA5-E914-47DA-95CA-C5AB0DC85B11"
PREFIX = deck.PLUGIN_UUID + "."


class PretendStreamDeck:
    """Just enough of Stream Deck's side: a WebSocket the plugin connects to, that remembers what it is told and can send events."""

    def __init__(self):
        self.listener = socket.socket()
        self.listener.bind(("127.0.0.1", 0))
        self.listener.listen(1)
        self.port = self.listener.getsockname()[1]
        self.messages, self.connection = queue.Queue(), None
        threading.Thread(target=self.serve, daemon=True).start()

    def serve(self):
        try:
            self.connection, _ = self.listener.accept()
            data = b""
            while b"\r\n\r\n" not in data:
                data += self.connection.recv(4096)
            head, buffer = data.split(b"\r\n\r\n", 1)
            key = re.search(rb"Sec-WebSocket-Key: (\S+)", head, re.I).group(1)
            accept = base64.b64encode(hashlib.sha1(key + GUID).digest())
            self.connection.sendall(b"HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n"
                                    b"Sec-WebSocket-Accept: " + accept + b"\r\n\r\n")
            while True:
                while len(buffer) < 2:
                    buffer += self.recv()
                length, offset = buffer[1] & 0x7F, 2
                if length == 126:
                    while len(buffer) < 4:
                        buffer += self.recv()
                    length, offset = struct.unpack(">H", buffer[2:4])[0], 4
                while len(buffer) < offset + 4 + length:
                    buffer += self.recv()
                mask, payload = buffer[offset:offset + 4], buffer[offset + 4:offset + 4 + length]
                buffer = buffer[offset + 4 + length:]
                self.messages.put(json.loads(bytes(b ^ mask[i % 4] for i, b in enumerate(payload))))
        except (OSError, ValueError, TypeError):
            pass

    def recv(self):
        chunk = self.connection.recv(4096)
        if not chunk:
            raise OSError("closed")
        return chunk

    def send(self, message):
        payload = json.dumps(message).encode()
        header = bytes([0x81, len(payload)]) if len(payload) < 126 else bytes([0x81, 126]) + struct.pack(">H", len(payload))
        self.connection.sendall(header + payload)

    def wait_for(self, matches, timeout=8):
        end = time.time() + timeout
        seen = []
        while time.time() < end:
            try:
                message = self.messages.get(timeout=0.2)
            except queue.Empty:
                continue
            seen.append(message)
            if matches(message):
                return message
        raise AssertionError("never got what was expected; saw: " + json.dumps(seen[-8:]))

    def close(self):
        for thing in (self.connection, self.listener):
            try:
                thing.shutdown(socket.SHUT_RDWR)        # wakes the reader that is waiting on it, and tells the plugin
            except (OSError, AttributeError):
                pass
            try:
                thing.close()
            except (OSError, AttributeError):
                pass


@unittest.skipUnless(shutil.which("node"), "Node is not installed")
class PluginRun(AppCase):
    def setUp(self):
        super().setUp()
        self.actions = [("marker", "Mark this moment"), ("move:Zoom In", "Scene move: Zoom In"), ("sound:Air Horn", "Play the sound Air Horn")]
        self.app.shortcut_actions = lambda: list(self.actions)
        self.pressed = []
        self.app.do_shortcut = lambda action: self.pressed.append(action)
        raw = self.app.deck_plugin(f"http://127.0.0.1:{self.app.port}")
        folder = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, folder, True)
        zipfile.ZipFile(io.BytesIO(raw)).extractall(folder)
        self.stream_deck = PretendStreamDeck()
        self.addCleanup(self.stream_deck.close)
        self.process = subprocess.Popen(
            ["node", str(folder / deck.FOLDER / "bin" / "plugin.js"), "-port", str(self.stream_deck.port),
             "-pluginUUID", "PLUGIN", "-registerEvent", "registerPlugin", "-info", "{}"],
            env={**os.environ, "SONG_REQUESTS_POLL_MS": "150"}, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        self.addCleanup(self.process.kill)

    def appear(self, *pairs):
        for name, context in pairs:
            self.stream_deck.send({"event": "willAppear", "action": PREFIX + name, "context": context, "device": "d", "payload": {}})

    def press(self, name, context):
        self.stream_deck.send({"event": "keyDown", "action": PREFIX + name, "context": context, "payload": {}})

    def said(self, event, context, **payload):
        return lambda m: m.get("event") == event and m.get("context") == context and all(m.get("payload", {}).get(k) == v for k, v in payload.items())

    def test_a_session_on_the_keys(self):
        deck_ = self.stream_deck
        deck_.wait_for(lambda m: m.get("event") == "registerPlugin")
        self.appear(("marker", "M"), ("move.s1", "S1"), ("move.s2", "S2"), ("sound.s1", "SND"))

        # each key is painted by the app, in the order they appeared, and the slots are named for what is in them
        def painted(context, title=None):
            picture = deck_.wait_for(lambda m: m.get("event") == "setImage" and m.get("context") == context)
            self.assertTrue(picture["payload"]["image"].startswith("data:image/png;base64,"))
            if title is not None:
                deck_.wait_for(self.said("setTitle", context, title=title))
        painted("M")
        painted("S1", "Zoom In")
        painted("S2", "")
        painted("SND", "Air Horn")

        # a press does what the app's own shortcut does, and the key says it worked
        self.press("marker", "M")
        deck_.wait_for(self.said("showOk", "M"))
        self.press("move.s1", "S1")
        deck_.wait_for(self.said("showOk", "S1"))
        self.press("sound.s1", "SND")
        deck_.wait_for(self.said("showOk", "SND"))
        self.assertEqual(self.pressed, ["marker", "move:Zoom In", "sound:Air Horn"])

        # a slot with nothing in it does nothing and says so
        self.press("move.s2", "S2")
        deck_.wait_for(self.said("showAlert", "S2"))
        self.assertEqual(len(self.pressed), 3)

        # a move added later fills the next slot without making the plugin again
        self.actions.append(("move:Duo", "Scene move: Duo"))
        deck_.wait_for(self.said("setTitle", "S2", title="Duo"))
        self.press("move.s2", "S2")
        deck_.wait_for(self.said("showOk", "S2"))
        self.assertEqual(self.pressed[-1], "move:Duo")

        # and a new theme or shape repaints the keys the same way
        self.app.data.settings.set("deck", {"shape": "circle", "groups": True, "labels": True})
        deck_.wait_for(lambda m: m.get("event") == "setImage" and m.get("context") == "M")

        deck_.close()
        try:
            self.assertIsNotNone(self.process.wait(timeout=8))
        except subprocess.TimeoutExpired:
            self.fail("the plugin did not end when Stream Deck did")


class Slots(unittest.TestCase):
    ACTIONS = [("stop", "Stop everything"), ("move:cam-top", "Camera"), ("move:Zoom In", "Scene move: Zoom In"), ("move:Duo", "Scene move: Duo"),
               ("sound:Air Horn", "Play the sound Air Horn"), ("song-next", "Next song")]

    def test_moves_and_sounds_become_numbered_slots_and_the_rest_stay_as_they_are(self):
        keys = deck.buttons(self.ACTIONS)
        carried = deck.plugin_keys(keys)
        slugs = [k["slug"] for k in carried]
        self.assertIn("stop", slugs)
        self.assertIn("move.cam-top", slugs)
        self.assertIn("next", slugs)
        self.assertEqual([s for s in slugs if s.startswith("move.s")], [f"move.s{n}" for n in range(1, 13)])
        self.assertEqual(len([s for s in slugs if s.startswith("sound.s")]), 24)
        self.assertFalse([k for k in carried if k["id"] and k["id"].startswith(("sound:", "move:Zoom"))])
        self.assertEqual(len(slugs), len(set(slugs)))

    def test_slots_are_filled_in_order_and_their_signature_changes_with_what_is_in_them(self):
        keys = deck.buttons(self.ACTIONS)
        assigned = deck.filled(keys)
        self.assertEqual({s: v["id"] for s, v in assigned.items()}, {"move.s1": "move:Zoom In", "move.s2": "move:Duo", "sound.s1": "sound:Air Horn"})
        look = deck.look({}, None, {"primary": "#6a4cb8", "accent": "#8f6fe0"})
        other = deck.filled(deck.buttons(self.ACTIONS[:3]))
        self.assertNotEqual(deck.signature(look, assigned), deck.signature(look, other))
        self.assertEqual(deck.signature(look, assigned), deck.signature(look, deck.filled(deck.buttons(self.ACTIONS))))
