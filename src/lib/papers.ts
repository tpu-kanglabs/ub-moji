import type { CollectionEntry } from "astro:content";

export type Paper = CollectionEntry<"papers">["data"];

/** Newest year first; papers of the same year keep their given order. */
export function groupPapersByYear(papers: Paper[]): [number, Paper[]][] {
  const sorted = papers.toSorted(
    (left, right) => right.year - left.year || left.order - right.order,
  );
  return [...Map.groupBy(sorted, ({ year }) => year)];
}

/** Names where a link leads: the DOI, or else the site. */
export function describePaperUrl(url: string): string {
  const { hostname, pathname } = new URL(url);
  return hostname === "doi.org" ? hostname + pathname : hostname;
}
