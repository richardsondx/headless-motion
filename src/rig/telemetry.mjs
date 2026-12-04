// Rig telemetry export (SV-1, self-verification loop).
//
// At render time the engine writes one telemetry file per render of a
// character format v2 (hme.character/2.0) character. It holds per-frame
// world positions for the joints a walk checker needs: pelvis, hips,
// knees, ankles, heels, toes, shoulders, elbows, wrists, and head,
// plus the ground line and the travel speed.
//
// How the numbers are produced, so they match the rig solver exactly:
//   1. The character is expanded with expandCharacter2 (src/rig/
//      expand.mjs). The expanded scene's transform.rotation track for
//      each bone node IS the rig solver output: the total rotation of
//      that bone at each key frame, rounded to 3 decimals by the
//      solver itself.
//   2. Telemetry samples those tracks at every frame with the scene
//      evaluator's own sampleTrack (linear interpolation, hold at the
//      ends), then runs forward kinematics over the documented rest
//      layout from character2ToRig: a bone's child joint sits at the
//      parent joint plus the rest offset rotated by the parent's
//      total rotation, and a bone's end point is its joint plus its
//      rest direction rotated by its own total rotation, times its
//      length in px. Rest directions: spine, neck, and head point up
//      (0, -1); arms and legs point down (0, 1). All values are
//      rounded to 3 decimals, the solver's rounding, so a telemetry
//      joint at a key frame is the solver's number, not a re-derivation
//      that can drift from it.
//
// Heel and toe: the v2 foot anchor sits at the ankle, so the heel is
// the ankle point stepped back along the foot direction and the toe
// is the ankle stepped forward. The foot direction is the leg
// direction rotated 90 degrees toward +x (the side-view forward of
// the pilot domain in the self-verification design), and the foot
// length is FOOT_LENGTH_OF_LOWER_LEG = 0.4 of the lower leg length:
// heel = ankle - 0.3 * footLength along the foot direction, toe =
// ankle + 0.7 * footLength. This is a stated telemetry convention,
// not a pass bar; SV-3's checker may refine it under its own item.
//
// Travel: an in-place cycle has travelSpeedPxPerFrame 0. A travelling
// render passes its speed and every joint's x advances by
// frame * travelSpeedPxPerFrame, the same for every joint, so slip
// measurements can subtract it back out.
//
// Ground line: the rest layout's box bottom (origin.y + height),
// where the rest pose's ankles land. A caller may override it with
// opts.groundY when the scene places the figure elsewhere.
//
// Refusal: validateTelemetry names every missing or non-finite joint,
// and assertTestable throws NOT_TESTABLE. A render whose telemetry
// file is missing a joint is not testable, never silently passed.
// That is the gate the SV-3 walk checker will call first.
import { writeFileSync } from "node:fs";
import { character2ToRig, expandCharacter2, rotateAbout } from "./expand.mjs";
import { sampleTrack } from "../scene/evaluate.mjs";

export const TELEMETRY_SCHEMA = "hme.telemetry/1.0";
export const FOOT_LENGTH_OF_LOWER_LEG = 0.4;

/** Joints every telemetry frame must carry, in file order. */
export const REQUIRED_JOINTS = Object.freeze([
  "pelvis",
  "hipL", "hipR", "kneeL", "kneeR", "ankleL", "ankleR",
  "heelL", "heelR", "toeL", "toeR",
  "shoulderL", "shoulderR", "elbowL", "elbowR", "wristL", "wristR",
  "head",
]);

const fmt3 = (n) => Number(n.toFixed(3)) + 0;
const pt = (x, y) => ({ x: fmt3(x), y: fmt3(y) });

// Bone id -> telemetry joint name for the bone's proximal joint.
// Bones not listed (spineLower, spineUpper, neck) move the chain but
// are not named telemetry joints; their effect reaches the named
// joints through the forward kinematics.
const JOINT_OF_BONE = Object.freeze({
  pelvis: "pelvis",
  upperLegL: "hipL", upperLegR: "hipR",
  lowerLegL: "kneeL", lowerLegR: "kneeR",
  upperArmL: "shoulderL", upperArmR: "shoulderR",
  forearmL: "elbowL", forearmR: "elbowR",
  head: "head",
});
// Bone id -> telemetry joint name for the bone's distal end.
const END_OF_BONE = Object.freeze({
  lowerLegL: "ankleL", lowerLegR: "ankleR",
  forearmL: "wristL", forearmR: "wristR",
});
const UP_BONES = new Set(["pelvis", "spineLower", "spineUpper", "neck", "head"]);

