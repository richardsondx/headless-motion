// Reference-free animation QA engine — P4, geometry/kinematics half.
// Pure and deterministic: no random, no date, no network, no mutation
// of inputs, no writes. Runs AFTER pose evaluation, on evaluated
// frames/poses (compiler motion states or generic joint poses), never
// on JSON validation alone.
//
// Checks (plan section P4, Gemini Q5 ranked 1-3, plus the wired
// helpers from src/draw/check.mjs):
//   1. bone-ik — bone-length & 2-bone IK audit. DELEGATED to
//      auditMotion in src/motion/audit.mjs for compiler motion states
//      (same 0.1% bar, same geometry); this module only maps its
//      errors to QA_* codes and adds a NaN scan auditMotion does not
//      do (a NaN distance compares false everywhere, so it would
//      otherwise slip through). Generic joint poses, which
//      auditMotion cannot read, get the same bar measured directly
//      from segment lengths. Zero NaNs, zero pole flips.
//   2. kinematics — joint continuity in ROOT-RELATIVE pose space.
//      A character translating across the room is not a joint jump:
//      the root is tracked in world px, every other joint relative
//      to the root. Jump: displacement > 15% of limb length in one
//      frame. Acceleration spike: |dv| > 3x the local baseline AND
//      |dv| > 10% of limb length/frame^2, where dv is the VECTOR
//      velocity change (a direction reversal at constant speed is
//      a spike; a scalar speed change would miss it entirely).
//      The absolute gate is load bearing: the sanctioned P1 walk's
//      vector acceleration peaks at 5.85% of limb length (root dip
//      turnaround, frame 14) and 5.46% (right foot), so a bare ratio
//      would fail clean compiler output (measured Nov 20 2026:
//      hands <= 8.8% L/frame, feet <= 12.6% legLen, accel ratios
//      <= 2.8x on vector accel). The baseline is the median |dv|
//      over moving steps in a +-5 frame window, floored at 1% of
//      limb length. Steps landing on a caller-supplied keyframe are
//      keyed transitions, not jumps.
//   3. loop-parity — only when a loop is declared (options.loop).
//      Frame 0 vs frame N, root-relative pose: max joint delta <=
//      1e-4 of limb length; boundary velocity |v_N - v_0| <= 1% of
//      limb length/frame. A travelling walkTo is NOT a loop: its
//      world-pinned stance feet differ by 0.175 L between frame 0
//      and frame 48 of the sanctioned walk, so loop parity applies
//      to stationary loops (idle, breathe, in-place cycles) only.
//   4. helpers — the isolated helpers in src/draw/check.mjs, called
//      from this gate: footSlip (limit 2 px, its own documented
//      target; the stricter 0.5 px audit slip lives in check 1),
//      clashCheck (legs only, exactly as checkPose uses it — arms
//      overlap the trunk by design in this rig, so arm-vs-trunk
//      would false-positive on clean output), curvatureSignChanges
//      (torso spine; >= 2 sign changes in one frame is an S-bend).
//
// Every failure carries {code, frame, instanceId, measured,
// threshold, detail}. A check never reports a bare pass/fail.
// Thresholds are exported so tests can cite them, never re-type them.

import { auditMotion, rigLengthsPx, hipOf, shoulderOf } from "../motion/audit.mjs";
import { solveTwoBone, solve3DFootLockedIK } from "../rig/ik.mjs";
import { footSlip, clashCheck, curvatureSignChanges } from "../draw/check.mjs";

export const BONE_VARIANCE_PCT = 0.1;
export const JUMP_PCT = 15;
export const ACCEL_RATIO = 3;
export const ACCEL_ABS_PCT = 10;
export const LOOP_POSE_DELTA = 1e-4;
export const LOOP_VELOCITY_PCT = 1;
export const FOOT_SLIP_HELPER_PX = 2;
export const AUDIT_FOOT_SLIP_PX = 0.5;
export const HAND_TARGET_MISMATCH_PX = 0.5;
export const IK_POP_DEG = 30;
export const SPINE_S_CURVE = 2;
export const MAX_FAILURES_PER_CHECK = 50;

const r3 = (n) => Number(n.toFixed(3)) + 0;
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const isFiniteNum = (v) => typeof v === "number" && Number.isFinite(v);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

