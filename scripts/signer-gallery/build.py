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
"""Build the signer gallery's stills and videos from a local copy of ub-MOJI.

    uv run scripts/signer-gallery/build.py /path/to/ub-MOJI

Every signer in clips.toml spells the characters of one word. The hand is tracked and cut out in
each frame; nothing else of the recording is kept. What stands behind it is
drawn from scratch: a flat ground with the blurred outline of arm and body,
which shows where the hand belongs. Heads are left out of that outline, and the
build aborts if a cut-out hand touches a face.

Within a clip the crop never moves and the speed is that of the recording, so
the path and pace of the hand stay true. gallery.json tells the page where the
hand is in the still and how far it reaches in the video.

clips.local.toml, which stays out of git, says which recordings show each signer.
"""

import argparse
import json
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import cv2
import numpy as np

HERE = Path(__file__).parent
sys.path.insert(0, str(HERE.parent))
from cutout import Take, balance, bounds, cut_out, take  # noqa: E402
from footage import encode, load_toml  # noqa: E402

ROOT = HERE.parents[1]
ASSETS = ROOT / "src" / "assets" / "signer-gallery"
VIEWS = ROOT / "src" / "lib" / "signer-gallery" / "gallery.json"

WIDTH, HEIGHT = 1200, 900
PATH = (680, 720)  # room for the path of a hand, in pixels
ENLARGE = 1.4  # at most, compared to the recording
MARGIN, PATH_MARGIN = 0.5, 0.25  # kept free around a hand and its path, in palm lengths
FADE = 160  # pixels over which the outline ends before the edge of the frame

GROUND = 233 / 255  # the background of .cell in SignerGallery.astro
SHADOW = 199 / 255
SHADOW_BLUR = 34


def vignette() -> np.ndarray:
    def ramp(length):
        edge = np.minimum(np.arange(length), np.arange(length)[::-1]) / FADE
        return np.clip(edge, 0, 1) ** 2 * (3 - 2 * np.clip(edge, 0, 1))

    return np.outer(ramp(HEIGHT), ramp(WIDTH))


def compose(pixels, alpha, body, matrix, tint) -> np.ndarray:
    """Draw the ground and the outline, then place the hand on them."""

    def placed(layer, transform=matrix, **options):
        return cv2.warpAffine(layer, transform, (WIDTH, HEIGHT), flags=cv2.INTER_CUBIC, **options)

    # The outline goes on where the recording ends.
    halved = matrix @ np.diag([2, 2, 1])
    smooth = cv2.morphologyEx(body.astype(np.uint8), cv2.MORPH_OPEN, np.ones((21, 21)))
    outline = placed(smooth.astype(np.float32), halved, borderMode=cv2.BORDER_REPLICATE)
    outline = np.clip(cv2.GaussianBlur(outline, (0, 0), SHADOW_BLUR), 0, 1) * vignette()
    ground = np.repeat((GROUND + (SHADOW - GROUND) * outline)[..., None], 3, axis=2)

    hand, alpha = cut_out(pixels, alpha, matrix, (WIDTH, HEIGHT), tint)
    ground += (hand - ground) * alpha[..., None]
    return np.clip(ground, 0, 1) * 255


def render(shot: Take, palm: float, tint: np.ndarray, key: int, name: str) -> tuple[dict, list]:
    """Write the still and the video, and return where the hand is in them."""
    centre, path = bounds(shot.alphas.max(0), PATH_MARGIN * palm)
    still_centre, still = bounds(shot.alphas[key], MARGIN * palm)
    scale = min(ENLARGE, *(PATH / path))
    size = np.array([WIDTH, HEIGHT])
    shift = size / 2 - centre * scale
    matrix = np.array([[scale, 0, shift[0]], [0, scale, shift[1]]])

    def draw(frame, alpha, body):
        return compose(balance(frame, shot.backdrop), alpha, body, matrix, tint)

    with ThreadPoolExecutor(8) as pool:
        results = list(pool.map(draw, shot.frames, shot.alphas, shot.bodies))
    encode(results, ASSETS / f"{name}.mp4", scaling="accurate_rnd")
    cv2.imwrite(str(ASSETS / f"{name}.webp"), results[key].astype(np.uint8), [cv2.IMWRITE_WEBP_QUALITY, 92])

    def share(pixels):
        return [round(float(v), 4) for v in pixels / size]

    view = {
        "centre": share(still_centre * scale + shift),
        "still": share(still * scale),
        "path": share(path * scale),
    }
    return view, results


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("dataset", type=Path, help="root of the ub-MOJI dataset")
    args = parser.parse_args()

    config = load_toml(HERE / "clips.toml")
    recordings = load_toml(HERE / "clips.local.toml")
    signers = []
    for signer in config["signers"]:
        takes = [
            take(signer, args.dataset / "continuous" / "videos" / recording, clip)
            for recording, clip in zip(recordings[signer["id"]], signer["clips"], strict=True)
        ]
        palm = np.nanmedian([length for t in takes for length in np.linalg.norm(t.hands[:, 9] - t.hands[:, 0], axis=1)])
        for t in takes:
            t.fade_arm(palm)
        signers.append((takes, palm, np.mean([t.skin() for t in takes], axis=0)))
    # Cameras differ in tint; bring them closer and leave each hand's lightness alone.
    tone = np.mean([colour for _, _, colour in signers], axis=0)

    ASSETS.mkdir(parents=True, exist_ok=True)
    views = [[] for _ in config["word"]]
    for place, (takes, palm, colour) in zip("abcd", signers, strict=True):
        tint = (tone - colour)[1:] * 0.7
        for position, (shot, still) in enumerate(zip(takes, config["still"], strict=True)):
            name = f"{position + 1}{place}"
            view, results = render(shot, palm, tint, 0 if still == "first" else -1, name)
            views[position].append(view)
            size = (ASSETS / f"{name}.mp4").stat().st_size // 1024
            print(name, len(results), "frames", size, "KiB")

    characters = [{"character": c, "views": v} for c, v in zip(config["word"], views)]
    VIEWS.parent.mkdir(parents=True, exist_ok=True)
    VIEWS.write_text(json.dumps({"width": WIDTH, "height": HEIGHT, "characters": characters}, ensure_ascii=False, indent=2) + "\n")


if __name__ == "__main__":
    main()
