// Animatic model — P5. Shot list (+ compiled viseme tracks) ->
// hme.animatic/1.0.
//
// Per shot: one styleframe (a rendered still from the compiled scene
// at the shot midpoint, previs 480p, via the existing renderer) and
// one temp VO timing track per dialogue line.
//
// Temp VO, stated plainly: this is a SILENT timing track. Word
// timings come from the P3 transcript aligner (alignTranscript over
// the line text, duration = the line's derived seconds), so each word
// carries startSec/endSec and its first viseme. There is no TTS, no
// paid model, and no audio file: tempVo.audioFile is always null.
// The same tracks drive the dialogue bindings in the compiler, so
// the animatic timing and the rendered mouths agree by construction.
//
// Styleframes are rendered by renderStyleframes() in the CLI flow,
// not here: this module builds the animatic document with
// styleframe status "skipped" and the caller fills in the render
// result (file + status rendered/failed). That keeps this module
// pure and testable without a browser.

import { hashOf } from "../show/resolver.mjs";
import { alignTranscript } from "../dialogue/align.mjs";
import { wordToVisemes } from "../dialogue/align.mjs";

export const ANIMATIC_VERSION = "hme.animatic/1.0";
export const TEMP_VO_NOTE =
  "Temp VO is a silent timing track: word timings derived from the dialogue text (syllable-proportional, P3 transcript aligner). No TTS, no paid model, no audio file; tempVo.audioFile is always null.";

const r3 = (n) => Math.round(n * 1000) / 1000 + 0;

/** Word timings for one dialogue line, from the P3 transcript aligner. */
export function tempVoTrack(line, fps = 24) {
  const durationSec = line.frames / fps;
  const track = alignTranscript({
    transcript: line.text,
    audioDurationSec: durationSec,
    id: `vt-${line.id}`,
    audioId: `temp-vo-${line.id}`,
    fps,
    mood: "neutral",
  });
  // One entry per word: the cue list repeats a word per viseme, so
  // collapse consecutive cues with the same word to [first, last].
  const words = [];
  for (const cue of track.cues) {
    if (!cue.word) continue;
    const last = words[words.length - 1];
    if (last && last.word === cue.word) {
      last.endSec = r3(cue.endSec);
    } else {
      const visemes = wordToVisemes(cue.word);
      words.push({ word: cue.word, startSec: r3(cue.startSec), endSec: r3(cue.endSec), viseme: visemes[0] ?? "X" });
    }
  }
  return {
    track,
    entry: { id: track.id, audioId: track.audioId, durationSec: r3(durationSec), words },
  };
}

/**
 * shotlist -> animatic document. visemeTracks is an optional Map
 * lineId -> track (from tempVoTrack); when supplied, the temp VO
 * entries reuse those exact tracks instead of re-aligning.
 */
export function shotlistToAnimatic(shotlist, { visemeTracks = null, fps = null } = {}) {
  const fpsUsed = fps ?? shotlist.meta.fps;
  const shots = shotlist.shots.map((shot) => {
    const tracks = [];
    for (const line of shot.dialogue) {
      if (visemeTracks && visemeTracks.has(line.id)) {
        const track = visemeTracks.get(line.id);
        const { entry } = tempVoTrackFromTrack(line, track, fpsUsed);
        tracks.push(entry);
      } else {
        tracks.push(tempVoTrack(line, fpsUsed).entry);
      }
    }
    const durationSec = r3(shot.durationFrames / fpsUsed);
    return {
      shotId: shot.id,
      durationFrames: shot.durationFrames,
      styleframe: { frame: Math.floor(shot.durationFrames / 2), status: "skipped" },
      tempVo: { kind: "silent-timing-track", audioFile: null, durationSec, tracks },
    };
  });
  return {
    schema: ANIMATIC_VERSION,
    meta: {
      title: shotlist.meta.title,
      fps: fpsUsed,
      durationFrames: shotlist.meta.durationFrames,
      shotlistHash: hashOf(shotlist),
      tempVoNote: TEMP_VO_NOTE,
    },
    shots,
  };
}

/** Build a temp VO entry from an already-aligned track (same collapse as tempVoTrack). */
export function tempVoTrackFromTrack(line, track, fps = 24) {
  const words = [];
  for (const cue of track.cues) {
    if (!cue.word) continue;
    const last = words[words.length - 1];
    if (last && last.word === cue.word) last.endSec = r3(cue.endSec);
    else {
      const visemes = wordToVisemes(cue.word);
      words.push({ word: cue.word, startSec: r3(cue.startSec), endSec: r3(cue.endSec), viseme: visemes[0] ?? "X" });
    }
  }
  return {
    track,
    entry: { id: track.id, audioId: track.audioId, durationSec: r3(line.frames / fps), words },
  };
}

export { hashOf };
