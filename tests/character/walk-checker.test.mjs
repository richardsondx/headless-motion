// tests/character/walk-checker.test.mjs — SV-3: walk checker v1.
//
// Pass bar (BACKLOG.md, SV-3): the checker fails today's rig v2 walk
// pose and names the missing phases; it passes one hand-built correct
// 24-frame cycle fixture; and it fails each of the 5 canary defects
// by name: same-side arms, 3 px slip, flat hip, wrong contact frame,
// one-frame leg snap.
//
// The correct fixture is built here from the design bars, not from
// the checker: foot trajectories are written directly (stance feet
// move back at exactly the declared travel speed, swing feet arc
// forward on a parabola), knees and elbows come from two-bone IK
// with fixed bone lengths, and the pelvis bobs on a cosine whose
// low points sit on the down frames and high points on the up
// frames. The checker's job is to find all of that on its own.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { checkWalk } from "../../src/qa/walk-checker.mjs";
import { expandCharacter2WithTelemetry, REQUIRED_JOINTS } from "../../src/rig/telemetry.mjs";

const N = 24;
const GROUND = 400;
const STRIDE = 24;
const TRAVEL = STRIDE / 13; // stance lasts 14 frames: 13 steps back
const PELVIS_Y = 252;
const BOB = 3;
const UPPER_LEG = 76, LOWER_LEG = 72, UPPER_ARM = 68, FOREARM = 64;
const fmt3 = (n) => Number(n.toFixed(3)) + 0;

function ik(hip, target, a, b, frontSign) {
  const vx = target.x - hip.x, vy = target.y - hip.y;
  const d = Math.min(Math.hypot(vx, vy), a + b - 0.001);
  const proj = (a * a - b * b + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, a * a - proj * proj));
  const ux = vx / Math.hypot(vx, vy), uy = vy / Math.hypot(vx, vy);
  // Perpendicular pointing +x when the chain points down.
  const px = uy * frontSign, py = -ux * frontSign;
  return { x: hip.x + proj * ux + h * px, y: hip.y + proj * uy + h * py };
}

function footAt(side, f) {
  // t: frames since this foot's contact (L contact 0, R contact 12)
  const contact = side === "L" ? 0 : 12;
  const t = ((f - contact) % N + N) % N;
  if (t <= 13) return { relX: STRIDE / 2 - TRAVEL * t, rise: 0 };
  // Swing frames t = 14..23 move toward the next contact at t = 24:
  // the foot is still clear of the ground on the last swing frame
  // and lands exactly on the contact frame.
  const p = (t - 13) / 11;
  return { relX: -STRIDE / 2 + STRIDE * p, rise: 6 * (1 - (2 * p - 1) ** 2) };
}

function buildCorrectCycle({ armSwap = false } = {}) {
  const frames = [];
  for (let f = 0; f <= N; f++) {
    const cyc = f % N;
    const pelvisY = PELVIS_Y + BOB * Math.cos((2 * Math.PI * (cyc - 2)) / 12);
    const pelvis = { x: 200, y: pelvisY };
    const joints = { pelvis };
    const ankleRel = {};
    for (const s of ["L", "R"]) {
      const foot = footAt(s, cyc);
      ankleRel[s] = foot.relX;
      const hip = { x: 200 + (s === "L" ? -12 : 12), y: pelvisY + 6 };
      const ankle = { x: 200 + foot.relX, y: 390 - foot.rise };
      joints[`hip${s}`] = hip;
      joints[`knee${s}`] = ik(hip, ankle, UPPER_LEG, LOWER_LEG, 1);
      joints[`ankle${s}`] = ankle;
      joints[`heel${s}`] = { x: ankle.x - 8.64, y: ankle.y + 10 };
      joints[`toe${s}`] = { x: ankle.x + 20.16, y: ankle.y + 10 };
    }
    for (const s of ["L", "R"]) {
      const opp = s === "L" ? "R" : "L";
      const src = armSwap ? s : opp;
      const shoulder = { x: 200 + (s === "L" ? -16 : 16), y: pelvisY - 64 };
      const wrist = { x: shoulder.x + 0.5 * ankleRel[src], y: shoulder.y + 126 };
      joints[`shoulder${s}`] = shoulder;
      joints[`elbow${s}`] = ik(shoulder, wrist, UPPER_ARM, FOREARM, -1);
      joints[`wrist${s}`] = wrist;
    }
    joints.head = { x: 200, y: pelvisY - 88 };
    const stored = {};
    for (const name of REQUIRED_JOINTS) {
      stored[name] = { x: fmt3(joints[name].x + TRAVEL * f), y: fmt3(joints[name].y) };
    }
    frames.push({ frame: f, joints: stored });
  }
  return {
    schema: "hme.telemetry/1.0",
    characterId: "fixture-correct-walk",
    characterVersion: 1,
    fps: 24,
    frameCount: frames.length,
    groundLineY: GROUND,
    travelSpeedPxPerFrame: TRAVEL,
    frames,
  };
}

const codes = (result) => result.failures.map((x) => x.code);

// --- the pass bar ------------------------------------------------------

test("sv3: the checker passes the hand-built correct 24-frame cycle", () => {
  const result = checkWalk(buildCorrectCycle());
  assert.equal(result.verdict, "specified checks passed", JSON.stringify(result.failures, null, 2));
  assert.deepEqual(result.measurements.contacts, { L: [0], R: [12] });
  assert.equal(result.measurements.footSlipPx, 0);
});