function asSeries(frames) {
  if (Array.isArray(frames)) return [{ instanceId: null, states: frames }];
  return Object.entries(frames || {}).map(([instanceId, states]) => ({ instanceId, states }));
}

function fail(code, frame, instanceId, measured, threshold, detail) {
  return { code, frame: frame ?? null, instanceId: instanceId ?? null, measured, threshold, detail };
}

function pushCapped(list, entry) {
  if (list.length < MAX_FAILURES_PER_CHECK) list.push(entry);
}

function firstNum(message, re) {
  const m = typeof message === "string" ? message.match(re) : null;
  return m ? Number(m[1]) : null;
}

/**
 * Reconstruct world joint positions for one evaluated frame.
 * Motion states (compiler output) carry root + arm angles + leg
 * feet; elbows/hands come from the same reconstruction auditMotion
 * uses, knees from the same solver auditMotion calls
 * (solve3DFootLockedIK, legYaw 0). Generic poses carry joints
 * directly. Returns null when the frame has neither shape.
 */
export function jointsOf(state, L, H) {
  if (!state || typeof state !== "object") return null;
  if (state.joints && typeof state.joints === "object") {
    const j = { ...state.joints };
    if (!j.root && j.hip) j.root = { ...j.hip };
    return j;
  }
  if (!state.root || !state.arms || !state.legs) return null;
  const DEG = Math.PI / 180;
  const hip = hipOf(state.root, H, L.legLen);
  const out = {
    root: { x: state.root.x, y: state.root.y },
    hip,
    head: { x: hip.x, y: hip.y - 0.36 * H },
    headTop: { x: hip.x, y: hip.y - 0.45 * H },
    torsoMid: { x: hip.x, y: hip.y - 0.09 * H },
  };
  let shoulderMidX = 0;
  let shoulderMidY = 0;
  for (const side of ["left", "right"]) {
    const shoulder = shoulderOf(hip, side, H);
    shoulderMidX += shoulder.x / 2;
    shoulderMidY += shoulder.y / 2;
    out[`shoulder${side}`] = shoulder;
    const arm = state.arms[side];
    if (arm && isFiniteNum(arm.shoulderDeg) && isFiniteNum(arm.elbowDeg)) {
      const th1 = (arm.shoulderDeg + 90) * DEG;
      const elbow = { x: shoulder.x + L.L1 * Math.cos(th1), y: shoulder.y + L.L1 * Math.sin(th1) };
      const th2 = th1 + arm.elbowDeg * DEG;
      out[`elbow${side}`] = elbow;
      out[`hand${side}`] = { x: elbow.x + L.L2 * Math.cos(th2), y: elbow.y + L.L2 * Math.sin(th2) };
    } else {
      out[`elbow${side}`] = { x: NaN, y: NaN };
      out[`hand${side}`] = { x: NaN, y: NaN };
    }
    const leg = state.legs[side];
    if (leg && leg.foot && isFiniteNum(leg.foot.x) && isFiniteNum(leg.foot.y)) {
      out[`foot${side}`] = { x: leg.foot.x, y: leg.foot.y };
      out[`knee${side}`] = solve3DFootLockedIK(hip, leg.foot, L.legL1, L.legL2, { bendSign: 1, legYaw: 0 }).knee;
    } else {
      out[`foot${side}`] = { x: NaN, y: NaN };
      out[`knee${side}`] = { x: NaN, y: NaN };
    }
  }
  out.shoulderMid = { x: shoulderMidX, y: shoulderMidY };
  return out;
}

function limbOf(name, L) {
  if (name.startsWith("foot") || name.startsWith("knee")) return L.legLen;
  return L.L;
}

/** Scan one state for non-finite numbers; returns failure entries. */
function nanScan(state, instanceId) {
  const out = [];
  const walk = (value, path) => {
    if (typeof value === "number") {
      if (!Number.isFinite(value)) {
        pushCapped(out, fail("QA_NAN_JOINT", state && state.frame, instanceId, null, 0, `${path} is ${String(value)}, expected a finite number`));
      }
      return;
    }
    if (value && typeof value === "object") {
      for (const [k, v] of Object.entries(value)) walk(v, `${path}.${k}`);
    }
  };
  walk(state, "state");
  return out;
}

