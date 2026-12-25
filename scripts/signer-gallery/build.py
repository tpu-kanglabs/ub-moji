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
import hashlib
import json
import sys
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from itertools import repeat
from pathlib import Path

import cv2
import mediapipe as mp
import numpy as np
import torch
from pymatting import estimate_foreground_ml
from transformers import (
    Sam2VideoModel,
    Sam2VideoProcessor,
    VitMatteForImageMatting,
    VitMatteImageProcessor,
)

HERE = Path(__file__).parent
sys.path.insert(0, str(HERE.parent))
from footage import CACHE, FPS, encode, load_toml, model_path  # noqa: E402

ROOT = HERE.parents[1]
ASSETS = ROOT / "src" / "assets" / "signer-gallery"
VIEWS = ROOT / "src" / "lib" / "signer-gallery" / "gallery.json"

TRACKER = "facebook/sam2.1-hiera-large"
MATTER = "hustvl/vitmatte-base-distinctions-646"

WIDTH, HEIGHT = 1200, 900
PATH = (680, 720)  # room for the path of a hand, in pixels
ENLARGE = 1.4  # at most, compared to the recording
MARGIN, PATH_MARGIN = 0.5, 0.25  # kept free around a hand and its path, in palm lengths
ARM = (0.38, 0.75)  # where the arm starts and ends to fade, in palm lengths from the hand
CONTEXT = 12  # frames tracked before and after a clip
FADE = 160  # pixels over which the outline ends before the edge of the frame

GROUND = 233 / 255  # the background of .cell in SignerGallery.astro
SHADOW = 199 / 255
SHADOW_BLUR = 34
WALL_BGR = np.array([207, 206, 205])  # what a white wall should look like
HEAD_MARGIN = 26  # pixels around the head that the outline leaves out

vision = mp.tasks.vision


def read_frames(video: Path) -> np.ndarray:
    """Read a recording at FPS, repeating or skipping frames, never retiming."""
    capture = cv2.VideoCapture(str(video))
    source_fps = capture.get(cv2.CAP_PROP_FPS)
    frames = []
    while True:
        ok, frame = capture.read()
        if not ok:
            break
        frames.append(frame)
    if not frames:
        raise SystemExit(f"could not read {video}")
    times = np.arange(0, len(frames) / source_fps, 1 / FPS)
    return np.array([frames[min(round(t * source_fps), len(frames) - 1)] for t in times])


