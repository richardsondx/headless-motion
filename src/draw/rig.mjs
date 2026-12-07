// rig.mjs — tool 3 of the Milo toolkit.
//
// One call: rig(plan, params) places every part on a skeleton driven
// by a line of action. A pose is a set of parameter values. Animation
// is rig called once per frame with interpolated values, never in
// pixels or paths. There is no separate animate tool.
//
// Every control is a 0-1 parameter with limits. Each control names
// its joint type and what it depends on. Soft controls (squash and
// stretch, face marks, tail) have their own joint types.
//
// Sources: M45, M91-M93, M89. Closes B2 in motion. Animation traces
// to M89 and M91-M93. The 0-1 parameter rule comes from the anymachine
// method: each joint gets a 0-1 value with limits, and seek poses it.

import { headTurnWidth, viewFromTurn, LAYOUT } from "./part.mjs";
import { FOOT_RULES, footYawFor } from "./foot.mjs";

const r1 = (n) => Math.round(n * 10) / 10;
const r3 = (n) => Math.round(n * 1000) / 1000;
// -0 reads as a different value under strict equality, so normalise it.
const nz = (n) => (n === 0 ? 0 : n);

// Every rig control: 0-1 value, real-unit limits, joint type,
// and the controls it depends on.
export const CONTROLS = Object.freeze({
  headTurn: { type: "turn", min: 0, max: 1, def: 0, dependsOn: [], unit: "turn 0 front to 1 profile" },
  headTilt: { type: "hinge", min: -25, max: 25, def: 0.5, dependsOn: ["headTurn"], unit: "deg, 0.5 is level, negative tips left" },
  bodyLean: { type: "hinge", min: -15, max: 15, def: 0.5, dependsOn: [], unit: "deg, 0.5 is level, positive leans forward" },
  bodyTurn: { type: "turn", min: 0, max: 1, def: 0, dependsOn: [], unit: "turn 0 front to 1 profile" },
  armRaiseL: { type: "hinge", min: 0, max: 1, def: 0, dependsOn: ["shoulder"], unit: "0 hangs, 1 points up" },
  armRaiseR: { type: "hinge", min: 0, max: 1, def: 0, dependsOn: ["shoulder"], unit: "0 hangs, 1 points up" },
  armSwingL: { type: "hinge", min: -30, max: 30, def: 0.5, dependsOn: ["shoulder"], unit: "deg forward and back, 0.5 is rest" },
  armSwingR: { type: "hinge", min: -30, max: 30, def: 0.5, dependsOn: ["shoulder"], unit: "deg forward and back, 0.5 is rest" },
  legLiftL: { type: "hinge", min: 0, max: 1, def: 0, dependsOn: ["hip"], unit: "0 planted, 1 lifted" },
  legLiftR: { type: "hinge", min: 0, max: 1, def: 0, dependsOn: ["hip"], unit: "0 planted, 1 lifted" },
  legFold: { type: "hinge", min: 0, max: 1, def: 0, dependsOn: ["hip"], unit: "0 straight legs, 1 folded sit legs" },
  squashStretch: { type: "squash", min: 0, max: 1, def: 0.5, dependsOn: ["bodyLean"], unit: "0 squash, 0.5 rest, 1 stretch" },
  mouthOpen: { type: "face", min: 0, max: 1, def: 0, dependsOn: ["headTurn"], unit: "0 closed, 1 open" },
  eyeClose: { type: "face", min: 0, max: 1, def: 0, dependsOn: ["headTurn"], unit: "0 open, 1 shut" },
  tailCurl: { type: "tail", min: 0, max: 1, def: 0.5, dependsOn: ["bodyLean"], unit: "0 hangs low, 1 curls up" },
});

