// foot.mjs — the DV-3 foot model.
//
// Before DV-3 a foot was the symmetric flare at the end of
// legPath (part.mjs): centred on the ankle x, with no heel end,
// no toe end, and no direction. This module is the foot part in
// the part vocabulary, built the way hand.mjs built the hand:
// descriptors first (ankle, heel, toe, axis, polygon), and a
// checker (foot-check.mjs) grades the descriptors against fixed
// bars. Render code can draw from these descriptors.
//
// Rules and their sources live in refs/foot/ (numbers only, no
// copied art). Summary:
// - R-F1: human foot length is about 0.28 of leg (femur plus
//   tibia) length. This does NOT transfer to this stylised
//   figure: 0.28 of the rig leg length is 22 px at U 128, while
//   the measured front foot width alone is 57 px (M22). The
//   model length is therefore an engineering choice (see
//   lengthPerFootWidth), and no checker bar rests on its exact
//   value: direction is graded on the axis angle, overlap on
//   the front-view width, ground contact on the bottom.
// - R-F2: along the foot length, the heel share is about a
//   quarter, the midfoot about a half, the toes about a
//   quarter; the ankle (malleoli) sits about 0.26 to 0.31 of
//   the length from the heel end. Model: ankleShare 0.30.
// - R-F3: human foot width is 0.38 to 0.39 of foot length.
//   Recorded as a reference proportion; the stylised paw's
//   front width is set by the B6 bar (1.54 of limb width),
//   not by this ratio, so no checker bar rests on it either.
// - R-F4: in a folded or cross-legged sit, each foot takes a
//   named place and rests somewhere readable; feet do not
//   merge into the legs or each other. Qualitative support
//   only: the exact ankle gap is an engineering choice
//   (R-F6), chosen larger than the foot width so the two
//   front-view feet cannot overlap.
// - R-F5: the foot long axis points along the direction of
//   travel, with a small outward angle (foot progression
//   angle: mean about 7 to 13 degrees, normal range roughly
//   -3 to +20). In profile the outward angle is out of the
//   screen plane, so the projected named yaw is the travel
//   direction. In front view the axis projects downward with
//   an outward splay: model splay 10 degrees (the Staheli
//   mean), per side.
// - R-F6: sit ankle gap between ankle centres at full fold.
//   ENGINEERING CHOICE with qualitative support (R-F4), like
//   R-H5 for the hand. The checker bar is overlap 0 outside
//   the join zone, not the gap value. Value history: 0.52 of
//   U until Dec 6, 2026; 0.60 of U from the limb rework
//   (Owner Correction 4, refs/limbs R-L4, the same R-F6
//   choice with a new reason): the widest factory foot is
//   about 0.50 of U wide, so 0.52 left only about 0.02 of U
//   between the rendered foot outlines, under the owner's
//   0.05 of U outline gap bar. At 0.60 that outline gap is
//   about 0.10 of U.

const r1 = (n) => Math.round(n * 10) / 10;

export const FOOT_RULES = Object.freeze({
  lengthPerFootWidth: 1.0, // Engineering choice, see R-F1.
  ankleShare: 0.3, // R-F2: ankle sits 0.30 of the length from the heel end.
  heelShare: 0.25, // R-F2: heel quarter, midfoot half, toes quarter.
  widthPerLengthRef: 0.38, // R-F3: reference only, no bar rests on it.
  frontSplayDeg: 10, // R-F5: front-view outward splay, the Staheli mean.
  sitAnkleGapU: 0.6, // R-F6 as restated by refs/limbs R-L4: ankle-centre gap at full fold, in units of U.
  joinZonePx: 6, // DV-3 amendment: the ankle join zone for the sit fixture.
});

// The named foot yaw (degrees, screen plane, 0 = +x, 90 = +y
// down) for a view and side. side is -1 for left, +1 for right.
// travelDeg is the direction of travel in the screen plane.
export function footYawFor({ view = "front", side = 1, travelDeg = 0 } = {}) {
  if (view === "profile") return travelDeg;
  if (view === "three-quarter") return r1(45 - side * FOOT_RULES.frontSplayDeg * 0.5);
  // Front: the axis projects downward, splayed outward per side.
  return r1(90 - side * FOOT_RULES.frontSplayDeg);
}

