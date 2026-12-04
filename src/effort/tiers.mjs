// Named effort tiers, still-detail checklists, and drawing-quality fixes.
//
// Source: the Neon effort strategy, Nov 20 2026, sections 1 to 3,
// transcribed as data, not paraphrased. The effort test failed
// because shape count was treated as a quota to fill: higher levels
// added scatter noise (dots, flecks, bunched triangles, banding)
// instead of a named improvement a fresh viewer can name. Each
// tier below therefore names exactly one improvement per subject,
// plus the still-detail items that prove it, plus the one
// drawing-quality fix for that level. If a builder cannot name the
// improvement, the tier is not done, whatever the shape count says.
//
// Max is polish only. No Max tier lists a new geometry item: the
// budget at Max goes to grading, rim light, bloom, vapor, and
// motion smear. Max still-detail items are surface or lighting
// treatment on geometry that already exists, so they carry kind
// "polish", never kind "geometry".

export const SUBJECTS = ["wall", "rocket", "character"];
export const TIER_LEVELS = ["low", "medium", "high", "very-high", "max"];

const detail = (id, label, kind = "geometry") => ({ id, label, kind });
const polish = (id, label) => detail(id, label, "polish");

export const TIERS = {
  wall: {
    low: {
      improvement: "Crisp wall and walker silhouettes on a clutter-free hill.",
      details: [detail("crenellations", "crenellations"), detail("watchtower-roof", "watchtower roof")],
      drawingFix: "Horizon/rule-of-thirds composition",
      newGeometry: true,
    },
    medium: {
      improvement: "Two-tone sunlit and shadowed wall planes.",
      details: [detail("stone-archway", "stone archway"), detail("flagpole", "flagpole")],
      drawingFix: "1-point converging perspective",
      newGeometry: true,
    },
    high: {
      improvement: "Converging masonry perspective with clear foreground/background depth.",
      details: [detail("tapered-stone-courses", "tapered stone courses"), detail("distant-mountain-ridge", "distant mountain ridge")],
      drawingFix: "Foreground-to-background value separation",
      newGeometry: true,
    },
    "very-high": {
      improvement: "Layered mountain mist and wind-bent flags.",
      details: [detail("recessed-arrow-slits", "recessed arrow slits"), detail("terraced-hillside-shrubs", "terraced hillside shrubs")],
      drawingFix: "Directional cast shadows",
      newGeometry: true,
    },
    max: {
      // Neon v3 (Nov 21 2026) could not see this as rim lighting:
      // "thick, dark vertical strokes next to the walker and towers
      // that do not read as rim lighting or masonry bevels." The
      // rim-light claim is removed; Max adds no visible improvement
      // for the wall, and the visible knee stays at Low.
      improvement: "No new geometry; Max adds no visible improvement for the wall, the rim-light strokes read as stray marks.",
      details: [polish("masonry-corner-bevels", "masonry corner bevels"), polish("banner-trim", "banner trim")],
      drawingFix: "No visible Max drawing fix",
      newGeometry: false,
    },
  },
  rocket: {
    low: {
      improvement: "Symmetrical fuselage with a fully unobstructed exhaust flame.",
      details: [detail("nosecone-seam", "nosecone seam"), detail("delta-fins", "delta fins")],
      drawingFix: "Fuselage symmetry and flame clearance",
      newGeometry: true,
    },
    medium: {
      improvement: "Warm exhaust glow illuminating the launchpad.",
      details: [detail("fuselage-viewport", "fuselage viewport"), detail("launch-clamps", "launch clamps")],
      drawingFix: "Cylindrical volume shading",
      newGeometry: true,
    },
    high: {
      improvement: "Truss launch gantry and layered smoke plume clear of the flame.",
      details: [detail("truss-gantry", "truss gantry"), detail("layered-smoke-rings", "layered smoke rings")],
      drawingFix: "Pad-to-sky scale perspective",
      newGeometry: true,
    },
    "very-high": {
      improvement: "Shock-diamond exhaust core and rising heat haze.",
      details: [detail("engine-bell-nozzles", "engine bell nozzles"), detail("shock-diamonds", "shock diamonds")],
      drawingFix: "Flame bounce-lighting on hull",
      newGeometry: true,
    },
    max: {
      improvement: "Ignition lens bloom and illuminated venting vapor.",
      details: [polish("fuel-tank-frost-bands", "fuel-tank frost bands"), polish("swinging-umbilical-arm", "swinging umbilical arm")],
      drawingFix: "Core value contrast framing",
      newGeometry: false,
    },
  },
  character: {
    low: {
      improvement: "Balanced body proportions grounded on a clean path.",
      details: [detail("eye-brow-anchor", "clear eye/brow anchor"), detail("distinct-shoes", "distinct shoes")],
      drawingFix: "1:4 head-to-body proportion and grounded feet",
      newGeometry: true,
    },
    medium: {
      improvement: "Two-tone cel shading across torso and limbs.",
      details: [detail("jacket-collar", "jacket collar"), detail("backpack-strap", "backpack strap")],
      drawingFix: "Forward line-of-action tilt",
      newGeometry: true,
    },
    high: {
      improvement: "Articulated elbow/knee joints and distinct garment layering.",
      details: [detail("knee-creases", "knee creases"), detail("cuffed-sleeves", "cuffed sleeves")],
      drawingFix: "Jointed limb anatomy",
      newGeometry: true,
    },
    "very-high": {
      improvement: "Grounded cast shadow and scrolling background props.",
      details: [detail("cast-drop-shadow", "cast drop-shadow"), detail("layered-shoe-sole", "layered shoe sole")],
      drawingFix: "Unified top-left key light",
      newGeometry: true,
    },
    max: {
      improvement: "No new wardrobe; spend budget on rim lighting and motion-smear frames.",
      details: [polish("hair-highlight-band", "hair highlight band"), polish("fabric-rim-highlight", "fabric rim-highlight")],
      drawingFix: "Silhouette-preserving rim light",
      newGeometry: false,
    },
  },
};

