// render tests: fixed draw order, join patch, moves with volume
// preservation, scene building with validation (toolkit tool 5).
import test from "node:test";
import assert from "node:assert/strict";
import { bodyPlan } from "../../src/draw/body-plan.mjs";
import { rig, posePreset } from "../../src/draw/rig.mjs";
import { face } from "../../src/draw/face.mjs";
import { renderCharacter, renderScene, move } from "../../src/draw/render.mjs";
import { LAYOUT } from "../../src/draw/part.mjs";

const plan = bodyPlan(128);

function buildPose(presetName, expression = "neutral") {
  const preset = posePreset(presetName);
  const posed = rig(plan, preset.params);
  const faced = face({ cx: posed.head.cx, cy: posed.head.cy, w: posed.head.w, h: posed.head.h }, posed.head.view, expression);
  const rendered = renderCharacter(plan, posed, faced);
  return { rendered, posed, faced };
}

test("draw order: ground line, tail, legs, trunk, arms, head, belly, face", () => {
  const { rendered } = buildPose("stand");
  const svg = rendered.svg;
  const idx = (frag) => svg.indexOf(frag);
  const ground = idx('fill="#cccccc"');
  const tail = svg.indexOf('kind="tail"');
  assert.ok(ground > -1 && ground < svg.indexOf("<path", ground + 10));
  // Order by layer kinds in the layers list, which mirrors paint order.
  const kinds = rendered.layers.map((l) => l.kind);
  const order = ["groundLine", "tail", "legs", "trunk", "belly", "arms", "head", "joinPatch", "face"];
  let last = -1;
  for (const kind of order) {
    const at = kinds.indexOf(kind);
    assert.ok(at > last, `${kind} out of order: ${kinds.join(", ")}`);
    last = at;
  }
});

test("the front pose renders with 11 face marks and a head layer", () => {
  const { rendered } = buildPose("stand");
  assert.ok(rendered.svg.length > 2000);
  const head = rendered.layers.find((l) => l.kind === "head");
  assert.equal(head.view, "front");
  assert.ok(Math.abs(head.w - 217) <= 1, `head width ${head.w}`);
  const faceLayer = rendered.layers.find((l) => l.kind === "face");
  assert.equal(faceLayer.count, 11);
  assert.equal(rendered.faceMarks.length, 11);
});

test("the join patch sits between head bottom and trunk top", () => {
  const { rendered, posed } = buildPose("stand");
  const patch = rendered.layers.find((l) => l.kind === "joinPatch");
  assert.ok(patch);
  assert.ok(patch.y0 < posed.head.cy + posed.head.h / 2 + 2);
  assert.ok(patch.y1 > posed.trunk.cy - 105);
  assert.ok(patch.x1 - patch.x0 < posed.head.w * 0.4, "patch stays narrow and interior");
});

test("hop move preserves volume at every key", () => {
  const out = move({ move: "hop", node: "milo", startFrame: 0, height: 170, frames: 12 });
  assert.ok(out.volume.apex >= 0.98 && out.volume.apex <= 1.02);
  assert.ok(out.volume.land >= 0.98 && out.volume.land <= 1.02);
  assert.ok(out.tracks.length === 3, "hop emits y, scaleY, and scaleX tracks");
  assert.ok(out.tracks.every((t) => t.keys.length === 5), "each hop track has 5 keys");
  const yKeys = out.tracks.find((t) => t.prop === "transform.y").keys;
  assert.deepEqual(yKeys.map((k) => k.v), [0, 8, -170, 0, 0]);
});

test("hop move with landY lands below its start, apex above the chord", () => {
  const out = move({ move: "hop", node: "milo", startFrame: 0, height: 60, frames: 12, landY: 252 });
  assert.ok(out.volume.apex >= 0.98 && out.volume.apex <= 1.02);
  assert.ok(out.volume.land >= 0.98 && out.volume.land <= 1.02);
  const yKeys = out.tracks.find((t) => t.prop === "transform.y").keys;
  // Apex sits 60 above the takeoff-landing chord: 252 / 2 - 60 = 66.
  assert.deepEqual(yKeys.map((k) => k.v), [0, 8, 66, 252, 252]);
  assert.ok(out.tracks.every((t) => t.keys.length === 5), "each hop track has 5 keys");
});

test("the character bbox contains the ear tips, even on a raised head", () => {
  // Ear tips sit ~0.23U above the head top (M16-M18). A raised head
  // (hop stretch) lifts them past a 4 px margin, so the viewBox used
  // to cut them off at the node top and the frame clipped the ears
  // mid-hop. The bbox top must sit above the highest drawn ear tip,
  // with the tip rotated by the rig head tilt about the head centre.
  for (const presetName of ["stand", "sleepy", "hop", "walk"]) {
    const preset = posePreset(presetName);
    const posed = rig(plan, preset.params);
    const faced = face({ cx: posed.head.cx, cy: posed.head.cy, w: posed.head.w, h: posed.head.h, turn: posed.head.turn }, posed.head.view, "neutral");
    const rendered = renderCharacter(plan, posed, faced);
    const rad = (posed.head.rotation * Math.PI) / 180;
    const restCx = LAYOUT.head.cx * plan.U;
    const restCy = LAYOUT.head.cy * plan.U;
    let tipY = Infinity;
    for (const ear of [LAYOUT.earLeft, LAYOUT.earRight]) {
      const dx = ear.tipX * plan.U - restCx;
      const dy = ear.tipY * plan.U - restCy;
      const rotatedY = dx * Math.sin(rad) + dy * Math.cos(rad);
      tipY = Math.min(tipY, posed.head.cy + rotatedY);
    }
    assert.ok(tipY >= rendered.bbox.y, `${presetName}: ear tip ${tipY} above bbox top ${rendered.bbox.y}`);
    assert.ok(tipY <= rendered.bbox.y + rendered.bbox.h, `${presetName}: ear tip below bbox bottom`);
  }
});

