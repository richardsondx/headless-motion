// Item 9 tests: at least 20 clips, at least 4 named combinations,
// every clip passing the bone, foot slip, and continuity checks on
// both fixture characters with the same travel distance per
// character (src/motion/clips-check.mjs), and planted defects failing
// by name. Run: node --test tests/motion/clips-item9.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { CLIPS, COMBINATIONS, COMBINATION_IDS, combination, sampleCombination, clip } from "../../src/motion/clips.mjs";
import { checkClip, checkCombination, checkAllClips } from "../../src/motion/clips-check.mjs";

const FX = new URL("../show/fixtures/", import.meta.url);
const load = (name) => JSON.parse(readFileSync(new URL(name, FX), "utf8"));
const RIGS = [load("character-milo.json"), load("character-nia.json")];

test("item 9 catalogue: at least 20 clips and at least 4 named combinations", () => {
  assert.ok(CLIPS.length >= 20, `expected at least 20 clips, got ${CLIPS.length}`);
  assert.deepEqual(
    CLIPS.map((c) => c.id),
    ["walk", "run", "sit", "stand", "turn", "laugh", "cry", "surprise", "point", "idle", "breathe", "carry", "push", "pull", "climb", "jump", "fall", "dance", "wave", "look", "react"],
  );
  assert.ok(COMBINATIONS.length >= 4, `expected at least 4 combinations, got ${COMBINATIONS.length}`);
  assert.deepEqual([...COMBINATION_IDS], ["walk-wave", "walk-carry", "run-point", "idle-look", "walk-look"]);
  assert.throws(() => combination("walk-dance"), /UNKNOWN_COMBINATION/);
});

test("every clip and combination passes bone, foot slip, continuity and travel checks on both rigs", () => {
  assert.deepEqual(checkAllClips(RIGS), []);
});

test("combinations keep the base travel and carry the overlay arms", () => {
  const ww = sampleCombination("walk-wave", 0.5);
  assert.equal(ww.rootXH, clip("walk").sample(0.5).rootXH);
  assert.deepEqual(ww.arms.right, clip("wave").sample(0.5).arms.right);
  assert.equal(ww.legLiftL, clip("walk").sample(0.5).legLiftL);
  const wc = sampleCombination("walk-carry", 1);
  assert.equal(wc.rootXH, 0.5, "walk-carry still travels the full walk stride");
  assert.deepEqual(wc.arms.left, clip("carry").sample(1).arms.left);
  const il = sampleCombination("idle-look", 0.5);
  assert.equal(il.head.turn, clip("look").sample(0.5).head.turn);
  for (const combo of COMBINATIONS) assert.deepEqual(checkCombination(combo, RIGS), [], combo.id);
});

test("jump states its airborne interval; pull travels backward the same on both rigs", () => {
  assert.deepEqual(clip("jump").airborne, [[0.25, 0.75]]);
  assert.equal(clip("pull").sample(1).rootXH, -0.3);
});

function fakeClip(overrides, sample) {
  return {
    id: "fake",
    version: "hme.clip/1.0",
    loop: false,
    durationFrames: 24,
    strideLengthH: 0,
    footPhase: [{ foot: "left", contact: [0, 1] }, { foot: "right", contact: [0, 1] }],
    sample,
    ...overrides,
  };
}
const still = (extra = {}) => (p) => ({
  phase: p, bodyLeanDeg: 0, bobH: 0, rootXH: 0, armSwingDeg: 0,
  legLiftL: 0, legLiftR: 0, legSwingDegL: 0, legSwingDegR: 0,
  arms: { left: { targetUnits: { x: -0.1, y: 0.9 }, hand: "mitt" }, right: { targetUnits: { x: 0.1, y: 0.9 }, hand: "mitt" } },
  face: { expression: "neutral", mouthOpen: 0, eyeClose: 0 },
  ...extra,
});

test("planted defects fail by name", () => {
  // An arm target beyond 1 L.
  const far = fakeClip({}, still({ arms: { right: { targetUnits: { x: 0.9, y: 0.9 }, hand: "mitt" } } }));
  assert.ok(checkClip(far, RIGS).some((f) => f.code === "BONE_TARGET"));
  // A stepping clip that lifts a foot inside its contact interval.
  const lifted = fakeClip(
    { footPhase: [{ foot: "left", contact: [0, 0.5] }, { foot: "right", contact: [0.5, 1] }] },
    still({ legLiftL: 0.5 }),
  );
  assert.ok(checkClip(lifted, RIGS).some((f) => f.code === "FOOT_SLIP"));
  // A channel that jumps 60deg in one frame.
  const jumpy = fakeClip({}, (p) => still({ legSwingDegL: p < 0.5 ? 0 : 60 })(p));
  assert.ok(checkClip(jumpy, RIGS).some((f) => f.code === "CONTINUITY"));
  // A stride that does not match the sampled travel.
  const wrongStride = fakeClip({ strideLengthH: 0.4 }, still());
  assert.ok(checkClip(wrongStride, RIGS).some((f) => f.code === "TRAVEL"));
  // A loop clip whose ends disagree.
  const seam = fakeClip({ loop: true }, (p) => still({ bodyLeanDeg: p === 1 ? 5 : 0 })(p));
  assert.ok(checkClip(seam, RIGS).some((f) => f.code === "LOOP_SEAM"));
});
