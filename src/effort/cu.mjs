// CU counting and the parts-list gate.
//
// Source: Gemini 4 Neon, Nov 20 2026, dynamic effort design plus the
// CU-inflation solution. Two scales, reconciled here, not hidden:
//   - Weighted CU is the budget unit. A focal subject costs 10, a
//     repeating array 15, a depth layer 8, a motion track 6.
//   - Assemblies is Neon's proof-example unit: 1 per assembly, in
//     0.5 steps for a combined or partial assembly. The rocket-dawn
//     proof counts 3.5 assemblies drawn and 0.5 held; the same parts
//     count 49 weighted CU. Both numbers are returned by countParts,
//     so neither scale is silently converted into the other.
//
// The assembly rule decides what counts at all. An item counts only
// if it needs its own coordinate group, a silhouette at least 2% of
// viewport width, its own motion track, a repeating array of at least
// 3 instances, or a parallax depth layer. Adjectives, lighting
// moods, and micro-textures cost 0 CU: they are realised as a
// gradient, a filter, or a stroke style, never as an assembly.
//
// Gate scope, stated plainly: the parts gate is enforced for
// effort-budgeted renders, scenes that carry an `effort` block.
// Legacy scenes with no effort block keep rendering as before, so
// every existing fixture still validates and no in-flight render
// breaks. Set REQUIRE_PARTS_FOR_ALL to true to make the gate
// unconditional, after the existing scenes have been migrated.
export const REQUIRE_PARTS_FOR_ALL = false;

export const CU_WEIGHTS = { subject: 10, array: 15, layer: 8, motion: 6 };
export const PART_KINDS = ["subject", "array", "layer", "motion", "decoration", "texture", "atmosphere"];
export const ZERO_COST_KINDS = new Set(["decoration", "texture", "atmosphere"]);
export const MIN_SILHOUETTE_WIDTH_PCT = 2;
export const MIN_ARRAY_INSTANCES = 3;
export const ESCROW_HEADROOM = 0.2;

