// Motion primitives — P1. Pure, deterministic functions. None of them
// writes a scene; each returns a partial motion state (same field names
// as the clip partials in ./clips.mjs) or a solved value. All numbers
// are rounded to 3 decimals.
//
// Shared notes:
// - Angles are degrees, scale-free. Px values scale by H/400 at
//   retarget time; primitives themselves work in the units their
//   inputs use and say so per function.
// - "Never silently clamp": every function that can fail to reach a
//   target throws on invalid input and propagates `reached: false`
//   (with clampedDistance where the IK solver reports it) instead of
//   quietly moving the target.
// - Ease names: "linear" | "smooth" (smoothstep) | "easeIn" |
//   "easeOut" | "easeInOut". Unknown ease names throw.

import { ARM_POSES } from "../rig/arm-poses.mjs";
import { solveTwoBone, solveArmPose, solve3DFootLockedIK } from "../rig/ik.mjs";
import { POSE_PRESETS } from "../draw/rig.mjs";
import { EXPRESSIONS } from "../draw/face.mjs";
import { CLIP_VERSION, CANONICAL_H, clip, resolveClip } from "./clips.mjs";

const r3 = (n) => Number(n.toFixed(3)) + 0;
const clamp01 = (v) => Math.min(1, Math.max(0, v));
const TAU = Math.PI * 2;

export const EASES = Object.freeze(["linear", "smooth", "easeIn", "easeOut", "easeInOut"]);
export function applyEase(name, t) {
  const x = clamp01(t);
  switch (name) {
    case "linear": return r3(x);
    case "smooth":
    case "easeInOut": return r3(x * x * (3 - 2 * x));
    case "easeIn": return r3(x * x);
    case "easeOut": return r3(1 - (1 - x) * (1 - x));
    default: throw new Error(`UNKNOWN_EASE "${name}"; known: ${EASES.join(", ")}`);
  }
}
function checkWeight(name, w) {
  if (typeof w !== "number" || Number.isNaN(w) || w < 0 || w > 1) {
    throw new Error(`PRIMITIVE: ${name} must be 0 to 1, got ${w}`);
  }
  return w;
}
/** Deterministic FNV-1a hash of a string seed -> [0,1). */
export function hashSeed(seed) {
  const s = String(seed);
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return ((h >>> 0) % 10000) / 10000;
}

const DOWN = { left: { x: -0.04, y: 0.97 }, right: { x: 0.04, y: 0.97 } };
const UP = { left: { x: -0.32, y: -0.9 }, right: { x: 0.32, y: -0.9 } }; // ARM_POSES.up
const lerp = (a, b, t) => a + (b - a) * t;
const lerpTarget = (a, b, t) => ({ x: r3(lerp(a.x, b.x, t)), y: r3(lerp(a.y, b.y, t)) });
function rotateTarget(t, deg) {
  const r = (deg * Math.PI) / 180;
  const c = Math.cos(r);
  const s = Math.sin(r);
  return { x: r3(t.x * c - t.y * s), y: r3(t.x * s + t.y * c) };
}

