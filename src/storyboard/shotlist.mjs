// Shot model — P5. Parsed script -> hme.shotlist/1.0.
//
// One shot per script scene. Blocks run back to back inside the shot
// (a single global timeline per shot, so P1 channel collisions cannot
// occur between two characters: no two directives ever overlap).
//
// Duration derivation (every frame accounted for, recorded per block):
//   lead-in 12 frames, tail 12 frames.
//   dialogue: ceil(words / 2.5 words-per-sec * fps) frames, plus the
//     written [pause N] / [beat N] after the line, if any.
//   pause block: exactly the written frame count.
//   stage direction: fixed frames from DIRECTION_FRAMES. The sit (24),
//     laugh (36), surprise (12) and turn (24) counts are the P1 clip
//     durations in src/motion/clips.mjs; the rest are stated here and
//     recorded in the block derivation, never hidden.
//   sfx: 0 frames (a note pinned to the cursor frame).
//
// Directives are real P1 hme.directive/1.0 objects, shot-local
// frames, built here and compiled by src/motion/compiler.mjs —
// never re-implemented. Positions are tracked per instance as blocks
// apply (a walkTo moves the instance), so a later grasp is measured
// from where the character actually stands.
//
// Camera: wide/static = full 1920x1080 box, medium = 1280x720 centred,
// closeup = 960x540 centred. The shot carries one `cam` directive
// (type cut) over [0, duration-1] so the P1 compiler emits frames
// for the whole shot, including dialogue-only stretches.

import { sha256, hashOf } from "../show/resolver.mjs";
import { rigLengthsPx, hipOf, shoulderOf } from "../motion/audit.mjs";

export const SHOTLIST_VERSION = "hme.shotlist/1.0";
export const WORDS_PER_SEC = 2.5;
export const LEAD_FRAMES = 12;
export const TAIL_FRAMES = 12;
export const FRAME_W = 1920;
export const FRAME_H = 1080;

/** Fixed frame counts for stage directions (see the header note). */
export const DIRECTION_FRAMES = Object.freeze({
  run: 48, walk: 48, grasp: 24, release: 12, sit: 24, stand: 24,
  laugh: 36, cry: 48, surprise: 12, wave: 24, point: 24, look_at: 12,
  turn: 24, hop: 24, "face-happy": 12, "face-sleepy": 12, "face-neutral": 12,
});

export const CAMERA_BOXES = Object.freeze({
  wide: { x: 0, y: 0, w: 1920, h: 1080 },
  static: { x: 0, y: 0, w: 1920, h: 1080 },
  medium: { x: 320, y: 180, w: 1280, h: 720 },
  closeup: { x: 480, y: 270, w: 960, h: 540 },
});

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

export function slugify(title) {
  return String(title).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "episode";
}

function fail(code, message) {
  const err = new Error(`shotlist: ${code} ${message}`);
  err.code = code;
  throw err;
}

/** Right-shoulder world position for a cast instance at a position, from its character rig. */
export function shoulderPos(character, position, figureHeightPx = 400) {
  const L = rigLengthsPx(character.rig, figureHeightPx);
  const hip = hipOf(position, figureHeightPx, L.legLen);
  return shoulderOf(hip, "right", figureHeightPx);
}

/** Prop position for a grasp: just inside the 1 L reach of the right shoulder. */
export function graspPropPos(character, position) {
  const s = shoulderPos(character, position);
  return { x: Math.round(s.x + 8), y: Math.round(s.y + 70) };
}

function wordsOf(text) {
  return text.split(/\s+/).filter(Boolean);
}

/**
 * script -> shotlist. Needs the resolved context the script only
 * names: {fps, bibleId, characters: Map characterId -> character
 * doc, scriptHash?}. Characters are used for the grasp reach
 * geometry only; unknown character ids throw SHOTLIST_UNKNOWN_CHARACTER.
 */
