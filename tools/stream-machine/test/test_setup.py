"""The guide is offered to somebody new, and only to them."""
from test_app import AppCase


class Guide(AppCase):
    def test_offered_until_closed_or_something_is_set_up(self):
        self.assertTrue(self.ask("/api/state")[1]["setup"]["offer"])
        self.ask("/api/setup", {"done": True})
        self.assertFalse(self.ask("/api/state")[1]["setup"]["offer"])
        self.ask("/api/setup", {"done": False})
        self.add()
        self.assertFalse(self.ask("/api/state")[1]["setup"]["offer"])
