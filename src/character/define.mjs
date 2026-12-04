// define.mjs — one character definition (hme.character/2.0), read by
// the scene rig, the drawing rig, and the episode layer.
//
// Local-only first slice for the steward/character-rig-v2 work.
// Nothing here changes the v1 format or any existing module: v1
// files stay readable, and the converter in convert.mjs is additive.
//
// The validator refuses a bad file with a named error, so a weaker
// model gets a fixable message instead of a silent drift.

import { readFileSync } from "node:fs";
import { EXPRESSIONS } from "../draw/face.mjs";
import { CONTROLS } from "../draw/rig.mjs";
import { checkSchema } from "../scene/schema-walk.mjs";

export const CHARACTER2_VERSION = "hme.character/2.0";

/** The JSON schema for this format, enforced by validateCharacter2 below. */
export const character2Schema = JSON.parse(
  readFileSync(new URL("../show/character2.schema.json", import.meta.url), "utf8"),
);

/** Bones every v2 character must carry, in parent-before-child order. */
export const REQUIRED_BONES = Object.freeze([
  "pelvis", "spineLower", "spineUpper", "neck", "head",
  "upperArmL", "forearmL", "upperArmR", "forearmR",
  "upperLegL", "lowerLegL", "upperLegR", "lowerLegR",
]);

/** Anchors every v2 character must carry: a hand and a foot per side. */
export const REQUIRED_ANCHORS = Object.freeze([
  { id: "handL", kind: "hand", side: "left", parent: "forearmL" },
  { id: "handR", kind: "hand", side: "right", parent: "forearmR" },
  { id: "footL", kind: "foot", side: "left", parent: "lowerLegL" },
  { id: "footR", kind: "foot", side: "right", parent: "lowerLegR" },
]);

export const HEAD_TURN_VIEWS = Object.freeze(["front", "three-quarter", "profile"]);

/** Expressions the drawing face can draw today (src/draw/face.mjs). */
export const DRAWABLE_EXPRESSIONS = Object.freeze(Object.keys(EXPRESSIONS));

export function validateCharacter2(doc) {
  const errors = [];
  const warnings = [];
  const add = (code, path, message) => errors.push({ code, path, message });

  if (!doc || typeof doc !== "object" || Array.isArray(doc)) {
    return { errors: [{ code: "SCHEMA_VERSION", path: "/schema", message: "character must be an object" }], warnings };
  }
  if (doc.schema !== CHARACTER2_VERSION) {
    add("SCHEMA_VERSION", "/schema", `expected "${CHARACTER2_VERSION}", got ${JSON.stringify(doc.schema)}`);
    return { errors, warnings };
  }
  // Enforce character2.schema.json through the shared schema walker,
  // the same route src/show/validate.mjs uses for the v1 schemas.
  // Schema errors come first; the semantic checks below add the
  // format-specific named errors (missing bones, anchors, and so on)
  // that a JSON schema cannot express.
  for (const e of checkSchema(character2Schema, doc)) add(e.code, e.path, e.message);
  if (!doc.meta?.id || !doc.meta?.name || !/^[0-9]+\.[0-9]+\.[0-9]+$/.test(doc.meta?.version ?? "")) {
    add("META", "/meta", "meta needs id, name, and a semver version");
  }

  const bones = doc.rig?.bones;
  if (!Array.isArray(bones)) {
    add("MISSING_BONE", "/rig/bones", "rig.bones must be an array");
    return { errors, warnings };
  }
  const byId = new Map();
  bones.forEach((b, i) => {
    if (byId.has(b.id)) add("DUP_BONE", `/rig/bones/${i}/id`, `bone id "${b.id}" already used`);
    byId.set(b.id, b);
    if (!(typeof b.length === "number" && b.length > 0 && b.length <= 1)) {
      add("BAD_LENGTH", `/rig/bones/${i}/length`, `bone "${b.id}" length must be in (0, 1], got ${b.length}`);
    }
    if (b.parent !== null && !byId.has(b.parent) && !bones.some((x) => x.id === b.parent)) {
      add("UNKNOWN_PARENT", `/rig/bones/${i}/parent`, `bone "${b.id}" parent "${b.parent}" is not a bone`);
    }
  });
  for (const id of REQUIRED_BONES) {
    if (!byId.has(id)) add("MISSING_BONE", "/rig/bones", `required bone "${id}" is missing`);
  }
  const spine = bones.filter((b) => /^spine/.test(b.id));
  if (spine.length < 2) add("SPINE_TOO_SHORT", "/rig/bones", `spine needs at least 2 bones, got ${spine.length}`);
  const roots = bones.filter((b) => b.parent === null);
  if (roots.length !== 1) add("ROOT_COUNT", "/rig/bones", `exactly one root bone (parent null) is required, got ${roots.length}`);
  // Cycle check on the parent chain.
  for (const b of bones) {
    const seen = new Set([b.id]);
    let cur = b;
    while (cur.parent !== null && cur.parent !== undefined) {
      if (seen.has(cur.parent)) { add("BONE_CYCLE", "/rig/bones", `parent chain cycles at "${b.id}"`); break; }
      seen.add(cur.parent);
      cur = byId.get(cur.parent);
      if (!cur) break;
    }
  }

  const anchors = doc.anchors;
  if (!Array.isArray(anchors)) {
    add("MISSING_ANCHOR", "/anchors", "anchors must be an array with handL, handR, footL, footR");
  } else {
    for (const req of REQUIRED_ANCHORS) {
      const a = anchors.find((x) => x.id === req.id);
      if (!a) { add("MISSING_ANCHOR", "/anchors", `required anchor "${req.id}" is missing`); continue; }
      if (a.kind !== req.kind || a.side !== req.side) {
        add("ANCHOR_KIND", "/anchors", `anchor "${req.id}" must be kind "${req.kind}", side "${req.side}"`);
      }
      if (a.parent !== req.parent) {
        add("ANCHOR_PARENT", "/anchors", `anchor "${req.id}" must hang from "${req.parent}", got "${a.parent}"`);
      }
    }
  }

  const views = doc.rig?.headTurn?.views ?? [];
  for (const v of HEAD_TURN_VIEWS) {
    if (!views.includes(v)) add("HEAD_TURN_VIEWS", "/rig/headTurn/views", `head turn must cover "${v}"`);
    if (!doc.rig?.views?.[v === "three-quarter" ? "threeQuarter" : v]) {
      add("MISSING_VIEW", "/rig/views", `rig.views must define the "${v}" view`);
    }
  }

  if (!Array.isArray(doc.expressions) || doc.expressions.length === 0) {
    add("EXPRESSIONS_EMPTY", "/expressions", "expressions must name at least one drawable expression");
  } else {
    for (const e of doc.expressions) {
      if (!DRAWABLE_EXPRESSIONS.includes(e)) {
        add("UNDRAWABLE_EXPRESSION", "/expressions", `expression "${e}" cannot be drawn by src/draw/face.mjs today; drawable: ${DRAWABLE_EXPRESSIONS.join(", ")}`);
      }
    }
  }
  for (const pose of doc.poses ?? []) {
    for (const s of pose.states ?? []) {
      if (!byId.has(s.part)) add("POSE_UNKNOWN_PART", "/poses", `pose "${pose.id}" names unknown bone "${s.part}"`);
    }
  }
  return { errors, warnings };
}