// Pose presets. Each preset is one full parameter set, plus the
// timings the motion reference gives (M91-M93). No timing number
// is measured: the spec states timing is unknown, so these are
// read timings, stated as such.
export const POSE_PRESETS = Object.freeze({
  stand: {
    params: { headTurn: 0, headTilt: 0.5, bodyLean: 0.5, bodyTurn: 0, armRaiseL: 0, armRaiseR: 0.6, armSwingL: 0.5, armSwingR: 0.5, legLiftL: 0, legLiftR: 0, legFold: 0, squashStretch: 0.5, mouthOpen: 0, eyeClose: 0, tailCurl: 0.5 },
    note: "M91: line of action vertical, shoulders level, hips level, weight even on both feet.",
  },
  walk: {
    params: { headTurn: 0.9, headTilt: 0.5, bodyLean: 0.8, bodyTurn: 0.55, armRaiseL: 0, armRaiseR: 0, armSwingL: 0.7, armSwingR: 0.3, legLiftL: 0.6, legLiftR: 0, legFold: 0, squashStretch: 0.5, mouthOpen: 0, eyeClose: 0, tailCurl: 0.5 },
    note: "M92: line leans forward, stride 196 px, shoulders tilt forward, hips tilt the other way, weight over front foot.",
  },
  hop: {
    params: { headTurn: 0.2, headTilt: 0.5, bodyLean: 0.85, bodyTurn: 0, armRaiseL: 0.8, armRaiseR: 1, armSwingL: 0.5, armSwingR: 0.5, legLiftL: 0.8, legLiftR: 0.8, legFold: 0, squashStretch: 1, mouthOpen: 1, eyeClose: 0.5, tailCurl: 1 },
    note: "M93: line is a diagonal, body stretched tall, belly 132 over 112, shoulders tilt steeply, hips tilt opposite, weight reads as airborne.",
  },
  sit: {
    params: { headTurn: 0, headTilt: 0.5, bodyLean: 0.5, bodyTurn: 0, armRaiseL: 0, armRaiseR: 0, armSwingL: 0.5, armSwingR: 0.5, legLiftL: 0, legLiftR: 0, legFold: 1, squashStretch: 0.5, mouthOpen: 0, eyeClose: 0, tailCurl: 0.2 },
    note: "M94: weight sits low, line is a short curve from head to folded hips, tail curled at base.",
  },
  sleepy: {
    params: { headTurn: 0.4, headTilt: 0.9, bodyLean: 0.75, bodyTurn: 0.4, armRaiseL: 0, armRaiseR: 0, armSwingL: 0.5, armSwingR: 0.5, legLiftL: 0, legLiftR: 0, legFold: 0.8, squashStretch: 0.5, mouthOpen: 0, eyeClose: 1, tailCurl: 0.2 },
    note: "M44: total height 349 against 443 front, head bowed down, body curled.",
  },
  wave: {
    params: { headTurn: 0, headTilt: 0.5, bodyLean: 0.5, bodyTurn: 0, armRaiseL: 0, armRaiseR: 1, armSwingL: 0.5, armSwingR: 0.5, legLiftL: 0, legLiftR: 0, legFold: 0, squashStretch: 0.5, mouthOpen: 0.6, eyeClose: 0, tailCurl: 0.5 },
    note: "Raised arm waves, head level, weight even.",
  },
  // Added Dec 6, 2026 for the Round 5 rework (Owner Correction
  // 6): the integration poses reach and carry had no rig preset,
  // so the real pipeline could not pose them at all.
  reach: {
    params: { headTurn: 0.55, headTilt: 0.5, bodyLean: 0.65, bodyTurn: 0.3, armRaiseL: 0, armRaiseR: 0.9, armSwingL: 0.5, armSwingR: 0.65, legLiftL: 0, legLiftR: 0, legFold: 0, squashStretch: 0.5, mouthOpen: 0, eyeClose: 0, tailCurl: 0.5 },
    note: "Right arm raised and swung forward in a reach, head and body turned partway toward the reaching hand, weight even.",
  },
  carry: {
    params: { headTurn: 0.3, headTilt: 0.5, bodyLean: 0.6, bodyTurn: 0.15, armRaiseL: 0.5, armRaiseR: 0.5, armSwingL: 0.62, armSwingR: 0.62, legLiftL: 0, legLiftR: 0, legFold: 0, squashStretch: 0.5, mouthOpen: 0, eyeClose: 0, tailCurl: 0.5 },
    note: "Both arms raised halfway and swung forward, elbows bent under a held load, head turned partway, weight even.",
  },
  // Same gait phase as walk (left leg up, right leg planted) so a
  // blend between walk and run never smears the feet: both presets
  // agree on which foot is up. Run is bigger in every number.
  run: {
    params: { headTurn: 0.9, headTilt: 0.5, bodyLean: 0.9, bodyTurn: 0.55, armRaiseL: 0, armRaiseR: 0, armSwingL: 0.9, armSwingR: 0.1, legLiftL: 0.85, legLiftR: 0.05, legFold: 0, squashStretch: 0.55, mouthOpen: 0.4, eyeClose: 0, tailCurl: 0.7 },
    note: "Same phase as walk, left leg up: lean, stride, and arm swing all larger, mouth open from the effort.",
  },
});

