import { render, screen } from "@testing-library/react";
import Header from "../../src/components/Header";

describe("Header language menu", () => {
  it.each([
    ["en", "/ub-moji/", "/ub-moji/", "/ub-moji/ja/"],
    ["ja", "/ub-moji/ja/", "/ub-moji/", "/ub-moji/ja/"],
    ["en", "/ub-moji/news/a/", "/ub-moji/news/a/", "/ub-moji/ja/news/a/"],
    ["ja", "/ub-moji/ja/news/a/", "/ub-moji/news/a/", "/ub-moji/ja/news/a/"],
  ] as const)(
    "on %s %s links to the page in each language",
    (locale, pathname, english, japanese) => {
      render(
        <Header basePath="/ub-moji" locale={locale} pathname={pathname} />,
      );

      for (const [language, name, href] of [
        ["en", "English", english],
        ["ja", "日本語", japanese],
      ]) {
        const link = screen.getByRole("link", { name, hidden: true });
        expect(link).toHaveAttribute("href", href);
        expect(link).toHaveAttribute("lang", language);
        expect(link).toHaveAttribute("hreflang", language);
        if (language === locale) {
          expect(link).toHaveAttribute("aria-current", "true");
        } else {
          expect(link).not.toHaveAttribute("aria-current");
        }
      }
    },
  );
});
