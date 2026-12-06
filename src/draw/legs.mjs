// legs.mjs — Round 2 of the limb program (Owner Directive 5,
// Dec 6, 2026): the leg in every state.
//
// Before this round the engine drew a leg as a hip, a knee, and
// an ankle from the rig, with widths only at those 3 points
// (legPath in part.mjs). Nothing said how the width runs along
// the segment, what the knee does in each walk phase, or how
// the leg folds in a kneel. Round 1 gave the foot a per-phase
// table; this module gives the leg one.
//
// Each descriptor carries: hipDeg (thigh angle from straight
// down, forward positive), kneeDeg (knee flexion, the shin
// bent back from the thigh line), the hip, knee, and ankle
// positions computed by forward kinematics, and the taper
// profile: the leg width at 4 sample points along the thigh
// and 4 along the shin, as ratios of the plan limb width.
//
// Segment lengths follow the shipped rig: solveLeg splits the
// leg length in half, so thigh and shin are equal here, each
// 0.60 of U (an engineering choice, recorded in refs/legs).
//
// Rules and sources live in refs/legs/ (14 sources, EXT-LG1
// to EXT-LG14; every bar-bearing number confirmed by at
// least 2; disagreements recorded with the governing family
// named). Summary:
// - R-LG1 and R-LG2: 8 walk phases, knee flexion per phase.
// - R-LG3: hip flexion per walk phase.
// - R-LG4: sit knee 90, thigh horizontal, shin vertical.
// - R-LG5: kneel knee 135, shin flat on the ground pointing
//   back, thigh slanting 45 degrees forward.
// - R-LG6: taper falls along both segments, never flat.
// - R-LG7: the knee sits at thigh length from the hip.
// - R-LG8: stand and sit legs stay two separate shapes.

import { FOOT_RULES } from "./foot.mjs";

const r1 = (n) => Math.round(n * 10) / 10;
const r3 = (n) => Math.round(n * 1000) / 1000;

// Width at 4 sample points per segment, ratios of limbW.
// Anchored on the shipped legPath widths (hip 1.00, knee
// 0.90, ankle 0.80) with mid samples interpolated; the shape
// (falling, never flat) is R-LG6. See refs/legs for the
// recorded disagreement with the human anatomy ratio.
export const TAPER_PROFILE = Object.freeze({
  samples: Object.freeze([0, 1 / 3, 2 / 3, 1]),
  thigh: Object.freeze([1.0, 0.97, 0.93, 0.9]),
  shin: Object.freeze([0.9, 0.87, 0.83, 0.8]),
});

export const LEG_BARS = Object.freeze({
  taperTolerance: 0.08, // Ratio points; covers the EXT-LG8 knee swell.
  kneeToleranceDeg: 3, // FK recomputation vs the stated flexion.
  kneePositionToleranceU: 0.03, // Knee distance from hip vs thigh length.
  standAnkleGapRangeU: Object.freeze([0.25, 0.9]),
  sitAnkleGapMinU: 0.6, // Ankle centres, R-LG4 (FOOT_RULES.sitAnkleGapU).
  strideSeparationMinU: 0.2, // Stance vs swing ankle x distance in a stride.
});

export const WALK_LEG_PHASES = Object.freeze([
  Object.freeze({ id: "initial-contact", hipDeg: 20, kneeDeg: 0, kneeRange: Object.freeze([0, 5]) }),
  Object.freeze({ id: "loading-response", hipDeg: 15, kneeDeg: 15, kneeRange: Object.freeze([15, 20]) }),
  Object.freeze({ id: "midstance", hipDeg: 0, kneeDeg: 5, kneeRange: Object.freeze([0, 10]) }),
  Object.freeze({ id: "terminal-stance", hipDeg: -15, kneeDeg: 5, kneeRange: Object.freeze([0, 10]) }),
  Object.freeze({ id: "pre-swing", hipDeg: -5, kneeDeg: 35, kneeRange: Object.freeze([30, 40]) }),
  Object.freeze({ id: "initial-swing", hipDeg: 15, kneeDeg: 60, kneeRange: Object.freeze([55, 65]) }),
  Object.freeze({ id: "midswing", hipDeg: 25, kneeDeg: 30, kneeRange: Object.freeze([25, 35]) }),
  Object.freeze({ id: "terminal-swing", hipDeg: 25, kneeDeg: 0, kneeRange: Object.freeze([0, 5]) }),
]);

// Segment lengths in U. Equal, per the shipped rig split.
export function legLengths(plan) {
  return { thighLen: r1(0.6 * plan.U), shinLen: r1(0.6 * plan.U) };
}

function point(from, angleFromDownDeg, len) {
  const rad = (angleFromDownDeg * Math.PI) / 180;
  return { x: r1(from.x + Math.sin(rad) * len), y: r1(from.y + Math.cos(rad) * len) };
}

