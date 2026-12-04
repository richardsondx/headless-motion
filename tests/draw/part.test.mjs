// part tests: head-turn widths, ear asymmetry, tail S-curve,
// capsule and leg silhouettes, bezier ellipse extents (toolkit tool 2).
import test from "node:test";
import assert from "node:assert/strict";
import { bodyPlan } from "../../src/draw/body-plan.mjs";
import {
  headTurnWidth,
  farEyeRadius,
  viewFromTurn,
  trunkPath,
  bellyPath,
  headPath,
  earPaths,
  capsulePath,
  legPath,
  tailPath,
  defaultTailSpine,
  bezierEllipsePath,
  propPath,
} from "../../src/draw/part.mjs";
import { curvatureSignChanges } from "../../src/draw/check.mjs";

const plan = bodyPlan(128);

test("head width by turn: 217 front, 182 three-quarter, 169 profile", () => {
  // Front width is 1.70 times 128 = 217.6, so it reads 217.6, not 217.
  assert.ok(Math.abs(headTurnWidth(plan, 0) - 217) <= 1, `front head ${headTurnWidth(plan, 0)}`);
  assert.equal(headTurnWidth(plan, 0.5), 182);
  assert.equal(headTurnWidth(plan, 1), 169);
  assert.throws(() => headTurnWidth(plan, 1.2), /PART/);
});

test("view names follow the turn", () => {
  assert.equal(viewFromTurn(0), "front");
  assert.equal(viewFromTurn(0.5), "three-quarter");
  assert.equal(viewFromTurn(1), "profile");
});

test("far eye shrinks with the turn, hides in profile", () => {
  assert.equal(farEyeRadius(plan, 0), 6);
  assert.equal(farEyeRadius(plan, 0.5), 4);
  assert.equal(farEyeRadius(plan, 1), 0);
});

test("trunk foreshortens with the body turn", () => {
  assert.equal(trunkPath(plan, 0).w, 128);
  assert.ok(Math.abs(trunkPath(plan, 0.5).w - 83) <= 2, `three-quarter trunk ${trunkPath(plan, 0.5).w}`);
  assert.ok(Math.abs(trunkPath(plan, 1).w - 41) <= 2, `profile trunk ${trunkPath(plan, 1).w}`);
  assert.ok(Math.abs(trunkPath(plan, 0).visibleH - 194) <= 1, `trunk visible height ${trunkPath(plan, 0).visibleH}`);
});

test("belly foreshortens with the trunk, never by changing shape", () => {
  assert.ok(Math.abs(bellyPath(plan, 0).w - 92) <= 1, `belly ${bellyPath(plan, 0).w}`);
  assert.ok(Math.abs(bellyPath(plan, 0.5).w - 60) <= 2, `three-quarter belly ${bellyPath(plan, 0.5).w}`);
  assert.ok(Math.abs(bellyPath(plan, 1).w - 29) <= 2, `profile belly ${bellyPath(plan, 1).w}`);
  assert.equal(bellyPath(plan, 0).noStroke, true);
});

test("ears differ by 5 to 10 px, never mirror exact", () => {
  const ears = earPaths(plan);
  assert.equal(ears.length, 2);
  const diff = Math.abs(ears[0].w - ears[1].w);
  assert.ok(diff >= 5 && diff <= 10, `ear widths ${ears[0].w} and ${ears[1].w}`);
});

test("profile head is one bezier outline with the snout built in", () => {
  const shapes = headPath(plan, 1);
  assert.equal(shapes.length, 1);
  assert.equal(shapes[0].kind, "head");
  assert.equal(shapes[0].view, "profile");
  assert.ok(shapes[0].d.includes("C"), "bezier curves present");
});

test("bezier ellipse keeps the measured extents", () => {
  const d = bezierEllipsePath(200, 270, 108.5, 108);
  assert.ok(d.includes("308.5,270"), "right extreme present");
  assert.ok(d.includes("200,378"), "bottom extreme present");
  assert.ok(d.includes("200,162"), "top extreme present");
});

test("default tail spine has two curvature sign changes", () => {
  const { spine } = defaultTailSpine(plan);
  assert.ok(spine.length >= 4);
  assert.ok(curvatureSignChanges(spine) >= 2, `sign changes ${curvatureSignChanges(spine)}`);
  const tail = tailPath(plan, spine, [24, 19, 14, 11, 8]);
  assert.ok(tail.d.length > 100);
});

test("capsule and leg paths are single closed silhouettes", () => {
  const cap = capsulePath(140, 350, 120, 440, 36);
  assert.ok(cap.startsWith("M") && cap.endsWith("Z"));
  const leg = legPath([164, 500], [164, 540], [164, 579], 592, 36, 56);
  assert.ok(leg.d.startsWith("M") && leg.d.endsWith("Z"));
});

test("props use the same vocabulary", () => {
  const pack = propPath("backpack", plan, {});
  assert.ok(pack.d.includes("Q"));
  assert.throws(() => propPath("rocket", plan, {}), /PART/);
});