export function scriptToShotlist(script, { fps = 24, bibleId = null, characters = new Map(), scriptHash = null } = {}) {
  const hash = scriptHash ?? sha256(JSON.stringify(script));
  const shots = [];
  let episodeCursor = 0;
  for (const scene of script.scenes) {
    const shotId = `shot-${scene.number}`;
    const cameraBox = { ...CAMERA_BOXES[scene.camera] };
    // Positions: scene AT lines override the cast defaults.
    const positions = {};
    for (const c of script.cast) positions[c.instanceId] = { ...(scene.positions[c.instanceId] ?? c.position) };
    const current = {};
    for (const [id, p] of Object.entries(positions)) current[id] = { ...p };
    const blocks = [];
    const dialogue = [];
    const sfx = [];
    const directives = [];
    let cursor = LEAD_FRAMES;
    let lineNo = 0;

    for (const b of scene.blocks) {
      if (b.kind === "sfx") {
        sfx.push({ note: b.note, frame: cursor });
        blocks.push({ kind: "sfx", startFrame: cursor, endFrame: cursor, frames: 0, derivation: `SFX note pinned at frame ${cursor}; 0 frames` });
        continue;
      }
      if (b.kind === "pause") {
        const start = cursor;
        cursor += b.frames;
        blocks.push({ kind: "pause", startFrame: start, endFrame: cursor, frames: b.frames, derivation: `pause written in the script as [${b.text ?? "pause"} ${b.frames}]; exactly ${b.frames} frames` });
        continue;
      }
      if (b.kind === "dialogue") {
        const words = wordsOf(b.text);
        const speakFrames = Math.max(1, Math.ceil((words.length / WORDS_PER_SEC) * fps));
        const pause = (b.pauseAfterFrames ?? 0) + (b.beatAfterFrames ?? 0);
        const start = cursor;
        const end = start + speakFrames;
        lineNo += 1;
        const id = `${shotId}-line-${lineNo}`;
        dialogue.push({
          id, instanceId: b.instanceId, characterId: b.characterId, text: b.text,
          words: words.length, startFrame: start, endFrame: end, frames: speakFrames,
          pauseAfterFrames: pause,
        });
        blocks.push({
          kind: "dialogue", startFrame: start, endFrame: end + pause, frames: speakFrames + pause,
          derivation: `dialogue: ${words.length} words at ${WORDS_PER_SEC} words/sec = ${(words.length / WORDS_PER_SEC).toFixed(2)}s = ${speakFrames} frames (ceil)` +
            (pause > 0 ? ` + ${pause} written pause/beat frames` : ""),
        });
        cursor = end + pause;
        continue;
      }
      // direction
      const frames = DIRECTION_FRAMES[b.action];
      if (frames === undefined) fail("SHOTLIST_UNKNOWN_ACTION", `direction action "${b.action}" has no frame count`);
      const start = cursor;
      const end = start + frames;
      const d = buildDirective(b, { start, end, positions: current, characters, script, scene });
      if (d) directives.push(d);
      blocks.push({
        kind: "direction", startFrame: start, endFrame: end, frames,
        derivation: `stage direction "${b.text}": ${frames} frames (fixed ${b.action} count; sit 24 / laugh 36 / surprise 12 / turn 24 are the P1 clip durations)`,
      });
      cursor = end;
    }

    const durationFrames = cursor + TAIL_FRAMES;
    // Camera directive over the whole shot: cut to the shot box at
    // frame 0, so the compiler emits frames [0, duration-1].
    const camOn = script.cast[0]?.instanceId;
    if (camOn) {
      directives.unshift({
        on: camOn, do: "cam", t0: 0, t1: durationFrames - 1,
        type: "cut", targetBox: { ...cameraBox },
      });
    }
    directives.sort((a, b) => a.t0 - b.t0 || a.t1 - b.t1);
    const shot = {
      id: shotId,
      sceneNumber: scene.number,
      title: scene.title,
      camera: scene.camera,
      cameraBox,
      location: scene.location ?? script.location,
      cast: script.cast.map((c) => c.instanceId),
      positions,
      durationFrames,
      startFrame: episodeCursor,
      endFrame: episodeCursor + durationFrames,
      blocks,
      dialogue,
      sfx,
      directives,
    };
    shots.push(shot);
    episodeCursor += durationFrames;
  }

  return {
    schema: SHOTLIST_VERSION,
    meta: {
      title: script.title,
      fps,
      durationFrames: episodeCursor,
      scriptHash: hash,
      ...(bibleId ? { bibleId } : {}),
    },
    location: script.location,
    prop: script.prop ? { ...script.prop } : null,
    cast: script.cast.map((c) => ({ ...c })),
    shots,
  };
}

/** One stage-direction block -> one P1 directive (or null for a pure timing block). */
function buildDirective(b, { start, end, positions, characters, script, scene }) {
  // P1 directive windows are inclusive [t0, t1]; a block [start, end)
  // therefore ends at t1 = end - 1, so adjacent directives tile
  // without sharing a frame (a shared frame would be a channel
  // collision in the P1 compiler).
  const t1 = end - 1;
  const on = b.instanceId;
  const pos = positions[on];
  switch (b.action) {
    case "run":
    case "walk": {
      const to = { x: clamp(pos.x + 700, 200, 1500), y: pos.y };
      positions[on] = { ...to };
      return { on, do: "walkTo", t0: start, t1, to, gait: b.action === "run" ? "run" : "walk", energy: b.action === "run" ? 0.9 : 0.5 };
    }
    case "grasp": {
      const character = characters.get(b.characterId);
      if (!character) fail("SHOTLIST_UNKNOWN_CHARACTER", `grasp needs character "${b.characterId}" for the reach geometry, but it was not supplied`);
      const propPos = graspPropPos(character, pos);
      return { on, do: "contact", t0: start, t1, action: "grasp", prop: propIdOf(script), propPos };
    }
    case "release":
      return { on, do: "contact", t0: start, t1, action: "release", prop: propIdOf(script) };
    case "sit":
    case "stand":
      return { on, do: "pose", t0: start, t1, pose: b.action };
    case "laugh":
    case "cry":
    case "surprise":
      return { on, do: "react", t0: start, t1, emotion: b.action, intensity: 1 };
    case "wave":
      return { on, do: "gesture", t0: start, t1, pose: "wave", arm: "right" };
    case "point":
      return { on, do: "gesture", t0: start, t1, pose: "point", arm: "right" };
    case "look_at": {
      const targetName = (b.target || "").toLowerCase();
      const target = script.cast.find((c) => c.characterId.toLowerCase() === targetName || c.instanceId.toLowerCase() === targetName);
      if (!target) fail("SHOTLIST_UNKNOWN_TARGET", `look at "${b.target}" names no cast character or instance`);
      return { on, do: "look_at", t0: start, t1, target: target.instanceId };
    }
    case "turn":
      return { on, do: "turn_around", t0: start, t1, degrees: 180 };
    case "hop":
      return { on, do: "hop", t0: start, t1 };
    case "face-happy":
      return { on, do: "face", t0: start, t1, expression: "happy" };
    case "face-sleepy":
      return { on, do: "face", t0: start, t1, expression: "sleepy" };
    case "face-neutral":
      return { on, do: "face", t0: start, t1, expression: "neutral" };
    default:
      fail("SHOTLIST_UNKNOWN_ACTION", `direction action "${b.action}" has no directive mapping`);
      return null;
  }
}

function propIdOf(script) {
  return script.prop ? script.prop.ref.split("@")[0] : "prop";
}

export { hashOf };
