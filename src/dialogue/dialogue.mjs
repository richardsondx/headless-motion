// dialogue.mjs — P3 dialogue binding: validation + application.
//
// A DialogueBinding ties one viseme track to one cast instance over
// a frame window:
//   {audioId, startFrame, visemeTrackId, instanceId,
//    overrides?: [{frame, viseme?, mood?, open?}]}
// `frame` in an override is an ABSOLUTE frame (same numbering as
// startFrame), not relative to the track.
//
// Application follows the prop-nodes post-processor pattern
// (src/motion/prop-nodes.mjs): inputs are never mutated, the return
// value is a new object, errors are named and carry frame numbers.
// Face and body stay independent: dialogue writes ONLY
// face.mouthShape and face.mouthOpen. face.expression and
// face.eyeClose are left to the face/react directives, and root,
// head, arms, legs, bodyLean and contact are left untouched.
//
// SPEAK VERB — ROUTE CHOSEN: post-compiler (route b).
//   The P1 compiler cannot reserve the face channel for dialogue
//   without a change, so there is no route (a). "speak" is not in
//   VERBS in src/motion/directives.mjs (validateDirectives rejects
//   it with UNKNOWN_VERB), and the compiler has no speak entry in
//   RANKS/APPLY and no "reserve a channel" concept at all:
//   directives apply immediately per frame, they never reserve.
//   Adding a speak verb needs edits to directives.mjs AND
//   compiler.mjs, which this work does not make (new files only).
//   The supported route is therefore: compileMotion first, then
//   applyDialogueToFrames (or the speak() wrapper) as the LAST
//   post-processor. Dialogue runs last so it wins the mouth over
//   any face/react directive in the same window, while keeping
//   that directive's expression and eyeClose. Re-running the
//   compiler after dialogue would drop the mouth: dialogue must
//   stay last. speakDirectiveToBinding() translates a P1-style
//   speak directive {do:"speak", on/instanceId, audioId,
//   visemeTrackId, startFrame, overrides?} into a DialogueBinding;
//   it is a translator only, the compiler never sees the directive.
//
// WHERE BINDINGS LIVE — scene field vs sidecar (be explicit):
//   No hme.scene/1.0 field can carry a full binding without a
//   schema change. scene.audio[] cues take only {file, frame,
//   volume} (no visemeTrackId, no instanceId); scene.events[] take
//   only {id, f, note}; scene.meta has no dialogue slot; both
//   schemas are additionalProperties:false. So attachDialogueToScene
//   records only a START MARKER in the scene (an events entry
//   {id:"dialogue-<instanceId>", f:startFrame, note:"..."}), and
//   the full binding lives in the returned report
//   (report.dialogueBindings[]) AND in the returned sidecar
//   {schema:"hme.dialogue-binding/1.0", bindings:[...]}. Putting
//   the full binding in the scene needs a schema change (a
//   scene.dialogueBindings field, or a dialogue extension to the
//   audioCue def); that change was NOT made here.

import { resolveMouth, sampleAtFrame, sampleMouthAtFrame, VISEMES, MOODS, VISEME_TRACK_SCHEMA } from "./mouth.mjs";

export const DIALOGUE_VERSION = "hme.dialogue-binding/1.0";
export const DIALOGUE_BINDING_SCHEMA = "hme.dialogue-binding/1.0";

const r3 = (n) => Math.round(n * 1000) / 1000 + 0;
const isFiniteNum = (v) => typeof v === "number" && Number.isFinite(v);
const clone = (v) => structuredClone(v);

function fail(code, message) {
  const err = new Error(`dialogue: ${code} ${message}`);
  err.code = code;
  throw err;
}

const nonEmptyString = (v) => typeof v === "string" && v.length > 0;

/** Frames the binding covers: [startFrame, endFrame). endFrame is exclusive. */
export function bindingEndFrame(binding, track) {
  const frames = Math.ceil((track.audioDurationSec ?? 0) * (track.fps ?? 24));
  return binding.startFrame + Math.max(0, frames);
}

