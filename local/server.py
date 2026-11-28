"""Loopback-only companion for the Studio editor."""
import argparse
import base64
import json
import os
from pathlib import Path
import re
import shutil
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import subprocess
import tempfile
import threading
import time
from urllib.parse import urlsplit
from uuid import uuid4

from chatterbox_model import ready as chatterbox_weights_ready
import imageio_ffmpeg

ROOT = Path(__file__).resolve().parents[1]
CHATTERBOX_PYTHON = ROOT / ".chatterbox-venv/bin/python"
FF = imageio_ffmpeg.get_ffmpeg_exe()
jobs = {}
jobs_lock = threading.Lock()


def run(args, **kw):
    result = subprocess.run(args, stderr=subprocess.PIPE, **kw)
    if result.returncode:
        raise ValueError(result.stderr.decode(errors="replace")[-1800:] or "Media operation failed")
    return result


def ff(args, **kw):
    return run([FF, "-hide_banner", "-loglevel", "error", "-nostdin", *args], **kw)


def compose(folder, scenes):
    # Python writes silence and FFmpeg writes to this same descriptor. Both must
    # advance the file offset before the next scene starts.
    with (folder / "mix.pcm").open("wb", buffering=0) as mix:
        for scene in scenes:
            samples = scene["frames"] * 1600  # 48 kHz at 30 fps
            if scene.get("audio"):
                head, data = scene["audio"].split(",", 1)
                if not re.fullmatch(r'data:audio/[\w.+;=,-]+;base64', head):
                    raise ValueError("Invalid scene audio")
                track = folder / "track"
                track.write_bytes(base64.b64decode(data, validate=True))
                ff(["-i", str(track), "-af", f"aresample=48000,apad,atrim=end_sample={samples}",
                    "-ac", "1", "-f", "s16le", "pipe:1"], stdout=mix)
            else:
                remaining = samples * 2
                while remaining:
                    count = min(remaining, 65536)
                    mix.write(bytes(count))
                    remaining -= count
    chapters = [";FFMETADATA1"]
    position = 0
    for index, scene in enumerate(scenes):
        end = position + scene["frames"]
        title = str(scene.get("title") or f"Scene {index+1}").replace("\n", " ").replace("\r", " ")
        for char in ("\\", "=", ";", "#"):
            title = title.replace(char, "\\" + char)
        chapters.extend(["[CHAPTER]", "TIMEBASE=1/30", f"START={position}", f"END={end}", "title=" + title])
        position = end
    (folder / "chapters.txt").write_text("\n".join(chapters) + "\n", encoding="utf-8")
    if (folder / "mix.pcm").stat().st_size != position * 3200:
        raise ValueError("The narration mix does not match the timeline length.")
    ff(["-framerate", "30", "-f", "mjpeg", "-i", str(folder / "frames.mjpg"),
        "-f", "s16le", "-ar", "48000", "-ac", "1", "-i", str(folder / "mix.pcm"),
        "-f", "ffmetadata", "-i", str(folder / "chapters.txt"), "-map", "0:v", "-map", "1:a",
        "-map_chapters", "2", "-c:v", "libx264", "-preset", "veryfast", "-crf", "16", "-pix_fmt", "yuv420p",
        "-c:a", "aac", "-b:a", "144k", "-movflags", "+faststart", str(folder / "output.mp4")])


    decoded = ff(["-xerror", "-i", str(folder / "output.mp4"), "-map", "0:v", "-map", "0:a",
                  "-progress", "pipe:1", "-nostats", "-f", "null", "-"], stdout=subprocess.PIPE)
    counts = re.findall(rb"^frame=(\d+)$", decoded.stdout, re.MULTILINE)
    if not counts or int(counts[-1]) != position:
        raise ValueError("The exported frame count does not match the timeline.")


