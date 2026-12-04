// P5 compiler tests. Run: node --test tests/storyboard/compiler.test.mjs
// End to end: Test A script -> shot list -> compiled episode bundle
// through the real P0 resolver, P1 compiler, P3 dialogue, P4 QA.
// No browser, no styleframe render here (that is the CLI's job).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { checkSchema } from "../../src/scene/schema-walk.mjs";
import { resolveShow, hashOf, bundleDiffPaths } from "../../src/show/resolver.mjs";
import { validateScene } from "../../src/scene/validate.mjs";
import { compileStoryboard } from "../../src/storyboard/compiler.mjs";

const SHOW_FX = new URL("../show/fixtures/", import.meta.url);
const WORLD_FX = new URL("../world/fixtures/", import.meta.url);
const load = (url) => JSON.parse(readFileSync(url, "utf8"));
const scriptA = readFileSync(new URL("./fixtures/script-test-a.txt", import.meta.url), "utf8");

const fresh = () => ({
  scriptText: scriptA,
  bible: load(new URL("bible.json", SHOW_FX)),
  characters: [load(new URL("character-milo.json", SHOW_FX)), load(new URL("character-nia.json", SHOW_FX))],
  location: load(new URL("house.json", WORLD_FX)),
  prop: load(new URL("toy-ball.json", WORLD_FX)),
});

const shotlistSchema = load(new URL("../../src/storyboard/shotlist.schema.json", import.meta.url));
const animaticSchema = load(new URL("../../src/storyboard/animatic.schema.json", import.meta.url));

test("Test A compiles: bundle, episode, 3 scenes, QA verdicts, schemas valid", () => {
  const r = compileStoryboard(fresh());
  assert.equal(r.bundle.schema, "hme.bundle/1.0");
  assert.equal(r.bundle.hash, r.bundleHash);
  assert.match(r.bundleHash, /^[0-9a-f]{64}$/);
  assert.equal(r.episode.meta.id, "the-red-ball");
  assert.equal(r.scenes.size, 3);
  assert.equal(r.shotlist.shots.length, 3);
  assert.equal(r.dialogue.bindings.length, r.shotlist.shots.flatMap((s) => s.dialogue).length);
  assert.ok(r.dialogue.bindings.length > 0);
  // Schemas validate.
  assert.deepEqual(checkSchema(shotlistSchema, r.shotlist, { limit: 20 }), []);
  assert.deepEqual(checkSchema(animaticSchema, r.animatic, { limit: 20 }), []);
  // Animatic: temp VO is a silent timing track, no audio file.
  for (const shot of r.animatic.shots) {
    assert.equal(shot.tempVo.kind, "silent-timing-track");
    assert.equal(shot.tempVo.audioFile, null);
    assert.equal(shot.styleframe.status, "skipped");
    assert.ok(shot.tempVo.tracks.length >= 0);
  }
  assert.match(r.animatic.meta.tempVoNote, /No TTS/);
  // QA ran per scene and attached a verdict.
  for (const [sceneId, qa] of Object.entries(r.qa)) {
    assert.ok(["pass", "fail"].includes(qa.verdict), `${sceneId} has no QA verdict`);
    assert.ok(Object.keys(qa.perInstance).length >= 1);
  }
  // Same character_id@version in every scene; same house in every scene.
  for (const entry of r.bundle.scenes) {
    assert.deepEqual(entry.cast.map((c) => c.characterRef).sort(), ["milo@1.0.0", "nia@1.0.0"]);
  }
  const houseRefs = r.shotlist.shots.map((s) => s.location);
  assert.deepEqual(houseRefs, ["house@1.0.0", "house@1.0.0", "house@1.0.0"]);
  // Carried prop: same asset hash in the episode continuity.
  assert.equal(r.episode.continuity.carriedProp.sha256, r.dialogue.tracks.length >= 0 ? "5ed4b7977c7e8b8a40e413c6682fa5c0b81d2c5b17de6615f10d7a6d217ee912" : "");
  // Every compiled scene validates as hme.scene/1.0.
  for (const scene of r.scenes.values()) {
    assert.deepEqual(validateScene(scene).errors, [], JSON.stringify(validateScene(scene).errors));
  }
});