// ------------------------------------------------------------------ pose
// pose(rig, poseId, weight, ease): blend from the stand preset toward
// the named POSE_PRESETS preset (stand/walk/hop/sit/sleepy/wave/run)
// by eased weight. `rig` is accepted for signature compatibility with
// the compiler (pose ids are rig-independent); it is not mutated and
// its bone lengths are never read — this primitive only blends
// scale-free preset parameters. Throws UNKNOWN_POSE.
// NOTE: pose() reproduces POSE_PRESETS faithfully, including the P0
// run preset's bodyLean 0.9 = 12deg, which exceeds the fixtures'
// +/-10deg torso limit. That excess is inherited from P0, not added
// here; the CLIPS in ./clips.mjs keep lean <= 8deg for that reason.
export function pose(_rig, poseId, weight, ease = "smooth") {
  const target = POSE_PRESETS[poseId];
  if (!target) throw new Error(`UNKNOWN_POSE "${poseId}"; known: ${Object.keys(POSE_PRESETS).join(", ")}`);
  const w = applyEase(ease, checkWeight("weight", weight));
  const a = POSE_PRESETS.stand.params;
  const b = target.params;
  const mix = (k) => r3(lerp(a[k], b[k], w));
  const armTarget = (side, raiseKey, swingKey) => {
    const raise = mix(raiseKey);
    const swingDeg = r3((mix(swingKey) - 0.5) * 2 * 30);
    const base = lerpTarget(side === "left" ? DOWN.left : DOWN.right, side === "left" ? UP.left : UP.right, raise);
    return { targetUnits: rotateTarget(base, side === "left" ? swingDeg : -swingDeg), hand: "mitt" };
  };
  const squash = mix("squashStretch");
  const scaleY = r3(squash <= 0.5 ? 0.78 + (1 - 0.78) * (squash / 0.5) : 1 + 0.18 * ((squash - 0.5) / 0.5));
  return {
    bodyLeanDeg: r3((mix("bodyLean") - 0.5) * 2 * 15),
    bobH: r3(mix("legFold") * 0.16),
    armSwingDeg: r3(((mix("armSwingL") + mix("armSwingR")) / 2 - 0.5) * 2 * 30),
    legLiftL: mix("legLiftL"),
    legLiftR: mix("legLiftR"),
    legSwingDegL: r3(mix("legLiftL") * 35),
    legSwingDegR: r3(mix("legLiftR") * 35),
    legFold: mix("legFold"),
    arms: {
      left: armTarget("left", "armRaiseL", "armSwingL"),
      right: armTarget("right", "armRaiseR", "armSwingR"),
    },
    head: { tiltDeg: r3((mix("headTilt") - 0.5) * 2 * 25), turn: mix("headTurn") },
    face: { expression: "neutral", mouthOpen: mix("mouthOpen"), eyeClose: mix("eyeClose") },
    scaleY,
    scaleX: r3(1 / scaleY), // volume preserved (rig squash rule)
  };
}

// -------------------------------------------------------------- ikTarget
// ikTarget(limb, worldPos, poleDir, pin)
//   limb: { kind: "arm"|"leg", side: "left"|"right", L1, L2, origin:{x,y} }
//         (L1/L2 in px; origin is the shoulder for arms, the hip for legs)
//   worldPos: {x,y} scene px — the hand target, or the foot pin. For an
//         arm it may instead be { targetUnits:{x,y} } (L units, as in
//         arm-poses.mjs); then solveArmPose is used.
//   poleDir: bend hint — a number (bendSign, +1 forward / -1 back) or a
//         {x,y} direction; only the sign / dominant axis is used, and
//         only for legs (arms always bend elbow-below-the-line, the
//         ik.mjs rule).
//   pin: for legs, true (or a {x,y} pin, which overrides worldPos)
//         means the foot is locked with solve3DFootLockedIK; the
//         returned ankle IS the pin. For arms pin is ignored.
// Returns a solved value; `reached: false` is propagated, never
// clamped silently, and `clampedDistance` is included when the solver
// reports one.
export function ikTarget(limb, worldPos, poleDir, pin) {
  if (!limb || typeof limb !== "object") throw new Error("IK_TARGET: limb must be {kind, side, L1, L2, origin}");
  const { kind, side, L1, L2, origin } = limb;
  if (kind !== "arm" && kind !== "leg") throw new Error(`IK_TARGET: limb.kind must be "arm" or "leg", got ${kind}`);
  if (side !== "left" && side !== "right") throw new Error(`IK_TARGET: limb.side must be "left" or "right", got ${side}`);
  if (!(L1 > 0 && L2 > 0)) throw new Error("IK_TARGET: limb L1 and L2 must be > 0");
  if (!origin || typeof origin.x !== "number" || typeof origin.y !== "number") {
    throw new Error("IK_TARGET: limb.origin must be {x, y}");
  }
  const bendSign = typeof poleDir === "number" ? (poleDir >= 0 ? 1 : -1)
    : poleDir && typeof poleDir.x === "number" ? (poleDir.x >= 0 ? 1 : -1) : 1;
  if (kind === "arm") {
    if (worldPos && worldPos.targetUnits) {
      const solved = solveArmPose(origin, worldPos.targetUnits, L1, L2);
      return {
        limb: { kind, side }, origin: { ...origin },
        targetUnits: { ...worldPos.targetUnits }, target: solved.target,
        hand: solved.target, elbow: solved.elbow,
        shoulderDeg: solved.shoulderDeg, elbowDeg: solved.elbowDeg,
        reached: solved.reached, clampedDistance: solved.clampedDistance, pinned: false,
      };
    }
    if (!worldPos || typeof worldPos.x !== "number" || typeof worldPos.y !== "number") {
      throw new Error("IK_TARGET: worldPos must be {x, y} or {targetUnits}");
    }
    const solved = solveTwoBone(origin, worldPos, L1, L2);
    const dx = worldPos.x - origin.x;
    const dy = worldPos.y - origin.y;
    const d = Math.hypot(dx, dy) || 1;
    const hand = {
      x: r3(origin.x + (dx / d) * solved.clampedDistance),
      y: r3(origin.y + (dy / d) * solved.clampedDistance),
    };
    return {
      limb: { kind, side }, origin: { ...origin },
      target: { x: r3(worldPos.x), y: r3(worldPos.y) },
      hand,
      elbow: solved.elbow, shoulderDeg: solved.shoulderDeg, elbowDeg: solved.elbowDeg,
      reached: solved.reached, clampedDistance: solved.clampedDistance, pinned: false,
    };
  }
  // Leg.
  const pinPos = pin && typeof pin.x === "number" && typeof pin.y === "number" ? pin : worldPos;
  if (!pinPos || typeof pinPos.x !== "number" || typeof pinPos.y !== "number") {
    throw new Error("IK_TARGET: leg worldPos/pin must be {x, y}");
  }
  if (pin) {
    const solved = solve3DFootLockedIK(origin, pinPos, L1, L2, { bendSign });
    return {
      limb: { kind, side }, origin: { ...origin },
      target: { x: r3(pinPos.x), y: r3(pinPos.y) },
      foot: solved.ankle, ankle: solved.ankle, knee: solved.knee,
      kneeAngleDeg: solved.kneeAngleDeg, sideBlend: solved.sideBlend,
      reached: solved.reached, pinned: true,
    };
  }
  const solved = solveTwoBone(origin, pinPos, L1, L2);
  const dx = pinPos.x - origin.x;
  const dy = pinPos.y - origin.y;
  const d = Math.hypot(dx, dy) || 1;
  const ankle = {
    x: r3(origin.x + (dx / d) * solved.clampedDistance),
    y: r3(origin.y + (dy / d) * solved.clampedDistance),
  };
  return {
    limb: { kind, side }, origin: { ...origin },
    target: { x: r3(pinPos.x), y: r3(pinPos.y) },
    foot: ankle, ankle, knee: solved.elbow,
    shoulderDeg: solved.shoulderDeg, elbowDeg: solved.elbowDeg,
    reached: solved.reached, clampedDistance: solved.clampedDistance, pinned: false,
  };
}

