// integration-round5.test.mjs — Round 5: integration and
// judgement. The 3 factory characters plus Milo, in 6 poses
// each, graded by every limb checker from Rounds 1 to 4.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { bodyPlan } from "../../src/draw/body-plan.mjs";
import {
  INTEGRATION_POSES,
  allPoseAssemblies,
  discCarryAssembly,
  hookWalkAssembly,
  integrationCharacters,
  poseAssembly,
} from "../../src/draw/integration.mjs";
import { integrationCheck, integrationCheckAll, silhouetteProfiles } from "../../src/draw/integration-check.mjs";

const characters = integrationCharacters();

test("the round covers Milo plus the 3 factory characters, in the 6 named poses", () => {
  assert.deepEqual(characters.map((c) => c.name), ["milo", "pip", "bruno", "fern"]);
  assert.deepEqual([...INTEGRATION_POSES], ["stand", "walk", "sit", "reach", "carry", "wave"]);
});

test("every character in every pose passes every limb checker with 0 findings", () => {
  for (const ch of characters) {
    assert.deepEqual(integrationCheckAll(allPoseAssemblies(ch.plan), ch.plan), [], ch.name);
  }
});

test("findings keep the fault names and round tags of Rounds 1 to 4", () => {
  const milo = characters[0];
  const hook = integrationCheck(hookWalkAssembly(milo.plan), milo.plan);
  assert.ok(hook.some((f) => f.fault === "HOOK_FOOT" && f.round === 1 && f.pose === "walk"));
  const disc = integrationCheck(discCarryAssembly(milo.plan), milo.plan);
  assert.ok(disc.some((f) => f.fault === "DISC_HAND" && f.round === 3 && f.pose === "carry"));
  assert.ok(disc.some((f) => f.fault === "WRAP_CROSSINGS" && f.round === 3));
});

test("held-out sizes pass every pose with 0 findings", () => {
  for (const U of [96, 144, 160]) {
    const plan = bodyPlan(U);
    assert.deepEqual(integrationCheckAll(allPoseAssemblies(plan), plan), [], `U ${U}`);
  }
});

test("an unknown pose fails by name", () => {
  assert.throws(() => poseAssembly(characters[0].plan, "jump"), /INTEGRATION_POSE/);
});

test("the silhouette record matches a fresh recomputation, all 24 rows", () => {
  const rows = JSON.parse(readFileSync(new URL("../../refs/integration/silhouette.json", import.meta.url), "utf8"));
  assert.equal(rows.length, 24);
  const fresh = [];
  for (const ch of characters) {
    for ( const s of silhouetteProfiles(allPoseAssemblies(ch.plan), ch.plan)) {
      fresh.push({ character: ch.name, ...s });
    }
  }
  assert.deepEqual(rows, fresh);
});

test("the family ordering survives integration: bruno narrowest, fern widest, in every pose", () => {
  const byPose = new Map();
  for (const ch of characters) {
    for (const s of silhouetteProfiles(allPoseAssemblies(ch.plan), ch.plan)) {
      if (!byPose.has(s.pose)) byPose.set(s.pose, {});
      byPose.get(s.pose)[ch.name] = s.widthU;
    }
  }
  for (const [pose, w] of byPose) {
    assert.ok(w.bruno < w.milo && w.milo < w.fern, `${pose}: bruno ${w.bruno} < milo ${w.milo} < fern ${w.fern}`);
  }
});
