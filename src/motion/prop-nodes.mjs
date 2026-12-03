// Props as real scene nodes — P2 workstream C.
//
// attachPropsToScene({scene, report, props, frames?, cast?, hideWhenAtRest?})
// turns the P1 compiler's grasp bookkeeping (frames[].contact and
// report.contactEvents) into real image nodes the unmodified renderer
// draws in the grasping hand.
//
// Inputs (none mutated; the returned scene and report are new objects):
//   scene  hme.scene/1.0, normally compileMotion's output scene.
//   report compileMotion's report (contactEvents, framesStart/End,
//          instances). Its P1 fields are copied untouched; a propNodes
//          section is added.
//   props  Prop objects in the hme.prop/1.0 shape: {id, version, name,
//          asset: {uri, sha256}, size: {w, h}, attachPoints:
//          {hand: {x, y}, ground: {x, y}}, graspable}. Identity is
//          `id@version`. size is fractions of the FRAME (w of width,
//          h of height) per src/world/prop.schema.json, so the prop
//          box is size.w * scene width by size.h * scene height px.
//          asset.uri is copied verbatim into the node's props.src;
//          this module never rewrites asset paths (it does not know
//          where the scene file lives; the renderer resolves src
//          relative to the scene directory).
//   frames compileMotion's frames map {instanceId: [state]}. OPTIONAL
//          but needed for the real behaviour: the per-frame solved
//          hand position while held (frames[].contact.attach) and the
//          release rest position. Without it the prop is held static
//          at the grasp attach point and the report says so
//          (heldTracking "static-grasp-point"); a grasp is never
//          dropped silently either way.
//   cast   OPTIONAL [{instanceId, node}] (or a Map instanceId -> node)
//          naming which scene node each cast instance drives. Without
//          it the character node is inferred only when it is
//          unambiguous: exactly one instance in the report and exactly
//          one scene node carrying a rig. Anything else throws
//          CONTACT_NO_CHARACTER_NODE; the instance -> node link is
//          never guessed from a root position.
//   hideWhenAtRest  default false: the prop sits at its ground attach
//          point before grasp and after release (visible, at rest,
//          never appearing or disappearing mid-air). True: an opacity
//          track hides it outside the held windows instead.
//
// Parenting and timeline (ordinary scene tracks only; the renderer,
// the scene schema, and the compiler are untouched):
//   One image node per (prop, instance) pair, parented to the
//   grasping character's hand part-node `${node}-arm-right` when the
//   scene has one (parentKind "hand"), otherwise to the character
//   node itself (parentKind "character"). The grasp always uses the
//   right hand (the compiler solves rt.rightHand), so a left arm
//   node is never substituted: that would be guessing a hand.
//   The node box is at the parent-local origin (0, 0) with the prop
//   size; per-frame transform.x/y/rotation tracks carry the position.
//   Each frame's local offset is solved exactly from the parent's
//   world affine at that frame (sampled from the input scene with
//   the evaluator's own sampleTrack, composed up the parent chain
//   with the evaluator's GAP-01 affine math): the prop's hand attach
//   point lands on the solved hand position while held, and its
//   ground attach point lands on the rest point otherwise. The
//   prop's rotation track counter-rotates the parent's world
//   rotation, so the prop stays upright in world space (it rides
//   the parent's scale, e.g. the breathe squash, which is under 1%);
//   the composed world rotation is 0 by the evaluator's own
//   extraction (atan2(b, a)).
//   Rest points: before the first grasp, the solved hand position
//   at the grasp frame; after a release, the solved hand position
//   at the last held frame. The P1 report carries no directive
//   propPos, so the prop rests where the hand picks it up, not
//   where the directive placed the toy; if the report later
//   carries propPos, rest should use it. Held windows are
//   [graspFrame, releaseFrame): held at the grasp frame, free at
//   the release frame, matching frames[].contact.held. An unclosed
//   grasp stays held through the last keyed frame and is recorded.
//
// Errors are named and carry frame numbers; a bad grasp throws
// instead of being dropped: PROP_UNKNOWN, PROP_NOT_GRASPABLE,
// PROP_VERSION_AMBIGUOUS, PROP_NO_ATTACH_POINT, PROP_INVALID,
// CONTACT_NO_HAND (grasp with no solved hand position),
// CONTACT_NO_INSTANCE, CONTACT_AMBIGUOUS_INSTANCE,
// CONTACT_NO_CHARACTER_NODE, CONTACT_UNKNOWN_ACTION,
// GRASP_BEFORE_RELEASE (a grasp while the prop is already held),
// RELEASE_WITHOUT_GRASP, CONTACT_FRAME_RANGE,
// PROP_NODE_ID_COLLISION, PROP_PARENT_DEGENERATE. The output
// scene is validated with validateScene and the call throws if
// it is not clean.
//
// Pure and deterministic: no random, no date, no network, no file
// reads. Same inputs give byte-identical outputs (canonical key
// order via canonicalClone; every iteration is over sorted keys).
import { validateScene } from "../scene/validate.mjs";
import { sampleTrack, TRANSFORM_DEFAULTS, PIVOTS, flatten, fmt } from "../scene/evaluate.mjs";
import { canonicalClone } from "../show/resolver.mjs";

