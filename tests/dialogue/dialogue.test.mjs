// P3 dialogue-binding tests. Run: node --test tests/dialogue/dialogue.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  validateBinding, applyDialogueToFrames, attachDialogueToScene,
  speakDirectiveToBinding, speak, bindingEndFrame, SPEAK_ROUTE,
} from "../../src/dialogue/dialogue.mjs";

const FX = new URL("../show/fixtures/", import.meta.url);
const milo = JSON.parse(readFileSync(new URL("character-milo.json", FX), "utf8"));

const mkTrack = (cues, durationSec = 1) => ({
  schema: "hme.viseme-track/1.0",
  id: "trk-1",
  audioId: "vo-1",
  audioSha256: "0".repeat(64),
  audioDurationSec: durationSec,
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

const binding = { audioId: "vo-1", startFrame: 24, visemeTrackId: "trk-1", instanceId: "milo-1" };

// One compiled state per frame, as the P1 compiler emits them:
// face.expression/eyeClose from a face directive, body channels idle.
const mkStates = (from, to, expr = "happy") => {
  const out = [];
  for (let f = from; f <= to; f++) {
    out.push({
      frame: f,
      root: { x: 900, y: 500, rotationDeg: 0, scaleX: 1, scaleY: 1 },
      bodyLeanDeg: 0,
      head: { tiltDeg: 0, turn: 0, expression: expr },
      arms: { left: { hand: "mitt" }, right: { hand: "mitt" } },
      legs: { left: { lift: 0 }, right: { lift: 0 } },
      face: { expression: expr, mouthOpen: 0.8, eyeClose: 0.7 },
      contact: { propId: null, held: false, attach: null },
    });
  }
  return out;
};

// ---- validation ----
test("validateBinding accepts a good binding and adds endFrame/frames", () => {
  const v = validateBinding(binding, track);
  assert.equal(v.endFrame, 48);
  assert.equal(v.frames, 24);
  assert.deepEqual(v.overrides, []);
  assert.equal(bindingEndFrame(binding, track), 48);
});

test("validateBinding: no track -> DIALOGUE_UNKNOWN_TRACK", () => {
  assert.throws(() => validateBinding(binding, null), (e) => e.code === "DIALOGUE_UNKNOWN_TRACK");
  assert.throws(() => validateBinding(binding, { ...track, id: "other" }), (e) => e.code === "DIALOGUE_UNKNOWN_TRACK");
});

test("validateBinding: bad startFrame -> DIALOGUE_BAD_START_FRAME", () => {
  for (const bad of [-1, 1.5, "24", null]) {
    assert.throws(() => validateBinding({ ...binding, startFrame: bad }, track), (e) => e.code === "DIALOGUE_BAD_START_FRAME");
  }
});

test("validateBinding: start beyond the scene -> DIALOGUE_START_BEYOND_SCENE", () => {
  assert.throws(() => validateBinding(binding, track, { durationFrames: 24 }), (e) => e.code === "DIALOGUE_START_BEYOND_SCENE");
});

test("validateBinding: unknown instance / fps mismatch", () => {
  assert.throws(() => validateBinding(binding, track, { instanceIds: ["nia-1"] }), (e) => e.code === "DIALOGUE_UNKNOWN_INSTANCE");
  assert.throws(() => validateBinding(binding, track, { fps: 30 }), (e) => e.code === "DIALOGUE_FPS_MISMATCH");
});

test("validateBinding: cue gap / overlap / short coverage -> DIALOGUE_TRACK_COVERAGE", () => {
  const gap = mkTrack([
    { viseme: "A", startSec: 0, endSec: 0.4, open: 1, mood: "neutral", word: null },
    { viseme: "B", startSec: 0.5, endSec: 1, open: 0, mood: "neutral", word: null },
  ]);
  assert.throws(() => validateBinding(binding, gap), (e) => e.code === "DIALOGUE_TRACK_COVERAGE");
  const overlap = mkTrack([
    { viseme: "A", startSec: 0, endSec: 0.6, open: 1, mood: "neutral", word: null },
    { viseme: "B", startSec: 0.5, endSec: 1, open: 0, mood: "neutral", word: null },
  ]);
  assert.throws(() => validateBinding(binding, overlap), (e) => e.code === "DIALOGUE_TRACK_COVERAGE");
});

test("validateBinding: override errors are named", () => {
  const badViseme = { ...binding, overrides: [{ frame: 30, viseme: "Z" }] };
  assert.throws(() => validateBinding(badViseme, track), (e) => e.code === "DIALOGUE_OVERRIDE_UNKNOWN_VISEME");
  const badFrame = { ...binding, overrides: [{ frame: 10, viseme: "A" }] };
  assert.throws(() => validateBinding(badFrame, track), (e) => e.code === "DIALOGUE_OVERRIDE_BAD_FRAME");
  const pastEnd = { ...binding, overrides: [{ frame: 48, viseme: "A" }] };
  assert.throws(() => validateBinding(pastEnd, track), (e) => e.code === "DIALOGUE_OVERRIDE_BAD_FRAME");
  const badOpen = { ...binding, overrides: [{ frame: 30, open: 1.5 }] };
  assert.throws(() => validateBinding(badOpen, track), (e) => e.code === "DIALOGUE_OVERRIDE_BAD_OPEN");
  const badMood = { ...binding, overrides: [{ frame: 30, mood: "sad" }] };
  assert.throws(() => validateBinding(badMood, track), (e) => e.code === "DIALOGUE_OVERRIDE_BAD_MOOD");
});

// ---- application ----
test("applyDialogueToFrames: mouth follows the track, expression and body unchanged", () => {
  const states = mkStates(0, 60);
  const out = applyDialogueToFrames({ "milo-1": states }, binding, track, milo);
  const got = out["milo-1"];
  // Frame 24: rel 0, t=0.0208 -> A open 1.0. Frame 36: rel 12, t=0.521 -> B smile 0.
  assert.deepEqual([got[24].face.mouthShape, got[24].face.mouthOpen], ["open", 1.0]);
  assert.deepEqual([got[36].face.mouthShape, got[36].face.mouthOpen], ["smile", 0]);
  // Frame 42: rel 18, t=0.771 -> G rounded, mood happy: 0.8*1.15=0.92.
  assert.deepEqual([got[42].face.mouthShape, got[42].face.mouthOpen], ["oval", 0.92]);
  // Expression/eyeClose from the face directive survive; body untouched.
  for (const f of [24, 36, 42]) {
    assert.equal(got[f].face.expression, "happy");
    assert.equal(got[f].face.eyeClose, 0.7);
    assert.deepEqual(got[f].root, states[f].root);
    assert.deepEqual(got[f].arms, states[f].arms);
    assert.deepEqual(got[f].legs, states[f].legs);
    assert.deepEqual(got[f].head, states[f].head);
  }
  // Frames outside the window are unchanged (no mouthShape added).
  assert.equal("mouthShape" in got[0].face, false);
  assert.equal("mouthShape" in got[60].face, false);
});

test("applyDialogueToFrames: sampling uses (frame+0.5)/fps at a cue edge", () => {
  const states = mkStates(0, 60);
  const out = applyDialogueToFrames({ "milo-1": states }, binding, track, milo)["milo-1"];
  // Cue edge at 0.5s. Frame 35: rel 11, t=11.5/24=0.479 -> A. Frame 36: rel 12, t=0.521 -> B.
  assert.equal(out[35].face.mouthShape, "open");
  assert.equal(out[36].face.mouthShape, "smile");
});

test("applyDialogueToFrames: input frames are never mutated", () => {
  const states = mkStates(0, 60);
  const before = JSON.stringify(states);
  applyDialogueToFrames({ "milo-1": states }, binding, track, milo);
  assert.equal(JSON.stringify(states), before);
  assert.equal("mouthShape" in states[24].face, false);
});

test("applyDialogueToFrames: overrides win over the track", () => {
  const states = mkStates(0, 60);
  const withOv = {
    ...binding,
    overrides: [
      { frame: 24, viseme: "G" },
      { frame: 36, open: 0.45 },
      { frame: 42, mood: "angry" },
    ],
  };
  const out = applyDialogueToFrames({ "milo-1": states }, withOv, track, milo)["milo-1"];
  assert.deepEqual([out[24].face.mouthShape, out[24].face.mouthOpen], ["oval", 0.8]);
  assert.deepEqual([out[36].face.mouthShape, out[36].face.mouthOpen], ["smile", 0.45]);
  // Frame 42: G happy in the track, override mood angry -> 0.8*0.85=0.68, shape stays oval.
  assert.deepEqual([out[42].face.mouthShape, out[42].face.mouthOpen], ["oval", 0.68]);
  // Neighbouring frames still follow the track.
  assert.equal(out[25].face.mouthOpen, 1.0);
});

test("applyDialogueToFrames: a 1-frame mouth blip from rounding is collapsed (min hold 2)", () => {
  // One-frame cue B (0.5-0.5417s) sits between A cues; only frame 36's
  // centre (t=0.5208) falls in it, so raw sampling would flip the
  // mouth for a single frame. The guard collapses it back to A.
  const blip = mkTrack([
    { viseme: "A", startSec: 0, endSec: 0.5, open: 1, mood: "neutral", word: null },
    { viseme: "B", startSec: 0.5, endSec: 0.5417, open: 0, mood: "neutral", word: null },
    { viseme: "A", startSec: 0.5417, endSec: 1, open: 1, mood: "neutral", word: null },
  ]);
  const states = mkStates(0, 60);
  const out = applyDialogueToFrames({ "milo-1": states }, binding, blip, milo)["milo-1"];
  assert.equal(out[36].face.mouthShape, "open");
  assert.equal(out[36].face.mouthOpen, 1.0);
});

test("applyDialogueToFrames: accepts a plain [state] array and returns an array", () => {
  const states = mkStates(24, 47);
  const out = applyDialogueToFrames(states, binding, track, milo);
  assert.ok(Array.isArray(out));
  assert.equal(out[0].face.mouthShape, "open");
});

test("applyDialogueToFrames: unknown instance -> DIALOGUE_UNKNOWN_INSTANCE", () => {
  const states = mkStates(0, 60);
  assert.throws(() => applyDialogueToFrames({ "nia-1": states }, binding, track, milo), (e) => e.code === "DIALOGUE_UNKNOWN_INSTANCE");
});

// ---- scene attachment (sidecar, not a schema change) ----
test("attachDialogueToScene: scene gains only a marker event; full binding lives in report + sidecar", () => {
  const scene = { schema: "hme.scene/1.0", meta: { id: "s1" }, events: [{ id: "beat-1", f: 0 }] };
  const { scene: out, report, sidecar } = attachDialogueToScene(scene, binding, { track });
  assert.equal(JSON.stringify(scene.events), JSON.stringify([{ id: "beat-1", f: 0 }]));
  assert.equal(out.events.length, 2);
  assert.equal(out.events[1].id, "dialogue-milo-1");
  assert.equal(out.events[1].f, 24);
  assert.equal("dialogueBindings" in out, false);
  assert.equal(report.dialogueBindings.length, 1);
  assert.equal(report.dialogueBindings[0].visemeTrackId, "trk-1");
  assert.equal(report.dialogueBindings[0].endFrame, 48);
  assert.equal(sidecar.schema, "hme.dialogue-binding/1.0");
  assert.equal(sidecar.bindings[0].instanceId, "milo-1");
});

test("attachDialogueToScene: a second binding for the same instance -> DIALOGUE_DUPLICATE", () => {
  const scene = { schema: "hme.scene/1.0", meta: { id: "s1" }, events: [] };
  const first = attachDialogueToScene(scene, binding, { track });
  assert.throws(() => attachDialogueToScene(first.scene, binding, { track }), (e) => e.code === "DIALOGUE_DUPLICATE");
});

// ---- speak verb ----
test("speakDirectiveToBinding translates a P1-style speak directive", () => {
  const b = speakDirectiveToBinding({ do: "speak", on: "milo-1", audioId: "vo-1", visemeTrackId: "trk-1", startFrame: 24 });
  assert.deepEqual(b, { audioId: "vo-1", startFrame: 24, visemeTrackId: "trk-1", instanceId: "milo-1" });
  assert.throws(() => speakDirectiveToBinding({ do: "face", on: "milo-1" }), (e) => e.code === "DIALOGUE_BAD_BINDING");
});

test("speak() validates and applies in one call; route is post-compiler", () => {
  assert.equal(SPEAK_ROUTE.route, "post-compiler");
  const states = mkStates(0, 60);
  const { frames, binding: valid } = speak({ "milo-1": states }, { do: "speak", on: "milo-1", audioId: "vo-1", visemeTrackId: "trk-1", startFrame: 24 }, track, milo);
  assert.equal(valid.endFrame, 48);
  assert.equal(frames["milo-1"][24].face.mouthShape, "open");
  assert.equal(frames["milo-1"][24].face.expression, "happy");
});
