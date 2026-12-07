"""Which video or picture each amount of bits plays on the Bit Alerts overlay.

Every one is kept in a folder named after its amount, "Bit alerts/101", so the folder never turns into a heap. A file chosen
from somewhere else is copied in, never moved. With nothing chosen, or the chosen file gone, what is in the amount's folder is
used, so files can be swapped or renamed in the computer's own file manager."""
from urllib.parse import unquote

import assets
from actions import MEDIA

MOST = 200
PLAYS = assets.KINDS["picture"]


def folder_of(kept, amount):
    return kept.root() / "Bit alerts" / str(amount)


def inside(kept, amount):
    """What is in an amount's folder that can be shown, videos first, as addresses."""
    home = folder_of(kept, amount)
    try:
        files = [p for p in home.iterdir() if p.is_file() and not p.name.startswith(".") and p.suffix.lower() in PLAYS]
    except OSError:
        return []
    return [kept.url(p) for p in sorted(files, key=lambda p: (p.suffix.lower() not in assets.VIDEO, p.name.lower()))]


def local(kept, url):
    """The file on this computer an address names, or None."""
    if url.startswith("/assets/"):
        return kept.find([unquote(part) for part in url[len("/assets/"):].split("/")])
    return None


def settle(rows, kept):
    """Puts every rule's file where it belongs, or says why it cannot be."""
    settled = []
    for row in rows:
        amount, media = row["amount"], row["media"]
        home = kept.folder(f"bitalerts:{amount}", "")                # made for them, ready to drop files into
        there = inside(kept, amount)
        if not media:
            if not there:
                raise ValueError(f"{amount} bits: add a video, or put one in the Bit alerts/{amount} folder.")
            media = there[0]
        elif media not in there:
            path = local(kept, media)
            if path is None:
                if there:                                            # renamed or swapped in the folder
                    media = there[0]
                else:
                    raise ValueError(f"{amount} bits: that file cannot be found. Add one, or put one in the Bit alerts/{amount} folder.")
            elif path.suffix.lower() not in PLAYS:
                raise ValueError(f"{amount} bits: choose a video or a picture.")
            elif path.parent != home.resolve() and path.parent != home:
                media = kept.add(path.name, path.read_bytes(), f"bitalerts:{amount}")
        settled.append(dict(row, media=media))
    return settled


def current(rows, kept):
    """The rules as the overlay is given them: each with the file that is there now, and without any that has none."""
    found = []
    for row in rows:
        there = inside(kept, row["amount"])
        if there:
            found.append(dict(row, media=row["media"] if row["media"] in there else there[0]))
    return found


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
        media = str(given.get("media", "")).strip()[:500]
        if media and (media.startswith("https://") or not MEDIA.match(media)):
            raise ValueError(f"{amount} bits: choose a file from your computer, which is kept in its Bit alerts/{amount} folder.")
        volume = given.get("volume", 80)
        rows.append({"amount": amount, "more": more, "media": media, "title": str(given.get("title", "")).strip()[:80],
                     "volume": volume if isinstance(volume, int) and not isinstance(volume, bool) and 0 <= volume <= 100 else 80})
    return sorted(rows, key=lambda r: (r["amount"], r["more"]))
