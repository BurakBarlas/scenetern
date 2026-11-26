"""Install the pinned Kokoro release assets using macOS's HTTPS client."""
import hashlib
from pathlib import Path
import subprocess
import tempfile

BASE = "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/"
ASSETS = (
    ("kokoro-v1.0.onnx", "kokoro.onnx", "7d5df8ecf7d4b1878015a32686053fd0eebe2bc377234608764cc0ef3636a6c5"),
    ("voices-v1.0.bin", "voices.bin", "bca610b8308e8d99f32e6fe4197e7ec01679264efed0cac9140fe9c29f1fbf7d"),
)
models = Path(__file__).resolve().parents[1] / "models"
models.mkdir(exist_ok=True)


def verified(path, digest):
    if not path.is_file():
        return False
    checksum = hashlib.sha256()
    with path.open("rb") as source:
        for block in iter(lambda: source.read(1024 * 1024), b""):
            checksum.update(block)
    return checksum.hexdigest() == digest


with tempfile.TemporaryDirectory(dir=models) as temp:
    for asset, name, digest in ASSETS:
        target = models/name
        if verified(target, digest):
            print(f"{name} is ready.")
            continue
        pending = Path(temp)/name
        print(f"Downloading {asset}", flush=True)
        subprocess.run(["curl", "--fail", "--location", "--retry", "2",
                        "--output", str(pending), BASE+asset], check=True)
        if not verified(pending, digest):
            raise SystemExit(f"Checksum mismatch for {asset}. Run setup:voice again.")
        pending.replace(target)
