// part.mjs — tool 2 of the Milo toolkit.
//
// One call per part: build a closed path for one body part or prop,
// sized by body_plan, shaped by view. No strokes are painted here.
// Render owns paint order and outline. Every shape comes from a small
// fixed vocabulary, so the right shape is the only shape available.
//
// Sources: M39-M45, M59, M62-M65, M75, probes B1, B2, B6, B7.
// Closes B2 (head turn), B6 (capsule plus foot), B7 (tail S-curve).
// Props trace to M63-M65 and M68-M75.
//
// Curve fit: circles and ellipses are drawn as fitted bezier curves
// whose control points come from the measured radii and widths only.
// The head, trunk, and belly keep their measured extents, so the
// measured numbers hold. Two curves could not be fitted from the
// measurements alone, and stay circles: the trunk side straightness
// ("sides nearly straight", spec part 3) has no measured number, and
// the head cheek fullness has none either. Sampling the PNG outline
// to extract a path would be tracing, so it is never done. If a later
// measurement gives the side straightness, the trunk fit changes then.

const r1 = (n) => Math.round(n * 10) / 10;

// Layout, in units of U, relative to the figure origin: the ground
// line centre under the trunk centre. x right, y down. Numbers are the
// spec front-pose coordinates divided by 128. At U 128 they reproduce
// the sheet exactly.
export const LAYOUT = Object.freeze({
  groundLine: { x0: -1.055, x1: 0.914, y: 0 }, // M87: x 65 to 317, y 584 to 588.
  // Trunk centre. The trunk ends at the hips (figure y -86), not at
  // the ankles: on the model sheet the trunk ends at the hip split
  // (panel y 500, figure -85) and the legs show below it. A trunk
  // centred lower covers the legs, so every pose reads as the same
  // standing front figure. The drawn bottom is drawnCy plus half
  // the drawn height, which lands at -86 with this centre.
  trunk: { cx: 0, cy: -1.432, w: 1, h: 1.52 }, // M8, M10; bottom at the hips.
  belly: { cx: -0.004, cy: -1.137, w: 0.72, h: 0.88 }, // M12, M13.
  head: { cx: -0.023, cy: -2.469, w: 1.7, h: 1.6875 }, // M4, M6.
  earLeft: { baseX: -0.68, baseY: -3.17, tipX: -0.66, tipY: -3.54, w: 0.32 }, // M16, M18.
  earRight: { baseX: 0.527, baseY: -3.17, tipX: 0.55, tipY: -3.59, w: 0.375 }, // M17, M18.
  legLeft: { x: -0.281 }, // M20: left leg x 146 to 182.
  legRight: { x: 0.262 }, // M20: right leg x 216 to 251.
  hipY: -0.672, // M21: hip split y 500.
  ankleY: -0.055, // M21: fill bottom y 579.
  footBottomY: 0.047, // M89: dark foot bottom y 591 to 593.
  shoulderLeft: { x: -0.469, y: -1.844 }, // M24: shoulder y 350.
  shoulderRight: { x: 0.469, y: -1.844 },
  tailBase: { x: -0.469, y: -0.711 }, // M26: trunk left edge at y 495.
});

// Head width by turn. Turn 0 is front, 0.5 three-quarter, 1 profile.
// Measured widths at U 128: 217, 182, 169 (M39-M41). Piecewise linear
// between them, so a turn halfway between front and three-quarter
// reads halfway between. Height stays 216 in every view (probe B2).
export function headTurnWidth(plan, turn) {
  if (typeof turn !== "number" || turn < 0 || turn > 1) {
    throw new Error(`PART: head turn must be 0 to 1, got ${turn}`);
  }
  const U = plan.U;
  const w0 = 1.7 * U; // 217 at U 128.
  const w05 = 1.4219 * U; // 182 at U 128.
  const w1 = 1.3203 * U; // 169 at U 128.
  if (turn <= 0.5) return r1(w0 + (w05 - w0) * (turn / 0.5));
  return r1(w05 + (w1 - w05) * ((turn - 0.5) / 0.5));
}

// Far eye radius by turn. Front both eyes 6 px, three-quarter far eye
// 4 px, profile far eye hidden (probe B2). Near eye stays 6 px.
export function farEyeRadius(plan, turn) {
  if (turn >= 0.9) return 0;
  if (turn <= 0.1) return r1(0.047 * plan.U);
  return r1(0.031 * plan.U);
}

// View name from a turn value, so the head shape never disagrees
// with the pose. The rig passes the turn; part names the view.
export function viewFromTurn(turn) {
  if (turn < 0.25) return "front";
  if (turn < 0.75) return "three-quarter";
  return "profile";
}

function ellipsePath(cx, cy, rx, ry) {
  return bezierEllipsePath(cx, cy, rx, ry);
}

