"""Holds a natural voice in memory and turns words into sound with it, so that the voice is loaded once and not again for
every message. It is a program of its own, which the app talks to a line at a time, so that if the engine ever fails it
takes nothing else with it.

It is given the engine's library, and then reads one request on each line, as JSON, and answers each with one line:
    in   {"model", "voices", "tokens", "data_dir", "lexicon", "threads", "words", "sid", "speed", "out"}
    out  {"ok": true} or {"ok": false, "problem": "..."}
With no words it only loads the voice. The layouts below follow the engine's own c-api.h for the version the app uses."""
import array
import ctypes
import json
import os
import sys
import wave
from ctypes import POINTER, Structure, c_char_p, c_float, c_int32, c_void_p
from pathlib import Path


def texts(*names):
    return [(name, c_char_p) for name in names]


def numbers(*names):
    return [(name, c_float) for name in names]


class Vits(Structure):
    _fields_ = texts("model", "lexicon", "tokens", "data_dir") + numbers("noise_scale", "noise_scale_w", "length_scale") + texts("dict_dir")


class Matcha(Structure):
    _fields_ = texts("acoustic_model", "vocoder", "lexicon", "tokens", "data_dir") + numbers("noise_scale", "length_scale") + texts("dict_dir")


class Kokoro(Structure):
    _fields_ = texts("model", "voices", "tokens", "data_dir") + numbers("length_scale") + texts("dict_dir", "lexicon", "lang")


class Kitten(Structure):
    _fields_ = texts("model", "voices", "tokens", "data_dir") + numbers("length_scale")


class Zipvoice(Structure):
    _fields_ = texts("tokens", "encoder", "decoder", "vocoder", "data_dir", "lexicon") + numbers("feat_scale", "t_shift", "target_rms", "guidance_scale")


class Pocket(Structure):
    _fields_ = texts("lm_flow", "lm_main", "encoder", "decoder", "text_conditioner", "vocab_json", "token_scores_json") + [("voice_embedding_cache_capacity", c_int32)]


class Supertonic(Structure):
    _fields_ = texts("duration_predictor", "text_encoder", "vector_estimator", "vocoder", "tts_json", "unicode_indexer", "voice_style")


class Model(Structure):
    _fields_ = [("vits", Vits), ("num_threads", c_int32), ("debug", c_int32), ("provider", c_char_p), ("matcha", Matcha), ("kokoro", Kokoro),
                ("kitten", Kitten), ("zipvoice", Zipvoice), ("pocket", Pocket), ("supertonic", Supertonic)]


class Config(Structure):
    _fields_ = [("model", Model), ("rule_fsts", c_char_p), ("max_num_sentences", c_int32), ("rule_fars", c_char_p), ("silence_scale", c_float)]


class Audio(Structure):
    _fields_ = [("samples", POINTER(c_float)), ("n", c_int32), ("sample_rate", c_int32)]


def load(library):
    """The engine's library, ready to be called. Its own companions are beside it."""
    library = Path(library)
    if os.name == "nt":
        os.add_dll_directory(str(library.parent))
    else:
        for beside in sorted(library.parent.glob("libonnxruntime*")):
            ctypes.CDLL(str(beside), mode=ctypes.RTLD_GLOBAL)
    engine = ctypes.CDLL(str(library))
    engine.SherpaOnnxCreateOfflineTts.restype = c_void_p
    engine.SherpaOnnxCreateOfflineTts.argtypes = [POINTER(Config)]
    engine.SherpaOnnxDestroyOfflineTts.argtypes = [c_void_p]
    engine.SherpaOnnxOfflineTtsGenerate.restype = POINTER(Audio)
    engine.SherpaOnnxOfflineTtsGenerate.argtypes = [c_void_p, c_char_p, c_int32, c_float]
    engine.SherpaOnnxDestroyOfflineTtsGeneratedAudio.argtypes = [POINTER(Audio)]
    return engine


class Voice:
    def __init__(self, engine):
        self.engine, self.handle, self.made_of = engine, None, None

    def ready(self, asked):
        """Loads the voice asked for, unless it is the one already held."""
        made_of = tuple(str(asked[key]) for key in ("model", "voices", "tokens", "data_dir", "lexicon", "threads"))
        if self.handle and made_of == self.made_of:
            return
        if self.handle:
            self.engine.SherpaOnnxDestroyOfflineTts(self.handle)
            self.handle = None
        config = Config()                                     # everything not set here stays empty
        kokoro = config.model.kokoro
        kokoro.model, kokoro.voices, kokoro.tokens, kokoro.data_dir, kokoro.lexicon = (part.encode("utf-8") for part in made_of[:5])
        kokoro.length_scale = 1.0
        config.model.num_threads, config.model.provider = int(asked["threads"]), b"cpu"
        config.max_num_sentences, config.silence_scale = 1, 0.2
        handle = self.engine.SherpaOnnxCreateOfflineTts(ctypes.byref(config))
        if not handle:
            raise OSError("The voice could not be loaded.")
        self.handle, self.made_of = handle, made_of

    def say(self, asked):
        found = self.engine.SherpaOnnxOfflineTtsGenerate(self.handle, asked["words"].encode("utf-8"), int(asked["sid"]), float(asked["speed"]))
        if not found:
            raise OSError("Nothing was made of those words.")
        try:
            audio = found.contents
            samples = array.array("h", (max(-32767, min(32767, int(audio.samples[i] * 32767))) for i in range(audio.n)))
            if not samples:
                raise OSError("Nothing was made of those words.")
            if sys.byteorder == "big":
                samples.byteswap()
            with wave.open(asked["out"], "wb") as sound:
                sound.setnchannels(1)
                sound.setsampwidth(2)
                sound.setframerate(audio.sample_rate)
                sound.writeframes(samples.tobytes())
        finally:
            self.engine.SherpaOnnxDestroyOfflineTtsGeneratedAudio(found)


def serve(voice, lines, answers):
    for line in lines:
        try:
            asked = json.loads(line)
            voice.ready(asked)
            if asked.get("words"):
                voice.say(asked)
            answer = {"ok": True}
        except (OSError, ValueError, KeyError, TypeError) as error:
            answer = {"ok": False, "problem": str(error)[:200]}
        answers.write(json.dumps(answer) + "\n")
        answers.flush()


def main(arguments):
    # The engine talks on the usual output, which here is for answers, so it is moved out of the way first.
    answers = os.fdopen(os.dup(1), "w", encoding="utf-8")
    os.dup2(2, 1)
    serve(Voice(load(arguments[0])), sys.stdin, answers)


if __name__ == "__main__":
    main(sys.argv[1:])
