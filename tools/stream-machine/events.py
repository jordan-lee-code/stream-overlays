"""Turns what Twitch and the tip services send into the events StreamElements sends a custom widget, which is what the
overlays understand. Every translation is a plain function of its input, so each can be tested with a copy of the real
thing and no network.

A translation is a list of (listener, event) pairs, in the order the overlays should get them."""

CHAT = {"message", "delete-message", "delete-messages"}      # never replayed to an overlay that was closed
EMOTES = "https://static-cdn.jtvnw.net/emoticons/v2/{}/default/dark/{}"


def whole(value, fallback=0):
    try:
        return int(float(value))
    except (TypeError, ValueError, OverflowError):
        return fallback


def tier(value, prime=False):
    return "prime" if prime else (str(value) if str(value) in ("1000", "2000", "3000") else "1000")


def units(text):
    """How long a piece of text is to a browser, which counts some characters, such as most emoji, twice."""
    return len(text.encode("utf-16-le", "surrogatepass")) // 2


def chat(event, badge_urls=None):
    badge_urls = badge_urls or {}
    message = event.get("message") or {}
    text, emotes, at = "", [], 0
    for part in message.get("fragments") or [{"type": "text", "text": message.get("text", "")}]:
        piece = str(part.get("text", ""))
        emote = part.get("emote") if part.get("type") == "emote" else None
        if emote and emote.get("id"):
            urls = {size: EMOTES.format(emote["id"], scale) for size, scale in (("1", "1.0"), ("2", "2.0"), ("4", "3.0"))}
            emotes.append({"type": "twitch", "name": piece, "id": str(emote["id"]), "start": at,
                           "end": at + units(piece) - 1, "urls": urls})
        text += piece
        at += units(piece)
    action = text.startswith("\x01ACTION ")
    if action:
        text = text[8:].rstrip("\x01")
        for emote in emotes:
            emote["start"] -= 8
            emote["end"] -= 8
    # In a shared chat, somebody's badges from the other channel say nothing about what they may do on this one.
    source = event.get("source_broadcaster_user_id")
    elsewhere = bool(source) and source != event.get("broadcaster_user_id")
    badges = []
    for badge in [] if elsewhere else event.get("badges") or []:
        kind, version = str(badge.get("set_id", "")), str(badge.get("id", ""))
        badges.append({"type": kind, "version": version, "url": badge_urls.get(f"{kind}/{version}", ""),
                       "description": kind.replace("-", " ").title()})
    kinds = {b["type"] for b in badges}
    colour = str(event.get("color") or "")
    user = str(event.get("chatter_user_id", ""))
    tags = {"mod": "1" if kinds & {"moderator", "broadcaster"} else "0",
            "subscriber": "1" if kinds & {"subscriber", "founder"} else "0",
            "vip": "1" if "vip" in kinds else "0",
            "badges": ",".join(f"{b['type']}/{b['version']}" for b in badges),
            "color": colour, "user-id": user}
    bits = whole((event.get("cheer") or {}).get("bits"))
    if bits:
        tags["bits"] = str(bits)
    data = {"text": text, "nick": str(event.get("chatter_user_login", "")),
            "displayName": str(event.get("chatter_user_name", "")), "userId": user,
            "msgId": str(event.get("message_id", "")), "badges": badges, "emotes": emotes, "displayColor": colour,
            "isAction": action, "tags": tags}
    return [("message", {"data": data})]


def notification(event):
    """Subs, resubs and gifts, from Twitch's chat notices, which say who gave what to whom and which gifts were one
    gift to a crowd. Notices copied in from another channel's shared chat have their own kinds, and are left alone."""
    kind = event.get("notice_type")
    detail = event.get(kind) if isinstance(event.get(kind), dict) else {}
    name = "Anonymous" if event.get("chatter_is_anonymous") else str(event.get("chatter_user_name") or "Anonymous")
    said = str((event.get("message") or {}).get("text", ""))
    out = {"type": "subscriber", "name": name, "tier": tier(detail.get("sub_tier"), detail.get("is_prime")),
           "amount": 1, "gifted": False, "message": said}
    if kind == "sub":
        pass
    elif kind == "resub":
        out["amount"] = max(1, whole(detail.get("cumulative_months"), 1))
    elif kind == "community_sub_gift":
        out.update(gifted=True, bulkGifted=True, sender=name, amount=max(0, whole(detail.get("total"))))
    elif kind == "sub_gift":
        out.update(gifted=True, sender=name, name=str(detail.get("recipient_user_name", "")))
        if detail.get("community_gift_id"):
            out["isCommunityGift"] = True          # already counted by the gift to the crowd it belongs to
    else:
        return []
    return [("subscriber-latest", out)]


def bits(event):
    """Cheers and Power-ups, with the exact amount. Bits spent in extensions are not sent here (see extensions.py)."""
    amount = whole(event.get("bits"))
    if amount <= 0:
        return []
    message = event.get("message") or {}
    out = {"type": "cheer", "name": str(event.get("user_name") or "Anonymous"), "amount": amount,
           "message": str(message.get("text", ""))}
    if event.get("type") in ("power_up", "custom_power_up"):
        out["source"] = "powerup"
    return [("cheer-latest", out)]


def follow(event):
    return [("follower-latest", {"type": "follower", "name": str(event.get("user_name", ""))})]


