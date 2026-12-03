// P4 geometry/kinematics QA tests — the geometry half of P4.
// Run: node --test tests/qa/geometry.test.mjs
// Fixtures: a clean compiler walk (P1 compileMotion output), a
// synthetic periodic in-place loop built bone-exact with solveTwoBone,
// and deliberate breaks (limb, proportion drift, loop, jump, accel
// spike, NaN, pole flip, foot slip, clash, spine S-bend). Every
// failure is asserted with its named code, frame, measured value and
// threshold, never a bare pass/fail.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolveShow } from "../../src/show/resolver.mjs";
import { compileMotion } from "../../src/motion/compiler.mjs";
import { hipOf, shoulderOf, restFootOf, rigLengthsPx } from "../../src/motion/audit.mjs";
import { solveTwoBone } from "../../src/rig/ik.mjs";
import { runQA, BONE_VARIANCE_PCT, JUMP_PCT, ACCEL_RATIO, LOOP_POSE_DELTA, LOOP_VELOCITY_PCT, FOOT_SLIP_HELPER_PX } from "../../src/qa/engine.mjs";

const FX = new URL("../show/fixtures/", import.meta.url);
const load = (name) => JSON.parse(readFileSync(new URL(name, FX), "utf8"));
const clone = (v) => JSON.parse(JSON.stringify(v));
const H = 400;

function fresh() {
  const { bundle } = resolveShow({
    bible: load("bible.json"),
    characters: [load("character-milo.json"), load("character-nia.json")],
    episode: load("episode.json"),
    scenesById: new Map([["scene-milo", load("scene-milo.json")], ["scene-nia", load("scene-nia.json")]]),
  });
  return { bundle, rig: load("character-milo.json").rig };
}

function walkFrames() {
  const { bundle, rig } = fresh();
  const scene = JSON.parse(JSON.stringify(bundle.scenes[0].scene));
  const { frames } = compileMotion({ bundle, scene, directives: [{ on: "milo-1", do: "walkTo", to: { x: 1200, y: 500 }, gait: "walk", t0: 0, t1: 48 }] });
  return { states: frames["milo-1"], rig };
}

/**
 * Bone-exact periodic in-place loop: 49 frames, 24-frame period.
 * Arm angles are smooth sinusoids (shoulderDeg swings +-20 deg,
 * elbowDeg holds 30 deg), so segment lengths are exact by
 * reconstruction and there is no solver branch to flip. Frame 48
 * repeats frame 0 exactly. Deliberately NOT built with the raw
 * solveTwoBone: its sanctioned branch rule flips the elbow when a
 * swinging target crosses straight down (see audit.mjs header), and
 * a fixture built on it would fail its own clean test.
 */
function sineLoopFrames() {
  const { rig } = fresh();
  const L = rigLengthsPx(rig, H);
  const root = { x: 900, y: 500 };
  const hip = hipOf(root, H, L.legLen);
  const states = [];
  for (let f = 0; f <= 48; f++) {
    const ph = (2 * Math.PI * f) / 24;
    const arms = {};
    for (const side of ["left", "right"]) {
      const sgn = side === "left" ? 1 : -1;
      arms[side] = { targetUnits: { x: 0, y: 1 }, hand: "mitt", reached: false, shoulderDeg: sgn * 20 * Math.sin(ph), elbowDeg: 30 };
    }
    const legs = {};
    for (const side of ["left", "right"]) {
      legs[side] = { foot: restFootOf(hip, side, H, L.legLen), planted: true, pinned: true };
    }
    states.push({ frame: f, root: { ...root }, arms, legs });
  }
  return { states, rig };
}

function codes(report, checkId) {
  const check = report.checks.find((c) => c.id === checkId);
  return check ? check.failures.map((f) => f.code) : [];
}
function failure(report, checkId, code) {
  const check = report.checks.find((c) => c.id === checkId);
  return check ? check.failures.find((f) => f.code === code) : undefined;
}

test("clean compiler walk passes bone, kinematics and helpers; loop is skipped, not faked", () => {
  const { states, rig } = walkFrames();
  const report = runQA(states, rig, { figureHeightPx: H });
  assert.equal(report.schema, "hme.qa/1.0");
  assert.equal(report.verdict, "pass", JSON.stringify(report.checks, null, 2));
  assert.equal(report.framesExamined, 49);
  assert.deepEqual(report.failedCodes, []);
  assert.equal(report.checks.find((c) => c.id === "bone-ik").status, "pass");
  assert.equal(report.checks.find((c) => c.id === "kinematics").status, "pass");
  assert.equal(report.checks.find((c) => c.id === "helpers").status, "pass");
  assert.equal(report.checks.find((c) => c.id === "loop-parity").status, "skip");
  assert.equal(report.checks.length, 4);
  for (const c of report.checks) {
    assert.ok(c.id && c.name && c.unit, "every check names itself");
    assert.ok(typeof c.threshold === "number" || c.threshold === null);
    for (const f of c.failures) {
      assert.ok(f.code && typeof f.measured !== "undefined" && typeof f.threshold !== "undefined" && f.detail);
    }
  }
});

