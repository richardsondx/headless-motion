// World module for headless-motion/src/world.mjs.
// Adapted Nov 20, 2026 (U2) from the patch file in ~/workspace/user/files/world.mjs.
// Patch hash: 83f95821fcff01522238675ae5491da610ca572fb42f057a5b22b532ddedf2eb.
// Adaptations, all recorded in proof/u2-report.md:
// - The engine scene format is hme.scene/1.0 at 1920 by 1080. The patch
//   createWorldScene built headless-motion/v2 at 960 by 540, so it is
//   dropped: scenes use the engine format only, and this module never
//   builds a scene.
// - The engine camera is {center: [x, y], zoom} in scene px, not the
//   patch {x, y} pan. evaluateCameraParallax accepts the engine camera
//   and also the patch {x, y} form. Defaults are 1920 by 1080.
// - The patch solveRigPose is a sine walk, not a rig. The renderer
//   never uses its arm angles. solveRigFrame below solves the arm with
//   the existing two-bone IK in src/rig/ik.mjs and uses the patch
//   secondary lag only as follow-through on a secondary node.
// - No Date, no random, no network. Pure functions of (spec, frame).
import { solveTwoBone, handTargetPx } from "./rig/ik.mjs";

/** Clamp v into [lo, hi]. Named clampW: the bundled IK module already declares clamp. */
const clampW = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** Smoothstep ease for the rig target travel, 0 at t 0, 1 at t 1. */
const smoothstep = (t) => {
  const c = clampW(t, 0, 1);
  return c * c * (3 - 2 * c);
};

/**
 * Pan of an engine camera away from the frame centre, in scene px.
 * Engine form: {center: [x, y], zoom}. Patch form: {x, y}.
 */
export function cameraPan(camera, width, height) {
  if (Array.isArray(camera.center)) {
    return { x: camera.center[0] - width / 2, y: camera.center[1] - height / 2 };
  }
  return { x: camera.x ?? 0, y: camera.y ?? 0 };
}

/**
 * Parallax transform for one depth plane, as a CSS transform string.
 * depth < 1 is distant (moves slower), depth 1 is the actor plane,
 * depth > 1 is foreground (moves faster). camera is the engine camera
 * {center: [x, y], zoom, rotation} or the patch {x, y, zoom, rotation}.
 * width and height default to the engine frame, 1920 by 1080.
 */
export function evaluateCameraParallax(camera, depth = 1.0, width = 1920, height = 1080) {
  const pan = cameraPan(camera, width, height);
  const cx = width / 2;
  const cy = height / 2;
  const px = pan.x * depth;
  const py = pan.y * depth;
  const zoom = camera.zoom ?? 1;
  const z = 1 + (zoom - 1) * Math.min(1.2, Math.max(0.25, depth));
  const rot = camera.rotation ?? 0;
  return `translate(${cx}, ${cy}) scale(${z.toFixed(4)}) rotate(${rot.toFixed(3)}) translate(${(-cx - px).toFixed(2)}, ${(-cy - py).toFixed(2)})`;
}

/**
 * Absolute screen offset of one scene point (px, py) under the
 * depth-plane camera mapping, in px. The mapping is the same affine
 * map evaluateCameraParallax returns as a string: the point lands at
 * C + Z_d * (p - C - pan * depth), where C is the frame centre, pan
 * is the camera pan away from C, and Z_d is the depth zoom. The
 * offset is that landing point minus p. At zoom 1 it reduces to
 * -pan * depth: every plane moves the same way, distant planes less,
 * foreground planes more. px and py default to the frame centre.
 * The engine stage transform is the depth 1 case of this map at
 * zoom 1 it is the identity, so the runtime applies this offset
 * per node instead of the stage transform when a scene uses depth.
 */
export function parallaxOffset(camera, depth, width = 1920, height = 1080, px = width / 2, py = height / 2) {
  const pan = cameraPan(camera, width, height);
  const zoom = camera.zoom ?? 1;
  const z = 1 + (zoom - 1) * Math.min(1.2, Math.max(0.25, depth));
  const cx = width / 2;
  const cy = height / 2;
  return {
    x: (z - 1) * (px - cx) - z * pan.x * depth,
    y: (z - 1) * (py - cy) - z * pan.y * depth,
  };
}

/**
 * Secondary-spring follow-through angle, in degrees, from the patch
 * solveRigPose. velocity is the hand target velocity in px per second
 * ({vx, vy}). Clamped to [-28, 28]. This is follow-through only: it
 * never sets an arm angle, it only swings a secondary node (cape,
 * ear, tail) on top of the IK result.
 */