// ------------------------------------------------------------ check 1
const AUDIT_CODE_MAP = {
  BONE_LENGTH_VARIANCE: "QA_BONE_LENGTH_VARIANCE",
  UNREACHABLE_TARGET: "QA_IK_UNREACHABLE",
  LEG_UNREACHABLE: "QA_IK_UNREACHABLE",
  HAND_TARGET_MISMATCH: "QA_IK_TARGET_MISMATCH",
  IK_POP: "QA_IK_POP",
  POLE_FLIP: "QA_POLE_FLIP",
  FOOT_SLIP: "QA_FOOT_SLIP",
  RIG_MISSING: "QA_RIG_MISSING",
};

function auditFailureMeasured(error, L) {
  switch (error.code) {
    case "BONE_LENGTH_VARIANCE": {
      const pct = firstNum(error.message, /(\d+\.?\d*)\s*%/);
      return { measured: pct, threshold: BONE_VARIANCE_PCT };
    }
    case "UNREACHABLE_TARGET": {
      const d = firstNum(error.message, /distance\s+(\d+\.?\d*)\s*L/);
      return { measured: d, threshold: 1 };
    }
    case "LEG_UNREACHABLE": {
      const d = firstNum(error.message, /is\s+(\d+\.?\d*)\s*px/);
      return { measured: d, threshold: r3(L.legLen) };
    }
    case "HAND_TARGET_MISMATCH": {
      const d = firstNum(error.message, /is\s+(\d+\.?\d*)\s*px/);
      return { measured: d, threshold: HAND_TARGET_MISMATCH_PX };
    }
    case "IK_POP": {
      const d = firstNum(error.message, /changed\s+(\d+\.?\d*)\s*deg/);
      return { measured: d, threshold: IK_POP_DEG };
    }
    case "POLE_FLIP": {
      const d = firstNum(error.message, /(\d+\.?\d*)\s*deg shoulder jump/);
      return { measured: d, threshold: IK_POP_DEG };
    }
    case "FOOT_SLIP": {
      const d = firstNum(error.message, /moved\s+(\d+\.?\d*)\s*px/);
      return { measured: d, threshold: AUDIT_FOOT_SLIP_PX };
    }
    default:
      return { measured: null, threshold: 0 };
  }
}

/** Direct bone-length audit for generic joint poses. */
function directBoneCheck(jointSeries, L, instanceId) {
  const failures = [];
  let maxVariancePct = 0;
  const segments = [
    ["shoulderleft", "elbowleft", L.L1, "upperArm"],
    ["elbowleft", "handleft", L.L2, "forearm"],
    ["shoulderright", "elbowright", L.L1, "upperArm"],
    ["elbowright", "handright", L.L2, "forearm"],
    ["hip", "kneeleft", L.legL1, "upperLeg"],
    ["kneeleft", "footleft", L.legL2, "lowerLeg"],
    ["hip", "kneeright", L.legL1, "upperLeg"],
    ["kneeright", "footright", L.legL2, "lowerLeg"],
  ];
  for (const { joints, frame } of jointSeries) {
    for (const [a, b, spec, bone] of segments) {
      if (!joints[a] || !joints[b]) continue;
      const d = dist(joints[a], joints[b]);
      if (!Number.isFinite(d)) continue;
      const variance = (Math.abs(d - spec) / spec) * 100;
      if (variance > maxVariancePct) maxVariancePct = variance;
      if (variance > BONE_VARIANCE_PCT) {
        pushCapped(failures, fail("QA_BONE_LENGTH_VARIANCE", frame, instanceId, r3(variance), BONE_VARIANCE_PCT, `${bone} ${a}-${b} measures ${r3(d)} px vs rig ${r3(spec)} px`));
      }
    }
    for (const [a, b, total] of [["shoulderleft", "handleft", L.L], ["shoulderright", "handright", L.L], ["hip", "footleft", L.legLen], ["hip", "footright", L.legLen]]) {
      if (!joints[a] || !joints[b]) continue;
      const d = dist(joints[a], joints[b]);
      if (!Number.isFinite(d)) continue;
      if (d > total) {
        pushCapped(failures, fail("QA_IK_UNREACHABLE", frame, instanceId, r3(d), r3(total), `${a}-${b} distance ${r3(d)} px exceeds reach ${r3(total)} px`));
      }
    }
  }
  return { failures, maxVariancePct: r3(maxVariancePct) };
}

