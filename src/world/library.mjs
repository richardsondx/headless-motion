// World library (P2). Registry + validation + deterministic expansion
// for locations (hme.location/1.0) and props (hme.prop/1.0).
//
// Mirrors src/show/registry.mjs: one entry per id@version, a content
// hash per release, usage tracking (which episodes/scenes use it),
// refuse-on-delete when in use (naming the users), and versions that
// are immutable — re-registering the same id@version with different
// content is an error. One deliberate difference from the P0
// registry: entries keep a canonical clone of the registered
// document, because expansion reads the location/prop itself from
// the library instead of from a separate file argument.
//
// Expansion is deterministic: the same location id@version always
// expands to the same nodes with the same hash, so a house built once
// can be reused across scenes and the reuse is provable by hash.
//
// Parallax: parallaxFactor(depth) === depth. Larger depth = nearer =
// moves more under camera pan — the same convention as
// evaluateCameraParallax in src/world.mjs (pan * depth). The factor
// is derived, never stored as an independent fact; a stored parallax
// that disagrees with the derived factor fails validation.
//
// Expanded nodes are *resolved* nodes: their props carry library
// metadata (locationRef/propRef, sha256, attachPoints) so a caller
// can trace every node back to its registered release, exactly as
// the P0 resolver snapshots character topology into cast entries.
// They are not hme.scene/1.0 file nodes verbatim — imageProps in the
// scene schema is closed — so toSceneNode() projects an expanded
// node down to a scene-valid image node ({src, fit} only).
import { readFileSync, writeFileSync } from "node:fs";
import { canonicalStringify, hashOf, canonicalClone } from "../show/resolver.mjs";
import { checkSchema, pointer } from "../scene/schema-walk.mjs";

const load = (rel) => JSON.parse(readFileSync(new URL(rel, import.meta.url), "utf8"));
export const locationSchema = load("./location.schema.json");
export const propSchema = load("./prop.schema.json");
export const LOCATION_VERSION = locationSchema.properties.schema.const;
export const PROP_VERSION = propSchema.properties.schema.const;
export const LIBRARY_VERSION = "hme.library/1.0";

const MAX_ERRORS = 20;
export const keyOf = (id, version) => `${id}@${version}`;

/** Parse "id@version". Returns {id, version} or null when malformed. */
export function parseRef(ref) {
  if (typeof ref !== "string") return null;
  const at = ref.indexOf("@");
  if (at <= 0 || at === ref.length - 1) return null;
  return { id: ref.slice(0, at), version: ref.slice(at + 1) };
}

/**
 * Parallax factor for a depth plane. Larger depth = nearer = moves
 * more. The factor IS the depth: deterministic, no table, no state.
 * Precondition: depth is a finite number > 0 (the schemas enforce it).
 */
export const parallaxFactor = (depth) => depth;

export function createLibrary() {
  return { schema: LIBRARY_VERSION, locations: {}, props: {} };
}

function assetList(doc, isLocation) {
  if (isLocation) return doc.layers.map((l) => ({ layer: l.id, uri: l.asset.uri, sha256: l.asset.sha256 }));
  return [{ uri: doc.asset.uri, sha256: doc.asset.sha256 }];
}

function manifestOf(doc, isLocation) {
  const assets = assetList(doc, isLocation).sort((a, b) => `${a.layer ?? ""}${a.uri}`.localeCompare(`${b.layer ?? ""}${b.uri}`));
  return { assets, manifestHash: hashOf(assets) };
}

function registerEntry(store, doc, isLocation, immutableCode, kindLabel) {
  const key = keyOf(doc.id, doc.version);
  const contentHash = hashOf(doc);
  const existing = store[key];
  if (existing) {
    if (existing.contentHash !== contentHash) {
      return { ok: false, error: { code: immutableCode, path: `/${isLocation ? "locations" : "props"}/${key}`, message: `${kindLabel} "${key}" is already registered with different content; release a new version instead` } };
    }
    return { ok: true, entry: existing, duplicate: true };
  }
  const entry = {
    id: doc.id, version: doc.version, name: doc.name, contentHash,
    manifest: manifestOf(doc, isLocation),
    document: canonicalClone(doc),
    usedBy: [],
  };
  store[key] = entry;
  return { ok: true, entry };
}

/** Register a location release. Identical re-register is a no-op; different content at the same version is refused. */
export function registerLocation(library, location) {
  return registerEntry(library.locations, location, true, "LOCATION_VERSION_IMMUTABLE", "location");
}

