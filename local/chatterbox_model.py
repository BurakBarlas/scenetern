"""Install only the English narrator and its bundled default voice."""
from pathlib import Path

MODEL_DIR = Path(__file__).resolve().parents[1] / "models" / "chatterbox"
FILES = ("ve.safetensors", "t3_cfg.safetensors", "s3gen.safetensors", "tokenizer.json", "conds.pt")


def ready():
    return all((MODEL_DIR / name).is_file() for name in FILES)


if __name__ == "__main__":
    from huggingface_hub import snapshot_download
    snapshot_download("ResembleAI/chatterbox", revision="5bb1f6ee58e50c3b8d408bc82a6d3740c2db6e18",
                      allow_patterns=list(FILES), local_dir=MODEL_DIR)