export function checkBoneLengthIK(frames, rig, figureHeightPx = 400) {
  const failures = [];
  const warnings = [];
  let maxVariancePct = 0;
  let framesExamined = 0;
  let auditMetrics = null;
  const series = asSeries(frames);
  let L;
  try {
    L = rigLengthsPx(rig, figureHeightPx);
  } catch (err) {
    return {
      id: "bone-ik", name: "Bone-length and 2-bone IK audit", status: "fail",
      threshold: BONE_VARIANCE_PCT, measured: null, unit: "% of rig bone length",
      failures: [fail("QA_RIG_MISSING", null, null, null, 0, String(err.message || err))],
      warnings, metrics: { framesExamined: 0 },
    };
  }
  for (const { instanceId, states } of series) {
    if (!Array.isArray(states)) continue;
    framesExamined += states.length;
    for (const s of states) failures.push(...nanScan(s, instanceId));
    const isMotion = states.length > 0 && states[0] && states[0].root && states[0].arms && states[0].legs;
    if (isMotion) {
      // Reuse the P1 audit: same geometry, same 0.1% bar. This
      // module maps its codes, it does not re-derive bone lengths.
      const audit = auditMotion(states, rig, figureHeightPx);
      auditMetrics = audit.metrics;
      if (audit.metrics.boneVarianceMaxPct > maxVariancePct) maxVariancePct = audit.metrics.boneVarianceMaxPct;
      for (const e of audit.errors) {
        const code = AUDIT_CODE_MAP[e.code] || "QA_BONE_IK";
        const { measured, threshold } = auditFailureMeasured(e, L);
        pushCapped(failures, fail(code, e.frame, e.instanceId ?? instanceId, measured, threshold, e.message));
      }
      for (const w of audit.warnings) warnings.push({ code: w.code, frame: w.frame, instanceId: w.instanceId ?? instanceId, message: w.message });
    } else {
      const jointSeries = states
        .map((s) => ({ frame: s.frame, joints: jointsOf(s, L, figureHeightPx) }))
        .filter((x) => x.joints);
      const direct = directBoneCheck(jointSeries, L, instanceId);
      failures.push(...direct.failures);
      if (direct.maxVariancePct > maxVariancePct) maxVariancePct = direct.maxVariancePct;
    }
  }
  return {
    id: "bone-ik", name: "Bone-length and 2-bone IK audit",
    status: failures.length ? "fail" : "pass",
    threshold: BONE_VARIANCE_PCT, measured: r3(maxVariancePct), unit: "% of rig bone length",
    failures, warnings, metrics: { framesExamined, boneVarianceMaxPct: r3(maxVariancePct), ...(auditMetrics || {}) },
  };
}

