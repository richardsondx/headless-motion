// marking-check.mjs — the DV-4 marking checker.
//
// Grades marking descriptors against the DV-4 pass bars. The
// surface points are recomputed here from the part geometry and
// the rig pose, NOT taken from marking.mjs: the checker and the
// model share only the part layout numbers, so a wrong mapping
// in the model fails here instead of grading itself.
//
// Faults:
// - MARKING_SLIDE: a marking anchor sits more than 1 px from
//   its surface point on the posed part.
// - MARKING_CONTAINMENT: a marking sample point (anchor, stripe
//   ends, spot axis points) falls outside the part silhouette.
// - MARKING_COUNT: the per-part marking counts differ from the
//   counts the spec names.
//
// Bars (DV-4 amendment): anchor slide at most 1 px across a
// squash cycle 0 to 1 and a head turn 0 to 1; zero marking
// pixels outside the part silhouette.

import { LAYOUT, headTurnWidth, defaultTailSpine } from "./part.mjs";
import { rig } from "./rig.mjs";
import { validateMarkings } from "./marking.mjs";

export const MARKING_CHECK_BARS = Object.freeze({
  slideMaxPx: 1,
});

const r1 = (n) => Math.round(n * 10) / 10;

function foreshorten(bodyTurn) {
  return bodyTurn <= 0.5 ? 1 - 0.7 * bodyTurn : 0.65 - 0.66 * (bodyTurn - 0.5);
}

function rot(px, py, cx, cy, deg) {
  if (!deg) return { x: px, y: py };
  const rad = (deg * Math.PI) / 180;
  const dx = px - cx;
  const dy = py - cy;
  return { x: cx + dx * Math.cos(rad) - dy * Math.sin(rad), y: cy + dx * Math.sin(rad) + dy * Math.cos(rad) };
}

// Independent surface point: the same part frames, rebuilt here.
function surfacePoint(plan, posed, entry) {
  const U = plan.U;
  if (entry.part === "trunk") {
    const restCx = LAYOUT.trunk.cx * U;
    const restCy = (LAYOUT.trunk.cy - 0.0625) * U;
    const rx = (plan.trunkW * foreshorten(posed.params.bodyTurn ?? 0)) / 2;
    const ry = (plan.trunkH + 0.125 * U) / 2;
    const lx = restCx + entry.across * rx;
    const ly = restCy + (entry.at - 0.5) * (2 * ry);
    const cx = posed.trunk.cx;
    const cy = posed.trunk.cy;
    const sx = cx + (lx - cx) * posed.trunk.scaleX;
    const sy = cy + (ly - cy) * posed.trunk.scaleY;
    const p = rot(sx, sy, cx, cy, posed.trunk.rotation);
    return { x: p.x, y: p.y + (cy - restCy) };
  }
  if (entry.part === "head") {
    const restCx = LAYOUT.head.cx * U;
    const restCy = LAYOUT.head.cy * U;
    const rx = headTurnWidth(plan, posed.head.turn) / 2;
    const ry = plan.headH / 2;
    const lx = restCx + entry.across * rx + (posed.head.cx - restCx);
    const ly = restCy + (entry.at - 0.5) * (2 * ry) + (posed.head.cy - restCy);
    return rot(lx, ly, posed.head.cx, posed.head.cy, posed.head.rotation);
  }
  const spec = defaultTailSpine(plan);
  const spine = spec.spine.map(([x, y], i) => (i === spec.spine.length - 1 ? [x, y - (posed.tailTipLift ?? 0)] : [x, y]));
  const pos = entry.at * (spine.length - 1);
  const i = Math.min(Math.floor(pos), spine.length - 2);
  const t = pos - i;
  const x = spine[i][0] + (spine[i + 1][0] - spine[i][0]) * t;
  const y = spine[i][1] + (spine[i + 1][1] - spine[i][1]) * t;
  const w = spec.widths[i] + (spec.widths[i + 1] - spec.widths[i]) * t;
  let tx = spine[i + 1][0] - spine[i][0];
  let ty = spine[i + 1][1] - spine[i][1];
  const m = Math.hypot(tx, ty) || 1;
  tx /= m;
  ty /= m;
  return { x: x + -ty * entry.across * (w / 2), y: y + tx * entry.across * (w / 2) };
}

