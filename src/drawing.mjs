// Drawing styles for headless-motion.
// Zero external dependencies. Deterministic SVG style shaders for 2D storytelling.
//
// IMPORTANT: this file is inlined into the render page with its import
// lines stripped (see src/renderer/compile.mjs), so it must stay
// self-contained: no imports. The full style cards live in
// src/styles/registry.mjs. The render numbers below (outline width and
// mode, wobble, boil step, grain, bloom) must match the registry card
// for the same style id; tests/draw/styles.test.mjs asserts that, so
// the two cannot drift silently.
//
// Style ids are descriptive, never brand names. The five old ids
// (peppa, bluey, kurzgesagt, johnny_harris, history_short) are kept
// as aliases only, so scenes written before the rename still render.
// New scenes must use the descriptive ids.

export const STYLE_RULES = {
  "flat-preschool": {
    strokeWidth: 5.5,
    outlineMode: 'fixed',       // bold rounded ink outline
    wobbleScale: 1.8,           // 3-frame stepped hand-drawn line boil
    boilStepFrames: 3,
    paperGrain: 0.08,
    bloomRadius: 0,
  },
  "gentle-preschool": {
    strokeWidth: 4.0,
    outlineMode: 'tinted',      // outline = 36% darker tint of each shape fill
    wobbleScale: 0.45,
    boilStepFrames: 4,
    paperGrain: 0.22,
    bloomRadius: 0,
  },
  "cosmic-explainer": {
    strokeWidth: 0,             // zero black outlines; pure shape & gradient contrast
    outlineMode: 'none',
    wobbleScale: 0,
    boilStepFrames: 0,
    paperGrain: 0.05,
    bloomRadius: 7,
  },
  "map-journal": {
    strokeWidth: 2.5,
    outlineMode: 'fixed',
    wobbleScale: 0,
    boilStepFrames: 0,
    paperGrain: 0.3,
    bloomRadius: 3,
  },
  "bold-history": {
    strokeWidth: 5.0,
    outlineMode: 'fixed',       // crisp poster stroke for round figures & borders
    wobbleScale: 0,
    boilStepFrames: 0,
    paperGrain: 0.14,
    bloomRadius: 3,
  },
  "technical-realism": {
    strokeWidth: 0,             // no outlines; edges come from light and material
    outlineMode: 'none',
    wobbleScale: 0,
    boilStepFrames: 0,
    paperGrain: 0.12,
    bloomRadius: 2,
  },
  "physics-glow": {
    strokeWidth: 0,             // the ring is a glow, not a line
    outlineMode: 'none',
    wobbleScale: 0,
    boilStepFrames: 0,
    paperGrain: 0.05,
    bloomRadius: 9,
  },
  "golden-hour-realism": {
    strokeWidth: 0,             // edges come from light against shadow and haze
    outlineMode: 'none',
    wobbleScale: 0,
    boilStepFrames: 0,
    paperGrain: 0.28,
    bloomRadius: 5,
  },
};

// Legacy aliases: old brand-named ids, kept so old scenes render.
// New scenes must use the descriptive ids above. No new alias may be added.
export const LEGACY_ALIASES = {
  peppa: "flat-preschool",
  bluey: "gentle-preschool",
  kurzgesagt: "cosmic-explainer",
  johnny_harris: "map-journal",
  history_short: "bold-history",
};

/** Normalise any accepted style id to its descriptive id, or null. */
export function normalizeStyleId(id) {
  if (!id) return null;
  if (STYLE_RULES[id]) return id;
  if (LEGACY_ALIASES[id]) return LEGACY_ALIASES[id];
  return null;
}

/** All style ids the renderer accepts, descriptive ids first. */
export const STYLE_IDS = [...Object.keys(STYLE_RULES), ...Object.keys(LEGACY_ALIASES)];

function ruleFor(styleId) {
  const nid = normalizeStyleId(styleId);
  return (nid && STYLE_RULES[nid]) || STYLE_RULES["flat-preschool"];
}

export function darkenHex(hex, factor = 0.36) {
  if (!hex || !hex.startsWith('#') || hex.length !== 7) return '#1B1926';
  const r = Math.round(parseInt(hex.slice(1, 3), 16) * (1 - factor));
  const g = Math.round(parseInt(hex.slice(3, 5), 16) * (1 - factor));
  const b = Math.round(parseInt(hex.slice(5, 7), 16) * (1 - factor));
  return '#' + [r, g, b].map((c) => c.toString(16).padStart(2, '0')).join('');
}

export function resolveStrokeStyle(layer, styleId) {
  const rule = ruleFor(styleId);
  if (rule.outlineMode === 'none' && !layer.forceStroke) {
    return { stroke: 'none', strokeWidth: 0 };
  }
  if (rule.outlineMode === 'tinted') {
    return { stroke: darkenHex(layer.fill, 0.36), strokeWidth: layer.strokeWidth ?? rule.strokeWidth };
  }
  return { stroke: layer.stroke ?? '#0F172A', strokeWidth: layer.strokeWidth ?? rule.strokeWidth };
}

export function buildStyleDefsSvg(styleId, frame) {
  const rule = ruleFor(styleId);
  const seed = rule.boilStepFrames > 0 ? (Math.floor(frame / rule.boilStepFrames) % 6) + 1 : 1;
  return `
    <filter id="hm-boil" x="-8%" y="-8%" width="116%" height="116%">
      <feTurbulence type="fractalNoise" baseFrequency="0.035" numOctaves="2" seed="${seed}" result="n"/>
      <feDisplacementMap in="SourceGraphic" in2="n" scale="${rule.wobbleScale}" xChannelSelector="R" yChannelSelector="G"/>
    </filter>
    <filter id="hm-bloom" x="-30%" y="-30%" width="160%" height="160%">
      <feGaussianBlur stdDeviation="${rule.bloomRadius}" result="b"/>
      <feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge>
    </filter>
  `;
}

export function smoothCatmullRomPath(points, closed = false) {
  if (!points || points.length < 2) return '';
  let d = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  for (let i = 1; i < points.length - 1; i++) {
    const mx = (points[i].x + points[i + 1].x) / 2;
    const my = (points[i].y + points[i + 1].y) / 2;
    d += ` Q ${points[i].x.toFixed(1)} ${points[i].y.toFixed(1)} ${mx.toFixed(1)} ${my.toFixed(1)}`;
  }
  const last = points[points.length - 1];
  return d + ` L ${last.x.toFixed(1)} ${last.y.toFixed(1)}${closed ? ' Z' : ''}`;
}
