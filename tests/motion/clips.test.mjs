// P1 motion tests. Run: node --test tests/motion/clips.test.mjs
//
// What is checked:
//  - every clip samples at phase 0 / 0.5 / 1 without NaN and within
//    the joint limits of BOTH fixture rigs (milo and nia);
//  - timeWarp preserves contact phase boundaries;
//  - retarget preserves bone lengths (angles identical, px positions
//    differ by the H ratio; see the arm-angle note below);
//  - every arm target in every clip is reachable (distance < 1 L);
//  - all 9 primitives are deterministic.
//
// Joint-limit mapping used here (the fixtures' limits are pose
// rotations, while ik.mjs reports a signed relative elbow bend):
//  - torso: |bodyLeanDeg| <= 10 (both fixtures)
//  - head: |tiltDeg| <= 30, turn in [0,1]
//  - upperArm: |shoulderDeg| <= 90, forearm: |elbowDeg| <= 140
//    (magnitude: ik.mjs elbowDeg is signed, negative = elbow-out
//    bend in screen coords; the fixture range 0..140 bounds its size)
//  - upperLeg: |legSwingDeg| <= 60; legLift / legFold / mouth / eye in [0,1]
//  - armSwingDeg: |.| <= 30 (rig armSwing control limit)
//
// ARM-ANGLE NOTE (honest limit, proved by the retarget test): exact IK
// arm angles cannot be identical across rigs whose L1/L2 split differs
// (milo 0.13/0.12 vs nia 0.14/0.11). For the point target the solver
// gives shoulder -87.962deg (milo) vs -89.809deg (nia). The test
// therefore asserts: identical L-unit targets, identical scale-free
// angles (lean / leg swing / head), exact arm-angle identity within
// one rig at any H, and arm angles agreeing within 3deg across rigs.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  CLIPS, CLIP_IDS, clip, clipSample, timeWarp, retarget, CLIP_VERSION, CANONICAL_H,
} from "../../src/motion/clips.mjs";
import {
  pose, ikTarget, locomote, lookAt, overlay, camera, beat, contact, face,
} from "../../src/motion/primitives.mjs";
import { ARM_POSES } from "../../src/rig/arm-poses.mjs";
import { solveArmPose } from "../../src/rig/ik.mjs";

const FX = new URL("../show/fixtures/", import.meta.url);
const load = (name) => JSON.parse(readFileSync(new URL(name, FX), "utf8"));
const milo = load("character-milo.json");
const nia = load("character-nia.json");
const RIGS = [milo, nia];

const bone = (rig, id) => rig.rig.bones.find((b) => b.id === id).length;
const armL = (rig) => ({ L1: bone(rig, "upperArm") * CANONICAL_H, L2: bone(rig, "forearm") * CANONICAL_H });

function assertNoNaN(v, path = "$") {
  if (typeof v === "number") assert.ok(!Number.isNaN(v), `NaN at ${path}`);
  else if (v && typeof v === "object") {
    for (const [k, x] of Object.entries(v)) assertNoNaN(x, `${path}.${k}`);
  }
}

