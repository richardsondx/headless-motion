// Verb DSL — P1. Schema "hme.directive/1.0": a directive is one
// verb applied to one cast instance over an integer frame window.
// This module only validates; it never writes a scene and never
// samples motion. The compiler owns sampling, the audit owns gates.
//
// Directive shape: { on: instanceId, do: verb, t0, t1, ...params }
// with t0 < t1, both integer frames, t0 >= 0.
//
// Verbs:
//   walkTo {to:{x,y}, gait:"walk"|"run", energy:0..1}
//   gesture {pose:"point"|"wave"|"present"|"shrug"|"up"|"cheer"|"stop"|"hold"|"hips", arm:"left"|"right"|"both"}
//   react {emotion:"laugh"|"cry"|"surprise", intensity:0..1, hold?}
//   face {expression:"neutral"|"happy"|"sad"|"angry"|"scared"|"surprised"|"sleepy"|"proud"|"embarrassed"|"thinking"}
//   look_at {target:{x,y}|instanceId}
//   hop {}
//   turn_around {degrees:180}
//   cam {type:"pan"|"zoom"|"cut", targetBox:{x,y,w,h}}
//   fade_out {}
//   contact {action:"grasp"|"release", prop, propPos:{x,y}}
//   pose {pose:"sit"|"stand"|"idle", hold?}
// `hold` (react, pose) is a frame count the hold window must cover;
// the compiler extends the window when the directive is too short.
//
// Channels (merge/collision model, shared with the compiler):
//   root, bodyLean, arms.left, arms.right, legs, face, head, camera,
//   contact. Two directives writing the same channel in overlapping
//   frames collide, except a gesture arm against locomotion arm-swing
//   (gesture wins that arm only) and overlays (always additive).

import { ARM_POSES } from "../rig/arm-poses.mjs";
import { rigLengthsPx, hipOf, shoulderOf } from "./audit.mjs";

export const DIRECTIVE_SCHEMA = "hme.directive/1.0";

export const VERBS = Object.freeze([
  "walkTo",
  "gesture",
  "react",
  "face",
  "look_at",
  "hop",
  "turn_around",
  "cam",
  "fade_out",
  "contact",
  "pose",
]);

export const GESTURE_POSES = Object.freeze([
  "point",
  "wave",
  "present",
  "shrug",
  "up",
  "cheer",
  "stop",
  "hold",
  "hips",
]);

// The full face.mjs EXPRESSIONS set (item 4, Dec 7, 2026): the
// validator accepts every expression the draw layer can draw.
export const FACE_EXPRESSIONS = Object.freeze(["neutral", "happy", "sad", "angry", "scared", "surprised", "sleepy", "proud", "embarrassed", "thinking"]);
export const REACT_EMOTIONS = Object.freeze(["laugh", "cry", "surprise"]);
export const POSE_NAMES = Object.freeze(["sit", "stand", "idle"]);
export const GAITS = Object.freeze(["walk", "run"]);
export const CAM_TYPES = Object.freeze(["pan", "zoom", "cut"]);
export const CONTACT_ACTIONS = Object.freeze(["grasp", "release"]);

/** Merge channels one directive writes, in compiler priority order. */
export function channelsFor(d) {
  switch (d && d.do) {
    case "walkTo":
      return ["root", "legs", "arms.left", "arms.right", "bodyLean"];
    case "gesture": {
      const arms = d.arm === "both" ? ["arms.left", "arms.right"] : d.arm === "left" ? ["arms.left"] : ["arms.right"];
      // Only the point clip moves the head (a small turn toward the
      // target); the other gestures are arm-only.
      return d.pose === "point" ? [...arms, "head"] : arms;
    }
    case "react":
      return ["face", "bodyLean", "head"];
    case "face":
      return ["face"];
    case "look_at":
      return ["head"];
    case "hop":
      return ["root", "legs", "bodyLean", "arms.left", "arms.right"];
    case "turn_around":
      return ["root", "head"];
    case "cam":
      return ["camera"];
    case "fade_out":
      return ["root"];
    case "contact":
      return ["contact"];
    case "pose":
      return d.pose === "idle"
        ? ["legs", "bodyLean", "head", "arms.left", "arms.right"]
        : ["root", "legs", "bodyLean"];
    default:
      return [];
  }
}

const isInt = (v) => Number.isInteger(v);
const isNum = (v) => typeof v === "number" && Number.isFinite(v);
const isPoint = (v) => v && typeof v === "object" && isNum(v.x) && isNum(v.y);

