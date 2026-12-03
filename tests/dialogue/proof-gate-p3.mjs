// P3 proof gate — 10 s two-character conversation at 24 fps (240 frames).
// Run: node --test tests/dialogue/proof-gate-p3.mjs
// Writes tests/dialogue/proof-gate-p3-result.json (the numbers) and
// out/dialogue/proof-gate-p3/*.wav (synthetic VO, generated here in pure
// JS — no paid TTS, no network).
//
// What it proves, end to end at compiled-frame level (NOT rendered
// pixels: the renderer does not yet read face.mouthShape/mouthOpen):
//   1. Synthetic VO (Milo 220 Hz, Nia 330 Hz) aligned twice per line —
//      transcript aligner (primary) and Rhubarb 1.13.0 (when present).
//   2. The real align.mjs tracks validate against validateBinding
//      (the contract check the mouth half could not run: it was built
//      before the schema file existed).
//   3. P1 compile (face reactions + independent body motion) with
//      dialogue applied LAST via applyDialogueToFrames.
//   4. Checks (a)-(f) from the gate brief, plus the energy fallback.
// Determinism: the whole gate runs twice inside the test and the two
// result objects must be byte-identical (canonical JSON, no timestamps).
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolveShow, canonicalStringify } from "../../src/show/resolver.mjs";
import { compileMotion } from "../../src/motion/compiler.mjs";
import { auditMotion } from "../../src/motion/audit.mjs";
import {
  alignTranscript, alignRhubarb, alignEnergy, debounce, findRhubarb,
  rhubarbVersion, validateVisemeTrack, estimateSyllables, sha256File,
} from "../../src/dialogue/align.mjs";
import { resolveMouth, sampleAtFrame } from "../../src/dialogue/mouth.mjs";
import {
  validateBinding, applyDialogueToFrames, attachDialogueToScene,
} from "../../src/dialogue/dialogue.mjs";

const FPS = 24;
const FRAMES = 240;
const DURATION_SEC = 10;
const SAMPLE_RATE = 16000;
const ROOT = new URL("../../", import.meta.url).pathname;
const FX = new URL("../show/fixtures/", import.meta.url);
const OUT_DIR = `${ROOT}out/dialogue/proof-gate-p3/`;
const RESULT_PATH = new URL("./proof-gate-p3-result.json", import.meta.url);

const LINES = [
  {
    instanceId: "milo-1",
    characterFile: "character-milo.json",
    transcript: "Hello Nia, look at the red ball.",
    freqHz: 220,
    startFrame: 0,
    audioId: "milo-line.wav",
    mood: "happy",
  },
  {
    instanceId: "nia-1",
    characterFile: "character-nia.json",
    transcript: "I see it! It is so big and round.",
    freqHz: 330,
    startFrame: 120,
    audioId: "nia-line.wav",
    mood: "happy",
  },
];
const LINE_SEC = 5;

const load = (name) => JSON.parse(readFileSync(new URL(name, FX), "utf8"));
const sha256 = (text) => createHash("sha256").update(text, "utf8").digest("hex");

