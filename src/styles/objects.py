"""Infer visual roles and group changes in flat animation. No category dictionary."""
import cv2 as cv
import numpy as np
from collections import Counter


def color(pixels):
    return '#%02x%02x%02x' % tuple(np.uint8(np.median(pixels, axis=0)))


def detect(frame):
    h, w = frame.shape[:2]
    lab = cv.cvtColor(frame, cv.COLOR_RGB2LAB).astype(np.float32)
    rim = lab[:max(1, h//16)]
    distance = np.linalg.norm(lab-np.median(rim, axis=(0, 1)), axis=2)
    threshold = max(36, np.percentile(distance[::3, ::3], 95)*.84)
    mask = np.uint8(distance >= threshold)
    joined = cv.morphologyEx(mask, cv.MORPH_CLOSE, np.ones((5, 5), np.uint8))
    _, labels, boxes, _ = cv.connectedComponentsWithStats(joined)
    result = []
    for i, (x, y, a, b, area) in enumerate(boxes[1:].tolist(), 1):
        if area < w*h*.0015 or area > w*h*.23 or min(a,b) < 7:
            continue
        roi = np.s_[y:y+b, x:x+a]
        interior = (labels[roi] == i) & (mask[roi] > 0)
        pixels = frame[roi][interior]
        if len(pixels) < 24:
            continue
        # Segment the dominant material from contrasting embedded marks.
        values = lab[roi]
        v,u = np.indices((b,a))
        core = interior & (((u/a-.5)**2+(v/b-.5)**2) < .16)
        base = np.median(values[core if core.any() else interior], axis=0)
        inset = interior & (np.linalg.norm(values-base, axis=2) > 65)
        count, ids, components, centers = cv.connectedComponentsWithStats(np.uint8(inset))
        details = []
        for j in range(1, count):
            _, _, sw, sh, mass = components[j].tolist()
            if not .003 < mass/area < .22 or min(sw,sh)/max(sw,sh) < .48 or mass/(sw*sh) < .42:
                continue
            u, v = centers[j]
            details.append([round(u/a,3), round(v/b,3), round(float(np.sqrt(mass/area)),3)])
        compact = min(a,b)/max(a,b) >= .72 and area > w*h*.004
        role = 'compound' if compact and len(details) >= 3 else 'bar' if a/b > 1.5 else 'solid'
        result.append(dict(role=role, box=[x,y,a,b], body=color(frame[roi][interior & ~inset]) if (interior & ~inset).any() else color(pixels), parts=details,
                           accent=color(frame[roi][inset]) if details else None))
    return result


def groups(frames, start):
    # Assign identities between adjacent frames by joint centre and scale cost.
    last, serial = [], 0
    for f, row in enumerate(frames):
        pairs = []
        for old in last:
            x,y,w,h = old['box']
            for j,obj in enumerate(row):
                if obj['role'] != old['role']:
                    continue
                u,v,a,b = obj['box']
                cost = np.hypot((x+w/2-u-a/2)/w,(y+h/2-v-b/2)/h) + abs(np.log(a*b/(w*h)))*.45
                if cost < .85:
                    pairs.append((cost,old['id'],j))
        used = set()
        for _, identity, j in sorted(pairs):
            if identity not in used and 'id' not in row[j]:
                row[j]['id'] = identity
                used.add(identity)
        for obj in row:
            if 'id' not in obj:
                serial += 1
                obj['id'] = start+serial
        last = row


def mode(data):
    return Counter(data).most_common(1)[0][0]


def summarize(rows, raster, shots):
    w,h = raster
    summary = []
    for shot in shots or [dict(start=0,frames=1)]:
        start, n = shot['start'], shot['frames']
        section = rows[start:start+n]
        groups(section,start*1000)
        clusters = [[o for o in r if o['role']=='compound'] for r in section]
        counts = [len(r) for r in clusters]
        flat = [o for row in clusters for o in row]
        rec = dict(start=start, frames=n, compounds=len(flat), tracks=len({o['id'] for o in flat}))
        summary.append(rec)
        if not flat:
            continue
        def representative(key):
            return color([list(bytes.fromhex(o[key][1:])) for o in flat])
        rec.update(body=representative('body'), accent=representative('accent'),
                   repeats=mode(len(o['parts']) for o in flat),
                   unitRatio=round(float(np.median([p[2] for o in flat for p in o['parts']])),4),
                   aspect=round(float(np.median([o['box'][2]/o['box'][3] for o in flat])),4))
        window=max(1,n//4)
        before,after=mode(counts[:window]),mode(counts[-window:])
        rec.update(before=before,after=after)
        for key, seq in [('initial',clusters[:window]),('final',clusters[-window:])]:
            objs=[o for r in seq for o in r]
            if objs:
                rec[key]=dict(repeats=mode(len(o['parts']) for o in objs),
                               unitRatio=round(float(np.median([p[2] for o in objs for p in o['parts']])),4))
        if n < 10 or not before or after <= before:
            continue
        # A candidate separation requires more, smaller objects of the same material.
        sizes=lambda seq:[np.sqrt(a*b) for r in seq for o in r for x,y,a,b in [o['box']]]
        ratio=np.median(sizes(clusters[-window:]))/np.median(sizes(clusters[:window]))
        if not .25 < ratio < .95:
            continue
        def pigments(seq):
            return np.median([list(bytes.fromhex(o['body'][1:])) for r in seq for o in r], axis=0)
        if np.linalg.norm(pigments(clusters[:window])-pigments(clusters[-window:])) > 65:
            continue
        def spread(r):
            if len(r)<after:
                return 0.
            centers=np.array([[(x+a/2)/w,(y+b/2)/h] for o in r for x,y,a,b in [o['box']]])
            return float(np.mean([min(np.linalg.norm(c-d) for j,d in enumerate(centers) if i!=j)
                                  for i,c in enumerate(centers)]))
        gaps=np.array([spread(r) for r in clusters])
        peak=np.median(gaps[-window:])
        if peak <= 0:
            continue
        # Three-frame median rejects a single transient fragmentation.
        gaps=np.median(np.lib.stride_tricks.sliding_window_view(np.pad(gaps,1,mode='edge'),3),axis=1)
        hits=np.flatnonzero(gaps>peak*.15)
        if not len(hits) or hits[0]==0:
            continue
        onset=int(hits[0])
        # The objects overlap during separation. Bridge those frames from
        # the last stable count to the first reliable spacing measurement.
        stable = [i for i in range(onset) if counts[i] == before]
        if not stable:
            continue
        depart = stable[-1]
        curve=np.clip(gaps/peak,0,1)
        curve[depart:onset+1]=np.linspace(0,curve[onset],onset-depart+1)
        curve=np.maximum.accumulate(curve)
        rec['separation']=dict(frame=start+onset,depart=start+depart,sizeRatio=round(float(ratio),4),
                               spacing=round(float(peak),4),progress=curve.round(4).tolist())
    return summary