/** Worked examples from the Neon dynamic-effort design, as part lists. */
export const WORKED_EXAMPLES = {
  walker: [
    { id: "walker", kind: "subject", role: "walker", frames: { in: 0, out: 240 }, bboxPct: 8, nodes: ["walker"], silhouetteWidthPct: 6, hasCoordinateGroup: true },
    { id: "sky", kind: "layer", role: "sky", frames: { in: 0, out: 240 }, bboxPct: 100, nodes: ["sky"], isDepthLayer: true },
    { id: "ground", kind: "layer", role: "ground", frames: { in: 0, out: 240 }, bboxPct: 100, nodes: ["ground"], isDepthLayer: true },
    { id: "walk", kind: "motion", role: "walk cycle", frames: { in: 0, out: 240 }, bboxPct: 8, nodes: ["walker"], hasMotionTrack: true },
    { id: "pan", kind: "motion", role: "camera pan", frames: { in: 0, out: 240 }, bboxPct: 100, nodes: [], hasMotionTrack: true },
  ],
  wall: [
    { id: "walker", kind: "subject", role: "walker on the wall", frames: { in: 0, out: 240 }, bboxPct: 6, nodes: ["walker"], silhouetteWidthPct: 5, hasCoordinateGroup: true },
    { id: "wall", kind: "subject", role: "the Great Wall", frames: { in: 0, out: 240 }, bboxPct: 40, nodes: ["wall"], silhouetteWidthPct: 90, hasCoordinateGroup: true },
    { id: "crenellations", kind: "array", role: "wall crenellations", frames: { in: 0, out: 240 }, bboxPct: 12, nodes: ["wall"], instances: 40 },
    { id: "towers", kind: "array", role: "watch towers", frames: { in: 0, out: 240 }, bboxPct: 10, nodes: ["tower-1", "tower-2"], instances: 4 },
    { id: "sky", kind: "layer", role: "sky", frames: { in: 0, out: 240 }, bboxPct: 100, nodes: ["sky"], isDepthLayer: true },
    { id: "mountains-far", kind: "layer", role: "far mountain range", frames: { in: 0, out: 240 }, bboxPct: 60, nodes: ["mountains-far"], isDepthLayer: true },
    { id: "mountains-near", kind: "layer", role: "near mountain range", frames: { in: 0, out: 240 }, bboxPct: 70, nodes: ["mountains-near"], isDepthLayer: true },
    { id: "foreground", kind: "layer", role: "foreground slope", frames: { in: 0, out: 240 }, bboxPct: 50, nodes: ["foreground"], isDepthLayer: true },
    { id: "walk", kind: "motion", role: "walk cycle", frames: { in: 0, out: 240 }, bboxPct: 6, nodes: ["walker"], hasMotionTrack: true },
    { id: "pan", kind: "motion", role: "camera pan", frames: { in: 0, out: 240 }, bboxPct: 100, nodes: [], hasMotionTrack: true },
    { id: "clouds", kind: "motion", role: "cloud drift", frames: { in: 0, out: 240 }, bboxPct: 20, nodes: ["clouds"], hasMotionTrack: true },
  ],
  rocket: [
    { id: "booster", kind: "subject", role: "booster", frames: { in: 0, out: 240 }, bboxPct: 10, nodes: ["booster"], silhouetteWidthPct: 8, hasCoordinateGroup: true },
    { id: "ship", kind: "subject", role: "ship", frames: { in: 0, out: 240 }, bboxPct: 8, nodes: ["ship"], silhouetteWidthPct: 6, hasCoordinateGroup: true },
    { id: "tower", kind: "subject", role: "launch tower", frames: { in: 0, out: 240 }, bboxPct: 12, nodes: ["tower"], silhouetteWidthPct: 5, hasCoordinateGroup: true },
    { id: "satellites", kind: "subject", role: "deploying satellites", frames: { in: 0, out: 240 }, bboxPct: 15, nodes: ["satellites"], silhouetteWidthPct: 20, hasCoordinateGroup: true },
    { id: "engines", kind: "array", role: "33 raptor engines", frames: { in: 0, out: 240 }, bboxPct: 6, nodes: ["booster"], instances: 33 },
    { id: "tiles", kind: "array", role: "heat-shield tile grid", frames: { in: 0, out: 240 }, bboxPct: 5, nodes: ["ship"], instances: 200 },
    { id: "truss", kind: "array", role: "tower truss", frames: { in: 0, out: 240 }, bboxPct: 8, nodes: ["tower"], instances: 12 },
    { id: "solar-panels", kind: "array", role: "satellite solar panels", frames: { in: 0, out: 240 }, bboxPct: 4, nodes: ["satellites"], instances: 26 },
    { id: "sky", kind: "layer", role: "sky", frames: { in: 0, out: 240 }, bboxPct: 100, nodes: ["sky"], isDepthLayer: true },
    { id: "pad", kind: "layer", role: "launch pad", frames: { in: 0, out: 240 }, bboxPct: 40, nodes: ["pad"], isDepthLayer: true },
    { id: "horizon", kind: "layer", role: "horizon", frames: { in: 0, out: 240 }, bboxPct: 60, nodes: ["horizon"], isDepthLayer: true },
    { id: "liftoff", kind: "motion", role: "liftoff", frames: { in: 0, out: 240 }, bboxPct: 20, nodes: ["booster", "ship"], hasMotionTrack: true },
    { id: "plume", kind: "motion", role: "exhaust plume", frames: { in: 0, out: 240 }, bboxPct: 15, nodes: ["plume"], hasMotionTrack: true },
    { id: "arms", kind: "motion", role: "hold-down arms", frames: { in: 0, out: 240 }, bboxPct: 8, nodes: ["tower"], hasMotionTrack: true },
    { id: "staging", kind: "motion", role: "hot staging", frames: { in: 0, out: 240 }, bboxPct: 18, nodes: ["booster", "ship"], hasMotionTrack: true },
    { id: "deploy", kind: "motion", role: "satellite deploy", frames: { in: 0, out: 240 }, bboxPct: 15, nodes: ["satellites"], hasMotionTrack: true },
    { id: "shake", kind: "motion", role: "camera shake", frames: { in: 0, out: 240 }, bboxPct: 100, nodes: [], hasMotionTrack: true },
  ],
};

