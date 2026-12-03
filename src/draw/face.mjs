// face.mjs — tool 4 of the Milo toolkit.
//
// One call: face(head, view, expression, mouthOverride) places the full
// set of face marks on the head, in head-relative units. The set is 11
// marks in front view and three-quarter view: 2 dot eyes, 1 pink nose,
// 1 smile, 1 small dark mark under the nose, 6 whiskers. In profile the
// marks hidden by the turn drop by rule, leaving 7: 1 eye, nose, smile,
// small mark, 3 whiskers.
//
// The mark count is fixed per view and cannot be lowered to two or
// three. Marks change shape with the feeling while their positions
// stay. The face takes the head path and the view from rig, so the
// marks can never disagree with the head turn.
//
// Mouth override (Gap 2): mouthOverride is null (the default) or
// {mouthShape, mouthOpen} with mouthShape in MOUTH_SHAPES
// ("smile" | "open" | "oval", the face.mjs mouth types) and mouthOpen
// a finite 0..1. When present it overrides the expression-derived
// mouth: the type comes from mouthShape, and mouthOpen scales the
// mouth's vertical size by 0.2 + 0.8 * mouthOpen (so 0 is a slit,
// never a zero-height collapse, and 1 is the full expression size).
// When absent the mouth is exactly the expression's mouth, as before.
// The result reports the effective mouth as mouthShape / mouthOpen
// (mouthOpen null when no override was given).
//
// Sources: M28, M31, M33, M36-M38, probe B8. Closes B8.

const r1 = (n) => Math.round(n * 10) / 10;

// Curve fit: eye dots and the nose are bezier paths, not ellipse
// elements, with control points from their measured radii.
import { bezierEllipsePath } from "./part.mjs";

// Expected mark count per view. Front and three-quarter keep all 11.
// Profile drops the far eye and the 3 far whiskers, by rule.
export const FACE_COUNT = Object.freeze({ front: 11, "three-quarter": 11, profile: 7 });

export const EXPRESSIONS = Object.freeze({
  neutral: { eyes: "dots", mouth: "smile", brows: false },
  happy: { eyes: "closed", mouth: "open", brows: false },
  surprised: { eyes: "wide", mouth: "o", brows: true },
  sleepy: { eyes: "closed", mouth: "o", brows: false },
});

// Mouth types face() can draw, and the only mouthShape values a
// mouth override may carry. "o" (the expression-table spelling) is
// NOT one of them: it maps to "oval" below.
export const MOUTH_SHAPES = Object.freeze(["smile", "open", "oval"]);

// Mark positions, in fractions of head width H, relative to the head
// centre. Measured: eyes 0.055H (M28), nose 0.055H by 0.028H (M31),
// smile 0.21H wide (M33), whiskers 0.18H past the head edge (M37).
function markGeometry(H) {
  return {
    eyeDX: 0.19 * H, // Eye centres 81 px apart at H 217 (M30): 0.373H apart.
    eyeY: -0.065 * H, // Eyes at y 256, head centre y 270 (M29): -14 px.
    eyeR: 0.028 * H, // Eye radius 6 px at H 217 (M28).
    eyeWideR: 0.041 * H, // Wide eyes 9 px radius.
    noseY: 0.032 * H, // Nose centre y 277, head centre 270 (M32): +7 px.
    noseW: 0.055 * H,
    noseH: 0.028 * H,
    markY: 0.062 * H, // Small mark y 282-285 (M36): +13.5 px.
    markW: 0.074 * H, // 16 px wide at H 217.
    markH: 0.018 * H, // 4 px tall.
    smileY: 0.1 * H, // Smile ends y 292 (M33): +22 px.
    smileW: 0.21 * H, // 45 px wide at H 217.
    smileDepth: 0.055 * H, // 12 px deep (M34).
    smileStroke: 0.023 * H, // Stroke 5 px (M35).
    whiskerStartX: 0.46 * H, // Whiskers start inside the face (probe B8).
    whiskerTipX: 0.68 * H, // Tips 38 to 40 px past the head edge (M37).
    whiskerYs: [-0.1 * H, 0, 0.083 * H], // Probe B8: y -22, 0, +18 rel head.
    whiskerTipYs: [-0.13 * H, 0.028 * H, 0.13 * H],
  };
}

