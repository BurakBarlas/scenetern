"""Convert a Studio WebM export to a shareable MP4 without overwriting an earlier cut."""
import argparse
import shutil
import subprocess
from pathlib import Path

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("source", type=Path)
parser.add_argument("output", type=Path)
parser.add_argument("--ffmpeg", default=shutil.which("ffmpeg"))
args = parser.parse_args()
binary = args.ffmpeg
if not binary:
    try:
        import imageio_ffmpeg
        binary = imageio_ffmpeg.get_ffmpeg_exe()
    except ImportError:
        parser.error("Install FFmpeg or supply the path with --ffmpeg.")
subprocess.run([
    binary, "-v", "error", "-n", "-i", str(args.source),
    "-map", "0:v:0", "-map", "0:a?", "-c:v", "libx264", "-crf", "18",
    "-pix_fmt", "yuv420p", "-c:a", "aac", "-movflags", "+faststart", str(args.output)
], check=True)
