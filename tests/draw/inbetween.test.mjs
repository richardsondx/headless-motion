// inbetween tests: deterministic solver, context window, hop from
// two targets, planted feet slip zero (MotionBricks insight 1).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { inbetween } from "../../src/draw/inbetween.mjs";
import { validateSmartPrimitive, primitiveToInbetween } from "../../src/draw/smart-primitive.mjs";
import { footSlip } from "../../src/draw/check.mjs";
import { posePreset } from "../../src/draw/rig.mjs";

const STAND = posePreset("stand").params;
const SIT = posePreset("sit").params;

function pose(params, x, y, leftX, rightX, leftContact = 1, rightContact = 1) {
  return {
    params: { ...params },
    position: { x, y },
    feet: { left: { x: leftX, contact: leftContact }, right: { x: rightX, contact: rightContact } },
  };
}

test("rejects the wrong context window and too many targets", () => {
  const priors = [pose(STAND, 480, 0, 701, 799), pose(STAND, 480, 0, 701, 799), pose(STAND, 480, 0, 701, 799), pose(STAND, 480, 0, 701, 799)];
  const target = pose(STAND, 529, 0, 750, 799);
  assert.throws(() => inbetween(priors.slice(0, 3), [target]), /INBETWEEN/);
  assert.throws(() => inbetween(priors, []), /INBETWEEN/);
  assert.throws(() => inbetween(priors, [target, target, target, target, target]), /INBETWEEN/);
});

test("rejects a pose without a foot contact channel", () => {
  const priors = [pose(STAND, 480, 0, 701, 799), pose(STAND, 480, 0, 701, 799), pose(STAND, 480, 0, 701, 799), pose(STAND, 480, 0, 701, 799)];
  const bad = { params: { ...STAND }, position: { x: 529, y: 0 } };
  assert.throws(() => inbetween(priors, [bad]), /INBETWEEN/);
});

test("rejects a hop target without an apex height", () => {
  const priors = [pose(STAND, 480, 0, 701, 799), pose(STAND, 480, 0, 701, 799), pose(STAND, 480, 0, 701, 799), pose(STAND, 480, 0, 701, 799)];
  const hop = pose(STAND, 680, 0, 901, 999);
  hop.kind = "hop";
  assert.throws(() => inbetween(priors, [hop]), /INBETWEEN/);
});

test("the solver is deterministic: same inputs, identical frames", () => {
  const priors = [pose(STAND, 480, 0, 701, 799), pose(STAND, 480, 0, 701, 799), pose(STAND, 480, 0, 701, 799), pose(STAND, 480, 0, 701, 799)];
  const target = pose(STAND, 529, 0, 750, 799);
  const a = inbetween(priors, [target]);
  const b = inbetween(priors, [target]);
  assert.equal(JSON.stringify(a), JSON.stringify(b));
});

test("duration comes from distance over speed", () => {
  const priors = [pose(STAND, 480, 0, 701, 799), pose(STAND, 480, 0, 701, 799), pose(STAND, 480, 0, 701, 799), pose(STAND, 480, 0, 701, 799)];
  // 200 px at 340 px/s and 24 fps is 14 frames.
  const target = pose(STAND, 680, 0, 901, 999);
  const out = inbetween(priors, [target], { speed: 340, fps: 24 });
  assert.equal(out.duration, 14);
  assert.equal(out.targetsUsed, 1);
});

test("continuity comes from history: the motion keeps its velocity", () => {
  // Priors lean forward more each frame: the body is already moving.
  const priors = [0.5, 0.55, 0.6, 0.65].map((lean) => pose({ ...STAND, bodyLean: lean }, 480, 0, 701, 799));
  const target = pose({ ...STAND, bodyLean: 0.8 }, 529, 0, 750, 799);
  const out = inbetween(priors, [target]);
  // The first new frame keeps leaning forward, past the last prior.
  assert.ok(out.frames[0].params.bodyLean > 0.65, `first frame lean ${out.frames[0].params.bodyLean}`);
  // And it ends at the target.
  assert.ok(Math.abs(out.frames[out.frames.length - 1].params.bodyLean - 0.8) < 0.01);
});

test("two walk steps hold the planted foot at zero slip", () => {
  const priors = [pose(STAND, 480, 0, 701, 799), pose(STAND, 480, 0, 701, 799), pose(STAND, 480, 0, 701, 799), pose(STAND, 480, 0, 701, 799)];
  // Step 1: left foot forward to 850, right foot stays planted at 799.
  const step1 = pose({ ...STAND, legLiftL: 0.6 }, 529, 0, 850, 799);
  // Step 2: right foot forward to 948, left foot stays planted at 850.
  const step2 = pose({ ...STAND, legLiftR: 0.6 }, 578, 0, 850, 948);
  const out = inbetween(priors, [step1, step2]);
  assert.equal(out.targetsUsed, 2);
  // The moving foot dips its contact mid-step and plants at the end.
  const mid = out.frames[Math.floor(out.duration / 4)];
  assert.ok(mid.feet.left.contact < 0.5, `mid-step left contact ${mid.feet.left.contact}`);
  assert.equal(out.frames[out.frames.length - 1].feet.right.contact, 1);
  const slip = footSlip(out.frames);
  assert.equal(slip.verdict, "PASS", slip.reason);
  assert.equal(slip.maxSlip, 0, `max slip ${slip.maxSlip} px`);
  assert.ok(slip.plantedPairs > 0, "planted pairs were measured");
});

test("the hop document runs from takeoff and landing targets only", () => {
  const doc = JSON.parse(readFileSync(new URL("../../../handover-draw-like-animator-v2-2026-11-18/redraw-hme/smart-primitives/hop.json", import.meta.url), "utf8"));
  const checked = validateSmartPrimitive(doc);
  assert.equal(checked.valid, true);
  assert.equal(checked.sequences.length, 1);
  assert.equal(checked.targets, 2);
  // Four sit priors on the bed, feet at the same spot as the takeoff.
  const priors = [pose(SIT, 250, -252, 471, 569), pose(SIT, 250, -252, 471, 569), pose(SIT, 250, -252, 471, 569), pose(SIT, 250, -252, 471, 569)];
  const out = primitiveToInbetween(doc, "hop-out-of-bed", priors);
  assert.equal(out.targetsUsed, 2, "the hop needs takeoff and landing only");
  assert.equal(out.primitive, "milo-hop-out-of-bed");
  // The arc stretches the body mid-flight.
  const maxStretch = Math.max(...out.frames.map((f) => f.params.squashStretch));
  assert.ok(maxStretch >= 0.7, `max stretch ${maxStretch}`);
  // The landing frame is the impact squash, feet on the landing x.
  const last = out.frames[out.frames.length - 1];
  assert.equal(last.params.squashStretch, 0);
  assert.equal(last.feet.left.x, 701);
  assert.equal(last.feet.right.x, 799);
  // Flight frames carry no contact; the landing frame carries both.
  // The hop is segment 1: drop its last frame (the landing) and the
  // two hold frames that repeat it.
  const hopFrames = out.frames.filter((f) => f.segment === 1).slice(0, -3);
  assert.ok(hopFrames.length > 0, "the hop segment has flight frames");
  assert.ok(hopFrames.every((f) => f.feet.left.contact === 0 && f.feet.right.contact === 0), "feet are airborne mid-flight");
  assert.equal(last.feet.left.contact, 1);
  assert.equal(last.feet.right.contact, 1);
});
