// integration-real-check.mjs — the Round 5 rework checker
// (Owner Correction 6, Dec 6, 2026).
//
// It grades REAL renders: the layers and SVG that
// renderCharacter / renderFactoryCharacter actually produced.
// It never grades the Round 1 to 4 descriptors. Two families
// of findings:
//
// 1. Limb faults, read off the render layers. The leg and arm
//    records on the layers carry the renderer's own geometry
//    (hip, knee, ankle, foot polygon, sole, foot direction,
//    outline widths, paw bumps and toe lines). Those records
//    feed checkLimbs (the Correction 4 checker) directly, so
//    HOOK_FOOT, FOOT_SOLE, SIT_FOOT_MERGE, LIMB_TAPER, and
//    HAND_SHAPE grade the real characters with the owner's
//    bars unchanged. On top of that, knee and elbow bend are
//    recomputed here from the rendered joint points (never
//    self-reported), and paw toe counts are read from the paw
//    records the render emitted:
//    - KNEE_BEND: a sit leg bends at least 40 degrees at the
//      knee; a leg in any other pose bends at most 45.
//      Measured on the real renders Dec 6, 2026: sit 68.7 to
//      71.1 degrees, every other pose 0 to 0.1.
//    - ELBOW_BEND: every rendered elbow bends between 5 and
//      145 degrees (the Round 4 functional arc, refs/arms).
//      Measured: 15.1 to 66.7 across the 6 poses.
//    - TOE_COUNT: every rendered paw carries 4 bumps and at
//      least 2 toe lines (the render emits 4 and 3).
//
// 2. IDENTITY faults, one per missing identity element, per
//    pose. The bar: the render carries the character's face
//    marks (face layer with at least 7 marks: 11 front, 7
//    profile, per face.mjs), its ears (2 data-ear paths in the
//    SVG), its tail (tail layer present), its markings
//    elements where the spec has them (markings layer count
//    and data-marking elements in the SVG both equal to the
//    spec count), and its clothing element where the spec has
//    one (data-clothing in the SVG). Any missing element fails
//    with fault IDENTITY and the element named in the detail.

import { checkLimbs } from "./limb-check.mjs";
import { allRealRenders } from "./integration-real.mjs";

export const REAL_CHECK_BARS = Object.freeze({
  sitKneeBendMinDeg: 40,
  kneeBendMaxDeg: 45,
  elbowBendMinDeg: 5,
  elbowBendMaxDeg: 145,
  faceMarksMin: 7,
  pawBumps: 4,
  pawToeLinesMin: 2,
  earCount: 2,
});

const r1 = (n) => Math.round(n * 10) / 10;

function bendDeg(a, b, c) {
  const v1 = { x: a.x - b.x, y: a.y - b.y };
  const v2 = { x: c.x - b.x, y: c.y - b.y };
  const d = Math.hypot(v1.x, v1.y) * Math.hypot(v2.x, v2.y);
  if (!d) return 0;
  const cos = Math.max(-1, Math.min(1, (v1.x * v2.x + v1.y * v2.y) / d));
  return r1(180 - (Math.acos(cos) * 180) / Math.PI);
}

function layer(render, part) {
  return render.layers?.find((l) => l.part === part) ?? null;
}

function countIn(svg, needle) {
  return (svg?.match(new RegExp(needle, "g")) ?? []).length;
}