// -------------------------------------------------------------- locomote
// locomote(path, gaitClip, strideLenH, figureHeightPx = 400)
//   path: polyline [{x,y}, ...] in scene px (at least 2 points).
//   gaitClip: a clip object or id (walk/run); its footPhase supplies
//     the contact intervals, its durationFrames the frames per cycle.
//   strideLenH: stride per cycle in H units (defaults to the clip's).
// The root advances strideLenH * H px per step ALONG THE PATH's
// arc length — never by time alone. One step = one footfall; a walk
// cycle is 2 steps, so each step advances strideLenH*H/2 px.
// Returns { steps, contacts, totalDistancePx, stridePx, stepCount }.
//   steps: [{ stepIndex, foot, root:{x,y}, distancePx, phase,
//             frameStart, frameEnd }] — root positions locked to the
//     path arc length.
//   contacts: [{ foot, frameStart, frameEnd }] per step, so the
//     compiler can pin stance feet (frames are in the gait cycle's
//     frame numbering; a step's contact is its foot's footPhase
//     interval mapped onto that step's frames).
export function locomote(path, gaitClip, strideLenH, figureHeightPx = CANONICAL_H) {
  if (!Array.isArray(path) || path.length < 2) throw new Error("LOCOMOTE: path must be a polyline of at least 2 points");
  for (const p of path) {
    if (!p || typeof p.x !== "number" || typeof p.y !== "number" || Number.isNaN(p.x) || Number.isNaN(p.y)) {
      throw new Error("LOCOMOTE: every path point must be {x, y} numbers");
    }
  }
  const gait = resolveClip(gaitClip);
  const strideH = strideLenH ?? gait.strideLengthH;
  if (!(strideH > 0)) throw new Error(`LOCOMOTE: strideLenH must be > 0, got ${strideH}`);
  if (!(figureHeightPx > 0)) throw new Error(`LOCOMOTE: figureHeightPx must be > 0, got ${figureHeightPx}`);
  const stridePx = strideH * figureHeightPx;
  // Arc-length table.
  const segs = [];
  let total = 0;
  for (let i = 0; i < path.length - 1; i++) {
    const len = Math.hypot(path[i + 1].x - path[i].x, path[i + 1].y - path[i].y);
    segs.push({ from: path[i], to: path[i + 1], len, start: total });
    total += len;
  }
  const pointAt = (d) => {
    const dist = Math.min(Math.max(d, 0), total);
    for (const s of segs) {
      if (dist <= s.start + s.len || s === segs[segs.length - 1]) {
        const t = s.len === 0 ? 0 : (dist - s.start) / s.len;
        return { x: r3(s.from.x + (s.to.x - s.from.x) * t), y: r3(s.from.y + (s.to.y - s.from.y) * t) };
      }
    }
    return { x: r3(path[path.length - 1].x), y: r3(path[path.length - 1].y) };
  };
  const feetPerCycle = 2; // walk/run: 2 steps per cycle.
  const stepPx = stridePx / feetPerCycle;
  const stepCount = Math.max(1, Math.floor(total / stepPx));
  const framesPerStep = gait.durationFrames / feetPerCycle;
  const steps = [];
  for (let i = 0; i < stepCount; i++) {
    const foot = i % 2 === 0 ? "left" : "right";
    const distancePx = r3(i * stepPx);
    const phase = r3((i % feetPerCycle) / feetPerCycle);
    const frameStart = Math.round(i * framesPerStep);
    const frameEnd = Math.round((i + 1) * framesPerStep);
    steps.push({ stepIndex: i, foot, root: pointAt(distancePx), distancePx, phase, frameStart, frameEnd });
  }
  // Contacts: during each step the STANCE foot (the one not stepping)
  // is in contact for the whole step window — that is the foot the
  // compiler pins. The stepping foot's contact is the gait's
  // footPhase interval for that foot (see the clip); it overlaps the
  // neighbouring step windows, not this one.
  const contacts = steps.map((s) => ({
    foot: s.foot === "left" ? "right" : "left",
    frameStart: s.frameStart,
    frameEnd: s.frameEnd,
  }));
  return {
    gait: gait.id,
    version: CLIP_VERSION,
    totalDistancePx: r3(total),
    stridePx: r3(stridePx),
    stepPx: r3(stepPx),
    stepCount,
    steps,
    contacts,
  };
}

