// Dynamic effort budget.
//
// Source: Gemini 4 Neon, Nov 20 2026. Effort is a factor of the
// scene, never a fixed shape count: base shapes = CU x 1.5, then a
// multiplier per level. Frame rate stays 24 fps at every level in
// this build; Neon's proposal to raise it to 30 fps at Medium and
// 60 fps at High stays open, because it changes the motion look,
// not just the effort.
export const FPS = 24;
export const MIN_SHAPES = 25;
export const MAX_SHAPES = 1500;
export const MAX_ROUNDS = 12;
export const MAX_PAINT_MS_PER_FRAME = 50;
export const FLOOR_CU = 120;
export const FLOOR_ARRAY_PARTS = 10;
export const LOW_FLOOR_MULTIPLIER = 0.85;

export const LEVELS = {
  low: { multiplier: 0.6, fixCap: 1, verifyFrames: 0, resolution: [854, 480], roundOffset: 0 },
  medium: { multiplier: 1.0, fixCap: 1, verifyFrames: 3, resolution: [854, 480], roundOffset: 1 },
  high: { multiplier: 1.6, fixCap: 2, verifyFrames: 6, resolution: [1920, 1080], roundOffset: 2 },
  "very-high": { multiplier: 2.5, fixCap: 4, verifyFrames: 10, resolution: [1920, 1080], roundOffset: 3 },
  max: { multiplier: 3.8, fixCap: 7, verifyFrames: 15, resolution: [1920, 1080], roundOffset: 5 },
};
export const LEVEL_IDS = Object.keys(LEVELS);

/**
 * Budget for one scene at one level.
 * cu: weighted CU from countParts. arraysNeedingLegibleParts: how
 * many parts of a repeating array must stay legible on screen.
 *
 * The shape number is a CAP, not a quota. A scene may use fewer
 * shapes than the cap and still be done: the cap is the ceiling
 * above which extra shapes are noise until a named improvement
 * (see src/effort/tiers.mjs) justifies them. Filling the cap with
 * scatter dots, flecks, or filler polygons to hit the number is
 * the failure the effort test caught. Use underTarget() to check
 * a shape count against the cap.
 *
 * Floor rule: CU at or above 120, or an array needing more than 10
 * legible parts, raises the Low multiplier to 0.85 and enforces 1
 * visual fix, so Low stays readable. That is why the rocket launch
 * (160 CU, 33 engines) budgets Low at 204 shapes, not the plain
 * 0.6x table value of 144: the floor rule overrides the table.
 */
export function budgetFor(cu, level, { arraysNeedingLegibleParts = 0 } = {}) {
  const spec = LEVELS[level];
  if (!spec) throw new Error(`unknown effort level "${level}", expected one of ${LEVEL_IDS.join(", ")}`);
  const floorRaised = cu >= FLOOR_CU || arraysNeedingLegibleParts > FLOOR_ARRAY_PARTS;
  const multiplier = level === "low" && floorRaised ? LOW_FLOOR_MULTIPLIER : spec.multiplier;
  const shapeTarget = Math.min(MAX_SHAPES, Math.max(MIN_SHAPES, Math.round(cu * 1.5 * multiplier)));
  const drawRounds = Math.min(MAX_ROUNDS, 1 + Math.floor(cu / 80) + spec.roundOffset);
  const fixCap = level === "low" && floorRaised ? Math.max(1, spec.fixCap) : spec.fixCap;
  return {
    level,
    cu,
    multiplier,
    // shapeCap is the ceiling. shapeTarget is kept as an alias so
    // existing callers keep working; both hold the same number.
    shapeCap: shapeTarget,
    shapeTarget,
    drawRounds,
    fixCap,
    verifyFrames: spec.verifyFrames,
    resolution: [...spec.resolution],
    fps: FPS,
    floorRaised,
  };
}

/**
 * Check a shape count against the cap. Fewer shapes than the cap
 * is fine: the cap is a ceiling, not a quota to fill. Returns
 * { ok, used, cap, headroom, warning } where warning is null when
 * under the cap and a plain-language string when over it.
 */
export function underTarget({ cu, level, shapesUsed }) {
  const budget = budgetFor(cu, level);
  const cap = budget.shapeCap;
  const used = shapesUsed;
  const headroom = cap - used;
  const ok = used <= cap;
  return {
    ok,
    used,
    cap,
    headroom,
    warning: ok
      ? null
      : `${used} shapes is ${used - cap} over the cap of ${cap} at ${level}; remove shapes or name the improvement that justifies them, do not keep them to fill the number`,
  };
}

/**
 * Budget feedback after the audits. The shape target ratchets down
 * by the exact number of pruned shapes, so round 2 cannot refill
 * the void. Draw rounds stay fixed; the freed budget is reported
 * as reallocated to hero motion and shading. The fix cap drops by
 * 1 for every 15% of shapes pruned, so the engine stops burning
 * repair loops trying to re-draw deleted fluff.
 */
export function applyBudgetFeedback(budget, { pruned, totalShapes }) {
  const total = Math.max(1, totalShapes);
  const prunedPct = pruned / total;
  const fixCapDrop = Math.floor(prunedPct / 0.15);
  return {
    ...budget,
    shapeCap: Math.max(MIN_SHAPES, (budget.shapeCap ?? budget.shapeTarget) - pruned),
    shapeTarget: Math.max(MIN_SHAPES, budget.shapeTarget - pruned),
    fixCap: Math.max(0, budget.fixCap - fixCapDrop),
    drawRounds: budget.drawRounds,
    pruned,
    prunedPct,
    reallocated: "freed budget to hero motion and shading",
  };
}

/**
 * The knee test. Level N is the knee when the next level up gains
 * under 4 quality points and the frames barely change (mean LPIPS
 * under 0.03) while time jumps over 40%.
 */
export function kneeTest({ q, qNext, lpips, t, tNext }) {
  const dQ = qNext - q;
  const dT = t > 0 ? (tNext - t) / t : 0;
  const isKnee = dQ < 4 && lpips < 0.03 && dT > 0.4;
  return { isKnee, dQ, dT, lpips };
}
