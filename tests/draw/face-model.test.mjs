// DV-1 face model tests: the turn band table, the 8 expressions,
// gaze, eye placement, and fixture F-EYE-085 (fails before, passes
// after). The checker is src/draw/face-check.mjs; this file also
// proves the checker can fail, by feeding it broken models.
import test from "node:test";
import assert from "node:assert/strict";
import { face, faceAtTurn, bandFor, eyeTargets, EXPRESSIONS, TURN_BANDS } from "../../src/draw/face.mjs";
import { viewFromTurn } from "../../src/draw/part.mjs";
import { checkFaceModel } from "../../src/draw/face-check.mjs";

const head = { cx: 197, cy: 270, w: 217, h: 216 };

test("the expression set holds 8 expressions", () => {
  assert.deepEqual(Object.keys(EXPRESSIONS).sort(), [
    "angry", "happy", "neutral", "sad", "scared", "sleepy", "surprised", "thinking",
  ]);
});

test("the band table has 11 bands in steps of 0.1", () => {
  assert.equal(TURN_BANDS.length, 11);
  assert.equal(bandFor(0).eyes, 2);
  assert.equal(bandFor(0.5).farEyeScale, 0.667);
  assert.equal(bandFor(0.85).eyes, 2);
  assert.equal(bandFor(0.9).eyes, 1);
  assert.equal(bandFor(1).brows, 1);
  assert.equal(bandFor(1).ears, 1);
  assert.throws(() => bandFor(1.2), /FACE_MODEL/);
});

test("the checker passes the real model: 21 samples x 8 expressions", () => {
  const r = checkFaceModel(head);
  assert.equal(r.samples, 21 * 8);
  assert.deepEqual(r.findings, []);
  assert.equal(r.ok, true);
});

test("the checker fails a model that keeps the far eye at profile", () => {
  const broken = (h, turn, expression, opts) => {
    const f = faceAtTurn(h, turn, expression, opts);
    if (turn >= 0.9 && !f.marks.some((m) => m.kind === "eye" && m.side === -1)) {
      f.marks.push({ kind: "eye", type: "dot", x: h.cx, y: h.cy, rx: 6, ry: 8, side: -1 });
    }
    return f;
  };
  const r = checkFaceModel(head, broken);
  assert.equal(r.ok, false);
  assert.ok(r.findings.some((x) => x.fault === "EYE_COUNT_AT_TURN"), JSON.stringify(r.findings.slice(0, 3)));
});

test("the checker fails a model whose expressions collapse to one face", () => {
  const flat = (h, turn, expression, opts) => faceAtTurn(h, turn, "neutral", opts);
  const r = checkFaceModel(head, flat);
  assert.equal(r.ok, false);
  assert.ok(r.findings.some((x) => x.fault === "EXPRESSION_DISTINCT"));
});

test("gaze offsets both eyes toward the target, capped at 0.03H", () => {
  const target = { x: head.cx + 400, y: head.cy - 0.065 * head.w };
  const f = faceAtTurn(head, 0, "neutral", { gaze: target });
  assert.ok(Math.abs(f.gaze.dx - 0.03 * head.w) < 0.2, `dx ${f.gaze.dx}`);
  assert.ok(Math.abs(f.gaze.dy) < 0.2);
  const plain = faceAtTurn(head, 0, "neutral");
  const eyeG = f.marks.find((m) => m.kind === "eye");
  const eyeP = plain.marks.find((m) => m.kind === "eye");
  assert.ok(eyeG.x > eyeP.x, "eye moved toward the target");
  assert.throws(() => faceAtTurn(head, 0, "neutral", { gaze: { x: "a" } }), /FACE_MODEL/);
});

test("F-EYE-085: the tiger turn at 0.85 fails before and passes after", () => {
  // Before: the legacy path names the view from the turn. At 0.85
  // that is "profile", which drops the far eye: 1 eye where the
  // band table wants 2. That is the EYE_COUNT_AT_TURN fault.
  assert.equal(viewFromTurn(0.85), "profile");
  const before = face({ ...head, turn: 0.85 }, viewFromTurn(0.85), "neutral");
  const band = bandFor(0.85);
  assert.equal(before.marks.filter((m) => m.kind === "eye").length, 1);
  assert.notEqual(before.marks.filter((m) => m.kind === "eye").length, band.eyes);
  // After: the face model at the same turn gives the band count,
  // with the far eye smaller than the near eye.
  const after = faceAtTurn(head, 0.85, "neutral");
  const eyes = after.marks.filter((m) => m.kind === "eye");
  assert.equal(eyes.length, band.eyes);
  const far = eyes.find((e) => e.side === -1);
  const near = eyes.find((e) => e.side === 1);
  assert.ok(far.rx < near.rx, `far ${far.rx} vs near ${near.rx}`);
  assert.ok(Math.abs(far.rx / near.rx - band.farEyeScale) < 0.05);
});

test("eye targets sit inside the narrowed head at every band", () => {
  for (let i = 0; i <= 10; i++) {
    const turn = i / 10;
    for (const t of eyeTargets(head, turn)) {
      assert.ok(Math.abs(t.x - head.cx) < head.w / 2, `turn ${turn} eye x ${t.x}`);
    }
  }
});

test("the model carries a muzzle block and a chin point", () => {
  const f = faceAtTurn(head, 0.3, "happy");
  const muzzle = f.marks.find((m) => m.kind === "muzzle");
  const chin = f.marks.find((m) => m.kind === "chin");
  assert.ok(muzzle && chin);
  const mouth = f.marks.find((m) => m.kind === "mouth");
  assert.ok(Math.abs(mouth.x - muzzle.x) <= muzzle.rx, "mouth sits inside the muzzle block");
});
