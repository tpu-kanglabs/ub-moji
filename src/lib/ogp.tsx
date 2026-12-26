import fs from "node:fs/promises";
import path from "node:path";
import type { ReactNode } from "react";
import satori, { type Font } from "satori";
import sharp from "sharp";
import wordmark from "@/lib/hero/shapes.json";
import { type Locale, t } from "@/lib/i18n";
import { formatNewsDate } from "@/lib/news";

const size = { width: 1200, height: 630 };

// The light theme's colours in global.css, as hex because satori needs it.
const colors = {
  background: "#ffffff",
  foreground: "#0a0a0a",
  mutedForeground: "#737373",
  border: "#e5e5e5",
};

// satori reads TTF and WOFF, but not WOFF2 or variable fonts.
const fontFiles = [
  ["Geist", 400, "geist/dist/fonts/geist-sans/Geist-Regular.ttf"],
  ["Geist", 600, "geist/dist/fonts/geist-sans/Geist-SemiBold.ttf"],
  [
    "Noto Sans JP",
    400,
    "@fontsource/noto-sans-jp/files/noto-sans-jp-japanese-400-normal.woff",
  ],
  [
    "Noto Sans JP",
    600,
    "@fontsource/noto-sans-jp/files/noto-sans-jp-japanese-600-normal.woff",
  ],
] as const;

async function loadAssets() {
  const [logo, ...fonts] = await Promise.all([
    fs.readFile(path.resolve("src/assets/logo.png")),
    ...fontFiles.map(
      async ([name, weight, file]): Promise<Font> => ({
        name,
        weight,
        data: await fs.readFile(path.resolve("node_modules", file)),
      }),
    ),
  ]);
  const { width, height } = await sharp(logo).metadata();
  return {
    fonts,
    logo: {
      src: `data:image/png;base64,${logo.toString("base64")}`,
      aspectRatio: width / height,
    },
  };
}

type Assets = Awaited<ReturnType<typeof loadAssets>>;

// Read once per build.
let assets: Promise<Assets> | undefined;

async function renderPng(
  draw: (logo: (width: number) => ReactNode) => ReactNode,
): Promise<Buffer> {
  assets ??= loadAssets();
  const { fonts, logo } = await assets;
  const svg = await satori(
    <div
      style={{
        ...size,
        display: "flex",
        flexDirection: "column",
        boxSizing: "border-box",
        padding: "68px 80px",
        backgroundColor: colors.background,
        color: colors.foreground,
        fontFamily: "Geist, Noto Sans JP",
      }}
    >
      {draw((width) => (
        <img
          alt=""
          src={logo.src}
          width={width}
          height={Math.round(width / logo.aspectRatio)}
        />
      ))}
    </div>,
    { ...size, fonts },
  );
  return sharp(Buffer.from(svg)).png().toBuffer();
}

/**
 * Split a title where a line may break: after a space, and in Japanese after
 * the hiragana or punctuation that ends a phrase. satori has no counterpart to
 * the `word-break: auto-phrase` that the pages use.
 */
export function splitPhrases(title: string): string[] {
  return title.split(
    /(?<=\s)|(?<=[\p{sc=Hiragana}、。：）」])(?=[\p{L}\p{N}（「])(?![\p{sc=Hiragana}ー])/u,
  );
}

/** The home page's logo, wordmark and title. */
export function generateDefaultOgp(locale: Locale): Promise<Buffer> {
  const wordmarkWidth = 600;
  return renderPng((logo) => (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        flex: 1,
        alignItems: "center",
        justifyContent: "center",
        gap: 72,
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 32 }}>
        {logo(212)}
        <svg
          aria-hidden="true"
          width={wordmarkWidth}
          height={Math.round(
            (wordmarkWidth * wordmark.height) / wordmark.width,
          )}
          viewBox={`0 0 ${wordmark.width} ${wordmark.height}`}
          fill={colors.foreground}
        >
          <path d={wordmark.letters.map(({ d }) => d).join("")} />
        </svg>
      </div>
      <div style={{ display: "flex", fontSize: 44, fontWeight: 600 }}>
        {t(locale, "datasetTitle")}
      </div>
    </div>
  ));
}

export function generateArticleOgp({
  locale,
  publishedAt,
  tag,
  title,
}: {
  locale: Locale;
  publishedAt: Date;
  tag: string;
  title: string;
}): Promise<Buffer> {
  return renderPng((logo) => (
    <>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 18,
          fontSize: 34,
          fontWeight: 600,
        }}
      >
        {logo(76)}
        ub-MOJI
      </div>
      <div style={{ display: "flex", flex: 1, alignItems: "center" }}>
        <div
          style={{
            display: "block",
            fontSize: 58,
            fontWeight: 600,
            letterSpacing: "0.02em",
            lineHeight: 1.35,
            textWrap: "balance",
          }}
        >
          {splitPhrases(title).map((phrase) => (
            <span
              key={phrase}
              style={{ display: "inline-block", whiteSpace: "pre-wrap" }}
            >
              {phrase}
            </span>
          ))}
        </div>
      </div>
      <div
        style={{
          display: "flex",
          alignItems: "baseline",
          gap: 28,
          paddingTop: 32,
          borderTop: `2px solid ${colors.border}`,
          fontSize: 30,
          lineHeight: 1.4,
        }}
      >
        <span>{formatNewsDate(publishedAt, locale)}</span>
        <span style={{ color: colors.mutedForeground }}>{tag}</span>
      </div>
    </>
  ));
}
