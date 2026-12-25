import { expect, type Locator, type Page, test } from "@playwright/test";
import { t } from "../../src/lib/i18n";
import gallery from "../../src/lib/signer-gallery/gallery.json" with {
  type: "json",
};

const home = "/ub-moji/";
const signers = ["A", "B", "C", "D"];

const cellOf = (page: Page, signer: string) =>
  page.getByTestId(`signer-${signer}`);
const choose = (page: Page, position: number) =>
  page.getByTestId("signer-gallery").locator("label").nth(position).click();
const outlineOf = async (page: Page) => {
  const box = await page.getByTestId("signer-plates").boundingBox();
  return box && { x: box.x, width: box.width, height: box.height };
};
const isPlaying = (cell: Locator) =>
  cell
    .locator("video")
    .evaluate((video: HTMLVideoElement) => !video.paused && !video.ended);

async function open(page: Page, path = home) {
  await page.goto(path);
  await page.getByTestId("signer-plates").scrollIntoViewIfNeeded();
}

// A still has half a palm of margin around the hand, 3.5–5% of the image.
// Pulling back to the path spends up to half of it.
const SPARE = 0.03;

/** The least room, in pixels, between a hand or its path and its cell's edge. */
function leastRoom(
  page: Page,
  position: number,
  view: "still" | "path",
  spare = 0,
) {
  const views = gallery.characters[position].views.map((v) => ({
    centre: view === "still" ? v.centre : [0.5, 0.5],
    size: v[view],
  }));
  return page.evaluate(
    ([views, position, spare]) => {
      const cells = [...document.querySelectorAll("[data-cell]")];
      const rooms = cells.flatMap((cell, index) => {
        const { centre, size } = views[index];
        const outer = cell.getBoundingClientRect();
        const media = cell
          .querySelector(`[data-still="${position}"]`)
          ?.getBoundingClientRect() as DOMRect;
        const x = media.left + centre[0] * media.width;
        const y = media.top + centre[1] * media.height;
        const w = (size[0] - 2 * spare) * media.width;
        const h = size[1] * media.height - 2 * spare * media.width;
        return [
          x - w / 2 - outer.left,
          outer.right - x - w / 2,
          y - h / 2 - outer.top,
          outer.bottom - y - h / 2,
        ];
      });
      return Math.min(...rooms);
    },
    [views, position, spare] as const,
  );
}

for (const { path, locale } of [
  { path: home, locale: "en" },
  { path: `${home}ja/`, locale: "ja" },
] as const) {
  test(`gallery introduces itself and stays still at ${path}`, async ({
    page,
  }) => {
    await open(page, path);
    const section = page.getByTestId("signer-gallery");
    await expect(
      section.getByRole("heading", { name: t(locale, "galleryTitle") }),
    ).toBeVisible();
    await expect(section.getByText(t(locale, "galleryNote"))).toBeVisible();
    await expect(section.getByRole("radio")).toHaveCount(4);
    await expect(section.getByRole("radio").first()).toBeChecked();
    await page.waitForTimeout(500);
    for (const signer of signers)
      expect(await isPlaying(cellOf(page, signer))).toBe(false);
  });
}

for (const viewport of [
  { width: 320, height: 640 },
  { width: 390, height: 844 },
  { width: 1280, height: 800 },
]) {
  test(`gallery reshapes inside a fixed outline and keeps hands whole at ${viewport.width}px`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await open(page);
    const outline = await outlineOf(page);
    const widths = new Set<number>();

    for (const position of gallery.characters.keys()) {
      await choose(page, position);
      // From the first moment of the change to well after its end.
      for (let step = 0; step < 6; step++) {
        expect(await leastRoom(page, position, "still", SPARE)).toBeGreaterThan(
          -1,
        );
        await page.waitForTimeout(150);
      }
      expect(await leastRoom(page, position, "still")).toBeGreaterThan(-1);
      expect(await outlineOf(page)).toEqual(outline);
      widths.add(
        Math.round((await cellOf(page, "A").boundingBox())?.width ?? 0),
      );

      await page
        .getByRole("button", { name: t("en", "galleryPlayAll") })
        .click();
      // Nothing moves before the whole path is in view.
      await expect(cellOf(page, "A")).toHaveAttribute("data-playing", "");
      expect(await leastRoom(page, position, "path")).toBeGreaterThan(-1);
    }
    expect(widths.size).toBeGreaterThan(2);
  });
}

