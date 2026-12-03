// P3 dialogue aligner tests. Run: node --test tests/dialogue/
// Covers: sampleAtFrame boundary rule, debounce merging + coverage,
// Rhubarb JSON parsing from a canned sample (no binary needed),
// transcript determinism + coverage, energy fallback on a synthetic
// WAV, TTS adapter + unknown-shape error, and validation error codes.
// The Rhubarb end-to-end test runs only when the binary is present
// (out/tools/rhubarb-1.13.0/, RHUBARB_BIN, or PATH); otherwise it is
// skipped, not failed.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  alignEnergy,
  alignRhubarb,
  alignTranscript,
  alignTts,
  buildTrack,
  debounce,
  estimateSyllables,
  findRhubarb,
  parseRhubarbJson,
  rhubarbVersion,
  sampleAtFrame,
  validateVisemeTrack,
  wordToVisemes,
} from "../../src/dialogue/align.mjs";

const sha = "a".repeat(64);
const mkTrack = (cues, duration = 1) => ({
  schema: "hme.viseme-track/1.0",
  id: "t1",
  audioId: "a1",
  audioSha256: sha,
  audioDurationSec: duration,
  fps: 24,
  source: { aligner: "transcript", detail: "test" },
  quality: "approximate",
  cues,
});

/** Write a 16-bit PCM mono WAV: tone bursts at `spans`, silence elsewhere. */
function writeSyntheticWav(dir, { sampleRate = 16000, durationSec = 1, spans = [[0.3, 0.6], [0.7, 1]] } = {}) {
  const frames = Math.round(sampleRate * durationSec);
  const data = Buffer.alloc(frames * 2);
  for (let i = 0; i < frames; i += 1) {
    const t = i / sampleRate;
    const speaking = spans.some(([a, b]) => t >= a && t < b);
    const v = speaking ? Math.round(0.5 * 32767 * Math.sin(2 * Math.PI * 440 * t)) : 0;
    data.writeInt16LE(v, i * 2);
  }
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + data.length, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(data.length, 40);
  const path = join(dir, "synth.wav");
  writeFileSync(path, Buffer.concat([header, data]));
  return path;
}

test("sampleAtFrame uses t=(frame+0.5)/fps: frame 11 is A, frame 12 is B at 24fps", () => {
  const track = mkTrack([
    { viseme: "A", startSec: 0, endSec: 0.5, open: 0.25, mood: "neutral", word: null },
    { viseme: "B", startSec: 0.5, endSec: 1, open: 0, mood: "neutral", word: null },
  ]);
  assert.equal(sampleAtFrame(track, 11, 24).viseme, "A"); // t = 11.5/24 = 0.479
  assert.equal(sampleAtFrame(track, 12, 24).viseme, "B"); // t = 12.5/24 = 0.521
  assert.equal(sampleAtFrame(track, 0, 24).viseme, "A");
  const pastEnd = sampleAtFrame(track, 100, 24);
  assert.equal(pastEnd.viseme, "X");
  assert.equal(pastEnd.open, 0);
});

test("debounce merges a 1-frame cue into the previous neighbour, coverage and duration unchanged", () => {
  const oneFrame = 1 / 24;
  const track = mkTrack([
    { viseme: "A", startSec: 0, endSec: 0.5, open: 0.25, mood: "neutral", word: null },
    { viseme: "B", startSec: 0.5, endSec: 0.5 + oneFrame, open: 0, mood: "neutral", word: null },
    { viseme: "C", startSec: 0.5 + oneFrame, endSec: 1, open: 0.4, mood: "neutral", word: null },
  ]);
  const { track: out, mergedCount } = debounce(track, 2, 24);
  assert.equal(mergedCount, 1);
  assert.equal(out.cues.length, 2);
  assert.equal(out.cues[0].viseme, "A");
  assert.equal(out.cues[0].endSec, 0.5 + oneFrame);
  assert.equal(out.cues[1].startSec, 0.5 + oneFrame);
  assert.equal(out.cues[0].startSec, 0);
  assert.equal(out.cues[1].endSec, 1);
  assert.deepEqual(validateVisemeTrack(out), { ok: true, errors: [] });
});

test("debounce merges a short first cue into the next cue", () => {
  const oneFrame = 1 / 24;
  const track = mkTrack([
    { viseme: "B", startSec: 0, endSec: oneFrame, open: 0, mood: "neutral", word: null },
    { viseme: "A", startSec: oneFrame, endSec: 1, open: 0.25, mood: "neutral", word: null },
  ]);
  const { track: out, mergedCount } = debounce(track, 2, 24);
  assert.equal(mergedCount, 1);
  assert.equal(out.cues.length, 1);
  assert.equal(out.cues[0].viseme, "A");
  assert.equal(out.cues[0].startSec, 0);
  assert.equal(out.cues[0].endSec, 1);
});

