// DV-3 foot model tests: the foot part, foot direction, the
// sit fold separation, fixture F-LEGS-SIT (fails before, passes
// after), and the clash check gains (leg against leg, arm
// against trunk). The checker is src/draw/foot-check.mjs; this
// file also proves the checker can fail, by feeding it broken
// variants that must fail by name.
import test from "node:test";
import assert from "node:assert/strict";
import { bodyPlan } from "../../src/draw/body-plan.mjs";
import { rig, posePreset } from "../../src/draw/rig.mjs";
import { footAt, legacyFoot, footYawFor, FOOT_RULES } from "../../src/draw/foot.mjs";
import { checkFoot, checkFootScene, FOOT_CHECK_BARS } from "../../src/draw/foot-check.mjs";
import { clashCheck } from "../../src/draw/check.mjs";
import { LAYOUT } from "../../src/draw/part.mjs";

const plan = bodyPlan(); // U 128.

const frontFoot = (p, leg, side) =>
  footAt(p, leg.ankle, { side, view: "front", footBottomY: leg.footBottomY, planted: leg.planted });
const sitScene = (p, legacy = false) => {
  const posed = rig(p, posePreset("sit").params);
  if (!legacy) {
    return {
      scene: { left: frontFoot(p, posed.legs.left, -1), right: frontFoot(p, posed.legs.right, 1), sit: true },
      posed,
    };
  }
  // The pre-DV-3 sit ankles: the old rig formula pulled both
  // ankles toward the centre line by 0.2 of U at legFold 1.
  const U = p.U;
  const oldAnkle = (layoutX, side) => ({
    x: Math.round((layoutX * U - side * 0.2 * U) * 10) / 10,
    y: posed.legs.left.ankle.y,
  });
  const bottom = posed.legs.left.footBottomY;
  return {
    scene: {
      left: legacyFoot(p, oldAnkle(LAYOUT.legLeft.x, -1), { side: "left", footBottomY: bottom }),
      right: legacyFoot(p, oldAnkle(LAYOUT.legRight.x, 1), { side: "right", footBottomY: bottom }),
      sit: true,
    },
    posed,
  };
};

test("a foot carries a heel, a toe, and an axis set by the named yaw", () => {
  const foot = footAt(plan, { x: 100, y: 100 }, { view: "profile", footBottomY: 113 });
  assert.ok(foot.heel.x < foot.ankle.x && foot.toe.x > foot.ankle.x, "heel behind the ankle, toe ahead of it");
  const share = (foot.ankle.x - foot.heel.x) / foot.length;
  assert.ok(Math.abs(share - FOOT_RULES.ankleShare) < 0.02, `ankle share ${share}, R-F2`);
  assert.deepEqual(checkFoot(foot, { groundY: 113 }).findings, []);
});

test("footYawFor names the front splay and the profile travel direction (R-F5)", () => {
  assert.equal(footYawFor({ view: "front", side: -1 }), 100);
  assert.equal(footYawFor({ view: "front", side: 1 }), 80);
  assert.equal(footYawFor({ view: "profile", side: 1, travelDeg: 0 }), 0);
});

test("F-LEGS-SIT fails before: legacy feet on the old converging ankles fail LEG_OVERLAP_SIT", () => {
  const { scene } = sitScene(plan, true);
  const res = checkFootScene(scene);
  assert.equal(res.ok, false);
  assert.ok(res.findings.some((f) => f.fault === "LEG_OVERLAP_SIT"), JSON.stringify(res.findings));
  assert.ok(res.sitOverlapSqPx > 0, `overlap ${res.sitOverlapSqPx} sq px`);
  assert.ok(res.findings.some((f) => f.fault === "FOOT_DIRECTION"), "the legacy flare has no axis");
});

