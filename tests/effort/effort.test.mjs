import test from "node:test";
import assert from "node:assert/strict";
import { referenceDeltas, buildEffortReport, REFERENCE_DELTA_PCT } from "../../src/cli/effort.mjs";
import { checkEffort } from "../../src/effort/levels.mjs";

const measured = (over) => ({
  palette: [{ hex: "#FF0000", share: 0.4 }, { hex: "#00FF00", share: 0.3 }],
  flat_fill_ratio: 0.8,
  outline_density: 0.01,
  grain_mean_abs_laplacian: 10,
  mean_luma: 120,
  ...over,
});

test("reference deltas: identical frames are 0% on every bar", () => {
  const d = referenceDeltas(measured(), measured());
  assert.equal(d.within10, true);
  for (const b of d.bars) assert.equal(b.deltaPct, 0);
  assert.equal(d.bars.length, 5);
});

test("reference deltas: a 5% luma shift is within 10, a 20% shift is not", () => {
  const small = referenceDeltas(measured(), measured({ mean_luma: 126 }));
  assert.equal(small.bars.find((b) => b.bar === "Luminance Balance").deltaPct, 5);
  assert.equal(small.bars.find((b) => b.bar === "Luminance Balance").within10, true);
  const big = referenceDeltas(measured(), measured({ mean_luma: 144 }));
  assert.equal(big.bars.find((b) => b.bar === "Luminance Balance").deltaPct, 20);
  assert.equal(big.within10, false);
});

test("reference deltas: palette delta is the share of generated colours with no match", () => {
  const d = referenceDeltas(
    measured(),
    measured({ palette: [{ hex: "#FF0000", share: 0.5 }, { hex: "#0000FF", share: 0.5 }] }),
  );
  assert.equal(d.bars.find((b) => b.bar === "Palette Adherence").deltaPct, 50);
  assert.equal(d.within10, false);
});

test("reference deltas: no outline on either side is a 0% delta, not a divide by zero", () => {
  const d = referenceDeltas(
    measured({ outline_density: 0 }),
    measured({ outline_density: 0 }),
  );
  assert.equal(d.bars.find((b) => b.bar === "Outline Contract").deltaPct, 0);
});

test("delta bar is 10%", () => {
  assert.equal(REFERENCE_DELTA_PCT, 10);
});

test("buildEffortReport: PASS only when shapes and checklist pass, and reference bars are within 10", () => {
  const scene = {
    meta: { width: 1920, height: 1080, duration: 240 },
    nodes: Array.from({ length: 20 }, (_, i) => ({
      id: `n${i}`, type: "shape", z: i % 8,
      box: { w: 100, h: 100 },
      props: { fill: i === 0 ? { type: "linear", stops: [{ color: "#112233" }, { color: "#445566" }] } : `#${(i * 12345 % 0xffffff).toString(16).padStart(6, "0")}`, stroke: "#000000" },
    })),
    timeline: [],
    parts: [
      { id: "hero", kind: "subject", role: "hero", frames: { in: 0, out: 240 }, bboxPct: 10, nodes: ["n0"], silhouetteWidthPct: 6, hasCoordinateGroup: true },
    ],
  };
  const result = checkEffort(scene, "detailed");
  assert.equal(result.counts.cu, 10);
  assert.equal(result.budget.shapeTarget, 25);
  const report = buildEffortReport(result, { scenePath: "scene.json", level: "detailed", reference: null, referenceResult: null });
  assert.equal(report.verdict.status, "PASS");
  assert.equal(report.verdict.failed_bar, null);
  assert.equal(report.numbers.passes.length, 4);
  assert.equal(report.numbers.gaps.length, 5);
  const badRef = {
    deltas: { within10: false, bars: [] },
    gate: { fixes: ["[FIX-1] Use only these colours: #FF0000."] },
    composite: "effort-composite.png",
  };
  const withRef = buildEffortReport(result, { scenePath: "scene.json", level: "detailed", reference: "ref.png", referenceResult: badRef });
  assert.equal(withRef.verdict.status, "FAIL");
  assert.equal(withRef.verdict.failed_bar, "Reference bars over 10% delta");
  assert.ok(withRef.corrections.some((c) => c.fix.includes("[FIX-1]")));
});
