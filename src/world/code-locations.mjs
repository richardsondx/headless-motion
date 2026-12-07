// Code-drawn background library (backlog item 7).
// Six locations drawn entirely in code: no image assets, no hand
// supplied files. Each location is a deterministic descriptor in an
// 854x480 preview frame: a palette of named hex colours, at least
// three depth layers (background, midground, foreground, far to
// near, depths strictly increasing), and one explicit floor line at
// floorY. The same location built for any number of scenes produces
// the identical descriptor, hash, palette, and SVG, so reuse across
// an episode is provable by hash and palette drift is 0 by
// construction (the checker measures it, it does not assume it).
// Shapes are plain data: {kind:"rect"|"circle"|"line"|"polygon",
// fill:<palette key>, ...geometry in 854x480 px}.
import { hashOf, canonicalClone } from "../show/resolver.mjs";

export const CODE_LOCATION_WIDTH = 854;
export const CODE_LOCATION_HEIGHT = 480;
export const CODE_LOCATION_VERSION = "1.0.0";

const S = (kind, fill, g) => ({ kind, fill, ...g });
const rect = (fill, x, y, w, h) => S("rect", fill, { x, y, w, h });
const circle = (fill, cx, cy, r) => S("circle", fill, { cx, cy, r });
const line = (fill, x1, y1, x2, y2, w) => S("line", fill, { x1, y1, x2, y2, w });
const poly = (fill, points) => S("polygon", fill, { points });

function loc(id, name, floorY, palette, layers) {
  return { id, name, floorY, palette, layers };
}
const L = (id, depth, kind, shapes) => ({ id, depth, kind, shapes });

