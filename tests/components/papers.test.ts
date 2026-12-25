import { describePaperUrl, groupPapersByYear, type Paper } from "@/lib/papers";

const paper = (order: number, year: number): Paper => ({
  order,
  year,
  title: `Paper ${order}`,
  authors: "Author",
});

describe("papers", () => {
  it("groups by year from new to old and keeps the order within a year", () => {
    const groups = groupPapersByYear([
      paper(3, 2024),
      paper(2, 2025),
      paper(0, 2024),
      paper(1, 2025),
    ]);

    expect(
      groups.map(([year, papers]) => [year, papers.map(({ order }) => order)]),
    ).toEqual([
      [2025, [1, 2]],
      [2024, [0, 3]],
    ]);
  });

  it("names a link by its DOI, or else by its site", () => {
    expect(describePaperUrl("https://doi.org/10.3390/s26196044")).toBe(
      "doi.org/10.3390/s26196044",
    );
    expect(describePaperUrl("https://openaccess.thecvf.com/a/b.html")).toBe(
      "openaccess.thecvf.com",
    );
  });
});
