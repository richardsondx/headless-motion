// P0 show-layer tests. Run: node --test tests/show/
// Covers: the three new schemas, the deterministic resolver, the
// character registry (usage + refuse-on-delete), and the state-only
// topology rule (episode override and scene-file rig).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { validateBible, validateCharacter, validateEpisode, validateShow } from "../../src/show/validate.mjs";
import { resolveShow, bundleDiffPaths, hashOf, canonicalStringify } from "../../src/show/resolver.mjs";
import { createRegistry, registerCharacter, recordEpisodeUsage, deleteCharacter, usageOf } from "../../src/show/registry.mjs";
import { validateScene } from "../../src/scene/validate.mjs";

const FX = new URL("./fixtures/", import.meta.url);
const load = (name) => JSON.parse(readFileSync(new URL(name, FX), "utf8"));
const fresh = () => ({
  bible: load("bible.json"),
  milo: load("character-milo.json"),
  nia: load("character-nia.json"),
  episode: load("episode.json"),
  scenesById: new Map([["scene-milo", load("scene-milo.json")], ["scene-nia", load("scene-nia.json")]]),
});
const show = (f) => validateShow({ bible: f.bible, characters: [f.milo, f.nia], episode: f.episode, scenesById: f.scenesById, validateSceneFn: validateScene });

test("fixtures validate: bible, both characters, episode, whole show", () => {
  const f = fresh();
  assert.deepEqual(validateBible(f.bible).errors, []);
  assert.deepEqual(validateCharacter(f.milo).errors, []);
  assert.deepEqual(validateCharacter(f.nia).errors, []);
  assert.deepEqual(validateEpisode(f.episode).errors, []);
  const r = show(f);
  assert.deepEqual(r.errors, [], JSON.stringify(r.errors));
});

test("resolver is deterministic: same inputs, same hash; key order does not matter", () => {
  const f = fresh();
  const a = resolveShow({ bible: f.bible, characters: [f.milo, f.nia], episode: f.episode, scenesById: f.scenesById });
  const b = resolveShow({ bible: f.bible, characters: [f.milo, f.nia], episode: f.episode, scenesById: f.scenesById });
  assert.equal(a.hash, b.hash);
  assert.equal(a.bundle.hash, a.hash);
  assert.match(a.hash, /^[0-9a-f]{64}$/);
  // Re-parse with keys reversed at the top level: canonical form must be identical.
  const shuffled = JSON.parse(canonicalStringify(Object.fromEntries(Object.entries(f.episode).reverse())));
  const c = resolveShow({ bible: f.bible, characters: [f.nia, f.milo], episode: shuffled, scenesById: f.scenesById });
  assert.equal(c.hash, a.hash, "character order and episode key order must not change the bundle hash");
});

test("registry: register, usage tracking, refuse-on-delete when in use, delete when free", () => {
  const f = fresh();
  const reg = createRegistry();
  assert.equal(registerCharacter(reg, f.milo).ok, true);
  assert.equal(registerCharacter(reg, f.nia).ok, true);
  assert.equal(registerCharacter(reg, f.milo).duplicate, true);
  assert.deepEqual(recordEpisodeUsage(reg, f.episode), { ok: true });
  assert.equal(usageOf(reg, "milo", "1.0.0").length, 1);
  assert.equal(usageOf(reg, "nia", "1.0.0").length, 1);
  const refused = deleteCharacter(reg, "milo", "1.0.0");
  assert.equal(refused.ok, false);
  assert.equal(refused.error.code, "CHARACTER_IN_USE");
  assert.match(refused.error.message, /ep01\/scene-milo\/milo-1/);
  // An unused release deletes cleanly.
  const unused = load("character-milo.json");
  unused.meta.version = "1.0.1";
  assert.equal(registerCharacter(reg, unused).ok, true);
  assert.equal(deleteCharacter(reg, "milo", "1.0.1").ok, true);
  // Same id@version with different content is refused: versions are immutable.
  const changed = load("character-milo.json");
  changed.meta.name = "Milo Renamed";
  assert.equal(registerCharacter(reg, changed).ok, false);
  assert.equal(registerCharacter(reg, changed).error.code, "CHARACTER_VERSION_IMMUTABLE");
});

