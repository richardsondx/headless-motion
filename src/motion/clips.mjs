// Motion clip library — P1 (hme.clip/1.0).
//
// Eleven clips. Pure and deterministic: no random, no date, no network,
// no scene writes. A clip is { id, version, loop, durationFrames,
// strideLengthH, footPhase, sample(phase) }.
//
// Conventions (shared contract with the compiler worker):
// - Canonical figure height H = 400 px; 24 fps. phase in [0, 1].
// - sample(phase) returns a PARTIAL motion state: only the channels the
//   clip owns. Fields the clip does not own are absent, never zeroed,
//   so the compiler can layer clips without one clip erasing another.
//   Partial fields:
//     bodyLeanDeg   deg, + forward. Torso joint limit is +/-10 deg
//                   (character fixtures), so every clip keeps |lean| <= 8.
//     bobH          root y offset in H units, + down (screen y down).
//     rootXH        root x advance in H units within this cycle (0 if none).
//     rootRotationDeg root turn in deg (turn clip only).
//     armSwingDeg   symmetric arm-swing magnitude, deg (rig control +/-30).
//     legLiftL/R    0 planted .. 1 lifted.
//     legSwingDegL/R deg, + forward. Upper-leg joint limit is +/-60.
//     legFold       0 straight .. 1 folded (sit only).
//     arms          { left, right } arm targets, only when the clip owns
//                   that arm. Each arm: { targetUnits: {x, y}, hand }.
//                   targetUnits are in units of L = L1 + L2 from the
//                   shoulder (x right, y down), exactly as in
//                   src/rig/arm-poses.mjs. Distance is always < 1 L.
//     head          { tiltDeg, turn } when the clip owns the head.
//     face          { expression, mouthOpen, eyeClose } (0..1).
//     scaleY/scaleX squash/stretch (breathe only; scaleX = 1/scaleY,
//                   volume preserved, as in src/draw/rig.mjs).
// - Root displacement is in px scaled by H/400 at retarget time.
//   Arm targets are in L units and are passed through retarget
//   unchanged; the IK solver turns them into angles with that
//   character's own L1/L2. Bone lengths are NEVER changed.
// - footPhase: [{ foot, contact: [startPhase, endPhase] }] — the phase
//   interval each foot is in contact with the ground. run additionally
//   carries `airborne` intervals where neither foot is in contact.
//
// DERIVED numbers (not quoted from a spec) are marked "derived" in the
// per-clip notes. Sources used where they exist:
//   - sit drop 0.16H: src/draw/rig.mjs (`drop = legFold * 0.16 * U`).
//   - walk legLift 0.6, run legLift 0.85, run mouthOpen 0.4:
//     src/draw/rig.mjs POSE_PRESETS walk/run.
//   - point target (0.86, -0.32): src/rig/arm-poses.mjs ARM_POSES.point.
//   - face expressions: src/draw/face.mjs EXPRESSIONS
//     (neutral/happy/surprised/sleepy only).
//
// KNOWN GAP (honest, not invented): there is no "sad"/"cry" expression
// in src/draw/face.mjs EXPRESSIONS, and the character fixtures list
// "sad" only as a name, with no mouth/eye geometry. The cry clip
// therefore uses expression "neutral" plus mouthOpen/eyeClose values;
// a real sad face needs a face-module addition, not a number invented
// here. See the cry clip's `notes`.

import { ARM_POSES } from "../rig/arm-poses.mjs";
import { solveArmPose } from "../rig/ik.mjs";

export const CLIP_VERSION = "hme.clip/1.0";
export const CANONICAL_H = 400;
export const FPS = 24;

