# /// script
# requires-python = ">=3.11,<3.13"
# dependencies = [
#   "mediapipe==0.10.21",
#   "opencv-python-headless<4.12",
#   "pymatting>=1.1.14",
#   "torch>=2.6",
#   "torchvision",
#   "transformers>=5",
# ]
# ///
"""Cut the hands of the dataset overview out of a local copy of ub-MOJI.

    uv run scripts/dataset-overview/stills.py /path/to/ub-MOJI

Takes the middle frame of every annotated interval of the recordings in
clips.toml and keeps only the hand, on a transparent ground. All hands are
drawn at the same scale relative to the palm and stand on the lower edge; the empty
space above them is cut off, so the height of an image is that of its hand. The build aborts if a hand
touches a face. Run stats.py first: it writes the intervals.
"""

import argparse
import json
import sys
from pathlib import Path

import cv2
import numpy as np

HERE = Path(__file__).parent
sys.path.insert(0, str(HERE.parent))
from cutout import balance, bounds, cut_out, take  # noqa: E402
from footage import FPS, load_toml  # noqa: E402

ROOT = HERE.parents[1]
ASSETS = ROOT / "src" / "assets" / "dataset-overview"
OVERVIEW = ROOT / "src" / "lib" / "dataset-overview" / "overview.json"

SIZE = 480  # pixels
PALM = 150  # length of a palm in the image, in pixels
FOOT = 24  # pixels kept free below a hand


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("dataset", type=Path, help="root of the ub-MOJI dataset")
    args = parser.parse_args()

    files = load_toml(HERE / "clips.local.toml")
    timelines = json.loads(OVERVIEW.read_text())["examples"]
    ASSETS.mkdir(parents=True, exist_ok=True)
    for subset, example in load_toml(HERE / "clips.toml").items():
        video = args.dataset / "continuous" / "videos" / files[example["id"]]
        middles = [round((start + end) / 2 * FPS) for start, end in timelines[subset]["intervals"]]
        takes = [take(example, video, [frame, frame]) for frame in middles]
        palm = np.median([np.linalg.norm(t.hands[0, 9] - t.hands[0, 0]) for t in takes])
        backdrop = np.median([t.backdrop for t in takes], axis=0)
        for position, shot in enumerate(takes, start=1):
            shot.fade_arm(palm)
            scale = PALM / palm
            centre, size = bounds(shot.alphas[0], 0)
            foot = centre + [0, size[1] / 2]
            shift = [SIZE / 2, SIZE - FOOT] - foot * scale
            matrix = np.array([[scale, 0, shift[0]], [0, scale, shift[1]]])
            hand, alpha = cut_out(balance(shot.frames[0], backdrop), shot.alphas[0], matrix, (SIZE, SIZE))
            if max(alpha[0].max(), alpha[-1].max(), alpha[:, 0].max(), alpha[:, -1].max()) > 0:
                raise SystemExit(f"{subset} {position}: the hand does not fit into the image")
            image = np.dstack([np.clip(hand, 0, 1), alpha]) * 255
            image[alpha == 0] = 0  # nothing of the recording stays behind the transparency
            image = image[np.flatnonzero(alpha.max(axis=1))[0] :]
            path = ASSETS / f"{subset}-{position}.webp"
            cv2.imwrite(str(path), np.round(image).astype(np.uint8), [cv2.IMWRITE_WEBP_QUALITY, 92])
            print(path.name, f"{scale:.2f}x", path.stat().st_size // 1024, "KiB")


if __name__ == "__main__":
    main()
