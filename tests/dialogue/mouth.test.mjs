// P3 mouth-mapping tests. Run: node --test tests/dialogue/mouth.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  resolveMouth, sampleAtFrame, sampleMouthAtFrame, VISEME_MOUTH, MOODS,
} from "../../src/dialogue/mouth.mjs";

const FX = new URL("../show/fixtures/", import.meta.url);
const milo = JSON.parse(readFileSync(new URL("character-milo.json", FX), "utf8"));

// All 9 visemes map to the expected mouth type + open (P3 spec),
// both from the character's own shape strings and from the id table.
const EXPECTED = {
  A: ["open", 1.0],
  B: ["smile", 0],
  C: ["open", 0.6],
  D: ["smile", 0.3],
  E: ["smile", 0.2],
  F: ["smile", 0.3],
  G: ["oval", 0.8],
  H: ["oval", 0.5],
  X: ["smile", 0],
};

for (const [viseme, [mouthShape, mouthOpen]] of Object.entries(EXPECTED)) {
  test(`viseme ${viseme} -> ${mouthShape} ${mouthOpen} (character shapes)`, () => {
    const r = resolveMouth(viseme, "neutral", milo);
    assert.equal(r.mouthShape, mouthShape);
    assert.equal(r.mouthOpen, mouthOpen);
    assert.equal(r.viseme, viseme);
    assert.equal(r.shape, VISEME_MOUTH[viseme].shape);
  });
  test(`viseme ${viseme} -> ${mouthShape} ${mouthOpen} (no character, id table)`, () => {
    const r = resolveMouth(viseme, "neutral");
    assert.equal(r.mouthShape, mouthShape);
    assert.equal(r.mouthOpen, mouthOpen);
  });
}

test("character shape string drives the mouth: G rounded -> oval 0.8", () => {
  const r = resolveMouth("G", "neutral", milo.visemes);
  assert.equal(r.shape, "rounded");
  assert.equal(r.mouthShape, "oval");
  assert.equal(r.mouthOpen, 0.8);
});

test("mood multipliers: happy x1.15, angry x0.85, neutral x1", () => {
  assert.equal(resolveMouth("C", "happy", milo).mouthOpen, 0.69);
  assert.equal(resolveMouth("C", "angry", milo).mouthOpen, 0.51);
  assert.equal(resolveMouth("C", "neutral", milo).mouthOpen, 0.6);
  assert.equal(resolveMouth("H", "happy", milo).mouthOpen, 0.575);
});

test("mood cap: happy on A stays 1.0, never above", () => {
  assert.equal(resolveMouth("A", "happy", milo).mouthOpen, 1.0);
  assert.equal(resolveMouth("G", "happy", milo).mouthOpen, 0.92);
});

test("expressionHint: happy only; angry and neutral give null (no angry face exists)", () => {
  assert.equal(resolveMouth("A", "happy", milo).expressionHint, "happy");
  assert.equal(resolveMouth("A", "angry", milo).expressionHint, null);
  assert.equal(resolveMouth("A", "neutral", milo).expressionHint, null);
});

test("unknown viseme -> VISEME_UNKNOWN", () => {
  assert.throws(() => resolveMouth("Z", "neutral", milo), (e) => e.code === "VISEME_UNKNOWN");
  assert.throws(() => resolveMouth("", "neutral"), (e) => e.code === "VISEME_UNKNOWN");
});

test("viseme not declared in the character -> VISEME_NOT_IN_CHARACTER", () => {
  const partial = [{ id: "A", shape: "open-wide" }, { id: "X", shape: "rest" }];
  assert.throws(() => resolveMouth("C", "neutral", partial), (e) => e.code === "VISEME_NOT_IN_CHARACTER");
});

test("character shape string unknown -> VISEME_UNKNOWN", () => {
  const weird = [{ id: "A", shape: "banana-wide" }];
  assert.throws(() => resolveMouth("A", "neutral", weird), (e) => e.code === "VISEME_UNKNOWN");
});

test("unknown mood -> MOOD_UNKNOWN", () => {
  assert.throws(() => resolveMouth("A", "sad", milo), (e) => e.code === "MOOD_UNKNOWN");
});

test("every mood in the contract is accepted", () => {
  for (const mood of MOODS) assert.doesNotThrow(() => resolveMouth("A", mood, milo));
});

// ---- sampling: t = (frame + 0.5) / fps, frame centre ----
const track = {
  schema: "hme.viseme-track/1.0",
  id: "trk-1",
  audioId: "vo-1",
  audioSha256: "0".repeat(64),
  audioDurationSec: 1,
  fps: 24,
  source: { aligner: "transcript", detail: "test" },
  quality: "approximate",
  cues: [
    { viseme: "A", startSec: 0, endSec: 0.5, open: 1, mood: "neutral", word: "hi" },
    { viseme: "B", startSec: 0.5, endSec: 1, open: 0, mood: "neutral", word: null },
  ],
};

test("sampleAtFrame uses the frame centre: frame 11 (t=0.479) is A, frame 12 (t=0.521) is B", () => {
  assert.equal(sampleAtFrame(track, 11, 24).viseme, "A");
  assert.equal(sampleAtFrame(track, 12, 24).viseme, "B");
});

test("sampleAtFrame: a cue boundary inside a frame never splits it; t exactly on the end returns the last cue", () => {
  assert.equal(sampleAtFrame(track, 23, 24).viseme, "B");
});

test("sampleAtFrame: empty cues -> rest cue X", () => {
  assert.equal(sampleAtFrame({ ...track, cues: [] }, 0, 24).viseme, "X");
});

test("sampleMouthAtFrame resolves the sampled cue through the mouth map", () => {
  const m = sampleMouthAtFrame(track, 0, 24, milo);
  assert.equal(m.mouthShape, "open");
  assert.equal(m.mouthOpen, 1.0);
  assert.equal(m.word, "hi");
  const m2 = sampleMouthAtFrame(track, 12, 24, milo);
  assert.equal(m2.mouthShape, "smile");
  assert.equal(m2.mouthOpen, 0);
});