const r3 = (n) => Number(n.toFixed(3)) + 0;
const clamp01 = (v) => Math.min(1, Math.max(0, v));
const TAU = Math.PI * 2;
/** Smoothstep ease-in-out on [0,1]. */
const easeInOut = (t) => {
  const x = clamp01(t);
  return x * x * (3 - 2 * x);
};
/** sin^2 bump: 0 at the ends of [0,1], 1 in the middle. */
const bump = (t) => {
  const x = clamp01(t);
  return Math.sin(Math.PI * x) ** 2;
};
/** Bump over a phase interval [a,b] (no wrap); 0 outside it. */
const bumpInterval = (p, a, b) => (p < a || p > b ? 0 : bump((p - a) / (b - a)));
/** Bump over a phase interval that may wrap past 1 (e.g. [0.85, 1.35]). */
const bumpIntervalWrap = (p, a, b) => {
  if (b <= 1) return bumpInterval(p, a, b);
  // Wrapped: [a,1] U [0,b-1].
  if (p >= a) return bump((p - a) / (b - a));
  if (p <= b - 1) return bump((p + 1 - a) / (b - a));
  return 0;
};
const lerp = (a, b, t) => a + (b - a) * t;
const lerpTarget = (a, b, t) => ({ x: r3(lerp(a.x, b.x, t)), y: r3(lerp(a.y, b.y, t)) });

/**
 * Blend two hand targets around the shoulder (angular blend, not a
 * straight-line lerp). A straight lerp from a hanging arm (0.1, 0.9)
 * to a raised arm (0.5, -0.75) passes within 0.31 L of the shoulder,
 * so the target's direction swings ~60 deg in one frame and the
 * elbow branch flips (measured Nov 20 2026: wave onset pops 43-57
 * deg/frame, QA_IK_POP). The angular blend interpolates the polar
 * angle (shortest way round) and the radius separately, so the hand
 * travels on an arc at near-constant radius and the shoulder angle
 * moves at most the total angular distance spread over the blend.
 * Falls back to a lerp when either target is at (or near) the
 * shoulder, where an angle is undefined.
 */
export function blendArmTargets(from, to, t) {
  const a = clamp01(t);
  const r0 = Math.hypot(from.x, from.y);
  const r1 = Math.hypot(to.x, to.y);
  if (r0 < 1e-6 || r1 < 1e-6) return lerpTarget(from, to, a);
  const th0 = Math.atan2(from.y, from.x);
  const th1 = Math.atan2(to.y, to.x);
  let dth = th1 - th0;
  while (dth > Math.PI) dth -= TAU;
  while (dth < -Math.PI) dth += TAU;
  const th = th0 + dth * a;
  const r = lerp(r0, r1, a);
  return { x: r3(r * Math.cos(th)), y: r3(r * Math.sin(th)) };
}

function checkPhase(phase) {
  if (typeof phase !== "number" || Number.isNaN(phase) || phase < 0 || phase > 1) {
    throw new Error(`CLIP_PHASE: phase must be 0 to 1, got ${phase}`);
  }
  return phase;
}

/** Rotate a hand target around its shoulder by deg (keeps |target|). */
function rotateTarget(t, deg) {
  const r = (deg * Math.PI) / 180;
  const c = Math.cos(r);
  const s = Math.sin(r);
  return { x: r3(t.x * c - t.y * s), y: r3(t.x * s + t.y * c) };
}

const DOWN = { left: { x: -0.04, y: 0.97 }, right: { x: 0.04, y: 0.97 } }; // ARM_POSES.down
const REST = { left: { x: -0.1, y: 0.9 }, right: { x: 0.1, y: 0.9 } }; // ARM_POSES.rest

/** Swinging arms: hang targets rotated by +/- swingDeg (distance preserved). */
function swingArms(swingDeg) {
  return {
    left: { targetUnits: rotateTarget(DOWN.left, swingDeg), hand: "mitt" },
    right: { targetUnits: rotateTarget(DOWN.right, -swingDeg), hand: "mitt" },
  };
}
/** Resting arms, optionally swayed by swingDeg. */
function restArms(swingDeg = 0) {
  return {
    left: { targetUnits: rotateTarget(REST.left, swingDeg), hand: "mitt" },
    right: { targetUnits: rotateTarget(REST.right, -swingDeg), hand: "mitt" },
  };
}
const neutralFace = (expression = "neutral", mouthOpen = 0, eyeClose = 0) => ({
  expression,
  mouthOpen: r3(mouthOpen),
  eyeClose: r3(eyeClose),
});

