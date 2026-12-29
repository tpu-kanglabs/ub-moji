import { expect, type Page, test } from "@playwright/test";
import { t } from "../../src/lib/i18n";

const site = "https://tpu-kanglabs.github.io/ub-moji";

const readStructuredData = async (page: Page) =>
  JSON.parse(
    (await page.locator('script[type="application/ld+json"]').textContent()) ??
      "",
  );

for (const path of [
  "",
  "news/",
  "papers/",
  "media-kit/",
  "news/release-2609/",
]) {
  test(`both languages of /${path} name each other`, async ({ page }) => {
    for (const prefix of ["", "ja/"]) {
      await page.goto(`/ub-moji/${prefix}${path}`);

      const alternates = await page
        .locator('link[rel="alternate"][hreflang]')
        .evaluateAll((links) =>
          links.map((link) => [
            link.getAttribute("hreflang"),
            link.getAttribute("href"),
          ]),
        );
      expect(alternates).toEqual([
        ["en", `${site}/${path}`],
        ["ja", `${site}/ja/${path}`],
        ["x-default", `${site}/${path}`],
      ]);
    }
  });
}

for (const [locale, path] of [
  ["en", ""],
  ["ja", "ja/"],
] as const) {
  test(`the ${locale} home page says what ub-MOJI is`, async ({ page }) => {
    await page.goto(`/ub-moji/${path}`);

    await expect(page).toHaveTitle(t(locale, "siteTitle"));
    expect(await readStructuredData(page)).toMatchObject({
      "@type": "Dataset",
      url: `${site}/${path}`,
    });
  });
}

test("a news article carries its date and address", async ({ page }) => {
  await page.goto("/ub-moji/ja/news/release-2609/");

  expect(await readStructuredData(page)).toMatchObject({
    "@type": "NewsArticle",
    datePublished: "2026-09-13",
    url: `${site}/ja/news/release-2609/`,
  });
});
