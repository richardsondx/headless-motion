// Gap 2 mouth-pipeline tests. Run: node --test tests/dialogue/face-channel.test.mjs
// Proves: (1) face() with a mouth override draws a different mouth
// than the expression default, and without the override it is
// unchanged; (2) the per-frame renderer path selects the correct
// viseme for a given frame from the P3 test track; (3) outside
// speaking windows the mouth falls back to the expression mouth (no
// undefined/NaN). Plus: the 2-frame minimum hold survives the
// channel (no strobing), and the channel reaches compileScene as
// window.__hmeFaceChannel.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { face } from "../../src/draw/face.mjs";
import { sampleMouthAtFrame } from "../../src/dialogue/mouth.mjs";
import { applyDialogueToFrames } from "../../src/dialogue/dialogue.mjs";
import { buildFaceChannel, buildFaceChannelForScene, mouthAtFrame } from "../../src/renderer/face-channel.mjs";
import { mouthForFrame, drawFaceAtFrame, faceChannelScriptTag } from "../../src/renderer/face-channel.mjs";
import { compileScene } from "../../src/renderer/compile.mjs";
import { loadScene } from "../../src/scene/validate.mjs";

const FX = new URL("../show/fixtures/", import.meta.url);
const milo = JSON.parse(readFileSync(new URL("character-milo.json", FX), "utf8"));
const HERE = dirname(fileURLToPath(import.meta.url));
const SCENE_MIN = resolve(HERE, "..", "fixtures", "scene-min.json");

const HEAD = { cx: 197, cy: 270, w: 217, h: 216 };
const PALETTE = { outline: "#000b39", nose: "#fc978e" };
const mouthOf = (f) => f.marks.find((m) => m.kind === "mouth");

const mkTrack = (cues, durationSec = 1, id = "trk-1") => ({
  schema: "hme.viseme-track/1.0",
  id,
  audioId: "vo-1",
  audioSha256: "0".repeat(64),
  audioDurationSec: durationSec,
  fps: 24,
  source: { aligner: "transcript", detail: "test" },
  quality: "approximate",
  cues,
});

// P3 test track (same cues as tests/dialogue/mouth.test.mjs and
// dialogue.test.mjs): A 0-0.5s, B 0.5-0.75s, G (happy) 0.75-1s.
const track = mkTrack([
  { viseme: "A", startSec: 0, endSec: 0.5, open: 1, mood: "neutral", word: "hi" },
  { viseme: "B", startSec: 0.5, endSec: 0.75, open: 0, mood: "neutral", word: null },
  { viseme: "G", startSec: 0.75, endSec: 1, open: 0.8, mood: "happy", word: "you" },
]);
const binding = { audioId: "vo-1", startFrame: 24, visemeTrackId: "trk-1", instanceId: "milo-1" };
const channel = buildFaceChannel({ bindings: [binding], tracks: [track], fps: 24, durationFrames: 72, characters: { "milo-1": milo } });

// ---- (1) face() mouth override ----

test("(1) no override: face() is unchanged from the expression default", () => {
  const def = face(HEAD, "front", "neutral");
  const noOverride = face(HEAD, "front", "neutral", null);
  assert.deepEqual(noOverride.marks, def.marks);
  assert.equal(noOverride.mouthShape, "smile");
  assert.equal(noOverride.mouthOpen, null);
  assert.equal(noOverride.count, 11);
  const happy = face(HEAD, "front", "happy");
  assert.equal(happy.mouthShape, "open");
  assert.equal(mouthOf(happy).type, "open");
  const surprised = face(HEAD, "front", "surprised");
  assert.equal(surprised.mouthShape, "oval");
  assert.equal(mouthOf(surprised).type, "oval");
});

test("(1) override open beats the neutral smile; override oval beats the happy open", () => {
  const overridden = face(HEAD, "front", "neutral", { mouthShape: "open", mouthOpen: 1.0 });
  assert.equal(overridden.mouthShape, "open");
  assert.equal(mouthOf(overridden).type, "open");
  assert.notDeepEqual(mouthOf(overridden), mouthOf(face(HEAD, "front", "neutral")));
  const oval = face(HEAD, "front", "happy", { mouthShape: "oval", mouthOpen: 0.8 });
  assert.equal(oval.mouthShape, "oval");
  assert.equal(mouthOf(oval).type, "oval");
  assert.notDeepEqual(mouthOf(oval), mouthOf(face(HEAD, "front", "happy")));
});

