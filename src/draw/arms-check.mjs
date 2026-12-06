// arms-check.mjs — the Round 4 checker for arms in every
// pose. It grades the descriptors of arms.mjs against the
// rules in refs/arms/. Angles, positions, and distances are
// recomputed from the drawn positions, never taken from a
// descriptor's own stated summary.
//
// - TAPER_CURVE: a segment width runs flat or sits outside
//   the profile tolerance, or the forearm end is wider than
//   0.85 of the upper arm start (R-A5).
// - ELBOW_BEND: the elbow flexion recomputed from the joint
//   positions differs from the stated flexion (R-A1, R-A3).
// - ELBOW_POSITION: the elbow does not sit at upper length
//   from the shoulder, or the hand not at forearm length
//   from the elbow (R-A4).
// - SHOULDER_RANGE: a named pose states a shoulder or elbow
//   angle outside its recorded range, or an elbow past the
//   145 degree maximum (R-A1, R-A2, R-A3).
// - HAND_ARM_RATIO: the hand width over the limb width sits
//   outside 1.2 to 1.4 in any pose (R-A6).
// - ARM_TRUNK_CLASH: a sampled point of the arm (past the
//   shoulder) lies inside the trunk rectangle (R-A7).
// - ARM_ARM_CLASH: the two arms of a front-plane pair come
//   closer than the minimum centreline distance (R-A7).

import { ARM_BARS, ARM_TAPER_PROFILE, TRUNK_RECT_U } from "./arms.mjs";

// Elbow flexion recomputed from the joints: the angle
// between the upper arm segment and the forearm segment.
export function elbowFlexionFromJoints(d) {
  const ux = d.elbow.x - d.shoulder.x;
  const uy = d.elbow.y - d.shoulder.y;
  const fx = d.hand.x - d.elbow.x;
  const fy = d.hand.y - d.elbow.y;
  const dot = ux * fx + uy * fy;
  const mag = Math.hypot(ux, uy) * Math.hypot(fx, fy);
  if (!mag) return 0;
  const cos = Math.min(1, Math.max(-1, dot / mag));
  return Math.round((Math.acos(cos) * 180) / Math.PI * 10) / 10;
}

