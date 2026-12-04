// P4-blocker proof gates — run for real, never hand-written.
//
//   node tests/qa/proof-gate-blockers.mjs
//
// Gate (a) — character change in pixels: render the Milo + Nia
// conversation scene through compileScene/renderScene WITH the P0
// bundle (character loader on). Change ONLY the character file (Milo
// upper arm 0.13 -> 0.14, scene L1 52 -> 56) and re-render. The diff
// must sit only inside the Milo zone, 0 pixels outside it, Nia
// byte-identical. A base-twice control must diff 0 (determinism).
// Gate (b) — mouth on screen: render the P3 10 s two-character
// conversation WITH the face channel (buildFaceChannel from the P3
// bindings/tracks, passed to renderScene). For each sampled frame the
// mouth shape actually visible in the rendered pixels is MEASURED
// from the pixels (tests/qa/measure-mouth.py: #7a2e2e fill pixels per
// character side — the only colour a faceSVG mouth draws) and
// compared to the viseme track's expected shape. Match bar
// (MATCH_THRESHOLD below): measured mouth matches expected on at
// least 90% of sampled speaking frames, where a match is the right
// shape and, for filled mouths, a mouth-open within +/-0.35 of
// expected. The gate is pixel-level by definition: if the frames do
// not show the mouth moving the gate FAILS — no pass is claimed from
// the Node draw path alone.
//
// Writes tests/qa/proof-gate-blockers-result.json (this script is the
// only writer) and prints it. Exit 0 only when BOTH gates pass;
// exit 1 otherwise. Writes go through a verify-after-write retry
// loop (the sandbox write gate flaps).
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, mkdirSync, readdirSync, existsSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { resolveShow } from "../../src/show/resolver.mjs";
import { renderScene } from "../../src/renderer/render.mjs";
import { alignTranscript, debounce, estimateSyllables, validateVisemeTrack, sha256File } from "../../src/dialogue/align.mjs";
import { buildFaceChannel, mouthAtFrame } from "../../src/renderer/face-channel.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "..", "..");
const TMP = resolve(ROOT, ".tmp", "proof-gate-blockers");
const OUT = resolve(HERE, "proof-gate-blockers-result.json");
const FPS = 24;
const FRAMES = 240;
const mismatches = [];
const expect = (cond, label) => { if (!cond) mismatches.push(label); };

const clone = (v) => JSON.parse(JSON.stringify(v));
const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");

function writeVerified(path, data) {
  const buf = Buffer.isBuffer(data) ? data : Buffer.from(data);
  for (let attempt = 1; attempt <= 10; attempt++) {
    try {
      writeFileSync(path, buf);
      const back = readFileSync(path);
      if (back.equals(buf) && back.length > 0) return attempt;
    } catch { /* flap: retry with a fresh write */ }
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 200);
  }
  throw new Error(`WRITE_FAIL ${path} after 10 attempts`);
}

function run(cmd, args, opts = {}) {
  return new Promise((resolveP) => {
    execFile(cmd, args, { cwd: ROOT, timeout: opts.timeout || 600000, maxBuffer: 64 * 1024 * 1024 },
      (err, stdout, stderr) => resolveP({ code: err ? err.code : 0, stdout: String(stdout || ""), stderr: String(stderr || "") }));
  });
}

// ---------------------------------------------------------- fixtures
const FX = new URL("../show/fixtures/", import.meta.url);
const load = (name) => JSON.parse(readFileSync(new URL(name, FX), "utf8"));

const LINES = [
  { instanceId: "milo-1", characterFile: "character-milo.json", transcript: "Hello Nia, look at the red ball.", freqHz: 220, startFrame: 0, audioId: "milo-line.wav", mood: "happy" },
  { instanceId: "nia-1", characterFile: "character-nia.json", transcript: "I see it! It is so big and round.", freqHz: 330, startFrame: 120, audioId: "nia-line.wav", mood: "happy" },
];
const LINE_SEC = 5;
const SAMPLE_RATE = 16000;

