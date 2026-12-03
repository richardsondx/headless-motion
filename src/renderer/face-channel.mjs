// face-channel.mjs — the single face channel (U3 merge R17).
//
// Merged 2026-11-20 (handover draw-easier U4): the channel builder that
// lived in src/dialogue/face-channel.mjs (#82) now lives here (#57),
// which owns both build and render. #82 is deleted; its only in-src
// importers (src/renderer/compile.mjs, this file) were repointed here
// before the deletion, and the three test/proof importers were
// repointed too. #80 dialogue/mouth.mjs survives as the sole
// viseme->mouth table (R16); this module imports it, it is never
// invoked directly by an agent.
//
// The renderer never draws motion-compiler frames directly (P4 gap
// note), so this module is the draw path that does: given an
// hme.face-channel/1.0 object (built by buildFaceChannel below
// from dialogue bindings + viseme tracks), it resolves the mouth for
// one (instanceId, frame) and draws the face for that frame with
// face() + faceSVG from src/draw/face.mjs.
//
//   mouthForFrame(channel, instanceId, frame) -> {mouthShape,
//     mouthOpen, viseme, speaking} | null. Null is the fallback
//     signal: no channel, unknown instance, frame outside the scene,
//     or a frame outside every speaking window. A channel entry whose
//     mouthShape/mouthOpen is malformed (non-finite open, unknown
//     shape) also yields null — a bad channel entry draws the
//     expression mouth, never NaN pixels.
//   drawFaceAtFrame({channel, instanceId, frame, head, view,
//     expression, palette}) -> {face, svg, mouthShape, mouthOpen,
//     viseme, speaking}. face is the face() result with the channel
//     mouth as its mouth override (or the expression mouth when the
//     mouth is null); svg is the faceSVG string when a palette is
//     given, else null. The expression, eyes, brows, and whiskers
//     always come from face(); only the mouth is dialogue-driven.
//   faceChannelScriptTag(channel) -> the <script> tag compileScene
//     embeds so the channel reaches the compiled page as
//     window.__hmeFaceChannel.
//
// Sampling is the channel's, not this module's: the channel already
// sampled at (frame + 0.5) / fps and already collapsed isolated
// 1-frame runs, so this path cannot reintroduce strobing by
// re-sampling. Pure Node, no browser, no Date, no Math.random.

import { face, faceSVG, MOUTH_SHAPES } from "../draw/face.mjs";
import { resolveMouth, sampleAtFrame, sampleMouthAtFrame } from "../dialogue/mouth.mjs";
import { validateBinding } from "../dialogue/dialogue.mjs";

export const FACE_CHANNEL_VERSION = "hme.face-channel/1.0";
export const FACE_CHANNEL_SCHEMA = "hme.face-channel/1.0";

const r3 = (n) => Math.round(n * 1000) / 1000 + 0;

function fail(code, message) {
  const err = new Error(`face-channel: ${code} ${message}`);
  err.code = code;
  throw err;
}

/** Look a track up by id from an array, a Map, or a plain object. */
export function trackById(tracks, visemeTrackId) {
  if (!tracks) return null;
  if (tracks instanceof Map) return tracks.get(visemeTrackId) ?? null;
  if (Array.isArray(tracks)) return tracks.find((t) => t && t.id === visemeTrackId) ?? null;
  if (typeof tracks === "object") return tracks[visemeTrackId] ?? null;
  return null;
}

function checkFpsAndDuration(fps, durationFrames) {
  if (!Number.isFinite(fps) || fps <= 0) {
    fail("FACE_CHANNEL_BAD_FPS", `fps must be a positive number, got ${JSON.stringify(fps)}`);
  }
  if (!Number.isInteger(durationFrames) || durationFrames <= 0) {
    fail("FACE_CHANNEL_BAD_DURATION", `durationFrames must be a positive integer, got ${JSON.stringify(durationFrames)}`);
  }
}

/**
 * buildFaceChannel({bindings, tracks, fps, durationFrames, characters})
 *   -> {schema, version, fps, durationFrames, bindings, instances}.
 * bindings: DialogueBinding[] (each {audioId, startFrame,
 *   visemeTrackId, instanceId, overrides?}). tracks: viseme tracks
 *   by id (array, Map, or object). characters: optional
 *   {instanceId: character | visemes[] | null} for resolveMouth.
 * instances[instanceId] = {bindings: [validated binding summaries],
 *   frames: [{frame, speaking, viseme, mouthShape, mouthOpen}]
 *   x durationFrames}. Frames outside every window carry
 *   speaking:false, viseme:"X", mouthShape:null, mouthOpen:null.
 * Inputs are never mutated; the return is a new object.
 */
