"""The quote book: things said on stream, kept with a number, who said it, the game and the day. The numbers always run from 1
without gaps, so when one is removed those after it move down."""
import re
import threading
import time

MOST = 5000
LONGEST = 300
# "Hello there" - @somebody, with whichever dash the keyboard gave. Without the @ the dash is part of the quote.
SAID_BY = re.compile(r"^(.*?)\s*[-\u2013\u2014~]\s*@([A-Za-z0-9_]{1,25})$")
MARKS = '"\u201c\u201d'


def split(text):
    """A quote as typed, into its words and the login of whoever said it, or "" when nobody is named."""
    text = " ".join(str(text).split())
    found = SAID_BY.match(text)
    words, login = (found.group(1), found.group(2).lower()) if found else (text, "")
    return words.strip().strip(MARKS).strip()[:LONGEST], login


class Quotes:
    def __init__(self, held=None, changed=lambda held: None, game=lambda: "", clock=time.time, user=lambda login: None):
        held = held or {}
        self.rows = [dict(row) for row in held.get("rows", [])]
        self.number()
        self.changed, self.game, self.clock, self.user = changed, game, clock, user
        self.lock = threading.RLock()

    def number(self):
        for place, row in enumerate(self.rows, 1):
            row["n"] = place

    def save(self):
        self.changed({"rows": self.rows})

    def add(self, text, by=""):
        """Keep a quote, with who said it when `by` is given or the text ends "- @name". Returns its number, or nothing
        when there is no quote or no room."""
        text, named = split(text)
        login = str(by).strip().lstrip("@").lower() or named
        if not re.fullmatch(r"[a-z0-9_]{1,25}", login):
            login = ""
        with self.lock:
            if not text or len(self.rows) >= MOST:
                return ""
            number = len(self.rows) + 1
            row = {"n": number, "text": text, "at": round(self.clock()), "game": str(self.game() or "")[:100]}
            if login:                    # their id too, so it is still them if they change their name
                row["by"] = self.user(login) or {"login": login, "name": login, "id": ""}
            self.rows.append(row)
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
        """A quote by number, one by the @person asked for, one holding the words asked for, or any at all when nothing is
        asked for."""
        wanted = " ".join(str(wanted).split()).lower()
        with self.lock:
            if wanted.lstrip("#").isdigit():
                rows = [row for row in self.rows if str(row["n"]) == wanted.lstrip("#")]
            elif wanted.startswith("@") and " " not in wanted:
                rows = [row for row in self.rows if wanted[1:] in (row.get("by", {}).get("login"), row.get("by", {}).get("name", "").lower())]
            else:
                rows = [row for row in self.rows if wanted in row["text"].lower()]
            return rows[rand.randrange(len(rows))] if rows else None

    def said(self, wanted, rand):
        row = self.find(wanted, rand)
        if not row:
            return ""
        day = time.strftime("%d %b %Y", time.localtime(row["at"]))
        by = f" - @{row['by']['name']}" if row.get("by") else ""
        return f"#{row['n']}: \"{row['text']}\"{by} ({', '.join(part for part in (row['game'], day) if part)})"