// Curve fit: an ellipse drawn as four cubic beziers, with control
// points computed from the measured radii (kappa 0.5523). The
// extents are exactly the measured width and height, so every number
// the spec measures still holds. No pixel was sampled to place a
// control point: the control points come from the radii alone.
export function bezierEllipsePath(cx, cy, rx, ry) {
  const k = 0.5522847498;
  const kx = r1(rx * k);
  const ky = r1(ry * k);
  const x0 = r1(cx - rx);
  const x1 = r1(cx + rx);
  const y0 = r1(cy - ry);
  const y1 = r1(cy + ry);
  return (
    `M ${r1(cx)},${y0}` +
    ` C ${r1(cx + kx)},${y0} ${x1},${r1(cy - ky)} ${x1},${r1(cy)}` +
    ` C ${x1},${r1(cy + ky)} ${r1(cx + kx)},${y1} ${r1(cx)},${y1}` +
    ` C ${r1(cx - kx)},${y1} ${x0},${r1(cy + ky)} ${x0},${r1(cy)}` +
    ` C ${x0},${r1(cy - ky)} ${r1(cx - kx)},${y0} ${r1(cx)},${y0} Z`
  );
}

// Curve fit: a smooth closed path through anchor points, Catmull-Rom
// to cubic beziers. The anchors come from measurements only. Used
// for the profile head, where the snout bump is part of the outline
// instead of a separate overlapping circle (probe B2).
export function smoothClosedPath(pts) {
  const p = pts.map(([x, y]) => [r1(x), r1(y)]);
  const n = p.length;
  const get = (i) => p[((i % n) + n) % n];
  let d = `M ${p[0][0]},${p[0][1]}`;
  for (let s = 0; s < n; s++) {
    const p0 = get(s - 1);
    const p1 = get(s);
    const p2 = get(s + 1);
    const p3 = get(s + 2);
    d += ` C ${r1(p1[0] + (p2[0] - p0[0]) / 6)},${r1(p1[1] + (p2[1] - p0[1]) / 6)} ${r1(p2[0] - (p3[0] - p1[0]) / 6)},${r1(p2[1] - (p3[1] - p1[1]) / 6)} ${p2[0]},${p2[1]}`;
  }
  return d + " Z";
}

function scaleLayout(box, U) {
  const out = {};
  for (const [k, v] of Object.entries(box)) out[k] = typeof v === "number" ? v * U : v;
  return out;
}

// Ground line: one straight grey rect, drawn before the feet (M87-M88).
export function groundLinePath(plan) {
  const g = scaleLayout(LAYOUT.groundLine, plan.U);
  const t = plan.groundThick / 2;
  return {
    d:
      `M ${r1(g.x0)},${r1(-t)} L ${r1(g.x1)},${r1(-t)}` +
      ` L ${r1(g.x1)},${r1(t)} L ${r1(g.x0)},${r1(t)} Z`,
    kind: "groundLine",
  };
}

// Trunk: one tall oval, 1.52 times as tall as wide (M8, M10, M60).
// The measured height 194 is belly top to feet: the trunk top is
// hidden behind the head, so the drawn trunk extends 0.125U above
// the measured top, and the visible height stays 194.
// bodyTurn foreshortens the width: 1 front, 0.65 three-quarter,
// 0.32 profile, from the measured belly widths M39-M41 (92, 60, 29).
export function trunkPath(plan, bodyTurn = 0) {
  const t = scaleLayout(LAYOUT.trunk, plan.U);
  const foreshorten = bodyTurn <= 0.5 ? 1 - 0.7 * bodyTurn : 0.65 - 0.66 * (bodyTurn - 0.5);
  const w = plan.trunkW * foreshorten;
  const extendTop = 0.125 * plan.U;
  const drawnH = plan.trunkH + extendTop;
  const drawnCy = t.cy - extendTop / 2;
  return {
    d: ellipsePath(t.cx, drawnCy, w / 2, drawnH / 2),
    kind: "trunk",
    cx: t.cx,
    cy: r1(drawnCy),
    w: r1(w),
    h: r1(drawnH),
    visibleH: plan.trunkH,
    visibleTopY: r1(t.cy - plan.trunkH / 2),
    foreshorten: r1(foreshorten * 1000) / 1000,
  };
}

// Belly: one upright cream oval, no stroke of its own (M12-M15, M75).
// It foreshortens with the trunk turn, never by changing shape.
export function bellyPath(plan, bodyTurn = 0) {
  const b = scaleLayout(LAYOUT.belly, plan.U);
  const foreshorten = bodyTurn <= 0.5 ? 1 - 0.7 * bodyTurn : 0.65 - 0.66 * (bodyTurn - 0.5);
  const w = plan.bellyW * foreshorten;
  return {
    d: ellipsePath(b.cx, b.cy, w / 2, plan.bellyH / 2),
    kind: "belly",
    cx: b.cx,
    cy: b.cy,
    w: r1(w),
    h: plan.bellyH,
    noStroke: true,
  };
}

