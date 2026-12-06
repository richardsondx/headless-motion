// Character factory tests (backlog item 3): three characters
// built from one-line specs only, distinct in every proportion
// and every palette colour, each passing the DV-1 to DV-4
// drawing checkers at its own plan, rendering in stand, walk,
// and sit, and keeping one identity hash across three scenes.
// Invalid specs fail by name. No character is defined anywhere
// except through these spec lines.
import test from "node:test";
import assert from "node:assert/strict";
import { FACTORY_SPECS } from "../../src/draw/factory-fixtures.mjs";
import {
  buildCharacter,
  buildCharacters,
  checkFactoryCharacter,
  parseSpec,
  renderFactoryCharacter,
} from "../../src/draw/factory.mjs";
import { checkBodyFamilies } from "../../src/draw/body-family-check.mjs";

const defs = buildCharacters(FACTORY_SPECS);
const PROPORTION_KEYS = ["headRatio", "trunkAspect", "limbToTrunk", "tailToTrunk", "muzzleLength"];
const PALETTE_KEYS = ["orange", "cream", "outline", "nose", "backpack"];

test("the weak-model run: 3 characters build from spec lines only", () => {
  assert.equal(defs.length, 3);
  assert.deepEqual(defs.map((d) => d.spec.name), ["pip", "bruno", "fern"]);
  for (const def of defs) {
    assert.match(def.identityHash, /^[0-9a-f]{64}$/);
    assert.equal(def.showCharacter.meta.id, def.spec.name);
    assert.equal(def.showCharacter.colours.fur, def.spec.fur);
  }
  // Building the same specs again gives the same hashes: the
  // factory is deterministic, no hidden state.
  const again = buildCharacters(FACTORY_SPECS);
  assert.deepEqual(again.map((d) => d.identityHash), defs.map((d) => d.identityHash));
});

test("the 3 characters share no proportions and no palette", () => {
  for (const key of PROPORTION_KEYS) {
    const values = defs.map((d) => d.plan[key]);
    assert.equal(new Set(values).size, 3, `${key} values ${values} are not pairwise distinct`);
  }
  for (const key of PALETTE_KEYS) {
    const values = defs.map((d) => d.palette[key]);
    assert.equal(new Set(values).size, 3, `palette ${key} values ${values} are not pairwise distinct`);
  }
  const hashes = defs.map((d) => d.identityHash);
  assert.equal(new Set(hashes).size, 3, "identity hashes must differ between characters");
});

test("each character passes the drawing checks (DV-1 to DV-4 at its own plan)", () => {
  for (const def of defs) {
    const res = checkFactoryCharacter(def);
    assert.deepEqual(res.findings, [], `${def.spec.name}: ${JSON.stringify(res.findings.slice(0, 3))}`);
    assert.equal(res.ok, true);
  }
  // And the shipping families still pass their own checker.
  assert.equal(checkBodyFamilies({ U: 128 }).ok, true);
});

test("each character renders in stand, walk, and sit without error", () => {
  for (const def of defs) {
    for (const pose of ["stand", "walk", "sit"]) {
      const out = renderFactoryCharacter(def, pose);
      assert.ok(out.svg.includes("<svg"), `${def.spec.name} ${pose} renders an svg`);
      assert.ok(out.svg.includes(def.palette.orange), `${def.spec.name} ${pose} draws in its own fur colour`);
      assert.ok(out.svg.includes(`data-identity="${def.identityHash}"`), `${def.spec.name} ${pose} carries its identity hash`);
      if (def.spec.clothing !== "none") {
        assert.ok(out.svg.includes(`data-clothing="${def.spec.clothing}"`), `${def.spec.name} ${pose} draws its clothing shape`);
      }
      if (def.markingsSpec.length) {
        assert.ok(out.svg.includes("data-marking="), `${def.spec.name} ${pose} draws its markings`);
      }
    }
    // The three poses are three different drawings.
    const svgs = ["stand", "walk", "sit"].map((p) => renderFactoryCharacter(def, p).svg);
    assert.equal(new Set(svgs).size, 3, `${def.spec.name} poses must differ`);
  }
});

test("identity hash is identical across 3 scenes and differs between characters", () => {
  // Three scenes: the same character at three placements, with
  // three different viewBoxes and poses. The hash stamped on
  // each rendered SVG must be the character's one hash.
  const scenes = [
    { pose: "stand", viewBox: "-220 -560 460 580" },
    { pose: "walk", viewBox: "-100 -560 460 580" },
    { pose: "sit", viewBox: "-340 -560 460 580" },
  ];
  for (const def of defs) {
    const stamped = scenes.map((s) => {
      const out = renderFactoryCharacter(def, s.pose, { viewBox: s.viewBox });
      const m = out.svg.match(/data-identity="([0-9a-f]{64})"/);
      assert.ok(m, `${def.spec.name} scene ${s.pose} stamps a hash`);
      return m[1];
    });
    assert.deepEqual(stamped, [def.identityHash, def.identityHash, def.identityHash]);
  }
});

test("invalid specs fail with named errors, never a silent clamp", () => {
  const base = FACTORY_SPECS[0];
  const swap = (from, to) => base.replace(from, to);
  // Out-of-band proportions and wrong ear for the family: the
  // DV-6 BODY_FAMILY error, by name.
  assert.throws(() => buildCharacter(swap("head=1.85", "head=1.95")), /BODY_FAMILY/);
  assert.throws(() => buildCharacter(swap("limb=0.25", "limb=0.40")), /BODY_FAMILY/);
  assert.throws(() => buildCharacter(swap("ear=triangle", "ear=round")), /BODY_FAMILY/);
  assert.throws(() => buildCharacter(swap("family=milo", "family=giant")), /BODY_FAMILY/);
  // Bad colours, clothing, age, markings: factory errors by name.
  assert.throws(() => buildCharacter(swap("fur=#2f6fd0", "fur=blue")), /FACTORY_PALETTE/);
  assert.throws(() => buildCharacter(swap("fur=#2f6fd0", "fur=#2f6fd")), /FACTORY_PALETTE/);
  assert.throws(() => buildCharacter(swap("clothing=vest", "clothing=tuxedo")), /FACTORY_CLOTHING/);
  assert.throws(() => buildCharacter(swap("age=young", "age=ancient")), /FACTORY_AGE/);
  assert.throws(() => buildCharacter(swap("markings=spots", "markings=plaid")), /FACTORY_MARKINGS/);
  // Malformed specs: missing key, unknown key, not a number,
  // duplicate name in a cast.
  assert.throws(() => buildCharacter(base.replace(" nose=#e88a7a", "")), /FACTORY_SPEC/);
  assert.throws(() => buildCharacter(`${base} wings=2`), /FACTORY_SPEC/);
  assert.throws(() => buildCharacter(swap("head=1.85", "head=tall")), /FACTORY_SPEC/);
  assert.throws(() => buildCharacters([base, base]), /FACTORY_SPEC/);
  assert.throws(() => parseSpec(""), /FACTORY_SPEC/);
  assert.throws(() => parseSpec("name=pip\nfamily=milo"), /FACTORY_SPEC/);
});
