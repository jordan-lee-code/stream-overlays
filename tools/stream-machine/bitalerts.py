"""Which video or picture each amount of bits plays on the Bit Alerts overlay."""
from actions import MEDIA

MOST = 200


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
        if not media or not MEDIA.match(media):
            raise ValueError(f"{amount} bits: choose a video or picture, as a file you added or an https address.")
        volume = given.get("volume", 80)
        rows.append({"amount": amount, "more": more, "media": media, "title": str(given.get("title", "")).strip()[:80],
                     "volume": volume if isinstance(volume, int) and not isinstance(volume, bool) and 0 <= volume <= 100 else 80})
    return sorted(rows, key=lambda r: (r["amount"], r["more"]))
