import test from "node:test";
import assert from "node:assert/strict";
import {
  resolveLevel,
  budgetForLevel,
  countScene,
  estimateCu,
  checklistFor,
  checkEffort,
  PASSES,
  GAPS,
  LEVEL_NAMES,
} from "../../src/effort/levels.mjs";

test("named levels map onto the CU engine levels, old ids still work", () => {
  assert.equal(resolveLevel("sketch").engine, "low");
  assert.equal(resolveLevel("clean").engine, "medium");
  assert.equal(resolveLevel("detailed").engine, "high");
  assert.equal(resolveLevel("polished").engine, "very-high");
  assert.equal(resolveLevel("polished-max").engine, "max");
  assert.equal(resolveLevel("low").name, "sketch");
  assert.equal(resolveLevel("medium").name, "clean");
  assert.equal(resolveLevel("high").name, "detailed");
  assert.equal(resolveLevel("very-high").name, "polished");
  assert.equal(resolveLevel("max").name, "polished-max");
  assert.throws(() => resolveLevel("huge"), /unknown effort level/);
  assert.deepEqual(LEVEL_NAMES, ["sketch", "clean", "detailed", "polished", "polished-max"]);
});

test("budget is CU based, not a fixed shape count: same level, different CU", () => {
  assert.equal(budgetForLevel(38, "detailed").shapeTarget, 91);
  assert.equal(budgetForLevel(160, "detailed").shapeTarget, 384);
  assert.equal(budgetForLevel(100, "sketch").shapeTarget, 90);
  assert.equal(budgetForLevel(100, "clean").shapeTarget, 150);
  assert.equal(budgetForLevel(100, "polished").shapeTarget, 375);
  assert.equal(budgetForLevel(100, "polished-max").shapeTarget, 570);
  assert.equal(budgetForLevel(100, "detailed").namedLevel, "detailed");
  assert.equal(budgetForLevel(100, "detailed").fps, 24);
});

test("countScene counts shapes, layers, colours, gradients, and strokes", () => {
  const scene = {
    meta: { width: 1920, height: 1080, duration: 240 },
    palette: { sky: "#AABBCC" },
    nodes: [
      { id: "sky", type: "shape", z: 0, box: { w: 1920, h: 1080 }, props: { fill: { type: "linear", stops: [{ color: "#112233" }, { color: "#445566" }] } } },
      { id: "hero", type: "shape", z: 1, box: { w: 100, h: 200 }, props: { fill: "#FF0000", stroke: "#000000" } },
      { id: "title", type: "text", z: 2, props: { fill: "#FFFFFF" } },
    ],
    timeline: [{ node: "hero", prop: "transform.x", keys: [{ f: 0, v: 0 }] }],
    parts: [
      { id: "hero", kind: "subject", role: "hero", frames: { in: 0, out: 240 }, bboxPct: 10, nodes: ["hero"], silhouetteWidthPct: 6, hasCoordinateGroup: true },
      { id: "sky", kind: "layer", role: "sky", frames: { in: 0, out: 240 }, bboxPct: 100, nodes: ["sky"], isDepthLayer: true },
    ],
  };
  const c = countScene(scene);
  assert.equal(c.shapeCount, 2);
  assert.equal(c.textCount, 1);
  assert.equal(c.layers, 3);
  assert.equal(c.gradientCount, 1);
  assert.equal(c.strokeCount, 1);
  assert.equal(c.cu, 18);
  assert.equal(c.cuSource, "parts");
  assert.ok(c.colours.includes("#FF0000"));
});

test("estimateCu caps motion at 5 nodes and subjects at 3, and is marked as an estimate", () => {
  const scene = {
    meta: { width: 1920, height: 1080 },
    nodes: Array.from({ length: 20 }, (_, i) => ({ id: `n${i}`, type: "shape", z: i % 4, box: { w: 200, h: 100 }, props: { fill: "#FF0000" } })),
    timeline: Array.from({ length: 12 }, (_, i) => ({ node: `n${i}`, prop: "transform.x", keys: [] })),
  };
  const est = estimateCu(scene);
  assert.equal(est.source, "estimate");
  assert.equal(est.breakdown.layers, 4);
  assert.equal(est.breakdown.layerCu, 32);
  assert.equal(est.breakdown.motionCu, 30);
  assert.equal(est.breakdown.subjectCu, 30);
  assert.equal(est.cu, 92);
  const c = countScene(scene);
  assert.equal(c.cu, 92);
  assert.equal(c.cuSource, "estimate");
});

