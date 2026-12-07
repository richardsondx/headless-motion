// Motion compiler — P1. Deterministic: same inputs give identical
// scene JSON and identical frames. Pure: no random, no date, no
// network, no scene writes outside the returned object, no mutation
// of the inputs.
//
// Pipeline (5 steps):
//   1. Validate directives (validateDirectives) and resolve the cast
//      for the scene from the bundle. Anything invalid throws with
//      its named code; nothing is clamped silently.
//   2. Beat windows (primitives.beat) for react/pose, then channel
//      collision detection. A hard collision throws
//      CHANNEL_COLLISION; a gesture arm against locomotion arm-swing
//      is recorded as an OVERRIDE (gesture wins that arm only).
//   3. Sample motion per instance per frame from the real clip
//      library (clipSample + timeWarp) and primitives (locomote,
//      ikTarget, pose, lookAt, overlay, camera, beat, contact,
//      face). Locomotion advances along the path by arc length;
//      stance feet are pinned at contact world positions and solved
//      with solve3DFootLockedIK through ikTarget, so stance slip is
//      0 by construction. Arm angles come from ikTarget with the
//      character's own L1/L2; bone lengths are never written.
//   4. Build a NEW scene (input untouched) with per-frame tracks for
//      transform.x/y/rotation/scaleY, camera tracks, opacity, and
//      part-node tracks when the part nodes exist; validate it with
//      validateScene and throw if it is not clean.
//   5. Audit the frames (auditMotion) and file the report:
//      collisions, provenance (every joint angle traces to a clip id
//      or a primitive name), contact events, beat extensions, and
//      audit metrics.
//
// Geometry: motion-state root is the character box origin in scene
// px (the same space as cast.state.position and walkTo `to`). Hip,
// shoulder, and rest-foot offsets are the audit module's shared
// constants (hip = root + (0.25H, H - 0.96*legLen), shoulders at
// hip + (+-0.08H, -0.18H), from src/motion/clips.mjs retarget).
// Canonical H is 400 px; arm targets stay in L units and root px
// scale by H/400 at retarget time (here H is the scene node box.h,
// so the scale is already applied by using px at that H).
//
// Stride note: the clips define strideLengthH per CYCLE (walk 0.5H
// per 24-frame cycle, run 0.8H per 16-frame cycle) and locomote
// advances strideLengthH*H/2 px per step (2 steps per cycle). The
// compiler follows the clips and locomote, not a per-step reading.
// A gait is time-warped to its directive window: the clip phase
// advances with frames (half a cycle per step, framesPerStep =
// durationFrames/2) and the root advances at constant arc speed, so
// the realised step is D / N_steps with N_steps =
// (t1-t0)/framesPerStep. strideLengthH*H/2 is the nominal per-step
// advance at the clip's natural rate; locomote is called with the
// realised stride so its arc-length table matches the schedule.
// The walk starts on the leading rest foot (clip phase 0 when the
// left foot is ahead, 0.5 when the right is), so the first stance
// foot is the one ahead of the hip and the first step stays in leg
// reach. The root advances at constant arc speed (an eased root
// would desync from the frame-paced steps and stretch the stance
// leg past its length mid-window), but the root HEIGHT does ease:
// during a walk the drop is held at the constant value the longest
// step needs, eased in over the 8 frames before the walk and out
// over the 8 after it. The old per-frame drop tracked the stance
// foot and swung the root up to 9 px/frame vertically on top of a
// 14.9 px/frame run, tripping the 15% joint-jump bar on steady
// travelling motion; the constant drop keeps every foot in reach
// (it is the max the geometry needs over the window) while the
// root moves flat.
//
// Known honest limits (recorded, not hidden):
// - The cry clip uses face expression "neutral" (sad exists in
//   src/draw/face.mjs EXPRESSIONS, but there is no dedicated cry
//   expression); mouth/eye values carry the cry. See the clip's
//   own note.
// - solveTwoBone picks its elbow branch from the target's side of
//   straight down, so a walk swing that crosses straight down
//   would flip the elbow every half cycle (a 55 deg one-frame elbow
//   snap). The compiler holds one branch within a smooth arm-target
//   stream by mirroring the elbow across the shoulder->hand line
//   (bone lengths exact, hand stays on target), however far the
//   target moves in a frame: the old 0.3 L reset fired on every
//   frame of a gesture onset and popped the arm 43-57 deg/frame.
//   The audit's pole-flip rule stays as a safety net for frames
//   the compiler did not produce.
// - The root drops to keep a planted leg in reach, from the actual
//   hip-foot geometry: drop = foot dy - sqrt((0.98*legLen)^2 - dx^2)
//   over planted feet (at least the clip/overlay bob). During a
//   walk the drop is instead held at the constant the longest step
//   needs (see the drop-control note above), so the root moves flat
//   while travelling; outside a walk the per-frame geometry drop
//   still applies.

import { clip, clipSample, timeWarp, blendArmTargets } from "./clips.mjs";
import {
  pose as posePrimitive,
  ikTarget,
  locomote,
  lookAt,
  overlay,
  camera as cameraPrimitive,
  beat,
  contact as contactPrimitive,
  face as facePrimitive,
  applyEase,
} from "./primitives.mjs";
import { ARM_POSES } from "../rig/arm-poses.mjs";
import { ease } from "../scene/easing.mjs";
import { validateScene } from "../scene/validate.mjs";
import { canonicalClone } from "../show/resolver.mjs";
import { validateDirectives, channelsFor, castEntries } from "./directives.mjs";
import { auditMotion, r3, rigLengthsPx, hipOf, shoulderOf, LEG_REST_H } from "./audit.mjs";

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const clamp01 = (v) => clamp(v, 0, 1);
const lerp = (a, b, t) => a + (b - a) * t;
const smoothstep = (t) => {
  const x = clamp01(t);
  return x * x * (3 - 2 * x);
};
const rotateTarget = (t, deg) => {
  const r = (deg * Math.PI) / 180;
  const c = Math.cos(r);
  const s = Math.sin(r);
  return { x: r3(t.x * c - t.y * s), y: r3(t.x * s + t.y * c) };
};
const DEG = Math.PI / 180;

/** Beat envelope factor for a frame inside a react/pose window. */
function beatEnvelope(prep, f) {
  const { ant, hold, set } = prep.beat;
  const t0 = prep.t0;
  const antEnd = t0 + ant;
  const holdEnd = t0 + ant + hold;
  if (f < antEnd) return clamp01(0.3 * ((f - t0 + 1) / ant));
  if (f < holdEnd) return 1;
  return clamp01(1 - (f - holdEnd + 1) / set);
}

// ------------------------------------------------------- gesture speed
// A gesture's hand may move at most 15 px/frame (the QA joint-jump
// bar: 15% of the 100 px arm limb), and the accel gate caps velocity
// changes at 10 px/frame^2. A wave raises the hand through ~140 deg
// on a ~220 px arc; a smoothstep rise over 40% of a 24-frame window
// peaks at ~39 px/frame, and even the angular blend peaks at ~36.
// The only honest fix is to take as many frames as the hand path
// needs at a capped speed and extend the window when that exceeds
// the storyboard window (the same way a pose `hold` extends its
// window). The rise/retract use a trapezoidal velocity profile with
// 2-frame ramps, so the velocity steps are at most ~7 px/frame^2,
// inside the accel gate; the hold keeps the pose readable between
// them, and the wave's rock / cheer's bounce happen only during the
// hold, where the hand is otherwise still.
const GESTURE_HAND_VMAX_PX = 13; // QA bar is 15; 2 px covers idle sway and rounding
const GESTURE_SWAY_MARGIN_RAD = 0.09; // idle arm sway, +/-5 deg

/**
 * Speed-capped envelope for one gesture: {R, H, rise, total}.
 * R is the rise (and retract) length in frames, H the hold, rise[k]
 * the blend progress at rise frame k (0..R-1), total = 2R + H.
 * Returns null when the pose has no arm target to measure.
 */
function gestureProfile(ctx, d) {
  const poseDef = ARM_POSES[d.pose];
  if (!poseDef) return null;
  const sides = d.arm === "both" ? ["left", "right"] : d.arm === "left" ? ["left"] : ["right"];
  const Lpx = ctx.L.L; // total arm length in px at this H (rigLengthsPx already scales by H)
  const rest = clip("idle").sample(0).arms;
  let pathPx = 0;
  for (const side of sides) {
    const target = poseDef.targets[side];
    const from = rest && rest[side] ? rest[side].targetUnits : null;
    if (!target || !from) continue;
    const r0 = Math.hypot(from.x, from.y);
    const r1 = Math.hypot(target.x, target.y);
    let dth = Math.atan2(target.y, target.x) - Math.atan2(from.y, from.x);
    while (dth > Math.PI) dth -= 2 * Math.PI;
    while (dth < -Math.PI) dth += 2 * Math.PI;
    pathPx = Math.max(pathPx, ((r0 + r1) / 2) * (Math.abs(dth) + GESTURE_SWAY_MARGIN_RAD) * Lpx);
  }
  if (pathPx <= 0) return null;
  const windowLen = d.t1 - d.t0 + 1;
  // R frames hold R-1 steps; the 2-step ramps (first and last step at
  // V/2) cover V*(R-2) px in total, so R needs the +2 for the rise
  // to reach exactly 1 at its last frame. (With +1 the rise stopped
  // at (R-2)/(R-1) and the hold entry jumped the last ~6% of the
  // path in one frame: measured Nov 20 2026, cheer accel 11.1
  // px/frame^2 at the hold entry.)
  const R = Math.ceil(pathPx / GESTURE_HAND_VMAX_PX) + 2;
  const H = Math.max(5, Math.round(0.2 * windowLen));
  const V = pathPx / (R - 2);
  const rise = [];
  let cum = 0;
  for (let k = 0; k < R; k++) {
    if (k > 0) cum += V * Math.min(k / 2, 1, (R - k) / 2);
    rise.push(r3(clamp01(cum / pathPx)));
  }
  return { R, H, rise, total: 2 * R + H };
}

