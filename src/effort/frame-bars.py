#!/usr/bin/env python3
"""Measure the six Drawing Effort frame bars on one rendered frame.

Usage: python3 frame-bars.py <frame.png> [--scene <scene.json>] [--out <report.json>]

Source: Gemini 4 Neon review, Nov 20 2026 (better vs busier). The old
metric counted shapes in the scene JSON and passed clutter at 100%.
These bars measure the rendered 854x480 frame instead. Shape count
is a budget ceiling, never a pass bar here.

Needs: system python3 with OpenCV, numpy, and Pillow. The engine
venv does NOT have cv2, so this driver uses system python3. That is
a known deviation, recorded here and in docs/effort.md.

Zones are fractions of the 854x480 frame:
  sky: y 0-0.35, mountain band: y 0.35-0.65, water: y 0.65-1.0.
  outer water: water where x < 0.25 or x > 0.75.
  foreground corners: y > 0.85 and x < 0.25 or x > 0.75.
Hero mask: when the scene names meta.heroIds (or --hero-ids is
given), the mask is the union of those nodes rasterised at frame
scale (rects, ellipses, polygons from their d points, paths drawn
through their d points at stroke width). That is the real hero
shape, not its bounding box: a bounding box around a tiny
fisherman is mostly mountain and lake, which made the contrast
bar meaningless. When no hero ids exist, the mask is the hero
box: scene.meta.heroBox in scene coords [x, y, w, h], scaled to
the frame, or the central box x 0.42-0.62, y 0.45-0.68, and
heroBoxSource is "fallback-central". Reflection corridor:
scene.meta.reflectionBox, else the hero x-range from the hero
bottom to the frame bottom.

Proxies, named in the output so nothing is silently passed:
  - Bar 1 uses each shape node's box area scaled to output pixels.
    A polygon's box overstates its area, so this is an upper bound:
    a shape that fails the box test certainly fails the pixel test.
  - Bar 2 mist-on-contour counts Canny edge pixels on the hero
    perimeter that are also bright and low-saturation (mist cream).
  - Bar 5 saliency is a proxy: local contrast plus saturation,
    normalised. It is not a learned saliency model.
  - Bar 6 acute-corner density is NOT measured; the bar reports
    mountain internal contrast and mountain edge density instead,
    and corner density is listed as unmeasured.
"""
import json
import sys
from pathlib import Path

import cv2
import numpy as np
from PIL import Image


def load_frame(path):
    img = np.array(Image.open(path).convert("RGB"))
    if img.shape[1] != 854 or img.shape[0] != 480:
        img = np.array(Image.fromarray(img).resize((854, 480)))
    return img


def luma(img):
    return (0.299 * img[:, :, 0] + 0.587 * img[:, :, 1] + 0.114 * img[:, :, 2]).astype(np.float32)


def scale_box(box, sw, sh, fw, fh):
    x, y, w, h = [float(v) for v in box]
    return (int(round(x * fw / sw)), int(round(y * fh / sh)),
            int(round(w * fw / sw)), int(round(h * fh / sh)))


def clip_box(box, fw, fh):
    x, y, w, h = box
    x0, y0 = max(0, x), max(0, y)
    x1, y1 = min(fw, x + w), min(fh, y + h)
    return (x0, y0, max(0, x1 - x0), max(0, y1 - y0))


