import en from "@/lib/locales/en.json" with { type: "json" };
import ja from "@/lib/locales/ja.json" with { type: "json" };

export const locales = ["en", "ja"] as const;
export type Locale = (typeof locales)[number];

export const defaultLocale: Locale = "en";

const translations: Record<Locale, Record<string, string>> = {
  en,
  ja,
};

export function isLocale(value: string): value is Locale {
  return (locales as readonly string[]).includes(value);
}

export function resolveLocale(value: string | null | undefined): Locale {
  return value && isLocale(value) ? value : defaultLocale;
}

export function getLocaleFromPath(pathname: string): Locale {
  const segment = pathname.split("/").filter(Boolean)[0];
  if (segment && isLocale(segment)) {
    return segment;
  }
  return defaultLocale;
}

/** Look up a text and fill in its {placeholders}. */
export function t(
  locale: Locale,
  key: string,
  values: Record<string, string | number> = {},
): string {
  const text =
    translations[locale]?.[key] || translations[defaultLocale]?.[key] || key;
  return text.replace(/\{(\w+)\}/g, (placeholder, name) =>
    String(values[name] ?? placeholder),
  );
}
