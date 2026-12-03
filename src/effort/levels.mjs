// Drawing Effort, the one canonical system.
//
// Two proposals existed and they conflicted. Gemini proposed fixed
// shape counts per level (Sketch 10-50, Clean 50-150, Detailed
// 800-3000 total, Polished 4000-15000 total). The engine already
// budgets by CU, the complexity of what is in the scene, so a fixed
// count cannot be right for every scene: a rocket with 160 CU needs
// more shapes than a walker with 38 CU, at the same level. This file
// resolves the conflict. The CU budget in budget.mjs is the engine
// truth. The four Gemini names map onto it, and the Gemini
// checklist items ride on top of it. There is one system, not two.
//
// Map: Sketch = low, Clean = medium, Detailed = high,
// Polished = very-high, Polished-max = max. Old engine ids
// (low, medium, high, very-high, max) still work, so existing
// effort-budgeted scenes keep rendering.
//
// The checklist has two kinds of item. JSON items can be measured
// from the scene file alone, and the CLI scores them. Render items
// cannot be measured from JSON alone: grain, luma, outline density
// on pixels, true shape area, shadows, and light direction need a
// rendered frame or a human eye. The CLI lists render items as
// UNKNOWN, never as a pass, and never counts them in the score.
// A box in a scene file is a placement box, not a shape area, so
// the large-flat-shape check (no flat shape over 20% of the canvas
// without detail) is a render item, not a JSON item.

import { budgetFor, underTarget, LEVEL_IDS } from "./budget.mjs";
import { countParts } from "./cu.mjs";

export const NAMED_LEVELS = {
  sketch: { name: "sketch", engine: "low", checklistBarPct: 0, minLayers: 2, minColours: 2, needsGradient: false, needsStroke: false },
  clean: { name: "clean", engine: "medium", checklistBarPct: 50, minLayers: 4, minColours: 5, needsGradient: false, needsStroke: true },
  detailed: { name: "detailed", engine: "high", checklistBarPct: 70, minLayers: 6, minColours: 8, needsGradient: true, needsStroke: true },
  polished: { name: "polished", engine: "very-high", checklistBarPct: 90, minLayers: 8, minColours: 10, needsGradient: true, needsStroke: true },
  "polished-max": { name: "polished-max", engine: "max", checklistBarPct: 90, minLayers: 8, minColours: 10, needsGradient: true, needsStroke: true },
};

export const LEVEL_NAMES = Object.keys(NAMED_LEVELS);

// The four repeatable passes, in order. Each names its check
// number from the Gemini brainstorm. None of them can be scored
// from a scene file alone: they compare a before frame with an
// after frame, so the CLI lists them as steps with their check,
// not as passes.
export const PASSES = [
  {
    id: "detail",
    name: "Detail pass",
    adds: "Surface texture, fine lines, small patterns.",
    mustNotBreak: "The shape, pose, and palette of the object.",
    check: "Texture density: shape count up about 200% inside the object box, silhouette change under 5%.",
  },
  {
    id: "lighting",
    name: "Lighting pass",
    adds: "Cast shadows, highlights, and gradients from one light source.",
    mustNotBreak: "The base colour or position of any object.",
    check: "Shadow consistency: share of shadows cast opposite to the one light vector.",
  },
  {
    id: "outline",
    name: "Outline pass",
    adds: "A clean, consistent line around the silhouette of named objects.",
    mustNotBreak: "Internal detail or colouring.",
    check: "Contour adherence: mean distance between the drawn outline and the true silhouette.",
  },
  {
    id: "consistency",
    name: "Consistency pass",
    adds: "Stability between frames: no flicker, popping, or jitter on static parts.",
    mustNotBreak: "Intended motion.",
    check: "Temporal incoherence: standard deviation of shape count and mean colour over 10 frames on a static object. Lower is better.",
  },
];

// The five ranked gaps from the Gemini brainstorm, each with the
// proof bar that closes it. These are the gaps the effort system
// exists to close, not a to-do list for this file.
export const GAPS = [
  { rank: 1, gap: "Character faces and hands", proof: "Landmark stability within 2% over 30 frames, plus a hand pose plausibility score." },
  { rank: 2, gap: "Walk cycles and physical weight", proof: "Foot plant adhesion 95% or more over 5 steps: the planted foot stays at 0 velocity while it touches the ground." },
  { rank: 3, gap: "Scene density and spatial depth", proof: "Hero scenes hold 80 or more deliberate vector shapes, at least 3 depth layers with measurable parallax, and at least 3:1 tonal contrast between hero subject and backdrop." },
  { rank: 4, gap: "Motion timing, secondary overlap, and camera craft", proof: "0% raw linear easing on hero or organic movement, secondary parts lag the primary move by 2 to 5 frames, and no shot stays fully static for over 2 seconds." },
  { rank: 5, gap: "Lighting, shadows, and surface finish", proof: "100% of grounded subjects and key props cast a contact shadow that matches one scene light angle, hero forms carry at least 2 tonal planes, and frames show a 1 to 3% grain floor within a 60-30-10 colour balance." },
];