// Head: near circle in front, ellipse by turn, snout bump in profile.
// Never one head shape across views (spec part 7, probe B2).
// Curve fit: the profile head is one bezier outline through measured
// anchors, with the snout bump built into the outline instead of a
// separate overlapping circle. Anchors, in units of U, from M41
// (profile width 169 at the eye row) and probe B2 (bump r 16 at
// +78, +38 rel the head centre). At the eye row the outline sits at
// x +0.67U, so the eye-row width reads 169 px at U 128.
// What the measurements do not support stays a circle: the front
// head is a near circle (M7 ratio 1.00), and no measurement gives the
// cheek fullness, so the front and three-quarter heads stay bezier
// ellipses with the measured extents.
const PROFILE_HEAD_ANCHORS = Object.freeze([
  [0, -0.844],
  [0.484, -0.688],
  [0.656, -0.234],
  [0.672, -0.039],
  [0.719, 0.062],
  [0.734, 0.297],
  [0.672, 0.508],
  [0.43, 0.742],
  [0, 0.844],
  [-0.43, 0.742],
  [-0.656, 0.312],
  [-0.656, -0.312],
  [-0.484, -0.688],
]);

export function headPath(plan, turn = 0) {
  const h = scaleLayout(LAYOUT.head, plan.U);
  const w = headTurnWidth(plan, turn);
  const view = viewFromTurn(turn);
  if (view === "profile") {
    const pts = PROFILE_HEAD_ANCHORS.map(([ax, ay]) => [h.cx + ax * plan.U, h.cy + ay * plan.U]);
    return [{ d: smoothClosedPath(pts), kind: "head", cx: h.cx, cy: h.cy, w, h: plan.headH, view }];
  }
  return [
    { d: bezierEllipsePath(h.cx, h.cy, w / 2, plan.headH / 2), kind: "head", cx: h.cx, cy: h.cy, w, h: plan.headH, view },
  ];
}

// DV-5 ear turn model (Dec 5, 2026), shared by part.mjs (ear
// paths) and face.mjs (ear descriptors) so the two cannot drift.
// This module owns it because face.mjs already imports from
// part.mjs, and part.mjs must not import face.mjs (cycle). The
// turned outline width comes from headTurnWidth above, which
// computes the same widths as face.mjs turnedWidthFrac.
//
// Front offsets, relative to the head centre, in fractions of
// head width H (H = 1.7U): near (side -1) base -0.657U, far
// (side +1) base +0.55U, from LAYOUT earLeft/earRight minus
// LAYOUT head cx. Front ear heights: near 0.37U, far 0.42U
// (baseY -3.17U to tipY -3.54U / -3.59U, M16-M18), in H units.
//
// Migration formula (stated, DV-5): each base offset moves
// linearly with turn from its front offset to a profile offset,
//   offsetH(turn) = frontOffsetH * (1 - turn) + profileOffsetH * turn
// with profile offsets near -0.06H and far 0H, so at profile
// (turn >= 0.95) both bases sit at or behind head centre + 0.02H
// (refs/face EXT-1, EXT-5, EXT-6, EXT-11 to EXT-13). The near ear
// migrates toward the facing side; the far ear migrates toward
// and behind the centre. Per 0.05 sample the largest base move
// is about 0.017H, under the 0.05H continuity bar.
//
// Foreshortening: near ear width and height scales stay 1. Far
// ear height scale is the band earFarScale, 1 - 0.3 * turn. Far
// ear width scale is max(0.55, 1 - 0.6 * turn): width-only
// foreshortening past the height scale, the same pattern as the
// far eye (width scale 1 - 0.55 * turn, height unscaled).
//
// Absolute size (fix, Dec 5, 2026): the legacy front far ear is
// wider and taller than the near ear (width 0.375U over 0.32U,
// height 0.42U over 0.37U, M17 over M16), so scaling each ear
// from its own front size leaves the DRAWN far ear bigger than
// the near ear at small turns, scales notwithstanding. For
// turn above 0 the far ear's absolute width and height are
// therefore defined from the NEAR ear's front dimensions times
// the scales: farWidth = nearFrontWidth * farWidthScale and
// farHeight = nearFrontHeight * earFarScale, so the far ear is
// strictly smaller than the near ear in the drawing itself at
// every turn above 0. The near ear keeps its own front
// dimensions. Turn 0 keeps the legacy front dimensions per ear.
export const EAR_TURN_MODEL = Object.freeze([
  Object.freeze({ side: -1, frontOffsetH: -0.657 / 1.7, profileOffsetH: -0.06, frontHeightH: 0.37 / 1.7, frontWidthU: 0.32 }),
  Object.freeze({ side: 1, frontOffsetH: 0.55 / 1.7, profileOffsetH: 0, frontHeightH: 0.42 / 1.7, frontWidthU: 0.375 }),
]);

export function earTurnParams(turn) {
  if (typeof turn !== "number" || !Number.isFinite(turn) || turn < 0 || turn > 1) {
    throw new Error(`PART: ear turn must be a finite number in 0..1, got ${turn}`);
  }
  const near = EAR_TURN_MODEL.find((m) => m.side === -1);
  return EAR_TURN_MODEL.map((m) => {
    const far = m.side === 1;
    const heightScale = far ? Math.round((1 - 0.3 * turn) * 1000) / 1000 : 1;
    const widthScale = far ? Math.round(Math.max(0.55, 1 - 0.6 * turn) * 1000) / 1000 : 1;
    // For turn above 0 the far ear's effective front size is the
    // NEAR ear's front size (see the absolute size note above);
    // at turn 0 each ear keeps its own legacy front size.
    const fromNear = far && turn > 0;
    return {
      side: m.side,
      offsetH: m.frontOffsetH * (1 - turn) + m.profileOffsetH * turn,
      frontHeightH: fromNear ? near.frontHeightH : m.frontHeightH,
      frontWidthU: fromNear ? near.frontWidthU : m.frontWidthU,
      widthScale,
      heightScale,
      scale: heightScale,
    };
  });
}

