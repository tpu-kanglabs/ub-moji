# /// script
# requires-python = ">=3.11,<3.13"
# dependencies = [
#   "mediapipe==0.10.21",
#   "numpy<2",
#   "onnxruntime>=1.20",
#   "opencv-contrib-python<4.12",
# ]
# ///
"""Build the hero match-cut video from a local copy of the ub-MOJI dataset.

    uv run scripts/hero-video/build.py /path/to/ub-MOJI

Every shot in clips.toml is cut out from its backdrop, fitted onto the pose its
kana has on average and placed on one flat brand colour, so consecutive shots
differ only in the hand itself. After the last shot the hand leaves the frame.

The kana being signed runs behind the hand in a deeper tone; the page continues
it outside the shape, from the same outlines in shapes.json. footage.json tells
the page when each kana starts and when the hand leaves.

Only a disc of every frame is kept, and the build aborts if any part of a head
could be inside it.

clips.local.toml, which stays out of git, says which annotation each shot is.
"""

import argparse
import hashlib
import json
import re
import subprocess
import tomllib
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from itertools import islice
from pathlib import Path

import cv2
import mediapipe as mp
import numpy as np
import onnxruntime

HERE = Path(__file__).parent
CACHE = Path.home() / ".cache" / "ub-moji-hero"
SHAPES = HERE.parents[1] / "src" / "lib" / "hero" / "shapes.json"
TIMING = SHAPES.with_name("footage.json")
OUTPUT = HERE.parents[1] / "src" / "assets" / "hero-hands.mp4"

FPS = 30
SIZE = 640
# WCAG 2.3.1 allows three flashes, or six light-dark swings, per second.
MIN_SHOT_FRAMES = FPS // 6
EXIT_FRAMES = 10  # the hand leaving after the last shot

# Where every palm comes to rest and how large it is, as a fraction of the frame.
PALM_CENTRE = np.array([0.468, 0.58])
PALM_SIZE = 0.29
# Fingers that reach sideways need the hand to step aside.
PALM_SHIFT = {"じ": np.array([-0.055, 0])}
MAX_TILT = np.radians(18)  # how far a hand may be turned to match the others

WALL_BRIGHTNESS = 140
SHADOW_LIFT = 34  # keeps black sleeves apart from a near-black page
BACKDROP_BGR = np.array([241, 194, 85], np.float32)  # logo blue, #55c2f1
SIGN_BGR = np.array([229, 182, 73], np.float32)  # the same blue, slightly deeper

# Margins around the face mesh, as a fraction of its size: hair, ears, chin.
HEAD_MARGIN_TOP, HEAD_MARGIN_SIDE, HEAD_MARGIN_BOTTOM = 0.4, 0.2, 0.08

MEDIAPIPE_MODELS = "https://storage.googleapis.com/mediapipe-models"
MODELS = {
    "hand.task": f"{MEDIAPIPE_MODELS}/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task",
    "face.task": f"{MEDIAPIPE_MODELS}/face_landmarker/face_landmarker/float16/1/face_landmarker.task",
    "matte.onnx": "https://github.com/danielgatis/rembg/releases/download/v0.0.0/BiRefNet-general-bb_swin_v1_tiny-epoch_232.onnx",
}

vision = mp.tasks.vision


def model_path(name: str) -> str:
    path = CACHE / name
    if not path.exists():
        CACHE.mkdir(parents=True, exist_ok=True)
        print(f"downloading {name}")
        partial = path.with_suffix(".part")
        urllib.request.urlretrieve(MODELS[name], partial)
        partial.rename(path)
    return str(path)


def base_options(name: str):
    return mp.tasks.BaseOptions(model_asset_path=model_path(name))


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


