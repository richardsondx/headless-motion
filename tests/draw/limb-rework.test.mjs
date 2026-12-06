// Limb rework tests (Dec 6, 2026, Owner Correction 4,
// refs/limbs R-L1 to R-L5).
//
// Bars, all measured on the rendered descriptors through
// limb-check.mjs:
// - Planted foot: sole within 3 degrees of the ground line,
//   sole on the ground line within 1 px (FOOT_SOLE).
// - Lifted foot: direction within 45 degrees of the shin
//   direction extended, toe never back against travel
//   (HOOK_FOOT).
// - Sit: foot outlines separated by at least 0.05 of U, both
//   soles on the ground line (SIT_FOOT_MERGE).
// - Taper: shin at the ankle and forearm at the hand at most
//   0.85 of thigh at the hip and upper arm at the shoulder
//   (LIMB_TAPER).
// - Paws: every rendered hand outside a grip scene carries a
//   paw with toe lines (HAND_SHAPE).
// The pre-rework drawing (legacyLegPath, constant arm widths,
// no paws) must fail by name: HOOK_FOOT and LIMB_TAPER at
// minimum.
import test from "node:test";
import assert from "node:assert/strict";
import { bodyPlan } from "../../src/draw/body-plan.mjs";
import { rig, posePreset } from "../../src/draw/rig.mjs";
import { face } from "../../src/draw/face.mjs";
import { renderCharacter } from "../../src/draw/render.mjs";
import { legPath, legacyLegPath, LAYOUT } from "../../src/draw/part.mjs";
import { checkLimbs, limbSceneFromRender, LIMB_CHECK_BARS } from "../../src/draw/limb-check.mjs";
import { FACTORY_SPECS } from "../../src/draw/factory-fixtures.mjs";
import { buildCharacters } from "../../src/draw/factory.mjs";

const groundYFor = (U) => Math.round(LAYOUT.footBottomY * U * 10) / 10;

function limbResult(plan, poseName) {
  const posed = rig(plan, posePreset(poseName).params);
  const faced = face(posed.head, posed.view, "neutral");
  const render = renderCharacter(plan, posed, faced);
  const input = limbSceneFromRender({
    plan, posed, render, legPathFn: legPath,
    groundY: groundYFor(plan.U), sit: poseName === "sit",
  });
  return { posed, render, res: checkLimbs(input) };
}

for (const U of [128, 96]) {
  test(`Milo at U ${U}: stand, walk, and sit pass every limb bar`, () => {
    const plan = bodyPlan(U);
    for (const pose of ["stand", "walk", "sit"]) {
      const { res } = limbResult(plan, pose);
      assert.deepEqual(res.findings, [], `U ${U} ${pose}: ${JSON.stringify(res.findings)}`);
      for (const side of ["left", "right"]) {
        assert.ok(res.measurements.legs[side].shinRatio <= LIMB_CHECK_BARS.taperMax, `shin ratio ${res.measurements.legs[side].shinRatio}`);
        assert.ok(res.measurements.arms[side].forearmRatio <= LIMB_CHECK_BARS.taperMax, `forearm ratio ${res.measurements.arms[side].forearmRatio}`);
        assert.ok(res.measurements.paws[side].toeLines >= 1, "paw toe lines");
      }
    }
  });

  test(`Milo at U ${U}: planted soles are flat and on the line, the lifted foot follows the shin`, () => {
    const plan = bodyPlan(U);
    const walk = limbResult(plan, "walk");
    const planted = walk.res.measurements.legs.right;
    assert.equal(planted.soleAngleDeg, 0);
    assert.equal(planted.soleGapPx, 0);
    const lifted = walk.res.measurements.legs.left;
    assert.ok(lifted.footVsShinDeg != null && lifted.footVsShinDeg <= LIMB_CHECK_BARS.hookTolDeg, `foot vs shin ${lifted.footVsShinDeg}`);
    assert.ok(lifted.footDirDeg < 90 && lifted.footDirDeg > 0, `foot direction ${lifted.footDirDeg} must point forward and down`);
    const sit = limbResult(plan, "sit");
    assert.ok(sit.res.measurements.sitGapU >= LIMB_CHECK_BARS.sitGapMinU, `sit gap ${sit.res.measurements.sitGapU} of U`);
  });
}

test("rig articulation: planted and sit feet are flat, lifted feet pitch, contacts carry both", () => {
  const plan = bodyPlan(128);
  const stand = rig(plan, posePreset("stand").params);
  assert.ok(stand.legs.left.footPitchDeg === 0 && stand.legs.right.footPitchDeg === 0);
  assert.ok(stand.feet.every((f) => f.planted && f.footPitchDeg === 0));
  const sit = rig(plan, posePreset("sit").params);
  assert.ok(sit.legs.left.footPitchDeg === 0 && sit.legs.right.footPitchDeg === 0, "sit feet flat");
  const walk = rig(plan, posePreset("walk").params);
  assert.equal(walk.legs.right.footPitchDeg, 0, "planted walk foot flat");
  assert.ok(walk.legs.left.footPitchDeg > 0, "lifted walk foot pitches");
  const contact = walk.feet.find((f) => f.side === "left");
  assert.equal(contact.footPitchDeg, walk.legs.left.footPitchDeg);
  assert.equal(contact.planted, false);
});