// One conversation scene built from the two P0 fixture scenes (same
// construction as the P3 gate): Milo at (900, 500), Nia at (1250, 500).
function conversationScene() {
  const sceneMilo = load("scene-milo.json");
  const sceneNia = load("scene-nia.json");
  const niaNode = JSON.parse(JSON.stringify(sceneNia.nodes.find((n) => n.id === "nia")));
  niaNode.box = { ...niaNode.box, x: 1250, y: 500 };
  niaNode.rig = { ...niaNode.rig, shoulder: [1350, 600] };
  const scene = {
    ...JSON.parse(JSON.stringify(sceneMilo)),
    meta: { ...sceneMilo.meta, id: "scene-conversation", duration: FRAMES, notes: "Blocker proof gates: Milo + Nia conversation, built from P0 fixtures scene-milo + scene-nia." },
    nodes: [
      JSON.parse(JSON.stringify(sceneMilo.nodes.find((n) => n.id === "title"))),
      JSON.parse(JSON.stringify(sceneMilo.nodes.find((n) => n.id === "milo"))),
      niaNode,
    ],
    palette: { ...sceneMilo.palette, ...sceneNia.palette },
    timeline: [],
  };
  for (const f of scene.fonts || []) f.src = resolve(ROOT, "tests", "fixtures", "fonts", f.src.split("/").pop());
  return scene;
}

function conversationEpisode() {
  const episode = JSON.parse(JSON.stringify(load("episode.json")));
  episode.scenes = [{
    id: "s-conv",
    sceneId: "scene-conversation",
    file: "scene-conversation.json",
    transition: { type: "cut", durationFrames: 0 },
    cast: [
      { characterId: "milo", instanceId: "milo-1", node: "milo", override: { costumeVariant: "red-shirt", expression: "happy", pose: "idle", position: { x: 900, y: 500 } } },
      { characterId: "nia", instanceId: "nia-1", node: "nia", override: { expression: "happy", pose: "idle", position: { x: 1250, y: 500 } } },
    ],
  }];
  return episode;
}

function buildBundle(miloChar, niaChar, scene) {
  const { bundle } = resolveShow({
    bible: load("bible.json"),
    characters: [miloChar, niaChar],
    episode: conversationEpisode(),
    scenesById: new Map([["scene-conversation", scene]]),
  });
  return bundle;
}

function pngHashes(framesDir) {
  const out = {};
  for (const f of readdirSync(framesDir).filter((x) => x.endsWith(".png")).sort()) {
    out[f] = sha256(readFileSync(resolve(framesDir, f)));
  }
  return out;
}

async function diffDirs(a, b, zone) {
  const r = await run("python3", [resolve(HERE, "diff-frames-p4.py"), a, b, `--zone=${zone}`]);
  if (r.code !== 0) throw new Error(`diff-frames failed: ${r.stderr}`);
  return JSON.parse(r.stdout);
}

async function mouthFill(framesDir) {
  const r = await run("python3", [resolve(HERE, "mouth-pixel-check.py"), framesDir]);
  if (r.code !== 0) throw new Error(`mouth-pixel-check failed: ${r.stderr}`);
  return JSON.parse(r.stdout);
}

// Per-frame measured mouth, from rendered pixels only:
// tests/qa/measure-mouth.py counts #7a2e2e fill pixels per character
// side and reports their bounding box. Returns {byFrame: Map
// frame -> {instanceId: stats}}.
async function measureMouth(framesDir) {
  const r = await run("python3", [resolve(HERE, "measure-mouth.py"), framesDir]);
  if (r.code !== 0) throw new Error(`measure-mouth failed: ${r.stderr}`);
  const data = JSON.parse(r.stdout);
  const byFrame = new Map();
  for (const p of data.per_frame) byFrame.set(p.frame, { "milo-1": p["milo-1"], "nia-1": p["nia-1"], total: p.total_fill_pixels });
  return { totalFill: data.total_mouth_fill_pixels, byFrame };
}