const DEFS = [
  loc("house-room", "House room", 392,
    { sky: "#bfe3ef", wall: "#f2dfc2", floor: "#c98f5f", ink: "#20303a", accent: "#d95f4b", leaf: "#4d9b6a", wood: "#8a5a33", white: "#ffffff" },
    [
      L("wall", 0.4, "background", [rect("wall", 0, 0, 854, 392), rect("sky", 90, 70, 180, 150), rect("white", 86, 66, 188, 8), rect("white", 86, 216, 188, 8), line("ink", 179, 70, 179, 220, 4)]),
      L("furniture", 0.8, "midground", [rect("wood", 560, 250, 210, 142), rect("accent", 575, 265, 180, 40), rect("wood", 60, 300, 220, 92), circle("leaf", 700, 225, 28), rect("wood", 694, 225, 12, 30)]),
      L("floor", 1.0, "floor", [rect("floor", 0, 392, 854, 88), line("ink", 0, 392, 854, 392, 5)]),
      L("frame", 1.4, "foreground", [rect("ink", 0, 0, 14, 480), rect("ink", 840, 0, 14, 480), circle("accent", 812, 48, 16)]),
    ]),
  loc("house-exterior", "House exterior", 404,
    { sky: "#a8d8f0", wall: "#f6e3b8", floor: "#77b06a", ink: "#20303a", accent: "#c94f38", leaf: "#3e8f57", wood: "#8a5a33", white: "#ffffff" },
    [
      L("sky", 0.4, "background", [rect("sky", 0, 0, 854, 404), circle("white", 120, 80, 34), circle("white", 700, 64, 26)]),
      L("house", 0.8, "midground", [rect("wall", 277, 150, 300, 254), poly("accent", [[257, 150], [427, 62], [597, 150]]), rect("wood", 397, 292, 60, 112), rect("sky", 307, 190, 56, 56), rect("sky", 491, 190, 56, 56), circle("leaf", 140, 300, 62), rect("wood", 134, 340, 12, 64), circle("leaf", 714, 300, 62), rect("wood", 708, 340, 12, 64)]),
      L("ground", 1.0, "floor", [rect("floor", 0, 404, 854, 76), line("ink", 0, 404, 854, 404, 5), poly("white", [[377, 480], [417, 404], [437, 404], [477, 480]])]),
      L("frame", 1.4, "foreground", [circle("leaf", 30, 30, 34), circle("leaf", 824, 30, 34)]),
    ]),
  loc("street", "Street", 398,
    { sky: "#bcd9ea", wall: "#d9c8a9", floor: "#8d9299", ink: "#20303a", accent: "#e0a83c", leaf: "#4d9b6a", wood: "#6b4a2a", white: "#ffffff" },
    [
      L("skyline", 0.4, "background", [rect("sky", 0, 0, 854, 300), rect("wall", 30, 110, 150, 288), rect("wall", 640, 90, 170, 308), rect("white", 55, 140, 30, 30), rect("white", 105, 140, 30, 30), rect("white", 670, 125, 30, 30), rect("white", 730, 125, 30, 30)]),
      L("shops-row", 0.8, "midground", [rect("accent", 230, 210, 180, 42), rect("white", 245, 262, 150, 136), rect("leaf", 470, 210, 180, 42), rect("white", 485, 262, 150, 136), rect("ink", 420, 300, 14, 98)]),
      L("road", 1.0, "floor", [rect("floor", 0, 398, 854, 82), line("ink", 0, 398, 854, 398, 5), line("white", 60, 440, 190, 440, 8), line("white", 340, 440, 470, 440, 8), line("white", 620, 440, 750, 440, 8)]),
      L("frame", 1.4, "foreground", [rect("ink", 24, 250, 10, 148), circle("accent", 29, 238, 18), rect("ink", 820, 250, 10, 148), circle("accent", 825, 238, 18)]),
    ]),
  loc("park", "Park", 388,
    { sky: "#bfe6f2", wall: "#eaf4d8", floor: "#79b364", ink: "#20303a", accent: "#e07a4f", leaf: "#3f9257", wood: "#8a5a33", white: "#ffffff" },
    [
      L("sky", 0.4, "background", [rect("sky", 0, 0, 854, 388), circle("white", 740, 70, 30), circle("leaf", 120, 170, 58), rect("wood", 114, 210, 12, 90), circle("leaf", 700, 180, 52), rect("wood", 694, 215, 12, 85)]),
      L("mid-trees", 0.8, "midground", [circle("leaf", 300, 210, 40), rect("wood", 295, 240, 10, 70), rect("wood", 380, 320, 180, 14), rect("wood", 395, 334, 12, 40), rect("wood", 533, 334, 12, 40), circle("accent", 610, 300, 12), circle("accent", 640, 312, 12), circle("accent", 580, 312, 12)]),
      L("grass", 1.0, "floor", [rect("floor", 0, 388, 854, 92), line("ink", 0, 388, 854, 388, 5), poly("wall", [[300, 480], [390, 388], [464, 388], [554, 480]])]),
      L("frame", 1.4, "foreground", [circle("leaf", 18, 460, 30), circle("leaf", 836, 460, 30), circle("accent", 90, 420, 9), circle("accent", 770, 428, 9)]),
    ]),
  loc("classroom", "Classroom", 396,
    { sky: "#cfe8d8", wall: "#f4e8c8", floor: "#b08954", ink: "#20303a", accent: "#d95f4b", leaf: "#4d9b6a", wood: "#8a5a33", white: "#ffffff" },
    [
      L("wall", 0.4, "background", [rect("wall", 0, 0, 854, 396), rect("leaf", 230, 56, 394, 170), rect("white", 246, 72, 150, 10), rect("white", 246, 100, 200, 10), rect("white", 246, 128, 120, 10), rect("sky", 60, 60, 110, 130)]),
      L("desks", 0.8, "midground", [rect("wood", 90, 300, 180, 16), rect("wood", 105, 316, 12, 60), rect("wood", 243, 316, 12, 60), rect("wood", 330, 300, 180, 16), rect("wood", 345, 316, 12, 60), rect("wood", 483, 316, 12, 60), rect("wood", 570, 300, 180, 16), rect("wood", 585, 316, 12, 60), rect("wood", 723, 316, 12, 60), rect("accent", 140, 272, 34, 28), rect("accent", 620, 272, 34, 28)]),
      L("floor", 1.0, "floor", [rect("floor", 0, 396, 854, 84), line("ink", 0, 396, 854, 396, 5)]),
      L("frame", 1.4, "foreground", [circle("ink", 427, 44, 22), line("ink", 427, 44, 427, 26, 4), line("ink", 427, 44, 441, 50, 4)]),
    ]),
  loc("shop", "Shop", 394,
    { sky: "#f7d774", wall: "#efd9c0", floor: "#a9805a", ink: "#20303a", accent: "#c94f38", leaf: "#4d9b6a", wood: "#8a5a33", white: "#ffffff" },
    [
      L("wall", 0.4, "background", [rect("wall", 0, 0, 854, 394), rect("accent", 227, 36, 400, 62), rect("white", 330, 58, 194, 16)]),
      L("shelves", 0.8, "midground", [rect("wood", 60, 150, 300, 12), rect("wood", 60, 230, 300, 12), rect("wood", 494, 150, 300, 12), rect("wood", 494, 230, 300, 12), circle("accent", 100, 128, 16), circle("leaf", 150, 128, 16), circle("sky", 200, 128, 16), rect("accent", 540, 118, 28, 32), rect("leaf", 590, 118, 28, 32), rect("sky", 640, 118, 28, 32), circle("accent", 100, 208, 16), circle("leaf", 560, 208, 16)]),
      L("floor", 1.0, "floor", [rect("floor", 0, 394, 854, 86), line("ink", 0, 394, 854, 394, 5), rect("wood", 327, 300, 200, 94), rect("white", 347, 318, 160, 30)]),
      L("frame", 1.4, "foreground", [rect("ink", 0, 0, 854, 12), circle("sky", 70, 40, 14), circle("sky", 784, 40, 14)]),
    ]),
];