function descriptor(plan, base) {
  const { thighLen, shinLen } = legLengths(plan);
  const hip = base.hip ?? { x: 0, y: 0 };
  const knee = point(hip, base.hipDeg, thighLen);
  const ankle = point(knee, base.hipDeg - base.kneeDeg, shinLen);
  const widthsAt = (profile) =>
    TAPER_PROFILE.samples.map((t, i) => ({ t: r3(t), width: r1(profile[i] * plan.limbW) }));
  return Object.freeze({
    kind: "legState",
    ...base,
    hip,
    knee,
    ankle,
    thighLen,
    shinLen,
    taper: Object.freeze({
      thigh: Object.freeze(widthsAt(TAPER_PROFILE.thigh)),
      shin: Object.freeze(widthsAt(TAPER_PROFILE.shin)),
    }),
    // Silhouette span: the horizontal extent of the leg's
    // joints, plus one limb width for the outline, in U.
    silhouetteU: r3((Math.max(hip.x, knee.x, ankle.x) - Math.min(hip.x, knee.x, ankle.x) + plan.limbW) / plan.U),
  });
}

// The 8 walk phases for one leg, profile view, travel +x.
export function walkCycleLegs(plan) {
  return WALK_LEG_PHASES.map((p) =>
    descriptor(plan, {
      state: "walk",
      phase: p.id,
      view: "profile",
      hipDeg: p.hipDeg,
      kneeDeg: p.kneeDeg,
      kneeRange: p.kneeRange,
    }),
  );
}

// Standing pair, front view: legs straight down, hips and
// ankles on the rig layout spacing (ankle centres 0.36 of U).
export function standLegs(plan) {
  const hipGapU = 0.36;
  return [-1, 1].map((side) =>
    descriptor(plan, {
      state: "stand",
      view: "front",
      side: side < 0 ? "left" : "right",
      hipDeg: 0,
      kneeDeg: 0,
      kneeRange: Object.freeze([0, 5]),
      hip: { x: r1(side * (hipGapU / 2) * plan.U), y: 0 },
      ankleGapU: hipGapU,
      pairSilhouetteU: r3(hipGapU + plan.limbW / plan.U + plan.footW / plan.U),
    }),
  );
}

// Seated pair, front view: thigh horizontal forward, shin
// vertical down, knee flexion 90 (R-LG4). The descriptor is
// graded in the front view for separation; its joint geometry
// is the side-view fold, the same fold the rig draws.
export function sitLegs(plan) {
  return [-1, 1].map((side) =>
    descriptor(plan, {
      state: "sit",
      view: "front",
      side: side < 0 ? "left" : "right",
      hipDeg: 90,
      kneeDeg: 90,
      kneeRange: Object.freeze([85, 95]),
      hip: { x: r1(side * (FOOT_RULES.sitAnkleGapU / 2) * plan.U), y: 0 },
      ankleGapU: FOOT_RULES.sitAnkleGapU,
      pairSilhouetteU: r3(FOOT_RULES.sitAnkleGapU + plan.footW / plan.U),
    }),
  );
}

// Kneel, sitting back on the heels, profile view: knee
// flexion 135, shin flat on the ground pointing back, thigh
// slanting 45 degrees forward of vertical (R-LG5).
export function kneelLeg(plan) {
  return descriptor(plan, {
    state: "kneel",
    view: "profile",
    hipDeg: 45,
    kneeDeg: 135,
    kneeRange: Object.freeze([120, 155]),
  });
}

// A stride pair: the stance leg at terminal stance and the
// swing leg at midswing, the two legs of one stride moment.
export function stridePair(plan) {
  const phases = walkCycleLegs(plan);
  return {
    stance: phases.find((d) => d.phase === "terminal-stance"),
    swing: phases.find((d) => d.phase === "midswing"),
  };
}

// Every state this round covers, for one character plan:
// the stand pair, 8 walk phases, the sit pair, the kneel.
export function allLegStates(plan) {
  return [...standLegs(plan), ...walkCycleLegs(plan), ...sitLegs(plan), kneelLeg(plan)];
}

// --- Planted defects, kept as fixtures so the checker can be
// proven to fail each one by name. ---

// Straight tube: every taper sample at full limb width, the
// constant-width tube of Owner Correction 4.
export function straightTubeLeg(plan) {
  const d = walkCycleLegs(plan)[2];
  const flat = TAPER_PROFILE.samples.map((t) => ({ t: r3(t), width: plan.limbW }));
  return Object.freeze({ ...d, taper: Object.freeze({ thigh: Object.freeze(flat), shin: Object.freeze(flat) }) });
}

// Sit with the knee barely bent: a chair pose with no fold.
export function shallowSitLegs(plan) {
  return sitLegs(plan).map((d) => {
    const knee = point(d.hip, 30, d.thighLen);
    const ankle = point(knee, 0, d.shinLen);
    return Object.freeze({ ...d, hipDeg: 30, kneeDeg: 30, knee, ankle });
  });
}

// Merged stand legs: the pair collapsed toward the centre.
export function mergedStandLegs(plan) {
  return standLegs(plan).map((d) =>
    Object.freeze({ ...d, ankleGapU: 0.05, pairSilhouetteU: r3(0.05 + plan.footW / plan.U) }),
  );
}

// Displaced knee: the knee joint pushed forward off the
// thigh circle, the ankle left where the true knee fold put
// it, so the recomputed flexion no longer matches either.
export function displacedKneeLeg(plan) {
  const d = walkCycleLegs(plan)[5];
  return Object.freeze({ ...d, knee: { x: r1(d.knee.x + 0.2 * plan.U), y: d.knee.y } });
}