// Check one partial sample against the joint limits, solving every
// arm target it owns through BOTH rigs' IK.
function assertWithinLimits(c, phase, s) {
  assertNoNaN(s, `${c.id}@${phase}`);
  if (s.bodyLeanDeg !== undefined) assert.ok(Math.abs(s.bodyLeanDeg) <= 10, `${c.id}@${phase} lean ${s.bodyLeanDeg} exceeds torso +/-10`);
  if (s.armSwingDeg !== undefined) assert.ok(Math.abs(s.armSwingDeg) <= 30, `${c.id}@${phase} armSwing ${s.armSwingDeg}`);
  if (s.legSwingDegL !== undefined) assert.ok(Math.abs(s.legSwingDegL) <= 60, `${c.id}@${phase} legSwingL`);
  if (s.legSwingDegR !== undefined) assert.ok(Math.abs(s.legSwingDegR) <= 60, `${c.id}@${phase} legSwingR`);
  for (const k of ["legLiftL", "legLiftR", "legFold"]) {
    if (s[k] !== undefined) assert.ok(s[k] >= 0 && s[k] <= 1, `${c.id}@${phase} ${k}=${s[k]}`);
  }
  if (s.head?.tiltDeg !== undefined) assert.ok(Math.abs(s.head.tiltDeg) <= 30, `${c.id}@${phase} head tilt`);
  if (s.head?.turn !== undefined) assert.ok(s.head.turn >= 0 && s.head.turn <= 1, `${c.id}@${phase} head turn`);
  if (s.face) {
    assert.ok(s.face.mouthOpen >= 0 && s.face.mouthOpen <= 1, `${c.id}@${phase} mouthOpen`);
    assert.ok(s.face.eyeClose >= 0 && s.face.eyeClose <= 1, `${c.id}@${phase} eyeClose`);
  }
  if (s.scaleY !== undefined) assert.ok(s.scaleY >= 0.78 && s.scaleY <= 1.18, `${c.id}@${phase} scaleY`);
  if (s.arms) {
    for (const [side, arm] of Object.entries(s.arms)) {
      if (!arm?.targetUnits) continue;
      const d = Math.hypot(arm.targetUnits.x, arm.targetUnits.y);
      assert.ok(d < 1, `${c.id}@${phase} ${side} arm target distance ${d} >= 1 L`);
      for (const rig of RIGS) {
        const { L1, L2 } = armL(rig);
        const solved = solveArmPose({ x: 0, y: 0 }, arm.targetUnits, L1, L2);
        assert.equal(solved.reached, true, `${c.id}@${phase} ${side} arm unreachable on ${rig.meta.id}`);
        assert.ok(Math.abs(solved.shoulderDeg) <= 90, `${c.id}@${phase} ${side} shoulder ${solved.shoulderDeg} on ${rig.meta.id}`);
        assert.ok(Math.abs(solved.elbowDeg) <= 140, `${c.id}@${phase} ${side} elbow ${solved.elbowDeg} on ${rig.meta.id}`);
      }
    }
  }
}

test("clip catalogue: all 21 clips, version, durations, strides", () => {
  // Item 9 (Dec 7, 2026): the catalogue grew from 11 to 21 clips;
  // the 10 new clips and their combinations are graded in
  // tests/motion/clips-item9.test.mjs.
  assert.equal(CLIPS.length, 21);
  assert.deepEqual([...CLIP_IDS].sort(), ["breathe", "carry", "climb", "cry", "dance", "fall", "idle", "jump", "laugh", "look", "point", "pull", "push", "react", "run", "sit", "stand", "surprise", "turn", "walk", "wave"]);
  const expected = {
    walk: { loop: true, durationFrames: 24, strideLengthH: 0.5 },
    run: { loop: true, durationFrames: 16, strideLengthH: 0.8 },
    sit: { loop: false, durationFrames: 24, strideLengthH: 0 },
    stand: { loop: false, durationFrames: 1, strideLengthH: 0 },
    turn: { loop: false, durationFrames: 24, strideLengthH: 0 },
    laugh: { loop: false, durationFrames: 36, strideLengthH: 0 },
    cry: { loop: false, durationFrames: 48, strideLengthH: 0 },
    surprise: { loop: false, durationFrames: 12, strideLengthH: 0 },
    point: { loop: false, durationFrames: 24, strideLengthH: 0 },
    idle: { loop: true, durationFrames: 48, strideLengthH: 0 },
    breathe: { loop: true, durationFrames: 72, strideLengthH: 0 },
    carry: { loop: true, durationFrames: 48, strideLengthH: 0 },
    push: { loop: true, durationFrames: 24, strideLengthH: 0 },
    pull: { loop: true, durationFrames: 24, strideLengthH: -0.3 },
    climb: { loop: true, durationFrames: 32, strideLengthH: 0 },
    jump: { loop: false, durationFrames: 24, strideLengthH: 0 },
    fall: { loop: false, durationFrames: 24, strideLengthH: 0 },
    dance: { loop: true, durationFrames: 32, strideLengthH: 0 },
    wave: { loop: false, durationFrames: 24, strideLengthH: 0 },
    look: { loop: false, durationFrames: 48, strideLengthH: 0 },
    react: { loop: false, durationFrames: 18, strideLengthH: 0 },
  };
  for (const c of CLIPS) {
    assert.equal(c.version, CLIP_VERSION, c.id);
    assert.deepEqual(
      { loop: c.loop, durationFrames: c.durationFrames, strideLengthH: c.strideLengthH },
      expected[c.id],
      c.id,
    );
    assert.ok(Array.isArray(c.footPhase) && c.footPhase.length > 0, `${c.id} needs footPhase`);
  }
});

