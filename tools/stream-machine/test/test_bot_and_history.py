"""The chat bot, and the record of past streams."""
import helpers
import chatbot
import history
import twitch


class Account:
    def __init__(self):
        self.calls, self.error, self.game = [], None, "Stardew Valley"

    def saved(self):
        return {"user_id": "42"}

    def helix(self, path, method="GET", body=None):
        self.calls.append((method, path, body))
        if self.error:
            raise self.error
        if path.startswith("channels?"):
            return {"data": [{"game_name": self.game, "title": "t"}]}
        if path.startswith("users"):
            return {"data": [{"id": "9", "login": "friend", "display_name": "Friend"}]}
        return {"data": [{"message_id": f"sent{len(self.calls)}", "is_sent": True}]}

    def said(self):
        return [body["message"] for _, path, body in self.calls if path == "chat/messages"]

    def announced(self):
        return [body["message"] for _, path, body in self.calls if path.startswith("chat/announcements?")]


def message(text, who="7", name="Vee", badges=(), **more):
    return dict({"chatter_user_id": who, "chatter_user_name": name, "broadcaster_user_id": "42",
                 "badges": [{"set_id": b} for b in badges], "message": {"text": text}, "message_id": "m"}, **more)


class Bot(helpers.Case):
    def setUp(self):
        self.now, self.account, self.on = [1000.0], Account(), [True]
        self.bot = chatbot.ChatBot(self.account, self.data().settings, lambda: self.on[0], clock=lambda: self.now[0])
        self.bot.stopped.wait = lambda *_: False

    def set(self, **more):
        self.bot.save(dict({"commands": [], "timers": []}, **more))

    def hear(self, *args, **kwargs):
        self.bot.chat(message(*args, **kwargs))
        self.bot.send_waiting()

    def test_a_command_answers_counts_and_cools_down(self):
        self.set(commands=[{"name": "!hug", "reply": "{user} hugs {arg}, {count} so far", "cooldown": 30}])
        self.hear("!hug Bea")
        self.hear("!hug Bea")
        self.now[0] += 31
        self.hear("!HUG Cass")
        self.assertEqual(self.account.said(), ["Vee hugs Bea, 1 so far", "Vee hugs Cass, 2 so far"])
        self.hear("!hug x", badges=["moderator"])
        self.assertEqual(len(self.account.said()), 3, "a moderator was made to wait")

    def test_who_may_use_it(self):
        self.set(commands=[{"name": "!secret", "reply": "yes", "access": "mod"}])
        self.hear("!secret")
        self.hear("!secret", badges=["vip"])
        self.hear("!secret", who="42")
        self.assertEqual(self.account.said(), ["yes"])

    def test_nobody_can_make_the_bot_run_a_command(self):
        self.set(commands=[{"name": "!echo", "reply": "{arg}"}])
        self.hear("!echo /ban someone")
        self.assertEqual(self.account.said(), ["ban someone"])

    def test_its_own_messages_and_other_channels_are_left_alone(self):
        self.set(commands=[{"name": "!a", "reply": "b"}])
        self.hear("!a")
        self.hear("!a", message_id=self.bot.sent[0], badges=["moderator"])
        self.hear("!a", badges=["moderator"], source_broadcaster_user_id="999")
        self.assertEqual(len(self.account.said()), 1)

    def test_settings_that_make_no_sense_are_refused(self):
        for bad in ({"commands": [{"name": "no", "reply": "x"}]}, {"commands": [{"name": "!a", "reply": ""}]},
                    {"commands": [{"name": "!a", "reply": "x"}, {"name": "!a", "reply": "y"}]}, []):
            with self.assertRaises(ValueError):
                self.bot.save(bad)

    def test_timed_messages_wait_for_time_chat_and_a_live_stream(self):
        self.set(timers=[{"text": "drink", "minutes": 5, "lines": 2}])
        self.bot.tick()
        self.now[0] += 301
        self.bot.tick()
        self.bot.send_waiting()
        self.assertEqual(self.account.said(), [], "it spoke to a quiet chat")
        self.hear("one")
        self.hear("two")
        self.bot.tick()
        self.bot.send_waiting()
        self.assertEqual(self.account.said(), ["drink"])
        self.on[0] = False
        self.now[0] += 900
        self.bot.tick()
        self.assertFalse(self.bot.outbox)

    def test_people_on_the_list_are_shouted_out_once_a_stream_as_they_arrive(self):
        stream = ["one"]
        self.bot.stream = lambda: stream[0] if self.on[0] else ""
        straight = self.bot.arrived
        self.bot.arrived = lambda event: straight(event, background=False)
        say = lambda who="friend", **more: self.hear("hello", chatter_user_login=who, **more)
        given = lambda: len(self.account.announced())
        self.set(shoutout={"people": "@Friend, other\nfriend", "message": "see {name}"})
        say()
        self.assertEqual(given(), 0, "it was not switched on")
        self.set(shoutout={"first": True, "people": "@Friend, other\nfriend", "message": "see {name}"})
        self.assertEqual([row["login"] for row in self.bot.config()["shoutout"]["people"]], ["friend", "other"])
        say("somebody")
        self.on[0] = False
        say()
        self.on[0] = True
        say(source_broadcaster_user_id="999")
        self.assertEqual(given(), 0)
        say()
        say()
        self.assertEqual(self.account.announced(), ["see Friend"])
        self.assertTrue(any("chat/shoutouts?" in path for _, path, _ in self.account.calls))
        stream[0] = "two"
        say()
        self.assertEqual(given(), 2, "a new stream starts again")
        stream[0] = "three"
        self.bot.raid({"from_broadcaster_user_login": "friend", "viewers": 9})      # raid shoutouts are off
        self.bot.shout("friend")                                                    # as !so or a raid would
        say()
        self.bot.welcome("friend")                                                  # as a walk-on would
        self.bot.send_waiting()
        self.assertEqual(given(), 3, "somebody already shouted out is not shouted out again")

    def test_a_shoutout_twitch_could_not_be_asked_about_is_tried_again(self):
        self.set(shoutout={"first": True, "people": ["friend"]})
        self.account.error = twitch.TwitchError("no", 500)
        self.bot.arrived({"chatter_user_login": "friend"}, background=False)
        self.account.error = None
        self.bot.arrived({"chatter_user_login": "friend", "chatter_user_id": "7"}, background=False)
        self.bot.send_waiting()
        self.assertEqual(len(self.account.announced()), 1)
        with self.assertRaises(ValueError):
            self.set(shoutout={"people": "not a name!"})

    def test_teammates_are_shouted_out_as_they_arrive(self):
        usual = self.account.helix
        asked, members = [], [{"user_login": "friend"}, {"user_login": "mate"}]

        def helix(path, method="GET", body=None):
            if path.startswith("teams"):
                asked.append(path)
                if path.startswith("teams/channel"):
                    return {"data": [{"id": "5", "team_name": "manhands", "team_display_name": "MANHANDS"}]}
                return {"data": [{"users": members}]}
            return usual(path, method, body)
        self.account.helix = helix
        straight = self.bot.arrived
        self.bot.arrived = lambda event: straight(event, background=False)
        say = lambda who: self.hear("hello", chatter_user_login=who)
        self.set(shoutout={"message": "see {name}"})
        say("mate")
        self.assertEqual((asked, self.account.announced()), ([], []), "nothing is asked while it is off")
        self.set(shoutout={"team": True, "message": "see {name}"})
        say("stranger")
        say("friend")
        say("friend")
        self.assertEqual(len(self.account.announced()), 1)
        self.assertEqual(asked, ["teams/channel?broadcaster_id=42", "teams?id=5"], "the list is held on to")
        status = self.bot.shoutout_status()
        self.assertEqual(status["teams"], [{"name": "manhands", "display": "MANHANDS", "members": 2}])
        members.append({"user_login": "newcomer"})
        self.now[0] += 601
        say("newcomer")
        self.assertEqual(len(self.account.announced()), 2, "a new teammate is picked up")
        self.set(shoutout={"team": True, "skipTeams": ["manhands"]})
        say("mate")
        self.assertEqual(len(self.account.announced()), 2, "an unticked team is left alone")
        self.assertEqual(self.account.announced()[0], "Friend is one of our own from MANHANDS! Go and show them some love: https://twitch.tv/friend")
        self.set(shoutout={"team": True, "teamMessage": "{team} forever, {name}!", "message": "see {name}"})
        self.bot.shout("friend", arriving=True)              # as chatting or a walk-on would, in a stream where they have not had one
        self.bot.send_waiting()
        self.assertEqual(self.account.announced()[-1], "MANHANDS forever, Friend!")
        self.bot.shout("friend", viewers=9)                  # a raid or !so
        self.bot.send_waiting()
        self.assertEqual(self.account.announced()[-1], "see Friend")
        self.set(shoutout={"teamMessage": "{team} forever", "message": "see {name}"})
        self.bot.shout("friend", arriving=True)
        self.bot.send_waiting()
        self.assertEqual(self.account.announced()[-1], "see Friend", "with the team option off they are anybody else")
        self.assertEqual(self.bot.try_shoutout({}, team="MANHANDS", message="hi {team} {name}")["said"], "hi MANHANDS Alice")
        self.set(shoutout={"first": True, "team": True, "teamMessage": "team {name}", "message": "see {name}",
                           "people": [{"login": "friend", "message": "{name}, our favourite from {team}"}]})
        self.bot.shout("friend", arriving=True)
        self.bot.shout("friend")
        self.bot.send_waiting()
        self.assertEqual(self.account.announced()[-2:], ["Friend, our favourite from MANHANDS", "see Friend"], "their own words win, on arriving only")

    def test_a_teammate_who_raids_first_gets_the_raid_shoutout_and_no_second_one(self):
        usual = self.account.helix
        self.account.helix = lambda path, method="GET", body=None: (
            {"data": [{"id": "5", "team_name": "manhands"}] if path.startswith("teams/channel") else [{"users": [{"user_login": "friend"}]}]}
            if path.startswith("teams") else usual(path, method, body))
        self.set(shoutout={"raid": True, "team": True, "message": "raid {name}", "teamMessage": "team {name}"})
        self.bot.raid({"from_broadcaster_user_login": "friend", "viewers": 9})
        self.bot.arrived({"chatter_user_login": "friend", "chatter_user_id": "7"}, background=False)
        self.bot.send_waiting()
        self.assertEqual(self.account.announced(), ["raid Friend"])

    def test_a_team_that_cannot_be_looked_up_says_so_and_the_chat_bot_page_leaves_shoutouts_alone(self):
        self.account.error = twitch.TwitchError("no", 500)
        status = self.bot.shoutout_status()
        self.assertEqual(status["teams"], [])
        self.assertIn("could not be looked up", status["teamProblem"])
        self.account.error = None
        self.bot.save_shoutouts({"raid": True, "people": "friend"})
        self.set(commands=[{"name": "!a", "reply": "b"}])
        self.assertEqual((self.bot.config()["shoutout"]["raid"], self.bot.config()["shoutout"]["people"]), (True, [{"login": "friend", "message": ""}]))
        self.assertEqual([c["name"] for c in self.bot.config()["commands"]], ["!a"])

    def test_the_last_category_comes_from_their_newest_clip_when_twitch_shows_none(self):
        usual, asked = self.account.helix, []

        def helix(path, method="GET", body=None):
            if path.startswith("clips?"):
                asked.append(path)
                return {"data": [{"game_id": "1", "created_at": "2025-01-01T00:00:00Z"}, {"game_id": "2", "created_at": "2026-05-01T00:00:00Z"},
                                 {"game_id": "", "created_at": "2026-09-01T00:00:00Z"}]}
            if path.startswith("games?"):
                return {"data": [{"name": {"games?id=1": "Old Game", "games?id=2": "Unpacking"}[path]}]}
            return usual(path, method, body)
        self.account.helix = helix
        said = lambda: self.bot.shout_words({"id": "9", "login": "friend", "display_name": "Friend"}, words={"message": "{lastcategory}!", "noGame": "{or:{lastcategory}|?}!", "categories": []})
        self.assertEqual((said(), asked), ("Stardew Valley!", []), "no clips are looked at while the channel has a category")
        self.account.game = ""
        self.assertEqual(said(), "Unpacking!")
        self.assertEqual(self.bot.try_shoutout({}, game="Tetris", message="{lastcategory}")["said"], "Tetris")

    def test_a_quote_is_kept_against_whoever_said_it(self):
        self.bot.stock()
        usual = self.account.helix
        self.account.helix = lambda path, method="GET", body=None: (
            {"data": [{"id": "77", "display_name": "JourneyingJordan"}] if path.endswith("=journeyingjordan") else []}
            if path.startswith("users?login=") else usual(path, method, body))
        self.bot.save(self.bot.config())
        mod = lambda text: self.hear(text, badges=["moderator"])
        self.hear('!quote add "not allowed" - @journeyingjordan')
        mod('!quote add "Hello There" - @JourneyingJordan')
        rows = self.bot.quotes().rows
        self.assertEqual([(r["text"], r["by"]) for r in rows], [("Hello There", {"login": "journeyingjordan", "name": "JourneyingJordan", "id": "77"})])
        self.assertIn("Saved as quote number 1.", self.account.said()[-1])
        mod("!quote add \u201cwell-known - fact\u201d")
        self.assertEqual((self.bot.quotes().rows[1]["text"], "by" in self.bot.quotes().rows[1]), ("well-known - fact", False))
        mod('!quote add "who?" - @nobodyhere')
        self.assertEqual(len(self.bot.quotes().rows), 2)
        self.assertIn("nobody on Twitch called nobodyhere", self.account.said()[-1])
        self.assertIn('"Hello There" - @JourneyingJordan (', self.bot.quotes().said("@journeyingjordan", __import__("random")))
        mod("!quote remove 1")
        self.assertEqual([r["text"] for r in self.bot.quotes().rows], ["well-known - fact"])

    def test_a_raid_is_shouted_out(self):
        self.set(shoutout={"raid": True, "minViewers": 5, "message": "see {name} ({viewers})"})
        self.bot.raid({"from_broadcaster_user_login": "friend", "viewers": 3})
        self.bot.raid({"from_broadcaster_user_login": "friend", "viewers": 12})
        self.bot.send_waiting()
        self.assertEqual((self.account.announced(), self.account.said()), (["see Friend (12)"], []))
        self.assertTrue(any("chat/shoutouts?" in path for _, path, _ in self.account.calls))

    def announce(self, game):
        self.account.game = game
        self.bot.shout("friend", viewers=7)
        self.bot.send_waiting()
        return self.account.announced()[-1]

    def test_a_game_is_named_and_other_categories_have_words_of_their_own(self):
        self.assertEqual(self.announce("Stardew Valley"), "Go and show Friend some love! They were last playing Stardew Valley: https://twitch.tv/friend")
        self.assertIn("Just Chatting, so go and pull up a chair", self.announce("Just Chatting"))
        for name in ("Pools, Hot Tubs, and Beaches", "hot tubs"):
            self.assertIn("making a splash", self.announce(name))
        self.assertIn("cooking up something tasty", self.announce("Food & Drink"))
        self.assertEqual(self.announce(""), "Go and show Friend some love at https://twitch.tv/friend")
        self.assertIn("last playing Mario Kart", self.announce("Mario Kart"), "a game with Art in its name is not Art")

    def test_the_words_are_yours_to_change_and_add_to(self):
        self.set(shoutout={"message": "{name} played {game} with {viewers}", "noGame": "{name}!",
                           "categories": [{"category": "Retro; Chess", "message": "{name} was at the board: {title}"}]})
        self.assertEqual(self.announce("Chess"), "Friend was at the board: t")
        self.assertEqual(self.announce("Just Chatting"), "Friend played Just Chatting with 7")
        for bad in ([{"category": "x", "message": ""}], [{"category": "x", "message": "{random:a"}]):
            with self.assertRaises(ValueError):
                self.set(shoutout={"categories": bad})

    def test_what_their_title_says_is_never_worked_out_and_trying_sends_nothing(self):
        found = self.bot.try_shoutout({"message": "{name}: {game}"}, game="{followage}")
        self.assertEqual(found["said"], "Alice: {followage}")
        found = self.bot.try_shoutout({}, login="friend")
        self.assertEqual((found["real"], found["game"]), (True, "Stardew Valley"))
        self.assertIn("Stardew Valley", found["said"])
        self.assertEqual((self.account.announced(), self.account.said(), len(self.bot.outbox)), ([], [], 0))

    def test_the_one_message_from_before_gives_way_but_your_own_stays(self):
        self.bot.settings.set("chatbot", {"commands": [], "shoutout": {"raid": True, "message": "Go and show {name} some love at https://twitch.tv/{login}"}})
        self.assertIn("{game}", self.bot.config()["shoutout"]["message"])
        self.assertTrue(self.bot.config()["shoutout"]["categories"])
        self.bot.settings.set("chatbot", {"shoutout": {"message": "mine"}})
        self.assertEqual(self.bot.config()["shoutout"]["message"], "mine")

    def test_without_twitchs_shoutout_the_announcement_is_made_on_its_own(self):
        usual = self.account.helix

        def helix(path, method="GET", body=None):
            if path.startswith("chat/shoutouts"):
                raise twitch.TwitchError("no", 400, "The broadcaster is not live")
            return usual(path, method, body)
        self.account.helix = helix
        self.bot.shout("friend")
        self.bot.send_waiting()
        self.assertEqual((len(self.account.announced()), self.account.said(), self.bot.problem), (1, [], ""))

    def test_if_announcing_is_not_allowed_the_words_still_reach_chat(self):
        usual = self.account.helix

        def helix(path, method="GET", body=None):
            if path.startswith("chat/announcements"):
                raise twitch.TwitchError("no", 401, "Missing scope: moderator:manage:announcements")
            return usual(path, method, body)
        self.account.helix = helix
        self.bot.shout("friend")
        self.bot.send_waiting()
        self.assertEqual(len(self.account.said()), 1)
        self.assertTrue(any("chat/shoutouts?" in path for _, path, _ in self.account.calls))

    def test_a_missing_permission_is_explained(self):
        self.account.error = twitch.TwitchError("no", 401, "Missing scope: user:write:chat")
        self.bot.say("hi")
        self.bot.send_waiting()
        self.assertIn("sign in again", self.bot.problem)


