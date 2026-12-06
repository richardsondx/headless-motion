// arms.test.mjs — Round 4: arms in every pose.
// Bars are in refs/arms/ (R-A1 to R-A7).
import { test } from "node:test";
import assert from "node:assert/strict";
import { bodyPlan } from "../../src/draw/body-plan.mjs";
import { buildCharacters } from "../../src/draw/factory.mjs";
import { FACTORY_SPECS } from "../../src/draw/factory-fixtures.mjs";
import {
  ARM_POSES,
  ARM_TAPER_PROFILE,
  allArmPairsFront,
  allArmPoses,
  armLengths,
  armPairFront,
  armPose,
  crossingArmsPair,
  displacedElbowArm,
  smallHandArm,
  straightTubeArm,
  trunkClashArm,
} from "../../src/draw/arms.mjs";
import { armPairCheck, armPairDistance, armsCheck, elbowFlexionFromJoints } from "../../src/draw/arms-check.mjs";

const milo = bodyPlan(128);
const factory = buildCharacters(FACTORY_SPECS);
const plans = [milo, ...factory.map((d) => d.plan)];

test("the pose table has the 5 named poses in program order", () => {
  assert.deepEqual(ARM_POSES.map((p) => p.id), ["rest", "reach", "carry", "wave", "hold"]);
});

test("pose angles follow the confirmed table (R-A1, R-A2, R-A3)", () => {
  assert.deepEqual(
    allArmPoses(milo).map((d) => [d.shoulderDeg, d.elbowDeg]),
    [[10, 12], [80, 10], [30, 90], [155, 30], [50, 75]],
  );
  for (const d of allArmPoses(milo)) {
    assert.ok(d.elbowDeg >= 0 && d.elbowDeg <= 145, `${d.pose} elbow inside 0 to 145`);
    assert.ok(d.shoulderDeg >= d.shoulderRange[0] && d.shoulderDeg <= d.shoulderRange[1]);
    assert.ok(d.elbowDeg >= d.elbowRange[0] && d.elbowDeg <= d.elbowRange[1]);
  }
});

test("the upper arm is longer than the forearm, ratio inside the confirmed band (R-A4)", () => {
  const { upperLen, foreLen } = armLengths(milo);
  const ratio = upperLen / foreLen;
  assert.ok(ratio >= 1.0 && ratio <= 1.5, `ratio ${ratio} inside 1.0 to 1.5`);
  assert.equal(upperLen, 57.6);
  assert.equal(foreLen, 51.2);
});

test("the taper falls along both segments and the forearm ends thin (R-A5)", () => {
  assert.deepEqual([...ARM_TAPER_PROFILE.upper], [1.0, 0.97, 0.93, 0.9]);
  assert.deepEqual([...ARM_TAPER_PROFILE.fore], [0.9, 0.87, 0.83, 0.78]);
  for (const d of allArmPoses(milo)) {
    const foreEnd = d.taper.fore[3].width;
    assert.ok(foreEnd <= 0.85 * d.taper.upper[0].width, `${d.pose} forearm end thin`);
  }
});

test("elbow flexion recomputed from the joints matches the stated flexion", () => {
  for (const d of allArmPoses(milo)) {
    assert.ok(Math.abs(elbowFlexionFromJoints(d) - d.elbowDeg) <= 3, `${d.pose} flexion reads back`);
  }
  assert.equal(elbowFlexionFromJoints(armPose(milo, "carry")), 90);
});

test("Milo and the factory characters pass every pose with 0 findings", () => {
  for (const plan of plans) {
    assert.deepEqual(armsCheck(allArmPoses(plan), plan), [], `plan U ${plan.U}`);
  }
});

test("held-out sizes pass with 0 findings", () => {
  for (const U of [96, 144, 160]) {
    const plan = bodyPlan(U);
    assert.deepEqual(armsCheck(allArmPoses(plan), plan), [], `U ${U}`);
  }
});

test("the hand keeps its size against the arm in every pose (R-A6)", () => {
  for (const d of allArmPoses(milo)) {
    assert.ok(Math.abs(d.handRatio - 1.3) <= 0.01, `${d.pose} hand ratio ${d.handRatio}`);
    assert.equal(d.handW, Math.round(1.3 * milo.limbW * 10) / 10);
  }
});

test("every front-plane pair stays clear of the other arm (R-A7)", () => {
  for (const plan of plans) {
    for (const pair of allArmPairsFront(plan)) {
      assert.deepEqual(armPairCheck(pair, plan), [], `${pair.pose} at U ${plan.U}`);
    }
  }
  const carry = armPairFront(milo, "carry");
  assert.ok(armPairDistance(carry) >= 0.2 * milo.U, "carry hands stay apart");
});

test("no pose puts the arm inside the trunk (R-A7)", () => {
  const findings = armsCheck(allArmPoses(milo), milo);
  assert.equal(findings.filter((f) => f.fault === "ARM_TRUNK_CLASH").length, 0);
});

test("planted straight tube arm fails TAPER_CURVE by name", () => {
  const faults = armsCheck([straightTubeArm(milo)], milo).map((f) => f.fault);
  assert.ok(faults.includes("TAPER_CURVE"), faults.join(","));
});

test("planted displaced elbow fails ELBOW_POSITION by name", () => {
  const faults = armsCheck([displacedElbowArm(milo)], milo).map((f) => f.fault);
  assert.ok(faults.includes("ELBOW_POSITION"), faults.join(","));
});

test("planted small hand fails HAND_ARM_RATIO by name", () => {
  const faults = armsCheck([smallHandArm(milo)], milo).map((f) => f.fault);
  assert.ok(faults.includes("HAND_ARM_RATIO"), faults.join(","));
});

test("planted trunk clash arm fails ARM_TRUNK_CLASH by name", () => {
  const faults = armsCheck([trunkClashArm(milo)], milo).map((f) => f.fault);
  assert.ok(faults.includes("ARM_TRUNK_CLASH"), faults.join(","));
});

test("planted crossing arms fail ARM_ARM_CLASH by name", () => {
  const faults = armPairCheck(crossingArmsPair(milo), milo).map((f) => f.fault);
  assert.ok(faults.includes("ARM_ARM_CLASH"), faults.join(","));
});

test("an unknown pose throws a named ARM_POSE error", () => {
  assert.throws(() => armPose(milo, "shrug"), /ARM_POSE/);
});
