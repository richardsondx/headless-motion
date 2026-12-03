// rig tests: 0-1 parameters, presets, volume preservation,
// counter-tilt, planted feet (toolkit tool 3).
import test from "node:test";
import assert from "node:assert/strict";
import { bodyPlan } from "../../src/draw/body-plan.mjs";
import { rig, posePreset, interpolateParams, rigSpec, CONTROLS } from "../../src/draw/rig.mjs";

const plan = bodyPlan(128);

test("every control is a 0-1 parameter with a type and dependencies", () => {
  for (const [name, c] of Object.entries(CONTROLS)) {
    assert.ok(["hinge", "turn", "squash", "face", "tail"].includes(c.type), `${name} type ${c.type}`);
    assert.ok(Array.isArray(c.dependsOn), `${name} dependsOn`);
    assert.equal(c.def >= 0 && c.def <= 1, true, `${name} default in range`);
  }
  assert.deepEqual(CONTROLS.mouthOpen.dependsOn, ["headTurn"]);
  assert.deepEqual(CONTROLS.tailCurl.dependsOn, ["bodyLean"]);
});

test("out-of-range parameters throw, never clamp", () => {
  assert.throws(() => rig(plan, { headTurn: 1.2 }), /RIG/);
  assert.throws(() => rig(plan, { squashStretch: -0.1 }), /RIG/);
  assert.throws(() => rig(plan, { mouthOpen: "open" }), /RIG/);
});

test("squash and stretch preserve volume exactly", () => {
  for (const v of [0, 0.25, 0.5, 0.75, 1]) {
    const r = rig(plan, { squashStretch: v });
    const product = r.squash.scaleX * r.squash.scaleY;
    assert.ok(Math.abs(product - 1) < 0.002, `v ${v} product ${product}`);
  }
});

test("stand preset: level shoulders and hips, both feet planted", () => {
  const preset = posePreset("stand");
  const r = rig(plan, preset.params);
  assert.equal(r.shoulderTiltDeg, 0);
  assert.equal(r.hipTiltDeg, 0);
  assert.ok(r.feet.every((f) => f.planted), "both feet planted");
  assert.equal(r.counterTilt, true);
});

test("walk preset: counter-tilt, stride geometry, head near profile", () => {
  const preset = posePreset("walk");
  const r = rig(plan, preset.params);
  assert.ok(r.shoulderTiltDeg * r.hipTiltDeg < 0, "shoulders tilt opposite hips");
  assert.equal(r.counterTilt, true);
  assert.ok(r.head.turn > 0.8, `head turn ${r.head.turn}`);
  assert.ok(r.legs.left.lifted > 0 || r.legs.right.lifted > 0, "one leg lifts");
});

test("hop preset: belly 132 within 4 px, stretch at the apex", () => {
  const preset = posePreset("hop");
  const r = rig(plan, preset.params);
  assert.ok(Math.abs(r.bellyH - 132) <= 4, `bellyH ${r.bellyH}`);
  assert.ok(r.squash.scaleY > 1, "stretched, not squashed");
  assert.ok(r.feet.every((f) => !f.planted), "airborne");
});

test("sit preset: folded legs drop the figure", () => {
  const preset = posePreset("sit");
  const r = rig(plan, preset.params);
  const stand = rig(plan, posePreset("stand").params);
  assert.ok(r.legs.left.folded === 1 && r.legs.right.folded === 1);
  // The fold drops the trunk 0.16U (about 20 px) below the stand.
  assert.ok(Math.abs((r.trunk.cy - stand.trunk.cy) - 20) <= 1, `trunk dropped to ${r.trunk.cy} from ${stand.trunk.cy}`);
});

test("interpolation stays 0-1 and hits the midpoint", () => {
  const a = posePreset("stand").params;
  const b = posePreset("hop").params;
  const mid = interpolateParams(a, b, 0.5);
  for (const v of Object.values(mid)) assert.ok(v >= 0 && v <= 1);
  assert.equal(mid.squashStretch, 0.75);
});

test("rig spec names every part, bone, rest axis, and range", () => {
  const spec = rigSpec(plan);
  assert.equal(spec.schema, "hme.rig-spec/1.0");
  assert.ok(spec.parts.length >= 10);
  for (const p of spec.parts) {
    assert.ok(p.part && p.bone && p.rest && p.range);
  }
  assert.throws(() => posePreset("dance"), /RIG/);
});
