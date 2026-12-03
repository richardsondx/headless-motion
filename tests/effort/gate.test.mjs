import test from "node:test";
import assert from "node:assert/strict";
import { budgetFor, underTarget } from "../../src/effort/budget.mjs";
import { MIN_PRIMITIVE_PX, checkPrimitiveSizes, NEVER_ADD, checkNeverAdd } from "../../src/effort/audit.mjs";
import { checkTierGate, revertLayer, GATE_THRESHOLDS } from "../../src/effort/gate.mjs";

const CLEAN = {
  primitiveViolations: 0,
  edgeDensityRisePct: 10,
  contrastRatio: 5.2,
  keyFeatureRetentionPct: 90,
  darkPolygonIntersections: 0,
};

test("cap-not-quota: the budget returns a shape cap, and fewer shapes than the cap is fine", () => {
  const budget = budgetFor(100, "medium");
  assert.equal(budget.shapeCap, 150);
  assert.equal(budget.shapeTarget, 150, "shapeTarget stays as an alias so existing callers keep working");
  const under = underTarget({ cu: 100, level: "medium", shapesUsed: 50 });
  assert.equal(under.ok, true);
  assert.equal(under.used, 50);
  assert.equal(under.cap, 150);
  assert.equal(under.headroom, 100);
  assert.equal(under.warning, null);
});

test("cap-not-quota: over the cap fails with a warning naming the cap", () => {
  const over = underTarget({ cu: 100, level: "medium", shapesUsed: 200 });
  assert.equal(over.ok, false);
  assert.equal(over.used, 200);
  assert.equal(over.cap, 150);
  assert.equal(over.headroom, -50);
  assert.match(over.warning, /200 shapes is 50 over the cap of 150/);
  const exact = underTarget({ cu: 100, level: "medium", shapesUsed: 150 });
  assert.equal(exact.ok, true, "exactly at the cap is still under target");
});

test("minimum primitive rule is 5 px", () => {
  assert.equal(MIN_PRIMITIVE_PX, 5);
});

test("primitive check flags a 3x3 dot and passes a 6x6 detail", () => {
  const flagged = checkPrimitiveSizes([
    { id: "dot-1", w: 3, h: 3 },
    { id: "detail-1", w: 6, h: 6 },
    { id: "bar-1", w: 40, h: 4 },
  ]);
  assert.equal(flagged.count, 2);
  assert.deepEqual(flagged.violations.map((v) => v.id), ["dot-1", "bar-1"]);
  assert.match(flagged.violations[0].reason, /3x3 px, under the 5 px minimum/);
  const clean = checkPrimitiveSizes([{ id: "detail-1", w: 6, h: 6 }]);
  assert.deepEqual(clean, { violations: [], count: 0 });
});

test("primitive check exempts a named hero detail only, not any small shape on a hero", () => {
  const named = checkPrimitiveSizes([
    { id: "eye-left", w: 3, h: 3, parentHero: true, heroDetail: "eye-left" },
    { id: "rivet-1", w: 4, h: 4, parentHero: true, detailId: "rivet-1" },
  ]);
  assert.equal(named.count, 0);
  const unnamed = checkPrimitiveSizes([
    { id: "speck", w: 3, h: 3, parentHero: true },
  ]);
  assert.equal(unnamed.count, 1, "a small shape parented to a hero is still flagged without a named hero detail");
  assert.equal(unnamed.violations[0].id, "speck");
});

test("NEVER_ADD lists scatter dots and unmotivated filler polygons", () => {
  assert.equal(NEVER_ADD.length, 2);
  assert.deepEqual(NEVER_ADD.map((r) => r.rule), ["sub-4px-scatter", "unmotivated-filler"]);
  assert.match(NEVER_ADD[0].label, /Sub-4x4 px scatter/);
  assert.match(NEVER_ADD[1].label, /filler polygons/);
});