// A foot at an ankle point. opts:
// - view: "front" (default), "three-quarter", or "profile".
// - yawDeg: the foot axis direction; defaults to footYawFor.
// - footBottomY: the flat bottom of the foot; defaults to the
//   rig ankle-to-bottom distance, 0.102 of U below the ankle.
// - planted: whether the foot is a planted (ground) foot.
// - side: -1 left, +1 right, or the strings "left"/"right".
export function footAt(plan, ankle, opts = {}) {
  const side = opts.side === "left" ? -1 : opts.side === "right" ? 1 : (opts.side ?? 1);
  const view = opts.view ?? "front";
  const yawDeg = opts.yawDeg ?? footYawFor({ view, side, travelDeg: opts.travelDeg ?? 0 });
  // The ankle-to-bottom drop is 0.102 of U in the rig. A folded
  // (sit) ankle sits below the standing foot bottom line, so a
  // non-positive drop falls back to the same 0.102 of U: the
  // folded foot still points from its ankle toward its toe.
  const givenBottom = opts.footBottomY ?? r1(ankle.y + 0.102 * plan.U);
  const drop = givenBottom - ankle.y > 2 ? r1(givenBottom - ankle.y) : r1(0.102 * plan.U);
  const footBottomY = r1(ankle.y + drop);
  const thickness = drop;
  const length = r1(plan.footW * FOOT_RULES.lengthPerFootWidth);
  const width = plan.footW;
  const rad = (yawDeg * Math.PI) / 180;
  const ux = Math.cos(rad);
  const uy = Math.sin(rad);
  const nx = -uy;
  const ny = ux;
  let heel;
  let toe;
  let polygon;
  if (view === "profile") {
    // Full length in the screen plane. Heel and toe sit at the
    // middle of the foot thickness; the bottom stays flat.
    const midY = r1(footBottomY - thickness / 2);
    heel = { x: r1(ankle.x - ux * length * FOOT_RULES.ankleShare), y: r1(midY - uy * length * FOOT_RULES.ankleShare) };
    toe = { x: r1(ankle.x + ux * length * (1 - FOOT_RULES.ankleShare)), y: r1(midY + uy * length * (1 - FOOT_RULES.ankleShare)) };
    polygon = [
      { x: r1(heel.x + nx * (thickness / 2)), y: r1(heel.y + ny * (thickness / 2)) },
      { x: r1(toe.x + nx * (thickness / 2)), y: r1(toe.y + ny * (thickness / 2)) },
      { x: r1(toe.x - nx * (thickness / 2)), y: r1(toe.y - ny * (thickness / 2)) },
      { x: r1(heel.x - nx * (thickness / 2)), y: r1(heel.y - ny * (thickness / 2)) },
    ];
  } else {
    // Front and three-quarter: the length points out of the
    // screen plane, so the projected heel-to-toe distance is
    // the ankle-to-bottom drop divided by the axis tilt.
    heel = { x: r1(ankle.x), y: r1(ankle.y) };
    const proj = thickness / Math.max(0.3, Math.abs(uy));
    toe = { x: r1(ankle.x + ux * proj), y: r1(footBottomY) };
    polygon = [
      { x: r1(heel.x + nx * (width / 2)), y: r1(heel.y + ny * (width / 2)) },
      { x: r1(toe.x + nx * (width / 2)), y: r1(toe.y + ny * (width / 2)) },
      { x: r1(toe.x - nx * (width / 2)), y: r1(toe.y - ny * (width / 2)) },
      { x: r1(heel.x - nx * (width / 2)), y: r1(heel.y - ny * (width / 2)) },
    ];
  }
  return {
    kind: "foot",
    side: side < 0 ? "left" : "right",
    view,
    ankle: { x: r1(ankle.x), y: r1(ankle.y) },
    heel,
    toe,
    yawDeg,
    namedYawDeg: yawDeg,
    length,
    width,
    limbW: plan.limbW,
    thickness,
    bottomY: r1(footBottomY),
    planted: opts.planted ?? false,
    polygon,
  };
}

// The pre-DV-3 foot: the symmetric flare of legPath, centred on
// the ankle x. No heel, no toe, no axis: heel and toe both sit
// on the ankle point, so the direction check fails it by name.
// Fixture F-LEGS-SIT grades this representation, with the old
// converging sit ankles, to prove the checker fails before.
export function legacyFoot(plan, ankle, opts = {}) {
  const footBottomY = opts.footBottomY ?? r1(ankle.y + 0.102 * plan.U);
  const width = plan.footW;
  return {
    kind: "legacyFoot",
    side: opts.side ?? "plain",
    view: "front",
    ankle: { x: r1(ankle.x), y: r1(ankle.y) },
    heel: { x: r1(ankle.x), y: r1(ankle.y) },
    toe: { x: r1(ankle.x), y: r1(ankle.y) },
    yawDeg: null,
    namedYawDeg: null,
    length: 0,
    width,
    limbW: plan.limbW,
    thickness: r1(footBottomY - ankle.y),
    bottomY: r1(footBottomY),
    planted: opts.planted ?? false,
    polygon: [
      { x: r1(ankle.x - width / 2), y: r1(ankle.y) },
      { x: r1(ankle.x + width / 2), y: r1(ankle.y) },
      { x: r1(ankle.x + width / 2), y: r1(footBottomY) },
      { x: r1(ankle.x - width / 2), y: r1(footBottomY) },
    ],
  };
}

// SVG for one foot descriptor: the polygon outline, plus a
// heel-to-toe axis line when the foot has an axis.
export function footSVGParts(foot, palette) {
  const pts = foot.polygon.map((p) => `${p.x},${p.y}`).join(" ");
  const outline = `<polygon points="${pts}" fill="${palette.orange}" stroke="${palette.outline}" stroke-width="3"/>`;
  const axis =
    foot.yawDeg == null
      ? ""
      : `<line x1="${foot.heel.x}" y1="${foot.heel.y}" x2="${foot.toe.x}" y2="${foot.toe.y}" stroke="${palette.outline}" stroke-width="2" stroke-dasharray="4 3"/>` +
        `<circle cx="${foot.heel.x}" cy="${foot.heel.y}" r="3.5" fill="${palette.outline}"/>` +
        `<circle cx="${foot.toe.x}" cy="${foot.toe.y}" r="3.5" fill="${palette.nose}"/>`;
  return { outline, farParts: "", nearParts: axis };
}