/**
 * validateBinding(binding, track, context) -> normalised binding.
 * context is the episode/scene context; every field is optional:
 *   {fps, durationFrames, instanceIds, audioIds}
 * Checks, in order (first failure throws):
 *   binding shape (DIALOGUE_BAD_BINDING); track present and its id
 *   matches binding.visemeTrackId (DIALOGUE_UNKNOWN_TRACK); track
 *   schema tag (DIALOGUE_BAD_TRACK); cue coverage of
 *   [0, audioDurationSec] with no gaps/overlaps (DIALOGUE_TRACK_COVERAGE);
 *   startFrame a non-negative integer (DIALOGUE_BAD_START_FRAME)
 *   and inside the scene when durationFrames is known
 *   (DIALOGUE_START_BEYOND_SCENE); instance known when instanceIds
 *   is given (DIALOGUE_UNKNOWN_INSTANCE); audioId known when
 *   audioIds is given (DIALOGUE_UNKNOWN_AUDIO); fps agreement when
 *   context.fps is given (DIALOGUE_FPS_MISMATCH); every override
 *   frame an integer >= startFrame and < endFrame
 *   (DIALOGUE_OVERRIDE_BAD_FRAME), viseme known
 *   (DIALOGUE_OVERRIDE_UNKNOWN_VISEME), mood known
 *   (DIALOGUE_OVERRIDE_BAD_MOOD), open in 0..1
 *   (DIALOGUE_OVERRIDE_BAD_OPEN).
 * Returns a NEW normalised binding: overrides sorted by frame,
 * plus endFrame (exclusive) and frames (count). Inputs untouched.
 */
