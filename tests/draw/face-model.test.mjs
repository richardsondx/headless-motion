// DV-1 face model tests: the turn band table, the expressions
// (8 from DV-1, 10 since item 4, Dec 7, 2026),
// gaze, eye placement, and fixture F-EYE-085 (fails before, passes
// after). The checker is src/draw/face-check.mjs; this file also
// proves the checker can fail, by feeding it broken models.
import test from "node:test";
import assert from "node:assert/strict";
import { face, faceAtTurn, bandFor, eyeTargets, EXPRESSIONS, TURN_BANDS } from "../../src/draw/face.mjs";
import { viewFromTurn } from "../../src/draw/part.mjs";
import { checkFaceModel } from "../../src/draw/face-check.mjs";

const head = { cx: 197, cy: 270, w: 217, h: 216 };

test("the expression set holds 10 expressions", () => {
  // Item 4 (Dec 7, 2026): proud and embarrassed join the DV-1 eight.
  assert.deepEqual(Object.keys(EXPRESSIONS).sort(), [
    "angry", "embarrassed", "happy", "neutral", "proud", "sad", "scared", "sleepy", "surprised", "thinking",
  ]);
});

test("the band table has 11 bands in steps of 0.1", () => {
  assert.equal(TURN_BANDS.length, 11);
  assert.equal(bandFor(0).eyes, 2);
  // External three-quarter point (EXT-2): far eye width 2/3 to 3/4
  // of near at turn 0.5.
  assert.equal(bandFor(0.5).farEyeScale, 0.725);
  assert.ok(bandFor(0.5).farEyeScale >= 2 / 3 && bandFor(0.5).farEyeScale <= 0.75);
  assert.equal(bandFor(0.85).eyes, 2);
  // One eye only at a true profile (owner correction, Dec 5, 2026).
  assert.equal(bandFor(0.9).eyes, 2);
  assert.equal(bandFor(1).eyes, 1);
  assert.equal(bandFor(1).brows, 1);
  // Ears never drop, not even at profile: dorsal cat ears show
  // in a side view (EXT-7, EXT-8; owner correction 2, Dec 5,
  // 2026, the one-ear profile read as a missing ear).
  assert.equal(bandFor(1).ears, 2);
  assert.equal(bandFor(0).outlineClass, "front");
  assert.equal(bandFor(0.5).outlineClass, "three-quarter");
  assert.equal(bandFor(0.9).outlineClass, "three-quarter");
  assert.equal(bandFor(0.95).outlineClass, "profile");
  assert.equal(bandFor(1).outlineClass, "profile");
  assert.throws(() => bandFor(1.2), /FACE_MODEL/);
});

test("the far ear is the smaller ear at every turn above 0", () => {
  for (let i = 1; i <= 19; i++) {
    const turn = i / 20;
    const f = faceAtTurn(head, turn, "neutral");
    const far = f.ears.find((e) => e.side === 1);
    const near = f.ears.find((e) => e.side === -1);
    assert.ok(far.visible && near.visible, `turn ${turn}: both ears visible`);
    assert.ok(far.scale * far.scale < near.scale * near.scale, `turn ${turn}: far ear area ${far.scale ** 2} not under near ${near.scale ** 2}`);
  }
});

test("the checker fails a model that shrinks the near ear instead", () => {
  const broken = (h, turn, expression, opts) => {
    const f = faceAtTurn(h, turn, expression, opts);
    const far = f.ears.find((e) => e.side === 1);
    const near = f.ears.find((e) => e.side === -1);
    if (far && near) { const s = far.scale; far.scale = near.scale; near.scale = s; }
    return f;
  };
  const r = checkFaceModel(head, broken);
  assert.equal(r.ok, false);
  assert.ok(r.findings.some((x) => x.fault === "EAR_AREA_ORDER"), JSON.stringify(r.findings.slice(0, 3)));
});

test("the checker fails a model whose far eye vanishes at 0.85", () => {
  const broken = (h, turn, expression, opts) => {
    const f = faceAtTurn(h, turn, expression, opts);
    if (Math.abs(turn - 0.85) < 1e-9) {
      const far = f.marks.find((m) => m.kind === "eye" && m.side === 1);
      if (far) { far.rx = far.rx * 0.4; far.ry = far.ry * 0.4; }
    }
    return f;
  };
  const r = checkFaceModel(head, broken);
  assert.equal(r.ok, false);
  assert.ok(r.findings.some((x) => x.fault === "FAR_EYE_AREA"), JSON.stringify(r.findings.slice(0, 3)));
});

test("the checker passes the real model: 21 samples x 10 expressions", () => {
  const r = checkFaceModel(head);
  assert.equal(r.samples, 21 * 10);
  assert.deepEqual(r.findings, []);
  assert.equal(r.ok, true);
});

