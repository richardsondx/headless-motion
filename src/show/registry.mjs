// Character registry (P0). One entry per character_id@version, with a
// SHA-256 asset manifest, the character's own content hash, and usage
// tracking: which episodes/scenes use which character. Deleting a
// character that is in use is refused (CHARACTER_IN_USE); a version
// is never mutated in place — a new version is a new entry.
// The registry is plain JSON, so it can live beside the show files;
// no database, no network.
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { canonicalStringify, hashOf } from "./resolver.mjs";

export const REGISTRY_VERSION = "hme.registry/1.0";
export const keyOf = (id, version) => `${id}@${version}`;

export function createRegistry() {
  return { schema: REGISTRY_VERSION, characters: {} };
}

/** SHA-256 manifest over the character's assets, sorted by slot. */
export function assetManifest(character) {
  const assets = [...character.assets].sort((a, b) => a.slot.localeCompare(b.slot));
  return {
    assets: assets.map((a) => ({ slot: a.slot, uri: a.uri, sha256: a.sha256, kind: a.kind ?? null })),
    manifestHash: createHash("sha256").update(canonicalStringify(assets), "utf8").digest("hex"),
  };
}

/**
 * Register a character release. Returns {ok, entry} or {ok:false, error}.
 * Re-registering the identical release is a no-op; re-registering the
 * same id@version with different content is refused (a version is immutable).
 */
export function registerCharacter(registry, character) {
  const key = keyOf(character.meta.id, character.meta.version);
  const characterHash = hashOf(character);
  const manifest = assetManifest(character);
  const existing = registry.characters[key];
  if (existing) {
    if (existing.characterHash !== characterHash) {
      return { ok: false, error: { code: "CHARACTER_VERSION_IMMUTABLE", path: `/characters/${key}`, message: `character "${key}" is already registered with different content; release a new version instead` } };
    }
    return { ok: true, entry: existing, duplicate: true };
  }
  const entry = { id: character.meta.id, version: character.meta.version, name: character.meta.name, characterHash, manifest, usedBy: [] };
  registry.characters[key] = entry;
  return { ok: true, entry };
}

export function getCharacter(registry, id, version) {
  return registry.characters[keyOf(id, version)] ?? null;
}

/** Record that an episode uses characters. Returns {ok} or {ok:false, error}. */
export function recordEpisodeUsage(registry, episode) {
  for (const entry of episode.scenes) {
    for (const cast of entry.cast || []) {
      const version = cast.version ?? episode.characters.find((p) => p.characterId === cast.characterId)?.version;
      const reg = getCharacter(registry, cast.characterId, version);
      if (!reg) {
        return { ok: false, error: { code: "CHARACTER_NOT_REGISTERED", path: `/scenes/${entry.id}/cast/${cast.instanceId}`, message: `character "${cast.characterId}@${version ?? "?"}" is used by episode "${episode.meta.id}" but is not in the registry` } };
      }
      const use = { episodeId: episode.meta.id, sceneId: entry.sceneId, instanceId: cast.instanceId };
      if (!reg.usedBy.some((u) => u.episodeId === use.episodeId && u.sceneId === use.sceneId && u.instanceId === use.instanceId)) {
        reg.usedBy.push(use);
      }
    }
  }
  return { ok: true };
}

/** Which episodes/scenes use this character release. */
export function usageOf(registry, id, version) {
  return getCharacter(registry, id, version)?.usedBy ?? [];
}

/**
 * Delete a character release. Refused when in use; the refusal names
 * the episodes/scenes that use it. Returns {ok} or {ok:false, error}.
 */
export function deleteCharacter(registry, id, version) {
  const key = keyOf(id, version);
  const entry = registry.characters[key];
  if (!entry) return { ok: false, error: { code: "CHARACTER_NOT_FOUND", path: `/characters/${key}`, message: `character "${key}" is not in the registry` } };
  if (entry.usedBy.length > 0) {
    const uses = entry.usedBy.map((u) => `${u.episodeId}/${u.sceneId}/${u.instanceId}`).join(", ");
    return { ok: false, error: { code: "CHARACTER_IN_USE", path: `/characters/${key}`, message: `character "${key}" is used by ${uses}; remove it from those episodes before deleting` } };
  }
  delete registry.characters[key];
  return { ok: true };
}

export const saveRegistry = (registry, file) => writeFileSync(file, `${JSON.stringify(registry, null, 2)}\n`, "utf8");
export const loadRegistry = (file) => JSON.parse(readFileSync(file, "utf8"));
