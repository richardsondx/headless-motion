// Motion audit — P1. Pure and deterministic: no random, no date, no
// network. Checks compiled motion states against the character rig
// and the shared-contract gates. It never writes a scene and never
// mutates its inputs.
//
// Geometry (single source of truth for this module, the compiler and
// the directives validator; all three use these exact numbers):
// - Motion-state root is the character box origin in scene px, the
//   same space as cast.state.position and walkTo `to`.
// - Hip centre = root + (0.25H, H - 0.96*legLen), where legLen is
//   (upperLeg + lowerLeg) * H. At rest the hip sits 0.96*legLen above
//   the ground (box bottom), so the legs carry a slight resting bend.
// - Shoulder (per side) = hip + (side * 0.08H, -0.18H). The 0.08H /
//   -0.18H offsets are from the clips worker's retarget in
//   src/motion/clips.mjs; the hip offsets match it too.
// - Rest feet sit at hip + (side * 0.05H, 0.96*legLen), i.e. on the
//   ground, 0.05H out from the hip centre.
//
// Gates:
// - bone variance <= 0.1% (BONE_LENGTH_VARIANCE)
// - planted-foot slip <= 0.5 px (FOOT_SLIP)
// - max joint-angle change per frame reported; > 30 deg is IK_POP
// - elbow side sign change within a run is counted in
//   metrics.poleFlips. NOTE, measured Nov 20 2026: the sanctioned
//   solveTwoBone branch rule (elbow below the shoulder-target line)
//   flips side when a swinging arm target crosses straight down, and
//   the sanctioned walk clip swings +-20 deg across straight down, so
//   a raw solver walk flips twice per 48-frame cycle with a one-frame
//   elbow jump near 55 deg. The compiler holds one branch within a
//   smooth arm-target stream (see stabiliseArmBranch in
//   compiler.mjs), so compiler output should show zero flips; a flip
//   here means a frame the compiler did not stabilise. POLE_FLIP is
//   only an error when the sign change comes with a shoulder jump
//   over 30 deg in the same frame step. The metric still counts
//   every sign change.

import { solve3DFootLockedIK } from "../rig/ik.mjs";

export const LEG_REST_H = 0.96;
export const SHOULDER_DX_H = 0.08;
export const SHOULDER_DY_H = 0.18;
export const HIP_DX_H = 0.05;
export const REST_FOOT_DX_H = 0.05;

const DEG = Math.PI / 180;

/** Round to 3 decimals, normalising -0 to 0. */
export const r3 = (n) => Number(n.toFixed(3)) + 0;

/** Bone length fraction for one bone id, from a cast rig snapshot. */
export function boneFraction(rig, id) {
  if (rig && Array.isArray(rig.bones)) {
    const b = rig.bones.find((x) => x.id === id);
    if (b && typeof b.length === "number") return b.length;
  }
  if (rig && typeof rig[id] === "number") return rig[id];
  if (rig && rig.rig && Array.isArray(rig.rig.bones)) {
    const b = rig.rig.bones.find((x) => x.id === id);
    if (b && typeof b.length === "number") return b.length;
  }
  throw new Error(`AUDIT_RIG: rig has no bone "${id}"`);
}

/**
 * Rig lengths in px at figure height H.
 * @returns {{L1, L2, legL1, legL2, legLen, L, hipOffsetY}}
 */
export function rigLengthsPx(rig, figureHeightPx) {
  const H = figureHeightPx;
  if (!(H > 0)) throw new Error(`AUDIT_RIG: figureHeightPx must be > 0, got ${H}`);
  const upperArm = boneFraction(rig, "upperArm");
  const forearm = boneFraction(rig, "forearm");
  const upperLeg = boneFraction(rig, "upperLeg");
  const lowerLeg = boneFraction(rig, "lowerLeg");
  const L1 = upperArm * H;
  const L2 = forearm * H;
  const legL1 = upperLeg * H;
  const legL2 = lowerLeg * H;
  return { L1, L2, legL1, legL2, legLen: legL1 + legL2, L: L1 + L2, hipOffsetY: H - LEG_REST_H * (legL1 + legL2) };
}

/** Hip centre in scene px from a motion-state root. */
export function hipOf(root, figureHeightPx, legLen) {
  return {
    x: r3(root.x + 0.25 * figureHeightPx),
    y: r3(root.y + (figureHeightPx - LEG_REST_H * legLen)),
  };
}

