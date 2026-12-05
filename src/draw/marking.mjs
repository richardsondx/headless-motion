// marking.mjs — the DV-4 marking layer.
//
// Before DV-4, markings were not an engine feature at all: the
// tiger fishing build (Dec 4) drew stripes as scene-level strokes
// in fixed figure coordinates, placed from one posed frame. Any
// squash, lean, or turn moved the body under the stripes and left
// them behind, and nothing checked them.
//
// A marking here is defined in the local coordinates of one part
// surface (trunk, head, or tail) and named in the character file
// with its count and placement. markingsFor maps each marking
// through the part's own transforms (squash, lean, tilt, turn
// foreshortening, tail spine) to figure coordinates. The checker
// (marking-check.mjs) recomputes the surface points on its own
// and grades the anchors against fixed bars.
//
// Local frames:
// - trunk: across u in -1..1 of the drawn trunk half width, at v
//   in 0..1 from the drawn trunk top to its bottom. The mapping
//   applies the renderer's own trunk transform: rotate and scale
//   about the posed trunk centre, then the fold drop shift.
// - head: across u in -1..1 of the turned head half width
//   (headTurnWidth, so turn foreshortening is inside the frame),
//   at v in 0..1 from head top to bottom. The mapping applies the
//   head shift and the head tilt about the posed head centre.
// - tail: at s in 0..1 along the tail spine, across in -1..1 of
//   the local tail half width. The spine carries the rig tail
//   tip lift, the same spine the renderer draws.
//
// Rules and sources live in refs/marking/ (numbers only, no
// copied art). Summary:
// - R-M1: trunk stripes run transverse to the body axis (across
//   the trunk), not along it.
// - R-M2: tail stripes are bands across the tail (rings),
//   perpendicular to the spine.
// - R-M3: forehead stripes run across the forehead (horizontal
//   on the face), placed high on the head.
// - R-M4: whole-body stripe counts are around 100 on a real
//   tiger and vary by individual; the model's per-part counts
//   are a named stylisation, not a measured bar.
// - R-M5: the pattern sits in the skin and stays fixed to the
//   animal, so a marking keeps its surface point when the part
//   moves. This is the rule the anchor bar grades.

import { LAYOUT, headTurnWidth, defaultTailSpine } from "./part.mjs";

const r1 = (n) => Math.round(n * 10) / 10;

export const MARKING_PARTS = Object.freeze(["trunk", "head", "tail"]);
export const MARKING_KINDS = Object.freeze(["stripe", "spot", "patch"]);

export const MARKING_RULES = Object.freeze({
  // Default stripe direction per part, in local degrees: 0 runs
  // along the across axis, 90 along the part's long axis.
  defaultAngleDeg: Object.freeze({ trunk: 0, head: 90, tail: 0 }),
  // A stripe's length is a share of the part width at its anchor.
  maxLenFrac: 0.9,
});

// Validate one character-file marking spec and return a frozen
// copy with defaults filled. Errors are named MARKING_SPEC.
export function validateMarking(entry, index = 0) {
  const where = `markings[${index}]`;
  if (!entry || typeof entry !== "object") throw new Error(`MARKING_SPEC: ${where} must be an object`);
  if (!MARKING_PARTS.includes(entry.part)) throw new Error(`MARKING_SPEC: ${where}.part must be one of ${MARKING_PARTS.join("/")}, got ${entry.part}`);
  if (!MARKING_KINDS.includes(entry.kind)) throw new Error(`MARKING_SPEC: ${where}.kind must be one of ${MARKING_KINDS.join("/")}, got ${entry.kind}`);
  const at = entry.at;
  if (typeof at !== "number" || at < 0 || at > 1) throw new Error(`MARKING_SPEC: ${where}.at must be 0 to 1, got ${at}`);
  const across = entry.across ?? 0;
  if (typeof across !== "number" || across < -1 || across > 1) throw new Error(`MARKING_SPEC: ${where}.across must be -1 to 1, got ${across}`);
  const len = entry.len ?? 0.3;
  if (typeof len !== "number" || len <= 0 || len > MARKING_RULES.maxLenFrac) {
    throw new Error(`MARKING_SPEC: ${where}.len must be above 0 and at most ${MARKING_RULES.maxLenFrac}, got ${len}`);
  }
  return Object.freeze({
    part: entry.part,
    kind: entry.kind,
    at,
    across,
    len,
    angleDeg: entry.angleDeg ?? MARKING_RULES.defaultAngleDeg[entry.part],
    width: entry.width ?? 0.055, // stroke width or minor radius, share of U.
  });
}

