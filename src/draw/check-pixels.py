#!/usr/bin/env python3
"""Pixel measurements for the Milo check tool, using the same method
that produced the spec evidence (measurements.md).

Reads a PNG path and a JSON list of queries on stdin, prints JSON
results on stdout. Pixel classes follow the spec exactly:
- orange fill: R 221-255, G 121-174, B 31-94
- cream fill: R 236-255, G 216-247, B 161-219, R-G 9-31, G-B 16-59
- dark outline: R < 110, G < 110, B < 170
- grey ground: near-neutral, 180-220, channels within 12
- pink nose: R > 230, G 130-175, B 120-160

No pixel is traced or copied. Every number is a measurement.
"""
import json
import sys

import numpy as np
from PIL import Image


def classes(arr):
    r = arr[:, :, 0].astype(int)
    g = arr[:, :, 1].astype(int)
    b = arr[:, :, 2].astype(int)
    orange = (r >= 221) & (r <= 255) & (g >= 121) & (g <= 174) & (b >= 31) & (b <= 94)
    cream = (
        (r >= 236) & (r <= 255) & (g >= 216) & (g <= 247) & (b >= 161) & (b <= 219)
        & ((r - g) >= 9) & ((r - g) <= 31) & ((g - b) >= 16) & ((g - b) <= 59)
    )
    dark = (r < 110) & (g < 110) & (b < 170)
    grey = (
        (np.abs(r - g) < 12) & (np.abs(g - b) < 12) & (r >= 180) & (r <= 220)
    )
    pink = (r > 230) & (g >= 130) & (g <= 175) & (b >= 120) & (b <= 160)
    cat = orange | cream | dark
    return {"orange": orange, "cream": cream, "dark": dark, "grey": grey, "pink": pink, "cat": cat}


def runs(mask):
    """Lengths of consecutive True runs in a 1-D boolean array."""
    out = []
    n = 0
    for v in mask:
        if v:
            n += 1
        elif n:
            out.append(n)
            n = 0
    if n:
        out.append(n)
    return out


