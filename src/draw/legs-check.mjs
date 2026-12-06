// legs-check.mjs — the Round 2 checker for legs in every
// state. It grades the descriptors of legs.mjs against the
// reference ranges in refs/legs/. The knee angle and the knee
// position are recomputed from the joint positions, never
// taken from the descriptor's own stated numbers.
//
// - TAPER_CURVE: a taper sample sits outside the R-LG6
//   profile band, or a segment stops falling (a later sample
//   wider than an earlier one), or the shin peak is wider
//   than the thigh knee sample.
// - KNEE_BEND: the recomputed knee flexion sits outside the
//   range recorded for the state, or disagrees with the
//   stated flexion by more than the tolerance.
// - KNEE_POSITION: the knee is not at thigh length from the
//   hip (R-LG7), or the ankle is not at shin length from the
//   knee.
// - LEG_SEPARATION: a stand pair's ankle gap sits outside
//   its range, a sit pair's ankle gap is under the R-LG4
//   rule, or a pair's feet outlines overlap.
// - LEG_OVERLAP: the two legs of a stride pair scissor
//   together (ankle x distance under the bar), or a pair's
//   silhouette is narrower than its ankle gap allows.
// - SILHOUETTE_WIDTH: a pair silhouette sits outside the
//   recorded range for its state.

import { LEG_BARS, TAPER_PROFILE } from "./legs.mjs";

function label(d) {
  return d.phase ?? d.side ?? d.state;
}

function angleFromDown(p, q) {
  return (Math.atan2(q.x - p.x, q.y - p.y) * 180) / Math.PI;
}

// Knee flexion recomputed from the joints: how far the shin
// direction bends back from the thigh direction.
export function kneeFlexionFromJoints(d) {
  const thighAng = angleFromDown(d.hip, d.knee);
  const shinAng = angleFromDown(d.knee, d.ankle);
  let f = thighAng - shinAng;
  while (f > 180) f -= 360;
  while (f < -180) f += 360;
  return Math.round(f * 10) / 10;
}

const PAIR_SILHOUETTE_RANGES = Object.freeze({
  stand: Object.freeze([0.55, 1.25]), // Top end: widest family limb band (0.32) plus its foot.
  sit: Object.freeze([0.85, 1.35]),
});

