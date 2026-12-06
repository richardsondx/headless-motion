// limb-check.mjs — the limb rework checker (Dec 6, 2026,
// Owner Correction 4, refs/limbs).
//
// It grades the descriptors the renderer actually produced:
// legPath return values (outline widths, foot polygon, sole
// segment, toe point, foot direction), the arm tube widths the
// render passed, and the paw records on the render layers (or
// counts parsed from the SVG). Named faults, fixed bars, the
// owner's bars:
//
// - HOOK_FOOT: a lifted foot whose toe points back against
//   travel (foot direction x component at or below 0), whose
//   foot direction is more than 45 degrees from the shin
//   direction (knee to ankle) extended, or which has no ankle
//   articulation at all (footPitchDeg null: the pre-rework
//   flare, whose recorded direction is 90 degrees, straight
//   down with no forward toe component).
// - FOOT_SOLE: a planted foot whose sole is more than 3
//   degrees off the ground line, or whose sole line sits more
//   than 1 px from the ground line (gap or penetration).
// - SIT_FOOT_MERGE: in a sit, the gap between the two foot
//   outlines is under 0.05 of U, or a sit sole is off the
//   ground line (angle or distance, same bars as FOOT_SOLE).
// - LIMB_TAPER: the shin outline width at the ankle is over
//   0.85 of the thigh outline width at the hip, or the forearm
//   outline width at the hand end is over 0.85 of the upper
//   arm outline width at the shoulder. Endpoint widths are the
//   measurement points for both limbs (hip vs ankle, shoulder
//   vs hand), the same points legPath and the arm tube define.
// - HAND_SHAPE (the DV-2 fault name, extended by the rework):
//   a rendered hand outside a grip scene with no paw, or a paw
//   carrying no toe lines. Grip scenes keep their own DV-2
//   grading in hand-check.mjs and do not come through here.

export const LIMB_CHECK_BARS = Object.freeze({
  hookTolDeg: 45,
  soleAngleTolDeg: 3,
  soleGapTolPx: 1,
  sitGapMinU: 0.05,
  taperMax: 0.85,
});

const r1 = (n) => Math.round(n * 10) / 10;
const r3 = (n) => Math.round(n * 1000) / 1000;

function angleDiff(a, b) {
  let d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
}

function shinDegOf(leg) {
  const dx = leg.ankle.x - leg.knee.x;
  const dy = leg.ankle.y - leg.knee.y;
  return r1((Math.atan2(dy, dx) * 180) / Math.PI);
}

