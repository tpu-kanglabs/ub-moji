import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { t } from "../../src/lib/i18n";

for (const [locale, path] of [
  ["en", "/ub-moji/"],
  ["ja", "/ub-moji/ja/"],
] as const) {
  test(`offers the logo files from the footer's media kit (${locale})`, async ({
    page,
  }) => {
    await page.goto(path);
    await page
      .getByTestId("site-footer")
      .getByRole("link", { name: t(locale, "navMediaKit") })
      .click();
    await expect(page).toHaveURL(`${path}media-kit/`);
    await expect(
      page.getByRole("heading", { level: 1, name: t(locale, "navMediaKit") }),
    ).toBeVisible();

    for (const [name, fileName] of [
      ["mediaKitSymbol", "ub-MOJI_logo.png"],
      ["mediaKitWide", "ub-MOJI_logo_wide.png"],
    ]) {
      const downloading = page.waitForEvent("download");
      await page
        .getByRole("link", {
          name: t(locale, "mediaKitDownload", { name: t(locale, name) }),
        })
        .click();
      const download = await downloading;
      expect(download.suggestedFilename()).toBe(fileName);

      const [received, original] = await Promise.all([
        download.path().then((file) => readFile(file)),
        readFile(`src/assets/media-kit/${fileName}`),
      ]);
      expect(received.equals(original)).toBe(true);
    }
  });
}
