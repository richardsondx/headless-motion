// arms.mjs — Round 4 of the limb program (Owner Directive 5,
// Dec 6, 2026): the arm in every pose.
//
// Before this round the engine drew an arm as a shoulder, an
// elbow placed by a raise interpolation, and a hand target,
// with tube widths [1, 0.9, 0.78] of limbW added by the limb
// rework. Nothing said how the width runs along each segment,
// what the elbow does in each pose a story needs, whether the
// hand keeps its size against the arm, or whether the arm
// stays clear of the trunk and the other arm. This module
// gives each pose a descriptor.
//
// Each descriptor carries: shoulderDeg (upper arm angle from
// straight down, forward positive, profile plane), elbowDeg
// (elbow flexion, the forearm bent forward from the upper arm
// line), the shoulder, elbow, and hand positions computed by
// forward kinematics, the taper profile (width at 4 sample
// points along the upper arm and 4 along the forearm, as
// ratios of the plan limb width), and the hand width with its
// ratio to the limb width.
//
// Segment lengths: upper 0.45 of U, forearm 0.40 of U, ratio
// 1.125, an engineering choice inside the confirmed band
// 1.0 to 1.5 (refs/arms R-A4).
//
// Rules and sources live in refs/arms/ (14 sources, EXT-A1
// to EXT-A14; every bar-bearing number confirmed by at least
// 2; disagreements recorded with the governing family
// named). Summary:
// - R-A1: elbow flexion 0 to 145 degrees.
// - R-A2: shoulder raise 0 to 180; wave 140 to 170, reach
//   65 to 95.
// - R-A3: carry 80 to 100 and hold 65 to 85 elbow flexion,
//   inside the functional arc 30 to 130.
// - R-A4: upper arm longer than the forearm, ratio band
//   1.0 to 1.5.
// - R-A5: taper falls along both segments, never flat.
// - R-A6: hand width 1.3 of limbW in every pose (engine
//   rule from DV-2, recorded openly in refs/arms).
// - R-A7: the arm stays clear of the trunk and the other
//   arm in every pose (owner clash bar).

const r1 = (n) => Math.round(n * 10) / 10;
const r3 = (n) => Math.round(n * 1000) / 1000;

// Width at 4 sample points per segment, ratios of limbW.
// Anchored on the shipped limb rework render widths (upper
// start 1.00, elbow 0.90, wrist 0.78) with mid samples
// interpolated; the shape (falling, never flat) is R-A5.
export const ARM_TAPER_PROFILE = Object.freeze({
  samples: Object.freeze([0, 1 / 3, 2 / 3, 1]),
  upper: Object.freeze([1.0, 0.97, 0.93, 0.9]),
  fore: Object.freeze([0.9, 0.87, 0.83, 0.78]),
});

export const ARM_BARS = Object.freeze({
  taperTolerance: 0.08, // Ratio points, as in Round 2.
  elbowToleranceDeg: 3, // FK recomputation vs the stated flexion.
  elbowPositionToleranceU: 0.03, // Elbow distance from shoulder vs upper length.
  forearmEndMaxOfUpper: 0.85, // Forearm end width over upper start width.
  handRatioRange: Object.freeze([1.2, 1.4]), // Hand width over limbW, R-A6.
  elbowMaxDeg: 145, // R-A1.
  pairMinDistanceU: 0.2, // Centreline distance between the two arms.
});

// The trunk in the profile plane, relative to the shoulder
// at the origin: behind the shoulder (negative x) and below
// it. The front edge sits 0.02 of U behind the shoulder so a
// hanging arm in front of the trunk edge never grades as
// inside. An engineering choice, recorded in refs/arms R-A7.
export const TRUNK_RECT_U = Object.freeze({ xMin: -0.6, xMax: -0.02, yMin: -0.05, yMax: 1.45 });

// Shoulder half separation for the front-plane pair, in U.
// The shoulders sit near the trunk edges (trunk width = U),
// inset by 0.05 of U. An engineering choice, R-A7.
export const SHOULDER_HALF_U = 0.45;

