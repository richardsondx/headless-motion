// Reusable location builders (P2). A location is built once and
// reused across scenes: buildHouse() takes the three layer assets
// ({uri, sha256} each) and returns the hme.location/1.0 document for
// the house interior — background wall, mid-ground furniture,
// foreground frame — with strictly increasing depths, so the same
// house expands to the same nodes in every scene that uses it.
// Asset hashes come from the caller (the ingest layer owns the
// files); the builder refuses to invent one.
import { parallaxFactor } from "./library.mjs";

export const HOUSE_ID = "house";
export const HOUSE_VERSION = "1.0.0";
export const HOUSE_WIDTH = 1920;
export const HOUSE_HEIGHT = 1080;

/** Layers of the house, far to near: {id, depth, kind}. */
export const HOUSE_LAYERS = [
  { id: "wall", depth: 0.4, kind: "background" },
  { id: "furniture", depth: 0.8, kind: "midground" },
  { id: "foreground", depth: 1.4, kind: "foreground" },
];

/**
 * @param {{wall: {uri, sha256}, furniture: {uri, sha256}, foreground: {uri, sha256}}} assets
 * @returns {object} hme.location/1.0 document for the house interior
 * @throws Error naming any layer whose asset is missing
 */
export function buildHouse(assets) {
  for (const layer of HOUSE_LAYERS) {
    const a = assets?.[layer.id];
    if (!a || typeof a.uri !== "string" || typeof a.sha256 !== "string") {
      throw new Error(`buildHouse: layer "${layer.id}" needs an asset {uri, sha256}`);
    }
  }
  return {
    schema: "hme.location/1.0",
    id: HOUSE_ID,
    version: HOUSE_VERSION,
    name: "House interior",
    width: HOUSE_WIDTH,
    height: HOUSE_HEIGHT,
    layers: HOUSE_LAYERS.map((layer) => ({
      id: layer.id,
      depth: layer.depth,
      kind: layer.kind,
      asset: { uri: assets[layer.id].uri, sha256: assets[layer.id].sha256 },
      parallax: parallaxFactor(layer.depth),
    })),
  };
}
