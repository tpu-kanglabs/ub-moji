import { authors, labUrl } from "@/lib/authors";
import { datasetTermsUrl, datasetUrl } from "@/lib/dataset";
import overview from "@/lib/dataset-overview/overview.json";
import { type Locale, t } from "@/lib/i18n";
import type { NewsEntry } from "@/lib/news";

function describeLab(locale: Locale) {
  return {
    "@type": "Organization",
    name: t(locale, "authorSectionAffiliation"),
    url: labUrl,
  };
}

/**
 * The dataset for Google Dataset Search. It has no DOI, because Hugging Face
 * issues a new one for each version.
 */
export function describeDataset(locale: Locale, url: string) {
  return {
    "@context": "https://schema.org",
    "@type": "Dataset",
    name: t(locale, "siteName"),
    description: t(locale, "siteDescription"),
    url,
    sameAs: datasetUrl,
    version: overview.version,
    license: datasetTermsUrl,
    conditionsOfAccess: t(locale, "heroAccessNote"),
    creator: authors.map(({ name, url }) => ({
      "@type": "Person",
      name,
      url,
      affiliation: describeLab(locale),
    })),
    publisher: describeLab(locale),
  };
}

export function describeNewsArticle({
  article,
  image,
  locale,
  url,
}: {
  article: NewsEntry["data"];
  image: string;
  locale: Locale;
  url: string;
}) {
  return {
    "@context": "https://schema.org",
    "@type": "NewsArticle",
    headline: article.title,
    description: article.summary,
    datePublished: article.publishedAt.toISOString().slice(0, 10),
    inLanguage: locale,
    image,
    url,
    author: describeLab(locale),
    publisher: describeLab(locale),
  };
}