function prepDirectives(ctxs, directives) {
  return directives.map((d, idx) => {
    let t1eff = d.t1;
    let beatWin = null;
    let gesture = null;
    if (d.do === "gesture" && Number.isInteger(d.t0) && Number.isInteger(d.t1)) {
      const ctx = ctxs.find((c) => c.instanceId === d.on);
      if (ctx) {
        gesture = gestureProfile(ctx, d);
        if (gesture && gesture.total > d.t1 - d.t0 + 1) {
          // The hand needs more frames than the storyboard window
          // allows at the QA speed cap; extend the window so the
          // gesture completes instead of snapping back mid-raise.
          t1eff = d.t0 + gesture.total - 1;
        }
      }
    }
    if ((d.do === "react" || d.do === "pose") && Number.isInteger(d.t0) && Number.isInteger(d.t1)) {
      const len = d.t1 - d.t0 + 1;
      const ant = clamp(Math.round(len * 0.15), 2, 6);
      const set = clamp(Math.round(len * 0.15), 2, 6);
      let hold = Math.max(1, len - ant - set);
      if (d.hold !== undefined && hold < d.hold) {
        hold = d.hold;
        t1eff = d.t0 + ant + hold + set - 1;
      }
      const b = beat(hold, ant, set);
      beatWin = { ant, hold, set, total: b.total };
    }
    return { idx, d, t0: d.t0, t1: d.t1, t1eff, channels: channelsFor(d), beat: beatWin, gesture };
  });
}

function detectCollisions(preps) {
  const collisions = [];
  const hard = [];
  for (let i = 0; i < preps.length; i++) {
    for (let j = i + 1; j < preps.length; j++) {
      const a = preps[i];
      const b = preps[j];
      if (a.t0 > b.t1eff || b.t0 > a.t1eff) continue;
      const shared = a.channels.filter((c) => b.channels.includes(c));
      for (const channel of shared) {
        const overlap = [Math.max(a.t0, b.t0), Math.min(a.t1eff, b.t1eff)];
        const gestureFirst = a.d.do === "gesture" && b.d.do === "walkTo";
        const gestureSecond = b.d.do === "gesture" && a.d.do === "walkTo";
        if (channel.startsWith("arms.") && (gestureFirst || gestureSecond)) {
          const g = gestureFirst ? a : b;
          const w = gestureFirst ? b : a;
          collisions.push({
            type: "OVERRIDE",
            directive: g.idx,
            verb: "gesture",
            other: w.idx,
            otherVerb: "walkTo",
            channel,
            frames: overlap,
            note: "gesture wins that arm only; the other arm keeps its walk swing",
          });
        } else {
          hard.push({ channel, a: a.idx, b: b.idx, aVerb: a.d.do, bVerb: b.d.do, frames: overlap });
        }
      }
    }
  }
  return { collisions, hard };
}

// ------------------------------------------------------------------ walk
// Foot-contact schedule from a gait clip's footPhase, in arc-length
// coordinates along the walk path (s = distance travelled from the
// walk start, hip arc). Each foot gets sorted contact intervals
// [{sStart, sEnd, q}] where q is the pin arc position. The phase
// advances with frames, so a contact [a, b] in phase c maps to
// s in [(c + a - phase0) * K, (c + b - phase0) * K] with K the arc
// length per full cycle (2 * stepLen). The first interval for a
// foot that starts at s = 0 uses the rest pin; every other landing
// is half a step ahead of the hip at landing time
// (q = sStart + stepLen/2), which keeps the stance foot's arc
// offset inside +-stepLen/2 and the leg in reach.
function buildWalkSchedule(gaitClip, K, stepLen, restQ, phase0, D) {
  const intervals = { left: [], right: [] };
  const maxCycles = K > 0 ? Math.ceil(D / K) + 2 : 1;
  for (const entry of gaitClip.footPhase) {
    const foot = entry.foot;
    const [a, b] = entry.contact;
    for (let c = 0; c < maxCycles; c++) {
      const sStart = (c + a - phase0) * K;
      if (sStart > D) break;
      const sEnd = (c + b - phase0) * K;
      const q = sStart <= 0 ? restQ[foot] : sStart + stepLen / 2;
      intervals[foot].push({ sStart, sEnd, q });
    }
  }
  // Final pins: where each foot must be when the walk ends, so the
  // run stops in a reachable standing pose instead of stranding a
  // foot at its last stride pin. The rest pin sits under the final
  // hip at the foot's rest offset (restQ), i.e. within leg reach at
  // any root height. footAt lands a foot that is still in flight at
  // the end on its final pin, and plants a foot already there.
  const finalQ = { left: D + restQ.left, right: D + restQ.right };
  return { intervals, restQ, finalQ };
}

/** Foot world position for a pin arc position q. */
function pinPos(hipStart, dir, q, legLen) {
  return {
    x: r3(hipStart.x + dir.x * q),
    y: r3(hipStart.y + dir.y * q + LEG_REST_H * legLen),
  };
}

/**
 * One foot at arc position s: planted at its pin inside a contact
 * interval, in flight between intervals, settled at its last pin at
 * or past the walk end. Returns {foot, planted, pinned, lift, q,
 * dipD} where dipD is the arc offset (q - s) the root dip uses.
 */
function footAt(schedule, foot, s, clipLift, D, hipStart, dir, legLen, H) {
  const list = schedule.intervals[foot];
  if (s >= D) {
    // Inside a contact interval that reaches the end (the end is
    // inclusive: an interval ending exactly at D still holds the
    // foot at the walk's last frame): keep its pin. The old code
    // used a strict < on sEnd, so an interval ending exactly at D
    // fell through to the final pin and the foot teleported 17.5 px
    // in one frame (measured Nov 20 2026: FOOT_SLIP at frame 48 of
    // a 300 px walk). A foot in flight at the end flies to its
    // final pin instead, landing exactly when the walk ends: the
    // smoothstep's derivative is 0 at the landing, so the last step
    // is small and the foot does not teleport.
    for (const iv of list) {
      if (s >= iv.sStart && s <= iv.sEnd) {
        return { foot: pinPos(hipStart, dir, iv.q, legLen), planted: true, pinned: true, lift: 0, q: iv.q, dipD: iv.q - D };
      }
    }
    let q0 = schedule.restQ[foot];
    let s0 = 0;
    for (const iv of list) {
      if (iv.sEnd <= s) {
        q0 = iv.q;
        s0 = iv.sEnd;
      }
    }
    const q1f = schedule.finalQ[foot];
    const u = D > s0 ? clamp01((s - s0) / (D - s0)) : 1;
    const q = lerp(q0, q1f, smoothstep(u));
    const pos = pinPos(hipStart, dir, q, legLen);
    const landed = u >= 1;
    if (!landed) pos.y = r3(pos.y - clipLift * 0.09 * H);
    return { foot: pos, planted: landed, pinned: landed, lift: landed ? 0 : r3(clipLift), q, dipD: q - s };
  }
  for (const iv of list) {
    if (s >= iv.sStart && s < iv.sEnd) {
      return { foot: pinPos(hipStart, dir, iv.q, legLen), planted: true, pinned: true, lift: 0, q: iv.q, dipD: iv.q - s };
    }
  }
  let q0 = schedule.restQ[foot];
  let s0 = 0;
  let q1 = null;
  let s1 = null;
  for (const iv of list) {
    if (iv.sEnd <= s) {
      q0 = iv.q;
      s0 = iv.sEnd;
    } else if (iv.sStart > s && q1 === null) {
      q1 = iv.q;
      s1 = iv.sStart;
    }
  }
  if (q1 === null) {
    // No next landing inside the window: the foot is in flight
    // toward its final pin, landing exactly when the walk ends.
    // Planting it at its last pin instead stranded it up to a full
    // stride behind the hip while the root kept moving (the Test A
    // run's root drop collapsed from frame 41 on for this reason).
    const s1 = D;
    const q1f = schedule.finalQ[foot];
    const u = s1 > s0 ? clamp01((s - s0) / (s1 - s0)) : 1;
    const q = lerp(q0, q1f, smoothstep(u));
    const pos = pinPos(hipStart, dir, q, legLen);
    pos.y = r3(pos.y - clipLift * 0.09 * H);
    return { foot: pos, planted: false, pinned: false, lift: r3(clipLift), q, dipD: q - s };
  }
  const u = s1 > s0 ? clamp01((s - s0) / (s1 - s0)) : 1;
  const q = lerp(q0, q1, smoothstep(u));
  const pos = pinPos(hipStart, dir, q, legLen);
  pos.y = r3(pos.y - clipLift * 0.09 * H);
  return { foot: pos, planted: false, pinned: false, lift: r3(clipLift), q, dipD: q - s };
}

// ------------------------------------------------------- frame synthesis
const RANKS = { walkTo: 10, hop: 10, turn_around: 10, pose: 10, gesture: 20, look_at: 25, react: 30, face: 30, contact: 40, fade_out: 50 };

function baseExpression(castExpr) {
  if (castExpr === "happy" || castExpr === "surprised" || castExpr === "sleepy") return castExpr;
  return "neutral";
}

