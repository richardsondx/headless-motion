import test from "node:test";
import assert from "node:assert/strict";
import { visibilityAudit, pixelDiffAudit, occlusionPct, sampleKeyframes } from "../../src/effort/audit.mjs";

const OUT = { width: 1920, height: 1080, durationFrames: 240 };

test("visibility audit prunes sub-pixel, tiny, and briefly seen shapes by name", () => {
  const { pruned, kept } = visibilityAudit([
    { id: "tile-1", w: 2, h: 2, onCameraFrames: 240 },
    { id: "speck", w: 3, h: 2, onCameraFrames: 2 },
    { id: "dust", w: 30, h: 30, onCameraFrames: 240 },
    { id: "hero-detail", w: 10, h: 10, onCameraFrames: 240, parentHero: true },
  ], OUT);
  assert.deepEqual(pruned.map((p) => p.id), ["tile-1", "speck"]);
  assert.deepEqual(kept, ["dust", "hero-detail"]);
  assert.ok(pruned[0].reasons.some((r) => /under 0.02%/.test(r)));
  assert.ok(pruned[1].reasons.some((r) => /under 3/.test(r)));
});

test("visibility audit: 20x20 px is under 0.02% of a 1080p frame, 21x21 px is not", () => {
  const { pruned, kept } = visibilityAudit([
    { id: "a", w: 20, h: 20, onCameraFrames: 240 },
    { id: "b", w: 21, h: 21, onCameraFrames: 240 },
  ], OUT);
  assert.deepEqual(pruned.map((p) => p.id), ["a"]);
  assert.deepEqual(kept, ["b"]);
});

test("visibility audit: a hero-parented shape is exempt from the area rule only", () => {
  const { pruned, kept } = visibilityAudit([
    { id: "hero-bit", w: 10, h: 10, onCameraFrames: 240, parentHero: true },
  ], OUT);
  assert.deepEqual(pruned, []);
  assert.deepEqual(kept, ["hero-bit"]);
});

test("pixel-diff audit flattens groups that change under 0.1% of pixels or are over 85% occluded", () => {
  const { decisions, flattenedCount } = pixelDiffAudit([
    { id: "tile-seams", changedPctUpperBound: 0.05 },
    { id: "vent-panel", changedPct: 5, occludedPct: 90 },
    { id: "crowd", changedPct: 6, occludedPct: 10 },
    { id: "rocket", hero: true, changedPct: 0.01 },
  ]);
  assert.equal(flattenedCount, 2);
  assert.equal(decisions.find((d) => d.id === "tile-seams").action, "flatten");
  assert.equal(decisions.find((d) => d.id === "vent-panel").action, "flatten");
  assert.equal(decisions.find((d) => d.id === "crowd").action, "keep");
  assert.equal(decisions.find((d) => d.id === "rocket").action, "keep");
});

test("occlusion is the fraction of a box covered by higher-z boxes", () => {
  assert.equal(occlusionPct({ x: 0, y: 0, w: 100, h: 100 }, [{ x: 0, y: 0, w: 100, h: 100 }]), 100);
  assert.equal(occlusionPct({ x: 0, y: 0, w: 100, h: 100 }, [{ x: 200, y: 200, w: 100, h: 100 }]), 0);
  assert.equal(occlusionPct({ x: 0, y: 0, w: 100, h: 100 }, [{ x: 50, y: 0, w: 50, h: 100 }]), 50);
});

test("keyframe sampling takes 5 frames across the duration", () => {
  assert.deepEqual(sampleKeyframes(240), [0, 60, 120, 179, 239]);
  assert.deepEqual(sampleKeyframes(1), [0]);
});
