// Code-drawn prop library (backlog item 8).
// 24 props drawn entirely in code: no image assets. Each prop is a
// deterministic descriptor in its own local box (w x h px): shapes
// in local coordinates, a size, one grasp point in local
// coordinates (where a hand holds it), and a palette whose primary
// colour is named by paletteSlot. The same prop built for any
// number of scenes produces the identical descriptor, hash, and
// SVG, so reuse across an episode is provable by hash and palette
// drift is 0 by construction (the checker measures it).
// Shapes use the code-locations vocabulary: {kind:"rect"|"circle"|
// "line"|"polygon", fill:<palette key>, ...geometry}.
import { hashOf, canonicalClone } from "../show/resolver.mjs";

export const CODE_PROP_VERSION = "1.0.0";
const r1 = (n) => Math.round(n * 10) / 10;
const S = (kind, fill, g) => ({ kind, fill, ...g });
const rect = (fill, x, y, w, h) => S("rect", fill, { x, y, w, h });
const circle = (fill, cx, cy, r) => S("circle", fill, { cx, cy, r });
const line = (fill, x1, y1, x2, y2, w) => S("line", fill, { x1, y1, x2, y2, w });
const poly = (fill, points) => S("polygon", fill, { points });

function prop(id, name, w, h, grasp, palette, shapes) {
  return { id, name, w, h, grasp, paletteSlot: "primary", palette, shapes };
}
const P = (primary, secondary) => ({ primary, secondary, ink: "#20303a", white: "#ffffff" });

