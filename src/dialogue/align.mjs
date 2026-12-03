// P3 dialogue aligner: turns spoken audio (or a transcript, or TTS
// timestamps) into an hme.viseme-track/1.0 cue list. New file; nothing
// else in the engine is touched.
//
// Four aligners, in quality order. The caller picks one explicitly;
// no aligner silently falls through to another:
//   - Rhubarb (phoneme quality): the real Rhubarb 1.13.0 binary, run
//     locally. Binary lives OUTSIDE versioned source, under
//     out/tools/rhubarb-1.13.0/ (out/ is git-ignored), or wherever
//     RHUBARB_BIN points. If the binary is absent, alignRhubarb
//     throws RHUBARB_UNAVAILABLE and nothing else runs.
//   - Transcript (approximate): deterministic spelling-to-viseme
//     timing. Same inputs -> byte-identical track.
//   - Energy (approximate): recorded VO with no transcript. RMS per
//     10 ms window; speech spans get viseme C scaled by loudness,
//     silence gets X. Phonemes are NOT recovered in this mode.
//   - TTS timestamps (phoneme quality when phonemes are given):
//     word/phoneme start+end pairs from a TTS provider.
//
// Shared contract (see viseme-track.schema.json in this folder):
// cues are monotonic, non-overlapping, and cover [0, duration]
// exactly, X filling gaps. sampleAtFrame uses t = (frame+0.5)/fps.
// debounce merges sub-minimum cues into a neighbour.
//
// Cost: $0. No network model, no paid service. ffmpeg/ffprobe are
// local binaries; Rhubarb is a free local binary.
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, extname, join, resolve } from "node:path";

export const VISEME_TRACK_VERSION = "hme.viseme-track/1.0";
export const VISEMES = ["A", "B", "C", "D", "E", "F", "G", "H", "X"];
export const MOODS = ["neutral", "happy", "angry"];
export const FPS_ALLOWED = [24, 30];

/** Mouth openness per viseme (0 = closed, 1 = fully open). X is rest. */
export const VISEME_OPEN = { A: 0.25, B: 0, C: 0.4, D: 0.5, E: 0.7, F: 0.45, G: 0.85, H: 0.9, X: 0 };

/** Rhubarb release this aligner was built and verified against. */
export const RHUBARB_VERSION_EXPECTED = "1.13.0";

/** Where alignRhubarb looks for the binary, in order (after RHUBARB_BIN). */
export const DEFAULT_RHUBARB_PATHS = [
  "out/tools/rhubarb-1.13.0/Rhubarb-Lip-Sync-1.13.0-Linux/rhubarb",
  "tools/rhubarb-1.13.0/Rhubarb-Lip-Sync-1.13.0-Linux/rhubarb",
  "rhubarb",
];

const r6 = (n) => Math.round(n * 1e6) / 1e6;
const r3 = (n) => Math.round(n * 1000) / 1000;
const clamp01 = (n) => Math.min(1, Math.max(0, n));

/** Named error: an Error carrying a machine-readable `code` and a JSON-pointer `path`. */
export function namedError(code, path, message) {
  const err = new Error(message);
  err.code = code;
  err.path = path;
  return err;
}

// ---------------------------------------------------------------------------
// Grapheme -> viseme table (shared by the transcript aligner and the TTS
// word path). Documented approximation, not phonetics: English spelling
// does not determine sound, so every entry is the nearest mouth shape.
// Multi-letter patterns are tried first, longest first.
//   A ah (father)   B m/b/p (closed lips)  C eh (bed)     D t/d/k/g/n/l
//   E ee (see)      F s/z/f/v (teeth)      G oo (boot)    H oh (go)
//   X rest / breath (h, silence)
// ---------------------------------------------------------------------------
export const GRAPHEME_RULES = [
  // Digraphs / trigraphs (checked before single letters).
  ["oo", "G"], ["ee", "E"], ["ea", "E"], ["ai", "A"], ["ay", "A"], ["au", "A"],
  ["ou", "G"], ["ow", "H"], ["oa", "H"], ["oi", "H"], ["oy", "H"], ["ie", "E"],
  ["ue", "G"], ["ar", "A"], ["er", "C"], ["or", "H"], ["ir", "E"], ["ur", "G"],
  ["ch", "D"], ["sh", "F"], ["th", "F"], ["ph", "F"], ["ng", "G"], ["ck", "D"],
  ["qu", "D"],
  // Single letters.
  ["a", "A"], ["e", "C"], ["i", "E"], ["o", "H"], ["u", "G"], ["y", "E"],
  ["m", "B"], ["b", "B"], ["p", "B"],
  ["t", "D"], ["d", "D"], ["k", "D"], ["g", "D"], ["l", "D"], ["n", "D"], ["j", "D"],
  ["s", "F"], ["z", "F"], ["x", "F"], ["f", "F"], ["v", "F"],
  ["h", "X"], ["r", "H"], ["w", "G"],
  // "c": soft (s-like) before e/i/y, hard (k-like) otherwise. Handled in
  // wordToVisemes, not here; "c" alone in this table is the fallback.
  ["c", "F"],
];
const GRAPHEME_MAP = new Map(GRAPHEME_RULES);

