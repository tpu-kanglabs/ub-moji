import { expect, test } from "@playwright/test";

const appBasePath = "/ub-moji";

test.describe("without JavaScript", () => {
  test.use({ javaScriptEnabled: false });

  test("switches the language of a page and back", async ({ page }) => {
    await page.goto(`${appBasePath}/news/release-2609/`);

    await page.getByRole("button", { name: "Language" }).click();
    await page.getByRole("link", { name: "日本語" }).click();
    await expect(page).toHaveURL(`${appBasePath}/ja/news/release-2609/`);

    await page.getByRole("button", { name: "言語" }).click();
    await page.getByRole("link", { name: "English" }).click();
    await expect(page).toHaveURL(`${appBasePath}/news/release-2609/`);
  });
});

for (const width of [320, 1280]) {
  test(`the language menu opens below its button at ${width}px and closes`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto(`${appBasePath}/ja/`);
    const button = page.getByRole("button", { name: "言語" });
    const menu = page.getByRole("navigation", { name: "言語" });
    await expect(menu).toBeHidden();

    await button.click();
    await expect(menu).toBeVisible();
    const [buttonBox, menuBox] = await Promise.all([
      button.boundingBox(),
      menu.boundingBox(),
    ]);
    if (!buttonBox || !menuBox) throw new Error("The menu is not laid out.");
    const gap = menuBox.y - (buttonBox.y + buttonBox.height);
    expect(gap).toBeGreaterThanOrEqual(0);
    expect(gap).toBeLessThan(12);
    expect(menuBox.x + menuBox.width).toBeCloseTo(
      buttonBox.x + buttonBox.width,
      0,
    );

    await page.keyboard.press("Escape");
    await expect(menu).toBeHidden();

    await button.click();
    await page.mouse.click(10, 700);
    await expect(menu).toBeHidden();
  });
}
