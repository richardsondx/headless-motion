#!/usr/bin/env python3
"""Blocker-gate pixel helper: count mouth-fill pixels in kept frames.

The only place the renderer can draw a dialogue mouth is faceSVG
(src/draw/face.mjs), whose open/oval mouths fill #7a2e2e. That hex
appears nowhere else in src/. So a rendered frame showing a mouth
must contain #7a2e2e pixels; a frame with zero such pixels shows no
faceSVG mouth at all. Reads PNGs only, never writes.

Usage: python3 tests/qa/mouth-pixel-check.py <framesDir>
Prints one JSON object: per-frame mouth-fill counts and the total.
"""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image

MOUTH_RGB = (0x7A, 0x2E, 0x2E)


def main(argv):
    if len(argv) != 1:
        raise SystemExit("usage: mouth-pixel-check.py <framesDir>")
    files = sorted(p for p in Path(argv[0]).iterdir() if p.suffix.lower() == ".png")
    if not files:
        raise SystemExit(f"MOUTH_FAIL no PNG frames in {argv[0]}")
    per_frame = []
    total = 0
    for f in files:
        arr = np.asarray(Image.open(f).convert("RGB"))
        n = int(((arr[:, :, 0] == MOUTH_RGB[0]) & (arr[:, :, 1] == MOUTH_RGB[1]) & (arr[:, :, 2] == MOUTH_RGB[2])).sum())
        total += n
        per_frame.append({"frame": f.stem, "mouth_fill_pixels": n})
    print(json.dumps({"frames": len(files), "mouth_fill_rgb": "#7a2e2e", "total_mouth_fill_pixels": total,
                      "frames_with_mouth_fill": sum(1 for p in per_frame if p["mouth_fill_pixels"] > 0),
                      "per_frame": per_frame}, indent=2))


if __name__ == "__main__":
    main(sys.argv[1:])