/** ARPAbet-style phoneme -> viseme (shared by the TTS phoneme path). Stress digits are stripped first ("AH0" -> "AH"). */
export const PHONEME_TO_VISEME = {
  AA: "A", AE: "A", AH: "A", AO: "H", AW: "H", AY: "A",
  B: "B", CH: "D", D: "D", EH: "C", ER: "C", EY: "C",
  F: "F", G: "D", HH: "X", IH: "E", IY: "E", JH: "D",
  K: "D", L: "D", M: "B", N: "D", NG: "G", OW: "H", OY: "H",
  P: "B", R: "H", S: "F", SH: "F", T: "D", TH: "F",
  UH: "G", UW: "G", V: "F", W: "G", Y: "E", Z: "F", ZH: "F",
};

/** Map one phoneme name to a viseme, or null when unknown. */
export function phonemeToViseme(phoneme) {
  if (typeof phoneme !== "string") return null;
  const key = phoneme.toUpperCase().replace(/[0-9]/g, "");
  return PHONEME_TO_VISEME[key] ?? null;
}

/** Split a word into visemes by scanning GRAPHEME_RULES left to right. */
export function wordToVisemes(word) {
  const letters = String(word).toLowerCase().replace(/[^a-z]/g, "");
  const out = [];
  let i = 0;
  while (i < letters.length) {
    const two = letters.slice(i, i + 2);
    if (two.length === 2 && GRAPHEME_MAP.has(two)) {
      out.push(GRAPHEME_MAP.get(two));
      i += 2;
      continue;
    }
    const ch = letters[i];
    if (ch === "c") {
      // Soft c before e/i/y, hard c otherwise.
      const next = letters[i + 1];
      out.push(next === "e" || next === "i" || next === "y" ? "F" : "D");
    } else if (GRAPHEME_MAP.has(ch)) {
      out.push(GRAPHEME_MAP.get(ch));
    }
    i += 1;
  }
  return out;
}

/** Syllable estimate: count vowel groups, drop a trailing silent e, min 1. */
export function estimateSyllables(word) {
  const letters = String(word).toLowerCase().replace(/[^a-z]/g, "");
  if (!letters) return 1;
  const groups = letters.match(/[aeiouy]+/g) ?? [];
  let n = groups.length;
  if (letters.endsWith("e") && n > 1) n -= 1;
  return Math.max(1, n);
}

// ---------------------------------------------------------------------------
// Track construction / validation / sampling
// ---------------------------------------------------------------------------

/**
 * Normalise raw cues into a covering timeline: sort by start, drop
 * zero/negative-length pieces, clamp overlaps to the running cursor,
 * and fill every gap (including before the first and after the last
 * cue) with X. The result covers [0, durationSec] exactly.
 */
export function fillGaps(rawCues, durationSec, mood = "neutral") {
  const duration = r6(durationSec);
  const sorted = [...rawCues]
    .map((c) => ({ viseme: c.viseme, startSec: r6(c.startSec), endSec: r6(c.endSec), open: c.open, mood: c.mood ?? mood, word: c.word ?? null }))
    .filter((c) => c.endSec > c.startSec)
    .sort((a, b) => a.startSec - b.startSec || a.endSec - b.endSec);
  const cues = [];
  let cursor = 0;
  const pushX = (start, end) => {
    if (end > start) cues.push({ viseme: "X", startSec: r6(start), endSec: r6(end), open: 0, mood, word: null });
  };
  for (const cue of sorted) {
    const start = Math.max(cue.startSec, cursor);
    if (start > cursor) pushX(cursor, start);
    if (cue.endSec <= cursor) continue;
    cues.push({ viseme: cue.viseme, startSec: r6(start), endSec: r6(Math.min(cue.endSec, duration)), open: cue.open, mood: cue.mood, word: cue.word });
    cursor = Math.min(cue.endSec, duration);
    if (cursor >= duration) break;
  }
  if (cursor < duration) pushX(cursor, duration);
  if (cues.length === 0) pushX(0, duration);
  cues[cues.length - 1].endSec = duration; // exact cover, no float drift
  return cues;
}