test("hovering plays one signer and leaving brings the still back", async ({
  page,
}) => {
  await open(page);
  const cell = cellOf(page, "A");
  await cell.hover();
  await expect(cell).toHaveAttribute("data-playing", "");
  expect(await isPlaying(cellOf(page, "B"))).toBe(false);

  await page.getByTestId("signer-gallery").getByRole("heading").hover();
  await expect(cell).not.toHaveAttribute("data-playing", "");
  await expect(cell.locator("video")).toHaveCSS("opacity", "0");
  await expect(cell.locator("video")).toHaveJSProperty("currentTime", 0);
});

test("moving on plays the next signer, and a click stops it", async ({
  page,
}) => {
  await open(page);
  const [first, second] = [cellOf(page, "A"), cellOf(page, "B")];
  await first.hover();
  await expect(first).toHaveAttribute("data-playing", "");
  await second.hover();
  await expect(second).toHaveAttribute("data-playing", "");
  await expect(first).not.toHaveAttribute("data-playing", "");

  await second.click();
  await expect(second).not.toHaveAttribute("data-playing", "");
  await second.hover({ position: { x: 20, y: 20 } });
  await page.waitForTimeout(700);
  expect(await isPlaying(second)).toBe(false);
});

test("all four play together until another character is chosen", async ({
  page,
}) => {
  await open(page);
  const all = page.getByRole("button", { name: t("en", "galleryPlayAll") });
  await all.click();
  for (const signer of signers)
    await expect(cellOf(page, signer)).toHaveAttribute("data-playing", "");
  await expect(all).toHaveAttribute("aria-pressed", "true");

  // Only the choice changes; nothing starts by itself.
  await page.getByRole("radio").first().focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("radio").nth(1)).toBeChecked();
  await expect(all).toHaveAttribute("aria-pressed", "false");
  await page.waitForTimeout(500);
  for (const signer of signers) {
    await expect(cellOf(page, signer)).not.toHaveAttribute("data-playing", "");
    expect(await isPlaying(cellOf(page, signer))).toBe(false);
  }
});

test("a cell that slides under a resting mouse stays still", async ({
  page,
}) => {
  await open(page);
  const cell = await cellOf(page, "A").boundingBox();
  if (!cell) throw new Error("no cell");
  await page.mouse.move(cell.x + cell.width / 2, cell.y - 8);
  await page.evaluate(() => window.scrollBy(0, 60));
  await page.waitForTimeout(500);
  for (const signer of signers)
    expect(await isPlaying(cellOf(page, signer))).toBe(false);
});

test("keys toggle a signer, also with reduced motion", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page);
  const cell = cellOf(page, "B");
  await cell.hover();
  await page.waitForTimeout(300);
  expect(await isPlaying(cell)).toBe(false);

  await cell.getByRole("button").focus();
  await page.keyboard.press("Enter");
  await expect(cell).toHaveAttribute("data-playing", "");
  await page.keyboard.press("Enter");
  await expect(cell).not.toHaveAttribute("data-playing", "");
});

test.describe("on a touch screen", () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

  test("a tap plays a signer and another tap stops it", async ({ page }) => {
    await open(page);
    const cell = cellOf(page, "C");
    await cell.tap();
    await expect(cell).toHaveAttribute("data-playing", "");
    await cell.tap();
    await expect(cell).not.toHaveAttribute("data-playing", "");
  });
});
