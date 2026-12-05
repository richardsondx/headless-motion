// The Milo toolkit: six tools that draw Milo in code, from the
// measurements in the reverse-engineering spec. No model call, no
// traced pixels. See src/draw/README.md for the tool order and the
// measurements each tool cites.
export { bodyPlan, PALETTE, RATIOS } from "./body-plan.mjs";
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
export { renderCharacter, renderScene, move } from "./render.mjs";
export { checkPose, clashCheck, curvatureSignChanges, footSlip } from "./check.mjs";
export { inbetween } from "./inbetween.mjs";
export { validateSmartPrimitive, primitiveToInbetween } from "./smart-primitive.mjs";