// 1D speed blend space (MotionBricks insight 3). Blends target poses
// by speed at pose level, not clips, so no foot-phase sync is needed:
// stand at speed 0, walk at 0.5, run at 1. The blend is rough, and
// that is fine: the next generation runs before the target is reached.
// Speed is 0 to 1; out-of-range speeds throw, never clamp.
export const BLEND_KEYS = Object.freeze([
  { speed: 0, preset: "stand" },
  { speed: 0.5, preset: "walk" },
  { speed: 1, preset: "run" },
]);

export function blendSpeed(speed) {
  if (typeof speed !== "number" || Number.isNaN(speed) || speed < 0 || speed > 1) {
    throw new Error(`RIG_BLEND: speed must be 0 to 1, got ${speed}`);
  }
  let lo = BLEND_KEYS[0];
  let hi = BLEND_KEYS[BLEND_KEYS.length - 1];
  for (let i = 0; i < BLEND_KEYS.length - 1; i++) {
    if (speed >= BLEND_KEYS[i].speed && speed <= BLEND_KEYS[i + 1].speed) {
      lo = BLEND_KEYS[i];
      hi = BLEND_KEYS[i + 1];
      break;
    }
  }
  const span = hi.speed - lo.speed;
  const t = span === 0 ? 0 : (speed - lo.speed) / span;
  const a = posePreset(lo.preset).params;
  const b = posePreset(hi.preset).params;
  return {
    speed,
    params: interpolateParams(a, b, t),
    keys: BLEND_KEYS.map((k) => k.preset),
    between: [lo.preset, hi.preset],
    t: r3(t),
  };
}

// Two-bone IK for a leg (or arm): hip to ankle through a knee.
// Deterministic and pure. preferX picks which side the knee bends
// to: +1 bends toward +x (forward, for a walk facing right), -1
// toward -x. An unreachable target is clamped to full reach and
// reported, never thrown: the rig reports it in the pin report.
export function solveLeg(hip, ankle, L1, L2, preferX = 1) {
  const dx = ankle.x - hip.x;
  const dy = ankle.y - hip.y;
  const dOrig = Math.hypot(dx, dy);
  const maxReach = L1 + L2;
  const reachable = dOrig <= maxReach;
  // Clamp the reach, but keep the direction from the original target.
  const d = Math.min(dOrig, maxReach);
  if (dOrig < 1e-6) return { knee: { x: r1(hip.x), y: r1(hip.y + L1) }, ankle: { x: r1(hip.x), y: r1(hip.y + L1 + L2) }, reachable };
  // Knee lies on the circle of radius L1 around the hip, at distance
  // a along the hip-ankle line, offset h perpendicular to it.
  const ux = dx / dOrig;
  const uy = dy / dOrig;
  const a = (L1 * L1 - L2 * L2 + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, L1 * L1 - a * a));
  const midX = hip.x + ux * a;
  const midY = hip.y + uy * a;
  const k1 = { x: midX - uy * h, y: midY + ux * h };
  const k2 = { x: midX + uy * h, y: midY - ux * h };
  const knee = preferX >= 0 ? (k1.x >= k2.x ? k1 : k2) : (k1.x <= k2.x ? k1 : k2);
  const reachX = hip.x + ux * d;
  const reachY = hip.y + uy * d;
  return { knee: { x: r1(knee.x), y: r1(knee.y) }, ankle: { x: r1(reachX), y: r1(reachY) }, reachable };
}