/** Resolve a level name or an old engine id to its named level. */
export function resolveLevel(input) {
  const key = String(input || "").trim().toLowerCase();
  if (NAMED_LEVELS[key]) return NAMED_LEVELS[key];
  if (LEVEL_IDS.includes(key)) {
    const found = Object.values(NAMED_LEVELS).find((l) => l.engine === key);
    if (found) return found;
  }
  throw new Error(`unknown effort level "${input}", expected one of ${[...LEVEL_NAMES, ...LEVEL_IDS].join(", ")}`);
}

/** The budget for one scene at one named level. CU is the engine truth. */
export function budgetForLevel(cu, levelInput, opts) {
  const level = resolveLevel(levelInput);
  return { ...budgetFor(cu, level.engine, opts), namedLevel: level.name };
}

function hexColoursOf(node) {
  const out = new Set();
  const props = node?.props || {};
  const take = (v) => {
    if (typeof v === "string" && /^#[0-9a-fA-F]{6}$/.test(v)) out.add(v.toUpperCase());
  };
  take(props.fill);
  take(props.stroke);
  const fill = props.fill;
  if (fill && typeof fill === "object" && Array.isArray(fill.stops)) {
    for (const s of fill.stops) take(s?.color);
  }
  return out;
}

function hasGradient(node) {
  const fill = node?.props?.fill;
  return Boolean(fill && typeof fill === "object" && Array.isArray(fill.stops) && fill.stops.length >= 2);
}

/**
 * Estimate CU for a scene with no parts list. This is an estimate,
 * not a substitute for a parts list. Layers count at 8 CU each.
 * Motion counts at 6 CU per distinct animated node, capped at 5
 * nodes, because extra tracks are usually fades on the same nodes,
 * not new motion systems. Subjects count at 10 CU per shape node
 * whose box is at least 2% of viewport width, capped at 3, because
 * a scene has at most a few hero subjects and extra large shapes
 * are background or parts of a hero. A scene with a parts list
 * uses countParts instead, and this estimate is never used.
 */
export function estimateCu(scene) {
  const nodes = Array.isArray(scene?.nodes) ? scene.nodes : [];
  const width = scene?.meta?.width || 1920;
  const layers = new Set(nodes.map((n) => n.z)).size;
  const timeline = Array.isArray(scene?.timeline) ? scene.timeline : [];
  const motionNodes = new Set(timeline.map((t) => t.node)).size;
  const subjects = nodes.filter((n) => {
    const box = n?.box || {};
    return n?.type === "shape" && typeof box.w === "number" && (box.w / width) * 100 >= 2;
  }).length;
  const layerCu = layers * 8;
  const motionCu = Math.min(motionNodes, 5) * 6;
  const subjectCu = Math.min(subjects, 3) * 10;
  return {
    cu: layerCu + motionCu + subjectCu,
    source: "estimate",
    breakdown: { layers, layerCu, motionNodes, motionCu, subjects, subjectCu },
  };
}

/** Count shapes, layers, and colours in a scene file. */
export function countScene(scene) {
  const nodes = Array.isArray(scene?.nodes) ? scene.nodes : [];
  const shapes = nodes.filter((n) => n?.type === "shape");
  const texts = nodes.filter((n) => n?.type === "text");
  const layers = new Set(nodes.map((n) => n.z)).size;
  const colours = new Set();
  for (const n of nodes) for (const c of hexColoursOf(n)) colours.add(c);
  const palette = scene?.palette && typeof scene.palette === "object" ? scene.palette : {};
  for (const v of Object.values(palette)) {
    if (typeof v === "string" && /^#[0-9a-fA-F]{6}$/.test(v)) colours.add(v.toUpperCase());
  }
  const gradients = nodes.filter(hasGradient).length;
  const strokes = nodes.filter((n) => n?.props?.stroke).length;
  let cu;
  let cuSource;
  let cuBreakdown = null;
  if (Array.isArray(scene?.parts) && scene.parts.length) {
    cu = countParts(scene.parts).cu;
    cuSource = "parts";
  } else {
    const est = estimateCu(scene);
    cu = est.cu;
    cuSource = est.source;
    cuBreakdown = est.breakdown;
  }
  return {
    nodeCount: nodes.length,
    shapeCount: shapes.length,
    textCount: texts.length,
    layers,
    colourCount: colours.size,
    colours: [...colours].sort(),
    gradientCount: gradients,
    strokeCount: strokes,
    cu,
    cuSource,
    cuBreakdown,
  };
}

// Checklist items that can be measured from JSON alone, per level.
// Render items are listed separately and never scored.
// The shapes item is a CAP, not a quota (see budget.mjs): a scene
// may use fewer shapes than the cap and still pass, and fails only
// when it is over the cap.
export function checklistFor(levelInput, counts, budget) {
  const level = resolveLevel(levelInput);
  const cap = underTarget({ cu: budget.cu, level: level.engine, shapesUsed: counts.shapeCount });
  const items = [
    {
      id: "shapes",
      label: "Shapes within the CU budget cap",
      kind: "json",
      measured: counts.shapeCount,
      bound: budget.shapeCap,
      status: cap.ok ? "PASS" : "FAIL",
      detail: `${counts.shapeCount} shapes against a cap of ${budget.shapeCap} at ${level.name} (${budget.cu} CU); fewer than the cap is fine, over the cap is noise.`,
    },
    {
      id: "layers",
      label: "Depth layers",
      kind: "json",
      measured: counts.layers,
      bound: level.minLayers,
      status: counts.layers >= level.minLayers ? "PASS" : "FAIL",
      detail: `${counts.layers} distinct z layers, bar ${level.minLayers}.`,
    },
    {
      id: "colours",
      label: "Distinct colours",
      kind: "json",
      measured: counts.colourCount,
      bound: level.minColours,
      status: counts.colourCount >= level.minColours ? "PASS" : "FAIL",
      detail: `${counts.colourCount} distinct colours, bar ${level.minColours}.`,
    },
    {
      id: "tones",
      label: "Two tones: at least one gradient fill",
      kind: "json",
      measured: counts.gradientCount,
      bound: level.needsGradient ? 1 : 0,
      status: !level.needsGradient || counts.gradientCount >= 1 ? "PASS" : "FAIL",
      detail: level.needsGradient
        ? `${counts.gradientCount} gradient fills, bar 1.`
        : "No gradient needed at this level.",
    },
    {
      id: "outlines",
      label: "Outlines on key shapes",
      kind: "json",
      measured: counts.strokeCount,
      bound: level.needsStroke ? 1 : 0,
      status: !level.needsStroke || counts.strokeCount >= 1 ? "PASS" : "FAIL",
      detail: level.needsStroke
        ? `${counts.strokeCount} nodes with a stroke, bar 1.`
        : "No stroke needed at this level.",
    },
  ];
  const measuredItems = items.filter((i) => i.kind === "json");
  const passed = measuredItems.filter((i) => i.status === "PASS").length;
  const scorePct = measuredItems.length ? Math.round((passed / measuredItems.length) * 100) : 0;
  return {
    level: level.name,
    engineLevel: level.engine,
    barPct: level.checklistBarPct,
    items,
    unmeasured: [
      "Two tones per major object: needs a rendered frame to see which tones belong to which object.",
      "One directional light with consistent shadows: needs a rendered frame to see shadow direction.",
      "Surface detail on 2 or more objects: needs a rendered frame to see detail inside objects.",
      "No large flat shape over 20% of the canvas without detail: needs a rendered frame, because a scene box is a placement box, not a shape area.",
      "Multi-tone shading, specular highlights, cast shadows that interact, glows, atmospheric perspective: needs a rendered frame or a human eye.",
      "Grain, luma, and outline density on pixels: needs a rendered frame, measured by hme frame-style.",
    ],
    passed,
    measured: measuredItems.length,
    scorePct,
    scorePass: scorePct >= level.checklistBarPct,
  };
}

/** Full effort check for one scene at one level. Pure function. */
export function checkEffort(scene, levelInput) {
  const counts = countScene(scene);
  const budget = budgetForLevel(counts.cu, levelInput);
  const checklist = checklistFor(levelInput, counts, budget);
  const cap = underTarget({ cu: counts.cu, level: checklist.engineLevel, shapesUsed: counts.shapeCount });
  const shapesPass = cap.ok;
  const verdict = shapesPass && checklist.scorePass ? "PASS" : "FAIL";
  const failedBar = verdict === "PASS" ? null
    : !shapesPass ? `Shapes ${counts.shapeCount} over cap ${cap.cap}`
    : `Checklist ${checklist.scorePct}% under bar ${checklist.barPct}%`;
  return { verdict, failedBar, level: checklist.level, engineLevel: checklist.engineLevel, counts, budget, checklist, passes: PASSES, gaps: GAPS };
}
