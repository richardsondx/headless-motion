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

export function bodyPlan(U = 128, overrides = {}) {
  if (typeof U !== "number" || !(U > 0)) {
    throw new Error(`BODY_PLAN: U must be a positive number of px, got ${U}`);
  }
  const headRatio = overrides.headRatio ?? RATIOS.headToTrunk;
  if (headRatio < HEAD_RATIO_FLOOR || headRatio > HEAD_RATIO_CEIL) {
    throw new Error(
      `BODY_PLAN: headRatio ${headRatio} is outside ${HEAD_RATIO_FLOOR}-${HEAD_RATIO_CEIL}; the locked ratio is 1.70 and it cannot drop below 1.5 (M11)`,
    );
  }
  const trunkAspect = overrides.trunkAspect ?? RATIOS.trunkAspect;
  if (trunkAspect < TRUNK_ASPECT_FLOOR || trunkAspect > TRUNK_ASPECT_CEIL) {
    throw new Error(
      `BODY_PLAN: trunkAspect ${trunkAspect} is outside ${TRUNK_ASPECT_FLOOR}-${TRUNK_ASPECT_CEIL}; the trunk must stay taller than wide (M60)`,
    );
  }
  const trunkW = U;
  const trunkH = r1(trunkAspect * U);
  const headW = r1(headRatio * U);
  const headH = r1(RATIOS.headAspect * headW);
  const bellyW = r1(RATIOS.bellyToTrunkW * U);
  const bellyH = r1(RATIOS.bellyToTrunkH * trunkH);
  const limbW = r1(RATIOS.limbToTrunk * U);
  const footW = r1(RATIOS.footToLimb * limbW);
  const tailLen = r1(RATIOS.tailToTrunk * U);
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
    palette: PALETTE,
  });
}
