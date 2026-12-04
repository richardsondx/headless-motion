// Deterministic resolver (P0). bible + characters + episode + scene
// files -> one resolved render bundle. Same inputs -> byte-identical
// bundle: every object is canonicalised (keys sorted recursively,
// arrays keep their order), the bundle hash is SHA-256 over that
// canonical form, and the hash field itself is excluded from the hash.
// The resolver never edits a source file; it snapshots the character
// topology into each cast instance, so the renderer only ever sees
// resolved data. A character change therefore propagates to every
// scene that casts it, and to no other scene.
import { createHash } from "node:crypto";

export const BUNDLE_VERSION = "hme.bundle/1.0";

/** Canonical JSON: object keys sorted, arrays in order, no whitespace. */
export function canonicalStringify(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalStringify).join(",")}]`;
  const keys = Object.keys(value).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalStringify(value[k])}`).join(",")}}`;
}

export const sha256 = (text) => createHash("sha256").update(text, "utf8").digest("hex");
export const hashOf = (value) => sha256(canonicalStringify(value));

/** Deep-clone via canonical round-trip (also normalises key order). */
export const canonicalClone = (value) => JSON.parse(canonicalStringify(value));

function resolveCast(entry, character) {
  const o = entry.override || {};
  const pose = character.poses.find((p) => p.id === (o.pose ?? character.poses[0].id));
  // Character format v2 (hme.character/2.0) wiring: a v2 file carries
  // no visemes and no assets (voice and asset slots are not part of the
  // v2 format), and it carries anchors instead. Missing v1-only fields
  // resolve to empty lists, never to a crash, and a v2 cast entry gains
  // the character's anchors so the episode layer can name a hand or a
  // foot without re-reading the character file. V1 cast entries keep
  // exactly their old shape: no anchors field is added for them, so
  // existing v1 bundles stay byte-identical.
  const isV2 = character.schema === "hme.character/2.0";
  return {
    instanceId: entry.instanceId,
    characterId: character.meta.id,
    version: character.meta.version,
    characterRef: `${character.meta.id}@${character.meta.version}`,
    node: entry.node,
    // Topology snapshot: copied from the character file, never from a scene.
    rig: canonicalClone(character.rig),
    visemes: (character.visemes ?? []).map((v) => v.id),
    assets: canonicalClone(character.assets ?? []),
    ...(isV2 ? { anchors: canonicalClone(character.anchors ?? []) } : {}),
    // State only, from the episode cast override.
    state: {
      position: o.position ?? { x: 0, y: 0 },
      pose: pose?.id ?? null,
      expression: o.expression ?? character.expressions[0],
      tint: o.tint ?? null,
      costumeVariant: o.costumeVariant ?? null,
      scale: o.scale ?? 1,
      opacity: o.opacity ?? 1,
    },
  };
}

/**
 * @param {{bible, characters: any[], episode, scenesById: Map<string, any>}} input
 * @returns {{bundle, hash}} bundle.hash === hash, bundle excludes nothing else
 */
export function resolveShow({ bible, characters, episode, scenesById }) {
  const charByKey = new Map(characters.map((c) => [`${c.meta.id}@${c.meta.version}`, c]));
  const scenes = episode.scenes.map((entry) => {
    const scene = scenesById.get(entry.sceneId);
    if (!scene) throw new Error(`resolveShow: scene "${entry.sceneId}" not supplied`);
    const cast = (entry.cast || []).map((c) => {
      const version = c.version ?? episode.characters.find((p) => p.characterId === c.characterId)?.version;
      const character = charByKey.get(`${c.characterId}@${version}`);
      if (!character) throw new Error(`resolveShow: character "${c.characterId}@${version ?? "?"}" not supplied`);
      return resolveCast(c, character);
    });
    const transition = entry.transition ?? { type: "cut", durationFrames: 0 };
    return {
      id: entry.id,
      sceneId: entry.sceneId,
      transition,
      continuity: entry.continuity ?? null,
      scene: canonicalClone(scene),
      cast,
    };
  });
  const bundleWithoutHash = {
    schema: BUNDLE_VERSION,
    episode: { id: episode.meta.id, title: episode.meta.title },
    bibleId: bible.meta.id,
    fps: bible.fps,
    bible: canonicalClone(bible),
    characters: [...characters]
      .sort((a, b) => `${a.meta.id}@${a.meta.version}`.localeCompare(`${b.meta.id}@${b.meta.version}`))
      .map((c) => ({ ...canonicalClone(c), characterHash: hashOf(c) })),
    scenes,
    continuity: episode.continuity ? canonicalClone(episode.continuity) : null,
    audio: episode.audio ? canonicalClone(episode.audio) : null,
  };
  const hash = hashOf(bundleWithoutHash);
  return { bundle: { ...bundleWithoutHash, hash }, hash };
}

/** Byte-level diff of two bundles as a sorted list of JSON-pointer paths that changed. */
export function bundleDiffPaths(before, after, base = "", out = []) {
  if (canonicalStringify(before) === canonicalStringify(after)) return out;
  if (before === null || after === null || typeof before !== "object" || typeof after !== "object" || Array.isArray(before) !== Array.isArray(after)) {
    out.push(base || "/");
    return out;
  }
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  for (const k of [...keys].sort()) {
    bundleDiffPaths(before[k], after[k], `${base}/${String(k).replace(/~/g, "~0").replace(/\//g, "~1")}`, out);
  }
  return out.sort();
}
