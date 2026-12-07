"""One thing at a time on stream."""
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import turns


class Line(unittest.TestCase):
    def setUp(self):
        self.now, self.music = [0.0], []
        test = self

        class Ducking:
            def say(self, who, kind, on):
                if not test.music or test.music[-1] != (kind, on):
                    test.music.append((kind, on))
        self.turns = turns.Turns(Ducking(), clock=lambda: self.now[0])

    def test_one_at_a_time_in_the_order_asked(self):
        self.assertTrue(self.turns.ask("a", "walkons", "bea"))
        self.assertFalse(self.turns.ask("b", "bitalerts", "cheer"))
        self.assertFalse(self.turns.ask("c", "alerts", "sub"))
        self.assertFalse(self.turns.ask("c", "alerts", "sub"))
        self.turns.done("a")
        self.assertFalse(self.turns.ask("c", "alerts", "sub"), "the bit alert asked first")
        self.assertTrue(self.turns.ask("b", "bitalerts", "cheer"))
        self.turns.done("b")
        self.assertTrue(self.turns.ask("c", "alerts", "sub"))
        self.assertEqual(self.music, [("walkons", True), ("walkons", False), ("bitalerts", True), ("bitalerts", False), ("alerts", True)])

    def test_two_sources_showing_the_same_thing_share_a_turn(self):
        self.assertTrue(self.turns.ask("one", "alerts", "sub from Ann"))
        self.assertTrue(self.turns.ask("two", "alerts", "sub from Ann"))
        self.turns.done("one")
        self.assertFalse(self.turns.ask("x", "walkons", "bea"), "the other copy is still showing it")
        self.turns.done("two")
        self.assertTrue(self.turns.ask("x", "walkons", "bea"))

    def test_a_source_that_has_gone_holds_nothing_up(self):
        self.turns.ask("gone", "walkons", "bea")
        self.assertFalse(self.turns.ask("b", "alerts", "sub"))
        for _ in range(4):
            self.now[0] += 4
            waited = self.turns.ask("b", "alerts", "sub")
        self.assertTrue(waited)

    def test_nothing_holds_its_turn_for_ever_and_everything_can_be_cleared(self):
        self.turns.ask("a", "walkons", "bea")
        for _ in range(turns.LONGEST // 4 + 2):
            self.now[0] += 4
            self.turns.ask("a", "walkons", "bea") if self.turns.line and "a" in self.turns.line[0]["who"] else None
            self.turns.ask("b", "alerts", "sub")
        self.assertTrue(self.turns.ask("b", "alerts", "sub"))
        self.turns.clear()
        self.assertEqual(self.turns.waiting(), 0)
        self.assertEqual(self.music[-1], ("alerts", False))


if __name__ == "__main__":
    unittest.main()