export function validateMarkings(spec) {
  if (!Array.isArray(spec)) throw new Error("MARKING_SPEC: markings must be an array");
  return spec.map((e, i) => validateMarking(e, i));
}

// The marking set named in a character file: character.markings,
// validated. A character with no markings field has none.
export function markingsFromCharacter(character) {
  if (!character || character.markings === undefined) return [];
  return validateMarkings(character.markings);
}

// The tiger set, matching the counts the Dec 4 tiger fishing
// build drew by hand (3 forehead, 4 trunk, 3 tail), now in part
// local coordinates. Placements follow R-M1 to R-M3.
export const TIGER_MARKINGS = Object.freeze(
  validateMarkings([
    // Forehead: three short stripes high on the head (R-M3).
    { part: "head", kind: "stripe", at: 0.14, across: -0.38, len: 0.14, angleDeg: 90 },
    { part: "head", kind: "stripe", at: 0.12, across: 0, len: 0.14, angleDeg: 90 },
    { part: "head", kind: "stripe", at: 0.14, across: 0.38, len: 0.14, angleDeg: 90 },
    // Trunk: two transverse stripes on each side (R-M1).
    { part: "trunk", kind: "stripe", at: 0.3, across: -0.58, len: 0.3, angleDeg: 0 },
    { part: "trunk", kind: "stripe", at: 0.52, across: -0.62, len: 0.3, angleDeg: 0 },
    { part: "trunk", kind: "stripe", at: 0.3, across: 0.58, len: 0.3, angleDeg: 0 },
    { part: "trunk", kind: "stripe", at: 0.52, across: 0.62, len: 0.3, angleDeg: 0 },
    // Tail: three bands across the spine (R-M2).
    { part: "tail", kind: "stripe", at: 0.28, across: 0, len: 0.8, angleDeg: 0 },
    { part: "tail", kind: "stripe", at: 0.52, across: 0, len: 0.8, angleDeg: 0 },
    { part: "tail", kind: "stripe", at: 0.76, across: 0, len: 0.8, angleDeg: 0 },
  ]),
);

// ---- Part frames, rest geometry (figure coordinates). ----

function trunkRestFrame(plan, bodyTurn) {
  const U = plan.U;
  const foreshorten = bodyTurn <= 0.5 ? 1 - 0.7 * bodyTurn : 0.65 - 0.66 * (bodyTurn - 0.5);
  return {
    cx: LAYOUT.trunk.cx * U,
    cy: (LAYOUT.trunk.cy - 0.0625) * U,
    rx: (plan.trunkW * foreshorten) / 2,
    ry: (plan.trunkH + 0.125 * U) / 2,
  };
}

function headRestFrame(plan, turn) {
  const U = plan.U;
  return {
    cx: LAYOUT.head.cx * U,
    cy: LAYOUT.head.cy * U,
    rx: headTurnWidth(plan, turn) / 2,
    ry: plan.headH / 2,
  };
}

function tailSpinePosed(plan, posed) {
  const spec = defaultTailSpine(plan);
  const spine = spec.spine.map(([x, y], i) => (i === spec.spine.length - 1 ? [x, y - (posed.tailTipLift ?? 0)] : [x, y]));
  return { spine, widths: spec.widths };
}

// Interpolate a point and width along the tail spine at s.
function tailAt(plan, posed, s) {
  const { spine, widths } = tailSpinePosed(plan, posed);
  const pos = s * (spine.length - 1);
  const i = Math.min(Math.floor(pos), spine.length - 2);
  const t = pos - i;
  const [x0, y0] = spine[i];
  const [x1, y1] = spine[i + 1];
  const x = x0 + (x1 - x0) * t;
  const y = y0 + (y1 - y0) * t;
  const w = widths[i] + (widths[i + 1] - widths[i]) * t;
  let tx = x1 - x0;
  let ty = y1 - y0;
  const m = Math.hypot(tx, ty) || 1;
  tx /= m;
  ty /= m;
  return { x, y, w, tx, ty, nx: -ty, ny: tx };
}

