# ub-moji

[![License](https://img.shields.io/github/license/tpu-kanglabs/ub-moji)](./LICENSE)
[![CI](https://github.com/tpu-kanglabs/ub-moji/actions/workflows/ci.yaml/badge.svg)](https://github.com/tpu-kanglabs/ub-moji/actions/workflows/ci.yaml)
[![CD](https://github.com/tpu-kanglabs/ub-moji/actions/workflows/cd.yaml/badge.svg)](https://github.com/tpu-kanglabs/ub-moji/actions/workflows/cd.yaml)
[![Conventional Commits](https://img.shields.io/badge/Conventional%20Commits-1.0.0-%23FE5196?logo=conventionalcommits&logoColor=white)](https://conventionalcommits.org)

Website for ub-MOJI, a Japanese fingerspelling video dataset.

[![Dataset on HF](https://huggingface.co/datasets/huggingface/badges/resolve/main/dataset-on-hf-sm.svg)](https://huggingface.co/datasets/kanglabs/ub-MOJI)

Powered by Astro, React, Tailwind CSS, Radix UI, Lucide Icons, and Biome.

## Commands

[mise](https://mise.jdx.dev/) is essential for development.

| Step                 | Command        |
| -------------------- | -------------- |
| Install toolchain    | `mise i`       |
| Install dependencies | `pnpm install` |
| Start dev server     | `pnpm dev`     |
| Build                | `pnpm build`   |
| Preview              | `pnpm preview` |
| Code check           | `pnpm check`   |

To enable Google Analytics locally, set `PUBLIC_GA_MEASUREMENT_ID` in a `mise.local.toml` (see [mise environments](https://mise.jdx.dev/environments/)).

## Hero animation

The home page opens with a short match cut of fingerspelling hands that turns into the "O" of the wordmark. Its parts are independent:

| Part               | Source                                                 | Output                                                      |
| ------------------ | ------------------------------------------------------ | ----------------------------------------------------------- |
| Footage            | `scripts/hero-video/clips.toml` and `build.py`         | `src/assets/hero-hands.mp4` and `src/lib/hero/footage.json` |
| Shapes and letters | `scripts/hero-shapes/build.py` (Noto Sans JP outlines) | `src/lib/hero/shapes.json`                                  |
| Timing and motion  | `src/lib/hero/intro.ts`                                | –                                                           |

To change the footage, edit `clips.toml` and run the build with a local copy of the dataset ([uv](https://docs.astral.sh/uv/) and FFmpeg required, a few minutes on a CPU):

```sh
uv run scripts/hero-video/build.py /path/to/ub-MOJI
```

- `clips.toml` names shots by random ids. Map them to annotation ids in `scripts/hero-video/clips.local.toml`, which git ignores because annotation ids lead to participants.
- Only use signers who are part of a public release and agreed to face visibility.
- The build stops if a head could be inside a crop, but always check every frame of the result yourself before publishing it.
- `footage.json` carries the timing of the footage to the page, so the motion follows by itself when shots change length.
- The kana behind the hands are placed by `SIGNS` and the constants above it in `scripts/hero-shapes/build.py`. The footage contains the part inside the shape, so rebuild the shapes first and then the footage.

After regenerating them, format the JSON files with `pnpm exec biome format --write src/lib/hero`.

## Signer gallery

Below the hero, four signers show the characters of one word, one character at a time.

| Part                  | Source                                          | Output                                                                |
| --------------------- | ----------------------------------------------- | --------------------------------------------------------------------- |
| Stills and videos     | `scripts/signer-gallery/clips.toml`, `build.py` | `src/assets/signer-gallery` and `src/lib/signer-gallery/gallery.json` |
| Layout and its shares | `src/components/home/SignerGallery.astro`       | –                                                                     |
| Playback              | `src/lib/signer-gallery/player.ts`              | –                                                                     |

To change the footage, edit `clips.toml` and run the build. It needs an NVIDIA GPU and takes a few minutes, later runs about one:

```sh
uv run scripts/signer-gallery/build.py /path/to/ub-MOJI
pnpm exec biome format --write src/lib/signer-gallery
```

- Only use signers who agreed to face visibility. Recordings outside a public release also need the approval of the authors. Random ids work as above. The mapping goes to `scripts/signer-gallery/clips.local.toml`.
- Only the hand is taken from a recording. The outline behind it is drawn from a mask without the head. The build stops if a hand touches the face, but always check every frame of the result yourself before publishing it.
- Videos keep the crop fixed and the speed of the recording.

## Dataset overview

Below the gallery, the overview shows the size of the public release and one example of each subset. All of its figures and time spans come from `src/lib/dataset-overview/overview.json`; never edit them by hand. After a release, collect them from its tag in a local git clone of the dataset (needs git-lfs):

```sh
uv run scripts/dataset-overview/stats.py /path/to/ub-MOJI v26.09
pnpm exec biome format --write src/lib/dataset-overview
```

The hands are the middle frames of the annotated intervals. To change the examples, edit `scripts/dataset-overview/clips.toml`, collect the figures again and cut the hands out, which needs an NVIDIA GPU:

```sh
uv run scripts/dataset-overview/stills.py /path/to/ub-MOJI
```

The rules for footage are those of the signer gallery, with one more: only use recordings of the release.

## Contributing

Contributions are welcome! Please read the [contributing guide](https://github.com/tpu-kanglabs/.github/blob/main/.github/CONTRIBUTING.md) for details.
