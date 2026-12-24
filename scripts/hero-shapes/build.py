# /// script
# requires-python = ">=3.11"
# dependencies = ["brotli", "fonttools"]
# ///
"""Generate src/lib/hero/shapes.json: wordmark, kana and morph shapes.

    uv run scripts/hero-shapes/build.py

Glyphs come unchanged from the installed Noto Sans JP. Shapes that morph into
each other are stored as radii at STEPS equally spaced angles around a centre,
which makes interpolation a plain lerp and rules out twisting. The organic
shapes follow the corner-rounded polygons of the Material 3 shape library.
"""

import json
import math
from pathlib import Path

from fontTools.pens.boundsPen import BoundsPen
from fontTools.pens.recordingPen import DecomposingRecordingPen
from fontTools.pens.statisticsPen import StatisticsPen
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont

ROOT = Path(__file__).parents[2]
FONTS = ROOT / "node_modules/@fontsource/noto-sans-jp/files"
FONT = FONTS / "noto-sans-jp-latin-500-normal.woff2"
KANA_FONT = FONTS / "noto-sans-jp-japanese-700-normal.woff2"
OUTPUT = ROOT / "src/lib/hero/shapes.json"
TEXT = "ub-MOJI"

# The kana behind the shape, in units of the shape's radius around its centre.
# It is set to the left, where the wordmark will later unfold, and sized to stay
# whole between the header and the heading.
SIGN_SIZE = 2.55
SIGN_CENTRE = (-0.46, 0.02)
# Optical corrections (x, scale): kana differ in width, height and in what the
# shape hides. Listed in the order of the footage.
SIGNS = {
    "ゆ": (0, 0.99),
    "び": (-0.02, 0.95),
    "も": (0, 1),
    "じ": (0.02, 1.01),
}
# Side of the footage relative to the shape, leaving room for its lobes.
FOOTAGE_MARGIN = 1.12

STEPS = 144

Point = tuple[float, float]


def flatten(glyph_set, name: str, flip) -> list[list[Point]]:
    """Return the glyph's contours as dense polylines."""
    pen = DecomposingRecordingPen(glyph_set)
    glyph_set[name].draw(TransformPen(pen, flip))
    contours: list[list[Point]] = []
    for operator, args in pen.value:
        if operator == "moveTo":
            contours.append([args[0]])
        elif operator == "lineTo":
            contours[-1].append(args[0])
        elif operator == "qCurveTo":
            controls = args[:-1]
            for i, control in enumerate(controls):
                start = contours[-1][-1]
                is_last = i == len(controls) - 1
                end = args[-1] if is_last else midpoint(control, controls[i + 1])
                contours[-1] += [quadratic(start, control, end, t / 64) for t in range(1, 65)]
    return contours


