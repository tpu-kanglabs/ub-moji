# /// script
# requires-python = ">=3.11"
# dependencies = ["pyarrow>=18"]
# ///
"""Collect the figures of the dataset overview from a released version of ub-MOJI.

    uv run scripts/dataset-overview/stats.py /path/to/ub-MOJI v26.09

Reads the files of that tag from the git history of a local clone, so the
result does not depend on what is checked out. Recordings that are not
part of the release are never counted.

  videos        entries of both metadata tables
  intervals     annotated intervals in the released continuous videos
  classes       classes that occur in the isolated clips
  participants  people who appear in at least one released video

Isolated clips are cut out of the intervals of continuous videos, so videos of
the subsets overlap in what they show.
"""

import argparse
import io
import json
import subprocess
import tomllib
from pathlib import Path

import pyarrow.parquet as pq

HERE = Path(__file__).parent
OVERVIEW = HERE.parents[1] / "src" / "lib" / "dataset-overview" / "overview.json"


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("dataset", type=Path, help="a git clone of ub-MOJI")
    parser.add_argument("version", help="tag of the release, such as v26.09")
    args = parser.parse_args()

    def git(*command: str, given: bytes | None = None) -> bytes:
        run = ["git", "-c", f"safe.directory={args.dataset.resolve()}", "-C", str(args.dataset), *command]
        return subprocess.run(run, input=given, check=True, capture_output=True).stdout

    def read(path: str) -> bytes:
        return git("lfs", "smudge", given=git("show", f"{args.version}:{path}"))

    def table(path: str) -> list[dict]:
        return pq.read_table(io.BytesIO(read(path))).to_pylist()

    isolated = table("isolated/metadata.parquet")
    continuous = table("continuous/metadata.parquet")
    recordings = tomllib.loads(read("annotations.toml").decode())
    released = {Path(row["file_name"]).stem for row in continuous}

    with open(HERE / "clips.toml", "rb") as file:
        examples = tomllib.load(file)
    with open(HERE / "clips.local.toml", "rb") as file:
        files = tomllib.load(file)

    def timeline(example: dict) -> dict:
        """How long an example is and when its characters start and end, in seconds."""
        name = Path(files[example["id"]]).stem
        if name not in released:
            raise SystemExit(f"{example['id']} is not part of {args.version}")
        intervals = [item["segment"] for item in recordings[name]["annotations"]]
        if len(intervals) != len(example["text"]):
            raise SystemExit(f"{example['id']} does not show {example['text']}")
        return {"text": example["text"], "duration": recordings[name]["duration"], "intervals": intervals}

    overview = {
        "version": args.version,
        "videos": len(isolated) + len(continuous),
        "intervals": sum(len(recordings[name]["annotations"]) for name in released if name in recordings),
        "classes": len({row["class_label"] for row in isolated}),
        "participants": len({row["participant_id"] for row in isolated + continuous}),
        "subsets": {
            "syllables": len(isolated),
            "sequences": sum(row["type"] == "sequence" for row in continuous),
            "words": sum(row["type"] == "word" for row in continuous),
        },
        "examples": {subset: timeline(example) for subset, example in examples.items()},
    }
    OVERVIEW.parent.mkdir(parents=True, exist_ok=True)
    OVERVIEW.write_text(json.dumps(overview, ensure_ascii=False, indent=2) + "\n")
    print(OVERVIEW.read_text())


if __name__ == "__main__":
    main()