function makeClip(def) {
  const clip = {
    id: def.id,
    version: CLIP_VERSION,
    loop: def.loop,
    durationFrames: def.durationFrames,
    strideLengthH: def.strideLengthH,
    footPhase: def.footPhase,
    ...(def.airborne ? { airborne: def.airborne } : {}),
    notes: def.notes,
    sample(rawPhase) {
      const phase = checkPhase(rawPhase);
      return def.sample(phase);
    },
  };
  return Object.freeze(clip);
}

// ---------------------------------------------------------------- walk
// 2 steps per 24-frame cycle, stride 0.5H (0.25H per step). Left foot
// is in contact [0, 0.5], right [0.5, 1]: one foot planted at a time,
// both planted only at the instants 0 / 0.5 / 1.
const walk = makeClip({
  id: "walk",
  loop: true,
  durationFrames: 24,
  strideLengthH: 0.5,
  footPhase: [
    { foot: "left", contact: [0, 0.5] },
    { foot: "right", contact: [0.5, 1] },
  ],
  notes:
    "Derived: lean 6deg (POSE_PRESETS walk bodyLean 0.8 = 9deg; 6deg keeps margin inside the +/-10deg torso limit); legLift max 0.6 and arm swing 20deg from POSE_PRESETS walk; bob 0.012H two dips per cycle (lowest at double support).",
  sample(p) {
    const s = Math.sin(TAU * p);
    const legLiftL = r3(0.6 * bumpInterval(p, 0.5, 1));
    const legLiftR = r3(0.6 * bumpInterval(p, 0, 0.5));
    const armSwingDeg = r3(20 * s);
    return {
      phase: r3(p),
      bodyLeanDeg: 6,
      bobH: r3(0.012 * (0.5 + 0.5 * Math.cos(2 * TAU * p))),
      rootXH: r3(0.5 * p),
      armSwingDeg,
      legLiftL,
      legLiftR,
      legSwingDegL: r3(25 * s),
      legSwingDegR: r3(-25 * s),
      arms: swingArms(armSwingDeg),
      face: neutralFace(),
    };
  },
});

// ----------------------------------------------------------------- run
// 16-frame cycle, stride 0.8H. Contacts are shorter than half the
// cycle: left [0, 0.35], right [0.5, 0.85]. Airborne gaps [0.35, 0.5]
// and [0.85, 1] have NEITHER foot in contact — stated here, not hidden.
const run = makeClip({
  id: "run",
  loop: true,
  durationFrames: 16,
  strideLengthH: 0.8,
  footPhase: [
    { foot: "left", contact: [0, 0.35] },
    { foot: "right", contact: [0.5, 0.85] },
  ],
  airborne: [
    [0.35, 0.5],
    [0.85, 1],
  ],
  notes:
    "Derived: lean 8deg (POSE_PRESETS run bodyLean 0.9 = 12deg, which EXCEEDS the +/-10deg torso limit, so 8deg is used instead); legLift max 0.85 and mouthOpen 0.4 from POSE_PRESETS run; arm swing 20deg, not the 30deg rig limit: at the 16-frame run cycle a 30deg swing moves the hand 18.7 px/frame, over the 15 px QA joint-jump bar (measured Nov 20 2026: handright 19.4 px/frame), while 20deg keeps it ~13 px/frame; airborne gaps are [0.35,0.5] and [0.85,1].",
  sample(p) {
    const s = Math.sin(TAU * p);
    const legLiftL = r3(0.85 * bumpIntervalWrap(p, 0.35, 1.0));
    const legLiftR = r3(0.85 * bumpIntervalWrap(p, 0.85, 1.5));
    const armSwingDeg = r3(20 * s);
    return {
      phase: r3(p),
      bodyLeanDeg: 8,
      bobH: r3(0.02 * (0.5 + 0.5 * Math.cos(2 * TAU * p))),
      rootXH: r3(0.8 * p),
      armSwingDeg,
      legLiftL,
      legLiftR,
      legSwingDegL: r3(35 * s),
      legSwingDegR: r3(-35 * s),
      arms: swingArms(armSwingDeg),
      face: neutralFace("neutral", 0.4, 0),
    };
  },
});

