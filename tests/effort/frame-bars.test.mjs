// Tests for the six Drawing Effort frame bars (src/effort/frame-bars.mjs).
//
// The bars measure a rendered frame, not the scene JSON. The fixtures
// below are the real U6 calibration numbers, measured Nov 20 2026
// on frame 60 of the fisherman-at-sunrise ladder at 854x480, so a
// test that passes here means the scorer ranks the real ladder the
// way a human eye does: Clean and Sketch on top, Polished-max last.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { scoreFrameBars, FRAME_BAR_THRESHOLDS } from "../../src/effort/frame-bars.mjs";

function measurements(overrides = {}) {
  return {
    legible_feature_floor: { primitives: 100, legible: 97, share: 0.97, ...(overrides.b1 || {}) },
    hero_silhouette_integrity: { contrast_ratio: 2.6, mist_on_contour_fraction: 0.01, ...(overrides.b2 || {}) },
    clutter_ceiling: { non_hero_edge_density: 0.03, hero_edge_density: 0.08, outer_mean_edge_density: 0.03, ...(overrides.b3 || {}) },
    hero_form_shading: { value_steps: 6, luminance_range_coverage: 0.5, sun_shadow_delta: 0.25, largest_flat_fill_share: 0.3, ...(overrides.b4 || {}) },
    saliency_lock: { top_decile_in_zone_share: 0.65, outside_peak_ratio: 0.4, ...(overrides.b5 || {}) },
    atmospheric_plausibility: { sky_spike_components: 0, mountain_internal_contrast_ratio: 1.8, ...(overrides.b6 || {}) },
  };
}

