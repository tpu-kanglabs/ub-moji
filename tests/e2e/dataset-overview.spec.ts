import { test, expect } from "@playwright/test";
import overview from "../../src/lib/dataset-overview/overview.json" with {
  type: "json",
};
import { t } from "../../src/lib/i18n";

const appBasePath = "/ub-moji";

for (const { path, locale } of [
  { path: "/", locale: "en" },
  { path: "/ja/", locale: "ja" },
] as const) {
  test(`dataset overview shows the figures of the release at ${path}`, async ({
    page,
  }) => {
    await page.goto(`${appBasePath}${path}`);
    const section = page.getByRole("region", {
      name: t(locale, "overviewTitle"),
    });

    await expect(section).toContainText(overview.version);
    await expect(section.getByRole("definition")).toHaveText(
      [
        overview.videos,
        overview.intervals,
        overview.classes,
        overview.participants,
      ].map((value) => value.toLocaleString(locale)),
    );
    for (const count of Object.values(overview.subsets)) {
      await expect(
        section.getByText(
          t(locale, "overviewCount", { count: count.toLocaleString(locale) }),
          { exact: true },
        ),
      ).toBeVisible();
    }
  });
}

test("dataset overview draws only annotated intervals in cyan", async ({
  page,
}) => {
  await page.goto(`${appBasePath}/`);
  const [syllables, sequences, words] = await page
    .getByTestId("dataset-figures")
    .locator(".timeline")
    .all();

  // Isolated clips come without annotations.
  await expect(syllables.locator(".interval")).toHaveCount(0);
  for (const [timeline, example] of [
    [sequences, overview.examples.sequences],
    [words, overview.examples.words],
  ] as const) {
    await expect(timeline.locator(".interval")).toHaveCount(
      example.intervals.length,
    );
    await expect(timeline.locator(".kana")).toHaveText([...example.text]);
    await expect(timeline).toHaveAttribute(
      "aria-label",
      new RegExp(`${example.text}.*${example.duration}`),
    );
  }

  // Every row carries the same scale, so none has to be read off another.
  for (const timeline of [syllables, sequences, words]) {
    await expect(timeline.locator(".tick.major")).toHaveText([
      "0",
      "2",
      "4",
      "6",
      t("en", "overviewSeconds", { seconds: 8 }),
    ]);
  }

  // All rows share one axis: a second is equally long in each of them.
  const scale = async (timeline: typeof words, seconds: number) =>
    ((await timeline.locator(".bar").first().boundingBox())?.width ?? 0) /
    seconds;
  const { sequences: sequence, words: word } = overview.examples;
  expect(await scale(sequences, sequence.duration)).toBeCloseTo(
    await scale(words, word.duration),
    0,
  );
});

for (const width of [320, 768, 1280]) {
  test(`dataset overview lines up hands, kana and intervals at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto(`${appBasePath}/`);
    const offsets = await page
      .getByTestId("dataset-figures")
      .locator(".sign")
      .evaluateAll((signs) =>
        signs.flatMap((sign) => {
          const box = (selector: string) =>
            sign.querySelector(selector)?.getBoundingClientRect() as DOMRect;
          const centre = ({ left, width }: DOMRect) => left + width / 2;
          const time = centre(sign.getBoundingClientRect());
          return [
            centre(box(".hand")) - time,
            centre(box(".kana")) - time,
            box(".kana").top - box(".hand").bottom,
          ];
        }),
      );
    expect(offsets).toHaveLength(30);
    expect(Math.max(...offsets.map(Math.abs))).toBeLessThan(1);
  });

  test(`dataset overview fits at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto(`${appBasePath}/ja/`);
    const section = page.getByTestId("dataset-figures");
    const overflow = await section.evaluate((element) =>
      [...element.querySelectorAll("dd, dt, h3, p, .kana, .hand")]
        .map((part) => part.getBoundingClientRect())
        .filter(({ left, right }) => left < -8 || right > innerWidth + 8),
    );
    expect(overflow).toEqual([]);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - innerWidth,
      ),
    ).toBeLessThanOrEqual(0);
  });
}
