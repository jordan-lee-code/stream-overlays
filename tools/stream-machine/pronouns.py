"""Which voice goes with the pronouns a viewer has set at pr.alejo.io: she gives the feminine one, he the masculine one,
and anything else, including both or none at all, the neutral one. Nobody is guessed at from their name.

Asking sends the viewer's Twitch name to that service, so there is a switch for it. Answers are kept for five minutes."""
import json
import re
import threading
import time
import urllib.error
import urllib.request

SERVICE = "https://api.pronouns.alejo.io/v1/users/"
KEPT_FOR = 300
MOST = 2000
LOGIN = re.compile(r"[a-z0-9_]{1,25}")


def voice(found):
    """The kind of voice for what the service holds about somebody."""
    held = {found.get("pronoun_id"), found.get("alt_pronoun_id")} if isinstance(found, dict) else set()
    she, he = "sheher" in held, "hehim" in held
    return "femme" if she and not he else "masc" if he and not she else "neutral"


def get(login):
    """What the service holds, {} when they have set nothing, or None when it could not be asked."""
    request = urllib.request.Request(SERVICE + login, headers={"User-Agent": "StreamMachine"})
    try:
        with urllib.request.urlopen(request, timeout=4) as answer:  # nosec B310  # the one https address above
            return json.loads(answer.read(4096).decode("utf-8"))
    except urllib.error.HTTPError as error:
        return {} if error.code == 404 else None
    except (OSError, ValueError):
        return None


class Pronouns:
    def __init__(self, get=get, clock=time.monotonic):
        self.get, self.clock = get, clock
        self.kept, self.lock = {}, threading.Lock()

    def kind(self, login):
        """femme, masc or neutral for a Twitch login, or None when there is no telling just now."""
        login = str(login or "").lower()
        if not LOGIN.fullmatch(login):
            return None
        with self.lock:
            found = self.kept.get(login)
        if found and self.clock() - found[1] < KEPT_FOR:
            return found[0]
        answer = self.get(login)
        if answer is None:
            return None
        kind = voice(answer)
        with self.lock:
            self.kept[login] = (kind, self.clock())
            while len(self.kept) > MOST:
                self.kept.pop(next(iter(self.kept)))
        return kind