test("(1) mouthOpen scales the mouth vertically, never to zero height", () => {
  const full = mouthOf(face(HEAD, "front", "neutral", { mouthShape: "open", mouthOpen: 1.0 }));
  const half = mouthOf(face(HEAD, "front", "neutral", { mouthShape: "open", mouthOpen: 0.5 }));
  const shut = mouthOf(face(HEAD, "front", "neutral", { mouthShape: "open", mouthOpen: 0 }));
  assert.ok(full.h > half.h && half.h > shut.h, `h full=${full.h} half=${half.h} shut=${shut.h}`);
  assert.ok(shut.h > 0, "open 0 is a slit, not a zero-height collapse");
  assert.equal(full.h, mouthOf(face(HEAD, "front", "happy")).h, "open 1.0 is the full expression size");
  const smileShut = mouthOf(face(HEAD, "front", "neutral", { mouthShape: "smile", mouthOpen: 0 }));
  const smileFull = mouthOf(face(HEAD, "front", "neutral", { mouthShape: "smile", mouthOpen: 1 }));
  assert.notEqual(smileShut.cy, smileFull.cy);
});

test("(1) override changes only the mouth: count stays 11, eyes/nose unmoved", () => {
  const def = face(HEAD, "front", "neutral");
  const over = face(HEAD, "front", "neutral", { mouthShape: "open", mouthOpen: 1.0 });
  assert.equal(over.count, 11);
  for (const kind of ["eye", "nose", "mark", "whisker"]) {
    assert.deepEqual(over.marks.filter((m) => m.kind === kind), def.marks.filter((m) => m.kind === kind));
  }
});

test("(1) bad override throws: unknown shape, 'o' spelling, bad open", () => {
  assert.throws(() => face(HEAD, "front", "neutral", { mouthShape: "banana", mouthOpen: 0.5 }), /FACE: unknown mouthShape/);
  assert.throws(() => face(HEAD, "front", "neutral", { mouthShape: "o", mouthOpen: 0.5 }), /FACE: unknown mouthShape/);
  for (const bad of [NaN, -0.1, 1.5, "0.5", undefined]) {
    assert.throws(() => face(HEAD, "front", "neutral", { mouthShape: "open", mouthOpen: bad }), /FACE: mouthOpen/);
  }
  assert.throws(() => face(HEAD, "front", "neutral", "open"), /FACE: mouthOverride/);
});

// ---- (2) per-frame path selects the correct viseme ----

test("(2) channel is hme.face-channel/1.0, 72 frames, window [24,48) speaking", () => {
  assert.equal(channel.schema, "hme.face-channel/1.0");
  assert.equal(channel.version, "hme.face-channel/1.0");
  assert.equal(channel.fps, 24);
  assert.equal(channel.durationFrames, 72);
  assert.equal(channel.instances["milo-1"].frames.length, 72);
  assert.equal(channel.instances["milo-1"].frames.filter((f) => f.speaking).length, 24);
  assert.deepEqual(buildFaceChannel({ bindings: [binding], tracks: [track], fps: 24, durationFrames: 72, characters: { "milo-1": milo } }), channel);
});

test("(2) per-frame path selects the correct viseme: A at 24, B at 36, G at 42", () => {
  // Frame 24: rel 0, t=0.0208 -> A open 1.0. Frame 36: rel 12,
  // t=0.5208 -> B smile 0. Frame 42: rel 18, t=0.7708 -> G happy
  // 0.8*1.15=0.92 oval.
  assert.deepEqual(
    [mouthAtFrame(channel, "milo-1", 24), mouthAtFrame(channel, "milo-1", 36), mouthAtFrame(channel, "milo-1", 42)].map((e) => [e.viseme, e.mouthShape, e.mouthOpen]),
    [["A", "open", 1.0], ["B", "smile", 0], ["G", "oval", 0.92]],
  );
  const drawn24 = drawFaceAtFrame({ channel, instanceId: "milo-1", frame: 24, head: HEAD, view: "front", expression: "happy", palette: PALETTE });
  assert.equal(drawn24.mouthShape, "open");
  assert.equal(drawn24.mouthOpen, 1.0);
  assert.equal(drawn24.viseme, "A");
  assert.equal(drawn24.speaking, true);
  assert.equal(mouthOf(drawn24.face).type, "open");
  const drawn36 = drawFaceAtFrame({ channel, instanceId: "milo-1", frame: 36, head: HEAD, view: "front", expression: "happy", palette: PALETTE });
  assert.deepEqual([drawn36.mouthShape, drawn36.mouthOpen, drawn36.viseme], ["smile", 0, "B"]);
  const drawn42 = drawFaceAtFrame({ channel, instanceId: "milo-1", frame: 42, head: HEAD, view: "front", expression: "happy", palette: PALETTE });
  assert.deepEqual([drawn42.mouthShape, drawn42.mouthOpen, drawn42.viseme], ["oval", 0.92, "G"]);
  assert.notEqual(drawn24.svg, drawn36.svg, "A and B frames draw different face SVGs");
  assert.doesNotMatch(drawn24.svg, /undefined|NaN/);
});