/**
 * Per-frame total rotation (degrees) for one bone, sampled from the
 * expanded scene's rotation track for that bone's node. A bone with
 * no rotation track holds 0 for every frame.
 */
function rotationsByFrame(expandedScene, boneId, frameCount) {
  const track = expandedScene.timeline.find((t) => t.node === boneId && t.prop === "transform.rotation");
  if (!track) return new Array(frameCount).fill(0);
  return Array.from({ length: frameCount }, (_, f) => sampleTrack(track, f, false, expandedScene.palette));
}

/**
 * Build the telemetry object for one expanded v2 render.
 *
 * @param {any} doc parsed hme.character/2.0 character file
 * @param {any} expandedScene the scene expandCharacter2 returned
 * @param {object} [opts] the same layout opts the expansion used
 *   ({origin, width, height}), plus {frameCount, groundY,
 *   travelSpeedPxPerFrame}. frameCount defaults to the rig duration.
 * @returns {object} telemetry, schema hme.telemetry/1.0
 */
export function buildTelemetry(doc, expandedScene, opts = {}) {
  const rig = character2ToRig(doc, opts);
  const frameCount = opts.frameCount ?? rig.meta.duration;
  const height = opts.height ?? 400;
  const origin = opts.origin ?? { x: 0, y: 0 };
  const groundY = opts.groundY ?? origin.y + height;
  const travelSpeed = opts.travelSpeedPxPerFrame ?? 0;

  const jointRest = new Map(rig.joints.map((j) => [j.part, j.pivot]));
  const boneById = new Map(doc.rig.bones.map((b) => [b.id, b]));
  const lenPx = (id) => boneById.get(id).length * height;
  const rotations = new Map(
    doc.rig.bones.map((b) => [b.id, rotationsByFrame(expandedScene, b.id, frameCount)]),
  );
  // Parent-before-child order is the v2 file's own bone order
  // (validateCharacter2 enforces parents exist; fixtures list them
  // in chain order, and character2ToRig preserves it).
  const order = doc.rig.bones.map((b) => b.id);

  const frames = [];
  for (let f = 0; f < frameCount; f++) {
    const total = new Map(order.map((id) => [id, rotations.get(id)[f]]));
    // Forward kinematics: world joint position per bone.
    const world = new Map();
    for (const id of order) {
      const bone = boneById.get(id);
      if (bone.parent === null) {
        world.set(id, { ...jointRest.get(id) });
        continue;
      }
      const parentWorld = world.get(bone.parent);
      const rest = jointRest.get(id);
      const parentRest = jointRest.get(bone.parent);
      const offset = { x: rest.x - parentRest.x, y: rest.y - parentRest.y };
      const moved = rotateAbout(0, 0, total.get(bone.parent), offset.x, offset.y);
      world.set(id, { x: parentWorld.x + moved.x, y: parentWorld.y + moved.y });
    }
    const endOf = (id) => {
      const dir = UP_BONES.has(id) ? { x: 0, y: -1 } : { x: 0, y: 1 };
      const moved = rotateAbout(0, 0, total.get(id), dir.x, dir.y);
      const w = world.get(id);
      return { x: w.x + moved.x * lenPx(id), y: w.y + moved.y * lenPx(id) };
    };
    const joints = {};
    for (const id of order) {
      if (JOINT_OF_BONE[id]) joints[JOINT_OF_BONE[id]] = pt(world.get(id).x, world.get(id).y);
      if (END_OF_BONE[id]) joints[END_OF_BONE[id]] = pt(endOf(id).x, endOf(id).y);
    }
    // Heel and toe from the ankle, along the foot direction (leg
    // direction rotated 90 degrees toward +x). See the header note.
    for (const side of ["L", "R"]) {
      const legId = `lowerLeg${side}`;
      const ankle = joints[`ankle${side}`];
      const footDir = rotateAbout(0, 0, total.get(legId), 1, 0);
      const footLen = FOOT_LENGTH_OF_LOWER_LEG * lenPx(legId);
      joints[`heel${side}`] = pt(ankle.x - footDir.x * footLen * 0.3, ankle.y - footDir.y * footLen * 0.3);
      joints[`toe${side}`] = pt(ankle.x + footDir.x * footLen * 0.7, ankle.y + footDir.y * footLen * 0.7);
    }
    // Travel: every joint advances together.
    if (travelSpeed !== 0) {
      for (const name of Object.keys(joints)) joints[name] = pt(joints[name].x + travelSpeed * f, joints[name].y);
    }
    // File order is REQUIRED_JOINTS order, so a reader can scan it.
    const ordered = {};
    for (const name of REQUIRED_JOINTS) ordered[name] = joints[name];
    frames.push({ frame: f, joints: ordered });
  }
  return {
    schema: TELEMETRY_SCHEMA,
    characterId: doc.meta.id,
    characterVersion: doc.meta.version,
    fps: rig.meta.fps,
    frameCount,
    groundLineY: fmt3(groundY),
    travelSpeedPxPerFrame: travelSpeed,
    frames,
  };
}

