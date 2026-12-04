// body-plan tests: the size table reproduces the spec numbers at
// U 128, and the locked ratios reject bad overrides (toolkit tool 1).
import test from "node:test";
import assert from "node:assert/strict";
import { bodyPlan } from "../../src/draw/body-plan.mjs";

const within = (got, want, pct) => Math.abs(got - want) / want <= pct;

test("U 128 reproduces the spec table within 3 percent", () => {
  const p = bodyPlan(128);
  assert.ok(within(p.headW, 217, 0.03), `headW ${p.headW}`);
  assert.ok(within(p.headH, 216, 0.03), `headH ${p.headH}`);
  assert.ok(within(p.trunkW, 128, 0.03), `trunkW ${p.trunkW}`);
  assert.ok(within(p.trunkH, 194, 0.03), `trunkH ${p.trunkH}`);
  assert.ok(within(p.bellyW, 92, 0.03), `bellyW ${p.bellyW}`);
  assert.ok(within(p.bellyH, 112, 0.03), `bellyH ${p.bellyH}`);
  assert.ok(p.limbW >= 35 && p.limbW <= 37, `limbW ${p.limbW}`);
  assert.ok(within(p.footW, 57, 0.03), `footW ${p.footW}`);
  assert.ok(within(p.tailLen, 112, 0.03), `tailLen ${p.tailLen}`);
  assert.ok(p.outline >= 8 && p.outline <= 11, `outline ${p.outline}`);
  assert.ok(within(p.groundLen, 252, 0.03), `groundLen ${p.groundLen}`);
  assert.ok(within(p.groundThick, 5, 0.03), `groundThick ${p.groundThick}`);
});

test("locked ratios: head ratio 1.70, trunk aspect 1.52", () => {
  const p = bodyPlan(128);
  assert.equal(p.headRatio, 1.7);
  assert.equal(p.trunkAspect, 1.52);
  assert.ok(Math.abs(p.footRatio - 1.54) <= 0.03, `footRatio ${p.footRatio}`);
});

test("bad overrides are rejected, never clamped", () => {
  assert.throws(() => bodyPlan(128, { headRatio: 1.4 }), /BODY_PLAN/);
  assert.throws(() => bodyPlan(128, { headRatio: 0.9 }), /BODY_PLAN/);
  assert.throws(() => bodyPlan(128, { trunkAspect: 1.0 }), /BODY_PLAN/);
  assert.throws(() => bodyPlan(0), /BODY_PLAN/);
});

test("the table is frozen", () => {
  const p = bodyPlan(128);
  assert.ok(Object.isFrozen(p));
});