test("F-LEGS-SIT passes after: sit ankles side by side, overlap 0 outside the join zone", () => {
  const { scene, posed } = sitScene(plan);
  const res = checkFootScene(scene);
  assert.deepEqual(res.findings, [], JSON.stringify(res.findings));
  assert.equal(res.sitOverlapSqPx, 0);
  // The ankle gap is the named FOOT_RULES gap, not a magic number.
  assert.ok(Math.abs(res.ankleGap - FOOT_RULES.sitAnkleGapU * plan.U) < 0.2, `ankle gap ${res.ankleGap}`);
  // Limb rework (Dec 6, 2026): ankles sit at half the restated
  // R-F6 gap (0.60 of U, refs/limbs R-L4), so 38.4 at U 128,
  // not the old 33.3 from the 0.52 gap.
  assert.equal(posed.legs.left.ankle.x, -38.4);
  assert.equal(posed.legs.right.ankle.x, 38.4);
});

test("foot direction error at most 5 degrees in the stand fixture", () => {
  const posed = rig(plan, posePreset("stand").params);
  const scene = {
    left: frontFoot(plan, posed.legs.left, -1),
    right: frontFoot(plan, posed.legs.right, 1),
    groundY: posed.legs.left.footBottomY,
  };
  const res = checkFootScene(scene);
  assert.deepEqual(res.findings, [], JSON.stringify(res.findings));
  assert.ok(res.per.left.directionError <= FOOT_CHECK_BARS.directionTolDeg, `left error ${res.per.left.directionError}`);
  assert.ok(res.per.right.directionError <= FOOT_CHECK_BARS.directionTolDeg, `right error ${res.per.right.directionError}`);
});

test("foot direction error at most 5 degrees in the walk fixture (profile, travel direction)", () => {
  const posed = rig(plan, posePreset("walk").params);
  // The right foot is the planted one in the walk preset; both
  // feet take the profile axis along the travel direction.
  for (const side of ["left", "right"]) {
    const leg = posed.legs[side];
    const foot = footAt(plan, leg.ankle, { side: side === "left" ? -1 : 1, view: "profile", travelDeg: 0, footBottomY: leg.footBottomY, planted: leg.planted });
    const res = checkFoot(foot, { groundY: leg.footBottomY });
    assert.deepEqual(res.findings, [], `${side}: ${JSON.stringify(res.findings)}`);
    assert.ok(res.directionError <= 5, `${side} direction error ${res.directionError}`);
  }
});

test("planted foot bottom sits within 1 px of the ground line in stand and walk", () => {
  for (const preset of ["stand", "walk"]) {
    const posed = rig(plan, posePreset(preset).params);
    for (const side of ["left", "right"]) {
      const leg = posed.legs[side];
      if (!leg.planted) continue;
      const foot = footAt(plan, leg.ankle, {
        side: side === "left" ? -1 : 1,
        view: preset === "walk" ? "profile" : "front",
        footBottomY: leg.footBottomY,
        planted: true,
      });
      const res = checkFoot(foot, { groundY: leg.footBottomY });
      assert.ok(res.groundError <= FOOT_CHECK_BARS.groundTolPx, `${preset} ${side} ground error ${res.groundError}`);
    }
  }
});

test("standing foot width ratio stays 1.54 within 0.03", () => {
  const foot = footAt(plan, { x: 0, y: 0 });
  const ratio = foot.width / plan.limbW;
  assert.ok(Math.abs(ratio - 1.54) <= 0.03, `ratio ${ratio}`);
  assert.ok(Math.abs(checkFoot(foot).widthRatio - ratio) < 0.001, `checker ratio ${checkFoot(foot).widthRatio}`);
});

test("the checker fails a wrong foot yaw by name (FOOT_DIRECTION)", () => {
  const foot = footAt(plan, { x: 100, y: 100 }, { view: "profile", footBottomY: 113, yawDeg: 25 });
  const res = checkFoot(foot, { namedYawDeg: 0 });
  assert.ok(res.findings.some((f) => f.fault === "FOOT_DIRECTION"), JSON.stringify(res.findings));
  assert.ok(res.directionError > 20, `error ${res.directionError}`);
});

