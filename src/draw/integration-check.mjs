// integration-check.mjs — the Round 5 checker. It grades one
// assembled pose (integration.mjs) with every limb checker
// from Rounds 1 to 4, unchanged, and tags each finding with
// the round that produced it. No bar in any round checker is
// moved, wrapped, or re-stated here.
//
// Fault names are the rounds' own: ANKLE_PHASE, SOLE_CONTACT,
// TOE_DIRECTION, HOOK_FOOT, FLAT_CYCLE, SIT_FOOT_MERGE
// (Round 1); TAPER_CURVE, KNEE_BEND, KNEE_POSITION,
// LEG_SEPARATION, LEG_OVERLAP, SILHOUETTE_WIDTH (Round 2);
// TOE_COUNT, TOE_SPACING, THUMB_PLACEMENT, WRAP_CROSSINGS,
// OCCLUSION_ORDER, DISC_HAND (Round 3); ELBOW_BEND,
// ELBOW_POSITION, SHOULDER_RANGE, HAND_ARM_RATIO,
// ARM_TRUNK_CLASH, ARM_ARM_CLASH (Round 4, TAPER_CURVE is
// shared with Round 2 by name on purpose).

import { feetStatesCheck } from "./feet-states-check.mjs";
import { legsCheck, strideCheck } from "./legs-check.mjs";
import { pawsHandsCheck } from "./paws-hands-check.mjs";
import { armsCheck, armPairCheck } from "./arms-check.mjs";

const r3 = (n) => Math.round(n * 1000) / 1000;

export function integrationCheck(assembly, plan) {
  const tag = (round) => (f) => ({ ...f, round, pose: assembly.pose });
  const findings = [
    ...feetStatesCheck(assembly.feet).map(tag(1)),
    ...legsCheck(assembly.legs, plan).map(tag(2)),
    ...(assembly.stride ? strideCheck(assembly.stride, plan).map(tag(2)) : []),
    ...pawsHandsCheck(assembly.paws, plan).map(tag(3)),
    ...armsCheck(assembly.arms, plan).map(tag(4)),
    ...assembly.armPairs.flatMap((pair) => armPairCheck(pair, plan)).map(tag(4)),
  ];
  return findings;
}

// Every pose of one character, findings concatenated.
export function integrationCheckAll(assemblies, plan) {
  return assemblies.flatMap((a) => integrationCheck(a, plan));
}

// Silhouette profile of one pose: the horizontal extent of
// every leg and arm joint in the assembly, plus one limb
// width for the outline on each side, in units of U. This is
// a measurement for the record (refs/integration/), compared
// against the closest reference family ranges there; it is
// not a pass bar of its own.
export function silhouetteProfile(assembly, plan) {
  const xs = [];
  for (const d of assembly.legs) xs.push(d.hip.x, d.knee.x, d.ankle.x);
  if (assembly.stride) {
    xs.push(assembly.stride.stance.ankle.x, assembly.stride.swing.ankle.x, assembly.stride.stance.knee.x, assembly.stride.swing.knee.x);
  }
  for (const d of assembly.arms) xs.push(d.shoulder.x, d.elbow.x, d.hand.x);
  for (const pair of assembly.armPairs) {
    xs.push(pair.left.shoulder.x, pair.left.hand.x, pair.right.shoulder.x, pair.right.hand.x);
  }
  const widthU = r3((Math.max(...xs) - Math.min(...xs)) / plan.U + plan.limbW / plan.U);
  return Object.freeze({ pose: assembly.pose, family: plan.family, widthU, limbRatio: r3(plan.limbW / plan.U) });
}

export function silhouetteProfiles(assemblies, plan) {
  return assemblies.map((a) => silhouetteProfile(a, plan));
}
