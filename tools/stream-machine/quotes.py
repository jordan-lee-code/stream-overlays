"""The quote book: things said on stream, kept with a number, the game and the day. The numbers always run from 1 without
gaps, so when one is removed those after it move down."""
import threading
import time

MOST = 5000
LONGEST = 300


class Quotes:
    def __init__(self, held=None, changed=lambda held: None, game=lambda: "", clock=time.time):
        held = held or {}
        self.rows = [dict(row) for row in held.get("rows", [])]
        self.number()
        self.changed, self.game, self.clock = changed, game, clock
        self.lock = threading.RLock()

    def number(self):
        for place, row in enumerate(self.rows, 1):
            row["n"] = place

    def save(self):
        self.changed({"rows": self.rows})

    def add(self, text):
        """Keep a quote. Returns its number, or nothing when there is no quote or no room."""
        text = " ".join(str(text).split()).strip('"')[:LONGEST]
        with self.lock:
            if not text or len(self.rows) >= MOST:
                return ""
            number = len(self.rows) + 1
            self.rows.append({"n": number, "text": text, "at": round(self.clock()), "game": str(self.game() or "")[:100]})
            self.save()
            return str(number)

    def remove(self, wanted):
        """Take one out by its number. Returns the number, or nothing when there was no such quote."""
        wanted = str(wanted).strip().lstrip("#")
        with self.lock:
            kept = [row for row in self.rows if str(row["n"]) != wanted]
            if len(kept) == len(self.rows):
                return ""
            self.rows = kept
            self.number()
            self.save()
            return wanted

    def find(self, wanted, rand):
        """A quote by number, or one holding the words asked for, or any at all when nothing is asked for."""
        wanted = " ".join(str(wanted).split()).lower()
        with self.lock:
            if wanted.lstrip("#").isdigit():
                rows = [row for row in self.rows if str(row["n"]) == wanted.lstrip("#")]
            else:
                rows = [row for row in self.rows if wanted in row["text"].lower()]
            return rows[rand.randrange(len(rows))] if rows else None

    def said(self, wanted, rand):
        row = self.find(wanted, rand)
        if not row:
            return ""
        day = time.strftime("%d %b %Y", time.localtime(row["at"]))
        return f"#{row['n']}: \"{row['text']}\" ({', '.join(part for part in (row['game'], day) if part)})"