/** Register a prop release. Identical re-register is a no-op; different content at the same version is refused. */
export function registerProp(library, prop) {
  return registerEntry(library.props, prop, false, "PROP_VERSION_IMMUTABLE", "prop");
}

export function getLocation(library, id, version) {
  return library.locations[keyOf(id, version)] ?? null;
}

export function getProp(library, id, version) {
  return library.props[keyOf(id, version)] ?? null;
}

function resolveEntry(store, ref, kindLabel, notFoundCode, mismatchCode, pathBase) {
  const parsed = parseRef(ref);
  if (!parsed) {
    return { ok: false, error: { code: "BAD_REF", path: "/ref", message: `${kindLabel} ref ${JSON.stringify(ref)} is not "id@version"` } };
  }
  const entry = store[keyOf(parsed.id, parsed.version)];
  if (entry) return { ok: true, entry };
  const anyVersion = Object.values(store).some((e) => e.id === parsed.id);
  if (anyVersion) {
    return { ok: false, error: { code: mismatchCode, path: `${pathBase}/${ref}`, message: `${kindLabel} "${parsed.id}" is registered but not at version "${parsed.version}"; register that version or pin one that exists` } };
  }
  return { ok: false, error: { code: notFoundCode, path: `${pathBase}/${ref}`, message: `${kindLabel} "${ref}" is not in the library` } };
}

/** Resolve a location ref. Unknown id -> LOCATION_NOT_FOUND; known id, unknown version -> LOCATION_VERSION_MISMATCH. */
export function resolveLocation(library, ref) {
  return resolveEntry(library.locations, ref, "location", "LOCATION_NOT_FOUND", "LOCATION_VERSION_MISMATCH", "/locations");
}

/** Resolve a prop ref. Unknown id -> PROP_NOT_FOUND; known id, unknown version -> PROP_VERSION_MISMATCH. */
export function resolveProp(library, ref) {
  return resolveEntry(library.props, ref, "prop", "PROP_NOT_FOUND", "PROP_VERSION_MISMATCH", "/props");
}

function recordUse(entry, use) {
  if (!entry.usedBy.some((u) => u.episodeId === use.episodeId && u.sceneId === use.sceneId && (u.nodeId ?? null) === (use.nodeId ?? null))) {
    entry.usedBy.push(use);
  }
}

/**
 * Record that one scene uses locations/props.
 * locations: ["id@version", ...]; props: ["id@version" | {ref, nodeId}, ...].
 * A ref that is not registered is an error, never a silent skip.
 */
export function recordSceneUsage(library, { episodeId, sceneId, locations = [], props = [] }) {
  for (let i = 0; i < locations.length; i++) {
    const ref = typeof locations[i] === "string" ? locations[i] : keyOf(locations[i].id, locations[i].version);
    const r = resolveLocation(library, ref);
    if (!r.ok) return { ok: false, error: { code: "LOCATION_NOT_REGISTERED", path: `/usage/${episodeId}/${sceneId}/locations/${i}`, message: r.error.message } };
    recordUse(r.entry, { episodeId, sceneId });
  }
  for (let i = 0; i < props.length; i++) {
    const p = props[i];
    const ref = typeof p === "string" ? p : p.ref;
    const nodeId = typeof p === "string" ? undefined : p.nodeId;
    const r = resolveProp(library, ref);
    if (!r.ok) return { ok: false, error: { code: "PROP_NOT_REGISTERED", path: `/usage/${episodeId}/${sceneId}/props/${i}`, message: r.error.message } };
    recordUse(r.entry, { episodeId, sceneId, ...(nodeId ? { nodeId } : {}) });
  }
  return { ok: true };
}

/** Record usage for a whole episode: {episodeId, scenes: [{sceneId, locations, props}]}. */
export function recordEpisodeUsage(library, { episodeId, scenes }) {
  for (const s of scenes || []) {
    const r = recordSceneUsage(library, { episodeId, sceneId: s.sceneId, locations: s.locations || [], props: s.props || [] });
    if (!r.ok) return r;
  }
  return { ok: true };
}

/** Which episodes/scenes use this location release. */
export function usageOfLocation(library, id, version) {
  return getLocation(library, id, version)?.usedBy ?? [];
}

/** Which episodes/scenes use this prop release. */
export function usageOfProp(library, id, version) {
  return getProp(library, id, version)?.usedBy ?? [];
}

