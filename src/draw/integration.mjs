// integration.mjs — Round 5 of the limb program (Owner
// Directive 5, Dec 6, 2026): integration and judgement.
//
// Rounds 1 to 4 gave each part its own state table and its
// own checker: feet (feet-states), legs (legs), paws and
// hands (paws-hands), arms (arms). Nothing ran them together
// on one pose of one character. This module is that assembly:
// the 3 factory characters (pip, bruno, fern) plus Milo, in
// 6 poses each (stand, walk mid-stride, sit, reach, carry,
// wave), where every pose is built only from the round 1 to 4
// descriptors, so the round 1 to 4 checkers can grade the
// whole pose at once (integration-check.mjs).
//
// Pose mapping, stated once here:
// - stand: stand feet and legs, open paw, rest arm and pair.
// - walk: the full 8-phase feet and legs cycles (the cycle
//   level faults, HOOK_FOOT and FLAT_CYCLE, only exist on a
//   full cycle) plus the stride pair, relaxed paw, rest arm.
// - sit: sit feet and legs, relaxed paw, hold arm and pair.
// - reach: profile stand feet, stand legs, point paw, reach
//   arm and pair.
// - carry: profile stand feet, stand legs, rod and ball grip
//   paws, carry arm and pair.
// - wave: profile stand feet, stand legs, wave paw, wave arm
//   and pair.

import { bodyPlan } from "./body-plan.mjs";
import { buildCharacters } from "./factory.mjs";
import { FACTORY_SPECS } from "./factory-fixtures.mjs";
import { standFeet, sitFeet, walkCycleFeet, hookFootCycle } from "./feet-states.mjs";
import { standLegs, sitLegs, walkCycleLegs, stridePair } from "./legs.mjs";
import { openPaw, relaxedPaw, pointPaw, wavePaw, gripRodPaw, gripBallPaw, discGripPaw } from "./paws-hands.mjs";
import { armPose, armPairFront } from "./arms.mjs";

export const INTEGRATION_POSES = Object.freeze(["stand", "walk", "sit", "reach", "carry", "wave"]);

// The four characters of this round: Milo at U 128 plus the
// three factory characters at their own plans.
export function integrationCharacters() {
  const factory = buildCharacters(FACTORY_SPECS);
  return [
    { name: "milo", plan: bodyPlan(128), def: null },
    ...factory.map((def) => ({ name: def.spec.name, plan: def.plan, def })),
  ];
}

export function poseAssembly(plan, poseId) {
  const stand = { feet: standFeet(plan, "profile", 1), legs: standLegs(plan) };
  switch (poseId) {
    case "stand":
      return Object.freeze({ pose: poseId, feet: [...standFeet(plan, "front", 1), ...standFeet(plan, "profile", 1)], legs: standLegs(plan), stride: null, paws: [openPaw(plan)], arms: [armPose(plan, "rest")], armPairs: [armPairFront(plan, "rest")] });
    case "walk":
      return Object.freeze({ pose: poseId, feet: walkCycleFeet(plan), legs: walkCycleLegs(plan), stride: stridePair(plan), paws: [relaxedPaw(plan)], arms: [armPose(plan, "rest")], armPairs: [] });
    case "sit":
      return Object.freeze({ pose: poseId, feet: sitFeet(plan), legs: sitLegs(plan), stride: null, paws: [relaxedPaw(plan)], arms: [armPose(plan, "hold")], armPairs: [armPairFront(plan, "hold")] });
    case "reach":
      return Object.freeze({ pose: poseId, ...stand, stride: null, paws: [pointPaw(plan)], arms: [armPose(plan, "reach")], armPairs: [armPairFront(plan, "reach")] });
    case "carry":
      return Object.freeze({ pose: poseId, ...stand, stride: null, paws: [gripRodPaw(plan), gripBallPaw(plan)], arms: [armPose(plan, "carry")], armPairs: [armPairFront(plan, "carry")] });
    case "wave":
      return Object.freeze({ pose: poseId, ...stand, stride: null, paws: [wavePaw(plan)], arms: [armPose(plan, "wave")], armPairs: [armPairFront(plan, "wave")] });
    default:
      throw new Error(`INTEGRATION_POSE: unknown pose "${poseId}"; known poses: ${INTEGRATION_POSES.join(", ")}`);
  }
}

export function allPoseAssemblies(plan) {
  return INTEGRATION_POSES.map((p) => poseAssembly(plan, p));
}

// --- Planted defects. Each breaks one part inside one pose;
// the integration checker must fail it by that part's name. ---

// Walk pose with the Round 1 hook foot cycle inside it.
export function hookWalkAssembly(plan) {
  const a = poseAssembly(plan, "walk");
  return Object.freeze({ ...a, feet: hookFootCycle(plan) });
}

// Carry pose with the Round 3 disc hand on the rod.
export function discCarryAssembly(plan) {
  const a = poseAssembly(plan, "carry");
  return Object.freeze({ ...a, paws: [discGripPaw(plan), gripBallPaw(plan)] });
}