test("clean periodic loop passes all three checks including loop parity", () => {
  const { states, rig } = sineLoopFrames();
  const report = runQA(states, rig, { figureHeightPx: H, loop: true });
  assert.equal(report.verdict, "pass", JSON.stringify(report.checks, null, 2));
  const loop = report.checks.find((c) => c.id === "loop-parity");
  assert.equal(loop.status, "pass");
  assert.ok(loop.metrics.maxPoseDelta <= LOOP_POSE_DELTA, `pose delta ${loop.metrics.maxPoseDelta}`);
  assert.ok(loop.metrics.maxVelocityDiffPct <= LOOP_VELOCITY_PCT, `velocity diff ${loop.metrics.maxVelocityDiffPct}%`);
});

test("broken limb: unreachable target fails with QA_IK_UNREACHABLE and QA_BONE_LENGTH_VARIANCE", () => {
  const { states, rig } = walkFrames();
  const broken = clone(states);
  broken[24].arms.left.targetUnits = { x: 1.5, y: 0 };
  broken[24].arms.left.reached = false;
  const report = runQA(broken, rig, { figureHeightPx: H });
  assert.equal(report.verdict, "fail");
  const f1 = failure(report, "bone-ik", "QA_IK_UNREACHABLE");
  assert.ok(f1, JSON.stringify(report.checks[0].failures));
  assert.equal(f1.frame, 24);
  assert.equal(f1.measured, 1.5);
  assert.equal(f1.threshold, 1);
  const f2 = failure(report, "bone-ik", "QA_BONE_LENGTH_VARIANCE");
  assert.ok(f2, JSON.stringify(report.checks[0].failures));
  assert.equal(f2.frame, 24);
  assert.ok(f2.measured > BONE_VARIANCE_PCT, `measured ${f2.measured}`);
  assert.equal(f2.threshold, BONE_VARIANCE_PCT);
});

test("proportion drift: arms re-proportioned +10%/-13% at the same reach fail bone variance only", () => {
  // Angle-reconstructed segments are exact by construction, so a
  // rig-only change cannot drift them (the audit proved this: it
  // only surfaced a hand-target mismatch). Real drift lives in the
  // evaluated joint positions, so this fixture is generic poses:
  // upper arm 52 -> 57.2 px (+10%), forearm 48 -> 41.8 px (-12.9%),
  // total reach unchanged at 99 px, so nothing is unreachable.
  const { rig } = fresh();
  const joints = standingJoints({ upperArmPx: 57.2, forearmPx: 41.8 });
  const states = Array.from({ length: 5 }, (_, f) => ({ frame: f, joints: clone(joints) }));
  const report = runQA(states, rig, { figureHeightPx: H });
  assert.equal(report.verdict, "fail");
  assert.equal(report.checks.find((c) => c.id === "bone-ik").status, "fail");
  const f = failure(report, "bone-ik", "QA_BONE_LENGTH_VARIANCE");
  assert.ok(f, JSON.stringify(report.checks.find((c) => c.id === "bone-ik").failures));
  assert.equal(f.threshold, BONE_VARIANCE_PCT);
  const worst = Math.max(...report.checks.find((c) => c.id === "bone-ik").failures.filter((x) => x.code === "QA_BONE_LENGTH_VARIANCE").map((x) => x.measured));
  assert.ok(worst > 12 && worst < 14, `worst measured variance ${worst}%`);
  assert.ok(!codes(report, "bone-ik").includes("QA_IK_UNREACHABLE"), "reach is unchanged, so nothing is unreachable");
  assert.equal(report.checks.find((c) => c.id === "kinematics").status, "pass");
});

test("bad loop: last frame offset fails QA_LOOP_POSE_DELTA with measured value and 1e-4 threshold", () => {
  const { states, rig } = sineLoopFrames();
  const bad = clone(states);
  bad[48].arms.left.shoulderDeg += 2;
  const report = runQA(bad, rig, { figureHeightPx: H, loop: true });
  assert.equal(report.verdict, "fail");
  const f = failure(report, "loop-parity", "QA_LOOP_POSE_DELTA");
  assert.ok(f, JSON.stringify(report.checks.find((c) => c.id === "loop-parity").failures));
  assert.equal(f.frame, 48);
  assert.ok(f.measured > LOOP_POSE_DELTA, `measured ${f.measured}`);
  assert.equal(f.threshold, LOOP_POSE_DELTA);
});

