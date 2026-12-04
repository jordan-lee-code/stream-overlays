"""Shared by the tests: the app's folder on the path, a temporary data folder, and stand-ins for sockets."""
import json
import sys
import tempfile
import unittest
from pathlib import Path

APP = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(APP))

import store    # noqa: E402
import ws       # noqa: E402


class Case(unittest.TestCase):
    def folder(self):
        made = tempfile.TemporaryDirectory()
        self.addCleanup(made.cleanup)
        return Path(made.name)

    def data(self):
        return store.Data(self.folder())


class FakeSocket:
    """Says what it was given to say, in order, then closes. Keeps what was sent to it."""

    def __init__(self, messages=()):
        self.messages = list(messages)
        self.sent, self.timeouts, self.closed = [], [], False

    def recv(self):
        if self.closed or not self.messages:
            raise ws.Closed()
        message = self.messages.pop(0)
        if callable(message):
            message = message()
        return message if isinstance(message, str) else json.dumps(message)

    def send(self, text):
        self.sent.append(text)

    def settimeout(self, seconds):
        self.timeouts.append(seconds)

    def close(self):
        self.closed = True


class FakeHub:
    def __init__(self):
        self.published, self.ids = [], set()

    def fresh(self, ident):
        if ident and ident in self.ids:
            return False
        self.ids.add(ident)
        return True

    def publish(self, listener, event):
        self.published.append((listener, event))

    def publish_all(self, pairs, ident=""):
        if pairs and self.fresh(ident):
            for pair in pairs:
                self.publish(*pair)
