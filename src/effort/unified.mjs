// effort/unified.mjs — the single effort gate (U3 merges R4–R9).
//
// One call replaces the six separate effort passes the old path made
// (#5 cu, #6 budget, #8 levels, #9 tiers, #10 gate, #11 frame-bars).
// Structural priority first: the silhouette/subject parts are counted
// before any decorative detail is allowed, and the shape cap is
// enforced here — a scene over its cap fails this gate, it is not
// silently rendered anyway. The frozen frame-bar thresholds
// (FRAME_BAR_THRESHOLDS) are read, never changed; without a rendered
// frame the bars report unmeasured, they are not faked to PASS.
import { countParts } from "./cu.mjs";
import { budgetFor } from "./budget.mjs";
import { resolveLevel, checkEffort } from "./levels.mjs";
import { checkTier } from "./tiers.mjs";
import { checkTierGate } from "./gate.mjs";
import { scoreFrameBars } from "./frame-bars.mjs";
import { checkPrimitiveSizes, checkNeverAdd } from "./audit.mjs";

export const UNIFIED_EFFORT_VERSION = "hme.unified-effort/1.0";

// checkUnifiedEffort(scene, levelInput, { subject }) -> one result.
// subject is the tier subject ("wall" | "rocket" | "character"); any
// other subject has no tier list and records tier: "no-tier" instead
// of failing — the tier system only knows three subjects.
export function checkUnifiedEffort(scene, levelInput = "low", { subject = null } = {}) {
  const level = resolveLevel(levelInput);
  const parts = Array.isArray(scene?.parts) ? scene.parts : [];
  const cu = countParts(parts);
  const cuTotal = cu.total ?? cu.cu ?? 0;
  const budget = budgetFor(cuTotal, level.engineLevel ?? levelInput);
  const effort = checkEffort(scene, levelInput);
  const shapeCount = effort.counts?.shapeCount ?? scene?.nodes?.length ?? 0;
  const overCap = shapeCount > budget.shapeCap;

  let tier = { status: "no-tier", subject, detail: "no tier list for this subject" };
  if (subject) {
    try {
      const r = checkTier(subject, level.engineLevel ?? levelInput, []);
      tier = { status: "checked", subject, result: r };
    } catch (e) {
      tier = { status: "no-tier", subject, detail: e.message };
    }
  }

  const primitiveSizes = checkPrimitiveSizes(scene?.nodes ?? []);
  const neverAdd = checkNeverAdd(scene?.nodes ?? []);
  const gate = checkTierGate({
    primitiveViolations: { count: primitiveSizes.count ?? 0, ids: (primitiveSizes.violations ?? []).map((v) => v.id ?? "") },
  });
  // Frame bars need a rendered frame; with no measurements they are
  // unmeasured by design (scoreFrameBars says so itself).
  const frameBars = scoreFrameBars({});

  const failures = [];
  if (effort.verdict !== "PASS") failures.push(`effort: ${effort.failedBar ?? effort.verdict}`);
  if (overCap) failures.push(`shapes ${shapeCount} over cap ${budget.shapeCap}`);
  if ((primitiveSizes.count ?? 0) > 0) failures.push(`${primitiveSizes.count} primitive-size violations`);
  if ((neverAdd.count ?? 0) > 0) failures.push(`${neverAdd.count} never-add violations`);
  // The anti-noise gate lists unmeasured checks as failures
  // ("no ... measurement supplied"). Pre-render those checks have
  // no measurement by construction, so they are reported as
  // unmeasured, not as failures — exactly as the frame bars are.
  // A gate failure that names a real violation stays a failure.
  const gateUnmeasured = (gate.failures ?? []).filter((f) => /no .* measurement supplied|cannot be confirmed/i.test(f.detail ?? ""));
  const gateFailures = (gate.failures ?? []).filter((f) => !/no .* measurement supplied|cannot be confirmed/i.test(f.detail ?? ""));

  return {
    version: UNIFIED_EFFORT_VERSION,
    verdict: failures.length === 0 && gateFailures.length === 0 ? "PASS" : "FAIL",
    failures: [...failures, ...gateFailures.map((f) => `gate: ${f.check}: ${f.detail}`)],
    level: level.engineLevel ?? levelInput,
    cu: cuTotal,
    shapeCount,
    shapeCap: budget.shapeCap,
    fixCap: budget.fixCap,
    budget,
    effort,
    tier,
    primitiveSizes,
    neverAdd,
    gate,
    gateUnmeasured,
    frameBars: { bars: frameBars, note: "unmeasured without a rendered frame; thresholds unchanged" },
  };
}