def read_frames(video: Path, segment: list[float], count: int) -> list[np.ndarray]:
    """Read `count` frames at FPS from the stillest part of the segment.

    Voiced kana are signed with a sideways move; catching the handshape at rest
    keeps consecutive shots aligned and avoids flicker within a shot.
    """
    capture = cv2.VideoCapture(str(video))
    source_fps = capture.get(cv2.CAP_PROP_FPS)
    last = int(capture.get(cv2.CAP_PROP_FRAME_COUNT)) - 1
    start, end = segment
    missing = max(0, count / FPS - (end - start))
    times = np.arange(start - missing / 2, end + missing / 2, 1 / FPS)
    wanted = np.clip(np.round(times * source_fps), 0, last).astype(int)

    capture.set(cv2.CAP_PROP_POS_FRAMES, int(wanted[0]))
    decoded = {}
    for index in range(wanted[0], wanted[-1] + 1):
        ok, frame = capture.read()
        if not ok:
            raise SystemExit(f"could not read frame {index} of {video}")
        decoded[index] = frame
    frames = [decoded[i] for i in wanted]

    small = [cv2.resize(f, (240, 135), interpolation=cv2.INTER_AREA).astype(int) for f in frames]
    motion = [np.abs(b - a).mean() for a, b in zip(small, small[1:])]
    stillest = min(
        range(len(frames) - count + 1), key=lambda i: sum(motion[i : i + count - 1])
    )
    return frames[stillest : stillest + count]


def landmarks(detections, offset_x: int, shape) -> list[np.ndarray]:
    height, width = shape[:2]
    return [
        np.array([(p.x * width + offset_x, p.y * height) for p in detection])
        for detection in detections
    ]


def locate(frames, hand_model, face_model):
    """Return the hand's landmarks and all head boxes over a shot."""
    poses, heads = [], []
    for frame in frames:
        height, width = frame.shape[:2]
        # Signers stand mid-frame; a square view keeps the detectors accurate.
        left = (width - height) // 2
        view = frame[:, left : left + height]
        image = mp.Image(
            image_format=mp.ImageFormat.SRGB,
            data=cv2.cvtColor(view, cv2.COLOR_BGR2RGB),
        )
        faces = landmarks(face_model.detect(image).face_landmarks, left, view.shape)
        hands = landmarks(hand_model.detect(image).hand_landmarks, left, view.shape)
        if not faces:
            raise SystemExit("no face found: cannot prove that the crop excludes it")
        for face in faces:
            (x0, y0), (x1, y1) = face.min(0), face.max(0)
            w, h = x1 - x0, y1 - y0
            x0, x1 = x0 - HEAD_MARGIN_SIDE * w, x1 + HEAD_MARGIN_SIDE * w
            y0, y1 = y0 - HEAD_MARGIN_TOP * h, y1 + HEAD_MARGIN_BOTTOM * h
            heads.append(np.array([(x0, y0), (x1, y0), (x1, y1), (x0, y1)]))
        if hands:
            poses.append(min(hands, key=lambda points: points[:, 1].mean()))
    if not poses:
        raise SystemExit("no hand found")
    return np.median(poses, axis=0), heads


class Similarity:
    """Scaling, rotation and shift of the plane: z -> factor * z + shift."""

    def __init__(self, factor: complex, shift: complex):
        self.factor, self.shift = factor, shift

    @classmethod
    def fit(cls, source: np.ndarray, target: np.ndarray, max_turn: float = np.pi):
        """Bring points as close to others as possible, by least squares."""
        a, b = source @ [1, 1j], target @ [1, 1j]
        spread = a - a.mean()
        factor = np.vdot(spread, b - b.mean()) / np.vdot(spread, spread).real
        turn = np.clip(np.angle(factor), -max_turn, max_turn)
        factor = abs(factor) * np.exp(1j * turn)
        return cls(factor, b.mean() - factor * a.mean())

    def __call__(self, points: np.ndarray) -> np.ndarray:
        z = self.factor * (points @ [1, 1j]) + self.shift
        return np.stack([z.real, z.imag], axis=-1)

    def matrix(self, scale: float) -> np.ndarray:
        a, b = self.factor * scale, self.shift * scale
        return np.array([[a.real, -a.imag, b.real], [a.imag, a.real, b.imag]])


def at_rest(pose: np.ndarray, turn: float = 0) -> np.ndarray:
    """Turn a pose, then scale and move it so that its palm is in place."""
    pose = Similarity(np.exp(1j * turn), 0)(pose)
    length = np.linalg.norm(pose[9] - pose[0])
    width = np.linalg.norm(pose[5] - pose[17])
    centre = pose[[0, 5, 9, 13, 17]].mean(0)
    return (pose - centre) / ((length + 1.3 * width) / 2) * PALM_SIZE + PALM_CENTRE