/** Scene-rig view: the bone list, exactly as defined. No copy is edited. */
export function sceneRigView(doc) {
  const { errors } = validateCharacter2(doc);
  if (errors.length) throw new Error(`CHARACTER2: ${errors[0].code}: ${errors[0].message}`);
  return { schema: "hme.rig-view/2.0", characterId: doc.meta.id, bones: doc.rig.bones.map((b) => ({ ...b })) };
}

/**
 * Drawing-rig view: the 15 controls of src/draw/rig.mjs, plus the
 * paired limb lengths taken from this character file. The drawing
 * controls become a view of the one definition, not a second one.
 */
export function drawRigView(doc) {
  const { errors } = validateCharacter2(doc);
  if (errors.length) throw new Error(`CHARACTER2: ${errors[0].code}: ${errors[0].message}`);
  const len = (id) => doc.rig.bones.find((b) => b.id === id).length;
  return {
    schema: "hme.draw-view/2.0",
    characterId: doc.meta.id,
    controls: Object.keys(CONTROLS),
    limbs: {
      armL: len("upperArmL") + len("forearmL"),
      armR: len("upperArmR") + len("forearmR"),
      legL: len("upperLegL") + len("lowerLegL"),
      legR: len("upperLegR") + len("lowerLegR"),
    },
    anchors: doc.anchors.map((a) => a.id),
    headTurnViews: [...HEAD_TURN_VIEWS],
  };
}

/** Episode view: identity, palette, expressions and anchors by name. */
export function episodeView(doc) {
  const { errors } = validateCharacter2(doc);
  if (errors.length) throw new Error(`CHARACTER2: ${errors[0].code}: ${errors[0].message}`);
  return {
    schema: "hme.episode-view/2.0",
    characterId: doc.meta.id,
    version: doc.meta.version,
    colours: { ...doc.colours },
    expressions: [...doc.expressions],
    costumes: (doc.costumes ?? []).map((c) => c.id),
    handAnchors: doc.anchors.filter((a) => a.kind === "hand").map((a) => a.id),
  };
}
