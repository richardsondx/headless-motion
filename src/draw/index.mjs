// The Milo toolkit: six tools that draw Milo in code, from the
// measurements in the reverse-engineering spec. No model call, no
// traced pixels. See src/draw/README.md for the tool order and the
// measurements each tool cites.
export { bodyPlan, PALETTE, RATIOS, FAMILIES, EAR_SHAPES } from "./body-plan.mjs";
export { checkBodyFamilies, FAMILY_CHECK_BARS } from "./body-family-check.mjs";
export { THIRD_CHARACTER, buildThirdCharacter } from "./body-family-fixtures.mjs";
export {
  headTurnWidth,
  farEyeRadius,
  viewFromTurn,
  groundLinePath,
  trunkPath,
  bellyPath,
  headPath,
  earPaths,
  capsulePath,
  legPath,
  legacyLegPath,
  tubePath,
  tailPath,
  defaultTailSpine,
  propPath,
  bezierEllipsePath,
  smoothClosedPath,
  LAYOUT,
} from "./part.mjs";
export { rig, posePreset, interpolateParams, rigSpec, blendSpeed, solveLeg, BLEND_KEYS, CONTROLS, POSE_PRESETS } from "./rig.mjs";
export { face, faceSVG, FACE_COUNT, EXPRESSIONS, MOUTH_SHAPES, faceAtTurn, bandFor, eyeTargets, TURN_BANDS, BROW_STYLES, MUZZLE } from "./face.mjs";
export { checkFaceModel, FACE_CHECK_BARS } from "./face-check.mjs";
export { handAt, gripHand, gripScene, legacyHand, discHand, handSVGParts, HAND_RULES, DEFAULT_GRIP_ORDER } from "./hand.mjs";
export { checkHand, checkGripScene, HAND_CHECK_BARS } from "./hand-check.mjs";
export { markingsFor, markingSurfacePoint, markingSVG, legacyMarkings, validateMarking, validateMarkings, markingsFromCharacter, TIGER_MARKINGS, MARKING_RULES, MARKING_PARTS, MARKING_KINDS } from "./marking.mjs";
export { checkMarkings, checkMarkingCycle, MARKING_CHECK_BARS } from "./marking-check.mjs";
export { footAt, legacyFoot, footSVGParts, footYawFor, FOOT_RULES } from "./foot.mjs";
export { checkFoot, checkFootScene, polygonOverlapArea, sitOverlapOutsideJoinZone, FOOT_CHECK_BARS } from "./foot-check.mjs";
export { renderCharacter, renderScene, move } from "./render.mjs";
export { checkLimbs, checkLimbScene, LIMB_CHECK_BARS } from "./limb-check.mjs";
export { checkPose, clashCheck, curvatureSignChanges, footSlip } from "./check.mjs";
export { inbetween } from "./inbetween.mjs";
export { validateSmartPrimitive, primitiveToInbetween } from "./smart-primitive.mjs";