// ---------------------------------------------------------------- lookAt
// lookAt(target, eyeWeight, headWeight)
//   target: {x, y} in figure-local px relative to the head (x right,
//     y down), or {angleDeg}. eyeWeight/headWeight in [0,1] split the
//     look between the eyes (returned as eyeShift) and the head.
// Returns a partial: head tilt/turn + look detail. Head tilt is
// capped at the +/-25deg headTilt control limit; turn is 0..1.
export function lookAt(target, eyeWeight, headWeight) {
  checkWeight("eyeWeight", eyeWeight);
  checkWeight("headWeight", headWeight);
  let angleDeg;
  if (target && typeof target.angleDeg === "number") angleDeg = target.angleDeg;
  else if (target && typeof target.x === "number" && typeof target.y === "number") {
    angleDeg = (Math.atan2(target.x, -target.y) * 180) / Math.PI;
  } else throw new Error("LOOKAT: target must be {x, y} or {angleDeg}");
  if (Number.isNaN(angleDeg)) throw new Error("LOOKAT: target angle is NaN");
  const headAngle = r3(Math.max(-25, Math.min(25, angleDeg * headWeight)));
  const eyeAngle = r3(angleDeg * eyeWeight);
  return {
    head: { tiltDeg: headAngle, turn: r3(clamp01(Math.abs(angleDeg) / 90)), expression: "neutral" },
    look: { angleDeg: r3(angleDeg), eyeAngleDeg: eyeAngle, headAngleDeg: headAngle, eyeWeight, headWeight },
    face: { expression: "neutral", mouthOpen: 0, eyeClose: 0 },
  };
}