/** Build a track object (fixed key order, so JSON.stringify is deterministic). */
export function buildTrack({ id, audioId, audioSha256, audioDurationSec, fps, aligner, detail, quality, cues, mood = "neutral" }) {
  const track = {
    schema: VISEME_TRACK_VERSION,
    id,
    audioId,
    audioSha256,
    audioDurationSec: r6(audioDurationSec),
    fps,
    source: { aligner, detail },
    quality,
    cues: fillGaps(cues, audioDurationSec, mood),
  };
  const check = validateVisemeTrack(track);
  if (!check.ok) throw namedError(check.errors[0].code, check.errors[0].path, check.errors[0].message);
  return track;
}

/**
 * Validate a viseme track. Returns { ok, errors } with named codes and
 * JSON-pointer paths (20-error cap, same shape as the show validator).
 */
export function validateVisemeTrack(track) {
  const errors = [];
  const add = (code, path, message) => {
    if (errors.length < 20) errors.push({ code, path, message });
  };
  if (track === null || typeof track !== "object") {
    add("VISEME_TRACK_TYPE", "", "track must be an object");
    return { ok: false, errors };
  }
  if (track.schema !== VISEME_TRACK_VERSION) {
    add("SCHEMA_VERSION", "/schema", `expected "${VISEME_TRACK_VERSION}", got ${JSON.stringify(track.schema)}`);
  }
  if (typeof track.id !== "string" || !track.id) add("VISEME_TRACK_ID", "/id", "id must be a non-empty string");
  if (typeof track.audioId !== "string" || !track.audioId) add("VISEME_TRACK_AUDIO_ID", "/audioId", "audioId must be a non-empty string");
  if (typeof track.audioSha256 !== "string" || !/^[0-9a-f]{64}$/.test(track.audioSha256)) {
    add("VISEME_TRACK_SHA", "/audioSha256", "audioSha256 must be 64 lowercase hex characters");
  }
  if (typeof track.audioDurationSec !== "number" || !(track.audioDurationSec > 0)) {
    add("VISEME_TRACK_DURATION", "/audioDurationSec", "audioDurationSec must be a number > 0");
  }
  if (!FPS_ALLOWED.includes(track.fps)) add("VISEME_TRACK_FPS", "/fps", "fps must be 24 or 30");
  if (!track.source || typeof track.source !== "object") {
    add("VISEME_TRACK_SOURCE", "/source", "source must be an object");
  } else {
    if (!["rhubarb", "transcript", "energy", "tts"].includes(track.source.aligner)) {
      add("VISEME_TRACK_ALIGNER", "/source/aligner", "source.aligner must be rhubarb, transcript, energy or tts");
    }
    if (typeof track.source.detail !== "string" || !track.source.detail) {
      add("VISEME_TRACK_DETAIL", "/source/detail", "source.detail must be a non-empty string");
    }
  }
  if (!["phoneme", "approximate"].includes(track.quality)) {
    add("VISEME_TRACK_QUALITY", "/quality", "quality must be phoneme or approximate");
  }
  const duration = typeof track.audioDurationSec === "number" ? track.audioDurationSec : 0;
  if (!Array.isArray(track.cues) || track.cues.length === 0) {
    add("VISEME_TRACK_CUES", "/cues", "cues must be a non-empty array");
    return { ok: errors.length === 0, errors };
  }
  const EPS = 1e-6;
  let cursor = 0;
  track.cues.forEach((cue, i) => {
    const base = `/cues/${i}`;
    if (cue === null || typeof cue !== "object") {
      add("CUE_TYPE", base, "cue must be an object");
      return;
    }
    if (!VISEMES.includes(cue.viseme)) add("VISEME_UNKNOWN", `${base}/viseme`, `unknown viseme ${JSON.stringify(cue.viseme)}`);
    if (typeof cue.startSec !== "number" || typeof cue.endSec !== "number" || !(cue.endSec > cue.startSec)) {
      add("CUE_START_END", base, "cue needs startSec < endSec, both numbers");
      return;
    }
    if (typeof cue.open !== "number" || cue.open < 0 || cue.open > 1) {
      add("CUE_OPEN_RANGE", `${base}/open`, "open must be a number in 0..1");
    }
    if (!MOODS.includes(cue.mood)) add("CUE_MOOD_UNKNOWN", `${base}/mood`, `unknown mood ${JSON.stringify(cue.mood)}`);
    if (cue.word !== null && typeof cue.word !== "string") add("CUE_WORD_TYPE", `${base}/word`, "word must be a string or null");
    if (i === 0 && Math.abs(cue.startSec) > EPS) {
      add("VISEME_TRACK_GAP", `${base}/startSec`, `first cue must start at 0, got ${cue.startSec}`);
    }
    if (cue.startSec < cursor - EPS) {
      add("CUE_OVERLAP", `${base}/startSec`, `cue starts at ${cue.startSec} before previous cue ends at ${cursor}`);
    } else if (cue.startSec > cursor + EPS) {
      add("VISEME_TRACK_GAP", `${base}/startSec`, `gap from ${cursor} to ${cue.startSec} is not covered`);
    }
    cursor = Math.max(cursor, cue.endSec);
  });
  const last = track.cues[track.cues.length - 1];
  if (last && typeof last.endSec === "number" && duration > 0 && Math.abs(last.endSec - duration) > EPS) {
    add("VISEME_TRACK_COVERAGE", "/cues", `last cue ends at ${last.endSec}, audioDurationSec is ${duration}`);
  }
  return { ok: errors.length === 0, errors };
}