def capture(folder, settings):
    (folder / "recipe.json").write_text(json.dumps(settings))
    run(["node", str(ROOT / "local/capture.mjs"), str(folder)], timeout=900)
    meta = json.loads((folder / "capture.json").read_text())
    shots = meta["frames"]
    count = max(1, round(meta["duration"] * 30))
    out = folder / "take.mp4"
    proc = subprocess.Popen([FF, "-hide_banner", "-loglevel", "error", "-f", "mjpeg",
        "-framerate", "30", "-i", "pipe:0", "-vf", f"scale=-2:{settings['height']}",
        "-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "veryfast", "-crf", "15",
        "-g", "30", "-movflags", "+faststart", str(out)], stdin=subprocess.PIPE)
    try:
        ix = -1
        for frame in range(count):
            while ix+1 < len(shots) and shots[ix+1]["at"] <= frame/30:
                ix += 1
                data = (folder / shots[ix]["file"]).read_bytes()
            proc.stdin.write(data)
        proc.stdin.close()
        if proc.wait():
            raise ValueError("Could not encode this take")
    finally:
        if proc.poll() is None:
            proc.kill()
            proc.wait()
    return {"video": "data:video/mp4;base64," + base64.b64encode(out.read_bytes()).decode(),
            "events": meta["events"], "duration": count/30}


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT/"dist"), **kwargs)

    def send_data(self, data, mime):
        self.send_response(200)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(data)

    def send_json(self, value):
        self.send_data(json.dumps(value).encode(), "application/json")

    def valid_host(self):
        return self.headers.get("Host") in [f"{host}:{self.server.server_port}" for host in ("localhost", "127.0.0.1")]

    def do_GET(self):
        if not self.valid_host():
            return self.send_error(403)
        path = urlsplit(self.path).path
        if path == "/api/status":
            return self.send_json({"studio": 3, "chatterbox": CHATTERBOX_PYTHON.is_file() and chatterbox_weights_ready(), "localTour": (ROOT/"examples/tour.local.json").is_file()})
        if path == "/example.scenetern.json":
            scene = json.loads((ROOT/"examples/field-notes.json").read_text())
            scene["take"]["url"] = "http://" + self.headers["Host"] + "/example.html"
            for field, asset, mime in [("video", "example.webm", "video/webm"), ("audio", "narration.wav", "audio/wav")]:
                scene[field] = "data:" + mime + ";base64," + base64.b64encode((ROOT/"assets"/asset).read_bytes()).decode()
            return self.send_json({"format": "scenetern-scenes", "version": 2, "title": "Field Notes", "scenes": [scene]})
        if path == "/local-tour.scenetern.json":
            template = ROOT/"examples/tour.local.json"
            if not template.is_file():
                return self.send_error(404)
            return self.send_data(template.read_bytes(), "application/json")
        return super().do_GET()

    def do_POST(self):
        if (not self.valid_host() or self.headers.get("X-Studio") != "1" or
                self.headers.get("Origin") != "http://" + self.headers.get("Host", "")):
            return self.send_error(403)
        try:
            size = int(self.headers["Content-Length"])
            if not 0 <= size <= 256 * 1024**2:
                return self.send_error(413)
            body = self.rfile.read(size)
            path = urlsplit(self.path).path
            if path == "/api/voice":
                engine = json.loads(body).get("engine", "kokoro")
                if engine not in ("chatterbox", "kokoro"):
                    raise ValueError("Unknown voice engine.")
                interpreter = os.sys.executable
                if engine == "chatterbox":
                    if not CHATTERBOX_PYTHON.is_file() or not chatterbox_weights_ready():
                        raise ValueError("Install Chatterbox with npm run setup:chatterbox, then try again.")
                    interpreter = str(CHATTERBOX_PYTHON)
                with tempfile.TemporaryDirectory() as td:
                    voice = Path(td)/"scene.wav"
                    run([interpreter, str(ROOT/"local/voice.py"), str(voice)], input=body, timeout=600)
                    return self.send_data(voice.read_bytes(), "audio/wav")
            if path == "/api/capture":
                data = json.loads(body)
                if data.get("height") not in (720, 1080):
                    raise ValueError("Choose 720p or 1080p")
                with tempfile.TemporaryDirectory() as td:
                    return self.send_json(capture(Path(td), data))
            if path == "/api/render":
                token = uuid4().hex
                with jobs_lock:
                    for key, (_, folder, last) in list(jobs.items()):
                        if time.monotonic()-last > 3600:
                            shutil.rmtree(folder, ignore_errors=True)
                            del jobs[key]
                    jobs[token] = (0, Path(tempfile.mkdtemp()), time.monotonic())
                return self.send_json({"id":token})
            match = re.fullmatch(r"/api/render/([0-9a-f]{32})/(\d+|finish|discard)", path)
            if not match:
                return self.send_error(404)
            token, action = match.groups()
            with jobs_lock:
                if token not in jobs:
                    raise ValueError("Export expired. Start the export again.")
                count, folder, _ = jobs[token]
                if action.isdigit():
                    if int(action) != count:
                        raise ValueError("Unexpected frame batch")
                    with (folder/"frames.mjpg").open("ab") as stream:
                        stream.write(body)
                    jobs[token] = (count+1, folder, time.monotonic())
                    return self.send_json({})
                del jobs[token]
            try:
                if action == "discard":
                    return self.send_json({})
                scenes=json.loads(body)
                if not scenes or any(type(s["frames"]) is not int or s["frames"] < 1 for s in scenes):
                    raise ValueError("Invalid timeline")
                compose(folder, scenes)
                return self.send_data((folder/"output.mp4").read_bytes(), "video/mp4")
            finally:
                shutil.rmtree(folder, ignore_errors=True)
        except (ValueError, OSError, KeyError, TypeError, subprocess.TimeoutExpired) as err:
            self.send_response(400)
            self.send_header("Content-Type", "text/plain; charset=utf-8")
            self.end_headers()
            self.wfile.write(str(err).encode())


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=8768)
    port = parser.parse_args().port
    while True:
        try:
            server = ThreadingHTTPServer(("127.0.0.1", port), Handler)
            break
        except OSError as exc:
            import errno
            if exc.errno != errno.EADDRINUSE:
                raise
            port += 1
    print(f"SceneTern: http://127.0.0.1:{server.server_port}", flush=True)
    server.serve_forever()
