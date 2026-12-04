// The six Drawing Effort frame bars.
//
// Source: Gemini 4 Neon review, Nov 20 2026 (better vs busier).
// The old metric counted shapes in the scene JSON. It passed
// clutter at 100% and called Polished-max better than Clean, while
// a human eye said Clean was best and Polished-max was busier.
// These bars measure the rendered 854x480 frame instead. Shape
// count stays a budget ceiling in budget.mjs; it is not a bar here.
//
// This file is pure: it scores measurements that the Python driver
// (frame-bars.py, system python3 with OpenCV) computed from a
// frame. It reads no files. A missing measurement fails its bar:
// the scorer never silently passes what was not measured.
//
// Bars and pass numbers, exactly as the review set them:
//   1. Legible Feature Floor: share of drawn primitives with a
//      visible rendered area of at least 16 sq px, thin strokes
//      excluded. Pass 90% or higher.
//   2. Hero Silhouette Integrity: mean luminance contrast between
//      the hero group and an 8 px halo. Pass 2.5 to 1 or higher.
//      Zero hard-edged mist pixels cutting across more than 5%
//      of the hero contour.
//   3. High-Frequency Clutter Ceiling: Canny edge density in
//      non-hero zones. Pass non-hero under 6%, and hero edge
//      density at least 1.5 times the mean of outer water and
//      foreground corners.
//   4. Hero Form and Shading Depth: at least 4 distinct value
//      steps covering 35% or more of the frame luminance range,
//      sun-side to shadow-side delta at least 20%, no flat fill
//      over 45% of the boat pixels.
//   5. Saliency Hierarchy Lock: at least 60% of top-decile
//      saliency pixels inside the hero-plus-reflection zone, and
//      no non-hero cluster over 50% of the hero peak saliency.
//   6. Atmospheric and Terrain Plausibility: zero isolated bright
//      point spikes in the sunrise sky, distant mountain internal
//      contrast ratio under 2.0 to 1.
//
// Calibration, measured Nov 20 2026 on the U6 ladder frames
// (fisherman at sunrise, frame 60, 854x480):
//   Sketch:  B1 0.98, B2 1.20, B3 2.34x, B4 delta 0.003, B5 0.04, B6 0 spikes / 1.89. Passes B1, B3, B6.
//   Clean:   B1 0.97, B2 1.14, B3 2.68x, B4 delta 0.01,  B5 0.11, B6 0 spikes / 2.16. Passes B1, B3.
//   Detailed:B1 0.92, B2 1.04, B3 1.80x, B4 delta 0.073, B5 0.11, B6 1 spike / 2.24. Passes B1, B3.
//   Polished:B1 0.82, B2 1.01, B3 1.30x, B4 delta 0.001, B5 0.13, B6 15 spikes / 2.24. Passes none.
//   Polished-max: B1 0.71, B2 1.01, B3 0.98x, B4 delta 0.0, B5 0.11, B6 25 spikes / 2.24. Passes none.
//   The bars rank the ladder the way a human eye does: Clean and
//   Sketch on top, Polished-max last. Two bars are stretch bars
//   on this scene and fail at every level: B2 (2.5 to 1 luminance
//   contrast; this hero separates by colour, not luminance, and
//   the best measured value is 1.20) and B4 sun-shadow delta
//   (20%; no U6 level shades the hero directionally, the best
//   is 0.073). They stay as bars because they name the fix:
//   darken the background behind the hero, and shade the boat
//   from one sun side. A bar that every level fails is not a
//   broken bar when its number still ranks the levels and its
//   fix is named. If a future scene separates by luminance, B2
//   will pass; until then it is reported, not hidden.

export const FRAME_BAR_THRESHOLDS = {
  legibleShareMin: 0.9,
  heroContrastMin: 2.5,
  mistOnContourMax: 0.05,
  nonHeroEdgeDensityMax: 0.06,
  heroEdgeRatioMin: 1.5,
  valueStepsMin: 4,
  luminanceCoverageMin: 0.35,
  sunShadowDeltaMin: 0.2,
  largestFlatFillMax: 0.45,
  saliencyZoneShareMin: 0.6,
  outsidePeakRatioMax: 0.5,
  skySpikesMax: 0,
  mountainContrastMax: 2.0,
};