/**
 * Sample the track at a frame: t = (frame + 0.5) / fps, the centre of
 * the frame. Returns the cue containing t; past the end (or before
 * the start) returns an X cue with open 0.
 */
export function sampleAtFrame(track, frame, fps = track.fps) {
  const t = (frame + 0.5) / fps;
  const cue = track.cues.find((c) => t >= c.startSec && t < c.endSec);
  if (cue) return cue;
  return { viseme: "X", startSec: t, endSec: t, open: 0, mood: "neutral", word: null };
}

/**
 * Merge any cue shorter than minFrames frames into its neighbour
 * (previous preferred, else next). Coverage stays complete and total
 * duration unchanged. Returns { track, mergedCount }.
 */
export function debounce(track, minFrames = 2, fps = track.fps) {
  const minSec = minFrames / fps;
  const cues = track.cues.map((c) => ({ ...c }));
  let mergedCount = 0;
  let i = 0;
  while (i < cues.length) {
    const cue = cues[i];
    if (cue.endSec - cue.startSec >= minSec - 1e-9 || cues.length === 1) {
      i += 1;
      continue;
    }
    if (i > 0) {
      cues[i - 1].endSec = cue.endSec; // merge into previous
      cues.splice(i, 1);
      mergedCount += 1;
      i = Math.max(0, i - 1); // re-check the grown neighbour
    } else {
      cues[i + 1].startSec = cue.startSec; // merge into next
      cues.splice(i, 1);
      mergedCount += 1;
      // i stays: re-check the grown next cue (it only grew, so it passes)
    }
  }
  const out = { ...track, cues };
  const check = validateVisemeTrack(out);
  if (!check.ok) throw namedError(check.errors[0].code, check.errors[0].path, check.errors[0].message);
  return { track: out, mergedCount };
}

// ---------------------------------------------------------------------------
// Audio helpers: SHA-256, ffprobe duration, ffmpeg conversion
// ---------------------------------------------------------------------------

export function sha256File(filePath) {
  return createHash("sha256").update(readFileSync(filePath)).digest("hex");
}

export function sha256String(text) {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

/** Audio duration in seconds via ffprobe. Throws AUDIO_DURATION_UNAVAILABLE. */
export function getAudioDuration(audioPath) {
  try {
    const out = execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "default=noprint_wrappers=1:nokey=1", audioPath], { encoding: "utf8" });
    const seconds = Number.parseFloat(out.trim());
    if (!Number.isFinite(seconds) || seconds <= 0) throw new Error(`no duration in ffprobe output ${JSON.stringify(out)}`);
    return seconds;
  } catch (err) {
    if (err.code === "AUDIO_DURATION_UNAVAILABLE") throw err;
    throw namedError("AUDIO_DURATION_UNAVAILABLE", "/audioPath", `ffprobe could not read duration of ${audioPath}: ${err.message}`);
  }
}

/**
 * Return a 16-bit PCM mono WAV path for `audioPath`. WAV input is used
 * as-is; anything else is converted with ffmpeg to a temp file.
 * Returns { wavPath, tmp, cleanup } — call cleanup() for converted files.
 */