function segmentDistance(p, a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  let t = lenSq ? ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq : 0;
  t = Math.min(1, Math.max(0, t));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

function segmentsDistance(a1, a2, b1, b2) {
  return Math.min(
    segmentDistance(a1, b1, b2),
    segmentDistance(a2, b1, b2),
    segmentDistance(b1, a1, a2),
    segmentDistance(b2, a1, a2),
  );
}

// Minimum centreline distance between two front-plane arms.
export function armPairDistance(pair) {
  const segs = (arm) => [
    [arm.shoulder, arm.elbow],
    [arm.elbow, arm.hand],
  ];
  let min = Infinity;
  for (const [a1, a2] of segs(pair.left)) {
    for (const [b1, b2] of segs(pair.right)) {
      min = Math.min(min, segmentsDistance(a1, a2, b1, b2));
    }
  }
  return Math.round(min * 10) / 10;
}

export function armsCheck(descriptors, plan) {
  const findings = [];
  const push = (fault, d, detail) => findings.push({ fault, label: d.pose, detail });
  for (const d of descriptors) {
    // Taper: falling inside tolerance, forearm end thin.
    for (const [segName, profile] of [["upper", ARM_TAPER_PROFILE.upper], ["fore", ARM_TAPER_PROFILE.fore]]) {
      const widths = d.taper[segName];
      for (let i = 0; i < widths.length; i++) {
        const ratio = widths[i].width / plan.limbW;
        if (Math.abs(ratio - profile[i]) > ARM_BARS.taperTolerance) {
          push("TAPER_CURVE", d, `${segName} width at t=${widths[i].t} is ${Math.round(ratio * 100) / 100} of limbW, the profile is ${profile[i]} (R-A5)`);
        }
        if (i > 0 && widths[i].width >= widths[i - 1].width) {
          push("TAPER_CURVE", d, `${segName} width runs flat or rises at t=${widths[i].t} (${widths[i - 1].width} to ${widths[i].width} px), the taper must fall (R-A5)`);
        }
      }
    }
    const foreEnd = d.taper.fore[d.taper.fore.length - 1].width;
    const upperStart = d.taper.upper[0].width;
    if (foreEnd > ARM_BARS.forearmEndMaxOfUpper * upperStart) {
      push("TAPER_CURVE", d, `forearm end is ${Math.round((foreEnd / upperStart) * 1000) / 1000} of the upper arm start, the bar is at most ${ARM_BARS.forearmEndMaxOfUpper} (R-A5)`);
    }
    // Elbow bend, recomputed from the joints.
    const flexion = elbowFlexionFromJoints(d);
    if (Math.abs(flexion - d.elbowDeg) > ARM_BARS.elbowToleranceDeg) {
      push("ELBOW_BEND", d, `elbow flexion recomputed from the joints is ${flexion} degrees, the descriptor states ${d.elbowDeg} (R-A1)`);
    }
    // Elbow and hand positions against the segment lengths.
    const elbowDist = Math.hypot(d.elbow.x - d.shoulder.x, d.elbow.y - d.shoulder.y);
    if (Math.abs(elbowDist - d.upperLen) > ARM_BARS.elbowPositionToleranceU * plan.U) {
      push("ELBOW_POSITION", d, `elbow sits ${Math.round(elbowDist * 10) / 10} px from the shoulder, the upper arm length is ${d.upperLen} px (R-A4)`);
    }
    const handDist = Math.hypot(d.hand.x - d.elbow.x, d.hand.y - d.elbow.y);
    if (Math.abs(handDist - d.foreLen) > ARM_BARS.elbowPositionToleranceU * plan.U) {
      push("ELBOW_POSITION", d, `hand sits ${Math.round(handDist * 10) / 10} px from the elbow, the forearm length is ${d.foreLen} px (R-A4)`);
    }
    // Named pose ranges and the global elbow maximum.
    if (d.shoulderRange && (d.shoulderDeg < d.shoulderRange[0] || d.shoulderDeg > d.shoulderRange[1])) {
      push("SHOULDER_RANGE", d, `${d.pose} shoulder angle ${d.shoulderDeg} is outside its range ${d.shoulderRange[0]} to ${d.shoulderRange[1]} (R-A2)`);
    }
    if (d.elbowRange && (d.elbowDeg < d.elbowRange[0] || d.elbowDeg > d.elbowRange[1])) {
      push("SHOULDER_RANGE", d, `${d.pose} elbow flexion ${d.elbowDeg} is outside its range ${d.elbowRange[0]} to ${d.elbowRange[1]} (R-A3)`);
    }
    if (d.elbowDeg > ARM_BARS.elbowMaxDeg) {
      push("SHOULDER_RANGE", d, `elbow flexion ${d.elbowDeg} passes the maximum ${ARM_BARS.elbowMaxDeg} (R-A1)`);
    }
    // Hand size held against the arm.
    const ratio = d.handW / plan.limbW;
    if (ratio < ARM_BARS.handRatioRange[0] || ratio > ARM_BARS.handRatioRange[1]) {
      push("HAND_ARM_RATIO", d, `hand width is ${Math.round(ratio * 1000) / 1000} of limbW, the bar is ${ARM_BARS.handRatioRange[0]} to ${ARM_BARS.handRatioRange[1]} in every pose (R-A6)`);
    }
    // Arm against trunk, profile plane only: sample both
    // segments past the shoulder and grade against the
    // trunk rectangle.
    if (d.plane === "profile") {
      const rect = {
        xMin: TRUNK_RECT_U.xMin * plan.U, xMax: TRUNK_RECT_U.xMax * plan.U,
        yMin: TRUNK_RECT_U.yMin * plan.U, yMax: TRUNK_RECT_U.yMax * plan.U,
      };
      let clashed = false;
      for (const [a, b] of [[d.shoulder, d.elbow], [d.elbow, d.hand]]) {
        for (let i = 1; i <= 10 && !clashed; i++) {
          const t = i / 10;
          const x = a.x + (b.x - a.x) * t;
          const y = a.y + (b.y - a.y) * t;
          if (x >= rect.xMin && x <= rect.xMax && y >= rect.yMin && y <= rect.yMax) {
            push("ARM_TRUNK_CLASH", d, `arm point at (${Math.round(x * 10) / 10}, ${Math.round(y * 10) / 10}) lies inside the trunk rectangle (R-A7)`);
            clashed = true;
          }
        }
      }
    }
  }
  return findings;
}

// Arm against arm for one front-plane pair.
export function armPairCheck(pair, plan) {
  const findings = [];
  const dist = armPairDistance(pair);
  if (dist < ARM_BARS.pairMinDistanceU * plan.U) {
    findings.push({
      fault: "ARM_ARM_CLASH",
      label: pair.pose,
      detail: `the two arms come within ${dist} px of each other, the bar is at least ${Math.round(ARM_BARS.pairMinDistanceU * plan.U * 10) / 10} px between centrelines (R-A7)`,
    });
  }
  return findings;
}