// ------------------------------------------------------------ check 2
export function checkKinematics(frames, rig, figureHeightPx = 400, options = {}) {
  const failures = [];
  const keyframes = new Set(options.keyframes || []);
  const series = asSeries(frames);
  let L;
  try {
    L = rigLengthsPx(rig, figureHeightPx);
  } catch (err) {
    return {
      id: "kinematics", name: "Joint kinematics continuity", status: "fail",
      threshold: JUMP_PCT, measured: null, unit: "% of limb length per frame",
      failures: [fail("QA_RIG_MISSING", null, null, null, 0, String(err.message || err))],
      warnings: [], metrics: { framesExamined: 0 },
    };
  }
  let maxJumpPct = 0;
  let maxAccelRatio = 0;
  let maxAccelAbsPct = 0;
  let framesExamined = 0;
  for (const { instanceId, states } of series) {
    if (!Array.isArray(states) || states.length < 2) continue;
    framesExamined += states.length;
    const rows = states
      .map((s) => ({ frame: s.frame, joints: jointsOf(s, L, figureHeightPx) }))
      .filter((x) => x.joints);
    if (rows.length < 2) continue;
    const names = [...new Set(rows.flatMap((r) => Object.keys(r.joints)))];
    for (const name of names) {
      const limb = limbOf(name, L);
      // Root-relative pose space; the root itself is world space.
      const rel = (row) => {
        const p = row.joints[name];
        if (!p) return null;
        if (name === "root") return { x: p.x, y: p.y };
        const root = row.joints.root || row.joints.hip;
        if (!root) return { x: p.x, y: p.y };
        return { x: p.x - root.x, y: p.y - root.y };
      };
      const pts = rows.map((row) => ({ frame: row.frame, p: rel(row) }));
      // Vector step velocities: vecs[k] is the step pts[k] -> pts[k+1].
      const vecs = [];
      for (let i = 1; i < pts.length; i++) {
        if (!pts[i].p || !pts[i - 1].p) { vecs.push(null); continue; }
        const dx = pts[i].p.x - pts[i - 1].p.x;
        const dy = pts[i].p.y - pts[i - 1].p.y;
        const d = Math.hypot(dx, dy);
        vecs.push(Number.isFinite(d) ? { x: dx, y: dy } : null);
        if (Number.isFinite(d)) {
          const pct = (d / limb) * 100;
          if (pct > maxJumpPct) maxJumpPct = pct;
          if (pct > JUMP_PCT && !keyframes.has(pts[i].frame)) {
            pushCapped(failures, fail("QA_JOINT_JUMP", pts[i].frame, instanceId, r3(pct), JUMP_PCT, `${name} moved ${r3(d)} px (${r3(pct)}% of ${r3(limb)} px limb) in one frame`));
          }
        }
      }
      // Acceleration: |dv| per frame step, against the local
      // moving-median baseline. accels[k] is the vector velocity
      // change between step k and step k+1, occurring at pts[k+1].
      // Scalar speed would miss a direction reversal at constant
      // speed, so the velocity is a vector throughout.
      const accels = [];
      for (let k = 0; k + 1 < vecs.length; k++) {
        if (vecs[k] === null || vecs[k + 1] === null) { accels.push(null); continue; }
        accels.push(Math.hypot(vecs[k + 1].x - vecs[k].x, vecs[k + 1].y - vecs[k].y));
      }
      for (let k = 0; k < accels.length; k++) {
        const a = accels[k];
        if (a === null || !Number.isFinite(a)) continue;
        const frame = pts[k + 1] ? pts[k + 1].frame : null;
        const absPct = (a / limb) * 100;
        if (absPct > maxAccelAbsPct) maxAccelAbsPct = absPct;
        const window = [];
        for (let j = Math.max(0, k - 5); j <= Math.min(accels.length - 1, k + 5); j++) {
          if (j === k || accels[j] === null) continue;
          // Only steps where the joint actually moved count toward
          // the baseline: a still joint has zero local acceleration,
          // and a ratio against zero is not a measurement.
          const moved =
            (vecs[j] !== null && Math.hypot(vecs[j].x, vecs[j].y) > 0.005 * limb) ||
            (vecs[j + 1] !== null && Math.hypot(vecs[j + 1].x, vecs[j + 1].y) > 0.005 * limb);
          if (moved) window.push(accels[j]);
        }
        window.sort((x, y) => x - y);
        const baseline = Math.max(window.length ? window[Math.floor(window.length / 2)] : 0, 0.01 * limb);
        const ratio = a / baseline;
        if (ratio > maxAccelRatio) maxAccelRatio = ratio;
        if (ratio > ACCEL_RATIO && absPct > ACCEL_ABS_PCT && frame !== null && !keyframes.has(frame)) {
          pushCapped(failures, fail("QA_ACCELERATION_SPIKE", frame, instanceId, r3(ratio), ACCEL_RATIO, `${name} acceleration ${r3(a)} px/frame^2 (${r3(absPct)}% of limb) is ${r3(ratio)}x the local baseline ${r3(baseline)} px/frame^2`));
        }
      }
    }
  }
  return {
    id: "kinematics", name: "Joint kinematics continuity",
    status: failures.length ? "fail" : "pass",
    threshold: JUMP_PCT, measured: r3(maxJumpPct), unit: "% of limb length per frame",
    failures, warnings: [],
    metrics: { framesExamined, maxJumpPct: r3(maxJumpPct), maxAccelRatio: r3(maxAccelRatio), maxAccelAbsPct: r3(maxAccelAbsPct) },
  };
}