test("legPath taper and planted foot: hip width is the thigh, ankle at most 0.85, foot width unchanged", () => {
  const plan = bodyPlan(128);
  const shape = legPath([0, 0], [0, 40], [0, 79], 92, plan.limbW, plan.footW, { planted: true });
  assert.equal(shape.widths.hip, plan.limbW);
  assert.ok(shape.widths.ankle / shape.widths.hip <= 0.85, `ratio ${shape.widths.ankle / shape.widths.hip}`);
  const xs = shape.footPolygon.map((p) => p.x);
  assert.equal(Math.max(...xs) - Math.min(...xs), plan.footW, "planted foot keeps the B6 foot width");
  assert.equal(shape.sole.angleDeg, 0);
  assert.equal(shape.sole.y, 92);
});

test("the legacy drawing fails by name: HOOK_FOOT, LIMB_TAPER, HAND_SHAPE", () => {
  const plan = bodyPlan(128);
  const posed = rig(plan, posePreset("walk").params);
  const legs = ["left", "right"].map((side) => {
    const leg = posed.legs[side];
    return {
      label: side, planted: leg.planted, knee: leg.knee, ankle: leg.ankle,
      shape: legacyLegPath([leg.hip.x, leg.hip.y], [leg.knee.x, leg.knee.y], [leg.ankle.x, leg.ankle.y], leg.footBottomY, plan.limbW, plan.footW),
    };
  });
  const res = checkLimbs({
    U: plan.U, groundY: groundYFor(plan.U), legs,
    arms: ["left", "right"].map((side) => ({ label: side, widths: [plan.limbW, plan.limbW, plan.limbW * 0.9] })),
    paws: [],
  });
  const faults = new Set(res.findings.map((f) => f.fault));
  assert.ok(faults.has("HOOK_FOOT"), JSON.stringify(res.findings));
  assert.ok(faults.has("LIMB_TAPER"), JSON.stringify(res.findings));
  assert.ok(faults.has("HAND_SHAPE"), JSON.stringify(res.findings));
  assert.equal(res.ok, false);
});

test("checker catches a hooked foot and an off-line sole by name", () => {
  const plan = bodyPlan(128);
  const hooked = legPath([0, 0], [10, 40], [20, 79], 30, plan.limbW, plan.footW, { footPitchDeg: 170, planted: false });
  const resHook = checkLimbs({
    U: plan.U, groundY: groundYFor(plan.U),
    legs: [{ label: "left", planted: false, knee: { x: 10, y: 40 }, ankle: { x: 20, y: 79 }, shape: hooked }],
    arms: [], paws: [],
  });
  assert.ok(resHook.findings.some((f) => f.fault === "HOOK_FOOT"), JSON.stringify(resHook.findings));

  const offLine = legPath([0, 0], [0, 40], [0, 79], 92, plan.limbW, plan.footW, { planted: true });
  const resSole = checkLimbs({
    U: plan.U, groundY: 80,
    legs: [{ label: "left", planted: true, knee: { x: 0, y: 40 }, ankle: { x: 0, y: 79 }, shape: offLine }],
    arms: [], paws: [],
  });
  assert.ok(resSole.findings.some((f) => f.fault === "FOOT_SOLE"), JSON.stringify(resSole.findings));
});

test("paws by default: every pose renders two paws with toe lines in the SVG", () => {
  const plan = bodyPlan(128);
  for (const pose of ["stand", "walk", "sit", "hop", "wave", "run", "sleepy"]) {
    const posed = rig(plan, posePreset(pose).params);
    const render = renderCharacter(plan, posed, face(posed.head, posed.view, "neutral"));
    assert.equal((render.svg.match(/data-paw=/g) ?? []).length, 2, `${pose} paws`);
    assert.ok((render.svg.match(/data-toe-line=/g) ?? []).length >= 2, `${pose} toe lines`);
  }
});

test("factory characters pass every limb bar in stand, walk, and sit at their own sizes", () => {
  const defs = buildCharacters(FACTORY_SPECS);
  assert.deepEqual(defs.map((d) => d.spec.name), ["pip", "bruno", "fern"]);
  for (const def of defs) {
    for (const pose of ["stand", "walk", "sit"]) {
      const { res } = limbResult(def.plan, pose);
      assert.deepEqual(res.findings, [], `${def.spec.name} ${pose}: ${JSON.stringify(res.findings)}`);
    }
    const sit = limbResult(def.plan, "sit");
    assert.ok(
      sit.res.measurements.sitGapU >= LIMB_CHECK_BARS.sitGapMinU,
      `${def.spec.name} sit outline gap ${sit.res.measurements.sitGapPx} px (${sit.res.measurements.sitGapU} of U)`,
    );
  }
});

test("fern regression: the widest factory foot no longer merges in the sit", () => {
  const defs = buildCharacters(FACTORY_SPECS);
  const fern = defs.find((d) => d.spec.name === "fern");
  const { res } = limbResult(fern.plan, "sit");
  // At the old 0.52 ankle gap this gap measured about 2.5 px
  // (0.021 of U): the two feet read as one blob.
  assert.ok(res.measurements.sitGapPx >= 0.05 * fern.plan.U, `fern sit gap ${res.measurements.sitGapPx} px`);
});
