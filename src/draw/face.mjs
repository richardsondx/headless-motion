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
import { bezierEllipsePath, earTurnParams, earBaseTip } from "./part.mjs";

// Expected mark count per view. Front and three-quarter keep all 11.
// Profile drops the far eye and the 3 far whiskers, by rule.
export const FACE_COUNT = Object.freeze({ front: 11, "three-quarter": 11, profile: 7 });

export const EXPRESSIONS = Object.freeze({
  neutral: { eyes: "dots", mouth: "smile", brows: false },
  happy: { eyes: "closed", mouth: "open", brows: false },
  surprised: { eyes: "wide", mouth: "o", brows: "raised" },
  sleepy: { eyes: "closed", mouth: "o", brows: false },
  // DV-1 (Dec 5, 2026): the set grows from 4 to 8. Each new entry
  // differs from every other by a mark shape change or a mark move
  // of at least 0.02H, measured by the DV-1 checker
  // (src/draw/face-check.mjs), never by label alone.
  sad: { eyes: "dots", mouth: "frown", brows: "sad" },
  angry: { eyes: "dots", mouth: "flat", brows: "angry" },
  scared: { eyes: "wide", mouth: "o", brows: "scared", mouthScale: 0.55 },
  thinking: { eyes: "dots", mouth: "flat", brows: "thinking", mouthDX: 0.04 },
  // Item 4 (Dec 7, 2026): the set grows from 8 to 10, the full
  // backlog list. proud is a smile under high, slightly arched
  // brows; embarrassed is closed eyes and a flat mouth under
  // worried brows whose inner ends rise. Each differs from every
  // other entry by a mark shape change or a mark move of at least
  // 0.02H under the same EXPRESSION_DISTINCT measure.
  proud: { eyes: "dots", mouth: "smile", brows: "proud" },
  embarrassed: { eyes: "closed", mouth: "flat", brows: "embarrassed" },
});