export function ensureWav(audioPath) {
  if (extname(audioPath).toLowerCase() === ".wav") return { wavPath: audioPath, tmp: false, cleanup: () => {} };
  const dir = mkdtempSync(join(tmpdir(), "hme-dialogue-"));
  const wavPath = join(dir, "audio.wav");
  try {
    execFileSync("ffmpeg", ["-y", "-v", "error", "-i", audioPath, "-ac", "1", "-ar", "16000", "-sample_fmt", "s16", wavPath], { encoding: "utf8" });
  } catch (err) {
    rmSync(dir, { recursive: true, force: true });
    throw namedError("AUDIO_CONVERT_FAILED", "/audioPath", `ffmpeg could not convert ${audioPath} to WAV: ${err.message}`);
  }
  return { wavPath, tmp: true, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

// ---------------------------------------------------------------------------
// Tiny WAV reader (pure JS). Dialogue audio we generate is 16-bit PCM
// WAV; 8/24/32-bit PCM and 32-bit float are also read. Anything else
// throws WAV_UNSUPPORTED. Returns mono Float32Array samples in -1..1.
// ---------------------------------------------------------------------------

export function readWav(filePath) {
  let buf;
  try {
    buf = readFileSync(filePath);
  } catch (err) {
    throw namedError("WAV_READ_FAILED", "/audioPath", `could not read ${filePath}: ${err.message}`);
  }
  if (buf.length < 44 || buf.toString("ascii", 0, 4) !== "RIFF" || buf.toString("ascii", 8, 12) !== "WAVE") {
    throw namedError("WAV_INVALID", "/audioPath", `${filePath} is not a RIFF/WAVE file`);
  }
  let fmt = null;
  let dataStart = -1;
  let dataLen = 0;
  let offset = 12;
  while (offset + 8 <= buf.length) {
    const id = buf.toString("ascii", offset, offset + 4);
    const size = buf.readUInt32LE(offset + 4);
    if (id === "fmt ") {
      fmt = {
        audioFormat: buf.readUInt16LE(offset + 8),
        channels: buf.readUInt16LE(offset + 10),
        sampleRate: buf.readUInt32LE(offset + 12),
        bitsPerSample: buf.readUInt16LE(offset + 22),
      };
    } else if (id === "data") {
      dataStart = offset + 8;
      dataLen = size;
      break;
    }
    offset += 8 + size + (size % 2);
  }
  if (!fmt || dataStart < 0) throw namedError("WAV_INVALID", "/audioPath", `${filePath} has no fmt/data chunk`);
  if (fmt.channels < 1 || fmt.sampleRate <= 0) throw namedError("WAV_INVALID", "/audioPath", `${filePath} has bad channel count or sample rate`);
  const bytesPerSample = fmt.bitsPerSample / 8;
  if (![1, 2, 3, 4].includes(bytesPerSample) || ![1, 3].includes(fmt.audioFormat)) {
    throw namedError("WAV_UNSUPPORTED", "/audioPath", `unsupported WAV: format ${fmt.audioFormat}, ${fmt.bitsPerSample}-bit`);
  }
  const frames = Math.floor(dataLen / (bytesPerSample * fmt.channels));
  const samples = new Float32Array(frames);
  for (let f = 0; f < frames; f += 1) {
    let sum = 0;
    for (let ch = 0; ch < fmt.channels; ch += 1) {
      const at = dataStart + (f * fmt.channels + ch) * bytesPerSample;
      let v;
      if (fmt.audioFormat === 3) v = buf.readFloatLE(at);
      else if (bytesPerSample === 1) v = (buf.readUInt8(at) - 128) / 128;
      else if (bytesPerSample === 2) v = buf.readInt16LE(at) / 32768;
      else if (bytesPerSample === 3) v = buf.readIntLE(at, 3) / 8388608;
      else v = buf.readInt32LE(at) / 2147483648;
      sum += v;
    }
    samples[f] = sum / fmt.channels;
  }
  return { sampleRate: fmt.sampleRate, channels: fmt.channels, bitsPerSample: fmt.bitsPerSample, samples, durationSec: frames / fmt.sampleRate };
}

// ---------------------------------------------------------------------------
// Rhubarb adapter
// ---------------------------------------------------------------------------

/** Resolve the Rhubarb binary: RHUBARB_BIN, then DEFAULT_RHUBARB_PATHS (repo-relative, then PATH). Returns a path or null. */
export function findRhubarb() {
  const candidates = [];
  if (process.env.RHUBARB_BIN) candidates.push(process.env.RHUBARB_BIN);
  for (const rel of DEFAULT_RHUBARB_PATHS) {
    candidates.push(rel === "rhubarb" ? "rhubarb" : resolve(rel));
  }
  for (const candidate of candidates) {
    if (candidate === "rhubarb") {
      try {
        execFileSync("which", ["rhubarb"], { encoding: "utf8" });
        return "rhubarb";
      } catch { /* not on PATH */ }
    } else if (existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

/** Exact version string of a Rhubarb binary ("1.13.0"), from `--version`. */
export function rhubarbVersion(binaryPath) {
  const out = execFileSync(binaryPath, ["--version"], { encoding: "utf8" });
  const match = out.match(/(\d+\.\d+\.\d+)/);
  if (!match) throw namedError("RHUBARB_VERSION_UNKNOWN", "/source/detail", `could not parse version from: ${JSON.stringify(out)}`);
  return match[1];
}

/**
 * Parse Rhubarb `-f json` output into covering cues. Pure function:
 * no binary needed, so unit tests use a canned sample. `durationSec`
 * defaults to metadata.duration when present.
 */
export function parseRhubarbJson(parsed, { durationSec, mood = "neutral" } = {}) {
  if (!parsed || !Array.isArray(parsed.mouthCues)) {
    throw namedError("RHUBARB_PARSE_FAILED", "/mouthCues", "Rhubarb JSON has no mouthCues array");
  }
  const duration = durationSec ?? parsed?.metadata?.duration;
  if (typeof duration !== "number" || !(duration > 0)) {
    throw namedError("RHUBARB_PARSE_FAILED", "/metadata/duration", "Rhubarb JSON has no usable duration");
  }
  const cues = parsed.mouthCues.map((cue, i) => {
    const value = cue.value;
    if (!VISEMES.includes(value)) {
      throw namedError("VISEME_UNKNOWN", `/mouthCues/${i}/value`, `Rhubarb returned unknown viseme ${JSON.stringify(value)}`);
    }
    return { viseme: value, startSec: r6(cue.start), endSec: r6(cue.end), open: VISEME_OPEN[value], mood, word: null };
  });
  return fillGaps(cues, duration, mood);
}

/**
 * Run Rhubarb on a WAV (or any ffmpeg-readable audio) with a dialog
 * text file. Sync; throws RHUBARB_UNAVAILABLE when the binary is
 * absent — the caller chooses the fallback explicitly, this function
 * never falls through to another aligner.
 */
export function alignRhubarb({ audioPath, transcript, dialogPath, id, audioId, fps = 24, mood = "neutral", rhubarbPath } = {}) {
  const binary = rhubarbPath ?? findRhubarb();
  if (!binary || (binary !== "rhubarb" && !existsSync(binary))) {
    throw namedError("RHUBARB_UNAVAILABLE", "/source/aligner", "Rhubarb binary not found (checked RHUBARB_BIN, out/tools/rhubarb-1.13.0/, tools/rhubarb-1.13.0/, PATH). Download Rhubarb 1.13.0 Linux from https://github.com/DanielSWolf/rhubarb-lip-sync/releases and place it under out/tools/rhubarb-1.13.0/ (git-ignored).");
  }
  if (!audioPath) throw namedError("RHUBARB_NO_AUDIO", "/audioPath", "alignRhubarb needs audioPath");
  if (!transcript && !dialogPath) throw namedError("RHUBARB_NO_DIALOG", "/transcript", "alignRhubarb needs transcript or dialogPath");
  const version = rhubarbVersion(binary);
  const { wavPath, cleanup: cleanupWav } = ensureWav(audioPath);
  const dir = mkdtempSync(join(tmpdir(), "hme-rhubarb-"));
  try {
    const dialogFile = dialogPath ?? join(dir, "dialog.txt");
    if (!dialogPath) writeFileSync(dialogFile, transcript, "utf8");
    const stdout = execFileSync(binary, ["-f", "json", "-d", dialogFile, wavPath], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
    let parsed;
    try {
      parsed = JSON.parse(stdout);
    } catch (err) {
      throw namedError("RHUBARB_PARSE_FAILED", "/mouthCues", `Rhubarb output was not JSON: ${err.message}`);
    }
    const durationSec = getAudioDuration(audioPath);
    const cues = parseRhubarbJson(parsed, { durationSec, mood });
    return buildTrack({
      id,
      audioId: audioId ?? basename(audioPath),
      audioSha256: sha256File(audioPath),
      audioDurationSec: durationSec,
      fps,
      aligner: "rhubarb",
      detail: `Rhubarb Lip Sync ${version}, -f json, dialog file "${basename(dialogFile)}", audio "${basename(audioPath)}"`,
      quality: "phoneme",
      cues,
      mood,
    });
  } finally {
    cleanupWav();
    rmSync(dir, { recursive: true, force: true });
  }
}

// ---------------------------------------------------------------------------
// Transcript aligner (deterministic, no binary)
// ---------------------------------------------------------------------------

/**
 * Deterministic spelling-to-viseme timing. Words get durations
 * proportional to their syllable counts across the whole audio
 * duration; each word's grapheme units split its span evenly.
 * audioSha256 is the SHA-256 of `transcript + "\\n" + durationSec`
 * when no audio file is given (per the track contract).
 */
export function alignTranscript({ transcript, audioDurationSec, durationSec, audioPath, id, audioId, fps = 24, mood = "neutral" } = {}) {
  const duration = audioDurationSec ?? durationSec ?? (audioPath ? getAudioDuration(audioPath) : undefined);
  if (typeof duration !== "number" || !(duration > 0)) {
    throw namedError("DURATION_INVALID", "/audioDurationSec", "alignTranscript needs audioDurationSec > 0 (or audioPath for ffprobe)");
  }
  const words = String(transcript ?? "").split(/\s+/).filter(Boolean);
  if (words.length === 0) throw namedError("TRANSCRIPT_EMPTY", "/transcript", "transcript has no words");
  const syllables = words.map((w) => estimateSyllables(w));
  const totalSyllables = syllables.reduce((a, b) => a + b, 0);
  const cues = [];
  let cursor = 0;
  words.forEach((word, wi) => {
    const wordDuration = (duration * syllables[wi]) / totalSyllables;
    const visemes = wordToVisemes(word);
    const clean = word.replace(/^[^A-Za-z0-9']+|[^A-Za-z0-9']+$/g, "");
    if (visemes.length === 0) {
      cues.push({ viseme: "X", startSec: r6(cursor), endSec: r6(cursor + wordDuration), open: 0, mood, word: clean || null });
    } else {
      visemes.forEach((viseme, vi) => {
        const start = cursor + (wordDuration * vi) / visemes.length;
        const end = cursor + (wordDuration * (vi + 1)) / visemes.length;
        cues.push({ viseme, startSec: r6(start), endSec: r6(end), open: VISEME_OPEN[viseme], mood, word: clean || null });
      });
    }
    cursor += wordDuration;
  });
  const sha = audioPath
    ? sha256File(audioPath)
    : sha256String(`${transcript}\n${duration}`);
  return buildTrack({
    id,
    audioId: audioId ?? (audioPath ? basename(audioPath) : "transcript"),
    audioSha256: sha,
    audioDurationSec: duration,
    fps,
    aligner: "transcript",
    detail: `transcript aligner: ${words.length} words, ${totalSyllables} syllables, durations proportional to syllables, grapheme->viseme table v1`,
    quality: "approximate",
    cues,
    mood,
  });
}

// ---------------------------------------------------------------------------
// Energy fallback (recorded VO, no transcript)
// ---------------------------------------------------------------------------

/**
 * RMS threshold, derived from the file's own distribution and stated
 * here so a later run can reproduce it: let p90 be the 90th percentile
 * of per-window RMS and noise the median of the lowest 20% of windows.
 * threshold = noise + 0.3 * (p90 - noise). A window at or above the
 * threshold is speech (viseme C, open = mean RMS / p90, floored at
 * 0.15); below it is silence (X, open 0). Phonemes are NOT recovered
 * in this mode: C is a loudness-scaled open mouth, never a guessed
 * consonant or vowel.
 */
export function energyThreshold(rmsValues) {
  const sorted = [...rmsValues].sort((a, b) => a - b);
  const pct = (p) => sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))];
  const p90 = pct(0.9);
  const lowest = sorted.slice(0, Math.max(1, Math.floor(sorted.length * 0.2)));
  const noise = lowest[Math.floor(lowest.length / 2)];
  const threshold = noise + 0.3 * (p90 - noise);
  return { threshold, p90, noise };
}

export function alignEnergy({ audioPath, id, audioId, fps = 24, mood = "neutral", windowSec = 0.01 } = {}) {
  if (!audioPath) throw namedError("ENERGY_NO_AUDIO", "/audioPath", "alignEnergy needs audioPath");
  const { wavPath, cleanup } = ensureWav(audioPath);
  try {
    const wav = readWav(wavPath);
    const windowSamples = Math.max(1, Math.round(wav.sampleRate * windowSec));
    const windowCount = Math.max(1, Math.floor(wav.samples.length / windowSamples));
    const rms = new Float64Array(windowCount);
    for (let w = 0; w < windowCount; w += 1) {
      let sum = 0;
      for (let s = 0; s < windowSamples; s += 1) {
        const v = wav.samples[w * windowSamples + s];
        sum += v * v;
      }
      rms[w] = Math.sqrt(sum / windowSamples);
    }
    const { threshold, p90 } = energyThreshold(rms);
    const durationSec = wav.durationSec;
    const cues = [];
    let runStart = 0;
    let runSpeech = rms[0] >= threshold && p90 > 0;
    let runSum = rms[0];
    let runCount = 1;
    const closeRun = (endWindow) => {
      const start = r6((runStart * windowSamples) / wav.sampleRate);
      const end = r6(Math.min(durationSec, (endWindow * windowSamples) / wav.sampleRate));
      if (runSpeech) {
        cues.push({ viseme: "C", startSec: start, endSec: end, open: r3(clamp01(Math.max(0.15, (runSum / runCount) / p90))), mood, word: null });
      } else {
        cues.push({ viseme: "X", startSec: start, endSec: end, open: 0, mood, word: null });
      }
    };
    for (let w = 1; w < windowCount; w += 1) {
      const speech = rms[w] >= threshold && p90 > 0;
      if (speech === runSpeech) {
        runSum += rms[w];
        runCount += 1;
      } else {
        closeRun(w);
        runStart = w;
        runSpeech = speech;
        runSum = rms[w];
        runCount = 1;
      }
    }
    closeRun(windowCount);
    return buildTrack({
      id,
      audioId: audioId ?? basename(audioPath),
      audioSha256: sha256File(audioPath),
      audioDurationSec: durationSec,
      fps,
      aligner: "energy",
      detail: `energy fallback: RMS per ${Math.round(windowSec * 1000)} ms, threshold ${r6(threshold)} (noise + 0.3*(p90-noise) from this file). Phonemes are NOT recovered in this mode; speech spans use viseme C scaled by loudness, silence uses X.`,
      quality: "approximate",
      cues,
      mood,
    });
  } finally {
    cleanup();
  }
}

// ---------------------------------------------------------------------------
// TTS timestamps adapter
// ---------------------------------------------------------------------------

/**
 * Accept { phonemes: [{phoneme, startSec, endSec}] } (phoneme quality)
 * or { words: [{word, startSec, endSec}] } (word spans split by the
 * grapheme table, approximate quality). Unknown phoneme shape throws
 * TTS_TIMESTAMP_UNKNOWN; no usable timestamps throws
 * TTS_NO_TIMESTAMPS. Gaps are filled with X by buildTrack.
 */
export function alignTts({ words, phonemes, audioDurationSec, durationSec, audioPath, id, audioId, fps = 24, mood = "neutral" } = {}) {
  const duration = audioDurationSec ?? durationSec ?? (audioPath ? getAudioDuration(audioPath) : undefined);
  if (typeof duration !== "number" || !(duration > 0)) {
    throw namedError("DURATION_INVALID", "/audioDurationSec", "alignTts needs audioDurationSec > 0 (or audioPath for ffprobe)");
  }
  let cues;
  let quality;
  let detail;
  if (Array.isArray(phonemes) && phonemes.length > 0) {
    cues = phonemes.map((p, i) => {
      const viseme = phonemeToViseme(p.phoneme);
      if (!viseme) {
        throw namedError("TTS_TIMESTAMP_UNKNOWN", `/phonemes/${i}/phoneme`, `unknown phoneme shape ${JSON.stringify(p.phoneme)}`);
      }
      if (typeof p.startSec !== "number" || typeof p.endSec !== "number" || !(p.endSec > p.startSec)) {
        throw namedError("TTS_TIMESTAMP_INVALID", `/phonemes/${i}`, "phoneme needs startSec < endSec, both numbers");
      }
      return { viseme, startSec: r6(p.startSec), endSec: r6(p.endSec), open: VISEME_OPEN[viseme], mood, word: null };
    });
    quality = "phoneme";
    detail = `TTS phoneme timestamps: ${phonemes.length} phonemes, ARPAbet->viseme table v1`;
  } else if (Array.isArray(words) && words.length > 0) {
    cues = [];
    words.forEach((w, i) => {
      if (typeof w.startSec !== "number" || typeof w.endSec !== "number" || !(w.endSec > w.startSec)) {
        throw namedError("TTS_TIMESTAMP_INVALID", `/words/${i}`, "word needs startSec < endSec, both numbers");
      }
      const visemes = wordToVisemes(w.word ?? "");
      if (visemes.length === 0) {
        cues.push({ viseme: "X", startSec: r6(w.startSec), endSec: r6(w.endSec), open: 0, mood, word: w.word ?? null });
      } else {
        visemes.forEach((viseme, vi) => {
          const start = w.startSec + ((w.endSec - w.startSec) * vi) / visemes.length;
          const end = w.startSec + ((w.endSec - w.startSec) * (vi + 1)) / visemes.length;
          cues.push({ viseme, startSec: r6(start), endSec: r6(end), open: VISEME_OPEN[viseme], mood, word: w.word ?? null });
        });
      }
    });
    quality = "approximate";
    detail = `TTS word timestamps: ${words.length} words, grapheme->viseme table v1`;
  } else {
    throw namedError("TTS_NO_TIMESTAMPS", "/phonemes", "no usable timestamps: pass phonemes or words with startSec/endSec");
  }
  const sha = audioPath
    ? sha256File(audioPath)
    : sha256String(JSON.stringify({ words: words ?? null, phonemes: phonemes ?? null, duration }));
  return buildTrack({
    id,
    audioId: audioId ?? (audioPath ? basename(audioPath) : "tts"),
    audioSha256: sha,
    audioDurationSec: duration,
    fps,
    aligner: "tts",
    detail,
    quality,
    cues,
    mood,
  });
}