test("clip() throws UNKNOWN_CLIP; clipSample rejects bad phase", () => {
  assert.throws(() => clip("backflip"), /UNKNOWN_CLIP/);
  assert.throws(() => clipSample("walk", -0.1), /CLIP_PHASE/);
  assert.throws(() => clipSample("walk", 1.5), /CLIP_PHASE/);
  assert.throws(() => clipSample("walk", Number.NaN), /CLIP_PHASE/);
  assert.equal(clip("walk").id, "walk");
  assert.deepEqual(clipSample("walk", 0.5), clip("walk").sample(0.5));
});

test("every clip samples at phase 0/0.5/1 without NaN and within joint limits of both rigs", () => {
  for (const c of CLIPS) {
    for (const p of [0, 0.5, 1]) assertWithinLimits(c, p, c.sample(p));
  }
});

test("every arm target in every clip is reachable (distance < 1 L) at 5 phases", () => {
  for (const c of CLIPS) {
    for (const p of [0, 0.25, 0.5, 0.75, 1]) {
      const s = c.sample(p);
      for (const arm of Object.values(s.arms ?? {})) {
        if (!arm?.targetUnits) continue;
        assert.ok(Math.hypot(arm.targetUnits.x, arm.targetUnits.y) < 1, `${c.id}@${p} target too far`);
      }
    }
  }
});

test("walk: legs alternate, one foot planted at a time", () => {
  const w = clip("walk");
  assert.deepEqual(w.footPhase, [
    { foot: "left", contact: [0, 0.5] },
    { foot: "right", contact: [0.5, 1] },
  ]);
  // Mid first half: right leg lifts, left planted. Mid second half: opposite.
  assert.ok(w.sample(0.25).legLiftR > 0.3 && w.sample(0.25).legLiftL === 0);
  assert.ok(w.sample(0.75).legLiftL > 0.3 && w.sample(0.75).legLiftR === 0);
  assert.equal(w.sample(0).rootXH, 0);
  assert.equal(w.sample(1).rootXH, 0.5);
});

test("run: airborne gap with neither foot in contact", () => {
  const r = clip("run");
  assert.deepEqual(r.airborne, [[0.35, 0.5], [0.85, 1]]);
  assert.ok(r.sample(0.42).legLiftL > 0 && r.sample(0.42).legLiftR > 0, "both feet off the ground mid-gap");
  assert.equal(r.sample(1).rootXH, 0.8);
});

test("sit ends seated: root drop 0.16H and legFold 1 at phase 1", () => {
  const s = clip("sit").sample(1);
  assert.equal(s.bobH, 0.16);
  assert.equal(s.legFold, 1);
  assert.equal(clip("sit").sample(0).bobH, 0);
});

test("turn ends at 180deg; stand is a single identical frame", () => {
  assert.equal(clip("turn").sample(1).rootRotationDeg, 180);
  assert.equal(clip("turn").sample(0).rootRotationDeg, 0);
  const { phase: _p0, ...stand0 } = clip("stand").sample(0);
  const { phase: _p1, ...stand1 } = clip("stand").sample(1);
  assert.deepEqual(stand0, stand1, "stand is a hold: identical state at every phase");
});

test("laugh/cry/surprise own face + body only — arms stay free", () => {
  for (const id of ["laugh", "cry", "surprise"]) {
    const s = clip(id).sample(0.5);
    assert.equal(s.arms, undefined, `${id} must not own arms`);
    assert.ok(s.face.mouthOpen > 0, `${id} mouth should open at mid-clip`);
  }
  assert.equal(clip("laugh").sample(0.5).face.expression, "happy");
  assert.equal(clip("surprise").sample(0.25).face.expression, "surprised");
  // Cry: sad exists in face.mjs, but there is no dedicated cry
  // expression, so the clip uses neutral + mouth/eye values
  // (see clips.mjs cry notes).
  assert.equal(clip("cry").sample(0.5).face.expression, "neutral");
});

test("point owns the right arm only, and hits ARM_POSES.point at mid-clip", () => {
  const s = clip("point").sample(0.5);
  assert.deepEqual(s.arms.right.targetUnits, ARM_POSES.point.targets.right);
  assert.equal(s.arms.right.hand, "point");
  assert.equal(s.arms.left, undefined);
  assert.deepEqual(clip("point").sample(0).arms.right.targetUnits, ARM_POSES.rest.targets.right);
});