export function validateBinding(binding, track, context = {}) {
  if (!binding || typeof binding !== "object") fail("DIALOGUE_BAD_BINDING", "binding must be an object");
  for (const k of ["audioId", "visemeTrackId", "instanceId"]) {
    if (!nonEmptyString(binding[k])) fail("DIALOGUE_BAD_BINDING", `binding.${k} must be a non-empty string, got ${JSON.stringify(binding[k])}`);
  }
  if (!track || typeof track !== "object") {
    fail("DIALOGUE_UNKNOWN_TRACK", `binding names visemeTrackId "${binding.visemeTrackId}" but no track was supplied`);
  }
  if (track.id !== binding.visemeTrackId) {
    fail("DIALOGUE_UNKNOWN_TRACK", `binding names visemeTrackId "${binding.visemeTrackId}" but the supplied track has id ${JSON.stringify(track.id)}`);
  }
  if (track.schema !== VISEME_TRACK_SCHEMA) {
    fail("DIALOGUE_BAD_TRACK", `track "${track.id}" has schema ${JSON.stringify(track.schema)}, expected "${VISEME_TRACK_SCHEMA}"`);
  }
  if (!Array.isArray(track.cues) || track.cues.length === 0) {
    fail("DIALOGUE_TRACK_COVERAGE", `track "${track.id}" has no cues; cues must cover [0, ${track.audioDurationSec}]`);
  }
  if (!isFiniteNum(track.audioDurationSec) || track.audioDurationSec <= 0) {
    fail("DIALOGUE_BAD_TRACK", `track "${track.id}" needs a positive audioDurationSec, got ${JSON.stringify(track.audioDurationSec)}`);
  }
  if (!isFiniteNum(track.fps) || track.fps <= 0) {
    fail("DIALOGUE_BAD_TRACK", `track "${track.id}" needs a positive fps, got ${JSON.stringify(track.fps)}`);
  }
  // Coverage: monotonic, non-overlapping, [0, audioDurationSec].
  const eps = 1e-6;
  let prevEnd = 0;
  for (const cue of track.cues) {
    if (!cue || typeof cue !== "object" || !isFiniteNum(cue.startSec) || !isFiniteNum(cue.endSec) || cue.endSec <= cue.startSec) {
      fail("DIALOGUE_TRACK_COVERAGE", `track "${track.id}" has a malformed cue: ${JSON.stringify(cue)}`);
    }
    if (cue.startSec < prevEnd - eps) {
      fail("DIALOGUE_TRACK_COVERAGE", `track "${track.id}" cues overlap or run backwards at ${cue.startSec}s (previous cue ends ${prevEnd}s)`);
    }
    if (cue.startSec > prevEnd + eps) {
      fail("DIALOGUE_TRACK_COVERAGE", `track "${track.id}" has a gap from ${prevEnd}s to ${cue.startSec}s; cues must cover [0, ${track.audioDurationSec}]`);
    }
    if (!VISEMES.includes(cue.viseme)) {
      fail("DIALOGUE_TRACK_COVERAGE", `track "${track.id}" cue at ${cue.startSec}s names unknown viseme ${JSON.stringify(cue.viseme)}`);
    }
    prevEnd = cue.endSec;
  }
  if (Math.abs(prevEnd - track.audioDurationSec) > 1e-6) {
    fail("DIALOGUE_TRACK_COVERAGE", `track "${track.id}" cues end at ${prevEnd}s but audioDurationSec is ${track.audioDurationSec}s; cues must cover the whole duration`);
  }
  if (!Number.isInteger(binding.startFrame) || binding.startFrame < 0) {
    fail("DIALOGUE_BAD_START_FRAME", `startFrame must be a non-negative integer, got ${JSON.stringify(binding.startFrame)}`);
  }
  const endFrame = bindingEndFrame(binding, track);
  if (Number.isInteger(context.durationFrames) && binding.startFrame >= context.durationFrames) {
    fail("DIALOGUE_START_BEYOND_SCENE", `startFrame ${binding.startFrame} is at or beyond scene duration ${context.durationFrames} frames`);
  }
  if (context.instanceIds) {
    const known = context.instanceIds instanceof Set ? context.instanceIds : new Set(context.instanceIds);
    if (!known.has(binding.instanceId)) {
      fail("DIALOGUE_UNKNOWN_INSTANCE", `instance "${binding.instanceId}" is not in the cast (${[...known].join(", ") || "none"})`);
    }
  }
  if (context.audioIds) {
    const known = context.audioIds instanceof Set ? context.audioIds : new Set(context.audioIds);
    if (!known.has(binding.audioId)) {
      fail("DIALOGUE_UNKNOWN_AUDIO", `audioId "${binding.audioId}" is not a known audio id (${[...known].join(", ") || "none"})`);
    }
  }
  if (context.fps !== undefined && context.fps !== track.fps) {
    fail("DIALOGUE_FPS_MISMATCH", `track fps ${track.fps} does not match scene fps ${context.fps}`);
  }
  const overrides = binding.overrides === undefined ? [] : binding.overrides;
  if (!Array.isArray(overrides)) fail("DIALOGUE_BAD_BINDING", `overrides must be an array, got ${JSON.stringify(overrides)}`);
  const seen = new Set();
  const clean = overrides.map((o, i) => {
    if (!o || typeof o !== "object") fail("DIALOGUE_BAD_BINDING", `override ${i} must be an object, got ${JSON.stringify(o)}`);
    if (!Number.isInteger(o.frame)) fail("DIALOGUE_OVERRIDE_BAD_FRAME", `override ${i} frame must be an integer, got ${JSON.stringify(o.frame)}`);
    if (o.frame < binding.startFrame || o.frame >= endFrame) {
      fail("DIALOGUE_OVERRIDE_BAD_FRAME", `override frame ${o.frame} is outside the binding window [${binding.startFrame}, ${endFrame})`);
    }
    if (seen.has(o.frame)) fail("DIALOGUE_OVERRIDE_BAD_FRAME", `two overrides name frame ${o.frame}; one override per frame`);
    seen.add(o.frame);
    if (o.viseme !== undefined && !VISEMES.includes(o.viseme)) {
      fail("DIALOGUE_OVERRIDE_UNKNOWN_VISEME", `override at frame ${o.frame} names unknown viseme ${JSON.stringify(o.viseme)}; known: ${VISEMES.join(", ")}`);
    }
    if (o.mood !== undefined && !MOODS.includes(o.mood)) {
      fail("DIALOGUE_OVERRIDE_BAD_MOOD", `override at frame ${o.frame} names unknown mood ${JSON.stringify(o.mood)}; known: ${MOODS.join(", ")}`);
    }
    if (o.open !== undefined && (!isFiniteNum(o.open) || o.open < 0 || o.open > 1)) {
      fail("DIALOGUE_OVERRIDE_BAD_OPEN", `override at frame ${o.frame} has open ${JSON.stringify(o.open)}; open must be 0..1`);
    }
    if (o.viseme === undefined && o.mood === undefined && o.open === undefined) {
      fail("DIALOGUE_BAD_BINDING", `override at frame ${o.frame} sets nothing (needs viseme, mood, or open)`);
    }
    const out = { frame: o.frame };
    if (o.viseme !== undefined) out.viseme = o.viseme;
    if (o.mood !== undefined) out.mood = o.mood;
    if (o.open !== undefined) out.open = o.open;
    return out;
  });
  clean.sort((a, b) => a.frame - b.frame);
  return {
    audioId: binding.audioId,
    startFrame: binding.startFrame,
    visemeTrackId: binding.visemeTrackId,
    instanceId: binding.instanceId,
    overrides: clean,
    endFrame,
    frames: endFrame - binding.startFrame,
  };
}