// Ear base point on the turned head outline ellipse, and the tip
// past it. Centre (hx, hy), radii (rx, ry), all in the caller's
// units. The base centre sits ON the ellipse: baseY is the top
// half of the ellipse at baseX. The tip lies outward from the
// head centre through the base point, at the front ear height
// times the height scale, tilted outward by side (0.1 of the
// length sideways), the same slight outward lean the sheet ears
// have (M16-M18).
export function earBaseTip(hx, hy, rx, ry, param, H) {
  const baseX = hx + param.offsetH * H;
  const frac = Math.min(1, Math.max(-1, (baseX - hx) / rx));
  const baseY = hy - ry * Math.sqrt(Math.max(0, 1 - frac * frac));
  const dx = baseX - hx;
  const dy = baseY - hy;
  const dist = Math.hypot(dx, dy) || 1;
  const len = param.frontHeightH * H * param.heightScale;
  const tipX = baseX + (dx / dist) * len + param.side * 0.1 * len;
  const tipY = baseY + (dy / dist) * len;
  return { baseX, baseY, tipX, tipY };
}

// One ear: curved triangle with a rounded tip, tilted outward.
// The right ear is 1.17 times the left by default (M17 over M16),
// and exact mirroring is forbidden. Ears are part of the head
// outline: one continuous line runs around ears and head (M74).
// DV-5: earPaths(plan, turn). Turn 0 (or omitted) returns exactly
// the legacy front layout below, byte-identical. Turn above 0
// builds both ears from earTurnParams / earBaseTip: the bases
// migrate toward the centre on the turned outline ellipse and
// the far ear foreshortens in width and height.
export function earPaths(plan, turn = 0) {
  if (typeof turn !== "number" || !Number.isFinite(turn) || turn < 0 || turn > 1) {
    throw new Error(`PART: ear turn must be a finite number in 0..1, got ${turn}`);
  }
  // DV-6: the family ear shape. "round" (the heavy family) draws
  // a wider, shorter ear: width times 1.3, tip pulled 25 percent
  // toward the base. "triangle" (milo, and any plan with no
  // earShape field) takes the exact legacy path below, so milo
  // renders stay byte-identical.
  const roundEar = plan.earShape === "round";
  if (turn > 0) {
    const U = plan.U;
    const h = scaleLayout(LAYOUT.head, U);
    const H = plan.headW;
    const rx = headTurnWidth(plan, turn) / 2;
    const ry = (H * (1.6875 / 1.7)) / 2;
    const out = [];
    for (const param of earTurnParams(turn)) {
      const base = earBaseTip(h.cx, h.cy, rx, ry, param, H);
      // Absolute width from the effective front width: for the
      // far ear above turn 0 that is the near ear's front width
      // times the far width scale (see earTurnParams).
      const w = param.frontWidthU * U * param.widthScale * (roundEar ? 1.3 : 1);
      // Drawn ear height: the effective front height times the
      // height scale, the same length earBaseTip gives the tip.
      const drawnH = param.frontHeightH * H * param.heightScale * (roundEar ? 0.75 : 1);
      const hw = w / 2;
      const baseX = base.baseX;
      const baseY = base.baseY;
      const tipX = roundEar ? baseX + (base.tipX - baseX) * 0.75 : base.tipX;
      const tipY = roundEar ? baseY + (base.tipY - baseY) * 0.75 : base.tipY;
      const d =
        `M ${r1(baseX - hw)},${r1(baseY)}` +
        ` Q ${r1(baseX - hw * 0.9)},${r1(baseY - (baseY - tipY) * 0.55)} ${r1(tipX)},${r1(tipY)}` +
        ` Q ${r1(baseX + hw * 0.95)},${r1(baseY - (baseY - tipY) * 0.5)} ${r1(baseX + hw)},${r1(baseY)}` +
        ` Q ${r1(baseX)},${r1(baseY + (baseY - tipY) * 0.28)} ${r1(baseX - hw)},${r1(baseY)} Z`;
      out.push({
        d,
        kind: param.side < 0 ? "earLeft" : "earRight",
        cx: r1(baseX),
        cy: r1(baseY),
        w: r1(w),
        // Turn above 0 only: the drawn height, so a checker can
        // grade the drawn area. The legacy turn-0 path below adds
        // no field, keeping its output byte-identical.
        h: r1(drawnH),
        side: param.side,
        baseX: r1(baseX),
        baseY: r1(baseY),
        tipX: r1(tipX),
        tipY: r1(tipY),
        widthScale: param.widthScale,
        heightScale: param.heightScale,
      });
    }
    return out;
  }
  const out = [];
  for (const [key, side] of [
    ["earLeft", -1],
    ["earRight", 1],
  ]) {
    // scaleLayout already multiplies every number by U: use the
    // scaled values directly, never multiply again.
    const e = scaleLayout(LAYOUT[key], plan.U);
    const w = roundEar ? e.w * 1.3 : e.w;
    const baseY = e.baseY;
    const hw = w / 2;
    const baseX = e.baseX;
    const tipX = roundEar ? baseX + (e.tipX - baseX) * 0.75 : e.tipX;
    const tipY = roundEar ? baseY + (e.tipY - baseY) * 0.75 : e.tipY;
    // Curved triangle: base left, tip, base right, curved base back.
    // Tip leans outward a little, like the sheet ears.
    const d =
      `M ${r1(baseX - hw)},${r1(baseY)}` +
      ` Q ${r1(baseX - hw * 0.9)},${r1(baseY - (baseY - tipY) * 0.55)} ${r1(tipX)},${r1(tipY)}` +
      ` Q ${r1(baseX + hw * 0.95)},${r1(baseY - (baseY - tipY) * 0.5)} ${r1(baseX + hw)},${r1(baseY)}` +
      ` Q ${r1(baseX)},${r1(baseY + (baseY - tipY) * 0.28)} ${r1(baseX - hw)},${r1(baseY)} Z`;
    out.push({ d, kind: side < 0 ? "earLeft" : "earRight", cx: r1(baseX), cy: r1(baseY), w: r1(w), side });
  }
  return out;
}