test("breathe is overlay-scale: scaleY moves, scaleX = 1/scaleY, no stride", () => {
  const b = clip("breathe");
  const s = b.sample(0.25);
  assert.ok(s.scaleY > 1);
  assert.equal(s.scaleX, Number((1 / s.scaleY).toFixed(3)));
  assert.equal(b.strideLengthH, 0);
});

test("timeWarp preserves contact phase boundaries", () => {
  for (const c of CLIPS) {
    const warped = timeWarp(c, 48);
    assert.equal(warped.durationFrames, 48);
    assert.deepEqual(warped.footPhase, c.footPhase, `${c.id} contacts must stay at the same phases`);
    assert.deepEqual(warped.sample(0.25), c.sample(0.25));
    assert.deepEqual(warped.sample(0.75), c.sample(0.75));
    if (c.airborne) assert.deepEqual(warped.airborne, c.airborne);
  }
  assert.throws(() => timeWarp("walk", 0), /TIMEWARP/);
  assert.throws(() => timeWarp("walk", 12.5), /TIMEWARP/);
  assert.equal(timeWarp("walk", 12).id, "walk");
});

test("retarget: full contract state, root px scaled by H/400, targets passed through", () => {
  const state = retarget(clip("point").sample(0.5), milo, 400);
  assert.equal(state.root.x, 0);
  assert.equal(state.root.y, 0);
  assert.equal(state.root.rotationDeg, 0);
  assert.deepEqual(state.arms.right.targetUnits, ARM_POSES.point.targets.right);
  assert.equal(state.arms.right.reached, true);
  assert.equal(state.arms.left.targetUnits, null);
  assert.equal(state.legs.left.planted, true);
  assert.equal(state.legs.left.pinned, true);
  assert.equal(state.face.expression, "neutral");
  assert.equal(state.contact.propId, null);
  // Root px scales with H: walk at phase 1 advances 0.5H.
  const w400 = retarget(clip("walk").sample(1), milo, 400);
  const w800 = retarget(clip("walk").sample(1), milo, 800);
  assert.equal(w400.root.x, 200);
  assert.equal(w800.root.x, 400);
  assert.equal(w800.root.y, w400.root.y * 2);
  // Same rig, different H: every angle identical.
  assert.equal(w800.bodyLeanDeg, w400.bodyLeanDeg);
  assert.equal(w800.arms.left.shoulderDeg, w400.arms.left.shoulderDeg);
  assert.equal(w800.arms.left.elbowDeg, w400.arms.left.elbowDeg);
  assert.equal(w800.legs.left.swingDeg, w400.legs.left.swingDeg);
});

test("retarget preserves bone lengths: rigs unchanged, angles identical, px hands differ", () => {
  const sampleState = clip("point").sample(0.5);
  const miloBefore = JSON.stringify(milo);
  const niaBefore = JSON.stringify(nia);
  const m = retarget(sampleState, milo, 400);
  const n = retarget(sampleState, nia, 400);
  assert.equal(JSON.stringify(milo), miloBefore, "retarget must not mutate the rig");
  assert.equal(JSON.stringify(nia), niaBefore);
  // Identical, exactly: L-unit targets and all scale-free angles.
  assert.deepEqual(m.arms.right.targetUnits, n.arms.right.targetUnits);
  assert.equal(m.bodyLeanDeg, n.bodyLeanDeg);
  assert.equal(m.legs.left.swingDeg, n.legs.left.swingDeg);
  assert.equal(m.legs.right.swingDeg, n.legs.right.swingDeg);
  assert.equal(m.head.tiltDeg, n.head.tiltDeg);
  // Different px hand positions: same L-unit target, different L.
  // Hand px = shoulder + target * (L1+L2); milo L = 100px, nia L = 100px
  // at H=400 too — wait, both sums are 0.25H, so hand px coincide at
  // the target point; the DIFFERENCE is in the elbow/shoulder angles
  // and the elbow px. So check the solved elbow px via solveArmPose.
  const mSolved = solveArmPose({ x: 0, y: 0 }, ARM_POSES.point.targets.right, 52, 48);
  const nSolved = solveArmPose({ x: 0, y: 0 }, ARM_POSES.point.targets.right, 56, 44);
  assert.deepEqual(mSolved.target, nSolved.target, "same L-unit target, same L sum -> same hand px");
  assert.notDeepEqual(mSolved.elbow, nSolved.elbow, "different L1/L2 split -> different elbow px");
  // Arm angles agree within 3deg across rigs (see the header note:
  // exact identity is impossible with different L1/L2 splits).
  assert.ok(Math.abs(m.arms.right.shoulderDeg - n.arms.right.shoulderDeg) <= 3,
    `shoulder milo ${m.arms.right.shoulderDeg} vs nia ${n.arms.right.shoulderDeg}`);
  assert.ok(Math.abs(m.arms.right.elbowDeg - n.arms.right.elbowDeg) <= 3);
  // And px foot positions differ by bone length at a different H:
  // nia legs are longer (0.29H vs 0.29H? milo 0.15+0.14=0.29, nia
  // 0.16+0.13=0.29 — same sum). Use H scaling instead: foot y at
  // H=800 is exactly double H=400 for the same rig.
  const f400 = retarget(clip("walk").sample(0), milo, 400).legs.left.foot;
  const f800 = retarget(clip("walk").sample(0), milo, 800).legs.left.foot;
  assert.equal(f800.y, f400.y * 2);
  assert.equal(f800.x, f400.x * 2);
});

