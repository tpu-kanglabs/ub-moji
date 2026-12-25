import { test, expect, type Page } from "@playwright/test";
import { authors } from "../../src/lib/authors";
import { t } from "../../src/lib/i18n";

const appBasePath = "/ub-moji";
const isHeroVideo = (url: URL) => url.pathname.includes("hero-hands");

async function expectFinishedWordmark(page: Page) {
  const wordmark = page.getByRole("img", { name: "ub-MOJI", exact: true });
  await expect(wordmark).toBeVisible();
  // The intro runs for about four seconds; leave slow CI machines headroom.
  await expect(page.getByTestId("hero")).not.toHaveAttribute(
    "data-intro",
    /.*/,
    {
      timeout: 15_000,
    },
  );
  await expect(page.locator("[data-hero-logo]")).toBeVisible();
  await expect(page.locator("[data-hero-sign]:visible")).toHaveCount(0);
  await expect(page.locator("[data-hero-letters]")).toHaveCSS(
    "visibility",
    "visible",
  );
}

for (const { path, locale } of [
  { path: "/", locale: "en" },
  { path: "/ja/", locale: "ja" },
] as const) {
  test(`hero plays once and rests on the wordmark at ${path}`, async ({
    page,
  }) => {
    await page.goto(`${appBasePath}${path}`);

    const hero = page.getByTestId("hero");
    await expect(hero).toHaveAttribute("data-intro", "playing");
    await expect(page.getByTestId("hero-video")).toBeVisible();
    // One kana at a time names the sign being shown.
    await expect(page.locator("[data-hero-sign]:visible")).toHaveCount(1);

    // The copy and link are there from the start, not after the intro.
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      t(locale, "datasetTitle"),
    );
    const cta = hero.getByRole("link", { name: t(locale, "heroDatasetCta") });
    await expect(cta).toHaveAttribute(
      "href",
      "https://huggingface.co/datasets/kanglabs/ub-MOJI",
    );
    await cta.click({ trial: true });
    await expect(hero).toHaveAttribute("data-intro", "playing");

    await expectFinishedWordmark(page);
    await expect(page.getByTestId("hero-video")).toHaveCount(0);
  });
}

for (const { path, locale } of [
  { path: "/", locale: "en" },
  { path: "/ja/", locale: "ja" },
] as const) {
  test(`hero names the authors and their affiliation at ${path}`, async ({
    page,
  }) => {
    await page.goto(`${appBasePath}${path}`);

    // Exactly one list on the page: the authors appear in the hero only.
    const list = page.getByRole("list", {
      name: t(locale, "authorSectionTitle"),
      exact: true,
    });
    await expect(list.getByRole("listitem")).toHaveText(
      authors.map(({ name }) => name),
    );
    for (const { name, url } of authors) {
      const link = list.getByRole("link", { name, exact: true });
      if (url) await expect(link).toHaveAttribute("href", url);
      else await expect(link).toHaveCount(0);
    }
    await expect(
      page.getByTestId("hero").getByText(t(locale, "authorSectionAffiliation")),
    ).toBeVisible();
  });
}

for (const viewport of [
  { width: 320, height: 640 },
  { width: 390, height: 760 },
  { width: 1280, height: 720 },
]) {
  test(`hero shows every kana whole at ${viewport.width}px`, async ({
    page,
  }) => {
    // Collect the outermost edges of the kana for as long as they are shown.
    // Start with the document: page.goto() waits for every image to load, by
    // which time the first kana may be gone.
    await page.addInitScript(() => {
      const box = (selector: string) =>
        document.querySelector(selector)?.getBoundingClientRect() as DOMRect;
      const seen = new Set<Element>();
      let least = Number.POSITIVE_INFINITY;
      const room = new Promise((resolve) => {
        const sample = () => {
          if (seen.size > 0 && !document.querySelector("[data-hero-sign]")) {
            resolve({ least, signs: seen.size });
            return;
          }
          for (const sign of document.querySelectorAll(
            '[data-hero-sign][visibility="visible"]',
          )) {
            seen.add(sign);
            const kana = sign.getBoundingClientRect();
            least = Math.min(
              least,
              kana.top - box("header").bottom,
              box("h1").top - kana.bottom,
              kana.left,
              innerWidth - kana.right,
            );
          }
          requestAnimationFrame(sample);
        };
        sample();
      });
      Object.assign(window, { room });
    });
    await page.setViewportSize(viewport);
    await page.goto(`${appBasePath}/ja/`);
    const room = await page.evaluate(
      () =>
        (
          window as unknown as {
            room: Promise<{ least: number; signs: number }>;
          }
        ).room,
    );
    expect(room.signs).toBe(4);
    expect(room.least).toBeGreaterThan(8);
  });
}

test("hero intro does not shift the layout", async ({ page }) => {
  await page.addInitScript(() => {
    Object.assign(window, { layoutShift: 0 });
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        (window as unknown as { layoutShift: number }).layoutShift += (
          entry as unknown as { value: number }
        ).value;
      }
    }).observe({ type: "layout-shift", buffered: true });
  });
  await page.goto(`${appBasePath}/`);
  const hero = page.getByTestId("hero");
  await expect(hero).toHaveAttribute("data-intro", "playing");
  const before = await hero.boundingBox();

  await expectFinishedWordmark(page);
  expect(await hero.boundingBox()).toEqual(before);
  const shift = await page.evaluate(
    () => (window as unknown as { layoutShift: number }).layoutShift,
  );
  expect(shift).toBeLessThan(0.01);
});

test("hero shows the wordmark when the footage fails to load", async ({
  page,
}) => {
  await page.route(isHeroVideo, (route) => route.abort());
  await page.goto(`${appBasePath}/`);
  await expectFinishedWordmark(page);
});

test("hero skips the intro and its footage with reduced motion", async ({
  page,
}) => {
  const requests: string[] = [];
  page.on("request", (request) => {
    if (isHeroVideo(new URL(request.url()))) requests.push(request.url());
  });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(`${appBasePath}/`, { waitUntil: "networkidle" });

  await expectFinishedWordmark(page);
  await expect(page.getByTestId("hero-video")).toBeHidden();
  expect(requests).toEqual([]);
});

test.describe("without JavaScript", () => {
  test.use({ javaScriptEnabled: false });

  test("hero shows the wordmark", async ({ page }) => {
    await page.goto(`${appBasePath}/`);
    await expectFinishedWordmark(page);
  });
});

test.describe("on a high-density screen", () => {
  test.use({ deviceScaleFactor: 3 });

  test("hero logo has enough pixels to stay sharp", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(`${appBasePath}/`);

    const [pixels, needed] = await page
      .locator("[data-hero-logo]")
      .evaluate(async (logo: HTMLImageElement) => {
        await logo.decode();
        const file = new Image();
        file.src = logo.currentSrc;
        await file.decode();
        return [file.naturalWidth, logo.clientWidth * devicePixelRatio];
      });
    expect(pixels).toBeGreaterThanOrEqual(needed);
  });
});
