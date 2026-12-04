// Character loader (Gap 1). Resolves character_id@version from the P0
// bundle / character files into scene nodes at render (compile) time,
// so a character-file change propagates to the renderer.
//
// The render-effective bone used to be the scene node rig alone
// (node.rig.L1/L2, px). The loader replaces those two fields with the
// character's normalised bone lengths times the scene figure height,
// and records exactly what it did in the returned report. It never
// adds fields to a scene node: the resolved scene stays valid
// hme.scene/1.0, so it can be re-validated and compiled unchanged.
//
// RULE (documented choice): on disagreement, the loader ADOPTS the
// character topology and RECORDS the override. It never fails the
// render on a stale scene rig, and it never silently mixes the two
// rigs: the scene value is replaced wholesale by the character value,
// and the replacement (scene value before, character value after) is
// recorded in the report's applied entry and in report.overrides.
// Rationale: the whole point of the loader is that changing ONLY the
// character file propagates to the renderer. A fail-on-mismatch rule
// would keep that broken — every character change would still need a
// matching edit to every scene file's rig, and the render-effective
// bone would still be the scene's. The P0 validator (validateShow,
// TOPOLOGY_OVERRIDE) remains the authoring gate that tells the author
// a scene file is stale; the loader is the render-time guarantee that
// a stale or hand-edited scene rig can never reach the pixels, even
// when validation was skipped. A scene rig field that is simply
// absent is filled from the character and recorded as filled, not
// as an override.
// Scenes override STATE only (position, pose, expression, tint,
// costume variant, scale, opacity) — the loader does not apply state
// overrides and does not move a node; state lives in the bundle cast
// entry (P0 resolver) and in the scene timeline.
//
// SCOPE: the scene rig is the existing 2-bone arm rig (L1/L2). Only
// the character bones upperArm -> L1 and forearm -> L2 have a scene
// counterpart today. Every other character bone is carried in the
// report's rigSnapshot and listed in unmappedBones; it is not dropped
// silently, it just has no scene-rig field to land in yet. A node
// with no rig at all is skipped (recorded, not invented): the loader
// cannot invent a shoulder or IK targets for it.
import { canonicalClone, hashOf } from "../show/resolver.mjs";

export const LOADER_SCHEMA = "hme.character-loader/1.0";
/** Same tolerance as P0 validateShow: 0.1% on the normalised ratio. */
export const TOPOLOGY_TOLERANCE = 0.001;
/** Character bone -> scene node.rig field. The only mapped bones. */
export const BONE_TO_RIG_FIELD = Object.freeze({ upperArm: "L1", forearm: "L2" });

/**
 * Character format v2 (hme.character/2.0) wiring. A v2 file has paired
 * limbs, so there is no plain "upperArm" bone. The scene rig is still
 * the single 2-bone arm: the RIGHT arm drives it, because the v1->v2
 * converter (src/character/convert.mjs) remaps the v1 single chain to
 * the right side, so a converted character keeps the arm it always had
 * as the render-effective one. The left arm and both legs have no
 * scene-rig field yet: their px lengths are recorded in the applied
 * entry's `limbs` record (never dropped silently), and the bones that
 * remain unmapped are the trunk bones (pelvis, spine, neck, head).
 */
export const BONE_TO_RIG_FIELD_V2 = Object.freeze({ upperArmR: "L1", forearmR: "L2" });
export const PAIRED_LIMB_BONES_V2 = Object.freeze([
  "upperArmL", "forearmL", "upperArmR", "forearmR",
  "upperLegL", "lowerLegL", "upperLegR", "lowerLegR",
]);

export class CharacterLoaderError extends Error {
  constructor(code, path, message) {
    super(message);
    this.name = "CharacterLoaderError";
    this.code = code;
    this.path = path;
  }
}

const err = (code, path, message) => new CharacterLoaderError(code, path, message);
/** Normalised bone length (fraction of figure height) -> px, without float dust (0.14*400 is 56.00000000000001 in JS). */
const bonePx = (length, figureHeight) => Number((length * figureHeight).toFixed(4));
export const characterRef = (id, version) => `${id}@${version}`;
const stripCharacterHash = (c) => {
  const { characterHash: _ignored, ...rest } = c;
  return rest;
};

/** Parse "milo@1.0.0" or {characterId, version} / {id, version} into {id, version|null}. */
export function parseCharacterRef(ref) {
  if (typeof ref === "string") {
    const at = ref.lastIndexOf("@");
    if (at <= 0) return { id: ref, version: null };
    return { id: ref.slice(0, at), version: ref.slice(at + 1) || null };
  }
  if (ref && typeof ref === "object") {
    return { id: ref.characterId ?? ref.id ?? null, version: ref.version ?? null };
  }
  return { id: null, version: null };
}

