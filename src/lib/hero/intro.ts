import { type AnimationSequence, animate } from "motion";
import footage from "./footage.json";
import {
  lastShape,
  mix,
  oSize,
  type Point,
  scaleRadii,
  shapeAt,
  toPath,
  toSidePath,
  toSquarePath,
} from "./geometry";
import { footageMargin, ring } from "./shapes.json";

const SIDES = ["before", "after"] as const;

/** The logo's blue, which fills the shape behind the hands. */
const BLUE = "#55c2f1";

/** Seconds the shape takes to become the O, and by how much it overlaps the hand leaving. */
const REVEAL_DURATION = 1.2;
const REVEAL_AT = footage.exitStart - 0.1;

/** How far the shape turns, in radians, on its way from the first kana to the O. */
const TURN = 0.9;

/** Distance that letters keep from the O while they come out from behind it. */
const LETTER_GAP = 36;

/** How far left of the O the shape opens, in its radii, to balance it with the kana. */
const START_OFFSET = 0.4;

/** Size of the shape on the stage, which leaves room for the whole kana behind it. */
const SHAPE_SIZE = 0.9;

const VIDEO_TIMEOUT_MS = 2500;

const settle = [0.16, 1, 0.3, 1] as const;
const glide = [0.5, 0, 0.25, 1] as const;
const unfold = [0.35, 0, 0.2, 1] as const;

const oCentre: Point = { x: ring.centre[0], y: ring.centre[1] };

type Elements = ReturnType<typeof findElements>;

function findElements(hero: HTMLElement) {
  const find = <T extends Element>(selector: string) => {
    const element = hero.querySelector<T>(selector);
    if (!element) throw new Error(`Hero is missing ${selector}`);
    return element;
  };
  return {
    hero,
    stage: find<HTMLElement>("[data-hero-stage]"),
    logo: find<HTMLElement>("[data-hero-logo]"),
    video: find<HTMLVideoElement>("[data-hero-video]"),
    svg: find<SVGSVGElement>("[data-hero-wordmark] svg"),
    cover: find<SVGPathElement>("[data-hero-cover]"),
    shape: find<SVGPathElement>("[data-hero-shape]"),
    behind: find<SVGPathElement>("[data-hero-behind]"),
    signs: [...hero.querySelectorAll<SVGPathElement>("[data-hero-sign]")],
    o: find<SVGPathElement>("[data-hero-o]"),
    sides: SIDES.map((side) => ({
      side,
      window: find<SVGGElement>(`[data-hero-window=${side}]`),
      letters: find<SVGGElement>(`[data-hero-side=${side}]`),
      clip: find<SVGPathElement>(`[data-hero-clip=${side}]`),
    })),
  };
}

/** Start the footage, rejecting if it cannot play soon enough. */
async function startVideo(video: HTMLVideoElement) {
  const ready = new Promise<void>((resolve, reject) => {
    video.addEventListener("canplaythrough", () => resolve(), { once: true });
    video.addEventListener("error", () => reject(video.error), { once: true });
    setTimeout(() => reject(new Error("timeout")), VIDEO_TIMEOUT_MS);
  });
  video.src = video.dataset.src ?? "";
  video.load();
  await ready;
  await video.play();
}

/** Everything the timeline moves; `draw` turns it into outlines. */
const createState = () => ({
  /** Opening of the shape, 0 closed to 1 full size. */
  open: 0,
  /** Position in the shape order, the last of which is the O. */
  morph: 0,
  /** Visibility of the kana around the shape. */
  sign: 0,
  /** Plain blue over the footage once the hand has left. */
  plain: 0,
  /** From the shape at full size to the O of the wordmark: size, place, hole and colour. */
  reveal: 0,
  /** Letters leaving the O, 0 hidden behind it to 1 in place. */
  before: 0,
  after: 0,
  logo: 0,
});

/** Smooth step from 0 to 1 between two points of a progress. */
function between(from: number, to: number, progress: number) {
  const t = Math.min(Math.max((progress - from) / (to - from), 0), 1);
  return t * t * (3 - 2 * t);
}