function makeInstanceCtx(castEntry, node) {
  const H = node.box.h;
  const L = rigLengthsPx(castEntry.rig, H);
  const startPos = (castEntry.state && castEntry.state.position) || { x: node.box.x, y: node.box.y };
  return {
    instanceId: castEntry.instanceId,
    node: castEntry.node,
    H,
    L,
    box: { ...node.box },
    startPos: { ...startPos },
    baseExpr: baseExpression(castEntry.state && castEntry.state.expression),
    castRig: castEntry.rig,
  };
}

function makeRuntime(ctx) {
  const hip0 = hipOf(ctx.startPos, ctx.H, ctx.L.legLen);
  return {
    baseRoot: { ...ctx.startPos },
    rotationDeg: 0,
    opacity: 1,
    restFoot: {
      left: { x: r3(hip0.x - 0.05 * ctx.H), y: r3(hip0.y + LEG_REST_H * ctx.L.legLen) },
      right: { x: r3(hip0.x + 0.05 * ctx.H), y: r3(hip0.y + LEG_REST_H * ctx.L.legLen) },
    },
    contact: { propId: null, held: false, attach: null },
    snapshots: new Map(),
    rightHand: null,
    opacityPerFrame: new Map(),
    // Elbow branch per arm ({side, target} or null); finaliseState
    // mirrors the elbow to hold one branch within a smooth stream.
    armBranch: { left: null, right: null },
    // Seated drop carried across directives, in H units (0 standing,
    // 0.16 fully seated). A sit latches it; a stand decays it; it is
    // what keeps the character seated through a following laugh
    // instead of springing back up at the sit window's end.
    seatDropH: 0,
    // Decay profile for standing up before a walk (see
    // decaySeatForWalk): {t0, from} while a decay is running.
    seatDecay: null,
    // Drop-control segments for this instance's walks (see
    // buildDropProfile): {t0, t1, dc} with dc the constant drop px
    // the walk's longest step needs. Set before the frame loop.
    dropSegs: [],
    // Every walkTo window for this instance ({t0, t1}), including
    // walks too short for a drop segment; the settle uses it to
    // tell a chained walk from open frames. Set before the loop.
    walkWindows: [],
    // Post-walk foot settle: {steps: [{foot, from, to, f0, f1}],
    // until}. Built when a walk ends with a foot far from its rest
    // pin; the frame loop steps such feet home after the walk.
    settle: null,
  };
}

/** Arc coordinate of a world foot position on a walk path. */
function restQOf(restFoot, hipStart, dir, legLen) {
  const dx = restFoot.x - hipStart.x;
  const dy = restFoot.y - hipStart.y;
  return r3(dx * dir.x + dy * dir.y - LEG_REST_H * legLen * dir.y);
}

// ------------------------------------------------------- drop control
// A walk's root height is held, not tracked. The per-frame drop used
// to follow the stance foot exactly (drop = dy - sqrt(legEff^2 -
// dx^2)), so the root bobbed up to ~9 px/frame vertically while the
// Test A run already travels 14.9 px/frame horizontally, and the
// root's total step tripped the 15% joint-jump bar on steady
// travelling motion (frames 81-130 of scene 2). Instead the drop is
// held at the constant value the window's longest step needs and
// eased in/out over DROP_RAMP_FRAMES around the walk; the root then
// moves flat and the bar measures the travel alone. The constant is
// conservative and needs no schedule: the farthest a foot ever gets
// from the hip mid-walk is half a step (a stance foot at landing, a
// flight foot interpolating between pins), or the rest offset for a
// very short walk, whichever is larger. A held drop of that size
// keeps every foot within 0.98*legLen at every frame, so the legs
// stay in reach while the root stays flat.
const DROP_RAMP_FRAMES = 8;

/** Constant drop px one walk needs, from its distance and window. */
function walkConstDrop(D, windowFrames, gaitName, H, legLen) {
  const gaitClip = clip(gaitName);
  const framesPerStep = Math.max(1, gaitClip.durationFrames / 2);
  const steps = Math.max(1, windowFrames / framesPerStep);
  const stepLen = D > 0 ? D / steps : (gaitClip.strideLengthH * H) / 2;
  // The farthest a foot gets from the hip is the larger of half a
  // step (a normal landing/lift-off) and the leading foot's first
  // contact: it starts on its rest pin 0.05H ahead of the hip and
  // stays planted for a full contact, so by lift-off the hip has
  // travelled a contact's worth of ground past it and the foot ends
  // (contact travel - rest offset) behind the hip. For the walk's
  // 50% contact at 75 px/step that is 55 px, past half a step
  // (37.5 px); the constant drop must cover it, or the leg goes out
  // of reach mid-walk (measured Nov 20 2026: right foot 120.7 px
  // from a 116 px leg at frames 11-13 of a 300 px walk).
  const contactFrac = Math.max(...gaitClip.footPhase.map((e) => e.contact[1] - e.contact[0]));
  const speed = windowFrames > 0 ? D / windowFrames : 0;
  const contactTravel = contactFrac * gaitClip.durationFrames * speed;
  // Flight lag: the smoothstep flight starts slowly while the hip
  // moves at full speed, so a foot in flight falls a few px further
  // behind the hip than its lift-off position before its lift
  // shortens the vertical gap (measured Nov 20 2026: right foot
  // 116.05 px from a 116 px leg at frame 88 of the Test A run, dx
  // 68.2 px against a 63.4 px lift-off bound). A 3 px margin covers
  // the measured lag.
  const maxDx = Math.max(stepLen / 2, contactTravel - 0.05 * H, 0.05 * H) + 3;
  const legEff = 0.98 * legLen;
  const dy = LEG_REST_H * legLen;
  return Math.max(0, dy - Math.sqrt(Math.max(legEff * legEff - maxDx * maxDx, 0)));
}

/**
 * Drop-control segments for one instance: {t0, t1, dc} per walkTo,
 * in t0 order. The start root chains through the walks (each walk
 * starts where the previous one ended), so D is exact per walk.
 * Walks with dc <= 0.5 px get no segment and keep the old
 * per-frame drop (a short walk's drop is already negligible).
 */
function buildDropProfile(ctx, preps) {
  const segs = [];
  let curRoot = { ...ctx.startPos };
  const walks = preps
    .filter((p) => p.d.on === ctx.instanceId && p.d.do === "walkTo")
    .sort((a, b) => a.t0 - b.t0);
  for (const prep of walks) {
    const d = prep.d;
    const D = Math.hypot(d.to.x - curRoot.x, d.to.y - curRoot.y);
    const dc = walkConstDrop(D, Math.max(1, prep.t1 - prep.t0), d.gait || "walk", ctx.H, ctx.L.legLen);
    if (dc > 0.5) segs.push({ t0: prep.t0, t1: prep.t1, dc: r3(dc) });
    curRoot = { x: d.to.x, y: d.to.y };
  }
  return segs;
}

/** Drop control at one frame: {override, floor} (override wins). */
function dropControlAt(segs, f) {
  let override = null;
  let floor = 0;
  for (const s of segs) {
    if (f >= s.t0 && f <= s.t1) {
      override = override === null ? s.dc : Math.max(override, s.dc);
    } else if (f >= s.t0 - DROP_RAMP_FRAMES && f < s.t0) {
      floor = Math.max(floor, s.dc * smoothstep((f - (s.t0 - DROP_RAMP_FRAMES)) / DROP_RAMP_FRAMES));
    } else if (f > s.t1 && f <= s.t1 + DROP_RAMP_FRAMES) {
      floor = Math.max(floor, s.dc * (1 - smoothstep((f - s.t1) / DROP_RAMP_FRAMES)));
    }
  }
  return { override, floor: r3(floor) };
}