export const PROP_NODES_VERSION = "hme.prop-nodes/1.0";

const r3 = (n) => Number(n.toFixed(3)) + 0;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const DEG = 180 / Math.PI;

function fail(code, message) {
  const err = new Error(`attachPropsToScene: ${code} ${message}`);
  err.code = code;
  throw err;
}

const isFiniteNum = (v) => typeof v === "number" && Number.isFinite(v);
const isPoint = (p) => p !== null && typeof p === "object" && isFiniteNum(p.x) && isFiniteNum(p.y);

// ---- 2D affines, mirroring src/scene/evaluate.mjs GAP-01 ----
// {a,b,c,d,e,f}: x' = a*x + c*y + e, y' = b*x + d*y + f.
const matMul = (m, n) => ({
  a: m.a * n.a + m.c * n.b,
  b: m.b * n.a + m.d * n.b,
  c: m.a * n.c + m.c * n.d,
  d: m.b * n.c + m.d * n.d,
  e: m.a * n.e + m.c * n.f + m.e,
  f: m.b * n.e + m.d * n.f + m.f,
});
const IDENTITY = Object.freeze({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 });
/** Effective linear matrix of "scale(sx, sy) rotate(deg)". */
const effMatrix = (sx, sy, deg) => {
  const r = (deg * Math.PI) / 180;
  const cos = Math.cos(r);
  const sin = Math.sin(r);
  return { a: sx * cos, b: sy * sin, c: -sx * sin, d: sy * cos, e: 0, f: 0 };
};
/** Full affine of W(p) = L + A + M * (p - A). */
const affineFrom = (L, A, M) => ({
  a: M.a,
  b: M.b,
  c: M.c,
  d: M.d,
  e: L[0] + A[0] - (M.a * A[0] + M.c * A[1]),
  f: L[1] + A[1] - (M.b * A[0] + M.d * A[1]),
});
const applyAffine = (m, p) => ({ x: m.a * p.x + m.c * p.y + m.e, y: m.b * p.x + m.d * p.y + m.f });
function invertAffine(m, frame) {
  const det = m.a * m.d - m.c * m.b;
  if (!Number.isFinite(det) || Math.abs(det) < 1e-9) {
    fail("PROP_PARENT_DEGENERATE", `parent world affine is degenerate (det ${det}) at frame ${frame}, the prop has nowhere to sit`);
  }
  return { a: m.d / det, b: -m.b / det, c: -m.c / det, d: m.a / det, e: 0, f: 0 };
}

/**
 * A node's sampled LOCAL state at a frame: the same base + pivot +
 * track + scale-fallback construction sampleScene runs before parent
 * composition, using the evaluator's own sampleTrack, so the parent
 * world affine below is exactly the one the renderer composes.
 */