describe("frame bars", () => {
  test("all six pass when every measurement meets its bar", () => {
    const r = scoreFrameBars(measurements());
    assert.equal(r.verdict, "PASS");
    assert.equal(r.passed, 6);
    assert.equal(r.total, 6);
    assert.ok(r.bars.every((b) => b.status === "PASS"));
  });

  test("thresholds match the Gemini review exactly", () => {
    assert.equal(FRAME_BAR_THRESHOLDS.legibleShareMin, 0.9);
    assert.equal(FRAME_BAR_THRESHOLDS.heroContrastMin, 2.5);
    assert.equal(FRAME_BAR_THRESHOLDS.mistOnContourMax, 0.05);
    assert.equal(FRAME_BAR_THRESHOLDS.nonHeroEdgeDensityMax, 0.06);
    assert.equal(FRAME_BAR_THRESHOLDS.heroEdgeRatioMin, 1.5);
    assert.equal(FRAME_BAR_THRESHOLDS.valueStepsMin, 4);
    assert.equal(FRAME_BAR_THRESHOLDS.luminanceCoverageMin, 0.35);
    assert.equal(FRAME_BAR_THRESHOLDS.sunShadowDeltaMin, 0.2);
    assert.equal(FRAME_BAR_THRESHOLDS.largestFlatFillMax, 0.45);
    assert.equal(FRAME_BAR_THRESHOLDS.saliencyZoneShareMin, 0.6);
    assert.equal(FRAME_BAR_THRESHOLDS.outsidePeakRatioMax, 0.5);
    assert.equal(FRAME_BAR_THRESHOLDS.skySpikesMax, 0);
    assert.equal(FRAME_BAR_THRESHOLDS.mountainContrastMax, 2.0);
  });

  test("a missing measurement is UNMEASURED and never a pass", () => {
    const r = scoreFrameBars({});
    assert.equal(r.verdict, "FAIL");
    assert.equal(r.passed, 0);
    assert.ok(r.bars.every((b) => b.status === "UNMEASURED"));
  });

  test("one failing bar fails the verdict but leaves the other five alone", () => {
    const r = scoreFrameBars(measurements({ b1: { share: 0.7, legible: 70 } }));
    assert.equal(r.verdict, "FAIL");
    assert.equal(r.passed, 5);
    assert.equal(r.bars[0].status, "FAIL");
    assert.ok(r.bars.slice(1).every((b) => b.status === "PASS"));
  });

  test("U6 Clean calibration: passes legible and clutter, fails the rest", () => {
    const r = scoreFrameBars(measurements({
      b1: { primitives: 118, legible: 115, share: 0.9746 },
      b2: { contrast_ratio: 1.14, mist_on_contour_fraction: 0.0025 },
      b3: { non_hero_edge_density: 0.03, hero_edge_density: 0.0799, outer_mean_edge_density: 0.0298 },
      b4: { value_steps: 9, luminance_range_coverage: 0.531, sun_shadow_delta: 0.01, largest_flat_fill_share: 0.297 },
      b5: { top_decile_in_zone_share: 0.112, outside_peak_ratio: 1.12 },
      b6: { sky_spike_components: 0, mountain_internal_contrast_ratio: 2.16 },
    }));
    assert.equal(r.passed, 2);
    assert.equal(r.bars[0].status, "PASS");
    assert.equal(r.bars[1].status, "FAIL");
    assert.equal(r.bars[2].status, "PASS");
    assert.equal(r.bars[3].status, "FAIL");
    assert.equal(r.bars[4].status, "FAIL");
    assert.equal(r.bars[5].status, "FAIL");
  });

  test("U6 Polished-max calibration: passes none, legible and clutter fail first", () => {
    const r = scoreFrameBars(measurements({
      b1: { primitives: 726, legible: 514, share: 0.708 },
      b2: { contrast_ratio: 1.012, mist_on_contour_fraction: 0.0019 },
      b3: { non_hero_edge_density: 0.053, hero_edge_density: 0.0868, outer_mean_edge_density: 0.0886 },
      b4: { value_steps: 10, luminance_range_coverage: 0.54, sun_shadow_delta: 0.0, largest_flat_fill_share: 0.205 },
      b5: { top_decile_in_zone_share: 0.113, outside_peak_ratio: 0.969 },
      b6: { sky_spike_components: 25, mountain_internal_contrast_ratio: 2.239 },
    }));
    assert.equal(r.passed, 0);
    assert.equal(r.verdict, "FAIL");
  });

  test("U6 Sketch calibration: passes legible, clutter, and atmosphere", () => {
    const r = scoreFrameBars(measurements({
      b1: { primitives: 55, legible: 54, share: 0.9818 },
      b2: { contrast_ratio: 1.197, mist_on_contour_fraction: 0.0006 },
      b3: { non_hero_edge_density: 0.0245, hero_edge_density: 0.0653, outer_mean_edge_density: 0.0279 },
      b4: { value_steps: 6, luminance_range_coverage: 0.408, sun_shadow_delta: 0.003, largest_flat_fill_share: 0.26 },
      b5: { top_decile_in_zone_share: 0.043, outside_peak_ratio: 1.254 },
      b6: { sky_spike_components: 0, mountain_internal_contrast_ratio: 1.89 },
    }));
    assert.equal(r.passed, 3);
    assert.deepEqual(r.bars.map((b) => b.status), ["PASS", "FAIL", "PASS", "FAIL", "FAIL", "PASS"]);
  });

  test("mist over 5% of the hero contour fails silhouette integrity on its own", () => {
    const r = scoreFrameBars(measurements({ b2: { contrast_ratio: 3.0, mist_on_contour_fraction: 0.08 } }));
    assert.equal(r.bars[1].status, "FAIL");
    assert.match(r.bars[1].detail, /mist cuts/);
  });

  test("hero edge density under 1.5x the outer mean fails the clutter bar", () => {
    const r = scoreFrameBars(measurements({ b3: { non_hero_edge_density: 0.04, hero_edge_density: 0.05, outer_mean_edge_density: 0.05 } }));
    assert.equal(r.bars[2].status, "FAIL");
  });

  test("a flat hero over 45% fails form and shading even with enough steps", () => {
    const r = scoreFrameBars(measurements({ b4: { value_steps: 8, luminance_range_coverage: 0.5, sun_shadow_delta: 0.3, largest_flat_fill_share: 0.6 } }));
    assert.equal(r.bars[3].status, "FAIL");
    assert.match(r.bars[3].detail, /flat fill/);
  });
});
