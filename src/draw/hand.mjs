// hand.mjs — the DV-2 hand model, reworked Dec 5, 2026 after
// Owner Correction 3 rejected the first version: the gripping
// hand was a filled disc on the rod and read as a paw print, not
// a grip.
//
// Rework model:
// - A grip is FINGERS, not bumps on a disc. Four separate finger
//   shapes sit in a row along the rod, each one centred on the
//   rod axis and elongated across it, so each finger crosses the
//   rod and is drawn OVER it. Between fingers the rod is bare and
//   visible. That crossing-and-gap pattern is what reads as a
//   wrap, and hand-check.mjs counts it on the rod line.
// - One THUMB shape sits on the opposite side of the rod from the
//   finger tips' curl side, offset along the rod axis from the
//   finger row centre (the dewclaw-as-thumb pattern, R-H6).
// - The gripping outline is ELONGATED along the rod: length at
//   least 1.3 times its width across the rod, never a near-circle.
// - The open (plain) paw keeps the pad and toe arc from the first
//   version, and gains a WRIST: the outline tapers to a wrist
//   width at most 0.8 of the palm width. No more circle on a tube.
//
// Rules and sources live in refs/hand/ (numbers only). R-H6 is
// the paw-grip rule added by this rework, confirmed by animal
// grip sources, not only human hands.

const r1 = (n) => Math.round(n * 10) / 10;

export const HAND_RULES = Object.freeze({
  handWidthPerLimb: 1.3,
  padWidthFrac: 0.55,
  padHeightFrac: 0.42,
  bumpWidthFrac: 0.25,
  arcRadiusFrac: 0.44,
  maxBumps: 4,
  fingerCount: 4,
  gripAspectMin: 1.3,
  wristFracMax: 0.8,
  thumbOffsetFrac: 0.42,
});

export function handAt(plan, centre, opts = {}) {
  const bumps = opts.bumps ?? 4;
  if (!Number.isInteger(bumps) || bumps < 0 || bumps > HAND_RULES.maxBumps) {
    throw new Error(`HAND: bumps must be an integer 0 to ${HAND_RULES.maxBumps}, got ${bumps}`);
  }
  const angleDeg = opts.angleDeg ?? -90;
  const W = r1(HAND_RULES.handWidthPerLimb * plan.limbW);
  const H = r1(W * 0.92);
  const padW = r1(W * HAND_RULES.padWidthFrac);
  const padH = r1(W * HAND_RULES.padHeightFrac);
  const rad = (angleDeg * Math.PI) / 180;
  const ux = Math.cos(rad);
  const uy = Math.sin(rad);
  const pad = {
    x: r1(centre.x - ux * W * 0.14),
    y: r1(centre.y - uy * W * 0.14),
    rx: r1(padW / 2),
    ry: r1(padH / 2),
  };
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
      side: "far",
      arcDeg: r1(((a - rad) * 180) / Math.PI),
    });
  }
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
      side: "near",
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
    palmWidth: W,
    wristWidth: r1(W * 0.62),
    wrist: { x: r1(centre.x - ux * W * 0.52), y: r1(centre.y - uy * W * 0.52), width: r1(W * 0.62) },
    outline: { cx: r1(centre.x), cy: r1(centre.y), rx: r1(W / 2), ry: r1(H / 2) },
    pad,
    bumps: bumpList,
    dew,
    fingers: null,
    thumb: null,
  };
}