export function secondaryLagAngle(rigSpec, velocity) {
  const lagGain = rigSpec.secondaryLag ?? 0.55;
  return Math.max(-28, Math.min(28, (-velocity.vx * 0.65 - velocity.vy * 0.5) * lagGain));
}

/**
 * Patch solveRigPose, kept for compatibility: deterministic FK bone
 * angles plus secondary spring follow-through for ears, tails, capes,
 * hair. The renderer does NOT use its arm or leg angles: the arm is
 * solved by solveRigFrame with two-bone IK below. Only the secondary
 * term (earAngle, tailAngle) is used, on secondary nodes.
 */
export function solveRigPose(rigSpec, velocity, frame, fps) {
  const secondary = secondaryLagAngle(rigSpec, velocity);
  const walkCycle = rigSpec.walking
    ? Math.sin((frame / fps) * Math.PI * 2 * (rigSpec.stepHz ?? 2.2))
    : 0;

  return {
    headAngle: (rigSpec.headAngle ?? 0) + secondary * 0.25,
    earAngle: secondary * 0.75,
    tailAngle: (rigSpec.tailAngle ?? 0) + secondary,
    armLAngle: (rigSpec.armLAngle ?? 0) + walkCycle * 26,
    armRAngle: (rigSpec.armRAngle ?? 0) - walkCycle * 26,
    legLAngle: (rigSpec.legLAngle ?? 0) - walkCycle * 22,
    legRAngle: (rigSpec.legRAngle ?? 0) + walkCycle * 22,
  };
}

/**
 * Hand target in units of L at one frame: smoothstep travel from
 * targetFrom to targetTo between startFrame and endFrame, held at
 * both ends. rigSpec carries targetFrom, targetTo, startFrame,
 * endFrame. All numbers are scene units, no time source.
 */
export function rigTargetAt(rigSpec, frame) {
  const start = rigSpec.startFrame ?? 0;
  const end = rigSpec.endFrame ?? start;
  const span = Math.max(1, end - start);
  const t = smoothstep((frame - start) / span);
  const from = rigSpec.targetFrom;
  const to = rigSpec.targetTo;
  return {
    x: Number((from.x + (to.x - from.x) * t).toFixed(4)),
    y: Number((from.y + (to.y - from.y) * t).toFixed(4)),
  };
}

/**
 * Solve one arm with the existing two-bone IK in src/rig/ik.mjs.
 * @param {{x:number,y:number}} shoulder shoulder pivot, scene px
 * @param {{x:number,y:number}} targetUnits hand target, units of L
 * @param {number} L1 upper-arm length px
 * @param {number} L2 forearm length px
 * @returns {{elbow:{x,y}, shoulderDeg:number, elbowDeg:number, reached:boolean, clampedDistance:number, target:{x,y}}}
 */
export function solveArmIK(shoulder, targetUnits, L1, L2) {
  const L = L1 + L2;
  const target = handTargetPx(shoulder, targetUnits, L);
  const solved = solveTwoBone(shoulder, target, L1, L2);
  return { ...solved, target };
}

/**
 * Full rig state at one frame: IK arm angles plus secondary lag.
 * The arm angles are pure IK. The secondary lag comes from the hand
 * target velocity (target now minus target one frame earlier, px per
 * second) and is returned for secondary nodes only.
 */
export function solveRigFrame(rigSpec, frame, fps) {
  const shoulder = { x: rigSpec.shoulder[0], y: rigSpec.shoulder[1] };
  const targetUnits = rigTargetAt(rigSpec, frame);
  const prevUnits = rigTargetAt(rigSpec, frame - 1);
  const L = rigSpec.L1 + rigSpec.L2;
  const target = handTargetPx(shoulder, targetUnits, L);
  const prev = handTargetPx(shoulder, prevUnits, L);
  const velocity = { vx: (target.x - prev.x) * fps, vy: (target.y - prev.y) * fps };
  const solved = solveTwoBone(shoulder, target, rigSpec.L1, rigSpec.L2);
  return {
    targetUnits,
    target,
    elbow: solved.elbow,
    shoulderDeg: solved.shoulderDeg,
    elbowDeg: solved.elbowDeg,
    reached: solved.reached,
    clampedDistance: solved.clampedDistance,
    secondary: secondaryLagAngle(rigSpec, velocity),
    velocity,
  };
}
