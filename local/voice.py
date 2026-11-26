import tempfile
import espeakng_loader
import json
import re
import sys
from pathlib import Path

import numpy as np
import soundfile as sf
from kokoro_onnx import Kokoro
from kokoro_onnx.config import EspeakConfig

# The native eSpeak loader truncates long data paths. Keep its directory name short.
short_data = tempfile.TemporaryDirectory()
for entry in Path(espeakng_loader.get_data_path()).iterdir():
    (Path(short_data.name)/entry.name).symlink_to(entry, target_is_directory=entry.is_dir())
models = Path(__file__).resolve().parents[1] / "models"
if not all((models / name).is_file() for name in ("kokoro.onnx", "voices.bin")):
    sys.exit("Install the local voice model with npm run setup:voice, then generate this scene again.")
settings = json.load(sys.stdin)
script = settings["script"].strip()
if not script:
    sys.exit("Enter a scene script first.")
voice = Kokoro(str(models/"kokoro.onnx"), str(models/"voices.bin"), espeak_config=EspeakConfig(data_path=short_data.name))
speed = float(settings.get("speed", 1))
if not .65 <= speed <= 1.5:
    sys.exit("Voice speed must be between 0.65 and 1.5.")
infer = voice.sess.run
voice.sess.run = lambda names, inputs, *a, **kw: infer(
    names, dict(inputs, speed=np.array([speed], np.float32)), *a, **kw)
lines = [s.strip() for s in script.splitlines() if s.strip()]
parsed = [re.fullmatch(r"(\d+(?:\.\d+)?)s\s+(.+)", s) for s in lines]
if any(parsed) and not all(parsed):
    sys.exit("For timed narration, give every line a start time such as 2.50s.")
cues = [(float(m[1]), m[2]) for m in parsed] if all(parsed) else [(0, script)]
parts = []
end = 0
for at, text in cues:
    start = round(at * 24000)
    if start > 24000*3600:
        sys.exit("A narration cue exceeds one hour.")
    wave, sr = voice.create(text, voice=settings.get("voice", "af_heart"), speed=speed, lang="en-us")
    wave = np.ravel(wave)
    active = np.flatnonzero(np.abs(wave) > .004)
    if len(active):
        wave = wave[max(0, active[0]-160):active[-1]+1000]
    if start < end:
        sys.exit(f"The preceding line runs {(end-start)/24000:.2f}s into the cue at {at:.2f}s. Move the cue or increase voice speed.")
    parts.extend([np.zeros(start-end, np.float32), wave])
    end = start + len(wave)
sf.write(sys.argv[1], np.concatenate(parts), 24000)
