// DV-2 hand model tests: the hand part, the grip wrap, the
// occlusion order, and fixture F-HAND-ROD (fails before, passes
// after). The checker is src/draw/hand-check.mjs; this file also
// proves the checker can fail, by feeding it broken scenes.
import test from "node:test";
import assert from "node:assert/strict";
import { bodyPlan } from "../../src/draw/body-plan.mjs";
import { handAt, gripHand, gripScene, legacyHand, discHand, HAND_RULES } from "../../src/draw/hand.mjs";
import { checkHand, checkGripScene, HAND_CHECK_BARS } from "../../src/draw/hand-check.mjs";

const plan = bodyPlan(); // U 128.
// The tiger fishing rod, from the Dec 4 tiger build: the rod
// runs from (309.7, 532.2) to (978.8, 373.9) in a 1920x1080
// frame, an angle of about -13.3 degrees. Scaled into this
// fixture's local frame, the same angle and a rod the hands can
// hold.
const TIGER_ANGLE = -13.3;
const rodEnds = (angleDeg, len = 300) => {
  const rad = (angleDeg * Math.PI) / 180;
  const p1 = { x: 100, y: 300 };
  return [p1, { x: Math.round(p1.x + Math.cos(rad) * len), y: Math.round(p1.y + Math.sin(rad) * len) }];
};

test("a plain paw carries a pad and 4 arc bumps by default", () => {
  const hand = handAt(plan, { x: 200, y: 200 });
  assert.equal(hand.bumps.length, 4);
  assert.ok(hand.pad.rx > hand.pad.ry, "pad wider than tall (R-H2)");
  const ratio = (hand.bumps[0].rx * 2) / (hand.pad.rx * 2);
  assert.ok(ratio >= 0.35 && ratio <= 0.65, `bump/pad ratio ${ratio}`);
  assert.deepEqual(checkHand(hand), { ok: true, findings: [] });
});

test("bump count follows the amendment range 0 to 4", () => {
  for (const n of [0, 1, 2, 3, 4]) {
    assert.equal(handAt(plan, { x: 0, y: 0 }, { bumps: n }).bumps.length, n);
  }
  assert.throws(() => handAt(plan, { x: 0, y: 0 }, { bumps: 5 }), /HAND/);
});

test("the middle arc bumps sit higher than the outer bumps (R-H3)", () => {
  const hand = handAt(plan, { x: 200, y: 200 }); // facing up
  const ys = hand.bumps.map((b) => b.y);
  assert.ok(ys[1] < ys[0] && ys[2] < ys[3], `bump heights ${ys}`);
});

test("F-HAND-ROD fails before: the tube-end hand fails HAND_SHAPE and HAND_VISIBILITY", () => {
  const [p1, p2] = rodEnds(TIGER_ANGLE);
  const scene = gripScene(plan, p1, p2);
  const before = { ...scene, nearHand: legacyHand(plan, scene.nearHand.centre), farHand: legacyHand(plan, scene.farHand.centre) };
  const res = checkGripScene(before);
  assert.equal(res.ok, false);
  const faults = new Set(res.findings.map((f) => f.fault));
  assert.ok(faults.has("HAND_SHAPE"), `faults: ${[...faults]}`);
  assert.ok(faults.has("HAND_VISIBILITY"), `faults: ${[...faults]}`);
});

test("F-HAND-ROD passes after, at the tiger rod angle", () => {
  const [p1, p2] = rodEnds(TIGER_ANGLE);
  const scene = gripScene(plan, p1, p2);
  const res = checkGripScene(scene);
  assert.deepEqual(res.findings, []);
  assert.ok(res.nearVisibility >= HAND_CHECK_BARS.nearVisibilityMin, `visibility ${res.nearVisibility}`);
});

test("grip fixtures pass at 3 rod angles, grip error at most 2 px, order exact", () => {
  for (const angle of [-35, TIGER_ANGLE, 25]) {
    const [p1, p2] = rodEnds(angle);
    const scene = gripScene(plan, p1, p2);
    const res = checkGripScene(scene);
    assert.deepEqual(res.findings, [], `angle ${angle}: ${JSON.stringify(res.findings)}`);
    assert.deepEqual(scene.order, ["farHand", "prop", "nearHand"]);
    assert.ok(res.nearVisibility >= 0.7, `angle ${angle} visibility ${res.nearVisibility}`);
  }
});

test("held-out plans pass the same fixtures (U 96 and U 160)", () => {
  for (const U of [96, 160]) {
    const p = bodyPlan(U);
    const [p1, p2] = rodEnds(TIGER_ANGLE);
    const res = checkGripScene(gripScene(p, p1, p2));
    assert.deepEqual(res.findings, [], `U ${U}: ${JSON.stringify(res.findings)}`);
    assert.deepEqual(checkHand(handAt(p, { x: 50, y: 50 })).findings, []);
  }
});

test("the checker fails a hand offset from the rod by name (HAND_GRIP)", () => {
  const [p1, p2] = rodEnds(TIGER_ANGLE);
  const scene = gripScene(plan, p1, p2);
  scene.nearHand.centre = { x: scene.nearHand.centre.x, y: scene.nearHand.centre.y + 9 };
  const res = checkGripScene(scene);
  assert.ok(res.findings.some((f) => f.fault === "HAND_GRIP"));
});