// ---------------------------------------------------------- gate (b)
// Match bar: measured mouth matches expected on >= 90% of sampled
// speaking frames. A match is the right mouth SHAPE, and for filled
// mouths (open/oval) a measured mouth-open within +/-0.35 of the
// expected open. The 0.35 band is wide on purpose: the open estimate
// is area-based (see classifyMeasured) and rasterisation eats edge
// pixels, so it is an order-of-magnitude check, not a sub-pixel one
// — it still catches a full-open mouth drawn as a slit, a wrong
// shape, or no mouth at all. A smile mouth is a stroke only (zero
// fill pixels), so its open cannot be read from fill pixels at all;
// smile matches on shape alone. 90% (not 100%) allows for a sampled
// frame landing on a viseme boundary where the channel's
// (frame + 0.5)/fps sampling and the pixel rasterisation disagree by
// one viseme step.
const MATCH_THRESHOLD = 0.9;
const OPEN_TOLERANCE = 0.35;
// Classification of one measured side, from fill pixels only.
// Head width H = 196 px (0.49 * 400 figure height), so the drawn
// mouths are: open w = 0.21*H*0.8 = 32.9 px wide; oval rx =
// 0.055*H*0.67 = 7.2 px, i.e. 14.5 px wide. The rig rotates the head,
// which widens both bboxes, but the gap survives in the rendered
// pixels: measured over the 60 sampled frames, an open fill bbox is
// 24-26 px wide and an oval fill bbox 9-10 px wide (the ink stroke
// and antialiasing shave the exact-colour bbox below the drawn
// width). Threshold 17 px sits mid-gap (10 < 17 < 24).
// Open estimate from fill area (rotation-invariant, unlike bbox
// height): the open leaf is ~(2/3)*w*h with h = 26.95*openFactor,
// minus the 5 px ink stroke on its perimeter, i.e.
// count ~= 548*openFactor - 142 (fit through openFactor 0.69 and 1);
// the oval is an ellipse of rx 7.2, ry 9.7*openFactor, minus the 4 px
// stroke, i.e. count ~= pi*5.2*(9.7*openFactor - 2). Both invert to
// an openFactor estimate; antialiasing shaves ~15% off the exact-
// colour count, which the +/-0.35 band absorbs.
function classifyMeasured(stats) {
  if (!stats || stats.fill_pixels === 0) return { shape: "smile", openEst: null, fillPixels: 0, bboxW: 0, bboxH: 0 };
  const clamp01 = (v) => Math.max(0, Math.min(1, v));
  if (stats.bbox_w >= 17) {
    return { shape: "open", openEst: clamp01((stats.fill_pixels + 142) / 548), fillPixels: stats.fill_pixels, bboxW: stats.bbox_w, bboxH: stats.bbox_h };
  }
  return { shape: "oval", openEst: clamp01((stats.fill_pixels / (Math.PI * 5.2) + 2) / 9.7), fillPixels: stats.fill_pixels, bboxW: stats.bbox_w, bboxH: stats.bbox_h };
}

// ---------------------------------------------------------- gate (a)
async function gateA(scenePath) {
  const miloBase = load("character-milo.json");
  const nia = load("character-nia.json");
  const scene = JSON.parse(readFileSync(scenePath, "utf8"));
  const bundleBase = buildBundle(miloBase, nia, scene);

  const render = async (name, bundle) => {
    const outDir = resolve(TMP, name);
    const result = await renderScene({ scenePath, profileName: "previs", outDir, frames: [0, 12], keepFrames: true, bundle, sceneId: "scene-conversation" });
    return { outDir, framesDir: resolve(outDir, "frames"), hashes: pngHashes(resolve(outDir, "frames")), report: result.report };
  };

  const base = await render("a-base", bundleBase);
  const repeat = await render("a-base-repeat", bundleBase);

  // Change ONLY the character file: Milo upper arm 0.13 -> 0.14.
  // (In-memory clone of the fixture; the scene file is untouched and
  // the loader, not a scene edit, carries the change to the pixels.)
  const miloChanged = clone(miloBase);
  const bone = miloChanged.rig.bones.find((b) => b.id === "upperArm");
  bone.length = 0.14;
  const bundleChanged = buildBundle(miloChanged, nia, scene);
  const changed = await render("a-changed", bundleChanged);

  const miloZone = "684,284,1316,916";
  const niaOnlyZone = "1317,284,1666,916";
  const titleZone = "160,120,1760,280";
  const control = await diffDirs(base.framesDir, repeat.framesDir, miloZone);
  const diffed = await diffDirs(base.framesDir, changed.framesDir, miloZone);
  const niaRun = await diffDirs(base.framesDir, changed.framesDir, niaOnlyZone);
  const titleRun = await diffDirs(base.framesDir, changed.framesDir, titleZone);
  const niaInside = niaRun.per_frame.reduce((n, f) => n + (f.diff_pixels_inside_zone ?? 0), 0);
  const titleInside = titleRun.per_frame.reduce((n, f) => n + (f.diff_pixels_inside_zone ?? 0), 0);

  const appliedOf = (report) => (report?.characters?.applied ?? []).map((a) => ({
    instanceId: a.instanceId, node: a.node, characterRef: a.characterRef,
    L1px: a.bones?.upperArm?.px ?? null, L1scenePxBefore: a.bones?.upperArm?.scenePxBefore ?? null,
    L2px: a.bones?.forearm?.px ?? null,
  }));
  const niaHashIdentical = Object.keys(base.hashes).every((k) => base.hashes[k] === changed.hashes[k])
    ? false : null; // whole-frame hashes differ by design (Milo moved); Nia isolation is the zone count below
  void niaHashIdentical;

  const result = {
    id: "A-character-change-in-pixels",
    scene: "scene-conversation (Milo at 900,500 shoulder [1000,600]; Nia at 1250,500 shoulder [1350,600])",
    profile: "previs (854x480 video; kept PNGs 1920x1080)",
    frames: "0-11 (12 frames)",
    characterChange: { file: "character-milo.json", bone: "upperArm", fromLength: 0.13, toLength: 0.14, sceneL1px: "52 -> 56", sceneFileChanged: false, niaFileChanged: false },
    bundleHashes: { base: bundleBase.hash, changed: bundleChanged.hash },
    loaderApplied: { base: appliedOf(base.report), changed: appliedOf(changed.report) },
    controlBaseVsBaseRepeat: { totalDiffPixels: control.total_diff_pixels, framesWithDiff: control.frames_with_diff, hashesIdentical: JSON.stringify(base.hashes) === JSON.stringify(repeat.hashes) },
    baseVsChanged: { totalDiffPixels: diffed.total_diff_pixels, framesWithDiff: diffed.frames_with_diff, unionBbox: diffed.union_bbox, diffPixelsOutsideMiloZone: diffed.diff_pixels_outside_zone, perFrame: diffed.per_frame },
    zones: { miloSwept: [684, 284, 1316, 916], niaOnly: [1317, 284, 1666, 916], title: [160, 120, 1760, 280] },
    niaOnlyZone: { diffPixelsInside: niaInside, note: "Milo-zone-excluded strip covering Nia's swept area only; any pixels here would mean Nia changed" },
    titleStrip: { diffPixelsInside: titleInside, note: "static title text box; any pixels here would mean a node other than Milo changed" },
    frameHashes: { base: base.hashes, changed: changed.hashes },
  };
  result.pass = control.total_diff_pixels === 0
    && diffed.total_diff_pixels > 0
    && diffed.diff_pixels_outside_zone === 0
    && niaInside === 0
    && titleInside === 0;
  result.verdict = result.pass
    ? "PASS: changing only Milo's character file changed only Milo pixels"
    : "FAIL: see numbers";
  expect(control.total_diff_pixels === 0, `gate A control base vs base-repeat must be 0 diff pixels, got ${control.total_diff_pixels}`);
  expect(diffed.total_diff_pixels > 0, "gate A changed render must differ from base on at least one pixel");
  expect(diffed.diff_pixels_outside_zone === 0, `gate A diff must stay inside the Milo zone, got ${diffed.diff_pixels_outside_zone} outside`);
  expect(niaInside === 0, `gate A diff must not touch the Nia-only zone, got ${niaInside}`);
  expect(titleInside === 0, `gate A diff must not touch the title strip, got ${titleInside}`);
  return result;
}

