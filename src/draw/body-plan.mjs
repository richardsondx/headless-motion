// body-plan.mjs — tool 1 of the Milo toolkit.
//
// One call: bodyPlan(U, overrides) turns one unit into every part size.
// U is the trunk width in px. At U 128 the table reproduces the model
// sheet numbers. Every number traces to a measurement in spec.md.
//
// Locked rules (toolkit.md, tool 1):
// - Head width is 1.70 times trunk width, and never drops below 1.5.
// - Trunk height exceeds trunk width (1.52 times at U 128).
// - Any override that breaks either rule is rejected, never clamped.
//
// Sources: M4, M6-M8, M10-M15, M22, M26, M60, M63-M64, M87-M88.
// Closes B1 (head ratio), B4 (tall body), B5 (belly size).

const r1 = (n) => Math.round(n * 10) / 10;

export const PALETTE = Object.freeze({
  orange: "#f48f34",
  cream: "#fee8b8",
  outline: "#000b39",
  nose: "#fc978e",
  ground: "#cccccc",
  backpack: "#e4572e",
});

// The locked ratios. Each names the measurement that fixes it.
export const RATIOS = Object.freeze({
  headToTrunk: 1.7, // M11: head 217 over trunk 128.
  headAspect: 216 / 217, // M6, M7: head 217 wide, 216 tall, ratio 1.00.
  trunkAspect: 1.52, // M10, M60: trunk 194 tall over 128 wide.
  bellyToTrunkW: 0.72, // M14: belly 92 over trunk 128.
  bellyToTrunkH: 0.58, // M15: belly 112 over trunk height 194.
  limbToTrunk: 0.28, // M20, M23, M63: limbs 35 to 37 on trunk 128.
  footToLimb: 1.56, // M22 over M20: foot 57 over leg 37 is 1.54; probe read 1.57.
  tailToTrunk: 0.875, // M26: tail 112 long on trunk 128.
  tailBaseToTrunk: 0.1875, // Probe B7: tail base 24 on trunk 128, probe-built, disclosed.
  outlineMin: 0.0625, // M71: outline 8 px at U 128.
  outlineMax: 0.086, // M71: outline 11 px at U 128.
  outline: 0.0703, // M68-M70: outline 9 px at U 128, inside 8 to 11.
  groundLenToTrunk: 1.97, // M87: ground line 252 long on trunk 128.
  groundThickToTrunk: 0.04, // M88: ground line 5 thick on trunk 128.
});

const HEAD_RATIO_FLOOR = 1.5; // Toolkit: the ratio cannot drop below 1.5.
const HEAD_RATIO_CEIL = 1.9;
const TRUNK_ASPECT_FLOOR = 1.3; // Trunk must stay taller than wide.
const TRUNK_ASPECT_CEIL = 1.7;

// DV-6 body plan families (Dec 5, 2026). A family is a named
// parameter set: head ratio, trunk aspect, limb share, ear shape,
// muzzle length, tail share, each with an allowed band. A
// character picks a family and overrides within its bands; an
// override outside the band throws a named BODY_FAMILY error
// (the named-error fix round: the caller corrects the named
// parameter into the band and retries). No new code path per
// character: every family flows through this one function.
// Bands sit inside the global locked floors above, so no family
// can break B1 (head ratio) or B4 (tall body). Provenance:
// refs/body/ (R-B1 to R-B4). The milo family is the current
// toolkit defaults exactly, so a default plan is unchanged.
export const EAR_SHAPES = Object.freeze(["triangle", "round"]);

export const FAMILIES = Object.freeze({
  milo: Object.freeze({
    headRatio: Object.freeze({ def: 1.7, min: 1.5, max: 1.9 }),
    trunkAspect: Object.freeze({ def: 1.52, min: 1.3, max: 1.7 }),
    limbToTrunk: Object.freeze({ def: 0.28, min: 0.24, max: 0.32 }),
    tailToTrunk: Object.freeze({ def: 0.875, min: 0.7, max: 1.05 }),
    muzzleLength: Object.freeze({ def: 1.0, min: 0.85, max: 1.15 }),
    earShapes: Object.freeze(["triangle"]),
    earShape: "triangle",
  }),
  heavy: Object.freeze({
    // Wider trunk (lower aspect), smaller head share, shorter
    // limb share, longer muzzle, shorter tail, round ears.
    headRatio: Object.freeze({ def: 1.55, min: 1.5, max: 1.65 }),
    trunkAspect: Object.freeze({ def: 1.32, min: 1.3, max: 1.42 }),
    limbToTrunk: Object.freeze({ def: 0.22, min: 0.19, max: 0.25 }),
    tailToTrunk: Object.freeze({ def: 0.7, min: 0.55, max: 0.85 }),
    muzzleLength: Object.freeze({ def: 1.3, min: 1.15, max: 1.45 }),
    earShapes: Object.freeze(["round"]),
    earShape: "round",
  }),
});