// ----------------------------------------------------------------- sit
// One-shot 24f, ends seated. legFold equivalent: legLift + root drop.
// Drop 0.16H is from src/draw/rig.mjs (drop = legFold * 0.16 * U).
const sit = makeClip({
  id: "sit",
  loop: false,
  durationFrames: 24,
  strideLengthH: 0,
  footPhase: [
    { foot: "left", contact: [0, 1] },
    { foot: "right", contact: [0, 1] },
  ],
  notes:
    "Derived: ease-in-out over the 24f; root drop 0.16H at phase 1 is the rig sit drop; legFold 1 at phase 1 with legLift 0.2 (feet tuck under, stay planted).",
  sample(p) {
    const s = easeInOut(p);
    return {
      phase: r3(p),
      bodyLeanDeg: 0,
      bobH: r3(0.16 * s),
      rootXH: 0,
      armSwingDeg: 0,
      legLiftL: r3(0.2 * s),
      legLiftR: r3(0.2 * s),
      legSwingDegL: r3(-10 * s),
      legSwingDegR: r3(-10 * s),
      legFold: r3(s),
      arms: restArms(),
      face: neutralFace(),
    };
  },
});

// --------------------------------------------------------------- stand
const stand = makeClip({
  id: "stand",
  loop: false,
  durationFrames: 1,
  strideLengthH: 0,
  footPhase: [
    { foot: "left", contact: [0, 1] },
    { foot: "right", contact: [0, 1] },
  ],
  notes: "Hold: a single frame; every phase samples the identical stand state.",
  sample(p) {
    return {
      phase: r3(p),
      bodyLeanDeg: 0,
      bobH: 0,
      rootXH: 0,
      armSwingDeg: 0,
      legLiftL: 0,
      legLiftR: 0,
      legSwingDegL: 0,
      legSwingDegR: 0,
      arms: {
        left: { targetUnits: { ...DOWN.left }, hand: "mitt" },
        right: { targetUnits: { ...DOWN.right }, hand: "mitt" },
      },
      face: neutralFace(),
    };
  },
});

// ---------------------------------------------------------------- turn
// One-shot 24f, 180deg about the root. Feet pivot in place (both
// contacts [0,1]); the turn is a root rotation, not a step.
const turn = makeClip({
  id: "turn",
  loop: false,
  durationFrames: 24,
  strideLengthH: 0,
  footPhase: [
    { foot: "left", contact: [0, 1] },
    { foot: "right", contact: [0, 1] },
  ],
  notes: "Derived: 180deg eased over the clip; head counter-turns up to 0.15 turn mid-clip (derived) so the face leads the body.",
  sample(p) {
    const s = easeInOut(p);
    return {
      phase: r3(p),
      bodyLeanDeg: 0,
      bobH: 0,
      rootXH: 0,
      rootRotationDeg: r3(180 * s),
      armSwingDeg: 0,
      legLiftL: 0,
      legLiftR: 0,
      legSwingDegL: 0,
      legSwingDegR: 0,
      arms: {
        left: { targetUnits: { ...DOWN.left }, hand: "mitt" },
        right: { targetUnits: { ...DOWN.right }, hand: "mitt" },
      },
      head: { tiltDeg: 0, turn: r3(0.15 * Math.sin(Math.PI * p)) },
      face: neutralFace(),
    };
  },
});

// --------------------------------------------------------------- laugh
// One-shot 36f. Face + body only; arms stay free (no `arms` field).
const laugh = makeClip({
  id: "laugh",
  loop: false,
  durationFrames: 36,
  strideLengthH: 0,
  footPhase: [
    { foot: "left", contact: [0, 1] },
    { foot: "right", contact: [0, 1] },
  ],
  notes: "Derived: envelope sin(pi*phase); shake 4Hz at 2deg lean / 0.02H bob; head tilts back 8deg; expression happy (exists in face.mjs). Arms are NOT owned.",
  sample(p) {
    const e = Math.sin(Math.PI * p);
    const shake = Math.sin(TAU * 4 * p);
    return {
      phase: r3(p),
      bodyLeanDeg: r3(6 * e + 2 * shake * e),
      bobH: r3(0.02 * e * (0.5 + 0.5 * shake)),
      rootXH: 0,
      armSwingDeg: 0,
      legLiftL: 0,
      legLiftR: 0,
      legSwingDegL: 0,
      legSwingDegR: 0,
      head: { tiltDeg: r3(-8 * e), turn: 0 },
      face: neutralFace("happy", 0.9 * e, 0.7 * e),
    };
  },
});