test("sv3: the checker fails today's rig v2 walk and names the missing phases", () => {
  const tallo = JSON.parse(readFileSync(new URL("./fixtures/character-tallo.json", import.meta.url), "utf8"));
  // Today's rig v2 walk is one static pose (the Dec 4 wiring proof
  // angles): there is no cycle in the rig yet. Key it once and hold
  // it for a full cycle, exactly what the engine renders today.
  const doc = structuredClone(tallo);
  doc.poses.push({
    id: "walk-static",
    states: [
      { part: "upperLegL", rotation: 28 }, { part: "lowerLegL", rotation: 10 },
      { part: "upperLegR", rotation: -24 }, { part: "lowerLegR", rotation: 26 },
      { part: "upperArmL", rotation: -20 }, { part: "upperArmR", rotation: 18 },
    ],
  });
  const boneScene = {
    schema: "hme.scene/1.0",
    meta: { id: "sv3-rig-walk", fps: 24, width: 854, height: 480, duration: 120, seed: 1, register: "dark" },
    fonts: [{ family: "Montserrat", weight: 700, src: "fonts/Montserrat-Bold.ttf" }],
    palette: { ground: "#101820", ink: "#f4f1ea", accent: { color: "#e8a33d", source: 0 } },
    nodes: doc.rig.bones.map((b, i) => ({
      id: b.id, type: "shape", parent: null, z: i + 1,
      box: { x: 100, y: 100, w: 60, h: 40 }, props: { kind: "rect", fill: "ink" },
    })),
    timeline: [], events: [],
  };
  const { telemetry } = expandCharacter2WithTelemetry(
    doc, [{ frame: 0, pose: "walk-static" }], boneScene, { duration: 25, fps: 24 });
  const result = checkWalk(telemetry);
  assert.equal(result.verdict, "failed", JSON.stringify(result.measurements, null, 2));
  assert.ok(codes(result).includes("PHASE_MISSING"), JSON.stringify(result.failures, null, 2));
  const phaseMessage = result.failures.find((x) => x.code === "PHASE_MISSING").message;
  assert.match(phaseMessage, /Missing|down|passing|up/);
});

test("sv3: canary 1, same-side arms, fails by name", () => {
  const result = checkWalk(buildCorrectCycle({ armSwap: true }));
  assert.equal(result.verdict, "failed");
  assert.ok(codes(result).includes("ARM_OPPOSITION"), JSON.stringify(result.failures, null, 2));
});

test("sv3: canary 2, 3 px foot slip, fails by name", () => {
  const telemetry = buildCorrectCycle();
  // Left foot is planted on frames 0 to 13. Push its support point
  // (heel and toe) 3 px sideways mid-stance and back, 1.5 px steps
  // so no other bar trips first.
  for (const [f, dx] of [[5, 1.5], [6, 3], [7, 1.5]]) {
    telemetry.frames[f].joints.heelL.x += dx;
    telemetry.frames[f].joints.toeL.x += dx;
  }
  const result = checkWalk(telemetry);
  assert.equal(result.verdict, "failed");
  assert.ok(codes(result).includes("FOOT_SLIP"), JSON.stringify(result.failures, null, 2));
  assert.ok(result.measurements.footSlipPx >= 3);
});

test("sv3: canary 3, flat hip, fails by name", () => {
  const telemetry = buildCorrectCycle();
  for (const frame of telemetry.frames) frame.joints.pelvis.y = PELVIS_Y;
  const result = checkWalk(telemetry);
  assert.equal(result.verdict, "failed");
  assert.ok(codes(result).includes("HIP_BOB"), JSON.stringify(result.failures, null, 2));
});

test("sv3: canary 4, wrong contact frame, fails by name", () => {
  const telemetry = buildCorrectCycle();
  // Delay the whole right leg and foot by 3 frames: its contact
  // moves from frame 12 to frame 15.
  for (const name of ["kneeR", "ankleR", "heelR", "toeR"]) {
    const seq = telemetry.frames.slice(0, N).map((fr) => fr.joints[name]);
    for (let f = 0; f < N; f++) {
      const src = seq[((f - 3) % N + N) % N];
      // Keep the stored x on this frame's travel advance: shift only
      // the body-frame position, by rebuilding from the source frame.
      telemetry.frames[f].joints[name] = {
        x: fmt3(src.x - TRAVEL * (((f - 3) % N + N) % N) + TRAVEL * f),
        y: src.y,
      };
    }
  }
  const result = checkWalk(telemetry);
  assert.equal(result.verdict, "failed");
  assert.ok(codes(result).includes("PHASE_TIMING"), JSON.stringify(result.failures, null, 2));
});

test("sv3: canary 5, one-frame leg snap, fails by name", () => {
  const telemetry = buildCorrectCycle();
  telemetry.frames[10].joints.kneeL.x += 12;
  const result = checkWalk(telemetry);
  assert.equal(result.verdict, "failed");
  assert.ok(codes(result).includes("CONTINUITY"), JSON.stringify(result.failures, null, 2));
});

test("sv3: telemetry with a missing joint is not testable, never passed", () => {
  const telemetry = buildCorrectCycle();
  delete telemetry.frames[3].joints.ankleR;
  const result = checkWalk(telemetry);
  assert.equal(result.verdict, "not_testable");
  assert.equal(result.failures[0].code, "NOT_TESTABLE");
});