test("the checker fails a planted foot off the ground by name (FOOT_GROUND)", () => {
  const foot = footAt(plan, { x: 100, y: 100 }, { view: "profile", footBottomY: 118, planted: true });
  const res = checkFoot(foot, { groundY: 113 });
  assert.ok(res.findings.some((f) => f.fault === "FOOT_GROUND"), JSON.stringify(res.findings));
  assert.equal(res.groundError, 5);
});

test("the checker fails overlapping sit legs by name (LEG_OVERLAP_SIT)", () => {
  const { scene } = sitScene(plan);
  // Move the right foot onto the left ankle: a planted broken variant.
  const broken = { ...scene, right: footAt(plan, scene.left.ankle, { side: 1, view: "front", footBottomY: scene.left.bottomY }) };
  const res = checkFootScene(broken);
  assert.ok(res.findings.some((f) => f.fault === "LEG_OVERLAP_SIT"), JSON.stringify(res.findings));
  assert.ok(res.sitOverlapSqPx > 0);
});

test("the checker fails a wrong foot width by name (FOOT_WIDTH)", () => {
  const foot = footAt(plan, { x: 0, y: 0 });
  foot.width = plan.limbW * 1.9;
  const res = checkFoot(foot);
  assert.ok(res.findings.some((f) => f.fault === "FOOT_WIDTH"), JSON.stringify(res.findings));
});

test("held-out sizes pass the same fixtures (U 96 and U 160)", () => {
  for (const U of [96, 160]) {
    const p = bodyPlan(U);
    const { scene } = sitScene(p);
    assert.deepEqual(checkFootScene(scene).findings, [], `sit U ${U}`);
    assert.equal(checkFootScene(scene).sitOverlapSqPx, 0);
    const stand = rig(p, posePreset("stand").params);
    const standScene = {
      left: frontFoot(p, stand.legs.left, -1),
      right: frontFoot(p, stand.legs.right, 1),
      groundY: stand.legs.left.footBottomY,
    };
    const res = checkFootScene(standScene);
    assert.deepEqual(res.findings, [], `stand U ${U}: ${JSON.stringify(res.findings)}`);
    assert.ok(res.per.left.directionError <= 5 && res.per.right.directionError <= 5, `direction U ${U}`);
    assert.ok(res.per.left.groundError <= 1, `ground U ${U}`);
    const before = sitScene(p, true);
    assert.ok(checkFootScene(before.scene).findings.some((f) => f.fault === "LEG_OVERLAP_SIT"), `before still fails at U ${U}`);
  }
});

test("clash check: one leg crossing the other fails by name (CLASH_LEG_LEG), correct poses pass", () => {
  const trunk = { cx: 0, cy: -104, rx: 64, ry: 97 };
  const frame = { silhouette: { x: 0, y: 0, w: 300, h: 400 }, frameW: 300, frameH: 400 };
  const crossed = {
    trunk,
    ...frame,
    legs: [
      { name: "legLeft", points: [{ x: -40, y: -80, t: 0 }, { x: -20, y: -20, t: 0.5 }, { x: 30, y: 30, t: 1 }] },
      { name: "legRight", points: [{ x: 40, y: -80, t: 0 }, { x: 20, y: -20, t: 0.5 }, { x: -30, y: 30, t: 1 }] },
    ],
  };
  assert.ok(clashCheck(crossed).some((v) => v.startsWith("CLASH_LEG_LEG")), JSON.stringify(clashCheck(crossed)));
  // The fixed sit pose: legs side by side, no crossing, no trunk clash.
  const posed = rig(plan, posePreset("sit").params);
  const limbs = ["left", "right"].map((side) => {
    const leg = posed.legs[side];
    return { name: side === "left" ? "legLeft" : "legRight", kind: "leg", points: [leg.hip, leg.knee, leg.ankle].map((p, i) => ({ x: p.x, y: p.y, t: i / 2 })) };
  });
  const sitTrunk = { cx: posed.trunk.cx, cy: posed.trunk.cy, rx: plan.trunkW / 2, ry: plan.trunkH / 2 };
  assert.deepEqual(clashCheck({ trunk: sitTrunk, limbs, silhouette: frame.silhouette, frameW: 300, frameH: 400 }), []);
});

