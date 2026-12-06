// paws-hands.test.mjs — Round 3: paws and hands in every
// state. Bars are in refs/paws-hands/ (R-PH1 to R-PH10).
import { test } from "node:test";
import assert from "node:assert/strict";
import { bodyPlan } from "../../src/draw/body-plan.mjs";
import { buildCharacters } from "../../src/draw/factory.mjs";
import { FACTORY_SPECS } from "../../src/draw/factory-fixtures.mjs";
import {
  PAW_STATES,
  allPawStates,
  discGripPaw,
  gripBallPaw,
  gripRodPaw,
  holdFlatPaw,
  mirroredThumbPaw,
  missingToesPaw,
  openPaw,
  pointPaw,
} from "../../src/draw/paws-hands.mjs";
import {
  EXPECTED_ORDER,
  extendedToes,
  pawsHandsCheck,
  rodCrossings,
  toeSpacingRatios,
} from "../../src/draw/paws-hands-check.mjs";

const milo = bodyPlan(128);
const factory = buildCharacters(FACTORY_SPECS);
const plans = [milo, ...factory.map((d) => d.plan)];

test("the state table covers the 8 named states in order", () => {
  assert.deepEqual(
    allPawStates(milo).map((d) => d.state),
    [...PAW_STATES],
  );
  assert.deepEqual(PAW_STATES, ["open", "relaxed", "point", "wave", "grip-rod", "grip-ball", "hold-flat", "push"]);
});

test("every state passes the checker with 0 findings, Milo and all 3 factory characters", () => {
  for (const plan of plans) {
    assert.deepEqual(pawsHandsCheck(allPawStates(plan), plan), [], `U ${plan.U}`);
  }
});

test("states pass at held-out sizes U 96, U 144 and U 160", () => {
  for (const U of [96, 144, 160]) {
    const plan = bodyPlan(U);
    assert.deepEqual(pawsHandsCheck(allPawStates(plan), plan), [], `U ${U}`);
  }
});

test("every state carries 4 main toes and a thumb on the recorded side (R-PH1, R-PH3)", () => {
  for (const d of allPawStates(milo)) {
    assert.ok(d.thumb, d.state);
    if (d.state === "grip-rod") assert.equal(d.fingers.length, 4);
    else assert.equal(d.toes.length, 4, d.state);
  }
  const open = openPaw(milo);
  assert.ok(open.thumb.x < open.centre.x, "right paw thumb is inner (-x)");
  assert.equal(open.thumb.side, "inner");
});

test("toe spacing sits inside each state range, open wider than push (R-PH2)", () => {
  const byState = Object.fromEntries(allPawStates(milo).map((d) => [d.state, toeSpacingRatios(d)]));
  for (const r of byState.open) assert.ok(r >= 0.9 && r <= 1.7, `open ${r}`);
  for (const r of byState.push) assert.ok(r >= 0.35 && r <= 0.8, `push ${r}`);
  assert.ok(Math.min(...byState.open) > Math.max(...byState.push));
});

test("point has exactly 1 extended toe, recomputed from curl (R-PH8)", () => {
  const d = pointPaw(milo);
  assert.equal(extendedToes(d).length, 1);
  assert.equal(extendedToes(d)[0].side, "index");
});

test("rod grip shows 4 crossings and 3 gaps, thumb opposite and offset (R-PH5, R-PH4)", () => {
  const d = gripRodPaw(milo);
  assert.deepEqual(rodCrossings(d), { crossings: 4, gaps: 3 });
  const frac = Math.abs(d.thumb.alongOffset) / d.gripLength;
  assert.ok(frac >= 0.3 && frac <= 0.55, `frac ${frac}`);
  assert.deepEqual(pawsHandsCheck([d], milo), []);
});

test("ball grip: 4 toe contacts on the lower half, thumb contact on the upper half (R-PH6)", () => {
  const d = gripBallPaw(milo);
  for (const t of d.toes) assert.ok(t.y > d.ball.y, "toe on lower half");
  assert.ok(d.thumb.y < d.ball.y, "thumb on upper half");
  assert.deepEqual(pawsHandsCheck([d], milo), []);
});

test("flat hold: toes under the object, thumb on top, order recorded (R-PH7, R-PH10)", () => {
  const d = holdFlatPaw(milo);
  const o = d.object;
  assert.ok(d.thumb.x >= o.x && d.thumb.x <= o.x + o.w && d.thumb.y >= o.y && d.thumb.y <= o.y + o.h);
  assert.ok(d.toes.every((t) => t.y > o.y + o.h * 0.5));
  assert.deepEqual(d.order, [...EXPECTED_ORDER["hold-flat"]]);
});

test("every state's draw order matches the recorded order (R-PH10)", () => {
  for (const d of allPawStates(milo)) {
    assert.deepEqual(d.order, [...EXPECTED_ORDER[d.state]], d.state);
  }
});

test("planted disc hand fails by name DISC_HAND and WRAP_CROSSINGS", () => {
  const faults = pawsHandsCheck([discGripPaw(milo)], milo).map((f) => f.fault);
  assert.ok(faults.includes("DISC_HAND"), faults.join(","));
  assert.ok(faults.includes("WRAP_CROSSINGS"), faults.join(","));
});

test("planted mirrored thumb fails by name THUMB_PLACEMENT", () => {
  const faults = pawsHandsCheck([mirroredThumbPaw(milo)], milo).map((f) => f.fault);
  assert.ok(faults.includes("THUMB_PLACEMENT"), faults.join(","));
});

test("planted missing toes fail by name TOE_COUNT", () => {
  const faults = pawsHandsCheck([missingToesPaw(milo)], milo).map((f) => f.fault);
  assert.ok(faults.includes("TOE_COUNT"), faults.join(","));
});

test("a swapped draw order fails by name OCCLUSION_ORDER", () => {
  const d = openPaw(milo);
  const bad = { ...d, order: ["wrist", "toes", "palm", "thumb"] };
  const faults = pawsHandsCheck([bad], milo).map((f) => f.fault);
  assert.ok(faults.includes("OCCLUSION_ORDER"), faults.join(","));
});