/** Does this part meet the assembly rule, so it counts at all? */
export function meetsAssemblyRule(part) {
  if (!part || typeof part !== "object") return { counts: false, reason: "not a part object" };
  if (ZERO_COST_KINDS.has(part.kind)) {
    return { counts: false, reason: `${part.kind} costs 0 CU: realised as a gradient, filter, or stroke style, never as an assembly` };
  }
  if (part.kind === "array") {
    if (typeof part.instances === "number" && part.instances < MIN_ARRAY_INSTANCES) {
      return { counts: false, reason: `array needs at least ${MIN_ARRAY_INSTANCES} instances, got ${part.instances}` };
    }
    if (part.instances === undefined) return { counts: true, reason: "repeating array" };
    return { counts: true, reason: `repeating array of ${part.instances}` };
  }
  if (part.kind === "subject" && typeof part.silhouetteWidthPct === "number" && part.silhouetteWidthPct < MIN_SILHOUETTE_WIDTH_PCT) {
    return { counts: false, reason: `silhouette ${part.silhouetteWidthPct}% of viewport width is under the ${MIN_SILHOUETTE_WIDTH_PCT}% assembly rule` };
  }
  if (part.hasCoordinateGroup || part.hasMotionTrack || part.isDepthLayer) {
    return { counts: true, reason: "own coordinate group, motion track, or depth layer" };
  }
  if (part.kind === "subject" || part.kind === "layer") {
    return { counts: true, reason: `${part.kind} is a coordinate group by definition` };
  }
  if (part.kind === "motion") {
    return { counts: true, reason: "independent motion track" };
  }
  return { counts: false, reason: `kind "${part.kind}" meets none of the assembly-rule tests` };
}

/**
 * Count one part. Returns { cu, assemblies, status, reason }.
 * status: "drawn" | "held" (uncertain, escrowed) | "cut" (0 CU).
 * Uncertain parts are held at 0 CU in round 1, never half-counted.
 */
export function countPart(part) {
  const assemblies = typeof part.assemblies === "number" ? part.assemblies : 1;
  if (part.uncertain) {
    return { cu: 0, assemblies, status: "held", reason: "uncertain: held in escrow at 0 CU in round 1, never half-counted" };
  }
  const rule = meetsAssemblyRule(part);
  if (!rule.counts) return { cu: 0, assemblies: 0, status: "cut", reason: rule.reason };
  return { cu: CU_WEIGHTS[part.kind] ?? 0, assemblies, status: "drawn", reason: rule.reason };
}

/**
 * Count a parts list. Returns totals in both scales plus a per-part
 * breakdown, so the two Neon scales stay visible side by side.
 */
export function countParts(parts) {
  const list = Array.isArray(parts) ? parts : [];
  const breakdown = list.map((p) => ({ id: p.id, kind: p.kind, ...countPart(p) }));
  const sum = (status) => breakdown.filter((b) => b.status === status).reduce(
    (acc, b) => ({ cu: acc.cu + b.cu, assemblies: acc.assemblies + b.assemblies }), { cu: 0, assemblies: 0 });
  const drawn = sum("drawn");
  const held = sum("held");
  const cut = breakdown.filter((b) => b.status === "cut");
  return {
    cu: drawn.cu,
    assemblies: drawn.assemblies,
    drawn,
    held,
    cut,
    parts: breakdown,
    totalParts: list.length,
  };
}

/** Release escrowed parts only when round 1 has real headroom. */
export function releaseEscrow(heldParts, { frameTimeHeadroom }) {
  const headroom = typeof frameTimeHeadroom === "number" ? frameTimeHeadroom : 0;
  if (headroom >= ESCROW_HEADROOM) {
    return { released: heldParts, held: [], headroom, reason: `frame-time headroom ${(headroom * 100).toFixed(0)}% is at least ${(ESCROW_HEADROOM * 100).toFixed(0)}%, escrow released` };
  }
  return { released: [], held: heldParts, headroom, reason: `frame-time headroom ${(headroom * 100).toFixed(0)}% is under ${(ESCROW_HEADROOM * 100).toFixed(0)}%, escrow stays held` };
}

const err = (code, path, message) => ({ code, path, message });

/**
 * The parts-list gate. Returns { errors, warnings, counts }.
 * round 1: escrowed parts are exempt from the node-existence check,
 * because their nodes are not drawn yet. Round 2: a released escrow
 * part must have its nodes in the scene, or the gate fails.
 *
 * A scene with no parts list fails with PARTS_MISSING naming the
 * scene nodes no part covers. A scene with no `effort` block is not
 * gated here: see REQUIRE_PARTS_FOR_ALL above, and the render wiring
 * in src/renderer/render.mjs, which calls this gate only for
 * effort-budgeted scenes.
 */