test("Rhubarb JSON parsing from a canned sample fills gaps with X", () => {
  const parsed = {
    metadata: { soundFile: "vo.wav", duration: 1 },
    mouthCues: [
      { start: 0.1, end: 0.3, value: "A" },
      { start: 0.3, end: 0.45, value: "B" },
      { start: 0.6, end: 0.9, value: "G" },
    ],
  };
  const cues = parseRhubarbJson(parsed, {});
  assert.equal(cues[0].viseme, "X");
  assert.equal(cues[0].startSec, 0);
  assert.equal(cues[0].endSec, 0.1);
  assert.equal(cues[1].viseme, "A");
  assert.equal(cues[2].viseme, "B");
  assert.equal(cues[3].viseme, "X"); // 0.45..0.6 gap
  assert.equal(cues[4].viseme, "G");
  assert.equal(cues[5].viseme, "X");
  assert.equal(cues[5].endSec, 1);
  assert.equal(cues[4].open, 0.85);
});

test("Rhubarb JSON parsing rejects an unknown viseme value", () => {
  assert.throws(
    () => parseRhubarbJson({ metadata: { duration: 1 }, mouthCues: [{ start: 0, end: 0.5, value: "Z" }] }, {}),
    (err) => err.code === "VISEME_UNKNOWN" && err.path === "/mouthCues/0/value",
  );
});

test("transcript aligner is deterministic and covers the full duration", () => {
  const opts = { transcript: "Hello world, this is a test.", audioDurationSec: 2, id: "t1", fps: 24 };
  const a = alignTranscript(opts);
  const b = alignTranscript(opts);
  assert.equal(JSON.stringify(a), JSON.stringify(b), "same inputs must give a byte-identical track");
  assert.deepEqual(validateVisemeTrack(a), { ok: true, errors: [] });
  assert.equal(a.cues[0].startSec, 0);
  assert.equal(a.cues[a.cues.length - 1].endSec, 2);
  assert.equal(a.quality, "approximate");
  assert.equal(a.source.aligner, "transcript");
  assert.match(a.audioSha256, /^[0-9a-f]{64}$/);
  assert.equal(a.cues[0].word, "Hello");
  // Grapheme table spot checks.
  assert.deepEqual(wordToVisemes("mom"), ["B", "H", "B"]);
  assert.deepEqual(wordToVisemes("see"), ["F", "E"]);
  assert.deepEqual(wordToVisemes("boot"), ["B", "G", "D"]);
  assert.equal(estimateSyllables("hello"), 2);
  assert.equal(estimateSyllables("world"), 1);
});

test("energy fallback: tone bursts are C, silence is X, in the right places", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "hme-energy-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const wav = writeSyntheticWav(dir, { durationSec: 1, spans: [[0.3, 0.6], [0.7, 1]] });
  const track = alignEnergy({ audioPath: wav, id: "t1", fps: 24 });
  assert.deepEqual(validateVisemeTrack(track), { ok: true, errors: [] });
  assert.equal(track.quality, "approximate");
  assert.equal(track.source.aligner, "energy");
  assert.match(track.source.detail, /NOT recovered/);
  const at = (sec) => sampleAtFrame(track, Math.floor(sec * 24), 24).viseme;
  assert.equal(at(0.1), "X");
  assert.equal(at(0.45), "C");
  assert.equal(at(0.65), "X");
  assert.equal(at(0.85), "C");
  const speech = track.cues.filter((c) => c.viseme === "C");
  assert.equal(speech.length, 2);
  assert.ok(Math.abs(speech[0].startSec - 0.3) <= 0.03, `first speech starts ${speech[0].startSec}`);
  assert.ok(Math.abs(speech[0].endSec - 0.6) <= 0.03, `first speech ends ${speech[0].endSec}`);
  assert.ok(speech[0].open > 0.15 && speech[0].open <= 1);
});

test("energy fallback on all-silence audio is a single X cue", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "hme-energy-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const wav = writeSyntheticWav(dir, { durationSec: 0.5, spans: [] });
  const track = alignEnergy({ audioPath: wav, id: "t1", fps: 24 });
  assert.equal(track.cues.length, 1);
  assert.equal(track.cues[0].viseme, "X");
  assert.equal(track.cues[0].endSec, 0.5);
});

