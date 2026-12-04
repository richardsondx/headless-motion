// tests/character/wiring.test.mjs — FIRST-PR remainder: the three
// engine readers of the character format now read v2.
//   1. src/rig/expand.mjs: character2ToRig + expandCharacter2 turn a
//      v2 file into rig tracks, with paired-limb chain composition.
//   2. src/show/resolver.mjs: resolveShow resolves a v2 cast (anchors
//      carried, no visemes/assets crash), and a v2 bone change reaches
//      that character's scenes and no other character's.
//   3. src/renderer/character-loader.mjs: a v2 character drives the
//      scene arm rig from its RIGHT arm (the converter's remap target),
//      every paired limb is recorded in px, and a left-arm bone change
//      shows in the report without touching the scene rig or the
//      other character.
// V1 behaviour is pinned by the existing suites (tests/rig,
// tests/show, tests/loader); these tests only add the v2 paths.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { character2ToRig, expandCharacter2, expandRig, KEYFRAMES_VERSION } from "../../src/rig/expand.mjs";
import { validateRig } from "../../src/rig/validate.mjs";
import { convertCharacter1to2 } from "../../src/character/convert.mjs";
import { resolveShow, canonicalStringify } from "../../src/show/resolver.mjs";
import { resolveCharacterNodes } from "../../src/renderer/character-loader.mjs";

const load = (rel) => JSON.parse(readFileSync(new URL(rel, import.meta.url), "utf8"));
const tallo = load("./fixtures/character-tallo.json");
const podo = load("./fixtures/character-podo.json");
const milo1 = load("../show/fixtures/character-milo.json");
const bible = load("../show/fixtures/bible.json");
const sceneMilo = load("../show/fixtures/scene-milo.json");
const sceneNia = load("../show/fixtures/scene-nia.json");

// --- 1. rig expansion -------------------------------------------------------

const boneScene = (doc) => ({
  schema: "hme.scene/1.0",
  meta: { id: "v2-expand-test", fps: 24, width: 1920, height: 1080, duration: 120, seed: 1, register: "dark" },
  fonts: [{ family: "Montserrat", weight: 700, src: "fonts/Montserrat-Bold.ttf" }],
  palette: { ground: "#101820", ink: "#f4f1ea", accent: { color: "#e8a33d", source: 0 } },
  nodes: doc.rig.bones.map((b, i) => ({
    id: b.id, type: "shape", parent: null, z: i + 1,
    box: { x: 100, y: 100, w: 60, h: 40 },
    props: { kind: "rect", fill: "ink" },
  })),
  timeline: [],
  events: [],
});
const track = (scene, node, prop) => scene.timeline.find((t) => t.node === node && t.prop === prop);

test("expand: character2ToRig builds a valid hme.rig/1.0 rig from every v2 fixture", () => {
  for (const doc of [tallo, podo, convertCharacter1to2(milo1).doc]) {
    const rig = character2ToRig(doc);
    assert.deepEqual(validateRig(rig).errors, [], doc.meta.id);
    assert.equal(rig.parts.length, 13);
    assert.equal(rig.joints.length, 13);
    assert.equal(rig.character.id, doc.meta.id);
  }
  // Joint layout is the documented rest layout, checked on Tallo:
  // leg 0.37 x 400 = 148, so the pelvis joint stands at y 252; the
  // spine stack (24 + 44 + 44) puts the spine top at y 140, and the
  // right shoulder sits 30 px right of centre: (130, 140).
  const rig = character2ToRig(tallo);
  const joint = rig.joints.find((j) => j.id === "upperArmR-joint");
  assert.deepEqual(joint.pivot, { x: 130, y: 140 });
  assert.equal(joint.parent, "spineUpper-joint");
});

test("expand: a bad v2 file is refused with the v2 named error, not half-converted", () => {
  const bad = structuredClone(tallo);
  bad.rig.bones = bad.rig.bones.filter((b) => b.id !== "forearmL");
  assert.throws(() => character2ToRig(bad), /CHARACTER2:/);
  assert.throws(() => character2ToRig(milo1), /CHARACTER2: SCHEMA_VERSION/);
});

test("expand: the wave pose composes the paired-arm chain (shoulder -60, forearm total -40)", () => {
  const { scene: out, summary } = expandCharacter2(tallo, [{ frame: 10, pose: "wave" }], boneScene(tallo));
  assert.equal(summary.posesApplied, 1);
  assert.deepEqual(track(out, "upperArmR", "transform.rotation").keys, [{ f: 10, v: -60 }]);
  // The forearm rides its parent: -60 (upper arm) + 20 (its own pose
  // state) = -40 total, the parent-chain rule from expandRig.
  assert.deepEqual(track(out, "forearmR", "transform.rotation").keys, [{ f: 10, v: -40 }]);
  // The left arm is not in the wave pose: no rotation track for it.
  assert.equal(track(out, "upperArmL", "transform.rotation"), undefined);
  // Same result through the two-step route (rig + explicit keyframes).
  const rig = character2ToRig(tallo);
  const twoStep = expandRig(rig, { schema: KEYFRAMES_VERSION, rig: rig.meta.id, keys: [{ frame: 10, pose: "wave" }] }, boneScene(tallo));
  assert.equal(canonicalStringify(twoStep.scene), canonicalStringify(out));
});