// Grade one real render. render is a renderRealPose result (or
// any { svg, layers } from the real pipeline), identity is the
// character's identity expectation from realCharacters().
export function checkRealRender(render, plan, identity) {
  const findings = [];
  const pose = render.pose;
  const push = (fault, detail) => findings.push({ fault, pose, character: identity.name, detail });

  const legsLayer = layer(render, "legs");
  const armsLayer = layer(render, "arms");
  const legs = legsLayer?.legs ?? [];
  const arms = armsLayer?.arms ?? [];

  // --- Limb grading on the render's own geometry records. ---
  const planted = legs.find((l) => l.planted);
  const limbInput = {
    U: plan.U,
    groundY: planted ? planted.footBottomY : legs[0]?.footBottomY ?? null,
    sit: pose === "sit",
    legs: legs.map((leg) => ({
      label: leg.side,
      planted: leg.planted,
      knee: leg.knee,
      ankle: leg.ankle,
      shape: {
        widths: leg.widths,
        footPolygon: leg.footPolygon,
        sole: leg.sole,
        footDirDeg: leg.footDirDeg,
        footPitchDeg: leg.footPitchDeg,
      },
    })),
    arms: arms.map((arm) => ({ label: arm.side, widths: arm.widths })),
    paws: arms.map((arm) => ({ label: arm.side, toeLines: arm.paw?.toeLines ?? 0 })),
  };
  for (const f of checkLimbs(limbInput).findings) {
    push(f.fault, `${f.label}: ${f.detail}`);
  }

  // Knee and elbow bend, recomputed from the rendered joints.
  for (const leg of legs) {
    const bend = bendDeg(leg.hip, leg.knee, leg.ankle);
    if (pose === "sit" && bend < REAL_CHECK_BARS.sitKneeBendMinDeg) {
      push("KNEE_BEND", `${leg.side} knee bends ${bend} deg in a sit, bar at least ${REAL_CHECK_BARS.sitKneeBendMinDeg}`);
    } else if (pose !== "sit" && bend > REAL_CHECK_BARS.kneeBendMaxDeg) {
      push("KNEE_BEND", `${leg.side} knee bends ${bend} deg in ${pose}, bar at most ${REAL_CHECK_BARS.kneeBendMaxDeg}`);
    }
  }
  for (const arm of arms) {
    const bend = bendDeg(arm.shoulder, arm.elbow, arm.hand);
    if (bend < REAL_CHECK_BARS.elbowBendMinDeg || bend > REAL_CHECK_BARS.elbowBendMaxDeg) {
      push("ELBOW_BEND", `${arm.side} elbow bends ${bend} deg, bar ${REAL_CHECK_BARS.elbowBendMinDeg} to ${REAL_CHECK_BARS.elbowBendMaxDeg}`);
    }
    const bumps = arm.paw?.bumps ?? 0;
    if (bumps !== REAL_CHECK_BARS.pawBumps) {
      push("TOE_COUNT", `${arm.side} paw carries ${bumps} bumps, bar ${REAL_CHECK_BARS.pawBumps}`);
    }
  }

  // --- Identity bar, per pose. ---
  const faceLayer = layer(render, "face");
  if (!faceLayer || !(faceLayer.count >= REAL_CHECK_BARS.faceMarksMin)) {
    push("IDENTITY", `face: face layer missing or carries ${faceLayer?.count ?? 0} marks, bar at least ${REAL_CHECK_BARS.faceMarksMin}`);
  }
  const ears = countIn(render.svg, "data-ear=");
  if (ears !== REAL_CHECK_BARS.earCount) {
    push("IDENTITY", `ears: ${ears} ear paths in the SVG, bar ${REAL_CHECK_BARS.earCount}`);
  }
  if (!layer(render, "tail")) {
    push("IDENTITY", "tail: no tail layer in the render");
  }
  if (identity.markings > 0) {
    const markingsLayer = layer(render, "markings");
    const inSvg = countIn(render.svg, "data-marking=");
    if (!markingsLayer || markingsLayer.count !== identity.markings || inSvg !== identity.markings) {
      push("IDENTITY", `markings: layer ${markingsLayer?.count ?? 0}, SVG ${inSvg}, spec ${identity.markings}`);
    }
  }
  if (identity.clothing) {
    if (!render.svg?.includes(`data-clothing="${identity.clothing}"`)) {
      push("IDENTITY", `clothing: no data-clothing="${identity.clothing}" element in the SVG`);
    }
  }

  return findings;
}

// Every pose of one character, findings concatenated.
export function checkRealCharacter(character, renders = null) {
  const list = renders ?? allRealRenders(character);
  return list.flatMap((r) => checkRealRender(r, character.plan, character.identity));
}