function localState(scene, node, frame) {
  const state = {
    z: node.z,
    ...flatten(node.box, "box"),
    ...flatten({ ...TRANSFORM_DEFAULTS, ...(node.transform || {}) }, "transform"),
  };
  if (node.transform && typeof node.transform.pivot === "string") {
    const pv = PIVOTS[node.transform.pivot];
    if (pv) {
      if (node.transform.anchorX === undefined) state["transform.anchorX"] = fmt((node.box.w || 0) * pv[0]);
      if (node.transform.anchorY === undefined) state["transform.anchorY"] = fmt((node.box.h || 0) * pv[1]);
    }
  }
  const tracks = (scene.timeline || []).filter((t) => t.node === node.id);
  for (const track of tracks) {
    if (!track.prop.startsWith("transform.")) continue;
    state[track.prop] = sampleTrack(track, frame, false, scene.palette);
  }
  if (!tracks.some((t) => t.prop === "transform.scaleX") && !(node.transform && node.transform.scaleX !== undefined)) {
    state["transform.scaleX"] = state["transform.scale"] ?? 1;
  }
  if (!tracks.some((t) => t.prop === "transform.scaleY") && !(node.transform && node.transform.scaleY !== undefined)) {
    state["transform.scaleY"] = state["transform.scale"] ?? 1;
  }
  return state;
}

/** World affine of a node at a frame, composed up its parent chain. */
function worldAffine(scene, byId, nodeId, frame) {
  const chain = [];
  let cur = byId.get(nodeId);
  while (cur) {
    chain.push(cur);
    cur = cur.parent === null || cur.parent === undefined ? null : byId.get(cur.parent);
  }
  let W = IDENTITY;
  for (const n of chain.reverse()) {
    const st = localState(scene, n, frame);
    const L = [(n.box.x || 0) + (st["transform.x"] || 0), (n.box.y || 0) + (st["transform.y"] || 0)];
    const A = [st["transform.anchorX"] ?? (n.box.w || 0) / 2, st["transform.anchorY"] ?? (n.box.h || 0) / 2];
    const M = effMatrix(
      st["transform.scaleX"] ?? st["transform.scale"] ?? 1,
      st["transform.scaleY"] ?? st["transform.scale"] ?? 1,
      st["transform.rotation"] ?? 0,
    );
    W = matMul(W, affineFrom(L, A, M));
  }
  return W;
}

function normaliseCast(cast) {
  if (!cast) return new Map();
  if (cast instanceof Map) return new Map(cast);
  if (Array.isArray(cast)) {
    const m = new Map();
    for (const c of cast) {
      if (c && typeof c.instanceId === "string" && typeof c.node === "string") m.set(c.instanceId, c.node);
    }
    return m;
  }
  return new Map();
}

function framesByInstance(frames) {
  if (!frames) return new Map();
  const out = new Map();
  for (const [instanceId, states] of Object.entries(frames)) {
    const byFrame = new Map();
    if (Array.isArray(states)) {
      for (const s of states) if (s && Number.isInteger(s.frame)) byFrame.set(s.frame, s);
    }
    out.set(instanceId, byFrame);
  }
  return out;
}

/**
 * @param {{scene: object, report: object, props: object[], frames?: object, cast?: object[]|Map, hideWhenAtRest?: boolean}} input
 * @returns {{scene: object, report: object}}
 * @throws named errors (see header); never silently drops a grasp
 */