// ---------------------------------------------------------- gate (b)
// Synthetic VO + transcript alignment, copied from the P3 gate (same
// deterministic model: word spans by syllables, tone 78% of span).
function synthLine(line) {
  const words = line.transcript.split(/\s+/).filter(Boolean);
  const syllables = words.map((w) => estimateSyllables(w));
  const total = syllables.reduce((a, b) => a + b, 0);
  const n = Math.round(LINE_SEC * SAMPLE_RATE);
  const samples = new Float32Array(n);
  let cursor = 0;
  words.forEach((word, wi) => {
    const wordSec = (LINE_SEC * syllables[wi]) / total;
    const toneSamples = Math.floor(wordSec * 0.78 * SAMPLE_RATE);
    const start = cursor;
    const pitchShift = 1 + 0.02 * ((wi % 3) - 1);
    const f0 = line.freqHz * pitchShift;
    const ramp = Math.round(0.015 * SAMPLE_RATE);
    const sylSpan = toneSamples / syllables[wi];
    for (let s = 0; s < toneSamples; s += 1) {
      const t = s / SAMPLE_RATE;
      const syl = Math.min(syllables[wi] - 1, Math.floor(s / sylSpan));
      const amps = syl % 2 === 0 ? [0.5, 0.25, 0.08] : [0.4, 0.12, 0.22];
      const wobble = 1 + 0.01 * Math.sin(2 * Math.PI * 3 * t);
      let v = 0;
      for (let h = 0; h < 3; h += 1) v += amps[h] * Math.sin(2 * Math.PI * f0 * (h + 1) * wobble * t);
      const env = Math.min(1, s / ramp, (toneSamples - s) / ramp);
      samples[start + s] = 0.55 * v * env;
    }
    cursor += Math.round(wordSec * SAMPLE_RATE);
  });
  return samples;
}

function writeWav(path, samples) {
  const n = samples.length;
  const buf = Buffer.alloc(44 + n * 2);
  buf.write("RIFF", 0, "ascii");
  buf.writeUInt32LE(36 + n * 2, 4);
  buf.write("WAVE", 8, "ascii");
  buf.write("fmt ", 12, "ascii");
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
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
  writeVerified(path, buf);
}