// Brow geometry per brow style, as fractions of head width H.
// dy is the brow line height above the eye line; tiltInner is the
// vertical offset of the brow's inner end (negative raises it).
export const BROW_STYLES = Object.freeze({
  raised: { dy: -0.1, tiltInner: 0 },
  scared: { dy: -0.135, tiltInner: 0 },
  sad: { dy: -0.085, tiltInner: -0.03 },
  angry: { dy: -0.075, tiltInner: 0.032 },
  thinking: { dy: -0.1, tiltInner: 0, asym: -0.035 },
  proud: { dy: -0.12, tiltInner: 0.012 },
  embarrassed: { dy: -0.095, tiltInner: -0.045 },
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
  // DV-1 expression geometry: a mouth scale and a sideways mouth
  // shift, in fractions of H, from the expression table. Both are
  // neutral (1 / 0) for the original four expressions, and a mouth
  // override replaces the expression mouth, so it clears them too.
  const mouthScale = overrideShape ? 1 : (expr.mouthScale ?? 1);
  const mouthDX = overrideShape ? 0 : (expr.mouthDX ?? 0) * head.w;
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
  const mouthCx = faceCx + mouthDX;
  if (mouthType === "open") {
    push("mouth", {
      type: "open",
      x: r1(mouthCx),
      y: r1(cy + g.smileY),
      w: r1(g.smileW * 0.8 * mouthScale),
      h: r1(g.smileDepth * 2.5 * openFactor * mouthScale),
    });
  } else if (mouthType === "oval") {
    push("mouth", { type: "oval", x: r1(mouthCx), y: r1(cy + g.smileY + g.smileDepth), rx: r1(g.noseW * 0.67 * mouthScale), ry: r1(g.smileDepth * 0.9 * openFactor * mouthScale) });
  } else if (mouthType === "frown") {
    push("mouth", {
      type: "frown",
      x1: r1(mouthCx - g.smileW * 0.35),
      y1: r1(cy + g.smileY + g.smileDepth),
      x2: r1(mouthCx + g.smileW * 0.35),
      y2: r1(cy + g.smileY + g.smileDepth),
      cx: r1(mouthCx),
      cy: r1(cy + g.smileY - g.smileDepth * 0.9),
      stroke: r1(g.smileStroke),
    });
  } else if (mouthType === "flat") {
    push("mouth", {
      type: "flat",
      x1: r1(mouthCx - g.smileW * 0.3),
      y1: r1(cy + g.smileY + g.smileDepth * 0.6),
      x2: r1(mouthCx + g.smileW * 0.3),
      y2: r1(cy + g.smileY + g.smileDepth * 0.6),
      stroke: r1(g.smileStroke),
    });
  } else {
    push("mouth", {
      type: "smile",
      x1: r1(mouthCx - g.smileW / 2),
      y1: r1(cy + g.smileY),
      x2: r1(mouthCx + g.smileW / 2),
      y2: r1(cy + g.smileY),
      cx: r1(mouthCx),
      cy: r1(cy + g.smileY + g.smileDepth * 1.6 * openFactor),
      stroke: r1(g.smileStroke),
    });
  }

  // Brows, for the expressions whose table entry names a brow style.
  // The original raised brow (surprised) keeps its exact old
  // geometry: dy -0.1H, no tilt.
  if (expr.brows) {
    const bs = BROW_STYLES[expr.brows];
    for (const side of [-1, 1]) {
      const asym = side === 1 ? (bs.asym ?? 0) : 0;
      push("brow", {
        type: "arc",
        x: r1(faceCx + side * g.eyeDX),
        y: r1(cy + g.eyeY + (bs.dy + asym) * H),
        rx: r1(g.eyeDX * 0.35),
        ry: r1(0.02 * H),
        tiltInner: r1(bs.tiltInner * H),
        innerSign: side === -1 ? 1 : -1,
        stroke: true,
      });
    }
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
      // tiltInner raises or lowers the inner end (the end nearer the
      // head centre, x side given by m.innerSign: +1 when the inner
      // end is the right end, -1 when it is the left end).
      const t = m.tiltInner || 0;
      const yL = r1(m.y + (m.innerSign === -1 ? t : 0));
      const yR = r1(m.y + (m.innerSign === 1 ? t : 0));
      out.push(`<path d="M ${r1(m.x - m.rx)},${yL} Q ${m.x},${r1(m.y - m.ry * 2)} ${r1(m.x + m.rx)},${yR}" fill="none" stroke="${ink}" stroke-width="4" stroke-linecap="round"/>`);
    } else if (m.kind === "muzzle") {
      out.push(`<path d="${bezierEllipsePath(m.x, m.y, m.rx, m.ry)}" fill="none" stroke="${ink}" stroke-width="2" stroke-dasharray="5 4" opacity="0.55"/>`);
    } else if (m.kind === "chin") {
      out.push(`<circle cx="${m.x}" cy="${m.y}" r="2.5" fill="${ink}"/>`);
    } else if (m.kind === "nose") {
      out.push(`<path d="${bezierEllipsePath(m.x, m.y, m.rx, m.ry)}" fill="${nose}" stroke="${ink}" stroke-width="3"/>`);
    } else if (m.kind === "mark") {
      out.push(`<rect x="${m.x}" y="${m.y}" width="${m.w}" height="${m.h}" rx="2" fill="${ink}"/>`);
    } else if (m.kind === "mouth" && m.type === "frown") {
      out.push(`<path d="M ${m.x1},${m.y1} Q ${m.cx},${m.cy} ${m.x2},${m.y2}" fill="none" stroke="${ink}" stroke-width="${m.stroke}" stroke-linecap="round"/>`);
    } else if (m.kind === "mouth" && m.type === "flat") {
      out.push(`<path d="M ${m.x1},${m.y1} L ${m.x2},${m.y2}" fill="none" stroke="${ink}" stroke-width="${m.stroke}" stroke-linecap="round"/>`);
    } else if (m.kind === "mouth" && m.type === "smile") {
      out.push(`<path d="M ${m.x1},${m.y1} Q ${m.cx},${m.cy} ${m.x2},${m.y2}" fill="none" stroke="${ink}" stroke-width="${m.stroke}" stroke-linecap="round"/>`);
    } else if (m.kind === "mouth" && m.type === "open") {
      out.push(`<path d="M ${r1(m.x - m.w / 2)},${m.y} Q ${m.x},${r1(m.y - 2)} ${r1(m.x + m.w / 2)},${m.y} Q ${r1(m.x + m.w * 0.45)},${r1(m.y + m.h)} ${m.x},${r1(m.y + m.h)} Q ${r1(m.x - m.w * 0.45)},${r1(m.y + m.h)} ${r1(m.x - m.w / 2)},${m.y} Z" fill="#7a2e2e" stroke="${ink}" stroke-width="5" stroke-linejoin="round"/>`);
    } else if (m.kind === "mouth" && m.type === "oval") {
      out.push(`<ellipse cx="${m.x}" cy="${m.y}" rx="${m.rx}" ry="${m.ry}" fill="#7a2e2e" stroke="${ink}" stroke-width="4"/>`);
    } else if (m.kind === "whisker") {
      // DV-5: a faded far cheek set carries its opacity into the SVG.
      const op = typeof m.opacity === "number" && m.opacity < 1 ? ` opacity="${m.opacity}"` : "";
      out.push(`<line x1="${m.x1}" y1="${m.y1}" x2="${m.x2}" y2="${m.y2}" stroke="${ink}" stroke-width="2" stroke-linecap="round"${op}/>`);
    }
  }
  return out.join("\n");
}

