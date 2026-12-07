// integration-real-round5.test.mjs — Round 5 rework (Owner
// Correction 6): integration on the real character pipeline.
// The 3 factory characters plus Milo, rendered in the 6 poses
// by rig -> face -> renderCharacter (renderFactoryCharacter
// for the factory characters), graded by the render-reading
// checker: limb faults off the render layers, identity bar
// per pose.
import { test } from "node:test";
import assert from "node:assert/strict";
import { bodyPlan } from "../../src/draw/body-plan.mjs";
import {
  REAL_POSES,
  allRealRenders,
  bareRender,
  noFaceRender,
  realCharacters,
  renderRealPose,
  standAsSitRender,
} from "../../src/draw/integration-real.mjs";
import { checkRealCharacter, checkRealRender } from "../../src/draw/integration-real-check.mjs";

const characters = realCharacters();

test("the rework covers Milo plus the 3 factory characters, in the 6 named poses", () => {
  assert.deepEqual(characters.map((c) => c.name), ["milo", "pip", "bruno", "fern"]);
  assert.deepEqual([...REAL_POSES], ["stand", "walk", "sit", "reach", "carry", "wave"]);
});

test("every character in every pose passes the render checker with 0 findings", () => {
  for (const ch of characters) {
    assert.deepEqual(checkRealCharacter(ch), [], ch.name);
  }
});

test("the renders are the real characters: face, ears, tail, markings, clothing in the SVG", () => {
  for (const ch of characters) {
    for (const r of allRealRenders(ch)) {
      assert.ok(r.svg.includes(`data-character="${ch.name}"`), `${ch.name} ${r.pose} character stamp`);
      assert.equal((r.svg.match(/data-ear=/g) ?? []).length, 2, `${ch.name} ${r.pose} ears`);
      assert.ok(r.layers.some((l) => l.part === "tail"), `${ch.name} ${r.pose} tail`);
      assert.ok(r.layers.some((l) => l.part === "face" && l.count >= 7), `${ch.name} ${r.pose} face`);
      if (ch.identity.markings > 0) {
        assert.equal((r.svg.match(/data-marking=/g) ?? []).length, ch.identity.markings, `${ch.name} ${r.pose} markings`);
      }
      if (ch.identity.clothing) {
        assert.ok(r.svg.includes(`data-clothing="${ch.identity.clothing}"`), `${ch.name} ${r.pose} clothing`);
      }
    }
  }
});

test("held-out sizes pass every pose with 0 findings (Milo plan)", () => {
  for (const U of [96, 144, 160]) {
    const ch = { name: "milo", plan: bodyPlan(U), def: null, identity: { name: "milo", markings: 0, clothing: null } };
    assert.deepEqual(checkRealCharacter(ch), [], `U ${U}`);
  }
});

test("a render with no face fails IDENTITY and names the face", () => {
  const milo = characters[0];
  const findings = checkRealRender(noFaceRender(milo), milo.plan, milo.identity);
  assert.ok(findings.some((f) => f.fault === "IDENTITY" && /face/.test(f.detail)), JSON.stringify(findings));
});

test("a bare factory render fails IDENTITY for markings and clothing", () => {
  const fern = characters.find((c) => c.name === "fern");
  const findings = checkRealRender(bareRender(fern), fern.plan, fern.identity);
  assert.ok(findings.some((f) => f.fault === "IDENTITY" && /markings/.test(f.detail)), JSON.stringify(findings));
  assert.ok(findings.some((f) => f.fault === "IDENTITY" && /clothing/.test(f.detail)), JSON.stringify(findings));
});

test("a stand render graded as a sit fails KNEE_BEND by name", () => {
  const milo = characters[0];
  const findings = checkRealRender(standAsSitRender(milo), milo.plan, milo.identity);
  assert.ok(findings.some((f) => f.fault === "KNEE_BEND"), JSON.stringify(findings));
});

test("an unknown pose fails by name", () => {
  assert.throws(() => renderRealPose(characters[0], "jump"), /INTEGRATION_REAL_POSE/);
});