function familyParam(familyName, fam, key, value) {
  const band = fam[key];
  const v = value ?? band.def;
  if (typeof v !== "number" || !Number.isFinite(v) || v < band.min || v > band.max) {
    throw new Error(
      `BODY_FAMILY (BODY_PLAN): ${key} ${value} is outside the ${familyName} family band ${band.min}-${band.max} (default ${band.def}); pick a value inside the band`,
    );
  }
  return v;
}

export function bodyPlan(U = 128, overrides = {}) {
  if (typeof U !== "number" || !(U > 0)) {
    throw new Error(`BODY_PLAN: U must be a positive number of px, got ${U}`);
  }
  const familyName = overrides.family ?? "milo";
  const fam = FAMILIES[familyName];
  if (!fam) {
    throw new Error(`BODY_FAMILY (BODY_PLAN): unknown family "${familyName}"; known families: ${Object.keys(FAMILIES).join(", ")}`);
  }
  const earShape = overrides.earShape ?? fam.earShape;
  if (!EAR_SHAPES.includes(earShape) || !fam.earShapes.includes(earShape)) {
    throw new Error(
      `BODY_FAMILY (BODY_PLAN): earShape "${earShape}" is not in the ${familyName} family band (${fam.earShapes.join(", ")}); known ear shapes: ${EAR_SHAPES.join(", ")}`,
    );
  }
  const headRatio = familyParam(familyName, fam, "headRatio", overrides.headRatio);
  if (headRatio < HEAD_RATIO_FLOOR || headRatio > HEAD_RATIO_CEIL) {
    throw new Error(
      `BODY_FAMILY (BODY_PLAN): headRatio ${headRatio} is outside ${HEAD_RATIO_FLOOR}-${HEAD_RATIO_CEIL}; the locked ratio is 1.70 and it cannot drop below 1.5 (M11)`,
    );
  }
  const trunkAspect = familyParam(familyName, fam, "trunkAspect", overrides.trunkAspect);
  if (trunkAspect < TRUNK_ASPECT_FLOOR || trunkAspect > TRUNK_ASPECT_CEIL) {
    throw new Error(
      `BODY_FAMILY (BODY_PLAN): trunkAspect ${trunkAspect} is outside ${TRUNK_ASPECT_FLOOR}-${TRUNK_ASPECT_CEIL}; the trunk must stay taller than wide (M60)`,
    );
  }
  const limbToTrunk = familyParam(familyName, fam, "limbToTrunk", overrides.limbToTrunk ?? overrides.limbShare);
  const tailToTrunk = familyParam(familyName, fam, "tailToTrunk", overrides.tailToTrunk ?? overrides.tailShare);
  const muzzleLength = familyParam(familyName, fam, "muzzleLength", overrides.muzzleLength ?? overrides.muzzleScale);
  const trunkW = U;
  const trunkH = r1(trunkAspect * U);
  const headW = r1(headRatio * U);
  const headH = r1(RATIOS.headAspect * headW);
  const bellyW = r1(RATIOS.bellyToTrunkW * U);
  const bellyH = r1(RATIOS.bellyToTrunkH * trunkH);
  const limbW = r1(limbToTrunk * U);
  const footW = r1(RATIOS.footToLimb * limbW);
  const tailLen = r1(tailToTrunk * U);
  const tailBaseW = r1(RATIOS.tailBaseToTrunk * U);
  const outline = r1(RATIOS.outline * U);
  const outlineMin = Math.floor(RATIOS.outlineMin * U);
  const outlineMax = Math.ceil(RATIOS.outlineMax * U);
  const groundLen = r1(RATIOS.groundLenToTrunk * U);
  const groundThick = r1(RATIOS.groundThickToTrunk * U);
  return Object.freeze({
    U,
    headW,
    headH,
    headRatio: Math.round((headW / trunkW) * 100) / 100,
    trunkW,
    trunkH,
    trunkAspect: Math.round((trunkH / trunkW) * 100) / 100,
    bellyW,
    bellyH,
    limbW,
    footW,
    footRatio: Math.round((footW / limbW) * 100) / 100,
    tailLen,
    tailBaseW,
    outline,
    outlineMin,
    outlineMax,
    groundLen,
    groundThick,
    // DV-6 family fields. For the milo family at defaults these
    // are exactly the RATIOS values above, so every size field
    // on this plan is unchanged from before DV-6.
    family: familyName,
    limbToTrunk: Math.round(limbToTrunk * 1000) / 1000,
    tailToTrunk: Math.round(tailToTrunk * 1000) / 1000,
    earShape,
    muzzleLength: Math.round(muzzleLength * 1000) / 1000,
    muzzleScale: Math.round(muzzleLength * 1000) / 1000,
    palette: PALETTE,
  });
}