// ---------------------------------------------------------------------------
// Synthetic VO: 16-bit PCM WAV, pure JS. Each word gets a span
// proportional to its syllables (the same model the transcript aligner
// uses, so bursts and track word spans agree); tone sounds for the
// first 78% of the span, silence for the last 22% (a word gap). The
// tone is fundamental + harmonics with a per-syllable harmonic mix,
// 15 ms attack/decay ramps. Fully deterministic: no Math.random.
// Returns { samples: Float32Array, bursts: [{startSec, endSec}] }.
// ---------------------------------------------------------------------------
function synthLine(line) {
  const words = line.transcript.split(/\s+/).filter(Boolean);
  const syllables = words.map((w) => estimateSyllables(w));
  const total = syllables.reduce((a, b) => a + b, 0);
  const n = Math.round(LINE_SEC * SAMPLE_RATE);
  const samples = new Float32Array(n);
  const bursts = [];
  let cursor = 0;
  words.forEach((word, wi) => {
    const wordSec = (LINE_SEC * syllables[wi]) / total;
    const toneSec = wordSec * 0.78;
    const toneSamples = Math.floor(toneSec * SAMPLE_RATE);
    const start = cursor;
    const end = start + toneSamples;
    bursts.push({ startSec: start / SAMPLE_RATE, endSec: end / SAMPLE_RATE, word });
    const pitchShift = 1 + 0.02 * ((wi % 3) - 1);
    const f0 = line.freqHz * pitchShift;
    const ramp = Math.round(0.015 * SAMPLE_RATE);
    const sylSpan = toneSamples / syllables[wi];
    for (let s = 0; s < toneSamples; s += 1) {
      const t = s / SAMPLE_RATE;
      const syl = Math.min(syllables[wi] - 1, Math.floor(s / sylSpan));
      // Alternate harmonic mix per syllable: even = open, odd = bright.
      const amps = syl % 2 === 0 ? [0.5, 0.25, 0.08] : [0.4, 0.12, 0.22];
      const wobble = 1 + 0.01 * Math.sin(2 * Math.PI * 3 * t);
      let v = 0;
      for (let h = 0; h < 3; h += 1) v += amps[h] * Math.sin(2 * Math.PI * f0 * (h + 1) * wobble * t);
      const env = Math.min(1, s / ramp, (toneSamples - s) / ramp);
      samples[start + s] = 0.55 * v * env;
    }
    cursor += Math.round(wordSec * SAMPLE_RATE);
  });
  return { samples, bursts };
}

function writeWav(path, samples) {
  const n = samples.length;
  const buf = Buffer.alloc(44 + n * 2);
  buf.write("RIFF", 0, "ascii");
  buf.writeUInt32LE(36 + n * 2, 4);
  buf.write("WAVE", 8, "ascii");
  buf.write("fmt ", 12, "ascii");
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(1, 22); // mono
  buf.writeUInt32LE(SAMPLE_RATE, 24);
  buf.writeUInt32LE(SAMPLE_RATE * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36, "ascii");
  buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i += 1) {
    const v = Math.max(-1, Math.min(1, samples[i]));
    buf.writeInt16LE(Math.round(v * 32767), 44 + i * 2);
  }
  writeFileSync(path, buf);
}

// Cue containing time t (same centre rule the samplers use, at 10 ms).
function cueAtTime(track, t) {
  const cue = track.cues.find((c) => t >= c.startSec && t < c.endSec);
  return cue ?? track.cues[track.cues.length - 1];
}

function minCueRunFrames(track, fps = FPS) {
  return Math.min(...track.cues.map((c) => (c.endSec - c.startSec) * fps));
}

function trackSummary(track) {
  const nonX = track.cues.filter((c) => c.viseme !== "X").reduce((a, c) => a + (c.endSec - c.startSec), 0);
  return {
    id: track.id,
    aligner: track.source.aligner,
    quality: track.quality,
    cues: track.cues.length,
    durationSec: track.audioDurationSec,
    minCueRunFrames: Number(minCueRunFrames(track).toFixed(3)),
    nonXSec: Number(nonX.toFixed(3)),
    nonXFraction: Number((nonX / track.audioDurationSec).toFixed(3)),
    audioSha256: track.audioSha256.slice(0, 16),
  };
}