// Capsule between two points: a rectangle with semicircular ends.
// One width rule for all limbs (M63). Used for arms.
export function capsulePath(x1, y1, x2, y2, width) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy) || 1;
  const nx = (-dy / len) * (width / 2);
  const ny = (dx / len) * (width / 2);
  const r = width / 2;
  return (
    `M ${r1(x1 + nx)},${r1(y1 + ny)}` +
    ` L ${r1(x2 + nx)},${r1(y2 + ny)}` +
    ` A ${r1(r)},${r1(r)} 0 0 1 ${r1(x2 - nx)},${r1(y2 - ny)}` +
    ` L ${r1(x1 - nx)},${r1(y1 - ny)}` +
    ` A ${r1(r)},${r1(r)} 0 0 1 ${r1(x1 + nx)},${r1(y1 + ny)} Z`
  );
}

// Leg plus foot as ONE silhouette (probe B6 v2). The v1 failure was a
// leg outline crossing the foot, so the foot read as a separate ring.
// Spine: hip, knee, ankle. The foot flares at the ankle and ends in a
// flat bottom. A straight spine gives a standing leg; a bent spine
// gives a folded sit leg. No internal lines anywhere.
//
// Limb rework (Dec 6, 2026, Owner Correction 4, refs/limbs):
// the leg TAPERS. The outline width at the hip is the thigh width
// (limbW); at the ankle it is the shin width, at most 0.85 of the
// thigh (model 0.80, R-L5), interpolated through the knee. The
// foot ARTICULATES at the ankle: opts.footPitchDeg rotates the
// foot about the ankle. Pitch 0 (or a planted foot) keeps the
// legacy flat-bottom foot, footW wide, sole on footBottomY (the
// B6 stand foot width ratio is untouched). A lifted foot (pitch
// above 0) is built along its pitch direction: heel behind the
// ankle, toe forward and down past it, sole along the pitch
// direction, so the foot reads as a continuation of the shin.
// The return value carries the geometry the limb checker grades:
// outline widths, the foot polygon, the sole segment, the toe
// point, and the foot direction.
export function legPath(hip, knee, ankle, footBottomY, limbW, footW, opts = {}) {
  const pitchDeg = opts.footPitchDeg ?? 0;
  const planted = opts.planted ?? pitchDeg === 0;
  const shinW = Math.min(opts.shinW ?? limbW * 0.8, limbW * 0.85);
  const thighHalf = limbW / 2;
  const kneeHalf = (limbW + shinW) / 4;
  const shinHalf = shinW / 2;
  const r = thighHalf;
  const fr = footW / 2;
  // Unit normals along each segment, for the outline offsets.
  const norm = (a, b) => {
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const len = Math.hypot(dx, dy) || 1;
    return [-dy / len, dx / len];
  };
  const n1 = norm(hip, knee);
  const n2 = norm(knee, ankle);
  // Left side points (one side of the spine), right side points.
  const L = (p, n, w) => [p[0] + n[0] * w, p[1] + n[1] * w];
  const R = (p, n, w) => [p[0] - n[0] * w, p[1] - n[1] * w];
  const hipL = L(hip, n1, thighHalf);
  const hipR = R(hip, n1, thighHalf);
  const kneeL = L(knee, n1, kneeHalf);
  const kneeR = R(knee, n1, kneeHalf);
  const kneeL2 = L(knee, n2, kneeHalf);
  const kneeR2 = R(knee, n2, kneeHalf);
  const ankL = L(ankle, n2, shinHalf);
  const ankR = R(ankle, n2, shinHalf);
  const p = (pt) => `${r1(pt[0])},${r1(pt[1])}`;
  const widths = { hip: limbW, knee: r1((limbW + shinW) / 2), ankle: r1(shinW) };
  if (planted || pitchDeg === 0) {
    // Planted foot: the legacy flat-bottom foot, footW wide, sole
    // on footBottomY. Only the leg above the ankle changed (taper).
    const footCx = ankle[0];
    const footTopY = ankle[1] + thighHalf * 0.4;
    const footL = [footCx - fr, footBottomY];
    const footR = [footCx + fr, footBottomY];
    const footLT = [footCx - fr, footTopY];
    const footRT = [footCx + fr, footTopY];
    const d =
      `M ${p(hipL)}` +
      ` A ${r1(thighHalf)},${r1(thighHalf)} 0 0 1 ${p(hipR)}` + // rounded hip top
      ` L ${p(kneeR)}` +
      ` L ${p(ankR)}` +
      ` C ${p([ankR[0] + (footRT[0] - ankR[0]) * 0.7, ankR[1] + 6])},${p([footRT[0], footRT[1] - 8])} ${p(footRT)}` +
      ` L ${p(footR)}` +
      ` L ${p(footL)}` +
      ` L ${p(footLT)}` +
      ` C ${p([footLT[0], footLT[1] - 8])},${p([ankL[0] + (footLT[0] - ankL[0]) * 0.7, ankL[1] + 6])} ${p(ankL)}` +
      ` L ${p(kneeL2)}` +
      ` L ${p(kneeL)}` +
      ` L ${p(hipL)} Z`;
    return {
      d, kind: "leg", hip, knee, ankle, footBottomY, planted: true, footPitchDeg: 0,
      widths,
      footPolygon: [footLT, footRT, footR, footL].map(([x, y]) => ({ x: r1(x), y: r1(y) })),
      sole: { from: { x: r1(footL[0]), y: r1(footL[1]) }, to: { x: r1(footR[0]), y: r1(footR[1]) }, angleDeg: 0, y: r1(footBottomY) },
      toe: { x: r1(footR[0]), y: r1(footBottomY) },
      heel: { x: r1(footL[0]), y: r1(footBottomY) },
      footDirDeg: 0,
    };
  }
  // Lifted foot: built at the ankle along the pitch direction.
  // u is the foot long axis (heel to toe), pointing forward and
  // down at pitchDeg. The heel sits 0.30 of the foot length
  // behind the ankle along u (foot.mjs ankleShare, R-F2), the
  // toe 0.70 ahead. up is the top side of the foot; the sole is
  // the bottom side, parallel to u, so the sole angle IS the
  // pitch. Thickness is the planted foot's thickness, 0.102 of
  // the foot length unit: here footW times 0.23 reproduces the
  // 13 px planted thickness at U 128 (footW 57).
  const rad = (pitchDeg * Math.PI) / 180;
  const u = [Math.cos(rad), Math.sin(rad)];
  const up = [u[1], -u[0]];
  const len = footW;
  const thick = footW * 0.23;
  const heelC = [ankle[0] - u[0] * len * 0.3, ankle[1] - u[1] * len * 0.3];
  const toeC = [ankle[0] + u[0] * len * 0.7, ankle[1] + u[1] * len * 0.7];
  const at = (c, s) => [c[0] + up[0] * s, c[1] + up[1] * s];
  const heelTop = at(heelC, thick / 2);
  const toeTop = at(toeC, thick / 2);
  const toeBot = at(toeC, -thick / 2);
  const heelBot = at(heelC, -thick / 2);
  // Which ankle outline point meets the foot top: the one on the
  // up side of the shin. Walk the outline hip, knee, ankle on the
  // up side, over the foot top to the toe, back along the sole to
  // the heel, and up the other side of the ankle.
  const upIsL = (ankL[0] - ankle[0]) * up[0] + (ankL[1] - ankle[1]) * up[1] > 0;
  const ankUp = upIsL ? ankL : ankR;
  const ankDown = upIsL ? ankR : ankL;
  const kneeUp = upIsL ? kneeL2 : kneeR2;
  const kneeUp1 = upIsL ? kneeL : kneeR;
  const kneeDown = upIsL ? kneeR2 : kneeL2;
  const kneeDown1 = upIsL ? kneeR : kneeL;
  const hipUp = upIsL ? hipL : hipR;
  const hipDown = upIsL ? hipR : hipL;
  const d =
    `M ${p(hipUp)}` +
    ` A ${r1(thighHalf)},${r1(thighHalf)} 0 0 ${upIsL ? 1 : 0} ${p(hipDown)}` +
    ` L ${p(kneeDown1)}` +
    ` L ${p(kneeDown)}` +
    ` L ${p(ankDown)}` +
    ` L ${p(heelBot)}` +
    ` L ${p(toeBot)}` +
    ` Q ${p([toeC[0] + u[0] * thick * 0.4, toeC[1] + u[1] * thick * 0.4])} ${p(toeTop)}` +
    ` L ${p(heelTop)}` +
    ` L ${p(ankUp)}` +
    ` L ${p(kneeUp)}` +
    ` L ${p(kneeUp1)}` +
    ` L ${p(hipUp)} Z`;
  return {
    d, kind: "leg", hip, knee, ankle, footBottomY, planted: false, footPitchDeg: r1(pitchDeg),
    widths,
    footPolygon: [heelTop, toeTop, toeBot, heelBot].map(([x, y]) => ({ x: r1(x), y: r1(y) })),
    sole: {
      from: { x: r1(heelBot[0]), y: r1(heelBot[1]) },
      to: { x: r1(toeBot[0]), y: r1(toeBot[1]) },
      angleDeg: r1(pitchDeg),
      y: null,
    },
    toe: { x: r1(toeC[0]), y: r1(toeC[1]) },
    heel: { x: r1(heelC[0]), y: r1(heelC[1]) },
    footDirDeg: r1(pitchDeg),
  };
}

