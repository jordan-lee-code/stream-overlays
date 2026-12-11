"""Spotify pauses while something with a sound of its own plays on stream, such as a walk-on or a bit alert, and carries on
afterwards.

Whatever plays says when it starts and stops, and says so again while it goes on, so that a source closed part way through
cannot leave the music off for the rest of the stream. Only music that was playing is paused, and only what was paused here
is started again."""
import threading
import time

PLAYER = "https://api.spotify.com/v1/me/player"
# kind -> whether it pauses the music unless the streamer says otherwise. Command sounds are over in a moment, and music that
# stops and starts for each one is worse than music playing under them.
KINDS = {"walkons": True, "bitalerts": True, "redeems": True, "alerts": True, "commands": False}
QUIET_FOR = 1.0          # nothing playing for this long before the music returns, so one after another does not flutter
GONE_AFTER = 12          # a player not heard from for this long has gone
MOST = 40


class Ducking:
    def __init__(self, settings, spotify, clock=time.monotonic, faded=lambda action: False):
        self.settings, self.spotify, self.clock = settings, spotify, clock
        self.faded = faded                # does a pause or a play with a fade, when the song bot is there to
        self.lock, self.wake, self.stopped = threading.Lock(), threading.Event(), threading.Event()
        self.playing = {}                 # who -> when they last said so
        self.held = False                 # the music was paused here
        self.looked = False               # it has been dealt with for what is playing now
        self.last = -1e9                  # when something last finished
        self.problem = ""
        self.thread = None

    def config(self):
        found = self.settings.get("ducking", {})
        return {key: found.get(key, usual) is True for key, usual in KINDS.items()}

    def save(self, sent):
        kept = self.config()
        kept.update((key, sent[key] is True) for key in KINDS if key in sent)
        self.settings.set("ducking", kept)

    def status(self):
        return dict(self.config(), problem=self.problem)

    def say(self, who, kind, on):
        """Something has started, is still going, or has stopped."""
        who = str(who)[:40]
        with self.lock:
            if on and self.config().get(kind) and (who in self.playing or len(self.playing) < MOST):
                self.playing[who] = self.clock()
            elif not on and self.playing.pop(who, None) is not None:
                self.last = self.clock()
            if self.playing and self.thread is None:
                self.thread = threading.Thread(target=self.work, daemon=True)
                self.thread.start()
        self.wake.set()

    def work(self):
        while not self.stopped.is_set():
            self.wake.wait(0.25)
            self.wake.clear()
            self.step()

    def step(self):
        now = self.clock()
        with self.lock:
            for who in [w for w, at in self.playing.items() if now - at > GONE_AFTER]:
                del self.playing[who]
                self.last = now
            going, quiet = bool(self.playing), now - self.last
        if going and not self.looked:
            self.looked = True
            self.pause()
        elif not going and quiet >= QUIET_FOR:
            self.looked = False
            if self.held:
                self.resume()

    def ask(self, path, method="GET"):
        return self.spotify().api(PLAYER + path, method=method)

    def press(self, action):
        if not self.faded(action):
            self.ask("/" + action, "PUT")

    def pause(self):
        if self.held:
            return
        try:
            if (self.ask("/currently-playing") or {}).get("is_playing") is True:
                self.press("pause")
                self.held = True
            self.problem = ""
        except ValueError:
            self.problem = ""                                  # Spotify is not connected, so there is no music to pause
        except (SystemExit, Exception) as error:
            self.problem = f"Spotify could not be paused. It needs Premium, and a device that is playing. {error}"[:300]

    def resume(self):
        self.held = False
        try:
            if (self.ask("/currently-playing") or {}).get("is_playing") is not True:
                self.press("play")
        except (SystemExit, Exception) as error:
            self.problem = f"Spotify could not be started again. {error}"[:300]

    def close(self):
        self.stopped.set()
        self.wake.set()
        if self.held:
            self.resume()
