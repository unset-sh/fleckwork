"""Download the models and the font once, and check their hashes."""

import hashlib
import os
import urllib.request
from pathlib import Path

CACHE = Path(
    os.environ.get("PORTRAIT_MODELS", Path.home() / ".cache/fleckwork/portraits")
)
_MEDIAPIPE = "https://storage.googleapis.com/mediapipe-models"
FILES = {
    "face_landmarker.task": (
        f"{_MEDIAPIPE}/face_landmarker/face_landmarker/float16/1/face_landmarker.task",
        "64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff",
    ),
    "selfie_multiclass_256x256.tflite": (
        f"{_MEDIAPIPE}/image_segmenter/selfie_multiclass_256x256/float32/1/selfie_multiclass_256x256.tflite",
        "c6748b1253a99067ef71f7e26ca71096cd449baefa8f101900ea23016507e0e0",
    ),
    "magic_touch.tflite": (
        f"{_MEDIAPIPE}/interactive_segmenter/magic_touch/float32/1/magic_touch.tflite",
        "e24338a717c1b7ad8d159666677ef400babb7f33b8ad60c4d96db4ecf694cd25",
    ),
    "JuliaMono-Regular.ttf": (
        "https://raw.githubusercontent.com/cormullion/juliamono/master/JuliaMono-Regular.ttf",
        "e93e9eb1084100092412594339f026857b2b8874586718e5d5934319d9db4cd9",
    ),
}


def _valid(path, digest):
    return path.is_file() and hashlib.sha256(path.read_bytes()).hexdigest() == digest


def path(name):
    file = CACHE / name
    if not file.is_file():
        raise SystemExit(f"{file} is missing. Run draw.py --models first.")
    return str(file)


def download():
    CACHE.mkdir(parents=True, exist_ok=True)
    for name, (url, digest) in FILES.items():
        file = CACHE / name
        if _valid(file, digest):
            continue
        part = file.with_name(f"{name}.part")
        with urllib.request.urlopen(url, timeout=120) as response:
            part.write_bytes(response.read())
        if not _valid(part, digest):
            part.unlink()
            raise SystemExit(f"{name} does not match its expected hash")
        part.replace(file)
