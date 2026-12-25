import { expect, test } from "@playwright/test";
import { t } from "../../src/lib/i18n";

for (const [locale, path] of [
  ["en", "/ub-moji/papers/"],
  ["ja", "/ub-moji/ja/papers/"],
] as const) {
  test(`lists the papers by year with their details (${locale})`, async ({
    page,
  }) => {
    await page.goto(path);

    await expect(
      page.getByRole("heading", { level: 1, name: t(locale, "navPapers") }),
    ).toBeVisible();
    await expect(page.locator("main h2")).toHaveText(["2026", "2025", "2024"]);
    await expect(page.locator("main h3")).toHaveCount(9);

    const sensors = page
      .getByRole("region", { name: "2026" })
      .getByRole("listitem")
      .filter({ hasText: "Large Language Models" });
    await expect(sensors).toContainText(
      "Yousun Kang, Renta Kuzuyama, Naoto Tsuta, Ryota Murai, Duk Shin",
    );
    await expect(sensors).toContainText("Sensors 2026, 26(19), 6044");
    await expect(
      sensors.getByRole("link", { name: "doi.org/10.3390/s26196044" }),
    ).toHaveAttribute("href", "https://doi.org/10.3390/s26196044");
  });
}