// ------------------------------------------------------------ check 3
export function checkLoopParity(frames, rig, figureHeightPx = 400, options = {}) {
  if (!options.loop) {
    return {
      id: "loop-parity", name: "Loop-boundary state parity", status: "skip",
      threshold: LOOP_POSE_DELTA, measured: null, unit: "fraction of limb length",
      failures: [], warnings: [{ code: "QA_LOOP_NOT_DECLARED", message: "no loop declared; loop parity does not apply to a travelling shot" }],
      metrics: { framesExamined: 0 },
    };
  }
  const failures = [];
  const series = asSeries(frames);
  let L;
  try {
    L = rigLengthsPx(rig, figureHeightPx);
  } catch (err) {
    return {
      id: "loop-parity", name: "Loop-boundary state parity", status: "fail",
      threshold: LOOP_POSE_DELTA, measured: null, unit: "fraction of limb length",
      failures: [fail("QA_RIG_MISSING", null, null, null, 0, String(err.message || err))],
      warnings: [], metrics: { framesExamined: 0 },
    };
  }
  let maxPoseDelta = 0;
  let maxVelDiffPct = 0;
  let framesExamined = 0;
  for (const { instanceId, states } of series) {
    if (!Array.isArray(states)) continue;
    framesExamined += states.length;
    if (states.length < 3) {
      pushCapped(failures, fail("QA_LOOP_TOO_SHORT", states.length ? states[0].frame : null, instanceId, states.length, 3, `declared loop has ${states.length} frames, needs at least 3 to compare boundary pose and velocity`));
      continue;
    }
    const rows = states
      .map((s) => ({ frame: s.frame, joints: jointsOf(s, L, figureHeightPx) }))
      .filter((x) => x.joints);
    if (rows.length < 3) continue;
    const first = rows[0];
    const last = rows[rows.length - 1];
    const rel = (row, name) => {
      const p = row.joints[name];
      if (!p) return null;
      if (name === "root") return null; // translation is not pose
      const root = row.joints.root || row.joints.hip;
      if (!root) return { x: p.x, y: p.y };
      return { x: p.x - root.x, y: p.y - root.y };
    };
    const names = [...new Set([...Object.keys(first.joints), ...Object.keys(last.joints)])].filter((n) => n !== "root");
    for (const name of names) {
      const a = rel(first, name);
      const b = rel(last, name);
      if (!a || !b) continue;
      const d = dist(a, b) / limbOf(name, L);
      if (Number.isFinite(d)) {
        if (d > maxPoseDelta) maxPoseDelta = d;
        if (d > LOOP_POSE_DELTA) {
          pushCapped(failures, fail("QA_LOOP_POSE_DELTA", last.frame, instanceId, r3(d), LOOP_POSE_DELTA, `${name} differs by ${r3(d * limbOf(name, L))} px (${r3(d)} of limb) between frame ${first.frame} and frame ${last.frame}`));
        }
      }
      // Boundary velocity: out of frame 0 vs into frame N, pose space.
      const second = rows[1];
      const penult = rows[rows.length - 2];
      const v0 = rel(second, name) && a ? dist(rel(second, name), a) / limbOf(name, L) : null;
      const vN = rel(penult, name) && b ? dist(b, rel(penult, name)) / limbOf(name, L) : null;
      if (v0 !== null && vN !== null && Number.isFinite(v0) && Number.isFinite(vN)) {
        const diffPct = Math.abs(vN - v0) * 100;
        if (diffPct > maxVelDiffPct) maxVelDiffPct = diffPct;
        if (diffPct > LOOP_VELOCITY_PCT) {
          pushCapped(failures, fail("QA_LOOP_VELOCITY", last.frame, instanceId, r3(diffPct), LOOP_VELOCITY_PCT, `${name} boundary velocity differs by ${r3(diffPct)}% of limb per frame (out of frame ${first.frame}: ${r3(v0 * 100)}%, into frame ${last.frame}: ${r3(vN * 100)}%)`));
        }
      }
    }
  }
  return {
    id: "loop-parity", name: "Loop-boundary state parity",
    status: failures.length ? "fail" : "pass",
    threshold: LOOP_POSE_DELTA, measured: r3(maxPoseDelta), unit: "fraction of limb length",
    failures, warnings: [],
    metrics: { framesExamined, maxPoseDelta: r3(maxPoseDelta), maxVelocityDiffPct: r3(maxVelDiffPct) },
  };
}