test("topology in an episode cast override is TOPOLOGY_OVERRIDE at the offending path", () => {
  const f = fresh();
  f.episode.scenes[0].cast[0].override.boneLengths = { upperArm: 0.2 };
  const r = show(f);
  assert.equal(r.errors.length, 1, JSON.stringify(r.errors));
  assert.equal(r.errors[0].code, "TOPOLOGY_OVERRIDE");
  assert.equal(r.errors[0].path, "/scenes/0/cast/0/override/boneLengths");
});

test("state overrides are allowed: position, pose, expression, tint, costumeVariant", () => {
  const f = fresh();
  f.episode.scenes[0].cast[0].override.position = { x: 100, y: 200 };
  f.episode.scenes[0].cast[0].override.tint = "#ff0000";
  assert.deepEqual(show(f).errors, []);
});

test("bone length changed inside a scene file is TOPOLOGY_OVERRIDE at the rig field", () => {
  const f = fresh();
  f.scenesById.get("scene-milo").nodes.find((n) => n.id === "milo").rig.L1 = 70; // 70/400 = 0.175, milo upperArm is 0.13
  const r = show(f);
  assert.ok(r.errors.some((e) => e.code === "TOPOLOGY_OVERRIDE" && e.path === "/scenes/0/scene/nodes/2/rig/L1"), JSON.stringify(r.errors));
});

test("bone length changed in the character file updates all its scenes and only them", () => {
  const f = fresh();
  const before = resolveShow({ bible: f.bible, characters: [f.milo, f.nia], episode: f.episode, scenesById: f.scenesById });
  f.milo.rig.bones.find((b) => b.id === "upperArm").length = 0.14;
  const after = resolveShow({ bible: f.bible, characters: [f.milo, f.nia], episode: f.episode, scenesById: f.scenesById });
  assert.notEqual(after.hash, before.hash);
  const diff = bundleDiffPaths(before.bundle, after.bundle);
  assert.ok(diff.length > 0, "hash changed, so the diff must be non-empty");
  assert.ok(diff.every((p) => p.startsWith("/characters/") || p.startsWith("/scenes/0/") || p === "/hash"), `diff leaked outside milo: ${diff.join(", ")}`);
  assert.ok(diff.some((p) => p.startsWith("/scenes/0/")), "scene 1 (milo) must change");
  assert.ok(!diff.some((p) => p.startsWith("/scenes/1/")), `scene 2 (nia) must not change: ${diff.join(", ")}`);
  // The untouched scene is byte-identical in the bundle.
  assert.equal(canonicalStringify(before.bundle.scenes[1]), canonicalStringify(after.bundle.scenes[1]));
  // And the changed scene's topology snapshot is the new value.
  assert.equal(after.bundle.scenes[0].cast[0].rig.bones.find((b) => b.id === "upperArm").length, 0.14);
});

test("unknown override keys and unknown poses are errors, not silent passes", () => {
  const f = fresh();
  f.episode.scenes[0].cast[0].override.danceMove = "spin";
  assert.equal(show(f).errors[0].code, "UNKNOWN_FIELD");
  const g = fresh();
  g.episode.scenes[0].cast[0].override.pose = "backflip";
  assert.equal(show(g).errors[0].code, "MISSING_PART");
});

test("fps mismatch between bible and episode is an error", () => {
  const f = fresh();
  f.episode.meta.fps = 30;
  assert.ok(show(f).errors.some((e) => e.code === "FPS_MISMATCH"), JSON.stringify(show(f).errors));
});

test("character hash is stable and changes with the character", () => {
  const f = fresh();
  const h1 = hashOf(f.milo);
  f.milo.colours.fur = "#000000";
  assert.notEqual(hashOf(f.milo), h1);
});