export function posePreset(name) {
  const preset = POSE_PRESETS[name];
  if (!preset) throw new Error(`RIG: unknown pose preset "${name}"; known: ${Object.keys(POSE_PRESETS).join(", ")}`);
  return { name, params: { ...preset.params }, note: preset.note };
}

// Interpolate two parameter sets. Animation is this, called once
// per frame, with t from 0 to 1. Values stay 0-1 by construction.
export function interpolateParams(a, b, t) {
  const out = {};
  for (const key of Object.keys(CONTROLS)) {
    const av = a[key] ?? CONTROLS[key].def;
    const bv = b[key] ?? CONTROLS[key].def;
    out[key] = r3(av + (bv - av) * t);
  }
  return out;
}

function clamp01(name, v) {
  if (typeof v !== "number" || Number.isNaN(v)) {
    throw new Error(`RIG: control "${name}" must be a number 0 to 1, got ${v}`);
  }
  if (v < 0 || v > 1) {
    throw new Error(`RIG: control "${name}" is ${v}, outside 0 to 1`);
  }
  return v;
}

// Squash and stretch as one 0-1 control, volume preserved:
// scaleX is always 1 over scaleY, so the product is 1.
function squashScales(v) {
  // 0 is squash scaleY 0.78, 0.5 is rest 1.0, 1 is stretch 1.18.
  const scaleY = v <= 0.5 ? 0.78 + (1 - 0.78) * (v / 0.5) : 1 + (1.18 - 1) * ((v - 0.5) / 0.5);
  return { scaleX: r3(1 / scaleY), scaleY: r3(scaleY) };
}