test("(2) channel agrees with applyDialogueToFrames on every window frame", () => {
  const states = [];
  for (let f = 0; f < 72; f++) {
    states.push({ frame: f, face: { expression: "happy", mouthOpen: 0.8, eyeClose: 0.7 } });
  }
  const applied = applyDialogueToFrames({ "milo-1": states }, binding, track, milo);
  for (let f = 24; f < 48; f++) {
    const entry = mouthAtFrame(channel, "milo-1", f);
    assert.equal(entry.mouthShape, applied["milo-1"][f].face.mouthShape, `frame ${f} mouthShape`);
    assert.equal(entry.mouthOpen, applied["milo-1"][f].face.mouthOpen, `frame ${f} mouthOpen`);
  }
});

test("(2) mouthForFrame: null with no channel, unknown instance, or out-of-range frame", () => {
  assert.equal(mouthForFrame(null, "milo-1", 24), null);
  assert.equal(mouthForFrame(undefined, "milo-1", 24), null);
  assert.equal(mouthForFrame(channel, "nia-1", 24), null);
  assert.equal(mouthForFrame(channel, "milo-1", 72), null);
  assert.throws(() => mouthForFrame({ schema: "nope" }, "milo-1", 24), (e) => e.code === "FACE_CHANNEL_BAD_CHANNEL");
  assert.throws(() => mouthForFrame(channel, "milo-1", -1), (e) => e.code === "FACE_CHANNEL_BAD_FRAME");
});

// ---- (3) fallback outside speaking windows ----

test("(3) outside the window the mouth falls back to the expression mouth", () => {
  for (const f of [0, 23, 48, 71]) {
    const entry = mouthAtFrame(channel, "milo-1", f);
    assert.equal(entry.speaking, false, `frame ${f} speaking`);
    assert.equal(entry.viseme, "X", `frame ${f} viseme`);
    assert.equal(entry.mouthShape, null, `frame ${f} mouthShape is null (fallback signal)`);
    assert.equal(entry.mouthOpen, null, `frame ${f} mouthOpen is null`);
    assert.equal(mouthForFrame(channel, "milo-1", f), null);
    const neutral = drawFaceAtFrame({ channel, instanceId: "milo-1", frame: f, head: HEAD, view: "front", expression: "neutral", palette: PALETTE });
    assert.equal(neutral.mouthShape, "smile", `frame ${f} neutral fallback is the smile`);
    assert.equal(neutral.mouthOpen, null);
    assert.equal(neutral.speaking, false);
    const happy = drawFaceAtFrame({ channel, instanceId: "milo-1", frame: f, head: HEAD, view: "front", expression: "happy", palette: PALETTE });
    assert.equal(happy.mouthShape, "open", `frame ${f} happy fallback is the open mouth`);
    assert.equal(mouthOf(happy.face).type, "open");
  }
});

test("(3) no undefined/NaN anywhere in the channel or the drawn faces", () => {
  for (const entry of channel.instances["milo-1"].frames) {
    assert.ok(entry.mouthShape === null || typeof entry.mouthShape === "string", `frame ${entry.frame} mouthShape`);
    assert.ok(entry.mouthOpen === null || (typeof entry.mouthOpen === "number" && Number.isFinite(entry.mouthOpen)), `frame ${entry.frame} mouthOpen`);
    assert.ok(typeof entry.viseme === "string" && typeof entry.speaking === "boolean");
  }
  for (let f = 0; f < 72; f++) {
    const drawn = drawFaceAtFrame({ channel, instanceId: "milo-1", frame: f, head: HEAD, view: "front", expression: "neutral", palette: PALETTE });
    assert.ok(typeof drawn.mouthShape === "string", `frame ${f} drawn mouthShape`);
    assert.ok(drawn.mouthOpen === null || Number.isFinite(drawn.mouthOpen), `frame ${f} drawn mouthOpen`);
    assert.doesNotMatch(drawn.svg, /undefined|NaN/);
    for (const mark of drawn.face.marks) {
      for (const v of Object.values(mark)) {
        assert.ok(!(typeof v === "number" && Number.isNaN(v)), `frame ${f} mark ${mark.kind} NaN`);
        assert.notEqual(v, undefined, `frame ${f} mark ${mark.kind} undefined`);
      }
    }
  }
});

// ---- 2-frame minimum hold ----

