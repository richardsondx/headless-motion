// Pure scene evaluator: the picture at frame N is a function of (scene, N) only.
// Output is flat dotted-path state per node, numbers already rounded with fmt().
import { ease } from "./easing.mjs";

export const TRANSFORM_DEFAULTS = Object.freeze({ x: 0, y: 0, scale: 1, scaleX: 1, scaleY: 1, rotation: 0, opacity: 1, anchorX: undefined, anchorY: undefined });
// Named pivots (GAP-02): fractions of the node box [x, y] that a
// transform.pivot preset resolves to. Shoulder and hip are both the
// top centre of the limb box: the joint the limb hangs from. An
// explicit anchorX/anchorY beats the preset, and an anchor track
// beats both.
export const PIVOTS = Object.freeze({
  center: [0.5, 0.5],
  "top-center": [0.5, 0],
  shoulder: [0.5, 0],
  hip: [0.5, 0],
  "bottom-center": [0.5, 1],
});
export const COLOR_PATHS = Object.freeze(["props.color", "props.fill", "props.stroke.color", "props.stroke.casing.color", "props.shadow.color"]);

/** @param {number} n */
export const fmt = (n) => Number(n.toFixed(3)) + 0;

/** Seconds only for docs and helpers. */
export const framesFromSeconds = (s, fps) => Math.ceil(s * fps);

const HEX = /^#[0-9a-fA-F]{6}$/;

/** @returns {string|null} lowercase #rrggbb, or null when v is not a colour */
export function resolveColor(v, palette) {
  if (typeof v !== "string") return null;
  if (HEX.test(v)) return v.toLowerCase();
  const entry = Object.prototype.hasOwnProperty.call(palette, v) ? palette[v] : undefined;
  const hex = typeof entry === "string" ? entry : entry && entry.color;
  return hex ? hex.toLowerCase() : null;
}

const channels = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const toHex = (rgb) => "#" + rgb.map((c) => Math.min(255, Math.max(0, c)).toString(16).padStart(2, "0")).join("");

// ---- LUT palette node (Nov 20 2026) ----
// A LUT row holds one colour per column. Row 0 is day. timeOfDay is a
// row index as a float, 0 to 5, where 5 wraps to day. Neighbouring rows
// mix per channel in sRGB, the same space the scene blends colours in,
// so no colour outside row 0 ever appears.

const srgbToLinear = (c) => {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
};

const linearToSrgb = (c) => {
  const v = c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
  return Math.min(255, Math.max(0, Math.round(v * 255)));
};

/** sRGB hex to OKLab [L, a, b]. */
export function srgbToOklab(hex) {
  const [r, g, b] = channels(hex).map(srgbToLinear);
  const l = 0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b;
  const m = 0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b;
  const s = 0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b;
  const lc = Math.cbrt(l);
  const mc = Math.cbrt(m);
  const sc = Math.cbrt(s);
  return [
    0.2104542553 * lc + 0.793617785 * mc - 0.0040720468 * sc,
    1.9779984951 * lc - 2.428592205 * mc + 0.4505937099 * sc,
    0.0259040371 * lc + 0.7827717662 * mc - 0.808675766 * sc,
  ];
}

/** OKLab [L, a, b] to sRGB hex. */
export function oklabToSrgb(lab) {
  const [L, a, b] = lab;
  const l = L + 0.3963377774 * a + 0.2158037573 * b;
  const m = L - 0.1055613458 * a - 0.0638541728 * b;
  const s = L - 0.0894841775 * a - 1.291485548 * b;
  const lc = l * l * l;
  const mc = m * m * m;
  const sc = s * s * s;
  return toHex([
    linearToSrgb(4.0767416621 * lc - 3.3077115913 * mc + 0.2309699292 * sc),
    linearToSrgb(-1.2684380046 * lc + 2.6097574019 * mc - 0.3413193965 * sc),
    linearToSrgb(-0.0041960863 * lc - 0.7034186147 * mc + 1.707614701 * sc),
  ]);
}

