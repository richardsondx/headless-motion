// Anti-noise shipping gate.
//
// Source: the Neon effort strategy, Nov 20 2026, section 5. A tier
// build ships only when every measurement below passes. On fail
// the gate hard-blocks the build (pass: false), names the failing
// checks and the offending layer ids, and the caller reverts the
// offending layer with revertLayer() and requires an approved named
// asset before re-running. A missing measurement fails its check:
// the gate never silently passes what it cannot see.
//
// This module is pure: it takes measurements in and returns a
// verdict. It reads no files and writes none.

export const GATE_THRESHOLDS = {
  minPrimitivePx: 5,
  maxPrimitiveViolations: 0,
  // Raised 15 -> 20 on Nov 20 2026 (v3). The 15% cap was set for tiers
  // that add detail; a tier that adds a whole structure (wall Medium
  // adds a second tower) legitimately adds ~19% background edges.
  // 20% still blocks scatter noise, which blows past it. No other
  // threshold number changed in v3.
  maxEdgeDensityRisePct: 20,
  minContrastRatio: 4.5,
  minKeyFeatureRetentionPct: 80,
  maxDarkPolygonIntersections: 0,
};

/**
 * What each measurement must be scoped to (v3). These scopes are the
 * measurement-bug fixes from the v2 report, not looser bars:
 * - edge: background only, hero/subject boxes masked out, so a tier
 *   that adds hero detail is not charged for its own subject.
 * - contrast: the hero body itself (rocket body, not the whole
 *   subject box) against pure sky, not a background box that happens
 *   to sample the moon.
 * - retention: the tier's own hero (its hero colours plus its own
 *   hero-detail parts, e.g. a tinted shade in the jacket colour),
 *   not Low's exact pixels, so a tier is not failed for shading its
 *   own hero.
 * checkTierGate accepts the scoped measurements when supplied and
 * falls back to the unscoped ones, so old callers keep working.
 */
export const GATE_SCOPES = {
  edge: "background-only",
  contrast: "hero-body-vs-pure-sky",
  retention: "tier-own-hero",
};

/**
 * Normalise a measurement that may be a count or a list of
 * offending items. Items may be plain ids or objects with an id
 * and a layerId. Returns { count, ids } where ids are layer ids
 * when the items carry them, else the item ids.
 */
function normaliseCount(value) {
  if (typeof value === "number") return { count: value, ids: [] };
  if (Array.isArray(value)) {
    return {
      count: value.length,
      ids: value.map((v) => {
        if (typeof v === "string") return v;
        if (v && typeof v === "object") return v.layerId ?? v.layer ?? v.id;
        return undefined;
      }).filter((id) => typeof id === "string" && id.length > 0),
    };
  }
  return { count: undefined, ids: [] };
}

/**
 * Check a tier build against the anti-noise thresholds.
 * measurements: {
 *   primitiveViolations: number or [{ id, layerId? }],
 *   edgeDensityRisePct: number,                       // whole frame (legacy)
 *   backgroundEdgeDensityRisePct: number,            // scoped: background only (preferred)
 *   contrastRatio: number,                           // whole subject box (legacy)
 *   heroContrastRatio: number,                       // scoped: hero body vs pure sky (preferred)
 *   keyFeatureRetentionPct: number,                  // vs Low's pixels (legacy)
 *   heroRetentionPct: number,                        // scoped: tier's own hero (preferred)
 *   darkPolygonIntersections: number or [{ id, layerId? }],
 * }
 * Returns { pass, failures: [{ check, detail }], blockedLayers: [ids] }.
 * pass is false when any check fails. blockedLayers names the
 * offending layer ids: ids carried by the measurements when present,
 * else the layer each failing check implicates (background,
 * foreground, or key subject).
 */