test("NEVER-add flags bunched triangles inside a 300 px band", () => {
  const triangles = Array.from({ length: 8 }, (_, i) => ({
    id: `tri-${i}`, kind: "triangle", w: 30, h: 20, x: 100 + i * 10, y: 900, decorative: true,
  }));
  const spread = Array.from({ length: 8 }, (_, i) => ({
    id: `ok-${i}`, kind: "triangle", w: 30, h: 20, x: i * 200, y: 900, decorative: true,
  }));
  const bunched = checkNeverAdd(triangles);
  assert.equal(bunched.count, 8);
  assert.ok(bunched.violations.every((v) => v.rule === "unmotivated-filler"));
  assert.match(bunched.violations[0].reason, /heuristic: 8 decorative polygons clustered within a 300 px band/);
  assert.equal(checkNeverAdd(spread).count, 0, "the same triangles spread out are not a bunch");
});

test("NEVER-add flags a ground spike and a fuselage band, and passes named detail", () => {
  const result = checkNeverAdd([
    { id: "spike-1", kind: "triangle", w: 10, h: 40, x: 500, y: 1040, pointsUp: true, onGround: true },
    { id: "band-1", kind: "rect", w: 200, h: 12, x: 900, y: 300, onRocketBody: true },
    { id: "viewport", kind: "rect", w: 60, h: 40, x: 900, y: 200, onRocketBody: true, detailId: "fuselage-viewport" },
    { id: "fin-1", kind: "triangle", w: 80, h: 120, x: 850, y: 600, pointsUp: false, detailId: "delta-fins" },
  ]);
  assert.equal(result.count, 2);
  assert.deepEqual(result.violations.map((v) => v.id), ["spike-1", "band-1"]);
  assert.ok(result.violations.every((v) => v.rule === "unmotivated-filler"));
  assert.match(result.violations[0].reason, /ground spike/);
  assert.match(result.violations[1].reason, /fuselage band/);
});

test("NEVER-add flags a sub-4px decorative dot", () => {
  const result = checkNeverAdd([
    { id: "fleck-1", kind: "fleck", w: 2, h: 2, x: 10, y: 10, decorative: true },
    { id: "pebble-1", kind: "pebble", w: 3, h: 3, x: 20, y: 20 },
    { id: "stone-1", kind: "circle", w: 8, h: 8, x: 30, y: 30, decorative: true },
  ]);
  assert.equal(result.count, 2);
  assert.deepEqual(result.violations.map((v) => v.id), ["fleck-1", "pebble-1"]);
  assert.ok(result.violations.every((v) => v.rule === "sub-4px-scatter"));
});

test("gate thresholds match the strategy (edge cap raised 15 -> 20 in v3, see gate.mjs)", () => {
  assert.deepEqual(GATE_THRESHOLDS, {
    minPrimitivePx: 5,
    maxPrimitiveViolations: 0,
    maxEdgeDensityRisePct: 20,
    minContrastRatio: 4.5,
    minKeyFeatureRetentionPct: 80,
    maxDarkPolygonIntersections: 0,
  });
});

test("gate passes a clean set", () => {
  const result = checkTierGate(CLEAN);
  assert.deepEqual(result, { pass: true, failures: [], blockedLayers: [] });
});

test("gate fails on edge-density rise of 25% and names the background layer", () => {
  const result = checkTierGate({ ...CLEAN, edgeDensityRisePct: 25 });
  assert.equal(result.pass, false);
  assert.equal(result.failures.length, 1);
  assert.equal(result.failures[0].check, "edge-density");
  assert.match(result.failures[0].detail, /25% per tier, over the 20% cap/);
  assert.deepEqual(result.blockedLayers, ["background"]);
});

test("gate passes a 19% background-edge rise (a tier adding a whole tower), fails at 21%", () => {
  assert.equal(checkTierGate({ ...CLEAN, edgeDensityRisePct: 19 }).pass, true);
  assert.equal(checkTierGate({ ...CLEAN, edgeDensityRisePct: 21 }).pass, false);
});

