import { expect, test } from "@playwright/test";
import { t } from "../../src/lib/i18n";

test.use({ permissions: ["clipboard-read", "clipboard-write"] });

const clipboard = () => navigator.clipboard.readText();

test("citation copies the selected entry", async ({ page }) => {
  await page.goto("/ub-moji/");
  const section = page.getByTestId("citation-section");
  const copy = section.getByRole("button", {
    name: t("en", "citationCopyButton"),
  });

  await copy.click();
  await expect(section.getByRole("status")).toHaveText(
    t("en", "citationCopied"),
  );
  expect(await page.evaluate(clipboard)).toMatch(
    /^@InProceedings\{Murai_2025_ICCV,[\s\S]+\}\s*$/,
  );

  await section.getByRole("tab", { name: t("en", "citationDataset") }).click();
  await expect(section.getByRole("tabpanel")).toContainText("@misc{ubmoji2025");
  await copy.click();
  await expect
    .poll(() => page.evaluate(clipboard))
    .toMatch(/^@misc\{ubmoji2025,[\s\S]+\}\s*$/);
});

test("citation tabs can be switched with the keyboard", async ({ page }) => {
  await page.goto("/ub-moji/ja/");
  const section = page.getByTestId("citation-section");
  const paper = section.getByRole("tab", {
    name: t("ja", "citationPaper"),
    exact: true,
  });
  const dataset = section.getByRole("tab", {
    name: t("ja", "citationDataset"),
    exact: true,
  });

  await paper.focus();
  await page.keyboard.press("ArrowRight");
  await expect(dataset).toBeFocused();
  await expect(dataset).toHaveAttribute("aria-selected", "true");
  await expect(section.getByRole("tabpanel")).toContainText("@misc{ubmoji2025");

  await page.keyboard.press("ArrowRight");
  await expect(paper).toBeFocused();
  await expect(section.getByRole("tabpanel")).toContainText("@InProceedings");
});

test("citation entries separate every field with a comma", async ({ page }) => {
  await page.goto("/ub-moji/");
  const entries = await page
    .getByTestId("citation-section")
    .locator("[data-copy-text]")
    .evaluateAll((panels) =>
      panels.map((panel) => (panel as HTMLElement).dataset.copyText ?? ""),
    );
  expect(entries).toHaveLength(2);
  for (const entry of entries) {
    const fields = entry.split("\n").filter((line) => line.includes("="));
    expect(fields.length).toBeGreaterThan(0);
    for (const field of fields) expect(field).toMatch(/\},$/);
  }
});

for (const [locale, path] of [
  ["en", "/ub-moji/"],
  ["ja", "/ub-moji/ja/"],
] as const) {
  test(`citation controls stay on one line inside the column at 320px (${locale})`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 800 });
    await page.goto(path);
    const section = page.getByTestId("citation-section");
    const box = async (role: "tablist" | "button" | "tabpanel") => {
      const area = await section.getByRole(role).boundingBox();
      if (!area) throw new Error(`${role} is not visible`);
      return area;
    };
    const [tabs, copy, panel] = await Promise.all([
      box("tablist"),
      box("button"),
      box("tabpanel"),
    ]);
    expect(copy.x + copy.width).toBeLessThanOrEqual(panel.x + panel.width + 1);
    expect(copy.x).toBeGreaterThan(tabs.x + tabs.width);
  });
}