/**
 * Night colour of a day colour, in OKLab: L' = 0.13 + 0.47 L,
 * a' = 0.5 a - 0.018, b' = 0.45 b - 0.08. Kit formula, used to build
 * LUT rows; rows in a scene are authored data, not computed here.
 */
export function nightColour(hex) {
  const [L, a, b] = srgbToOklab(hex);
  return oklabToSrgb([0.13 + 0.47 * L, 0.5 * a - 0.018, 0.45 * b - 0.08]);
}

/**
 * Look one colour up in a LUT at a time of day. Returns the mapped
 * hex, or the input unchanged when it has no column in row 0.
 * @param {string[][]} rows LUT rows, row 0 first
 * @param {number} timeOfDay row index as a float, wraps at row count
 * @param {string} hex #rrggbb to map
 */
export function lutLookup(rows, timeOfDay, hex) {
  if (!Array.isArray(rows) || rows.length < 2 || !Array.isArray(rows[0])) return hex;
  const col = rows[0].findIndex((c) => typeof c === "string" && c.toLowerCase() === hex.toLowerCase());
  if (col < 0) return hex;
  const n = rows.length;
  const t = ((timeOfDay % n) + n) % n;
  const lo = Math.floor(t);
  const frac = t - lo;
  if (frac === 0) return rows[lo][col].toLowerCase();
  const hi = (lo + 1) % n;
  const a = channels(rows[lo][col]);
  const b = channels(rows[hi][col]);
  return toHex(a.map((x, i) => Math.round(lerp(x, b[i], frac))));
}

// ---- Stack node (Nov 20 2026) ----
// A sprite stack draws sliceCount slices from one sheet row, ground
// slice first, each next slice lifted by spacing times scale. Every
// slice turns by the same angle, positive counter-clockwise like
// Pillow rotate, so the engine stack matches the U1 build. Squash
// scales the height after rotation, the angled camera factor.

/** Wrap a turn angle to [0, 360), through fmt. 360 reads as 0. */
export function stackAngle(angle) {
  if (typeof angle !== "number" || !Number.isFinite(angle)) return 0;
  return fmt(((angle % 360) + 360) % 360);
}

/**
 * Per-slice layout for a stack node: one entry per slice, ground
 * first. Lift is index times spacing times scale, angle is the same
 * wrapped angle for every slice. Pure: same props give same layout.
 * @param {{sliceCount:number, squash?:number, spacing?:number, scale?:number, angle?:number}} props
 */
export function stackSliceLayout(props) {
  const count = props.sliceCount;
  const spacing = props.spacing ?? 1;
  const scale = props.scale ?? 8;
  const angle = stackAngle(props.angle ?? 0);
  const out = [];
  for (let i = 0; i < count; i++) out.push({ index: i, lift: fmt(i * spacing * scale), angle });
  return out;
}

/**
 * Nearest neighbour source pixel for one output pixel of a rotated
 * stack slice. The forward map is the U1 build order: rotate the slice
 * by the angle, then scale in screen space by scale and scale times
 * squash, so squash is screen height, not slice height. This is the
 * exact inverse: unscale first, then rotate by plus angle, then floor
 * to the source pixel. It only ever returns a real source pixel or
 * null, so a frame built from it can only hold sheet palette colours,
 * never a blend. Pure: same inputs give same output.
 * @param {{sw:number, sh:number, scale:number, squash:number, angle:number}} geom slice geometry
 * @param {number} cx slice centre x in canvas px
 * @param {number} cy slice centre y in canvas px
 * @param {number} x output pixel x
 * @param {number} y output pixel y
 * @returns {[number, number] | null} [su, sv] in the slice, or null outside it
 */