// The pre-rework leg: constant limbW end to end, and the foot is
// the symmetric flare centred on the ankle x, hanging straight
// down from the ankle with no articulation and no toe direction.
// Kept as the before-fixture: limb-check.mjs must fail this
// drawing by name (HOOK_FOOT and LIMB_TAPER). Its foot direction
// is recorded as 90 degrees (straight down, no forward toe
// component), which is the geometry the flare actually draws.
export function legacyLegPath(hip, knee, ankle, footBottomY, limbW, footW) {
  const r = limbW / 2;
  const fr = footW / 2;
  const norm = (a, b) => {
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const len = Math.hypot(dx, dy) || 1;
    return [-dy / len, dx / len];
  };
  const n1 = norm(hip, knee);
  const n2 = norm(knee, ankle);
  const L = (p, n, w) => [p[0] + n[0] * w, p[1] + n[1] * w];
  const R = (p, n, w) => [p[0] - n[0] * w, p[1] - n[1] * w];
  const hipL = L(hip, n1, r);
  const hipR = R(hip, n1, r);
  const kneeL = L(knee, n1, r);
  const kneeR = R(knee, n1, r);
  const ankL = L(ankle, n2, r);
  const ankR = R(ankle, n2, r);
  const footCx = ankle[0];
  const footTopY = ankle[1] + r * 0.4;
  const footL = [footCx - fr, footBottomY];
  const footR = [footCx + fr, footBottomY];
  const footLT = [footCx - fr, footTopY];
  const footRT = [footCx + fr, footTopY];
  const p = (pt) => `${r1(pt[0])},${r1(pt[1])}`;
  const d =
    `M ${p(hipL)}` +
    ` A ${r1(r)},${r1(r)} 0 0 1 ${p(hipR)}` +
    ` L ${p(kneeR)}` +
    ` L ${p(ankR)}` +
    ` C ${p([ankR[0] + (footRT[0] - ankR[0]) * 0.7, ankR[1] + 6])},${p([footRT[0], footRT[1] - 8])} ${p(footRT)}` +
    ` L ${p(footR)}` +
    ` L ${p(footL)}` +
    ` L ${p(footLT)}` +
    ` C ${p([footLT[0], footLT[1] - 8])},${p([ankL[0] + (footLT[0] - ankL[0]) * 0.7, ankL[1] + 6])} ${p(ankL)}` +
    ` L ${p(kneeL)}` +
    ` L ${p(hipL)} Z`;
  const lifted = footBottomY < ankle[1];
  return {
    d, kind: "legacyLeg", hip, knee, ankle, footBottomY,
    planted: !lifted, footPitchDeg: null,
    widths: { hip: limbW, knee: limbW, ankle: limbW },
    footPolygon: [footLT, footRT, footR, footL].map(([x, y]) => ({ x: r1(x), y: r1(y) })),
    sole: { from: { x: r1(footL[0]), y: r1(footL[1]) }, to: { x: r1(footR[0]), y: r1(footR[1]) }, angleDeg: 0, y: r1(footBottomY) },
    toe: { x: r1(ankle[0]), y: r1(footBottomY) },
    heel: { x: r1(ankle[0]), y: r1(ankle[1]) },
    footDirDeg: 90,
  };
}

