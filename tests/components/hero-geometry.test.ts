import { describe, expect, it } from "vitest";
import {
  lastShape,
  oSize,
  shapeAt,
  toPath,
  toSidePath,
} from "@/lib/hero/geometry";
import wordmark from "@/lib/hero/shapes.json";

const { ring, shapes } = wordmark;

describe("hero shapes", () => {
  it("samples every outline at the same angles so any pair can morph", () => {
    const lengths = [ring.outer, ring.counter, ...Object.values(shapes)].map(
      (radii) => radii.length,
    );
    expect(new Set(lengths).size).toBe(1);
  });

  it("ends the morph on the O of the wordmark", () => {
    shapeAt(lastShape).forEach((radius, i) => {
      expect(radius * oSize).toBeCloseTo(ring.outer[i], 6);
    });
  });

  it("has a shape for every kana, all within the footage", () => {
    expect(lastShape).toBe(wordmark.signs.length);
    for (let position = 0; position <= lastShape; position += 0.1) {
      expect(Math.max(...shapeAt(position))).toBeLessThan(
        wordmark.footageMargin,
      );
    }
  });

  it("names the signs of yubimoji", () => {
    expect(wordmark.signs.map(({ character }) => character).join("")).toBe(
      "ゆびもじ",
    );
  });

  it("keeps the counter inside the O throughout", () => {
    ring.outer.forEach((radius, i) => {
      expect(ring.counter[i]).toBeLessThan(radius);
    });
  });
});

describe("toPath", () => {
  it("draws radii around the centre as one closed outline", () => {
    const radii = ring.outer.map(() => 10);
    const path = toPath({ x: 100, y: 50 }, radii);
    expect(path).toMatch(/^M110\.0 50\.0L.*Z$/);
    expect(path.split("L")).toHaveLength(radii.length);
  });
});

describe("toSidePath", () => {
  it("covers one side of the outline only", () => {
    const radii = ring.outer.map(() => 10);
    const xs = (side: "before" | "after") =>
      [...toSidePath({ x: 0, y: 0 }, radii, side).matchAll(/L(-?[\d.]+)/g)].map(
        ([, x]) => Number(x),
      );
    expect(Math.min(...xs("before"))).toBe(-10);
    expect(Math.max(...xs("before"))).toBeCloseTo(0);
    expect(Math.max(...xs("after"))).toBe(10);
  });
});
