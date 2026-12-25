"""What the footage builds share: the dataset, model files and the encoder."""

import subprocess
import tomllib
import urllib.request
from pathlib import Path

import numpy as np

CACHE = Path.home() / ".cache" / "ub-moji-hero"
FPS = 30

MEDIAPIPE_MODELS = "https://storage.googleapis.com/mediapipe-models"
MODELS = {
    "hand.task": f"{MEDIAPIPE_MODELS}/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task",
    "face.task": f"{MEDIAPIPE_MODELS}/face_landmarker/face_landmarker/float16/1/face_landmarker.task",
    "matte.onnx": "https://github.com/danielgatis/rembg/releases/download/v0.0.0/BiRefNet-general-bb_swin_v1_tiny-epoch_232.onnx",
}


def model_path(name: str) -> str:
    path = CACHE / name
    if not path.exists():
        CACHE.mkdir(parents=True, exist_ok=True)
        print(f"downloading {name}")
        partial = path.with_suffix(".part")
        urllib.request.urlretrieve(MODELS[name], partial)
        partial.rename(path)
    return str(path)


def load_toml(path: Path) -> dict:
    with open(path, "rb") as file:
        return tomllib.load(file)


def find_segments(dataset: Path) -> dict[str, tuple[Path, list[float]]]:
    """Map every annotation id to its source video and time span."""
    videos = {p.stem: p for p in (dataset / "continuous" / "videos").rglob("*.mp4")}
    annotations = load_toml(dataset / "annotations.toml")
    return {
        item["annotation_id"]: (videos[video], item["segment"])
        for video, entry in annotations.items()
        if video in videos
        for item in entry.get("annotations", [])
    }


def encode(frames: list[np.ndarray], output: Path, scaling: str = "bicubic") -> None:
    """Write BGR frames as a small H.264 file without any metadata.

    `scaling` names the swscale flags; "accurate_rnd" keeps greys neutral.
    """
    height, width = frames[0].shape[:2]
    command = (
        f"ffmpeg -v error -y -f rawvideo -pix_fmt bgr24 -s {width}x{height} -r {FPS} -i - "
        f"-vf scale=flags={scaling}:out_color_matrix=bt709:out_range=tv,format=yuv420p "
        "-colorspace bt709 -color_primaries bt709 -color_trc bt709 "
        "-c:v libx264 -preset veryslow -crf 24 -map_metadata -1 -an -movflags +faststart"
    ).split()
    subprocess.run([*command, str(output)], input=b"".join(np.clip(f, 0, 255).astype(np.uint8).tobytes() for f in frames), check=True)
