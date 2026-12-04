// Gap 1 character-loader tests. Run: node --test tests/loader/
// Proves: (1) the loader resolves milo@1.0.0 from the P0 fixtures and
// applies its bone lengths to the scene node; (2) a character-file
// bone change (0.13 -> 0.14) changes the resolved render input for
// that character only; (3) a scene topology override is overridden
// from the character and recorded (the loader ADOPTS character
// topology; see the loader header for why fail-on-mismatch would
// keep the gap open).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { resolveCharacterNodes, loadCharactersForScene, findCharacter } from "../../src/renderer/character-loader.mjs";
import { compileScene } from "../../src/renderer/compile.mjs";
import { resolveShow, canonicalStringify } from "../../src/show/resolver.mjs";
import { createRegistry, registerCharacter } from "../../src/show/registry.mjs";

const FX = new URL("../show/fixtures/", import.meta.url);
// compileScene resolves font/image paths against the scene dir; the
// show fixture's font (fonts/Montserrat-Bold.ttf) lives in
// tests/fixtures, so that is the compile sceneDir here.
const SHOW_FX_DIR = dirname(fileURLToPath(new URL("../fixtures/scene-min.json", import.meta.url)));
const load = (name) => JSON.parse(readFileSync(new URL(name, FX), "utf8"));
const fresh = () => ({
  bible: load("bible.json"),
  milo: load("character-milo.json"),
  nia: load("character-nia.json"),
  episode: load("episode.json"),
  scenesById: new Map([["scene-milo", load("scene-milo.json")], ["scene-nia", load("scene-nia.json")]]),
});
const bundleOf = (f) => resolveShow({ bible: f.bible, characters: [f.milo, f.nia], episode: f.episode, scenesById: f.scenesById }).bundle;
const miloNode = (scene) => scene.nodes.find((n) => n.id === "milo");
const niaNode = (scene) => scene.nodes.find((n) => n.id === "nia");
const miloCast = (f) => [{ characterId: "milo", version: "1.0.0", instanceId: "milo-1", node: "milo", override: f.episode.scenes[0].cast[0].override }];

test("(1) loader resolves milo@1.0.0 and applies its bone lengths to the scene node", () => {
  const f = fresh();
  const { scene, applied, report } = resolveCharacterNodes(f.scenesById.get("scene-milo"), { characters: [f.milo, f.nia], cast: miloCast(f) });
  assert.equal(miloNode(scene).rig.L1, 52, "upperArm 0.13 x figureHeight 400");
  assert.equal(miloNode(scene).rig.L2, 48, "forearm 0.12 x figureHeight 400");
  assert.equal(applied.length, 1);
  assert.equal(applied[0].characterRef, "milo@1.0.0");
  assert.match(applied[0].characterHash, /^[0-9a-f]{64}$/);
  assert.equal(applied[0].bones.upperArm.px, 52);
  assert.equal(applied[0].bones.forearm.px, 48);
  assert.deepEqual(applied[0].stateOverrideKeys, ["costumeVariant", "expression", "pose", "position"]);
  // Non-arm bones have no scene-rig counterpart: recorded, not dropped silently.
  assert.deepEqual(applied[0].unmappedBones, ["torso", "head", "upperLeg", "lowerLeg"]);
  assert.equal(applied[0].rigSnapshot.bones.find((b) => b.id === "upperArm").length, 0.13);
  assert.equal(report.schema, "hme.character-loader/1.0");
  // Staging fields survive untouched; the input scene is never mutated.
  assert.deepEqual(miloNode(scene).rig.shoulder, [1000, 600]);
  assert.equal(miloNode(scene).rig.role, "upper");
  assert.equal(miloNode(f.scenesById.get("scene-milo")).rig.L1, 52);
  // The resolved scene is still valid hme.scene/1.0 shape: no loader fields added to nodes.
  assert.deepEqual(Object.keys(miloNode(scene)).sort(), ["box", "id", "parent", "props", "rig", "type", "z"]);
});

test("(1) missing rig fields are filled from the character, not treated as a mismatch", () => {
  const f = fresh();
  const scene = f.scenesById.get("scene-milo");
  delete miloNode(scene).rig.L1;
  delete miloNode(scene).rig.L2;
  const { scene: out, applied } = resolveCharacterNodes(scene, { characters: [f.milo], cast: miloCast(f) });
  assert.equal(miloNode(out).rig.L1, 52);
  assert.equal(miloNode(out).rig.L2, 48);
  assert.equal(applied[0].bones.upperArm.filled, true);
  assert.equal(applied[0].bones.upperArm.scenePxBefore, null);
});

