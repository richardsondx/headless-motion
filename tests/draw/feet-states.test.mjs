// feet-states.test.mjs — Round 1: feet in every state.
// Bars are in refs/feet-states/ (R-FS1 to R-FS8).
import { test } from "node:test";
import assert from "node:assert/strict";
import { bodyPlan } from "../../src/draw/body-plan.mjs";
import { buildCharacters } from "../../src/draw/factory.mjs";
import { FACTORY_SPECS } from "../../src/draw/factory-fixtures.mjs";
import {
  WALK_PHASES,
  allFeetStates,
  flatCycle,
  hookFootCycle,
  mergedSitFeet,
  sitFeet,
  standFeet,
  stepUpFeet,
  walkCycleFeet,
} from "../../src/draw/feet-states.mjs";
import { feetStatesCheck } from "../../src/draw/feet-states-check.mjs";

const milo = bodyPlan(128);
const factory = buildCharacters(FACTORY_SPECS);
const plans = [milo, ...factory.map((d) => d.plan)];

test("the walk table has the 8 named phases in Rancho Los Amigos order (R-FS1)", () => {
  assert.deepEqual(
    WALK_PHASES.map((p) => p.id),
    ["initial-contact", "loading-response", "midstance", "terminal-stance", "pre-swing", "initial-swing", "midswing", "terminal-swing"],
  );
});

test("sole contact sequence is heel, flat, flat, forefoot, toe, none, none, none (R-FS3)", () => {
  assert.deepEqual(
    walkCycleFeet(milo).map((d) => d.contact),
    ["heel", "flat", "flat", "forefoot", "toe", "none", "none", "none"],
  );
});

test("every state passes the checker with 0 findings, Milo and all 3 factory characters", () => {
  for (const plan of plans) {
    assert.equal(allFeetStates(plan).length, 15);
    assert.deepEqual(feetStatesCheck(allFeetStates(plan)), [], `U ${plan.U}`);
  }
});

test("states pass at held-out sizes U 96 and U 160", () => {
  for (const U of [96, 160]) {
    assert.deepEqual(feetStatesCheck(allFeetStates(bodyPlan(U))), []);
  }
});

test("ankle angles follow the confirmed sequence: neutral, plantar, dorsi, dorsi, plantar peak, recovery, neutral (R-FS2)", () => {
  assert.deepEqual(
    walkCycleFeet(milo).map((d) => d.ankleDeg),
    [0, -10, 5, 10, -20, -10, 0, 0],
  );
});

test("stand views differ at the foot: front splays, profile points along travel (R-FS6)", () => {
  assert.equal(standFeet(milo, "front", 1)[0].toeDirDeg, 80);
  assert.equal(standFeet(milo, "profile", 1)[0].toeDirDeg, 0);
  const tq = standFeet(milo, "three-quarter", 1)[0].toeDirDeg;
  assert.ok(tq > 0 && tq < 80);
  for (const view of ["front", "three-quarter", "profile"]) {
    assert.deepEqual(feetStatesCheck(standFeet(milo, view, 1)), []);
  }
});

test("sit pair: both flat, toes forward, outline gap over the 0.05 of U bar for every character (R-FS7)", () => {
  for (const plan of plans) {
    const pair = sitFeet(plan);
    assert.equal(pair.length, 2);
    assert.ok(pair[0].outlineGapU >= 0.05, `gap ${pair[0].outlineGapU} at U ${plan.U}`);
    assert.deepEqual(feetStatesCheck(pair), []);
  }
});

test("step up: lead flat on the step in dorsiflexion, trailing on its toes in plantarflexion (R-FS8)", () => {
  const [lead, trail] = stepUpFeet(milo);
  assert.equal(lead.contact, "flat-on-step");
  assert.equal(lead.footPitchDeg, 0, "the lead foot draws flat on the step; dorsiflexion is the joint angle, not a pitch");
  assert.ok(lead.ankleDeg >= 10 && lead.ankleDeg <= 25);
  assert.equal(trail.contact, "toe");
  assert.ok(trail.ankleDeg >= -20 && trail.ankleDeg <= -10);
  assert.deepEqual(feetStatesCheck(stepUpFeet(milo)), []);
});

test("planted hook foot fails by name HOOK_FOOT", () => {
  const faults = feetStatesCheck(hookFootCycle(milo)).map((f) => f.fault);
  assert.ok(faults.includes("HOOK_FOOT"), faults.join(","));
});

test("planted flat cycle fails by name FLAT_CYCLE, and its phases fail ANKLE_PHASE and SOLE_CONTACT", () => {
  const findings = feetStatesCheck(flatCycle(milo));
  const faults = findings.map((f) => f.fault);
  assert.ok(faults.includes("FLAT_CYCLE"), faults.join(","));
  assert.ok(faults.includes("ANKLE_PHASE"), faults.join(","));
  assert.ok(faults.includes("SOLE_CONTACT"), faults.join(","));
});

test("merged sit feet fail by name SIT_FOOT_MERGE", () => {
  const faults = feetStatesCheck(mergedSitFeet(milo)).map((f) => f.fault);
  assert.ok(faults.includes("SIT_FOOT_MERGE"), faults.join(","));
});

test("a wrong ankle and a wrong contact each fail by name", () => {
  const bad = walkCycleFeet(milo).map((d) =>
    d.phase === "pre-swing" ? { ...d, ankleDeg: 0, contact: "flat", toeDirDeg: 0 } : d,
  );
  const faults = feetStatesCheck(bad).map((f) => f.fault);
  assert.ok(faults.includes("ANKLE_PHASE"), faults.join(","));
  assert.ok(faults.includes("SOLE_CONTACT"), faults.join(","));
});