// Tapered tube along a spine: a filled path whose width follows the
// widths list, smoothed closed with round caps. Used for the tail
// (tapering widths) and for arms (one width, bent at the elbow).
// A tube never shows an internal line at a bend, because the outline
// is one path around the whole spine.
export function tubePath(spine, widths) {
  if (!spine || spine.length < 2) {
    throw new Error("PART: tube needs a spine of at least 2 points");
  }
  if (!widths || widths.length !== spine.length) {
    throw new Error("PART: tube widths must match the spine point for point");
  }
  const sample = (t) => {
    const n = spine.length;
    if (n === 2) {
      return [spine[0][0] + (spine[1][0] - spine[0][0]) * t, spine[0][1] + (spine[1][1] - spine[0][1]) * t];
    }
    const seg = Math.min(n - 2, Math.floor(t * (n - 1)));
    const u = Math.min(1, t * (n - 1) - seg);
    const get = (i) => spine[Math.max(0, Math.min(n - 1, i))];
    const p0 = get(seg - 1);
    const p1 = get(seg);
    const p2 = get(seg + 1);
    const p3 = get(seg + 2);
    const u2 = u * u;
    const u3 = u2 * u;
    return [
      0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * u + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * u2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * u3),
      0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * u + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * u2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * u3),
    ];
  };
  const widthAt = (t) => {
    const n = widths.length;
    const pos = t * (n - 1);
    const i = Math.min(n - 2, Math.floor(pos));
    const u = pos - i;
    return widths[i] * (1 - u) + widths[i + 1] * u;
  };
  const N = 24;
  const left = [];
  const right = [];
  for (let i = 0; i < N; i++) {
    const t = i / (N - 1);
    const p = sample(t);
    const pA = sample(Math.max(0, t - 0.02));
    const pB = sample(Math.min(1, t + 0.02));
    let dx = pB[0] - pA[0];
    let dy = pB[1] - pA[1];
    const len = Math.hypot(dx, dy) || 1;
    dx /= len;
    dy /= len;
    const hw = widthAt(t) / 2;
    left.push([p[0] - dy * hw, p[1] + dx * hw]);
    right.push([p[0] + dy * hw, p[1] - dx * hw]);
  }
  return smoothClosedPath([...left, ...right.reverse()]);
}