def locate(frames: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Landmarks of the signing hand and the face in every frame, or NaN."""

    def options(name):
        return mp.tasks.BaseOptions(model_asset_path=model_path(name))

    hand_options = vision.HandLandmarkerOptions(
        base_options=options("hand.task"), num_hands=2, min_hand_detection_confidence=0.3
    )
    face_options = vision.FaceLandmarkerOptions(
        base_options=options("face.task"), min_face_detection_confidence=0.3
    )
    height, width = frames.shape[1:3]
    left = (width - height) // 2
    hands, faces = [], []
    with (
        vision.HandLandmarker.create_from_options(hand_options) as hand_model,
        vision.FaceLandmarker.create_from_options(face_options) as face_model,
    ):
        for frame in frames:
            # Signers stand mid-frame; a square view keeps the detectors accurate.
            view = cv2.cvtColor(frame[:, left : left + height], cv2.COLOR_BGR2RGB)
            image = mp.Image(image_format=mp.ImageFormat.SRGB, data=view)

            def points(detection):
                return np.array([(p.x * height + left, p.y * height) for p in detection])

            found = [points(h) for h in hand_model.detect(image).hand_landmarks]
            raised = min(found, key=lambda p: p[:, 1].mean(), default=np.full((21, 2), np.nan))
            hands.append(raised)
            face = face_model.detect(image).face_landmarks
            if not face:
                raise SystemExit("no face found: cannot prove that the cut-out excludes it")
            faces.append(points(face[0]))
    return np.array(hands), np.array(faces)


def largest_part(mask: np.ndarray) -> np.ndarray:
    count, labels, stats, _ = cv2.connectedComponentsWithStats(mask.astype(np.uint8))
    if count < 2:
        return mask
    return labels == 1 + stats[1:, cv2.CC_STAT_AREA].argmax()


class Tracker:
    """Follows one thing through a recording from points on and off it."""

    def __init__(self):
        self.processor = Sam2VideoProcessor.from_pretrained(TRACKER)
        self.model = Sam2VideoModel.from_pretrained(TRACKER).to("cuda", torch.bfloat16)

    @torch.inference_mode()
    def __call__(self, frames, prompts: dict[int, tuple[list, list]]) -> np.ndarray:
        height, width = frames[0].shape[:2]
        session = self.processor.init_video_session(
            video=[cv2.cvtColor(f, cv2.COLOR_BGR2RGB) for f in frames],
            inference_device="cuda",
            dtype=torch.bfloat16,
        )
        for index, (on, off) in prompts.items():
            chosen = [(p, label) for points, label in ((on, 1), (off, 0)) for p in points]
            inside = [(p, label) for p, label in chosen if 0 <= p[0] < width and 0 <= p[1] < height]
            self.processor.add_inputs_to_inference_session(
                session,
                frame_idx=index,
                obj_ids=1,
                input_points=[[[[float(v) for v in p] for p, _ in inside]]],
                input_labels=[[[label for _, label in inside]]],
            )
            self.model(inference_session=session, frame_idx=index)
        masks = np.zeros((len(frames), height, width), bool)
        for reverse in (False, True):
            for result in self.model.propagate_in_video_iterator(
                session, start_frame_idx=min(prompts), reverse=reverse
            ):
                masks[result.frame_idx] = self.processor.post_process_masks(
                    [result.pred_masks], original_sizes=[[height, width]]
                )[0][0, 0].cpu().numpy()
        return masks


class Matter:
    """Turns a mask into soft edges that follow fingers and motion blur."""

    def __init__(self):
        self.processor = VitMatteImageProcessor.from_pretrained(MATTER)
        self.model = VitMatteForImageMatting.from_pretrained(MATTER).to("cuda").eval()

    @torch.inference_mode()
    def __call__(self, image: np.ndarray, mask: np.ndarray) -> np.ndarray:
        alpha = np.zeros(mask.shape, np.float32)
        hand = largest_part(mask).astype(np.uint8)
        if not hand.any():
            return alpha

        def disc(radius):
            return cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * radius + 1,) * 2)

        trimap = np.zeros(mask.shape, np.uint8)
        trimap[cv2.dilate(hand, disc(11)) > 0] = 128
        trimap[cv2.erode(hand, disc(9)) > 0] = 255
        x, y, w, h = cv2.boundingRect(hand)
        view = np.s_[max(y - 40, 0) : y + h + 40, max(x - 40, 0) : x + w + 40]
        rgb = np.ascontiguousarray(image[view][..., ::-1])
        inputs = self.processor(images=rgb, trimaps=trimap[view], return_tensors="pt").to("cuda")
        with torch.autocast("cuda", torch.bfloat16):
            found = self.model(**inputs).alphas[0, 0].float().cpu().numpy()
        alpha[view] = found[: rgb.shape[0], : rgb.shape[1]]
        alpha[trimap == 0], alpha[trimap == 255] = 0, 1
        return alpha


def separate(signer: dict, frames, hands, faces, models) -> tuple[np.ndarray, np.ndarray]:
    """Return the hand's alpha and the outline of the headless body."""
    key = json.dumps([signer["cuff"], TRACKER, MATTER, HEAD_MARGIN, 4]).encode() + frames[::6].tobytes()
    cached = CACHE / "signers" / f"{hashlib.sha256(key).hexdigest()}.npz"
    if cached.exists():
        with np.load(cached) as stored:
            return stored["alphas"].astype(np.float32) / 255, stored["bodies"]
    track, matte = models()

    seen = np.flatnonzero(~np.isnan(hands[:, 0, 0]))
    prompts = {"hand": {}, "body": {}, "head": {}}
    for index in seen[np.linspace(0, len(seen) - 1, 16).astype(int)]:
        hand, face = hands[index], faces[index]
        arm = hand[0] - hand[9]
        sleeve = [hand[0] + arm * (signer["cuff"] + more) for more in (0, 0.35)]
        chin, brow, top = face[152], face[151], face[10]
        size = np.ptp(face[:, 0])
        chest = [chin + size * np.array(d) for d in ((0, 1), (0, 1.6), (-0.6, 0.9), (0.6, 0.9))]
        head = [face[1], brow, top - [0, 0.18 * size]]
        away = [p for p in (face[1], chin, *chest, *sleeve) if np.linalg.norm(hand - p, axis=1).min() > 25]
        prompts["hand"][int(index)] = (list(hand[[0, 1, 5, 6, 9, 10, 13, 17]]), away)
        prompts["body"][int(index)] = ([*chest, *head, *sleeve, hand[0], hand[9]], [])
        prompts["head"][int(index)] = (head, [*chest, hand[9]])

    # The hand needs detail, so it is tracked in a view just around its path.
    low = np.nanmin(hands, axis=(0, 1)) - 150
    high = np.nanmax(hands, axis=(0, 1)) + 150
    side = int(min((high - low).max(), frames.shape[1]))
    x, y = np.clip((low + high - side) / 2, 0, np.array(frames.shape[2:0:-1]) - side).astype(int)
    view = frames[:, y : y + side, x : x + side]
    shifted = {i: tuple([p - [x, y] for p in ps] for ps in pair) for i, pair in prompts["hand"].items()}
    alphas = np.zeros(frames.shape[:3], np.float32)
    for alpha, image, mask in zip(alphas, view, track(view, shifted)):
        alpha[y : y + side, x : x + side] = matte(image, mask)

    half = [cv2.resize(f, None, fx=0.5, fy=0.5, interpolation=cv2.INTER_AREA) for f in frames]
    halved = {n: {i: tuple([p / 2 for p in ps] for ps in pair) for i, pair in prompts[n].items()} for n in ("body", "head")}
    margin = np.ones((HEAD_MARGIN + 1,) * 2, np.uint8)
    bodies = np.array([
        largest_part(body & (cv2.dilate(largest_part(head).astype(np.uint8), margin) == 0))
        for body, head in zip(track(half, halved["body"]), track(half, halved["head"]))
    ])
    cached.parent.mkdir(parents=True, exist_ok=True)
    np.savez_compressed(cached, alphas=np.round(alphas * 255).astype(np.uint8), bodies=bodies)
    return alphas, bodies


def check_faces(signer: dict, frames: range, alphas, faces) -> None:
    """Refuse a cut-out hand that reaches the face, where skin meets skin."""
    for index in frames:
        alpha, face = alphas[index], faces[index]
        hull = cv2.convexHull(face.astype(np.float32))[:, 0]
        hull = np.round(hull.mean(0) + (hull - hull.mean(0)) * 1.05).astype(np.int32)
        if (cv2.fillConvexPoly(np.zeros(alpha.shape, np.uint8), hull, 1) * alpha).max() > 0.05:
            raise SystemExit(f"{signer['id']}: the hand touches the face, {index - frames.start} frames into a clip")


def without_arm(alpha: np.ndarray, hand: np.ndarray, palm: float) -> np.ndarray:
    """Let what is far from every joint of the hand fade into the outline behind."""
    across = np.concatenate([hand[0] + (hand[[5, 9, 13, 17]] - hand[0]) * t for t in (0.33, 0.67)])
    joints = np.concatenate([hand, across])
    x, y, w, h = cv2.boundingRect((alpha > 0).astype(np.uint8))
    grid = np.stack(np.meshgrid(np.arange(x, x + w), np.arange(y, y + h)), axis=-1)
    distance = np.linalg.norm(grid[:, :, None] - joints, axis=-1).min(-1) / palm
    past = np.clip((distance - ARM[0]) / (ARM[1] - ARM[0]), 0, 1)
    faded = alpha.copy()
    faded[y : y + h, x : x + w] *= (1 - past**2 * (3 - 2 * past)).astype(np.float32)
    return faded


def steady(hands: np.ndarray) -> np.ndarray:
    """Fill in frames without a detection and calm the jitter of the others."""
    times = np.arange(len(hands))
    seen = ~np.isnan(hands[:, 0, 0])
    tracks = hands.reshape(len(hands), -1)
    filled = np.stack([np.interp(times, times[seen], track[seen]) for track in tracks.T], axis=-1)
    padded = np.pad(filled, ((1, 1), (0, 0)), mode="edge")
    return ((padded[:-2] + 2 * padded[1:-1] + padded[2:]) / 4).reshape(hands.shape)


def balance(frame: np.ndarray, backdrop: np.ndarray) -> np.ndarray:
    """Remove the colour cast of the lighting, measured on the backdrop."""
    pixels = frame.astype(np.float32)
    if backdrop[1] > 1.4 * max(backdrop[0], backdrop[2]):  # green screen
        np.minimum(pixels[..., 1], (pixels[..., 0] + pixels[..., 2]) / 2, out=pixels[..., 1])
    else:
        pixels *= WALL_BGR / backdrop
    return np.clip(pixels, 0, 255)


def skin(frames, alphas, backdrop) -> np.ndarray:
    """Average colour of a hand, as Lab."""
    colour = balance(frames[alphas > 0.95], backdrop).mean(0) / 255
    return cv2.cvtColor(np.float32([[colour]]), cv2.COLOR_BGR2Lab)[0, 0]


def bounds(alpha: np.ndarray, room: float) -> tuple[np.ndarray, np.ndarray]:
    """Centre and size of what an alpha shows, with some room around it."""
    x, y, w, h = cv2.boundingRect((alpha > 0.1).astype(np.uint8))
    return np.array([x + w / 2, y + h / 2]), np.array([w, h]) + 2 * room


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

    # Pull the edge in slightly so no fringe of the old backdrop survives.
    alpha = np.clip((placed(alpha) - 0.25) / 0.7, 0, 1)
    lab = cv2.cvtColor(np.clip(placed(pixels) / 255, 0, 1).astype(np.float32), cv2.COLOR_BGR2Lab)
    image = np.clip(cv2.cvtColor(lab + np.float32([0, *tint]), cv2.COLOR_Lab2BGR), 0, 1)
    x, y, w, h = cv2.boundingRect((alpha > 0).astype(np.uint8))
    view = np.s_[max(y - 8, 0) : y + h + 8, max(x - 8, 0) : x + w + 8]
    hand = estimate_foreground_ml(image[view].astype(np.float64), alpha[view].astype(np.float64))
    ground[view] += (hand - ground[view]) * alpha[view][..., None]
    return np.clip(ground, 0, 1) * 255


@dataclass
class Take:
    """One signer spelling one character, cut out of a recording."""

    frames: np.ndarray
    hands: np.ndarray
    alphas: np.ndarray
    bodies: np.ndarray
    backdrop: np.ndarray

    def fade_arm(self, palm: float) -> None:
        with ThreadPoolExecutor(8) as pool:
            self.alphas = np.array(list(pool.map(without_arm, self.alphas, self.hands, repeat(palm))))

    def skin(self) -> np.ndarray:
        return skin(self.frames, self.alphas, self.backdrop)

    def render(self, palm: float, tint: np.ndarray, key: int, name: str) -> tuple[dict, list]:
        """Write the still and the video, and return where the hand is in them."""
        centre, path = bounds(self.alphas.max(0), PATH_MARGIN * palm)
        still_centre, still = bounds(self.alphas[key], MARGIN * palm)
        scale = min(ENLARGE, *(PATH / path))
        size = np.array([WIDTH, HEIGHT])
        shift = size / 2 - centre * scale
        matrix = np.array([[scale, 0, shift[0]], [0, scale, shift[1]]])

        def draw(frame, alpha, body):
            return compose(balance(frame, self.backdrop), alpha, body, matrix, tint)

        with ThreadPoolExecutor(8) as pool:
            results = list(pool.map(draw, self.frames, self.alphas, self.bodies))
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


def take(signer: dict, video: Path, clip: list[int], models) -> Take:
    """Cut the hand out of a clip, tracking it from a little before to after."""
    start, end = clip
    before = min(start, CONTEXT)
    frames = read_frames(video)[start - before : end + 1 + CONTEXT].copy()
    hands, faces = locate(frames)
    alphas, bodies = separate(signer, frames, hands, faces, models)
    used = slice(before, before + end + 1 - start)
    check_faces(signer, range(used.start, used.stop), alphas, faces)
    # A part that shows up for a frame or two is a slip of the tracker.
    bodies = np.array([np.median(bodies[max(i - 3, 0) : i + 4], axis=0) > 0.5 for i in range(len(bodies))])
    height = frames.shape[1]
    backdrop = np.median(frames[0][height // 10 : height // 2, 60:300].reshape(-1, 3), axis=0)
    return Take(frames[used], steady(hands)[used], alphas[used], bodies[used], backdrop)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("dataset", type=Path, help="root of the ub-MOJI dataset")
    args = parser.parse_args()

    config = load_toml(HERE / "clips.toml")
    recordings = load_toml(HERE / "clips.local.toml")
    loaded = []

    def models():
        if not loaded:
            loaded.extend([Tracker(), Matter()])
        return loaded

    signers = []
    for signer in config["signers"]:
        takes = [
            take(signer, args.dataset / "continuous" / "videos" / recording, clip, models)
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
            view, results = shot.render(palm, tint, 0 if still == "first" else -1, name)
            views[position].append(view)
            size = (ASSETS / f"{name}.mp4").stat().st_size // 1024
            print(name, len(results), "frames", size, "KiB")

    characters = [{"character": c, "views": v} for c, v in zip(config["word"], views)]
    VIEWS.parent.mkdir(parents=True, exist_ok=True)
    VIEWS.write_text(json.dumps({"width": WIDTH, "height": HEIGHT, "characters": characters}, ensure_ascii=False, indent=2) + "\n")


if __name__ == "__main__":
    main()