export const CODE_LOCATION_IDS = DEFS.map((d) => d.id);
const byId = new Map(DEFS.map((d) => [d.id, d]));

/** Build one code-drawn location. Returns a fresh deep clone with its content hash. Throws naming an unknown id. */
export function buildCodeLocation(id) {
  const def = byId.get(id);
  if (!def) throw new Error(`buildCodeLocation: unknown location "${id}"; known locations are ${CODE_LOCATION_IDS.join(", ")}`);
  const doc = {
    schema: "hme.code-location/1.0", id: def.id, version: CODE_LOCATION_VERSION, name: def.name,
    width: CODE_LOCATION_WIDTH, height: CODE_LOCATION_HEIGHT, floorY: def.floorY,
    palette: canonicalClone(def.palette), layers: canonicalClone(def.layers),
  };
  doc.hash = hashOf({ id: doc.id, version: doc.version, floorY: doc.floorY, palette: doc.palette, layers: doc.layers });
  return doc;
}

export function buildAllCodeLocations() { return CODE_LOCATION_IDS.map(buildCodeLocation); }

/** Palette as a sorted [key, hex] list, the unit palette drift is measured on. */
export function paletteList(location) {
  return Object.entries(location.palette).sort(([a], [b]) => a.localeCompare(b));
}

function shapeSVG(shape, palette) {
  const fill = palette[shape.fill];
  if (!fill) throw new Error(`renderCodeLocationSVG: shape uses unknown palette key "${shape.fill}"`);
  if (shape.kind === "rect") return `<rect x="${shape.x}" y="${shape.y}" width="${shape.w}" height="${shape.h}" fill="${fill}"/>`;
  if (shape.kind === "circle") return `<circle cx="${shape.cx}" cy="${shape.cy}" r="${shape.r}" fill="${fill}"/>`;
  if (shape.kind === "line") return `<line x1="${shape.x1}" y1="${shape.y1}" x2="${shape.x2}" y2="${shape.y2}" stroke="${fill}" stroke-width="${shape.w}"/>`;
  if (shape.kind === "polygon") return `<polygon points="${shape.points.map((p) => p.join(",")).join(" ")}" fill="${fill}"/>`;
  throw new Error(`renderCodeLocationSVG: unknown shape kind "${shape.kind}"`);
}

/** Render a built location to a deterministic SVG string at 854x480. The floor line is tagged data-floor-line. */
export function renderCodeLocationSVG(location) {
  const parts = location.layers.map((layer) =>
    `<g data-layer="${layer.id}" data-depth="${layer.depth}">${layer.shapes.map((s) => shapeSVG(s, location.palette)).join("")}</g>`);
  const floor = `<line data-floor-line="true" x1="0" y1="${location.floorY}" x2="${location.width}" y2="${location.floorY}" stroke="${location.palette.ink}" stroke-width="5"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${location.width}" height="${location.height}" viewBox="0 0 ${location.width} ${location.height}" data-location="${location.id}">${parts.join("")}${floor}</svg>`;
}

/** Y a character's feet must sit at in this location (its floor line). */
export function floorYOf(location) { return location.floorY; }