test("the checker fails a thumb on the finger side of the rod by name (HAND_GRIP)", () => {
  const scene = gripScene(plan, ...rodEnds(TIGER_ANGLE));
  const bad = gripHand(plan, scene.nearHand.centre, { x: 100, y: 300, angleDeg: TIGER_ANGLE, r: 5 }, { side: "near" });
  // Move the thumb to the far side of the rod.
  const rad = (TIGER_ANGLE * Math.PI) / 180;
  bad.thumb = { ...bad.thumb, x: bad.thumb.x + Math.sin(rad) * 30, y: bad.thumb.y - Math.cos(rad) * 30 };
  bad.dew = { ...bad.thumb, rx: bad.thumb.halfAlong, ry: bad.thumb.halfAcross, dew: true };
  const res = checkGripScene({ ...scene, nearHand: bad });
  assert.ok(res.findings.some((f) => f.fault === "HAND_GRIP"), JSON.stringify(res.findings));
});

test("rework: at least 3 separate fingers cross the rod, rod visible in the gaps", () => {
  for (const angle of [-35, TIGER_ANGLE, 25]) {
    const scene = gripScene(plan, ...rodEnds(angle));
    for (const hand of [scene.farHand, scene.nearHand]) {
      assert.ok(hand.fingers.length >= 3, `fingers ${hand.fingers.length}`);
      const res = checkGripScene(scene);
      assert.deepEqual(res.findings, [], `angle ${angle}`);
    }
  }
});

test("rework: a solid disc over the rod fails HAND_GRIP", () => {
  const scene = gripScene(plan, ...rodEnds(TIGER_ANGLE));
  const rod = { x: 100, y: 300, angleDeg: TIGER_ANGLE, r: scene.rod.r };
  const disc = discHand(plan, scene.nearHand.centre, rod);
  const res = checkGripScene({ ...scene, nearHand: disc });
  assert.ok(res.findings.some((f) => f.fault === "HAND_GRIP"), JSON.stringify(res.findings));
});

test("rework: grip outline is elongated along the rod, aspect at least 1.3", () => {
  const scene = gripScene(plan, ...rodEnds(TIGER_ANGLE));
  const aspect = scene.nearHand.gripLength / scene.nearHand.gripWidth;
  assert.ok(aspect >= 1.3, `aspect ${aspect}`);
  const round = gripScene(plan, ...rodEnds(TIGER_ANGLE));
  round.nearHand.outline = { ...round.nearHand.outline, rx: round.nearHand.outline.ry };
  round.nearHand.grip = { ...round.nearHand.grip };
  const res = checkGripScene(round);
  assert.ok(res.findings.some((f) => f.fault === "HAND_SHAPE"), JSON.stringify(res.findings));
});

test("rework: open hand has a wrist taper, at most 0.8 of palm width", () => {
  const hand = handAt(plan, { x: 100, y: 100 });
  assert.ok(hand.wristWidth <= 0.8 * hand.palmWidth, `wrist ${hand.wristWidth} palm ${hand.palmWidth}`);
  const fat = handAt(plan, { x: 100, y: 100 });
  fat.wristWidth = fat.palmWidth * 0.95;
  assert.ok(checkHand(fat).findings.some((f) => f.fault === "HAND_SHAPE"));
});

test("rework: thumb is on the opposite side and offset along the rod", () => {
  const scene = gripScene(plan, ...rodEnds(TIGER_ANGLE));
  const hand = scene.nearHand;
  assert.ok(hand.thumb, "thumb present");
  assert.ok(Math.abs(hand.thumb.alongOffset) >= 0.15 * hand.gripLength, `offset ${hand.thumb.alongOffset}`);
  const centred = gripScene(plan, ...rodEnds(TIGER_ANGLE));
  centred.nearHand.thumb = { ...centred.nearHand.thumb, alongOffset: 0 };
  const res = checkGripScene(centred);
  assert.ok(res.findings.some((f) => f.fault === "HAND_GRIP"), JSON.stringify(res.findings));
});

test("the checker fails a swapped draw order by name (HAND_ORDER)", () => {
  const [p1, p2] = rodEnds(TIGER_ANGLE);
  const scene = gripScene(plan, p1, p2, { order: ["nearHand", "prop", "farHand"] });
  const res = checkGripScene(scene);
  assert.ok(res.findings.some((f) => f.fault === "HAND_ORDER"));
});

test("a scene may name a custom order, and the checker grades against the name", () => {
  const [p1, p2] = rodEnds(TIGER_ANGLE);
  const custom = ["nearHand", "prop", "farHand"];
  const scene = gripScene(plan, p1, p2, { order: custom, namedOrder: custom, orderName: "custom" });
  assert.deepEqual(checkGripScene(scene).findings.filter((f) => f.fault === "HAND_ORDER"), []);
});

test("the checker fails a fat rod swallowing the near hand by name (HAND_VISIBILITY)", () => {
  const [p1, p2] = rodEnds(TIGER_ANGLE);
  const scene = gripScene(plan, p1, p2, { rodR: plan.limbW * 1.4 });
  const res = checkGripScene(scene);
  assert.ok(res.findings.some((f) => f.fault === "HAND_VISIBILITY"), JSON.stringify(res.findings));
});

test("the checker fails a pad that is taller than wide by name (HAND_SHAPE)", () => {
  const hand = handAt(plan, { x: 100, y: 100 });
  hand.pad = { ...hand.pad, rx: hand.pad.ry, ry: hand.pad.rx + 4 };
  const res = checkHand(hand);
  assert.ok(res.findings.some((f) => f.fault === "HAND_SHAPE"));
});

test("HAND_RULES keeps the amendment bump range", () => {
  assert.equal(HAND_RULES.maxBumps, 4);
});