// Tail: tapered stroke along a sideways S spine. Base 24 px at U 128,
// tapering to a rounded tip, 112 px long (M26, probe B7). The spine
// must carry two curvature sign changes, or it reads as a banana arc
// (probe B7 v1 failure). Widths fall slowly at the base and only
// narrow near the tip.
export function tailPath(plan, spine, widths) {
  if (!spine || spine.length < 4) {
    throw new Error("PART: tail needs a spine of at least 4 points for an S-curve");
  }
  if (!widths || widths.length !== spine.length) {
    throw new Error("PART: tail widths must match the spine point for point");
  }
  return { d: tubePath(spine, widths), kind: "tail", spine, widths };
}

// Default front-pose tail spine, in figure coordinates at U 128
// scaled by U. Base at the trunk lower back, sweeping left and down,
// then hooking the tip back up (probe B7 v2). The five points turn
// twice: the spine dips, flattens, then hooks up at the tip, so the
// curvature changes sign twice. Straight-line tip to trunk is 112 px
// (M26).
export function defaultTailSpine(plan) {
  const s = plan.U / 128;
  const base = scaleLayout(LAYOUT.tailBase, plan.U);
  // DV-6: the family tail share scales the spine's sideways
  // reach. k is plan.tailLen over the milo tail length at this
  // U, so a milo plan (tailLen 0.875U) gives k exactly 1 and the
  // spine below is byte-identical to the legacy spine.
  const k = plan.tailLen / (0.875 * plan.U);
  return {
    spine: [
      [base.x, base.y],
      [base.x - 26 * s * k, base.y + 23 * s],
      [base.x - 68 * s * k, base.y + 10 * s],
      [base.x - 108 * s * k, base.y + 5 * s],
      [base.x - 112 * s * k, base.y - 25 * s],
    ],
    widths: [plan.tailBaseW, r1(plan.tailBaseW * 0.8), r1(plan.tailBaseW * 0.6), r1(plan.tailBaseW * 0.45), r1(plan.tailBaseW * 0.35)],
  };
}

// Props use the same shape vocabulary and the same outline and
// palette rules as body parts (toolkit.md, tool 2). No prop brings
// its own outline weight or palette.
export function propPath(kind, plan, opts = {}) {
  const U = plan.U;
  if (kind === "backpack") {
    const w = (opts.w ?? 0.59) * U;
    const h = (opts.h ?? 0.72) * U;
    const cx = opts.cx ?? 0;
    const cy = opts.cy ?? -0.81 * U;
    const x = cx - w / 2;
    const y = cy - h / 2;
    const r = 0.14 * U;
    const d =
      `M ${r1(x + r)},${r1(y)} H ${r1(x + w - r)} Q ${r1(x + w)},${r1(y)} ${r1(x + w)},${r1(y + r)}` +
      ` V ${r1(y + h - r)} Q ${r1(x + w)},${r1(y + h)} ${r1(x + w - r)},${r1(y + h)}` +
      ` H ${r1(x + r)} Q ${r1(x)},${r1(y + h)} ${r1(x)},${r1(y + h - r)}` +
      ` V ${r1(y + r)} Q ${r1(x)},${r1(y)} ${r1(x + r)},${r1(y)} Z`;
    return { d, kind: "backpack", cx, cy, w: r1(w), h: r1(h) };
  }
  if (kind === "alarmClock") {
    const r = (opts.r ?? 0.28) * U;
    const cx = opts.cx ?? 0;
    const cy = opts.cy ?? 0;
    const d = ellipsePath(cx, cy, r, r);
    return { d, kind: "alarmClock", cx, cy, w: r1(r * 2), h: r1(r * 2) };
  }
  throw new Error(`PART: unknown prop "${kind}"; known props: backpack, alarmClock`);
}
