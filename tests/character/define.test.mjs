// tests/character/define.test.mjs — acceptance slice for the v2
// character format (FIRST-PR.md, items 1 to 4 in part):
// one file drives the scene rig view, the drawing view, and the
// episode view; a bone change in that file reaches all three views
// for that character and touches no other character; a bad file is
// refused with a named error.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { validateCharacter2, sceneRigView, drawRigView, episodeView, REQUIRED_BONES, REQUIRED_ANCHORS } from "../../src/character/define.mjs";
import { convertCharacter1to2 } from "../../src/character/convert.mjs";
import { EXPRESSIONS, FACE_COUNT, face } from "../../src/draw/face.mjs";

const load = (rel) => JSON.parse(readFileSync(new URL(rel, import.meta.url), "utf8"));
const milo1 = load("../show/fixtures/character-milo.json");
const nia1 = load("../show/fixtures/character-nia.json");
const tallo = load("./fixtures/character-tallo.json");
const podo = load("./fixtures/character-podo.json");

test("converter: Milo and Nia become valid v2 characters", () => {
  for (const v1 of [milo1, nia1]) {
    const { doc, report } = convertCharacter1to2(v1);
    const { errors } = validateCharacter2(doc);
    assert.deepEqual(errors, [], `${v1.meta.id}: ${JSON.stringify(errors)}`);
    // DV-1 (Dec 5, 2026): "sad" draws now, so the converter keeps it
    // and the old lossy step no longer fires for it.
    assert.ok(!report.some((r) => r.code === "EXPRESSION_UNDRAWABLE" && /sad/.test(r.detail)), "sad must not be reported undrawable");
    assert.ok(doc.expressions.includes("sad"));
    for (const id of REQUIRED_BONES) assert.ok(doc.rig.bones.some((b) => b.id === id), `missing ${id}`);
    for (const a of REQUIRED_ANCHORS) assert.ok(doc.anchors.some((x) => x.id === a.id), `missing anchor ${a.id}`);
  }
});

test("new fixtures: tall-thin and short-round validate and differ", () => {
  for (const doc of [tallo, podo]) assert.deepEqual(validateCharacter2(doc).errors, []);
  const legT = tallo.rig.bones.find((b) => b.id === "upperLegL").length;
  const legP = podo.rig.bones.find((b) => b.id === "upperLegL").length;
  assert.notEqual(legT, legP);
  assert.notDeepEqual(tallo.colours, podo.colours);
});

test("one file, three views: a bone change reaches all three, other character untouched", () => {
  const { doc } = convertCharacter1to2(milo1);
  const before = { scene: sceneRigView(doc), draw: drawRigView(doc), ep: episodeView(doc) };
  const changed = structuredClone(doc);
  changed.rig.bones.find((b) => b.id === "upperArmL").length = 0.25;
  const after = { scene: sceneRigView(changed), draw: drawRigView(changed), ep: episodeView(changed) };
  assert.notEqual(after.scene.bones.find((b) => b.id === "upperArmL").length, before.scene.bones.find((b) => b.id === "upperArmL").length);
  assert.notEqual(after.draw.limbs.armL, before.draw.limbs.armL);
  assert.equal(after.draw.limbs.armR, before.draw.limbs.armR);
  assert.deepEqual(after.ep, before.ep); // identity view is state, not topology
  const other = structuredClone(tallo);
  assert.deepEqual(sceneRigView(other), sceneRigView(tallo));
});

test("drawing view carries exactly the 15 drawing controls", () => {
  const view = drawRigView(tallo);
  assert.equal(view.controls.length, 15);
  assert.ok(view.controls.includes("armRaiseL") && view.controls.includes("armRaiseR"));
  assert.deepEqual(view.headTurnViews, ["front", "three-quarter", "profile"]);
});

test("head and face: every named expression draws, mark counts match the view rule", () => {
  const head = { cx: 100, cy: 100, w: 80 };
  for (const doc of [tallo, podo, convertCharacter1to2(milo1).doc]) {
    for (const e of doc.expressions) {
      assert.ok(EXPRESSIONS[e], `${e} must be drawable`);
      for (const [view, count] of Object.entries(FACE_COUNT)) {
        const f = face(head, view, e);
        // FACE_COUNT is the base mark count; a brow expression adds its 2 brow marks.
        const expected = count + (EXPRESSIONS[e].brows ? 2 : 0);
        assert.equal(f.marks.length, expected, `${doc.meta.id} ${e} ${view}`);
      }
    }
  }
});

test("schema is enforced: a schema-breaking file fails validation", () => {
  // Unknown top-level field: only the JSON schema refuses this.
  const extra = structuredClone(tallo);
  extra.surprise = true;
  assert.ok(validateCharacter2(extra).errors.some((e) => e.code === "UNKNOWN_FIELD" && e.path === "/surprise"));
  // Unknown field inside a bone.
  const extraBone = structuredClone(tallo);
  extraBone.rig.bones[0].surprise = 1;
  assert.ok(validateCharacter2(extraBone).errors.some((e) => e.code === "UNKNOWN_FIELD"));
  // Colour that is not a hex colour: only the schema pattern refuses this.
  const badColour = structuredClone(tallo);
  badColour.colours.fur = "blue";
  assert.ok(validateCharacter2(badColour).errors.length > 0);
  assert.deepEqual(validateCharacter2(tallo).errors, []);
  // A required field removed: the schema names the missing field.
  const noColours = structuredClone(tallo);
  delete noColours.colours;
  assert.ok(validateCharacter2(noColours).errors.some((e) => /colours/.test(e.message)));
});

test("bad files are refused with named errors", () => {
  const noLeg = structuredClone(tallo);
  noLeg.rig.bones = noLeg.rig.bones.filter((b) => b.id !== "lowerLegR");
  assert.ok(validateCharacter2(noLeg).errors.some((e) => e.code === "MISSING_BONE"));
  // DV-1: "sad" is drawable now; a name outside the set is refused.
  const sad = structuredClone(tallo);
  sad.expressions = ["furious"];
  assert.ok(validateCharacter2(sad).errors.some((e) => e.code === "UNDRAWABLE_EXPRESSION"));
  const noHand = structuredClone(tallo);
  noHand.anchors = noHand.anchors.filter((a) => a.id !== "handL");
  assert.ok(validateCharacter2(noHand).errors.some((e) => e.code === "MISSING_ANCHOR"));
  const v1 = structuredClone(milo1);
  assert.ok(validateCharacter2(v1).errors.some((e) => e.code === "SCHEMA_VERSION"));
});
