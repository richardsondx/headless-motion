// smart-primitive.mjs — Smart Primitives as plain JSON
// (MotionBricks insight 2). An action is target poses placed around
// a prop, in a document an agent can read, write, and check as text.
// Nodes form a transform hierarchy under a root node. Components are
// Target Pose, Interaction Box, or Pivot; a node holds at most one of
// each kind. Sequences list target pose nodes in reach order. One
// document per action. The hop document is the proof this works.
//
// Sources: motionbricks-study.md insight 2 and 10.

import { inbetween } from "./inbetween.mjs";

const SCHEMA = "hme.smart-primitive/1.0";

function fail(msg) {
  throw new Error(`SMART_PRIMITIVE: ${msg}`);
}

export function validateSmartPrimitive(doc) {
  if (!doc || typeof doc !== "object") fail("document must be an object");
  if (doc.schema !== SCHEMA) fail(`schema must be ${SCHEMA}, got ${doc.schema}`);
  if (!doc.id || typeof doc.id !== "string") fail("document needs an id");
  if (!doc.action || typeof doc.action !== "string") fail("document needs an action");
  if (!Array.isArray(doc.nodes) || doc.nodes.length < 1) fail("document needs nodes");
  const nodeIds = new Set();
  for (const n of doc.nodes) {
    if (!n.id || typeof n.id !== "string") fail("each node needs an id");
    if (nodeIds.has(n.id)) fail(`duplicate node id "${n.id}"`);
    nodeIds.add(n.id);
    if (n.parent !== null && n.parent !== undefined && !nodeIds.has(n.parent) && !doc.nodes.some((m) => m.id === n.parent))
      fail(`node "${n.id}" has unknown parent "${n.parent}"`);
  }
  const roots = doc.nodes.filter((n) => n.parent === null || n.parent === undefined);
  if (roots.length !== 1) fail(`document needs exactly one root node, got ${roots.length}`);
  if (!doc.targets || typeof doc.targets !== "object") fail("document needs targets");
  const kinds = new Map();
  for (const c of doc.components ?? []) {
    if (!nodeIds.has(c.node)) fail(`component on unknown node "${c.node}"`);
    if (!["target-pose", "interaction-box", "pivot"].includes(c.kind)) fail(`unknown component kind "${c.kind}"`);
    const key = `${c.node}:${c.kind}`;
    if (kinds.has(key)) fail(`node "${c.node}" holds two "${c.kind}" components; at most one of each kind`);
    kinds.set(key, true);
    if (c.kind === "target-pose" && !doc.targets[c.node]) fail(`target-pose on node "${c.node}" has no pose in targets`);
    if (c.kind === "interaction-box" && (!c.box || typeof c.box.x !== "number" || typeof c.box.y !== "number" || typeof c.box.w !== "number" || typeof c.box.h !== "number"))
      fail(`interaction-box on node "${c.node}" needs a box {x, y, w, h}`);
    if (c.kind === "pivot" && (!c.limits || typeof c.limits.angleDeg !== "number" || typeof c.limits.slidePx !== "number"))
      fail(`pivot on node "${c.node}" needs limits {angleDeg, slidePx}`);
  }
  for (const [name, t] of Object.entries(doc.targets)) {
    if (!t.params || typeof t.params !== "object") fail(`target "${name}" needs params`);
    if (!t.position || typeof t.position.x !== "number" || typeof t.position.y !== "number")
      fail(`target "${name}" needs position {x, y}`);
    for (const foot of ["left", "right"]) {
      const f = t.feet?.[foot];
      if (!f || typeof f.x !== "number" || typeof f.contact !== "number")
        fail(`target "${name}" needs feet.${foot} {x, contact}`);
    }
    if (t.kind === "hop" && (typeof t.apexHeight !== "number" || t.apexHeight <= 0))
      fail(`hop target "${name}" needs apexHeight in px`);
  }
  if (!Array.isArray(doc.sequences) || doc.sequences.length < 1) fail("document needs at least one sequence");
  for (const seq of doc.sequences) {
    if (!seq.id || !Array.isArray(seq.targets)) fail("each sequence needs an id and targets");
    if (seq.targets.length < 1 || seq.targets.length > 4)
      fail(`sequence "${seq.id}" needs 1 to 4 targets, got ${seq.targets.length}`);
    for (const nodeId of seq.targets) {
      if (!nodeIds.has(nodeId)) fail(`sequence "${seq.id}" targets unknown node "${nodeId}"`);
      if (!kinds.has(`${nodeId}:target-pose`)) fail(`sequence "${seq.id}" targets node "${nodeId}", which holds no target-pose component`);
    }
  }
  return { valid: true, id: doc.id, action: doc.action, sequences: doc.sequences.map((s) => s.id), targets: Object.keys(doc.targets).length };
}

// Run one sequence of the primitive through the inbetweener.
// priors is the 4-pose context window (the last four shown poses).
// Returns the inbetween result plus the document id and sequence id.
export function primitiveToInbetween(doc, sequenceId, priors) {
  const checked = validateSmartPrimitive(doc);
  const seq = doc.sequences.find((s) => s.id === sequenceId);
  if (!seq) fail(`no sequence "${sequenceId}" in ${doc.id}; known: ${checked.sequences.join(", ")}`);
  const targets = seq.targets.map((nodeId) => ({ ...doc.targets[nodeId], node: nodeId }));
  const opts = { ...(doc.inbetween ?? {}) };
  const out = inbetween(priors, targets, opts);
  return { ...out, primitive: doc.id, sequence: sequenceId };
}