export function stackNearestSrc(geom, cx, cy, x, y) {
  const ang = (geom.angle * Math.PI) / 180;
  let c = Math.cos(ang);
  let s = Math.sin(ang);
  // Cardinal snap: sin(180 deg) is 1e-16, not 0, and that dust floors
  // the centre column to the wrong source pixel. Snap dust to 0 so
  // cardinal angles map exactly, like the unrotated frame does.
  if (Math.abs(c) < 1e-12) c = 0;
  if (Math.abs(s) < 1e-12) s = 0;
  const ux = (x - cx) / geom.scale;
  const uy = (y - cy) / (geom.scale * geom.squash);
  const su = Math.floor(c * ux - s * uy + geom.sw / 2);
  const sv = Math.floor(s * ux + c * uy + geom.sh / 2);
  if (su < 0 || su >= geom.sw || sv < 0 || sv >= geom.sh) return null;
  return [su, sv];
}

/** Flatten plain objects to dotted keys. Arrays are leaf values. Undefined values are skipped, so an absent anchor (undefined in TRANSFORM_DEFAULTS) leaves no key and still means box centre. */
export function flatten(obj, prefix, out = {}) {
  for (const key of Object.keys(obj)) {
    const v = obj[key];
    if (v === undefined) continue;
    const path = prefix ? `${prefix}.${key}` : key;
    if (v && typeof v === "object" && !Array.isArray(v)) flatten(v, path, out);
    else out[path] = Array.isArray(v) ? v.slice() : v;
  }
  return out;
}

const lerp = (a, b, t) => a + (b - a) * t;

/**
 * A points list is an array of point objects. Each point carries an id,
 * an anchor [x, y], in/out handles ([x, y] or null), and a command.
 */
const isPointsList = (v) =>
  Array.isArray(v) &&
  v.length > 0 &&
  v[0] !== null &&
  typeof v[0] === "object" &&
  Array.isArray(v[0].anchor);

/**
 * Topology of a points list: node count, ids in order, commands, and
 * which handles exist. Two keyframes must share it, or the morph fails
 * loudly instead of silently jumping.
 */
function pointsSignature(points) {
  return points.map((p) => `${p.id}:${p.command}:${p.in ? 1 : 0}:${p.out ? 1 : 0}`).join("|");
}

function topologyError(a, b) {
  const sig = (v) => (isPointsList(v) ? pointsSignature(v) : `not a points list: ${String(JSON.stringify(v)).slice(0, 60)}`);
  const err = new Error(`PATH_TOPOLOGY_MISMATCH points lists differ: ${sig(a)} vs ${sig(b)}`);
  err.code = "PATH_TOPOLOGY_MISMATCH";
  return err;
}

/**
 * Interpolate two points lists with the same topology. Each coordinate
 * lerps as a number and rounds through fmt. A null handle stays null.
 * Throws PATH_TOPOLOGY_MISMATCH when the lists differ in count, ids,
 * commands, or handle presence.
 */
export function interpolatePoints(a, b, t) {
  if (!isPointsList(a) || !isPointsList(b) || a.length !== b.length || pointsSignature(a) !== pointsSignature(b)) {
    throw topologyError(a, b);
  }
  const lerpPt = (qa, qb) => [fmt(lerp(qa[0], qb[0], t)), fmt(lerp(qa[1], qb[1], t))];
  return a.map((pa, i) => {
    const pb = b[i];
    return {
      id: pa.id,
      anchor: lerpPt(pa.anchor, pb.anchor),
      in: pa.in ? lerpPt(pa.in, pb.in) : null,
      out: pa.out ? lerpPt(pa.out, pb.out) : null,
      command: pa.command,
    };
  });
}

/**
 * Raw (unrounded) value of one track at a frame.
 * @param {{keys:{f:number,v:any,ease?:any}[]}} track
 * @param {number} frame
 * @param {boolean} isColor
 * @param {Record<string, any>} palette
 */
