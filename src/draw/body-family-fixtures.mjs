// body-family-fixtures.mjs — DV-6 third character fixture.
//
// The third character is defined from a one-line description
// using family parameters only, by a named mid-tier model role
// (the fixture author role in the DV-6 run; no code path, no new
// family). The record below keeps the whole fix round: the
// first attempt, the named error it hit, and the corrected
// in-band parameters that validate and pass the DV checkers
// (graded in tests/draw/body-family.test.mjs through
// checkBodyFamilies on this character's plan plus the DV-1
// face checker at its own head size).

import { bodyPlan } from "./body-plan.mjs";

export const THIRD_CHARACTER = Object.freeze({
  name: "lookout",
  description: "a tall lean lookout with long limbs, small head, long tail",
  // Nearest family: milo. Heavy is the opposite build (wide
  // trunk, short limb share, short tail), so the lookout is
  // milo overrides pushed to the lean ends of the milo bands.
  family: "milo",
  // First attempt: limb share 0.38, past the milo band top
  // (0.32). bodyPlan rejects it with a BODY_FAMILY error
  // naming limbToTrunk and the band.
  attemptedOverrides: Object.freeze({
    headRatio: 1.5,
    trunkAspect: 1.65,
    limbToTrunk: 0.38,
    tailToTrunk: 1.05,
    muzzleLength: 0.9,
    earShape: "triangle",
  }),
  expectedError: "BODY_FAMILY",
  // The one fix round: only the named parameter moves, to the
  // band top. Every other parameter stays as first chosen.
  correctedOverrides: Object.freeze({
    headRatio: 1.5,
    trunkAspect: 1.65,
    limbToTrunk: 0.32,
    tailToTrunk: 1.05,
    muzzleLength: 0.9,
    earShape: "triangle",
  }),
});

// Run the fix round: attempt, capture the named error, correct,
// validate. Returns { error, plan } where error is the first
// attempt's BODY_FAMILY error and plan is the corrected plan.
export function buildThirdCharacter(U = 128) {
  let error = null;
  try {
    bodyPlan(U, { family: THIRD_CHARACTER.family, ...THIRD_CHARACTER.attemptedOverrides });
  } catch (err) {
    error = err;
  }
  if (!error) throw new Error("THIRD_CHARACTER: the attempted overrides unexpectedly validated; the fixture no longer exercises a fix round");
  if (!/BODY_FAMILY/.test(error.message)) throw new Error(`THIRD_CHARACTER: the attempt failed with the wrong error: ${error.message}`);
  const plan = bodyPlan(U, { family: THIRD_CHARACTER.family, ...THIRD_CHARACTER.correctedOverrides });
  return { error, plan };
}
