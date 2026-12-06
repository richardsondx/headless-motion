// legs.test.mjs — Round 2: legs in every state.
// Bars are in refs/legs/ (R-LG1 to R-LG8).
import { test } from "node:test";
import assert from "node:assert/strict";
import { bodyPlan } from "../../src/draw/body-plan.mjs";
import { buildCharacters } from "../../src/draw/factory.mjs";
import { FACTORY_SPECS } from "../../src/draw/factory-fixtures.mjs";
import {
  TAPER_PROFILE,
  WALK_LEG_PHASES,
  allLegStates,
  displacedKneeLeg,
  kneelLeg,
  mergedStandLegs,
  shallowSitLegs,
  sitLegs,
  standLegs,
  straightTubeLeg,
  stridePair,
  walkCycleLegs,
} from "../../src/draw/legs.mjs";
import { kneeFlexionFromJoints, legsCheck, strideCheck } from "../../src/draw/legs-check.mjs";

const milo = bodyPlan(128);
const factory = buildCharacters(FACTORY_SPECS);
const plans = [milo, ...factory.map((d) => d.plan)];

test("the walk table has the 8 named phases in Rancho Los Amigos order (R-LG1)", () => {
  assert.deepEqual(
    WALK_LEG_PHASES.map((p) => p.id),
    ["initial-contact", "loading-response", "midstance", "terminal-stance", "pre-swing", "initial-swing", "midswing", "terminal-swing"],
  );
});

test("knee flexion follows the confirmed sequence: extend, load, extend, extend, fold, peak, recover, extend (R-LG2)", () => {
  assert.deepEqual(
    walkCycleLegs(milo).map((d) => d.kneeDeg),
    [0, 15, 5, 5, 35, 60, 30, 0],
  );
  for (const d of walkCycleLegs(milo)) {
    assert.equal(kneeFlexionFromJoints(d), d.kneeDeg, d.phase);
  }
});

test("every state passes the checker with 0 findings, Milo and all 3 factory characters", () => {
  for (const plan of plans) {
    assert.equal(allLegStates(plan).length, 13);
    assert.deepEqual(legsCheck(allLegStates(plan), plan), [], `U ${plan.U}`);
    assert.deepEqual(strideCheck(stridePair(plan), plan), [], `stride U ${plan.U}`);
  }
});

test("states pass at held-out sizes U 96, U 144 and U 160", () => {
  for (const U of [96, 144, 160]) {
    const plan = bodyPlan(U);
    assert.deepEqual(legsCheck(allLegStates(plan), plan), [], `U ${U}`);
  }
});

test("taper falls at 4 points per segment and the shin stays under the thigh (R-LG6)", () => {
  for (const seg of ["thigh", "shin"]) {
    const p = TAPER_PROFILE[seg];
    for (let i = 1; i < p.length; i++) assert.ok(p[i] < p[i - 1], `${seg} sample ${i}`);
  }
  assert.ok(TAPER_PROFILE.shin[0] <= TAPER_PROFILE.thigh[3]);
  const d = walkCycleLegs(milo)[0];
  assert.equal(d.taper.thigh[0].width, milo.limbW);
  assert.equal(d.taper.shin[3].width, Math.round(0.8 * milo.limbW * 10) / 10);
});

test("the knee sits at thigh length from the hip in every state (R-LG7)", () => {
  for (const d of allLegStates(milo)) {
    const dist = Math.hypot(d.knee.x - d.hip.x, d.knee.y - d.hip.y);
    assert.ok(Math.abs(dist - d.thighLen) < 0.2, `${d.state} ${d.phase ?? ""}`);
  }
});

test("sit: knee 90, thigh horizontal, shin vertical, pair separated (R-LG4)", () => {
  const [left, right] = sitLegs(milo);
  assert.equal(kneeFlexionFromJoints(right), 90);
  assert.ok(Math.abs(right.knee.y - right.hip.y) < 0.2, "thigh horizontal");
  assert.ok(Math.abs(right.ankle.x - right.knee.x) < 0.2, "shin vertical");
  assert.equal(right.ankleGapU, 0.6);
  assert.deepEqual(legsCheck(sitLegs(milo), milo), []);
  assert.ok(left.hip.x < right.hip.x);
});

test("kneel: knee 135, shin flat on the ground pointing back (R-LG5)", () => {
  const d = kneelLeg(milo);
  assert.equal(kneeFlexionFromJoints(d), 135);
  assert.ok(Math.abs(d.ankle.y - d.knee.y) < 0.2, "shin horizontal");
  assert.ok(d.ankle.x < d.knee.x, "shin points back");
  assert.deepEqual(legsCheck([d], milo), []);
});

test("stand pair passes, with ankles apart and no outline overlap (R-LG8)", () => {
  const pair = standLegs(milo);
  assert.equal(pair[1].ankleGapU, 0.36);
  assert.deepEqual(legsCheck(pair, milo), []);
});

test("planted straight tube fails by name TAPER_CURVE", () => {
  const faults = legsCheck([straightTubeLeg(milo)], milo).map((f) => f.fault);
  assert.ok(faults.includes("TAPER_CURVE"), faults.join(","));
});

test("planted shallow sit fails by name KNEE_BEND", () => {
  const faults = legsCheck(shallowSitLegs(milo), milo).map((f) => f.fault);
  assert.ok(faults.includes("KNEE_BEND"), faults.join(","));
});

test("planted merged stand legs fail by name LEG_SEPARATION and LEG_OVERLAP", () => {
  const faults = legsCheck(mergedStandLegs(milo), milo).map((f) => f.fault);
  assert.ok(faults.includes("LEG_SEPARATION"), faults.join(","));
  assert.ok(faults.includes("LEG_OVERLAP"), faults.join(","));
});

test("planted displaced knee fails by name KNEE_POSITION", () => {
  const faults = legsCheck([displacedKneeLeg(milo)], milo).map((f) => f.fault);
  assert.ok(faults.includes("KNEE_POSITION"), faults.join(","));
});

test("a scissored stride pair fails by name LEG_OVERLAP", () => {
  const pair = stridePair(milo);
  const bad = { stance: pair.stance, swing: { ...pair.swing, ankle: { ...pair.stance.ankle } } };
  // Move the swing ankle onto the stance ankle in x only.
  bad.swing = { ...pair.swing, ankle: { x: pair.stance.ankle.x, y: pair.swing.ankle.y } };
  const faults = strideCheck(bad, milo).map((f) => f.fault);
  assert.ok(faults.includes("LEG_OVERLAP"), faults.join(","));
});
