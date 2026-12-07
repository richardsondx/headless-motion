// Checker for code-drawn props (backlog item 8).
// Grades descriptor geometry only, recomputed from the built prop:
// size present and sane, grasp point inside the prop box, palette
// slot naming a real palette key, every shape inside the box and
// using known palette keys, hash identity and palette drift
// (CIEDE2000, bar under 3) across scenes, and the carry bar: while
// held, the grasp point recomputed from each frame's prop origin
// must sit within 1 px of the hand (the charter attach bound).
import { deltaE2000 } from "../shared/color.mjs";
import { paletteList, graspWorld, renderHeldPropSVG } from "./code-props.mjs";

export const PALETTE_DRIFT_BAR = 3;
export const ATTACH_ERROR_BAR_PX = 1;

function shapeBounds(s) {
  if (s.kind === "rect") return [s.x, s.y, s.x + s.w, s.y + s.h];
  if (s.kind === "circle") return [s.cx - s.r, s.cy - s.r, s.cx + s.r, s.cy + s.r];
  if (s.kind === "line") return [Math.min(s.x1, s.x2), Math.min(s.y1, s.y2), Math.max(s.x1, s.x2), Math.max(s.y1, s.y2)];
  if (s.kind === "polygon") return [Math.min(...s.points.map((p) => p[0])), Math.min(...s.points.map((p) => p[1])), Math.max(...s.points.map((p) => p[0])), Math.max(...s.points.map((p) => p[1]))];
  return null;
}

export function checkProp(prop) {
  const findings = [];
  const fail = (code, detail) => findings.push({ code, prop: prop?.id ?? null, detail });
  if (!prop || typeof prop !== "object") return [{ code: "PROP_MISSING", prop: null, detail: "no prop" }];
  const { w, h } = prop.size ?? {};
  if (!(w > 0 && h > 0 && w <= 96 && h <= 96)) fail("PROP_SIZE", `size ${JSON.stringify(prop.size)} must be positive and at most 96x96`);
  if (!prop.grasp || !(prop.grasp.x >= 0 && prop.grasp.x <= w && prop.grasp.y >= 0 && prop.grasp.y <= h)) {
    fail("GRASP_POINT", `grasp ${JSON.stringify(prop.grasp)} outside the ${w}x${h} box`);
  }
  if (!(prop.paletteSlot in (prop.palette ?? {}))) fail("PALETTE_SLOT", `paletteSlot "${prop.paletteSlot}" is not a palette key`);
  if (!Array.isArray(prop.shapes) || prop.shapes.length === 0) {
    fail("PROP_SHAPES", "prop draws nothing");
  } else if (w > 0 && h > 0) {
    for (const s of prop.shapes) {
      if (!(s.fill in prop.palette)) fail("PALETTE_KEY", `shape uses unknown palette key "${s.fill}"`);
      const b = shapeBounds(s);
      if (!b) { fail("PROP_SHAPES", `unknown shape kind "${s.kind}"`); continue; }
      // A 3 px tolerance covers stroke width on lines at the box edge.
      if (b[0] < -3 || b[1] < -3 || b[2] > w + 3 || b[3] > h + 3) fail("SHAPE_BOUNDS", `${s.kind} shape reaches ${b.join(",")} outside the ${w}x${h} box`);
    }
  }
  return findings;
}

export function paletteDrift(a, b) {
  const bm = new Map(paletteList(b));
  let worst = 0;
  for (const [k, hex] of paletteList(a)) {
    if (!bm.has(k)) return Infinity;
    worst = Math.max(worst, deltaE2000(hex, bm.get(k)));
  }
  return worst;
}

export function checkPaletteDrift(a, b) {
  const d = paletteDrift(a, b);
  return d < PALETTE_DRIFT_BAR ? [] : [{ code: "PALETTE_DRIFT", prop: a.id, detail: `worst palette Delta E ${d} at or over bar ${PALETTE_DRIFT_BAR}` }];
}

export function checkReuseAcrossScenes(builds) {
  const first = builds[0]?.hash;
  return builds.every((b) => b.hash === first) ? [] : [{ code: "PROP_HASH", prop: builds[0]?.id ?? null, detail: `hashes differ across scenes: ${builds.map((b) => b.hash).join(", ")}` }];
}

/** Worst attach error (px) over the held frames of a carry sequence, recomputed from frame origins. */
export function attachError(prop, sequence) {
  let worst = 0;
  for (const f of sequence.frames) {
    if (f.phase !== "held") continue;
    const g = graspWorld(prop, f.origin);
    worst = Math.max(worst, Math.hypot(g.x - f.hand.x, g.y - f.hand.y));
  }
  return worst;
}

/** Attach error recomputed from the rendered held SVG's translate, not from the frame data. */
export function renderedAttachError(prop, hand) {
  const svg = renderHeldPropSVG(prop, hand);
  const m = svg.match(/translate\((-?[\d.]+) (-?[\d.]+)\)/);
  if (!m) return Infinity;
  const g = graspWorld(prop, { x: Number(m[1]), y: Number(m[2]) });
  return Math.hypot(g.x - hand.x, g.y - hand.y);
}

export function checkCarry(prop, sequence) {
  const findings = [];
  const fail = (code, detail) => findings.push({ code, prop: prop.id, detail });
  if (sequence.propId !== prop.id) fail("CARRY_PROP", `sequence is for "${sequence.propId}", not "${prop.id}"`);
  const held = sequence.frames.filter((f) => f.phase === "held");
  const rests = sequence.frames.filter((f) => f.phase === "rest");
  if (held.length < 3) fail("CARRY_HELD", `only ${held.length} held frames, a carry needs at least 3`);
  if (rests.length < 2) fail("CARRY_REST", "sequence must start and end at rest (pick up and put down)");
  if (held.length && rests.length) {
    const first = held[0], last = held[held.length - 1];
    const start = graspWorld(prop, rests[0].origin), end = graspWorld(prop, rests[rests.length - 1].origin);
    if (Math.hypot(first.hand.x - start.x, first.hand.y - start.y) > ATTACH_ERROR_BAR_PX) fail("CARRY_PICKUP", "first held frame does not start at the resting grasp point");
    if (Math.hypot(last.hand.x - end.x, last.hand.y - end.y) > ATTACH_ERROR_BAR_PX) fail("CARRY_PUTDOWN", "last held frame does not end at the put-down grasp point");
    if (Math.abs(end.x - start.x) < 50) fail("CARRY_TRAVEL", `prop moved only ${Math.abs(end.x - start.x)} px, a carry must move it at least 50 px`);
    for (const f of rests) if (Math.abs(f.origin.y + prop.size.h - sequence.groundY) > 0.6) fail("CARRY_GROUND", `rest frame ${f.frame} bottom is not on groundY ${sequence.groundY}`);
  }
  const err = attachError(prop, sequence);
  if (err >= ATTACH_ERROR_BAR_PX) fail("ATTACH_ERROR", `worst attach error ${err} px at or over bar ${ATTACH_ERROR_BAR_PX} px`);
  return findings;
}
