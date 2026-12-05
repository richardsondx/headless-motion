// hand.mjs — the DV-2 hand model.
//
// Before DV-2 a hand was the round end of an arm tube: no pad, no
// toe bumps, no grip, and a held prop passed through the hand point
// with no named draw order. This module is the hand part in the
// part vocabulary, built the way face.mjs built the face model:
// descriptors first (centre, pad, bumps, outline, draw order), and
// a checker (hand-check.mjs) grades the descriptors against fixed
// bars. Render code draws from these descriptors.
//
// Rules and their sources live in refs/hand/ (numbers only, no
// copied art). Summary:
// - R-H1: a paw shows 4 toe bumps on an arc around one central pad;
//   a fifth bump (the dewclaw) sits high on the inner side and is
//   optional. The model allows 0 to 4 arc bumps, per the DV-2
//   amendment, plus the optional dew bump.
// - R-H2: the central pad is wider than tall; a toe bump is about
//   half the pad width.
// - R-H3: on the arc, the middle bumps sit higher than the outer
//   bumps, and the outer bumps tilt away from the centre.
// - R-H4: a cylindrical grip wraps the bumps around the prop on
//   one side, with one opposing bump (the thumb or dewclaw) on
//   the other side. Fingers one way, thumb the opposite way.
// - R-H5: the hand is wider than the wrist it ends: hand width is
//   1.3 times the limb width. This is an engineering choice with
//   qualitative support only (paws widen past the wrist); it is
//   marked as a choice in refs/hand/numbers.json, not a measured
//   rule, and no checker bar depends on its exact value.
//
// Grip geometry: the hand centre sits ON the prop axis (grip error
// 0 by construction; the checker measures it, it does not trust
// it). The bumps sit on the far side of the prop, the pad on the
// near side, so the prop passes between them. The named draw
// order for a two-hand grip is far hand, prop, near hand, unless
// the scene names another order.

const r1 = (n) => Math.round(n * 10) / 10;

export const HAND_RULES = Object.freeze({
  handWidthPerLimb: 1.3, // R-H5, engineering choice, see header.
  padWidthFrac: 0.55, // R-H2: pad width as a share of hand width.
  padHeightFrac: 0.42, // R-H2: pad is wider than it is tall.
  bumpWidthFrac: 0.25, // R-H2: a toe bump is about half the pad width.
  arcRadiusFrac: 0.44, // R-H1/R-H3: bump arc radius, share of hand width.
  maxBumps: 4, // DV-2 amendment: toe or finger bumps from 0 to 4.
});

// A plain paw at a centre point, facing angleDeg (0 = bumps up,
// rotating clockwise in screen space, y down). side is the depth
// label the caller uses in a grip scene ("near" or "far"); a plain
// paw carries side "plain".
export function handAt(plan, centre, opts = {}) {
  const bumps = opts.bumps ?? 4;
  if (!Number.isInteger(bumps) || bumps < 0 || bumps > HAND_RULES.maxBumps) {
    throw new Error(`HAND: bumps must be an integer 0 to ${HAND_RULES.maxBumps}, got ${bumps}`);
  }
  const angleDeg = opts.angleDeg ?? -90; // bumps point up by default.
  const W = r1(HAND_RULES.handWidthPerLimb * plan.limbW);
  const H = r1(W * 0.92);
  const padW = r1(W * HAND_RULES.padWidthFrac);
  const padH = r1(W * HAND_RULES.padHeightFrac);
  const rad = (angleDeg * Math.PI) / 180;
  const ux = Math.cos(rad);
  const uy = Math.sin(rad);
  // Pad sits behind the bump arc, opposite the facing direction.
  const pad = {
    x: r1(centre.x - ux * W * 0.14),
    y: r1(centre.y - uy * W * 0.14),
    rx: r1(padW / 2),
    ry: r1(padH / 2),
  };
  // Bump arc (R-H1, R-H3): bumps spread over 130 degrees of arc
  // centred on the facing direction, at arcRadiusFrac of the hand
  // width from the centre. On a circle that puts the middle bumps
  // highest when facing up, the outer bumps lower, as the
  // references show.
  const arcR = W * HAND_RULES.arcRadiusFrac;
  const bumpRx = r1((W * HAND_RULES.bumpWidthFrac) / 2);
  const bumpList = [];
  for (let i = 0; i < bumps; i++) {
    const t = bumps === 1 ? 0 : i / (bumps - 1);
    const a = rad + (t - 0.5) * ((130 * Math.PI) / 180);
    bumpList.push({
      x: r1(centre.x + Math.cos(a) * arcR),
      y: r1(centre.y + Math.sin(a) * arcR),
      rx: bumpRx,
      ry: r1(bumpRx * 1.25),
      side: "far", // In a grip the arc bumps wrap the far side.
      arcDeg: r1(((a - rad) * 180) / Math.PI),
    });
  }
  // Optional dew bump (R-H1): high on the inner side, off the arc.
  let dew = null;
  if (opts.dew) {
    const inner = opts.side === "far" ? 1 : -1;
    const px = -uy * inner;
    const py = ux * inner;
    dew = {
      x: r1(centre.x + px * W * 0.34 - ux * W * 0.18),
      y: r1(centre.y + py * W * 0.34 - uy * W * 0.18),
      rx: r1(bumpRx * 0.8),
      ry: r1(bumpRx),
      side: "near", // The dewclaw opposes the arc bumps (R-H4).
      dew: true,
    };
  }
  return {
    kind: "hand",
    side: opts.side ?? "plain",
    centre: { x: r1(centre.x), y: r1(centre.y) },
    angleDeg,
    w: W,
    h: H,
    outline: { cx: r1(centre.x), cy: r1(centre.y), rx: r1(W / 2), ry: r1(H / 2) },
    pad,
    bumps: bumpList,
    dew,
  };
}

