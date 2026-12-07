// integration-real.mjs — Round 5 rework (Owner Correction 6,
// Dec 6, 2026, 19:08 EST): integration on the REAL character
// pipeline.
//
// Why this module exists: the first Round 5 (integration.mjs)
// assembled poses only from the Round 1 to 4 part descriptors.
// Those are test assemblies of limb parts. They are not renders
// of the actual characters: no faces, no expressions, no
// markings, no clothing, no ears or tails as the character
// renderer draws them. The owner read that sheet and did not
// recognize the characters. Passing limb checkers on descriptor
// assemblies does not prove the real characters move correctly.
//
// This module renders the same 4 characters (Milo plus the 3
// factory characters pip, bruno, fern) in the same 6 poses
// (stand, walk mid-stride, sit, reach, carry, wave) through the
// pipeline an episode actually uses:
//   rig(plan, posePreset(pose).params) -> face(...) ->
//   renderCharacter(plan, posed, faceResult, { markings })
// with factory characters going through renderFactoryCharacter,
// which is that same pipeline plus the character's clothing and
// its identity hash stamp. Reach and carry are rig presets
// added for this rework, because the real pipeline had no way
// to pose them at all.
//
// Grading lives in integration-real-check.mjs, which reads the
// render output (layers and SVG), never the descriptors.

import { bodyPlan } from "./body-plan.mjs";
import { rig, posePreset } from "./rig.mjs";
import { face } from "./face.mjs";
import { renderCharacter } from "./render.mjs";
import { buildCharacters, renderFactoryCharacter } from "./factory.mjs";
import { FACTORY_SPECS } from "./factory-fixtures.mjs";

export const REAL_POSES = Object.freeze(["stand", "walk", "sit", "reach", "carry", "wave"]);

// The four characters of the rework, each with the identity
// expectation the checker grades against: how many marking
// elements its spec carries, and its clothing shape (null when
// the spec has none). Face, ears, and tail are required for
// every character in every pose.
export function realCharacters() {
  const factory = buildCharacters(FACTORY_SPECS);
  return [
    {
      name: "milo",
      plan: bodyPlan(128),
      def: null,
      identity: Object.freeze({ name: "milo", markings: 0, clothing: null }),
    },
    ...factory.map((def) => ({
      name: def.spec.name,
      plan: def.plan,
      def,
      identity: Object.freeze({
        name: def.spec.name,
        markings: def.markingsSpec.length,
        clothing: def.spec.clothing === "none" ? null : def.spec.clothing,
      }),
    })),
  ];
}

// Render one character in one pose through the real pipeline.
// Returns { svg, layers, bbox, viewBox, pose, character }.
export function renderRealPose(character, poseId) {
  if (!REAL_POSES.includes(poseId)) {
    throw new Error(`INTEGRATION_REAL_POSE: unknown pose "${poseId}"; known poses: ${REAL_POSES.join(", ")}`);
  }
  if (character.def) {
    const out = renderFactoryCharacter(character.def, poseId);
    const viewBox = /viewBox="([^"]+)"/.exec(out.svg)?.[1] ?? null;
    return { ...out, viewBox, pose: poseId, character: character.name };
  }
  const posed = rig(character.plan, posePreset(poseId).params);
  const faceResult = face(posed.head, posed.view, "neutral");
  const out = renderCharacter(character.plan, posed, faceResult);
  const svg = out.svg.replace("<svg ", `<svg data-character="milo" `);
  return { ...out, svg, pose: poseId, character: character.name };
}

export function allRealRenders(character) {
  return REAL_POSES.map((p) => renderRealPose(character, p));
}

// --- Planted defects. Each is a real render produced by the
// real pipeline with one named element or pose property wrong;
// the checker must fail it by name. ---

// A Milo stand render drawn with no face at all (faceResult
// null, the renderer's own no-face path).
export function noFaceRender(character, poseId = "stand") {
  const posed = rig(character.plan, posePreset(poseId).params);
  const out = renderCharacter(character.plan, posed, null);
  return { ...out, pose: poseId, character: character.name };
}

// A factory character rendered through rig and renderCharacter
// directly, with its markings and clothing never drawn: the
// bare assembly the identity bar exists to catch.
export function bareRender(character, poseId = "stand") {
  if (!character.def) throw new Error("INTEGRATION_REAL: bareRender needs a factory character");
  const posed = rig(character.plan, posePreset(poseId).params);
  const faceResult = face(posed.head, posed.view, "neutral");
  const out = renderCharacter(character.plan, posed, faceResult);
  return { ...out, pose: poseId, character: character.name };
}

// A sit check run against a stand render: the legs are straight
// where a sit needs folded knees. Real render, wrong geometry
// for the named pose.
export function standAsSitRender(character) {
  const out = renderRealPose(character, "stand");
  return { ...out, pose: "sit" };
}