function applyWalkTo(prep, f, working, ctx, rt, used) {
  const d = prep.d;
  let snap = rt.snapshots.get(prep.idx);
  if (!snap) {
    const startRoot = { ...rt.baseRoot };
    const gaitName = d.gait || "walk";
    const gaitClip = clip(gaitName);
    const to = { x: d.to.x, y: d.to.y };
    const D = Math.hypot(to.x - startRoot.x, to.y - startRoot.y);
    const dir = D > 1e-9 ? { x: (to.x - startRoot.x) / D, y: (to.y - startRoot.y) / D } : { x: 1, y: 0 };
    // The gait is time-warped to the window: one step takes
    // durationFrames/2 frames, so the realised step is D over the
    // number of steps the window holds. locomote is called with
    // the realised per-cycle stride so its arc table matches.
    const windowFrames = Math.max(1, prep.t1 - prep.t0);
    const framesPerStep = Math.max(1, gaitClip.durationFrames / 2);
    const steps = windowFrames / framesPerStep;
    const strideLenH = D > 0 ? (2 * (D / steps)) / ctx.H : gaitClip.strideLengthH;
    const loc = locomote([startRoot, to], gaitClip, strideLenH, ctx.H);
    const stepLen = loc.stepPx;
    const cyclePx = loc.stridePx;
    const hipStart = hipOf(startRoot, ctx.H, ctx.L.legLen);
    const restQ = {
      left: restQOf(rt.restFoot.left, hipStart, dir, ctx.L.legLen),
      right: restQOf(rt.restFoot.right, hipStart, dir, ctx.L.legLen),
    };
    // Start on the leading rest foot: the first stance foot is the
    // one ahead of the hip, so the first step stays in leg reach.
    const leading = restQ.left >= restQ.right ? "left" : "right";
    const phase0 = leading === "left" ? 0 : 0.5;
    const schedule = buildWalkSchedule(gaitClip, Math.max(cyclePx, 1e-9), stepLen, restQ, phase0, D);
    snap = {
      startRoot,
      dir,
      D,
      gaitName,
      gaitClip,
      stridePx: cyclePx,
      stepLen,
      hipStart,
      schedule,
      phase0,
      framesPerStep,
    };
    rt.snapshots.set(prep.idx, snap);
    used.clips.add(gaitName);
    used.primitives.add("locomote");
  }
  const len = prep.t1 - prep.t0;
  const p = len > 0 ? clamp01((f - prep.t0) / len) : 1;
  // Constant arc speed: the root follows the path by arc length,
  // and the clip phase advances with frames, so steps stay locked
  // to arc length (locomote's rule). An eased root would desync
  // from the frame-paced steps and stretch the stance leg.
  const s = p * snap.D;
  rt.baseRoot = { x: r3(snap.startRoot.x + snap.dir.x * s), y: r3(snap.startRoot.y + snap.dir.y * s) };
  working.rootBase = { ...rt.baseRoot };
  working.walkS = s;
  const phase = (snap.phase0 + ((f - prep.t0) / snap.framesPerStep) * 0.5) % 1;
  const clipS = clipSample(snap.gaitClip, phase);
  const energy = d.energy === undefined ? 0.5 : d.energy;
  working.clipBobH += clipS.bobH;
  working.bodyLeanDeg = r3(clipS.bodyLeanDeg * (0.6 + 0.4 * energy));
  if (clipS.arms) {
    for (const side of ["left", "right"]) {
      if (clipS.arms[side]) working.armTargets[side] = { targetUnits: { ...clipS.arms[side].targetUnits }, hand: clipS.arms[side].hand };
    }
  }
  for (const side of ["left", "right"]) {
    const clipLift = side === "left" ? clipS.legLiftL ?? 0 : clipS.legLiftR ?? 0;
    const solved = footAt(snap.schedule, side, s, clipLift, snap.D, snap.hipStart, snap.dir, ctx.L.legLen, ctx.H);
    working.legs[side] = { lift: solved.lift, foot: solved.foot, planted: solved.planted, pinned: solved.pinned, dipD: solved.dipD, arcQ: solved.q };
  }
  if (f === prep.t1) {
    // Feet stay where the walk left them; they become the rest pins.
    for (const side of ["left", "right"]) {
      const solved = footAt(snap.schedule, side, snap.D, 0, snap.D, snap.hipStart, snap.dir, ctx.L.legLen, ctx.H);
      rt.restFoot[side] = { ...solved.foot };
    }
    // A foot that ends its walk far from its rest pin (a contact
    // interval straddling the end can leave one up to half a step
    // out) steps home over the following frames instead of staying
    // stranded: at root height the leg could not reach it once the
    // drop eases out, and the stranded pin kept scene 2
    // unreachable for 21 frames past the run end. Feet already on
    // their rest pins (the usual case after the final-pin fix)
    // settle nothing.
    rt.settle = buildSettle(rt, ctx, snap, prep);
  }
  used.primitives.add("ikTarget");
}

/**
 * Build the post-walk settle for feet that ended far from their rest
 * pins. Each such foot steps home over 6 frames (farthest first),
 * lifted while it travels so the root drop can fall with it; a foot
 * already within 4 px of its rest pin needs no step. Returns null
 * when there is nothing to settle, or when another walk starts
 * inside the settle window (the next walk's schedule owns the feet
 * then).
 */
function buildSettle(rt, ctx, snap, prep) {
  const chained = (rt.walkWindows || []).some((w) => w.t0 > prep.t1 && w.t0 <= prep.t1 + 12);
  if (chained) return null;
  const finalRoot = { x: snap.startRoot.x + snap.dir.x * snap.D, y: snap.startRoot.y + snap.dir.y * snap.D };
  const hipFinal = hipOf(finalRoot, ctx.H, ctx.L.legLen);
  const steps = [];
  for (const side of ["left", "right"]) {
    const from = { ...rt.restFoot[side] };
    const sgn = side === "left" ? -1 : 1;
    const to = { x: r3(hipFinal.x + sgn * 0.05 * ctx.H), y: r3(hipFinal.y + LEG_REST_H * ctx.L.legLen) };
    const dist = Math.hypot(to.x - from.x, to.y - from.y);
    if (dist > 4) steps.push({ foot: side, from, to, dist });
  }
  if (!steps.length) return null;
  steps.sort((a, b) => b.dist - a.dist);
  let f0 = prep.t1 + 1;
  for (const st of steps) {
    st.f0 = f0;
    st.f1 = f0 + 6;
    f0 = st.f1;
  }
  return { steps, until: f0 - 1 };
}

/** Apply an active post-walk settle to this frame's working legs. */
function applySettle(rt, ctx, f, working) {
  const st = rt.settle;
  if (!st) return;
  if (f > st.until) {
    rt.settle = null;
    return;
  }
  for (const step of st.steps) {
    const leg = working.legs[step.foot];
    if (f < step.f0) continue;
    if (f >= step.f1) {
      leg.foot = { ...step.to };
      leg.lift = 0;
      leg.planted = true;
      leg.pinned = true;
      rt.restFoot[step.foot] = { ...step.to };
      continue;
    }
    const u = (f - step.f0) / (step.f1 - step.f0);
    const s = smoothstep(u);
    const lift = Math.sin(Math.PI * u);
    leg.foot = {
      x: r3(lerp(step.from.x, step.to.x, s)),
      y: r3(lerp(step.from.y, step.to.y, s) - 0.6 * lift * 0.09 * ctx.H),
    };
    leg.lift = r3(0.6 * lift);
    leg.planted = false;
    leg.pinned = false;
  }
}

/**
 * Stand a seated character up over the 8 frames before a walk
 * starts, so the drop does not jump from the seated 0.16H to the
 * walk's constant drop in one frame at the walk's first frame. Runs
 * after the directives each frame; only triggers when a walk with a
 * drop segment starts within the ramp window (a walk with no
 * segment has no drop override, so no jump is possible).
 */
function decaySeatForWalk(rt, f, working) {
  if (!rt.seatDropH) {
    rt.seatDecay = null;
    return;
  }
  const next = rt.dropSegs.find((s) => s.t0 >= f && s.t0 - f <= DROP_RAMP_FRAMES);
  if (!next) {
    rt.seatDecay = null;
    return;
  }
  if (!rt.seatDecay || rt.seatDecay.t0 !== next.t0) rt.seatDecay = { t0: next.t0, from: rt.seatDropH };
  const u = smoothstep((f - (next.t0 - DROP_RAMP_FRAMES)) / DROP_RAMP_FRAMES);
  const target = rt.seatDecay.from * (1 - u);
  working.clipBobH += target - rt.seatDropH;
  working.scaleY = 1 - 0.06 * clamp01(target / 0.16);
  rt.seatDropH = target;
  if (f >= next.t0) rt.seatDecay = null;
}

function applyHop(prep, f, working, ctx, rt, used) {
  const len = prep.t1 - prep.t0;
  const p = len > 0 ? clamp01((f - prep.t0) / len) : 1;
  const bump = Math.sin(Math.PI * p) ** 2;
  const partial = posePrimitive(ctx.castRig, "hop", bump);
  working.hopRise = 0.12 * ctx.H * Math.sin(Math.PI * p);
  working.bodyLeanDeg = partial.bodyLeanDeg;
  working.scaleY = partial.scaleY;
  if (partial.arms) {
    for (const side of ["left", "right"]) {
      if (partial.arms[side]) working.armTargets[side] = { targetUnits: { ...partial.arms[side].targetUnits }, hand: partial.arms[side].hand };
    }
  }
  const airborne = Math.sin(Math.PI * p) >= 0.1;
  for (const side of ["left", "right"]) {
    const lift = side === "left" ? partial.legLiftL : partial.legLiftR;
    working.legs[side] = {
      lift: r3(lift),
      foot: { x: rt.restFoot[side].x, y: r3(rt.restFoot[side].y - working.hopRise) },
      planted: !airborne,
      pinned: !airborne,
      dipD: null,
      arcQ: null,
    };
  }
  used.primitives.add("pose");
  used.primitives.add("ikTarget");
}

function applyTurn(prep, f, working, ctx, rt, used) {
  const len = prep.t1 - prep.t0;
  const p = len > 0 ? clamp01((f - prep.t0) / len) : 1;
  let snap = rt.snapshots.get(prep.idx);
  if (!snap) {
    snap = { startRotation: rt.rotationDeg };
    rt.snapshots.set(prep.idx, snap);
  }
  const warped = timeWarp(clip("turn"), len + 1);
  const clipS = clipSample(warped, p);
  const degrees = prep.d.degrees === undefined ? 180 : prep.d.degrees;
  working.root.rotationDeg = r3(snap.startRotation + degrees * (clipS.rootRotationDeg / 180));
  rt.rotationDeg = working.root.rotationDeg;
  if (clipS.head) {
    working.head.tiltDeg = clipS.head.tiltDeg;
    working.head.turn = clipS.head.turn;
  }
  used.clips.add("turn");
}

