import { expect, test } from "@playwright/test";

const appBasePath = "/ub-moji";

test("shows the default-locale news index and opens an article", async ({
  page,
}) => {
  await page.goto(`${appBasePath}/news/`);

  await expect(
    page.getByRole("heading", { name: "News", level: 1 }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Release of version 25.09" }),
  ).toBeVisible();
  await expect(page.getByText("Add new data for voiced sounds")).toBeVisible();

  await page.getByRole("link", { name: /Release of version 25.09/ }).click();

  await expect(page).toHaveURL(`${appBasePath}/news/release-2509/`);
  await expect(
    page.getByRole("heading", { name: "Release of version 25.09" }),
  ).toBeVisible();
});

test("lists the articles from new to old with a date and a category", async ({
  page,
}) => {
  await page.goto(`${appBasePath}/ja/news/`);

  const items = page.locator("main li");
  const dates = await items
    .locator("time")
    .evaluateAll((times) => times.map((time) => time.getAttribute("datetime")));
  expect(dates).toHaveLength(await items.count());
  expect(dates).toEqual(dates.toSorted().reverse());

  const release = items.filter({ hasText: "バージョン 25.09のリリース" });
  await expect(release.locator("time")).toHaveText("2025年9月23日");
  await expect(release.getByText("Release", { exact: true })).toBeVisible();

  // The whole row leads to the article, not only its title.
  await expect(release).toContainText("濁音・半濁音・長音の追加");
  await release.click();
  await expect(page).toHaveURL(`${appBasePath}/ja/news/release-2509/`);
});
