import test from "node:test";
import assert from "node:assert/strict";
import { countPart, countParts, meetsAssemblyRule, releaseEscrow, validatePartsGate, WORKED_EXAMPLES } from "../../src/effort/cu.mjs";

const part = (over) => ({ id: "p", kind: "subject", role: "a part", frames: { in: 0, out: 240 }, bboxPct: 10, nodes: ["a"], ...over });

test("worked examples count the Neon weighted CU: walker 38, wall 100, rocket 160", () => {
  assert.equal(countParts(WORKED_EXAMPLES.walker).cu, 38);
  assert.equal(countParts(WORKED_EXAMPLES.wall).cu, 100);
  assert.equal(countParts(WORKED_EXAMPLES.rocket).cu, 160);
});

test("adjectives, moods, and micro-textures cost 0 CU", () => {
  for (const kind of ["decoration", "texture", "atmosphere"]) {
    const r = countPart(part({ kind }));
    assert.equal(r.cu, 0);
    assert.equal(r.status, "cut");
  }
  assert.equal(meetsAssemblyRule(part({ kind: "texture" })).counts, false);
});

test("assembly rule: an array needs at least 3 instances, a silhouette at least 2% wide", () => {
  assert.equal(countPart(part({ kind: "array", instances: 2 })).status, "cut");
  assert.equal(countPart(part({ kind: "array", instances: 10 })).cu, 15);
  assert.equal(countPart(part({ kind: "subject", silhouetteWidthPct: 1 })).status, "cut");
  assert.equal(countPart(part({ kind: "subject", silhouetteWidthPct: 2 })).cu, 10);
  assert.equal(countPart(part({ kind: "motion", hasMotionTrack: true })).cu, 6);
  assert.equal(countPart(part({ kind: "layer", isDepthLayer: true })).cu, 8);
});

test("uncertain parts are held at 0 CU in round 1, never half-counted", () => {
  const r = countPart(part({ uncertain: true }));
  assert.equal(r.status, "held");
  assert.equal(r.cu, 0);
  assert.equal(r.assemblies, 1);
});

test("escrow releases only at 20% frame-time headroom or more", () => {
  assert.deepEqual(releaseEscrow(["birds"], { frameTimeHeadroom: 0.1 }).released, []);
  assert.deepEqual(releaseEscrow(["birds"], { frameTimeHeadroom: 0.2 }).released, ["birds"]);
  assert.deepEqual(releaseEscrow(["birds"], { frameTimeHeadroom: 0.25 }).released, ["birds"]);
});

const scene = (parts) => ({
  meta: { duration: 240 },
  nodes: [{ id: "a" }, { id: "b" }],
  parts,
});

test("gate: no parts list fails naming the uncovered nodes", () => {
  const { errors } = validatePartsGate({ meta: { duration: 240 }, nodes: [{ id: "a" }, { id: "b" }] });
  assert.equal(errors[0].code, "PARTS_MISSING");
  assert.match(errors[0].message, /a, b/);
});

test("gate: a node with no part fails naming it", () => {
  const { errors } = validatePartsGate(scene([part({ nodes: ["a"] })]));
  assert.equal(errors.length, 1);
  assert.equal(errors[0].code, "PARTS_MISSING");
  assert.match(errors[0].message, /b/);
});

test("gate: a part naming a missing node fails naming it", () => {
  const { errors } = validatePartsGate(scene([part({ nodes: ["a", "ghost"] }), part({ id: "q", nodes: ["b"] })]));
  assert.ok(errors.some((e) => e.code === "PARTS_MISSING" && /ghost/.test(e.message)));
});

test("gate: a full parts list passes and counts CU", () => {
  const { errors, counts } = validatePartsGate(scene([
    part({ nodes: ["a"] }),
    part({ id: "q", kind: "layer", role: "ground", nodes: ["b"], isDepthLayer: true }),
  ]));
  assert.deepEqual(errors, []);
  assert.equal(counts.cu, 18);
  assert.equal(counts.assemblies, 2);
});

test("gate round 1: an escrowed part may name a node that is not in the scene yet", () => {
  const parts = [
    part({ nodes: ["a"] }),
    part({ id: "q", kind: "layer", role: "ground", nodes: ["b"], isDepthLayer: true }),
    part({ id: "birds", kind: "subject", role: "distant birds", nodes: ["birds"], uncertain: true, assemblies: 0.5 }),
  ];
  const r1 = validatePartsGate(scene(parts), { round: 1 });
  assert.deepEqual(r1.errors, []);
  assert.equal(r1.counts.held.assemblies, 0.5);
  const r2 = validatePartsGate(scene(parts), { round: 2 });
  assert.ok(r2.errors.some((e) => e.code === "PARTS_MISSING" && /birds/.test(e.message)));
});

test("gate: bad frame ranges and bbox percent fail", () => {
  const { errors } = validatePartsGate(scene([
    part({ nodes: ["a"], frames: { in: 200, out: 200 } }),
    part({ id: "q", kind: "layer", role: "ground", nodes: ["b"], isDepthLayer: true, bboxPct: 0 }),
  ]));
  assert.ok(errors.length >= 2);
  assert.ok(errors.every((e) => e.code === "PARTS_MISSING"));
});
