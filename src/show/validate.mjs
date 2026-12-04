// Show-layer validator (P0). New file; the scene validator and the
// scene schema are untouched. This module validates hme.bible/1.0,
// hme.character/1.0 and hme.episode/1.0 against their schemas, then
// runs the cross-document rules the schemas cannot express:
//
//   - episode.meta.bibleId names the bible; fps must agree.
//   - every pinned character exists at the pinned version.
//   - a cast override may carry STATE only. Any topology key is
//     TOPOLOGY_OVERRIDE, path-addressed to the offending field.
//   - a scene node bound to a character (episode cast `node`) may not
//     carry rig bone lengths that differ from that character's
//     normalised bone lengths. That is the literal "bone length
//     changed inside a scene file" case: the scene file itself is
//     checked, against the character it is bound to, here — a
//     standalone scene has no character to compare against, so plain
//     `hme validate` on a scene is unchanged.
//   - pose / expression / costumeVariant in an override must name
//     something the character defines.
//
// Error shape matches src/scene/validate.mjs: {code, path, message},
// path a JSON pointer, 20-error cap.
import { readFileSync } from "node:fs";
import { checkSchema, pointer } from "../scene/schema-walk.mjs";

const load = (rel) => JSON.parse(readFileSync(new URL(rel, import.meta.url), "utf8"));
export const bibleSchema = load("./bible.schema.json");
export const characterSchema = load("./character.schema.json");
export const episodeSchema = load("./episode.schema.json");
export const BIBLE_VERSION = bibleSchema.properties.schema.const;
export const CHARACTER_VERSION = characterSchema.properties.schema.const;
export const EPISODE_VERSION = episodeSchema.properties.schema.const;

const MAX_ERRORS = 20;

/** State a scene/episode cast entry may override. Everything else is topology or unknown. */
export const STATE_KEYS = new Set(["position", "pose", "expression", "tint", "costumeVariant", "scale", "opacity"]);
/** Topology keys: never legal in a cast override, and never legal as a scene-side rig change. */
export const TOPOLOGY_KEYS = new Set([
  "boneLengths", "bones", "boneLength", "pivots", "pivot", "jointLimits", "jointLimit",
  "rig", "topology", "skeleton", "L1", "L2", "figureHeight", "boneRatios", "lengths",
]);
/** Scene node.rig fields that are topology (normalised against the character). */
const RIG_TOPOLOGY_FIELDS = ["L1", "L2", "figureHeight"];

function collector() {
  const errors = [];
  const warnings = [];
  const add = (code, path, message) => {
    if (errors.length < MAX_ERRORS) errors.push({ code, path: typeof path === "string" ? path : pointer(path), message });
  };
  return { errors, warnings, add };
}

function schemaCheck(schema, doc, version, add) {
  if (doc === null || typeof doc !== "object" || doc.schema !== version) {
    const got = doc && typeof doc === "object" ? doc.schema : doc;
    add("SCHEMA_VERSION", ["schema"], `expected "${version}", got ${JSON.stringify(got)}`);
    return false;
  }
  const errs = checkSchema(schema, doc, { limit: MAX_ERRORS });
  errs.forEach((e) => add(e.code, e.path, e.message));
  return errs.length === 0;
}

export function validateBible(bible) {
  const { errors, warnings, add } = collector();
  if (!schemaCheck(bibleSchema, bible, BIBLE_VERSION, add)) return { errors, warnings };
  if (Object.keys(bible.palette).length === 0) add("PROP_TYPE", ["palette"], "palette must name at least one colour");
  if (!bible.easing.allowed.includes(bible.easing.default)) {
    add("PROP_TYPE", ["easing", "default"], `default easing "${bible.easing.default}" is not in easing.allowed`);
  }
  return { errors, warnings };
}

