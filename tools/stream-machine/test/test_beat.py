"""Keeping time with music, from loudness alone, and who gets told."""
import json
import random

import beat
import helpers
import modaccess
import obs
import server
from test_app import AppCase
from test_features import PretendObs


def music(bpm, seconds, start=100.0, missing=0.0, seed=1, floor=0.08):
    """Loudness as OBS would report it for a steady song: a sharp thump on each beat over a noisy bed, reported a little
    unevenly, with some thumps too quiet to stand out."""
    pick = random.Random(seed)
    period, out, t = 60.0 / bpm, [], 0.0
    quiet = {n for n in range(int(seconds / period) + 2) if pick.random() < missing}
    while t < seconds:
        number = int((t + 1e-9) / period)
        since = t - number * period
        thump = 0.0 if number in quiet else 0.6 * max(0.0, 1 - since / 0.12)
        out.append((start + t + pick.uniform(-0.006, 0.006), min(1.0, floor + thump + pick.uniform(0, 0.06))))
        t += 0.05
    return out


def play(tracker, samples, ahead=0.0):
    return [at for at, level in samples if tracker.feed(level, at, ahead)[1]]


def off(hits, bpm, start=100.0, after=8.0):
    """How far each beat claimed, once settled, was from a real one."""
    period = 60.0 / bpm
    return [((h - start + period / 2) % period) - period / 2 for h in hits if h - start > after]


class KeepingTime(helpers.Case):
    def test_the_tempo_is_found_and_the_beats_are_on_it(self):
        for bpm in (75, 90, 100, 120, 128, 140, 160):
            tracker = beat.Tracker()
            hits = play(tracker, music(bpm, 20))
            self.assertLess(abs(tracker.bpm() - bpm), 3, f"{bpm}: heard {tracker.bpm()}")
            found = off(hits, bpm)
            self.assertLess(abs(len(found) - 12 * bpm / 60), 3, f"{bpm}: {len(found)} beats")
            self.assertLess(sorted(abs(x) for x in found)[int(len(found) * 0.9)], 0.09, f"{bpm}: {found}")

    def test_it_keeps_going_through_beats_it_cannot_hear(self):
        tracker = beat.Tracker()
        hits = play(tracker, music(120, 24, missing=0.3, seed=4))
        self.assertLess(abs(tracker.bpm() - 120), 3)
        self.assertGreater(len(off(hits, 120)), 27)

    def test_a_new_tempo_is_picked_up_and_silence_stops_it(self):
        tracker = beat.Tracker()
        play(tracker, music(100, 16))
        play(tracker, music(140, 16, start=116.0))
        self.assertLess(abs(tracker.bpm() - 140), 4, tracker.bpm())
        play(tracker, [(132.0 + n * 0.05, 0.0) for n in range(40)])
        self.assertEqual(play(tracker, [(134.0 + n * 0.05, 0.0) for n in range(60)]), [])
        self.assertEqual(tracker.bpm(), 0)

    def test_a_passage_with_no_clear_beat_does_not_lose_it_at_once(self):
        tracker, pick = beat.Tracker(), random.Random(3)
        play(tracker, music(120, 16))
        murk = [(116.0 + n * 0.05, 0.25 + pick.random() * 0.05) for n in range(400)]
        during = play(tracker, murk[:100])
        self.assertLess(abs(tracker.bpm() - 120), 3)
        self.assertGreaterEqual(len(during), 8, "it stopped keeping time")
        play(tracker, murk[100:])
        self.assertGreaterEqual(abs(tracker.bpm() - 120), 3, "it held on long after there was nothing to hold")

    def test_half_time_for_a_few_bars_does_not_halve_the_pulse(self):
        tracker = beat.Tracker()
        play(tracker, music(150, 16))
        play(tracker, music(75, 8, start=116.0))
        self.assertLess(abs(tracker.bpm() - 150), 4, tracker.bpm())

    def test_beats_can_be_brought_forward(self):
        plain, early = beat.Tracker(), beat.Tracker()
        a, b = off(play(plain, music(120, 20)), 120), off(play(early, music(120, 20), ahead=0.1), 120)
        self.assertAlmostEqual(sum(a) / len(a) - sum(b) / len(b), 0.1, delta=0.04)

    def test_noise_with_no_beat_claims_no_tempo(self):
        claimed = 0
        for seed in range(12):
            pick, tracker = random.Random(seed), beat.Tracker()
            play(tracker, [(100 + n * 0.05, 0.2 + pick.random() * 0.2) for n in range(240)])
            claimed += bool(tracker.bpm())
        self.assertLessEqual(claimed, 2)


