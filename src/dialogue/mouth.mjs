// mouth.mjs — P3 mouth mapping: Rhubarb visemes onto face.mjs mouths.
//
// face.mjs draws exactly three mouth types ("smile", "open", "oval")
// and takes an expression, not a mouth shape. This module is the
// bridge: a viseme (plus a mood) resolves to {mouthShape, mouthOpen},
// the two values applyDialogueToFrames writes into per-frame
// face.mouthShape / face.mouthOpen. The renderer reads them through
// the Gap 2 face channel — src/dialogue/face-channel.mjs
// (buildFaceChannel: dialogue bindings + viseme tracks ->
// hme.face-channel/1.0) and src/renderer/face-channel.mjs
// (drawFaceAtFrame: channel entry -> face() mouth override, falling
// back to the expression's mouth outside speaking windows);
// face.expression itself is never set here.
//
// Sources of truth:
//   - The viseme ids A-H, X and their English shape names come from
//     the character file (character.visemes[], e.g. tests/show/
//     fixtures/character-milo.json): A open-wide, B closed-lips,
//     C open-mid, D teeth, E smile-wide, F lip-teeth, G rounded,
//     H open-small, X rest.
//   - The three mouth types come from src/draw/face.mjs.
//   - The track contract is hme.viseme-track/1.0 (owned by the
//     aligner sibling): cues are monotonic, non-overlapping, cover
//     [0, audioDurationSec], each {viseme, startSec, endSec,
//     open 0..1, mood, word}.
//
// HONEST LIMIT — mood "angry": face.mjs has no "angry" expression
// and no angry geometry (EXPRESSIONS is neutral/happy/surprised/
// sleepy only). Mood "angry" therefore changes only the open
// scalar (x0.85), never the face geometry, and expressionHint is
// null for it. Do not invent an angry face here; that needs a
// face.mjs change.
//
// Rounding / debounce note: sampleAtFrame samples the cue containing
// the frame CENTRE, t = (frame + 0.5) / fps, so a cue boundary that
// lands inside a frame never splits it: the frame belongs wholly to
// whichever cue holds its centre. A cue shorter than one frame can
// still be sampled by exactly one frame centre, which would be a
// 1-frame mouth change caused by rounding, not by speech. The
// sampler itself is pure per-frame and cannot see neighbours, so
// the guard lives in applyDialogueToFrames (dialogue.mjs): after
// sampling, any isolated single-frame mouth run inside the dialogue
// window is collapsed to the previous frame's mouth (min hold
// 2 frames). Debounce of the cues themselves (min hold >= 2 frames
// in the track) is the aligner's job; the collapse pass is only a
// rounding guard, never a substitute for it.

export const MOUTH_VERSION = "hme.mouth-map/1.0";
export const VISEME_TRACK_SCHEMA = "hme.viseme-track/1.0";

export const VISEMES = Object.freeze(["A", "B", "C", "D", "E", "F", "G", "H", "X"]);
export const MOODS = Object.freeze(["neutral", "happy", "angry"]);

// Canonical mapping, keyed by viseme id. Base open values are the
// P3 spec: A 1.0, B 0, C 0.6, D 0.3, E 0.2, F 0.3, G 0.8, H 0.5, X 0.
export const VISEME_MOUTH = Object.freeze({
  A: Object.freeze({ shape: "open-wide", mouthShape: "open", mouthOpen: 1.0 }),
  B: Object.freeze({ shape: "closed-lips", mouthShape: "smile", mouthOpen: 0 }),
  C: Object.freeze({ shape: "open-mid", mouthShape: "open", mouthOpen: 0.6 }),
  D: Object.freeze({ shape: "teeth", mouthShape: "smile", mouthOpen: 0.3 }),
  E: Object.freeze({ shape: "smile-wide", mouthShape: "smile", mouthOpen: 0.2 }),
  F: Object.freeze({ shape: "lip-teeth", mouthShape: "smile", mouthOpen: 0.3 }),
  G: Object.freeze({ shape: "rounded", mouthShape: "oval", mouthOpen: 0.8 }),
  H: Object.freeze({ shape: "open-small", mouthShape: "oval", mouthOpen: 0.5 }),
  X: Object.freeze({ shape: "rest", mouthShape: "smile", mouthOpen: 0 }),
});

// Same mapping keyed by the character's own shape string, so a
// character file drives the mouth directly when it declares shapes.
export const SHAPE_MOUTH = Object.freeze(
  Object.fromEntries(Object.values(VISEME_MOUTH).map((v) => [v.shape, Object.freeze({ mouthShape: v.mouthShape, mouthOpen: v.mouthOpen })])),
);

// Mood multiplies the open scalar. Happy is capped at 1.0 after
// multiplying; angry has no geometry (see the honest limit above).
export const MOOD_OPEN_MULTIPLIERS = Object.freeze({ neutral: 1, happy: 1.15, angry: 0.85 });

const r3 = (n) => Math.round(n * 1000) / 1000 + 0;

function fail(code, message) {
  const err = new Error(`mouth: ${code} ${message}`);
  err.code = code;
  throw err;
}

/** Normalise the third argument: a visemes[] array, or a character object carrying one. */
export function characterVisemes(characterOrVisemes) {
  if (!characterOrVisemes) return null;
  if (Array.isArray(characterOrVisemes)) return characterOrVisemes;
  if (Array.isArray(characterOrVisemes.visemes)) return characterOrVisemes.visemes;
  return null;
}