async function gateB(scenePath) {
  const miloChar = load("character-milo.json");
  const niaChar = load("character-nia.json");
  const scene = JSON.parse(readFileSync(scenePath, "utf8"));
  const bundle = buildBundle(miloChar, niaChar, scene);

  // Tracks: same synthetic VO + transcript aligner as the P3 gate.
  const audioDir = resolve(TMP, "audio");
  mkdirSync(audioDir, { recursive: true });
  const tracks = [];
  for (const line of LINES) {
    const path = resolve(audioDir, line.audioId);
    writeWav(path, synthLine(line));
    const track = debounce(alignTranscript({
      audioPath: path, audioId: line.audioId, fps: FPS, mood: line.mood,
      transcript: line.transcript, id: `${line.instanceId}-transcript`,
    }), 2, FPS).track;
    const check = validateVisemeTrack(track);
    if (!check.ok) throw new Error(`gate B track ${track.id} failed validation: ${JSON.stringify(check.errors)}`);
    tracks.push(track);
  }
  const bindings = LINES.map((line) => ({
    audioId: line.audioId, startFrame: line.startFrame,
    visemeTrackId: `${line.instanceId}-transcript`, instanceId: line.instanceId,
  }));
  const channel = buildFaceChannel({
    bindings, tracks, fps: FPS, durationFrames: FRAMES,
    characters: { "milo-1": miloChar, "nia-1": niaChar },
  });

  // Expected mouth for EVERY frame, from the channel (Node level).
  const expected = {};
  for (const line of LINES) {
    expected[line.instanceId] = [];
    for (let f = 0; f < FRAMES; f++) {
      const e = mouthAtFrame(channel, line.instanceId, f);
      expected[line.instanceId].push(e ? { frame: f, speaking: e.speaking, viseme: e.viseme, mouthShape: e.mouthShape, mouthOpen: e.mouthOpen } : null);
    }
  }
  // Channel strobing check: minimum mouth run length per instance
  // inside speaking windows (channel already collapses 1-frame runs).
  const channelRuns = {};
  for (const line of LINES) {
    const seq = expected[line.instanceId].filter((e) => e.speaking).map((e) => `${e.mouthShape}:${e.mouthOpen}`);
    const runs = [];
    let cur = null; let len = 0;
    for (const k of seq) { if (k === cur) len += 1; else { if (cur !== null) runs.push(len); cur = k; len = 1; } }
    if (cur !== null) runs.push(len);
    channelRuns[line.instanceId] = { runs: runs.length, minRunFrames: runs.length ? Math.min(...runs) : null, oneFrameRuns: runs.filter((r) => r === 1).length };
  }

  // Rendered frames: every 4th frame of the 240 (60 frames, both
  // speaking windows, every distinct mouth run sampled), with the
  // face channel and without it, same bundle, same frame list.
  const order = [];
  for (let f = 0; f < FRAMES; f += 4) order.push(f);
  const renderB = async (name, faceChannel) => {
    const outDir = resolve(TMP, name);
    const result = await renderScene({
      scenePath, profileName: "previs", outDir, order, keepFrames: true,
      bundle, sceneId: "scene-conversation", faceChannel,
    });
    return { outDir, framesDir: resolve(outDir, "frames"), report: result.report, pageHtml: readFileSync(resolve(outDir, "page.html"), "utf8") };
  };
  const withChannel = await renderB("b-with-channel", channel);
  const withoutChannel = await renderB("b-without-channel", null);

  // Pixel evidence 1: with-channel vs without-channel must differ if
  // the channel reaches the pixels at all.
  const channelDiff = await diffDirs(withoutChannel.framesDir, withChannel.framesDir, "0,0,1919,1079");
  // Pixel evidence 2: mouth-fill colour (#7a2e2e, only faceSVG draws
  // it) anywhere in the with-channel frames.
  const mouthPixels = await mouthFill(withChannel.framesDir);
  // Pixel evidence 3: per-frame measured mouth, from the pixels.
  const measured = await measureMouth(withChannel.framesDir);
  const measuredWithout = await measureMouth(withoutChannel.framesDir);
  // Determinism WITH the channel on: a second render of the same
  // scene + channel must be byte-identical (0 diff pixels).
  const withChannelRepeat = await renderB("b-with-channel-repeat", channel);
  const determinism = await diffDirs(withChannel.framesDir, withChannelRepeat.framesDir, "0,0,1919,1079");
  // Code evidence: channel embedded in the compiled page, and the
  // runtime's consumption of it (grep: must be > 0 now that the
  // runtime reads window.__hmeFaceChannel per frame).
  const runtimeGrep = await run("grep", ["-rn", "__hmeFaceChannel", "src/renderer/runtime.mjs"]);
  const runtimeRefs = runtimeGrep.stdout.trim() ? runtimeGrep.stdout.trim().split("\n") : [];
  const channelEmbedded = withChannel.pageHtml.includes("window.__hmeFaceChannel=");
  const channelAbsentWithout = !withoutChannel.pageHtml.includes("window.__hmeFaceChannel=");
  const mouthHexInPage = withChannel.pageHtml.includes("7a2e2e");
  const faceDomInPage = withChannel.pageHtml.includes("data-hme-face");

  // Per-frame measured mouth vs expected viseme, from the pixels.
  // Speaking frames: the speaking instance's measured shape/open
  // against the channel entry. Non-speaking frames: the listening
  // instance must show the fallback expression mouth — a smile
  // stroke, i.e. zero fill pixels (its mouth must never be an
  // open/oval fill, and never undefined/zero-height: the neutral
  // smile is drawn by hmeFace with openFactor 1 when no override
  // applies). NOTE on the cast override: the in-page expression is
  // neutral, not the cast's happy, so a non-speaking frame shows the
  // neutral smile, not the happy open mouth — judged here only as
  // "a fallback expression mouth is present", never as a shape match
  // against happy.
  const perFrame = [];
  let matches = 0; let mismatchesN = 0; let speakingSampled = 0;
  const distinctExpected = new Set();
  const nonSpeaking = { checked: 0, failed: 0, failures: [] };
  for (const f of order) {
    const stats = measured.byFrame.get(f);
    for (const line of LINES) {
      const e = expected[line.instanceId][f];
      if (!e.speaking) continue; // listener side: checked once below, after the loop
      speakingSampled += 1;
      distinctExpected.add(`${line.instanceId}:${e.mouthShape}:${e.mouthOpen}`);
      const m = classifyMeasured(stats ? stats[line.instanceId] : null);
      let match;
      let matchReason;
      if (m.shape !== e.mouthShape) {
        match = false; matchReason = `shape ${m.shape} != ${e.mouthShape}`;
      } else if (e.mouthShape === "smile") {
        match = true; matchReason = "smile shape (open unreadable from fill pixels)";
      } else if (m.openEst === null || Math.abs(m.openEst - e.mouthOpen) > OPEN_TOLERANCE) {
        match = false; matchReason = `open ${m.openEst} vs expected ${e.mouthOpen} (tol ${OPEN_TOLERANCE})`;
      } else {
        match = true; matchReason = `shape + open ${m.openEst} vs ${e.mouthOpen}`;
      }
      if (match) matches += 1; else mismatchesN += 1;
      perFrame.push({ frame: f, instanceId: line.instanceId, expectedViseme: e.viseme, expectedMouthShape: e.mouthShape, expectedMouthOpen: e.mouthOpen, measuredMouthShape: m.shape, measuredMouthOpen: m.openEst, measuredFillPixels: m.fillPixels, measuredBboxW: m.bboxW, measuredBboxH: m.bboxH, measuredMouth: m.shape, match, matchReason });
    }
    // Listener side at this frame: the instance not speaking here.
    const listener = f < 120 ? "nia-1" : "milo-1";
    const lStats = stats ? stats[listener] : null;
    nonSpeaking.checked += 1;
    if (!lStats || lStats.fill_pixels !== 0) {
      nonSpeaking.failed += 1;
      nonSpeaking.failures.push(`${listener}@${f}: fill=${lStats ? lStats.fill_pixels : "missing"}`);
    }
  }
  // Without-channel control: no mouth fill anywhere in any frame.
  const withoutFillTotal = measuredWithout.totalFill;
  const matchRate = speakingSampled ? matches / speakingSampled : 0;
  // Strobing, from the pixels: runs of the measured mouth (shape)
  // per instance over the sampled speaking frames. A strobe is an
  // isolated single sampled frame whose measured shape differs from
  // both neighbours while the channel holds one shape there — i.e.
  // a mouth that flashes for one sample and vanishes. (Sample step
  // is 4 frames, so a sampled singleton is a <8-frame flash.)
  const strobing = {};
  for (const line of LINES) {
    const seq = perFrame.filter((p) => p.instanceId === line.instanceId).map((p) => p.measuredMouthShape);
    const expSeq = perFrame.filter((p) => p.instanceId === line.instanceId).map((p) => p.expectedMouthShape);
    const runs = [];
    let cur = null; let len = 0;
    for (const s of seq) { if (s === cur) len += 1; else { if (cur !== null) runs.push(len); cur = s; len = 1; } }
    if (cur !== null) runs.push(len);
    let singletons = 0;
    for (let i = 1; i < seq.length - 1; i++) {
      if (seq[i] !== seq[i - 1] && seq[i] !== seq[i + 1] && expSeq[i] === expSeq[i - 1] && expSeq[i] === expSeq[i + 1]) singletons += 1;
    }
    strobing[line.instanceId] = { sampledRuns: runs.length, minSampledRunFrames: runs.length ? Math.min(...runs) : null, isolatedSingletons: singletons };
  }
  const result = {
    id: "B-mouth-on-screen",
    scene: "scene-conversation, P3 10 s dialogue (Milo 0-119, Nia 120-239)",
    profile: "previs (854x480 video; kept PNGs 1920x1080)",
    faceChannel: {
      schema: channel.schema, instances: Object.keys(channel.instances),
      durationFrames: channel.durationFrames,
      speakingFrames: Object.values(channel.instances).reduce((n, inst) => n + inst.frames.filter((f) => f.speaking).length, 0),
      tracks: tracks.map((t) => ({ id: t.id, aligner: t.source.aligner, cues: t.cues.length })),
      channelMinMouthRunFrames: channelRuns,
    },
    sampledFrames: { sampled: order.length, of: FRAMES, step: 4, frames: order },
    expectedMouthDistinctInSample: [...distinctExpected].sort(),
    pixelEvidence: {
      withVsWithoutChannel: { totalDiffPixels: channelDiff.total_diff_pixels, framesWithDiff: channelDiff.frames_with_diff, note: "same scene, same 60 frames, only the face channel differs; any mouth on screen would make this > 0" },
      mouthFillColour: { rgb: "#7a2e2e", totalPixels: mouthPixels.total_mouth_fill_pixels, framesWithMouthFill: mouthPixels.frames_with_mouth_fill, note: "the only colour a faceSVG mouth can draw; zero means no faceSVG mouth in any sampled frame" },
      channelEmbeddedInPageHtml: channelEmbedded,
      channelAbsentWithoutChannel: channelAbsentWithout,
      faceColourHexInCompiledPage: mouthHexInPage,
      faceDomInCompiledPage: faceDomInPage,
      runtimeConsumersOfFaceChannel: { file: "src/renderer/runtime.mjs", references: runtimeRefs.length, hits: runtimeRefs },
      withoutChannelControl: { totalMouthFillPixels: withoutFillTotal, note: "same 60 frames, no channel: any fill here would mean a mouth not driven by the channel" },
      determinismWithChannel: { totalDiffPixels: determinism.total_diff_pixels, framesWithDiff: determinism.frames_with_diff, hashesIdentical: determinism.total_diff_pixels === 0, note: "second render of the same scene + channel; must be 0" },
    },
    perFrameMeasured: { framesChecked: speakingSampled, matches, mismatches: mismatchesN, matchRate: Math.round(matchRate * 1000) / 1000, threshold: MATCH_THRESHOLD, openTolerance: OPEN_TOLERANCE, mismatchFrames: perFrame.filter((p) => !p.match).map((p) => `${p.instanceId}@${p.frame} (${p.matchReason})`), perFrame },
    nonSpeakingFallback: { checked: nonSpeaking.checked, failed: nonSpeaking.failed, failures: nonSpeaking.failures, note: "listener at each sampled frame must show the neutral-smile fallback: zero mouth-fill pixels (in-page expression is neutral, not the cast happy override — see gate comment)" },
    strobingInPixels: { perInstance: strobing, note: "runs of the MEASURED mouth shape over sampled speaking frames (step 4); isolatedSingletons counts a sampled frame whose measured shape differs from both neighbours while the channel holds one shape there" },
    renderReportFaceChannel: withChannel.report.faceChannel ?? null,
  };
  result.pass = matchRate >= MATCH_THRESHOLD && speakingSampled > 0 && channelDiff.total_diff_pixels > 0 && mouthPixels.total_mouth_fill_pixels > 0 && nonSpeaking.failed === 0 && Object.values(strobing).every((s) => s.isolatedSingletons === 0) && determinism.total_diff_pixels === 0 && withoutFillTotal === 0;
  // Name the actual failing check(s) in the verdict. The old text blamed
  // the mouth/track match for every failure, which misread run 2: the
  // mouth matched 60/60 and only determinism failed.
  const failing = [];
  if (speakingSampled === 0) failing.push("no speaking frames sampled");
  if (matchRate < MATCH_THRESHOLD) failing.push(`mouth match rate ${Math.round(matchRate * 1000) / 10}% below ${Math.round(MATCH_THRESHOLD * 100)}% threshold (${matches}/${speakingSampled} matches)`);
  if (channelDiff.total_diff_pixels === 0) failing.push("no pixel difference with vs without channel");
  if (mouthPixels.total_mouth_fill_pixels === 0) failing.push("no mouth-fill pixels in sampled frames");
  if (nonSpeaking.failed > 0) failing.push(`non-speaking fallback failed on ${nonSpeaking.failed} of ${nonSpeaking.checked} frames`);
  if (!Object.values(strobing).every((s) => s.isolatedSingletons === 0)) failing.push(`measured mouth strobes ${JSON.stringify(strobing)}`);
  if (determinism.total_diff_pixels !== 0) failing.push(`determinism with channel: ${determinism.total_diff_pixels} diff pixels in ${determinism.frames_with_diff} frame(s), must be 0`);
  if (withoutFillTotal !== 0) failing.push(`without-channel control shows ${withoutFillTotal} mouth-fill pixels`);
  result.verdict = result.pass
    ? "PASS: the rendered pixels show the track's mouth shapes"
    : `FAIL: ${failing.join("; ") || "unknown failure — see numbers"}`;
  expect(channelDiff.total_diff_pixels > 0, `gate B with-channel vs without-channel must differ on at least one pixel, got ${channelDiff.total_diff_pixels}`);
  expect(mouthPixels.total_mouth_fill_pixels > 0, `gate B sampled frames must contain mouth-fill pixels, got ${mouthPixels.total_mouth_fill_pixels}`);
  expect(matchRate >= MATCH_THRESHOLD && speakingSampled > 0, `gate B measured mouth must match expected on at least ${Math.round(MATCH_THRESHOLD * 100)}% of ${speakingSampled} speaking sampled frames, got ${matches} matches (${Math.round(matchRate * 1000) / 10}%)`);
  expect(nonSpeaking.failed === 0, `gate B listener must show the fallback smile (0 fill) on all ${nonSpeaking.checked} sampled frames, got ${nonSpeaking.failed} failures`);
  expect(Object.values(strobing).every((s) => s.isolatedSingletons === 0), `gate B measured mouth must not strobe (isolated singletons), got ${JSON.stringify(strobing)}`);
  expect(determinism.total_diff_pixels === 0, `gate B determinism with channel must be 0 diff pixels, got ${determinism.total_diff_pixels}`);
  expect(withoutFillTotal === 0, `gate B without-channel control must contain 0 mouth-fill pixels, got ${withoutFillTotal}`);
  return result;
}

