// rig blend space, leg solver, and pin tests (MotionBricks
// insights 3 and 6, the pin as the inbetweener's foot channel).
import test from "node:test";
import assert from "node:assert/strict";
import { bodyPlan } from "../../src/draw/body-plan.mjs";
import { rig, posePreset, blendSpeed, solveLeg, BLEND_KEYS } from "../../src/draw/rig.mjs";

const plan = bodyPlan(128);

test("blend space: stand at 0, walk at 0.5, run at 1", () => {
  assert.deepEqual(BLEND_KEYS.map((k) => k.preset), ["stand", "walk", "run"]);
  assert.equal(blendSpeed(0).params.legLiftL, 0);
  assert.equal(blendSpeed(0.5).params.legLiftL, 0.6);
  assert.equal(blendSpeed(1).params.legLiftL, 0.85);
  assert.deepEqual(blendSpeed(0.5).between, ["stand", "walk"]);
});

test("blend space: a quarter speed is the midpoint of stand and walk", () => {
  const out = blendSpeed(0.25);
  assert.ok(Math.abs(out.params.legLiftL - 0.3) < 0.01, `legLiftL ${out.params.legLiftL}`);
  assert.ok(Math.abs(out.params.bodyLean - 0.65) < 0.01, `bodyLean ${out.params.bodyLean}`);
  assert.deepEqual(out.between, ["stand", "walk"]);
});

test("blend space: every blended value stays 0 to 1, bad speeds throw", () => {
  for (const speed of [0, 0.1, 0.33, 0.5, 0.77, 1]) {
    const out = blendSpeed(speed);
    for (const [k, v] of Object.entries(out.params)) {
      assert.ok(v >= 0 && v <= 1, `${k} is ${v} at speed ${speed}`);
    }
  }
  assert.throws(() => blendSpeed(1.2), /RIG_BLEND/);
  assert.throws(() => blendSpeed(-0.1), /RIG_BLEND/);
});

test("walk and run agree on which foot is up, so the blend never smears feet", () => {
  const walk = posePreset("walk").params;
  const run = posePreset("run").params;
  assert.ok(walk.legLiftL > walk.legLiftR, "walk lifts the left leg");
  assert.ok(run.legLiftL > run.legLiftR, "run lifts the left leg too");
});

test("solveLeg: the knee sits one segment from the hip and one from the ankle", () => {
  const hip = { x: 0, y: 0 };
  const ankle = { x: 30, y: 70 };
  const out = solveLeg(hip, ankle, 39.5, 39.5, 1);
  assert.equal(out.reachable, true);
  assert.ok(Math.abs(Math.hypot(out.knee.x - hip.x, out.knee.y - hip.y) - 39.5) < 0.2, "knee to hip is L1");
  assert.ok(Math.abs(Math.hypot(out.knee.x - ankle.x, out.knee.y - ankle.y) - 39.5) < 0.2, "knee to ankle is L2");
  assert.ok(out.knee.x > 0, "the knee bends forward, toward +x");
});

test("solveLeg: an unreachable target clamps to full reach and reports it", () => {
  const out = solveLeg({ x: 0, y: 0 }, { x: 0, y: 200 }, 39.5, 39.5, 1);
  assert.equal(out.reachable, false);
  assert.ok(Math.abs(Math.hypot(out.ankle.x, out.ankle.y) - 79) < 0.2, "ankle clamps to full reach");
});

test("a pinned foot holds its target while the body moves", () => {
  const params = posePreset("walk").params;
  const pinned = rig(plan, params, { left: { x: -36, y: 6 }, right: null });
  assert.equal(pinned.legs.left.pinned, true);
  assert.equal(pinned.legs.left.planted, true);
  assert.ok(Math.abs(pinned.legs.left.ankle.x - (-36)) < 1, `pinned ankle x ${pinned.legs.left.ankle.x}`);
  assert.equal(pinned.pinReport.find((r) => r.foot === "left").reachable, true);
  assert.equal(pinned.legs.right.pinned, false);
});

test("an unreachable pin is reported, never thrown", () => {
  const params = posePreset("stand").params;
  const out = rig(plan, params, { left: { x: -200, y: 6 }, right: null });
  assert.equal(out.pinReport.find((r) => r.foot === "left").reachable, false);
  assert.equal(out.legs.left.pinned, true);
});