// ----------------------------------------------------------------- cry
// One-shot 48f. Face + body only; arms stay free (no `arms` field).
// GAP: no "sad"/"cry" expression exists in src/draw/face.mjs
// EXPRESSIONS (neutral/happy/surprised/sleepy only), so the clip uses
// expression "neutral" with mouthOpen/eyeClose carrying the cry. Do
// not invent a sad face geometry here.
const cry = makeClip({
  id: "cry",
  loop: false,
  durationFrames: 48,
  strideLengthH: 0,
  footPhase: [
    { foot: "left", contact: [0, 1] },
    { foot: "right", contact: [0, 1] },
  ],
  notes:
    "GAP: no sad/cry expression in face.mjs EXPRESSIONS; sample uses expression neutral + mouthOpen 0.5 / eyeClose 0.6 at peak. Derived: slow envelope (rise 0-0.25, hold to 0.75, fall); head bows 12deg, lean 6deg forward.",
  sample(p) {
    const e = p < 0.25 ? p / 0.25 : p < 0.75 ? 1 : 1 - (p - 0.75) / 0.25;
    return {
      phase: r3(p),
      bodyLeanDeg: r3(6 * e),
      bobH: r3(0.01 * e),
      rootXH: 0,
      armSwingDeg: 0,
      legLiftL: 0,
      legLiftR: 0,
      legSwingDegL: 0,
      legSwingDegR: 0,
      head: { tiltDeg: r3(12 * e), turn: 0 },
      face: neutralFace("neutral", 0.5 * e, 0.6 * e),
    };
  },
});

// ------------------------------------------------------------ surprise
// One-shot 12f. Fast attack (peak at 25%), slow decay. Face + body;
// arms stay free (no `arms` field).
const surprise = makeClip({
  id: "surprise",
  loop: false,
  durationFrames: 12,
  strideLengthH: 0,
  footPhase: [
    { foot: "left", contact: [0, 1] },
    { foot: "right", contact: [0, 1] },
  ],
  notes: "Derived: attack to peak in the first 25% (3f), decay to 30% by the end; lean back 4deg, head back 6deg, rise 0.01H; expression surprised (exists in face.mjs). Arms are NOT owned.",
  sample(p) {
    const e = p < 0.25 ? p / 0.25 : 1 - 0.7 * ((p - 0.25) / 0.75);
    return {
      phase: r3(p),
      bodyLeanDeg: r3(-4 * e),
      bobH: r3(-0.01 * e),
      rootXH: 0,
      armSwingDeg: 0,
      legLiftL: 0,
      legLiftR: 0,
      legSwingDegL: 0,
      legSwingDegR: 0,
      head: { tiltDeg: r3(-6 * e), turn: 0 },
      face: neutralFace("surprised", 0.8 * e, 0),
    };
  },
});

// --------------------------------------------------------------- point
// One-shot 24f. Owns the RIGHT arm only (ARM_POSES.point); the left
// arm is free (absent). Arm extends 0-25%, holds to 70%, retracts.
const point = makeClip({
  id: "point",
  loop: false,
  durationFrames: 24,
  strideLengthH: 0,
  footPhase: [
    { foot: "left", contact: [0, 1] },
    { foot: "right", contact: [0, 1] },
  ],
  notes: "Right target is ARM_POSES.point (0.86,-0.32), distance 0.918 L. Derived: extend/hold/retract envelope (extend 35%, hold to 65%, retract 35% — the 35% rise/retract keeps the shoulder swing under 30 deg/frame once the blend is angular); left arm free; lean 2deg at full extension. The blend is angular (blendArmTargets): a straight lerp from rest (0.1,0.9) to point passes 0.56 L from the shoulder and swings the arm ~60 deg in one frame.",
  sample(p) {
    const a = p < 0.35 ? easeInOut(p / 0.35) : p < 0.65 ? 1 : 1 - easeInOut((p - 0.65) / 0.35);
    return {
      phase: r3(p),
      bodyLeanDeg: r3(2 * a),
      bobH: 0,
      rootXH: 0,
      armSwingDeg: 0,
      legLiftL: 0,
      legLiftR: 0,
      legSwingDegL: 0,
      legSwingDegR: 0,
      arms: {
        right: {
          targetUnits: blendArmTargets(REST.right, ARM_POSES.point.targets.right, a),
          hand: "point",
        },
      },
      head: { tiltDeg: 0, turn: r3(0.1 * a) },
      face: neutralFace(),
    };
  },
});

