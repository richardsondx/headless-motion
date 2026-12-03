import test from "node:test";
import assert from "node:assert/strict";
import { budgetFor, applyBudgetFeedback, kneeTest, FPS, LEVEL_IDS } from "../../src/effort/budget.mjs";

test("shape targets follow base CU x 1.5 x multiplier", () => {
  assert.equal(budgetFor(38, "low").shapeTarget, 34);
  assert.equal(budgetFor(38, "max").shapeTarget, 217);
  assert.equal(budgetFor(100, "low").shapeTarget, 90);
  assert.equal(budgetFor(100, "medium").shapeTarget, 150);
  assert.equal(budgetFor(100, "max").shapeTarget, 570);
  assert.equal(budgetFor(160, "medium").shapeTarget, 240);
  assert.equal(budgetFor(160, "max").shapeTarget, 912);
});

test("Low gets 1 fix round, decided Nov 20 2026, so cheap 0-CU fixes can land at Low", () => {
  assert.equal(budgetFor(38, "low").fixCap, 1);
  assert.equal(budgetFor(100, "low").fixCap, 1);
});

test("floor rule: rocket CU 160 budgets Low at 204, not the plain 144", () => {
  const b = budgetFor(160, "low");
  assert.equal(b.floorRaised, true);
  assert.equal(b.multiplier, 0.85);
  assert.equal(b.shapeTarget, 204);
  assert.equal(b.fixCap, 1);
  assert.equal(budgetFor(38, "low").floorRaised, false);
  assert.equal(budgetFor(100, "low").shapeTarget, 90);
});

test("draw rounds grow with CU and level, capped at 12", () => {
  assert.equal(budgetFor(160, "low").drawRounds, 3);
  assert.equal(budgetFor(160, "max").drawRounds, 8);
  assert.equal(budgetFor(38, "low").drawRounds, 1);
  assert.equal(budgetFor(2000, "max").drawRounds, 12);
});

test("frame rate stays 24 fps at every level", () => {
  for (const level of LEVEL_IDS) assert.equal(budgetFor(100, level).fps, 24);
  assert.equal(FPS, 24);
});

test("budget feedback: target ratchets down by pruned shapes, rounds stay fixed, fix cap drops per 15%", () => {
  const before = budgetFor(100, "medium");
  assert.equal(before.shapeTarget, 150);
  assert.equal(before.fixCap, 1);
  const after = applyBudgetFeedback(before, { pruned: 30, totalShapes: 200 });
  assert.equal(after.shapeTarget, 120);
  assert.equal(after.drawRounds, before.drawRounds);
  assert.equal(after.fixCap, 0);
  assert.equal(after.reallocated, "freed budget to hero motion and shading");
  const small = applyBudgetFeedback(before, { pruned: 10, totalShapes: 200 });
  assert.equal(small.fixCap, 1);
  assert.equal(small.shapeTarget, 140);
});

test("knee test: under 4 quality points, LPIPS under 0.03, time up over 40%", () => {
  assert.equal(kneeTest({ q: 70, qNext: 72, lpips: 0.02, t: 10, tNext: 15 }).isKnee, true);
  assert.equal(kneeTest({ q: 70, qNext: 80, lpips: 0.02, t: 10, tNext: 15 }).isKnee, false);
  assert.equal(kneeTest({ q: 70, qNext: 72, lpips: 0.1, t: 10, tNext: 15 }).isKnee, false);
  assert.equal(kneeTest({ q: 70, qNext: 72, lpips: 0.02, t: 10, tNext: 12 }).isKnee, false);
});