// One hand gripping a rod. rod is {x, y, angleDeg, r}: a point on
// the rod axis, the axis direction, and the rod radius. The hand
// centre is the grip point on the axis. Wrap (R-H4): the arc
// bumps move to the far side of the rod (negative normal side),
// the pad and the opposing dew bump sit on the near side
// (positive normal side). side names the hand's depth in the
// scene: "near" hands draw in front of the rod, "far" hands
// behind it; the wrap sides are viewer-relative and the same for
// both hands.
export function gripHand(plan, gripPoint, rod, opts = {}) {
  const rad = (rod.angleDeg * Math.PI) / 180;
  const ux = Math.cos(rad);
  const uy = Math.sin(rad);
  const nx = -uy; // Normal to the rod axis; +n is the near side.
  const ny = ux;
  const hand = handAt(plan, gripPoint, { bumps: opts.bumps ?? 3, dew: true, side: opts.side ?? "near", angleDeg: rod.angleDeg - 90 });
  // Re-place the parts around the rod axis.
  const W = hand.w;
  const along = [-0.3, 0, 0.3];
  hand.bumps = hand.bumps.map((b, i) => {
    const off = along[i % along.length] * W;
    const out = rod.r + b.ry * 0.35;
    return {
      ...b,
      x: r1(gripPoint.x + ux * off - nx * out),
      y: r1(gripPoint.y + uy * off - ny * out),
      side: "far",
    };
  });
  const padOut = rod.r + hand.pad.ry * 0.3;
  hand.pad = { ...hand.pad, x: r1(gripPoint.x + nx * padOut), y: r1(gripPoint.y + ny * padOut), side: "near" };
  if (hand.dew) {
    const dewOff = 0.22 * W;
    const dewOut = rod.r + hand.dew.ry * 0.35;
    hand.dew = {
      ...hand.dew,
      x: r1(gripPoint.x + ux * dewOff + nx * dewOut),
      y: r1(gripPoint.y + uy * dewOff + ny * dewOut),
      side: "near",
    };
  }
  hand.grip = { rodAngleDeg: rod.angleDeg, rodR: rod.r };
  return hand;
}

// The named draw order for a held prop (DV-2 depth rule): far
// hand behind the prop, prop in the middle, near hand in front,
// unless the scene names another order.
export const DEFAULT_GRIP_ORDER = Object.freeze(["farHand", "prop", "nearHand"]);

// A two-hand grip scene on one rod: rod from p1 to p2, both hand
// centres on the axis at the named fractions along it. Returns
// the descriptors the checker grades and the renderer draws.
export function gripScene(plan, p1, p2, opts = {}) {
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const angleDeg = r1((Math.atan2(dy, dx) * 180) / Math.PI);
  const rodR = opts.rodR ?? r1(plan.limbW * 0.16);
  const at = (t) => ({ x: r1(p1.x + dx * t), y: r1(p1.y + dy * t) });
  const rod = { p1, p2, angleDeg, r: rodR };
  const farPoint = at(opts.farT ?? 0.38);
  const nearPoint = at(opts.nearT ?? 0.58);
  const rodRef = { x: p1.x, y: p1.y, angleDeg, r: rodR };
  const farHand = gripHand(plan, farPoint, rodRef, { side: "far", bumps: opts.bumps });
  const nearHand = gripHand(plan, nearPoint, rodRef, { side: "near", bumps: opts.bumps });
  return {
    kind: "gripScene",
    rod,
    farHand,
    nearHand,
    orderName: opts.orderName ?? "default",
    namedOrder: opts.namedOrder ? [...opts.namedOrder] : [...DEFAULT_GRIP_ORDER],
    order: opts.order ? [...opts.order] : [...DEFAULT_GRIP_ORDER],
  };
}

// The pre-DV-2 hand: the round end of an arm tube at the hand
// point. No pad, no bumps, no outline of its own. Fixture
// F-HAND-ROD grades this representation to prove the checker
// fails it by name before the fix.
export function legacyHand(plan, point) {
  return {
    kind: "tubeEnd",
    side: "near",
    centre: { x: r1(point.x), y: r1(point.y) },
    w: plan.limbW,
    h: plan.limbW,
    outline: null,
    pad: null,
    bumps: [],
    dew: null,
  };
}

// SVG for one hand descriptor: outline ellipse, pad, bumps, dew.
// The caller sets fill and stroke; grip scenes draw in the named
// order with handSVGParts so the rod can sit between the far
// bumps and the near pad of the same hand.
export function handSVGParts(hand, palette) {
  const o = hand.outline;
  const outline = o
    ? `<ellipse cx="${o.cx}" cy="${o.cy}" rx="${o.rx}" ry="${o.ry}" fill="${palette.orange}" stroke="${palette.outline}" stroke-width="3"/>`
    : "";
  const bump = (b, fill) =>
    `<ellipse cx="${b.x}" cy="${b.y}" rx="${b.rx}" ry="${b.ry}" fill="${fill}" stroke="${palette.outline}" stroke-width="2.5"/>`;
  const farParts = hand.bumps.map((b) => bump(b, palette.orange)).join("\n");
  const padPart = hand.pad
    ? `<ellipse cx="${hand.pad.x}" cy="${hand.pad.y}" rx="${hand.pad.rx}" ry="${hand.pad.ry}" fill="${palette.cream}" stroke="${palette.outline}" stroke-width="2.5"/>`
    : "";
  const dewPart = hand.dew ? bump(hand.dew, palette.orange) : "";
  return { outline, farParts, nearParts: [padPart, dewPart].filter(Boolean).join("\n") };
}