// ---------------------------------------------------------------------------
// The gate, run end to end. Returns the result object (no timestamps).
// ---------------------------------------------------------------------------
function runGate() {
  mkdirSync(OUT_DIR, { recursive: true });

  // --- 1. Synthetic VO -----------------------------------------------------
  const audio = {};
  const allBursts = []; // ground truth, in combined-10s time
  const combined = new Float32Array(DURATION_SEC * SAMPLE_RATE);
  LINES.forEach((line, li) => {
    const { samples, bursts } = synthLine(line);
    const path = `${OUT_DIR}${line.audioId}`;
    writeWav(path, samples);
    combined.set(samples, li * LINE_SEC * SAMPLE_RATE);
    bursts.forEach((b) => allBursts.push({ ...b, startSec: b.startSec + li * LINE_SEC, endSec: b.endSec + li * LINE_SEC }));
    audio[line.instanceId] = { file: line.audioId, path, sha256: sha256File(path), bursts: bursts.length };
  });
  writeWav(`${OUT_DIR}conversation-10s.wav`, combined);
  audio.combined = { file: "conversation-10s.wav", sha256: sha256File(`${OUT_DIR}conversation-10s.wav`) };

  // --- 2. Align each line twice -------------------------------------------
  const rhubarbBin = findRhubarb();
  const rhubarbRan = Boolean(rhubarbBin);
  const tracks = {};
  for (const line of LINES) {
    const base = {
      audioPath: `${OUT_DIR}${line.audioId}`,
      audioId: line.audioId,
      fps: FPS,
      mood: line.mood,
    };
    const transcript = debounce(alignTranscript({ ...base, transcript: line.transcript, id: `${line.instanceId}-transcript` }), 2, FPS).track;
    const entry = { transcript };
    if (rhubarbRan) {
      try {
        entry.rhubarb = debounce(alignRhubarb({ ...base, transcript: line.transcript, id: `${line.instanceId}-rhubarb` }), 2, FPS).track;
        entry.rhubarbError = null;
      } catch (err) {
        entry.rhubarb = null;
        entry.rhubarbError = `${err.code ?? "RHUBARB_ERROR"}: ${err.message}`;
      }
    } else {
      entry.rhubarb = null;
      entry.rhubarbError = "binary absent";
    }
    tracks[line.instanceId] = entry;
  }
  // Both tracks must validate, cover the full duration, debounce >= 2f.
  const trackChecks = {};
  for (const line of LINES) {
    for (const kind of ["transcript", "rhubarb"]) {
      const track = tracks[line.instanceId][kind];
      if (!track) continue;
      const check = validateVisemeTrack(track);
      trackChecks[`${line.instanceId}/${kind}`] = {
        validates: check.ok,
        errors: check.errors,
        minCueRunFrames: Number(minCueRunFrames(track).toFixed(3)),
        minRunAtLeast2Frames: minCueRunFrames(track) >= 2 - 1e-9,
        summary: trackSummary(track),
      };
    }
  }

  // --- Contract check: validateBinding accepts real align.mjs tracks ------
  const contract = { validateBindingAcceptsAlignerTracks: true, details: [] };
  for (const line of LINES) {
    for (const kind of ["transcript", "rhubarb"]) {
      const track = tracks[line.instanceId][kind];
      if (!track) continue;
      const binding = {
        audioId: line.audioId,
        startFrame: line.startFrame,
        visemeTrackId: track.id,
        instanceId: line.instanceId,
      };
      try {
        const valid = validateBinding(binding, track, {
          fps: FPS, durationFrames: FRAMES,
          instanceIds: LINES.map((l) => l.instanceId),
          audioIds: LINES.map((l) => l.audioId),
        });
        contract.details.push({
          track: track.id, aligner: kind, accepted: true,
          endFrame: valid.endFrame, frames: valid.frames,
        });
      } catch (err) {
        contract.validateBindingAcceptsAlignerTracks = false;
        contract.details.push({ track: track.id, aligner: kind, accepted: false, error: `${err.code}: ${err.message}` });
      }
    }
  }

  // --- 3. Compile the scene with P1 directives -----------------------------
  const bible = load("bible.json");
  const miloChar = load("character-milo.json");
  const niaChar = load("character-nia.json");
  const episode = load("episode.json");
  const sceneMilo = load("scene-milo.json");
  const sceneNia = load("scene-nia.json");
  const characters = { "milo-1": miloChar, "nia-1": niaChar };

  // One conversation scene built from the two P0 fixture scenes: Milo
  // stands at (900, 500), Nia at (1250, 500), both H=400.
  const niaNode = JSON.parse(JSON.stringify(sceneNia.nodes.find((n) => n.id === "nia")));
  niaNode.box = { ...niaNode.box, x: 1250, y: 500 };
  niaNode.rig = { ...niaNode.rig, shoulder: [1350, 600] };
  const conversationScene = {
    ...JSON.parse(JSON.stringify(sceneMilo)),
    meta: { ...sceneMilo.meta, id: "scene-conversation", duration: FRAMES, notes: "P3 proof gate: Milo + Nia conversation, built from P0 fixtures scene-milo + scene-nia." },
    nodes: [
      JSON.parse(JSON.stringify(sceneMilo.nodes.find((n) => n.id === "title"))),
      JSON.parse(JSON.stringify(sceneMilo.nodes.find((n) => n.id === "milo"))),
      niaNode,
    ],
    palette: { ...sceneMilo.palette, ...sceneNia.palette },
    timeline: [],
  };
  const conversationEpisode = JSON.parse(JSON.stringify(episode));
  conversationEpisode.scenes = [{
    id: "s-conv",
    sceneId: "scene-conversation",
    file: "scene-conversation.json",
    transition: { type: "cut", durationFrames: 0 },
    cast: [
      { characterId: "milo", instanceId: "milo-1", node: "milo", override: { costumeVariant: "red-shirt", expression: "happy", pose: "idle", position: { x: 900, y: 500 } } },
      { characterId: "nia", instanceId: "nia-1", node: "nia", override: { expression: "happy", pose: "idle", position: { x: 1250, y: 500 } } },
    ],
  }];
  const { bundle } = resolveShow({
    bible, characters: [miloChar, niaChar], episode: conversationEpisode,
    scenesById: new Map([["scene-conversation", conversationScene]]),
  });

  // Face and body move independently, on different channels.
  // P1 LIMIT FOUND BY THIS GATE: detectCollisions in compiler.mjs is
  // instance-blind — channels are global, so two characters cannot own
  // the same channel (face, head) in overlapping frames. Milo owning
  // face 0-119 while Nia reacts (face) 0-119 is a CHANNEL_COLLISION,
  // and so is Milo face + Nia face 120-239. The split below works
  // within the compiler as it stands: Milo owns face/head 0-119
  // (happy while speaking, turning around), Nia reacts with her arm
  // (wave) while Milo speaks; then Nia owns face 120-239 (surprised
  // -> happy while speaking, presenting with her left arm) while Milo
  // looks at her (head). Each character's face still changes during
  // its own speaking window, with the body/root on another channel.
  const directives = [
    { on: "milo-1", do: "face", expression: "neutral", t0: 0, t1: 23 },
    { on: "milo-1", do: "face", expression: "happy", t0: 24, t1: 119 },
    { on: "milo-1", do: "turn_around", degrees: 180, t0: 0, t1: 119 },
    { on: "milo-1", do: "look_at", target: "nia-1", t0: 120, t1: 239 },
    { on: "nia-1", do: "gesture", pose: "wave", arm: "right", t0: 0, t1: 119 },
    { on: "nia-1", do: "face", expression: "surprised", t0: 120, t1: 143 },
    { on: "nia-1", do: "face", expression: "happy", t0: 144, t1: 239 },
    { on: "nia-1", do: "gesture", pose: "present", arm: "left", t0: 120, t1: 239 },
  ];
  const compiled = compileMotion({ bundle, scene: JSON.parse(JSON.stringify(conversationScene)), directives, fps: FPS });
  const framesBefore = compiled.frames;

  // --- Dialogue LAST: transcript tracks into the compiled frames ---------
  const bindings = LINES.map((line) => ({
    audioId: line.audioId,
    startFrame: line.startFrame,
    visemeTrackId: tracks[line.instanceId].transcript.id,
    instanceId: line.instanceId,
  }));
  let frames = framesBefore;
  const validatedBindings = [];
  for (const line of LINES) {
    const binding = bindings.find((b) => b.instanceId === line.instanceId);
    validatedBindings.push(validateBinding(binding, tracks[line.instanceId].transcript, {
      fps: FPS, durationFrames: FRAMES,
      instanceIds: LINES.map((l) => l.instanceId), audioIds: LINES.map((l) => l.audioId),
    }));
    frames = applyDialogueToFrames(frames, binding, tracks[line.instanceId].transcript, characters[line.instanceId]);
  }
  // Rhubarb variant of the same compiled frames (secondary path).
  let framesRhubarb = null;
  if (rhubarbRan && tracks["milo-1"].rhubarb && tracks["nia-1"].rhubarb) {
    framesRhubarb = framesBefore;
    for (const line of LINES) {
      framesRhubarb = applyDialogueToFrames(
        framesRhubarb,
        { audioId: line.audioId, startFrame: line.startFrame, visemeTrackId: tracks[line.instanceId].rhubarb.id, instanceId: line.instanceId },
        tracks[line.instanceId].rhubarb, characters[line.instanceId],
      );
    }
  }
  // Bindings recorded as start markers in the scene + sidecar (the
  // hme.scene/1.0 schema has no field for a full binding).
  let sceneWithDialogue = compiled.scene;
  let sidecar = null;
  for (const binding of validatedBindings) {
    const attached = attachDialogueToScene(sceneWithDialogue, binding, {
      track: tracks[binding.instanceId].transcript,
      context: { fps: FPS, durationFrames: FRAMES },
    });
    sceneWithDialogue = attached.scene;
    sidecar = attached.sidecar;
  }

  // --- Checks ---------------------------------------------------------------
  const checks = {};

  // (a) Mouth matches phonemes: every frame in each speaking window,
  //     applied mouthShape/mouthOpen === resolveMouth(viseme at frame).
  const checkA = { pass: true, mismatches: 0, framesChecked: 0, perLine: {} };
  for (const line of LINES) {
    const track = tracks[line.instanceId].transcript;
    let mism = 0;
    let n = 0;
    for (let f = line.startFrame; f < line.startFrame + 120; f += 1) {
      const rel = f - line.startFrame;
      const cue = sampleAtFrame(track, rel, FPS);
      const expected = resolveMouth(cue.viseme, cue.mood ?? "neutral", characters[line.instanceId]);
      const got = frames[line.instanceId][f].face;
      n += 1;
      if (got.mouthShape !== expected.mouthShape || got.mouthOpen !== expected.mouthOpen) mism += 1;
    }
    checkA.perLine[line.instanceId] = { framesChecked: n, mismatches: mism };
    checkA.framesChecked += n;
    checkA.mismatches += mism;
  }
  checkA.pass = checkA.mismatches === 0;
  checks.a_mouthMatchesPhonemes = checkA;

  // (b) Faces react while speaking; body/root driven by another directive.
  const miloExprs = frames["milo-1"].slice(0, 120).map((s) => s.face.expression);
  const niaExprsSpeak = frames["nia-1"].slice(120, 240).map((s) => s.face.expression);
  const niaExprsListen = frames["nia-1"].slice(0, 120).map((s) => s.face.expression);
  const miloRot = (f) => frames["milo-1"][f].root.rotationDeg;
  const niaWave = frames["nia-1"].slice(0, 120).map((s) => `${s.arms.right.targetUnits.x},${s.arms.right.targetUnits.y}`);
  const niaPresent = frames["nia-1"].slice(120, 240).map((s) => `${s.arms.left.targetUnits.x},${s.arms.left.targetUnits.y}`);
  const checkB = {
    pass: true,
    milo: {
      speakingWindow: [0, 119],
      expressionsSeen: [...new Set(miloExprs)],
      expressionAtFrame0: miloExprs[0],
      expressionAtFrame24: miloExprs[24],
      expressionAtFrame119: miloExprs[119],
      expressionChangesDuringSpeakingWindow: new Set(miloExprs).size > 1,
      bodyDirective: "turn_around 180deg (root/head)",
      rootRotationDegAtFrame0: miloRot(0),
      rootRotationDegAtFrame119: miloRot(119),
      rootRotationChanged: miloRot(0) !== miloRot(119),
    },
    nia: {
      speakingWindow: [120, 239],
      expressionsSeenWhileSpeaking: [...new Set(niaExprsSpeak)],
      expressionAtFrame120: niaExprsSpeak[0],
      expressionAtFrame144: niaExprsSpeak[24],
      expressionChangesDuringSpeakingWindow: new Set(niaExprsSpeak).size > 1,
      expressionsWhileListening: [...new Set(niaExprsListen)],
      listeningReactionNote: "Nia's listening reaction is her wave (arms.right), not a face change: the P1 collision model is instance-blind, so she cannot own the face channel while Milo does (see compile directives comment).",
      bodyDirectiveWhileListening: "gesture wave right arm (arms.right)",
      distinctRightArmTargetsWhileWaving: new Set(niaWave).size,
      rightArmTargetAtFrame0: niaWave[0],
      rightArmTargetAtFrame60: niaWave[60],
      rightArmMoved: new Set(niaWave).size > 1,
      bodyDirectiveWhileSpeaking: "gesture present left arm (arms.left)",
      distinctLeftArmTargetsWhilePresenting: new Set(niaPresent).size,
      leftArmMovedWhileSpeaking: new Set(niaPresent).size > 1,
    },
  };
  checkB.pass =
    checkB.milo.expressionChangesDuringSpeakingWindow &&
    checkB.milo.rootRotationChanged &&
    checkB.nia.expressionChangesDuringSpeakingWindow &&
    checkB.nia.expressionsSeenWhileSpeaking.includes("surprised") &&
    checkB.nia.expressionsSeenWhileSpeaking.includes("happy") &&
    checkB.nia.rightArmMoved &&
    checkB.nia.leftArmMovedWhileSpeaking;
  checks.b_facesReactWhileBodyMoves = checkB;

  // (c) No strobing: minimum mouth run length >= 2 frames, whole 240.
  const mouthRun = (states) => {
    const runs = [];
    let cur = null;
    let len = 0;
    for (const s of states) {
      const key = `${s.face.mouthShape ?? "none"}:${s.face.mouthOpen}`;
      if (key === cur) len += 1;
      else {
        if (cur !== null) runs.push(len);
        cur = key;
        len = 1;
      }
    }
    if (cur !== null) runs.push(len);
    return runs;
  };
  const checkC = { pass: true, perInstance: {} };
  for (const line of LINES) {
    const runs = mouthRun(frames[line.instanceId]);
    checkC.perInstance[line.instanceId] = {
      runs: runs.length,
      minRunFrames: Math.min(...runs),
      oneFrameRuns: runs.filter((r) => r === 1).length,
    };
    if (Math.min(...runs) < 2) checkC.pass = false;
  }
  checks.c_noStrobing = checkC;

  // (e) No NaN/undefined mouth values; speaking mouths actually move.
  const checkE = { pass: true, perLine: {}, undefinedMouthShapeOutsideWindows: 0, nanOrUndefinedMouthOpen: 0 };
  for (const line of LINES) {
    const track = tracks[line.instanceId].transcript;
    let nonX = 0;
    let n = 0;
    let bad = 0;
    for (let f = line.startFrame; f < line.startFrame + 120; f += 1) {
      const cue = sampleAtFrame(track, f - line.startFrame, FPS);
      const face = frames[line.instanceId][f].face;
      n += 1;
      if (cue.viseme !== "X") nonX += 1;
      if (typeof face.mouthShape !== "string" || !Number.isFinite(face.mouthOpen) || face.mouthOpen < 0 || face.mouthOpen > 1) bad += 1;
    }
    checkE.perLine[line.instanceId] = {
      framesInWindow: n,
      nonXFrames: nonX,
      nonXFraction: Number((nonX / n).toFixed(3)),
      nonXAtLeast50Percent: nonX / n >= 0.5,
      badMouthValues: bad,
    };
    if (nonX / n < 0.5 || bad > 0) checkE.pass = false;
  }
  for (const line of LINES) {
    for (const s of frames[line.instanceId]) {
      if (typeof s.face.mouthOpen !== "number" || !Number.isFinite(s.face.mouthOpen)) checkE.nanOrUndefinedMouthOpen += 1;
      const inWindow = s.frame >= line.startFrame && s.frame < line.startFrame + 120;
      if (!inWindow && s.face.mouthShape === undefined) checkE.undefinedMouthShapeOutsideWindows += 1;
    }
  }
  // Rhubarb non-X fraction is reported, not gated: Rhubarb on pure
  // synthetic tones is X-heavy (known from the aligner half); the
  // gate's speaking-mouth requirement is carried by the transcript
  // track above.
  checkE.rhubarbNonXFraction = {};
  for (const line of LINES) {
    const track = tracks[line.instanceId].rhubarb;
    if (!track) continue;
    const nonX = track.cues.filter((c) => c.viseme !== "X").reduce((a, c) => a + (c.endSec - c.startSec), 0);
    checkE.rhubarbNonXFraction[line.instanceId] = Number((nonX / track.audioDurationSec).toFixed(3));
  }
  if (checkE.nanOrUndefinedMouthOpen > 0) checkE.pass = false;
  checks.e_noNanAndMouthsMove = checkE;

  // (f) P1 audit clean: compiler's own audit + re-run on dialogue frames.
  const rigs = {};
  for (const entry of bundle.scenes[0].cast) rigs[entry.instanceId] = entry.rig;
  const checkF = { pass: true, compilerAudit: {}, dialogueFramesAudit: {} };
  for (const line of LINES) {
    const pre = compiled.report.audit[line.instanceId];
    const post = auditMotion(frames[line.instanceId], rigs[line.instanceId], 400);
    checkF.compilerAudit[line.instanceId] = {
      errors: pre.errors.length, warnings: pre.warnings.length, metrics: pre.metrics,
    };
    checkF.dialogueFramesAudit[line.instanceId] = {
      errors: post.errors.length, warnings: post.warnings.length,
      errorCodes: post.errors.map((e) => e.code), metrics: post.metrics,
    };
    if (pre.errors.length > 0 || post.errors.length > 0) checkF.pass = false;
  }
  checks.f_p1AuditClean = checkF;

  // (5) Energy fallback: same WAVs, NO transcript.
  const fallback = { pass: true, perLine: {}, combined: null };
  const energyAgreement = (track, burstList, durationSec) => {
    // 10 ms windows: (energy viseme is C) must match (ground-truth burst).
    const step = 0.01;
    let agree = 0;
    let total = 0;
    let cInBurst = 0;
    let burstWindows = 0;
    let xInSilence = 0;
    let silenceWindows = 0;
    for (let t = step / 2; t < durationSec; t += step) {
      const burst = burstList.some((b) => t >= b.startSec && t < b.endSec);
      const isC = cueAtTime(track, t).viseme === "C";
      total += 1;
      if (isC === burst) agree += 1;
      if (burst) {
        burstWindows += 1;
        if (isC) cInBurst += 1;
      } else {
        silenceWindows += 1;
        if (!isC) xInSilence += 1;
      }
    }
    return {
      windows: total,
      agreement: Number((agree / total).toFixed(3)),
      cInBurstFraction: Number((cInBurst / Math.max(1, burstWindows)).toFixed(3)),
      xInSilenceFraction: Number((xInSilence / Math.max(1, silenceWindows)).toFixed(3)),
    };
  };
  for (const line of LINES) {
    const track = debounce(alignEnergy({
      audioPath: `${OUT_DIR}${line.audioId}`, id: `${line.instanceId}-energy`, audioId: line.audioId, fps: FPS, mood: "neutral",
    }), 2, FPS).track;
    const check = validateVisemeTrack(track);
    const localBursts = allBursts.filter((b) => b.startSec >= (line.startFrame / FPS) && b.startSec < ((line.startFrame + 120) / FPS))
      .map((b) => ({ startSec: b.startSec - line.startFrame / FPS, endSec: b.endSec - line.startFrame / FPS }));
    const agreement = energyAgreement(track, localBursts, LINE_SEC);
    fallback.perLine[line.instanceId] = {
      validates: check.ok,
      minCueRunFrames: Number(minCueRunFrames(track).toFixed(3)),
      summary: trackSummary(track),
      quality: track.quality,
      phonemesClaimed: false,
      ...agreement,
    };
    if (!check.ok || agreement.agreement < 0.85) fallback.pass = false;
  }
  const combinedTrack = debounce(alignEnergy({
    audioPath: `${OUT_DIR}conversation-10s.wav`, id: "conversation-energy", audioId: "conversation-10s.wav", fps: FPS, mood: "neutral",
  }), 2, FPS).track;
  fallback.combined = {
    validates: validateVisemeTrack(combinedTrack).ok,
    minCueRunFrames: Number(minCueRunFrames(combinedTrack).toFixed(3)),
    summary: trackSummary(combinedTrack),
    ...energyAgreement(combinedTrack, allBursts, DURATION_SEC),
  };
  if (!fallback.combined.validates || fallback.combined.agreement < 0.85) fallback.pass = false;
  checks.fallbackEnergyNoTranscript = fallback;

  const result = {
    gate: "P3 proof gate",
    level: "compiled-frame (not rendered pixels: renderer does not yet read face.mouthShape/mouthOpen)",
    fps: FPS,
    frames: FRAMES,
    durationSec: DURATION_SEC,
    lines: LINES.map((l) => ({ instanceId: l.instanceId, transcript: l.transcript, freqHz: l.freqHz, startFrame: l.startFrame, audioId: l.audioId, mood: l.mood })),
    audio: {
      sampleRate: SAMPLE_RATE,
      files: {
        "milo-line.wav": audio["milo-1"].sha256,
        "nia-line.wav": audio["nia-1"].sha256,
        "conversation-10s.wav": audio.combined.sha256,
      },
      burstsPerLine: { "milo-1": audio["milo-1"].bursts, "nia-1": audio["nia-1"].bursts },
    },
    rhubarb: {
      ran: rhubarbRan,
      version: rhubarbRan ? rhubarbVersion(rhubarbBin) : null,
      binary: rhubarbRan ? rhubarbBin : null,
      errors: Object.fromEntries(LINES.map((l) => [l.instanceId, tracks[l.instanceId].rhubarbError])),
    },
    alignersUsed: ["transcript (primary)", ...(rhubarbRan ? ["rhubarb (secondary)"] : []), "energy (fallback only)"],
    trackChecks,
    contract,
    compile: {
      directives,
      framesPerInstance: Object.fromEntries(Object.entries(framesBefore).map(([k, v]) => [k, v.length])),
      framesStart: compiled.report.framesStart,
      framesEnd: compiled.report.framesEnd,
      collisions: compiled.report.collisions,
      warnings: compiled.report.warnings,
      sceneValidAfterDialogueMarkers: sceneWithDialogue.events.filter((e) => e.id.startsWith("dialogue-")).length,
    },
    dialogue: {
      bindings: validatedBindings.map((b) => ({ ...b })),
      sidecarSchema: sidecar.schema,
      sidecarBindings: sidecar.bindings.length,
      appliedLast: true,
      rhubarbFramesBuilt: framesRhubarb !== null,
    },
    checks,
    gaps: [
      "Renderer does not yet read face.mouthShape/mouthOpen: this gate is at compiled-frame level, not rendered pixels.",
      "P1 compiler channel collisions are instance-blind (detectCollisions in compiler.mjs never compares directive `on`): two characters cannot own the same channel (face/head) in overlapping frames. Milo face + Nia react over 0-119, and Milo face + Nia face over 120-239, are CHANNEL_COLLISION. The gate works around it by splitting face ownership by turn; a real overlapping two-character face scene needs a compiler fix.",
      "Full dialogue bindings live in the sidecar/report (hme.dialogue-binding/1.0), not in hme.scene/1.0 — no schema change was made; the scene carries only dialogue-<instanceId> start-marker events.",
      "Rhubarb on synthetic pure-tone VO is X-heavy (see checks.e_noNanAndMouthsMove.rhubarbNonXFraction); its phoneme quality on real recorded VO is not proven by this gate.",
      "Outside speaking windows face.mouthShape is undefined (the P1 face primitive writes expression/mouthOpen/eyeClose only); the renderer falls back to the expression's mouth there.",
    ],
  };
  result.pass = Object.values(checks).every((c) => c.pass)
    && contract.validateBindingAcceptsAlignerTracks
    && Object.values(trackChecks).every((c) => c.validates && c.minRunAtLeast2Frames);
  return result;
}