/**
 * applyDialogueToFrames(frames, binding, track, character, opts) -> NEW frames.
 * frames is either the compiler's frames map {instanceId: [state]}
 * or one instance's [state] array; the return has the same shape.
 * character is a character object (or visemes[] array, or null) for
 * resolveMouth. opts: {fps} (defaults to track.fps).
 *
 * Per frame in [startFrame, endFrame): sample the track at relative
 * frame (frame - startFrame) with t = (relativeFrame + 0.5) / fps,
 * resolve the mouth, write face.mouthShape / face.mouthOpen only.
 * An override at that frame wins over the track: a viseme/mood
 * override re-resolves the mouth (mood from the override, else the
 * cue's mood); an open override sets mouthOpen directly, keeping
 * the track's mouthShape. Frames outside the window are cloned
 * unchanged. Input frames are never mutated.
 *
 * Rounding guard (min hold 2 frames): after sampling, any isolated
 * single-frame mouth run inside the window — one frame whose
 * (mouthShape, mouthOpen) differs from BOTH neighbours while the
 * neighbours agree — is collapsed to the previous frame's mouth.
 * This only removes 1-frame blips a cue boundary or a sub-frame
 * cue can produce through centre-sampling; it never merges real
 * runs. Debounce of the cues themselves stays the aligner's job.
 */
