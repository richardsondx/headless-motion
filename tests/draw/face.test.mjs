// face tests: the 11-mark set, counts per view, expression shapes
// (toolkit tool 4).
import test from "node:test";
import assert from "node:assert/strict";
import { face, FACE_COUNT } from "../../src/draw/face.mjs";

const head = { cx: 197, cy: 270, w: 217, h: 216 };

test("turned head shifts the face toward the facing side", () => {
  const front = face({ ...head, turn: 0 }, "front", "neutral");
  const prof = face({ ...head, turn: 1 }, "profile", "neutral");
  const noseF = front.marks.find((m) => m.kind === "nose");
  const noseP = prof.marks.find((m) => m.kind === "nose");
  // Full turn moves the nose 0.2H toward the facing side.
  assert.ok(Math.abs((noseP.x - noseF.x) - 0.2 * 217) <= 1, `nose shift ${noseP.x - noseF.x}`);
  const eyeF = front.marks.filter((m) => m.kind === "eye")[0];
  const eyeP = prof.marks.find((m) => m.kind === "eye");
  assert.ok(eyeP.x > eyeF.x, "profile eye sits further to the facing side");
});

test("front view holds exactly 11 marks", () => {
  const f = face(head, "front", "neutral");
  assert.equal(f.count, 11);
  assert.equal(FACE_COUNT.front, 11);
  const kinds = f.marks.map((m) => m.kind);
  assert.equal(kinds.filter((k) => k === "eye").length, 2);
  assert.equal(kinds.filter((k) => k === "nose").length, 1);
  assert.equal(kinds.filter((k) => k === "mouth").length, 1);
  assert.equal(kinds.filter((k) => k === "mark").length, 1);
  assert.equal(kinds.filter((k) => k === "whisker").length, 6);
});

test("three-quarter keeps 11, profile drops hidden marks to 7", () => {
  assert.equal(face(head, "three-quarter", "neutral").count, 11);
  const p = face(head, "profile", "neutral");
  assert.equal(p.count, 7);
  assert.equal(p.marks.filter((m) => m.kind === "eye").length, 1);
  assert.equal(p.marks.filter((m) => m.kind === "whisker").length, 3);
});

test("expressions change shapes, never positions or counts", () => {
  const neutral = face(head, "front", "neutral");
  const happy = face(head, "front", "happy");
  const surprised = face(head, "front", "surprised");
  assert.equal(happy.count, 11);
  assert.equal(surprised.count, 11);
  assert.equal(happy.marks.find((m) => m.kind === "mouth").type, "open");
  assert.equal(surprised.marks.find((m) => m.kind === "mouth").type, "oval");
  assert.equal(surprised.brows, 2);
  const nEye = neutral.marks.find((m) => m.kind === "eye");
  const hEye = happy.marks.find((m) => m.kind === "eye");
  assert.equal(nEye.x, hEye.x);
  assert.equal(nEye.y, hEye.y);
});

test("face marks are sized as fractions of head width", () => {
  const f = face(head, "front", "neutral");
  const eye = f.marks.find((m) => m.kind === "eye");
  assert.ok(Math.abs(eye.rx - 0.028 * 217) < 1, `eye rx ${eye.rx}`);
  const nose = f.marks.find((m) => m.kind === "nose");
  assert.ok(Math.abs(nose.rx - 0.055 * 217 * 0.5) < 1, `nose rx ${nose.rx}`);
});

test("bad view and bad expression throw", () => {
  assert.throws(() => face(head, "back", "neutral"), /FACE/);
  // DV-1: "angry" is drawable now; a name outside the set still throws.
  assert.throws(() => face(head, "front", "furious"), /FACE/);
  assert.throws(() => face({ cx: 1 }, "front", "neutral"), /FACE/);
});
