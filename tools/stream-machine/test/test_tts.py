"""Text to speech, with a stand-in for the engine: nothing is downloaded and no voice is run."""
import array
import hashlib
import io
import shutil
import struct
import sys
import tarfile
import tempfile
import unittest
import wave
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import blocklist
import naturalvoice
import pronouns
import speech
import store


def tone(seconds=1):
    out = io.BytesIO()
    with wave.open(out, "wb") as sound:
        sound.setnchannels(1), sound.setsampwidth(2), sound.setframerate(8000), sound.writeframes(struct.pack("<h", 0) * 8000 * seconds)
    return out.getvalue()


def packed(files):
    out = io.BytesIO()
    with tarfile.open(fileobj=out, mode="w:bz2") as archive:
        for name, data in files.items():
            info = tarfile.TarInfo(name)
            info.size = len(data)
            archive.addfile(info, io.BytesIO(data))
    return out.getvalue()


# Every voice's numbers are its own place, so a mix can be checked.
VOICES = b"".join(array.array("f", [float(n)]).tobytes() * naturalvoice.STYLE for n in range(54))
ENGINE = packed({"engine/bin/sherpa-onnx-offline-tts": b"stand-in"})
MODEL = packed({"kokoro/model.int8.onnx": b"m", "kokoro/voices.bin": VOICES, "kokoro/tokens.txt": b"t"})