// Is a figure point inside the part silhouette? Trunk and head
// are ellipses in their local frames: invert the part transform
// and test the normalized radius. The tail test is the distance
// to the spine point at the marking's own s, along the normal.
function insideSilhouette(plan, posed, entry, point) {
  const U = plan.U;
  if (entry.part === "tail") {
    const c = surfacePoint(plan, posed, { ...entry, across: 0 });
    const spec = defaultTailSpine(plan);
    const pos = entry.at * (spec.spine.length - 1);
    const i = Math.min(Math.floor(pos), spec.spine.length - 2);
    const t = pos - i;
    const w = spec.widths[i] + (spec.widths[i + 1] - spec.widths[i]) * t;
    return Math.hypot(point.x - c.x, point.y - c.y) <= w / 2 + 1e-9;
  }
  let local;
  if (entry.part === "trunk") {
    const restCx = LAYOUT.trunk.cx * U;
    const restCy = (LAYOUT.trunk.cy - 0.0625) * U;
    const cx = posed.trunk.cx;
    const cy = posed.trunk.cy;
    const unshifted = { x: point.x, y: point.y - (cy - restCy) };
    const unrot = rot(unshifted.x, unshifted.y, cx, cy, -posed.trunk.rotation);
    local = {
      x: cx + (unrot.x - cx) / posed.trunk.scaleX,
      y: cy + (unrot.y - cy) / posed.trunk.scaleY,
    };
    const rx = (plan.trunkW * foreshorten(posed.params.bodyTurn ?? 0)) / 2;
    const ry = (plan.trunkH + 0.125 * U) / 2;
    const nx = (local.x - restCx) / rx;
    const ny = (local.y - restCy) / ry;
    return nx * nx + ny * ny <= 1 + 1e-9;
  }
  // head
  const restCx = LAYOUT.head.cx * U;
  const restCy = LAYOUT.head.cy * U;
  const unrot = rot(point.x, point.y, posed.head.cx, posed.head.cy, -posed.head.rotation);
  const lx = unrot.x - (posed.head.cx - restCx);
  const ly = unrot.y - (posed.head.cy - restCy);
  const rx = headTurnWidth(plan, posed.head.turn) / 2;
  const ry = plan.headH / 2;
  const nx = (lx - restCx) / rx;
  const ny = (ly - restCy) / ry;
  return nx * nx + ny * ny <= 1 + 1e-9;
}

function samplePoints(m) {
  const pts = [m.anchor];
  if (m.ends) pts.push(...m.ends);
  if (m.radii) {
    pts.push(
      { x: m.anchor.x + m.radii.rx, y: m.anchor.y },
      { x: m.anchor.x - m.radii.rx, y: m.anchor.y },
      { x: m.anchor.x, y: m.anchor.y + m.radii.ry },
      { x: m.anchor.x, y: m.anchor.y - m.radii.ry },
    );
  }
  return pts;
}

// Grade descriptors (from markingsFor or legacyMarkings) for one
// pose against the spec they were built from.
export function checkMarkings(plan, posed, spec, markings) {
  const entries = validateMarkings(spec);
  const findings = [];
  const counts = { trunk: 0, head: 0, tail: 0 };
  for (const e of entries) counts[e.part] += 1;
  const got = { trunk: 0, head: 0, tail: 0 };
  for (const m of markings) got[m.part] += 1;
  for (const part of ["trunk", "head", "tail"]) {
    if (got[part] !== counts[part]) {
      findings.push({ fault: "MARKING_COUNT", part, expected: counts[part], got: got[part] });
    }
  }
  let maxSlide = 0;
  markings.forEach((m, i) => {
    const entry = entries[i] ?? m;
    const sp = surfacePoint(plan, posed, entry);
    const slide = Math.hypot(m.anchor.x - sp.x, m.anchor.y - sp.y);
    if (slide > maxSlide) maxSlide = slide;
    if (slide > MARKING_CHECK_BARS.slideMaxPx) {
      findings.push({ fault: "MARKING_SLIDE", part: m.part, index: i, slide: r1(slide), bar: MARKING_CHECK_BARS.slideMaxPx });
    }
    for (const p of samplePoints(m)) {
      if (!insideSilhouette(plan, posed, entry, p)) {
        findings.push({ fault: "MARKING_CONTAINMENT", part: m.part, index: i, point: { x: r1(p.x), y: r1(p.y) } });
        break;
      }
    }
  });
  return { findings, maxSlide: r1(maxSlide), counts: got };
}

// The DV-4 cycle bar: squash 0 to 1 and head turn 0 to 1, in
// 0.1 steps, on the sit pose family the tiger scene uses plus a
// plain stand. Returns the worst slide and every finding.
export function checkMarkingCycle(plan, spec, markingsForFn, baseParams = {}) {
  const all = [];
  let maxSlide = 0;
  for (let step = 0; step <= 10; step++) {
    const v = step / 10;
    for (const params of [
      { ...baseParams, squashStretch: v },
      { ...baseParams, headTurn: v },
      { ...baseParams, bodyTurn: v },
    ]) {
      const posed = rig(plan, params);
      const markings = markingsForFn(plan, posed, spec);
      const res = checkMarkings(plan, posed, spec, markings);
      if (res.maxSlide > maxSlide) maxSlide = res.maxSlide;
      for (const f of res.findings) all.push({ ...f, params });
    }
  }
  return { findings: all, maxSlide };
}