function asCharacterArray(characters) {
  if (!characters) return [];
  if (Array.isArray(characters)) return characters;
  if (characters instanceof Map) return [...characters.values()];
  if (Array.isArray(characters.characters)) return characters.characters;
  if (characters.characters && typeof characters.characters === "object") return Object.values(characters.characters);
  return [];
}

/**
 * Find one character release. `characters` may be an array of
 * hme.character/1.0 objects (plain files, or bundle entries, which
 * carry an extra characterHash), a Map keyed "id@version", or a
 * bundle/registry-shaped object. A missing version resolves only
 * when exactly one release of that id exists; otherwise the error
 * names the ambiguity instead of guessing.
 */
export function findCharacter(characters, ref) {
  const { id, version } = parseCharacterRef(ref);
  const list = asCharacterArray(characters);
  if (!id) throw err("CHARACTER_NOT_FOUND", "/characters", `character ref ${JSON.stringify(ref)} names no character id`);
  const byId = list.filter((c) => c?.meta?.id === id);
  if (version) {
    const hit = byId.find((c) => c.meta.version === version);
    if (!hit) throw err("CHARACTER_NOT_FOUND", `/characters/${characterRef(id, version)}`, `character "${characterRef(id, version)}" was not supplied`);
    return hit;
  }
  if (byId.length === 0) throw err("CHARACTER_NOT_FOUND", `/characters/${id}`, `character "${id}" was not supplied (no version given and no release found)`);
  if (byId.length > 1) {
    throw err("CHARACTER_VERSION_AMBIGUOUS", `/characters/${id}`, `character "${id}" has ${byId.length} supplied releases (${byId.map((c) => c.meta.version).sort().join(", ")}); pin a version`);
  }
  return byId[0];
}

/**
 * Verify a character against a P0 registry ({characters: {key: entry}}
 * or a Map). Absent registry: no check. The registry stores the hash
 * of the character file itself, so the bundle's extra characterHash
 * field is stripped before hashing.
 */
export function verifyAgainstRegistry(character, registry) {
  if (!registry) return;
  const key = characterRef(character.meta.id, character.meta.version);
  const entries = registry instanceof Map ? registry : registry.characters;
  const entry = entries instanceof Map ? entries.get(key) : entries?.[key];
  if (!entry) throw err("CHARACTER_NOT_REGISTERED", `/characters/${key}`, `character "${key}" is not in the registry`);
  if (entry.characterHash && entry.characterHash !== hashOf(stripCharacterHash(character))) {
    throw err("CHARACTER_HASH_MISMATCH", `/characters/${key}`, `character "${key}" content hash does not match the registry entry; release a new version instead of editing ${key} in place`);
  }
}

/**
 * Resolve cast entries into a scene: replace each bound node's
 * rig.L1/L2 with the character's bone lengths x figure height.
 * Returns {scene, applied, report}. The input scene is never mutated.
 * `cast` entries are episode-cast shaped: {characterId, version?,
 * instanceId, node, override?}. With no cast (standalone scene),
 * the scene is returned cloned and unchanged, applied [].
 */