/** All cast entries in a resolved bundle (any scene), keyed by instanceId. */
export function castEntries(bundle) {
  const out = new Map();
  const scenes = bundle && Array.isArray(bundle.scenes) ? bundle.scenes : [];
  for (const entry of scenes) {
    for (const c of entry.cast || []) {
      if (!out.has(c.instanceId)) out.set(c.instanceId, { cast: c, scene: entry.scene || null, sceneEntry: entry });
    }
  }
  if (Array.isArray(bundle && bundle.cast)) {
    for (const c of bundle.cast) {
      if (!out.has(c.instanceId)) out.set(c.instanceId, { cast: c, scene: null, sceneEntry: null });
    }
  }
  return out;
}

/** Shoulder world position (right hand side) at the cast start pose. */
function startShoulder(castInfo, figureHeightPx) {
  const { cast, scene } = castInfo;
  const H = figureHeightPx;
  const node = scene && Array.isArray(scene.nodes) ? scene.nodes.find((n) => n.id === cast.node) : null;
  const boxH = node && node.box ? node.box.h : H;
  const pos = (cast.state && cast.state.position) || (node && node.box ? { x: node.box.x, y: node.box.y } : { x: 0, y: 0 });
  const L = rigLengthsPx(cast.rig, boxH);
  const hip = hipOf(pos, boxH, L.legLen);
  return { shoulder: shoulderOf(hip, "right", boxH), L, H: boxH };
}

/**
 * Validate directives against a resolved bundle.
 * @param {Array} directives
 * @param {object} bundle resolved bundle from src/show/resolver.mjs
 * @returns {{errors: [{code, path, message}], warnings: [{code, path, message}]}}
 * Codes: UNKNOWN_VERB, UNKNOWN_INSTANCE, BAD_FRAME_RANGE,
 * UNKNOWN_POSE, UNKNOWN_EXPRESSION, UNREACHABLE_TARGET, BAD_PARAM.
 */