function createRenderer(elements: Elements) {
  const { stage, logo, video, svg, cover, shape, behind } = elements;
  const { signs, sides } = elements;
  const stageBox = stage.getBoundingClientRect();
  const svgBox = svg.getBoundingClientRect();
  const unit = svgBox.width / svg.viewBox.baseVal.width;

  const startSize =
    (Math.min(stageBox.width, stageBox.height) / 2 / unit) * SHAPE_SIZE;
  const start: Point = {
    x: oCentre.x - START_OFFSET * startSize,
    y: (stageBox.top + stageBox.height / 2 - svgBox.top) / unit,
  };
  const glyphs = sides.map(({ letters }) =>
    [...letters.querySelectorAll("path")].map((path) => ({
      path,
      box: path.getBBox(),
    })),
  );
  const width = {
    before: oCentre.x,
    after: svg.viewBox.baseVal.width - oCentre.x,
  };

  return (state: ReturnType<typeof createState>) => {
    const { reveal } = state;
    const centre = {
      x: mix(start.x, oCentre.x, reveal),
      y: mix(start.y, oCentre.y, reveal),
    };
    // Shrinking by equal factors looks even, unlike shrinking by equal lengths.
    const size = startSize * (oSize / startSize) ** reveal * state.open;
    const outer = scaleRadii(shapeAt(state.morph), size);
    const hole = scaleRadii(
      ring.counter,
      (size / oSize) * between(0.2, 1, reveal),
    );
    const rotation = (state.morph / lastShape - 1) * TURN;
    const outline = toPath(centre, outer, rotation);
    const ringPath = outline + toPath(centre, hole);

    const halfSide = size * footageMargin;
    const x = (centre.x - halfSide) * unit;
    const y = (centre.y - halfSide) * unit;
    video.style.transform = `translate(${x}px, ${y}px) scale(${(2 * halfSide * unit) / svgBox.width})`;
    const covered = state.plain === 1;
    video.style.visibility = covered ? "hidden" : "visible";
    cover.setAttribute(
      "d",
      covered ? "" : toSquarePath(centre, halfSide * 1.05) + outline,
    );
    const ink = between(0.4, 1, reveal) * 100;
    shape.setAttribute("d", ringPath);
    shape.style.fill = `color-mix(in oklab, currentColor ${ink}%, ${BLUE})`;
    shape.style.opacity = `${state.plain}`;

    // The footage carries the kana inside the shape; this is the rest of it. It
    // follows the picture rather than the timeline, so that both always match.
    behind.setAttribute("d", toSquarePath(centre, 4 * startSize) + outline);
    const current = footage.signStarts.findLastIndex(
      (at) => at <= video.currentTime + 0.005,
    );
    signs.forEach((sign, i) => {
      const visible = i === current && state.sign > 0;
      sign.setAttribute("visibility", visible ? "visible" : "hidden");
      if (!visible) return;
      sign.setAttribute(
        "transform",
        `translate(${centre.x} ${centre.y}) scale(${size})`,
      );
      sign.setAttribute("opacity", `${state.sign}`);
    });

    // The letters come out from behind whatever the shape is at that moment.
    const edge = outer.map((radius) => radius + LETTER_GAP);
    sides.forEach(({ side, letters, clip }, i) => {
      const hidden = (1 - state[side]) * width[side];
      const offset =
        centre.x - oCentre.x + (side === "before" ? hidden : -hidden);
      letters.setAttribute(
        "transform",
        `translate(${offset} ${centre.y - oCentre.y})`,
      );
      clip.setAttribute("d", toSidePath(centre, edge, side));
      // A letter gains strength as it clears the O, so that none looks cut off.
      const reach = edge[side === "before" ? edge.length / 2 : 0];
      for (const { path, box } of glyphs[i]) {
        const near =
          side === "before"
            ? centre.x - (box.x + offset)
            : box.x + box.width + offset - centre.x;
        const clear = (near - reach) / box.width;
        path.style.fillOpacity = `${between(0.3, 1, clear)}`;
      }
    });

    // The logo follows the first letter out to the left.
    logo.style.opacity = `${between(0, 0.6, state.logo)}`;
    logo.style.transform = `translateX(${(1 - state.logo) * 60}%) scale(${mix(0.6, 1, state.logo)})`;
  };
}

async function play(elements: Elements) {
  const { hero, video, o, sides } = elements;
  const state = createState();
  const draw = createRenderer(elements);
  draw(state);
  o.style.visibility = "hidden";
  for (const { side, window } of sides) {
    window.setAttribute("clip-path", `url(#hero-${side})`);
  }
  video.style.display = "block";
  hero.dataset.intro = "playing";

  const exit = {
    at: footage.exitStart,
    duration: footage.exitEnd - footage.exitStart,
    ease: "linear",
  } as const;

  await animate(
    [
      [state, { open: 1 }, { at: 0, duration: 0.7, ease: settle }],
      [state, { sign: 1 }, { at: 0, duration: 0.3, ease: "linear" }],
      // Every kana has its own shape and both change together.
      ...footage.signStarts
        .slice(1)
        .map((at, i): AnimationSequence[number] => [
          state,
          { morph: i + 1 },
          { at, duration: 0.3, ease: settle },
        ]),
      [state, { sign: 0 }, exit],
      [state, { plain: 1 }, { ...exit, at: exit.at + 0.12, duration: 0.2 }],
      [
        state,
        { reveal: 1, morph: lastShape },
        { at: REVEAL_AT, duration: REVEAL_DURATION, ease: glide },
      ],
      [
        state,
        { before: 1 },
        { at: REVEAL_AT + 0.3, duration: 1.1, ease: unfold },
      ],
      [state, { after: 1 }, { at: REVEAL_AT + 0.3, duration: 1, ease: unfold }],
      [
        state,
        { logo: 1 },
        { at: REVEAL_AT + 0.65, duration: 0.9, ease: settle },
      ],
    ],
    { onUpdate: () => draw(state) },
  );
}

/** Return to the static markup, which is the finished wordmark. */
function finish(elements: Elements) {
  const { hero, logo, video, cover, shape, signs, o, sides } = elements;
  for (const element of [video, cover, shape, ...signs]) element.remove();
  o.style.removeProperty("visibility");
  logo.style.removeProperty("opacity");
  logo.style.removeProperty("transform");
  for (const { window, letters } of sides) {
    window.removeAttribute("clip-path");
    letters.removeAttribute("transform");
    for (const path of letters.querySelectorAll("path")) {
      path.style.removeProperty("fill-opacity");
    }
  }
  delete hero.dataset.intro;
}

export async function playIntro(hero: HTMLElement) {
  const elements = findElements(hero);
  try {
    // The footage is decoration: without it the wordmark simply appears.
    const canPlay = await startVideo(elements.video).then(
      () => true,
      () => false,
    );
    if (canPlay) await play(elements);
  } finally {
    finish(elements);
  }
}
