"""Overlays made of your own code: HTML, CSS, JavaScript and settings, in the shape of a StreamElements custom widget, so
one of those can be pasted in.

Somebody else's code must not be able to touch the app. Its page is served with the browser's sandbox, which gives it an
origin of its own: it cannot read or change anything of the dashboard's, and the app refuses anything it tries to send.
All it is given is a connection of its own, opened with a secret made for it, which brings it what happens on stream and
keeps what it asks to keep, apart from every other overlay's."""
import json
import re
import secrets
import threading

MOST = 40
LARGEST = 400000
SANDBOX = "sandbox allow-scripts; object-src 'none'; base-uri 'none'; form-action 'none'"
PARTS = ("html", "css", "js", "fields")
# An alert of your own waits its turn like the app's do, unless told it is not one. A label that merely updates should be.
TURNING = {"turns": True, "turnSeconds": 8, "quietMusic": True}
KEEP_MOST, KEEP_LARGEST = 100, 200000
STARTER = {
    "html": '<div id="hello">Waiting for something to happen</div>\n',
    "css": "#hello {\n  font: 800 8vw {font}, sans-serif;\n  color: {colour};\n  text-align: center;\n  text-shadow: 0 2px 8px #000;\n}\n",
    "js": 'window.addEventListener("onEventReceived", function (obj) {\n  var listener = obj.detail.listener, event = obj.detail.event;\n'
          '  if (listener === "follower-latest") document.getElementById("hello").textContent = "Welcome, " + event.name + "!";\n});\n',
    "fields": json.dumps({"colour": {"type": "colorpicker", "label": "Text colour", "value": "#BF94FF"},
                          "font": {"type": "text", "label": "Font", "value": "Segoe UI"}}, indent=2),
}


def read_fields(text):
    if not str(text).strip():
        return {}
    try:
        found = json.loads(text)
        assert isinstance(found, dict) and all(isinstance(v, dict) for v in found.values())
    except (ValueError, AssertionError):
        raise ValueError("The fields are not right: they are a JSON object of settings, as in StreamElements.") from None
    return found


def filled(text, values):
    """StreamElements writes settings into the code where it finds {{name}} or {name}."""
    for key in sorted(values, key=len, reverse=True):
        value = values[key]
        shown = "true" if value is True else "false" if value is False else "" if value is None else str(value)
        text = text.replace("{{" + key + "}}", shown).replace("{" + key + "}", shown)
    return text


class Custom:
    def __init__(self, document):
        self.document = document
        self.lock = threading.RLock()

    def all(self):
        return self.document.get("overlays", {})

    def get(self, ident):
        found = self.all().get(ident)
        if found is None:
            raise KeyError(ident)
        return found

    def add(self, name="My overlay"):
        with self.lock:
            every = self.all()
            if len(every) >= MOST:
                raise ValueError(f"Up to {MOST} overlays of your own code.")
            ident = "code-" + secrets.token_hex(4)
            every[ident] = dict(STARTER, name=str(name).strip()[:60] or "My overlay", settings={}, token=secrets.token_urlsafe(24),
                                rev=secrets.token_hex(4), width=1920, height=1080)
            self.document.set("overlays", every)
            return ident

    def change(self, ident, sent):
        with self.lock:
            every, one = self.all(), self.get(ident)
            if "name" in sent:
                one["name"] = str(sent["name"]).strip()[:60] or one["name"]
            for part in PARTS:
                if part in sent:
                    text = str(sent[part])
                    if len(text) > LARGEST:
                        raise ValueError("That is more code than an overlay can hold here.")
                    if part == "fields":
                        read_fields(text)
                    one[part] = text
            if "settings" in sent:
                known = read_fields(one["fields"])
                one["settings"] = {k: v for k, v in dict(sent["settings"]).items() if k in known and isinstance(v, (str, int, float, bool))}
            for key in ("turns", "quietMusic"):
                if key in sent:
                    one[key] = sent[key] is True
            if isinstance(sent.get("turnSeconds"), int) and 1 <= sent["turnSeconds"] <= 120:
                one["turnSeconds"] = sent["turnSeconds"]
            for key in ("width", "height"):
                if isinstance(sent.get(key), int) and 20 <= sent[key] <= 7680:
                    one[key] = sent[key]
            one["rev"] = secrets.token_hex(4)
            every[ident] = one
            self.document.set("overlays", every)
            return one["rev"]

    def remove(self, ident):
        with self.lock:
            every = self.all()
            every.pop(ident, None)
            self.document.set("overlays", every)
            self.document.set("kept:" + ident, None)

    def turning(self, ident):
        one = self.get(ident)
        return {key: one.get(key, usual) for key, usual in TURNING.items()}

    def values(self, ident):
        one = self.get(ident)
        fields = read_fields(one["fields"])
        return dict({key: field.get("value") for key, field in fields.items()}, **one["settings"])

    def right(self, ident, token):
        found = self.all().get(ident)
        return bool(found) and secrets.compare_digest(str(token).encode(), found["token"].encode())

    # ---- what it keeps ------------------------------------------------------------------------------------------------

    def kept(self, ident, key):
        return self.document.get("kept:" + ident, {}).get(str(key)[:200])

    def keep(self, ident, key, value):
        with self.lock:
            held = self.document.get("kept:" + ident, {})
            held[str(key)[:200]] = value
            if len(held) > KEEP_MOST or len(json.dumps(held)) > KEEP_LARGEST:
                return                                       # it carries on, without this kept
            self.document.set("kept:" + ident, held)

    # ---- the page -------------------------------------------------------------------------------------------------

    def page(self, ident, preview, shim, session, channel):
        one = self.get(ident)
        values = self.values(ident)
        config = {"id": ident, "token": "" if preview else one["token"], "preview": preview, "rev": one["rev"], "fieldData": values,
                  "channel": channel, "session": session, **self.turning(ident)}
        embedded = json.dumps(config).replace("<", "\\u003c").replace("\u2028", "\\u2028").replace("\u2029", "\\u2029")
        style = filled(one["css"], values).replace("</style", "<\\/style")
        code = filled(one["js"], values).replace("</script", "<\\/script")
        return ("<!doctype html>\n<html lang=\"en\">\n<head>\n<meta charset=\"utf-8\">\n"
                "<style>html, body { margin: 0; padding: 0; width: 100%; height: 100%; overflow: hidden; background: transparent; }</style>\n"
                f"<style>\n{style}\n</style>\n</head>\n<body>\n{filled(one['html'], values)}\n"
                f"<script>window.__streamMachine = {embedded};</script>\n<script>\n{shim}\n</script>\n<script>\n{code}\n</script>\n</body>\n</html>\n")


def session_data(snapshot):
    """What StreamElements tells a widget about the stream so far, as near as the app has it."""
    values, lists = snapshot["values"], snapshot["lists"]
    out = {}
    for theirs, ours in (("follower", "follower"), ("subscriber", "sub"), ("cheer", "cheer"), ("tip", "tip"), ("raid", "raid")):
        out[theirs + "-latest"] = {"name": values.get(f"latest.{ours}", ""), "amount": values.get(f"latest.{ours}.amount") or 0}
    for theirs, ours in (("follower", "follows"), ("subscriber", "subs")):
        out[theirs + "-session"] = {"count": values.get(f"stream.{ours}", 0)}
        out[theirs + "-recent"] = [{"name": r["name"], "amount": r["amount"]} for r in lists.get(ours, [])]
    out["cheer-session"] = {"amount": values.get("stream.bits", 0)}
    out["raid-recent"] = [{"name": r["name"], "amount": r["amount"]} for r in lists.get("raids", [])]
    return out