// ------------------------------------------------------------------
// DV-1 face model (Dec 5, 2026). The legacy face() above keeps its
// three named views and its exact mark geometry; the model below is
// the continuous version the drawing curriculum asks for: a muzzle
// block, an eye pair placed from the muzzle and the head outline, a
// brow pair with its own control, a chin point, a gaze control, and
// a turn band table in steps of 0.1 that names which parts show,
// shrink, or drop per band. Numbers and provenance: refs/face/.
//
// Band rules, corrected Dec 5, 2026 (owner correction on PR #8).
//
// Turn direction: turn 0 is front, turn 1 is a true profile facing
// +x (the face centre shifts by turn * 0.2H toward +x). The FAR side
// is the facing side, +1: a point on the +x side of the front face
// rotates away from the viewer as the head turns toward +x, while a
// point on the -x side rotates toward the viewer. The first DV-1
// table shrank side -1, the near side, which is why the proof sheet
// shrank the wrong ear and the wrong eye. Provenance for the
// corrected table: refs/face/README.md and numbers.json (external
// head-turn construction, numbers only).
//
// - Far eye: narrower than the near eye, and closer to the centre
//   line (external: far eye about 2/3 to 3/4 of near width at a
//   three-quarter turn, centre line moved about 2/3 toward the far
//   side). Width scale 1 - 0.55 * turn, floored at 0.7: the floor is
//   the cartoon readability rule, both eyes stay solid until a true
//   profile. Height is not scaled, so the width scale is also the
//   visible area ratio: at turn 0.85 it is 0.7, over the 0.6 bar.
// - Far ear: the far ear is the smaller one at every turn above 0.
//   Linear scale 1 - 0.3 * turn on side +1; the near ear (side -1)
//   keeps scale 1. Ear area ratio is the square of the scale.
// - Drop point: far eye, far brow, and the far whisker set drop
//   at the profile band, turn 0.95 and up (external rule, 3 refs:
//   three-quarter keeps both eyes, profile shows one eye). Ears
//   never drop: dorsal cat ears show in profile, offset (2 cat
//   refs; human-head refs disagree, recorded in refs/face).
// - Coherence (owner correction 2, Dec 5, 2026): counts alone
//   passed an incoherent profile, a front oval with profile marks
//   and whiskers opposite the muzzle. The band now also names the
//   outline class per turn, and the checker grades coherence:
//   every directional part agrees on the facing side, and the
//   outline class matches the band. See face-check.mjs.

export const TURN_BAND_STEP = 0.1;
// Superseded by PROFILE_TURN (0.95) in the coherence fix, Dec 5,
// 2026: kept as a name so old imports fail on value, not on load.
export const FAR_DROP_TURN = 0.95;
export const FAR_SIDE = 1;

export const PROFILE_TURN = 0.95;

export function outlineClassFor(turn) {
  if (turn < 0.25) return "front";
  if (turn < PROFILE_TURN) return "three-quarter";
  return "profile";
}

// Turned head width as a fraction of the front width, from the
// measured widths M39-M41 (217, 182, 169 at turns 0, 0.5, 1).
export function turnedWidthFrac(turn) {
  const w05 = 182 / 217;
  const w1 = 169 / 217;
  if (turn <= 0.5) return 1 + (w05 - 1) * (turn / 0.5);
  return w05 + (w1 - w05) * ((turn - 0.5) / 0.5);
}