def main():
    args = sys.argv[1:]
    if not args:
        print("usage: frame-bars.py <frame.png> [--scene <scene.json>] [--out <report.json>]", file=sys.stderr)
        return 2
    frame_path = Path(args[0])
    scene_path = None
    out_path = None
    hero_ids_arg = None
    i = 1
    while i < len(args):
        if args[i] == "--scene" and i + 1 < len(args):
            scene_path = Path(args[i + 1]); i += 2
        elif args[i] == "--out" and i + 1 < len(args):
            out_path = Path(args[i + 1]); i += 2
        elif args[i] == "--hero-ids" and i + 1 < len(args):
            hero_ids_arg = args[i + 1].split(","); i += 2
        else:
            print(f"unknown argument: {args[i]}", file=sys.stderr); return 2

    img = load_frame(frame_path)
    fh, fw = img.shape[:2]
    lum = luma(img)
    gray = lum.astype(np.uint8)
    edges = cv2.Canny(gray, 50, 150) > 0
    hsv = cv2.cvtColor(img, cv2.COLOR_RGB2HSV)
    saturation = hsv[:, :, 1].astype(np.float32)

    scene = {}
    if scene_path and scene_path.exists():
        scene = json.loads(scene_path.read_text())
    meta = scene.get("meta", {}) if isinstance(scene, dict) else {}
    sw = meta.get("width", 1920) or 1920
    sh = meta.get("height", 1080) or 1080
    hero_ids = hero_ids_arg or meta.get("heroIds") or []
    nodes_all = scene.get("nodes", []) if isinstance(scene, dict) else []
    hero = None
    hero_source = "scene-meta"
    hero_mask_img = None
    if hero_ids:
        from PIL import ImageDraw
        hero_mask_img = Image.new("L", (fw, fh), 0)
        draw = ImageDraw.Draw(hero_mask_img)
        sx, sy = fw / sw, fh / sh
        for n in nodes_all:
            if n.get("id") not in hero_ids:
                continue
            box = n.get("box") or {}
            bx, by = float(box.get("x", 0)) * sx, float(box.get("y", 0)) * sy
            bw, bh = float(box.get("w", 0)) * sx, float(box.get("h", 0)) * sy
            kind = (n.get("props") or {}).get("kind")
            d = (n.get("props") or {}).get("d") or ""
            nums = [float(v) for v in __import__("re").findall(r"-?\d+\.?\d*", d)]
            pts = [(nums[i], nums[i + 1]) for i in range(0, len(nums) - 1, 2)]
            if kind == "ellipse":
                draw.ellipse([bx, by, bx + bw, by + bh], fill=255)
            elif kind == "polygon" and len(pts) >= 3:
                draw.polygon([(x * sx, y * sy) for x, y in pts], fill=255)
            elif kind == "path" and len(pts) >= 2:
                wdt = max(2, int(((n.get("props") or {}).get("stroke") or {}).get("width", 6) * sx))
                draw.line([(bx + x * sx, by + y * sy) for x, y in pts], fill=255, width=wdt)
            elif kind == "rect":
                draw.rectangle([bx, by, bx + bw, by + bh], fill=255)
            else:
                draw.rectangle([bx, by, bx + bw, by + bh], fill=255)
        arr = np.array(hero_mask_img) > 0
        if arr.sum():
            ys, xs = np.where(arr)
            hero = (int(xs.min()), int(ys.min()), int(xs.max() - xs.min() + 1), int(ys.max() - ys.min() + 1))
            hero_source = "scene-hero-ids"
    if hero is None:
        if meta.get("heroBox"):
            hero = clip_box(scale_box(meta["heroBox"], sw, sh, fw, fh), fw, fh)
        else:
            hero = (int(fw * 0.42), int(fh * 0.45), int(fw * 0.20), int(fh * 0.23))
            hero_source = "fallback-central"
    if meta.get("reflectionBox"):
        corridor = clip_box(scale_box(meta["reflectionBox"], sw, sh, fw, fh), fw, fh)
    else:
        corridor = (hero[0], hero[1] + hero[3], hero[2], fh - (hero[1] + hero[3]))
        corridor = clip_box(corridor, fw, fh)

    def rect(mask_box):
        x, y, w, h = mask_box
        m = np.zeros((fh, fw), dtype=bool)
        if w > 0 and h > 0:
            m[y:y + h, x:x + w] = True
        return m

    def ring(box, px):
        x, y, w, h = box
        outer = rect(clip_box((x - px, y - px, w + 2 * px, h + 2 * px), fw, fh))
        return outer & ~rect(box)

    if hero_mask_img is not None:
        hero_m = np.array(hero_mask_img) > 0
    else:
        hero_m = rect(hero)
    halo_m = ring(hero, 8) & ~hero_m
    sky_m = np.zeros((fh, fw), dtype=bool); sky_m[0:int(fh * 0.35), :] = True
    mtn_m = np.zeros((fh, fw), dtype=bool); mtn_m[int(fh * 0.35):int(fh * 0.65), :] = True
    water_m = np.zeros((fh, fw), dtype=bool); water_m[int(fh * 0.65):, :] = True
    outer_water_m = water_m & ((np.arange(fw)[None, :] < fw * 0.25) | (np.arange(fw)[None, :] > fw * 0.75))
    fg_corner_m = (np.arange(fh)[:, None] > fh * 0.85) & ((np.arange(fw)[None, :] < fw * 0.25) | (np.arange(fw)[None, :] > fw * 0.75))
    corridor_m = rect(corridor)
    zone_m = hero_m | corridor_m

    def edge_density(mask):
        n = int(mask.sum())
        return float(edges[mask].sum() / n) if n else 0.0

    def mean_luma(mask):
        return float(lum[mask].mean()) if mask.sum() else 0.0

    # Bar 1: legible feature floor, box-area proxy from the scene.
    nodes = scene.get("nodes", []) if isinstance(scene, dict) else []
    sx, sy = fw / sw, fh / sh
    prims = []
    for n in nodes:
        if n.get("type") != "shape":
            continue
        fill = (n.get("props") or {}).get("fill")
        if fill == "none":
            continue  # thin stroke only, excluded by the rule
        box = n.get("box") or {}
        w = float(box.get("w", 0)) * sx
        h = float(box.get("h", 0)) * sy
        prims.append({"id": n.get("id"), "area_px": round(w * h, 1)})
    legible = [p for p in prims if p["area_px"] >= 16]
    bar1 = {
        "primitives": len(prims),
        "legible": len(legible),
        "share": round(len(legible) / len(prims), 4) if prims else None,
        "sub16": [p for p in prims if p["area_px"] < 16][:10],
        "proxy": "box area overstates polygon area, so this is an upper bound",
    }

    # Bar 2: hero silhouette integrity.
    hero_l = mean_luma(hero_m)
    halo_l = mean_luma(halo_m)
    ratio = (max(hero_l, halo_l) / 255 + 0.05) / (min(hero_l, halo_l) / 255 + 0.05)
    contour = ring(hero, 2)
    mist_like = (lum > 200) & (saturation < 40)
    mist_cut = float((contour & edges & mist_like).sum() / contour.sum()) if contour.sum() else 0.0
    bar2 = {
        "hero_mean_luma": round(hero_l, 2),
        "halo_mean_luma": round(halo_l, 2),
        "contrast_ratio": round(ratio, 3),
        "mist_on_contour_fraction": round(mist_cut, 4),
        "proxy": "mist-on-contour counts bright low-saturation Canny pixels on the hero perimeter",
    }

    # Bar 3: clutter ceiling.
    non_hero_m = sky_m | mtn_m | outer_water_m
    bar3 = {
        "non_hero_edge_density": round(edge_density(non_hero_m), 4),
        "hero_edge_density": round(edge_density(hero_m), 4),
        "sky_edge_density": round(edge_density(sky_m), 4),
        "mountain_edge_density": round(edge_density(mtn_m), 4),
        "outer_water_edge_density": round(edge_density(outer_water_m), 4),
        "foreground_corner_edge_density": round(edge_density(fg_corner_m), 4),
        "outer_mean_edge_density": round((edge_density(outer_water_m) + edge_density(fg_corner_m)) / 2, 4),
    }

    # Bar 4: hero form and shading depth.
    hero_lum = lum[hero_m]
    p5, p95 = float(np.percentile(hero_lum, 5)), float(np.percentile(hero_lum, 95))
    hist, _ = np.histogram(hero_lum, bins=np.arange(0, 257, 16))
    steps = int((hist / max(1, hero_lum.size) >= 0.02).sum())
    hx, hy, hw, hh = hero
    cx = hx + hw / 2
    xs = np.arange(fw)[None, :]
    left_m = hero_m & (xs < cx)
    right_m = hero_m & (xs >= cx)
    left = lum[left_m] if left_m.sum() else np.array([0.0])
    right = lum[right_m] if right_m.sum() else np.array([0.0])
    sun_delta = abs(float(right.mean()) - float(left.mean())) / max(1.0, float(hero_lum.mean()))
    quant = (img[hero_m] >> 3)
    qkey = (quant[:, 0].astype(np.int32) << 10) | (quant[:, 1].astype(np.int32) << 5) | quant[:, 2].astype(np.int32)
    _, counts = np.unique(qkey, return_counts=True)
    max_flat = float(counts.max() / counts.sum()) if counts.size else 0.0
    bar4 = {
        "value_steps": steps,
        "luminance_range_coverage": round((p95 - p5) / 255, 3),
        "sun_shadow_delta": round(sun_delta, 3),
        "sun_side_mean_luma": round(float(right.mean()), 2),
        "shadow_side_mean_luma": round(float(left.mean()), 2),
        "largest_flat_fill_share": round(max_flat, 3),
    }

    # Bar 5: saliency hierarchy lock, local-contrast proxy.
    mean_blur = cv2.blur(lum, (31, 31))
    sq_blur = cv2.blur(lum * lum, (31, 31))
    local_std = np.sqrt(np.maximum(sq_blur - mean_blur ** 2, 0))
    sal = (local_std / (local_std.max() or 1) * 0.6 + saturation / 255.0 * 0.4).astype(np.float32)
    thresh = float(np.percentile(sal, 90))
    top = sal >= thresh
    top_in_zone = float(top[zone_m].sum() / max(1, top.sum()))
    n_comp, labels, stats, _ = cv2.connectedComponentsWithStats(top.astype(np.uint8), connectivity=8)
    hero_peak = float(sal[hero_m].max()) if hero_m.sum() else 0.0
    outside_peak = 0.0
    outside_max_size = 0
    for i in range(1, n_comp):
        comp = labels == i
        if (comp & zone_m).sum() > 0:
            continue
        outside_peak = max(outside_peak, float(sal[comp].max()))
        outside_max_size = max(outside_max_size, int(comp.sum()))
    bar5 = {
        "top_decile_in_zone_share": round(top_in_zone, 3),
        "hero_peak_saliency": round(hero_peak, 3),
        "max_outside_peak_saliency": round(outside_peak, 3),
        "outside_peak_ratio": round(outside_peak / hero_peak, 3) if hero_peak else None,
        "largest_outside_component_px": outside_max_size,
        "proxy": "saliency is local contrast plus saturation, not a learned saliency model",
    }

    # Bar 6: atmospheric and terrain plausibility.
    median9 = cv2.medianBlur(gray, 9).astype(np.float32)
    bright = lum > 1.3 * np.maximum(median9, 1)
    # Sun disc exclusion: the largest bright blob in the upper half.
    upper = np.zeros((fh, fw), dtype=np.uint8)
    upper[0:int(fh * 0.5), :] = (lum[0:int(fh * 0.5), :] > 220).astype(np.uint8)
    n_sun, sun_labels, sun_stats, _ = cv2.connectedComponentsWithStats(upper, connectivity=8)
    sun_excl = np.zeros((fh, fw), dtype=bool)
    if n_sun > 1:
        big = 1 + int(np.argmax(sun_stats[1:, cv2.CC_STAT_AREA]))
        x, y, w, h, _ = sun_stats[big]
        sun_excl[max(0, y - 20):min(fh, y + h + 20), max(0, x - 20):min(fw, x + w + 20)] = True
    spikes_m = bright & sky_m & ~sun_excl
    n_sp, sp_labels, sp_stats, _ = cv2.connectedComponentsWithStats(spikes_m.astype(np.uint8), connectivity=8)
    # A spike is isolated: a 1-16 px bright component whose 3 px
    # ring is much darker in raw luma than the component itself.
    # Cloud tips fail this: their ring holds bright cloud pixels, so
    # the ring mean luma stays near the component luma. A star in
    # dark sky passes: its ring is dark sky. Size cap is 16 px
    # because a real U6 star is 8x8 scene px, about 12 px at 854.
    spike_components = 0
    for i in range(1, n_sp):
        area = int(sp_stats[i, cv2.CC_STAT_AREA])
        if not 1 <= area <= 16:
            continue
        comp = sp_labels == i
        dil = cv2.dilate(comp.astype(np.uint8), np.ones((7, 7), np.uint8)) > 0
        ring_m = dil & ~comp
        ring_luma = float(lum[ring_m].mean()) if ring_m.sum() else 0.0
        comp_luma = float(lum[comp].mean())
        if ring_luma < 0.6 * comp_luma:
            spike_components += 1
    mtn_lum = lum[mtn_m]
    mp10, mp90 = float(np.percentile(mtn_lum, 10)), float(np.percentile(mtn_lum, 90))
    mtn_ratio = (mp90 / 255 + 0.05) / (mp10 / 255 + 0.05)
    bar6 = {
        "sky_spike_components": spike_components,
        "mountain_internal_contrast_ratio": round(mtn_ratio, 3),
        "mountain_edge_density": round(edge_density(mtn_m), 4),
        "unmeasured": "hard acute-corner density on distant terrain is not measured by this driver",
    }

    report = {
        "frame": str(frame_path),
        "scene": str(scene_path) if scene_path else None,
        "size": [fw, fh],
        "hero_box_px": list(hero),
        "hero_box_source": hero_source,
        "reflection_corridor_px": list(corridor),
        "bars": {
            "legible_feature_floor": bar1,
            "hero_silhouette_integrity": bar2,
            "clutter_ceiling": bar3,
            "hero_form_shading": bar4,
            "saliency_lock": bar5,
            "atmospheric_plausibility": bar6,
        },
    }
    text = json.dumps(report, indent=2)
    if out_path:
        out_path.write_text(text)
    print(text)
    return 0


if __name__ == "__main__":
    sys.exit(main())
