"""Stream tags that follow the category. Each category can have tags of its own, and can be topped up with some chosen at
random from a list, so a stream is not always found by the same words.

Twitch keeps up to ten tags on a channel, each of up to twenty-five letters and numbers with nothing between them, and
setting them replaces whatever was there."""
import random
import re
import threading

MOST_TAGS = 10
LONGEST = 25
MOST_POOL = 300
MOST_CATEGORIES = 200


def tidy(value):
    """One tag as Twitch will take it: "cozy gaming" and "#cozy-gaming" both become CozyGaming. Empty when nothing is left."""
    words = [w for w in re.split(r"[\s_\-]+", str(value or "")) if w]
    if len(words) > 1:
        words = [w[:1].upper() + w[1:] for w in words]
    return "".join(c for c in "".join(words) if c.isalnum())[:LONGEST]


def tidy_list(values, most):
    """The tags in a list, or in words separated by commas or new lines, each once however it is capitalised."""
    if isinstance(values, str):
        values = re.split(r"[,\n]", values)
    if not isinstance(values, list):
        raise ValueError("Those are not tags.")
    found = {}
    for value in values:
        tag = tidy(value)
        if tag:
            found.setdefault(tag.lower(), tag)
    if len(found) > most:
        raise ValueError(f"That is {len(found)} tags, and there is room for {most}.")
    return list(found.values())


class Tags:
    def __init__(self, settings, tools, rand=random):
        self.settings, self.tools, self.rand = settings, tools, rand
        self.lock = threading.RLock()
        self.problem, self.said = "", ""

    def config(self):
        return dict({"on": True, "pool": [], "categories": {}}, **self.settings.get("tags", {}))

    def save(self, sent):
        with self.lock:
            kept = self.config()
            if "on" in sent:
                kept["on"] = sent["on"] is True
            if "pool" in sent:
                kept["pool"] = tidy_list(sent["pool"], MOST_POOL)
            if "category" in sent:
                given = sent["category"]
                ident = str(given.get("id", "")) if isinstance(given, dict) else ""
                if not ident.isdigit():
                    raise ValueError("Choose a category from the list.")
                if ident not in kept["categories"] and len(kept["categories"]) >= MOST_CATEGORIES:
                    raise ValueError("That is as many categories as can be kept. Remove one first.")
                old = kept["categories"].get(ident, {})
                kept["categories"] = dict(kept["categories"], **{ident: {
                    "name": " ".join(str(given.get("name") or old.get("name") or ident).split())[:100],
                    "tags": tidy_list(given.get("tags", old.get("tags", [])), MOST_TAGS),
                    "random": given.get("random", old.get("random", False)) is True}})
            if "remove" in sent:
                kept["categories"] = {i: row for i, row in kept["categories"].items() if i != str(sent["remove"])}
            self.settings.set("tags", kept)

    def pick(self, ident):
        """The tags a category would be given now, or None when nothing is set up for it. Its own come first, and any room
        left is filled from the random list when that is ticked."""
        config = self.config()
        row = config["categories"].get(str(ident))
        if not row:
            return None
        chosen = list(row["tags"])
        if row["random"]:
            have = {t.lower() for t in chosen}
            spare = [t for t in config["pool"] if t.lower() not in have]
            chosen += self.rand.sample(spare, min(len(spare), MOST_TAGS - len(chosen)))
        return chosen or None                  # nothing to give leaves the channel's tags alone, and does not clear them

    def apply(self, ident):
        """Put a category's tags on the channel. Returns the tags, or None when there are none for it."""
        chosen = self.pick(ident)
        if chosen is None:
            return None
        self.tools.ask("channels?broadcaster_id=" + self.tools.me(), "PATCH", {"tags": chosen})
        self.problem, self.said = "", f"Your tags are now {', '.join(chosen)}."
        return chosen

    def moved_to(self, ident):
        """The channel is on this category. When that is news, and changing by itself is wanted, its tags are put on. Never
        raises, because tags must not get in the way of whatever changed the category."""
        ident = str(ident or "")
        with self.lock:
            if not ident or ident == self.settings.get("tags_category", ""):
                return None                    # a new title, or the same category heard of twice
            self.settings.set("tags_category", ident)
            if not self.config()["on"]:
                return None
            try:
                return self.apply(ident)
            except ValueError as error:
                self.settings.set("tags_category", "")          # so that it is tried again at the next change
                self.problem = f"Your tags could not be changed. {error}"
                return None

    def page(self):
        config = self.config()
        rows = sorted((dict(row, id=ident) for ident, row in config["categories"].items()), key=lambda r: r["name"].lower())
        return {"on": config["on"], "pool": config["pool"], "categories": rows, "recent": self.tools.recent(), "most": MOST_TAGS,
                "problem": self.problem, "said": self.said}