export function bandFor(turn) {
  if (typeof turn !== "number" || !Number.isFinite(turn) || turn < 0 || turn > 1) {
    throw new Error(`FACE_MODEL: turn must be a finite number in 0..1, got ${turn}`);
  }
  const profile = turn >= PROFILE_TURN;
  const farScale = Math.round(Math.max(0.7, 1 - 0.55 * turn) * 1000) / 1000;
  return Object.freeze({
    from: Math.floor(turn / TURN_BAND_STEP) * TURN_BAND_STEP,
    outlineClass: outlineClassFor(turn),
    // Profile outline protrusion at the muzzle row, from the
    // profile head anchors in part.mjs (front x 0.734U at the
    // muzzle row vs 0.672U at the eye row, M41 / probe B2).
    muzzleProtrusionFrac: profile ? 0.062 : 0,
    eyes: profile ? 1 : 2,
    farEyeScale: farScale,
    // DV-5: the far brow foreshortens like the far eye, width
    // only, by the same scale.
    browFarScale: farScale,
    // DV-5: the far cheek (whisker) set fades by this factor
    // before profile instead of dropping in one step. The factor
    // 1 - 0.55 * turn is a stated engineering choice matching
    // the far-eye slope (0.55), recorded as an engineering
    // choice in refs/face, like the R-H5 precedent in refs/hand.
    // It is not a measured number.
    cheekFadeFar: Math.round((1 - 0.55 * turn) * 1000) / 1000,
    brows: profile ? 1 : 2,
    // Ears never drop: this character's ears are dorsal triangles,
    // and cat profile references show both ears, offset, in a side
    // view (refs/face, EXT-7 and EXT-8). Human-head references
    // disagree; the disagreement is recorded in refs/face/README.md.
    ears: 2,
    earFarScale: Math.round((1 - 0.3 * turn) * 1000) / 1000,
    whiskerSides: profile ? 1 : 2,
    whiskerSide: profile ? 1 : 0,
  });
}

export const TURN_BANDS = Object.freeze(
  Array.from({ length: 11 }, (_, i) => bandFor(i / 10)),
);

// Muzzle block and chin, as fractions of head width H. The muzzle is
// the block the nose and mouth sit on: nose centre +0.032H (M32),
// mouth line +0.1H (M33), so the block spans roughly -0.03H to
// +0.15H vertically; its width is set so both mouth corners (smile
// 0.21H wide, M33) stay inside it at front.
export const MUZZLE = Object.freeze({ w: 0.34, h: 0.2, cy: 0.06 });
export const CHIN_Y = 0.165;

// Eye centres the model aims at, before gaze. The pair centre
// shifts by turn * 0.2H, the same shift face() has always applied
// (M29/M30 at turn 0). The spacing is asymmetric after the Dec 5
// correction: the far eye (side +1) sits closer to the centre line
// than the near eye, because the far half of the face compresses
// (external head-turn construction, refs/face). Near offset scales
// by (1 - 0.15 * turn), far offset by (1 - 0.5 * turn).
export function eyeTargets(head, turn) {
  const H = head.w;
  const g = markGeometry(H);
  const cx = head.cx + turn * 0.2 * H;
  const dxNear = g.eyeDX * (1 - 0.15 * turn);
  const dxFar = g.eyeDX * (1 - 0.5 * turn);
  const y = head.cy + g.eyeY;
  const band = bandFor(turn);
  // Profile: the one visible eye is the facing-side eye, near the
  // front edge (refs/face, EXT-1, EXT-5, EXT-9). The first version
  // returned the back-side eye, so the profile eye sat behind the
  // centre line while the nose sat in front of it.
  if (band.eyes === 1) return [{ x: r1(cx + dxFar), y: r1(y), side: 1 }];
  return [
    { x: r1(cx - dxNear), y: r1(y), side: -1 },
    { x: r1(cx + dxFar), y: r1(y), side: 1 },
  ];
}