test("joint jump: one-frame 60 deg shoulder snap fails QA_JOINT_JUMP over 15% limb length", () => {
  const { states, rig } = sineLoopFrames();
  const jumped = clone(states);
  jumped[12].arms.left.shoulderDeg += 60;
  const report = runQA(jumped, rig, { figureHeightPx: H });
  assert.equal(report.verdict, "fail");
  const f = failure(report, "kinematics", "QA_JOINT_JUMP");
  assert.ok(f, JSON.stringify(report.checks.find((c) => c.id === "kinematics").failures));
  assert.equal(f.frame, 12);
  assert.ok(f.measured > JUMP_PCT, `measured ${f.measured}%`);
  assert.equal(f.threshold, JUMP_PCT);
});

test("acceleration spike: velocity reversal with no jump fails QA_ACCELERATION_SPIKE, not QA_JOINT_JUMP", () => {
  const { rig } = fresh();
  const L = rigLengthsPx(rig, H);
  const root = { x: 900, y: 500 };
  const hip = hipOf(root, H, L.legLen);
  const states = [];
  for (let f = 0; f <= 12; f++) {
    const shoulderDeg = f <= 6 ? 5 * f : 5 * (12 - f);
    const arms = {};
    for (const side of ["left", "right"]) {
      arms[side] = {
        targetUnits: { x: 0, y: 1 }, hand: "mitt", reached: false,
        shoulderDeg: side === "left" ? shoulderDeg : 0, elbowDeg: 30,
      };
    }
    const legs = {};
    for (const side of ["left", "right"]) {
      legs[side] = { foot: restFootOf(hip, side, H, L.legLen), planted: true, pinned: true };
    }
    states.push({ frame: f, root: { ...root }, arms, legs });
  }
  const report = runQA(states, rig, { figureHeightPx: H });
  assert.equal(report.verdict, "fail");
  const f = failure(report, "kinematics", "QA_ACCELERATION_SPIKE");
  assert.ok(f, JSON.stringify(report.checks.find((c) => c.id === "kinematics").failures));
  assert.ok(f.measured > ACCEL_RATIO, `measured ratio ${f.measured}`);
  assert.equal(f.threshold, ACCEL_RATIO);
  assert.ok(!codes(report, "kinematics").includes("QA_JOINT_JUMP"), "steps stay under the 15% jump bar");
});

test("NaN joint angle fails QA_NAN_JOINT at the right frame", () => {
  const { states, rig } = walkFrames();
  const broken = clone(states);
  broken[10].arms.right.shoulderDeg = NaN;
  const report = runQA(broken, rig, { figureHeightPx: H });
  assert.equal(report.verdict, "fail");
  const f = failure(report, "bone-ik", "QA_NAN_JOINT");
  assert.ok(f, JSON.stringify(report.checks[0].failures));
  assert.equal(f.frame, 10);
});

test("pole flip: elbow side flips with an 80 deg shoulder jump fails QA_POLE_FLIP", () => {
  const { states, rig } = walkFrames();
  const flip = clone(states.slice(0, 2));
  for (const s of flip) {
    for (const side of ["left", "right"]) {
      s.arms[side] = { targetUnits: { x: 0, y: 1 }, hand: "mitt", reached: false, shoulderDeg: 0, elbowDeg: 90 };
    }
  }
  flip[0].arms.left.shoulderDeg = -40;
  flip[0].arms.right.shoulderDeg = -40;
  flip[1].arms.left.shoulderDeg = 40;
  flip[1].arms.right.shoulderDeg = 40;
  const report = runQA(flip, rig, { figureHeightPx: H });
  assert.equal(report.verdict, "fail");
  const f = failure(report, "bone-ik", "QA_POLE_FLIP");
  assert.ok(f, JSON.stringify(report.checks[0].failures));
  assert.equal(f.frame, 1);
  assert.equal(f.measured, 80);
});