export function validateCharacter(character) {
  const { errors, warnings, add } = collector();
  if (!schemaCheck(characterSchema, character, CHARACTER_VERSION, add)) return { errors, warnings };
  const boneIds = new Set();
  character.rig.bones.forEach((b, i) => {
    if (boneIds.has(b.id)) add("DUP_ID", ["rig", "bones", i, "id"], `bone id "${b.id}" already used`);
    boneIds.add(b.id);
    if (b.minAngleDeg !== undefined && b.maxAngleDeg !== undefined && b.maxAngleDeg < b.minAngleDeg) {
      add("PROP_TYPE", ["rig", "bones", i, "maxAngleDeg"], `maxAngleDeg ${b.maxAngleDeg} is below minAngleDeg ${b.minAngleDeg}`);
    }
  });
  character.rig.bones.forEach((b, i) => {
    if (b.parent !== null && b.parent !== undefined && !boneIds.has(b.parent)) {
      add("BAD_JOINT", ["rig", "bones", i, "parent"], `bone "${b.id}" parent bone "${b.parent}" does not exist`);
    }
  });
  // Every view must name an asset slot that exists in the manifest.
  const slots = new Set(character.assets.map((a) => a.slot));
  for (const [view, v] of Object.entries(character.rig.views)) {
    if (!slots.has(v.assetSlot)) {
      add("MISSING_PART", ["rig", "views", view, "assetSlot"], `view "${view}" names asset slot "${v.assetSlot}", which is not in assets`);
    }
  }
  const poseIds = new Set();
  character.poses.forEach((p, i) => {
    if (poseIds.has(p.id)) add("DUP_ID", ["poses", i, "id"], `pose id "${p.id}" already used`);
    poseIds.add(p.id);
  });
  const visemeIds = new Set();
  character.visemes.forEach((v, i) => {
    if (visemeIds.has(v.id)) add("DUP_ID", ["visemes", i, "id"], `viseme "${v.id}" already used`);
    visemeIds.add(v.id);
  });
  return { errors, warnings };
}

export function validateEpisode(episode) {
  const { errors, warnings, add } = collector();
  if (!schemaCheck(episodeSchema, episode, EPISODE_VERSION, add)) return { errors, warnings };
  const sceneIds = new Set();
  episode.scenes.forEach((s, i) => {
    if (sceneIds.has(s.id)) add("DUP_ID", ["scenes", i, "id"], `scene id "${s.id}" already used`);
    sceneIds.add(s.id);
  });
  const pinned = new Set(episode.characters.map((c) => `${c.characterId}@${c.version}`));
  episode.scenes.forEach((s, i) => {
    (s.cast || []).forEach((c, j) => {
      const key = `${c.characterId}@${c.version ?? episode.characters.find((p) => p.characterId === c.characterId)?.version}`;
      if (c.version && !pinned.has(key)) {
        add("CHARACTER_NOT_PINNED", ["scenes", i, "cast", j, "version"], `character "${c.characterId}@${c.version}" is not in the episode's pinned character list`);
      }
    });
  });
  return { errors, warnings };
}

/**
 * Check one cast override object. Returns errors for topology keys
 * (TOPOLOGY_OVERRIDE) and for keys that are neither state nor topology
 * (UNKNOWN_FIELD). `base` is the JSON-pointer path segments of the override.
 */
export function checkCastOverride(override, base, add) {
  if (override === undefined || override === null) return;
  for (const key of Object.keys(override)) {
    if (TOPOLOGY_KEYS.has(key)) {
      add("TOPOLOGY_OVERRIDE", [...base, key], `topology field "${key}" may not be overridden in a scene: change it in the character file (${key} is immutable rig topology)`);
    } else if (!STATE_KEYS.has(key)) {
      add("UNKNOWN_FIELD", [...base, key], `unknown cast override field "${key}": allowed state fields are ${[...STATE_KEYS].sort().join(", ")}`);
    }
  }
}

/**
 * A scene node bound to a character must use that character's bone
 * lengths. Scene rigs carry absolute L1/L2/figureHeight; the character
 * carries normalised lengths, so the comparison is on the ratio
 * L/figureHeight, tolerance 0.001 (0.1% — the Test A bar).
 */
export function checkSceneRigAgainstCharacter(scene, sceneIndex, character, nodeId, add) {
  const nodeIndex = scene.nodes.findIndex((n) => n.id === nodeId);
  if (nodeIndex === -1) {
    add("MISSING_PART", ["scenes", sceneIndex, "cast"], `cast node "${nodeId}" does not exist in scene "${scene.meta?.id}"`);
    return;
  }
  const rig = scene.nodes[nodeIndex].rig;
  if (rig === undefined) return; // unrigged node: nothing topology to check
  const byId = new Map(character.rig.bones.map((b) => [b.id, b]));
  // Conventional mapping: scene rig L1/L2 are the arm bones.
  const checks = [
    ["L1", byId.get("upperArm")?.length],
    ["L2", byId.get("forearm")?.length],
  ];
  for (const [field, expected] of checks) {
    if (rig[field] === undefined || rig.figureHeight === undefined || expected === undefined) continue;
    const ratio = rig[field] / rig.figureHeight;
    if (Math.abs(ratio - expected) > 0.001) {
      add("TOPOLOGY_OVERRIDE", ["scenes", sceneIndex, "scene", "nodes", nodeIndex, "rig", field],
        `scene rig ${field} ${rig[field]} / figureHeight ${rig.figureHeight} = ${ratio.toFixed(4)} does not match character "${character.meta.id}@${character.meta.version}" bone "${field === "L1" ? "upperArm" : "forearm"}" ${expected.toFixed(4)}: bone lengths live in the character file, not the scene`);
    }
  }
  void RIG_TOPOLOGY_FIELDS;
}

