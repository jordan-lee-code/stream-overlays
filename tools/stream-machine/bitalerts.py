"""What each amount of bits plays on the Bit Alerts overlay.

Each amount has a folder named after it, "Bit alerts/101". Whatever videos and pictures are in the folder are what can play:
one is picked at random, never the same one twice running while there is another. Nothing is chosen by hand, so adding or
removing a file in the folder is all it takes.

A video can be trimmed to the part worth seeing. Only where to start and stop is kept, and the file itself is left whole.

The app does the picking, as each cheer arrives, and tells the overlay which to play. So every open copy shows the same one,
and a cheer can be played again exactly as it was."""
import random
import threading
import time
import uuid
from pathlib import Path

import assets

MOST = 200
RECENT = 30
HELD = 100
# On until you say otherwise: a cheer that has its own video does not set off the Alert Box as well.
OPTIONS = {"quiet": True, "aloud": False}
PLAYS = assets.KINDS["picture"]


def inside(kept, amount):
    """What is in an amount's folder that can be shown, as (name, address), in name order."""
    home = kept.root() / "Bit alerts" / str(amount)
    try:
        files = [p for p in home.iterdir() if p.is_file() and not p.name.startswith(".") and p.suffix.lower() in PLAYS]
    except OSError:
        return []
    return [(p.name, kept.url(p)) for p in sorted(files, key=lambda p: p.name.lower()) if kept.find(["Bit alerts", str(amount), p.name])]


def every(kept):
    """Everything in every amount's folder, as (amount, name, address, size)."""
    home = kept.root() / "Bit alerts"
    try:
        amounts = sorted(int(p.name) for p in home.iterdir() if p.is_dir() and p.name.isascii() and p.name.isdigit() and int(p.name) > 0)
    except OSError:
        return []
    found = []
    for amount in amounts:
        for name, url in inside(kept, amount):
            try:
                found.append((amount, name, url, (home / str(amount) / name).stat().st_size))
            except OSError:
                pass
    return found


def current(rows, kept):
    """The rules as the overlay is given them: each with the files in its folder now."""
    return [dict(row, videos=[url for _, url in inside(kept, row["amount"])]) for row in rows]