/**
 * resolveMouth(viseme, mood, characterVisemes) ->
 *   {viseme, mood, shape, mouthShape, mouthOpen, expressionHint}
 *
 * characterVisemes is a visemes[] array or a character object with
 * one (tests/show/fixtures/character-milo.json shape). When given,
 * the viseme id must be declared there (else VISEME_NOT_IN_CHARACTER)
 * and the character's own shape string drives the mouth type/open
 * (else VISEME_UNKNOWN for an undeclared shape string). When omitted
 * the canonical id table drives the mouth.
 * expressionHint is "happy" only for mood "happy" (the one mood with
 * a matching face.mjs expression); otherwise null, meaning dialogue
 * does not suggest an expression change. Angry deliberately yields
 * null: there is no angry face geometry to hint at.
 */
export function resolveMouth(viseme, mood = "neutral", characterOrVisemes = null) {
  if (typeof viseme !== "string" || !VISEMES.includes(viseme)) {
    fail("VISEME_UNKNOWN", `unknown viseme ${JSON.stringify(viseme)}; known: ${VISEMES.join(", ")}`);
  }
  if (typeof mood !== "string" || !MOODS.includes(mood)) {
    fail("MOOD_UNKNOWN", `unknown mood ${JSON.stringify(mood)}; known: ${MOODS.join(", ")}`);
  }
  let base = VISEME_MOUTH[viseme];
  let shape = base.shape;
  const declared = characterVisemes(characterOrVisemes);
  if (declared) {
    const entry = declared.find((v) => v && v.id === viseme);
    if (!entry) {
      fail("VISEME_NOT_IN_CHARACTER", `viseme "${viseme}" is not declared in this character's visemes[] (${declared.map((v) => v && v.id).filter(Boolean).join(", ") || "none"})`);
    }
    if (typeof entry.shape === "string" && entry.shape.length > 0) {
      const byShape = SHAPE_MOUTH[entry.shape];
      if (!byShape) {
        fail("VISEME_UNKNOWN", `character declares viseme "${viseme}" with unknown shape string ${JSON.stringify(entry.shape)}; known shapes: ${Object.keys(SHAPE_MOUTH).join(", ")}`);
      }
      shape = entry.shape;
      base = { shape, mouthShape: byShape.mouthShape, mouthOpen: byShape.mouthOpen };
    }
  }
  const mouthOpen = r3(Math.min(1, base.mouthOpen * MOOD_OPEN_MULTIPLIERS[mood]));
  return {
    viseme,
    mood,
    shape,
    mouthShape: base.mouthShape,
    mouthOpen,
    expressionHint: mood === "happy" ? "happy" : null,
  };
}

/** The rest cue: viseme X, closed, no word. Returned when no cue covers t. */
export const REST_CUE = Object.freeze({ viseme: "X", startSec: 0, endSec: 0, open: 0, mood: "neutral", word: null });

/**
 * sampleAtFrame(track, frame, fps) -> the cue sounding at that frame.
 * t = (frame + 0.5) / fps, the frame CENTRE: a cue boundary inside a
 * frame never splits it. The cue containing t wins; the last cue
 * also wins when t lands exactly on (or a rounding hair past) the
 * track end. No cue covers t (empty track, gap) -> the rest cue X.
 * The returned cue is the track's own object, never a copy; callers
 * that mutate must clone it first.
 */
export function sampleAtFrame(track, frame, fps) {
  if (!track || typeof track !== "object" || !Array.isArray(track.cues)) {
    fail("DIALOGUE_BAD_TRACK", "track must be an hme.viseme-track/1.0 object with a cues array");
  }
  if (!Number.isInteger(frame) || frame < 0) {
    fail("DIALOGUE_BAD_FRAME", `frame must be a non-negative integer, got ${JSON.stringify(frame)}`);
  }
  const rate = fps ?? track.fps;
  if (!Number.isFinite(rate) || rate <= 0) {
    fail("DIALOGUE_BAD_FPS", `fps must be a positive number, got ${JSON.stringify(rate)}`);
  }
  const t = (frame + 0.5) / rate;
  const cues = track.cues;
  for (const cue of cues) {
    if (cue && t >= cue.startSec && t < cue.endSec) return cue;
  }
  const last = cues[cues.length - 1];
  if (last && t >= last.endSec && t <= (track.audioDurationSec ?? last.endSec) + 1e-9) return last;
  return REST_CUE;
}

/**
 * sampleMouthAtFrame(track, frame, fps, characterVisemes) ->
 * resolveMouth() of the cue sampled at that frame. The cue's own
 * `open` scalar is NOT used: the mouth open comes from the viseme
 * map (mood-multiplied), so a track whose `open` disagrees with its
 * viseme cannot silently change the mouth. The cue open is kept on
 * the result as cueOpen for inspection.
 */
export function sampleMouthAtFrame(track, frame, fps, characterOrVisemes = null) {
  const cue = sampleAtFrame(track, frame, fps);
  const resolved = resolveMouth(cue.viseme, cue.mood || "neutral", characterOrVisemes);
  return { ...resolved, cueOpen: cue.open ?? null, word: cue.word ?? null, cueStartSec: cue.startSec, cueEndSec: cue.endSec };
}