export function applyDialogueToFrames(frames, binding, track, character, opts = {}) {
  const valid = validateBinding(binding, track, opts.context ?? {});
  const fps = opts.fps ?? track.fps;
  const byInstance = Array.isArray(frames) ? null : frames;
  if (byInstance !== null && (typeof frames !== "object" || frames === null)) {
    fail("DIALOGUE_BAD_FRAMES", "frames must be a {instanceId: [state]} map or a [state] array");
  }
  const states = byInstance ? frames[valid.instanceId] : frames;
  if (!Array.isArray(states)) {
    fail("DIALOGUE_UNKNOWN_INSTANCE", `no frames for instance "${valid.instanceId}" (frames has ${byInstance ? Object.keys(byInstance).join(", ") || "no instances" : "no states"})`);
  }
  const overrideByFrame = new Map(valid.overrides.map((o) => [o.frame, o]));
  const newStates = clone(states);
  // Index of window states, for the rounding guard's neighbour lookups.
  const windowIdx = [];
  for (let i = 0; i < newStates.length; i++) {
    const s = newStates[i];
    if (!s || !Number.isInteger(s.frame)) continue;
    if (s.frame < valid.startFrame || s.frame >= valid.endFrame) continue;
    if (!s.face || typeof s.face !== "object") {
      fail("DIALOGUE_NO_FACE_CHANNEL", `frame ${s.frame}: state for instance "${valid.instanceId}" has no face channel to write the mouth into`);
    }
    const rel = s.frame - valid.startFrame;
    const cue = sampleAtFrame(track, rel, fps);
    let mouth = sampleMouthAtFrame(track, rel, fps, character);
    const ov = overrideByFrame.get(s.frame);
    if (ov) {
      if (ov.viseme !== undefined || ov.mood !== undefined) {
        mouth = resolveMouth(ov.viseme ?? cue.viseme, ov.mood ?? cue.mood ?? "neutral", character);
      }
      if (ov.open !== undefined) mouth = { ...mouth, mouthOpen: r3(ov.open) };
    }
    s.face = { ...s.face, mouthShape: mouth.mouthShape, mouthOpen: mouth.mouthOpen };
    windowIdx.push(i);
  }
  // Rounding guard: collapse isolated 1-frame mouth runs.
  const mouthOf = (i) => {
    const f = newStates[i].face;
    return `${f.mouthShape}:${f.mouthOpen}`;
  };
  for (let k = 1; k < windowIdx.length - 1; k++) {
    const i = windowIdx[k];
    const prev = windowIdx[k - 1];
    const next = windowIdx[k + 1];
    if (newStates[i].frame !== newStates[prev].frame + 1) continue;
    if (newStates[next].frame !== newStates[i].frame + 1) continue;
    if (mouthOf(i) !== mouthOf(prev) && mouthOf(i) !== mouthOf(next) && mouthOf(prev) === mouthOf(next)) {
      newStates[i].face = { ...newStates[i].face, mouthShape: newStates[prev].face.mouthShape, mouthOpen: newStates[prev].face.mouthOpen };
    }
  }
  if (byInstance) {
    const out = { ...clone(frames), [valid.instanceId]: newStates };
    return out;
  }
  return newStates;
}

/**
 * attachDialogueToScene(scene, binding, opts) -> {scene, report, sidecar}.
 * Records the binding WITHOUT editing any schema. The scene (a NEW
 * object; the input is untouched) gains only a start-marker event
 * {id:"dialogue-<instanceId>", f:startFrame, note:"..."} in
 * scene.events, which is schema-valid. The full binding goes in
 * report.dialogueBindings[] (opts.report is cloned in when given,
 * else a fresh report is built) and in the sidecar
 * {schema:"hme.dialogue-binding/1.0", bindings:[...]}.
 * opts.track + opts.context validate the binding first when a track
 * is supplied; without a track the binding is recorded as given.
 * A scene that already carries a dialogue marker for this instance
 * throws DIALOGUE_DUPLICATE (two bindings for one instance in one
 * scene is ambiguous, never silently merged).
 */