// (d) No drift: the whole gate runs twice; result JSON byte-identical.
test("P3 proof gate: 10s two-character conversation, 240 frames", () => {
  const first = runGate();
  const second = runGate();
  const a = canonicalStringify(first);
  const b = canonicalStringify(second);
  const determinism = {
    pass: a === b,
    canonicalSha256: sha256(a),
    runsCompared: 2,
  };
  first.checks.d_noDrift = determinism;
  // Recompute the top-level pass now that (d) is in.
  first.pass = first.pass && determinism.pass;
  writeFileSync(RESULT_PATH, `${JSON.stringify(first, null, 2)}\n`, "utf8");
  assert.equal(a, b, "gate must be deterministic across two runs");
  assert.ok(first.pass, `proof gate failed: ${JSON.stringify(first.checks, null, 2)}`);
  assert.ok(first.contract.validateBindingAcceptsAlignerTracks, "validateBinding must accept real align.mjs tracks");
});

test("P3 proof gate result file is present and self-consistent", () => {
  assert.ok(existsSync(RESULT_PATH), "result JSON must exist after the gate test");
  const result = JSON.parse(readFileSync(RESULT_PATH, "utf8"));
  assert.equal(result.fps, 24);
  assert.equal(result.frames, 240);
  assert.equal(result.pass, true);
  assert.equal(result.rhubarb.ran, true, "Rhubarb binary is expected in out/tools/ for this gate");
});