export const ARM_POSES = Object.freeze([
  Object.freeze({ id: "rest", shoulderDeg: 10, elbowDeg: 12, shoulderRange: Object.freeze([0, 20]), elbowRange: Object.freeze([0, 25]) }),
  Object.freeze({ id: "reach", shoulderDeg: 80, elbowDeg: 10, shoulderRange: Object.freeze([65, 95]), elbowRange: Object.freeze([0, 20]) }),
  Object.freeze({ id: "carry", shoulderDeg: 30, elbowDeg: 90, shoulderRange: Object.freeze([20, 40]), elbowRange: Object.freeze([80, 100]) }),
  Object.freeze({ id: "wave", shoulderDeg: 155, elbowDeg: 30, shoulderRange: Object.freeze([140, 170]), elbowRange: Object.freeze([15, 45]) }),
  Object.freeze({ id: "hold", shoulderDeg: 50, elbowDeg: 75, shoulderRange: Object.freeze([40, 60]), elbowRange: Object.freeze([65, 85]) }),
]);

// Segment lengths in px. Upper longer than the forearm,
// ratio 1.125 inside the confirmed band (R-A4).
export function armLengths(plan) {
  return { upperLen: r1(0.45 * plan.U), foreLen: r1(0.4 * plan.U) };
}

function point(from, angleFromDownDeg, len) {
  const rad = (angleFromDownDeg * Math.PI) / 180;
  return { x: r1(from.x + Math.sin(rad) * len), y: r1(from.y + Math.cos(rad) * len) };
}

function descriptor(plan, base) {
  const { upperLen, foreLen } = armLengths(plan);
  const shoulder = base.shoulder ?? { x: 0, y: 0 };
  const elbow = base.elbow ?? point(shoulder, base.shoulderDeg, upperLen);
  const hand = base.hand ?? point(elbow, base.shoulderDeg + base.elbowDeg, foreLen);
  const widthsAt = (profile) =>
    ARM_TAPER_PROFILE.samples.map((t, i) => ({ t: r3(t), width: r1(profile[i] * plan.limbW) }));
  const handW = base.handW ?? r1(1.3 * plan.limbW);
  return Object.freeze({
    kind: "armState",
    ...base,
    shoulder,
    elbow,
    hand,
    upperLen,
    foreLen,
    taper: Object.freeze({
      upper: Object.freeze(widthsAt(base.taperProfile?.upper ?? ARM_TAPER_PROFILE.upper)),
      fore: Object.freeze(widthsAt(base.taperProfile?.fore ?? ARM_TAPER_PROFILE.fore)),
    }),
    handW,
    handRatio: r3(handW / plan.limbW),
  });
}

// One pose of the right arm, profile plane, forward +x.
export function armPose(plan, poseId) {
  const pose = ARM_POSES.find((p) => p.id === poseId);
  if (!pose) {
    throw new Error(`ARM_POSE: unknown pose "${poseId}"; known poses: ${ARM_POSES.map((p) => p.id).join(", ")}`);
  }
  return descriptor(plan, {
    pose: pose.id,
    plane: "profile",
    side: "right",
    shoulderDeg: pose.shoulderDeg,
    elbowDeg: pose.elbowDeg,
    shoulderRange: pose.shoulderRange,
    elbowRange: pose.elbowRange,
  });
}

// All 5 poses, in table order.
export function allArmPoses(plan) {
  return ARM_POSES.map((p) => armPose(plan, p.id));
}

