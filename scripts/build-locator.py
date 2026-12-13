"""Rebuild or check the offline locator using unmodified OpenCV 4.12.0 XML.

This optional maintainer tool uses only the Python standard library. Read
public/locate/NOTICE.txt and LICENSE.txt before redistributing the tables.
"""
import argparse
import hashlib
import json
from pathlib import Path
import xml.etree.ElementTree as ET


SOURCES = {
    "face": ("lbpcascade_frontalface.xml", "529f217132809f287aaed5cd35dc00d9bc9b2afebe46dd1fe90ecb67f1daad0d"),
    "cat": ("lbpcascade_frontalcatface.xml", "392c289fece5ceef6a2050431e5fee399d38c6d2dd3d2f5030760b1047f242b1"),
}
TARGET = Path(__file__).resolve().parents[1] / "src/lib/locator/tables.json"


def convert(source, expected):
    xml = source.read_bytes().replace(b"\r\n", b"\n")
    if hashlib.sha256(xml).hexdigest() != expected:
        raise ValueError(f"{source.name} differs from the pinned 4.12.0 input")
    tree = ET.fromstring(xml).find("cascade")
    rects = [list(map(int, f.findtext("rect").split())) for f in tree.findall("features/_")]
    stages = []
    for stage in tree.findall("stages/_"):
        rows = []
        for weak in stage.findall("weakClassifiers/_"):
            nodes = list(map(int, weak.findtext("internalNodes").split()))
            leaves = [round(float(n), 8) for n in weak.findtext("leafValues").split()]
            if len(nodes) != 11 or nodes[:2] != [0, -1] or len(leaves) != 2:
                raise ValueError("Unexpected LBP decision tree")
            rows.append(rects[nodes[2]] + nodes[3:] + leaves)
        stages.append({"t": round(float(stage.findtext("stageThreshold")), 8), "r": rows})
    return stages


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder", type=Path, help="directory with the two upstream XML files")
    parser.add_argument("--write", action="store_true", help="regenerate instead of checking")
    args = parser.parse_args()
    tables = {key: convert(args.folder / name, digest) for key, (name, digest) in SOURCES.items()}
    text = json.dumps(tables, separators=(",", ":")) + "\n"
    if args.write:
        TARGET.write_bytes(text.encode("utf-8"))
    elif TARGET.read_text(encoding="utf-8") != text:
        raise SystemExit("Locator tables differ. Review the inputs before regenerating.")
    print("Verified both OpenCV classifiers and the local tables.")


if __name__ == "__main__":
    main()