class Voices(unittest.TestCase):
    def setUp(self):
        self.folder = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.folder, True)
        self.ran = []

        def run(line, **kw):
            self.ran.append((line, kw))
            out = next(a.split("=", 1)[1] for a in line if a.startswith("--output-filename="))
            Path(out).write_bytes(tone(2))
            return type("Done", (), {"returncode": 0, "stderr": b""})()

        def fetch(url, to, size, digest, progress):
            data = ENGINE if "tts-models" not in url else MODEL
            to.write_bytes(data)
            progress(len(data))
        self.natural = naturalvoice.Natural(self.folder / "voices", run=run, fetch=fetch, which=lambda: ("linux", "x64"))
        self.addCleanup(self.natural.rest)
        self.speech = speech.Speech(store.Data(self.folder / "data").settings, find=lambda: None, natural=self.natural)

    def test_they_are_downloaded_only_when_asked_and_can_be_removed(self):
        self.assertFalse(self.speech.can())
        self.assertEqual(self.speech.status()["natural"]["offered"], {"small": 161, "full": 378})
        self.natural.install("small", background=False)
        self.assertEqual((self.natural.status()["installed"], self.natural.status()["problem"], self.speech.can()), ("small", "", True))
        self.natural.remove()
        self.assertFalse(self.speech.can())
        with self.assertRaises(ValueError):
            self.natural.install("enormous")

    def test_a_download_that_is_not_the_expected_file_is_thrown_away(self):
        self.natural.fetch = naturalvoice.fetch
        to = self.folder / "got"
        source = self.folder / "source"
        source.write_bytes(b"not what was promised")
        with self.assertRaises(ValueError):
            naturalvoice.fetch(source.as_uri(), to, source.stat().st_size, hashlib.sha256(b"something else").hexdigest(), lambda n: None)
        naturalvoice.fetch(source.as_uri(), to, source.stat().st_size, hashlib.sha256(source.read_bytes()).hexdigest(), lambda n: None)
        for path, size, digest in list(naturalvoice.ENGINES.values()) + [m[:3] for m in naturalvoice.MODELS.values()]:
            self.assertEqual(len(digest), 64, path)

    def test_nothing_in_a_download_can_land_outside_its_folder(self):
        archive = self.folder / "bad.tar.bz2"
        archive.write_bytes(packed({"../escaped": b"x"}))
        with self.assertRaises(ValueError):
            naturalvoice.unpack(archive, self.folder / "into")
        self.assertFalse((self.folder / "escaped").exists())

    def test_viewers_choose_a_voice_and_it_reads_them(self):
        self.natural.install("small", background=False)
        self.assertIn("goes with your pronouns", self.speech.command("voice", "Ann"))
        self.assertIn("femme voice", self.speech.command("voice femme", "Ann"))
        self.assertEqual((self.speech.kind_for("ann"), self.speech.kind_for("Bo")), ("femme", "neutral"))
        self.assertIsNone(self.speech.command("hello there", "Ann"), "left for a command of the streamer's own")
        self.speech.save({"choose": False})
        self.assertEqual((self.speech.command("voice masc", "Ann"), self.speech.kind_for("Ann")), ("", "neutral"))
        self.speech.save({"choose": True})
        self.speech.command("voice default", "Ann")
        self.assertEqual(self.speech.kind_for("Ann"), "neutral")

    def test_the_blocked_words_start_filled_in_and_match_whole_words_only(self):
        blocked = self.speech.config()["blocked"]
        self.assertEqual(blocked, blocklist.WORDS)
        for word in blocked.split(", "):
            for typed in (word, word.upper() + "!", "well " + word + " then", "".join(c * 3 for c in word), " ".join(word.replace(" ", ""))):
                self.assertEqual(speech.readable(typed, blocked), "", word[:1] + "..." + str(len(word)))
        for fine in ("Scunthorpe is lovely", "a grape and a raccoon", "flying to Niger", "do not snigger", "spicy food", "here's pic of my cat", "my therapist",
                     "check my pedometer", "fire retardant", "the analyst had a cocktail", "queer and gay and proud", "they/them", "Dickens is on the telly"):
            self.assertEqual(speech.readable(fine, blocked), fine)
        self.speech.save({"blocked": "pineapple"})
        self.assertEqual([speech.readable(t, self.speech.config()["blocked"]) for t in ("p1neapple", "pineapples", "an apple")], ["", "", "an apple"])

    def test_who_it_is_from_is_said_first_only_if_wanted_and_names_are_never_lost(self):
        for name, said in (("journeyingjordan", "journeyingjordan"), ("Alex123", "Alex 123"), ("mossy_Frog", "mossy Frog"), ("CoolGuy99", "Cool Guy 99"), ("a.tv", "a.tv")):
            self.assertEqual(self.speech.line(name, "hi there"), said + " says: hi there")
        self.speech.save({"blocked": "rude"})
        self.assertEqual(self.speech.line("rude_one", "hi"), "Someone says: hi")
        self.speech.save({"says": False})
        self.assertEqual((self.speech.line("Alex123", "hi there"), self.speech.line("Alex123", "so rude")), ("hi there", ""))

    def test_voices_with_the_old_engine_ask_for_an_update_without_fetching_the_voices_again(self):
        self.natural.install("small", background=False)
        ready = self.folder / "voices" / "ready.json"
        ready.write_text(ready.read_text().replace(naturalvoice.ENGINE, "2.0.3"))
        found = self.natural.status()
        self.assertEqual((found["installed"], found["outdated"], self.speech.neural()), ("", "small", False))
        asked, fetch = [], self.natural.fetch
        self.natural.fetch = lambda url, *rest: asked.append(url) or fetch(url, *rest)
        self.natural.install("small", background=False)
        self.assertEqual((len(asked), "tts-models" in asked[0], self.natural.status()["installed"], self.natural.status()["outdated"]), (1, False, "small", ""))

    def test_pronouns_choose_the_voice_unless_the_viewer_has(self):
        for held, kind in ((("sheher", None), "femme"), (("sheher", "theythem"), "femme"), (("theythem", "sheher"), "femme"), (("hehim", None), "masc"),
                           (("theythem", "hehim"), "masc"), (("hehim", "sheher"), "neutral"), (("theythem", None), "neutral"), (("any", None), "neutral")):
            self.assertEqual(pronouns.voice({"pronoun_id": held[0], "alt_pronoun_id": held[1]}), kind, held)
        asked, now = [], [0]
        answers = {"ann": {"pronoun_id": "sheher"}, "bo": {"pronoun_id": "hehim"}, "cy": {}, "ren": {"pronoun_id": "sheher"}}

        def get(login):
            asked.append(login)
            return answers.get(login)
        self.speech.pronouns = pronouns.Pronouns(get=get, clock=lambda: now[0])
        self.assertEqual([self.speech.kind_for(n) for n in ("Ann", "Bo", "Cy")], ["femme", "masc", "neutral"])
        self.speech.save({"voice": "masc"})
        self.assertEqual((self.speech.kind_for("Cy"), self.speech.kind_for("Unreachable")), ("neutral", "masc"))
        self.speech.met("\u30ec\u30f3", "ren")
        self.assertEqual(self.speech.kind_for("\u30ec\u30f3"), "femme", "a name in another script is looked up by its login")
        del asked[:]
        self.speech.kind_for("Ann")
        self.assertEqual(asked, [], "kept for five minutes")
        now[0] = 301
        self.speech.kind_for("Ann")
        self.assertEqual(asked, ["ann"])
        self.speech.command("voice neutral", "Ann")
        self.assertEqual(self.speech.kind_for("Ann"), "neutral")
        self.speech.command("voice default", "Ann")
        self.speech.save({"pronouns": False})
        self.assertEqual(self.speech.kind_for("Ann"), "masc")

    def test_nobody_is_looked_up_until_their_message_is_made_by_a_natural_voice(self):
        asked = []
        self.speech.pronouns = pronouns.Pronouns(get=lambda login: asked.append(login) or {"pronoun_id": "hehim"})
        self.speech.find = lambda: ("espeak", "x")
        self.speech.run = self.natural.run
        url = self.speech.offer("hi", speaker="Bo")
        self.assertEqual(asked, [])
        self.speech.make = lambda words, kind: kind.encode()
        self.assertEqual(self.speech.sound(url.rsplit("/", 1)[1]), b"neutral")
        self.assertEqual(asked, [], "the computer's own voice has no kinds")

    def test_it_runs_on_few_cores_with_the_voice_asked_for(self):
        self.natural.install("small", background=False)
        for kind, place in (("femme", 3), ("masc", 16), ("neutral", naturalvoice.SPARE)):
            del self.ran[:]
            self.speech.make("--help is what they typed", kind)
            line = self.ran[0][0]
            self.assertIn(f"--sid={place}", line)
            self.assertIn("--num-threads=" + str(min(2, __import__("os").cpu_count())), line)
            self.assertEqual(line[-1], "help is what they typed", "words are never taken for an option")
            self.assertNotIn("shell", self.ran[0][1])
            self.assertFalse([a for a in line if "cuda" in a or "gpu" in a])

    def test_the_voice_is_loaded_once_and_held_by_a_helper(self):
        self.natural.install("small", background=False)
        (self.folder / "voices" / "engine" / "lib").mkdir(parents=True)
        (self.folder / "voices" / "engine" / "lib" / "libsherpa-onnx-c-api.so").write_bytes(b"stand-in")
        started, asked, closed = [], [], []

        class Helper:
            def __init__(self, library):
                started.append(library.name)

            def ask(self, request):
                asked.append(request)
                if request["words"]:
                    Path(request["out"]).write_bytes(tone())

            def close(self):
                closed.append(True)
        self.natural.start_helper = Helper
        self.speech.warm()
        for kind in ("femme", "masc", "neutral"):
            self.speech.make("hello", kind)
        self.assertEqual((len(started), len(self.ran), [r["words"] for r in asked]), (1, 0, ["", "hello", "hello", "hello"]))
        self.assertEqual(len({(r["model"], r["voices"], r["lexicon"]) for r in asked}), 1, "changing voice loads nothing new")
        self.natural.rest()
        self.assertEqual(closed, [True])

    def test_a_helper_that_fails_never_costs_the_message(self):
        self.natural.install("small", background=False)
        (self.folder / "voices" / "engine" / "lib").mkdir(parents=True)
        (self.folder / "voices" / "engine" / "lib" / "libsherpa-onnx-c-api.so").write_bytes(b"stand-in")
        tries = []

        class Broken:
            def __init__(self, library):
                tries.append(1)

            def ask(self, request):
                raise OSError("it stopped")

            def close(self):
                pass
        self.natural.start_helper = Broken
        self.speech.make("hello", "femme")
        self.speech.make("again", "femme")
        self.assertEqual((len(tries), [line[0][-1] for line in self.ran]), (1, ["hello", "again"]))

    def test_the_helper_speaks_one_line_at_a_time(self):
        import io as text
        import json

        import voice_worker
        made = []

        class Engine:
            def SherpaOnnxCreateOfflineTts(self, config):
                made.append(config._obj.model.kokoro.voices)
                return 1

            def SherpaOnnxDestroyOfflineTts(self, handle):
                made.append("gone")

            def SherpaOnnxOfflineTtsGenerate(self, handle, words, sid, speed):
                samples = (voice_worker.c_float * 4)(0.0, 0.5, -0.5, 2.0)
                audio = voice_worker.Audio(samples, 4, 8000)
                return voice_worker.ctypes.pointer(audio)

            def SherpaOnnxDestroyOfflineTtsGeneratedAudio(self, found):
                pass
        asked = {"model": "m", "voices": "v1", "tokens": "t", "data_dir": "d", "lexicon": "l", "threads": 2, "words": "hi", "sid": 3, "speed": 1.0, "out": str(self.folder / "o.wav")}
        answers = text.StringIO()
        voice_worker.serve(voice_worker.Voice(Engine()), [json.dumps(asked), json.dumps(asked), json.dumps(dict(asked, voices="v2", words="")), "not json"], answers)
        self.assertEqual([json.loads(line)["ok"] for line in answers.getvalue().splitlines()], [True, True, True, False])
        self.assertEqual(made, [b"v1", "gone", b"v2"])
        with wave.open(asked["out"]) as sound:
            self.assertEqual((sound.getnframes(), sound.getframerate()), (4, 8000))

    def test_neutral_is_mixed_from_the_two_chosen(self):
        self.natural.install("small", background=False)
        place, voices, _ = self.natural.choose("neutral", {"femme": "af_heart", "masc": "am_michael", "blend": 25})
        numbers = array.array("f")
        numbers.frombytes(voices.read_bytes())
        self.assertAlmostEqual(numbers[place * naturalvoice.STYLE], 3 * 0.25 + 16 * 0.75, places=4)
        self.assertEqual(numbers[3 * naturalvoice.STYLE], 3.0)

    def test_one_message_is_made_once_and_timed(self):
        self.natural.install("small", background=False)
        found = self.speech.timed("hello", "masc")
        self.assertEqual((found["lasts"], found["url"]), (2.0, self.speech.offer("hello", kind="masc")))
        self.speech.sound(found["url"].rsplit("/", 1)[1])
        self.assertEqual(len(self.ran), 1)


if __name__ == "__main__":
    unittest.main()
