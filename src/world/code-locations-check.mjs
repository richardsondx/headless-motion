// Checker for code-drawn locations (backlog item 7).
// Grades descriptor geometry only, recomputed from the built
// location: layer count and depth order, the explicit floor line,
// palette drift between two builds of the same location (CIEDE2000,
// bar under 3, the charter palette bound), hash identity across
// scenes, and character placement on the floor line (within 1 px).
import { deltaE2000 } from "../shared/color.mjs";
import { paletteList, renderCodeLocationSVG } from "./code-locations.mjs";

export const PALETTE_DRIFT_BAR = 3;
export const FLOOR_PLACEMENT_BAR_PX = 1;

export function checkCodeLocation(location) {
  const findings = [];
  const fail = (code, detail) => findings.push({ code, location: location?.id ?? null, detail });
  if (!location || typeof location !== "object") return [{ code: "LOCATION_MISSING", location: null, detail: "no location" }];
  if (!Array.isArray(location.layers) || location.layers.length < 3) {
    fail("LAYER_COUNT", `has ${location.layers?.length ?? 0} layers, bar is at least 3`);
  } else {
    location.layers.forEach((l, i) => {
      if (i > 0 && !(l.depth > location.layers[i - 1].depth)) fail("DEPTH_ORDER", `layer "${l.id}" depth ${l.depth} not greater than previous ${location.layers[i - 1].depth}`);
      if (!Array.isArray(l.shapes) || l.shapes.length === 0) fail("LAYER_EMPTY", `layer "${l.id}" draws nothing`);
      for (const s of l.shapes ?? []) if (!(s.fill in location.palette)) fail("PALETTE_KEY", `shape in layer "${l.id}" uses unknown palette key "${s.fill}"`);
    });
  }
  const svg = (() => { try { return renderCodeLocationSVG(location); } catch { return ""; } })();
  if (!svg.includes('data-floor-line="true"')) fail("FLOOR_LINE", "rendered SVG has no floor line");
  const floorShapes = (location.layers ?? []).flatMap((l) => l.shapes).filter((s) => s.kind === "line" && s.y1 === location.floorY && s.y2 === location.floorY && s.x1 === 0 && s.x2 === location.width);
  if (floorShapes.length === 0) fail("FLOOR_LINE", `no layer draws a full-width line at floorY ${location.floorY}`);
  if (!(location.floorY > 0 && location.floorY < location.height)) fail("FLOOR_LINE", `floorY ${location.floorY} outside the frame`);
  return findings;
}

/** Worst palette Delta E (CIEDE2000) between two builds, by palette key. */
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
  return d < PALETTE_DRIFT_BAR ? [] : [{ code: "PALETTE_DRIFT", location: a.id, detail: `worst palette Delta E ${d} at or over bar ${PALETTE_DRIFT_BAR}` }];
}

/** A character stands on the floor when its foot Y is within 1 px of floorY. */
export function checkFloorPlacement(location, footY) {
  const off = Math.abs(footY - location.floorY);
  return off <= FLOOR_PLACEMENT_BAR_PX ? [] : [{ code: "FLOOR_PLACEMENT", location: location.id, detail: `foot Y ${footY} is ${off} px from floorY ${location.floorY}, bar ${FLOOR_PLACEMENT_BAR_PX} px` }];
}

/** Same location in N scenes: identical hash in every scene, or a finding. */
export function checkReuseAcrossScenes(builds) {
  const first = builds[0]?.hash;
  return builds.every((b) => b.hash === first) ? [] : [{ code: "LOCATION_HASH", location: builds[0]?.id ?? null, detail: `hashes differ across scenes: ${builds.map((b) => b.hash).join(", ")}` }];
}