// DV-5 ear geometry (Dec 5, 2026). Per ear: the base centre sits
// ON the turned head outline ellipse, and the tip lies outward
// from the head centre through the base. Head aspect: head
// height = head width * (1.6875 / 1.7) (LAYOUT head h 1.6875U
// over w 1.7U). Turned outline ellipse: rx = turnedWidthFrac
// (turn) * H / 2, ry = H * (1.6875 / 1.7) / 2. The migration and
// foreshortening numbers come from the shared model in part.mjs
// (earTurnParams / earBaseTip), so the descriptors here and the
// ear paths there cannot drift: front base offsets -0.657U
// (near, side -1) and +0.55U (far, side +1) relative to the head
// centre, migrating linearly to -0.06H and 0H at profile, so
// at turn 0.95 and up both bases sit at or behind head centre
// + 0.02H (refs/face EXT-1, EXT-5, EXT-6, EXT-11 to EXT-13).
// scale keeps the band value (earFarScale on the far ear, 1 on
// the near ear) for compatibility; heightScale is the same
// number, widthScale is the width-only foreshortening.
// width and height are the ear's ABSOLUTE size in px (the same
// units as baseX/baseY), computed by the same rule as the drawn
// ear paths in part.mjs: for turn above 0 the far ear's width
// and height come from the NEAR ear's front dimensions times
// the scales, so the far ear's widthScale and heightScale are
// ratios to the NEAR ear's front size, and the far ear is
// strictly smaller than the near ear in absolute size at every
// turn above 0. The near ear's absolutes are its own front size.
export function earAtTurn(head, turn) {
  const band = bandFor(turn);
  const H = head.w;
  const rx = (turnedWidthFrac(turn) * H) / 2;
  const ry = (H * (1.6875 / 1.7)) / 2;
  return earTurnParams(turn).map((p) => {
    const b = earBaseTip(head.cx, head.cy, rx, ry, p, H);
    return {
      side: p.side,
      visible: true,
      scale: p.side === 1 ? band.earFarScale : 1,
      widthScale: p.widthScale,
      heightScale: p.heightScale,
      // frontWidthU is a fraction of U and H = 1.7U, so the
      // absolute width in px is frontWidthU * (H / 1.7) * scale.
      width: r1(p.frontWidthU * (H / 1.7) * p.widthScale),
      height: r1(p.frontHeightH * H * p.heightScale),
      baseX: r1(b.baseX),
      baseY: r1(b.baseY),
      tipX: r1(b.tipX),
      tipY: r1(b.tipY),
    };
  });
}