export function validatePartsGate(scene, { round = 1 } = {}) {
  const errors = [];
  const warnings = [];
  const duration = scene?.meta?.duration;
  const nodes = Array.isArray(scene?.nodes) ? scene.nodes : [];
  const nodeIds = new Set(nodes.map((n) => n.id));
  const parts = scene?.parts;
  if (!Array.isArray(parts) || parts.length === 0) {
    errors.push(err("PARTS_MISSING", "/parts",
      `scene has no parts list; an effort-budgeted render needs a parts list mapped to a shot list (each part: id, kind, role, frames, bboxPct, nodes). Nodes with no part: ${nodes.map((n) => n.id).join(", ") || "none"}`));
    return { errors, warnings, counts: countParts([]) };
  }
  const seen = new Set();
  const covered = new Set();
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    const at = `/parts/${i}`;
    if (!p || typeof p !== "object") { errors.push(err("PARTS_MISSING", at, "part must be an object")); continue; }
    if (typeof p.id !== "string" || p.id.length === 0) errors.push(err("PARTS_MISSING", `${at}/id`, "part needs a non-empty id"));
    else if (seen.has(p.id)) errors.push(err("PARTS_MISSING", `${at}/id`, `part id "${p.id}" is used twice`));
    else seen.add(p.id);
    if (!PART_KINDS.includes(p.kind)) errors.push(err("PARTS_MISSING", `${at}/kind`, `part "${p.id}" kind must be one of ${PART_KINDS.join(", ")}, got ${JSON.stringify(p.kind)}`));
    if (typeof p.role !== "string" || p.role.length === 0) errors.push(err("PARTS_MISSING", `${at}/role`, `part "${p.id}" needs a role naming what it is in the shot`));
    const f = p.frames;
    if (!f || !Number.isInteger(f.in) || !Number.isInteger(f.out) || f.in < 0 || f.out <= f.in || (typeof duration === "number" && f.out > duration)) {
      errors.push(err("PARTS_MISSING", `${at}/frames`, `part "${p.id}" frames must be {in, out} integers with 0 <= in < out <= ${duration}, got ${JSON.stringify(f)}`));
    }
    if (typeof p.bboxPct !== "number" || !(p.bboxPct > 0) || p.bboxPct > 100) {
      errors.push(err("PARTS_MISSING", `${at}/bboxPct`, `part "${p.id}" bboxPct must be an estimated bounding-box area percent of viewport in (0, 100], got ${JSON.stringify(p.bboxPct)}`));
    }
    if (!Array.isArray(p.nodes)) {
      errors.push(err("PARTS_MISSING", `${at}/nodes`, `part "${p.id}" nodes must be an array of scene node ids`));
    } else if (p.nodes.length === 0 && !ZERO_COST_KINDS.has(p.kind) && p.kind !== "motion") {
      errors.push(err("PARTS_MISSING", `${at}/nodes`, `part "${p.id}" lists no nodes; only a decoration, texture, atmosphere, or camera-motion part may have no nodes`));
    } else {
      for (const nid of p.nodes) {
        if (!nodeIds.has(nid)) {
          if (p.uncertain && round === 1) {
            warnings.push({ code: "PARTS_ESCROW", path: `${at}/nodes`, message: `part "${p.id}" is escrowed in round 1, node "${nid}" is not in the scene yet` });
          } else {
            errors.push(err("PARTS_MISSING", `${at}/nodes`, `part "${p.id}" names node "${nid}", which is not in the scene`));
          }
        } else {
          covered.add(nid);
        }
      }
    }
    if (p.assemblies !== undefined && (typeof p.assemblies !== "number" || p.assemblies <= 0 || (p.assemblies * 2) % 1 !== 0)) {
      errors.push(err("PARTS_MISSING", `${at}/assemblies`, `part "${p.id}" assemblies must be a positive number in 0.5 steps, got ${JSON.stringify(p.assemblies)}`));
    }
  }
  const uncovered = nodes.map((n) => n.id).filter((id) => !covered.has(id));
  if (uncovered.length) {
    errors.push(err("PARTS_MISSING", "/parts", `nodes with no part covering them: ${uncovered.join(", ")}`));
  }
  return { errors, warnings, counts: countParts(parts) };
}