// --------------------------------------------------------------- overlay
// overlay(channel, seed, amp, freq)
//   channel: "blink" | "breathe" | "bob". seed: any string/number
//   (hashed deterministically — same seed, same phase offset).
//   amp: 0..1 strength; freq: cycles per unit phase (per clip cycle).
// Returns { channel, seed, amp, freq, phaseOffset, sample(phase) }
// plus `at0` (the partial at phase 0). sample(phase) is the partial:
//   blink:   eyeClose pulses to 1 briefly once per cycle at the
//            seeded offset (a blink is ~0.08 of a cycle, derived).
//   breathe: scaleY/scaleX chest swell (amp scales the +/-0.02 of
//            the breathe clip) + a small bobH.
//   bob:     bobH sinusoid, amp scales the 0.012H walk bob.
export function overlay(channel, seed, amp, freq) {
  if (!["blink", "breathe", "bob"].includes(channel)) {
    throw new Error(`OVERLAY: channel must be blink, breathe or bob, got ${channel}`);
  }
  checkWeight("amp", amp);
  if (typeof freq !== "number" || Number.isNaN(freq) || freq <= 0) throw new Error(`OVERLAY: freq must be > 0, got ${freq}`);
  const phaseOffset = r3(hashSeed(seed));
  const sample = (phase) => {
    if (typeof phase !== "number" || Number.isNaN(phase) || phase < 0 || phase > 1) {
      throw new Error(`OVERLAY: phase must be 0 to 1, got ${phase}`);
    }
    const p = (phase * freq + phaseOffset) % 1;
    if (channel === "blink") {
      const eyeClose = p < 0.08 ? r3(amp * Math.sin((Math.PI * p) / 0.08)) : 0;
      return { face: { expression: "neutral", mouthOpen: 0, eyeClose } };
    }
    if (channel === "breathe") {
      const s = Math.sin(TAU * p);
      const scaleY = 1 + 0.02 * amp * s;
      return { scaleY: r3(scaleY), scaleX: r3(1 / scaleY), bobH: r3(0.004 * amp * s) };
    }
    return { bobH: r3(0.012 * amp * Math.sin(TAU * p)) };
  };
  return { channel, seed: String(seed), amp, freq, phaseOffset, sample, at0: sample(0) };
}

// ---------------------------------------------------------------- camera
// camera(type, targetBox, ease)
//   type: "cut" | "pan" | "zoom".
//   targetBox: {x,y,w,h} destination, or {from:{...}, to:{...}}.
//     A single box means: cut jumps to it; pan/zoom start from the
//     canonical full frame {x:0, y:0, w:400, h:400} (derived).
//   ease: ease name (default "smooth").
// Returns { type, ease, from, to, frame, sample(phase) } where frame
// is the box at phase 1 and sample(phase) interpolates from -> to
// with the ease (a cut returns `to` for every phase >= 0). scale is
// the zoom factor relative to the canonical 400px frame (400 / w).
export function camera(type, targetBox, ease = "smooth") {
  if (!["cut", "pan", "zoom"].includes(type)) throw new Error(`CAMERA: type must be cut, pan or zoom, got ${type}`);
  const full = { x: 0, y: 0, w: 400, h: 400 };
  let from = full;
  let to;
  if (targetBox && targetBox.from && targetBox.to) {
    from = targetBox.from;
    to = targetBox.to;
  } else if (targetBox && typeof targetBox.w === "number") {
    to = targetBox;
  } else throw new Error("CAMERA: targetBox must be {x,y,w,h} or {from, to}");
  for (const [name, b] of [["from", from], ["to", to]]) {
    if (typeof b.x !== "number" || typeof b.y !== "number" || !(b.w > 0) || !(b.h > 0)) {
      throw new Error(`CAMERA: ${name} box must be {x, y, w>0, h>0}`);
    }
  }
  const boxAt = (phase) => {
    const t = type === "cut" ? 1 : applyEase(ease, phase);
    const box = {
      x: r3(lerp(from.x, to.x, t)),
      y: r3(lerp(from.y, to.y, t)),
      w: r3(lerp(from.w, to.w, t)),
      h: r3(lerp(from.h, to.h, t)),
    };
    return { ...box, scale: r3(400 / box.w) };
  };
  return {
    type,
    ease,
    from: { ...from },
    to: { ...to },
    frame: boxAt(1),
    sample: (phase) => {
      if (typeof phase !== "number" || Number.isNaN(phase) || phase < 0 || phase > 1) {
        throw new Error(`CAMERA: phase must be 0 to 1, got ${phase}`);
      }
      return boxAt(phase);
    },
  };
}