test("the checker fails a model that keeps the far eye at profile", () => {
  const broken = (h, turn, expression, opts) => {
    const f = faceAtTurn(h, turn, expression, opts);
    if (turn >= 1) {
      f.marks.push({ kind: "eye", type: "dot", x: h.cx, y: h.cy, rx: 6, ry: 8, side: 1 });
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
  // with the far eye (side +1, the facing side) solid and at least
  // 60 percent of the near eye area (owner correction, Dec 5, 2026).
  const after = faceAtTurn(head, 0.85, "neutral");
  const eyes = after.marks.filter((m) => m.kind === "eye");
  assert.equal(eyes.length, 2);
  const far = eyes.find((e) => e.side === 1);
  const near = eyes.find((e) => e.side === -1);
  assert.ok(far.rx < near.rx, `far ${far.rx} vs near ${near.rx}`);
  const areaRatio = (far.rx * far.ry) / (near.rx * near.ry);
  assert.ok(areaRatio >= 0.6, `far eye area ratio ${areaRatio}`);
  assert.ok(Math.abs(areaRatio - band.farEyeScale) < 0.05);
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

test("profile coherence: the one eye, brow, and whisker set are on the facing side", () => {
  const f = faceAtTurn(head, 1, "surprised");
  const eyes = f.marks.filter((m) => m.kind === "eye");
  assert.equal(eyes.length, 1);
  assert.equal(eyes[0].side, 1);
  assert.ok(eyes[0].x > head.cx, "profile eye sits on the facing half");
  const brows = f.marks.filter((m) => m.kind === "brow");
  assert.equal(brows.length, 1);
  assert.ok(Math.abs(brows[0].x - eyes[0].x) < 0.05 * head.w, "profile brow over the visible eye");
  const whiskers = f.marks.filter((m) => m.kind === "whisker");
  assert.equal(whiskers.length, 3);
  for (const w of whiskers) {
    assert.ok(w.x1 > head.cx && w.x2 > head.cx, "profile whiskers grow from the muzzle side");
  }
  // Both ears at profile, far ear smaller.
  const ears = f.ears.filter((e) => e.visible);
  assert.equal(ears.length, 2);
  assert.ok(f.ears.find((e) => e.side === 1).scale < f.ears.find((e) => e.side === -1).scale);
});

test("profile outline: muzzle and nose pass the front edge, before profile they stay inside", () => {
  const prof = faceAtTurn(head, 1, "neutral");
  assert.equal(prof.outline.class, "profile");
  assert.ok(prof.outline.muzzleProtrusionFrac > 0.03);
  assert.ok(prof.outline.muzzleTipX > prof.outline.headFrontX, `muzzle tip ${prof.outline.muzzleTipX} vs edge ${prof.outline.headFrontX}`);
  assert.ok(prof.outline.noseTipX > prof.outline.headFrontX, "nose breaks the outline in profile (EXT-1)");
  for (const t of [0, 0.5, 0.85, 0.9]) {
    const f = faceAtTurn(head, t, "neutral");
    assert.ok(f.outline.muzzleTipX <= f.outline.headFrontX, `turn ${t}: muzzle inside the outline`);
    assert.ok(f.outline.noseTipX <= f.outline.headFrontX, `turn ${t}: nose inside the outline`);
  }
});

test("the checker fails a model whose profile whiskers sit opposite the muzzle", () => {
  const broken = (h, turn, expression, opts) => {
    const f = faceAtTurn(h, turn, expression, opts);
    if (turn >= 0.95) {
      for (const m of f.marks) {
        if (m.kind === "whisker") { m.x1 = h.cx - (m.x1 - h.cx); m.x2 = h.cx - (m.x2 - h.cx); }
      }
    }
    return f;
  };
  const r = checkFaceModel(head, broken);
  assert.equal(r.ok, false);
  assert.ok(r.findings.some((x) => x.fault === "TURN_COHERENCE"), JSON.stringify(r.findings.slice(0, 3)));
});

test("the checker fails a model that keeps a front outline at profile", () => {
  const broken = (h, turn, expression, opts) => {
    const f = faceAtTurn(h, turn, expression, opts);
    if (turn >= 0.95 && f.outline) f.outline = { ...f.outline, class: "front", muzzleProtrusionFrac: 0 };
    return f;
  };
  const r = checkFaceModel(head, broken);
  assert.equal(r.ok, false);
  assert.ok(r.findings.some((x) => x.fault === "TURN_COHERENCE"), JSON.stringify(r.findings.slice(0, 3)));
});

test("the checker fails a model whose profile eye is on the back side", () => {
  const broken = (h, turn, expression, opts) => {
    const f = faceAtTurn(h, turn, expression, opts);
    if (turn >= 0.95) {
      const eye = f.marks.find((m) => m.kind === "eye");
      if (eye) eye.side = -1;
    }
    return f;
  };
  const r = checkFaceModel(head, broken);
  assert.equal(r.ok, false);
  assert.ok(r.findings.some((x) => x.fault === "TURN_COHERENCE"), JSON.stringify(r.findings.slice(0, 3)));
});

test("the checker fails a model that drops the far ear at profile", () => {
  const broken = (h, turn, expression, opts) => {
    const f = faceAtTurn(h, turn, expression, opts);
    if (turn >= 0.95) {
      const far = f.ears.find((e) => e.side === 1);
      if (far) far.visible = false;
    }
    return f;
  };
  const r = checkFaceModel(head, broken);
  assert.equal(r.ok, false);
  assert.ok(r.findings.some((x) => x.fault === "EAR_COUNT_AT_TURN"), JSON.stringify(r.findings.slice(0, 3)));
});
