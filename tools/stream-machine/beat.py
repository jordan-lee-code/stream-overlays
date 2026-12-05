"""Moving the music overlays in time with the music.

OBS says how loud each of its audio sources is about twenty times a second, which is the same on Windows, macOS and Linux, so
that is what is listened to. Loudness alone twitches at some songs and misses beats in others, so the tempo is worked out
from the last few seconds and time is kept from it, carrying on through a beat that was too quiet to hear. Where no steady
tempo can be found, the sudden jumps in loudness are used as they come."""
import cmath
import math
import threading
import time

GRID = 0.05                 # seconds between the points the loudness is kept at, as often as OBS says it
SPAN = 160                  # points kept: eight seconds
SLOWEST, FASTEST = 60.0, 180.0
USUAL = 120.0               # of two tempos that fit equally, the one nearer this is taken
SILENT = 0.002
SURE = 0.22                 # how alike the loudness has to be a beat apart before the tempo is trusted
APART = 0.25                # seconds: no two beats closer than this
HOLD = 10.0                 # seconds a tempo is kept through a passage where it can no longer be made out
SUPPORTED = ("now-playing", "song-queue")
# What can move, and whether it does until chosen otherwise
EFFECTS = {"art": True, "glow": True, "card": False, "bars": True, "spin": False, "ripple": False, "title": False, "sway": False,
           "wave": False, "sparks": False, "flash": False, "hue": False, "progress": False}
CHOICES = {"barStyle": ("mirror", "row", "dots"), "colour": ("theme", "rainbow"), "every": (1, 2, 4)}


