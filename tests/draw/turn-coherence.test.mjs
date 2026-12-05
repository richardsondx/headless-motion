// DV-5 turn coherence tests: ear position and foreshortening,
// brow foreshortening, cheek fade, and step continuity across
// the 21 turn samples. The checker is src/draw/face-check.mjs;
// each new fault is proven to fail by name on a broken variant.
import test from "node:test";
import assert from "node:assert/strict";
import { faceAtTurn, earAtTurn, bandFor } from "../../src/draw/face.mjs";
import { checkFaceModel } from "../../src/draw/face-check.mjs";
import { bodyPlan } from "../../src/draw/body-plan.mjs";
import { earPaths, LAYOUT } from "../../src/draw/part.mjs";
import { rig, posePreset } from "../../src/draw/rig.mjs";
import { face } from "../../src/draw/face.mjs";
import { renderCharacter } from "../../src/draw/render.mjs";

const head = { cx: 197, cy: 270, w: 217, h: 216 };
const plan = bodyPlan(128);

test("the checker passes the real model at head width 128", () => {
  const r = checkFaceModel({ cx: 120, cy: 160, w: 128 });
  assert.deepEqual(r.findings, []);
  assert.equal(r.ok, true);
});

test("the checker passes the real model at held-out head width 200", () => {
  const r = checkFaceModel({ cx: 240, cy: 300, w: 200 });
  assert.deepEqual(r.findings, []);
  assert.equal(r.ok, true);
});

test("ear bases sit on the turned outline and migrate behind the centre at profile", () => {
  for (let i = 0; i <= 20; i++) {
    const turn = i / 20;
    const ears = earAtTurn(head, turn);
    assert.equal(ears.filter((e) => e.visible).length, bandFor(turn).ears);
    if (turn >= 0.95) {
      for (const e of ears) {
        assert.ok(e.baseX <= head.cx + 0.02 * head.w, `turn ${turn}: ear side ${e.side} baseX ${e.baseX}`);
      }
    }
  }
  const front = earAtTurn(head, 0);
  const nearFront = front.find((e) => e.side === -1);
  const farFront = front.find((e) => e.side === 1);
  assert.ok(Math.abs(nearFront.baseX - (head.cx - (0.657 / 1.7) * head.w)) < 0.2, `near front base ${nearFront.baseX}`);
  assert.ok(Math.abs(farFront.baseX - (head.cx + (0.55 / 1.7) * head.w)) < 0.2, `far front base ${farFront.baseX}`);
});

test("EAR_POSITION fails by name on an off-outline ear base", () => {
  const broken = (h, turn, expression, opts) => {
    const f = faceAtTurn(h, turn, expression, opts);
    const far = f.ears.find((e) => e.side === 1);
    if (far) far.baseX += 12;
    return f;
  };
  const r = checkFaceModel(head, broken);
  assert.equal(r.ok, false);
  assert.ok(r.findings.some((x) => x.fault === "EAR_POSITION"), JSON.stringify(r.findings.slice(0, 3)));
});

test("EAR_FORESHORTEN fails by name on static front ears", () => {
  const broken = (h, turn, expression, opts) => {
    const f = faceAtTurn(h, turn, expression, opts);
    const frontEars = earAtTurn(h, 0);
    f.ears = f.ears.map((e) => {
      const frontEar = frontEars.find((x) => x.side === e.side);
      return { ...e, baseX: frontEar.baseX, baseY: frontEar.baseY, tipX: frontEar.tipX, tipY: frontEar.tipY, widthScale: 1, heightScale: 1, scale: 1 };
    });
    return f;
  };
  const r = checkFaceModel(head, broken);
  assert.equal(r.ok, false);
  assert.ok(r.findings.some((x) => x.fault === "EAR_FORESHORTEN"), JSON.stringify(r.findings.slice(0, 3)));
  assert.ok(r.findings.some((x) => x.fault === "EAR_POSITION"), JSON.stringify(r.findings.slice(0, 3)));
});

test("BROW_FORESHORTEN fails by name on an un-foreshortened far brow", () => {
  const broken = (h, turn, expression, opts) => {
    const f = faceAtTurn(h, turn, expression, opts);
    const brows = f.marks.filter((m) => m.kind === "brow");
    const near = brows.find((b) => b.side === -1);
    const far = brows.find((b) => b.side === 1);
    if (near && far) far.rx = near.rx;
    return f;
  };
  const r = checkFaceModel(head, broken);
  assert.equal(r.ok, false);
  assert.ok(r.findings.some((x) => x.fault === "BROW_FORESHORTEN"), JSON.stringify(r.findings.slice(0, 3)));
});

test("CHEEK_FADE fails by name on unfaded far whiskers", () => {
  const broken = (h, turn, expression, opts) => {
    const f = faceAtTurn(h, turn, expression, opts);
    for (const m of f.marks) {
      if (m.kind === "whisker") delete m.opacity;
    }
    return f;
  };
  const r = checkFaceModel(head, broken);
  assert.equal(r.ok, false);
  assert.ok(r.findings.some((x) => x.fault === "CHEEK_FADE"), JSON.stringify(r.findings.slice(0, 3)));
});

