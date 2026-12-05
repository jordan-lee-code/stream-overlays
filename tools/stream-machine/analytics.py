"""Turns what was noted during a stream into a report to read straight after it: the totals beside your recent average, how
viewers, chat and support rose and fell, the busiest moments, and a few plain sentences about what stands out. Everything
is worked out from what the app saw on this computer, and nothing is guessed at where it saw nothing."""
import time

BUCKETS = (1, 2, 5, 10, 15, 30, 60)       # minutes to a point on a chart, the smallest that keeps it readable
MOST_POINTS = 48
BEFORE = 5                                # streams the average is taken over
FRESH = 12 * 3600                         # how long after a stream its report is still news
MEASURES = (("peak", "Peak viewers"), ("average", "Average viewers"), ("messages", "Chat messages"),
            ("chatters", "People chatting"), ("subs", "Subs"), ("bits", "Bits"), ("follows", "Follows"),
            ("raids", "Raids"))


def length(stream, now):
    return max(1.0, ((stream["ended"] or now) - stream["started"]) / 60)


def measures(stream):
    """One stream as a handful of numbers. A number nothing was seen for is None, which is not the same as nought."""
    seen = [v for _, v in stream.get("samples", [])]
    talked = "chat" in stream
    return {"peak": max(seen) if seen else None, "average": round(sum(seen) / len(seen)) if seen else None,
            "messages": sum(stream.get("chat", {}).values()) if talked else None,
            "chatters": len(stream.get("chatters", {})) if talked else None,
            "subs": stream["subs"], "bits": stream["bits"], "follows": stream["follows"], "raids": stream["raids"]}


def clock(minutes):
    hours, rest = divmod(int(minutes), 60)
    return f"{hours}h {rest:02d}m" if hours else f"{rest}m"