function deleteEntry(store, id, version, kindLabel, notFoundCode, inUseCode, pathBase) {
  const key = keyOf(id, version);
  const entry = store[key];
  if (!entry) return { ok: false, error: { code: notFoundCode, path: `${pathBase}/${key}`, message: `${kindLabel} "${key}" is not in the library` } };
  if (entry.usedBy.length > 0) {
    const uses = entry.usedBy.map((u) => `${u.episodeId}/${u.sceneId}${u.nodeId ? `/${u.nodeId}` : ""}`).join(", ");
    return { ok: false, error: { code: inUseCode, path: `${pathBase}/${key}`, message: `${kindLabel} "${key}" is used by ${uses}; remove it from those scenes before deleting` } };
  }
  delete store[key];
  return { ok: true };
}

/** Delete a location release. Refused when in use; the refusal names the episodes/scenes that use it. */
export function deleteLocation(library, id, version) {
  return deleteEntry(library.locations, id, version, "location", "LOCATION_NOT_FOUND", "LOCATION_IN_USE", "/locations");
}

/** Delete a prop release. Refused when in use; the refusal names the episodes/scenes that use it. */
export function deleteProp(library, id, version) {
  return deleteEntry(library.props, id, version, "prop", "PROP_NOT_FOUND", "PROP_IN_USE", "/props");
}

export const saveLibrary = (library, file) => writeFileSync(file, `${JSON.stringify(library, null, 2)}\n`, "utf8");
export const loadLibrary = (file) => JSON.parse(readFileSync(file, "utf8"));

// ---------------------------------------------------------------------------
// Validation. Error shape matches src/show/validate.mjs:
// {code, path, message}, path a JSON pointer, 20-error cap. The
// task-named cases get specific codes (MISSING_ASSET_HASH,
// ATTACH_OUT_OF_RANGE) instead of the generic schema PROP_TYPE: a
// small pre-pass reports them, and the schema errors that duplicate
// the same path are filtered out below.
// ---------------------------------------------------------------------------

function collector() {
  const errors = [];
  const warnings = [];
  const add = (code, path, message) => {
    if (errors.length < MAX_ERRORS) errors.push({ code, path: typeof path === "string" ? path : pointer(path), message });
  };
  return { errors, warnings, add };
}

function schemaCheck(schema, doc, version, add, suppress) {
  if (doc === null || typeof doc !== "object" || doc.schema !== version) {
    const got = doc && typeof doc === "object" ? doc.schema : doc;
    add("SCHEMA_VERSION", ["schema"], `expected "${version}", got ${JSON.stringify(got)}`);
    return false;
  }
  const errs = checkSchema(schema, doc, { limit: MAX_ERRORS });
  for (const e of errs) {
    if (suppress && suppress(e)) continue;
    add(e.code, e.path, e.message);
  }
  return errs.filter((e) => !(suppress && suppress(e))).length === 0;
}

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

export function validateLocation(location) {
  const { errors, warnings, add } = collector();
  const missingHashPaths = new Set();
  if (isObj(location) && Array.isArray(location.layers)) {
    location.layers.forEach((layer, i) => {
      if (isObj(layer) && isObj(layer.asset) && (typeof layer.asset.sha256 !== "string" || layer.asset.sha256.length === 0)) {
        const p = `/layers/${i}/asset/sha256`;
        missingHashPaths.add(p);
        add("MISSING_ASSET_HASH", p, `layer "${layer.id ?? i}" asset "${layer.asset.uri ?? "?"}" has no sha256; every asset carries a SHA-256`);
      }
    });
  }
  const suppress = (e) =>
    (e.message === 'missing required field "sha256"' && missingHashPaths.has(`${e.path}/sha256`));
  if (!schemaCheck(locationSchema, location, LOCATION_VERSION, add, suppress)) return { errors, warnings };
  const seen = new Set();
  location.layers.forEach((layer, i) => {
    if (seen.has(layer.id)) add("DUP_LAYER_ID", ["layers", i, "id"], `layer id "${layer.id}" already used`);
    seen.add(layer.id);
    if (i > 0 && !(layer.depth > location.layers[i - 1].depth)) {
      add("NON_MONOTONIC_DEPTH", ["layers", i, "depth"], `layer "${layer.id}" depth ${layer.depth} is not greater than previous layer "${location.layers[i - 1].id}" depth ${location.layers[i - 1].depth}; layers are declared far to near (larger = nearer)`);
    }
    if (layer.parallax !== undefined && layer.parallax !== parallaxFactor(layer.depth)) {
      add("PARALLAX_MISMATCH", ["layers", i, "parallax"], `layer "${layer.id}" parallax ${layer.parallax} does not match the factor derived from depth ${layer.depth} (${parallaxFactor(layer.depth)}); parallax is derived from depth, not stored`);
    }
  });
  return { errors, warnings };
}

