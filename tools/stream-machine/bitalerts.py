"""What each amount of bits plays on the Bit Alerts overlay.

Each amount has a folder named after it, "Bit alerts/101". Whatever videos and pictures are in the folder are what can play:
the overlay picks one at random, never the same one twice running while there is another. Nothing is chosen in the app, so
adding or removing a file in the folder is all it takes."""
import assets

MOST = 200
PLAYS = assets.KINDS["picture"]


def inside(kept, amount):
    """What is in an amount's folder that can be shown, as (name, address), in name order."""
    home = kept.root() / "Bit alerts" / str(amount)
    try:
        files = [p for p in home.iterdir() if p.is_file() and not p.name.startswith(".") and p.suffix.lower() in PLAYS]
    except OSError:
        return []
    return [(p.name, kept.url(p)) for p in sorted(files, key=lambda p: p.name.lower()) if kept.find(["Bit alerts", str(amount), p.name])]


def current(rows, kept):
    """The rules as the overlay is given them: each with the files in its folder now."""
    return [dict(row, videos=[url for _, url in inside(kept, row["amount"])]) for row in rows]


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
