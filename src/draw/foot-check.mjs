// foot-check.mjs — the DV-3 drawing checker for feet.
//
// It reads the foot model (src/draw/foot.mjs) the way hand-check
// reads the hand model: numbers only, named faults, fixed bars.
// All grading is geometric, from the descriptors: no pixels are
// needed, because every bar (direction, ground contact, width,
// sit overlap) is a statement about heel, toe, bottom, and
// polygon coordinates, which the descriptors carry exactly.
//
// - FOOT_DIRECTION: the heel-to-toe axis angle differs from the
//   named foot yaw by more than 5 degrees. A foot with no axis
//   (the pre-DV-3 flare) fails by this name.
// - FOOT_GROUND: a planted foot's bottom sits more than 1 px
//   from the named ground contact line. This is the descriptor
//   form of the B9 gate for planted feet: B9's pixel numbers in
//   check.mjs are unchanged (grey line at y 0 within 2 px, feet
//   3 to 5 px below its bottom edge); the rig foot bottom line
//   (0.047 of U) is the line those pixel numbers produce, and a
//   planted descriptor foot must land on it within 1 px.
// - FOOT_WIDTH: the standing foot width ratio (foot width over
//   limb width) must stay 1.54 within 0.03, the B6 bar.
// - LEG_OVERLAP_SIT: in the sit fixture, the overlap area of
//   the two foot polygons outside the 6 px ankle join zone is
//   more than 0 square px. The join zone is the rectangle that
//   extends 6 px around the ankle-to-ankle segment (the convex
//   hull of two 6 px circles at the ankles): overlap inside it
//   is the ankle join itself, not one leg covering the other.

import { FOOT_RULES } from "./foot.mjs";

export const FOOT_CHECK_BARS = Object.freeze({
  directionTolDeg: 5,
  groundTolPx: 1,
  joinZonePx: FOOT_RULES.joinZonePx,
  widthRatioTarget: 1.54,
  widthRatioTol: 0.03,
});

const r1 = (n) => Math.round(n * 10) / 10;

function polygonArea(poly) {
  let a = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    a += p.x * q.y - q.x * p.y;
  }
  return Math.abs(a) / 2;
}

