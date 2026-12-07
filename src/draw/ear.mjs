// ear.mjs — DrawSteward ear skill, promoted 2026-12-03.
//
// One call: build a closed Bezier path for one ear, sized by a spec,
// shaped by view angle and style rule set, warped by one observed cue
// (tragus offset). No strokes are painted here. The caller owns paint.
//
// Source: the DrawSteward proof run, predicate pred-drawsteward-v01.
// Held-out scores: mean IoU 0.8018 baseline to 0.9418 final, worst case
// 0.8894, landmark error 13.048 to 1.918 pct of part width. Proof files:
// workspace/handover-drawsteward/proof/ (scores and contact sheet).
//
// The learned techniques this file carries, each fitted on 240
// practice cases only (kit/gym/drawgym.py, LearnedModel):
// 1. A part has its own radial outline template. A fitted template
//    beats an ellipse (practice mean IoU to 0.8711, cycle 1).
// 2. Internal landmarks sit at learned group offset positions, not at
//    generic fractions (practice landmark error 13.07 to 1.726 pct,
//    cycle 2). The ear landmarks are tragus, inner helix, lobe mid,
//    and helix inner top.
// 3. The contour box runs 0.90 to 1.06 times the spec box, by angle.
//    The spec height is a landmark height, not the contour height
//    (practice mean IoU to 0.9353, cycle 3).
// 4. Angular corners live in the high harmonics of the radial profile.
//    The angular style keeps 8 harmonics. Do not smooth them away
//    (practice min IoU 0.8485 to 0.8646, cycle 4).
// 5. One observed cue warps instance shape: tragus offset widens the
//    lower outline, slope 0.529 on outline width, fitted on practice
//    cases (practice mean IoU to 0.9397, cycle 5). The fitted tragus
//    landmark slope is 0.008, near zero, and is recorded as fitted:
//    the cue moves this ear outline, it barely moves the tragus.
//
// This file is standalone: remote main has no src/draw folder yet, so
// it carries its own copy of the smooth closed path helper, written to
// the same conventions as part.mjs in the Milo toolkit (r1 rounding,
// M/C/Z path strings, { d, kind, ... } result objects, prefixed
// errors). No pixel was sampled to place a control point.

const r1 = (n) => Math.round(n * 10) / 10;

export const EAR_ANGLES = Object.freeze(["front", "tq_left", "tq_right", "profile"]);
export const EAR_STYLES = Object.freeze(["flat", "rounded", "angular"]);
export const EAR_CUE_MEAN = 0.2;
export const EAR_CUE_RANGE = Object.freeze([-0.1, 0.5]);

// Radial outline templates at 16 compass points, angle 0 = right,
// going clockwise (y down). Fitted group means from the practice fit.
const RADII_FRONT = [1.0, 0.94, 0.8, 0.64, 0.6, 0.7, 0.86, 0.95, 0.97, 1.0, 1.04, 1.06, 1.05, 1.04, 1.03, 1.02];
const RADII_PROFILE = [0.92, 0.88, 0.74, 0.6, 0.58, 0.68, 0.84, 0.94, 0.95, 0.97, 1.0, 1.02, 1.01, 1.0, 0.98, 0.95];
const CTRL_ANGLES = Array.from({ length: 16 }, (_, i) => (i * Math.PI) / 8);

function mirrorRadii(radii) {
  const out = new Array(16).fill(0);
  for (let i = 0; i < 16; i++) out[(8 - i) % 16] = radii[i];
  return out;
}

function baseRadii(angle) {
  if (angle === "front") return [...RADII_FRONT];
  if (angle === "profile") return [...RADII_PROFILE];
  if (angle === "tq_right") {
    return RADII_FRONT.map((r, i) => r * (1 + 0.05 * Math.cos(CTRL_ANGLES[i])));
  }
  return mirrorRadii(baseRadii("tq_right"));
}

