import { defaultLocale, isLocale, locales, type Locale } from "@/lib/i18n";

export function normalizeBasePath(basePath: string): string {
  return basePath === "/" ? "" : basePath.replace(/\/$/, "");
}

export function withTrailingSlash(basePath: string): string {
  return basePath.replace(/\/?$/, "/");
}

/**
 * Parameter for `[...lang]` root. Default locale is represented as (undefined),
 * while other locales are represented as their locale code.
 */
export function toLangParam(locale: Locale): string | undefined {
  return locale === defaultLocale ? undefined : locale;
}

export function getLangStaticPaths() {
  return locales.map((lang) => ({ params: { lang: toLangParam(lang) } }));
}

function stripBase(pathname: string, basePath: string): string {
  const normalizedBase = normalizeBasePath(basePath);
  if (normalizedBase && pathname.startsWith(normalizedBase)) {
    const stripped = pathname.slice(normalizedBase.length);
    return stripped.length ? stripped : "/";
  }
  return pathname;
}

/** The path of the same page in another language. */
export function buildLocalePath(
  pathname: string,
  nextLocale: Locale,
  basePath: string,
): string {
  const normalizedPath = stripBase(
    pathname.startsWith("/") ? pathname : `/${pathname}`,
    basePath,
  );
  const hadTrailingSlash = normalizedPath.endsWith("/");
  const segments = normalizedPath.split("/").filter(Boolean);

  if (segments.length > 0 && isLocale(segments[0])) {
    segments.shift();
  }

  if (nextLocale !== defaultLocale) {
    segments.unshift(nextLocale);
  }

  const rebuilt = segments.length
    ? `/${segments.join("/")}${hadTrailingSlash ? "/" : ""}`
    : "/";
  return `${normalizeBasePath(basePath)}${rebuilt}`;
}

export function buildSectionIndexPath(
  section: string,
  locale: Locale,
  basePath = "/",
): string {
  const normalizedBase = normalizeBasePath(basePath);
  const localeSegment = locale === defaultLocale ? "" : `/${locale}`;
  return `${normalizedBase}${localeSegment}/${section}/`;
}

export function buildNewsArticlePath(
  locale: Locale,
  slug: string,
  basePath = "/",
): string {
  return `${buildSectionIndexPath("news", locale, basePath)}${slug}/`;
}

export function buildDefaultOgImagePath(
  locale: Locale,
  basePath = "/",
): string {
  return `${withTrailingSlash(basePath)}og/${locale}.png`;
}

export function buildNewsOgImagePath(
  locale: Locale,
  slug: string,
  basePath = "/",
): string {
  return `${withTrailingSlash(basePath)}og/news/${locale}/${slug}.png`;
}