export function face(head, view = "front", expression = "neutral", mouthOverride = null) {
  if (!head || typeof head.cx !== "number" || typeof head.cy !== "number" || typeof head.w !== "number") {
    throw new Error("FACE: head needs numeric cx, cy, and w");
  }
  if (!(view in FACE_COUNT)) {
    throw new Error(`FACE: unknown view "${view}"; known views: front, three-quarter, profile`);
  }
  const expr = EXPRESSIONS[expression];
  if (!expr) {
    throw new Error(`FACE: unknown expression "${expression}"; known: ${Object.keys(EXPRESSIONS).join(", ")}`);
  }
  // Mouth override (Gap 2): an explicit mouthShape/mouthOpen that
  // wins over the expression mouth. Absent (null/undefined) means the
  // expression mouth, exactly as before. Anything else is rejected
  // loudly: a bad shape or a non-finite/out-of-range open must never
  // silently draw the wrong mouth.
  let overrideShape = null;
  let overrideOpen = null;
  if (mouthOverride !== null && mouthOverride !== undefined) {
    if (typeof mouthOverride !== "object" || Array.isArray(mouthOverride)) {
      throw new Error(`FACE: mouthOverride must be {mouthShape, mouthOpen}, got ${JSON.stringify(mouthOverride)}`);
    }
    if (!MOUTH_SHAPES.includes(mouthOverride.mouthShape)) {
      throw new Error(`FACE: unknown mouthShape ${JSON.stringify(mouthOverride.mouthShape)}; known: ${MOUTH_SHAPES.join(", ")}`);
    }
    if (typeof mouthOverride.mouthOpen !== "number" || !Number.isFinite(mouthOverride.mouthOpen) || mouthOverride.mouthOpen < 0 || mouthOverride.mouthOpen > 1) {
      throw new Error(`FACE: mouthOpen must be a finite number in 0..1, got ${JSON.stringify(mouthOverride.mouthOpen)}`);
    }
    overrideShape = mouthOverride.mouthShape;
    overrideOpen = mouthOverride.mouthOpen;
  }
  // Effective mouth type: the override's shape, else the expression's
  // mouth ("o" spells the oval type). The open factor scales the
  // mouth's vertical size only when an override is given; without one
  // it is 1, so the expression mouth keeps its exact old geometry.
  const mouthType = overrideShape ?? (expr.mouth === "o" ? "oval" : expr.mouth);
  const openFactor = overrideOpen === null ? 1 : 0.2 + 0.8 * overrideOpen;
  const H = head.w;
  const g = markGeometry(H);
  // The face follows the head turn: the central marks (eyes, nose,
  // small mark, mouth, brows) shift toward the facing side by turn
  // times 0.2H, so a turned head does not wear a front face. The
  // whiskers do NOT shift: they are anchored to the head outline and
  // their tips sit a measured distance past it (M37), so moving them
  // would widen the figure box and break the head measurement.
  const cx = head.cx;
  const cy = head.cy;
  const faceCx = cx + ((head.turn || 0) * 0.2 * H);
  const marks = [];
  const push = (kind, shape) => marks.push({ kind, ...shape });

  // Eyes. Profile keeps one eye only, on the face side.
  const eyeShape = (x, r) => {
    if (expr.eyes === "closed") {
      return { type: "arc", x: r1(x), y: r1(cy + g.eyeY), rx: r1(r * 1.5), ry: r1(r), stroke: true };
    }
    return { type: "dot", x: r1(x), y: r1(cy + g.eyeY), rx: r1(r), ry: r1(r * 1.4) };
  };
  const eyeR = expr.eyes === "wide" ? g.eyeWideR : g.eyeR;
  if (view === "profile") {
    push("eye", eyeShape(faceCx + g.eyeDX, eyeR));
  } else {
    // Three-quarter: the far eye shrinks (probe B2). Front: both full.
    const farR = view === "three-quarter" ? r1(eyeR * 0.67) : eyeR;
    push("eye", eyeShape(faceCx - g.eyeDX, farR));
    push("eye", eyeShape(faceCx + g.eyeDX, eyeR));
  }

  // Nose: one small flat pink oval, wider than tall (M31).
  push("nose", { type: "ellipse", x: r1(faceCx), y: r1(cy + g.noseY), rx: r1(g.noseW / 2), ry: r1(g.noseH / 2), fill: "nose" });

  // Small dark mark under the nose (M36).
  push("mark", { type: "rect", x: r1(faceCx - g.markW / 2), y: r1(cy + g.markY - g.markH / 2), w: r1(g.markW), h: r1(g.markH) });

  // Mouth: one curve whose shape changes with the feeling (M33-M35),
  // or with the mouth override when one is given (Gap 2). The type
  // comes from mouthType; the vertical size is scaled by openFactor,
  // which is 1 for the expression mouth, so that path is unchanged.
  if (mouthType === "open") {
    push("mouth", {
      type: "open",
      x: r1(faceCx),
      y: r1(cy + g.smileY),
      w: r1(g.smileW * 0.8),
      h: r1(g.smileDepth * 2.5 * openFactor),
    });
  } else if (mouthType === "oval") {
    push("mouth", { type: "oval", x: r1(faceCx), y: r1(cy + g.smileY + g.smileDepth), rx: r1(g.noseW * 0.67), ry: r1(g.smileDepth * 0.9 * openFactor) });
  } else {
    push("mouth", {
      type: "smile",
      x1: r1(faceCx - g.smileW / 2),
      y1: r1(cy + g.smileY),
      x2: r1(faceCx + g.smileW / 2),
      y2: r1(cy + g.smileY),
      cx: r1(faceCx),
      cy: r1(cy + g.smileY + g.smileDepth * 1.6 * openFactor),
      stroke: r1(g.smileStroke),
    });
  }

  // Brows, only for the surprised expression.
  if (expr.brows) {
    push("brow", { type: "arc", x: r1(faceCx - g.eyeDX), y: r1(cy + g.eyeY - 0.1 * H), rx: r1(g.eyeDX * 0.35), ry: r1(0.02 * H), stroke: true });
    push("brow", { type: "arc", x: r1(faceCx + g.eyeDX), y: r1(cy + g.eyeY - 0.1 * H), rx: r1(g.eyeDX * 0.35), ry: r1(0.02 * H), stroke: true });
  }

  // Whiskers: 3 per cheek, starting inside the face and crossing the
  // head outline (M37, M76). Profile keeps the near cheek only.
  const sides = view === "profile" ? [1] : [-1, 1];
  for (const side of sides) {
    for (let i = 0; i < 3; i++) {
      push("whisker", {
        type: "line",
        x1: r1(cx + side * g.whiskerStartX),
        y1: r1(cy + g.whiskerYs[i]),
        x2: r1(cx + side * g.whiskerTipX),
        y2: r1(cy + g.whiskerTipYs[i]),
      });
    }
  }

  // Count check: the set must hold exactly the count for the view.
  // Brows are part of the surprised expression, not the 11-mark set:
  // the set counts eyes, nose, mark, mouth, whiskers only.
  const setCount = marks.filter((m) => m.kind !== "brow").length;
  const expected = FACE_COUNT[view];
  if (setCount !== expected) {
    throw new Error(`FACE_COUNT: built ${setCount} face marks for view "${view}", expected ${expected}`);
  }
  return { marks, count: setCount, brows: marks.filter((m) => m.kind === "brow").length, view, expression, headW: H, mouthShape: mouthType, mouthOpen: overrideOpen };
}