export function sampleTrack(track, frame, isColor, palette) {
  const keys = track.keys;
  const first = keys[0];
  const last = keys[keys.length - 1];
  const read = (v) => (isColor ? channels(resolveColor(v, palette) ?? "#000000") : v);
  if (frame <= first.f) return read(first.v);
  if (frame >= last.f) return read(last.v);
  let k = 1;
  while (keys[k].f <= frame) k++;
  const a = keys[k - 1];
  const b = keys[k];
  const va = read(a.v);
  const vb = read(b.v);
  const stepsOnly = !isColor && typeof va !== "number" && !Array.isArray(va);
  if (stepsOnly || b.ease === "hold") return va;
  const e = ease(b.ease ?? "linear", (frame - a.f) / (b.f - a.f));
  if (isPointsList(va) || isPointsList(vb)) return interpolatePoints(va, vb, e);
  // An array of objects (for example props.deform) has no numeric
  // lerp: it steps, it never blends into NaN.
  if (Array.isArray(va) && va.length > 0 && typeof va[0] === "object" && va[0] !== null) return va;
  if (Array.isArray(va)) return va.map((x, i) => lerp(x, vb[i], e));
  return lerp(va, vb, e);
}

/**
 * Vertex deform: move a named subset of points by dx, dy px. The
 * offset adds to the named point's anchor and to its in/out handles,
 * so the curve moves with the point. Points not named stay
 * unchanged. Throws PATH_UNKNOWN_POINT for an unknown deform id.
 * Returns a new list; the input is not mutated.
 */
export function applyDeform(points, moves) {
  const next = points.map((p) => ({
    id: p.id,
    anchor: [...p.anchor],
    in: p.in ? [...p.in] : null,
    out: p.out ? [...p.out] : null,
    command: p.command,
  }));
  for (const move of moves) {
    const i = next.findIndex((p) => p.id === move.id);
    if (i < 0) {
      const err = new Error(`PATH_UNKNOWN_POINT deform names unknown point "${move.id}"`);
      err.code = "PATH_UNKNOWN_POINT";
      throw err;
    }
    const p = next[i];
    const shift = (pt) => (pt ? [fmt(pt[0] + move.dx), fmt(pt[1] + move.dy)] : null);
    p.anchor = shift(p.anchor);
    p.in = shift(p.in);
    p.out = shift(p.out);
  }
  return next;
}

/**
 * Scale a points list about an anchor by scaleX and scaleY. Every
 * coordinate (anchor, in-handle, out-handle) scales the same way.
 * Returns a new list; the input is not mutated.
 */
export function scalePoints(points, scaleX, scaleY, anchorX, anchorY) {
  const at = (pt) => (pt ? [fmt(anchorX + (pt[0] - anchorX) * scaleX), fmt(anchorY + (pt[1] - anchorY) * scaleY)] : null);
  return points.map((p) => ({
    id: p.id,
    anchor: at(p.anchor),
    in: at(p.in),
    out: at(p.out),
    command: p.command,
  }));
}

function finish(raw) {
  if (typeof raw === "number") return fmt(raw);
  if (Array.isArray(raw)) return raw.map((x) => (typeof x === "number" ? fmt(x) : x));
  return raw;
}

// ---- Parent composition (GAP-01) ----
// A node with a non-null parent lives in its parent's local space:
// its box plus transform offset are parent-local, and it inherits the
// parent's translation, rotation, and scale. The world matrix of a node
// is W(p) = L + A + M * (p - A), where L is the node left/top in stage
// coords, A is its anchor (box-local, default box centre), and M is
// the effective linear matrix of the runtime's CSS transform
// "scale(sx, sy) rotate(deg)", which applies the rotate first, then
// the scale, so M = Scale * Rotate. A parent-null node keeps exactly
// the sampled values it always had; only children are rewritten, so
// every existing scene samples bit-identically to before.

/** 2D affine {a,b,c,d,e,f}: x' = a*x + c*y + e, y' = b*x + d*y + f. */
function matMul(m, n) {
  return {
    a: m.a * n.a + m.c * n.b,
    b: m.b * n.a + m.d * n.b,
    c: m.a * n.c + m.c * n.d,
    d: m.b * n.c + m.d * n.d,
    e: m.a * n.e + m.c * n.f + m.e,
    f: m.b * n.e + m.d * n.f + m.f,
  };
}