export function buildFaceChannel({ bindings, tracks, fps, durationFrames, characters = {} } = {}) {
  if (!Array.isArray(bindings)) {
    fail("FACE_CHANNEL_BAD_BINDINGS", `bindings must be an array, got ${JSON.stringify(bindings)}`);
  }
  checkFpsAndDuration(fps, durationFrames);
  const validated = [];
  for (const binding of bindings) {
    const track = trackById(tracks, binding && binding.visemeTrackId);
    if (!track) {
      fail("DIALOGUE_UNKNOWN_TRACK", `binding names visemeTrackId ${JSON.stringify(binding && binding.visemeTrackId)} but no such track was supplied`);
    }
    validated.push(validateBinding(binding, track, { fps, durationFrames }));
  }
  // One mouth per instance per frame: overlapping windows for one
  // instance are ambiguous and never silently merged.
  const byInstance = new Map();
  for (const valid of validated) {
    const list = byInstance.get(valid.instanceId) ?? [];
    for (const other of list) {
      if (valid.startFrame < other.endFrame && other.startFrame < valid.endFrame) {
        fail("FACE_CHANNEL_OVERLAP", `instance "${valid.instanceId}" has overlapping dialogue windows [${valid.startFrame}, ${valid.endFrame}) and [${other.startFrame}, ${other.endFrame})`);
      }
    }
    list.push(valid);
    byInstance.set(valid.instanceId, list);
  }

  const instances = {};
  for (const [instanceId, windows] of [...byInstance.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    const frames = [];
    for (let f = 0; f < durationFrames; f++) {
      frames.push({ frame: f, speaking: false, viseme: "X", mouthShape: null, mouthOpen: null });
    }
    const character = characters ? characters[instanceId] ?? null : null;
    for (const valid of [...windows].sort((a, b) => a.startFrame - b.startFrame)) {
      const track = trackById(tracks, valid.visemeTrackId);
      const overrideByFrame = new Map(valid.overrides.map((o) => [o.frame, o]));
      const windowFrames = [];
      for (let f = valid.startFrame; f < valid.endFrame && f < durationFrames; f++) {
        const rel = f - valid.startFrame;
        const cue = sampleAtFrame(track, rel, fps);
        let mouth = sampleMouthAtFrame(track, rel, fps, character);
        const ov = overrideByFrame.get(f);
        if (ov) {
          if (ov.viseme !== undefined || ov.mood !== undefined) {
            mouth = resolveMouth(ov.viseme ?? cue.viseme, ov.mood ?? cue.mood ?? "neutral", character);
          }
          if (ov.open !== undefined) mouth = { ...mouth, mouthOpen: r3(ov.open) };
        }
        frames[f] = { frame: f, speaking: true, viseme: cue.viseme, mouthShape: mouth.mouthShape, mouthOpen: mouth.mouthOpen };
        windowFrames.push(f);
      }
      // Rounding guard (min hold 2 frames): collapse isolated
      // 1-frame mouth runs inside this window, same rule as
      // applyDialogueToFrames in dialogue.mjs.
      const mouthOf = (f) => `${frames[f].mouthShape}:${frames[f].mouthOpen}`;
      for (let k = 1; k < windowFrames.length - 1; k++) {
        const f = windowFrames[k];
        const prev = windowFrames[k - 1];
        const next = windowFrames[k + 1];
        if (f !== prev + 1 || next !== f + 1) continue;
        if (mouthOf(f) !== mouthOf(prev) && mouthOf(f) !== mouthOf(next) && mouthOf(prev) === mouthOf(next)) {
          frames[f] = { ...frames[f], mouthShape: frames[prev].mouthShape, mouthOpen: frames[prev].mouthOpen };
        }
      }
    }
    instances[instanceId] = {
      bindings: windows.map((w) => ({ audioId: w.audioId, startFrame: w.startFrame, visemeTrackId: w.visemeTrackId, instanceId: w.instanceId, endFrame: w.endFrame, frames: w.frames })),
      frames,
    };
  }

  return {
    schema: FACE_CHANNEL_SCHEMA,
    version: FACE_CHANNEL_VERSION,
    fps,
    durationFrames,
    bindings: validated.map((v) => ({ ...v })),
    instances,
  };
}

/**
 * buildFaceChannelForScene(scene, bindings, tracks, characters) ->
 * the same channel, with fps/duration read from scene.meta
 * (scene.meta.fps, scene.meta.duration). The scene itself is not
 * modified and no scene field carries the channel.
 */
export function buildFaceChannelForScene(scene, bindings, tracks, characters = {}) {
  if (!scene || typeof scene !== "object" || !scene.meta || typeof scene.meta !== "object") {
    fail("FACE_CHANNEL_BAD_SCENE", "scene must be an hme.scene/1.0 object with a meta block");
  }
  return buildFaceChannel({ bindings, tracks, fps: scene.meta.fps, durationFrames: scene.meta.duration, characters });
}

/**
 * mouthAtFrame(channel, instanceId, frame) -> the channel entry for
 * that frame (a copy), or null when the instance has no channel or
 * the frame is outside [0, durationFrames). Outside a speaking
 * window the entry is returned with speaking:false and
 * mouthShape/mouthOpen null — the fallback signal, not a missing
 * entry. A malformed channel (not an object, wrong schema) throws
 * FACE_CHANNEL_BAD_CHANNEL; a non-integer frame throws
 * FACE_CHANNEL_BAD_FRAME. Never returns undefined or NaN.
 */
export function mouthAtFrame(channel, instanceId, frame) {
  if (!channel || typeof channel !== "object" || channel.schema !== FACE_CHANNEL_SCHEMA || typeof channel.instances !== "object" || channel.instances === null) {
    fail("FACE_CHANNEL_BAD_CHANNEL", "channel must be an hme.face-channel/1.0 object built by buildFaceChannel");
  }
  if (!Number.isInteger(frame) || frame < 0) {
    fail("FACE_CHANNEL_BAD_FRAME", `frame must be a non-negative integer, got ${JSON.stringify(frame)}`);
  }
  const inst = channel.instances[instanceId];
  if (!inst || !Array.isArray(inst.frames)) return null;
  if (frame >= channel.durationFrames || frame >= inst.frames.length) return null;
  const entry = inst.frames[frame];
  if (!entry || entry.frame !== frame) return null;
  return { ...entry };
}


export const RENDERER_FACE_CHANNEL_VERSION = FACE_CHANNEL_SCHEMA;

/**
 * mouthForFrame(channel, instanceId, frame) -> the mouth override to
 * draw for this frame, or null to draw the expression's mouth.
 * channel may be null/undefined (no dialogue in this scene) -> null.
 * A malformed channel throws (mouthAtFrame's FACE_CHANNEL_BAD_CHANNEL
 * / FACE_CHANNEL_BAD_FRAME): a broken channel must fail loudly, not
 * silently fall back and hide the break.
 */
export function mouthForFrame(channel, instanceId, frame) {
  if (channel === null || channel === undefined) return null;
  const entry = mouthAtFrame(channel, instanceId, frame);
  if (!entry || !entry.speaking) return null;
  if (typeof entry.mouthShape !== "string" || !MOUTH_SHAPES.includes(entry.mouthShape)) return null;
  if (typeof entry.mouthOpen !== "number" || !Number.isFinite(entry.mouthOpen) || entry.mouthOpen < 0 || entry.mouthOpen > 1) return null;
  return { mouthShape: entry.mouthShape, mouthOpen: entry.mouthOpen, viseme: entry.viseme, speaking: true };
}

/**
 * drawFaceAtFrame({channel, instanceId, frame, head, view,
 * expression, palette}) -> {face, svg, mouthShape, mouthOpen,
 * viseme, speaking}. head/view/expression are face()'s arguments;
 * palette ({outline, nose}) is needed for svg, and is optional —
 * without it svg is null but face still carries the mouth. Outside
 * speaking windows mouthShape is the expression's mouth and
 * mouthOpen is null; viseme is "X" and speaking false. face() still
 * throws on a bad head/view/expression: those are caller bugs, not
 * dialogue data.
 */
export function drawFaceAtFrame({ channel = null, instanceId, frame, head, view = "front", expression = "neutral", palette = null } = {}) {
  if (palette !== null && palette !== undefined) {
    if (typeof palette !== "object" || typeof palette.outline !== "string" || typeof palette.nose !== "string") {
      throw new Error("face-channel: palette for faceSVG needs string outline and nose");
    }
  }
  const mouth = mouthForFrame(channel, instanceId, frame);
  const faceResult = face(head, view, expression, mouth ? { mouthShape: mouth.mouthShape, mouthOpen: mouth.mouthOpen } : null);
  return {
    face: faceResult,
    svg: palette ? faceSVG(faceResult.marks, palette) : null,
    mouthShape: faceResult.mouthShape,
    mouthOpen: faceResult.mouthOpen,
    viseme: mouth ? mouth.viseme : "X",
    speaking: Boolean(mouth),
  };
}

/**
 * faceChannelScriptTag(channel) -> `<script>
 * window.__hmeFaceChannel={...};</script>`, the tag compileScene
 * embeds in page.html. Throws on a malformed channel (wrong schema
 * or unserialisable content) instead of embedding a broken channel.
 */
export function faceChannelScriptTag(channel) {
  if (!channel || typeof channel !== "object" || channel.schema !== FACE_CHANNEL_SCHEMA) {
    throw new Error("face-channel: channel must be an hme.face-channel/1.0 object built by buildFaceChannel");
  }
  let json;
  try {
    json = JSON.stringify(channel);
  } catch (e) {
    throw new Error(`face-channel: channel is not serialisable: ${e.message}`);
  }
  return `<script>window.__hmeFaceChannel=${json};</script>`;
}