// Render the mark set as SVG fragments, in the spec palette.
export function faceSVG(marks, palette) {
  const ink = palette.outline;
  const nose = palette.nose;
  const out = [];
  for (const m of marks) {
    if (m.kind === "eye" && m.type === "dot") {
      out.push(`<path d="${bezierEllipsePath(m.x, m.y, m.rx, m.ry)}" fill="${ink}"/>`);
    } else if (m.kind === "eye" && m.type === "arc") {
      out.push(`<path d="M ${r1(m.x - m.rx)},${m.y} Q ${m.x},${r1(m.y - m.ry * 2)} ${r1(m.x + m.rx)},${m.y}" fill="none" stroke="${ink}" stroke-width="5" stroke-linecap="round"/>`);
    } else if (m.kind === "brow") {
      out.push(`<path d="M ${r1(m.x - m.rx)},${m.y} Q ${m.x},${r1(m.y - m.ry * 2)} ${r1(m.x + m.rx)},${m.y}" fill="none" stroke="${ink}" stroke-width="4" stroke-linecap="round"/>`);
    } else if (m.kind === "nose") {
      out.push(`<path d="${bezierEllipsePath(m.x, m.y, m.rx, m.ry)}" fill="${nose}" stroke="${ink}" stroke-width="3"/>`);
    } else if (m.kind === "mark") {
      out.push(`<rect x="${m.x}" y="${m.y}" width="${m.w}" height="${m.h}" rx="2" fill="${ink}"/>`);
    } else if (m.kind === "mouth" && m.type === "smile") {
      out.push(`<path d="M ${m.x1},${m.y1} Q ${m.cx},${m.cy} ${m.x2},${m.y2}" fill="none" stroke="${ink}" stroke-width="${m.stroke}" stroke-linecap="round"/>`);
    } else if (m.kind === "mouth" && m.type === "open") {
      out.push(`<path d="M ${r1(m.x - m.w / 2)},${m.y} Q ${m.x},${r1(m.y - 2)} ${r1(m.x + m.w / 2)},${m.y} Q ${r1(m.x + m.w * 0.45)},${r1(m.y + m.h)} ${m.x},${r1(m.y + m.h)} Q ${r1(m.x - m.w * 0.45)},${r1(m.y + m.h)} ${r1(m.x - m.w / 2)},${m.y} Z" fill="#7a2e2e" stroke="${ink}" stroke-width="5" stroke-linejoin="round"/>`);
    } else if (m.kind === "mouth" && m.type === "oval") {
      out.push(`<ellipse cx="${m.x}" cy="${m.y}" rx="${m.rx}" ry="${m.ry}" fill="#7a2e2e" stroke="${ink}" stroke-width="4"/>`);
    } else if (m.kind === "whisker") {
      out.push(`<line x1="${m.x1}" y1="${m.y1}" x2="${m.x2}" y2="${m.y2}" stroke="${ink}" stroke-width="2" stroke-linecap="round"/>`);
    }
  }
  return out.join("\n");
}
