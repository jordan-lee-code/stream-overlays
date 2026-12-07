"""The stream teams your channel is in, and who is in them, so that a teammate can be shouted out as they arrive."""
import threading
import time

from twitch import TwitchError

FRESH = 600          # seconds a team's list is used for before Twitch is asked again
AGAIN = 60           # seconds before asking again after Twitch would not say


class Teams:
    def __init__(self, account, clock=time.time):
        self.account, self.clock = account, clock
        self.lock = threading.RLock()
        self.found = []                  # [{"name", "display", "logins"}]
        self.of, self.next = "", 0       # whose teams those are, and when to ask again
        self.problem = ""

    def stale(self):
        return self.of != self.account.saved().get("user_id", "") or self.clock() >= self.next

    def refresh(self):
        """The teams as they are, asking Twitch when what is held is old. What is held is kept if Twitch will not say."""
        with self.lock:
            if not self.stale():
                return self.found
            me = self.account.saved().get("user_id", "")
            if me != self.of:
                self.of, self.found, self.problem = me, [], ""
            if not me:
                return self.found
            try:
                found = []
                for team in self.account.helix("teams/channel?broadcaster_id=" + me).get("data") or []:
                    whole = (self.account.helix("teams?id=" + str(int(team["id"]))).get("data") or [{}])[0]
                    found.append({"name": str(team.get("team_name", "")).lower(), "display": str(team.get("team_display_name") or team.get("team_name", "")),
                                  "logins": {str(user.get("user_login", "")).lower() for user in whole.get("users") or []}})
            except (TwitchError, KeyError, TypeError, ValueError) as error:
                self.problem = f"Your stream team could not be looked up. {error}"[:300]
                self.next = self.clock() + AGAIN
                return self.found
            self.found, self.problem, self.next = found, "", self.clock() + FRESH
            return self.found

    def held(self, login, skip=()):
        """Whether somebody is a teammate, going by what is already held."""
        return any(login in team["logins"] for team in self.found if team["name"] not in skip)

    def has(self, login, skip=()):
        self.refresh()
        return self.held(login, skip)

    def team_of(self, login, skip=()):
        """The first team of yours somebody is in, leaving out any you have unticked, or None."""
        return next((team for team in self.refresh() if login in team["logins"] and team["name"] not in skip), None)