const DEFS = [
  prop("ball", "Ball", 48, 48, { x: 24, y: 24 }, P("#d95f4b", "#f2c14e"),
    [circle("primary", 24, 24, 22), poly("secondary", [[8, 14], [40, 14], [44, 26], [4, 26]]), circle("white", 16, 14, 5)]),
  prop("book", "Book", 56, 40, { x: 28, y: 8 }, P("#3e6fb0", "#f2dfc2"),
    [rect("primary", 4, 4, 48, 34), rect("secondary", 10, 8, 38, 26), line("ink", 28, 8, 28, 34, 2), line("primary", 14, 14, 24, 14, 2), line("primary", 32, 14, 42, 14, 2)]),
  prop("cup", "Cup", 40, 40, { x: 36, y: 20 }, P("#4d9b6a", "#bfe3ef"),
    [rect("primary", 4, 10, 26, 24), poly("secondary", [[4, 10], [30, 10], [30, 16], [4, 16]]), circle("secondary", 35, 20, 6), rect("ink", 2, 36, 30, 3)]),
  prop("bag", "Shopping bag", 44, 48, { x: 22, y: 6 }, P("#e0a83c", "#c94f38"),
    [rect("primary", 6, 12, 32, 32), poly("secondary", [[6, 12], [38, 12], [34, 22], [10, 22]]), poly("ink", [[14, 12], [22, 2], [30, 12], [26, 12], [22, 6], [18, 12]])]),
  prop("backpack", "Backpack", 52, 60, { x: 26, y: 6 }, P("#c94f38", "#e0a83c"),
    [rect("primary", 6, 10, 40, 46), rect("secondary", 14, 30, 24, 18), line("ink", 14, 20, 38, 20, 3), poly("ink", [[18, 10], [26, 2], [34, 10], [30, 10], [26, 6], [22, 10]])]),
  prop("alarm-clock", "Alarm clock", 48, 48, { x: 24, y: 5 }, P("#e07a4f", "#f7d774"),
    [circle("secondary", 24, 27, 19), circle("white", 24, 27, 15), line("ink", 24, 27, 24, 17, 3), line("ink", 24, 27, 31, 31, 3), circle("primary", 10, 9, 6), circle("primary", 38, 9, 6), line("ink", 14, 44, 10, 47, 3), line("ink", 34, 44, 38, 47, 3)]),
  prop("bucket", "Bucket", 48, 44, { x: 24, y: 4 }, P("#3e6fb0", "#bcd9ea"),
    [poly("primary", [[8, 12], [40, 12], [36, 42], [12, 42]]), rect("secondary", 6, 10, 36, 5), poly("ink", [[10, 10], [24, 0], [38, 10], [34, 10], [24, 4], [14, 10]])]),
  prop("shovel", "Shovel", 20, 64, { x: 10, y: 20 }, P("#8a5a33", "#8d9299"),
    [rect("primary", 8, 4, 4, 34), poly("secondary", [[3, 38], [17, 38], [15, 56], [10, 62], [5, 56]]), rect("ink", 5, 2, 10, 5)]),
  prop("kite", "Kite", 52, 64, { x: 26, y: 58 }, P("#d95f4b", "#f2c14e"),
    [poly("primary", [[26, 2], [48, 26], [26, 50], [4, 26]]), poly("secondary", [[26, 2], [48, 26], [26, 26]]), line("ink", 26, 50, 26, 62, 2), poly("secondary", [[22, 54], [30, 54], [26, 60]])]),
  prop("umbrella", "Umbrella", 64, 56, { x: 32, y: 50 }, P("#c94f38", "#f2c14e"),
    [poly("primary", [[32, 4], [60, 30], [46, 24], [32, 30], [18, 24], [4, 30]]), line("ink", 32, 6, 32, 46, 3), poly("ink", [[32, 46], [32, 52], [38, 52], [38, 46], [35, 46], [35, 49], [32, 49]])]),
  prop("key", "Key", 56, 20, { x: 10, y: 10 }, P("#e0a83c", "#b08954"),
    [circle("primary", 10, 10, 8), circle("white", 10, 10, 3), rect("primary", 16, 8, 34, 4), rect("primary", 40, 12, 4, 7), rect("primary", 48, 12, 4, 5)]),
  prop("pencil", "Pencil", 56, 12, { x: 28, y: 6 }, P("#f2c14e", "#e07a4f"),
    [rect("primary", 6, 3, 38, 6), poly("secondary", [[44, 3], [54, 6], [44, 9]]), poly("ink", [[51, 5], [54, 6], [51, 7]]), rect("secondary", 2, 3, 4, 6)]),
  prop("apple", "Apple", 40, 44, { x: 20, y: 6 }, P("#c22f2f", "#4d9b6a"),
    [circle("primary", 13, 28, 11), circle("primary", 27, 28, 11), line("ink", 20, 16, 20, 6, 3), poly("secondary", [[20, 8], [32, 2], [32, 12]]), circle("white", 13, 22, 3)]),
  prop("banana", "Banana", 52, 28, { x: 47, y: 6 }, P("#f2c14e", "#b08954"),
    [poly("primary", [[4, 6], [14, 20], [34, 24], [48, 10], [44, 20], [30, 26], [12, 22], [2, 10]]), rect("secondary", 45, 2, 5, 6)]),
  prop("flower", "Flower", 28, 56, { x: 14, y: 36 }, P("#d95f8b", "#4d9b6a"),
    [line("secondary", 14, 24, 14, 54, 4), poly("secondary", [[14, 40], [4, 34], [4, 44]]), circle("primary", 14, 8, 6), circle("primary", 6, 14, 6), circle("primary", 22, 14, 6), circle("primary", 9, 20, 6), circle("primary", 19, 20, 6), circle("white", 14, 14, 4)]),
  prop("watering-can", "Watering can", 60, 44, { x: 14, y: 14 }, P("#4d9b6a", "#3e8f57"),
    [rect("primary", 16, 16, 28, 24), poly("secondary", [[44, 22], [56, 14], [58, 20], [46, 28]]), poly("ink", [[16, 16], [6, 8], [16, 6], [26, 12], [20, 14], [12, 10]]), rect("secondary", 26, 10, 8, 6)]),
  prop("lantern", "Lantern", 36, 52, { x: 18, y: 6 }, P("#e0a83c", "#f7d774"),
    [circle("ink", 18, 6, 5), rect("primary", 8, 14, 20, 26), rect("secondary", 12, 18, 12, 18), rect("ink", 6, 12, 24, 4), rect("ink", 6, 40, 24, 4), rect("ink", 10, 44, 16, 4)]),
  prop("basket", "Basket", 56, 40, { x: 28, y: 4 }, P("#b08954", "#8a5a33"),
    [poly("primary", [[6, 16], [50, 16], [44, 38], [12, 38]]), line("secondary", 8, 24, 48, 24, 3), line("secondary", 10, 31, 46, 31, 3), poly("ink", [[12, 16], [28, 2], [44, 16], [40, 16], [28, 7], [16, 16]])]),
  prop("toy-boat", "Toy boat", 60, 36, { x: 30, y: 14 }, P("#3e6fb0", "#f2dfc2"),
    [poly("primary", [[6, 24], [54, 24], [46, 34], [14, 34]]), line("ink", 30, 22, 30, 4, 3), poly("secondary", [[30, 5], [30, 20], [44, 20]]), poly("white", [[28, 8], [28, 20], [18, 20]])]),
  prop("drum", "Drum", 52, 40, { x: 26, y: 4 }, P("#c94f38", "#f2dfc2"),
    [rect("primary", 6, 8, 40, 28), rect("secondary", 6, 8, 40, 8), line("ink", 10, 16, 20, 34, 2), line("ink", 20, 16, 10, 34, 2), line("ink", 24, 16, 34, 34, 2), line("ink", 34, 16, 24, 34, 2), line("ink", 38, 16, 46, 30, 2)]),
  prop("broom", "Broom", 24, 72, { x: 12, y: 20 }, P("#8a5a33", "#e0a83c"),
    [rect("primary", 10, 2, 4, 42), poly("secondary", [[6, 44], [18, 44], [22, 68], [2, 68]]), line("ink", 8, 48, 6, 66, 2), line("ink", 16, 48, 18, 66, 2), rect("ink", 6, 42, 12, 4)]),
  prop("hat", "Hat", 56, 32, { x: 28, y: 12 }, P("#3e6fb0", "#e0a83c"),
    [poly("primary", [[16, 22], [20, 6], [36, 6], [40, 22]]), rect("secondary", 16, 18, 24, 5), rect("primary", 4, 23, 48, 5)]),
  prop("magnifier", "Magnifying glass", 36, 56, { x: 25, y: 44 }, P("#8d9299", "#8a5a33"),
    [circle("primary", 15, 15, 13), circle("white", 15, 15, 9), line("white", 10, 11, 16, 17, 3), rect("secondary", 21, 26, 7, 26)]),
  prop("fishing-rod", "Fishing rod", 76, 32, { x: 10, y: 22 }, P("#8a5a33", "#d95f4b"),
    [line("primary", 8, 24, 70, 4, 4), rect("ink", 2, 20, 12, 7), line("secondary", 70, 4, 70, 24, 1), circle("secondary", 70, 27, 3), circle("primary", 30, 17, 4)]),
];