export function attachPropsToScene({ scene, report, props, frames, cast, hideWhenAtRest = false }) {
  if (!scene || typeof scene !== "object") fail("PROP_INVALID", "scene must be an hme.scene/1.0 object");
  if (!report || typeof report !== "object") fail("PROP_INVALID", "report must be the compileMotion report object");
  if (!Array.isArray(props)) fail("PROP_INVALID", "props must be an array of hme.prop/1.0 objects");
  if (!scene.meta || !Number.isFinite(scene.meta.duration) || !Number.isFinite(scene.meta.width) || !Number.isFinite(scene.meta.height)) {
    fail("PROP_INVALID", "scene.meta needs numeric duration, width, and height");
  }
  const duration = scene.meta.duration;
  const events = report.contactEvents === undefined ? [] : report.contactEvents;
  if (!Array.isArray(events)) fail("PROP_INVALID", "report.contactEvents must be an array");
  for (const e of events) {
    if (!e || typeof e !== "object" || !Number.isInteger(e.frame) || e.frame < 0 || typeof e.prop !== "string" || e.prop.length === 0) {
      fail("PROP_INVALID", `contact event is malformed: ${JSON.stringify(e)}`);
    }
    if (e.action !== "grasp" && e.action !== "release") {
      fail("CONTACT_UNKNOWN_ACTION", `frame ${e.frame}: action must be grasp or release, got ${JSON.stringify(e.action)}`);
    }
    if (e.frame > duration) fail("CONTACT_FRAME_RANGE", `frame ${e.frame}: contact event is beyond scene duration ${duration}`);
  }

  const newScene = canonicalClone(scene);
  const newReport = canonicalClone(report);
  const byId = new Map(newScene.nodes.map((n) => [n.id, n]));
  const castMap = normaliseCast(cast);
  const framesMap = framesByInstance(frames ?? report.frames);
  const frameRangeOf = (instanceId) => {
    const byFrame = framesMap.get(instanceId);
    if (byFrame && byFrame.size > 0) {
      const fs = [...byFrame.keys()];
      return [Math.min(...fs), Math.max(...fs)];
    }
    if (Number.isInteger(report.framesStart) && Number.isInteger(report.framesEnd)) return [report.framesStart, report.framesEnd];
    return null;
  };

  // Index props by id; a contact event names an id only, so two
  // versions of one id in the props list is ambiguous, not a pick.
  const propsById = new Map();
  for (const p of props) {
    if (!p || typeof p !== "object" || typeof p.id !== "string" || p.id.length === 0) {
      fail("PROP_INVALID", `prop entry is malformed: ${JSON.stringify(p)}`);
    }
    if (!propsById.has(p.id)) propsById.set(p.id, []);
    propsById.get(p.id).push(p);
  }

  const sortedEvents = [...events].sort((a, b) => a.frame - b.frame || (a.action === "grasp" ? -1 : 1));

  // Resolve the instance holding a prop at an event frame. From
  // frames when available (the state at the grasp frame is held for
  // that prop; the state at the frame before a release was held);
  // otherwise the single instance in the report, if there is one.
  const resolveInstance = (event) => {
    if (framesMap.size > 0) {
      const matches = [];
      for (const [instanceId, byFrame] of [...framesMap.entries()].sort(([a], [b]) => (a < b ? -1 : 1))) {
        const at = event.action === "grasp" ? byFrame.get(event.frame) : byFrame.get(event.frame - 1);
        if (at && at.contact && at.contact.propId === event.prop && at.contact.held === true) matches.push(instanceId);
      }
      if (matches.length === 1) return matches[0];
      if (matches.length === 0) {
        fail("CONTACT_NO_INSTANCE", `frame ${event.frame}: no compiled frame shows any instance holding prop "${event.prop}" at the ${event.action}`);
      }
      fail("CONTACT_AMBIGUOUS_INSTANCE", `frame ${event.frame}: instances ${matches.join(", ")} all hold prop "${event.prop}" at the ${event.action}`);
    }
    const instances = Array.isArray(report.instances) ? report.instances : [];
    if (instances.length === 1) return instances[0];
    fail("CONTACT_AMBIGUOUS_INSTANCE", `frame ${event.frame}: cannot tell which instance holds prop "${event.prop}" at the ${event.action} (no frames supplied, ${instances.length} instances in the report)`);
  };

  const resolveCharacterNode = (instanceId, frame) => {
    if (castMap.has(instanceId)) {
      const nodeId = castMap.get(instanceId);
      if (!byId.has(nodeId)) fail("CONTACT_NO_CHARACTER_NODE", `frame ${frame}: cast maps instance "${instanceId}" to node "${nodeId}", which is not in the scene`);
      return { nodeId, resolution: "cast" };
    }
    const instances = Array.isArray(report.instances) ? report.instances : [];
    const rigged = newScene.nodes.filter((n) => n.rig !== undefined);
    if (instances.length === 1 && rigged.length === 1) return { nodeId: rigged[0].id, resolution: "single-rig-node" };
    fail(
      "CONTACT_NO_CHARACTER_NODE",
      `frame ${frame}: cannot tell which scene node instance "${instanceId}" drives (no cast supplied, ${instances.length} instances, ${rigged.length} rigged nodes); pass cast: [{instanceId, node}]`,
    );
  };

  // Group events into (prop, instance) pairs, pairing grasps with
  // their releases in frame order.
  const groups = new Map(); // "propId\0instanceId" -> {propId, instanceId, events: []}
  for (const e of sortedEvents) {
    const instanceId = resolveInstance(e);
    const key = `${e.prop}\0${instanceId}`;
    if (!groups.has(key)) groups.set(key, { propId: e.prop, instanceId, events: [] });
    groups.get(key).events.push(e);
  }

  const outNodes = [];
  const skipped = [];
  for (const p of props) {
    const hasEvents = [...groups.values()].some((g) => g.propId === p.id);
    if (!hasEvents) skipped.push({ propId: p.id, reason: "no-contact-events" });
  }
  skipped.sort((a, b) => (a.propId < b.propId ? -1 : 1));

  for (const group of [...groups.values()].sort((a, b) => (`${a.propId}\0${a.instanceId}` < `${b.propId}\0${b.instanceId}` ? -1 : 1))) {
    const { propId, instanceId } = group;
    const versions = propsById.get(propId);
    if (!versions || versions.length === 0) {
      fail("PROP_UNKNOWN", `frame ${group.events[0].frame}: contact event names prop "${propId}", which is not in props`);
    }
    if (versions.length > 1) {
      fail(
        "PROP_VERSION_AMBIGUOUS",
        `frame ${group.events[0].frame}: prop "${propId}" has ${versions.length} versions in props (${versions.map((v) => v.version).join(", ")}); a contact event names an id only, so pass exactly one version`,
      );
    }
    const prop = versions[0];
    const firstFrame = group.events[0].frame;
    if (prop.graspable !== true) {
      fail("PROP_NOT_GRASPABLE", `frame ${firstFrame}: prop "${propId}@${prop.version}" has graspable false, it cannot be held`);
    }
    if (!prop.size || !isFiniteNum(prop.size.w) || !isFiniteNum(prop.size.h) || !(prop.size.w > 0) || !(prop.size.h > 0) || prop.size.w > 1 || prop.size.h > 1) {
      fail("PROP_INVALID", `frame ${firstFrame}: prop "${propId}@${prop.version}" size must be {w, h} fractions of the frame in (0, 1], got ${JSON.stringify(prop.size)}`);
    }
    if (!prop.attachPoints || !isPoint(prop.attachPoints.hand) || !isPoint(prop.attachPoints.ground)) {
      fail("PROP_NO_ATTACH_POINT", `frame ${firstFrame}: graspable prop "${propId}@${prop.version}" must define attachPoints.hand and attachPoints.ground in 0-1 coords`);
    }
    for (const side of ["hand", "ground"]) {
      const a = prop.attachPoints[side];
      if (a.x < 0 || a.x > 1 || a.y < 0 || a.y > 1) {
        fail("PROP_INVALID", `frame ${firstFrame}: prop "${propId}@${prop.version}" attachPoints.${side} must be in 0-1 coords, got ${JSON.stringify(a)}`);
      }
    }
    if (!prop.asset || typeof prop.asset.uri !== "string" || prop.asset.uri.length === 0) {
      fail("PROP_INVALID", `frame ${firstFrame}: prop "${propId}@${prop.version}" needs asset.uri`);
    }

    const { nodeId: charNode, resolution } = resolveCharacterNode(instanceId, firstFrame);
    const handNodeId = `${charNode}-arm-right`;
    const parentKind = byId.has(handNodeId) ? "hand" : "character";
    const parentId = parentKind === "hand" ? handNodeId : charNode;
    const parentNode = byId.get(parentId);

    // Pair grasps with releases.
    const windows = [];
    let open = null;
    for (const e of group.events) {
      if (e.action === "grasp") {
        if (open) {
          fail("GRASP_BEFORE_RELEASE", `frame ${e.frame}: prop "${propId}" is grasped again before the grasp at frame ${open.graspFrame} was released (instance "${instanceId}")`);
        }
        if (!isPoint(e.attach)) {
          fail("CONTACT_NO_HAND", `frame ${e.frame}: grasp of prop "${propId}" has no solved hand position (attach is ${JSON.stringify(e.attach)}); the hand cannot be placed`);
        }
        open = { graspFrame: e.frame, graspAttach: { ...e.attach }, releaseFrame: null, releaseAttach: null, unclosed: true };
        windows.push(open);
      } else {
        if (!open) {
          fail("RELEASE_WITHOUT_GRASP", `frame ${e.frame}: prop "${propId}" is released with no grasp open (instance "${instanceId}")`);
        }
        if (e.frame <= open.graspFrame) {
          fail("RELEASE_WITHOUT_GRASP", `frame ${e.frame}: release of prop "${propId}" does not follow its grasp at frame ${open.graspFrame}`);
        }
        open.releaseFrame = e.frame;
        open.unclosed = false;
        open = null;
      }
    }
    const byFrame = framesMap.get(instanceId);
    const heldTracking = byFrame ? "per-frame" : "static-grasp-point";
    // Release rest point: the solved hand at the last held frame.
    for (const w of windows) {
      if (w.releaseFrame === null) continue;
      const at = byFrame ? byFrame.get(w.releaseFrame - 1) : null;
      w.releaseAttach = at && at.contact && isPoint(at.contact.attach) ? { ...at.contact.attach } : { ...w.graspAttach };
    }

    const boxW = r3(prop.size.w * scene.meta.width);
    const boxH = r3(prop.size.h * scene.meta.height);
    const handLocal = { x: r3(prop.attachPoints.hand.x * boxW), y: r3(prop.attachPoints.hand.y * boxH) };
    const groundLocal = { x: r3(prop.attachPoints.ground.x * boxW), y: r3(prop.attachPoints.ground.y * boxH) };
    const anchor = { x: boxW / 2, y: boxH / 2 };
    const nodeId = `prop-${propId}-v${prop.version}-${instanceId}`;
    if (byId.has(nodeId) || newScene.nodes.some((n) => n.id === nodeId)) {
      fail("PROP_NODE_ID_COLLISION", `frame ${firstFrame}: prop node id "${nodeId}" already exists in the scene`);
    }

    const range = frameRangeOf(instanceId) || [Math.min(...group.events.map((e) => e.frame)), Math.max(...group.events.map((e) => e.frame))];
    const F0 = clamp(Math.min(...range), 0, duration);
    const F1 = clamp(Math.max(...range), 0, duration);
    const heldAt = (f) => windows.some((w) => f >= w.graspFrame && (w.releaseFrame === null || f < w.releaseFrame));
    const restPointFor = (f) => {
      // Last closed window is the one just put down; before the
      // first grasp the prop waits where the hand will pick it up.
      let rest = null;
      for (const w of windows) {
        if (w.releaseFrame !== null && f >= w.releaseFrame) rest = w.releaseAttach;
      }
      return rest || { ...windows[0].graspAttach };
    };
    const desiredPoint = (f) => {
      if (heldAt(f)) {
        if (byFrame) {
          const state = byFrame.get(f);
          if (!state || !state.contact || !isPoint(state.contact.attach)) {
            fail("CONTACT_NO_HAND", `frame ${f}: prop "${propId}" is held but the compiled frame has no solved hand position`);
          }
          return { point: { ...state.contact.attach }, local: handLocal, held: true };
        }
        const w = windows.find((w) => f >= w.graspFrame && (w.releaseFrame === null || f < w.releaseFrame));
        return { point: { ...w.graspAttach }, local: handLocal, held: true };
      }
      return { point: restPointFor(f), local: groundLocal, held: false };
    };

    const keysX = [];
    const keysY = [];
    const keysR = [];
    const keysO = [];
    for (let f = F0; f <= F1; f++) {
      const { point: H, local, held } = desiredPoint(f);
      const W = worldAffine(newScene, byId, parentId, f);
      const inv = invertAffine(W, f);
      const q = applyAffine(inv, { x: H.x - W.e, y: H.y - W.f });
      // Counter-rotate the parent's world rotation so the prop's
      // composed world rotation is 0 (evaluator's extraction).
      const cRot = Math.atan2(-W.b, W.d) * DEG;
      const M = effMatrix(1, 1, cRot);
      const rel = { x: local.x - anchor.x, y: local.y - anchor.y };
      const cL = {
        x: q.x - anchor.x - (M.a * rel.x + M.c * rel.y),
        y: q.y - anchor.y - (M.b * rel.x + M.d * rel.y),
      };
      keysX.push({ f, v: r3(cL.x) });
      keysY.push({ f, v: r3(cL.y) });
      keysR.push({ f, v: r3(cRot) });
      if (hideWhenAtRest) keysO.push({ f, v: held ? 1 : 0 });
    }

    const node = {
      id: nodeId,
      type: "image",
      parent: parentId,
      z: (parentNode.z ?? 0) + 1,
      box: { x: 0, y: 0, w: boxW, h: boxH },
      visible: { in: 0, out: duration },
      props: { src: prop.asset.uri, fit: "contain" },
    };
    newScene.nodes.push(node);
    byId.set(nodeId, node);
    newScene.timeline.push({ node: nodeId, prop: "transform.x", keys: keysX });
    newScene.timeline.push({ node: nodeId, prop: "transform.y", keys: keysY });
    newScene.timeline.push({ node: nodeId, prop: "transform.rotation", keys: keysR });
    if (hideWhenAtRest) newScene.timeline.push({ node: nodeId, prop: "transform.opacity", keys: keysO });

    outNodes.push({
      nodeId,
      propId,
      propVersion: prop.version,
      propRef: `${propId}@${prop.version}`,
      instanceId,
      characterNode: charNode,
      parentNode: parentId,
      parentKind,
      nodeResolution: resolution,
      windows: windows.map((w) => ({
        graspFrame: w.graspFrame,
        releaseFrame: w.releaseFrame,
        restBefore: { x: r3(w.graspAttach.x), y: r3(w.graspAttach.y) },
        restAfter: w.releaseFrame === null ? null : { x: r3(w.releaseAttach.x), y: r3(w.releaseAttach.y) },
        unclosed: w.unclosed,
      })),
      heldTracking,
      hideWhenAtRest,
      boxPx: { w: boxW, h: boxH },
      attachPx: { hand: { ...handLocal }, ground: { ...groundLocal } },
      keyFrames: [F0, F1],
    });
  }

  const check = validateScene(newScene);
  if (check.errors.length) {
    throw new Error(
      `attachPropsToScene: generated scene failed validateScene: ${check.errors.map((e) => `${e.code} ${e.path} ${e.message}`).join("; ")}`,
    );
  }
  newReport.propNodes = { version: PROP_NODES_VERSION, nodes: outNodes, skipped };
  return { scene: newScene, report: newReport };
}
