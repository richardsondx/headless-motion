"""Bounded, deterministic measurements. All geometry uses the analysis raster."""
import sys
import json
import hashlib
from objects import detect, summarize
from pathlib import Path

import cv2 as cv
import numpy as np

cv.setNumThreads(1)
cv.ocl.setUseOpenCL(False)
cv.setRNGSeed(0)


def q(x):
    return round(float(x), 6)


def median(xs):
    return q(np.median(xs)) if len(xs) else None


def colors(samples):
    # Initialize by population-weighted farthest point in Lab. Stable ties by RGB bin.
    rgb = np.concatenate([f[::3, ::3].reshape(-1, 3) for f in samples])
    bins = (rgb.astype(np.int32) // 8) @ [1024, 32, 1]
    counts = np.bincount(bins)
    w = counts[counts > 0]
    means = np.stack([np.bincount(bins, c)[counts > 0] / w for c in rgb.T], axis=1)
    lab = cv.cvtColor(np.uint8(means[:, None, :]), cv.COLOR_RGB2LAB)[:, 0].astype(float)
    centers = [lab[np.argmax(w)]]
    for _ in range(11):
        d = np.min([np.sum((lab - c)**2, axis=1) for c in centers], axis=0)
        i = np.argmax(d * np.sqrt(w))
        if d[i] < 100:
            break
        centers.append(lab[i])
    for _ in range(10):
        labels = np.argmin([np.sum((lab - c)**2, axis=1) for c in centers], axis=0)
        groups = [labels == i for i in np.unique(labels)]
        centers = [np.average(lab[g], axis=0, weights=w[g]) for g in groups]
    result = []
    for g in groups:
        color = np.rint(np.average(means[g], axis=0, weights=w[g])).astype(int)
        result.append(dict(hex='#%02x%02x%02x' % tuple(color), share=q(w[g].sum()/len(rgb))))
    return sorted(result, key=lambda c: -c['share'])


def primitive(contour, area, length, box):
    # Accept a simpler editable primitive only if its silhouette explains the data.
    x, y, w, h = box
    if area >= .975*(w-1)*(h-1):
        return 'rect'
    if len(contour) >= 5 and 4*np.pi*area/length**2 > .62:
        pts = contour[:, 0] - [x+(w-1)/2, y+(h-1)/2]
        radius = np.linalg.norm(pts / [(w-1)/2, (h-1)/2], axis=1)
        if np.percentile(abs(radius-1), 95) < .065:
            return 'ellipse'
    return 'path'


def drawing(samples, palette):
    regions, widths, tones, flat = [], [], [], []
    h, w = samples[0].shape[:2]
    swatches = np.uint8([list(bytes.fromhex(c['hex'][1:])) for c in palette])
    lab = cv.cvtColor(swatches[None], cv.COLOR_RGB2LAB)[0].astype(np.float32)
    layers = []
    for index, frame in enumerate(samples):
        gray = cv.cvtColor(frame, cv.COLOR_RGB2GRAY)
        tones.extend(gray[::4, ::4].flatten())
        flat.append(np.mean(cv.morphologyEx(gray, cv.MORPH_GRADIENT, np.ones((3, 3), np.uint8)) < 6))
        # Thin valleys in luminance relative to their own neighbourhood.
        dark = cv.morphologyEx(gray, cv.MORPH_BLACKHAT, np.ones((9, 9), np.uint8)) > 42
        dist = cv.distanceTransform(np.uint8(dark), cv.DIST_L2, 5)
        ridges = dist[(dist > 0) & (dist == cv.dilate(dist, None))]
        if len(ridges) > h*w*.001:
            widths.append((2*np.median(ridges)-1)/h)
        pixels = cv.cvtColor(frame, cv.COLOR_RGB2LAB).astype(np.float32)
        ids = np.argmin([np.sum((pixels-c)**2, axis=2) for c in lab], axis=0)
        ids = cv.medianBlur(np.uint8(ids), 3)
        for i, paint in enumerate(palette):
            contours, _ = cv.findContours(np.uint8(ids == i), cv.RETR_EXTERNAL, cv.CHAIN_APPROX_SIMPLE)
            for contour in contours:
                area = cv.contourArea(contour)
                if area < h*w*.00035:
                    continue
                x, y, a, b = cv.boundingRect(contour)
                length = cv.arcLength(contour, True)
                poly = cv.approxPolyDP(contour, max(.8, length*.003), True)
                if index == 0 and len(poly) >= 3:
                    kind = primitive(contour, area, length, (x, y, a, b))
                    layers.append((area, paint['hex'], poly[:, 0].tolist(), kind, [x, y, a, b]))
                if x*y and x+a < w and y+b < h:
                    regions.append([area/(w*h), a/b, 4*np.pi*area/length**2,
                                    len(cv.approxPolyDP(contour, .018*length, True))])
    lo, hi = np.percentile(tones, [5, 95])
    names = ['areaFraction', 'aspect', 'circularity', 'vertices']
    stats = {k: median([r[j] for r in regions]) for j, k in enumerate(names)}
    return dict(regions=len(regions), median=stats, flatFraction=q(np.mean(flat)),
                lineHeightFraction=median(widths), contrast=q((hi-lo)/255)), sorted(layers, reverse=True)


def measure(prev, frame):
    gray, new = [cv.cvtColor(f, cv.COLOR_RGB2GRAY) for f in (prev, frame)]
    h, w = gray.shape
    diff = cv.absdiff(prev, frame)
    if np.mean(diff) > 32 and np.mean(diff.max(axis=2) > 36) > .65:
        return dict(cut=True)
    pts = cv.goodFeaturesToTrack(gray, 240, .006, 5)
    base = dict(cut=False, change=q(np.mean(diff)/255), tracks=0)
    if pts is None:
        return base
    end, status, err = cv.calcOpticalFlowPyrLK(gray, new, pts, None)
    back, ok, _ = cv.calcOpticalFlowPyrLK(new, gray, end, None)
    good = (status & ok).ravel().astype(bool) & (err.ravel() < 25) & (np.linalg.norm(back-pts, axis=2).ravel() < 1)
    flow = (end-pts)[good, 0] / h
    if not len(flow):
        return base
    border = np.any(np.abs(pts[good, 0]/[w, h] - .5) > .32, axis=1)
    camera = np.median(flow[border], axis=0) if border.sum() >= 5 else np.zeros(2)
    local = np.linalg.norm(flow-camera, axis=1)
    speed = np.linalg.norm(flow, axis=1)
    # The fastest consistently tracked minority carries small moving silhouettes.
    travel = np.mean(np.sort(speed)[-max(1, len(flow)//10):])
    return dict(base, tracks=len(flow), travel=q(travel if travel*h > .12 else 0),
                borderTracks=int(border.sum()), pan=list(map(q, camera)),
                residual=q(np.percentile(local, 90)))


def timing(rows, fps):
    if len(rows) < 2:
        return None
    starts = [0] + [i for i, r in enumerate(rows) if r.get('cut')] + [len(rows)]
    shots, curves, speeds = [], [], []
    for a, b in zip(starts, starts[1:]):
        pairs = rows[a+1:b]
        valid = [r['travel'] for r in pairs if 'travel' in r]
        speeds.extend(valid)
        shots.append(dict(start=a, frames=b-a, seconds=q((b-a)/fps), tracked=len(valid)))
        if len(valid) < max(3, .8*len(pairs)) or sum(valid) < .01:
            continue
        # Interpolate short tracking gaps. Never bridge edits.
        d = np.interp(np.arange(len(pairs)), [i for i,r in enumerate(pairs) if 'travel' in r], valid)
        path = np.cumsum([0, *d])
        curve = np.interp(np.linspace(0, len(d), 33), np.arange(len(path)), path/path[-1])
        shots[-1]['progress'] = list(map(q, curve))
        shots[-1]['accelerationP90'] = q(np.percentile(abs(np.diff(d))*fps**2, 90))
        shots[-1]['jerkP90'] = q(np.percentile(abs(np.diff(d, n=2))*fps**3, 90))
        curves.append(curve)
    return dict(shots=shots, holdFraction=q(speeds.count(0)/len(speeds)) if speeds else None,
                speedP90=q(np.percentile(speeds, 90)*fps) if speeds else None,
                progress=list(map(q, np.median(curves, axis=0))) if curves else None)


def observe(path, seconds, start=0):
    if not path.is_file():
        raise ValueError('Expected a local image or video')
    cap = cv.VideoCapture(str(path))
    fps = cap.get(cv.CAP_PROP_FPS)
    if not 0 < fps <= 240:
        fps = 24
    offset = round(start*fps)
    if offset and not cap.set(cv.CAP_PROP_POS_FRAMES, offset):
        raise ValueError("Cannot seek to requested frame")
    rows, samples, objects = [], [], []
    limit = min(round(seconds*fps), 1800)
    stride = max(1, int(np.ceil(min(limit, max(1, cap.get(cv.CAP_PROP_FRAME_COUNT)))/24)))
    prev = None
    for i in range(max(1, limit)):
        ok, bgr = cap.read()
        if not ok:
            break
        h, w = bgr.shape[:2]
        scale = min(1, 480/max(w, h))
        frame = cv.cvtColor(cv.resize(bgr, (max(1, round(w*scale)), max(1, round(h*scale))),
                                      interpolation=cv.INTER_AREA), cv.COLOR_BGR2RGB)
        if prev is not None and frame.shape != prev.shape:
            raise ValueError('Frame dimensions changed')
        objects.append(detect(frame))
        rows.append(measure(prev, frame) if i else {})
        if i % stride == 0 and len(samples) < 24:
            samples.append(frame)
        prev = frame
    cap.release()
    if not rows:
        raise ValueError('Could not decode input')
    palette = colors(samples)
    geometry, layers = drawing(samples, palette)
    with path.open('rb') as source:
        digest = hashlib.sha256()
        for block in iter(lambda: source.read(1048576), b''):
            digest.update(block)
    source = dict(startFrame=offset, sha256=digest.hexdigest(), width=w, height=h, frames=len(rows),
                  fps=q(fps) if len(rows)>1 else None, samples=len(samples),
                  raster=list(prev.shape[1::-1]), opencv=cv.__version__, numpy=np.__version__)
    motion = timing(rows, fps)
    roles = summarize(objects,source['raster'],motion['shots'] if motion else [])
    return dict(objects=objects, profile=dict(roles=roles, schema='hme.style/1', source=source, palette=palette,
                             drawing=geometry, motion=motion), frames=rows, layers=layers)


if __name__ == '__main__':
    print(json.dumps(observe(Path(sys.argv[1]), float(sys.argv[2]), float(sys.argv[3])), allow_nan=False))