export function rig(plan, params = {}, pins = null) {
  const U = plan.U;
  const p = {};
  for (const [key, ctrl] of Object.entries(CONTROLS)) {
    p[key] = clamp01(key, params[key] ?? ctrl.def);
  }
  // Pins: a pinned foot holds its target (IK pin, MotionBricks
  // insight 6 as the mechanism behind the inbetweener's foot
  // contact channel). pins is { left: {x, y} | null, right: ... }
  // in figure coordinates, x the ankle, y the foot bottom. A pinned
  // leg is solved by two-bone IK from the hip, never by the lift
  // angle, so the foot stays on its contact point while the body
  // moves over it. An unreachable pin is reported, not thrown.
  const view = viewFromTurn(p.headTurn);
  const headW = headTurnWidth(plan, p.headTurn);
  // Body lean in degrees, from the 0-1 control.
  const leanDeg = (p.bodyLean - 0.5) * 2 * CONTROLS.bodyLean.max;
  const headTiltDeg = (p.headTilt - 0.5) * 2 * CONTROLS.headTilt.max;
  const { scaleX, scaleY } = squashScales(p.squashStretch);

  // Folded legs drop the whole figure: the body sits down onto the
  // folded legs. Sit drops about 20 px at U 128 (M94: total height
  // 421 against 443 front).
  const drop = p.legFold * 0.16 * U;

  // Trunk centre, scaled by squash and stretch about the feet.
  // The drawn trunk centre sits 0.0625U above the measured centre:
  // the drawn trunk extends 0.125U above the measured top, hidden
  // behind the head (part.mjs trunkPath).
  const trunk = {
    cx: LAYOUT.trunk.cx * U,
    cy: (LAYOUT.trunk.cy - 0.0625) * U + drop,
    rotation: r1(leanDeg),
    scaleX,
    scaleY,
  };
  // Head rides above the trunk. Its centre shifts with the lean.
  const headCx = LAYOUT.head.cx * U + Math.sin((leanDeg * Math.PI) / 180) * 60 * (U / 128);
  const headCy = LAYOUT.head.cy * U * scaleY + (1 - scaleY) * 40 * (U / 128) + drop;
  const head = {
    cx: r1(headCx),
    cy: r1(headCy),
    w: headW,
    h: plan.headH,
    rotation: r1(headTiltDeg),
    turn: p.headTurn,
    view,
  };

  // Shoulders and hips, tilted opposite in any moving pose.
  // Shoulder tilt is the lean; hip tilt opposes it.
  const shoulderTiltDeg = nz(r1(leanDeg));
  const hipTiltDeg = nz(r1(-leanDeg * 0.8));

  // Arms: the hand target interpolates from hang to full raise.
  // Hang puts the hand 90 px below the shoulder (M24). Full raise
  // puts it up beside the head. The front pose raised hand sits
  // between them at raise 0.6 (M25: shoulder y 340, hand top y 300).
  // The elbow bends outward with the raise, so the arm reads bent,
  // not as one straight stick.
  const arms = {};
  for (const [key, side] of [
    ["armRaiseL", -1],
    ["armRaiseR", 1],
  ]) {
    const shoulder = side < 0 ? LAYOUT.shoulderLeft : LAYOUT.shoulderRight;
    const sx = shoulder.x * U;
    const sy = shoulder.y * U;
    const raise = p[key];
    const swing = p[key === "armRaiseL" ? "armSwingL" : "armSwingR"];
    const swingDx = (swing - 0.5) * 2 * 0.1 * U;
    const hangX = sx + side * 0.12 * U;
    const hangY = sy + 0.7 * U;
    const upX = sx + side * 0.55 * U;
    const upY = sy - 1.02 * U;
    const handX = hangX + (upX - hangX) * raise + swingDx;
    const handY = hangY + (upY - hangY) * raise;
    const push = (0.05 + raise * 0.15) * U;
    const elbowX = (sx + handX) / 2 + side * push;
    const elbowY = (sy + handY) / 2 + push * 0.3;
    const pathLen =
      Math.hypot(elbowX - sx, elbowY - sy) + Math.hypot(handX - elbowX, handY - elbowY);
    arms[side < 0 ? "left" : "right"] = {
      shoulder: { x: r1(sx), y: r1(sy) },
      elbow: { x: r1(elbowX), y: r1(elbowY) },
      hand: { x: r1(handX), y: r1(handY) },
      length: r1(pathLen),
      raised: raise,
    };
  }

  // Legs: hip pivot, lift rotates the leg forward and raises the foot.
  // A planted foot stays at its contact point until release.
  // A folded leg pushes the knee out and takes a named side by
  // side ankle position, so the paws sit apart under the body
  // (M94 sit pose, DV-3 separation rule).
  const legs = {};
  const pinReport = [];
  for (const [key, side, layoutX] of [
    ["legLiftL", -1, LAYOUT.legLeft.x],
    ["legLiftR", 1, LAYOUT.legRight.x],
  ]) {
    const hipX = layoutX * U;
    const hipY = LAYOUT.hipY * U + drop;
    const lift = p[key];
    const fold = p.legFold;
    const legLen = (LAYOUT.ankleY - LAYOUT.hipY) * U;
    const footName = side < 0 ? "left" : "right";
    const pin = pins?.[footName] ?? null;
    if (pin && typeof pin.x === "number" && typeof pin.y === "number") {
      // Pinned: ankle target sits 0.102U above the foot bottom.
      const solved = solveLeg({ x: hipX, y: hipY }, { x: pin.x, y: pin.y - 0.102 * U }, legLen / 2, legLen / 2, view === "front" ? side : 1);
      legs[footName] = {
        hip: { x: r1(hipX), y: r1(hipY) },
        knee: solved.knee,
        ankle: solved.ankle,
        footBottomY: r1(solved.ankle.y + 0.102 * U),
        lifted: 0,
        folded: 0,
        planted: true,
        footPitchDeg: 0,
        pinned: true,
        reachable: solved.reachable,
      };
      pinReport.push({ foot: footName, pinned: true, reachable: solved.reachable });
      continue;
    }
    const liftDeg = lift * 35;
    const rad = ((side * liftDeg * Math.PI) / 180);
    // Sit fold separation (DV-3, defect F-LEGS-SIT): folded legs
    // take named positions side by side. The ankle blends from
    // its standing position to a named target at full fold:
    // centre plus side times half the named ankle gap
    // (FOOT_RULES.sitAnkleGapU, refs/foot R-F6). The pre-DV-3
    // formula pulled both ankles toward the centre line by
    // 0.2U, so at legFold 1 both ankles landed near the centre
    // and the feet merged.
    const baseAnkleX = hipX + Math.sin(rad) * legLen;
    const sitTargetX = side * (FOOT_RULES.sitAnkleGapU / 2) * U;
    const ankleX = baseAnkleX + (sitTargetX - baseAnkleX) * fold;
    const ankleY = hipY + Math.cos(rad) * legLen;
    const footY = LAYOUT.footBottomY * U - lift * 0.35 * U;
    const kneeX = hipX + Math.sin(rad) * legLen * 0.5 + side * 0.23 * U * fold;
    const kneeY = hipY + Math.cos(rad) * legLen * 0.5;
    // Ankle articulation (limb rework, Dec 6, 2026, refs/limbs
    // R-L1 to R-L3): the foot pitch at the ankle, in degrees,
    // 0 with the sole flat and horizontal, positive rotating
    // the toe down and forward. A planted foot (no lift, no
    // fold) is flat: pitch 0. A folded (sit) foot is flat too:
    // pitch 0, sole on the ground line. A lifted foot rotates
    // so its long axis follows the shin: the pitch is the shin
    // direction (knee to ankle, in screen degrees) clamped to
    // 10..80, which keeps the foot direction within 45 degrees
    // of the shin extension for every lift this rig produces
    // (shin directions 72 to 118 degrees) and keeps the toe
    // pointing forward (positive x) and down, never back
    // toward the body.
    const shinDeg = (Math.atan2(ankleY - kneeY, ankleX - kneeX) * 180) / Math.PI;
    const footPitchDeg = fold > 0 || lift < 0.05 ? 0 : r1(Math.min(80, Math.max(10, shinDeg)));
    legs[footName] = {
      hip: { x: r1(hipX), y: r1(hipY) },
      knee: { x: r1(kneeX), y: r1(kneeY) },
      ankle: { x: r1(ankleX), y: r1(ankleY) },
      footBottomY: r1(footY),
      lifted: lift,
      folded: fold,
      planted: lift < 0.05,
      footPitchDeg,
      pinned: false,
      reachable: true,
    };
    pinReport.push({ foot: footName, pinned: false, reachable: true });
  }

  // Feet contact points, for the planted-foot check. Each entry
  // also carries the named foot yaw for its side and view (DV-3),
  // from footYawFor in foot.mjs.
  const bodyView = viewFromTurn(Math.max(p.bodyTurn, p.headTurn));
  const feet = [
    { leg: legs.left, side: -1, name: "left" },
    { leg: legs.right, side: 1, name: "right" },
  ].map(({ leg, side, name }) => ({
    x: leg.ankle.x,
    y: leg.footBottomY,
    planted: leg.planted,
    footPitchDeg: leg.footPitchDeg ?? 0,
    side: name,
    yawDeg: footYawFor({ view: bodyView, side, travelDeg: 0 }),
  }));

  // Line of action: head centre, trunk centre, feet midpoint.
  const feetMid = [(feet[0].x + feet[1].x) / 2, (feet[0].y + feet[1].y) / 2];
  const lineOfAction = {
    points: [
      [head.cx, head.cy],
      [trunk.cx, trunk.cy],
      [r1(feetMid[0]), r1(feetMid[1])],
    ],
    angleDeg: r1((Math.atan2(feetMid[1] - head.cy, feetMid[0] - head.cx) * 180) / Math.PI),
  };

  // Tail curl: the tip rises with the control. Base stays on the trunk.
  const tailCurl = p.tailCurl;
  const tailTipLift = r1((tailCurl - 0.5) * 2 * 0.35 * U);

  // Belly height reads the stretch: hop belly 132 over 112 front (M93).
  const bellyH = r1(plan.bellyH * scaleY);

  // Counter-tilt check: shoulders and hips must tilt opposite in a
  // moving pose. A stand with no lean passes trivially.
  const counterTilt = shoulderTiltDeg === 0 || hipTiltDeg === 0 || shoulderTiltDeg * hipTiltDeg < 0;

  return {
    plan: { U },
    params: p,
    view,
    head,
    trunk,
    arms,
    legs,
    feet,
    pinReport,
    lineOfAction,
    shoulderTiltDeg,
    hipTiltDeg,
    counterTilt,
    squash: { scaleX, scaleY },
    bellyH,
    tailTipLift,
    face: { mouthOpen: p.mouthOpen, eyeClose: p.eyeClose },
  };
}