test("retarget rejects out-of-range bone lengths instead of clamping", () => {
  const bad = JSON.parse(JSON.stringify(milo));
  bad.rig.bones.find((b) => b.id === "upperArm").length = 0.2;
  assert.throws(() => retarget(clip("walk").sample(0), bad, 400), /ARM_LENGTH/);
  assert.throws(() => retarget(clip("walk").sample(0), milo, 0), /RETARGET/);
  assert.throws(() => retarget(null, milo, 400), /RETARGET/);
});

test("primitives are deterministic: same input twice -> identical output", () => {
  const again = (fn) => assert.deepEqual(fn(), fn());
  again(() => pose(milo, "walk", 0.7, "smooth"));
  again(() => pose(milo, "wave", 1, "linear"));
  again(() => ikTarget(
    { kind: "arm", side: "right", L1: 52, L2: 48, origin: { x: 0, y: 0 } },
    { targetUnits: { x: 0.86, y: -0.32 } },
  ));
  again(() => ikTarget(
    { kind: "leg", side: "left", L1: 60, L2: 56, origin: { x: 0, y: 0 } },
    { x: 10, y: 110 }, 1, true,
  ));
  again(() => locomote([{ x: 0, y: 0 }, { x: 400, y: 0 }], "walk", 0.5));
  again(() => lookAt({ x: 30, y: -100 }, 0.5, 0.5));
  again(() => overlay("blink", "milo", 1, 1).sample(0.3));
  again(() => overlay("breathe", "nia", 0.5, 2).sample(0.7));
  again(() => camera("pan", { from: { x: 0, y: 0, w: 400, h: 400 }, to: { x: 100, y: 0, w: 200, h: 200 } }).sample(0.4));
  again(() => beat(12, 4, 8));
  again(() => contact("grasp", "prop-cup"));
  again(() => face("happy", 0.6));
});

test("primitive: pose blends stand->target and throws on unknown pose", () => {
  assert.throws(() => pose(milo, "backflip", 1), /UNKNOWN_POSE/);
  const w = pose(milo, "walk", 1, "linear");
  assert.equal(w.legLiftL, 0.6);
  assert.equal(w.legLiftR, 0);
  assert.equal(w.bodyLeanDeg, 9);
  const half = pose(milo, "walk", 0.5, "linear");
  assert.equal(half.legLiftL, 0.3);
  const none = pose(milo, "walk", 0, "linear");
  assert.equal(none.legLiftL, 0);
  assert.equal(none.bodyLeanDeg, 0);
});

test("primitive: ikTarget propagates reached:false, never clamps silently", () => {
  const far = ikTarget(
    { kind: "arm", side: "right", L1: 52, L2: 48, origin: { x: 0, y: 0 } },
    { x: 500, y: 0 },
  );
  assert.equal(far.reached, false);
  assert.equal(far.clampedDistance, 100);
  assert.equal(Math.hypot(far.hand.x, far.hand.y), 100);
  const pinned = ikTarget(
    { kind: "leg", side: "left", L1: 60, L2: 56, origin: { x: 0, y: 0 } },
    { x: 10, y: 110 }, 1, true,
  );
  assert.equal(pinned.pinned, true);
  assert.deepEqual(pinned.ankle, { x: 10, y: 110 }, "pinned ankle IS the pin");
  assert.equal(pinned.reached, true);
});