export function validateProp(prop) {
  const { errors, warnings, add } = collector();
  const explicitPaths = new Set();
  if (isObj(prop)) {
    if (isObj(prop.asset) && (typeof prop.asset.sha256 !== "string" || prop.asset.sha256.length === 0)) {
      explicitPaths.add("/asset/sha256");
      add("MISSING_ASSET_HASH", "/asset/sha256", `prop "${prop.id ?? "?"}" asset "${prop.asset.uri ?? "?"}" has no sha256; every asset carries a SHA-256`);
    }
    if (isObj(prop.attachPoints)) {
      for (const [name, pt] of Object.entries(prop.attachPoints)) {
        if (!isObj(pt)) continue;
        for (const axis of ["x", "y"]) {
          const v = pt[axis];
          if (typeof v !== "number" || v < 0 || v > 1) {
            const p = `/attachPoints/${name}/${axis}`;
            explicitPaths.add(p);
            add("ATTACH_OUT_OF_RANGE", p, `attach point "${name}.${axis}" is ${JSON.stringify(v)}; attach points are normalised 0-1 coordinates relative to the prop box`);
          }
        }
      }
    }
  }
  const suppress = (e) =>
    (e.message === 'missing required field "sha256"' && e.path === "/asset") ||
    explicitPaths.has(e.path);
  if (!schemaCheck(propSchema, prop, PROP_VERSION, add, suppress)) return { errors, warnings };
  if (Object.keys(prop.attachPoints).length === 0) {
    add("ATTACH_POINTS_EMPTY", ["attachPoints"], `prop "${prop.id}" defines no attach points; at least one is required`);
  }
  if (prop.graspable) {
    for (const needed of ["hand", "ground"]) {
      if (!isObj(prop.attachPoints[needed])) {
        add("GRASPABLE_MISSING_ATTACH", ["attachPoints"], `graspable prop "${prop.id}" must define a "${needed}" attach point`);
      }
    }
  }
  return { errors, warnings };
}

// ---------------------------------------------------------------------------
// Deterministic expansion. Same library + same ref -> same nodes,
// same hash. Expansion never edits the registry or the document.
// ---------------------------------------------------------------------------

const round4 = (v) => Number(v.toFixed(4));

/**
 * Expand a location into scene background nodes, one image node per
 * layer, full-frame, far to near (z = layer index). Returns
 * {ok, expansion} where expansion is {locationRef, locationId,
 * version, width, height, nodes, hash}; hash is hashOf(nodes).
 * opts may override the frame {width, height}; default is the
 * location's own width/height.
 */
export function expandLocation(library, ref, opts = {}) {
  const r = resolveLocation(library, ref);
  if (!r.ok) return r;
  const doc = r.entry.document;
  const width = opts.width ?? doc.width;
  const height = opts.height ?? doc.height;
  if (typeof width !== "number" || !(width > 0) || typeof height !== "number" || !(height > 0)) {
    return { ok: false, error: { code: "PROP_TYPE", path: "/width", message: `frame must be positive numbers, got width ${JSON.stringify(width)}, height ${JSON.stringify(height)}` } };
  }
  const nodes = doc.layers.map((layer, i) => ({
    id: `${doc.id}--${layer.id}`,
    type: "image",
    parent: null,
    z: i,
    depth: layer.depth,
    box: { x: 0, y: 0, w: width, h: height },
    props: {
      src: layer.asset.uri, fit: "cover",
      locationRef: keyOf(doc.id, doc.version), locationId: doc.id, version: doc.version,
      layerId: layer.id, kind: layer.kind, depth: layer.depth,
      parallax: parallaxFactor(layer.depth), sha256: layer.asset.sha256,
    },
  }));
  return { ok: true, expansion: { locationRef: keyOf(doc.id, doc.version), locationId: doc.id, version: doc.version, width, height, nodes, hash: hashOf(nodes) } };
}

