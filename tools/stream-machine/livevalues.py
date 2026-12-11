"""What a designed overlay can show that changes: the latest of each kind of support, this stream's totals and leaders, the
goals, counters from chat commands, the viewer queue, and goals of the streamer's own.

The record is this stream's: it starts afresh with the next. A goal of your own keeps counting across streams until you
start it again."""
import re
import secrets
import threading

KEPT = 30
LISTED = ("follows", "subs", "cheers", "tips", "raids")
COUNTS = ("bits", "tips", "subs", "follows")
USUAL_WORTH = {"bits": 0.01, "tips": 1, "subs": 2.5, "follows": 0}


def money(value):
    return int(value) if float(value).is_integer() else round(value, 2)


class Values:
    def __init__(self, document, settings, dataset, lobby, variables, stream=lambda: ""):
        self.document, self.settings, self.dataset, self.lobby, self.variables, self.stream = document, settings, dataset, lobby, variables, stream
        self.lock = threading.RLock()

    def record(self):
        found = self.document.get("now", {})
        if found.get("stream") != self.stream():
            found = {"stream": self.stream(), "latest": {}, "recent": {}, "totals": {"cheers": {}, "gifts": {}}}
        return found

    # ---- goals of your own ---------------------------------------------------------------------------------------------

    def goals(self):
        return self.settings.get("mygoals", [])

    def save_goals(self, rows):
        if not isinstance(rows, list) or len(rows) > 20:
            raise ValueError("Up to 20 goals of your own.")
        before = {g["id"]: g for g in self.goals()}
        kept = []
        for row in rows:
            if not isinstance(row, dict):
                raise ValueError("Those are not goals.")
            name = " ".join(str(row.get("name", "")).split())[:40]
            if not name:
                raise ValueError("Give each goal a name.")
            ident = row.get("id") if row.get("id") in before else secrets.token_hex(4)
            target = row.get("target")
            if not isinstance(target, (int, float)) or isinstance(target, bool) or not 0 < target <= 1e9:
                raise ValueError(f"{name}: give what to aim for as a number.")
            worth = {}
            for key in COUNTS:
                value = (row.get("worth") or {}).get(key, 0)
                if not isinstance(value, (int, float)) or isinstance(value, bool) or not 0 <= value <= 1e6:
                    raise ValueError(f"{name}: give what each counts for as a number.")
                worth[key] = value
            count = row.get("count", before.get(ident, {}).get("count", 0))
            if not isinstance(count, (int, float)) or isinstance(count, bool) or not 0 <= count <= 1e12:
                raise ValueError(f"{name}: give how far it has got as a number.")
            kept.append({"id": ident, "name": name, "target": target, "worth": worth, "count": round(count, 2),
                         "unit": str(row.get("unit", ""))[:6]})
        self.settings.set("mygoals", kept)

    def toward(self, kind, amount):
        goals = self.goals()
        changed = False
        for goal in goals:
            add = goal["worth"].get(kind, 0) * amount
            if add:
                goal["count"] = round(goal["count"] + add, 2)
                changed = True
        if changed:
            self.settings.set("mygoals", goals)

    # ---- what arrives ----------------------------------------------------------------------------------------------

    def event(self, listener, event):
        name, amount = str(event.get("name", "")), event.get("amount", 0)
        kind = {"follower-latest": "follows", "cheer-latest": "cheers", "tip-latest": "tips", "raid-latest": "raids", "subscriber-latest": "subs"}.get(listener)
        if not kind or event.get("isCommunityGift"):
            return
        gift = kind == "subs" and event.get("gifted")
        count = (amount if event.get("bulkGifted") else 1) if gift else 1
        with self.lock:
            found = self.record()
            if gift:
                name = str(event.get("sender") or name)
                found["totals"]["gifts"][name] = found["totals"]["gifts"].get(name, 0) + count
                found["latest"]["gift"] = {"name": name, "amount": count}
            row = {"name": name, "amount": count if gift else amount, "message": str(event.get("message", ""))[:200]}
            found["latest"][kind[:-1]] = row
            found["recent"][kind] = ([row] + found["recent"].get(kind, []))[:KEPT]
            if kind == "cheers":
                found["totals"]["cheers"][name] = found["totals"]["cheers"].get(name, 0) + amount
            self.document.set("now", found)
            if kind == "follows":
                self.toward("follows", 1)
            elif kind == "subs":
                self.toward("subs", count)
            elif kind in ("cheers", "tips"):
                self.toward("bits" if kind == "cheers" else "tips", amount)

    # ---- how things stand --------------------------------------------------------------------------------------------

    def snapshot(self):
        """{"values": {"latest.follower": ..., ...}, "lists": {"follows": [...], ...}}"""
        found, now = self.record(), self.dataset.snapshot()
        values, lists = {}, {}
        for kind in ("follow", "sub", "gift", "cheer", "tip", "raid"):
            row = found["latest"].get(kind) or {}
            word = "follower" if kind == "follow" else kind
            values[f"latest.{word}"] = row.get("name", "")
            values[f"latest.{word}.amount"] = money(row.get("amount", 0)) if row else ""
            values[f"latest.{word}.message"] = row.get("message", "")
        for kind in LISTED:
            lists[kind] = [{"name": r["name"], "amount": money(r["amount"])} for r in found["recent"].get(kind, [])]
        for key, source in (("topcheers", "cheers"), ("topgifts", "gifts")):
            ranked = sorted(found["totals"][source].items(), key=lambda p: -p[1])[:KEPT]
            lists[key] = [{"name": n, "amount": money(a)} for n, a in ranked]
            word = "cheer" if source == "cheers" else "gift"
            values[f"top.{word}"], values[f"top.{word}.amount"] = (ranked[0][0], money(ranked[0][1])) if ranked else ("", "")
        totals = now.get("totals") or {}
        for key in ("bits", "subs", "gifted", "follows", "raids", "raiders"):
            values[f"stream.{key}"] = totals.get(key, 0)
        values["stream.tips"] = ", ".join(f"{money(a)} {c}".strip() for c, a in (totals.get("tips") or {}).items()) or "0"
        for key, goal in (now.get("goals") or {}).items():
            values[f"goal.{key}"], values[f"goal.{key}.target"] = goal.get("count", 0), goal.get("target", 0)
        for goal in self.goals():
            slug = re.sub(r"[^a-z0-9]+", "-", goal["name"].lower()).strip("-")
            for key in (goal["id"], slug):
                values[f"mygoal.{key}"], values[f"mygoal.{key}.target"] = money(goal["count"]), money(goal["target"])
                values[f"mygoal.{key}.name"], values[f"mygoal.{key}.unit"] = goal["name"], goal.get("unit", "")
        for name, value in self.variables().items():
            values[f"counter.{name}"] = value
        queue = self.lobby()
        values.update({"queue.length": len(queue.get("waiting", [])), "queue.next": (queue.get("waiting") or [""])[0], "queue.playing": ", ".join(queue.get("playing", []))})
        lists["queue"] = [{"name": n, "amount": ""} for n in queue.get("waiting", [])]
        lists["playing"] = [{"name": n, "amount": ""} for n in queue.get("playing", [])]
        return {"values": values, "lists": lists}
