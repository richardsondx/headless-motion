// Gap 2 in-page face draw path: regression guards. Run:
//   node --test tests/renderer/face-runtime.test.mjs
// (1) visualKey must separate frames whose mouths differ, even when
// the sampled scene state is identical — otherwise frame dedup would
// reuse one PNG for two different mouths. (2) The compiled page
// carries the runtime face path (hmeFace* + data-hme-face host) and
// embeds the channel assignment only when a channel is given.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { loadScene } from "../../src/scene/validate.mjs";
import { compileScene } from "../../src/renderer/compile.mjs";
import { visualKey } from "../../src/renderer/framekey.mjs";
import { buildFaceChannel } from "../../src/renderer/face-channel.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const SCENE_MIN = resolve(HERE, "..", "fixtures", "scene-min.json");
const FX = new URL("../show/fixtures/", import.meta.url);
const milo = JSON.parse(readFileSync(new URL("character-milo.json", FX), "utf8"));

const mkTrack = (cues, id = "trk-1") => ({
  schema: "hme.viseme-track/1.0",
  id,
  audioId: "vo-1",
  audioSha256: "0".repeat(64),
  audioDurationSec: 1,
  fps: 24,
  source: { aligner: "transcript", detail: "test" },
  quality: "approximate",
  cues,
});
const track = mkTrack([
  { viseme: "A", startSec: 0, endSec: 0.5, open: 1, mood: "neutral", word: "hi" },
  { viseme: "B", startSec: 0.5, endSec: 0.75, open: 0, mood: "neutral", word: null },
  { viseme: "G", startSec: 0.75, endSec: 1, open: 0.8, mood: "happy", word: "you" },
]);
const channel = buildFaceChannel({
  bindings: [{ audioId: "vo-1", startFrame: 24, visemeTrackId: "trk-1", instanceId: "milo-1" }],
  tracks: [track],
  fps: 24,
  durationFrames: 72,
  characters: { "milo-1": milo },
});

test("visualKey: mouth changes break the dedup key on a static scene", () => {
  // Static scene: no timeline, so the sampled state is identical
  // every frame; only the channel mouth can separate the keys.
  const scene = { ...loadScene(SCENE_MIN), timeline: [] };
  assert.equal(visualKey(scene, 30, null), visualKey(scene, 36, null), "no channel: static frames share a key");
  assert.notEqual(
    visualKey(scene, 30, null, channel),
    visualKey(scene, 36, null, channel),
    "frame 30 is A/open, frame 36 is B/smile: the keys must differ",
  );
  assert.equal(
    visualKey(scene, 30, null, channel),
    visualKey(scene, 30, null, channel),
    "same frame + channel: key is deterministic",
  );
  assert.notEqual(visualKey(scene, 0, null, channel), visualKey(scene, 0, null), "channel joins the key");
});

test("compileScene: page carries the runtime face path iff a channel is given", () => {
  const scene = loadScene(SCENE_MIN);
  const { html, errors } = compileScene(scene, dirname(SCENE_MIN), { faceChannel: channel });
  assert.deepEqual(errors, []);
  assert.match(html, /window\.__hmeFaceChannel=/);
  assert.match(html, /data-hme-face/);
  assert.match(html, /hmeFaceMouthForFrame/);
  assert.match(html, /7a2e2e/);
  const plain = compileScene(loadScene(SCENE_MIN), dirname(SCENE_MIN));
  assert.deepEqual(plain.errors, []);
  assert.doesNotMatch(plain.html, /window\.__hmeFaceChannel=/);
});