class Streams(helpers.Case):
    def setUp(self):
        self.now = [1000.0]
        self.document = self.data().history
        self.history = history.History(self.document, clock=lambda: self.now[0])

    def test_only_what_happens_while_live_is_added_up_and_gifts_count_once(self):
        self.history.event("cheer-latest", {"name": "early", "amount": 5})
        self.history.twitch("stream.online", {})
        for listener, event in (("subscriber-latest", {"name": "a", "amount": 14}),
                                ("subscriber-latest", {"sender": "g", "name": "g", "amount": 5, "gifted": True, "bulkGifted": True}),
                                ("subscriber-latest", {"sender": "g", "name": "r", "gifted": True, "isCommunityGift": True}),
                                ("cheer-latest", {"name": "c", "amount": 100}), ("tip-latest", {"name": "=HYPERLINK(1)", "amount": 2.5, "currency": "GBP"}),
                                ("follower-latest", {"name": "f"}), ("raid-latest", {"name": "r", "amount": 20}), ("goal-bits", {"amount": 100})):
            self.history.event(listener, event)
        found = self.history.summary()[0]
        self.assertEqual((found["subs"], found["gifted"], found["bits"], found["tips"], found["follows"], found["raiders"]),
                         (6, 5, 100, {"GBP": 2.5}, 1, 20))
        self.assertEqual(found["top"]["gift"], [("g", 5)])
        self.assertIn("'=HYPERLINK(1)", self.history.sheet(0))

    def test_a_stream_that_drops_and_returns_is_one_stream(self):
        self.history.twitch("stream.online", {})
        self.history.twitch("stream.offline", {})
        self.now[0] += 300
        self.history.twitch("stream.online", {})
        self.history.twitch("stream.offline", {})
        self.now[0] += 3600
        self.history.twitch("stream.online", {})
        self.assertEqual(len(self.history.summary()), 2)
        again = history.History(self.document)
        self.assertTrue(again.live())