class Tracker:
    def __init__(self):
        self.onsets, self.at = [], None                  # how sharply it grew louder, on the grid; the time of the newest
        self.jumps = []                                  # (time, size) of each sudden rise, as it was heard
        self.previous, self.top = 0.0, 0.05
        self.period, self.next, self.sure = 0.0, 0.0, 0.0
        self.sure_at = -1e9                              # when the tempo was last made out clearly
        self.rival = (0.0, 0)                            # a different tempo, and how many looks running it has been seen
        self.last_hit, self.thought = -1e9, -1e9
        self.quiet_since = None

    def reset(self):
        self.__init__()

    def feed(self, level, now, ahead=0.0):
        """One loudness, from 0 to 1, at a time in seconds. Returns (how loud for drawing, whether a beat falls now).
        `ahead` brings beats forward, which only a kept tempo can do."""
        level = max(0.0, min(1.0, float(level)))
        if level < SILENT:
            self.quiet_since = now if self.quiet_since is None else self.quiet_since
            if now - self.quiet_since > 1.5:
                self.reset()
            return 0.0, False
        self.quiet_since = None
        self.top = max(level, self.top * 0.997, 0.02)
        rise = max(0.0, math.sqrt(level) - math.sqrt(self.previous))
        self.previous = level
        self.keep(rise, now)
        self.note(rise, now)
        if len(self.onsets) >= 60 and now - self.thought >= 0.5:
            self.thought = now
            self.think()
        hit = False
        if self.keeping(now):
            # A report is waited for, so a beat is given on whichever report falls nearest to it.
            while self.next <= now + ahead + GRID / 2:
                if now + ahead - self.next < self.period / 2 and now - self.last_hit >= APART:
                    hit = True
                    self.last_hit = now
                self.next += self.period
        else:
            recent = self.onsets[-30:]
            mean = sum(recent) / len(recent)
            spread = math.sqrt(sum((x - mean) ** 2 for x in recent) / len(recent))
            if len(recent) >= 8 and rise > mean + 1.5 * spread and rise > 0.04 and now - self.last_hit >= APART:
                hit = True
                self.last_hit = now
        return min(1.0, level / self.top), hit

    def note(self, rise, now):
        """Remember when it jumped, to the moment it was heard, which places a beat more finely than the grid can."""
        recent = self.onsets[-60:]
        mean = sum(recent) / len(recent)
        spread = math.sqrt(sum((x - mean) ** 2 for x in recent) / len(recent))
        if rise > max(0.03, mean + spread):
            if self.jumps and now - self.jumps[-1][0] < 0.15:
                if rise > self.jumps[-1][1]:
                    self.jumps[-1] = (now, rise)
            else:
                self.jumps.append((now, rise))
        while self.jumps and now - self.jumps[0][0] > SPAN * GRID:
            self.jumps.pop(0)

    def fit(self, rough):
        """The tempo near `rough`, half or double it, that the jumps agree on best, as (how well, seconds a beat, a beat's
        time). Each jump is put on a clock face that goes round once a beat; at the right tempo they all point one way. A
        tempo with beats nothing is heard on counts for less, which tells a slow song from one twice as fast."""
        if len(self.jumps) < 6:
            return None
        newest = self.jumps[-1][0]
        weighted = [(at, size * math.exp(-(newest - at) / 5.0)) for at, size in self.jumps]
        total = sum(w for _, w in weighted)
        length = newest - self.jumps[0][0]
        best = None
        for middle in (rough / 2, rough, rough * 2):
            if not SLOWEST * 0.97 <= middle <= FASTEST * 1.03:
                continue
            for step in range(-16, 17):
                bpm = middle * (1 + step * 0.0025)
                period = 60.0 / bpm
                turn = sum(w * cmath.exp(2j * math.pi * (at - newest) / period) for at, w in weighted)
                filled = min(1.0, len(self.jumps) / (length / period + 1))
                score = abs(turn) / total * math.sqrt(filled) * math.exp(-0.5 * (math.log2(bpm / USUAL) / 1.5) ** 2)
                if not best or score > best[0]:
                    # On average a jump is reported half a report after it happens.
                    best = (score, period, newest + cmath.phase(turn) / (2 * math.pi) * period - GRID / 2)
        return best

    def keeping(self, now):
        """Whether there is a tempo to keep time by: one made out clearly, now or a short while ago. Songs have quiet bars and
        breaks, and giving up on the beat in each of them looks far worse than carrying on."""
        return bool(self.period) and now - self.sure_at <= HOLD

    def keep(self, rise, now):
        """Put a rise on the grid, filling any gap with stillness."""
        if self.at is None or now - self.at > SPAN * GRID or now < self.at - 1:
            self.onsets, self.at = [rise], now
            return
        steps = int(round((now - self.at) / GRID))
        if steps <= 0:
            self.onsets[-1] = max(self.onsets[-1], rise)
            return
        self.onsets += [0.0] * (steps - 1) + [rise]
        self.at += steps * GRID
        del self.onsets[:-SPAN]

    def think(self):
        """The tempo whose beat apart the rises are most alike, and where in it the beats fall."""
        raw = self.onsets
        mean = sum(raw) / len(raw)
        # Smoothed a little, so that a beat heard a point early or late still counts as the same one.
        soft = [0.25 * raw[max(0, i - 1)] + 0.5 * raw[i] + 0.25 * raw[min(len(raw) - 1, i + 1)] - mean for i in range(len(raw))]
        energy = sum(x * x for x in soft) / len(soft)
        if energy <= 1e-9:
            self.sure = 0.0
            return

        def alike(lag):
            whole, part = int(lag), lag - int(lag)
            pairs = [soft[i] * (soft[i - whole] * (1 - part) + soft[i - whole - 1] * part) for i in range(whole + 1, len(soft))]
            return sum(pairs) / len(pairs) / energy if pairs else 0.0
        best, found, score = 0.0, 0.0, -1e9
        bpm = SLOWEST
        while bpm <= FASTEST:
            lag = 60.0 / bpm / GRID
            fit = alike(lag) + 0.5 * alike(2 * lag)
            weighed = fit / 1.5 * math.exp(-0.5 * (math.log2(bpm / USUAL) / 1.1) ** 2)
            if weighed > score:
                score, best, found = weighed, bpm, fit / 1.5
            bpm += 0.5
        fitted = self.fit(best)
        if not fitted:
            self.sure = 0.0
            return
        _, period, beat = fitted
        if found < SURE and self.keeping(self.at):
            self.sure = found                            # too unclear to learn anything from: carry on as before
            return
        following = beat + period * math.ceil((self.at - beat) / period + 1e-6)
        if found < SURE:
            self.sure = found
            return
        if self.keeping(self.at):
            # Heard at half or double the tempo being kept, it is the same song, and the pulse stays at the pace it was.
            for factor in (0.5, 2.0):
                if abs(period * factor - self.period) / self.period < 0.06:
                    if factor > 1 and abs((beat + period - self.next + self.period / 2) % self.period - self.period / 2) < \
                            abs((beat - self.next + self.period / 2) % self.period - self.period / 2):
                        beat += period                    # of its two beats, the one already being kept
                    period *= factor
                    following = beat + period * math.ceil((self.at - beat) / period + 1e-6)
                    break
            if abs(period - self.period) / self.period >= 0.06:
                # A different tempo has to be heard a few times running before the beat moves to it, so one odd bar cannot.
                same = self.rival[0] and abs(period - self.rival[0]) / period < 0.04
                self.rival = (period, self.rival[1] + 1 if same else 1)
                self.sure, self.sure_at = found, self.at
                if self.rival[1] < 4:
                    return
        self.rival = (0.0, 0)
        if self.period and abs(period - self.period) / self.period < 0.06:
            # Much the same as before: move towards it, so the pulse does not stumble.
            self.period += (period - self.period) * 0.35
            drift = (following - self.next + self.period / 2) % self.period - self.period / 2
            self.next += drift * 0.35
        else:
            self.period, self.next = period, following
        self.sure = found
        if found >= SURE:
            self.sure_at = self.at

    def bpm(self):
        return round(60.0 / self.period) if self.at is not None and self.keeping(self.at) else 0