// ------------------------------------------------------------------ beat
// beat(hold, anticipation, settle): frame counts (non-negative
// integers). Returns contiguous frame windows starting at 0:
//   { anticipation:[0,a], hold:[a,a+h], settle:[a+h,a+h+s], total }.
// The three windows tile [0, total] with no gaps or overlaps.
export function beat(hold, anticipation, settle) {
  for (const [name, v] of [["hold", hold], ["anticipation", anticipation], ["settle", settle]]) {
    if (!Number.isInteger(v) || v < 0) throw new Error(`BEAT: ${name} must be a non-negative integer frame count, got ${v}`);
  }
  return {
    anticipation: [0, anticipation],
    hold: [anticipation, anticipation + hold],
    settle: [anticipation + hold, anticipation + hold + settle],
    total: anticipation + hold + settle,
  };
}

// --------------------------------------------------------------- contact
// contact(action, propId): "grasp" | "release". Returns a partial
// with the contact channel: grasp holds the prop with attach at the
// hand (0,0 in hand-relative H units — the compiler pins the exact
// attach point); release clears it (attach null).
export function contact(action, propId) {
  if (action !== "grasp" && action !== "release") {
    throw new Error(`CONTACT: action must be grasp or release, got ${action}`);
  }
  if (typeof propId !== "string" || propId.length === 0) throw new Error("CONTACT: propId must be a non-empty string");
  return {
    contact: {
      propId,
      held: action === "grasp",
      attach: action === "grasp" ? { x: 0, y: 0 } : null,
    },
  };
}

// ------------------------------------------------------------------ face
// face(expression, weight): expression must exist in face.mjs
// EXPRESSIONS and in FACE_AMOUNTS below (the same 10 names since
// item 4, Dec 7, 2026). Weight 0..1 blends mouthOpen/eyeClose from
// neutral toward the expression's values.
// Derived target values (face.mjs gives shapes, not 0..1 amounts):
//   happy: mouth 0.8, eyes closed 0.7; surprised: mouth 0.9, eyes 0;
//   sleepy: mouth 0.2, eyes closed 1; neutral: 0, 0.
//   sad: frown mouth stays shut 0, eyes open 0; angry: flat mouth
//   shut 0, eyes open 0; scared: small o mouth 0.45, wide eyes 0;
//   thinking: flat mouth shut 0, eyes open 0; proud: smile mouth
//   0.25, eyes open 0; embarrassed: flat mouth shut 0, closed
//   eyes 0.8. Amounts follow each expression's eye/mouth shapes:
//   closed-eye expressions carry eyeClose, open/oval mouths carry
//   mouthOpen scaled by the mouth's drawn size, flat/frown/smile
//   mouths stay near shut.
export const FACE_AMOUNTS = Object.freeze({
  neutral: { mouthOpen: 0, eyeClose: 0 },
  happy: { mouthOpen: 0.8, eyeClose: 0.7 },
  surprised: { mouthOpen: 0.9, eyeClose: 0 },
  sleepy: { mouthOpen: 0.2, eyeClose: 1 },
  sad: { mouthOpen: 0, eyeClose: 0 },
  angry: { mouthOpen: 0, eyeClose: 0 },
  scared: { mouthOpen: 0.45, eyeClose: 0 },
  thinking: { mouthOpen: 0, eyeClose: 0 },
  proud: { mouthOpen: 0.25, eyeClose: 0 },
  embarrassed: { mouthOpen: 0, eyeClose: 0.8 },
});
export function face(expression, weight) {
  if (!EXPRESSIONS[expression] || !FACE_AMOUNTS[expression]) {
    throw new Error(`UNKNOWN_EXPRESSION "${expression}"; known: ${Object.keys(EXPRESSIONS).join(", ")}`);
  }
  const w = checkWeight("weight", weight);
  const a = FACE_AMOUNTS[expression];
  return {
    face: { expression, mouthOpen: r3(a.mouthOpen * w), eyeClose: r3(a.eyeClose * w) },
    head: { tiltDeg: 0, turn: 0, expression },
  };
}

export { ARM_POSES };