/**
 * Still-detail checklist, per subject per level. Every item is
 * larger than 4x4 px at 1080p. Max items are polish, not geometry:
 * grading, rim light, bloom, vapor, or motion smear on geometry
 * that already exists.
 */
export const DETAIL_CHECKLIST = Object.fromEntries(
  Object.entries(TIERS).map(([subject, tiers]) => [
    subject,
    Object.fromEntries(
      Object.entries(tiers).map(([level, tier]) => [level, tier.details]),
    ),
  ]),
);

/** Drawing-quality fix per subject per level, cheapest first. */
export const DRAWING_FIXES = Object.fromEntries(
  Object.entries(TIERS).map(([subject, tiers]) => [
    subject,
    Object.fromEntries(
      Object.entries(tiers).map(([level, tier]) => [level, tier.drawingFix]),
    ),
  ]),
);

/**
 * Check a tier against the still-detail items present in a scene.
 * presentDetailIds: ids from DETAIL_CHECKLIST that the scene has.
 * Returns { passed, missing, total, present } where missing is the
 * list of detail ids not present. A tier passes only when every
 * listed detail is present; fewer shapes is fine, the cap is a
 * ceiling, not a quota.
 */
export function checkTier(subject, level, presentDetailIds) {
  const tiers = TIERS[subject];
  if (!tiers) throw new Error(`unknown subject "${subject}", expected one of ${SUBJECTS.join(", ")}`);
  const tier = tiers[level];
  if (!tier) throw new Error(`unknown effort level "${level}", expected one of ${TIER_LEVELS.join(", ")}`);
  const present = new Set(Array.isArray(presentDetailIds) ? presentDetailIds : []);
  const missing = tier.details.filter((d) => !present.has(d.id)).map((d) => d.id);
  return { passed: missing.length === 0, missing, total: tier.details.length, present: tier.details.length - missing.length };
}