def midpoint(a: Point, b: Point) -> Point:
    return ((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)


def quadratic(a: Point, b: Point, c: Point, t: float) -> Point:
    u = 1 - t
    return tuple(u * u * p + 2 * u * t * q + t * t * r for p, q, r in zip(a, b, c))


def rounded_polygon(vertices: list[Point], rounding: float) -> list[Point]:
    """Replace every corner with a tangent arc, shrinking arcs that do not fit."""
    outline: list[Point] = []
    count = len(vertices)
    for i, (x, y) in enumerate(vertices):
        before, after = vertices[i - 1], vertices[(i + 1) % count]
        ax, ay = before[0] - x, before[1] - y
        bx, by = after[0] - x, after[1] - y
        la, lb = math.hypot(ax, ay), math.hypot(bx, by)
        ax, ay, bx, by = ax / la, ay / la, bx / lb, by / lb
        half = math.acos(max(-1, min(1, ax * bx + ay * by))) / 2
        cut = min(rounding / math.tan(half), la / 2, lb / 2)
        radius = cut * math.tan(half)
        mx, my = ax + bx, ay + by
        length = math.hypot(mx, my)
        distance = radius / math.sin(half)
        cx, cy = x + mx / length * distance, y + my / length * distance
        start = math.atan2(y + ay * cut - cy, x + ax * cut - cx)
        end = math.atan2(y + by * cut - cy, x + bx * cut - cx)
        sweep = (end - start + math.pi) % (2 * math.pi) - math.pi
        outline += [
            (cx + radius * math.cos(start + sweep * t / 32), cy + radius * math.sin(start + sweep * t / 32))
            for t in range(33)
        ]
    return outline


def star(points: int, inner: float, rounding: float) -> list[Point]:
    """Material's `RoundedPolygon.star`, the base of its cookie shapes."""
    corners = [
        ((inner if i % 2 else 1) * math.cos(a), (inner if i % 2 else 1) * math.sin(a))
        for i in range(2 * points)
        for a in [math.pi * i / points - math.pi / 2]
    ]
    return rounded_polygon(corners, rounding)


def ellipse(rx: float, ry: float, tilt: float) -> list[Point]:
    cos, sin = math.cos(tilt), math.sin(tilt)
    return [
        (rx * math.cos(a) * cos - ry * math.sin(a) * sin, rx * math.cos(a) * sin + ry * math.sin(a) * cos)
        for a in (2 * math.pi * i / 720 for i in range(720))
    ]


def to_radii(outline: list[Point], centre: Point = (0, 0)) -> list[float]:
    """Measure the outline's distance from the centre at each fixed angle."""
    cx, cy = centre
    points = [(x - cx, y - cy) for x, y in outline]
    radii = []
    for step in range(STEPS):
        angle = 2 * math.pi * step / STEPS
        dx, dy = math.cos(angle), math.sin(angle)
        hits = []
        for (x0, y0), (x1, y1) in zip(points, points[1:] + points[:1]):
            side0, side1 = dx * y0 - dy * x0, dx * y1 - dy * x1
            if (side0 <= 0) == (side1 <= 0):
                continue
            t = side0 / (side0 - side1)
            along = dx * (x0 + (x1 - x0) * t) + dy * (y0 + (y1 - y0) * t)
            if along > 0:
                hits.append(along)
        assert hits, "outline does not surround its centre"
        radii.append(max(hits))
    return radii


def unit_area(radii: list[float]) -> list[float]:
    """Scale to the area of a unit circle, so morphs never seem to pump."""
    scale = math.sqrt(sum(r * r for r in radii) / len(radii))
    return [r / scale for r in radii]


def rounded(values: list[float], digits: int) -> list[float]:
    return [round(v, digits) for v in values]


def kana() -> list[dict[str, str]]:
    """Outline each kana in its place behind the shape."""
    font = TTFont(KANA_FONT)
    glyph_set, names = font.getGlyphSet(), font.getBestCmap()
    signs = []
    for character, (dx, correction) in SIGNS.items():
        glyph = glyph_set[names[ord(character)]]
        bounds, mass = BoundsPen(glyph_set), StatisticsPen(glyph_set)
        glyph.draw(bounds)
        glyph.draw(mass)
        x0, y0, x1, y1 = bounds.bounds
        # Sideways, halfway between the middle of the outline and its centre of
        # gravity; upright, the middle, so that all kana share top and bottom.
        optical = (((x0 + x1) / 2 + mass.meanX) / 2, (y0 + y1) / 2)
        scale = SIGN_SIZE * correction / font["head"].unitsPerEm
        x = SIGN_CENTRE[0] + dx - optical[0] * scale
        y = SIGN_CENTRE[1] + optical[1] * scale
        pen = SVGPathPen(glyph_set, ntos=lambda v: f"{v:.3f}".rstrip("0").rstrip("."))
        glyph.draw(TransformPen(pen, (scale, 0, 0, -scale, x, y)))
        signs.append({"character": character, "d": pen.getCommands()})
    return signs


def main() -> None:
    font = TTFont(FONT)
    glyph_set, names = font.getGlyphSet(), font.getBestCmap()
    baseline = max(font["glyf"][names[ord(c)]].yMax for c in TEXT)

    x, letters, ring = -font["glyf"][names[ord(TEXT[0])]].xMin, [], {}
    for character in TEXT:
        name = names[ord(character)]
        flip = (1, 0, 0, -1, x, baseline)
        pen = SVGPathPen(glyph_set, ntos=lambda v: f"{v:g}")
        glyph_set[name].draw(TransformPen(pen, flip))
        letters.append({"character": character, "d": pen.getCommands()})
        if character == "O":
            contours = flatten(glyph_set, name, flip)
            outer, inner = sorted(contours, key=lambda c: max(p[0] for p in c), reverse=True)
            xs, ys = [p[0] for p in outer], [p[1] for p in outer]
            centre = ((min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2)
            ring = {
                "centre": centre,
                "outer": rounded(to_radii(outer, centre), 1),
                "counter": rounded(to_radii(inner, centre), 1),
            }
        right = x + font["glyf"][name].xMax
        x += glyph_set[name].width

    bottom = baseline - min(font["glyf"][names[ord(c)]].yMin for c in TEXT)
    outlines = {
        "oval": ellipse(1, 0.82, -math.pi / 5),
        "cookie4": star(4, 0.78, 0.5),
        "cookie6": star(6, 0.8, 0.5),
        "cookie9": star(9, 0.8, 0.5),
    }
    data = {
        "width": right,
        "height": bottom,
        "letters": letters,
        "ring": ring,
        "signs": kana(),
        "footageMargin": FOOTAGE_MARGIN,
        "shapes": {name: rounded(unit_area(to_radii(o)), 4) for name, o in outlines.items()},
    }
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT.write_text(json.dumps(data) + "\n")
    print(f"{OUTPUT.relative_to(ROOT)}: {data['width']} x {data['height']}, O at {ring['centre']}")


if __name__ == "__main__":
    main()
