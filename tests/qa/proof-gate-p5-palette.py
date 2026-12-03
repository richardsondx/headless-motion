#!/usr/bin/env python3
"""Palette Delta E sampler for the P5 proof gate.

Usage: proof-gate-p5-palette.py <frame.png> <cameraBox.json> <characters.json>

Maps each character's scene-space torso point through the shot camera
box into frame pixels, crops a torso box, and reports, per character:
the median CIE76 Delta E of the 5% of crop pixels closest to the
expected fur colour, and the fraction of crop pixels within Delta E 3.
Prints one JSON object: {"frameSize": [w, h], "measurements": [...]}.
"""
import json
import math
import sys

from PIL import Image


def srgb_to_lab(rgb):
    r, g, b = (c / 255.0 for c in rgb)

    def f(c):
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4

    r, g, b = f(r), f(g), f(b)
    x = (r * 0.4124 + g * 0.3576 + b * 0.1805) / 0.95047
    y = (r * 0.2126 + g * 0.7152 + b * 0.0722) / 1.0
    z = (r * 0.0193 + g * 0.1192 + b * 0.9505) / 1.08883

    def g2(t):
        return t ** (1 / 3) if t > 0.008856 else 7.787 * t + 16 / 116

    fx, fy, fz = g2(x), g2(y), g2(z)
    return (116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz))


def de76(a, b):
    la, lb = srgb_to_lab(a), srgb_to_lab(b)
    return math.sqrt(sum((p - q) ** 2 for p, q in zip(la, lb)))


def hexrgb(h):
    return tuple(int(h[i:i + 2], 16) for i in (1, 3, 5))


def main():
    png, cam_json, chars_json = sys.argv[1], sys.argv[2], sys.argv[3]
    cam = json.loads(cam_json)
    chars = json.loads(chars_json)
    im = Image.open(png).convert("RGB")
    fw, fh = im.size
    sx, sy = fw / cam["w"], fh / cam["h"]
    out = {"frameSize": [fw, fh], "measurements": []}
    for ch in chars:
        cx = int((ch["sceneX"] - cam["x"]) * sx)
        cy = int((ch["sceneY"] - cam["y"]) * sy)
        hw, hh = max(8, int(60 * sx)), max(8, int(90 * sy))
        box = im.crop((max(0, cx - hw), max(0, cy - hh), min(fw, cx + hw), min(fh, cy + hh)))
        exp = hexrgb(ch["fur"])
        ds = sorted(de76(p, exp) for p in box.getdata())
        n = len(ds)
        k = max(1, n // 20)
        out["measurements"].append({
            "instanceId": ch["instanceId"],
            "characterId": ch["characterId"],
            "expectedFur": ch["fur"],
            "cropCentreFramePx": [cx, cy],
            "cropPixels": n,
            "closest5MedianDeltaE": round(ds[k // 2], 3),
            "fractionWithin3": round(sum(1 for d in ds if d < 3) / n, 3),
        })
    print(json.dumps(out))


if __name__ == "__main__":
    main()
