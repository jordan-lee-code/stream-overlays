"""Two Truths and a Lie, run by the app itself. It keeps the answers in a file on this computer and walks through them one
step at a time. What it tells the overlay is only ever what has already been revealed.

It is the app's own, and shares nothing with the answer server that can be hosted separately."""
import json
import re
import threading
from pathlib import Path

from store import save_json

UNDO_DEPTH = 100
REMEMBERED = 200


def tidy(rows):
    if not isinstance(rows, list):
        return []
    kept = []
    for r in rows:
        try:
            number = float(r.get("number"))
        except (AttributeError, TypeError, ValueError):
            continue
        if number != int(number) or number <= 0:
            continue
        row = {k: str(r.get(k) or "").strip() for k in ("username", "letter", "lie", "a", "b", "c")}
        row["number"] = int(number)
        if not row["lie"] and re.fullmatch(r"[abcABC]", row["letter"]):   # the lie is whichever one the letter points at
            row["lie"] = row[row["letter"].lower()]
        kept.append(row)
    return sorted(kept, key=lambda r: r["number"])


def answers_of(row):
    """All three statements, or nothing: a card showing two of them would give the game away."""
    return [row["a"], row["b"], row["c"]] if row["a"] and row["b"] and row["c"] else None


def asked(text):
    """What a command's words ask for, and the number they name, if any."""
    text = str(text).lower()
    number = re.search(r"\d+", text)
    for what, words in (("refresh", "refresh|reread|reload"), ("back", "prev|previous|back|undo"), ("skip", "next|skip"),
                        ("reset", "reset|restart|start"), ("step", "step|go"), ("lie", "lie|what|answer"), ("who", "who|whose|name")):
        if re.search(rf"\b({words})\b", text):
            return what, int(number[0][:9]) if number else 0
    return "both", int(number[0][:9]) if number else 0


class Lie:
    def __init__(self, folder):
        self.moved = lambda state: None          # told each time what is shown changes
        self.folder = Path(folder)
        self.order_file, self.state_file = self.folder / "running-order.json", self.folder / "state.json"
        self.lock = threading.RLock()
        self.heard = {}
        self.rows = []
        self.load()

    def read(self, path):
        try:
            return json.loads(path.read_text(encoding="utf-8-sig"))
        except (OSError, ValueError):
            return None

    def load(self):
        with self.lock:
            self.rows = tidy(self.read(self.order_file))
            return len(self.rows)

    def partly(self):
        full = sum(1 for r in self.rows if answers_of(r))
        return f" {len(self.rows) - full} without all three answers." if full and full < len(self.rows) else ""

    def where(self):
        """Where the round has got to, from its file, so closing the app mid-round does not put it back to the top. `shown` is
        a copy of what has been read out, so a new running order can never make the overlay show a new answer."""
        s = self.read(self.state_file)
        s = s if isinstance(s, dict) else {}

        def whole(key, usual):
            return s[key] if isinstance(s.get(key), int) and s[key] else usual
        return {"current": whole("current", 1), "stage": 1 if s.get("stage") == 1 else 0, "rev": whole("rev", 0),
                "shown": s.get("shown") or None, "history": s["history"] if isinstance(s.get("history"), list) else [],
                "back": bool(s.get("back")), "undone": s.get("undone") or None}

    def keep(self, state):
        save_json(self.state_file, state)

    def public(self):
        with self.lock:
            state = self.where()
            shown = state["shown"] or {}
            return {"rev": state["rev"], "number": shown.get("number", 0), "who": shown.get("who", ""), "letter": shown.get("letter", ""),
                    "lie": shown.get("lie", ""), "answers": shown.get("answers") or [], "back": state["back"], "undone": state["undone"]}

    def find(self, number):
        return next((r for r in self.rows if r["number"] == number), None)

    def move(self, state, following, did=None):
        """Every change goes through here, which remembers where things stood so that going back can put them there."""
        before = {"current": state["current"], "stage": state["stage"], "shown": state["shown"], "did": did}
        self.keep(dict(following, rev=state["rev"] + 1, history=(state["history"] + [before])[-UNDO_DEPTH:], back=False, undone=None))

    def next_up(self, state):
        row = self.find(state["current"])
        if not row:
            return "That is the end of the running order."
        return f"Next !lie says #{row['number']}'s lie." if state["stage"] == 1 else f"Next !lie says who #{row['number']} was."

    def go_back(self):
        state = self.where()
        history = list(state["history"])
        if not history:
            return "There is nothing to go back to."
        before = history.pop()
        restored = {"current": before["current"], "stage": before["stage"], "shown": before["shown"]}
        self.keep(dict(restored, rev=state["rev"] + 1, history=history, back=True, undone=before.get("did")))
        return "Went back one. " + self.next_up(restored)

    def skip(self):
        state = self.where()
        row = self.find(state["current"])
        if not row:
            return "There is nobody left to skip."
        after = next((r for r in self.rows if r["number"] > row["number"]), None)
        following = {"current": after["number"] if after else row["number"] + 1, "stage": 0, "shown": None}
        self.move(state, following)
        return f"Skipped {'the rest of ' if state['stage'] == 1 else ''}#{row['number']}. {self.next_up(following)}"

    def step(self):
        """One command walks the round: who #1 was, then what #1's lie was, then on to #2. Every reply names its number."""
        state = self.where()
        row = self.find(state["current"])
        if not row:
            return "That is everyone in the running order. !lie reset starts again."
        if state["stage"] == 0:
            self.move(state, {"current": row["number"], "stage": 1, "shown": {"number": row["number"], "who": row["username"], "answers": answers_of(row)}},
                      {"number": row["number"], "part": "who"})
            return f"#{row['number']} was {row['username']}."
        self.move(state, {"current": row["number"] + 1, "stage": 0,
                          "shown": {"number": row["number"], "who": row["username"], "letter": row["letter"], "lie": row["lie"], "answers": answers_of(row)}},
                  {"number": row["number"], "part": "lie"})
        return f"#{row['number']} - the lie was {row['letter']}: {row['lie']}"

    def run(self, text):
        what, number = asked(text)
        if what == "refresh":
            return f"Reread the running order: {self.load()} people.{self.partly()}"
        if what == "reset":
            self.move(self.where(), {"current": 1, "stage": 0, "shown": None})
            return "Back to the top. Next up is who #1 was."
        if what == "step":
            return self.step()
        if what == "back":
            return self.go_back()
        if what == "skip":
            return self.skip()
        # Looking one up by number replies and leaves the round and the overlay where they are.
        number = number or self.where()["current"]
        row = self.find(number)
        if not row:
            return f"There is no number {number} in the running order yet."
        who, lied = f"#{row['number']} was {row['username']}.", f"The lie was {row['letter']}: {row['lie']}"
        return who if what == "who" else lied if what == "lie" else f"{who} {lied}"

    def command(self, text, ident=""):
        """Two copies of the overlay, and the app, may all hear the same chat message. Each gives its id, so the command runs
        once and all get the same reply."""
        ident = str(ident)[:100]
        with self.lock:
            if ident and ident in self.heard:
                return self.heard[ident]
            before = self.where()["rev"]
            reply = self.run(text)
            moved = self.public() if self.where()["rev"] != before else None
            if ident:
                self.heard[ident] = reply
                if len(self.heard) > REMEMBERED:
                    del self.heard[next(iter(self.heard))]
        if moved:                                    # outside the lock, since whoever is told may be busy
            self.moved(moved)
        return reply