/** Effective linear matrix of "scale(sx, sy) rotate(deg)". */
function effMatrix(sx, sy, deg) {
  const r = (deg * Math.PI) / 180;
  const cos = Math.cos(r);
  const sin = Math.sin(r);
  return { a: sx * cos, b: sy * sin, c: -sx * sin, d: sy * cos, e: 0, f: 0 };
}

/** Full affine of W(p) = L + A + M * (p - A). */
function affineFrom(L, A, M) {
  return {
    a: M.a,
    b: M.b,
    c: M.c,
    d: M.d,
    e: L[0] + A[0] - (M.a * A[0] + M.c * A[1]),
    f: L[1] + A[1] - (M.b * A[0] + M.d * A[1]),
  };
}

/**
 * Compose one child state against its parent's already-composed state.
 * Writes the child's world left/top, rotation, scale, and opacity back
 * into the child state (as transform.x/y relative to its own box, so
 * the runtime's left = box + transform.x lands on the world left/top),
 * and intersects the visible window with the parent's. Rotation is
 * extracted from the composed matrix, so it wraps to (-180, 180];
 * 360 degrees of parent rotation renders the same as 0.
 */
function composeChild(childState, childNode, parentState, parentNode) {
  const pAnchor = [
    parentState["transform.anchorX"] ?? (parentNode.box.w || 0) / 2,
    parentState["transform.anchorY"] ?? (parentNode.box.h || 0) / 2,
  ];
  const pL = [
    (parentNode.box.x || 0) + (parentState["transform.x"] || 0),
    (parentNode.box.y || 0) + (parentState["transform.y"] || 0),
  ];
  const pM = effMatrix(
    parentState["transform.scaleX"] ?? parentState["transform.scale"] ?? 1,
    parentState["transform.scaleY"] ?? parentState["transform.scale"] ?? 1,
    parentState["transform.rotation"] ?? 0,
  );
  const parentAffine = affineFrom(pL, pAnchor, pM);

  const cAnchor = [
    childState["transform.anchorX"] ?? (childNode.box.w || 0) / 2,
    childState["transform.anchorY"] ?? (childNode.box.h || 0) / 2,
  ];
  const cT = [
    (childNode.box.x || 0) + (childState["transform.x"] || 0),
    (childNode.box.y || 0) + (childState["transform.y"] || 0),
  ];
  const cM = effMatrix(
    childState["transform.scaleX"] ?? childState["transform.scale"] ?? 1,
    childState["transform.scaleY"] ?? childState["transform.scale"] ?? 1,
    childState["transform.rotation"] ?? 0,
  );
  const world = matMul(parentAffine, affineFrom(cT, cAnchor, cM));

  const theta = Math.atan2(world.b, world.a);
  const cos = Math.cos(theta);
  const sin = Math.sin(theta);
  const sx = Math.abs(cos) > Math.abs(sin) ? world.a / cos : -world.c / sin;
  const sy = Math.abs(cos) > Math.abs(sin) ? world.d / cos : world.b / sin;
  // Runtime left/top L satisfies W(p) = L + A + M * (p - A), so
  // L = W(0, 0) - A + M * A.
  const Lx = world.e - cAnchor[0] + (world.a * cAnchor[0] + world.c * cAnchor[1]);
  const Ly = world.f - cAnchor[1] + (world.b * cAnchor[0] + world.d * cAnchor[1]);
  childState["transform.x"] = Lx - (childNode.box.x || 0);
  childState["transform.y"] = Ly - (childNode.box.y || 0);
  childState["transform.rotation"] = (theta * 180) / Math.PI;
  childState["transform.scaleX"] = sx;
  childState["transform.scaleY"] = sy;
  childState["transform.opacity"] = (parentState["transform.opacity"] ?? 1) * (childState["transform.opacity"] ?? 1);
  childState["visible.in"] = Math.max(childState["visible.in"], parentState["visible.in"]);
  childState["visible.out"] = Math.min(childState["visible.out"], parentState["visible.out"]);
}

