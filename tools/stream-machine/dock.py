"""What the control page and OBS dock show. It starts with only what is likely to be wanted in the middle of a stream, and
everything else can be switched on from the dock's own settings. Buttons that only try things out are never in it."""
import re

NOT_FOR_A_DOCK = re.compile(r"test|demo|sample|example|pretend|snapshot", re.I)

# The parts of the page, and whether each shows to begin with.
SECTIONS = (("after", "How the stream went, once it ends", True), ("bots", "Start and stop the bots", True), ("quick", "Hold alerts, mark a moment, make a clip", True),
            ("modes", "Chat modes: slow, followers only, shield and clear", True), ("sounds", "Sound buttons", True),
            ("stream", "Stream title and category", True), ("polls", "Polls and predictions", False), ("ads", "Run an ad", False),
            ("songs", "Song requests", True), ("queue", "The list of songs waiting", True),
            ("overlays", "Overlay buttons", True), ("recent", "Just happened, with replay", True),
            ("hypetrain", "Hype Train", True), ("deck", "Stream Deck keys as buttons, for when there is no Stream Deck", True),
            ("chat", "Say something in chat, and shoutouts", False), ("rewards", "Play a reward's sound or picture", False),
            ("numbers", "Viewers and time live", False), ("mod", "Turn the moderators' page on and off", False))

# The buttons that show to begin with, for each overlay.
FIRST = {
    "alert-box": ("btnSkip",), "be-right-back": ("btnStart", "btnAdd5", "btnStop"),
    "camera": ("btnOff", "btnOn"), "chat-feed": ("btnClear",), "chat-poll": ("btnEnd", "btnCancel"),
    "counter": ("btnPlus", "btnMinus"), "end-credits": ("btnRoll", "btnStop"), "hype-meter": ("btnPause", "btnResume"),
    "leaderboard": ("btnNext",), "now-playing": ("btnShow", "btnHide"), "rage-bar": ("btnNope",),
    "reminder": ("btnSnooze", "btnClear"), "rotating-panel": ("btnShow", "btnHide"),
    "spin-wheel": ("btnSpin", "btnOpen", "btnClose"), "spot-the-lie": ("btnEnd", "btnCancel"),
    "squat-tracker": ("btnPlus", "btnMinus"), "start-countdown": ("btnAdd5", "btnLive"),
    "stream-goals": ("btnPause", "btnResume"), "sub-goals": ("btnPlus", "btnMinus"),
    "subathon": ("tmPause", "tmResume", "tmAdd"), "task-list": ("btnNext",),
}


def buttons(fields):
    """An overlay's buttons that do something on stream: not its sounds' play buttons, and nothing that is only a trial."""
    return [(key, str(field.get("label", key))) for key, field in fields.items()
            if field.get("type") == "button" and not key.startswith("btnSound")
            and not NOT_FOR_A_DOCK.search(key) and not NOT_FOR_A_DOCK.search(str(field.get("label", "")))]


class Dock:
    def __init__(self, settings):
        self.settings = settings

    def shows(self, key, usual):
        return self.settings.get("dock", {}).get(key, usual)

    def sections(self):
        return [{"key": key, "label": label, "show": self.shows("section:" + key, usual)} for key, label, usual in SECTIONS]

    def overlay(self, ident, kind, fields):
        found = [{"field": key, "label": label, "show": self.shows(f"button:{ident}:{key}", key in FIRST.get(kind, ()))}
                 for key, label in buttons(fields)]
        return found, self.shows(f"command:{ident}", False)

    def choose(self, key, on):
        if not re.match(r"^(section:[a-z]+|command:[a-z0-9-]+|button:[a-z0-9-]+:[A-Za-z0-9_]+)$", str(key)):
            raise ValueError("The dock has nothing by that name.")
        self.settings.set("dock", dict(self.settings.get("dock", {}), **{key: bool(on)}))

    def reset(self):
        self.settings.set("dock", None)
