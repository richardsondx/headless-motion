// smart-primitive tests: the hop document validates, bad documents
// fail with a named reason, and the loader runs a sequence.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { validateSmartPrimitive } from "../../src/draw/smart-primitive.mjs";

const HOP_URL = new URL("../../../handover-draw-like-animator-v2-2026-11-18/redraw-hme/smart-primitives/hop.json", import.meta.url);
const hop = JSON.parse(readFileSync(HOP_URL, "utf8"));

test("the hop document validates: one sequence, two targets", () => {
  const out = validateSmartPrimitive(hop);
  assert.equal(out.valid, true);
  assert.equal(out.id, "milo-hop-out-of-bed");
  assert.deepEqual(out.sequences, ["hop-out-of-bed"]);
  assert.equal(out.targets, 2);
});

test("a sequence with five targets fails: at most four", () => {
  const bad = JSON.parse(JSON.stringify(hop));
  bad.sequences[0].targets = ["takeoff", "landing", "takeoff", "landing", "takeoff"];
  assert.throws(() => validateSmartPrimitive(bad), /SMART_PRIMITIVE/);
});

test("a target pose without a component fails", () => {
  const bad = JSON.parse(JSON.stringify(hop));
  bad.components = bad.components.filter((c) => !(c.node === "landing" && c.kind === "target-pose"));
  assert.throws(() => validateSmartPrimitive(bad), /SMART_PRIMITIVE/);
});

test("a bad schema fails", () => {
  const bad = JSON.parse(JSON.stringify(hop));
  bad.schema = "hme.other/1.0";
  assert.throws(() => validateSmartPrimitive(bad), /SMART_PRIMITIVE/);
});

test("a hop target without an apex height fails", () => {
  const bad = JSON.parse(JSON.stringify(hop));
  delete bad.targets.landing.apexHeight;
  assert.throws(() => validateSmartPrimitive(bad), /SMART_PRIMITIVE/);
});

test("two components of one kind on one node fail", () => {
  const bad = JSON.parse(JSON.stringify(hop));
  bad.components.push({ node: "bed", kind: "interaction-box", box: { x: 0, y: 0, w: 10, h: 10 } });
  assert.throws(() => validateSmartPrimitive(bad), /SMART_PRIMITIVE/);
});