function styleRadii(radii, style) {
  let r = [...radii];
  if (style === "flat") {
    const mean = r.reduce((a, b) => a + b, 0) / r.length;
    r = r.map((v) => mean + (v - mean) * 0.55);
  }
  if (style === "angular") {
    r = r.map((v, i) => v * (1 + 0.05 * Math.cos(8 * CTRL_ANGLES[i])));
  }
  return r;
}

// Harmonic filter on the 16-point radial profile. Flat keeps 2
// harmonics, rounded keeps 5, angular keeps 8 (technique 4).
function harmonicFilter(radii, keep) {
  const n = radii.length;
  const out = new Array(n).fill(0);
  for (let k = 0; k <= keep; k++) {
    let re = 0;
    let im = 0;
    for (let j = 0; j < n; j++) {
      const a = (-2 * Math.PI * k * j) / n;
      re += radii[j] * Math.cos(a);
      im += radii[j] * Math.sin(a);
    }
    const scale = k === 0 || k === n / 2 ? 1 / n : 2 / n;
    for (let j = 0; j < n; j++) {
      const a = (2 * Math.PI * k * j) / n;
      out[j] += scale * (re * Math.cos(a) - im * Math.sin(a));
    }
  }
  return out;
}

// The radial profile this skill draws from: base template, style
// rule, harmonic keep for that style. Exported so tests and callers
// can check that the angular profile is not smoothed.
export function earRadialProfile(angle = "front", style = "rounded") {
  if (!EAR_ANGLES.includes(angle)) throw new Error(`EAR: angle must be one of ${EAR_ANGLES.join(", ")}, got ${angle}`);
  if (!EAR_STYLES.includes(style)) throw new Error(`EAR: style must be one of ${EAR_STYLES.join(", ")}, got ${style}`);
  const keep = { flat: 2, rounded: 5, angular: 8 }[style];
  return harmonicFilter(styleRadii(baseRadii(angle), style), keep);
}

// Contour box ratio and centre shift by angle (technique 3), fitted
// on practice cases. kw, kh multiply the spec box; dx, dy shift the
// contour centre in units of spec W, H.
const BOX = Object.freeze({
  front: [1.05, 1.06, 0, 0],
  tq_left: [0.97, 1.06, -0.03, 0],
  tq_right: [0.97, 1.06, 0.03, 0],
  profile: [0.91, 1.05, -0.02, 0],
});

// Landmark offsets by angle (technique 2), relative to the spec
// centre, in units of spec W, H. Fitted group means.
const LANDMARKS = Object.freeze({
  front: [["tragus", -0.1, 0.02], ["inner_helix", 0.08, -0.18], ["lobe_mid", 0, 0.4], ["helix_inner_top", 0.02, -0.34]],
  profile: [["tragus", 0.1, 0.03], ["inner_helix", -0.06, -0.16], ["lobe_mid", -0.02, 0.4], ["helix_inner_top", -0.02, -0.33]],
  tq_left: [["tragus", -0.09, 0.02], ["inner_helix", 0.02, -0.17], ["lobe_mid", -0.01, 0.4], ["helix_inner_top", -0.02, -0.34]],
  tq_right: [["tragus", 0.01, 0.02], ["inner_helix", 0.08, -0.17], ["lobe_mid", 0.01, 0.4], ["helix_inner_top", 0.02, -0.34]],
});

const WARP_K = 0.529; // lower outline width slope vs cue deviation.
const CUE_LM_K = 0.008; // tragus offset slope vs cue deviation, fitted near zero.

// Smooth closed path through anchor points, Catmull-Rom to cubic
// Beziers. Same construction as smoothClosedPath in part.mjs.
function smoothClosedPath(pts) {
  const p = pts.map(([x, y]) => [r1(x), r1(y)]);
  const n = p.length;
  const get = (i) => p[((i % n) + n) % n];
  let d = `M ${p[0][0]},${p[0][1]}`;
  for (let s = 0; s < n; s++) {
    const p0 = get(s - 1);
    const p1 = get(s);
    const p2 = get(s + 1);
    const p3 = get(s + 2);
    d += ` C ${r1(p1[0] + (p2[0] - p0[0]) / 6)},${r1(p1[1] + (p2[1] - p0[1]) / 6)} ${r1(p2[0] - (p3[0] - p1[0]) / 6)},${r1(p2[1] - (p3[1] - p1[1]) / 6)} ${p2[0]},${p2[1]}`;
  }
  return d + " Z";
}