// ------------------------------------------------------------ check 4
function spineOf(joints, H) {
  const hip = joints.hip;
  if (!hip) return null;
  if (joints.headTop && joints.head && joints.shoulderMid && joints.torsoMid) {
    return [
      [joints.headTop.x, joints.headTop.y],
      [joints.head.x, joints.head.y],
      [joints.shoulderMid.x, joints.shoulderMid.y],
      [joints.torsoMid.x, joints.torsoMid.y],
      [hip.x, hip.y],
    ];
  }
  const shoulderMid = joints.shoulderMid || { x: hip.x, y: hip.y - 0.18 * H };
  const head = joints.head || { x: hip.x, y: hip.y - 0.36 * H };
  return [
    [hip.x, hip.y - 0.45 * H],
    [head.x, head.y],
    [shoulderMid.x, shoulderMid.y],
    [hip.x, hip.y - 0.09 * H],
    [hip.x, hip.y],
  ];
}

export function checkHelpers(frames, rig, figureHeightPx = 400, options = {}) {
  const failures = [];
  const frameW = options.frameW || 1920;
  const frameH = options.frameH || 1080;
  const series = asSeries(frames);
  let L;
  try {
    L = rigLengthsPx(rig, figureHeightPx);
  } catch (err) {
    return {
      id: "helpers", name: "Wired draw/check.mjs helpers", status: "fail",
      threshold: FOOT_SLIP_HELPER_PX, measured: null, unit: "px",
      failures: [fail("QA_RIG_MISSING", null, null, null, 0, String(err.message || err))],
      warnings: [], metrics: { framesExamined: 0 },
    };
  }
  let framesExamined = 0;
  let maxSlip = 0;
  let plantedPairs = 0;
  let clashViolations = 0;
  let maxSpineChanges = 0;
  let footSlipStatus = "skip";
  for (const { instanceId, states } of series) {
    if (!Array.isArray(states)) continue;
    framesExamined += states.length;
    const rows = states
      .map((s) => ({ frame: s.frame, state: s, joints: jointsOf(s, L, figureHeightPx) }))
      .filter((x) => x.joints);
    // footSlip: needs a feet channel (planted contact). Motion
    // states carry it; generic poses without contact data skip.
    const slipFrames = [];
    let hasFeet = false;
    for (const { frame, state } of rows) {
      if (state.legs && state.legs.left && state.legs.right) {
        hasFeet = true;
        slipFrames.push({
          frame,
          feet: {
            left: { x: state.legs.left.foot.x, contact: state.legs.left.planted ? 1 : 0 },
            right: { x: state.legs.right.foot.x, contact: state.legs.right.planted ? 1 : 0 },
          },
        });
      }
    }
    if (hasFeet && slipFrames.length >= 2) {
      const res = footSlip(slipFrames, FOOT_SLIP_HELPER_PX);
      footSlipStatus = res.verdict === "PASS" ? "pass" : "fail";
      if (typeof res.maxSlip === "number" && res.maxSlip > maxSlip) maxSlip = res.maxSlip;
      plantedPairs += res.plantedPairs || 0;
      if (res.missingFeet > 0) {
        pushCapped(failures, fail("QA_FEET_CHANNEL_MISSING", res.worstFrame ?? null, instanceId, res.missingFeet, 0, res.reason));
      } else if (res.verdict === "FAIL") {
        pushCapped(failures, fail("QA_FOOT_SLIP_HELPER", res.worstFrame ?? null, instanceId, r3(res.maxSlip), FOOT_SLIP_HELPER_PX, `${res.worstFoot || "foot"} slipped ${r3(res.maxSlip)} px while planted (check.mjs footSlip limit ${FOOT_SLIP_HELPER_PX} px)`));
      }
    }
    // clashCheck + curvatureSignChanges, per evaluated frame.
    for (const { frame, joints } of rows) {
      const hip = joints.hip;
      if (!hip) continue;
      // Trunk ellipse: the rig carries no trunk width, so this is
      // an approximation centred on the hip (see module header).
      // Legs only, exactly as checkPose calls clashCheck: arms
      // overlap the trunk by design in this rig.
      const trunk = { cx: hip.x, cy: hip.y - 0.09 * figureHeightPx, rx: 0.09 * figureHeightPx, ry: 0.18 * figureHeightPx };
      const limbs = [];
      for (const side of ["left", "right"]) {
        const knee = joints[`knee${side}`];
        const foot = joints[`foot${side}`];
        if (!knee || !foot) continue;
        limbs.push({ name: `leg-${side}`, points: [hip, knee, foot].map((p, i) => ({ x: p.x, y: p.y, t: i / 2 })) });
      }
      const all = Object.values(joints).filter((p) => p && Number.isFinite(p.x) && Number.isFinite(p.y));
      if (all.length && limbs.length) {
        const xs = all.map((p) => p.x);
        const ys = all.map((p) => p.y);
        const silhouette = { x: Math.min(...xs) - 10, y: Math.min(...ys) - 10, w: Math.max(...xs) - Math.min(...xs) + 20, h: Math.max(...ys) - Math.min(...ys) + 20 };
        const violations = clashCheck({ trunk, limbs, silhouette, frameW, frameH });
        clashViolations += violations.length;
        for (const v of violations) {
          pushCapped(failures, fail("QA_CLASH", frame, instanceId, violations.length, 0, v));
        }
      }
      const spine = spineOf(joints, figureHeightPx);
      if (spine) {
        const changes = curvatureSignChanges(spine);
        if (changes > maxSpineChanges) maxSpineChanges = changes;
        if (changes >= SPINE_S_CURVE) {
          pushCapped(failures, fail("QA_SPINE_S_CURVE", frame, instanceId, changes, SPINE_S_CURVE, `torso spine changes curvature sign ${changes} times in one frame (S-bend; rigid torso expects 0)`));
        }
      }
    }
  }
  return {
    id: "helpers", name: "Wired draw/check.mjs helpers (footSlip, clashCheck, curvatureSignChanges)",
    status: failures.length ? "fail" : "pass",
    threshold: FOOT_SLIP_HELPER_PX, measured: r3(maxSlip), unit: "px",
    failures, warnings: footSlipStatus === "skip" ? [{ code: "QA_NO_FEET_CHANNEL", message: "no feet channel in input; footSlip skipped" }] : [],
    metrics: { framesExamined, footSlipStatus, maxSlipPx: r3(maxSlip), plantedPairs, clashViolations, maxSpineSignChanges: maxSpineChanges },
  };
}

