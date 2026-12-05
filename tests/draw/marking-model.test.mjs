// marking-model.test.mjs — DV-4 marking layer tests.
//
// Bars (backlog amendment DV-4): across a squash cycle 0 to 1
// and a head turn 0 to 1, marking anchor slide at most 1 px
// from its surface point; zero marking pixels outside the part
// silhouette. The tiger fishing scene rebuilt on the marking
// layer passes with engine-drawn stripes only.

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { bodyPlan } from "../../src/draw/body-plan.mjs";
import { rig, posePreset } from "../../src/draw/rig.mjs";
import { face } from "../../src/draw/face.mjs";
import { renderCharacter } from "../../src/draw/render.mjs";
import {
  markingsFor,
  legacyMarkings,
  validateMarkings,
  markingsFromCharacter,
  TIGER_MARKINGS,
} from "../../src/draw/marking.mjs";
import { checkMarkings, checkMarkingCycle } from "../../src/draw/marking-check.mjs";
import { buildTigerFishing } from "../../tools/build-tiger-fishing.mjs";

const plan = bodyPlan(128);
const sit = posePreset("sit").params;

test("spec validation names bad entries", () => {
  assert.throws(() => validateMarkings([{ part: "wing", kind: "stripe", at: 0.5 }]), /MARKING_SPEC/);
  assert.throws(() => validateMarkings([{ part: "trunk", kind: "stripe", at: 1.4 }]), /MARKING_SPEC/);
  assert.throws(() => validateMarkings([{ part: "trunk", kind: "stripe", at: 0.5, across: 2 }]), /MARKING_SPEC/);
  assert.throws(() => validateMarkings("nope"), /MARKING_SPEC/);
});

test("character file markings round trip, absent field means none", () => {
  assert.deepEqual(markingsFromCharacter({ name: "plain" }), []);
  const spec = markingsFromCharacter({ markings: [{ part: "trunk", kind: "patch", at: 0.4, across: -0.3, len: 0.4 }] });
  assert.equal(spec.length, 1);
  assert.equal(spec[0].kind, "patch");
  assert.throws(() => markingsFromCharacter({ markings: [{ part: "trunk", kind: "ring", at: 0.4 }] }), /MARKING_SPEC/);
});

test("tiger spec counts per part: 3 head, 4 trunk, 3 tail", () => {
  const counts = { head: 0, trunk: 0, tail: 0 };
  for (const m of TIGER_MARKINGS) counts[m.part] += 1;
  assert.deepEqual(counts, { head: 3, trunk: 4, tail: 3 });
});

test("anchor slide at most 1 px across squash, turn, and body turn cycles", () => {
  for (const base of [{}, sit]) {
    const res = checkMarkingCycle(plan, TIGER_MARKINGS, markingsFor, base);
    assert.equal(res.findings.filter((f) => f.fault === "MARKING_SLIDE").length, 0, JSON.stringify(res.findings.slice(0, 3)));
    assert.ok(res.maxSlide <= 1, `max slide ${res.maxSlide}`);
  }
});

test("zero marking points outside the silhouette across the cycles", () => {
  const res = checkMarkingCycle(plan, TIGER_MARKINGS, markingsFor, sit);
  const outside = res.findings.filter((f) => f.fault === "MARKING_CONTAINMENT");
  assert.equal(outside.length, 0, JSON.stringify(outside.slice(0, 3)));
});

test("held-out sizes U 144 and U 200 pass the same bars", () => {
  for (const U of [144, 200]) {
    const p = bodyPlan(U);
    const res = checkMarkingCycle(p, TIGER_MARKINGS, markingsFor, sit);
    assert.equal(res.findings.length, 0, `U ${U}: ${JSON.stringify(res.findings.slice(0, 3))}`);
  }
});

test("legacy fixed-coordinate stripes fail by name under the cycle", () => {
  const posed = rig(plan, { ...sit, squashStretch: 0 });
  const res = checkMarkings(plan, posed, TIGER_MARKINGS, legacyMarkings(plan));
  const faults = new Set(res.findings.map((f) => f.fault));
  assert.ok(faults.has("MARKING_SLIDE"), JSON.stringify(res.findings.slice(0, 4)));
  assert.ok(faults.has("MARKING_CONTAINMENT"), JSON.stringify(res.findings.slice(0, 4)));
});

test("checker fails broken variants by name", () => {
  const posed = rig(plan, sit);
  const good = markingsFor(plan, posed, TIGER_MARKINGS);
  const shifted = good.map((m, i) => (i === 0 ? { ...m, anchor: { x: m.anchor.x + 3, y: m.anchor.y } } : m));
  assert.ok(checkMarkings(plan, posed, TIGER_MARKINGS, shifted).findings.some((f) => f.fault === "MARKING_SLIDE"));
  const dropped = good.slice(1);
  assert.ok(checkMarkings(plan, posed, TIGER_MARKINGS, dropped).findings.some((f) => f.fault === "MARKING_COUNT"));
  const edgeSpec = [{ part: "trunk", kind: "stripe", at: 0.5, across: 0.97, len: 0.3, angleDeg: 0 }];
  const edge = markingsFor(plan, posed, edgeSpec);
  assert.ok(checkMarkings(plan, posed, edgeSpec, edge).findings.some((f) => f.fault === "MARKING_CONTAINMENT"));
});

test("spots and patches draw inside the silhouette and pass", () => {
  const spec = [
    { part: "trunk", kind: "patch", at: 0.42, across: -0.3, len: 0.34 },
    { part: "head", kind: "spot", at: 0.3, across: 0.3, len: 0.12 },
  ];
  const res = checkMarkingCycle(plan, spec, markingsFor, {});
  assert.equal(res.findings.length, 0, JSON.stringify(res.findings.slice(0, 3)));
});

test("renderCharacter draws markings only when the spec is passed", () => {
  const posed = rig(plan, sit);
  const faceResult = face(posed.head, posed.view, "neutral");
  const withM = renderCharacter(plan, posed, faceResult, { markings: TIGER_MARKINGS });
  assert.equal((withM.svg.match(/data-marking=/g) ?? []).length, TIGER_MARKINGS.length);
  const layer = withM.layers.find((l) => l.kind === "markings");
  assert.equal(layer.count, TIGER_MARKINGS.length);
  const without = renderCharacter(plan, posed, faceResult);
  assert.equal((without.svg.match(/data-marking=/g) ?? []).length, 0);
});

test("tiger fishing scene rebuilt: engine stripes only, validates", () => {
  const dir = mkdtempSync(join(tmpdir(), "dv4-tiger-"));
  const res = buildTigerFishing(dir);
  assert.equal(res.frameCount, 72);
  const frames = readdirSync(resolve(dir, "frames")).filter((f) => f.endsWith(".svg")).sort();
  assert.equal(frames.length, 72);
  for (const name of [frames[0], frames[36], frames[71]]) {
    const svg = readFileSync(resolve(dir, "frames", name), "utf8");
    assert.equal((svg.match(/data-marking=/g) ?? []).length, TIGER_MARKINGS.length, name);
  }
  const src = readFileSync(new URL("../../tools/build-tiger-fishing.mjs", import.meta.url), "utf8");
  assert.ok(!src.includes("stripesSVG"), "build script must not draw its own stripes");
});
