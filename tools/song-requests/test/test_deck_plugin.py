"""Tests for the Stream Deck plugin. The plugin is run for real under Node, against a pretend Stream Deck that speaks the same WebSocket
protocol and the real bot's own answers, so what is checked is what a key would show. Only Stream Deck itself is not here."""
import base64
import hashlib
import io
import json
import os
import queue
import re
import shutil
import socket
import struct
import subprocess
import sys
import tempfile
import threading
import time
import unittest
import zipfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
sys.path.insert(0, str(Path(__file__).resolve().parent))
import deck_plugin  # noqa: E402
import song_requests as sr  # noqa: E402
from test_deck import TOKEN, AddressTests, ControlCase, Recording  # noqa: E402

COLOURS = {"field": "#222222", "track": "#444444", "green": "#5fd38d", "text": "#ffffff", "red": "#ff6b6b"}
GUID = b"258EAFA5-E914-47DA-95CA-C5AB0DC85B11"
PREFIX = deck_plugin.PLUGIN_UUID + "."


_plugin = {}


def plugin_bytes():
    """The plugin built once for the whole run, because drawing its biggest picture takes a second."""
    if "bytes" not in _plugin:
        _plugin["bytes"] = deck_plugin.build("http://127.0.0.1:8784", TOKEN, COLOURS)
    return _plugin["bytes"]


def png_size(data):
    return struct.unpack(">II", data[16:24])