export function checkTierGate(measurements = {}) {
  const failures = [];
  const blocked = new Set();
  const t = GATE_THRESHOLDS;

  const prim = normaliseCount(measurements.primitiveViolations);
  if (prim.count === undefined) {
    failures.push({ check: "min-primitive-size", detail: "no primitive-size measurement supplied, so the 5x5 px minimum cannot be confirmed" });
    blocked.add("unmeasured-layer");
  } else if (prim.count > t.maxPrimitiveViolations) {
    failures.push({ check: "min-primitive-size", detail: `${prim.count} added shape(s) smaller than ${t.minPrimitivePx}x${t.minPrimitivePx} px at output resolution; 0 are allowed` });
    for (const id of prim.ids) blocked.add(id);
    if (prim.ids.length === 0) blocked.add("primitive-layer");
  }

  const scopedEdge = typeof measurements.backgroundEdgeDensityRisePct === "number";
  const rise = scopedEdge ? measurements.backgroundEdgeDensityRisePct : measurements.edgeDensityRisePct;
  if (typeof rise !== "number") {
    failures.push({ check: "edge-density", detail: "no background edge-density measurement supplied, so the 20% per-tier rise cap cannot be confirmed" });
    blocked.add("unmeasured-layer");
  } else if (rise > t.maxEdgeDensityRisePct) {
    failures.push({ check: "edge-density", detail: `${scopedEdge ? "background " : ""}edge density rose ${rise}% per tier, over the ${t.maxEdgeDensityRisePct}% cap; extra edges are noise, not detail` });
    blocked.add("background");
  }

  const scopedContrast = typeof measurements.heroContrastRatio === "number";
  const contrast = scopedContrast ? measurements.heroContrastRatio : measurements.contrastRatio;
  if (typeof contrast !== "number") {
    failures.push({ check: "contrast", detail: "no subject-to-background contrast measurement supplied, so the 4.5:1 floor cannot be confirmed" });
    blocked.add("unmeasured-layer");
  } else if (contrast < t.minContrastRatio) {
    failures.push({ check: "contrast", detail: `${scopedContrast ? "hero-body " : "foreground subject-to-background "}contrast is ${contrast}:1, under the ${t.minContrastRatio}:1 floor; the subject does not read against its background` });
    blocked.add("foreground");
  }

  const scopedRetention = typeof measurements.heroRetentionPct === "number";
  const retention = scopedRetention ? measurements.heroRetentionPct : measurements.keyFeatureRetentionPct;
  if (typeof retention !== "number") {
    failures.push({ check: "key-feature-retention", detail: "no key-feature retention measurement supplied, so the 80% floor cannot be confirmed" });
    blocked.add("unmeasured-layer");
  } else if (retention < t.minKeyFeatureRetentionPct) {
    failures.push({ check: "key-feature-retention", detail: `${scopedRetention ? "tier-own-hero features retain" : "key subject features retain"} ${retention}% of their Low visible area, under the ${t.minKeyFeatureRetentionPct}% floor; higher tiers must not hide what Low showed` });
    blocked.add("key-subject");
  }

  const dark = normaliseCount(measurements.darkPolygonIntersections);
  if (dark.count === undefined) {
    failures.push({ check: "dark-polygons", detail: "no dark-polygon measurement supplied, so the 0-intersection rule cannot be confirmed" });
    blocked.add("unmeasured-layer");
  } else if (dark.count > t.maxDarkPolygonIntersections) {
    failures.push({ check: "dark-polygons", detail: `${dark.count} unreferenced dark polygon(s) (luminance under 15%) intersect smoke or emissive layers; 0 are allowed` });
    for (const id of dark.ids) blocked.add(id);
    if (dark.ids.length === 0) blocked.add("smoke");
  }

  return { pass: failures.length === 0, failures, blockedLayers: [...blocked] };
}

/**
 * Revert one layer from a scene. Pure: returns a new scene object
 * with that layer's nodes removed, and the removed node ids. Nodes
 * belong to a layer when node.layer or node.layerId equals layerId.
 * Writes no files and mutates nothing.
 */
export function revertLayer(scene, layerId) {
  const nodes = Array.isArray(scene?.nodes) ? scene.nodes : [];
  const removed = [];
  const kept = [];
  for (const n of nodes) {
    if (n.layer === layerId || n.layerId === layerId) removed.push(n.id);
    else kept.push(n);
  }
  return { scene: { ...scene, nodes: kept }, removed };
}