class Alerts:
    def __init__(self, settings, kept, clock=time.time, rand=random):
        self.settings, self.kept, self.clock, self.rand = settings, kept, clock, rand
        self.lock = threading.RLock()
        self.sizes = {}                                # as the folders were last looked at, to tell a copy has finished
        self.speak = lambda name, message: ""          # the address a message can be heard at, when it is to be read aloud

    def rules(self):
        return self.settings.get("bitalerts", [])

    def rule_for(self, amount):
        """The amount set exactly, or failing that the highest "this many or more" the cheer reaches, among those with
        something in their folder. Returns (rule, addresses), or (None, [])."""
        ready = [(rule, [url for _, url in inside(self.kept, rule["amount"])]) for rule in self.rules()
                 if (rule["amount"] == amount and not rule["more"]) or (rule["more"] and amount >= rule["amount"])]
        ready = sorted((found for found in ready if found[1]), key=lambda found: (found[0]["more"], -found[0]["amount"]))
        return ready[0] if ready else (None, [])

    def choose(self, amount):
        """What a cheer of this many plays, or None."""
        with self.lock:
            rule, videos = self.rule_for(amount)
            if not rule:
                return None
            last = self.settings.get("bitalerts_last", {})
            key = f"{rule['amount']}{'+' if rule['more'] else ''}"
            media = self.rand.choice([v for v in videos if v != last.get(key)] or videos)
            self.settings.set("bitalerts_last", dict(last, **{key: media}))
            return dict({"media": media, "title": rule["title"], "volume": rule["volume"]}, **self.trim_of(media))

    # ---- names -----------------------------------------------------------------------------------------------------

    def named(self, url):
        """Remembers that a file has been given its name, so it is not asked about."""
        with self.lock:
            known = self.settings.get("bitalerts_named", [])
            if url not in known:
                self.settings.set("bitalerts_named", known + [url])

    def unnamed(self):
        """Files put straight into the folders that have not been named yet. One still being copied is left until it has
        stopped growing."""
        with self.lock:
            found = every(self.kept)
            known, sizes = set(self.settings.get("bitalerts_named", [])), self.sizes
            self.sizes = {url: size for _, _, url, size in found}
            here = [url for url in self.settings.get("bitalerts_named", []) if url in self.sizes]
            if len(here) != len(known):                        # one taken away and put back is a new file
                self.settings.set("bitalerts_named", here)
            return [{"amount": amount, "name": name, "url": url} for amount, name, url, size in found
                    if url not in known and size and sizes.get(url) == size]

    def rename(self, amount, name, to):
        """Gives a file in an amount's folder a name in kebab case, keeping its kind, and what was set for it."""
        old_url = next((url for found, url in inside(self.kept, amount) if found == name), None)
        if not old_url:
            raise ValueError("That file is not in the folder any more.")
        old = self.kept.root() / "Bit alerts" / str(amount) / name
        stem, suffix = assets.kebab(Path(str(to).replace("\\", "/")).stem), old.suffix.lower()
        for number in range(1, 1000):
            new = old.with_name(f"{stem}{suffix}" if number == 1 else f"{stem}-{number}{suffix}")
            if new.name == name or not new.exists() or (new.name.lower() == name.lower() and new.samefile(old)):
                break
        else:
            raise ValueError("There are too many files by that name.")
        with self.lock:
            if new.name != name:
                try:
                    old.rename(new)
                except OSError:
                    raise ValueError("The file could not be renamed. Close anything that has it open and try again.") from None
            url = self.kept.url(new)
            for key in ("bitalerts_trims", "bitalerts_last"):
                held = dict(self.settings.get(key, {}))
                if key == "bitalerts_trims" and old_url in held:
                    held[url] = held.pop(old_url)
                else:
                    held = {k: url if v == old_url else v for k, v in held.items()}
                self.settings.set(key, held)
            self.settings.set("bitalerts_recent", [dict(r, alert=dict(r["alert"], media=url)) if r.get("alert", {}).get("media") == old_url else r
                                                   for r in self.recent()])
            self.named(url)
        return {"name": new.name, "url": url}

    def trim_of(self, media):
        """Where a video starts and stops, or nothing when all of it plays. An end of 0 is the end of the video."""
        found = self.settings.get("bitalerts_trims", {}).get(media)
        return {"start": found[0], "end": found[1]} if found else {}

    def trim(self, amount, name, start, end):
        """Keeps the part of a video in an amount's folder that is to play. Nothing given means all of it."""
        media = next((url for found, url in inside(self.kept, amount) if found == name), None)
        if not media:
            raise ValueError("That file is not in the folder any more.")
        times = []
        for value in (start, end):
            if not isinstance(value, (int, float)) or isinstance(value, bool) or not 0 <= value <= 36000:
                raise ValueError("Give where it starts and stops, in seconds.")
            times.append(round(float(value), 2))
        if times[1] and times[1] - times[0] < 0.5:
            raise ValueError("Leave at least half a second to play.")
        with self.lock:
            trims = dict(self.settings.get("bitalerts_trims", {}))
            if any(times):
                trims[media] = times
            else:
                trims.pop(media, None)
            self.settings.set("bitalerts_trims", trims)
        return self.trim_of(media)

    def options(self):
        return dict(OPTIONS, **self.settings.get("bitalerts_options", {}))

    def set_options(self, sent):
        kept = self.options()
        for key in OPTIONS:
            if key in sent:
                kept[key] = sent[key] is True
        self.settings.set("bitalerts_options", kept)

    def held(self):
        return self.settings.get("bitalerts_held", False) is True

    def waiting(self):
        return self.settings.get("bitalerts_waiting", [])

    def hold(self, on):
        """Holds new alerts back, or lets them go. Returns those that were waiting, when letting go."""
        with self.lock:
            self.settings.set("bitalerts_held", bool(on))
            waiting = [] if on else self.waiting()
            if not on:
                self.settings.set("bitalerts_waiting", [])
            return waiting

    def dress(self, listener, event):
        """Gives a cheer what it plays before the overlays are told of it, and remembers it to play again. While alerts are
        held it is put by instead, to play when they are let go."""
        if listener != "cheer-latest":
            return
        try:
            amount = int(event.get("amount") or 0)
        except (TypeError, ValueError):
            return
        chosen = self.choose(amount)
        if not chosen:
            return
        with self.lock:
            kept = {"id": uuid.uuid4().hex[:12], "at": round(self.clock()), "name": str(event.get("name") or "Anonymous")[:50],
                    "amount": amount, "message": str(event.get("message") or "")[:400], "alert": chosen}
            self.settings.set("bitalerts_recent", ([kept] + self.recent())[:RECENT])
            if self.held():
                event["bitHeld"] = True
                self.settings.set("bitalerts_waiting", (self.waiting() + [{k: kept[k] for k in ("name", "amount", "message", "alert")}])[-HELD:])
            else:
                event["alert"] = dict(chosen, speech=self.speak(kept["name"], kept["message"]))

    def recent(self):
        return self.settings.get("bitalerts_recent", [])


def tidy(sent):
    """The rules as they will be saved, smallest amount first, or a ValueError saying what is wrong."""
    if not isinstance(sent, list) or len(sent) > MOST:
        raise ValueError(f"Up to {MOST} amounts.")
    rows, seen = [], set()
    for given in sent:
        if not isinstance(given, dict):
            raise ValueError("That is not a bit alert.")
        amount = given.get("amount")
        if not isinstance(amount, int) or isinstance(amount, bool) or not 1 <= amount <= 1000000:
            raise ValueError("Each alert needs its number of bits, from 1 to 1000000.")
        more = given.get("more") is True
        if (amount, more) in seen:
            raise ValueError(f"{amount} bits is there twice.")
        seen.add((amount, more))
        volume = given.get("volume", 80)
        rows.append({"amount": amount, "more": more, "title": str(given.get("title", "")).strip()[:80],
                     "volume": volume if isinstance(volume, int) and not isinstance(volume, bool) and 0 <= volume <= 100 else 80})
    return sorted(rows, key=lambda r: (r["amount"], r["more"]))