export function gripHand(plan, gripPoint, rod, opts = {}) {
  const rad = (rod.angleDeg * Math.PI) / 180;
  const ux = Math.cos(rad);
  const uy = Math.sin(rad);
  const nx = -uy;
  const ny = ux;
  const hand = handAt(plan, gripPoint, { bumps: 0, dew: false, side: opts.side ?? "near", angleDeg: rod.angleDeg - 90 });
  const W = hand.w;
  const gripLength = r1(W * 1.6);
  const gripWidth = r1(W * 1.05);
  hand.outline = {
    cx: r1(gripPoint.x), cy: r1(gripPoint.y),
    rx: r1(gripLength / 2), ry: r1(gripWidth / 2),
    angleDeg: rod.angleDeg,
  };
  hand.gripLength = gripLength;
  hand.gripWidth = gripWidth;
  const fingerCount = opts.fingers ?? HAND_RULES.fingerCount;
  const spacing = gripLength * 0.19;
  const fingerHalfAlong = W * 0.11;
  const fingerHalfAcross = rod.r + W * 0.30;
  hand.fingers = [];
  for (let i = 0; i < fingerCount; i++) {
    const off = (i - (fingerCount - 1) / 2) * spacing;
    hand.fingers.push({
      x: r1(gripPoint.x + ux * off),
      y: r1(gripPoint.y + uy * off),
      halfAlong: r1(fingerHalfAlong),
      halfAcross: r1(fingerHalfAcross),
      angleDeg: r1(rod.angleDeg + 90),
      alongOffset: r1(off),
      side: "over",
    });
  }
  hand.bumps = [];
  const thumbOff = r1(gripLength * HAND_RULES.thumbOffsetFrac);
  const thumbOut = rod.r + W * 0.10;
  hand.thumb = {
    x: r1(gripPoint.x + ux * thumbOff + nx * thumbOut),
    y: r1(gripPoint.y + uy * thumbOff + ny * thumbOut),
    halfAlong: r1(W * 0.10),
    halfAcross: r1(rod.r + W * 0.22),
    angleDeg: r1(rod.angleDeg + 90),
    alongOffset: thumbOff,
    side: "near",
    thumb: true,
  };
  hand.dew = { ...hand.thumb, rx: hand.thumb.halfAlong, ry: hand.thumb.halfAcross, dew: true };
  const padOut = rod.r + hand.pad.ry * 0.3;
  const padAlong = -gripLength * 0.18;
  hand.pad = {
    ...hand.pad,
    x: r1(gripPoint.x + ux * padAlong + nx * padOut),
    y: r1(gripPoint.y + uy * padAlong + ny * padOut),
    side: "near",
  };
  hand.grip = { rodAngleDeg: rod.angleDeg, rodR: rod.r };
  return hand;
}

export const DEFAULT_GRIP_ORDER = Object.freeze(["farHand", "prop", "nearHand"]);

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
  const farHand = gripHand(plan, farPoint, rodRef, { side: "far", fingers: opts.fingers });
  const nearHand = gripHand(plan, nearPoint, rodRef, { side: "near", fingers: opts.fingers });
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
    fingers: null,
    thumb: null,
    wristWidth: null,
    palmWidth: plan.limbW,
  };
}

export function discHand(plan, gripPoint, rod) {
  const hand = gripHand(plan, gripPoint, rod, {});
  hand.fingers = null;
  hand.thumb = null;
  hand.dew = null;
  hand.outline = { cx: gripPoint.x, cy: gripPoint.y, rx: r1(hand.w / 2), ry: r1(hand.w * 0.46), angleDeg: rod.angleDeg };
  return hand;
}

export function handSVGParts(hand, palette) {
  const o = hand.outline;
  let outline = "";
  if (o) {
    const rot = o.angleDeg != null ? ` transform="rotate(${o.angleDeg} ${o.cx} ${o.cy})"` : "";
    outline = `<ellipse cx="${o.cx}" cy="${o.cy}" rx="${o.rx}" ry="${o.ry}" fill="${palette.orange}" stroke="${palette.outline}" stroke-width="3"${rot}/>`;
  }
  const ellipse = (cx, cy, rx, ry, angleDeg, fill) => {
    const rot = angleDeg != null ? ` transform="rotate(${angleDeg} ${cx} ${cy})"` : "";
    return `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="${fill}" stroke="${palette.outline}" stroke-width="2.5"${rot}/>`;
  };
  const bump = (b, fill) => ellipse(b.x, b.y, b.rx, b.ry, null, fill);
  const farParts = (hand.bumps ?? []).map((b) => bump(b, palette.orange)).join("\n");
  const padPart = hand.pad
    ? ellipse(hand.pad.x, hand.pad.y, hand.pad.rx, hand.pad.ry, null, palette.cream)
    : "";
  let fingerParts = "";
  if (hand.fingers) {
    fingerParts = hand.fingers
      .map((f) => ellipse(f.x, f.y, f.halfAcross, f.halfAlong, f.angleDeg, palette.orange))
      .join("\n");
  }
  let thumbPart = "";
  if (hand.thumb) {
    thumbPart = ellipse(hand.thumb.x, hand.thumb.y, hand.thumb.halfAcross, hand.thumb.halfAlong, hand.thumb.angleDeg, palette.orange);
  }
  const dewPart = !hand.thumb && hand.dew ? bump(hand.dew, palette.orange) : "";
  const nearParts = [padPart, thumbPart, dewPart].filter(Boolean).join("\n");
  let wristPart = "";
  if (!hand.grip && hand.wrist) {
    wristPart = `<ellipse cx="${hand.wrist.x}" cy="${hand.wrist.y}" rx="${r1(hand.wrist.width / 2)}" ry="${r1(hand.wrist.width / 2)}" fill="${palette.orange}" stroke="${palette.outline}" stroke-width="2.5"/>`;
  }
  return { outline, farParts, nearParts, fingerParts, thumbPart, wristPart, preParts: [wristPart, outline, farParts, padPart].filter(Boolean).join("\n") };
}