class Levels(PretendObs):
    """A pretend OBS that reports levels once it has been asked in."""

    def __init__(self, reports):
        super().__init__()
        self.reports, self.identified = list(reports), None

    def send(self, text):
        super().send(text)
        sent = json.loads(text)
        if sent["op"] == 1 and self.queue:
            self.identified = sent["d"]["eventSubscriptions"]
            for inputs in self.reports:
                self.queue.append({"op": 5, "d": {"eventType": "InputVolumeMeters", "eventData": {"inputs": inputs}}})


class Listening(helpers.Case):
    def test_only_the_audio_levels_are_asked_for(self):
        pretend = Levels([[{"inputName": "Music", "inputLevelsMul": [[0.1, 0.4, 0.4]]}]] * 3)
        kept = self.data()
        found = obs.Obs(kept.settings, kept.logins, connect=pretend)
        found.save("ws://127.0.0.1:4455", "pw")
        heard = []
        found.listen(heard.append, lambda: len(heard) < 3)
        self.assertEqual((pretend.identified, len(heard)), (1 << 16, 3))


class InTheApp(AppCase):
    def test_only_open_music_overlays_set_to_move_are_told(self):
        ident, other, counter = self.add("now-playing"), self.add("song-queue"), self.add("counter")
        self.assertEqual(self.ask(f"/api/overlays/{counter}/beat", {"on": True})[0], 400)
        self.assertEqual(self.ask(f"/api/overlays/{ident}/beat", {"on": True, "strength": 500})[0], 400)
        self.assertEqual(self.ask(f"/api/overlays/{ident}/beat", {"on": True, "strength": 80, "card": True})[1]["beat"]["strength"], 80)
        found = self.app.beat
        found.clock = lambda: 50.0
        self.ask("/api/beat", {"source": "Music"})
        found.watched = -1e9
        self.assertFalse(found.wanted(), "nothing is open, so there is nothing to listen for")
        self.app.hub.open_counts = lambda: {ident: 1, other: 1}
        told = []
        self.app.hub.tell = lambda message, instance=None, but=None: told.append((instance, message))
        self.assertTrue(found.wanted())
        found.hear([{"inputName": "Game", "inputLevelsMul": [[0.9, 0.9, 0.9]]}, {"inputName": "Music", "inputLevelsMul": [[0.1, 0.5, 0.5]]}])
        self.assertEqual([i for i, _ in told], [ident])
        self.assertEqual(found.status()["sources"], ["Game", "Music"])
        found.problem = "OBS could not be reached."
        found.hear([{"inputName": "Music", "inputLevelsMul": [[0.1, 0.5, 0.5]]}])
        self.assertEqual(found.status()["problem"], "", "old trouble was still shown while it listened")
        told.pop()
        told.clear()
        for _ in range(3):
            found.hear([{"inputName": "Music", "inputLevelsMul": [[0, 0, 0]]}])
        self.assertEqual(len(told), 1, "silence is said once")

    def test_the_choices_are_checked_and_kept(self):
        ident = self.add("now-playing")
        kept = self.ask(f"/api/overlays/{ident}/beat", {"spin": True, "sparks": True, "every": 4, "barStyle": "dots", "colour": "rainbow"})[1]["beat"]
        self.assertEqual((kept["spin"], kept["sparks"], kept["every"], kept["barStyle"], kept["flash"]), (True, True, 4, "dots", False))
        for bad in ({"every": 3}, {"every": True}, {"barStyle": "spiral"}, {"colour": "x"}):
            self.assertEqual(self.ask(f"/api/overlays/{ident}/beat", bad)[0], 400, bad)
        older = beat.tidy({}, {"on": True, "art": False, "strength": 40})
        self.assertEqual((older["art"], older["ripple"], older["every"]), (False, False, 1))

    def test_the_overlay_is_given_the_movement_and_no_other_is(self):
        ident, counter = self.add("now-playing"), self.add("counter")
        self.ask(f"/api/overlays/{ident}/beat", {"on": True})
        page = server.overlay_page(self.app, ident, False)
        self.assertIn("/web/beat.js", page)
        self.assertIn('"beat": {"on": true', page)
        self.assertNotIn("/web/beat.js", server.overlay_page(self.app, counter, False))
        self.assertEqual(self.ask("/web/beat.js")[0], 200)

    def test_a_moderator_does_not_reach_obs_this_way(self):
        self.assertFalse(modaccess.allows(modaccess.GET, ["api", "beat"]))
        for parts in (["api", "beat"], ["api", "overlays", "x", "beat"]):
            self.assertFalse(modaccess.allows(modaccess.POST, parts))