// Sutherland-Hodgman clip of a convex subject polygon against
// one convex clip polygon. Both foot polygons are rectangles,
// so this is exact.
function clipPolygon(subject, clip) {
  let out = [...subject];
  for (let i = 0; i < clip.length; i++) {
    const a = clip[i];
    const b = clip[(i + 1) % clip.length];
    // Clip polygons are wound so the interior is to the right
    // of each directed edge in screen space (y down) for the
    // polygons built here; accept either winding by testing
    // the clip centroid.
    const cx = clip.reduce((s, p) => s + p.x, 0) / clip.length;
    const cy = clip.reduce((s, p) => s + p.y, 0) / clip.length;
    const side = (p) => (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
    const centreSide = side({ x: cx, y: cy });
    const inside = (p) => side(p) * centreSide >= 0;
    const intersect = (p, q) => {
      const sp = side(p);
      const sq = side(q);
      const t = sp / (sp - sq);
      return { x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t };
    };
    const next = [];
    for (let j = 0; j < out.length; j++) {
      const p = out[j];
      const q = out[(j + 1) % out.length];
      if (inside(p)) next.push(p);
      if (inside(p) !== inside(q)) next.push(intersect(p, q));
    }
    out = next;
    if (out.length === 0) break;
  }
  return out;
}

export function polygonOverlapArea(a, b) {
  const inter = clipPolygon(a, b);
  return inter.length >= 3 ? polygonArea(inter) : 0;
}

// Overlap area of two foot polygons outside the ankle join
// zone: total overlap minus the part inside the zone rectangle.
export function sitOverlapOutsideJoinZone(left, right, joinZonePx = FOOT_CHECK_BARS.joinZonePx) {
  const inter = clipPolygon(left.polygon, right.polygon);
  if (inter.length < 3) return 0;
  const total = polygonArea(inter);
  const a = left.ankle;
  const b = right.ankle;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  // Coincident ankles: the zone is the square around the shared
  // ankle point, so the segment direction defaults to +x.
  const ux = len < 0.01 ? 1 : dx / len;
  const uy = len < 0.01 ? 0 : dy / len;
  const nx = -uy;
  const ny = ux;
  const z = joinZonePx;
  const zone = [
    { x: a.x - ux * z + nx * z, y: a.y - uy * z + ny * z },
    { x: b.x + ux * z + nx * z, y: b.y + uy * z + ny * z },
    { x: b.x + ux * z - nx * z, y: b.y + uy * z - ny * z },
    { x: a.x - ux * z - nx * z, y: a.y - uy * z - ny * z },
  ];
  const inZone = clipPolygon(inter, zone);
  const zoneArea = inZone.length >= 3 ? polygonArea(inZone) : 0;
  return r1(Math.max(0, total - zoneArea));
}

function axisAngleDeg(foot) {
  const dx = foot.toe.x - foot.heel.x;
  const dy = foot.toe.y - foot.heel.y;
  if (Math.hypot(dx, dy) < 0.01) return null;
  return (Math.atan2(dy, dx) * 180) / Math.PI;
}

function angleDiff(a, b) {
  let d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
}

// checkFoot(foot, {namedYawDeg, groundY}): direction, ground,
// and width bars for one foot descriptor.
export function checkFoot(foot, opts = {}) {
  const findings = [];
  const label = foot.side ?? "plain";
  const named = opts.namedYawDeg ?? foot.namedYawDeg;
  const measured = axisAngleDeg(foot);
  let directionError = null;
  if (measured == null || foot.yawDeg == null) {
    findings.push({ fault: "FOOT_DIRECTION", label, detail: "no heel-to-toe axis (pre-DV-3 flare)" });
  } else if (named == null) {
    findings.push({ fault: "FOOT_DIRECTION", label, detail: "no named foot yaw to grade against" });
  } else {
    directionError = r1(angleDiff(measured, named));
    if (directionError > FOOT_CHECK_BARS.directionTolDeg) {
      findings.push({ fault: "FOOT_DIRECTION", label, detail: `axis ${r1(measured)} deg, named yaw ${named} deg, error ${directionError}, bar ${FOOT_CHECK_BARS.directionTolDeg}` });
    }
  }
  let groundError = null;
  if (foot.planted && opts.groundY != null) {
    groundError = r1(Math.abs(foot.bottomY - opts.groundY));
    if (groundError > FOOT_CHECK_BARS.groundTolPx) {
      findings.push({ fault: "FOOT_GROUND", label, detail: `planted bottom ${foot.bottomY}, ground line ${opts.groundY}, error ${groundError} px, bar ${FOOT_CHECK_BARS.groundTolPx}` });
    }
  }
  let widthRatio = null;
  if (foot.limbW) {
    widthRatio = r1((foot.width / foot.limbW) * 1000) / 1000;
    if (Math.abs(widthRatio - FOOT_CHECK_BARS.widthRatioTarget) > FOOT_CHECK_BARS.widthRatioTol) {
      findings.push({ fault: "FOOT_WIDTH", label, detail: `foot width ratio ${widthRatio}, bar ${FOOT_CHECK_BARS.widthRatioTarget} within ${FOOT_CHECK_BARS.widthRatioTol}` });
    }
  }
  return { ok: findings.length === 0, findings, directionError, groundError, widthRatio };
}

// checkFootScene({left, right, groundY, namedYawDeg per side,
// sit}): both feet, plus the sit overlap bar when sit is set.
export function checkFootScene(scene) {
  const findings = [];
  const per = {};
  for (const side of ["left", "right"]) {
    const foot = scene[side];
    if (!foot) continue;
    const res = checkFoot(foot, { namedYawDeg: scene.namedYawDeg?.[side], groundY: scene.groundY });
    per[side] = res;
    findings.push(...res.findings);
  }
  let sitOverlapSqPx = null;
  let ankleGap = null;
  if (scene.left && scene.right) {
    ankleGap = r1(Math.hypot(scene.right.ankle.x - scene.left.ankle.x, scene.right.ankle.y - scene.left.ankle.y));
    if (scene.sit) {
      sitOverlapSqPx = sitOverlapOutsideJoinZone(scene.left, scene.right, scene.joinZonePx ?? FOOT_CHECK_BARS.joinZonePx);
      if (sitOverlapSqPx > 0) {
        findings.push({ fault: "LEG_OVERLAP_SIT", label: "sit", detail: `leg overlap ${sitOverlapSqPx} sq px outside the ${FOOT_CHECK_BARS.joinZonePx} px ankle join zone, bar 0` });
      }
    }
  }
  return { ok: findings.length === 0, findings, per, sitOverlapSqPx, ankleGap };
}
