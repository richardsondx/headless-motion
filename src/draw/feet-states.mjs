// feet-states.mjs — Round 1 of the limb program (Owner
// Directive 5, Dec 6, 2026): the foot in every state.
//
// Before this round the engine knew a planted foot (flat, pitch
// 0) and a lifted foot (pitch from the shin, limb rework PR
// #18). It had no per-phase table: nothing said what the ankle
// does at loading response against terminal stance, which part
// of the sole touches in each phase, what changes on a step,
// or how the three standing views differ at the foot.
//
// This module is the state table as descriptors. Each state
// carries: ankleDeg (clinical sign: positive is dorsiflexion,
// toe up toward the shin; negative is plantarflexion, toe
// down), the checker range for that angle, the sole contact
// pattern, and toeDirDeg (the heel-to-toe axis direction in
// the screen plane, degrees, 0 = along travel, positive =
// toe rotated down or outward as the view states).
//
// Rules and sources live in refs/feet-states/ (12 new sources,
// EXT-FS1 to EXT-FS12; every bar-bearing number confirmed by
// at least 2; disagreements recorded with the governing
// family named). Summary:
// - R-FS1: 8 walk phases, Rancho Los Amigos order.
// - R-FS2: ankle angle per phase (see WALK_PHASES below).
// - R-FS3: sole contact per phase: heel, flat, flat, forefoot,
//   toe, none, none, none.
// - R-FS4: the toe points along travel in every phase; a toe
//   pointing back against travel is a hook foot.
// - R-FS5: a cycle with every phase planted flat is a defect
//   (FLAT_CYCLE), not a style.
// - R-FS6: standing feet flat, ankle neutral, splay by view.
// - R-FS7: seated feet flat, separate, outline gap at least
//   0.05 of U (the owner's limb rework bar).
// - R-FS8: step up: lead foot flat on the step in
//   dorsiflexion, trailing foot pushes off its toes.

import { FOOT_RULES, footAt } from "./foot.mjs";

const r1 = (n) => Math.round(n * 10) / 10;

export const WALK_PHASES = Object.freeze([
  Object.freeze({ id: "initial-contact", ankleDeg: 0, range: Object.freeze([-5, 5]), contact: "heel" }),
  Object.freeze({ id: "loading-response", ankleDeg: -10, range: Object.freeze([-15, 0]), contact: "flat" }),
  Object.freeze({ id: "midstance", ankleDeg: 5, range: Object.freeze([0, 10]), contact: "flat" }),
  Object.freeze({ id: "terminal-stance", ankleDeg: 10, range: Object.freeze([0, 15]), contact: "forefoot" }),
  Object.freeze({ id: "pre-swing", ankleDeg: -20, range: Object.freeze([-25, -15]), contact: "toe" }),
  Object.freeze({ id: "initial-swing", ankleDeg: -10, range: Object.freeze([-15, -5]), contact: "none" }),
  Object.freeze({ id: "midswing", ankleDeg: 0, range: Object.freeze([-5, 5]), contact: "none" }),
  Object.freeze({ id: "terminal-swing", ankleDeg: 0, range: Object.freeze([-5, 5]), contact: "none" }),
]);

export const FEET_STATE_BARS = Object.freeze({
  standAnkleRange: Object.freeze([-5, 5]),
  sitAnkleRange: Object.freeze([-5, 10]),
  sitOutlineGapMinU: 0.05, // Owner bar, limb rework (refs/limbs R-L3).
  stepLeadRange: Object.freeze([10, 25]),
  stepTrailRange: Object.freeze([-20, -10]),
  // A swing toe whose axis has no forward component points
  // back against travel: the hook foot of the limb rework.
  hookBackDeg: 90,
});

// The foot pitch in screen space (toe down positive) is the
// negative of the clinical ankle angle: dorsiflexion lifts
// the toe, plantarflexion drops it.
export function pitchFromAnkle(ankleDeg) {
  return r1(-ankleDeg);
}

function descriptor(plan, base) {
  const ankle = { x: 0, y: 0 };
  const foot = footAt(plan, ankle, {
    view: base.view === "profile" || base.state === "walk" || base.state === "step-up" ? "profile" : base.view,
    yawDeg: base.view === "profile" || base.state === "walk" || base.state === "step-up" ? pitchFromAnkle(base.ankleDeg) : base.toeDirDeg,
    planted: base.contact !== "none",
  });
  return Object.freeze({
    kind: "feetState",
    ...base,
    footPitchDeg: pitchFromAnkle(base.ankleDeg),
    foot,
  });
}

