// Item 4 tests (Dec 7, 2026): the full expression and acting set.
// EXPRESSIONS holds exactly the 10 backlog names; proud and
// embarrassed are new. The 8 existing entries keep their exact
// geometry (pinned here), every expression draws in every view and
// at every sampled turn, and every pair is distinct under the
// face-check EXPRESSION_DISTINCT measure at front and at turn 0.5.
import test from "node:test";
import assert from "node:assert/strict";
import { face, faceAtTurn, EXPRESSIONS, BROW_STYLES } from "../../src/draw/face.mjs";
import { checkFaceModel, FACE_CHECK_BARS } from "../../src/draw/face-check.mjs";

const head = { cx: 197, cy: 270, w: 217, h: 216 };
const TEN = ["neutral", "happy", "surprised", "sleepy", "sad", "angry", "scared", "thinking", "proud", "embarrassed"];

test("EXPRESSIONS contains exactly the 10 named expressions", () => {
  assert.deepEqual(Object.keys(EXPRESSIONS).sort(), [...TEN].sort());
});

test("the 8 existing expressions keep their exact table geometry", () => {
  assert.deepEqual(EXPRESSIONS.neutral, { eyes: "dots", mouth: "smile", brows: false });
  assert.deepEqual(EXPRESSIONS.happy, { eyes: "closed", mouth: "open", brows: false });
  assert.deepEqual(EXPRESSIONS.surprised, { eyes: "wide", mouth: "o", brows: "raised" });
  assert.deepEqual(EXPRESSIONS.sleepy, { eyes: "closed", mouth: "o", brows: false });
  assert.deepEqual(EXPRESSIONS.sad, { eyes: "dots", mouth: "frown", brows: "sad" });
  assert.deepEqual(EXPRESSIONS.angry, { eyes: "dots", mouth: "flat", brows: "angry" });
  assert.deepEqual(EXPRESSIONS.scared, { eyes: "wide", mouth: "o", brows: "scared", mouthScale: 0.55 });
  assert.deepEqual(EXPRESSIONS.thinking, { eyes: "dots", mouth: "flat", brows: "thinking", mouthDX: 0.04 });
});

test("proud and embarrassed name brow styles that exist in BROW_STYLES", () => {
  for (const name of ["proud", "embarrassed"]) {
    assert.ok(EXPRESSIONS[name].brows, `${name} must name a brow style`);
    assert.ok(BROW_STYLES[EXPRESSIONS[name].brows], `${name} brow style "${EXPRESSIONS[name].brows}" must exist in BROW_STYLES`);
  }
});

test("every expression draws without error in every view and at every sampled turn", () => {
  for (const name of TEN) {
    for (const view of ["front", "three-quarter", "profile"]) {
      const f = face(head, view, name);
      assert.equal(f.expression, name);
      assert.ok(f.count > 0, `${name} ${view} drew no marks`);
    }
    for (const turn of [0, 0.25, 0.5, 0.85, 1]) {
      const f = faceAtTurn(head, turn, name);
      assert.ok(f.marks.length > 0, `${name} at turn ${turn} drew no marks`);
    }
  }
});

// The EXPRESSION_DISTINCT measure from face-check.mjs, applied at
// an arbitrary turn: a pair differs when a mark changes shape
// (type) or a numeric mark field moves by at least 0.02H.
function signaturesDiffer(a, b, minMove) {
  const sig = (m) => {
    const nums = {};
    for (const [k, v] of Object.entries(m)) if (typeof v === "number") nums[k] = v;
    return { kind: m.kind, type: m.type ?? null, nums };
  };
  const sa = a.map(sig);
  const sb = b.map(sig);
  if (sa.length !== sb.length) return true;
  const byKind = (list) => {
    const map = new Map();
    for (const s of list) {
      if (!map.has(s.kind)) map.set(s.kind, []);
      map.get(s.kind).push(s);
    }
    return map;
  };
  const ma = byKind(sa);
  const mb = byKind(sb);
  for (const [kind, listA] of ma) {
    const listB = mb.get(kind);
    if (!listB || listB.length !== listA.length) return true;
    for (let i = 0; i < listA.length; i++) {
      if (listA[i].type !== listB[i].type) return true;
      for (const k of Object.keys(listA[i].nums)) {
        if (listB[i].nums[k] === undefined) return true;
        if (Math.abs(listA[i].nums[k] - listB[i].nums[k]) >= minMove) return true;
      }
    }
  }
  return false;
}

test("every pair of expressions is distinct at front and at turn 0.5", () => {
  const minMove = FACE_CHECK_BARS.distinctMoveFrac * head.w;
  for (const turn of [0, 0.5]) {
    for (let i = 0; i < TEN.length; i++) {
      for (let j = i + 1; j < TEN.length; j++) {
        const a = faceAtTurn(head, turn, TEN[i]).marks;
        const b = faceAtTurn(head, turn, TEN[j]).marks;
        assert.ok(signaturesDiffer(a, b, minMove), `${TEN[i]} and ${TEN[j]} are not distinct at turn ${turn}`);
      }
    }
  }
});

test("the DV-1 face checker passes with the 10-expression set", () => {
  const r = checkFaceModel(head);
  assert.equal(r.expressions, 10);
  assert.deepEqual(r.findings, [], JSON.stringify(r.findings.slice(0, 3)));
  assert.equal(r.ok, true);
});