// The rig spec file: every part, bone, rest axis, and range, written
// out so whoever imports the rig knows it. The anymachine rule:
// assert the rules and write the numbers out.
export function rigSpec(plan) {
  const parts = [
    { part: "head", bone: "neck", rest: { cx: r1(LAYOUT.head.cx * plan.U), cy: r1(LAYOUT.head.cy * plan.U) }, range: { turn: "0 to 1", tilt: "-25 to 25 deg" } },
    { part: "earLeft", bone: "head", rest: { cx: r1(LAYOUT.earLeft.baseX * plan.U), cy: r1(LAYOUT.earLeft.baseY * plan.U) }, range: { width: `${r1(0.32 * plan.U)} px` } },
    { part: "earRight", bone: "head", rest: { cx: r1(LAYOUT.earRight.baseX * plan.U), cy: r1(LAYOUT.earRight.baseY * plan.U) }, range: { width: `${r1(0.375 * plan.U)} px` } },
    { part: "trunk", bone: "spine", rest: { cx: 0, cy: r1(LAYOUT.trunk.cy * plan.U) }, range: { lean: "-15 to 15 deg", squashStretch: "0 to 1" } },
    { part: "belly", bone: "trunk", rest: { cx: r1(LAYOUT.belly.cx * plan.U), cy: r1(LAYOUT.belly.cy * plan.U) }, range: { foreshorten: "1 to 0.32" } },
    { part: "armLeft", bone: "shoulder", rest: { x: r1(LAYOUT.shoulderLeft.x * plan.U), y: r1(LAYOUT.shoulderLeft.y * plan.U) }, range: { raise: "0 to 1", swing: "-30 to 30 deg" } },
    { part: "armRight", bone: "shoulder", rest: { x: r1(LAYOUT.shoulderRight.x * plan.U), y: r1(LAYOUT.shoulderRight.y * plan.U) }, range: { raise: "0 to 1", swing: "-30 to 30 deg" } },
    { part: "legLeft", bone: "hip", rest: { x: r1(LAYOUT.legLeft.x * plan.U), y: r1(LAYOUT.hipY * plan.U) }, range: { lift: "0 to 1" } },
    { part: "legRight", bone: "hip", rest: { x: r1(LAYOUT.legRight.x * plan.U), y: r1(LAYOUT.hipY * plan.U) }, range: { lift: "0 to 1" } },
    { part: "tail", bone: "spine", rest: { x: r1(LAYOUT.tailBase.x * plan.U), y: r1(LAYOUT.tailBase.y * plan.U) }, range: { curl: "0 to 1" } },
  ];
  return {
    schema: "hme.rig-spec/1.0",
    U: plan.U,
    controls: Object.fromEntries(
      Object.entries(CONTROLS).map(([name, c]) => [name, { type: c.type, min: c.min, max: c.max, def: c.def, dependsOn: c.dependsOn, unit: c.unit }]),
    ),
    parts,
  };
}