function applyPose(prep, f, working, ctx, rt, used) {
  const d = prep.d;
  const len = prep.t1 - prep.t0;
  const p = len > 0 ? clamp01((f - prep.t0) / len) : 1;
  const env = prep.beat ? beatEnvelope(prep, f) : 1;
  if (d.pose === "sit") {
    const warped = timeWarp(clip("sit"), len + 1);
    const clipS = clipSample(warped, p);
    // Latched envelope: ramp in over the anticipation frames, then
    // hold at 1 for the rest of the window. The beat envelope's
    // settle decayed the pose back to standing over the last frames
    // (root rose ~15 px/frame at frames 20-23 of a 24-frame sit,
    // QA_JOINT_JUMP + QA_ACCELERATION_SPIKE), which is also the
    // wrong acting: a sit ends seated. The seated drop latches in
    // rt.seatDropH and is carried into later frames until a stand
    // decays it, so a laugh after the sit stays seated too. max()
    // keeps a chained sit (or a sit after a partial stand) from
    // snapping the character up and re-sitting.
    const envSit = prep.beat ? (f < prep.t0 + prep.beat.ant ? 0.3 * ((f - prep.t0 + 1) / prep.beat.ant) : 1) : 1;
    const seated = clipS.bobH * envSit;
    const seatedHeld = Math.max(seated, rt.seatDropH);
    working.clipBobH += seatedHeld - rt.seatDropH;
    rt.seatDropH = seatedHeld;
    working.bodyLeanDeg = clipS.bodyLeanDeg;
    working.scaleY = 1 - 0.06 * envSit;
    for (const side of ["left", "right"]) {
      const lift = side === "left" ? clipS.legLiftL : clipS.legLiftR;
      working.legs[side] = {
        lift: r3(lift * envSit),
        foot: { ...rt.restFoot[side] },
        planted: true,
        pinned: true,
        dipD: null,
        arcQ: null,
      };
    }
    used.clips.add("sit");
  } else if (d.pose === "stand") {
    const clipS = clipSample("stand", 0);
    working.bodyLeanDeg = clipS.bodyLeanDeg;
    // Stand up over the window: decay the latched seated drop to 0
    // instead of dropping it in one frame at the directive's start.
    const target = rt.seatDropH * (1 - applyEase("smooth", p));
    working.clipBobH += target - rt.seatDropH;
    working.scaleY = 1 - 0.06 * clamp01(target / 0.16);
    rt.seatDropH = target;
    for (const side of ["left", "right"]) {
      working.legs[side] = { lift: 0, foot: { ...rt.restFoot[side] }, planted: true, pinned: true, dipD: null, arcQ: null };
    }
    used.clips.add("stand");
  } else {
    const clipS = clipSample("idle", ((f - prep.t0) / 48) % 1);
    working.bodyLeanDeg = clipS.bodyLeanDeg;
    working.clipBobH += clipS.bobH * env;
    if (clipS.arms) {
      for (const side of ["left", "right"]) {
        if (clipS.arms[side]) working.armTargets[side] = { targetUnits: { ...clipS.arms[side].targetUnits }, hand: clipS.arms[side].hand };
      }
    }
    if (clipS.head) {
      working.head.tiltDeg = clipS.head.tiltDeg;
      working.head.turn = clipS.head.turn;
    }
    used.clips.add("idle");
  }
  used.primitives.add("beat");
}

function applyGesture(prep, f, working, ctx, rt, used) {
  const d = prep.d;
  const prof = prep.gesture;
  const k = f - prep.t0;
  // Blend progress from the speed-capped profile (see
  // gestureProfile): rise over R frames, hold H, retract over R.
  // The hand moves at most ~13 px/frame during the rise/retract,
  // inside the 15 px QA joint-jump bar; the old 40/20/40 smoothstep
  // peaked at ~36-39 px/frame on the hand. holdK is the frame index
  // inside the hold (-1 outside it); the wave's rock and the cheer's
  // bounce run only there, where the hand is otherwise still.
  let a;
  let holdK = -1;
  if (prof) {
    if (k < prof.R) a = prof.rise[k];
    else if (k < prof.R + prof.H) {
      a = 1;
      holdK = k - prof.R;
    } else a = 1 - prof.rise[k - (prof.R + prof.H)];
  } else {
    // No profile (pose with no arm target): fall back to the old
    // 40/20/40 smoothstep envelope.
    const len = prep.t1 - prep.t0;
    const p = len > 0 ? clamp01(k / len) : 1;
    a = p < 0.4 ? applyEase("smooth", p / 0.4) : p < 0.6 ? 1 : 1 - applyEase("smooth", (p - 0.6) / 0.4);
  }
  const sides = d.arm === "both" ? ["left", "right"] : d.arm === "left" ? ["left"] : ["right"];
  if (d.pose === "point") {
    // Full-extension values from the point clip (its mid-clip sample
    // is the full pose); the timing comes from the uniform profile,
    // not the clip's own 35/35 smoothstep envelope, so the hand
    // stays inside the QA speed bar. The clip itself is unchanged.
    const full = clip("point").sample(0.5);
    if (full.arms && full.arms.right && sides.includes("right")) {
      const under = working.armTargets.right;
      working.armTargets.right = {
        targetUnits:
          under && under.targetUnits
            ? blendArmTargets(under.targetUnits, full.arms.right.targetUnits, a)
            : { ...full.arms.right.targetUnits },
        hand: full.arms.right.hand,
      };
    }
    if (full.head) working.head.turn = r3(full.head.turn * a);
    working.bodyLeanDeg = r3((full.bodyLeanDeg || 0) * a);
    used.clips.add("point");
    return;
  }
  const poseDef = ARM_POSES[d.pose];
  for (const side of sides) {
    const target = poseDef.targets[side];
    if (!target) continue;
    const underlying = working.armTargets[side];
    if (!underlying || !underlying.targetUnits) continue;
    let blended = blendArmTargets(underlying.targetUnits, target, a);
    // One slow rock / bounce across the hold only: during the
    // rise/retract the hand is already at the speed cap, and an
    // oscillation on top would push it over the bar. The shape is a
    // sin^2 bump, which starts and ends at zero velocity (a sine
    // starts at maximum velocity and spiked the accel gate at the
    // hold entry, measured Nov 20 2026: 19.4 px/frame^2). The wave's
    // rock follows through in the rise's own angular direction, so
    // the hand does not reverse at the hold entry.
    if (d.pose === "wave" && holdK >= 0) {
      const dth = Math.atan2(target.y, target.x) - Math.atan2(underlying.targetUnits.y, underlying.targetUnits.x);
      const sgn = dth >= 0 ? 1 : -1;
      const bump = Math.sin((Math.PI * holdK) / prof.H) ** 2;
      blended = rotateTarget(blended, sgn * 5 * bump);
    }
    if (d.pose === "cheer" && holdK >= 0) {
      const bump = Math.sin((Math.PI * holdK) / prof.H) ** 2;
      blended = { x: blended.x, y: r3(blended.y - 0.05 * bump) };
    }
    working.armTargets[side] = { targetUnits: blended, hand: poseDef.hands[side] };
  }
  used.primitives.add("ikTarget");
}

function applyReact(prep, f, working, ctx, rt, used) {
  const d = prep.d;
  const len = prep.t1 - prep.t0;
  const p = len > 0 ? clamp01((f - prep.t0) / len) : 1;
  const env = prep.beat ? beatEnvelope(prep, f) : 1;
  const intensity = d.intensity === undefined ? 1 : d.intensity;
  const warped = timeWarp(clip(d.emotion), len + 1);
  const clipS = clipSample(warped, p);
  if (env > 0.5) working.face.expression = clipS.face.expression;
  working.face.mouthOpen = r3(clipS.face.mouthOpen * env * intensity);
  working.face.eyeClose = r3(clipS.face.eyeClose * env * intensity);
  working.bodyLeanDeg = r3(clipS.bodyLeanDeg * env);
  if (clipS.head) {
    working.head.tiltDeg = r3(clipS.head.tiltDeg * env);
    working.head.turn = r3(clipS.head.turn * env);
  }
  working.clipBobH += clipS.bobH * env;
  used.clips.add(d.emotion);
  used.primitives.add("beat");
}

function applyFace(prep, f, working, ctx, rt, used) {
  const partial = facePrimitive(prep.d.expression, 1);
  working.face = { ...partial.face };
  used.primitives.add("face");
}

function applyLookAt(prep, f, working, ctx, rt, baseRoots, used) {
  const d = prep.d;
  let target;
  if (typeof d.target === "string") {
    const other = baseRoots.get(d.target);
    if (!other) return;
    target = { x: other.x, y: other.y };
  } else {
    target = { x: d.target.x, y: d.target.y };
  }
  const hip = hipOf(working.rootBase, ctx.H, ctx.L.legLen);
  const headPos = { x: hip.x, y: r3(hip.y - 0.3 * ctx.H) };
  const partial = lookAt({ x: target.x - headPos.x, y: target.y - headPos.y }, 0.3, 0.7);
  working.head.tiltDeg = partial.head.tiltDeg;
  working.head.turn = partial.head.turn;
  used.primitives.add("lookAt");
}

function applyContact(prep, f, working, ctx, rt, report, used) {
  const d = prep.d;
  if (f !== prep.t0) return;
  if (d.action === "grasp") {
    const hip = hipOf(working.rootBase, ctx.H, ctx.L.legLen);
    const shoulder = shoulderOf(hip, "right", ctx.H);
    const distL = Math.hypot(d.propPos.x - shoulder.x, d.propPos.y - shoulder.y) / ctx.L.L;
    if (distL > 1) {
      throw new Error(`compileMotion: UNREACHABLE_TARGET prop at ${JSON.stringify(d.propPos)} is ${distL.toFixed(3)} L from the right shoulder at frame ${f}, beyond 1 L`);
    }
    rt.contact = { propId: d.prop, held: true, attach: null };
    rt.pendingGrasp = { frame: f, prop: d.prop };
  } else {
    rt.contact = { propId: null, held: false, attach: null };
    report.contactEvents.push({ frame: f, action: "release", prop: d.prop, attach: null });
  }
  working.contact = { ...rt.contact };
  used.primitives.add("contact");
}