// The continuous face: same mark kinds as face(), placed by the
// band table at any turn in 0..1, plus the muzzle block, the chin
// point, ear descriptors (visible and scale per band; the ear paths
// themselves stay in part.mjs until DV-5), and an optional gaze.
// opts.gaze is an absolute {x, y} target point: both eye centres
// offset toward it by at most 0.03H, and the result reports the
// offset and its angle so the checker can measure gaze direction.
export function faceAtTurn(head, turn, expression = "neutral", opts = {}) {
  if (!head || typeof head.cx !== "number" || typeof head.cy !== "number" || typeof head.w !== "number") {
    throw new Error("FACE_MODEL: head needs numeric cx, cy, and w");
  }
  const expr = EXPRESSIONS[expression];
  if (!expr) {
    throw new Error(`FACE_MODEL: unknown expression "${expression}"; known: ${Object.keys(EXPRESSIONS).join(", ")}`);
  }
  const band = bandFor(turn);
  const H = head.w;
  const g = markGeometry(H);
  const cx = head.cx;
  const cy = head.cy;
  const faceCx = cx + turn * 0.2 * H;
  // DV-6: the family muzzle length. opts.muzzleScale wins, then
  // a muzzleScale carried on the head descriptor (the body
  // family checker sets it from the plan), else 1. At 1 every
  // muzzle and nose number below is exactly the pre-DV-6 number.
  const muzzleScale = opts.muzzleScale ?? head.muzzleScale ?? 1;
  if (typeof muzzleScale !== "number" || !Number.isFinite(muzzleScale) || muzzleScale <= 0) {
    throw new Error(`FACE_MODEL: muzzleScale must be a finite positive number, got ${JSON.stringify(muzzleScale)}`);
  }

  // Gaze offset: direction from the eye-pair centre to the target,
  // magnitude capped at 0.03H.
  let gaze = null;
  if (opts.gaze !== undefined && opts.gaze !== null) {
    const t = opts.gaze;
    if (typeof t.x !== "number" || typeof t.y !== "number" || !Number.isFinite(t.x) || !Number.isFinite(t.y)) {
      throw new Error(`FACE_MODEL: gaze target needs finite numeric x and y, got ${JSON.stringify(t)}`);
    }
    const mid = eyeTargets(head, turn).reduce((a, e) => ({ x: a.x + e.x, y: a.y + e.y }), { x: 0, y: 0 });
    const n = band.eyes;
    const mx = mid.x / n;
    const my = mid.y / n;
    const vx = t.x - mx;
    const vy = t.y - my;
    const dist = Math.hypot(vx, vy);
    if (dist > 0) {
      const mag = Math.min(0.03 * H, dist);
      gaze = {
        dx: r1((vx / dist) * mag),
        dy: r1((vy / dist) * mag),
        angleDeg: Math.round(((Math.atan2(vy, vx) * 180) / Math.PI) * 10) / 10,
      };
    } else {
      gaze = { dx: 0, dy: 0, angleDeg: 0 };
    }
  }
  const gx = gaze ? gaze.dx : 0;
  const gy = gaze ? gaze.dy : 0;

  const marks = [];
  const push = (kind, shape) => marks.push({ kind, ...shape });

  // Muzzle block and chin point. In profile the whole muzzle
  // cluster (muzzle, nose, mouth, chin) moves to the front of the
  // head: the muzzle tip and the nose tip pass the front edge of
  // the turned outline, and the back of the head stays one curve
  // with no marks on it (refs/face, EXT-1, EXT-4, EXT-9).
  const profile = band.outlineClass === "profile";
  const muzzleCx = profile ? faceCx + 0.12 * H * muzzleScale : faceCx + (muzzleScale - 1) * 0.025 * H;
  const muzzleRx = (profile ? 0.14 * H : ((MUZZLE.w * H) / 2) * (1 - 0.25 * turn)) * muzzleScale;
  const noseX = profile ? faceCx + 0.2 * H * muzzleScale : faceCx + (muzzleScale - 1) * 0.05 * H;
  push("muzzle", {
    type: "ellipse",
    x: r1(muzzleCx),
    y: r1(cy + MUZZLE.cy * H),
    rx: r1(muzzleRx),
    ry: r1((MUZZLE.h * H) / 2),
  });
  push("chin", { type: "point", x: r1(muzzleCx), y: r1(cy + CHIN_Y * H) });

  // Eyes at the model targets, far eye scaled by the band.
  const eyeR = expr.eyes === "wide" ? g.eyeWideR : g.eyeR;
  const eyeShape = (x, y, r) => {
    if (expr.eyes === "closed") {
      return { type: "arc", x: r1(x), y: r1(y), rx: r1(r * 1.5), ry: r1(r), stroke: true };
    }
    return { type: "dot", x: r1(x), y: r1(y), rx: r1(r), ry: r1(r * 1.4) };
  };
  for (const t of eyeTargets(head, turn)) {
    const shape = eyeShape(t.x + gx, t.y + gy, eyeR);
    if (t.side === FAR_SIDE) {
      // Far eye: width scales by the band, height stays at the near
      // height, so the visible area ratio equals farEyeScale and
      // the eye stays a solid dot until a true profile.
      shape.rx = r1(shape.rx * band.farEyeScale);
    }
    push("eye", { ...shape, side: t.side });
  }

  // Nose and the small mark under it, as in face().
  push("nose", { type: "ellipse", x: r1(noseX), y: r1(cy + g.noseY), rx: r1(g.noseW / 2), ry: r1(g.noseH / 2), fill: "nose" });
  push("mark", { type: "rect", x: r1(noseX - g.markW / 2), y: r1(cy + g.markY - g.markH / 2), w: r1(g.markW), h: r1(g.markH) });

  // Mouth from the expression, with its DV-1 scale and shift. In
  // profile the mouth sits on the shifted muzzle block.
  const mouthScale = expr.mouthScale ?? 1;
  const mouthCx = muzzleCx + (expr.mouthDX ?? 0) * H;
  const mouthType = expr.mouth === "o" ? "oval" : expr.mouth;
  if (mouthType === "open") {
    push("mouth", { type: "open", x: r1(mouthCx), y: r1(cy + g.smileY), w: r1(g.smileW * 0.8 * mouthScale), h: r1(g.smileDepth * 2.5 * mouthScale) });
  } else if (mouthType === "oval") {
    push("mouth", { type: "oval", x: r1(mouthCx), y: r1(cy + g.smileY + g.smileDepth), rx: r1(g.noseW * 0.67 * mouthScale), ry: r1(g.smileDepth * 0.9 * mouthScale) });
  } else if (mouthType === "frown") {
    push("mouth", { type: "frown", x1: r1(mouthCx - g.smileW * 0.35), y1: r1(cy + g.smileY + g.smileDepth), x2: r1(mouthCx + g.smileW * 0.35), y2: r1(cy + g.smileY + g.smileDepth), cx: r1(mouthCx), cy: r1(cy + g.smileY - g.smileDepth * 0.9), stroke: r1(g.smileStroke) });
  } else if (mouthType === "flat") {
    push("mouth", { type: "flat", x1: r1(mouthCx - g.smileW * 0.3), y1: r1(cy + g.smileY + g.smileDepth * 0.6), x2: r1(mouthCx + g.smileW * 0.3), y2: r1(cy + g.smileY + g.smileDepth * 0.6), stroke: r1(g.smileStroke) });
  } else {
    push("mouth", { type: "smile", x1: r1(mouthCx - g.smileW / 2), y1: r1(cy + g.smileY), x2: r1(mouthCx + g.smileW / 2), y2: r1(cy + g.smileY), cx: r1(mouthCx), cy: r1(cy + g.smileY + g.smileDepth * 1.6), stroke: r1(g.smileStroke) });
  }

  // Brows: count from the band, geometry from the brow style.
  if (expr.brows) {
    const bs = BROW_STYLES[expr.brows];
    const targets = eyeTargets(head, turn);
    const browTargets = band.brows === 1 ? targets.filter((t) => t.side === 1) : targets;
    for (const t of browTargets) {
      const asym = t.side === 1 ? (bs.asym ?? 0) : 0;
      push("brow", {
        type: "arc",
        side: t.side,
        x: r1(t.x + gx),
        y: r1(t.y + gy + (bs.dy + asym) * H),
        // DV-5: the far brow (side +1) foreshortens like the far
        // eye, width only, by band.browFarScale. Near brow as was.
        rx: r1(g.eyeDX * 0.35 * (t.side === 1 ? band.browFarScale : 1)),
        ry: r1(0.02 * H),
        tiltInner: r1(bs.tiltInner * H),
        innerSign: t.side === -1 ? 1 : -1,
        stroke: true,
      });
    }
  }

  // Whiskers grow from the muzzle (refs/face, EXT-7, EXT-9), so
  // the set that remains in profile is the FACING-side set (+1),
  // the same side as the muzzle and nose. The first version kept
  // the -1 set, so the whiskers drew opposite the muzzle.
  const sides = band.whiskerSides === 1 ? [1] : [-1, 1];
  for (const side of sides) {
    for (let i = 0; i < 3; i++) {
      const mark = {
        type: "line",
        side,
        x1: r1(cx + side * g.whiskerStartX),
        y1: r1(cy + g.whiskerYs[i]),
        x2: r1(cx + side * g.whiskerTipX),
        y2: r1(cy + g.whiskerTipYs[i]),
      };
      // DV-5: the far cheek set (side +1) fades by the band factor
      // while the head turns, instead of dropping in one step at
      // profile. At profile the far set as a separate set is gone:
      // the one remaining set is the facing set, at full opacity,
      // so no opacity is attached there. The near set (-1) never
      // carries a reduced opacity.
      if (side === 1 && turn > 0 && turn < PROFILE_TURN) {
        mark.opacity = band.cheekFadeFar;
      }
      push("whisker", mark);
    }
  }

  // Ear descriptors per band, with DV-5 geometry (earAtTurn): base
  // on the turned outline, tip outward, width and height scales.
  // The far ear is side +1 (the facing side): it is the smaller one
  // at every turn above 0. Both ears stay visible at every turn,
  // including profile: dorsal cat ears read in a side view
  // (refs/face, EXT-7, EXT-8).
  const ears = earAtTurn(head, turn);

  // Outline descriptor: the class the head outline must take at
  // this turn, and the measured front edges the coherence checker
  // grades against. headFrontX is the front edge of the turned
  // head (turned width from M39-M41); in profile the muzzle tip
  // and the nose tip pass it, before profile they stay inside it.
  const outline = {
    class: band.outlineClass,
    muzzleProtrusionFrac: band.muzzleProtrusionFrac,
    headFrontX: r1(cx + (turnedWidthFrac(turn) * H) / 2),
    muzzleTipX: r1(muzzleCx + muzzleRx),
    noseTipX: r1(noseX + g.noseW / 2),
  };

  return { marks, ears, band, gaze, outline, expression, turn, headW: H, muzzleScale };
}
