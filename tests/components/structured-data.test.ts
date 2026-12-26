import { describeDataset, describeNewsArticle } from "@/lib/structured-data";

describe("describeDataset", () => {
  it.each(["en", "ja"] as const)(
    "meets the needs of Google Dataset Search in %s",
    (locale) => {
      const dataset = describeDataset(locale, "https://example.org/");

      expect(dataset.name).toBe("ub-MOJI");
      // Google ignores descriptions outside 50 to 5000 characters.
      expect(dataset.description.length).toBeGreaterThanOrEqual(50);
      expect(dataset.description.length).toBeLessThanOrEqual(5000);
      expect(dataset.creator.map(({ name }) => name)).toContain("Yousun Kang");
    },
  );
});

describe("describeNewsArticle", () => {
  it("gives the publication date as a whole day", () => {
    const article = describeNewsArticle({
      article: {
        isPublished: true,
        publishedAt: new Date("2026-09-13"),
        summary: "Summary",
        tag: "Release",
        title: "Title",
      },
      image: "https://example.org/image.png",
      locale: "en",
      url: "https://example.org/news/",
    });

    expect(article).toMatchObject({
      "@type": "NewsArticle",
      headline: "Title",
      datePublished: "2026-09-13",
    });
  });
});