test("scoped measurements win over unscoped ones, unscoped still works as fallback", () => {
  // Background-only edge 10% passes even though the whole-frame rise is 25%.
  const edge = checkTierGate({ ...CLEAN, edgeDensityRisePct: 25, backgroundEdgeDensityRisePct: 10 });
  assert.equal(edge.pass, true);
  // Hero-body contrast 5.0 passes even though the whole-box contrast is 3.0.
  const contrast = checkTierGate({ ...CLEAN, contrastRatio: 3.0, heroContrastRatio: 5.0 });
  assert.equal(contrast.pass, true);
  // Tier-own-hero retention 90% passes even though retention vs Low's pixels is 70%.
  const retention = checkTierGate({ ...CLEAN, keyFeatureRetentionPct: 70, heroRetentionPct: 90 });
  assert.equal(retention.pass, true);
  // And a scoped measurement that itself fails still fails, naming the scope.
  const badEdge = checkTierGate({ ...CLEAN, backgroundEdgeDensityRisePct: 25 });
  assert.equal(badEdge.pass, false);
  assert.match(badEdge.failures[0].detail, /background edge density rose 25%/);
  const badContrast = checkTierGate({ ...CLEAN, heroContrastRatio: 3.1 });
  assert.equal(badContrast.pass, false);
  assert.match(badContrast.failures[0].detail, /hero-body contrast is 3.1:1/);
  const badRetention = checkTierGate({ ...CLEAN, heroRetentionPct: 70 });
  assert.equal(badRetention.pass, false);
  assert.match(badRetention.failures[0].detail, /tier-own-hero features retain 70%/);
});

test("gate fails on key-feature retention of 70%", () => {
  const result = checkTierGate({ ...CLEAN, keyFeatureRetentionPct: 70 });
  assert.equal(result.pass, false);
  assert.equal(result.failures[0].check, "key-feature-retention");
  assert.match(result.failures[0].detail, /70% of their Low visible area, under the 80% floor/);
  assert.deepEqual(result.blockedLayers, ["key-subject"]);
});

test("gate fails on contrast under 4.5:1, on any primitive violation, and on dark polygons", () => {
  const contrast = checkTierGate({ ...CLEAN, contrastRatio: 3.1 });
  assert.equal(contrast.pass, false);
  assert.equal(contrast.failures[0].check, "contrast");
  const prim = checkTierGate({ ...CLEAN, primitiveViolations: [{ id: "dot-1", layerId: "scatter-layer" }] });
  assert.equal(prim.pass, false);
  assert.equal(prim.failures[0].check, "min-primitive-size");
  assert.deepEqual(prim.blockedLayers, ["scatter-layer"]);
  const dark = checkTierGate({ ...CLEAN, darkPolygonIntersections: [{ id: "blob-1", layerId: "smoke" }] });
  assert.equal(dark.pass, false);
  assert.equal(dark.failures[0].check, "dark-polygons");
  assert.deepEqual(dark.blockedLayers, ["smoke"]);
});

test("gate never silently passes a missing measurement", () => {
  const result = checkTierGate({});
  assert.equal(result.pass, false);
  assert.equal(result.failures.length, 5);
});

test("revertLayer removes only that layer's nodes and does not mutate the scene", () => {
  const scene = { nodes: [
    { id: "a", layer: "smoke" },
    { id: "b", layerId: "smoke" },
    { id: "c", layer: "flame" },
  ] };
  const { scene: next, removed } = revertLayer(scene, "smoke");
  assert.deepEqual(removed, ["a", "b"]);
  assert.deepEqual(next.nodes.map((n) => n.id), ["c"]);
  assert.equal(scene.nodes.length, 3, "the input scene is untouched");
  assert.deepEqual(revertLayer(scene, "missing"), { scene, removed: [] });
});