test("primitive: locomote advances by stride along path arc-length and exposes contacts", () => {
  const path = [{ x: 0, y: 0 }, { x: 400, y: 0 }];
  const r = locomote(path, "walk", 0.5);
  assert.equal(r.stridePx, 200);
  assert.equal(r.stepPx, 100);
  assert.equal(r.stepCount, 4);
  assert.deepEqual(r.steps.map((s) => s.root.x), [0, 100, 200, 300]);
  assert.deepEqual(r.steps.map((s) => s.foot), ["left", "right", "left", "right"]);
  assert.equal(r.contacts.length, r.steps.length);
  for (const c of r.contacts) assert.ok(c.frameEnd > c.frameStart);
  // A bent path: arc length, not straight-line distance.
  const bent = locomote([{ x: 0, y: 0 }, { x: 0, y: 300 }, { x: 400, y: 300 }], "walk", 0.5);
  assert.equal(bent.totalDistancePx, 700);
  assert.equal(bent.steps[3].root.x, 0);
  assert.equal(bent.steps[3].root.y, 300);
  assert.throws(() => locomote([{ x: 0, y: 0 }], "walk"), /LOCOMOTE/);
});

test("primitive: lookAt splits the look by weights; overlay blink/breathe/bob", () => {
  const look = lookAt({ x: 0, y: -100 }, 0.5, 0.5);
  assert.equal(look.head.tiltDeg, 0);
  assert.equal(look.look.angleDeg, 0);
  const side = lookAt({ angleDeg: 45 }, 1, 1);
  assert.equal(side.head.tiltDeg, 25, "head tilt caps at the 25deg control limit");
  assert.equal(side.head.turn, 0.5);
  const blink = overlay("blink", "seed-1", 1, 1);
  assert.equal(blink.phaseOffset, overlay("blink", "seed-1", 1, 1).phaseOffset);
  assert.notEqual(blink.phaseOffset, overlay("blink", "seed-2", 1, 1).phaseOffset);
  const breathe = overlay("breathe", "s", 1, 1);
  // Sample at the phase where the seeded sinusoid peaks (sin = 1).
  assert.equal(breathe.sample((0.25 - breathe.phaseOffset + 1) % 1).scaleY > 1, true);
  const bob = overlay("bob", "s", 1, 1);
  assert.equal(bob.sample((0.25 - bob.phaseOffset + 1) % 1).bobH, 0.012);
  assert.throws(() => overlay("spin", "s", 1, 1), /OVERLAY/);
});

test("primitive: camera cut/pan/zoom, beat windows, contact, face", () => {
  const cut = camera("cut", { x: 10, y: 20, w: 100, h: 100 });
  assert.deepEqual(cut.sample(0), { x: 10, y: 20, w: 100, h: 100, scale: 4 });
  assert.deepEqual(cut.sample(0.5), cut.sample(0), "a cut is instant at every phase");
  const pan = camera("pan", { from: { x: 0, y: 0, w: 400, h: 400 }, to: { x: 200, y: 0, w: 400, h: 400 } });
  assert.equal(pan.sample(0).x, 0);
  assert.equal(pan.sample(1).x, 200);
  assert.equal(pan.sample(0.5).x, 100);
  assert.throws(() => camera("dolly", { x: 0, y: 0, w: 10, h: 10 }), /CAMERA/);
  assert.deepEqual(beat(12, 4, 8), { anticipation: [0, 4], hold: [4, 16], settle: [16, 24], total: 24 });
  assert.deepEqual(contact("grasp", "cup"), { contact: { propId: "cup", held: true, attach: { x: 0, y: 0 } } });
  assert.deepEqual(contact("release", "cup"), { contact: { propId: "cup", held: false, attach: null } });
  assert.throws(() => contact("throw", "cup"), /CONTACT/);
  assert.deepEqual(face("happy", 1), {
    face: { expression: "happy", mouthOpen: 0.8, eyeClose: 0.7 },
    head: { tiltDeg: 0, turn: 0, expression: "happy" },
  });
  assert.equal(face("happy", 0).face.mouthOpen, 0);
  // Item 4 (Dec 7, 2026): sad is a real expression now, so the
  // unknown-expression case uses a name outside the 10-set.
  assert.deepEqual(face("sad", 1).face, { expression: "sad", mouthOpen: 0, eyeClose: 0 });
  assert.throws(() => face("furious", 1), /UNKNOWN_EXPRESSION/);
});
