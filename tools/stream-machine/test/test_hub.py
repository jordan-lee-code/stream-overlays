"""Nothing that was counted should be lost because a browser source was closed, and nothing should be counted twice."""
import json
import time

import helpers
import hub as hubs


class HubCase(helpers.Case):
    def setUp(self):
        self.now = 1000.0
        self.kept = self.data()
        self.hub = hubs.Hub(self.kept, clock=lambda: self.now)

    def open(self, instance="goals", hub=None):
        socket = helpers.FakeSocket()
        client = (hub or self.hub).join(socket, instance)
        return socket, client

    def got(self, socket, count=None):
        deadline = time.time() + 1
        while time.time() < deadline and (count is None or len(socket.sent) < count):
            time.sleep(0.005)
            if count is None and time.time() > deadline - 0.9:
                break
        return [json.loads(m) for m in socket.sent]

    def bits(self, amount):
        self.hub.publish("cheer-latest", {"amount": amount})

    def test_what_happened_while_closed_is_given_on_return(self):
        socket, client = self.open()
        self.hub.ready(client)
        self.bits(1)
        self.hub.done(client, self.got(socket, 1)[0]["seq"])
        self.hub.leave(client)
        self.bits(2)
        self.hub.publish("message", {"data": {"text": "!reset"}})
        socket, client = self.open()
        self.assertEqual(self.hub.ready(client), 1)
        (message,) = self.got(socket, 1)
        self.assertEqual((message["event"]["amount"], message["missed"]), (2, True))

    def test_chat_is_never_kept(self):
        self.hub.publish("message", {"data": {}})
        self.hub.publish("delete-message", {"msgId": "x"})
        self.assertEqual(self.hub.recent(), [])

    def test_something_not_marked_as_done_comes_again(self):
        socket, client = self.open()
        self.hub.ready(client)
        self.bits(1)
        self.hub.leave(client)
        _, client = self.open()
        self.assertEqual(self.hub.ready(client), 1)

    def test_a_new_overlay_does_not_get_history(self):
        self.bits(1)
        _, client = self.open("new")
        self.assertEqual(self.hub.ready(client), 0)

    def test_what_arrives_while_it_is_loading_is_not_lost(self):
        socket, client = self.open()
        self.bits(7)
        self.assertEqual(self.got(socket), [])
        self.assertEqual(self.hub.ready(client), 1)

    def test_a_second_copy_is_not_given_old_events(self):
        _, first = self.open()
        self.hub.ready(first)
        self.bits(1)
        _, second = self.open()
        self.assertEqual(self.hub.ready(second), 0)

    def test_old_news_is_not_replayed(self):
        _, client = self.open()
        self.hub.leave(client)
        self.bits(1)
        self.now += hubs.CATCH_UP_SECONDS + 1
        _, client = self.open()
        self.assertEqual(self.hub.ready(client), 0)

    def test_it_survives_the_app_being_restarted(self):
        _, client = self.open()
        self.hub.leave(client)
        self.hub.publish_all([("tip-latest", {"amount": 3})], "tip:1")
        again = hubs.Hub(helpers.store.Data(self.kept.folder), clock=lambda: self.now)
        _, client = self.open(hub=again)
        self.assertEqual(again.ready(client), 1)
        again.publish_all([("tip-latest", {"amount": 3})], "tip:1")
        self.assertEqual(len(again.recent()), 1, "the same tip sent twice was counted twice")

    def test_only_so_much_is_kept(self):
        for n in range(hubs.KEEP + 20):
            self.bits(n)
        self.assertEqual(len(self.hub.log), hubs.KEEP)

    def test_done_cannot_run_ahead(self):
        _, client = self.open()
        self.hub.done(client, 10 ** 9)
        self.hub.done(client, "5")
        self.assertEqual(self.hub.cursors["goals"], 0)