/** Shoulder pivot in scene px for one side, from a hip centre. */
export function shoulderOf(hip, side, figureHeightPx) {
  const sgn = side === "left" ? -1 : 1;
  return {
    x: r3(hip.x + sgn * SHOULDER_DX_H * figureHeightPx),
    y: r3(hip.y - SHOULDER_DY_H * figureHeightPx),
  };
}

/** Rest foot world position for one side, from a hip centre. */
export function restFootOf(hip, side, figureHeightPx, legLen) {
  const sgn = side === "left" ? -1 : 1;
  return {
    x: r3(hip.x + sgn * REST_FOOT_DX_H * figureHeightPx),
    y: r3(hip.y + LEG_REST_H * legLen),
  };
}

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

/**
 * Audit compiled motion states.
 * @param {object|Array} frames either one instance's state array, or
 *   { instanceId: [state, ...] } for several instances (all checked
 *   against the same rig)
 * @param {object} characterRig cast rig snapshot ({bones:[...]})
 * @param {number} figureHeightPx scene px height of the figure box
 * @returns {{errors, warnings, metrics}} metrics always carries
 *   {boneVarianceMaxPct, footSlipMaxPx, maxAngleDeltaDeg, poleFlips,
 *   unreachableCount}
 */
export function auditMotion(frames, characterRig, figureHeightPx = 400) {
  const errors = [];
  const warnings = [];
  const metrics = {
    boneVarianceMaxPct: 0,
    footSlipMaxPx: 0,
    maxAngleDeltaDeg: 0,
    poleFlips: 0,
    unreachableCount: 0,
  };
  const series = Array.isArray(frames)
    ? [{ instanceId: null, states: frames }]
    : Object.entries(frames || {}).map(([instanceId, states]) => ({ instanceId, states }));
  if (series.length === 0) return { errors, warnings, metrics };

  let L;
  try {
    L = rigLengthsPx(characterRig, figureHeightPx);
  } catch (err) {
    errors.push({ code: "RIG_MISSING", frame: null, instanceId: null, message: err.message });
    return { errors, warnings, metrics };
  }
  const H = figureHeightPx;
  const err = (code, frame, instanceId, message) => errors.push({ code, frame, instanceId, message });
  const warn = (code, frame, instanceId, message) => warnings.push({ code, frame, instanceId, message });

  for (const { instanceId, states } of series) {
    if (!Array.isArray(states)) continue;
    let prev = null;
    let prevSide = { left: null, right: null };
    for (const s of states) {
      const frame = s.frame;
      const hip = hipOf(s.root, H, L.legLen);
      for (const side of ["left", "right"]) {
        const arm = s.arms && s.arms[side];
        if (!arm || !arm.targetUnits) continue;
        const shoulder = shoulderOf(hip, side, H);
        // Recompute elbow and hand from the solved angles. Shoulder
        // angle 0 is straight down, clockwise-positive in screen
        // coords, so the upper-arm direction is
        // (cos(sh+90), sin(sh+90)) and the forearm continues from
        // shoulder + elbow, relative.
        const th1 = (arm.shoulderDeg + 90) * DEG;
        const elbow = {
          x: shoulder.x + L.L1 * Math.cos(th1),
          y: shoulder.y + L.L1 * Math.sin(th1),
        };
        const th2 = th1 + arm.elbowDeg * DEG;
        const hand = {
          x: elbow.x + L.L2 * Math.cos(th2),
          y: elbow.y + L.L2 * Math.sin(th2),
        };
        const seg1 = dist(shoulder, elbow);
        const seg2 = dist(elbow, hand);
        const var1 = (Math.abs(seg1 - L.L1) / L.L1) * 100;
        const var2 = (Math.abs(seg2 - L.L2) / L.L2) * 100;
        metrics.boneVarianceMaxPct = r3(Math.max(metrics.boneVarianceMaxPct, var1, var2));
        if (var1 > 0.1 || var2 > 0.1) {
          err("BONE_LENGTH_VARIANCE", frame, instanceId, `${side} arm bone variance ${r3(Math.max(var1, var2))}% exceeds 0.1% (L1 ${r3(seg1)} vs ${r3(L.L1)}, L2 ${r3(seg2)} vs ${r3(L.L2)})`);
        }
        const targetPx = {
          x: shoulder.x + arm.targetUnits.x * L.L,
          y: shoulder.y + arm.targetUnits.y * L.L,
        };
        const targetDist = Math.hypot(arm.targetUnits.x, arm.targetUnits.y);
        if (targetDist > 1) {
          const stretchPct = (targetDist - 1) * 100;
          metrics.boneVarianceMaxPct = r3(Math.max(metrics.boneVarianceMaxPct, stretchPct));
          metrics.unreachableCount += 1;
          err("UNREACHABLE_TARGET", frame, instanceId, `${side} hand target distance ${r3(targetDist)} L exceeds 1 L`);
          if (stretchPct > 0.1) {
            err("BONE_LENGTH_VARIANCE", frame, instanceId, `${side} hand target ${r3(targetDist)} L would need bones stretched ${r3(stretchPct)}% to reach`);
          }
        } else if (arm.reached === false) {
          metrics.unreachableCount += 1;
          warn("REACHED_FALSE", frame, instanceId, `${side} arm reports reached false for a target inside 1 L (${r3(targetDist)} L)`);
        }
        if (arm.reached === true) {
          const miss = dist(hand, targetPx);
          if (miss > 0.5) {
            err("HAND_TARGET_MISMATCH", frame, instanceId, `${side} solved hand is ${r3(miss)} px from its claimed target`);
          }
        }
        // Pole side: sign of the cross product of shoulder-to-target
        // with shoulder-to-elbow. A sign change is counted; it is an
        // error only with a shoulder jump over 30 deg in the same
        // step (see the module header for the measured benign case).
        const cross =
          (targetPx.x - shoulder.x) * (elbow.y - shoulder.y) -
          (targetPx.y - shoulder.y) * (elbow.x - shoulder.x);
        const sideSign = Math.abs(cross) < 1 ? 0 : Math.sign(cross);
        if (prev) {
          const dSh = Math.abs(arm.shoulderDeg - prev.arms[side].shoulderDeg);
          const dEl = Math.abs(arm.elbowDeg - prev.arms[side].elbowDeg);
          const dMax = Math.max(dSh, dEl);
          if (dMax > metrics.maxAngleDeltaDeg) metrics.maxAngleDeltaDeg = r3(dMax);
          if (dMax > 30) {
            err("IK_POP", frame, instanceId, `${side} arm angle changed ${r3(dMax)} deg in one frame (limit 30)`);
          }
          if (
            sideSign !== 0 &&
            prevSide[side] !== null &&
            prevSide[side] !== 0 &&
            sideSign !== prevSide[side]
          ) {
            metrics.poleFlips += 1;
            if (dSh > 30) {
              err("POLE_FLIP", frame, instanceId, `${side} elbow side flipped with a ${r3(dSh)} deg shoulder jump in one frame`);
            }
          }
        }
        if (sideSign !== 0) prevSide[side] = sideSign;
      }
      for (const side of ["left", "right"]) {
        const leg = s.legs && s.legs[side];
        if (!leg || !leg.foot) continue;
        const d = dist(hip, leg.foot);
        if (d > L.legLen) {
          const stretchPct = ((d - L.legLen) / L.legLen) * 100;
          metrics.boneVarianceMaxPct = r3(Math.max(metrics.boneVarianceMaxPct, stretchPct));
          err("LEG_UNREACHABLE", frame, instanceId, `${side} foot is ${r3(d)} px from the hip, leg length is ${r3(L.legLen)} px`);
          if (stretchPct > 0.1) {
            err("BONE_LENGTH_VARIANCE", frame, instanceId, `${side} leg would need bones stretched ${r3(stretchPct)}% to reach its foot`);
          }
        } else if (d < Math.abs(L.legL1 - L.legL2)) {
          err("LEG_UNREACHABLE", frame, instanceId, `${side} foot is ${r3(d)} px from the hip, closer than |L1-L2| ${r3(Math.abs(L.legL1 - L.legL2))} px`);
        }
        // The solver's own reached flag, for the record.
        const solved = solve3DFootLockedIK(hip, leg.foot, L.legL1, L.legL2, { bendSign: 1, legYaw: 0 });
        if (!solved.reached && d <= L.legLen && d >= Math.abs(L.legL1 - L.legL2)) {
          warn("LEG_SOLVER", frame, instanceId, `${side} leg solver reports not reached though the foot is in range`);
        }
        if (prev && leg.planted && prev.legs[side].planted) {
          const slip = dist(leg.foot, prev.legs[side].foot);
          if (slip > metrics.footSlipMaxPx) metrics.footSlipMaxPx = r3(slip);
          if (slip > 0.5) {
            err("FOOT_SLIP", frame, instanceId, `${side} planted foot moved ${r3(slip)} px in one frame (limit 0.5)`);
          }
        }
      }
      prev = s;
    }
  }
  return { errors, warnings, metrics };
}
