import sharp from "sharp";
import {
  generateArticleOgp,
  generateDefaultOgp,
  splitPhrases,
} from "@/lib/ogp";

/** Whether anything is drawn on the white background of this part. */
async function hasContent(
  image: Buffer,
  region: { left: number; top: number; width: number; height: number },
): Promise<boolean> {
  const part = await sharp(image).extract(region).flatten().toBuffer();
  const { channels } = await sharp(part).stats();
  return channels.some(({ min }) => min < 250);
}

describe("generateArticleOgp", () => {
  it.each([
    [
      "ja",
      "日本語指文字の動画データセットに関するとても長いお知らせの題名を追加",
    ],
    ["en", "A very long headline about the video dataset of fingerspelling"],
  ] as const)(
    "keeps a long %s title inside the margins",
    async (locale, title) => {
      const image = await generateArticleOgp({
        locale,
        publishedAt: new Date("2026-09-13"),
        tag: "Release",
        title,
      });

      const { width, height } = await sharp(image).metadata();
      expect([width, height]).toEqual([1200, 630]);

      const margins = [
        { left: 0, top: 0, width: 64, height: 630 },
        { left: 1136, top: 0, width: 64, height: 630 },
        { left: 0, top: 0, width: 1200, height: 48 },
        { left: 0, top: 582, width: 1200, height: 48 },
      ];
      for (const margin of margins) {
        expect(await hasContent(image, margin)).toBe(false);
      }

      const footer = { left: 64, top: 480, width: 1072, height: 100 };
      expect(await hasContent(image, footer)).toBe(true);
    },
  );
});

describe("generateDefaultOgp", () => {
  it("draws a different image for each language", async () => {
    const [en, ja] = await Promise.all([
      generateDefaultOgp("en"),
      generateDefaultOgp("ja"),
    ]);

    for (const image of [en, ja]) {
      const { width, height } = await sharp(image).metadata();
      expect([width, height]).toEqual([1200, 630]);
    }
    expect(en.equals(ja)).toBe(false);
  });
});

describe("splitPhrases", () => {
  it("breaks Japanese between phrases and keeps words whole", () => {
    expect(
      splitPhrases("ub-MOJI v26.09：5,000本以上の動画サンプルを追加"),
    ).toEqual([
      "ub-MOJI ",
      "v26.09：",
      "5,000本以上の",
      "動画サンプルを",
      "追加",
    ]);
    expect(splitPhrases("ub-MOJIを用いた研究論文が出版されました")).toEqual([
      "ub-MOJIを",
      "用いた",
      "研究論文が",
      "出版されました",
    ]);
  });

  it("breaks English at spaces only", () => {
    expect(splitPhrases("Using ub-MOJI v26.09: New")).toEqual([
      "Using ",
      "ub-MOJI ",
      "v26.09: ",
      "New",
    ]);
  });
});