def tidy(sent, before):
    kept = dict({"on": False, "strength": 60}, **EFFECTS, **{key: allowed[0] for key, allowed in CHOICES.items()})
    kept.update(before or {})
    for key in ("on",) + tuple(EFFECTS):
        if key in sent:
            kept[key] = sent[key] is True
    for key, allowed in CHOICES.items():
        if key in sent:
            if sent[key] not in allowed or isinstance(sent[key], bool):
                raise ValueError(f"{key}: choose one of {', '.join(map(str, allowed))}.")
            kept[key] = sent[key]
    if "strength" in sent:
        value = sent["strength"]
        if not isinstance(value, int) or isinstance(value, bool) or not 5 <= value <= 100:
            raise ValueError("Give the strength from 5 to 100.")
        kept["strength"] = value
    return kept


class Beat:
    """Listens to OBS only while something wants it: a music overlay that moves is open, or its settings are on screen."""

    def __init__(self, settings, obs, hub, instances, clock=time.monotonic):
        self.settings, self.obs, self.hub, self.instances, self.clock = settings, obs, hub, instances, clock
        self.tracker = Tracker()
        self.stopped = threading.Event()
        self.problem, self.sources, self.level, self.heard, self.watched = "", [], 0.0, -1e9, -1e9
        self.told_quiet = True

    def config(self):
        return dict({"source": "", "offset": 0}, **self.settings.get("beat", {}))

    def save(self, sent):
        kept = self.config()
        if "source" in sent:
            kept["source"] = str(sent["source"])[:200]
            self.tracker.reset()
        if "offset" in sent:
            value = sent["offset"]
            if not isinstance(value, int) or isinstance(value, bool) or not -300 <= value <= 300:
                raise ValueError("Give the timing from -300 to 300 milliseconds.")
            kept["offset"] = value
        self.settings.set("beat", kept)

    def moving(self):
        """The overlays that are set to move and are open somewhere."""
        counts = self.hub.open_counts()
        return [i for i, found in self.instances().items()
                if found.get("overlay") in SUPPORTED and (found.get("beat") or {}).get("on") and counts.get(i)]

    def wanted(self):
        return not self.stopped.is_set() and (self.clock() - self.watched < 6 or bool(self.config()["source"] and self.moving()))

    def hear(self, inputs):
        """One report from OBS of how loud every audio source is."""
        now, config = self.clock(), self.config()
        self.problem = ""                              # hearing from OBS is the end of any earlier trouble reaching it
        self.sources = [str(i.get("inputName", "")) for i in inputs]
        found = next((i for i in inputs if i.get("inputName") == config["source"]), None)
        if not found:
            level = 0.0
        else:
            # Each channel gives its average, its peak and its peak before the volume slider. The peak is the one with edges.
            level = max([c[1] for c in found.get("inputLevelsMul") or [] if len(c) > 1] or [0.0])
        shown, hit = self.tracker.feed(level, now, config["offset"] / 1000.0)
        self.level, self.heard = shown, now
        if shown == 0.0 and self.told_quiet:
            return
        self.told_quiet = shown == 0.0
        message = {"t": "beat", "l": round(shown, 3), "h": hit, "b": self.tracker.bpm()}
        for ident in self.moving():
            self.hub.tell(message, instance=ident)

    def status(self, watching=True):
        if watching:
            self.watched = self.clock()
        listening = self.clock() - self.heard < 2
        return dict(self.config(), sources=self.sources, listening=listening, level=round(self.level, 3) if listening else 0,
                    bpm=self.tracker.bpm() if listening else 0, problem=self.problem)

    def run(self):
        while not self.stopped.wait(0.5):
            if not self.wanted():
                continue
            try:
                self.obs.listen(self.hear, self.wanted)
                self.problem = ""
            except ValueError as error:
                self.problem = str(error)
                self.stopped.wait(4)
            except Exception as error:                  # one odd report from OBS must not end the listening for good
                self.problem = f"Listening to OBS went wrong: {error}"
                self.stopped.wait(4)

    def start(self):
        threading.Thread(target=self.run, daemon=True).start()