/**
 * Full show validation: bible + characters + episode + the scene files
 * the episode names (scenesById: Map sceneId -> parsed hme.scene/1.0).
 * Runs the existing scene validator on each scene first, so a broken
 * scene still fails as a scene; then adds the show-layer rules.
 */
export function validateShow({ bible, characters, episode, scenesById, validateSceneFn }) {
  const { errors, warnings, add } = collector();
  const b = validateBible(bible);
  errors.push(...b.errors); warnings.push(...b.warnings);
  const charByKey = new Map();
  for (const c of characters) {
    const r = validateCharacter(c);
    errors.push(...r.errors); warnings.push(...r.warnings);
    charByKey.set(`${c.meta?.id}@${c.meta?.version}`, c);
  }
  const e = validateEpisode(episode);
  errors.push(...e.errors); warnings.push(...e.warnings);
  if (errors.length) return { errors, warnings };

  if (episode.meta.bibleId !== bible.meta.id) {
    add("PROP_TYPE", ["meta", "bibleId"], `episode names bible "${episode.meta.bibleId}", got bible "${bible.meta.id}"`);
  }
  if (episode.meta.fps !== bible.fps) {
    add("FPS_MISMATCH", ["meta", "fps"], `episode fps ${episode.meta.fps} does not match bible fps ${bible.fps}`);
  }
  for (const pin of episode.characters) {
    if (!charByKey.has(`${pin.characterId}@${pin.version}`)) {
      add("CHARACTER_NOT_FOUND", ["characters"], `pinned character "${pin.characterId}@${pin.version}" was not supplied`);
    }
  }
  episode.scenes.forEach((entry, i) => {
    const scene = scenesById.get(entry.sceneId);
    if (!scene) {
      add("MISSING_PART", ["scenes", i, "sceneId"], `scene "${entry.sceneId}" was not supplied`);
      return;
    }
    if (validateSceneFn) {
      const r = validateSceneFn(scene);
      errors.push(...r.errors.map((x) => ({ ...x, path: `/scenes/${i}/scene${x.path}` })));
      warnings.push(...r.warnings);
    }
    const sceneFps = scene.meta.fps ?? 24;
    if (sceneFps !== bible.fps) {
      add("FPS_MISMATCH", ["scenes", i, "scene", "meta", "fps"], `scene "${entry.sceneId}" fps ${sceneFps} does not match bible fps ${bible.fps}`);
    }
    (entry.cast || []).forEach((cast, j) => {
      const version = cast.version ?? episode.characters.find((p) => p.characterId === cast.characterId)?.version;
      const character = charByKey.get(`${cast.characterId}@${version}`);
      if (!character) {
        add("CHARACTER_NOT_FOUND", ["scenes", i, "cast", j, "characterId"], `cast character "${cast.characterId}@${version ?? "?"}" was not supplied`);
        return;
      }
      checkCastOverride(cast.override, ["scenes", i, "cast", j, "override"], add);
      const o = cast.override || {};
      if (o.pose && !character.poses.some((p) => p.id === o.pose)) {
        add("MISSING_PART", ["scenes", i, "cast", j, "override", "pose"], `pose "${o.pose}" is not defined by character "${character.meta.id}"`);
      }
      if (o.expression && !character.expressions.includes(o.expression)) {
        add("MISSING_PART", ["scenes", i, "cast", j, "override", "expression"], `expression "${o.expression}" is not defined by character "${character.meta.id}"`);
      }
      if (o.costumeVariant && !(character.costumes || []).some((c) => c.id === o.costumeVariant)) {
        add("MISSING_PART", ["scenes", i, "cast", j, "override", "costumeVariant"], `costume variant "${o.costumeVariant}" is not defined by character "${character.meta.id}"`);
      }
      if (o.tint && !/^(#[0-9a-fA-F]{6}|[A-Za-z0-9._-]+)$/.test(o.tint)) {
        add("PROP_TYPE", ["scenes", i, "cast", j, "override", "tint"], `tint "${o.tint}" must be a #rrggbb colour or a bible palette token`);
      }
      checkSceneRigAgainstCharacter(scene, i, character, cast.node, add);
    });
    if (entry.continuity?.carriedProp && episode.continuity?.carriedProp) {
      if (entry.continuity.carriedProp !== episode.continuity.carriedProp.uri) {
        add("PROP_TYPE", ["scenes", i, "continuity", "carriedProp"], `scene carried prop "${entry.continuity.carriedProp}" does not match episode continuity prop "${episode.continuity.carriedProp.uri}"`);
      }
    }
  });
  return { errors, warnings };
}

export const loadJson = (file) => JSON.parse(readFileSync(file, "utf8"));
