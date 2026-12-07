// DV-6 body plan family tests: two families draw with
// parameters only, both pass DV-1 to DV-4 at their own plan
// sizes, the third character validates within one named-error
// fix round, and broken variants fail by name. The checker is
// src/draw/body-family-check.mjs.
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { bodyPlan, FAMILIES } from "../../src/draw/body-plan.mjs";
import { checkBodyFamilies, FAMILY_CHECK_BARS } from "../../src/draw/body-family-check.mjs";
import { THIRD_CHARACTER, buildThirdCharacter } from "../../src/draw/body-family-fixtures.mjs";
import { checkFaceModel } from "../../src/draw/face-check.mjs";
import { faceAtTurn } from "../../src/draw/face.mjs";
import { earPaths, defaultTailSpine } from "../../src/draw/part.mjs";
import { rig, posePreset } from "../../src/draw/rig.mjs";
import { face } from "../../src/draw/face.mjs";
import { renderCharacter } from "../../src/draw/render.mjs";

test("the milo family is the current plan exactly (every legacy size field)", () => {
  const p = bodyPlan(128);
  assert.equal(p.family, "milo");
  assert.equal(p.headW, 217.6);
  assert.equal(p.headH, 216.6);
  assert.equal(p.headRatio, 1.7);
  assert.equal(p.trunkH, 194.6);
  assert.equal(p.trunkAspect, 1.52);
  assert.equal(p.bellyW, 92.2);
  assert.equal(p.bellyH, 112.9);
  assert.equal(p.limbW, 35.8);
  assert.equal(p.footW, 55.8);
  assert.equal(p.tailLen, 112);
  assert.equal(p.earShape, "triangle");
  assert.equal(p.muzzleLength, 1);
  // Explicit milo family with no overrides is the same plan.
  assert.deepEqual(bodyPlan(128, { family: "milo" }), p);
});

test("the default milo render is byte-identical to the limb-rework render", () => {
  // This hash pinned the pre-DV-6 render through DV-6, which
  // changed no milo pixels. The limb rework (Dec 6, 2026,
  // Owner Correction 4) changes milo pixels on purpose:
  // tapered legs and arms, an articulated foot, and a paw at
  // every hand. The hash now pins THAT render, so any later
  // silent pixel change still fails here by name.
  // Dec 6, 2026, Round 5 rework (Owner Correction 6): the ear
  // paths now carry a data-ear attribute so the identity
  // checker can count ears in the SVG. The attribute draws no
  // pixel; the hash moves for the attribute only and now pins
  // the attributed render.
  const plan = bodyPlan(128);
  const posed = rig(plan, posePreset("stand").params);
  const out = renderCharacter(plan, posed, face(posed.head, posed.view, "neutral"));
  const sha = createHash("sha256").update(out.svg).digest("hex");
  assert.equal(sha, "67e07b39df20d64613b18dc0605000f4aa3c73d808ae6eaa9f3451ac2455d71d");
});

test("two families ship, with the stated parameter tables", () => {
  assert.deepEqual(Object.keys(FAMILIES), ["milo", "heavy"]);
  const heavy = bodyPlan(128, { family: "heavy" });
  assert.equal(heavy.headRatio, 1.55);
  assert.equal(heavy.trunkAspect, 1.32);
  assert.equal(heavy.limbToTrunk, 0.22);
  assert.equal(heavy.tailToTrunk, 0.7);
  assert.equal(heavy.muzzleLength, 1.3);
  assert.equal(heavy.earShape, "round");
  assert.ok(heavy.trunkH < bodyPlan(128).trunkH, "heavy trunk shorter at the same width U (wider read)");
  assert.ok(heavy.limbW < bodyPlan(128).limbW, "heavy limbs thinner share");
  assert.ok(heavy.tailLen < bodyPlan(128).tailLen, "heavy tail shorter share");
});

test("overrides inside a family band are accepted, outside throw BODY_FAMILY by name", () => {
  assert.equal(bodyPlan(128, { family: "heavy", headRatio: 1.6 }).headRatio, 1.6);
  assert.equal(bodyPlan(128, { family: "milo", tailToTrunk: 1.0 }).tailLen, 128);
  assert.throws(() => bodyPlan(128, { family: "heavy", headRatio: 1.7 }), /BODY_FAMILY/);
  assert.throws(() => bodyPlan(128, { family: "heavy", limbToTrunk: 0.28 }), /BODY_FAMILY/);
  assert.throws(() => bodyPlan(128, { family: "milo", muzzleLength: 1.3 }), /BODY_FAMILY/);
  assert.throws(() => bodyPlan(128, { family: "milo", earShape: "round" }), /BODY_FAMILY/);
  assert.throws(() => bodyPlan(128, { family: "giant" }), /BODY_FAMILY/);
  // The legacy locked bars still hold through the family route.
  assert.throws(() => bodyPlan(128, { headRatio: 1.4 }), /BODY_PLAN/);
  assert.throws(() => bodyPlan(128, { trunkAspect: 1.0 }), /BODY_PLAN/);
});