// checkLimbs({ U, groundY, sit, legs, arms, paws })
// legs: [{ label, planted, knee, ankle, shape }] where shape is
// a legPath or legacyLegPath return value.
// arms: [{ label, widths }] with widths as passed to tubePath.
// paws: [{ label, toeLines }] one entry per rendered hand.
export function checkLimbs(input) {
  const findings = [];
  const bars = LIMB_CHECK_BARS;
  const measurements = { legs: {}, arms: {}, paws: {}, sitGapPx: null, sitGapU: null };

  for (const leg of input.legs ?? []) {
    const shape = leg.shape;
    const label = leg.label;
    const shinDeg = shinDegOf(leg);
    const m = {
      shinDeg,
      footDirDeg: shape.footDirDeg ?? null,
      footVsShinDeg: null,
      soleAngleDeg: shape.sole?.angleDeg ?? null,
      soleGapPx: null,
      shinRatio: null,
    };
    if (shape.widths) {
      m.shinRatio = r3(shape.widths.ankle / shape.widths.hip);
      if (m.shinRatio > bars.taperMax) {
        findings.push({ fault: "LIMB_TAPER", label, detail: `shin width at ankle ${shape.widths.ankle} is ${m.shinRatio} of thigh width at hip ${shape.widths.hip}, bar ${bars.taperMax}` });
      }
    }
    if (leg.planted) {
      if (input.groundY != null && shape.sole?.y != null) {
        m.soleGapPx = r1(Math.abs(shape.sole.y - input.groundY));
      }
      const angleBad = m.soleAngleDeg != null && Math.abs(m.soleAngleDeg) > bars.soleAngleTolDeg;
      const gapBad = m.soleGapPx != null && m.soleGapPx > bars.soleGapTolPx;
      if (angleBad || gapBad) {
        findings.push({ fault: "FOOT_SOLE", label, detail: `planted sole angle ${m.soleAngleDeg} deg (bar ${bars.soleAngleTolDeg}), sole gap ${m.soleGapPx} px (bar ${bars.soleGapTolPx})` });
      }
    } else {
      if (shape.footDirDeg == null || shape.footPitchDeg == null) {
        findings.push({ fault: "HOOK_FOOT", label, detail: "lifted foot has no ankle articulation (pre-rework flare)" });
      } else {
        m.footVsShinDeg = r1(angleDiff(shape.footDirDeg, shinDeg));
        const toeForward = Math.cos((shape.footDirDeg * Math.PI) / 180) > 0;
        if (!toeForward) {
          findings.push({ fault: "HOOK_FOOT", label, detail: `lifted toe points back against travel: foot direction ${shape.footDirDeg} deg has no forward component` });
        } else if (m.footVsShinDeg > bars.hookTolDeg) {
          findings.push({ fault: "HOOK_FOOT", label, detail: `foot direction ${shape.footDirDeg} deg is ${m.footVsShinDeg} deg from shin direction ${shinDeg} deg, bar ${bars.hookTolDeg}` });
        }
      }
    }
    measurements.legs[label] = m;
  }

  for (const arm of input.arms ?? []) {
    const [upper, , foreEnd] = arm.widths;
    const ratio = r3(foreEnd / upper);
    measurements.arms[arm.label] = { upperArmW: upper, forearmEndW: foreEnd, forearmRatio: ratio };
    if (ratio > bars.taperMax) {
      findings.push({ fault: "LIMB_TAPER", label: arm.label, detail: `forearm width at hand ${foreEnd} is ${ratio} of upper arm width at shoulder ${upper}, bar ${bars.taperMax}` });
    }
  }

  // Paw presence, graded through HAND_SHAPE. One paw record is
  // required per arm; a missing record is a missing paw.
  const pawByLabel = new Map((input.paws ?? []).map((p) => [p.label, p]));
  for (const arm of input.arms ?? []) {
    const paw = pawByLabel.get(arm.label);
    if (!paw) {
      findings.push({ fault: "HAND_SHAPE", label: arm.label, detail: "rendered hand has no paw (plain tube end)" });
      measurements.paws[arm.label] = { toeLines: 0 };
    } else {
      measurements.paws[arm.label] = { toeLines: paw.toeLines };
      if (!(paw.toeLines >= 1)) {
        findings.push({ fault: "HAND_SHAPE", label: arm.label, detail: "paw carries no toe lines" });
      }
    }
  }

  if (input.sit && input.legs?.length === 2) {
    const [a, b] = input.legs;
    const xs = (shape) => shape.footPolygon.map((pt) => pt.x);
    const aMax = Math.max(...xs(a.shape));
    const bMin = Math.min(...xs(b.shape));
    const gapPx = r1(bMin - aMax);
    measurements.sitGapPx = gapPx;
    measurements.sitGapU = r3(gapPx / input.U);
    if (gapPx < bars.sitGapMinU * input.U) {
      findings.push({ fault: "SIT_FOOT_MERGE", label: "sit", detail: `sit foot outline gap ${gapPx} px (${measurements.sitGapU} of U), bar ${bars.sitGapMinU} of U` });
    }
    for (const leg of input.legs) {
      const sole = leg.shape.sole;
      const angleBad = sole?.angleDeg != null && Math.abs(sole.angleDeg) > bars.soleAngleTolDeg;
      const gapBad = input.groundY != null && sole?.y != null && Math.abs(sole.y - input.groundY) > bars.soleGapTolPx;
      if (angleBad || gapBad) {
        findings.push({ fault: "SIT_FOOT_MERGE", label: leg.label, detail: `sit sole off the ground line: angle ${sole?.angleDeg} deg, sole y ${sole?.y}, ground line ${input.groundY}` });
      }
    }
  }

  return { ok: findings.length === 0, findings, measurements };
}

// Build the checker input from a rig result and a
// renderCharacter result, so the checker grades exactly what
// was rendered: leg shapes are rebuilt with the same call the
// render made (legPath is pure), arm widths and paw records
// come off the render layers, and paw counts are cross-checked
// against the SVG text when it is available.
export function limbSceneFromRender({ plan, posed, render, legPathFn, groundY, sit = false }) {
  const legs = ["left", "right"].map((side) => {
    const leg = posed.legs[side];
    return {
      label: side,
      planted: leg.planted,
      knee: leg.knee,
      ankle: leg.ankle,
      shape: legPathFn([leg.hip.x, leg.hip.y], [leg.knee.x, leg.knee.y], [leg.ankle.x, leg.ankle.y], leg.footBottomY, plan.limbW, plan.footW, {
        footPitchDeg: leg.footPitchDeg ?? 0,
        planted: leg.planted,
      }),
    };
  });
  const armsLayer = render.layers.find((l) => l.part === "arms");
  const arms = (armsLayer?.arms ?? []).map((arm) => ({ label: arm.side, widths: arm.widths ?? [plan.limbW, plan.limbW, plan.limbW] }));
  let paws = (armsLayer?.arms ?? []).map((arm) => ({ label: arm.side, toeLines: arm.paw?.toeLines ?? 0 }));
  if (render.svg) {
    const pawCount = (render.svg.match(/data-paw=/g) ?? []).length;
    const lineCount = (render.svg.match(/data-toe-line=/g) ?? []).length;
    if (pawCount === 0) paws = [];
    else if (paws.length) {
      // Distribute the SVG toe lines evenly: the render emits
      // the same count per paw, so this stays exact.
      const per = Math.floor(lineCount / Math.max(1, pawCount));
      paws = paws.map((p) => ({ ...p, toeLines: per }));
    }
  }
  return { U: plan.U, groundY, sit, legs, arms, paws };
}

export function checkLimbScene(sceneInput) {
  return checkLimbs(sceneInput);
}