test("clash check: an arm through the trunk fails by name (CLASH_ARM_TRUNK), a hanging arm passes", () => {
  const trunk = { cx: 0, cy: -104, rx: 64, ry: 97 };
  const frame = { silhouette: { x: 0, y: 0, w: 300, h: 400 }, frameW: 300, frameH: 400 };
  const through = {
    trunk,
    ...frame,
    arms: [{ name: "armLeft", points: [{ x: -60, y: -180, t: 0 }, { x: -30, y: -140, t: 0.5 }, { x: 0, y: -104, t: 1 }] }],
  };
  assert.ok(clashCheck(through).some((v) => v.startsWith("CLASH_ARM_TRUNK")), JSON.stringify(clashCheck(through)));
  const hanging = {
    trunk,
    ...frame,
    arms: [{ name: "armLeft", points: [{ x: -60, y: -180, t: 0 }, { x: -85, y: -140, t: 0.5 }, { x: -80, y: -80, t: 1 }] }],
  };
  assert.deepEqual(clashCheck(hanging), []);
  // Correct full poses: no arm-trunk and no leg-leg clash.
  for (const preset of ["stand", "walk", "sit", "wave"]) {
    const posed = rig(plan, posePreset(preset).params);
    const limbs = [];
    for (const side of ["left", "right"]) {
      const leg = posed.legs[side];
      limbs.push({ name: side === "left" ? "legLeft" : "legRight", kind: "leg", points: [leg.hip, leg.knee, leg.ankle].map((p, i) => ({ x: p.x, y: p.y, t: i / 2 })) });
      const arm = posed.arms[side];
      limbs.push({ name: side === "left" ? "armLeft" : "armRight", kind: "arm", points: [arm.shoulder, arm.elbow, arm.hand].map((p, i) => ({ x: p.x, y: p.y, t: i / 2 })) });
    }
    const t = { cx: posed.trunk.cx, cy: posed.trunk.cy, rx: plan.trunkW / 2, ry: plan.trunkH / 2 };
    assert.deepEqual(clashCheck({ trunk: t, limbs, silhouette: frame.silhouette, frameW: 300, frameH: 400 }), [], preset);
  }
});

test("clash check: existing behaviour is unchanged for a leg through the trunk and a bad silhouette", () => {
  const trunk = { cx: 0, cy: -104, rx: 64, ry: 97 };
  const through = {
    trunk,
    limbs: [{ name: "leg", points: [{ x: 0, y: -150, t: 0 }, { x: 0, y: -104, t: 0.5 }, { x: 0, y: -50, t: 1 }] }],
    silhouette: { x: 0, y: 0, w: 300, h: 400 },
    frameW: 300,
    frameH: 400,
  };
  assert.ok(clashCheck(through).some((v) => v.startsWith("CLASH: leg passes through the trunk")), JSON.stringify(clashCheck(through)));
  const bad = { trunk, limbs: [], silhouette: { x: -10, y: 0, w: 300, h: 400 }, frameW: 300, frameH: 400 };
  assert.ok(clashCheck(bad).some((v) => v.startsWith("SILHOUETTE")));
});

test("FOOT_RULES keeps the named sit gap and join zone", () => {
  // Limb rework (Dec 6, 2026): the R-F6 engineering choice was
  // restated at 0.60 by refs/limbs R-L4, because the widest
  // factory foot (about 0.50 of U) left only about 0.02 of U
  // between the rendered sit foot outlines at 0.52, under the
  // owner's 0.05 outline gap bar.
  assert.equal(FOOT_RULES.sitAnkleGapU, 0.6);
  assert.equal(FOOT_RULES.joinZonePx, 6);
  assert.equal(FOOT_CHECK_BARS.directionTolDeg, 5);
  assert.equal(FOOT_CHECK_BARS.groundTolPx, 1);
});