// ------------------------------------------------------------ entry point
/**
 * Run the reference-free QA gate on evaluated frames.
 * @param {Array|object} frames one instance's state array, or
 *   { instanceId: [state, ...] } (same shape auditMotion takes)
 * @param {object} rig character rig snapshot ({bones:[...]})
 * @param {object} options { figureHeightPx=400, loop=false,
 *   keyframes=[], frameW=1920, frameH=1080 }
 * @returns {object} hme.qa/1.0 report
 */
export function runQA(frames, rig, options = {}) {
  const figureHeightPx = options.figureHeightPx || 400;
  const series = asSeries(frames);
  const instances = series.map((s) => s.instanceId).filter((x) => x !== null);
  const framesExamined = series.reduce((n, s) => n + (Array.isArray(s.states) ? s.states.length : 0), 0);
  const checks = [];
  if (framesExamined === 0) {
    checks.push({
      id: "bone-ik", name: "Bone-length and 2-bone IK audit", status: "fail",
      threshold: BONE_VARIANCE_PCT, measured: null, unit: "% of rig bone length",
      failures: [fail("QA_NO_FRAMES", null, null, 0, 1, "no frames supplied to QA")],
      warnings: [], metrics: { framesExamined: 0 },
    });
  } else {
    checks.push(checkBoneLengthIK(frames, rig, figureHeightPx));
    checks.push(checkKinematics(frames, rig, figureHeightPx, options));
    checks.push(checkLoopParity(frames, rig, figureHeightPx, options));
    checks.push(checkHelpers(frames, rig, figureHeightPx, options));
  }
  const failedCodes = [...new Set(checks.flatMap((c) => c.failures.map((f) => f.code)))];
  return {
    schema: "hme.qa/1.0",
    meta: { engine: "hme.qa/1.0", framesExamined, instances, loopDeclared: Boolean(options.loop), figureHeightPx },
    checks,
    verdict: checks.some((c) => c.status === "fail") ? "fail" : "pass",
    framesExamined,
    failedCodes,
  };
}