test("expand: point-left moves only the left arm", () => {
  const { scene: out } = expandCharacter2(tallo, [{ frame: 0, pose: "point-left" }], boneScene(tallo));
  assert.deepEqual(track(out, "upperArmL", "transform.rotation").keys, [{ f: 0, v: -80 }]);
  assert.equal(track(out, "upperArmR", "transform.rotation"), undefined);
});

// --- 2. episode resolver ----------------------------------------------------

const v2Episode = () => ({
  schema: "hme.episode/1.0",
  meta: { id: "ep-v2", title: "V2 wiring episode", bibleId: bible.meta.id, fps: 24 },
  characters: [
    { characterId: "tallo", version: "2.0.0" },
    { characterId: "podo", version: "2.0.0" },
  ],
  scenes: [
    { id: "s1", sceneId: "scene-milo", file: "scene-milo.json", transition: { type: "cut", durationFrames: 0 },
      cast: [{ characterId: "tallo", version: "2.0.0", instanceId: "tallo-1", node: "milo", override: { pose: "wave", expression: "happy" } }] },
    { id: "s2", sceneId: "scene-nia", file: "scene-nia.json", transition: { type: "cut", durationFrames: 0 },
      cast: [{ characterId: "podo", version: "2.0.0", instanceId: "podo-1", node: "nia" }] },
  ],
});
const scenesById = () => new Map([["scene-milo", structuredClone(sceneMilo)], ["scene-nia", structuredClone(sceneNia)]]);
const resolveV2 = (chars) => resolveShow({ bible, characters: chars, episode: v2Episode(), scenesById: scenesById() }).bundle;

test("resolver: a v2 cast resolves, anchors carried, defaults from the v2 file", () => {
  const bundle = resolveV2([structuredClone(tallo), structuredClone(podo)]);
  const castT = bundle.scenes[0].cast[0];
  assert.equal(castT.characterRef, "tallo@2.0.0");
  assert.equal(castT.rig.bones.length, 13);
  assert.deepEqual(castT.visemes, []);
  assert.deepEqual(castT.assets, []);
  assert.deepEqual(castT.anchors.map((a) => a.id), ["handL", "handR", "footL", "footR"]);
  assert.equal(castT.state.pose, "wave");
  assert.equal(castT.state.expression, "happy");
  const castP = bundle.scenes[1].cast[0];
  assert.equal(castP.state.pose, "idle", "default pose is the v2 file's first pose");
  assert.equal(castP.state.expression, "neutral", "default expression is the v2 file's first expression");
});

test("resolver: a v2 bone change reaches that character's scenes and no other", () => {
  const before = resolveV2([structuredClone(tallo), structuredClone(podo)]);
  const changed = structuredClone(tallo);
  changed.rig.bones.find((b) => b.id === "upperLegL").length = 0.3;
  const after = resolveV2([changed, structuredClone(podo)]);
  assert.notEqual(after.hash, before.hash);
  assert.equal(
    after.scenes[0].cast[0].rig.bones.find((b) => b.id === "upperLegL").length, 0.3,
  );
  assert.equal(canonicalStringify(after.scenes[1]), canonicalStringify(before.scenes[1]), "podo's scene is byte-identical");
  assert.equal(
    after.characters.find((c) => c.meta.id === "podo").characterHash,
    before.characters.find((c) => c.meta.id === "podo").characterHash,
  );
});

// --- 3. renderer character loader -------------------------------------------

const v2Cast = [{ characterId: "tallo", version: "2.0.0", instanceId: "tallo-1", node: "milo" }];
const miloNode = (scene) => scene.nodes.find((n) => n.id === "milo");

test("loader: a v2 character drives the scene arm from its right arm, all limbs recorded", () => {
  const { scene, applied, report } = resolveCharacterNodes(structuredClone(sceneMilo), {
    characters: [structuredClone(tallo), structuredClone(podo)],
    cast: v2Cast,
  });
  // Tallo upperArmR 0.17 x figureHeight 400 = 68; forearmR 0.16 x 400 = 64.
  assert.equal(miloNode(scene).rig.L1, 68);
  assert.equal(miloNode(scene).rig.L2, 64);
  assert.equal(applied[0].bones.upperArmR.px, 68);
  assert.equal(applied[0].bones.forearmR.px, 64);
  assert.equal(applied[0].limbs.upperArmL.px, 68);
  assert.equal(applied[0].limbs.upperLegL.px, 76, "0.19 x 400");
  assert.equal(applied[0].limbs.lowerLegR.px, 72, "0.18 x 400");
  assert.deepEqual(applied[0].unmappedBones, ["pelvis", "spineLower", "spineUpper", "neck", "head"]);
  assert.equal(report.overrides.length, 2, "the scene's v1-sized L1/L2 are recorded as overrides, not mixed");
});

test("loader: a left-arm bone change shows in the v2 report and touches nothing else", () => {
  const before = resolveCharacterNodes(structuredClone(sceneMilo), { characters: [structuredClone(tallo)], cast: v2Cast });
  const changed = structuredClone(tallo);
  changed.rig.bones.find((b) => b.id === "upperArmL").length = 0.2;
  const after = resolveCharacterNodes(structuredClone(sceneMilo), { characters: [changed], cast: v2Cast });
  assert.equal(after.applied[0].limbs.upperArmL.px, 80, "0.2 x 400");
  assert.equal(before.applied[0].limbs.upperArmL.px, 68);
  assert.equal(canonicalStringify(after.scene), canonicalStringify(before.scene), "the scene rig is driven by the right arm only");
});
