"""Talking to OBS through the WebSocket server built into it (Tools, WebSocket Server Settings): to add overlays as browser
sources without any copying and pasting, and to change scene. Each job opens a connection, does it and closes, so there is
nothing to keep alive and nothing to go wrong while OBS is shut."""
import base64
import hashlib
import json
import re
import threading

import ws

ADDRESS = "ws://127.0.0.1:4455"


def answer(password, challenge, salt):
    """The proof of the password that OBS asks for, without the password being sent."""
    secret = base64.b64encode(hashlib.sha256((password + salt).encode()).digest()).decode()
    return base64.b64encode(hashlib.sha256((secret + challenge).encode()).digest()).decode()


class ObsError(ValueError):
    pass


class Session:
    def __init__(self, socket):
        self.socket, self.asked = socket, 0

    def read(self, op):
        while True:
            message = json.loads(self.socket.recv())
            if message.get("op") == op:
                return message.get("d") or {}

    def ask(self, kind, data=None):
        self.asked += 1
        ident = str(self.asked)
        self.socket.send(json.dumps({"op": 6, "d": {"requestType": kind, "requestId": ident, "requestData": data or {}}}))
        while True:
            reply = self.read(7)
            if reply.get("requestId") == ident:
                status = reply.get("requestStatus") or {}
                if not status.get("result"):
                    raise ObsError(f"OBS would not do that. {status.get('comment') or status.get('code')}")
                return reply.get("responseData") or {}

    def batch(self, requests):
        """Several requests that take effect in the same frame of video, so two sources that move together stay together."""
        self.asked += 1
        ident = str(self.asked)
        self.socket.send(json.dumps({"op": 8, "d": {"requestId": ident, "haltOnFailure": False, "executionType": 1,
                                                    "requests": [{"requestType": kind, "requestData": data} for kind, data in requests]}}))
        while True:
            reply = self.read(9)
            if reply.get("requestId") == ident:
                for result in reply.get("results") or []:
                    status = result.get("requestStatus") or {}
                    if not status.get("result"):
                        raise ObsError(f"OBS would not do that. {status.get('comment') or status.get('code')}")
                return


class Obs:
    def __init__(self, settings, logins, connect=ws.connect):
        self.settings, self.logins, self.connect = settings, logins, connect
        self.lock = threading.Lock()

    def address(self):
        return self.settings.get("obs", {}).get("address") or ADDRESS

    def save(self, address, password=None):
        address = str(address or ADDRESS).strip()
        # Only this computer: OBS runs beside the app, and the password is no business of anything further off.
        if not re.match(r"^ws://(127\.0\.0\.1|localhost)(:\d{1,5})?/?$", address):
            raise ObsError("The address is OBS on this computer, such as ws://127.0.0.1:4455.")
        self.settings.set("obs", {"address": address})
        if password is not None:
            self.logins.set("obs", {"password": str(password)} if password else None)

    def listen(self, on_levels, keep):
        """Hear how loud every audio source is, as OBS reports it, for as long as `keep` says. A connection of its own, so
        that adding a source or changing scene never waits on it."""
        socket = None
        try:
            socket = self.connect(self.address(), timeout=5)
            socket.settimeout(5)
            self.hello(socket, Session(socket), 1 << 16)            # only the audio levels
            while keep():
                message = json.loads(socket.recv())
                data = message.get("d") or {}
                if message.get("op") == 5 and data.get("eventType") == "InputVolumeMeters":
                    on_levels((data.get("eventData") or {}).get("inputs") or [])
        except ws.Closed as error:
            if error.code == 4009:
                raise ObsError("OBS did not accept the password.") from None
            raise ObsError("OBS hung up. Check its WebSocket server is enabled, and the password.") from None
        except (OSError, ValueError, KeyError, TypeError) as error:
            if isinstance(error, ObsError):
                raise
            raise ObsError("OBS could not be reached. Open it, and enable Tools, WebSocket Server Settings.") from None
        finally:
            if socket:
                socket.close()

    def hello(self, socket, session, events=0):
        """Say who is calling, and what is to be sent without being asked for."""
        asked = session.read(0)
        identify = {"rpcVersion": 1, "eventSubscriptions": events}
        if asked.get("authentication"):
            password = self.logins.get("obs", {}).get("password", "")
            if not password:
                raise ObsError("OBS asks for its WebSocket password. Copy it from Tools, WebSocket Server Settings.")
            identify["authentication"] = answer(password, asked["authentication"]["challenge"], asked["authentication"]["salt"])
        socket.send(json.dumps({"op": 1, "d": identify}))
        session.read(2)

    def run(self, work):
        """Do something with a connection to OBS, and close it."""
        with self.lock:
            socket = None
            try:
                socket = self.connect(self.address(), timeout=5)
                socket.settimeout(8)
                session = Session(socket)
                self.hello(socket, session)
                return work(session)
            except ws.Closed as error:
                if error.code == 4009:
                    raise ObsError("OBS did not accept the password.") from None
                raise ObsError("OBS hung up. Check its WebSocket server is enabled, and the password.") from None
            except (OSError, ValueError, KeyError) as error:
                if isinstance(error, ObsError):
                    raise
                raise ObsError("OBS could not be reached. Open it, and enable Tools, WebSocket Server Settings.") from None
            finally:
                if socket:
                    socket.close()

    def look(self):
        def work(obs):
            scenes = obs.ask("GetSceneList")
            video = obs.ask("GetVideoSettings")
            inputs = obs.ask("GetInputList", {"inputKind": "browser_source"}).get("inputs") or []
            addresses = []
            for item in inputs:
                found = obs.ask("GetInputSettings", {"inputName": item["inputName"]}).get("inputSettings") or {}
                addresses.append(str(found.get("url", "")))
            # OBS lists its scenes from the bottom of its list up.
            return {"scenes": [s["sceneName"] for s in scenes.get("scenes", [])][::-1],
                    "current": scenes.get("currentProgramSceneName", ""), "addresses": addresses,
                    "width": video.get("baseWidth", 1920), "height": video.get("baseHeight", 1080)}
        return self.run(work)

    def add_source(self, scene, name, url, width, height):
        """A browser source for an overlay. One already in OBS by that name is pointed at the address, and put in this scene
        too if it is not there, as the very same source, so that it runs once however many scenes show it."""
        for value in (width, height):
            if not isinstance(value, int) or not 50 <= value <= 7680:
                raise ObsError("Give the source a width and height in pixels.")
        settings = {"url": url, "width": width, "height": height, "reroute_audio": True, "shutdown": False}

        def work(obs):
            names = [i["inputName"] for i in obs.ask("GetInputList").get("inputs") or []]
            if name in names:
                obs.ask("SetInputSettings", {"inputName": name, "inputSettings": settings, "overlay": True})
                shown = obs.ask("GetSceneItemList", {"sceneName": scene}).get("sceneItems") or []
                if any(item.get("sourceName") == name for item in shown):
                    return f"{name} was already in {scene}, so it was pointed here and given that size."
                obs.ask("CreateSceneItem", {"sceneName": scene, "sourceName": name})
                return f"Put the same {name} source in {scene} too, so it still runs once."
            obs.ask("CreateInput", {"sceneName": scene, "inputName": name, "inputKind": "browser_source",
                                    "inputSettings": settings})
            return f"Added {name} to {scene}."
        return self.run(work)

    def switch(self, scene):
        """Change to a scene. Returns the one that was showing."""
        def work(obs):
            before = obs.ask("GetCurrentProgramScene").get("currentProgramSceneName", "")
            obs.ask("SetCurrentProgramScene", {"sceneName": scene})
            return before
        return self.run(work)