def raid(event):
    return [("raid-latest", {"type": "raid", "name": str(event.get("from_broadcaster_user_name", "")),
                             "amount": max(0, whole(event.get("viewers")))})]


def redemption(event):
    reward = event.get("reward") or {}
    title, cost = str(reward.get("title", "")), whole(reward.get("cost"))
    name, said, raw = str(event.get("user_name", "")), str(event.get("user_input", "")), {"redemption": event}
    # Overlays look in two places for a redemption: on the event itself, and under `data`, which is where StreamElements
    # puts its channel points and where the Rage Bar reads them.
    return [("redemption-latest", {"type": "redemption", "name": name, "title": title, "item": title, "amount": cost,
                                   "message": said, "raw": raw,
                                   "data": {"title": title, "cost": cost, "username": name, "userInput": said,
                                            "rewardId": str(reward.get("id", "")), "raw": raw}})]


def message_deleted(event):
    return [("delete-message", {"msgId": str(event.get("message_id", ""))})]


def user_cleared(event):
    return [("delete-messages", {"userId": str(event.get("target_user_id", ""))})]


# What is asked of Twitch: kind, version, what the request is about, how it is translated, and what to call it.
TWITCH = [
    ("channel.chat.message", "1", ("broadcaster_user_id", "user_id"), chat, "Chat"),
    ("channel.chat.notification", "1", ("broadcaster_user_id", "user_id"), notification, "Subs and gifts"),
    ("channel.chat.message_delete", "1", ("broadcaster_user_id", "user_id"), message_deleted, "Deleted messages"),
    ("channel.chat.clear_user_messages", "1", ("broadcaster_user_id", "user_id"), user_cleared, "Bans and timeouts"),
    ("channel.chat.clear", "1", ("broadcaster_user_id", "user_id"), None, "Cleared chat"),
    ("channel.bits.use", "1", ("broadcaster_user_id",), bits, "Bits and Power-ups"),
    ("channel.follow", "2", ("broadcaster_user_id", "moderator_user_id"), follow, "Follows"),
    ("channel.raid", "1", ("to_broadcaster_user_id",), raid, "Raids"),
    ("channel.update", "2", ("broadcaster_user_id",), None, "Title and category changes"),
    ("channel.ad_break.begin", "1", ("broadcaster_user_id",), None, "Ad breaks"),
    ("channel.channel_points_custom_reward_redemption.add", "1", ("broadcaster_user_id",), redemption, "Channel points"),
    ("channel.hype_train.begin", "2", ("broadcaster_user_id",), None, "Hype Trains starting"),
    ("channel.hype_train.progress", "2", ("broadcaster_user_id",), None, "Hype Trains moving"),
    ("channel.hype_train.end", "2", ("broadcaster_user_id",), None, "Hype Trains ending"),
    ("stream.online", "1", ("broadcaster_user_id",), None, "Stream starting"),
    ("stream.offline", "1", ("broadcaster_user_id",), None, "Stream ending"),
    ("channel.goal.begin", "1", ("broadcaster_user_id",), None, "Twitch goals starting"),
    ("channel.goal.progress", "1", ("broadcaster_user_id",), None, "Twitch goals moving"),
    ("channel.goal.end", "1", ("broadcaster_user_id",), None, "Twitch goals ending"),
]


def money(value):
    try:
        amount = round(float(str(value).replace(",", "")), 2)
    except ValueError:
        return 0
    if not 0 < amount < 1e9:
        return 0
    return int(amount) if amount.is_integer() else amount


def tip(name, amount, currency="", message="", source=""):
    amount = money(amount)
    if not amount:
        return []
    return [("tip-latest", {"type": "tip", "name": str(name or "Anonymous")[:80], "amount": amount,
                            "currency": str(currency or "")[:8], "message": str(message or "")[:500],
                            "source": source})]


def streamelements_tip(data):
    """A message on StreamElements' channel.tips topic. Returns (id, pairs)."""
    donation = data.get("donation") or {}
    if str(data.get("approved", "")).lower() == "denied":
        return "", []
    user = donation.get("user") or {}
    ident = str(data.get("_id") or data.get("transactionId") or "")
    return ident, tip(user.get("username"), donation.get("amount"), donation.get("currency"), donation.get("message"),
                      "streamelements")


def streamlabs_events(payload):
    """A Streamlabs socket event. Only donations are taken, since everything from Twitch comes from Twitch itself.
    Returns a list of (id, pairs)."""
    if not isinstance(payload, dict) or payload.get("type") != "donation" or payload.get("for") not in (None, "streamlabs"):
        return []
    out = []
    for one in payload.get("message") or []:
        if isinstance(one, dict):
            ident = str(one.get("_id") or one.get("id") or payload.get("event_id") or "")
            out.append((ident, tip(one.get("from") or one.get("name"), one.get("amount"), one.get("currency"),
                                   one.get("message"), "streamlabs")))
    return out


def kofi_event(data, shop=False):
    """A Ko-fi webhook, already checked to be genuine. Returns (id, pairs)."""
    wanted = {"Donation", "Subscription"} | ({"Shop Order", "Commission"} if shop else set())
    if data.get("type") not in wanted:
        return "", []
    public = data.get("is_public") not in (False, "false")
    ident = str(data.get("message_id") or data.get("kofi_transaction_id") or "")
    return ident, tip(data.get("from_name"), data.get("amount"), data.get("currency"),
                      data.get("message") if public else "", "kofi")