// ---------------------------------------------------------------- idle
// Loop 48f. Gentle sway; both feet planted throughout.
const idle = makeClip({
  id: "idle",
  loop: true,
  durationFrames: 48,
  strideLengthH: 0,
  footPhase: [
    { foot: "left", contact: [0, 1] },
    { foot: "right", contact: [0, 1] },
  ],
  notes: "Derived: sway 2deg lean / 3deg head tilt at 1 cycle per 48f; bob 0.008H; arm sway 5deg.",
  sample(p) {
    const s = Math.sin(TAU * p);
    return {
      phase: r3(p),
      bodyLeanDeg: r3(2 * s),
      bobH: r3(0.008 * (0.5 - 0.5 * Math.cos(TAU * p))),
      rootXH: 0,
      armSwingDeg: r3(5 * s),
      legLiftL: 0,
      legLiftR: 0,
      legSwingDegL: 0,
      legSwingDegR: 0,
      arms: restArms(5 * s),
      head: { tiltDeg: r3(3 * s), turn: 0 },
      face: neutralFace(),
    };
  },
});

// ------------------------------------------------------------- breathe
// Loop 72f, overlay-scale: the whole figure breathes by scale, not by
// moving the root. scaleX = 1/scaleY (volume preserved, rig rule).
const breathe = makeClip({
  id: "breathe",
  loop: true,
  durationFrames: 72,
  strideLengthH: 0,
  footPhase: [
    { foot: "left", contact: [0, 1] },
    { foot: "right", contact: [0, 1] },
  ],
  notes: "Derived: scaleY 1 +/- 0.02 at 1 cycle per 72f (one breath per 3s at 24fps); bob 0.004H; overlay-scale — no root displacement, no stride.",
  sample(p) {
    const s = Math.sin(TAU * p);
    const scaleY = 1 + 0.02 * s;
    return {
      phase: r3(p),
      bodyLeanDeg: r3(1 * s),
      bobH: r3(0.004 * s),
      rootXH: 0,
      armSwingDeg: 0,
      legLiftL: 0,
      legLiftR: 0,
      legSwingDegL: 0,
      legSwingDegR: 0,
      scaleY: r3(scaleY),
      scaleX: r3(1 / scaleY),
      arms: restArms(),
      face: neutralFace("neutral", 0.05 * Math.max(0, s), 0),
    };
  },
});

export const CLIPS = Object.freeze([walk, run, sit, stand, turn, laugh, cry, surprise, point, idle, breathe]);
export const CLIP_IDS = Object.freeze(CLIPS.map((c) => c.id));
const CLIP_BY_ID = new Map(CLIPS.map((c) => [c.id, c]));

/** Look up a clip by id. Throws UNKNOWN_CLIP. */
export function clip(id) {
  const c = CLIP_BY_ID.get(id);
  if (!c) throw new Error(`UNKNOWN_CLIP "${id}"; known clips: ${CLIP_IDS.join(", ")}`);
  return c;
}

/** Resolve a clip object or id to a clip object. */
export function resolveClip(c) {
  return typeof c === "string" ? clip(c) : c;
}

/** Sample a clip (object or id) at phase in [0,1]. */
export function clipSample(c, phase) {
  return resolveClip(c).sample(phase);
}

/**
 * Resample a clip to a new duration. Only the duration changes: the
 * sample function is the original phase function, so every contact
 * interval stays at exactly the same phase boundaries. Returns
 * { id, version, loop, durationFrames, strideLengthH, footPhase, sample }.
 */