test("checklist scores only JSON items, render items are unmeasured, never scored", () => {
  const counts = { shapeCount: 200, layers: 7, colourCount: 9, gradientCount: 1, strokeCount: 2, cu: 100, cuSource: "parts" };
  const budget = budgetForLevel(100, "detailed");
  const list = checklistFor("detailed", counts, budget);
  assert.equal(list.scorePct, 100);
  assert.equal(list.barPct, 70);
  assert.equal(list.scorePass, true);
  assert.equal(list.passed, 5);
  assert.equal(list.measured, 5);
  assert.ok(list.unmeasured.length >= 6);
  assert.ok(list.unmeasured.some((u) => u.toLowerCase().includes("grain")));
  const low = checklistFor("detailed", { ...counts, shapeCount: 10 }, budget);
  assert.equal(low.items.find((i) => i.id === "shapes").status, "PASS");
  assert.equal(low.scorePct, 100);
  // The cap is a ceiling, not a quota: 10 shapes pass, 400 (over the
  // 240 cap at 100 CU detailed) fail.
  const over = checklistFor("detailed", { ...counts, shapeCount: 400 }, budget);
  assert.equal(over.items.find((i) => i.id === "shapes").status, "FAIL");
  assert.match(over.items.find((i) => i.id === "shapes").detail, /cap of 240/);
  assert.equal(over.scorePct, 80);
});

test("checkEffort passes a scene under the shape cap, fails one over it", () => {
  const scene = {
    meta: { width: 1920, height: 1080, duration: 240 },
    nodes: [
      { id: "sky", type: "shape", z: 0, box: { w: 1920, h: 1080 }, props: { fill: { type: "linear", stops: [{ color: "#112233" }, { color: "#445566" }] } } },
      { id: "hero", type: "shape", z: 1, box: { w: 100, h: 200 }, props: { fill: "#FF0000", stroke: "#000000" } },
    ],
    timeline: [],
    parts: [
      { id: "hero", kind: "subject", role: "hero", frames: { in: 0, out: 240 }, bboxPct: 10, nodes: ["hero"], silhouetteWidthPct: 6, hasCoordinateGroup: true },
    ],
  };
  // 2 shapes against a 25 cap: shapes pass, but the checklist is
  // 60% (layers 2/6, colours 3/8) against a 70% bar, so the verdict
  // is still FAIL, on the checklist, not on the shape count.
  const r = checkEffort(scene, "detailed");
  assert.equal(r.verdict, "FAIL");
  assert.match(r.failedBar, /Checklist 60% under bar 70%/);
  assert.equal(r.counts.cu, 10);
  assert.equal(r.budget.shapeTarget, 25);
  // Same scene with 30 shapes is over the 25 cap: shapes fail.
  const over = {
    ...scene,
    nodes: Array.from({ length: 30 }, (_, i) => ({
      id: `n${i}`, type: "shape", z: i % 8, box: { w: 100, h: 100 },
      props: { fill: "#FF0000", stroke: "#000000" },
    })),
  };
  const ro = checkEffort(over, "detailed");
  assert.equal(ro.verdict, "FAIL");
  assert.match(ro.failedBar, /Shapes 30 over cap 25/);
});

test("passes are the four named passes, gaps are the five ranked gaps", () => {
  assert.deepEqual(PASSES.map((p) => p.id), ["detail", "lighting", "outline", "consistency"]);
  assert.ok(PASSES[0].check.includes("200%"));
  assert.ok(PASSES[1].check.includes("light vector"));
  assert.equal(GAPS.length, 5);
  assert.equal(GAPS[0].rank, 1);
  assert.ok(GAPS[0].proof.includes("2%"));
  assert.ok(GAPS[1].proof.includes("95%"));
  assert.ok(GAPS[2].proof.includes("80"));
  assert.ok(GAPS[3].proof.includes("2 to 5 frames"));
  assert.ok(GAPS[4].proof.includes("100%"));
});