/**
 * Expand a prop into one scene node at a placement.
 * placement: {nodeId?, x, y, scale?, z?, depth?, anchor?} where x,y
 * are normalised 0-1 coordinates of the anchor attach point
 * (default "ground") in the frame; scale multiplies the prop's
 * normalised size; z defaults to 10, depth to 1 (the actor plane).
 * frame: {width, height}, default 1920x1080.
 * The node's props preserve the prop's attachPoints verbatim and
 * add attachPointsPx (the same points in scene px) so a rig can
 * grasp the hand point without re-deriving it. Returns
 * {ok, expansion} with expansion {node, hash}; hash is hashOf(node).
 */
export function expandProp(library, ref, placement = {}, frame = { width: 1920, height: 1080 }) {
  const r = resolveProp(library, ref);
  if (!r.ok) return r;
  const doc = r.entry.document;
  const bad = (code, path, message) => ({ ok: false, error: { code, path, message } });
  if (typeof placement.x !== "number" || typeof placement.y !== "number") {
    return bad("PROP_TYPE", "/placement", `placement needs numeric x and y (normalised 0-1 position of the anchor attach point), got ${JSON.stringify(placement)}`);
  }
  for (const axis of ["x", "y"]) {
    if (placement[axis] < 0 || placement[axis] > 1) {
      return bad("PLACEMENT_OUT_OF_RANGE", `/placement/${axis}`, `placement ${axis} ${placement[axis]} is outside 0-1`);
    }
  }
  const scale = placement.scale ?? 1;
  if (typeof scale !== "number" || !(scale > 0)) return bad("PROP_TYPE", "/placement/scale", `placement scale must be a positive number, got ${JSON.stringify(scale)}`);
  const depth = placement.depth ?? 1;
  if (typeof depth !== "number" || !(depth > 0)) return bad("PROP_TYPE", "/placement/depth", `placement depth must be a positive number, got ${JSON.stringify(depth)}`);
  if (typeof frame.width !== "number" || !(frame.width > 0) || typeof frame.height !== "number" || !(frame.height > 0)) {
    return bad("PROP_TYPE", "/frame", `frame must be positive numbers, got ${JSON.stringify(frame)}`);
  }
  const anchorName = placement.anchor ?? "ground";
  const anchor = doc.attachPoints[anchorName];
  if (!isObj(anchor)) {
    return bad("MISSING_ATTACH_POINT", "/placement/anchor", `prop "${keyOf(doc.id, doc.version)}" has no "${anchorName}" attach point to place by; defined points are ${Object.keys(doc.attachPoints).sort().join(", ") || "none"}`);
  }
  const wPx = round4(doc.size.w * frame.width * scale);
  const hPx = round4(doc.size.h * frame.height * scale);
  const px = round4(placement.x * frame.width);
  const py = round4(placement.y * frame.height);
  const box = { x: round4(px - anchor.x * wPx), y: round4(py - anchor.y * hPx), w: wPx, h: hPx };
  const attachPointsPx = {};
  for (const [name, pt] of Object.entries(doc.attachPoints)) {
    attachPointsPx[name] = { x: round4(box.x + pt.x * wPx), y: round4(box.y + pt.y * hPx) };
  }
  const node = {
    id: placement.nodeId ?? `prop--${doc.id}`,
    type: "image",
    parent: null,
    z: placement.z ?? 10,
    depth,
    box,
    props: {
      src: doc.asset.uri, fit: "contain",
      propRef: keyOf(doc.id, doc.version), propId: doc.id, version: doc.version,
      sha256: doc.asset.sha256, graspable: doc.graspable,
      size: canonicalClone(doc.size),
      attachPoints: canonicalClone(doc.attachPoints),
      attachPointsPx, anchor: anchorName,
    },
  };
  return { ok: true, expansion: { node, hash: hashOf(node) } };
}

/**
 * Project an expanded node down to a plain hme.scene/1.0 image node:
 * props keep only {src, fit}, because imageProps in the scene schema
 * is closed. Library metadata (refs, hashes, attach points) lives in
 * the expansion, not in the scene file.
 */
export function toSceneNode(node) {
  const out = {
    id: node.id, type: node.type, parent: node.parent ?? null, z: node.z,
    box: { x: node.box.x, y: node.box.y, w: node.box.w, h: node.box.h },
    props: { src: node.props.src, fit: node.props.fit ?? "contain" },
  };
  if (typeof node.depth === "number") out.depth = node.depth;
  return out;
}

export { canonicalStringify, hashOf };
