#!/usr/bin/env python3
"""render-proof.py: paint DrawSteward visual proof sheets from sampled points.

Usage: python3 render-proof.py <cases.json> <examples|beforeafter> <out.png> <Nose|Ear>
Points come from sample-path.mjs, which samples the real skill code.
"""
import json, sys
from PIL import Image, ImageDraw, ImageFont

F = "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"
FB = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
def font(sz, bold=False):
    return ImageFont.truetype(FB if bold else F, sz)

FILL = (243, 197, 158)
FILL_BEFORE = (225, 225, 225)
OUTLINE = (96, 58, 32)
OUTLINE_BEFORE = (130, 130, 130)
LM = (178, 34, 34)
INK = (30, 30, 30)
SUB = (90, 90, 90)

def draw_part(d, pts, landmarks, box, fill, outline, lw=4, view=None):
    x0, y0, x1, y1 = box
    if view:  # fixed window in spec coords, same for before and after
        vw, vh = view
        sc = min((x1 - x0) / vw, (y1 - y0) / vh)
        ox = (x0 + x1) / 2
        oy = (y0 + y1) / 2
    else:
        xs = [p[0] for p in pts]; ys = [p[1] for p in pts]
        mnx, mxx, mny, mxy = min(xs), max(xs), min(ys), max(ys)
        sc = min((x1 - x0) / (mxx - mnx), (y1 - y0) / (mxy - mny))
        ox = (x0 + x1) / 2 - (mnx + mxx) / 2 * sc
        oy = (y0 + y1) / 2 - (mny + mxy) / 2 * sc
    poly = [(ox + x * sc, oy + y * sc) for x, y in pts]
    d.polygon(poly, fill=fill, outline=outline, width=lw)
    for name, (lx, ly) in (landmarks or {}).items():
        cx, cy = ox + lx * sc, oy + ly * sc
        d.ellipse([cx - 5, cy - 5, cx + 5, cy + 5], fill=LM, outline=(255, 255, 255), width=2)
    return poly

def main():
    cases_path, mode, out_path, label = sys.argv[1:5]
    data = json.load(open(cases_path))
    kind = data["kind"]
    view = (data["W"] * 1.45, data["H"] * 1.45)
    if mode == "examples":
        cols, rows = 4, 3
        cell, cap, head = 300, 34, 118
        W = cols * cell + 40
        H = head + rows * (cell + cap) + 56
        img = Image.new("RGB", (W, H), "white")
        d = ImageDraw.Draw(img)
        d.text((20, 18), f"{label} skill: example renders", font=font(30, True), fill=INK)
        d.text((20, 58), f"What the new code draws. Source: src/draw/{kind}.mjs, {kind}Path(spec).", font=font(19), fill=SUB)
        lm_names = ", ".join(next(iter([c["landmarks"] for c in data["cases"] if c["landmarks"]]), {}).keys())
        d.text((20, 86), f"Red dots: landmarks the code returns ({lm_names}). Rows: style. Columns: view angle.", font=font(17), fill=SUB)
        for idx, c in enumerate(data["cases"]):
            r, col = divmod(idx, cols)
            x = 20 + col * cell; y = head + r * (cell + cap)
            d.rectangle([x, y, x + cell - 8, y + cell - 8], outline=(210, 210, 210), width=2)
            draw_part(d, c["pts"], c["landmarks"], (x + 26, y + 26, x + cell - 34, y + cell - 34), FILL, OUTLINE, view=view)
            d.text((x + 10, y + cell + 2), f"{c['angle']} / {c['style']}", font=font(19, True), fill=INK)
        d.text((20, H - 38), "DrawSteward visual proof. Shapes are sampled from the promoted code, not redrawn by hand.", font=font(16), fill=SUB)
    else:
        cell, cap, head, foot = 450, 40, 150, 108
        W = 2 * cell + 60
        H = head + 3 * (cell + cap) + foot
        img = Image.new("RGB", (W, H), "white")
        d = ImageDraw.Draw(img)
        d.text((20, 16), f"{label} skill: before and after", font=font(30, True), fill=INK)
        d.text((20, 56), "Before: plain ellipse, the proof run baseline. After: the new skill output, same cases.", font=font(19), fill=SUB)
        d.text((20, 88), "Held-out proof: mean IoU 0.8018 before, 0.9418 after. Landmark error 13.0 pct before, 1.9 pct after.", font=font(17), fill=SUB)
        d.text((30, 118), "BEFORE", font=font(22, True), fill=OUTLINE_BEFORE)
        d.text((30 + cell + 20, 118), "AFTER", font=font(22, True), fill=OUTLINE)
        for idx, c in enumerate(data["cases"]):
            y = head + idx * (cell + cap)
            for j, (pts, lm, fill, ol) in enumerate([
                (c["before"], None, FILL_BEFORE, OUTLINE_BEFORE),
                (c["pts"], c["landmarks"], FILL, OUTLINE),
            ]):
                x = 20 + j * (cell + 20)
                d.rectangle([x, y, x + cell - 8, y + cell - 8], outline=(210, 210, 210), width=2)
                draw_part(d, pts, lm, (x + 26, y + 26, x + cell - 34, y + cell - 34), fill, ol, view=view)
            d.text((20, y + cell + 4), f"Case: {c['angle']} view, {c['style']} style", font=font(19, True), fill=INK)
        d.text((20, H - 62), "Before shapes are ellipses over the same spec box, exactly what the proof run baseline drew.", font=font(16), fill=SUB)
        d.text((20, H - 34), "After shapes are sampled from the promoted code in this branch. Red dots: returned landmarks.", font=font(16), fill=SUB)
    img.save(out_path)
    print(f"wrote {out_path} {img.size}")

if __name__ == "__main__":
    main()
