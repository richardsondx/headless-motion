// convert.mjs — read a v1 show character (hme.character/1.0) and
// write the v2 format (hme.character/2.0). Additive only: the v1
// file is never changed, and every lossy step is named in the
// returned report instead of being done silently.
//
// Lossy steps today:
// - EXPRESSION_UNDRAWABLE: a v1 expression the drawing face cannot
//   draw is dropped and named. Since DV-1 (Dec 5, 2026) the face
//   draws 8 expressions including "sad", so Milo and Nia convert
//   with no expression loss; the step remains for any name still
//   outside the drawable set.
// - POSE_PART_REMAPPED: single-chain pose parts are remapped to the
//   right-side chain (upperArm -> upperArmR, and so on).

import { DRAWABLE_EXPRESSIONS } from "./define.mjs";

const POSE_REMAP = Object.freeze({
  torso: "spineUpper",
  head: "head",
  upperArm: "upperArmR",
  forearm: "forearmR",
  upperLeg: "upperLegR",
  lowerLeg: "lowerLegR",
});

function bone(id, length, parent, pivot, minAngleDeg = -90, maxAngleDeg = 90) {
  return { id, length, parent, pivot, minAngleDeg, maxAngleDeg };
}

export function convertCharacter1to2(v1) {
  if (!v1 || v1.schema !== "hme.character/1.0") {
    throw new Error(`CONVERT: expected hme.character/1.0, got ${JSON.stringify(v1?.schema)}`);
  }
  const report = [];
  const byId = Object.fromEntries(v1.rig.bones.map((b) => [b.id, b]));
  const need = (id) => {
    if (!byId[id]) throw new Error(`CONVERT: v1 character "${v1.meta?.id}" is missing bone "${id}"`);
    return byId[id];
  };
  const torso = need("torso"), head = need("head");
  const uA = need("upperArm"), fA = need("forearm"), uL = need("upperLeg"), lL = need("lowerLeg");
  const r3 = (n) => Math.round(n * 1000) / 1000;

  // The single torso splits into pelvis plus a 2-bone spine, keeping
  // the torso total. The neck is new and short; the head keeps its
  // v1 length, so the converted character reads as the same figure.
  const bones = [
    bone("pelvis", r3(torso.length * 0.3), null, torso.pivot, -10, 10),
    bone("spineLower", r3(torso.length * 0.35), "pelvis", { x: 0.5, y: 0.9 }, -10, 10),
    bone("spineUpper", r3(torso.length * 0.35), "spineLower", { x: 0.5, y: 0.9 }, torso.minAngleDeg ?? -10, torso.maxAngleDeg ?? 10),
    bone("neck", 0.04, "spineUpper", { x: 0.5, y: 0.2 }, -20, 20),
    bone("head", head.length, "neck", head.pivot, head.minAngleDeg ?? -30, head.maxAngleDeg ?? 30),
    bone("upperArmL", uA.length, "spineUpper", { x: 0.2, y: 0.3 }, uA.minAngleDeg, uA.maxAngleDeg),
    bone("forearmL", fA.length, "upperArmL", fA.pivot, fA.minAngleDeg, fA.maxAngleDeg),
    bone("upperArmR", uA.length, "spineUpper", { x: 0.8, y: 0.3 }, uA.minAngleDeg, uA.maxAngleDeg),
    bone("forearmR", fA.length, "upperArmR", fA.pivot, fA.minAngleDeg, fA.maxAngleDeg),
    bone("upperLegL", uL.length, "pelvis", { x: 0.4, y: 0.9 }, uL.minAngleDeg, uL.maxAngleDeg),
    bone("lowerLegL", lL.length, "upperLegL", lL.pivot, lL.minAngleDeg, lL.maxAngleDeg),
    bone("upperLegR", uL.length, "pelvis", { x: 0.6, y: 0.9 }, uL.minAngleDeg, uL.maxAngleDeg),
    bone("lowerLegR", lL.length, "upperLegR", lL.pivot, lL.minAngleDeg, lL.maxAngleDeg),
  ];

  const expressions = [];
  for (const e of v1.expressions ?? []) {
    if (DRAWABLE_EXPRESSIONS.includes(e)) expressions.push(e);
    else report.push({ code: "EXPRESSION_UNDRAWABLE", detail: `expression "${e}" dropped: src/draw/face.mjs cannot draw it yet` });
  }
  if (!expressions.includes("neutral")) expressions.unshift("neutral");

  const poses = (v1.poses ?? []).map((p) => ({
    id: p.id,
    states: p.states.map((s) => {
      const part = POSE_REMAP[s.part];
      if (!part) throw new Error(`CONVERT: pose "${p.id}" names unknown v1 part "${s.part}"`);
      if (part !== s.part) report.push({ code: "POSE_PART_REMAPPED", detail: `pose "${p.id}": ${s.part} -> ${part}` });
      return { ...s, part };
    }),
  }));

  const doc = {
    schema: "hme.character/2.0",
    meta: { ...v1.meta },
    colours: { ...(v1.colours ?? {}) },
    costumes: v1.costumes ?? [],
    expressions,
    poses,
    rig: {
      bones,
      views: {
        front: { assetSlot: v1.rig.views?.front?.assetSlot ?? "body-front" },
        threeQuarter: { assetSlot: v1.rig.views?.threeQuarterLeft?.assetSlot ?? "body-front" },
        profile: { assetSlot: v1.rig.views?.profile?.assetSlot ?? "body-front" },
      },
      headTurn: { views: ["front", "three-quarter", "profile"], min: 0, max: 1 },
    },
    anchors: [
      { id: "handL", kind: "hand", side: "left", parent: "forearmL" },
      { id: "handR", kind: "hand", side: "right", parent: "forearmR" },
      { id: "footL", kind: "foot", side: "left", parent: "lowerLegL" },
      { id: "footR", kind: "foot", side: "right", parent: "lowerLegR" },
    ],
  };
  return { doc, report };
}