test("min hold: a 1-frame cue is collapsed, never drawn for a single frame", () => {
  // G lasts exactly one frame (0.5-0.5417s): centre sampling alone
  // would draw it at rel frame 12 only, between two A frames.
  const shortTrack = mkTrack([
    { viseme: "A", startSec: 0, endSec: 0.5, open: 1, mood: "neutral", word: null },
    { viseme: "G", startSec: 0.5, endSec: 0.5417, open: 0.8, mood: "neutral", word: null },
    { viseme: "A", startSec: 0.5417, endSec: 1, open: 1, mood: "neutral", word: null },
  ]);
  assert.equal(sampleMouthAtFrame(shortTrack, 12, 24, milo).mouthShape, "oval", "raw centre sample really is the 1-frame G");
  const shortChannel = buildFaceChannel({
    bindings: [{ audioId: "vo-1", startFrame: 0, visemeTrackId: "trk-1", instanceId: "milo-1" }],
    tracks: [shortTrack], fps: 24, durationFrames: 24, characters: { "milo-1": milo },
  });
  assert.equal(mouthAtFrame(shortChannel, "milo-1", 12).mouthShape, "open", "collapsed to the neighbouring A");
  assert.equal(mouthAtFrame(shortChannel, "milo-1", 12).viseme, "G", "viseme label stays G; only the drawn mouth is debounced");
  const runs = [];
  let cur = null;
  let len = 0;
  for (const e of shortChannel.instances["milo-1"].frames) {
    const key = `${e.mouthShape}:${e.mouthOpen}`;
    if (key === cur) len += 1;
    else {
      if (cur !== null) runs.push(len);
      cur = key;
      len = 1;
    }
  }
  if (cur !== null) runs.push(len);
  assert.ok(Math.min(...runs) >= 2, `min mouth run ${Math.min(...runs)} frames, runs ${runs}`);
});

test("channel rejects overlapping windows for one instance and unknown tracks", () => {
  assert.throws(
    () => buildFaceChannel({ bindings: [binding, { ...binding, startFrame: 30 }], tracks: [track], fps: 24, durationFrames: 72 }),
    (e) => e.code === "FACE_CHANNEL_OVERLAP",
  );
  assert.throws(
    () => buildFaceChannel({ bindings: [binding], tracks: [], fps: 24, durationFrames: 72 }),
    (e) => e.code === "DIALOGUE_UNKNOWN_TRACK",
  );
  assert.throws(
    () => buildFaceChannel({ bindings: [binding], tracks: [track], fps: 30, durationFrames: 72 }),
    (e) => e.code === "DIALOGUE_FPS_MISMATCH",
  );
});

test("buildFaceChannelForScene reads fps/duration from the scene", () => {
  const scene = { meta: { fps: 24, duration: 72 } };
  const viaScene = buildFaceChannelForScene(scene, [binding], [track], { "milo-1": milo });
  assert.deepEqual(viaScene, channel);
});

// ---- channel reaches the renderer (compileScene) ----

test("compileScene embeds the channel as window.__hmeFaceChannel; absent channel changes nothing", () => {
  const scene = loadScene(SCENE_MIN);
  const { html, errors } = compileScene(scene, dirname(SCENE_MIN), { faceChannel: channel });
  assert.deepEqual(errors, []);
  assert.match(html, /window\.__hmeFaceChannel=/);
  assert.match(html, /"visemeTrackId":"trk-1"/);
  assert.match(html, /"instanceId":"milo-1"/);
  const plain = compileScene(loadScene(SCENE_MIN), dirname(SCENE_MIN));
  assert.deepEqual(plain.errors, []);
  // No channel payload is embedded when absent: the runtime now
  // reads window.__hmeFaceChannel per frame (the Gap 2 draw path),
  // so the bare name appears in the inlined runtime source, but no
  // `window.__hmeFaceChannel=` assignment may appear without a channel.
  assert.doesNotMatch(plain.html, /window\.__hmeFaceChannel=/);
  assert.equal(plain.html, compileScene(loadScene(SCENE_MIN), dirname(SCENE_MIN)).html, "no-channel compile is deterministic");
  assert.match(faceChannelScriptTag(channel), /window\.__hmeFaceChannel=/);
  assert.throws(() => faceChannelScriptTag({ schema: "nope" }), /face-channel/);
});

test("compileScene rejects a wrong-schema face channel", () => {
  const scene = loadScene(SCENE_MIN);
  const { html, errors } = compileScene(scene, dirname(SCENE_MIN), { faceChannel: { schema: "hme.face-channel/9.9" } });
  assert.equal(html, "");
  assert.equal(errors[0].code, "FACE_CHANNEL_SCHEMA");
});