export function validateDirectives(directives, bundle) {
  const errors = [];
  const warnings = [];
  const add = (code, path, message) => errors.push({ code, path, message });
  const warn = (code, path, message) => warnings.push({ code, path, message });
  if (!Array.isArray(directives)) {
    add("BAD_PARAM", "/", "directives must be an array");
    return { errors, warnings };
  }
  const casts = castEntries(bundle);
  directives.forEach((d, i) => {
    const at = (key) => `/${i}/${key}`;
    if (!d || typeof d !== "object" || Array.isArray(d)) {
      add("BAD_PARAM", `/${i}`, "directive must be an object");
      return;
    }
    if (typeof d.on !== "string" || d.on.length === 0 || !casts.has(d.on)) {
      add("UNKNOWN_INSTANCE", at("on"), `unknown cast instance ${JSON.stringify(d.on)}`);
    }
    if (typeof d.do !== "string" || !VERBS.includes(d.do)) {
      add("UNKNOWN_VERB", at("do"), `unknown verb ${JSON.stringify(d.do)}`);
      return;
    }
    if (!isInt(d.t0) || !isInt(d.t1) || d.t0 < 0 || d.t0 >= d.t1) {
      add("BAD_FRAME_RANGE", at("t0"), `t0 ${JSON.stringify(d.t0)} and t1 ${JSON.stringify(d.t1)} must be integers with 0 <= t0 < t1`);
    }
    const len = isInt(d.t0) && isInt(d.t1) ? d.t1 - d.t0 + 1 : 0;
    if (d.hold !== undefined && (!isInt(d.hold) || d.hold < 0)) {
      add("BAD_PARAM", at("hold"), `hold ${JSON.stringify(d.hold)} must be a non-negative integer frame count`);
    } else if (d.hold !== undefined && (d.do === "react" || d.do === "pose") && len > 0 && d.hold > len) {
      warn("HOLD_EXCEEDS_WINDOW", at("hold"), `hold ${d.hold} frames exceeds the ${len}-frame window; the compiler extends the window`);
    }
    switch (d.do) {
      case "walkTo": {
        if (!isPoint(d.to)) add("BAD_PARAM", at("to"), "walkTo needs to {x, y} numbers");
        if (d.gait !== undefined && !GAITS.includes(d.gait)) {
          add("UNKNOWN_POSE", at("gait"), `unknown gait ${JSON.stringify(d.gait)}; known: ${GAITS.join(", ")}`);
        }
        if (d.energy !== undefined && (!isNum(d.energy) || d.energy < 0 || d.energy > 1)) {
          add("BAD_PARAM", at("energy"), `energy ${JSON.stringify(d.energy)} must be 0 to 1`);
        }
        if (isPoint(d.to) && casts.has(d.on)) {
          const info = casts.get(d.on);
          const pos = (info.cast.state && info.cast.state.position) || { x: 0, y: 0 };
          if (d.to.x === pos.x && d.to.y === pos.y) {
            warn("ZERO_DISTANCE", at("to"), "walkTo target equals the cast start position; the character stays put");
          }
        }
        break;
      }
      case "gesture": {
        if (!GESTURE_POSES.includes(d.pose)) {
          add("UNKNOWN_POSE", at("pose"), `unknown gesture pose ${JSON.stringify(d.pose)}; known: ${GESTURE_POSES.join(", ")}`);
        } else if (!ARM_POSES[d.pose]) {
          add("UNKNOWN_POSE", at("pose"), `gesture pose "${d.pose}" has no arm target in src/rig/arm-poses.mjs`);
        }
        if (d.arm !== undefined && !["left", "right", "both"].includes(d.arm)) {
          add("BAD_PARAM", at("arm"), `arm ${JSON.stringify(d.arm)} must be left, right, or both`);
        }
        if (d.arm === "both" && d.pose && ARM_POSES[d.pose] && (ARM_POSES[d.pose].targets.left === null || ARM_POSES[d.pose].targets.right === null)) {
          warn("SINGLE_ARM_POSE", at("pose"), `pose "${d.pose}" names one arm; the other arm keeps its current target`);
        }
        break;
      }
      case "react": {
        if (!REACT_EMOTIONS.includes(d.emotion)) {
          add("UNKNOWN_EXPRESSION", at("emotion"), `unknown react emotion ${JSON.stringify(d.emotion)}; known: ${REACT_EMOTIONS.join(", ")}`);
        }
        if (d.intensity !== undefined && (!isNum(d.intensity) || d.intensity < 0 || d.intensity > 1)) {
          add("BAD_PARAM", at("intensity"), `intensity ${JSON.stringify(d.intensity)} must be 0 to 1`);
        }
        break;
      }
      case "face": {
        if (!FACE_EXPRESSIONS.includes(d.expression)) {
          add("UNKNOWN_EXPRESSION", at("expression"), `unknown face expression ${JSON.stringify(d.expression)}; known: ${FACE_EXPRESSIONS.join(", ")}`);
        }
        break;
      }
      case "look_at": {
        if (typeof d.target === "string") {
          if (!casts.has(d.target)) add("UNKNOWN_INSTANCE", at("target"), `look_at target instance ${JSON.stringify(d.target)} is not in the cast`);
        } else if (!isPoint(d.target)) {
          add("BAD_PARAM", at("target"), "look_at needs target {x, y} or a cast instanceId string");
        }
        break;
      }
      case "hop":
        break;
      case "turn_around": {
        if (d.degrees !== undefined && !isNum(d.degrees)) {
          add("BAD_PARAM", at("degrees"), `degrees ${JSON.stringify(d.degrees)} must be a number`);
        }
        break;
      }
      case "cam": {
        if (!CAM_TYPES.includes(d.type)) {
          add("BAD_PARAM", at("type"), `cam type ${JSON.stringify(d.type)} must be pan, zoom, or cut`);
        }
        const b = d.targetBox;
        if (!b || !isNum(b.x) || !isNum(b.y) || !isNum(b.w) || !isNum(b.h) || !(b.w > 0) || !(b.h > 0)) {
          add("BAD_PARAM", at("targetBox"), "cam needs targetBox {x, y, w > 0, h > 0}");
        }
        break;
      }
      case "fade_out":
        break;
      case "contact": {
        if (!CONTACT_ACTIONS.includes(d.action)) {
          add("BAD_PARAM", at("action"), `contact action ${JSON.stringify(d.action)} must be grasp or release`);
        }
        if (typeof d.prop !== "string" || d.prop.length === 0) {
          add("BAD_PARAM", at("prop"), "contact needs a non-empty prop id string");
        }
        if (d.action === "grasp") {
          if (!isPoint(d.propPos)) {
            add("BAD_PARAM", at("propPos"), "contact grasp needs propPos {x, y}");
          } else if (casts.has(d.on)) {
            try {
              const { shoulder, L } = startShoulder(casts.get(d.on), 400);
              const distL = Math.hypot(d.propPos.x - shoulder.x, d.propPos.y - shoulder.y) / L.L;
              if (distL > 1) {
                add("UNREACHABLE_TARGET", at("propPos"), `prop at ${JSON.stringify(d.propPos)} is ${distL.toFixed(3)} L from the right shoulder, beyond 1 L`);
              }
            } catch (err) {
              add("BAD_PARAM", at("on"), `cannot check reach for ${d.on}: ${err.message}`);
            }
          }
        }
        break;
      }
      case "pose": {
        if (!POSE_NAMES.includes(d.pose)) {
          add("UNKNOWN_POSE", at("pose"), `unknown pose ${JSON.stringify(d.pose)}; known: ${POSE_NAMES.join(", ")}`);
        }
        break;
      }
      default:
        break;
    }
  });
  return { errors, warnings };
}