export const CODE_PROP_IDS = DEFS.map((d) => d.id);
const byId = new Map(DEFS.map((d) => [d.id, d]));

/** Build one code-drawn prop. Returns a fresh deep clone with its content hash. Throws naming an unknown id. */
export function buildProp(id) {
  const def = byId.get(id);
  if (!def) throw new Error(`buildProp: unknown prop "${id}"; known props are ${CODE_PROP_IDS.join(", ")}`);
  const doc = {
    schema: "hme.code-prop/1.0", id: def.id, version: CODE_PROP_VERSION, name: def.name,
    size: { w: def.w, h: def.h }, grasp: { ...def.grasp }, paletteSlot: def.paletteSlot,
    palette: canonicalClone(def.palette), shapes: canonicalClone(def.shapes),
  };
  doc.hash = hashOf({ id: doc.id, version: doc.version, size: doc.size, grasp: doc.grasp, paletteSlot: doc.paletteSlot, palette: doc.palette, shapes: doc.shapes });
  return doc;
}

export function buildAllProps() { return CODE_PROP_IDS.map(buildProp); }

export function paletteList(prop) {
  return Object.entries(prop.palette).sort(([a], [b]) => a.localeCompare(b));
}

function shapeSVG(shape, palette) {
  const fill = palette[shape.fill];
  if (!fill) throw new Error(`renderPropSVG: shape uses unknown palette key "${shape.fill}"`);
  if (shape.kind === "rect") return `<rect x="${shape.x}" y="${shape.y}" width="${shape.w}" height="${shape.h}" fill="${fill}"/>`;
  if (shape.kind === "circle") return `<circle cx="${shape.cx}" cy="${shape.cy}" r="${shape.r}" fill="${fill}"/>`;
  if (shape.kind === "line") return `<line x1="${shape.x1}" y1="${shape.y1}" x2="${shape.x2}" y2="${shape.y2}" stroke="${fill}" stroke-width="${shape.w}"/>`;
  if (shape.kind === "polygon") return `<polygon points="${shape.points.map((p) => p.join(",")).join(" ")}" fill="${fill}"/>`;
  throw new Error(`renderPropSVG: unknown shape kind "${shape.kind}"`);
}