function applyFadeOut(prep, f, working, ctx, rt, used) {
  const len = prep.t1 - prep.t0;
  const p = len > 0 ? clamp01((f - prep.t0) / len) : 1;
  rt.opacity = r3(1 - p);
  working.opacity = rt.opacity;
}

const APPLY = {
  walkTo: applyWalkTo,
  hop: applyHop,
  turn_around: applyTurn,
  pose: applyPose,
  gesture: applyGesture,
  react: applyReact,
  face: applyFace,
  look_at: applyLookAt,
  contact: applyContact,
  fade_out: applyFadeOut,
};

// ------------------------------------------------------- finalise a frame
// Hold one elbow branch within a smooth arm-target stream.
// solveTwoBone picks its branch from the target's side of straight
// down, so a walk swing crossing straight down would flip the elbow
// every half cycle (a 55 deg one-frame elbow snap). Mirroring the
// elbow across the shoulder->hand line keeps the branch, preserves
// both bone lengths exactly (a reflection is an isometry), and
// leaves the hand on its target, however far the target moves in a
// frame. prev is {side, target} or null.
function stabiliseArmBranch(solved, shoulder, targetUnits, prev, L1) {
  const hand = solved.hand;
  if (!hand || !targetUnits) return { solved, prev };
  const dx = hand.x - shoulder.x;
  const dy = hand.y - shoulder.y;
  const dist = Math.hypot(dx, dy);
  if (dist < 1e-6) return { solved, prev };
  // The solver returns its elbow position; use it directly (the
  // angle convention is shoulder 0 = straight down, so a naive
  // cos/sin of shoulderDeg would put the elbow in the wrong place).
  const elbow = solved.elbow
    ? { x: solved.elbow.x, y: solved.elbow.y }
    : {
        x: shoulder.x + L1 * Math.cos(((solved.shoulderDeg + 90) * Math.PI) / 180),
        y: shoulder.y + L1 * Math.sin(((solved.shoulderDeg + 90) * Math.PI) / 180),
      };
  const cross = dx * (elbow.y - shoulder.y) - dy * (elbow.x - shoulder.x);
  const side = cross > 1e-6 ? 1 : cross < -1e-6 ? -1 : 0;
  // Hold one branch for the whole stream, however far the target
  // moves in a frame. The old 0.3 L reset fired on every frame of a
  // gesture onset (a wave blends ~0.4 L/frame), flipping the elbow
  // and popping the arm 43-57 deg/frame. Mirroring preserves both
  // bone lengths exactly and leaves the hand on its target, so
  // holding is always geometrically valid; a target that truly
  // teleports moves the hand (and the shoulder angle) anyway, and
  // no branch choice can hide that.
  if (prev && prev.side !== 0 && side !== 0 && side !== prev.side) {
    const ax = dx / dist;
    const ay = dy / dist;
    const rx = elbow.x - shoulder.x;
    const ry = elbow.y - shoulder.y;
    const proj = rx * ax + ry * ay;
    const mx = shoulder.x + 2 * proj * ax - rx;
    const my = shoulder.y + 2 * proj * ay - ry;
    // Back to the solver's angle convention: shoulder 0 is straight
    // down, elbow is the signed deflection from the upper arm.
    const norm180 = (d) => (((d + 180) % 360) + 360) % 360 - 180;
    const upperDir = (Math.atan2(my - shoulder.y, mx - shoulder.x) * 180) / Math.PI;
    const shoulderDeg = r3(norm180(upperDir - 90));
    const foreDir = (Math.atan2(hand.y - my, hand.x - mx) * 180) / Math.PI;
    const elbowDeg = r3(norm180(foreDir - upperDir));
    return { solved: { ...solved, shoulderDeg, elbowDeg }, prev: { side: prev.side, target: { ...targetUnits } } };
  }
  return { solved, prev: { side, target: { ...targetUnits } } };
}

function finaliseState(working, ctx, rt, f, warnings) {
  const H = ctx.H;
  // Root drop: the root must drop enough that every planted leg
  // stays in reach, and at least the clip/overlay bob. For a
  // planted foot the hip must satisfy dx^2 + dy^2 <= (0.98*legLen)^2
  // after the drop, where dy shrinks by the drop; drop_foot =
  // dy - sqrt((0.98*legLen)^2 - dx^2). With no planted foot (a run
  // airborne gap) the bob alone sets the root height.
  const bobTotal = working.clipBobH * H + working.overlayBobY;
  const hip0 = hipOf(working.rootBase, H, ctx.L.legLen);
  const legEff = 0.98 * ctx.L.legLen;
  let drop = bobTotal;
  for (const side of ["left", "right"]) {
    const leg = working.legs[side];
    // Every foot counts, planted or in flight: a foot at lift 0 is
    // still on the ground at takeoff/landing, and the leg must
    // reach it. A lifted foot sits higher, so its dy is smaller
    // and it never drives the drop.
    const dx = leg.foot.x - hip0.x;
    const dy = leg.foot.y - hip0.y;
    const reach = Math.sqrt(Math.max(legEff * legEff - dx * dx, 0));
    drop = Math.max(drop, dy - reach);
  }
  // Drop control: while a walk is active the drop is held at the
  // constant the walk needs (flat root, steady travel); around the
  // walk the floor eases in/out. The override replaces the
  // per-frame geometry drop, which is what makes the root flat —
  // the constant already covers the worst foot offset in the
  // window, so no foot goes out of reach while it holds.
  if (working.dropOverride !== null && working.dropOverride !== undefined) drop = working.dropOverride;
  else if (working.dropFloor) drop = Math.max(drop, working.dropFloor);
  working.root.x = r3(working.rootBase.x);
  working.root.y = r3(working.rootBase.y + drop - (working.hopRise || 0));
  working.root.scaleY = r3(working.scaleY);
  working.root.scaleX = r3(1 / working.scaleY);
  const hip = hipOf(working.root, H, ctx.L.legLen);
  const legs = {};
  for (const side of ["left", "right"]) {
    const leg = working.legs[side];
    const swingDeg = r3(Math.atan2(leg.foot.x - hip.x, leg.foot.y - hip.y) / DEG);
    const solved = ikTarget(
      { kind: "leg", side, L1: ctx.L.legL1, L2: ctx.L.legL2, origin: hip },
      leg.foot,
      1,
      leg.planted ? { ...leg.foot } : false,
    );
    if (leg.planted && !solved.reached) {
      warnings.push({
        code: "LEG_UNREACHABLE",
        path: `/frames/${f}/${ctx.instanceId}/legs/${side}`,
        message: `planted ${side} foot is out of leg reach at frame ${f}`,
      });
    }
    legs[side] = {
      lift: r3(leg.lift),
      swingDeg,
      foot: { x: r3(leg.foot.x), y: r3(leg.foot.y) },
      planted: leg.planted,
      pinned: leg.pinned,
    };
  }
  const arms = {};
  for (const side of ["left", "right"]) {
    const t = working.armTargets[side];
    if (!t || !t.targetUnits) {
      arms[side] = { targetUnits: null, hand: t ? t.hand : null, reached: null, shoulderDeg: 0, elbowDeg: 0 };
      continue;
    }
    const shoulder = shoulderOf(hip, side, H);
    const solved0 = ikTarget(
      { kind: "arm", side, L1: ctx.L.L1, L2: ctx.L.L2, origin: shoulder },
      { targetUnits: t.targetUnits },
      1,
      false,
    );
    const { solved, prev } = stabiliseArmBranch(solved0, shoulder, t.targetUnits, rt.armBranch[side], ctx.L.L1);
    rt.armBranch[side] = prev;
    arms[side] = {
      targetUnits: { x: r3(t.targetUnits.x), y: r3(t.targetUnits.y) },
      hand: t.hand || "mitt",
      reached: solved.reached,
      shoulderDeg: solved.shoulderDeg,
      elbowDeg: solved.elbowDeg,
    };
    if (side === "right") rt.rightHand = solved.hand;
  }
  const contact = { ...working.contact };
  if (contact.held && rt.rightHand) {
    contact.attach = { x: r3(rt.rightHand.x), y: r3(rt.rightHand.y) };
  }
  if (rt.pendingGrasp && rt.pendingGrasp.frame === f && contact.attach) {
    // The grasp event carries the solved hand position at its frame.
    rt.pendingGrasp.attach = { ...contact.attach };
  }
  return {
    frame: f,
    root: { ...working.root },
    bodyLeanDeg: r3(working.bodyLeanDeg),
    head: { tiltDeg: r3(working.head.tiltDeg), turn: r3(working.head.turn), expression: working.face.expression },
    arms,
    legs,
    face: { expression: working.face.expression, mouthOpen: r3(working.face.mouthOpen), eyeClose: r3(working.face.eyeClose) },
    contact,
  };
}