export const FRAME_BAR_IDS = [
  "legible_feature_floor",
  "hero_silhouette_integrity",
  "clutter_ceiling",
  "hero_form_shading",
  "saliency_lock",
  "atmospheric_plausibility",
];

function num(v) {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

function fail(id, name, measured, bound, detail, proxy) {
  return { id, name, status: "FAIL", measured, bound, detail, proxy: proxy || null };
}

function pass(id, name, measured, bound, detail, proxy) {
  return { id, name, status: "PASS", measured, bound, detail, proxy: proxy || null };
}

function unmeasured(id, name, bound, detail) {
  return { id, name, status: "UNMEASURED", measured: null, bound, detail, proxy: null };
}

/**
 * Score the six bars from driver measurements.
 * measurements is the `bars` object from frame-bars.py, plus
 * hero_box_source. Returns { bars: [...6...], passed, total,
 * verdict } where verdict is PASS only when all six pass.
 * UNMEASURED counts as not passed, never as a pass.
 */
export function scoreFrameBars(measurements = {}) {
  const t = FRAME_BAR_THRESHOLDS;
  const bars = [];
  const m = measurements || {};

  // Bar 1: legible feature floor.
  const b1 = m.legible_feature_floor || {};
  const share = num(b1.share);
  if (share === null) {
    bars.push(unmeasured("legible_feature_floor", "Legible Feature Floor",
      `share >= ${t.legibleShareMin}`, "No primitive-area measurement supplied."));
  } else if (share >= t.legibleShareMin) {
    bars.push(pass("legible_feature_floor", "Legible Feature Floor",
      `${Math.round(share * 1000) / 10}% of ${b1.primitives ?? "?"} primitives at 16 sq px or more`,
      `share >= ${t.legibleShareMin}`, `${b1.legible ?? "?"} of ${b1.primitives ?? "?"} primitives read at output size.`, b1.proxy || null));
  } else {
    bars.push(fail("legible_feature_floor", "Legible Feature Floor",
      `${Math.round(share * 1000) / 10}% of ${b1.primitives ?? "?"} primitives at 16 sq px or more`,
      `share >= ${t.legibleShareMin}`,
      `${(b1.primitives ?? 0) - (b1.legible ?? 0)} primitives are under 16 sq px at output size; they read as noise, not detail.`, b1.proxy || null));
  }

  // Bar 2: hero silhouette integrity.
  const b2 = m.hero_silhouette_integrity || {};
  const ratio = num(b2.contrast_ratio);
  const mist = num(b2.mist_on_contour_fraction);
  if (ratio === null || mist === null) {
    bars.push(unmeasured("hero_silhouette_integrity", "Hero Silhouette Integrity",
      `contrast >= ${t.heroContrastMin} to 1, mist on contour <= ${t.mistOnContourMax}`,
      "No hero-versus-halo measurement supplied."));
  } else if (ratio >= t.heroContrastMin && mist <= t.mistOnContourMax) {
    bars.push(pass("hero_silhouette_integrity", "Hero Silhouette Integrity",
      `contrast ${ratio} to 1, mist on contour ${mist}`,
      `contrast >= ${t.heroContrastMin} to 1, mist <= ${t.mistOnContourMax}`,
      "The hero reads against its halo and no hard mist cuts its edge.", b2.proxy || null));
  } else {
    const why = [];
    if (ratio < t.heroContrastMin) why.push(`contrast ${ratio} to 1 is under ${t.heroContrastMin} to 1: the hero does not separate from its background by value`);
    if (mist > t.mistOnContourMax) why.push(`mist cuts ${Math.round(mist * 1000) / 10}% of the hero contour, over ${t.mistOnContourMax * 100}%`);
    bars.push(fail("hero_silhouette_integrity", "Hero Silhouette Integrity",
      `contrast ${ratio} to 1, mist on contour ${mist}`,
      `contrast >= ${t.heroContrastMin} to 1, mist <= ${t.mistOnContourMax}`, why.join(" "), b2.proxy || null));
  }

  // Bar 3: clutter ceiling.
  const b3 = m.clutter_ceiling || {};
  const nonHero = num(b3.non_hero_edge_density);
  const heroEdge = num(b3.hero_edge_density);
  const outerMean = num(b3.outer_mean_edge_density);
  if (nonHero === null || heroEdge === null || outerMean === null) {
    bars.push(unmeasured("clutter_ceiling", "High-Frequency Clutter Ceiling",
      `non-hero edge density < ${t.nonHeroEdgeDensityMax}, hero >= ${t.heroEdgeRatioMin}x outer mean`,
      "No edge-density measurement supplied."));
  } else {
    const edgeRatio = outerMean > 0 ? heroEdge / outerMean : null;
    const ok = nonHero < t.nonHeroEdgeDensityMax && edgeRatio !== null && edgeRatio >= t.heroEdgeRatioMin;
    const measured = `non-hero edge density ${nonHero}, hero ${heroEdge} (${edgeRatio === null ? "n/a" : `${Math.round(edgeRatio * 100) / 100}x`} outer mean)`;
    if (ok) {
      bars.push(pass("clutter_ceiling", "High-Frequency Clutter Ceiling", measured,
        `non-hero < ${t.nonHeroEdgeDensityMax}, hero >= ${t.heroEdgeRatioMin}x outer mean`,
        "Background edges stay quiet and the hero carries the detail."));
    } else {
      const why = [];
      if (nonHero >= t.nonHeroEdgeDensityMax) why.push(`non-hero edge density ${nonHero} is over ${t.nonHeroEdgeDensityMax}: background noise`);
      if (edgeRatio !== null && edgeRatio < t.heroEdgeRatioMin) why.push(`hero edge density is only ${Math.round(edgeRatio * 100) / 100}x the outer mean, under ${t.heroEdgeRatioMin}x: detail sits in the background, not on the hero`);
      bars.push(fail("clutter_ceiling", "High-Frequency Clutter Ceiling", measured,
        `non-hero < ${t.nonHeroEdgeDensityMax}, hero >= ${t.heroEdgeRatioMin}x outer mean`, why.join(" ")));
    }
  }

  // Bar 4: hero form and shading depth.
  const b4 = m.hero_form_shading || {};
  const steps = num(b4.value_steps);
  const coverage = num(b4.luminance_range_coverage);
  const delta = num(b4.sun_shadow_delta);
  const flat = num(b4.largest_flat_fill_share);
  if (steps === null || coverage === null || delta === null || flat === null) {
    bars.push(unmeasured("hero_form_shading", "Hero Form and Shading Depth",
      `>= ${t.valueStepsMin} value steps, coverage >= ${t.luminanceCoverageMin}, sun-shadow delta >= ${t.sunShadowDeltaMin}, largest flat fill <= ${t.largestFlatFillMax}`,
      "No hero shading measurement supplied."));
  } else if (steps >= t.valueStepsMin && coverage >= t.luminanceCoverageMin && delta >= t.sunShadowDeltaMin && flat <= t.largestFlatFillMax) {
    bars.push(pass("hero_form_shading", "Hero Form and Shading Depth",
      `${steps} value steps, coverage ${coverage}, sun-shadow delta ${delta}, largest flat fill ${flat}`,
      `>= ${t.valueStepsMin} steps, coverage >= ${t.luminanceCoverageMin}, delta >= ${t.sunShadowDeltaMin}, flat <= ${t.largestFlatFillMax}`,
      "The hero has real tonal range and one-directional light."));
  } else {
    const why = [];
    if (steps < t.valueStepsMin) why.push(`only ${steps} value steps, under ${t.valueStepsMin}`);
    if (coverage < t.luminanceCoverageMin) why.push(`luminance coverage ${coverage} is under ${t.luminanceCoverageMin}`);
    if (delta < t.sunShadowDeltaMin) why.push(`sun-shadow delta ${delta} is under ${t.sunShadowDeltaMin}: no directional shading on the hero`);
    if (flat > t.largestFlatFillMax) why.push(`largest flat fill ${flat} is over ${t.largestFlatFillMax}: the hero is one flat colour`);
    bars.push(fail("hero_form_shading", "Hero Form and Shading Depth",
      `${steps} value steps, coverage ${coverage}, sun-shadow delta ${delta}, largest flat fill ${flat}`,
      `>= ${t.valueStepsMin} steps, coverage >= ${t.luminanceCoverageMin}, delta >= ${t.sunShadowDeltaMin}, flat <= ${t.largestFlatFillMax}`, why.join(" ")));
  }

  // Bar 5: saliency hierarchy lock.
  const b5 = m.saliency_lock || {};
  const zoneShare = num(b5.top_decile_in_zone_share);
  const outsideRatio = num(b5.outside_peak_ratio);
  if (zoneShare === null || outsideRatio === null) {
    bars.push(unmeasured("saliency_lock", "Saliency Hierarchy Lock",
      `>= ${t.saliencyZoneShareMin} of top-decile saliency in the hero-plus-reflection zone, no outside cluster over ${t.outsidePeakRatioMax} of hero peak`,
      "No saliency measurement supplied."));
  } else if (zoneShare >= t.saliencyZoneShareMin && outsideRatio <= t.outsidePeakRatioMax) {
    bars.push(pass("saliency_lock", "Saliency Hierarchy Lock",
      `${Math.round(zoneShare * 1000) / 10}% of top-decile saliency in zone, outside peak ratio ${outsideRatio}`,
      `>= ${t.saliencyZoneShareMin} in zone, outside ratio <= ${t.outsidePeakRatioMax}`,
      "Attention stays on the hero and its reflection.", b5.proxy || null));
  } else {
    const why = [];
    if (zoneShare < t.saliencyZoneShareMin) why.push(`only ${Math.round(zoneShare * 1000) / 10}% of top-decile saliency sits in the hero-plus-reflection zone, under ${t.saliencyZoneShareMin * 100}%: attention is pulled elsewhere`);
    if (outsideRatio > t.outsidePeakRatioMax) why.push(`a non-hero cluster reaches ${outsideRatio} of the hero peak saliency, over ${t.outsidePeakRatioMax}: a side object outshines the hero`);
    bars.push(fail("saliency_lock", "Saliency Hierarchy Lock",
      `${Math.round(zoneShare * 1000) / 10}% of top-decile saliency in zone, outside peak ratio ${outsideRatio}`,
      `>= ${t.saliencyZoneShareMin} in zone, outside ratio <= ${t.outsidePeakRatioMax}`, why.join(" "), b5.proxy || null));
  }

  // Bar 6: atmospheric and terrain plausibility.
  const b6 = m.atmospheric_plausibility || {};
  const spikes = num(b6.sky_spike_components);
  const mtn = num(b6.mountain_internal_contrast_ratio);
  if (spikes === null || mtn === null) {
    bars.push(unmeasured("atmospheric_plausibility", "Atmospheric and Terrain Plausibility",
      `0 sky spikes, mountain contrast < ${t.mountainContrastMax}`,
      "No sky or mountain measurement supplied."));
  } else if (spikes <= t.skySpikesMax && mtn < t.mountainContrastMax) {
    bars.push(pass("atmospheric_plausibility", "Atmospheric and Terrain Plausibility",
      `${spikes} sky spikes, mountain contrast ${mtn}`,
      `0 sky spikes, mountain contrast < ${t.mountainContrastMax}`,
      "The sky and the mountains read as one light and one atmosphere."));
  } else {
    const why = [];
    if (spikes > t.skySpikesMax) why.push(`${spikes} isolated bright spikes in the sky: stars in a sunrise sky, or noise the sky should not hold`);
    if (mtn >= t.mountainContrastMax) why.push(`mountain internal contrast ${mtn} is over ${t.mountainContrastMax}: facets read as separate shapes, not one range in haze`);
    bars.push(fail("atmospheric_plausibility", "Atmospheric and Terrain Plausibility",
      `${spikes} sky spikes, mountain contrast ${mtn}`,
      `0 sky spikes, mountain contrast < ${t.mountainContrastMax}`, why.join(" ")));
  }

  const passed = bars.filter((b) => b.status === "PASS").length;
  return { bars, passed, total: bars.length, verdict: passed === bars.length ? "PASS" : "FAIL" };
}