/**
 * Validate a telemetry object. Returns {errors:[{code,path,message}]}.
 * A missing or non-finite joint in any frame is TELEMETRY_MISSING_JOINT.
 */
export function validateTelemetry(telemetry) {
  const errors = [];
  const add = (code, path, message) => errors.push({ code, path, message });
  if (!telemetry || typeof telemetry !== "object" || Array.isArray(telemetry)) {
    add("TELEMETRY_TYPE", "/", "telemetry must be an object");
    return { errors };
  }
  if (telemetry.schema !== TELEMETRY_SCHEMA) {
    add("SCHEMA_VERSION", "/schema", `expected "${TELEMETRY_SCHEMA}", got ${JSON.stringify(telemetry.schema)}`);
  }
  if (!(typeof telemetry.groundLineY === "number" && Number.isFinite(telemetry.groundLineY))) {
    add("TELEMETRY_MISSING_FIELD", "/groundLineY", "groundLineY must be a finite number");
  }
  if (!(typeof telemetry.travelSpeedPxPerFrame === "number" && Number.isFinite(telemetry.travelSpeedPxPerFrame))) {
    add("TELEMETRY_MISSING_FIELD", "/travelSpeedPxPerFrame", "travelSpeedPxPerFrame must be a finite number");
  }
  if (!Array.isArray(telemetry.frames) || telemetry.frames.length === 0) {
    add("TELEMETRY_NO_FRAMES", "/frames", "telemetry must carry at least one frame");
    return { errors };
  }
  telemetry.frames.forEach((frame, i) => {
    for (const name of REQUIRED_JOINTS) {
      const j = frame?.joints?.[name];
      if (!j || !Number.isFinite(j.x) || !Number.isFinite(j.y)) {
        add("TELEMETRY_MISSING_JOINT", `/frames/${i}/joints/${name}`, `frame ${frame?.frame ?? i} is missing joint "${name}": the render is not testable`);
      }
    }
  });
  return { errors };
}

/**
 * The refusal gate: throw NOT_TESTABLE when a telemetry object fails
 * validation. Checkers call this before measuring anything.
 */
export function assertTestable(telemetry) {
  const { errors } = validateTelemetry(telemetry);
  if (errors.length) {
    throw new Error(`NOT_TESTABLE: ${errors.map((e) => `${e.code} ${e.path} ${e.message}`).join("; ")}`);
  }
  return telemetry;
}

/**
 * Expand a v2 character into a scene and build its telemetry in one
 * call, the render-time route. When opts.telemetryPath is set, the
 * telemetry file is written there (one file per render) before this
 * returns; a failed write throws, so a render never reports success
 * with its telemetry silently missing.
 *
 * @returns {{scene:any, summary:any, telemetry:object}}
 */
export function expandCharacter2WithTelemetry(doc, keys, scene, opts = {}) {
  const { scene: expanded, summary } = expandCharacter2(doc, keys, scene, opts);
  const telemetry = buildTelemetry(doc, expanded, opts);
  assertTestable(telemetry);
  if (opts.telemetryPath) {
    writeFileSync(opts.telemetryPath, JSON.stringify(telemetry, null, 2) + "\n");
  }
  return { scene: expanded, summary, telemetry };
}