// ---------------------------------------------------------- scene building
function collectTracks(frames, ctxs, camPerFrame, opacityPerFrame, fadeInstances, nodeIds, F0, F1) {
  // key "node\0prop" -> Map(frame -> value)
  const tracks = new Map();
  const put = (node, prop, frame, value) => {
    const key = `${node}\0${prop}`;
    if (!tracks.has(key)) tracks.set(key, new Map());
    tracks.get(key).set(frame, value);
  };
  for (const ctx of ctxs) {
    const states = frames[ctx.instanceId];
    for (const s of states) {
      const f = s.frame;
      put(ctx.node, "transform.x", f, r3(s.root.x - ctx.box.x));
      put(ctx.node, "transform.y", f, r3(s.root.y - ctx.box.y));
      put(ctx.node, "transform.rotation", f, r3(s.root.rotationDeg + s.bodyLeanDeg));
      put(ctx.node, "transform.scaleY", f, r3(s.root.scaleY));
      const op = opacityPerFrame.get(ctx.instanceId);
      if (fadeInstances.has(ctx.instanceId) && op && op.has(f)) put(ctx.node, "transform.opacity", f, op.get(f));
      if (nodeIds.has(`${ctx.node}-head`)) put(`${ctx.node}-head`, "transform.rotation", f, r3(s.head.tiltDeg));
      if (nodeIds.has(`${ctx.node}-arm-left`)) put(`${ctx.node}-arm-left`, "transform.rotation", f, r3(s.arms.left.shoulderDeg));
      if (nodeIds.has(`${ctx.node}-arm-right`)) put(`${ctx.node}-arm-right`, "transform.rotation", f, r3(s.arms.right.shoulderDeg));
    }
  }
  if (camPerFrame) {
    for (let f = F0; f <= F1; f++) {
      const cam = camPerFrame.get(f);
      if (!cam) continue;
      put("camera", "zoom", f, r3(cam.zoom));
      put("camera", "center.x", f, r3(cam.center[0]));
      put("camera", "center.y", f, r3(cam.center[1]));
    }
  }
  return tracks;
}