function rotate(px, py, cx, cy, deg) {
  if (!deg) return { x: px, y: py };
  const rad = (deg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const dx = px - cx;
  const dy = py - cy;
  return { x: cx + dx * cos - dy * sin, y: cy + dx * sin + dy * cos };
}

// Map one local point of a part to figure coordinates, through
// the same transforms the renderer applies to that part.
export function markingSurfacePoint(plan, posed, entry) {
  const U = plan.U;
  if (entry.part === "trunk") {
    const f = trunkRestFrame(plan, posed.params.bodyTurn ?? 0);
    const rest = { x: f.cx + entry.across * f.rx, y: f.cy + (entry.at - 0.5) * 2 * f.ry };
    // Renderer trunk group: translate(posed centre) rotate(lean)
    // scale(squash) translate(-posed centre), then translate(0, drop).
    const cx = posed.trunk.cx;
    const cy = posed.trunk.cy;
    const scaled = { x: cx + (rest.x - cx) * posed.trunk.scaleX, y: cy + (rest.y - cy) * posed.trunk.scaleY };
    const rotated = rotate(scaled.x, scaled.y, cx, cy, posed.trunk.rotation);
    const drop = cy - f.cy;
    return { x: r1(rotated.x), y: r1(rotated.y + drop) };
  }
  if (entry.part === "head") {
    const f = headRestFrame(plan, posed.head.turn);
    const rest = { x: f.cx + entry.across * f.rx, y: f.cy + (entry.at - 0.5) * 2 * f.ry };
    const shifted = { x: rest.x + (posed.head.cx - f.cx), y: rest.y + (posed.head.cy - f.cy) };
    const p = rotate(shifted.x, shifted.y, posed.head.cx, posed.head.cy, posed.head.rotation);
    return { x: r1(p.x), y: r1(p.y) };
  }
  // tail
  const t = tailAt(plan, posed, entry.at);
  return { x: r1(t.x + t.nx * entry.across * (t.w / 2)), y: r1(t.y + t.ny * entry.across * (t.w / 2)) };
}

// The stripe endpoints, computed in the part's local frame and
// mapped through the part transform, so the stripe length is a
// local quantity (a share of the part width at rest) and squash
// or foreshortening compress it with the surface instead of
// stretching it past the silhouette. The tail stripe runs along
// the spine normal, across the tail.
function stripeEnds(plan, posed, entry, anchor) {
  if (entry.part === "tail") {
    const t = tailAt(plan, posed, entry.at);
    const half = (entry.len * t.w) / 2;
    return [
      { x: r1(anchor.x - t.nx * half), y: r1(anchor.y - t.ny * half) },
      { x: r1(anchor.x + t.nx * half), y: r1(anchor.y + t.ny * half) },
    ];
  }
  const frame = entry.part === "trunk" ? trunkRestFrame(plan, posed.params.bodyTurn ?? 0) : headRestFrame(plan, posed.head.turn);
  const partW = frame.rx * 2;
  const half = (entry.len * partW) / 2;
  const rad = (entry.angleDeg * Math.PI) / 180;
  const dAcross = (Math.cos(rad) * half) / frame.rx;
  const dAt = (Math.sin(rad) * half) / (frame.ry * 2);
  const at = (sign) =>
    markingSurfacePoint(plan, posed, { ...entry, across: entry.across + sign * dAcross, at: entry.at + sign * dAt });
  return [at(-1), at(1)];
}

// Build the drawn descriptors for a marking spec on one pose.
// Each descriptor carries its anchor, its segment endpoints (for
// a stripe) or radii (spot, patch), and an SVG path in figure
// coordinates, ready for the renderer to drop in unchanged.
export function markingsFor(plan, posed, spec) {
  const entries = validateMarkings(spec);
  const U = plan.U;
  return entries.map((entry, i) => {
    const anchor = markingSurfacePoint(plan, posed, entry);
    const out = { index: i, part: entry.part, kind: entry.kind, at: entry.at, across: entry.across, anchor };
    if (entry.kind === "stripe") {
      out.ends = stripeEnds(plan, posed, entry, anchor);
      out.strokeWidth = r1(entry.width * U);
      out.d = `M ${out.ends[0].x},${out.ends[0].y} L ${out.ends[1].x},${out.ends[1].y}`;
    } else {
      // spot or patch: an ellipse centred on the anchor. Radii in
      // local px, scaled by the trunk squash where the trunk owns
      // the transform; the head has no squash.
      const rx = (entry.len * U) / 2;
      const ry = rx * (entry.kind === "patch" ? 0.62 : 0.8);
      // A trunk spot compresses with the trunk: squash on both
      // axes and the body-turn foreshortening across.
      const fore = entry.part === "trunk" ? trunkRestFrame(plan, posed.params.bodyTurn ?? 0).rx / (plan.trunkW / 2) : 1;
      out.radii = {
        rx: r1(entry.part === "trunk" ? rx * posed.trunk.scaleX * fore : rx),
        ry: r1(entry.part === "trunk" ? ry * posed.trunk.scaleY : ry),
      };
      out.rotation = entry.part === "trunk" ? posed.trunk.rotation : entry.part === "head" ? posed.head.rotation : 0;
      out.d = null; // drawn as an ellipse element, see markingSVG.
    }
    return out;
  });
}

// SVG for a set of marking descriptors. Every element carries a
// data-marking attribute so a scene build can count the engine
// markings in a frame and prove no other stripe source exists.
export function markingSVG(markings, palette) {
  return markings
    .map((m) => {
      if (m.kind === "stripe") {
        return `<path data-marking="${m.part}-${m.index}" d="${m.d}" stroke="${palette.outline}" stroke-width="${m.strokeWidth}" stroke-linecap="round" fill="none" opacity="0.85"/>`;
      }
      return `<ellipse data-marking="${m.part}-${m.index}" cx="${m.anchor.x}" cy="${m.anchor.y}" rx="${m.radii.rx}" ry="${m.radii.ry}" transform="rotate(${m.rotation} ${m.anchor.x} ${m.anchor.y})" fill="${palette.outline}" opacity="0.85"/>`;
    })
    .join("\n");
}

// The pre-DV-4 markings: the Dec 4 tiger build's scene-level
// stripes, in fixed figure coordinates taken from the REST pose
// (U 128 numbers scaled by U over 128), with no mapping through
// squash, lean, or turn. Fixture source for the checker: under a
// squash cycle these anchors slide off their surface points, and
// the trunk stripe ends sit outside the trunk silhouette.
export function legacyMarkings(plan) {
  const U = plan.U;
  const k = U / 128;
  const headCx = LAYOUT.head.cx * U;
  const headTop = LAYOUT.head.cy * U - plan.headH / 2;
  const trunkCx = LAYOUT.trunk.cx * U;
  const trunkCy = (LAYOUT.trunk.cy - 0.0625) * U;
  const out = [];
  const push = (entry) => {
    entry.d = `M ${entry.ends[0].x},${entry.ends[0].y} L ${entry.ends[1].x},${entry.ends[1].y}`;
    out.push(entry);
  };
  for (const dx of [-34, 0, 34]) {
    const x = (headCx + dx * k);
    push({ index: out.length, part: "head", kind: "stripe", at: 0.1, across: dx / 108.5, anchor: { x: r1(x), y: r1(headTop + 27 * k) }, ends: [{ x: r1(x), y: r1(headTop + 14 * k) }, { x: r1(x), y: r1(headTop + 41 * k) }], strokeWidth: r1(7 * k), legacy: true });
  }
  for (const dy of [-42, 2]) {
    for (const [x0, x1] of [[trunkCx - 60 * k, trunkCx - 39 * k], [trunkCx + 39 * k, trunkCx + 60 * k]]) {
      push({ index: out.length, part: "trunk", kind: "stripe", at: 0.5 + dy / 207, across: (x0 + x1) / 2 / 64, anchor: { x: r1((x0 + x1) / 2), y: r1(trunkCy + dy * k) }, ends: [{ x: r1(x0), y: r1(trunkCy + dy * k) }, { x: r1(x1), y: r1(trunkCy + dy * k) }], strokeWidth: r1(7 * k), legacy: true });
    }
  }
  const tail = defaultTailSpine(plan);
  for (let i = 1; i <= 3; i++) {
    const [x, y] = tail.spine[i];
    const w = tail.widths[i];
    push({ index: out.length, part: "tail", kind: "stripe", at: i / (tail.spine.length - 1), across: 0, anchor: { x: r1(x), y: r1(y) }, ends: [{ x: r1(x), y: r1(y - w / 2 + 3) }, { x: r1(x), y: r1(y + w / 2 - 3) }], strokeWidth: r1(5 * k), legacy: true });
  }
  return out;
}