// The pair of arms in the front plane for one pose: shoulders
// offset by the half separation, angles measured outward
// from straight down per side, elbow flexion bending the
// forearm toward the midline (shoulder minus elbow in
// outward measure). Used for the arm against arm clash bar.
export function armPairFront(plan, poseId) {
  const pose = ARM_POSES.find((p) => p.id === poseId);
  if (!pose) {
    throw new Error(`ARM_POSE: unknown pose "${poseId}"; known poses: ${ARM_POSES.map((p) => p.id).join(", ")}`);
  }
  const { upperLen, foreLen } = armLengths(plan);
  const build = (sideSign, sideName, shoulderDeg, elbowDeg) => {
    const shoulder = { x: r1(sideSign * SHOULDER_HALF_U * plan.U), y: 0 };
    const elbow = {
      x: r1(shoulder.x + sideSign * Math.sin((shoulderDeg * Math.PI) / 180) * upperLen),
      y: r1(shoulder.y + Math.cos((shoulderDeg * Math.PI) / 180) * upperLen),
    };
    const foreAngle = shoulderDeg - elbowDeg;
    const hand = {
      x: r1(elbow.x + sideSign * Math.sin((foreAngle * Math.PI) / 180) * foreLen),
      y: r1(elbow.y + Math.cos((foreAngle * Math.PI) / 180) * foreLen),
    };
    return Object.freeze({
      kind: "armState", pose: pose.id, plane: "front", side: sideName,
      shoulderDeg, elbowDeg, shoulder, elbow, hand, upperLen, foreLen,
    });
  };
  return Object.freeze({
    pose: pose.id,
    left: build(-1, "left", pose.shoulderDeg, pose.elbowDeg),
    right: build(1, "right", pose.shoulderDeg, pose.elbowDeg),
  });
}

// All 5 front-plane pairs, in table order.
export function allArmPairsFront(plan) {
  return ARM_POSES.map((p) => armPairFront(plan, p.id));
}

// --- Planted defects. Each is a descriptor the checker must
// fail by name. ---

// A constant-width tube arm: the taper never falls.
export function straightTubeArm(plan) {
  const flat = Object.freeze([1.0, 1.0, 1.0, 1.0]);
  return descriptor(plan, {
    pose: "rest", plane: "profile", side: "right",
    shoulderDeg: 10, elbowDeg: 12,
    shoulderRange: Object.freeze([0, 20]), elbowRange: Object.freeze([0, 25]),
    taperProfile: { upper: flat, fore: flat },
  });
}

// An elbow placed off the upper arm segment.
export function displacedElbowArm(plan) {
  const good = armPose(plan, "reach");
  const elbow = { x: r1(good.elbow.x + 0.2 * plan.U), y: good.elbow.y };
  return descriptor(plan, {
    pose: "reach", plane: "profile", side: "right",
    shoulderDeg: good.shoulderDeg, elbowDeg: good.elbowDeg,
    shoulderRange: good.shoulderRange, elbowRange: good.elbowRange,
    elbow,
  });
}

// A hand shrunk against the arm.
export function smallHandArm(plan) {
  const good = armPose(plan, "hold");
  return descriptor(plan, {
    pose: "hold", plane: "profile", side: "right",
    shoulderDeg: good.shoulderDeg, elbowDeg: good.elbowDeg,
    shoulderRange: good.shoulderRange, elbowRange: good.elbowRange,
    handW: r1(0.9 * plan.limbW),
  });
}

// An arm swung back across the trunk.
export function trunkClashArm(plan) {
  return descriptor(plan, {
    pose: "custom", plane: "profile", side: "right",
    shoulderDeg: -30, elbowDeg: 10,
  });
}

// A front-plane pair with both arms adducted across the body
// so the forearms cross the midline and each other.
export function crossingArmsPair(plan) {
  const { upperLen, foreLen } = armLengths(plan);
  const build = (sideSign, sideName) => {
    const shoulderDeg = -40;
    const elbowDeg = 20;
    const shoulder = { x: r1(sideSign * SHOULDER_HALF_U * plan.U), y: 0 };
    const elbow = {
      x: r1(shoulder.x + sideSign * Math.sin((shoulderDeg * Math.PI) / 180) * upperLen),
      y: r1(shoulder.y + Math.cos((shoulderDeg * Math.PI) / 180) * upperLen),
    };
    const foreAngle = shoulderDeg - elbowDeg;
    const hand = {
      x: r1(elbow.x + sideSign * Math.sin((foreAngle * Math.PI) / 180) * foreLen),
      y: r1(elbow.y + Math.cos((foreAngle * Math.PI) / 180) * foreLen),
    };
    return Object.freeze({
      kind: "armState", pose: "custom", plane: "front", side: sideName,
      shoulderDeg, elbowDeg, shoulder, elbow, hand, upperLen, foreLen,
    });
  };
  return Object.freeze({ pose: "custom", left: build(-1, "left"), right: build(1, "right") });
}
