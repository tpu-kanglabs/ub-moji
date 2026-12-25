import { expect, test } from "@playwright/test";
import { datasetUrl } from "../../src/lib/dataset";
import { t } from "../../src/lib/i18n";

for (const [locale, path] of [
  ["en", "/ub-moji/"],
  ["ja", "/ub-moji/ja/"],
] as const) {
  test(`access section states the terms and links to Hugging Face (${locale})`, async ({
    page,
  }) => {
    await page.goto(path);

    const section = page.getByRole("region", {
      name: t(locale, "accessTitle"),
    });
    await expect(section.getByRole("term")).toHaveText(
      ["Purpose", "Privacy", "Sharing", "Citation"].map((term) =>
        t(locale, `access${term}`),
      ),
    );

    for (const [label, url] of [
      ["heroDatasetCta", datasetUrl],
      ["accessTermsLink", `${datasetUrl}/blob/main/LICENSE.md`],
      ["accessCardLink", `${datasetUrl}#data-structure`],
    ]) {
      await expect(
        section.getByRole("link", { name: t(locale, label) }),
      ).toHaveAttribute("href", url);
    }
  });

  test(`home sections follow one another in order (${locale})`, async ({
    page,
  }) => {
    await page.goto(path);
    await expect(page.locator("main h2")).toHaveText(
      ["gallery", "overview", "access", "citation"].map((section) =>
        t(locale, `${section}Title`),
      ),
    );
  });
}
