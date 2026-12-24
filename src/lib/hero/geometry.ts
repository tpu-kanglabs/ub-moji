import { ring, shapes } from "./shapes.json";

export type Point = { x: number; y: number };

/** Outline as distances from its centre at equally spaced angles. */
export type Radii = readonly number[];

export const mix = (from: number, to: number, progress: number) =>
  from + (to - from) * progress;

export const scaleRadii = (radii: Radii, scale: number): Radii =>
  radii.map((radius) => radius * scale);

const rms = (radii: Radii) => Math.hypot(...radii) / Math.sqrt(radii.length);

/** Size of the O on the scale of the shapes, which all have the area of a unit circle. */
export const oSize = rms(ring.outer);

/** One shape per kana, in the order of `signs`; the O is simply the last of them. */
const morphOrder: Radii[] = [
  shapes.cookie9,
  shapes.oval,
  shapes.cookie4,
  shapes.cookie6,
  scaleRadii(ring.outer, 1 / oSize),
];

export const lastShape = morphOrder.length - 1;

/** Unit shape at a fractional position in the order. */
export function shapeAt(position: number): Radii {
  const index = Math.min(Math.floor(position), lastShape - 1);
  const [from, to] = [morphOrder[index], morphOrder[index + 1]];
  return from.map((radius, i) => mix(radius, to[i], position - index));
}

const directions = ring.outer.map((_, i) => {
  const angle = (2 * Math.PI * i) / ring.outer.length;
  return { x: Math.cos(angle), y: Math.sin(angle) };
});

export function toPath(centre: Point, radii: Radii, rotation = 0): string {
  const cos = Math.cos(rotation);
  const sin = Math.sin(rotation);
  const points = radii.map((radius, i) => {
    const { x, y } = directions[i];
    const px = centre.x + radius * (x * cos - y * sin);
    const py = centre.y + radius * (x * sin + y * cos);
    return `${px.toFixed(1)} ${py.toFixed(1)}`;
  });
  return `M${points.join("L")}Z`;
}

export const toSquarePath = ({ x, y }: Point, halfSide: number) =>
  `M${x - halfSide} ${y - halfSide}h${2 * halfSide}v${2 * halfSide}h${-2 * halfSide}Z`;

/** Everything beyond the outline on one side of its centre. */
export function toSidePath(
  centre: Point,
  radii: Radii,
  side: "before" | "after",
) {
  const sign = side === "before" ? -1 : 1;
  const far = 1e4;
  const facing = directions
    .map(({ x, y }, i) => ({ x: x * radii[i], y: y * radii[i] }))
    .filter(({ x }) => x * sign >= 0)
    .sort((a, b) => a.y - b.y)
    .map(
      ({ x, y }) =>
        `L${(centre.x + x).toFixed(1)} ${(centre.y + y).toFixed(1)}`,
    );
  return `M${centre.x} ${centre.y - far}${facing.join("")}V${centre.y + far}h${sign * far}v${-2 * far}Z`;
}
