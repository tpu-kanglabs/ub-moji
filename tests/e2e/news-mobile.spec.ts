import { expect, test } from "@playwright/test";

const appBasePath = "/ub-moji";

for (const width of [320, 390]) {
  test(`keeps an article with a table and code within a ${width}px screen`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto(`${appBasePath}/ja/news/release-2609/`);

    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      ),
    ).toBeLessThanOrEqual(0);

    // Whatever is too wide scrolls on its own, also with the keyboard.
    const code = page.locator("article pre").last();
    await code.focus();
    await page.keyboard.press("ArrowRight");
    await expect
      .poll(() => code.evaluate((node) => node.scrollLeft))
      .toBeGreaterThan(0);

    const table = page.getByRole("region", { name: "表" });
    await expect(table.getByRole("table")).toBeVisible();
    await table.focus();
    await expect(table).toBeFocused();
    await expect(table).toHaveCSS("overflow-x", "auto");

    await expect(
      page.getByRole("link", { name: "ニュース一覧へ戻る" }),
    ).toHaveAttribute("href", `${appBasePath}/ja/news/`);
  });
}