def charts(stream, minutes):
    size = next((b for b in BUCKETS if minutes / b <= MOST_POINTS), BUCKETS[-1])
    count = int(minutes // size) + 1

    def place(minute):
        return min(count - 1, max(0, int(minute // size)))
    chat, bits, subs, follows = [0] * count, [0] * count, [0] * count, [0] * count
    watching = [[] for _ in range(count)]
    for minute, many in stream.get("chat", {}).items():
        chat[place(int(minute))] += many
    for at, kind, _, amount, _ in stream["rows"]:
        spot = place((at - stream["started"]) / 60)
        if kind == "bits":
            bits[spot] += amount
        elif kind in ("sub", "gift"):
            subs[spot] += amount
        elif kind == "follow":
            follows[spot] += 1
    for at, viewers in stream.get("samples", []):
        watching[place((at - stream["started"]) / 60)].append(viewers)
    found = []
    if stream.get("samples"):
        found.append({"key": "viewers", "title": "Viewers", "form": "line",
                      "values": [round(sum(w) / len(w)) if w else None for w in watching]})
    for key, title, values in (("chat", "Chat messages", chat), ("subs", "Subs", subs), ("bits", "Bits", bits),
                               ("follows", "Follows", follows)):
        if any(values):
            found.append({"key": key, "title": title, "form": "bars", "values": values})
    return size, found


def described(rows):
    """What happened in a stretch of a stream, in a few words."""
    subs = sum(r[3] for r in rows if r[1] in ("sub", "gift"))
    bits = sum(r[3] for r in rows if r[1] == "bits")
    follows = sum(1 for r in rows if r[1] == "follow")
    raids = [r for r in rows if r[1] == "raid"]
    words = [f"raid from {r[2]} ({r[3]})" for r in raids]
    words += [f"{n} {one if n == 1 else one + 's'}" for n, one in ((subs, "sub"), (follows, "follow")) if n]
    if bits:
        words.append(f"{bits} bits")
    return ", ".join(words)


def moments(stream, size, minutes):
    """The three busiest stretches of chat."""
    chat = {}
    for minute, many in stream.get("chat", {}).items():
        spot = int(minute) // max(size, 5)
        chat[spot] = chat.get(spot, 0) + many
    width = max(size, 5)
    found = []
    for spot, many in sorted(chat.items(), key=lambda p: (-p[1], p[0]))[:3]:
        start = stream["started"] + spot * width * 60
        rows = [r for r in stream["rows"] if start <= r[0] < start + width * 60]
        found.append({"at": clock(spot * width), "minutes": width, "messages": many, "happened": described(rows)})
    return found


def notes(stream, now_found, usual, busiest, before):
    said = []
    if busiest:
        first = busiest[0]
        extra = f", with {first['happened']}" if first["happened"] else ""
        said.append(f"Chat was busiest from {first['at']} in: {first['messages']} messages in {first['minutes']} minutes{extra}.")
    changes = []
    for key, label in MEASURES:
        value, normal = now_found[key], usual.get(key)
        if value is not None and normal and normal >= 3:
            changes.append(((value - normal) / normal, label.lower(), value, normal))
    if changes:
        best, worst = max(changes), min(changes)
        if best[0] >= 0.15:
            said.append(f"{best[1].capitalize()} did well: {best[2]}, against a recent average of {round(best[3])}.")
        if worst[0] <= -0.15:
            said.append(f"{worst[1].capitalize()} came in lower: {worst[2]}, against a recent average of {round(worst[3])}.")
    samples = stream.get("samples", [])
    for at, kind, who, amount, _ in stream["rows"]:
        if kind != "raid":
            continue
        earlier = [v for t, v in samples if at - 300 <= t <= at]
        later = [v for t, v in samples if at + 120 <= t <= at + 600]
        if earlier and later:
            said.append(f"{who} raided with {amount}. Viewers went from {earlier[-1]} before to {later[-1]} a few minutes after.")
    if before and "chatters" in stream:
        known = set()
        for old in before:
            known.update(old.get("chatters", {}))
        if known:
            new = len(set(stream["chatters"]) - known)
            if new:
                one = new == 1
                said.append(f"{new} {'person' if one else 'people'} chatted who had not in your last {len(before)} "
                            f"stream{'' if len(before) == 1 else 's'}.")
    return said[:6]


def report(streams, index, now=None):
    stream, now = streams[index], now or time.time()
    minutes = length(stream, now)
    before = [s for s in streams[:index] if s["ended"]][-BEFORE:]
    found = measures(stream)
    usual = {}
    for key, _ in MEASURES:
        values = [m[key] for m in map(measures, before) if m[key] is not None]
        if len(values) >= 2:                      # one stream is not an average
            usual[key] = sum(values) / len(values)
    size, drawn = charts(stream, minutes)
    busiest = moments(stream, size, minutes)
    totals = {}
    for _, kind, name, amount, _ in stream["rows"]:
        if kind in ("bits", "gift", "tip") and name:
            totals.setdefault(kind, {})
            totals[kind][name] = round(totals[kind].get(name, 0) + amount, 2)
    top = {kind: sorted(who.items(), key=lambda p: -p[1])[:5] for kind, who in totals.items()}
    if stream.get("chatters"):
        top["chat"] = sorted(stream["chatters"].items(), key=lambda p: -p[1])[:5]
    return {"id": stream["started"], "index": index, "started": stream["started"],
            "ended": stream["ended"], "length": clock(minutes), "title": stream.get("title", ""),
            "category": stream.get("category", ""), "tips": stream["tips"], "gifted": stream["gifted"],
            "raiders": stream["raiders"], "redemptions": stream["redemptions"],
            "measures": [{"key": k, "label": label, "value": found[k],
                          "usual": round(usual[k]) if k in usual else None} for k, label in MEASURES if found[k] is not None],
            "compared": len(before), "bucket": size, "charts": drawn, "moments": busiest, "top": top,
            "notes": notes(stream, found, usual, busiest, before)}