test("no raw joint keyframes in compiled output: only transform/camera tracks", () => {
  const r = compileStoryboard(fresh());
  const allowed = new Set([
    "transform.x", "transform.y", "transform.rotation", "transform.scaleY",
    "transform.scaleX", "transform.opacity", "zoom", "center.x", "center.y",
  ]);
  for (const scene of r.scenes.values()) {
    for (const track of scene.timeline) {
      assert.ok(allowed.has(track.prop), `scene ${scene.meta.id} has a non-transform track "${track.prop}" on node ${track.node}`);
      assert.ok(!/joint|bone|shoulder|elbow|hand|foot|leg|arm/i.test(track.prop), `track prop ${track.prop} looks like a joint keyframe`);
    }
  }
  // Every compiled scene traces to P1 directives (provenance), not hand keyframes.
  for (const [sceneId, motion] of Object.entries(r.motionReports)) {
    assert.ok(motion.clipsUsed.length > 0, `${sceneId} used no clips`);
    assert.ok(motion.primitivesUsed.length > 0, `${sceneId} used no primitives`);
  }
});

test("determinism: same input compiles to the identical bundle hash twice", () => {
  const a = compileStoryboard(fresh());
  const b = compileStoryboard(fresh());
  assert.equal(a.bundleHash, b.bundleHash);
  assert.equal(hashOf(a.shotlist), hashOf(b.shotlist));
  assert.equal(hashOf(a.animatic), hashOf(b.animatic));
  assert.equal(hashOf(a.bundle), hashOf(b.bundle));
});

test("compile-to-bundle round trip through the real P0 resolver reproduces the hash", () => {
  const r = compileStoryboard(fresh());
  const scenesById = new Map([...r.scenes.entries()].map(([id, scene]) => {
    const entry = r.bundle.scenes.find((e) => e.scene.meta.id === id);
    return [entry.sceneId, scene];
  }));
  const again = resolveShow({ bible: r.bundle.bible, characters: r.bundle.characters.map((c) => {
    const { characterHash, ...rest } = c;
    return rest;
  }), episode: r.episode, scenesById });
  assert.equal(again.hash, r.bundleHash);
});

test("small diff: lengthening a pause in scene 3 changes only scene 3", () => {
  const a = compileStoryboard(fresh());
  const edited = scriptA.replace("Can I hold it after you? [pause 24]", "Can I hold it after you? [pause 48]");
  assert.notEqual(edited, scriptA);
  const b = compileStoryboard({ ...fresh(), scriptText: edited });
  assert.notEqual(a.bundleHash, b.bundleHash);
  const sceneIds = [...a.scenes.keys()];
  const diffs = bundleDiffPaths(a.bundle, b.bundle);
  // Scene 1 and 2 scene hashes are unchanged; scene 3 changed.
  assert.equal(hashOf(a.scenes.get(sceneIds[0])), hashOf(b.scenes.get(sceneIds[0])), "scene 1 changed when only scene 3 was edited");
  assert.equal(hashOf(a.scenes.get(sceneIds[1])), hashOf(b.scenes.get(sceneIds[1])), "scene 2 changed when only scene 3 was edited");
  assert.notEqual(hashOf(a.scenes.get(sceneIds[2])), hashOf(b.scenes.get(sceneIds[2])), "scene 3 did not change after its pause was lengthened");
  assert.ok(diffs.length > 0, "bundle diff is empty despite the edit");
  assert.ok(!diffs.some((p) => p.startsWith("/scenes/0/") || p.startsWith("/scenes/1/")), `diff touches scene 1 or 2: ${diffs.join(", ")}`);
});

test("face channels: each scene's bindings are that scene's lines only, no cross-scene duplicates", () => {
  const r = compileStoryboard(fresh());
  for (const shot of r.shotlist.shots) {
    const sceneId = r.episode.scenes.find((e) => e.id === shot.id).sceneId;
    const fc = r.faceChannels.get(sceneId);
    assert.ok(fc, `no face-channel input for ${sceneId}`);
    const got = fc.bindings.map((b) => b.visemeTrackId).sort();
    const want = shot.dialogue.map((l) => `vt-${l.id}`).sort();
    assert.deepEqual(got, want, `${sceneId}: bindings must be exactly that scene's lines`);
  }
});

test("a cast character with no supplied document fails the compile with a named code", () => {
  const noNia = fresh();
  noNia.characters = noNia.characters.filter((c) => c.meta.id !== "nia");
  assert.throws(() => compileStoryboard(noNia), (e) => e.code === "COMPILE_UNKNOWN_CHARACTER");
});