function mergeTracks(scene, tracks, F0, F1, mergedExisting) {
  const existing = new Map();
  for (const t of scene.timeline || []) existing.set(`${t.node}\0${t.prop}`, t);
  const out = [];
  const written = new Set();
  for (const [key, values] of [...tracks.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    const [node, prop] = key.split("\0");
    written.add(key);
    const kept = [];
    const old = existing.get(key);
    if (old) {
      for (const k of old.keys) if (k.f < F0 || k.f > F1) kept.push({ ...k });
      if (kept.length !== old.keys.length) mergedExisting.push({ node, prop, keptKeys: kept.length, droppedKeys: old.keys.length - kept.length });
    }
    const mine = [...values.entries()].map(([f, v]) => ({ f, v }));
    const all = [...kept, ...mine].sort((a, b) => a.f - b.f);
    const dedup = [];
    for (const k of all) {
      const last = dedup[dedup.length - 1];
      if (last && last.f === k.f) dedup[dedup.length - 1] = k;
      else dedup.push(k);
    }
    out.push({ node, prop, keys: dedup });
  }
  for (const t of scene.timeline || []) {
    if (!written.has(`${t.node}\0${t.prop}`)) out.push(t);
  }
  return out;
}

// ------------------------------------------------------------- entry point
/**
 * Compile directives into a new scene plus per-frame motion states.
 * @param {{bundle, scene, directives, fps}} input bundle is a
 *   resolved bundle, scene is the hme.scene/1.0 object (or a bundle
 *   scene entry {scene, cast})
 * @returns {{scene, frames, report}} frames is {instanceId: [state]}
 * @throws on any validation error, channel collision, or a generated
 *   scene that fails validateScene
 */
export function compileMotion({ bundle, scene, directives, fps = 24 }) {
  const report = {
    fps,
    framesStart: null,
    framesEnd: null,
    instances: [],
    collisions: [],
    provenance: [],
    contactEvents: [],
    warnings: [],
    beatExtensions: [],
    gestureExtensions: [],
    mergedExistingTracks: [],
    partNodes: { present: [], missing: [] },
    armsInFramesOnly: false,
    clipsUsed: [],
    primitivesUsed: [],
    fallback: { clipsMissing: false, primitivesMissing: [], notes: [] },
    audit: {},
  };
  let sceneObj = scene;
  if (sceneObj && sceneObj.scene && sceneObj.cast) sceneObj = sceneObj.scene;
  if (!sceneObj || typeof sceneObj !== "object") throw new Error("compileMotion: scene must be an hme.scene/1.0 object");
  const { errors, warnings } = validateDirectives(directives, bundle);
  report.warnings.push(...warnings);
  if (errors.length) {
    throw new Error(`compileMotion: ${errors.map((e) => `${e.code} ${e.path} ${e.message}`).join("; ")}`);
  }
  if (directives.length === 0) {
    return { scene: canonicalClone(sceneObj), frames: {}, report };
  }
  // Resolve the cast for this scene from the bundle. The gesture
  // profiles in prepDirectives need each instance's H and arm
  // length, so the cast contexts are built before the preps.
  const entries = castEntries(bundle);
  const sceneEntry = (bundle && Array.isArray(bundle.scenes) ? bundle.scenes : []).find(
    (e) => e.sceneId === sceneObj.meta.id || (e.scene && e.scene.meta && e.scene.meta.id === sceneObj.meta.id) || e.id === sceneObj.meta.id,
  );
  const sceneCast = sceneEntry && Array.isArray(sceneEntry.cast) ? sceneEntry.cast : [...entries.values()].map((v) => v.cast);
  const ctxs = [];
  for (const cast of sceneCast) {
    const node = (sceneObj.nodes || []).find((n) => n.id === cast.node);
    if (!node) throw new Error(`compileMotion: NODE_MISSING cast instance ${cast.instanceId} names node "${cast.node}", which is not in scene "${sceneObj.meta.id}"`);
    ctxs.push(makeInstanceCtx(cast, node));
  }
  report.instances = ctxs.map((c) => c.instanceId);
  const preps = prepDirectives(ctxs, directives);
  for (const p of preps) {
    if (p.beat && p.t1eff !== p.t1) {
      report.beatExtensions.push({ directive: p.idx, verb: p.d.do, from: p.t1, to: p.t1eff });
    }
    if (p.gesture && p.t1eff !== p.t1) {
      report.gestureExtensions.push({ directive: p.idx, verb: p.d.do, pose: p.d.pose, from: p.t1, to: p.t1eff });
    }
  }
  const { collisions, hard } = detectCollisions(preps);
  report.collisions.push(...collisions);
  if (hard.length) {
    throw new Error(`compileMotion: CHANNEL_COLLISION ${hard.map((h) => `${h.channel} between directive ${h.a} (${h.aVerb}) and ${h.b} (${h.bVerb}) over frames ${h.frames[0]}-${h.frames[1]}`).join("; ")}`);
  }
  const F0 = Math.min(...preps.map((p) => p.t0));
  const F1 = Math.max(...preps.map((p) => p.t1eff));
  report.framesStart = F0;
  report.framesEnd = F1;
  if (F1 > sceneObj.meta.duration) {
    throw new Error(`compileMotion: BAD_FRAME_RANGE directive window ends at frame ${F1}, scene duration is ${sceneObj.meta.duration}`);
  }
  const nodeIds = new Set((sceneObj.nodes || []).map((n) => n.id));
  for (const ctx of ctxs) {
    for (const part of ["head", "arm-left", "arm-right"]) {
      const id = `${ctx.node}-${part}`;
      if (nodeIds.has(id)) report.partNodes.present.push(id);
      else report.partNodes.missing.push(id);
    }
  }
  const hasArmMotion = preps.some((p) => p.channels.some((c) => c.startsWith("arms.")));
  report.armsInFramesOnly =
    hasArmMotion && ctxs.some((ctx) => !nodeIds.has(`${ctx.node}-arm-left`) && !nodeIds.has(`${ctx.node}-arm-right`));
  // Provenance: one entry per directive, plus the idle base and the
  // additive overlays that cover the whole range.
  const clipFor = (p) => {
    switch (p.d.do) {
      case "walkTo": return { clipId: p.d.gait || "walk", primitive: "locomote" };
      case "gesture": return p.d.pose === "point" ? { clipId: "point", primitive: null } : { clipId: null, primitive: "ikTarget" };
      case "react": return { clipId: p.d.emotion, primitive: "beat" };
      case "face": return { clipId: null, primitive: "face" };
      case "look_at": return { clipId: null, primitive: "lookAt" };
      case "hop": return { clipId: null, primitive: "pose" };
      case "turn_around": return { clipId: "turn", primitive: null };
      case "cam": return { clipId: null, primitive: "camera" };
      case "fade_out": return { clipId: null, primitive: null };
      case "contact": return { clipId: null, primitive: "contact" };
      case "pose": return { clipId: p.d.pose, primitive: "beat" };
      default: return { clipId: null, primitive: null };
    }
  };
  for (const p of preps) {
    const { clipId, primitive } = clipFor(p);
    report.provenance.push({
      directive: p.idx,
      verb: p.d.do,
      on: p.d.on,
      clipId,
      primitive,
      frames: [p.t0, p.t1eff],
      channels: [...p.channels],
      ...(p.d.do === "fade_out" ? { note: "opacity only, no joints" } : {}),
    });
  }
  report.provenance.push({
    directive: null,
    verb: "idle",
    on: null,
    clipId: "idle",
    primitive: null,
    frames: [F0, F1],
    channels: ["root", "legs", "bodyLean", "head", "arms.left", "arms.right", "face"],
    note: "base state under every directive",
  });
  report.provenance.push({
    directive: null,
    verb: "overlay",
    on: null,
    clipId: null,
    primitive: "overlay",
    frames: [F0, F1],
    channels: ["face", "root"],
    note: "blink/breathe/bob compose additively and never collide",
  });
  // Per-instance runtimes and overlay samplers (created once).
  const runtimes = new Map(ctxs.map((ctx) => [ctx.instanceId, makeRuntime(ctx)]));
  for (const ctx of ctxs) runtimes.get(ctx.instanceId).dropSegs = buildDropProfile(ctx, preps);
  for (const ctx of ctxs) {
    runtimes.get(ctx.instanceId).walkWindows = preps
      .filter((p) => p.d.on === ctx.instanceId && p.d.do === "walkTo")
      .map((p) => ({ t0: p.t0, t1: p.t1 }));
  }
  // Overlay seed is shared across instances, not per instanceId.
  // P1 gate fix: the seed sets the bob/breathe phase, which shifts
  // root.y, which shifts the hip, which shifts the geometry-derived
  // leg swing — so a per-instance seed made the same directive
  // retarget differently on Milo vs Nia (1.002 deg leg-swing diff).
  // Same directive must retarget identically; if two characters in
  // one scene ever need desynced bob, that is a directive-level
  // phaseOffset, not a hidden instance hash (not built yet).
  const OVERLAY_SEED = "hme.overlay/1.0";
  const overlays = new Map(
    ctxs.map((ctx) => [
      ctx.instanceId,
      {
        blink: overlay("blink", OVERLAY_SEED, 1, 1),
        breathe: overlay("breathe", OVERLAY_SEED, 0.5, 1),
        bob: overlay("bob", OVERLAY_SEED, 0.5, 1),
      },
    ]),
  );
  const used = { clips: new Set(["idle"]), primitives: new Set(["overlay"]) };
  const frames = {};
  for (const ctx of ctxs) frames[ctx.instanceId] = [];
  const camPerFrame = new Map();
  const hasCam = preps.some((p) => p.d.do === "cam");
  const camRuntime = {
    zoom: sceneObj.camera ? sceneObj.camera.zoom : 1,
    center: sceneObj.camera ? [...sceneObj.camera.center] : [sceneObj.meta.width / 2, sceneObj.meta.height / 2],
  };
  const camSnaps = new Map();
  const W = sceneObj.meta.width;
  const Hh = sceneObj.meta.height;
  const camBoxOf = (runtime) => ({
    x: runtime.center[0] - W / (2 * runtime.zoom),
    y: runtime.center[1] - Hh / (2 * runtime.zoom),
    w: W / runtime.zoom,
    h: Hh / runtime.zoom,
  });
  const frameWarnings = [];
  for (let f = F0; f <= F1; f++) {
    // Look-at targets read every instance's base root as of the
    // start of this frame, so the result cannot depend on cast order.
    const baseRoots = new Map([...runtimes.entries()].map(([id, rt]) => [id, { ...rt.baseRoot }]));
    for (const ctx of ctxs) {
      const rt = runtimes.get(ctx.instanceId);
      const active = preps
        .filter((p) => p.d.on === ctx.instanceId && p.d.do !== "cam" && f >= p.t0 && f <= p.t1eff)
        .sort((a, b) => (RANKS[a.d.do] - RANKS[b.d.do]) || (a.idx - b.idx));
      const idleS = clipSample("idle", ((f - F0) / 48) % 1);
      const dropCtl = dropControlAt(rt.dropSegs, f);
      const working = {
        frame: f,
        rootBase: { ...rt.baseRoot },
        root: { x: rt.baseRoot.x, y: rt.baseRoot.y, rotationDeg: rt.rotationDeg, scaleX: 1, scaleY: 1 },
        bodyLeanDeg: idleS.bodyLeanDeg,
        head: { tiltDeg: idleS.head ? idleS.head.tiltDeg : 0, turn: 0, expression: ctx.baseExpr },
        armTargets: {
          left: idleS.arms && idleS.arms.left ? { targetUnits: { ...idleS.arms.left.targetUnits }, hand: idleS.arms.left.hand } : null,
          right: idleS.arms && idleS.arms.right ? { targetUnits: { ...idleS.arms.right.targetUnits }, hand: idleS.arms.right.hand } : null,
        },
        legs: {
          left: { lift: 0, foot: { ...rt.restFoot.left }, planted: true, pinned: true, dipD: null, arcQ: null },
          right: { lift: 0, foot: { ...rt.restFoot.right }, planted: true, pinned: true, dipD: null, arcQ: null },
        },
        face: { ...facePrimitive(ctx.baseExpr, 1).face },
        contact: { ...rt.contact },
        // A latched sit carries its drop into every later frame
        // until a stand decays it; without this the character would
        // spring back up the frame after the sit window ends.
        clipBobH: (idleS.bobH || 0) + rt.seatDropH,
        overlayBobY: 0,
        scaleY: 1 - 0.06 * clamp01(rt.seatDropH / 0.16),
        hopRise: 0,
        opacity: rt.opacity,
        walkS: undefined,
        // Drop control for this frame (see buildDropProfile):
        // an exact override while a walk is active, a floor that
        // eases in/out over the 8 frames around the walk.
        dropOverride: dropCtl.override,
        dropFloor: dropCtl.floor,
      };
      for (const prep of active) {
        if (prep.d.do === "look_at") applyLookAt(prep, f, working, ctx, rt, baseRoots, used);
        else if (prep.d.do === "contact") applyContact(prep, f, working, ctx, rt, report, used);
        else APPLY[prep.d.do](prep, f, working, ctx, rt, used);
      }
      // Post-directive adjustments, before the overlays and the
      // finalise: a settling foot steps home after a walk, and a
      // seated character stands up over the frames before a walk.
      applySettle(rt, ctx, f, working);
      decaySeatForWalk(rt, f, working);
      // Additive overlays (never collide): blink, breathe, bob.
      const ov = overlays.get(ctx.instanceId);
      const ph72 = ((f - F0) % 72) / 72;
      const ph48 = ((f - F0) % 48) / 48;
      const blink = ov.blink.sample(ph72);
      working.face.eyeClose = Math.max(working.face.eyeClose, blink.face.eyeClose);
      const breathe = ov.breathe.sample(ph72);
      working.scaleY *= breathe.scaleY;
      working.overlayBobY = (breathe.bobH + ov.bob.sample(ph48).bobH) * ctx.H;
      const state = finaliseState(working, ctx, rt, f, frameWarnings);
      frames[ctx.instanceId].push(state);
      rt.opacityPerFrame.set(f, working.opacity);
      if (rt.pendingGrasp && rt.pendingGrasp.frame === f && rt.pendingGrasp.attach) {
        report.contactEvents.push({ frame: f, action: "grasp", prop: rt.pendingGrasp.prop, attach: { ...rt.pendingGrasp.attach } });
        rt.pendingGrasp = null;
      } else if (rt.pendingGrasp && rt.pendingGrasp.frame === f) {
        report.contactEvents.push({ frame: f, action: "grasp", prop: rt.pendingGrasp.prop, attach: null });
        rt.pendingGrasp = null;
      }
    }
    if (hasCam) {
      for (const prep of preps.filter((p) => p.d.do === "cam")) {
        if (f === prep.t0) camSnaps.set(prep.idx, { ...camRuntime, box: camBoxOf(camRuntime) });
        if (f < prep.t0 || f > prep.t1eff) continue;
        const snap = camSnaps.get(prep.idx);
        const len = prep.t1 - prep.t0;
        const p = len > 0 ? clamp01((f - prep.t0) / len) : 1;
        let box;
        if (prep.d.type === "cut") {
          box = f >= prep.t0 ? cameraPrimitive("cut", { from: snap.box, to: prep.d.targetBox }).frame : snap.box;
        } else {
          box = cameraPrimitive(prep.d.type, { from: snap.box, to: prep.d.targetBox }, "smooth").sample(p);
        }
        const center = { x: r3(box.x + box.w / 2), y: r3(box.y + box.h / 2) };
        const zoom = prep.d.type === "pan" ? snap.zoom : r3(Math.min(W / box.w, Hh / box.h));
        camRuntime.zoom = zoom;
        camRuntime.center = [center.x, center.y];
        used.primitives.add("camera");
      }
      camPerFrame.set(f, { zoom: camRuntime.zoom, center: [...camRuntime.center] });
    }
  }
  report.warnings.push(...frameWarnings);
  // New scene: clone, merge tracks, validate.
  const newScene = canonicalClone(sceneObj);
  if (hasCam && newScene.camera === undefined) {
    newScene.camera = { center: [W / 2, Hh / 2], zoom: 1 };
  }
  const opacityPerFrame = new Map(ctxs.map((ctx) => [ctx.instanceId, runtimes.get(ctx.instanceId).opacityPerFrame]));
  const fadeInstances = new Set(preps.filter((p) => p.d.do === "fade_out").map((p) => p.d.on));
  const tracks = collectTracks(frames, ctxs, hasCam ? camPerFrame : null, opacityPerFrame, fadeInstances, nodeIds, F0, F1);
  newScene.timeline = mergeTracks(newScene, tracks, F0, F1, report.mergedExistingTracks);
  const check = validateScene(newScene);
  if (check.errors.length) {
    throw new Error(`compileMotion: generated scene failed validateScene: ${check.errors.map((e) => `${e.code} ${e.path} ${e.message}`).join("; ")}`);
  }
  report.warnings.push(...check.warnings.map((w) => ({ code: w.code, path: w.path, message: w.message })));
  for (const ctx of ctxs) {
    report.audit[ctx.instanceId] = auditMotion(frames[ctx.instanceId], ctx.castRig, ctx.H);
  }
  report.clipsUsed = [...used.clips].sort().map((clipId) => ({ clipId, source: "clips.mjs" }));
  report.primitivesUsed = [...used.primitives].sort();
  return { scene: newScene, frames, report };
}
