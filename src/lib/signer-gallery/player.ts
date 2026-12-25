/** Rest between two rounds, so that the end of a movement can be read. */
const PAUSE = 900;
/** Matches the fade between still and video in SignerGallery.astro. */
const FADE = 250;

/**
 * Plays the cells of a gallery. Nothing moves until asked: hovering or pressing
 * a cell plays it, the button plays all four from the same moment.
 */
export function setUpGallery(root: HTMLElement) {
  const cells = [...root.querySelectorAll<HTMLElement>("[data-cell]")];
  const all = root.querySelector<HTMLButtonElement>("[data-play-all]");
  const videoOf = (cell: HTMLElement) =>
    cell.querySelector("video") as HTMLVideoElement;
  const calm = matchMedia("(prefers-reduced-motion: reduce)");

  let playing: HTMLElement[] = [];
  let hovered: HTMLElement | undefined;
  let next: ReturnType<typeof setTimeout> | undefined;

  const character = () =>
    root.querySelector<HTMLInputElement>("[data-character]:checked")?.value ??
    "0";

  function load(cell: HTMLElement) {
    const video = videoOf(cell);
    const still = cell.querySelector<HTMLElement>(
      `[data-still="${character()}"]`,
    );
    const source = still?.dataset.video;
    if (!still || !source || video.getAttribute("src") === source) return;
    video.style.cssText = still.style.cssText;
    video.src = source;
  }

  async function startRound() {
    const round = playing;
    // The view pulls back first: a hand may start outside the close one.
    const moves = round.flatMap((cell) => cell.getAnimations());
    await Promise.allSettled(moves.map(({ finished }) => finished));
    if (playing !== round) return;
    for (const cell of round) {
      const video = videoOf(cell);
      video.currentTime = 0;
      video.play().then(
        () => {
          // The still stays in front until there is a frame to replace it.
          const show = () => {
            if (playing === round) cell.dataset.playing = "";
          };
          if (video.requestVideoFrameCallback)
            video.requestVideoFrameCallback(show);
          else show();
        },
        // Playback was interrupted or refused; the still remains.
        () => {},
      );
    }
  }

  function play(wanted: HTMLElement[]) {
    clearTimeout(next);
    const former = playing;
    playing = wanted;
    for (const cell of former) if (!wanted.includes(cell)) rest(cell);
    for (const cell of wanted) load(cell);
    for (const cell of cells) {
      cell
        .querySelector("button")
        ?.setAttribute("aria-pressed", String(wanted.includes(cell)));
    }
    all?.setAttribute("aria-pressed", String(wanted.length > 1));
    startRound();
  }

  /** Bring the still back, then rewind behind it. */
  function rest(cell: HTMLElement) {
    delete cell.dataset.playing;
    const video = videoOf(cell);
    video.pause();
    setTimeout(() => {
      if (!playing.includes(cell) && video.readyState > 0)
        video.currentTime = 0;
    }, FADE);
  }

  const stop = () => play([]);

  for (const cell of cells) {
    videoOf(cell).addEventListener("ended", () => {
      const round = playing;
      if (!round.includes(cell)) return;
      if (!round.every((other) => videoOf(other).ended)) return;
      next = setTimeout(() => {
        if (playing === round) startRound();
      }, PAUSE);
    });

    // Not "pointerenter": it also fires when a cell slides under a resting mouse.
    cell.addEventListener("pointermove", ({ pointerType }) => {
      if (pointerType !== "mouse" || calm.matches) return;
      if (hovered === cell || playing.length > 1) return;
      hovered = cell;
      if (playing[0] !== cell) play([cell]);
    });
    cell.addEventListener("pointerleave", () => {
      if (hovered !== cell) return;
      hovered = undefined;
      if (playing.length === 1 && playing[0] === cell) stop();
    });
    cell.querySelector("button")?.addEventListener("click", () => {
      const alone = playing.length === 1 && playing[0] === cell;
      play(alone ? [] : [cell]);
    });
  }

  all?.addEventListener("click", () => {
    if (playing.length > 1) stop();
    else play(cells);
  });

  let near = false;
  root.addEventListener("change", () => {
    stop();
    hovered = undefined;
    // Let the old videos fade out before their successors take their place.
    setTimeout(() => {
      if (near && !playing.length) for (const cell of cells) load(cell);
    }, FADE);
  });

  new IntersectionObserver(([{ isIntersecting }]) => {
    near = isIntersecting;
    if (near) for (const cell of cells) load(cell);
    else if (playing.length) stop();
  }).observe(root);
}