function normalizeAngle(angle) {
  if (angle === "three-quarter") return "tq_right";
  if (angle === "three-quarter-left") return "tq_left";
  if (angle === "three-quarter-right") return "tq_right";
  return angle;
}

// Build one ear. Spec: { cx, cy, W, H, angle, style, cue }.
// cx, cy is the spec centre. W is the spec width, H the spec landmark
// height. angle is front, tq_left, tq_right, or profile
// (three-quarter reads as tq_right). style is flat, rounded, or
// angular. cue is the observed tragus offset ratio, -0.1 to 0.5,
// default 0.2 (the fitted mean). Returns the closed path, the contour
// centre and box, and the landmark positions in the same units.
export function earPath(spec = {}) {
  const angle = normalizeAngle(spec.angle ?? "front");
  const style = spec.style ?? "rounded";
  const cue = spec.cue ?? EAR_CUE_MEAN;
  const { cx, cy, W, H } = spec;
  if (!EAR_ANGLES.includes(angle)) throw new Error(`EAR: angle must be one of ${EAR_ANGLES.join(", ")}, got ${spec.angle}`);
  if (!EAR_STYLES.includes(style)) throw new Error(`EAR: style must be one of ${EAR_STYLES.join(", ")}, got ${style}`);
  if (!(W > 0) || !(H > 0)) throw new Error(`EAR: W and H must be positive, got W ${W}, H ${H}`);
  if (typeof cue !== "number" || cue < EAR_CUE_RANGE[0] || cue > EAR_CUE_RANGE[1]) {
    throw new Error(`EAR: cue must be ${EAR_CUE_RANGE[0]} to ${EAR_CUE_RANGE[1]}, got ${cue}`);
  }
  const prof = earRadialProfile(angle, style);
  const anchors = [];
  for (let i = 0; i < 32; i++) {
    const t = (i / 32) * 16;
    const j = Math.floor(t) % 16;
    const u = t - Math.floor(t);
    const rad = prof[j] * (1 - u) + prof[(j + 1) % 16] * u;
    const a = (i / 32) * 2 * Math.PI;
    anchors.push([rad * Math.cos(a), rad * Math.sin(a)]);
  }
  const xs = anchors.map((p) => p[0]);
  const ys = anchors.map((p) => p[1]);
  const [kw, kh, dx, dy] = BOX[angle];
  const sx = (W * kw) / (Math.max(...xs) - Math.min(...xs));
  const sy = (H * kh) / (Math.max(...ys) - Math.min(...ys));
  const ccx = cx + dx * W;
  const ccy = cy + dy * H;
  const cueDev = cue - EAR_CUE_MEAN;
  const pts = anchors.map(([x, y]) => {
    let px = ccx + x * sx;
    const py = ccy + y * sy;
    if (py > ccy) px = ccx + (px - ccx) * (1 + WARP_K * cueDev); // technique 5.
    return [px, py];
  });
  const landmarks = {};
  for (const [name, ox, oy] of LANDMARKS[angle]) {
    let lx = cx + ox * W;
    if (name === "tragus") lx += CUE_LM_K * cueDev * W; // technique 5, fitted near zero.
    landmarks[name] = [r1(lx), r1(cy + oy * H)];
  }
  return {
    d: smoothClosedPath(pts),
    kind: "ear",
    cx: r1(ccx),
    cy: r1(ccy),
    w: r1(W * kw),
    h: r1(H * kh),
    angle,
    style,
    landmarks,
  };
}