test("TTS adapter maps phonemes and words; unknown shape and missing timestamps are named errors", () => {
  const track = alignTts({
    phonemes: [
      { phoneme: "HH", startSec: 0, endSec: 0.1 },
      { phoneme: "AH0", startSec: 0.1, endSec: 0.3 },
      { phoneme: "M", startSec: 0.3, endSec: 0.5 },
    ],
    audioDurationSec: 0.5,
    id: "t1",
    fps: 24,
  });
  assert.equal(track.quality, "phoneme");
  assert.equal(track.cues[0].viseme, "X"); // HH -> rest
  assert.equal(track.cues[1].viseme, "A"); // AH0 -> A (stress digit stripped)
  assert.equal(track.cues[2].viseme, "B"); // M -> B
  assert.deepEqual(validateVisemeTrack(track), { ok: true, errors: [] });

  const words = alignTts({
    words: [{ word: "hi", startSec: 0, endSec: 0.4 }],
    audioDurationSec: 0.4,
    id: "t1",
    fps: 24,
  });
  assert.equal(words.quality, "approximate");
  assert.equal(words.cues[0].word, "hi");

  assert.throws(
    () => alignTts({ phonemes: [{ phoneme: "QQ", startSec: 0, endSec: 0.2 }], audioDurationSec: 0.2, id: "t1" }),
    (err) => err.code === "TTS_TIMESTAMP_UNKNOWN" && err.path === "/phonemes/0/phoneme",
  );
  assert.throws(
    () => alignTts({ audioDurationSec: 1, id: "t1" }),
    (err) => err.code === "TTS_NO_TIMESTAMPS",
  );
});

test("validation names gaps, overlaps, and unknown visemes with pointer paths", () => {
  const gap = mkTrack([
    { viseme: "A", startSec: 0, endSec: 0.4, open: 0.25, mood: "neutral", word: null },
    { viseme: "B", startSec: 0.5, endSec: 1, open: 0, mood: "neutral", word: null },
  ]);
  const gapErrs = validateVisemeTrack(gap).errors;
  assert.ok(gapErrs.some((e) => e.code === "VISEME_TRACK_GAP" && e.path === "/cues/1/startSec"), JSON.stringify(gapErrs));

  const overlap = mkTrack([
    { viseme: "A", startSec: 0, endSec: 0.6, open: 0.25, mood: "neutral", word: null },
    { viseme: "B", startSec: 0.5, endSec: 1, open: 0, mood: "neutral", word: null },
  ]);
  const overlapErrs = validateVisemeTrack(overlap).errors;
  assert.ok(overlapErrs.some((e) => e.code === "CUE_OVERLAP"), JSON.stringify(overlapErrs));

  const unknown = mkTrack([
    { viseme: "Z", startSec: 0, endSec: 1, open: 0, mood: "neutral", word: null },
  ]);
  const unknownErrs = validateVisemeTrack(unknown).errors;
  assert.ok(unknownErrs.some((e) => e.code === "VISEME_UNKNOWN" && e.path === "/cues/0/viseme"), JSON.stringify(unknownErrs));
});

test("buildTrack fills gaps so a hand-built track validates", () => {
  const track = buildTrack({
    id: "t1", audioId: "a1", audioSha256: sha, audioDurationSec: 1, fps: 24,
    aligner: "transcript", detail: "test", quality: "approximate",
    cues: [{ viseme: "A", startSec: 0.2, endSec: 0.8, open: 0.25, mood: "neutral", word: null }],
  });
  assert.equal(track.cues[0].viseme, "X");
  assert.equal(track.cues[2].viseme, "X");
  assert.equal(track.cues[2].endSec, 1);
  assert.deepEqual(validateVisemeTrack(track), { ok: true, errors: [] });
});

test("alignRhubarb throws RHUBARB_UNAVAILABLE for a missing binary path", () => {
  assert.throws(
    () => alignRhubarb({ audioPath: "nope.wav", transcript: "hi", id: "t1", rhubarbPath: "/nonexistent/rhubarb" }),
    (err) => err.code === "RHUBARB_UNAVAILABLE",
  );
});

test("Rhubarb end to end: binary runs and produces a valid phoneme track", (t) => {
  const binary = findRhubarb();
  if (!binary) {
    t.skip("Rhubarb binary not present (out/tools/rhubarb-1.13.0/, RHUBARB_BIN, or PATH)");
    return;
  }
  assert.equal(rhubarbVersion(binary), "1.13.0");
  const dir = mkdtempSync(join(tmpdir(), "hme-rhubarb-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const wav = writeSyntheticWav(dir, { durationSec: 1, spans: [[0.2, 0.8]] });
  const track = alignRhubarb({ audioPath: wav, transcript: "hello", id: "t1", fps: 24 });
  assert.deepEqual(validateVisemeTrack(track), { ok: true, errors: [] });
  assert.equal(track.quality, "phoneme");
  assert.equal(track.source.aligner, "rhubarb");
  assert.match(track.source.detail, /Rhubarb Lip Sync 1\.13\.0/);
  assert.equal(track.audioDurationSec, 1);
});
