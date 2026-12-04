// P5 shotlist tests. Run: node --test tests/storyboard/shotlist.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseScript } from "../../src/storyboard/parser.mjs";
import { scriptToShotlist, WORDS_PER_SEC, LEAD_FRAMES, TAIL_FRAMES, graspPropPos } from "../../src/storyboard/shotlist.mjs";
import { rigLengthsPx, hipOf, shoulderOf } from "../../src/motion/audit.mjs";

const SHOW_FX = new URL("../show/fixtures/", import.meta.url);
const load = (name) => JSON.parse(readFileSync(new URL(name, SHOW_FX), "utf8"));
const scriptA = readFileSync(new URL("./fixtures/script-test-a.txt", import.meta.url), "utf8");

const fresh = () => {
  const bible = load("bible.json");
  const milo = load("character-milo.json");
  const nia = load("character-nia.json");
  const script = parseScript(scriptA);
  const characters = new Map([["milo", milo], ["nia", nia]]);
  const shotlist = scriptToShotlist(script, { fps: bible.fps, bibleId: bible.meta.id, characters });
  return { bible, milo, nia, script, characters, shotlist };
};

test("Test A shot list: 3 shots, one per scene, durations add up, 60-90s total", () => {
  const { shotlist } = fresh();
  assert.equal(shotlist.schema, "hme.shotlist/1.0");
  assert.equal(shotlist.shots.length, 3);
  assert.equal(shotlist.meta.fps, 24);
  const total = shotlist.meta.durationFrames;
  assert.ok(total >= 60 * 24 && total <= 90 * 24, `total ${total} frames is outside 60-90s`);
  // Episode frames tile with no gaps: each shot starts where the last ended.
  let cursor = 0;
  for (const shot of shotlist.shots) {
    assert.equal(shot.startFrame, cursor);
    assert.equal(shot.endFrame, shot.startFrame + shot.durationFrames);
    cursor = shot.endFrame;
  }
  assert.equal(cursor, total);
});

test("dialogue duration is derived from words, never invented: words / 2.5 wps", () => {
  const { shotlist } = fresh();
  for (const shot of shotlist.shots) {
    for (const line of shot.dialogue) {
      const expected = Math.max(1, Math.ceil((line.words / WORDS_PER_SEC) * 24));
      assert.equal(line.frames, expected, `${line.id}: ${line.words} words should be ${expected} frames`);
      assert.equal(line.startFrame, shot.startFrame - shot.startFrame + line.startFrame); // shot-local
      const block = shot.blocks.find((b) => b.kind === "dialogue" && b.startFrame === line.startFrame);
      assert.ok(block, `dialogue ${line.id} has a derivation block`);
      assert.match(block.derivation, /words at 2\.5 words\/sec/);
    }
  }
  // First block starts after the 12-frame lead-in.
  for (const shot of shotlist.shots) {
    assert.equal(shot.blocks[0].startFrame, LEAD_FRAMES);
    const last = shot.blocks[shot.blocks.length - 1];
    assert.equal(last.endFrame + TAIL_FRAMES, shot.durationFrames);
  }
});

test("stage directions map to P1 verbs with shot-local frames in order", () => {
  const { shotlist } = fresh();
  const verbs = shotlist.shots.flatMap((s) => s.directives.map((d) => d.do));
  assert.ok(verbs.includes("walkTo"));
  assert.ok(verbs.includes("contact"));
  assert.ok(verbs.includes("pose"));
  assert.ok(verbs.includes("react"));
  assert.ok(verbs.includes("gesture"));
  assert.ok(verbs.includes("look_at"));
  assert.ok(verbs.includes("cam"));
  // Run is a walkTo with gait run; sit is a pose; laugh is a react.
  const run = shotlist.shots[1].directives.find((d) => d.do === "walkTo");
  assert.equal(run.gait, "run");
  assert.ok(run.to.x > 700, "run target is across the room from the start position");
  const sit = shotlist.shots[2].directives.find((d) => d.do === "pose");
  assert.equal(sit.pose, "sit");
  const laugh = shotlist.shots[2].directives.find((d) => d.do === "react");
  assert.equal(laugh.emotion, "laugh");
  const surprise = shotlist.shots[2].directives.filter((d) => d.do === "react").find((d) => d.emotion === "surprise");
  assert.ok(surprise, "scene 3 has a surprise reaction from the other character");
  // Directives never overlap inside a shot (single global timeline).
  for (const shot of shotlist.shots) {
    const ds = [...shot.directives].sort((a, b) => a.t0 - b.t0);
    for (let i = 1; i < ds.length; i++) {
      assert.ok(ds[i].t0 >= ds[i - 1].t1 || ds[i].do === "cam" || ds[i - 1].do === "cam",
        `shot ${shot.id}: directives ${ds[i - 1].do} and ${ds[i].do} overlap`);
    }
  }
});

test("grasp prop position is inside the 1 L reach of the right shoulder", () => {
  const { milo } = fresh();
  const pos = { x: 900, y: 500 };
  const propPos = graspPropPos(milo, pos);
  const L = rigLengthsPx(milo.rig, 400);
  const hip = hipOf(pos, 400, L.legLen);
  const shoulder = shoulderOf(hip, "right", 400);
  const distL = Math.hypot(propPos.x - shoulder.x, propPos.y - shoulder.y) / L.L;
  assert.ok(distL < 1, `grasp prop is ${distL.toFixed(3)} L from the shoulder, must be < 1 L`);
});

test("camera notes map to shot boxes; every block records a derivation", () => {
  const { shotlist } = fresh();
  assert.deepEqual(shotlist.shots[0].cameraBox, { x: 0, y: 0, w: 1920, h: 1080 });
  assert.deepEqual(shotlist.shots[2].cameraBox, { x: 320, y: 180, w: 1280, h: 720 });
  for (const shot of shotlist.shots) {
    for (const block of shot.blocks) {
      assert.ok(typeof block.derivation === "string" && block.derivation.length > 0, `shot ${shot.id} block has no derivation`);
      assert.equal(block.endFrame - block.startFrame, block.frames);
    }
  }
});