export function attachDialogueToScene(scene, binding, opts = {}) {
  if (!scene || typeof scene !== "object" || !Array.isArray(scene.events)) {
    fail("DIALOGUE_BAD_SCENE", "scene must be an hme.scene/1.0 object with an events array");
  }
  const valid = opts.track ? validateBinding(binding, opts.track, opts.context ?? {}) : clone(binding);
  if (!nonEmptyString(valid.audioId) || !nonEmptyString(valid.visemeTrackId) || !nonEmptyString(valid.instanceId) || !Number.isInteger(valid.startFrame)) {
    fail("DIALOGUE_BAD_BINDING", `binding needs audioId, visemeTrackId, instanceId and integer startFrame, got ${JSON.stringify(binding)}`);
  }
  const markerId = `dialogue-${valid.instanceId}`;
  if (scene.events.some((e) => e && e.id === markerId)) {
    fail("DIALOGUE_DUPLICATE", `scene already has a dialogue marker "${markerId}" for instance "${valid.instanceId}"`);
  }
  const newScene = clone(scene);
  newScene.events = [
    ...newScene.events,
    { id: markerId, f: valid.startFrame, note: `dialogue audioId "${valid.audioId}" visemeTrackId "${valid.visemeTrackId}" instance "${valid.instanceId}"` },
  ];
  const report = opts.report ? clone(opts.report) : {};
  report.dialogueBindings = [...(Array.isArray(report.dialogueBindings) ? report.dialogueBindings : []), clone(valid)];
  const sidecar = { schema: DIALOGUE_BINDING_SCHEMA, version: DIALOGUE_VERSION, bindings: [clone(valid)] };
  return { scene: newScene, report, sidecar };
}

// ---- the "speak" verb (post-compiler route; see the header note) ----

export const SPEAK_ROUTE = Object.freeze({
  route: "post-compiler",
  reason:
    "speak is not a P1 verb: directives.mjs VERBS has no speak (validateDirectives rejects it UNKNOWN_VERB), the compiler has no speak entry in RANKS/APPLY, and no directive reserves a channel. Adding it needs edits to directives.mjs and compiler.mjs. The supported route is compileMotion first, then applyDialogueToFrames (or speak()) last.",
  supported: "compileMotion, then applyDialogueToFrames / speak() as the last post-processor; dialogue owns face.mouthShape/mouthOpen only, face/react directives keep expression and eyeClose",
});

/**
 * speakDirectiveToBinding(directive) -> DialogueBinding.
 * Translates a P1-style speak directive into a binding. Accepts the
 * instance as `on` (directive style) or `instanceId`. Throws
 * DIALOGUE_BAD_BINDING when do is not "speak" or a required field
 * is missing. The compiler never sees this directive; the caller
 * passes the returned binding to validateBinding /
 * applyDialogueToFrames with the viseme track.
 */
export function speakDirectiveToBinding(directive) {
  if (!directive || typeof directive !== "object" || directive.do !== "speak") {
    fail("DIALOGUE_BAD_BINDING", `speak directive must be an object with do "speak", got ${JSON.stringify(directive)}`);
  }
  const instanceId = directive.instanceId ?? directive.on;
  if (!nonEmptyString(directive.audioId) || !nonEmptyString(directive.visemeTrackId) || !nonEmptyString(instanceId) || !Number.isInteger(directive.startFrame) || directive.startFrame < 0) {
    fail("DIALOGUE_BAD_BINDING", `speak directive needs audioId, visemeTrackId, instanceId/on and non-negative integer startFrame, got ${JSON.stringify(directive)}`);
  }
  const binding = {
    audioId: directive.audioId,
    startFrame: directive.startFrame,
    visemeTrackId: directive.visemeTrackId,
    instanceId,
  };
  if (directive.overrides !== undefined) binding.overrides = directive.overrides;
  return binding;
}

/**
 * speak(frames, directive, track, character, opts) -> {frames, binding}.
 * One call for the P1 director: translate the speak directive,
 * validate it against the track, apply it to the compiled frames.
 * Returns the NEW frames plus the validated binding. opts are the
 * applyDialogueToFrames opts ({fps, context}).
 */
export function speak(frames, directive, track, character, opts = {}) {
  const binding = speakDirectiveToBinding(directive);
  const valid = validateBinding(binding, track, opts.context ?? {});
  const out = applyDialogueToFrames(frames, valid, track, character, opts);
  return { frames: out, binding: valid };
}