def align(poses: list[np.ndarray]) -> list[Similarity]:
    """Fit poses of one kana onto their mean, so that cuts keep the hand still."""
    poses = [at_rest(pose) for pose in poses]
    mean = poses[0]
    for _ in range(8):
        mean = np.mean([Similarity.fit(pose, mean)(pose) for pose in poses], axis=0)
    turn = np.mean([np.angle(Similarity.fit(mean, pose).factor) for pose in poses])
    mean = at_rest(mean, turn)
    return [Similarity.fit(pose, mean, MAX_TILT) for pose in poses]


def disc() -> np.ndarray:
    """The part of a frame that the page can show; the rest is left out."""
    mask = np.zeros((SIZE, SIZE), np.uint8)
    return cv2.circle(mask, (SIZE // 2, SIZE // 2), SIZE // 2, 1, -1).astype(np.float32)


def crop(frames, clip, placement: Similarity, heads) -> list[np.ndarray]:
    """Place the hand in the frame, refusing any overlap with a head."""
    visible = disc()
    matrix = placement.matrix(SIZE)
    for head in heads:
        area = np.round(placement(head) * SIZE).astype(np.int32)
        if (cv2.fillConvexPoly(np.zeros((SIZE, SIZE), np.uint8), area, 1) * visible).any():
            raise SystemExit(f"{clip['id']}: crop overlaps the head")
    recorded = cv2.warpAffine(np.ones(frames[0].shape[:2], np.uint8), matrix, (SIZE, SIZE))
    if (visible > recorded).any():
        raise SystemExit(f"{clip['id']}: crop leaves the frame")
    return [
        cv2.warpAffine(
            f, matrix, (SIZE, SIZE), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE
        )
        for f in frames
    ]


def matte(image: np.ndarray, session) -> np.ndarray:
    """Foreground alpha, cached because the network takes seconds on a CPU."""
    cached = CACHE / "mattes" / f"{hashlib.sha256(image.tobytes()).hexdigest()}.png"
    if cached.exists():
        return cv2.imread(str(cached), cv2.IMREAD_GRAYSCALE).astype(np.float32) / 255
    rgb = cv2.cvtColor(cv2.resize(image, (1024, 1024)), cv2.COLOR_BGR2RGB) / 255.0
    rgb = (rgb - [0.485, 0.456, 0.406]) / [0.229, 0.224, 0.225]
    tensor = rgb.transpose(2, 0, 1)[None].astype(np.float32)
    logits = session.run(None, {session.get_inputs()[0].name: tensor})[0][0, 0]
    alpha = cv2.resize(1 / (1 + np.exp(-logits)), (SIZE, SIZE), interpolation=cv2.INTER_AREA)
    cached.parent.mkdir(parents=True, exist_ok=True)
    cv2.imwrite(str(cached), np.round(alpha * 255).astype(np.uint8))
    return alpha.astype(np.float32)


def without_shoulder(clip, alpha: np.ndarray) -> np.ndarray:
    """Drop what lies right of the clip's shoulder line, leaving hand and arm."""
    line = clip.get("shoulder")
    if not line:
        return alpha
    area = np.array([*line, (1.1, line[-1][1]), (1.1, line[0][1])]) * SIZE
    dropped = cv2.fillPoly(np.zeros_like(alpha), [np.round(area).astype(np.int32)], 1)
    return alpha * (1 - cv2.GaussianBlur(dropped, (0, 0), 1.2))


def check_outline(clip, alpha: np.ndarray) -> None:
    """Arms and shoulders enter from below; anything from above may be hair."""
    angles = np.radians(np.arange(200, 341))
    rim = (SIZE / 2 + (SIZE / 2 - 2) * np.stack([np.sin(angles), np.cos(angles)])).astype(int)
    if alpha[tuple(rim)].max() > 0.3:
        raise SystemExit(f"{clip['id']}: something enters the crop from above")


def steady(alphas: list[np.ndarray]) -> list[np.ndarray]:
    """Drop parts, such as a shoulder, that the matte finds in few frames only."""
    usual = cv2.dilate(np.median(alphas, axis=0), np.ones((61, 61)))
    return [np.minimum(alpha, usual) for alpha in alphas]


def draw_backdrops() -> dict[str, np.ndarray]:
    """Draw every kana where the page expects it, on the brand colour."""
    shapes = json.loads(SHAPES.read_text())
    backdrops = {}
    for sign in shapes["signs"]:
        contours: list[list[np.ndarray]] = []
        for command, values in re.findall(r"([MLHVQ])([^MLHVQZ]*)", sign["d"]):
            numbers = [float(v) for v in re.findall(r"-?[\d.]+", values)]
            if command == "M":
                contours.append([])
            here = contours[-1][-1] if contours[-1] else np.zeros(2)
            if command == "H":
                numbers = [numbers[0], here[1]]
            elif command == "V":
                numbers = [here[0], numbers[0]]
            points = np.array(numbers).reshape(-1, 2)
            if command == "Q":
                t = np.linspace(0, 1, 33)[1:, None]
                control, end = points
                points = (1 - t) ** 2 * here + 2 * t * (1 - t) * control + t**2 * end
            contours[-1].extend(points)
        # Four times oversampled, then reduced, for smooth edges.
        side = 4 * SIZE
        polygons = [
            np.round((np.array(c) / shapes["footageMargin"] + 1) / 2 * side).astype(np.int32)
            for c in contours
        ]
        ink = np.zeros((side, side), np.float32)
        for polygon in polygons:
            # Counters run the other way round and are cut out again.
            clockwise = cv2.contourArea(polygon.astype(np.float32), oriented=True) > 0
            layer = cv2.fillPoly(np.zeros_like(ink), [polygon], 1)
            ink += layer if clockwise else -layer
        ink = cv2.resize(np.clip(ink, 0, 1), (SIZE, SIZE), interpolation=cv2.INTER_AREA)[..., None]
        backdrops[sign["character"]] = SIGN_BGR * ink + BACKDROP_BGR * (1 - ink)
    return backdrops


def cut_out(image: np.ndarray, alpha: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Balance the shot on its own backdrop, then separate the hand from it."""
    pixels = image.astype(np.float32)
    backdrop = np.median(pixels[alpha < 0.02], axis=0)
    green_screen = backdrop[1] > 1.4 * max(backdrop[0], backdrop[2])
    if green_screen:
        spill_limit = (pixels[..., 0] + pixels[..., 2]) / 2
        pixels[..., 1] = np.minimum(pixels[..., 1], spill_limit * 1.02)
    elif backdrop.mean() > WALL_BRIGHTNESS:
        # The wall is neutral in reality, so it doubles as a grey card. Darker
        # backdrops are the signer's clothes, which say nothing about the light.
        pixels = pixels * (np.array([204, 206, 208]) / backdrop)
    pixels = np.clip(pixels, 0, 255)
    pixels += SHADOW_LIFT * (1 - pixels / 255) ** 4
    # Pull the edge in slightly so no fringe of the old backdrop survives.
    alpha = np.clip((cv2.erode(alpha, np.ones((3, 3))) - 0.1) / 0.85, 0, 1)
    alpha = cv2.GaussianBlur(alpha, (0, 0), 0.8) * disc()
    return pixels, alpha[..., None]


def leave(pixels: np.ndarray, alpha: np.ndarray, backdrop: np.ndarray) -> list[np.ndarray]:
    """Let the hand drop out the way it came in while the kana fades."""

    def moved(progress: float) -> np.ndarray:
        shift = np.float32([[1, 0, 0], [0, 1, SIZE * progress**2]])
        layer = cv2.warpAffine(np.dstack([pixels * alpha, alpha]), shift, (SIZE, SIZE))
        behind = backdrop + (BACKDROP_BGR - backdrop) * progress
        return layer[..., :3] + behind * (1 - layer[..., 3:])

    # Averaging moments within a frame gives the motion blur of a camera.
    moments = np.linspace(0, 0.8, 8)
    return [
        np.mean([moved(min((i + m) / (EXIT_FRAMES - 1), 1)) for m in moments], axis=0)
        for i in range(EXIT_FRAMES)
    ]


def encode(frames: list[np.ndarray], output: Path) -> None:
    command = (
        f"ffmpeg -v error -y -f rawvideo -pix_fmt bgr24 -s {SIZE}x{SIZE} -r {FPS} -i - "
        "-vf scale=out_color_matrix=bt709:out_range=tv,format=yuv420p "
        "-colorspace bt709 -color_primaries bt709 -color_trc bt709 "
        "-c:v libx264 -preset veryslow -crf 24 -map_metadata -1 -an -movflags +faststart"
    ).split()
    subprocess.run([*command, str(output)], input=b"".join(np.clip(f, 0, 255).astype(np.uint8).tobytes() for f in frames), check=True)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("dataset", type=Path, help="root of the ub-MOJI dataset")
    args = parser.parse_args()

    clips = load_toml(HERE / "clips.toml")["clips"]
    annotation_ids = load_toml(HERE / "clips.local.toml")
    if any(clip["frames"] < MIN_SHOT_FRAMES for clip in clips):
        raise SystemExit(f"every shot needs at least {MIN_SHOT_FRAMES} frames")
    segments = find_segments(args.dataset)
    with ThreadPoolExecutor(8) as pool:
        shots = list(pool.map(lambda c: read_frames(*segments[annotation_ids[c["id"]]], c["frames"]), clips))

    hand_options = vision.HandLandmarkerOptions(
        base_options=base_options("hand.task"), num_hands=2, min_hand_detection_confidence=0.4
    )
    face_options = vision.FaceLandmarkerOptions(
        base_options=base_options("face.task"), min_face_detection_confidence=0.3
    )
    with (
        vision.HandLandmarker.create_from_options(hand_options) as hand_model,
        vision.FaceLandmarker.create_from_options(face_options) as face_model,
    ):
        located = [locate(shot, hand_model, face_model) for shot in shots]

    placements = {}
    for sign in dict.fromkeys(clip["sign"] for clip in clips):
        members = [i for i, clip in enumerate(clips) if clip["sign"] == sign]
        poses = [located[i][0] for i in members]
        for i, pose, fitted in zip(members, poses, align(poses)):
            target = fitted(at_rest(pose)) + PALM_SHIFT.get(sign, 0)
            placements[i] = Similarity.fit(pose, target)
    crops = [
        (clip, image)
        for i, (clip, shot) in enumerate(zip(clips, shots))
        for image in crop(shot, clip, placements[i], located[i][1])
    ]

    options = onnxruntime.SessionOptions()
    options.intra_op_num_threads = 5
    session = onnxruntime.InferenceSession(model_path("matte.onnx"), options)
    with ThreadPoolExecutor(6) as pool:
        mattes = list(pool.map(lambda item: matte(item[1], session), crops))
    mattes = [without_shoulder(clip, alpha) for (clip, _), alpha in zip(crops, mattes)]
    for (clip, _), alpha in zip(crops, mattes):
        check_outline(clip, alpha)

    remaining = iter(mattes)
    mattes = [a for clip in clips for a in steady(list(islice(remaining, clip["frames"])))]
    backdrops = draw_backdrops()
    layers = [(*cut_out(image, a), backdrops[c["sign"]]) for (c, image), a in zip(crops, mattes)]
    frames = [pixels * a + backdrop * (1 - a) for pixels, a, backdrop in layers]
    encode(frames + leave(*layers[-1]), OUTPUT)

    signs = [clip["sign"] for clip, _ in crops]
    timing = {
        "signStarts": [round(signs.index(sign) / FPS, 3) for sign in dict.fromkeys(signs)],
        "exitStart": round(len(frames) / FPS, 3),
        "exitEnd": round((len(frames) + EXIT_FRAMES) / FPS, 3),
    }
    TIMING.write_text(json.dumps(timing, indent=2) + "\n")
    print(f"{OUTPUT}: {len(frames) + EXIT_FRAMES} frames, {OUTPUT.stat().st_size / 1024:.0f} KiB")


if __name__ == "__main__":
    main()