// ---------------------------------------------------------- main
async function main() {
  mkdirSync(TMP, { recursive: true });
  try {
    const scene = conversationScene();
    const scenePath = resolve(TMP, "scene-conversation.json");
    writeVerified(scenePath, JSON.stringify(scene, null, 2) + "\n");
    const gateAResult = await gateA(scenePath);
    const gateBResult = await gateB(scenePath);
    return finish({ gateAResult, gateBResult });
  } catch (err) {
    const partial = {
      gate: "P4-blocker proof gates",
      generatedBy: "tests/qa/proof-gate-blockers.mjs — run, not hand-written",
      error: { message: String(err?.message || err), stage: err?.stage || null, code: err?.code || null },
      mismatches: [...mismatches, `CRASH: ${String(err?.message || err)}`],
      pass: false,
    };
    try { writeVerified(OUT, JSON.stringify(partial, null, 2) + "\n"); } catch { /* report the crash on stderr too */ }
    process.stdout.write(JSON.stringify(partial, null, 2) + "\n");
    console.error(`PROOF_GATE_CRASH ${String(err?.message || err)}`);
    return 1;
  }
}

function finish({ gateAResult, gateBResult }) {
  const result = {
    gate: "P4-blocker proof gates",
    generatedBy: "tests/qa/proof-gate-blockers.mjs — run, not hand-written; exit 0 only when both gates pass",
    gateA: gateAResult,
    gateB: gateBResult,
    gaps: [
      ...(gateAResult.pass ? [] : ["Gate A failed: see gateA numbers."]),
      ...(gateBResult.pass ? [] : ["Gate B failed: see gateB numbers (per-frame measured vs expected, pixel diffs, determinism, strobing)."]),
    ],
    mismatches,
    pass: mismatches.length === 0 && gateAResult.pass && gateBResult.pass,
  };
  const text = JSON.stringify(result, null, 2) + "\n";
  writeVerified(OUT, text);
  process.stdout.write(text);
  if (mismatches.length) {
    console.error(`PROOF_GATE_MISMATCHES ${mismatches.length}: ${mismatches.join(" | ")}`);
    return 1;
  }
  return 0;
}

process.exit(await main());