test("ear shape and tail share change the drawing through parameters only", () => {
  const milo = bodyPlan(128);
  const heavy = bodyPlan(128, { family: "heavy" });
  const miloEar = earPaths(milo, 0)[0];
  const heavyEar = earPaths(heavy, 0)[0];
  assert.ok(heavyEar.w > miloEar.w, `round ear wider: ${heavyEar.w} over ${miloEar.w}`);
  const miloTail = defaultTailSpine(milo).spine;
  const heavyTail = defaultTailSpine(heavy).spine;
  const reach = (spine) => Math.abs(spine[spine.length - 1][0] - spine[0][0]);
  assert.ok(reach(heavyTail) < reach(miloTail), `heavy tail reach ${reach(heavyTail)} under milo ${reach(miloTail)}`);
  const miloMuzzle = faceAtTurn({ cx: 0, cy: 0, w: milo.headW, muzzleScale: milo.muzzleScale }, 0, "neutral").marks.find((m) => m.kind === "muzzle");
  const heavyMuzzle = faceAtTurn({ cx: 0, cy: 0, w: heavy.headW, muzzleScale: heavy.muzzleScale }, 0, "neutral").marks.find((m) => m.kind === "muzzle");
  assert.ok(heavyMuzzle.rx / heavy.headW > miloMuzzle.rx / milo.headW, "heavy muzzle longer as a share of its head");
});

test("both families pass DV-1 to DV-4 at their own plans (family checker, U 128)", () => {
  const res = checkBodyFamilies({ U: 128 });
  assert.deepEqual(res.findings, [], JSON.stringify(res.findings.slice(0, 4)));
  assert.equal(res.perFamily.milo.checkerPass, true);
  assert.equal(res.perFamily.heavy.checkerPass, true);
  assert.equal(res.perFamily.heavy.dv3.sitOverlapSqPx, 0);
});

test("held-out sizes U 144 and U 200 pass the same family bars", () => {
  for (const U of [144, 200]) {
    const res = checkBodyFamilies({ U });
    assert.deepEqual(res.findings, [], `U ${U}: ${JSON.stringify(res.findings.slice(0, 4))}`);
  }
});

test("a broken heavy plan (milo trunk aspect) fails FAMILY_DISTINCT by name", () => {
  const plans = {
    milo: bodyPlan(128),
    heavy: bodyPlan(128, { family: "heavy", trunkAspect: 1.42, limbToTrunk: 0.25, muzzleLength: 1.2, tailToTrunk: 0.8 }),
  };
  // trunkAspect diff is now 0.10, under the 0.15 bar.
  assert.ok(Math.abs(plans.milo.trunkAspect - plans.heavy.trunkAspect) < FAMILY_CHECK_BARS.trunkAspectDiff);
  const res = checkBodyFamilies({ U: 128, plans });
  assert.equal(res.ok, false);
  assert.ok(res.findings.some((f) => f.fault === "FAMILY_DISTINCT"), JSON.stringify(res.findings.slice(0, 4)));
});

test("third character: one named-error fix round, then it validates and passes DV-1", () => {
  assert.equal(THIRD_CHARACTER.description, "a tall lean lookout with long limbs, small head, long tail");
  const { error, plan } = buildThirdCharacter(128);
  assert.match(error.message, /BODY_FAMILY/);
  assert.match(error.message, /limbToTrunk/);
  // Only the named parameter moved between attempt and correction.
  const changed = Object.keys(THIRD_CHARACTER.attemptedOverrides).filter(
    (k) => THIRD_CHARACTER.attemptedOverrides[k] !== THIRD_CHARACTER.correctedOverrides[k],
  );
  assert.deepEqual(changed, ["limbToTrunk"]);
  assert.equal(plan.family, "milo");
  assert.equal(plan.headRatio, 1.5);
  assert.equal(plan.limbToTrunk, 0.32);
  assert.equal(plan.tailToTrunk, 1.05);
  // The corrected character passes the DV-1 face checker at its
  // own head size and muzzle length, and draws end to end.
  const head = { cx: 0, cy: 0, w: plan.headW, muzzleScale: plan.muzzleScale };
  const dv1 = checkFaceModel(head, (h, t, e, o) => faceAtTurn(h, t, e, o));
  assert.deepEqual(dv1.findings, [], JSON.stringify(dv1.findings.slice(0, 3)));
  const posed = rig(plan, posePreset("stand").params);
  const out = renderCharacter(plan, posed, face(posed.head, posed.view, "neutral"));
  assert.ok(out.svg.includes("<svg"), "third character renders");
});

test("third character at held-out U 200 validates through the same fix round", () => {
  const { error, plan } = buildThirdCharacter(200);
  assert.match(error.message, /BODY_FAMILY/);
  assert.equal(plan.U, 200);
  assert.equal(plan.limbToTrunk, 0.32);
});