test("TURN_STEP_CONTINUITY fails by name when a whisker side vanishes mid-turn", () => {
  const broken = (h, turn, expression, opts) => {
    const f = faceAtTurn(h, turn, expression, opts);
    if (Math.abs(turn - 0.5) < 1e-9) {
      f.marks = f.marks.filter((m) => !(m.kind === "whisker" && m.side === -1));
    }
    return f;
  };
  const r = checkFaceModel(head, broken);
  assert.equal(r.ok, false);
  assert.ok(r.findings.some((x) => x.fault === "TURN_STEP_CONTINUITY"), JSON.stringify(r.findings.slice(0, 3)));
});

test("the far brow foreshortens and the far whiskers fade by the band factors", () => {
  const f = faceAtTurn(head, 0.5, "surprised");
  const brows = f.marks.filter((m) => m.kind === "brow");
  const near = brows.find((b) => b.side === -1);
  const far = brows.find((b) => b.side === 1);
  assert.ok(far.rx < near.rx);
  assert.ok(Math.abs(far.rx / near.rx - bandFor(0.5).browFarScale) <= 0.05);
  const farW = f.marks.filter((m) => m.kind === "whisker" && m.side === 1);
  const nearW = f.marks.filter((m) => m.kind === "whisker" && m.side === -1);
  for (const w of farW) assert.ok(Math.abs(w.opacity - bandFor(0.5).cheekFadeFar) < 0.001, `opacity ${w.opacity}`);
  for (const w of nearW) assert.equal(w.opacity, undefined);
  const prof = faceAtTurn(head, 1, "neutral");
  for (const w of prof.marks.filter((m) => m.kind === "whisker")) assert.equal(w.opacity, undefined);
});

test("earPaths at turn 0 is byte-identical to the legacy call", () => {
  const legacy = earPaths(plan);
  const zero = earPaths(plan, 0);
  assert.deepEqual(zero.map((e) => e.d), legacy.map((e) => e.d));
  assert.deepEqual(zero, legacy);
});

test("earPaths at turn 0.85 and 1: far ear narrower than front, bases at or behind centre at turn 1", () => {
  const front = earPaths(plan);
  const farFrontW = front.find((e) => e.side === 1).w;
  for (const turn of [0.85, 1]) {
    const ears = earPaths(plan, turn);
    const far = ears.find((e) => e.side === 1);
    assert.ok(far.w < farFrontW, `turn ${turn}: far ear width ${far.w} vs front ${farFrontW}`);
  }
  const atOne = earPaths(plan, 1);
  const headCx = LAYOUT.head.cx * plan.U;
  for (const e of atOne) {
    assert.ok(e.cx <= headCx + 0.02 * plan.headW, `ear ${e.kind} base cx ${e.cx}, head centre ${headCx}`);
  }
});

test("drawn earPaths: far ear width and area under the near ear at every sample 0.05 to 0.90", () => {
  for (let i = 1; i <= 18; i++) {
    const turn = i / 20;
    const ears = earPaths(plan, turn);
    const near = ears.find((e) => e.side === -1);
    const far = ears.find((e) => e.side === 1);
    assert.equal(typeof far.h, "number", `turn ${turn}: drawn far ear carries no height`);
    assert.equal(typeof near.h, "number", `turn ${turn}: drawn near ear carries no height`);
    assert.ok(far.w < near.w, `turn ${turn}: drawn far ear width ${far.w}, near ${near.w}`);
    assert.ok(far.w * far.h < near.w * near.h, `turn ${turn}: drawn far ear area proxy ${far.w * far.h}, near ${near.w * near.h}`);
  }
});

test("EAR_AREA_ORDER / EAR_FORESHORTEN fail by name when absolutes are inverted but scales are correct", () => {
  const broken = (h, turn, expression, opts) => {
    const f = faceAtTurn(h, turn, expression, opts);
    const far = f.ears.find((e) => e.side === 1);
    const near = f.ears.find((e) => e.side === -1);
    if (far && near) {
      // Swap only the absolute size fields: the descriptor scales
      // stay exactly as the real model computes them.
      const w = far.width; far.width = near.width; near.width = w;
      const ht = far.height; far.height = near.height; near.height = ht;
    }
    return f;
  };
  const r = checkFaceModel(head, broken);
  assert.equal(r.ok, false);
  assert.ok(
    r.findings.some((x) => x.fault === "EAR_AREA_ORDER" || x.fault === "EAR_FORESHORTEN"),
    JSON.stringify(r.findings.slice(0, 3)),
  );
});

test("renderCharacter at a turned pose produces ear paths that differ from front", () => {
  const stand = posePreset("stand").params;
  const renderAt = (headTurn) => {
    const posed = rig(plan, { ...stand, headTurn });
    const faceResult = face(posed.head, posed.view, "neutral");
    return renderCharacter(plan, posed, faceResult).svg;
  };
  const frontSvg = renderAt(0);
  const turnedSvg = renderAt(0.85);
  const frontEarD = earPaths(plan)[0].d;
  const turnedEarD = earPaths(plan, 0.85)[0].d;
  assert.ok(frontSvg.includes(frontEarD), "front render carries the front ear path");
  assert.ok(turnedSvg.includes(turnedEarD), "turned render carries the turned ear path");
  assert.ok(!turnedSvg.includes(frontEarD), "turned render no longer carries the static front ear path");
});
