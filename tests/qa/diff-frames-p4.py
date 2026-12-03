#!/usr/bin/env python3
"""P4 proof helper: diff two kept-frame dirs pixel by pixel.

Usage: python3 tests/qa/diff-frames-p4.py <dirA> <dirB> [--zone x0,y0,x1,y1]
  --zone is the expected change zone in the B frame's pixel space
  (here: the Milo swept zone at 854x480). Reports per-frame differing
  pixels, the union bbox of all diffs, and how many diff pixels fall
  outside the zone (0 is the proof that only that character changed).

Prints one JSON object to stdout. Reads PNGs only, never writes.
"""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image


def load(d):
    files = sorted(p for p in Path(d).iterdir() if p.suffix.lower() == ".png")
    if not files:
        raise SystemExit(f"DIFF_FAIL no PNG frames in {d}")
    return [np.asarray(Image.open(f).convert("RGB")) for f in files], [f.name for f in files]


def main(argv):
    args = [a for a in argv if not a.startswith("--zone")]
    zone = None
    for a in argv:
        if a.startswith("--zone="):
            zone = tuple(int(v) for v in a[len("--zone="):].split(","))
    if len(args) != 2:
        raise SystemExit("usage: diff-frames-p4.py <dirA> <dirB> [--zone=x0,y0,x1,y1]")
    a_frames, names_a = load(args[0])
    b_frames, names_b = load(args[1])
    if names_a != names_b:
        raise SystemExit(f"DIFF_FAIL frame name lists differ: {names_a} vs {names_b}")
    per_frame = []
    total_diff = 0
    outside_zone = 0
    union = None  # [x0, y0, x1, y1] inclusive
    for i, (fa, fb) in enumerate(zip(a_frames, b_frames)):
        if fa.shape != fb.shape:
            raise SystemExit(f"DIFF_FAIL shape mismatch frame {i}: {fa.shape} vs {fb.shape}")
        diff = np.any(fa != fb, axis=2)
        n = int(diff.sum())
        total_diff += n
        bbox = None
        inside = None
        if n:
            ys, xs = np.nonzero(diff)
            bbox = [int(xs.min()), int(ys.min()), int(xs.max()), int(ys.max())]
            if union is None:
                union = list(bbox)
            else:
                union[0] = min(union[0], bbox[0])
                union[1] = min(union[1], bbox[1])
                union[2] = max(union[2], bbox[2])
                union[3] = max(union[3], bbox[3])
            if zone is not None:
                x0, y0, x1, y1 = zone
                in_zone = diff[y0:y1 + 1, x0:x1 + 1]
                inside = int(in_zone.sum())
                outside_zone += n - inside
            else:
                inside = None
        per_frame.append({
            "frame": i,
            "diff_pixels": n,
            "diff_pct_of_frame": round(100.0 * n / diff.size, 4),
            "bbox": bbox,
            "diff_pixels_inside_zone": inside,
        })
    h, w = a_frames[0].shape[:2]
    print(json.dumps({
        "frames": len(a_frames),
        "width": w,
        "height": h,
        "total_diff_pixels": total_diff,
        "frames_with_diff": sum(1 for f in per_frame if f["diff_pixels"] > 0),
        "union_bbox": union,
        "zone": list(zone) if zone else None,
        "diff_pixels_outside_zone": outside_zone,
        "per_frame": per_frame,
    }, indent=2))


if __name__ == "__main__":
    main(sys.argv[1:])