// The 8 walk phases for one foot, profile view, travel +x.
export function walkCycleFeet(plan) {
  return WALK_PHASES.map((p) =>
    descriptor(plan, {
      state: "walk",
      phase: p.id,
      view: "profile",
      ankleDeg: p.ankleDeg,
      ankleRange: p.range,
      contact: p.contact,
      // In profile the toe direction is the pitch: the toe
      // sits at the end of the pitched axis, always with a
      // forward component in a correct cycle (R-FS4).
      toeDirDeg: pitchFromAnkle(p.ankleDeg),
    }),
  );
}

// Standing feet in the 3 views. Front: axis projects down
// with the R-F5 splay; three-quarter: between front and
// profile; profile: axis along travel, flat.
export function standFeet(plan, view = "front", side = 1) {
  const toeDirDeg =
    view === "profile" ? 0 : view === "three-quarter" ? r1(45 - side * FOOT_RULES.frontSplayDeg * 0.5) : r1(90 - side * FOOT_RULES.frontSplayDeg);
  return [
    descriptor(plan, {
      state: "stand",
      view,
      side: side < 0 ? "left" : "right",
      ankleDeg: 0,
      ankleRange: FEET_STATE_BARS.standAnkleRange,
      contact: "flat",
      toeDirDeg,
    }),
  ];
}

// The seated pair: both feet flat, toes forward, with the
// outline gap the limb rework measured (ankle centre gap
// FOOT_RULES.sitAnkleGapU minus the foot width, in U).
export function sitFeet(plan) {
  const outlineGapU = r1(FOOT_RULES.sitAnkleGapU - plan.footW / plan.U);
  return [-1, 1].map((side) =>
    descriptor(plan, {
      state: "sit",
      view: "front",
      side: side < 0 ? "left" : "right",
      ankleDeg: 0,
      ankleRange: FEET_STATE_BARS.sitAnkleRange,
      contact: "flat",
      toeDirDeg: r1(90 - side * FOOT_RULES.frontSplayDeg),
      outlineGapU,
    }),
  );
}

// Step up: lead foot flat on the step (elevated ground, its
// own ground line one step above), trailing foot on its toes
// on the lower ground, pushing.
export function stepUpFeet(plan) {
  // The lead foot sits FLAT on the step: the dorsiflexion of
  // R-FS8 is the ankle joint angle against the leaning shin,
  // not a foot pitch. Its drawn pitch is 0, unlike the walk
  // phases, where the pitch is the phase articulation.
  const lead = descriptor(plan, {
    state: "step-up",
    role: "lead",
    view: "profile",
    ankleDeg: 20,
    ankleRange: FEET_STATE_BARS.stepLeadRange,
    contact: "flat-on-step",
    toeDirDeg: 0,
    groundLiftU: 0.35, // One step rise, in U. Drawing scale only.
  });
  return [
    Object.freeze({
      ...lead,
      footPitchDeg: 0,
      foot: footAt(plan, { x: 0, y: 0 }, { view: "profile", yawDeg: 0, planted: true }),
    }),
    descriptor(plan, {
      state: "step-up",
      role: "trailing",
      view: "profile",
      ankleDeg: -14,
      ankleRange: FEET_STATE_BARS.stepTrailRange,
      contact: "toe",
      toeDirDeg: pitchFromAnkle(-14),
      groundLiftU: 0,
    }),
  ];
}

// Every state this round covers, for one character plan:
// 3 stand views, 8 walk phases, the sit pair, the step-up pair.
export function allFeetStates(plan) {
  return [
    ...standFeet(plan, "front", 1),
    ...standFeet(plan, "three-quarter", 1),
    ...standFeet(plan, "profile", 1),
    ...walkCycleFeet(plan),
    ...sitFeet(plan),
    ...stepUpFeet(plan),
  ];
}

// --- Planted defects, kept as fixtures so the checker can be
// proven to fail each one by name. ---

// Hook foot: the initial-swing toe points back against travel.
export function hookFootCycle(plan) {
  return walkCycleFeet(plan).map((d) =>
    d.phase === "initial-swing" ? Object.freeze({ ...d, toeDirDeg: 170, footPitchDeg: 170 }) : d,
  );
}

// Flat cycle: every phase planted flat, ankle locked at 0, no
// heel lift, no toe off, no swing clearance.
export function flatCycle(plan) {
  return walkCycleFeet(plan).map((d) =>
    Object.freeze({ ...d, ankleDeg: 0, contact: "flat", toeDirDeg: 0, footPitchDeg: 0 }),
  );
}

// Merged sit feet: the pair collapsed to one centre blob, the
// Owner Correction 4 failure, as a gap under the bar.
export function mergedSitFeet(plan) {
  return sitFeet(plan).map((d) => Object.freeze({ ...d, outlineGapU: 0.01 }));
}