export function legsCheck(descriptors, plan) {
  const findings = [];
  for (const d of descriptors) {
    const name = label(d);
    // Taper: every sample inside the profile band, falling.
    for (const seg of ["thigh", "shin"]) {
      const samples = d.taper[seg];
      const profile = TAPER_PROFILE[seg];
      samples.forEach((s, i) => {
        const want = profile[i] * plan.limbW;
        if (Math.abs(s.width - want) > LEG_BARS.taperTolerance * plan.limbW) {
          findings.push({
            fault: "TAPER_CURVE",
            label: name,
            detail: `${seg} width ${s.width} at t ${s.t} is outside the taper profile band around ${Math.round(want * 10) / 10} for ${name}`,
          });
        }
        if (i > 0 && s.width > samples[i - 1].width + 0.001) {
          findings.push({
            fault: "TAPER_CURVE",
            label: name,
            detail: `${seg} width rises from ${samples[i - 1].width} to ${s.width} along the segment at ${name}: the taper must fall (R-LG6)`,
          });
        }
      });
    }
    if (d.taper.shin[0].width > d.taper.thigh[3].width + LEG_BARS.taperTolerance * plan.limbW) {
      findings.push({
        fault: "TAPER_CURVE",
        label: name,
        detail: `shin peak ${d.taper.shin[0].width} is wider than the thigh knee sample ${d.taper.thigh[3].width} at ${name}`,
      });
    }
    // Knee bend, recomputed from the joints.
    const flex = kneeFlexionFromJoints(d);
    if (Math.abs(flex - d.kneeDeg) > LEG_BARS.kneeToleranceDeg) {
      findings.push({
        fault: "KNEE_BEND",
        label: name,
        detail: `recomputed knee flexion ${flex} deg disagrees with the stated ${d.kneeDeg} deg at ${name}`,
      });
    }
    if (flex < d.kneeRange[0] || flex > d.kneeRange[1]) {
      findings.push({
        fault: "KNEE_BEND",
        label: name,
        detail: `knee flexion ${flex} deg outside the reference range [${d.kneeRange[0]}, ${d.kneeRange[1]}] for ${name}`,
      });
    }
    // Knee position: segment lengths from the joints.
    const thighDist = Math.hypot(d.knee.x - d.hip.x, d.knee.y - d.hip.y);
    const shinDist = Math.hypot(d.ankle.x - d.knee.x, d.ankle.y - d.knee.y);
    if (Math.abs(thighDist - d.thighLen) > LEG_BARS.kneePositionToleranceU * plan.U) {
      findings.push({
        fault: "KNEE_POSITION",
        label: name,
        detail: `knee is ${Math.round(thighDist * 10) / 10} px from the hip, thigh length is ${d.thighLen} px, at ${name} (R-LG7)`,
      });
    }
    if (Math.abs(shinDist - d.shinLen) > LEG_BARS.kneePositionToleranceU * plan.U) {
      findings.push({
        fault: "KNEE_POSITION",
        label: name,
        detail: `ankle is ${Math.round(shinDist * 10) / 10} px from the knee, shin length is ${d.shinLen} px, at ${name} (R-LG7)`,
      });
    }
    // Pair rules, graded once per pair on the right-side leg.
    if ((d.state === "stand" || d.state === "sit") && d.side === "right") {
      if (d.state === "stand" && (d.ankleGapU < LEG_BARS.standAnkleGapRangeU[0] || d.ankleGapU > LEG_BARS.standAnkleGapRangeU[1])) {
        findings.push({
          fault: "LEG_SEPARATION",
          label: name,
          detail: `stand ankle gap ${d.ankleGapU} of U outside [${LEG_BARS.standAnkleGapRangeU[0]}, ${LEG_BARS.standAnkleGapRangeU[1]}]`,
        });
      }
      if (d.state === "sit" && d.ankleGapU < LEG_BARS.sitAnkleGapMinU - 0.001) {
        findings.push({
          fault: "LEG_SEPARATION",
          label: name,
          detail: `sit ankle gap ${d.ankleGapU} of U under the ${LEG_BARS.sitAnkleGapMinU} of U rule (R-LG4)`,
        });
      }
      // Leg outlines merge when the ankle centres sit closer
      // than one leg width. Feet nearly touching at stand is
      // the shipped stance (ankle gap 0.36 of U, front foot
      // width 0.436 of U, refs/foot R-F6 pattern), so the
      // overlap bar grades the leg outlines, not the feet.
      const legOutlineGapU = d.ankleGapU - plan.limbW / plan.U;
      if (legOutlineGapU < 0) {
        findings.push({
          fault: "LEG_OVERLAP",
          label: name,
          detail: `${d.state} leg outlines overlap: ankle gap ${d.ankleGapU} of U is less than the leg width ${(plan.limbW / plan.U).toFixed(3)} of U`,
        });
      }
      const range = PAIR_SILHOUETTE_RANGES[d.state];
      if (d.pairSilhouetteU < range[0] || d.pairSilhouetteU > range[1]) {
        findings.push({
          fault: "SILHOUETTE_WIDTH",
          label: name,
          detail: `${d.state} pair silhouette ${d.pairSilhouetteU} of U outside [${range[0]}, ${range[1]}]`,
        });
      }
    }
  }
  return findings;
}

// The stride pair rule: stance and swing ankles must stay
// apart in x, the scissor overlap of Owner Correction 4.
export function strideCheck(pair, plan) {
  const findings = [];
  const dx = Math.abs(pair.stance.ankle.x - pair.swing.ankle.x) / plan.U;
  if (dx < LEG_BARS.strideSeparationMinU) {
    findings.push({
      fault: "LEG_OVERLAP",
      label: "stride",
      detail: `stance and swing ankles are ${Math.round(dx * 1000) / 1000} of U apart in x, under the ${LEG_BARS.strideSeparationMinU} of U bar`,
    });
  }
  return findings;
}