export function resolveCharacterNodes(scene, { characters, cast, registry } = {}) {
  if (!scene || typeof scene !== "object") throw err("CHARACTER_NOT_FOUND", "/scene", "no scene supplied to the character loader");
  const resolved = canonicalClone(scene);
  const applied = [];
  const skipped = [];
  const overrides = [];
  for (const entry of cast ?? []) {
    const ref = entry.version ? characterRef(entry.characterId, entry.version) : entry.characterId;
    const character = findCharacter(characters, ref);
    verifyAgainstRegistry(character, registry);
    const characterHash = hashOf(stripCharacterHash(character));
    const node = resolved.nodes.find((n) => n.id === entry.node);
    if (!node) {
      throw err("CHARACTER_NODE_MISSING", `/cast/${entry.instanceId ?? entry.node}/node`, `cast node "${entry.node}" for character "${characterRef(character.meta.id, character.meta.version)}" does not exist in scene "${scene.meta?.id}"`);
    }
    if (!node.rig) {
      skipped.push({ instanceId: entry.instanceId ?? null, node: node.id, characterRef: characterRef(character.meta.id, character.meta.version), reason: "NO_SCENE_RIG", detail: "node has no rig; the loader cannot invent a shoulder or IK targets, so no bone lengths were applied" });
      continue;
    }
    const figureHeight = node.rig.figureHeight ?? node.box?.h;
    if (!(typeof figureHeight === "number" && Number.isFinite(figureHeight) && figureHeight > 0)) {
      throw err("CHARACTER_RIG_INCOMPLETE", `/nodes/${node.id}/rig/figureHeight`, `node "${node.id}" for character "${characterRef(character.meta.id, character.meta.version)}" has no usable figureHeight (rig.figureHeight or node box height) to convert normalised bone lengths to px`);
    }
    const byId = new Map(character.rig.bones.map((b) => [b.id, b]));
    const isV2 = character.schema === "hme.character/2.0";
    const fieldMap = isV2 ? BONE_TO_RIG_FIELD_V2 : BONE_TO_RIG_FIELD;
    const bones = {};
    for (const [boneId, field] of Object.entries(fieldMap)) {
      const bone = byId.get(boneId);
      if (!bone) continue;
      const expectedPx = bonePx(bone.length, figureHeight);
      const scenePxBefore = node.rig[field] ?? null;
      // Adopt, never mix: the character value wins wholesale, whatever
      // the scene said. A disagreement is an override, recorded below.
      const overridden = scenePxBefore !== null && Math.abs(scenePxBefore / figureHeight - bone.length) > TOPOLOGY_TOLERANCE;
      node.rig[field] = expectedPx;
      bones[boneId] = { length: bone.length, px: expectedPx, scenePxBefore, filled: scenePxBefore === null, overridden };
      if (overridden) overrides.push({ instanceId: entry.instanceId ?? null, node: node.id, characterRef: characterRef(character.meta.id, character.meta.version), field, bone: boneId, scenePxBefore, characterPx: expectedPx });
    }
    // V2 paired limbs with no scene-rig field: recorded with their px
    // lengths at this figure height, so a bone change in the v2 file is
    // visible in the report for every limb, not only the right arm.
    const limbs = {};
    if (isV2) {
      for (const boneId of PAIRED_LIMB_BONES_V2) {
        const bone = byId.get(boneId);
        if (bone) limbs[boneId] = { length: bone.length, px: bonePx(bone.length, figureHeight) };
      }
    }
    applied.push({
      instanceId: entry.instanceId ?? null,
      node: node.id,
      characterRef: characterRef(character.meta.id, character.meta.version),
      characterHash,
      figureHeight,
      bones,
      ...(isV2 ? { limbs } : {}),
      rigSnapshot: canonicalClone(character.rig),
      unmappedBones: character.rig.bones
        .map((b) => b.id)
        .filter((id) => !(id in fieldMap) && !(id in limbs)),
      stateOverrideKeys: entry.override ? Object.keys(entry.override).sort() : [],
    });
  }
  return {
    scene: resolved,
    applied,
    report: { schema: LOADER_SCHEMA, applied, skipped, overrides },
  };
}

/**
 * Bundle entry point: resolve one scene of a P0 resolved bundle
 * (resolveShow output) through the loader, using the bundle's own
 * characters and that scene's cast. `sceneId` may be the bundle
 * scene id, the sceneId, or the scene's meta.id; when omitted, the
 * scene is matched by `fallbackScene.meta.id`. Returns the same
 * shape as resolveCharacterNodes, plus bundleHash in the report.
 */
export function loadCharactersForScene(bundle, sceneId, fallbackScene) {
  if (!bundle || typeof bundle !== "object" || !Array.isArray(bundle.scenes)) {
    throw err("CHARACTER_NOT_FOUND", "/bundle", "no resolved bundle (hme.bundle/1.0) supplied to the character loader");
  }
  const wanted = sceneId ?? fallbackScene?.meta?.id ?? null;
  const entry = bundle.scenes.find((s) => s.id === wanted || s.sceneId === wanted || s.scene?.meta?.id === wanted);
  if (!entry) throw err("CHARACTER_SCENE_NOT_FOUND", "/bundle/scenes", `bundle has no scene "${wanted ?? "?"}"`);
  const out = resolveCharacterNodes(entry.scene, { characters: bundle.characters, cast: entry.cast });
  out.report.sceneId = entry.sceneId ?? entry.id;
  // bundleHash is returned beside the report, not inside it: embedding
  // the whole-bundle hash in the per-scene report would make every
  // scene's compiled page change when any character changes, breaking
  // the "a milo change touches milo scenes only" isolation.
  out.bundleHash = bundle.hash ?? null;
  return out;
}