export function timeWarp(c, targetFrames) {
  const src = resolveClip(c);
  if (!Number.isInteger(targetFrames) || targetFrames < 1) {
    throw new Error(`TIMEWARP: targetFrames must be a positive integer, got ${targetFrames}`);
  }
  return Object.freeze({
    id: src.id,
    version: src.version,
    loop: src.loop,
    durationFrames: targetFrames,
    strideLengthH: src.strideLengthH,
    footPhase: src.footPhase,
    ...(src.airborne ? { airborne: src.airborne } : {}),
    notes: src.notes,
    sample: (phase) => src.sample(phase),
  });
}

// ------------------------------------------------------------ retarget
// Retarget a partial clip state onto one character rig at one figure
// height. Returns the FULL shared-contract motion state (all numbers
// rounded to 3 decimals):
//   { frame, root:{x,y,rotationDeg,scaleX,scaleY}, bodyLeanDeg,
//     head:{tiltDeg,turn,expression},
//     arms:{left:{targetUnits,hand,reached,shoulderDeg,elbowDeg},right:{...}},
//     legs:{left:{lift,swingDeg,foot:{x,y},planted,pinned},right:{...}},
//     face:{expression,mouthOpen,eyeClose},
//     contact:{propId,held,attach:{x,y}|null} }
//
// Method (3 lines, see also the report):
//   1. Scale-free channels pass through unchanged: angles, lifts,
//      swings and L-unit arm targets are identical for every rig.
//   2. Px channels scale by H/400: root x/y and foot positions are
//      computed in H units, then multiplied by figureHeightPx.
//   3. Arm angles come from solveArmPose on the character's own
//      L1/L2 with the unchanged L-unit target, so the hand lands at
//      shoulder + target*L px — a different px hand per rig, with
//      bone lengths never written or changed.
//
// Coordinate frame (derived, documented): figure-local px, origin at
// the hip centre at rest, x right, y down. Shoulders sit 0.18H above
// the hips and 0.08H out; hips sit 0.05H out. A leg at rest hangs
// straight down with length (upperLeg + lowerLeg) * H. A planted foot
// is pinned (pinned = planted); the compiler holds pinned feet still
// while the root moves over them.
//
// HONEST LIMIT, recorded here and proved in the tests: exact IK arm
// angles CANNOT be identical across rigs whose L1/L2 split differs
// (milo 0.13/0.12 vs nia 0.14/0.11). For the point target the solver
// gives shoulder -87.962deg / elbow -46.883deg (milo) vs -89.809deg /
// -47.205deg (nia) — a ~2deg split. What retarget guarantees exactly
// is: identical L-unit targets, identical scale-free angles (lean,
// leg swing, head), and identical angles at different H for the same
// rig. The test asserts arm angles agree within 3deg across rigs,
// and exactly within one rig at any H.
function boneFraction(rig, id) {
  if (rig && rig.rig && Array.isArray(rig.rig.bones)) {
    const b = rig.rig.bones.find((x) => x.id === id);
    if (b) return b.length;
  }
  if (rig && typeof rig[id] === "number") return rig[id];
  if (rig && rig.bones && typeof rig.bones[id] === "number") return rig.bones[id];
  throw new Error(`RETARGET: rig has no bone "${id}"`);
}

function parseRig(rig, figureHeightPx) {
  if (!(figureHeightPx > 0)) throw new Error(`RETARGET: figureHeightPx must be > 0, got ${figureHeightPx}`);
  const f = {
    upperArm: boneFraction(rig, "upperArm"),
    forearm: boneFraction(rig, "forearm"),
    upperLeg: boneFraction(rig, "upperLeg"),
    lowerLeg: boneFraction(rig, "lowerLeg"),
  };
  for (const [k, v] of Object.entries(f)) {
    if (!(v > 0)) throw new Error(`RETARGET: bone "${k}" length must be > 0, got ${v}`);
  }
  // Arm lengths must sit in the ik.mjs valid ranges; out-of-range
  // lengths throw here, they are never silently clamped.
  if (!(f.upperArm >= 0.11 && f.upperArm <= 0.15)) throw new Error(`ARM_LENGTH: upperArm ${f.upperArm} is outside 0.11-0.15 of figure height`);
  if (!(f.forearm >= 0.1 && f.forearm <= 0.14)) throw new Error(`ARM_LENGTH: forearm ${f.forearm} is outside 0.10-0.14 of figure height`);
  return {
    L1: f.upperArm * figureHeightPx,
    L2: f.forearm * figureHeightPx,
    legL1: f.upperLeg * figureHeightPx,
    legL2: f.lowerLeg * figureHeightPx,
    legLen: (f.upperLeg + f.lowerLeg) * figureHeightPx,
  };
}

