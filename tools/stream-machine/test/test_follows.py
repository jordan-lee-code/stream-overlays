"""Thanking followers, by name or without."""
import unittest

from test_app import AppCase

import follows


class Following(AppCase):
    def setUp(self):
        super().setUp()
        self.now, self.waits, self.said, self.sent = [1000.0], [], [], []
        f = self.app.follows
        f.clock, f.say = lambda: self.now[0], self.said.append
        f.later = lambda seconds, work: self.waits.append((seconds, work))
        self.app.hub.watchers.append(lambda listener, event: self.sent.append(dict(event)))

    def follow(self, name):
        del self.sent[:]
        self.app.hub.publish("follower-latest", {"type": "follower", "name": name})

    def thank(self):
        seconds, work = self.waits.pop(0)
        self.now[0] += seconds
        work()
        return seconds

    def test_by_name_with_several_thanked_together_and_never_in_a_rush(self):
        self.follow("ann")
        self.assertEqual((self.sent[0]["name"], self.waits), ("ann", []), "nothing is said in chat until asked for")
        self.assertEqual(self.ask("/api/follows", {"chat": True, "named": "Hi {user}!"})[0], 200)
        for name in ("bo", "cy", "di"):
            self.follow(name)
        self.assertEqual(len(self.waits), 1)
        self.assertEqual(self.thank(), follows.GATHER)
        self.assertEqual(self.said, ["Hi bo, cy and di!"])
        for n in range(8):
            self.follow(f"v{n}")
        self.assertEqual(self.thank(), follows.APART)
        self.assertEqual(self.said[-1], "Hi v0, v1, v2, v3, v4 and 3 others!")

    def test_without_names_the_stream_never_sees_one_and_the_app_still_does(self):
        self.ask("/api/follows", {"anonymous": True, "chat": True, "general": "Welcome in!", "standIn": "A new friend"})
        self.follow("someone_rude")
        self.assertEqual((self.sent[0]["name"], self.sent[0]["anonymous"], "_who" in self.sent[0]), ("A new friend", True, False))
        self.assertNotIn("someone_rude", str(self.sent[0]))
        entry = self.ask("/api/activity")[1]["events"][0]
        self.assertEqual((entry["who"], entry["event"]["name"]), ("someone_rude", "A new friend"))
        self.thank()
        self.assertEqual(self.said, ["Welcome in!"])
        self.follow("another")
        self.assertEqual(len(self.sent), 1, "each is still news")

    def test_following_again_is_not_announced_twice(self):
        self.follow("ann")
        self.follow("Ann")
        self.assertEqual(self.sent, [])
        self.now[0] += follows.AGAIN + 1
        self.follow("ann")
        self.assertEqual(len(self.sent), 1)

    def test_a_thank_you_cannot_be_a_command(self):
        for bad in ("/ban {user}", ".timeout {user}"):
            self.assertEqual(self.ask("/api/follows", {"named": bad})[0], 400, bad)


if __name__ == "__main__":
    unittest.main()
