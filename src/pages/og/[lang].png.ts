import type { APIRoute } from "astro";
import { locales, resolveLocale } from "@/lib/i18n";
import { generateDefaultOgp } from "@/lib/ogp";

export function getStaticPaths() {
  return locales.map((lang) => ({ params: { lang } }));
}

export const GET: APIRoute = async ({ params }) => {
  const png = await generateDefaultOgp(resolveLocale(params.lang));
  return new Response(new Uint8Array(png), {
    headers: { "Content-Type": "image/png" },
  });
};