class PackageTests(unittest.TestCase):
    def setUp(self):
        self.zip = zipfile.ZipFile(io.BytesIO(plugin_bytes()))
        self.names = set(self.zip.namelist())
        self.root = deck_plugin.FOLDER + "/"
        self.manifest = json.loads(self.zip.read(self.root + "manifest.json"))

    def test_everything_is_inside_the_plugins_own_folder(self):
        self.assertTrue(all(name.startswith(self.root) and ".." not in name for name in self.names))
        self.assertTrue(deck_plugin.FOLDER.startswith(self.manifest["UUID"]))

    def test_the_manifest_names_five_actions_with_two_states_each(self):
        actions = self.manifest["Actions"]
        self.assertEqual([a["UUID"] for a in actions], [PREFIX + kind for kind in deck_plugin.ACTIONS])
        self.assertEqual(len({a["UUID"] for a in actions}), 5)
        self.assertTrue(all(len(a["States"]) == 2 for a in actions))
        self.assertEqual((self.manifest["CodePath"], self.manifest["SDKVersion"]), ("bin/plugin.js", 2))
        self.assertIn("bin/plugin.js", {n[len(self.root):] for n in self.names})

    def test_every_picture_the_manifest_names_exists_at_both_sizes(self):
        wanted = [self.manifest["Icon"], self.manifest["CategoryIcon"]]
        for action in self.manifest["Actions"]:
            wanted += [action["Icon"]] + [state["Image"] for state in action["States"]]
        sizes = {"imgs/plugin/icon": 256, "imgs/plugin/category": 28}
        for name in wanted:
            for suffix, factor in (("", 1), ("@2x", 2)):
                path = self.root + name + suffix + ".png"
                self.assertIn(path, self.names)
                expected = sizes.get(name) or (20 if "/actions/" in name else 72)
                self.assertEqual(png_size(self.zip.read(path)), (expected * factor,) * 2, name + suffix)

    def test_the_bots_address_and_secret_are_baked_in(self):
        config = json.loads(self.zip.read(self.root + "bin/config.json"))
        self.assertEqual(config, {"base": "http://127.0.0.1:8784", "token": TOKEN})

    def test_the_javascript_is_valid(self):
        if not shutil.which("node"):
            self.skipTest("Node is not installed")
        folder = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, folder, True)
        (folder / "plugin.js").write_bytes(self.zip.read(self.root + "bin/plugin.js"))
        done = subprocess.run(["node", "--check", str(folder / "plugin.js")], capture_output=True, text=True)
        self.assertEqual(done.returncode, 0, done.stderr)

    def test_the_file_is_the_same_every_time(self):
        self.assertEqual(plugin_bytes(), deck_plugin.build("http://127.0.0.1:8784", TOKEN, COLOURS))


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
class PluginRunTests(ControlCase):
    def setUp(self):
        super().setUp()
        self.spotify = Recording(volume=50)
        self.bot = self.deck(self.spotify)
        self.base = AddressTests.start(self, self.bot)
        folder = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, folder, True)
        zipfile.ZipFile(io.BytesIO(plugin_bytes())).extractall(folder)
        (folder / deck_plugin.FOLDER / "bin" / "config.json").write_text(json.dumps({"base": self.base, "token": TOKEN}))   # this run's bot
        self.stream_deck = PretendStreamDeck()
        self.addCleanup(self.stream_deck.close)
        self.process = subprocess.Popen(
            ["node", str(folder / deck_plugin.FOLDER / "bin" / "plugin.js"), "-port", str(self.stream_deck.port),
             "-pluginUUID", "PLUGIN", "-registerEvent", "registerPlugin", "-info", "{}"],
            env={**os.environ, "SONG_REQUESTS_POLL_MS": "150"}, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        self.addCleanup(self.process.kill)

    def titled(self, context, title):
        return lambda m: m.get("event") == "setTitle" and m.get("context") == context and m["payload"]["title"] == title

    def stated(self, context, state):
        return lambda m: m.get("event") == "setState" and m.get("context") == context and m["payload"]["state"] == state

    def appear(self, *pairs):
        for name, context in pairs:
            self.stream_deck.send({"event": "willAppear", "action": PREFIX + name, "context": context, "device": "d", "payload": {}})

    def test_a_session_on_the_keys(self):
        deck = self.stream_deck
        self.assertEqual(deck.wait_for(lambda m: m.get("event") == "registerPlugin"), {"event": "registerPlugin", "uuid": "PLUGIN"})
        self.appear(("volume-up", "VOLUME"), ("next", "NEXT"))

        # the volume is shown before anything is pressed, which cost one read of the player
        deck.wait_for(self.titled("VOLUME", "50%"))
        self.assertEqual(len([c for c in self.spotify.calls if c[:2] == ("GET", "/me/player")]), 1)

        # a press changes it, the key shows it and says it worked
        deck.send({"event": "keyDown", "action": PREFIX + "volume-up", "context": "VOLUME", "payload": {}})
        deck.wait_for(self.titled("VOLUME", "60%"))
        deck.wait_for(lambda m: m.get("event") == "showOk" and m["context"] == "VOLUME")
        for _ in range(300):                    # Spotify is told a moment after the tapping stops
            if self.spotify.volume == 60:
                break
            time.sleep(0.01)
        self.assertEqual(self.spotify.volume, 60)

        # while Spotify has the bot waiting, every key gets the red circle and the minutes left
        self.bot.blocked_until = time.time() + 3000
        for context in ("VOLUME", "NEXT"):
            deck.wait_for(self.stated(context, 1))
            deck.wait_for(self.titled(context, "50m"))

        # a press during the wait does nothing to Spotify and the key says so
        before = len(self.spotify.sent())
        deck.send({"event": "keyDown", "action": PREFIX + "next", "context": "NEXT", "payload": {}})
        deck.wait_for(lambda m: m.get("event") == "showAlert" and m["context"] == "NEXT")
        self.assertEqual(len(self.spotify.sent()), before)

        # and when it is over the keys go back, and the volume is shown again
        self.bot.blocked_until = 0
        deck.wait_for(self.titled("VOLUME", "60%"))      # the keys are told in the order they appeared
        deck.wait_for(self.stated("NEXT", 0))

        # a key that goes away is not touched again; the plugin ends when Stream Deck does
        deck.send({"event": "willDisappear", "action": PREFIX + "next", "context": "NEXT", "payload": {}})
        deck.close()
        self.assertIsNotNone(self.wait_for_exit())

    def wait_for_exit(self):
        try:
            return self.process.wait(timeout=8)
        except subprocess.TimeoutExpired:
            return None

    def test_keys_claim_nothing_when_the_bot_is_not_running(self):
        deck = self.stream_deck
        deck.wait_for(lambda m: m.get("event") == "registerPlugin")
        self.bot.config["control_token"] = "z" * 32          # the plugin's secret no longer fits, as if the bot were somewhere else
        self.appear(("volume-up", "VOLUME"))
        deck.wait_for(self.stated("VOLUME", 0))
        time.sleep(0.6)
        self.assertEqual(self.spotify.sent(), [])
        while not deck.messages.empty():
            self.assertNotEqual(deck.messages.get().get("event"), "showOk")

    def test_pressing_a_key_for_a_song_change_reaches_spotify(self):
        deck = self.stream_deck
        deck.wait_for(lambda m: m.get("event") == "registerPlugin")
        self.appear(("next", "NEXT"))
        deck.wait_for(self.stated("NEXT", 0))
        deck.send({"event": "keyDown", "action": PREFIX + "next", "context": "NEXT", "payload": {}})
        deck.wait_for(lambda m: m.get("event") == "showOk")
        self.assertIn(("POST", "/me/player/next", None), self.spotify.sent())


class StatusTests(ControlCase):
    def test_the_status_costs_spotify_nothing_and_says_what_a_key_shows(self):
        spotify = Recording(volume=40)
        bot = self.deck(spotify)
        self.assertEqual(bot.deck_status(), {"waiting": 0, "volume": None})
        bot.control("volume")
        self.assertEqual(bot.deck_status(), {"waiting": 0, "volume": 40})
        calls = len(spotify.calls)
        bot.blocked_until = time.time() + 600
        self.assertTrue(590 <= bot.deck_status()["waiting"] <= 600)
        self.assertEqual(len(spotify.calls), calls)

    def test_a_volume_set_from_chat_or_a_button_is_remembered(self):
        bot = self.deck(Recording(volume=40))
        self.say(bot, "9", "!svol 70", mod="1")
        self.assertEqual(bot.deck_status()["volume"], 70)
        bot.control("volume-down")
        self.assertEqual(bot.deck_status()["volume"], 60)

    def test_an_old_volume_is_not_shown(self):
        bot = self.deck(Recording(volume=40))
        bot.control("volume")
        bot.last_volume = (40, time.monotonic() - sr.VOLUME_SHOWN - 1)
        self.assertIsNone(bot.deck_status()["volume"])

    def test_the_status_address_needs_the_secret_and_a_wait_is_in_every_answer(self):
        bot = self.deck(Recording(volume=40))
        base = AddressTests.start(self, bot)
        status, body, _ = AddressTests.press(self, base, f"/control/{TOKEN}/status")
        self.assertEqual((status, body["waiting"], body["volume"]), (200, 0, None))
        with self.assertLogs("song-requests", "WARNING"):
            self.assertEqual(AddressTests.press(self, base, f"/control/{TOKEN[:-1]}x/status")[0], 404)
        bot.blocked_until = time.time() + 600
        _, body, _ = AddressTests.press(self, base, f"/control/{TOKEN}/next")
        self.assertTrue(590 <= body["waiting"] <= 600)

    def test_a_volume_lookup_changes_nothing(self):
        spotify = Recording(volume=40)
        bot = self.deck(spotify)
        self.assertEqual(bot.control("volume"), "Volume 40%.")
        self.assertEqual(spotify.sent(), [])


if __name__ == "__main__":
    unittest.main()