/**
 * Scene-level composition camera: {zoom, center [x, y]} in scene px.
 * Static base comes from scene.camera, or the frame centre at zoom 1
 * when the scene has no camera. Tracks with node "camera" animate it:
 * prop "zoom" (number), "center" ([x, y] array), or "center.x" /
 * "center.y" (numbers). The key is present in the result only when the
 * scene has a camera or a camera track, so scenes without a camera
 * sample exactly as before.
 */
export function sampleCamera(scene, frame) {
  const tracks = (scene.timeline || []).filter((t) => t.node === "camera");
  if (scene.camera === undefined && tracks.length === 0) return null;
  const w = scene.meta.width;
  const h = scene.meta.height;
  const state = {
    zoom: 1,
    "center.x": w / 2,
    "center.y": h / 2,
  };
  if (scene.camera !== undefined) {
    state.zoom = scene.camera.zoom;
    state["center.x"] = scene.camera.center[0];
    state["center.y"] = scene.camera.center[1];
  }
  for (const track of tracks) {
    const raw = sampleTrack(track, frame, false, scene.palette);
    if (track.prop === "center") {
      state["center.x"] = raw[0];
      state["center.y"] = raw[1];
    } else {
      state[track.prop] = raw;
    }
  }
  return { zoom: fmt(state.zoom), center: [fmt(state["center.x"]), fmt(state["center.y"])] };
}

/**
 * @param {object} scene a validated scene
 * @param {number} frame integer frame
 * @returns {Record<string, Record<string, any>>} {nodeId: {dottedProp: value}}
 * A node with a parent inherits the parent chain: its sampled
 * transform is composed into world left/top, rotation, and scale, so
 * the runtime positions it as one body with its parent. Nodes with a
 * null parent sample exactly as before.
 */