test("helpers: planted foot sliding 5 px fails QA_FOOT_SLIP_HELPER at the 2 px check.mjs limit", () => {
  const { states, rig } = sineLoopFrames();
  const slipped = clone(states);
  slipped[20].legs.left.foot.x += 5;
  const report = runQA(slipped, rig, { figureHeightPx: H });
  assert.equal(report.verdict, "fail");
  const f = failure(report, "helpers", "QA_FOOT_SLIP_HELPER");
  assert.ok(f, JSON.stringify(report.checks.find((c) => c.id === "helpers").failures));
  assert.equal(f.frame, 20);
  assert.equal(f.measured, 5);
  assert.equal(f.threshold, FOOT_SLIP_HELPER_PX);
  assert.ok(report.checks.find((c) => c.id === "helpers").metrics.plantedPairs > 0, "planted pairs are counted");
});

test("helpers: leg end buried in the trunk fails QA_CLASH", () => {
  const { states, rig } = sineLoopFrames();
  const L = rigLengthsPx(rig, H);
  const hip = hipOf(states[10].root, H, L.legLen);
  const clashed = clone(states);
  clashed[10].legs.left.foot = { x: hip.x, y: hip.y };
  const report = runQA(clashed, rig, { figureHeightPx: H });
  assert.equal(report.verdict, "fail");
  const f = failure(report, "helpers", "QA_CLASH");
  assert.ok(f, JSON.stringify(report.checks.find((c) => c.id === "helpers").failures));
  assert.equal(f.frame, 10);
  assert.equal(f.threshold, 0);
});

/**
 * Bone-exact standing generic pose. Arms hang straight down;
 * upperArmPx/forearmPx override the rig lengths (for drift tests);
 * knees come from solveTwoBone so leg segments are exact too.
 * spineBend shifts headTop one way and torsoMid the other, making
 * a static S-bend with no motion at all.
 */
function standingJoints({ upperArmPx = 52, forearmPx = 48, spineBend = 0 } = {}) {
  const { rig } = fresh();
  const L = rigLengthsPx(rig, H);
  const root = { x: 900, y: 500 };
  const hip = hipOf(root, H, L.legLen);
  const shoulderL = shoulderOf(hip, "left", H);
  const shoulderR = shoulderOf(hip, "right", H);
  const mkArm = (shoulder) => ({
    shoulder,
    elbow: { x: shoulder.x, y: shoulder.y + upperArmPx },
    hand: { x: shoulder.x, y: shoulder.y + upperArmPx + forearmPx },
  });
  const mkLeg = (side) => {
    const foot = restFootOf(hip, side, H, L.legLen);
    const knee = solveTwoBone(hip, foot, L.legL1, L.legL2).elbow;
    return { knee, foot };
  };
  const armL = mkArm(shoulderL);
  const armR = mkArm(shoulderR);
  const legL = mkLeg("left");
  const legR = mkLeg("right");
  return {
    root: { ...root }, hip: { ...hip },
    headTop: { x: hip.x - spineBend, y: hip.y - 0.45 * H },
    head: { x: hip.x, y: hip.y - 0.36 * H },
    shoulderMid: { x: hip.x, y: hip.y - 0.18 * H },
    torsoMid: { x: hip.x + spineBend, y: hip.y - 0.09 * H },
    shoulderleft: armL.shoulder, elbowleft: armL.elbow, handleft: armL.hand,
    shoulderright: armR.shoulder, elbowright: armR.elbow, handright: armR.hand,
    kneeleft: legL.knee, footleft: legL.foot, kneeright: legR.knee, footright: legR.foot,
  };
}

test("helpers: static S-bent torso spine fails QA_SPINE_S_CURVE via generic poses", () => {
  const { rig } = fresh();
  const joints = standingJoints({ spineBend: 20 });
  const states = Array.from({ length: 5 }, (_, f) => ({ frame: f, joints: clone(joints) }));
  const report = runQA(states, rig, { figureHeightPx: H });
  assert.equal(report.verdict, "fail");
  assert.equal(report.checks.find((c) => c.id === "bone-ik").status, "pass", "the S-bent spine keeps exact bone lengths");
  const f = failure(report, "helpers", "QA_SPINE_S_CURVE");
  assert.ok(f, JSON.stringify(report.checks.find((c) => c.id === "helpers").failures));
  assert.equal(f.measured, 2);
  assert.equal(f.threshold, 2);
});

test("empty input fails with QA_NO_FRAMES, and runQA is deterministic", () => {
  const { states, rig } = walkFrames();
  const empty = runQA([], rig, { figureHeightPx: H });
  assert.equal(empty.verdict, "fail");
  assert.ok(empty.failedCodes.includes("QA_NO_FRAMES"));
  const a = runQA(states, rig, { figureHeightPx: H });
  const b = runQA(states, rig, { figureHeightPx: H });
  assert.deepEqual(a, b);
});
