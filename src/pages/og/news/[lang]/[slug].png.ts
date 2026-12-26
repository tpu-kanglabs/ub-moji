import type { APIRoute, InferGetStaticPropsType } from "astro";
import { getCollection } from "astro:content";
import { locales } from "@/lib/i18n";
import { getNewsEntrySlug, getPublishedNewsEntries } from "@/lib/news";
import { generateArticleOgp } from "@/lib/ogp";

export async function getStaticPaths() {
  const entries = await getCollection("news");
  return locales.flatMap((locale) =>
    getPublishedNewsEntries(entries, locale).map((entry) => ({
      params: { lang: locale, slug: getNewsEntrySlug(entry) },
      props: { locale, ...entry.data },
    })),
  );
}

type Props = InferGetStaticPropsType<typeof getStaticPaths>;

export const GET: APIRoute<Props> = async ({ props }) => {
  const png = await generateArticleOgp(props);
  return new Response(new Uint8Array(png), {
    headers: { "Content-Type": "image/png" },
  });
};