test("(1) bundle entry point: loadCharactersForScene resolves the P0 bundle's milo scene", () => {
  const f = fresh();
  const out = loadCharactersForScene(bundleOf(f), "s1");
  assert.equal(miloNode(out.scene).rig.L1, 52);
  assert.equal(out.bundleHash, bundleOf(f).hash);
  assert.equal(out.report.sceneId, "scene-milo");
  // Scene matched by scene meta.id when no id is passed.
  const out2 = loadCharactersForScene(bundleOf(f), undefined, f.scenesById.get("scene-milo"));
  assert.equal(miloNode(out2.scene).rig.L1, 52);
});

test("(2) character bone change 0.13 -> 0.14 changes the resolved render input for milo only", () => {
  const f = fresh();
  const before = bundleOf(f);
  const beforeMilo = loadCharactersForScene(before, "s1");
  const beforeNia = loadCharactersForScene(before, "s2");
  f.milo.rig.bones.find((b) => b.id === "upperArm").length = 0.14;
  const after = bundleOf(f);
  const afterMilo = loadCharactersForScene(after, "s1");
  const afterNia = loadCharactersForScene(after, "s2");
  assert.equal(miloNode(beforeMilo.scene).rig.L1, 52);
  assert.equal(miloNode(afterMilo.scene).rig.L1, 56, "0.14 x 400");
  assert.equal(miloNode(afterMilo.scene).rig.L2, 48, "forearm untouched");
  assert.equal(canonicalStringify(beforeNia.scene), canonicalStringify(afterNia.scene), "nia's resolved scene is byte-identical");
  assert.equal(niaNode(afterNia.scene).rig.L1, 56, "nia upperArm was already 0.14; unchanged, not confused with milo");
  // And the compiled page — the actual render input — changes for milo only.
  const htmlBefore = compileScene(f.scenesById.get("scene-milo"), SHOW_FX_DIR, { bundle: before }).html;
  const f2 = fresh();
  f2.milo.rig.bones.find((b) => b.id === "upperArm").length = 0.14;
  const htmlAfter = compileScene(f2.scenesById.get("scene-milo"), SHOW_FX_DIR, { bundle: bundleOf(f2) }).html;
  assert.notEqual(htmlAfter, htmlBefore);
  assert.match(htmlAfter, /"L1":56/);
  assert.match(htmlAfter, /window\.__hmeCharacters=/);
  assert.match(htmlAfter, /milo@1\.0\.0/);
  const niaBefore = compileScene(f.scenesById.get("scene-nia"), SHOW_FX_DIR, { bundle: before }).html;
  const niaAfter = compileScene(f2.scenesById.get("scene-nia"), SHOW_FX_DIR, { bundle: bundleOf(f2) }).html;
  assert.equal(niaAfter, niaBefore, "nia's compiled page is byte-identical after a milo-only change");
});

test("(2) compileScene without loader options is byte-identical to before the change", () => {
  const f = fresh();
  const scene = f.scenesById.get("scene-milo");
  const a = compileScene(scene, SHOW_FX_DIR);
  const b = compileScene(scene, SHOW_FX_DIR);
  assert.deepEqual(a.errors, []);
  assert.equal(a.html, b.html);
  assert.equal(a.characters, null);
  // With a matching loader, the only HTML difference is the embedded report script.
  const c = compileScene(scene, SHOW_FX_DIR, { bundle: bundleOf(f) });
  assert.deepEqual(c.errors, []);
  assert.equal(c.characters.applied[0].characterRef, "milo@1.0.0");
  assert.equal(c.html.replace(/<script>window\.__hmeCharacters=.*?<\/script>/, ""), a.html);
});

