#!/usr/bin/env python3
"""Blocker-gate pixel helper: measure the mouth in rendered frames.

The only place the renderer can draw a dialogue mouth is faceSVG
(src/draw/face.mjs, in-page copy in src/renderer/runtime.mjs), whose
open/oval mouths fill #7a2e2e. That hex appears nowhere else in src/,
so #7a2e2e pixels in a frame belong to a mouth, and only a mouth.
A smile mouth is a stroke only: zero fill pixels.

The two heads sit at x ~1000 (Milo, shoulder [1000,600]) and x ~1350
(Nia, shoulder [1350,600]); the rig rotates each head about its
shoulder, so a head centre can wander ~100 px from its rest x, but
never across the midpoint x=1175. So fill pixels with x < 1175 are
Milo's mouth and x >= 1175 are Nia's. (Title text and the bar contain
no #7a2e2e, so no y restriction is needed.)

Per PNG frame (filename stem is the frame number) and per side this
reports: fill pixel count, the fill bounding box (w, h), and centroid.
Shape classification lives in the gate script, which owns the
expected mouth per frame; this helper only measures pixels.

Usage: python3 tests/qa/measure-mouth.py <framesDir>
Prints one JSON object. Reads PNGs only, never writes.
"""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image

MOUTH_RGB = (0x7A, 0x2E, 0x2E)
SPLIT_X = 1175


def measure_side(mask):
    ys, xs = np.nonzero(mask)
    if len(xs) == 0:
        return {"fill_pixels": 0, "bbox": None, "bbox_w": 0, "bbox_h": 0, "centroid": None}
    return {
        "fill_pixels": int(len(xs)),
        "bbox": [int(xs.min()), int(ys.min()), int(xs.max()), int(ys.max())],
        "bbox_w": int(xs.max() - xs.min() + 1),
        "bbox_h": int(ys.max() - ys.min() + 1),
        "centroid": [round(float(xs.mean()), 1), round(float(ys.mean()), 1)],
    }


def main(argv):
    if len(argv) != 1:
        raise SystemExit("usage: measure-mouth.py <framesDir>")
    files = sorted(p for p in Path(argv[0]).iterdir() if p.suffix.lower() == ".png")
    if not files:
        raise SystemExit(f"MOUTH_FAIL no PNG frames in {argv[0]}")
    per_frame = []
    for f in files:
        arr = np.asarray(Image.open(f).convert("RGB"))
        fill = (arr[:, :, 0] == MOUTH_RGB[0]) & (arr[:, :, 1] == MOUTH_RGB[1]) & (arr[:, :, 2] == MOUTH_RGB[2])
        milo = measure_side(fill[:, :SPLIT_X])
        nia = measure_side(fill[:, SPLIT_X:])
        # Nia bbox x is relative to the split; shift back to frame coords.
        if nia["bbox"] is not None:
            nia["bbox"][0] += SPLIT_X
            nia["bbox"][2] += SPLIT_X
            nia["centroid"][0] += SPLIT_X
        per_frame.append({
            "frame": int(f.stem),
            "milo-1": milo,
            "nia-1": nia,
            "total_fill_pixels": int(fill.sum()),
        })
    print(json.dumps({
        "frames": len(files),
        "mouth_fill_rgb": "#7a2e2e",
        "split_x": SPLIT_X,
        "total_mouth_fill_pixels": sum(p["total_fill_pixels"] for p in per_frame),
        "per_frame": per_frame,
    }, indent=2))


if __name__ == "__main__":
    main(sys.argv[1:])