/** Inner shapes of a prop (no outer svg tag), for embedding in a scene or proof sheet. */
export function propShapesSVG(prop) {
  return prop.shapes.map((s) => shapeSVG(s, prop.palette)).join("");
}

/** Render a prop to a deterministic SVG at its own size. The grasp point is tagged data-grasp. */
export function renderPropSVG(prop) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${prop.size.w}" height="${prop.size.h}" viewBox="0 0 ${prop.size.w} ${prop.size.h}" data-prop="${prop.id}">${propShapesSVG(prop)}<circle data-grasp="true" cx="${prop.grasp.x}" cy="${prop.grasp.y}" r="2.5" fill="none" stroke="${prop.palette.ink}" stroke-width="1"/></svg>`;
}

/** World position of the grasp point when the prop origin (top-left) sits at origin. */
export function graspWorld(prop, origin) {
  return { x: r1(origin.x + prop.grasp.x), y: r1(origin.y + prop.grasp.y) };
}

/** Render a prop held by a hand at handPos: the group translate puts the grasp point exactly on the hand. */
export function renderHeldPropSVG(prop, hand) {
  const ox = r1(hand.x - prop.grasp.x), oy = r1(hand.y - prop.grasp.y);
  return `<g data-held-prop="${prop.id}" transform="translate(${ox} ${oy})">${propShapesSVG(prop)}</g>`;
}

/**
 * A test carry sequence for one prop: the prop rests on the ground
 * at restX, a hand comes down to its grasp point, holds it across
 * 4 held frames moving to targetX, sets it down, and releases.
 * Frames: {frame, phase:"rest"|"held", hand:{x,y}|null,
 * origin:{x,y}}. During held frames origin = hand - grasp, so the
 * grasp point and the hand coincide; the checker recomputes that
 * from the frames, it does not trust this comment.
 */
export function carrySequence(prop, { groundY = 400, restX = 100, targetX = 340 } = {}) {
  const restOrigin = { x: restX, y: r1(groundY - prop.size.h) };
  const restGrasp = graspWorld(prop, restOrigin);
  const targetOrigin = { x: targetX, y: r1(groundY - prop.size.h) };
  const targetGrasp = graspWorld(prop, targetOrigin);
  const frames = [{ frame: 0, phase: "rest", hand: null, origin: restOrigin }];
  const heldHands = [restGrasp,
    { x: r1(restGrasp.x + (targetGrasp.x - restGrasp.x) / 3), y: r1(restGrasp.y - 30) },
    { x: r1(restGrasp.x + (2 * (targetGrasp.x - restGrasp.x)) / 3), y: r1(restGrasp.y - 30) },
    targetGrasp];
  heldHands.forEach((hand, i) => {
    frames.push({ frame: i + 1, phase: "held", hand, origin: { x: r1(hand.x - prop.grasp.x), y: r1(hand.y - prop.grasp.y) } });
  });
  frames.push({ frame: 5, phase: "rest", hand: null, origin: targetOrigin });
  return { propId: prop.id, groundY, frames };
}