test("(3) a scene topology override is overridden from the character and recorded, never mixed", () => {
  const f = fresh();
  const scene = f.scenesById.get("scene-milo");
  miloNode(scene).rig.L1 = 70; // 70/400 = 0.175, milo upperArm is 0.13
  const { scene: out, applied, report } = resolveCharacterNodes(scene, { characters: [f.milo], cast: miloCast(f) });
  // The render-effective value is the character's, not the scene's.
  assert.equal(miloNode(out).rig.L1, 52);
  assert.equal(applied[0].bones.upperArm.scenePxBefore, 70);
  assert.equal(applied[0].bones.upperArm.overridden, true);
  assert.equal(report.overrides.length, 1);
  assert.deepEqual(report.overrides[0], { instanceId: "milo-1", node: "milo", characterRef: "milo@1.0.0", field: "L1", bone: "upperArm", scenePxBefore: 70, characterPx: 52 });
  // The forearm field is checked too, and compile succeeds with the character value in the page.
  const g = fresh();
  miloNode(g.scenesById.get("scene-milo")).rig.L2 = 60; // 0.15 vs forearm 0.12
  const compiled = compileScene(g.scenesById.get("scene-milo"), SHOW_FX_DIR, { characters: [g.milo], cast: miloCast(g) });
  assert.deepEqual(compiled.errors, []);
  assert.equal(compiled.characters.overrides.length, 1);
  assert.equal(compiled.characters.overrides[0].field, "L2");
  assert.match(compiled.html, /"L2":48/);
  assert.doesNotMatch(compiled.html, /"L2":60/);
  // A within-tolerance value (52.2 px = 0.1305) is normalised to the character value, not recorded as an override.
  const h = fresh();
  miloNode(h.scenesById.get("scene-milo")).rig.L1 = 52.2;
  const norm = resolveCharacterNodes(h.scenesById.get("scene-milo"), { characters: [h.milo], cast: miloCast(h) });
  assert.equal(miloNode(norm.scene).rig.L1, 52);
  assert.equal(norm.applied[0].bones.upperArm.overridden, false);
  assert.deepEqual(norm.report.overrides, []);
});

test("unknown character, ambiguous version, and registry hash mismatch are named errors", () => {
  const f = fresh();
  assert.throws(() => findCharacter([f.milo], "zoe@1.0.0"), (e) => e.code === "CHARACTER_NOT_FOUND");
  assert.throws(() => findCharacter([f.milo], "milo@9.9.9"), (e) => e.code === "CHARACTER_NOT_FOUND");
  const v2 = load("character-milo.json");
  v2.meta.version = "1.0.1";
  assert.throws(() => findCharacter([f.milo, v2], "milo"), (e) => e.code === "CHARACTER_VERSION_AMBIGUOUS");
  // Registry: registered release verifies; same id@version with different content fails the hash check.
  const reg = createRegistry();
  assert.equal(registerCharacter(reg, f.milo).ok, true);
  assert.doesNotThrow(() => resolveCharacterNodes(f.scenesById.get("scene-milo"), { characters: [f.milo], cast: miloCast(f), registry: reg }));
  const changed = load("character-milo.json");
  changed.colours.fur = "#000000";
  assert.throws(
    () => resolveCharacterNodes(f.scenesById.get("scene-milo"), { characters: [changed], cast: miloCast(f), registry: reg }),
    (e) => e.code === "CHARACTER_HASH_MISMATCH",
  );
});

test("unrigged node is skipped and recorded, not invented; other nodes still resolve", () => {
  const f = fresh();
  const scene = f.scenesById.get("scene-milo");
  delete miloNode(scene).rig;
  const { scene: out, applied, report } = resolveCharacterNodes(scene, { characters: [f.milo], cast: miloCast(f) });
  assert.equal(applied.length, 0);
  assert.equal(report.skipped.length, 1);
  assert.equal(report.skipped[0].reason, "NO_SCENE_RIG");
  assert.equal(report.skipped[0].characterRef, "milo@1.0.0");
  assert.equal(miloNode(out).rig, undefined);
  // No cast at all (standalone scene): no-op, scene cloned unchanged.
  const plain = resolveCharacterNodes(scene, { characters: [f.milo] });
  assert.deepEqual(plain.applied, []);
  assert.equal(canonicalStringify(plain.scene), canonicalStringify(scene));
});

test("loader does not apply state: node box and position are untouched by the loader", () => {
  const f = fresh();
  const before = canonicalStringify(f.scenesById.get("scene-milo"));
  const { scene } = resolveCharacterNodes(f.scenesById.get("scene-milo"), { characters: [f.milo], cast: miloCast(f) });
  assert.deepEqual(miloNode(scene).box, { h: 400, w: 200, x: 900, y: 500 });
  assert.equal(canonicalStringify(JSON.parse(before).nodes.filter((n) => n.id !== "milo")), canonicalStringify(scene.nodes.filter((n) => n.id !== "milo")));
});