test("unknown moves throw", () => {
  assert.throws(() => move({ move: "fly", node: "milo" }), /RENDER/);
  assert.throws(() => move({ node: "milo" }), /RENDER/);
});

test("renderScene builds a validated scene with a frames record", () => {
  const built = renderScene({
    id: "test-scene",
    beats: [
      { name: "sit", pose: "sit", startFrame: 0, durationFrames: 8 },
      { name: "hop", pose: "hop", startFrame: 8, durationFrames: 10, move: "hop", moveParams: { height: 120, frames: 4 }, airborne: true },
    ],
    buildPose: (beat) => {
      const preset = posePreset(beat.pose);
      const posed = rig(plan, preset.params);
      const faced = face({ cx: posed.head.cx, cy: posed.head.cy, w: posed.head.w, h: posed.head.h }, posed.head.view, "neutral");
      const rendered = renderCharacter(plan, posed, faced);
      return { svg: rendered.svg, rigParams: posed.params };
    },
    validate: true,
  });
  assert.equal(built.duration, 18);
  assert.equal(built.frames.length, 18);
  assert.equal(built.validation.verdict, "PASS");
  assert.equal(built.poseSvgs.length, 2);
  assert.ok(built.frames.every((f) => f.beat !== null));
  assert.ok(built.frames[0].params !== null, "frames record carries rig params");
});

test("renderScene rejects a bad size and empty beats", () => {
  assert.throws(() => renderScene({ width: 640, height: 480, beats: [{ name: "x", pose: "stand", startFrame: 0, durationFrames: 4 }], buildPose: () => ({ svg: "" }) }), /SCENE_SIZE/);
  assert.throws(() => renderScene({ beats: [], buildPose: () => ({ svg: "" }) }), /SCENE_BEATS/);
});

test("room nodes carry the alarm clock and the backpack", () => {
  const built = renderScene({
    id: "test-scene-room",
    beats: [{ name: "sit", pose: "sit", startFrame: 0, durationFrames: 4 }],
    buildPose: (beat) => {
      const preset = posePreset(beat.pose);
      const posed = rig(plan, preset.params);
      const faced = face({ cx: posed.head.cx, cy: posed.head.cy, w: posed.head.w, h: posed.head.h }, posed.head.view, "neutral");
      const rendered = renderCharacter(plan, posed, faced);
      return { svg: rendered.svg, rigParams: posed.params };
    },
    validate: false,
  });
  const byId = (id) => built.scene.nodes.find((n) => n.id === id);
  const alarm = byId("alarm-clock");
  assert.ok(alarm, "alarm clock room node exists");
  assert.equal(alarm.props.kind, "ellipse");
  assert.equal(alarm.box.y + alarm.box.h, 693, "alarm sits on the mattress top");
  const pack = byId("backpack");
  assert.ok(pack, "backpack room node exists");
  assert.equal(pack.box.x, 1180);
  assert.equal(pack.box.y + pack.box.h, 945, "backpack sits on the floor");
});

test("renderScene yOffset starts Milo on the bed and a hop lands him on the floor", () => {
  const built = renderScene({
    id: "test-scene-bed-hop",
    beats: [
      { name: "sleep", pose: "sleepy", startFrame: 0, durationFrames: 8, x: 90, yOffset: -252 },
      { name: "hop", pose: "hop", startFrame: 8, durationFrames: 10, x: 90, yOffset: -252, move: "hop", moveParams: { height: 60, frames: 4, dx: 100, stretchY: 1.1, squashY: 0.8, landY: 252 } },
    ],
    buildPose: (beat) => {
      const preset = posePreset(beat.pose);
      const posed = rig(plan, preset.params);
      const faced = face({ cx: posed.head.cx, cy: posed.head.cy, w: posed.head.w, h: posed.head.h }, posed.head.view, "neutral");
      const rendered = renderCharacter(plan, posed, faced);
      return { svg: rendered.svg, rigParams: posed.params };
    },
    validate: true,
  });
  assert.equal(built.duration, 18);
  assert.equal(built.frames.length, 18);
  // Frame 0: feet on the mattress top (node box bottom 693).
  assert.equal(built.frames[0].yOffset, -252);
  assert.equal(built.frames[0].box.y + built.frames[0].box.h, 693);
  // Landing frame 14 (8 + 2 + 4): feet on the floor (box bottom 945).
  assert.equal(built.frames[14].beat, "hop");
  assert.equal(built.frames[14].box.y + built.frames[14].box.h, 945);
  assert.equal(built.frames[14].transform.y, 252);
  // Settle frame 17: still on the floor.
  assert.equal(built.frames[17].box.y + built.frames[17].box.h, 945);
  // The hop node starts at the bed level in the scene JSON.
  const hopNode = built.scene.nodes.find((n) => n.id === "milo-hop");
  assert.equal(hopNode.box.y, 270 - 252);
  assert.equal(built.validation.verdict, "PASS");
});

test("renderScene rejects a non-numeric yOffset", () => {
  assert.throws(
    () =>
      renderScene({
        beats: [{ name: "x", pose: "stand", startFrame: 0, durationFrames: 4, yOffset: "bed" }],
        buildPose: () => ({ svg: "" }),
      }),
    /yOffset/,
  );
});