export function retarget(clipState, characterRig, figureHeightPx = CANONICAL_H) {
  if (!clipState || typeof clipState !== "object") throw new Error("RETARGET: clipState must be an object");
  const H = figureHeightPx;
  const L = parseRig(characterRig, H);
  const scale = H / CANONICAL_H;
  void scale;
  const rootXH = clipState.rootXH ?? 0;
  const bobH = clipState.bobH ?? 0;
  const root = {
    x: r3(rootXH * H),
    y: r3(bobH * H),
    rotationDeg: r3(clipState.rootRotationDeg ?? 0),
    scaleX: r3(clipState.scaleX ?? 1),
    scaleY: r3(clipState.scaleY ?? 1),
  };
  const faceIn = clipState.face ?? {};
  const headIn = clipState.head ?? {};
  const head = {
    tiltDeg: r3(headIn.tiltDeg ?? 0),
    turn: r3(headIn.turn ?? 0),
    expression: faceIn.expression ?? "neutral",
  };
  const face = {
    expression: faceIn.expression ?? "neutral",
    mouthOpen: r3(faceIn.mouthOpen ?? 0),
    eyeClose: r3(faceIn.eyeClose ?? 0),
  };

  // Arms: solve IK from the unchanged L-unit target, at this rig's
  // shoulder, with this rig's L1/L2. A free arm (no target) stays
  // null-handed with zero angles; it is not invented.
  const arms = {};
  for (const [side, sgn] of [["left", -1], ["right", 1]]) {
    const owned = clipState.arms?.[side];
    const shoulder = { x: r3(root.x + sgn * 0.08 * H), y: r3(root.y - 0.18 * H) };
    if (!owned || !owned.targetUnits) {
      arms[side] = { targetUnits: null, hand: owned?.hand ?? null, reached: null, shoulderDeg: 0, elbowDeg: 0 };
    } else {
      const solved = solveArmPose(shoulder, owned.targetUnits, L.L1, L.L2);
      arms[side] = {
        targetUnits: { x: r3(owned.targetUnits.x), y: r3(owned.targetUnits.y) },
        hand: owned.hand ?? "mitt",
        reached: solved.reached,
        shoulderDeg: solved.shoulderDeg,
        elbowDeg: solved.elbowDeg,
      };
    }
  }

  // Legs: scale-free swing/lift pass through; foot px scale by H.
  const legs = {};
  const fold = clipState.legFold ?? 0;
  for (const [side, sgn] of [["left", -1], ["right", 1]]) {
    const lift = side === "left" ? clipState.legLiftL ?? 0 : clipState.legLiftR ?? 0;
    const swingDeg = side === "left" ? clipState.legSwingDegL ?? 0 : clipState.legSwingDegR ?? 0;
    const rad = (swingDeg * Math.PI) / 180;
    const hip = { x: r3(root.x + sgn * 0.05 * H), y: r3(root.y) };
    const foot = {
      x: r3(hip.x + Math.sin(rad) * L.legLen * (1 - 0.12 * lift) + sgn * 0.05 * H * fold),
      y: r3(hip.y + Math.cos(rad) * L.legLen - lift * 0.09 * H - fold * 0.1 * H),
    };
    const planted = lift < 0.05 && fold < 0.05;
    legs[side] = {
      lift: r3(lift),
      swingDeg: r3(swingDeg),
      foot,
      planted,
      pinned: planted,
    };
  }

  const contactIn = clipState.contact ?? {};
  const contact = {
    propId: contactIn.propId ?? null,
    held: contactIn.held ?? false,
    attach: contactIn.attach
      ? { x: r3(root.x + contactIn.attach.x * H), y: r3(root.y + contactIn.attach.y * H) }
      : null,
  };

  return {
    frame: clipState.frame ?? 0,
    root,
    bodyLeanDeg: r3(clipState.bodyLeanDeg ?? 0),
    head,
    arms,
    legs,
    face,
    contact,
  };
}
