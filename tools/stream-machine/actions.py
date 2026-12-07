"""What a channel point reward can set off: a sound, a picture and some words on stream, a change of OBS scene, and a line in
chat. The sound and picture play on a browser source of the app's own, called the stage."""
import re
import threading

from assets import URL
from chatbot import fill
import moves

MEDIA = re.compile(r"^" + URL + "$")          # a file in your files folder: a link elsewhere can go away


def tidy(sent):
    if not isinstance(sent, list) or len(sent) > 100:
        raise ValueError("Those are not actions.")
    rules = []
    for row in sent:
        if not isinstance(row, dict):
            raise ValueError("Those are not actions.")
        reward = str(row.get("reward", "")).strip()[:60]
        if not reward:
            raise ValueError("Each action needs the name of its reward.")
        rule = {"reward": reward, "on": row.get("on") is not False}
        for key in ("sound", "picture"):
            value = str(row.get(key, "")).strip()[:500]
            if value and not MEDIA.match(value):
                raise ValueError(f"{reward}: a {key} is a file from your computer, not a web address.")
            rule[key] = value
        for key, low, high, usual in (("volume", 0, 100, 70), ("seconds", 1, 120, 8)):
            value = row.get(key)
            rule[key] = value if isinstance(value, int) and low <= value <= high else usual
        move = str(row.get("move", "")).strip().lower()
        if move and not moves.NAME.fullmatch(move):
            raise ValueError(f"{reward}: that is not the name of a scene move.")
        rule.update(move=move, words=str(row.get("words", "")).strip()[:200], message=str(row.get("message", "")).strip()[:450],
                    scene=str(row.get("scene", "")).strip()[:200], back=row.get("back") is True)
        rules.append(rule)
    return rules


class Actions:
    def __init__(self, settings, hub, obs, say, later=None):
        self.blocks = lambda text: False     # whether something holds a blocked word
        self.settings, self.hub, self.obs, self.say = settings, hub, obs, say
        self.later = later or self.timer
        self.problem = ""
        self.moves = None

    @staticmethod
    def timer(seconds, work):
        waiting = threading.Timer(seconds, work)
        waiting.daemon = True
        waiting.start()

    def rules(self):
        return self.settings.get("actions", [])

    def save(self, sent):
        self.settings.set("actions", tidy(sent))

    def redeemed(self, event, background=True):
        title = str((event.get("reward") or {}).get("title", "")).strip().lower()
        for rule in self.rules():
            if rule["on"] and rule["reward"].lower() == title:
                self.do(rule, str(event.get("user_name", "")), str(event.get("user_input", "")), background)

    def do(self, rule, user, said="", background=True):
        said = "" if said and self.blocks(said) else said                  # kept off the screen and out of chat
        user = "Someone" if self.blocks(user) else user
        words = fill(rule["words"], user=user, input=said[:200], reward=rule["reward"])
        if rule["sound"] or rule["picture"] or words:
            self.hub.tell({"t": "play", "sound": rule["sound"], "volume": rule["volume"], "picture": rule["picture"],
                           "words": words, "seconds": rule["seconds"]}, instance="stage")
        if rule["message"]:
            self.say(fill(rule["message"], user=user, input=said[:200], reward=rule["reward"]))
        if rule.get("move") and self.moves:
            try:
                self.moves.start(rule["move"])                  # the layout stays, until something else is asked for
            except ValueError as error:
                self.problem = str(error)
        if rule["scene"]:
            if background:                   # OBS can be slow to answer, and Twitch's events must not wait for it
                threading.Thread(target=self.scene, args=(rule,), daemon=True).start()
            else:
                self.scene(rule)

    def scene(self, rule):
        try:
            before = self.obs.switch(rule["scene"])
            self.problem = ""
        except ValueError as error:
            self.problem = str(error)
            return
        if rule["back"] and before and before != rule["scene"]:
            def back():
                try:
                    self.obs.switch(before)
                except ValueError as error:
                    self.problem = str(error)
            self.later(rule["seconds"], back)