export function sampleScene(scene, frame) {
  if (!Number.isInteger(frame)) throw new Error(`frame must be an integer, got ${frame}`);
  const palette = scene.palette;
  const tracksByNode = {};
  for (const track of scene.timeline) (tracksByNode[track.node] ||= []).push(track);

  const result = {};
  const camera = sampleCamera(scene, frame);
  if (camera) result.camera = camera;
  const states = new Map();
  const colorKeysByNode = new Map();
  const byId = new Map(scene.nodes.map((n) => [n.id, n]));
  for (const node of scene.nodes) {
    const state = {
      z: node.z,
      ...flatten(node.box, "box"),
      ...flatten({ ...TRANSFORM_DEFAULTS, ...(node.transform || {}) }, "transform"),
      "visible.in": node.visible ? node.visible.in : 0,
      "visible.out": node.visible ? node.visible.out : scene.meta.duration,
      ...flatten(node.props, "props"),
    };
    // Named pivot (GAP-02): resolve transform.pivot to anchorX/anchorY
    // before tracks run, so an explicit anchor or an anchor track
    // beats the preset. An unknown pivot is ignored here; the schema
    // enum is the gate that rejects it.
    if (node.transform && typeof node.transform.pivot === "string") {
      const pv = PIVOTS[node.transform.pivot];
      if (pv) {
        if (node.transform.anchorX === undefined) state["transform.anchorX"] = fmt((node.box.w || 0) * pv[0]);
        if (node.transform.anchorY === undefined) state["transform.anchorY"] = fmt((node.box.h || 0) * pv[1]);
      }
    }
    const colorKeys = new Set();
    for (const path of COLOR_PATHS) if (path in state) colorKeys.add(path);
    for (const track of tracksByNode[node.id] || []) {
      const isColor = COLOR_PATHS.includes(track.prop);
      if (isColor) colorKeys.add(track.prop);
      const raw = sampleTrack(track, frame, isColor, palette);
      state[track.prop] = isColor ? toHex(raw.map(Math.round)) : raw;
    }
    // Vertex deform applies after tracks, so it moves the sampled
    // (possibly morphed) points. A deform id with no point fails
    // loudly instead of moving nothing.
    if (node.type === "shape" && isPointsList(state["props.points"]) && Array.isArray(state["props.deform"])) {
      state["props.points"] = applyDeform(state["props.points"], state["props.deform"]);
    }
    // scaleX and scaleY fall back to the uniform scale when neither
    // the node nor a track sets them. Without this, the default 1
    // would shadow a uniform scale of 2.
    const nodeTracks = tracksByNode[node.id] || [];
    if (!nodeTracks.some((t) => t.prop === "transform.scaleX") && !(node.transform && node.transform.scaleX !== undefined)) {
      state["transform.scaleX"] = state["transform.scale"] ?? 1;
    }
    if (!nodeTracks.some((t) => t.prop === "transform.scaleY") && !(node.transform && node.transform.scaleY !== undefined)) {
      state["transform.scaleY"] = state["transform.scale"] ?? 1;
    }
    states.set(node.id, state);
    colorKeysByNode.set(node.id, colorKeys);
  }
  // LUT palette nodes: after tracks, before parent composition.
  // Each palette node remaps the colour paths of its target nodes
  // through its rows at the sampled time of day. Targets default to
  // every shape node; text nodes map only when named. Gradient fills
  // are objects, not colour strings, so they pass through untouched.
  // A colour with no column in row 0 passes through unchanged.
  const LUT_PATHS = [...COLOR_PATHS, "props.glow.color"];
  for (const lutNode of scene.nodes.filter((n) => n.type === "palette")) {
    const rows = lutNode.props.rows;
    if (!Array.isArray(rows) || rows.length < 2) continue;
    const lutState = states.get(lutNode.id);
    const timeOfDay = lutState ? (lutState["props.timeOfDay"] ?? lutNode.props.timeOfDay ?? 0) : (lutNode.props.timeOfDay ?? 0);
    const named = Array.isArray(lutNode.props.targets) && lutNode.props.targets.length > 0 ? lutNode.props.targets : null;
    const targetIds = named || scene.nodes.filter((n) => n.type === "shape").map((n) => n.id);
    for (const tid of targetIds) {
      const st = states.get(tid);
      if (!st) continue;
      for (const path of LUT_PATHS) {
        if (!(path in st) || typeof st[path] !== "string" || st[path] === "none") continue;
        const hex = resolveColor(st[path], palette);
        if (hex === null) continue;
        st[path] = lutLookup(rows, timeOfDay, hex);
      }
    }
  }
  // Stack nodes: normalise the turn angle after tracks, before
  // parent composition, so 360 reads as 0 and -30 reads as 330.
  // Every other stack prop passes through unchanged.
  for (const stackNode of scene.nodes.filter((n) => n.type === "stack")) {
    const st = states.get(stackNode.id);
    if (!st) continue;
    st["props.angle"] = stackAngle(st["props.angle"] ?? stackNode.props.angle ?? 0);
  }
  // Parent composition, parents first. The validator guarantees the
  // parent exists and the chain has no cycle, so recursion terminates.
  // A parent-null node is never touched here.
  const composed = new Set();
  const composeNode = (node) => {
    if (composed.has(node.id)) return;
    composed.add(node.id);
    if (node.parent === null || node.parent === undefined) return;
    const parent = byId.get(node.parent);
    if (!parent) return;
    composeNode(parent);
    composeChild(states.get(node.id), node, states.get(parent.id), parent);
  };
  for (const node of scene.nodes) composeNode(node);
  for (const node of scene.nodes) {
    const state = states.get(node.id);
    const colorKeys = colorKeysByNode.get(node.id);
    const out = { visible: frame >= state["visible.in"] && frame < state["visible.out"] };
    for (const key of Object.keys(state)) {
      if (key === "visible.in" || key === "visible.out") continue;
      const v = state[key];
      out[key] = colorKeys.has(key) && typeof v === "string" ? resolveColor(v, palette) ?? v : finish(v);
    }
    result[node.id] = Object.fromEntries(Object.entries(out).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
  }
  return result;
}