def main():
    png = sys.argv[1]
    queries = json.load(sys.stdin)
    im = Image.open(png).convert("RGB")
    arr = np.array(im)
    h, w = arr.shape[0], arr.shape[1]
    c = classes(arr)
    results = {}
    # Callers pass figure coordinates, which can be fractional
    # (head width 217.6 at U 128). Slices need integers.
    iv = lambda v, d=0: int(round(v)) if isinstance(v, (int, float)) else d
    for name, q in queries.items():
        kind = q.get("kind")
        if kind == "rowFill":
            y = iv(q["y"])
            cls = q.get("cls", "cat")
            row = c[cls][y, :] if 0 <= y < h else np.zeros(w, dtype=bool)
            xs = np.where(row)[0]
            results[name] = (
                {"first": int(xs[0]), "last": int(xs[-1]), "span": int(xs[-1] - xs[0] + 1)}
                if len(xs) else {"first": None, "last": None, "span": 0}
            )
        elif kind == "rowDarkRuns":
            y, x0, x1 = iv(q["y"]), iv(q.get("x0", 0)), iv(q.get("x1", w))
            row = c["dark"][y, x0:x1] if 0 <= y < h else np.zeros(max(0, x1 - x0), dtype=bool)
            results[name] = {"runs": runs(row)}
        elif kind == "colDarkRuns":
            x, y0, y1 = iv(q["x"]), iv(q.get("y0", 0)), iv(q.get("y1", h))
            col = c["dark"][y0:y1, x] if 0 <= x < w else np.zeros(max(0, y1 - y0), dtype=bool)
            results[name] = {"runs": runs(col)}
        elif kind == "creamBbox":
            ys, xs = np.where(c["cream"])
            results[name] = (
                {"x0": int(xs.min()), "x1": int(xs.max()), "y0": int(ys.min()), "y1": int(ys.max()),
                 "w": int(xs.max() - xs.min() + 1), "h": int(ys.max() - ys.min() + 1)}
                if len(xs) else None
            )
        elif kind == "orangeBbox":
            ys, xs = np.where(c["orange"])
            results[name] = (
                {"x0": int(xs.min()), "x1": int(xs.max()), "y0": int(ys.min()), "y1": int(ys.max()),
                 "w": int(xs.max() - xs.min() + 1), "h": int(ys.max() - ys.min() + 1)}
                if len(xs) else None
            )
        elif kind == "greyRows":
            y0, y1 = iv(q.get("y0", 0)), iv(q.get("y1", h))
            rows = []
            for y in range(y0, min(y1, h)):
                n = int(c["grey"][y, :].sum())
                if n > 20:
                    xs = np.where(c["grey"][y, :])[0]
                    rows.append({"y": y, "count": n, "x0": int(xs[0]), "x1": int(xs[-1])})
            results[name] = {"rows": rows}
        elif kind == "lowestY":
            x0, x1 = iv(q.get("x0", 0)), iv(q.get("x1", w))
            cls = q.get("cls", "cat")
            sub = c[cls][:, x0:x1]
            ys = np.where(sub.any(axis=1))[0]
            results[name] = {"y": int(ys[-1])} if len(ys) else {"y": None}
        elif kind == "pixelNear":
            x, y, rad, cls = iv(q["x"]), iv(q["y"]), iv(q.get("r", 8)), q.get("cls", "dark")
            x0, x1 = max(0, x - rad), min(w, x + rad + 1)
            y0, y1 = max(0, y - rad), min(h, y + rad + 1)
            results[name] = {"present": bool(c[cls][y0:y1, x0:x1].any())}
        elif kind == "rowCatRuns":
            y, x0, x1 = iv(q["y"]), iv(q.get("x0", 0)), iv(q.get("x1", w))
            cls = q.get("cls", "cat")
            row = c[cls][y, x0:x1] if 0 <= y < h else np.zeros(max(0, x1 - x0), dtype=bool)
            out = []
            n = 0
            start = 0
            for i, v in enumerate(row):
                if v and n == 0:
                    start = i
                    n = 1
                elif v:
                    n += 1
                elif n:
                    out.append({"x0": int(x0 + start), "x1": int(x0 + start + n - 1), "span": int(n)})
                    n = 0
            if n:
                out.append({"x0": int(x0 + start), "x1": int(x0 + start + n - 1), "span": int(n)})
            results[name] = {"runs": out}
        elif kind == "darkCount":
            x0, y0, x1, y1 = iv(q["x0"]), iv(q["y0"]), iv(q["x1"]), iv(q["y1"])
            results[name] = {"count": int(c["dark"][y0:y1, x0:x1].sum())}
        elif kind == "colLowest":
            # Lowest row in [y0, y1] where the class is set at column x.
            x, y0, y1 = iv(q["x"]), iv(q.get("y0", 0)), iv(q.get("y1", h))
            cls = q.get("cls", "orange")
            col = c[cls][max(0, y0):min(h, y1), x] if 0 <= x < w else np.zeros(0, dtype=bool)
            ys = np.where(col)[0]
            results[name] = {"y": int(ys[-1] + max(0, y0))} if len(ys) else {"y": None}
        elif kind == "firstWideRow":
            # First row in [y0, y1] with a run of the class at least minW wide.
            # Skips the anti-aliased fringe above a shape, where the runs are a few px.
            y0, y1, minW = iv(q.get("y0", 0)), iv(q.get("y1", h)), iv(q.get("minW", 10))
            cls = q.get("cls", "cream")
            found = None
            for y in range(max(0, y0), min(h, y1)):
                if max(runs(c[cls][y, :]), default=0) >= minW:
                    found = y
                    break
            results[name] = {"y": found}
        else:
            results[name] = {"error": f"unknown query kind {kind}"}
    json.dump(results, sys.stdout)


if __name__ == "__main__":
    main()
