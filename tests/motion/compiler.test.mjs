// P1 motion compiler tests. Run: node --test tests/motion/compiler.test.mjs
// Fixtures come from the P0 show layer (resolveShow over the milo
// episode): milo is cast to node "milo", box h=400, rig L1=52 L2=48.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolveShow, canonicalStringify } from "../../src/show/resolver.mjs";
import { validateScene } from "../../src/scene/validate.mjs";
import { sampleScene } from "../../src/scene/evaluate.mjs";
import { validateDirectives } from "../../src/motion/directives.mjs";
import { compileMotion } from "../../src/motion/compiler.mjs";
import { auditMotion } from "../../src/motion/audit.mjs";

const FX = new URL("../show/fixtures/", import.meta.url);
const load = (name) => JSON.parse(readFileSync(new URL(name, FX), "utf8"));
const fresh = () => {
  const bible = load("bible.json");
  const milo = load("character-milo.json");
  const nia = load("character-nia.json");
  const episode = load("episode.json");
  const scenesById = new Map([
    ["scene-milo", load("scene-milo.json")],
    ["scene-nia", load("scene-nia.json")],
  ]);
  const { bundle } = resolveShow({ bible, characters: [milo, nia], episode, scenesById });
  const scene = JSON.parse(JSON.stringify(bundle.scenes[0].scene));
  return { bundle, scene, before: JSON.stringify(scene) };
};
const codes = (r) => r.errors.map((e) => e.code);

test("unknown verb, instance, frame range, pose, and expression are rejected with named codes", () => {
  const { bundle } = fresh();
  assert.ok(codes(validateDirectives([{ on: "milo-1", do: "dance", t0: 0, t1: 10 }], bundle)).includes("UNKNOWN_VERB"));
  assert.ok(codes(validateDirectives([{ on: "ghost-1", do: "hop", t0: 0, t1: 10 }], bundle)).includes("UNKNOWN_INSTANCE"));
  assert.ok(codes(validateDirectives([{ on: "milo-1", do: "hop", t0: 10, t1: 10 }], bundle)).includes("BAD_FRAME_RANGE"));
  assert.ok(codes(validateDirectives([{ on: "milo-1", do: "hop", t0: 5, t1: 5.5 }], bundle)).includes("BAD_FRAME_RANGE"));
  assert.ok(codes(validateDirectives([{ on: "milo-1", do: "gesture", pose: "backflip", t0: 0, t1: 10 }], bundle)).includes("UNKNOWN_POSE"));
  assert.ok(codes(validateDirectives([{ on: "milo-1", do: "pose", pose: "handstand", t0: 0, t1: 10 }], bundle)).includes("UNKNOWN_POSE"));
  // Item 4 (Dec 7, 2026): "angry" is now a valid face expression, so
  // the unknown-expression case uses a name outside the 10-set.
  assert.ok(codes(validateDirectives([{ on: "milo-1", do: "face", expression: "furious", t0: 0, t1: 10 }], bundle)).includes("UNKNOWN_EXPRESSION"));
  assert.ok(codes(validateDirectives([{ on: "milo-1", do: "react", emotion: "bored", t0: 0, t1: 10 }], bundle)).includes("UNKNOWN_EXPRESSION"));
  assert.deepEqual(codes(validateDirectives([{ on: "milo-1", do: "hop", t0: 0, t1: 10 }], bundle)), []);
});

test("unreachable grasp target is UNREACHABLE_TARGET; a close grasp validates", () => {
  const { bundle } = fresh();
  // Right shoulder at rest is near (1032, 712); L = 100 px.
  const far = validateDirectives(
    [{ on: "milo-1", do: "contact", action: "grasp", prop: "red-ball", propPos: { x: 1500, y: 700 }, t0: 0, t1: 10 }],
    bundle,
  );
  assert.ok(codes(far).includes("UNREACHABLE_TARGET"), JSON.stringify(far.errors));
  const near = validateDirectives(
    [{ on: "milo-1", do: "contact", action: "grasp", prop: "red-ball", propPos: { x: 1040, y: 800 }, t0: 0, t1: 10 }],
    bundle,
  );
  assert.deepEqual(near.errors, [], JSON.stringify(near.errors));
});

test("walkTo compiles to a validateScene-clean scene with transform.x moving toward the target", () => {
  const { bundle, scene, before } = fresh();
  const directives = [{ on: "milo-1", do: "walkTo", to: { x: 1200, y: 500 }, gait: "walk", energy: 0.5, t0: 0, t1: 48 }];
  const { scene: out, frames, report } = compileMotion({ bundle, scene, directives });
  assert.deepEqual(validateScene(out).errors, [], JSON.stringify(validateScene(out).errors));
  assert.equal(JSON.stringify(scene), before, "the input scene must not be mutated");
  assert.equal(out.schema, "hme.scene/1.0");
  assert.equal(report.framesStart, 0);
  assert.equal(report.framesEnd, 48);
  const milo = frames["milo-1"];
  assert.equal(milo.length, 49);
  assert.ok(Math.abs(milo[48].root.x - 1200) < 0.01, `root.x at t1 is ${milo[48].root.x}, expected 1200`);
  assert.ok(Math.abs(milo[0].root.x - 900) < 0.01, `root.x at t0 is ${milo[0].root.x}, expected 900`);
  assert.ok(milo[48].root.x > milo[0].root.x, "root must move toward the target");
  const track = out.timeline.find((t) => t.node === "milo" && t.prop === "transform.x");
  assert.ok(track, "transform.x track must exist");
  assert.ok(track.keys.length > 2, "walk writes per-frame keys");
  assert.equal(track.keys[0].f, 0);
  assert.equal(track.keys[track.keys.length - 1].f, 48);
  assert.ok(track.keys[track.keys.length - 1].v > track.keys[0].v, "scene keys move toward the target");
  const atEnd = sampleScene(out, 48);
  assert.ok(Math.abs(atEnd.milo["transform.x"] - 300) < 0.01, `sampled transform.x at 48 is ${atEnd.milo["transform.x"]}, expected 300`);
  assert.deepEqual(report.audit["milo-1"].errors, [], JSON.stringify(report.audit["milo-1"].errors));
});

test("same inputs compile identically twice", () => {
  const { bundle, scene } = fresh();
  const directives = [
    { on: "milo-1", do: "walkTo", to: { x: 1200, y: 500 }, gait: "walk", t0: 0, t1: 48 },
    { on: "milo-1", do: "gesture", pose: "point", arm: "right", t0: 12, t1: 36 },
    { on: "milo-1", do: "react", emotion: "laugh", intensity: 0.8, t0: 60, t1: 96 },
  ];
  const a = compileMotion({ bundle, scene: JSON.parse(JSON.stringify(scene)), directives });
  const b = compileMotion({ bundle, scene: JSON.parse(JSON.stringify(scene)), directives });
  assert.equal(canonicalStringify(a.scene), canonicalStringify(b.scene));
  assert.deepEqual(a.frames, b.frames);
  assert.deepEqual(a.report, b.report);
});

test("gesture overrides only one arm; the other arm keeps its walk swing", () => {
  const { bundle, scene } = fresh();
  const directives = [
    { on: "milo-1", do: "walkTo", to: { x: 1200, y: 500 }, gait: "walk", t0: 0, t1: 48 },
    { on: "milo-1", do: "gesture", pose: "point", arm: "right", t0: 12, t1: 36 },
  ];
  const { frames, report } = compileMotion({ bundle, scene, directives });
  const override = report.collisions.find((c) => c.type === "OVERRIDE" && c.channel === "arms.right");
  assert.ok(override, `expected an arms.right OVERRIDE, got ${JSON.stringify(report.collisions)}`);
  assert.ok(!report.collisions.some((c) => c.channel === "arms.left"), "the left arm must not be overridden");
  const milo = frames["milo-1"];
  // Mid-hold the right hand is at the point target (0.86, -0.32).
  // The gesture's rise takes 16 frames at the QA hand-speed cap
  // (13 px/frame), so full extension is reached at frame 28 and
  // held through frame 32; frame 24 is still mid-rise.
  const mid = milo[30].arms.right.targetUnits;
  assert.ok(Math.abs(mid.x - 0.86) < 0.01 && Math.abs(mid.y - -0.32) < 0.01, `right target at 30 is ${JSON.stringify(mid)}`);
  assert.equal(milo[30].arms.right.hand, "point");
  assert.equal(milo[30].arms.right.reached, true);
  // The left arm keeps swinging: its target changes across the window.
  const leftTargets = milo.slice(12, 37).map((s) => `${s.arms.left.targetUnits.x},${s.arms.left.targetUnits.y}`);
  assert.ok(new Set(leftTargets).size > 5, `left arm must keep swinging, saw ${new Set(leftTargets).size} distinct targets`);
  // Provenance traces the gesture to the point clip.
  const prov = report.provenance.find((p) => p.verb === "gesture");
  assert.equal(prov.clipId, "point");
  assert.ok(prov.channels.includes("arms.right"));
});

test("hard channel collisions throw CHANNEL_COLLISION", () => {
  const { bundle, scene } = fresh();
  assert.throws(
    () =>
      compileMotion({
        bundle,
        scene,
        directives: [
          { on: "milo-1", do: "walkTo", to: { x: 1200, y: 500 }, t0: 0, t1: 48 },
          { on: "milo-1", do: "walkTo", to: { x: 1300, y: 500 }, t0: 24, t1: 72 },
        ],
      }),
    /CHANNEL_COLLISION/,
  );
  assert.throws(
    () =>
      compileMotion({
        bundle,
        scene,
        directives: [
          { on: "milo-1", do: "react", emotion: "laugh", t0: 0, t1: 36 },
          { on: "milo-1", do: "face", expression: "happy", t0: 12, t1: 24 },
        ],
      }),
    /CHANNEL_COLLISION/,
  );
});

test("contact grasp sets held=true at the grasp frame and release clears it", () => {
  const { bundle, scene } = fresh();
  const directives = [
    { on: "milo-1", do: "contact", action: "grasp", prop: "red-ball", propPos: { x: 1040, y: 800 }, t0: 10, t1: 20 },
    { on: "milo-1", do: "contact", action: "release", prop: "red-ball", t0: 30, t1: 40 },
  ];
  const { frames, report, scene: outScene } = compileMotion({ bundle, scene, directives });
  const milo = frames["milo-1"];
  // Frames cover [min t0, max t1] = [10, 40], so index by offset.
  const at = (f) => milo[f - 10];
  assert.equal(at(10).contact.held, true);
  assert.equal(at(10).contact.propId, "red-ball");
  assert.ok(at(10).contact.attach && typeof at(10).contact.attach.x === "number", "grasp attach must be the solved hand position");
  assert.equal(at(29).contact.held, true, "held latches until the release");
  assert.equal(at(30).contact.held, false);
  assert.equal(at(30).contact.attach, null);
  const grasp = report.contactEvents.find((e) => e.action === "grasp");
  assert.equal(grasp.frame, 10);
  assert.equal(grasp.prop, "red-ball");
  assert.ok(grasp.attach && Math.abs(grasp.attach.x - at(10).contact.attach.x) < 0.01);
  assert.ok(report.contactEvents.some((e) => e.action === "release" && e.frame === 30));
  assert.ok(!JSON.stringify(outScene).includes("red-ball"), "no prop node is added to the scene");
  assert.deepEqual(validateScene(compileMotion({ bundle, scene: JSON.parse(JSON.stringify(scene)), directives }).scene).errors, []);
});

test("audit catches a deliberately broken frame", () => {
  const { bundle, scene } = fresh();
  const { frames } = compileMotion({
    bundle,
    scene,
    directives: [{ on: "milo-1", do: "walkTo", to: { x: 1200, y: 500 }, gait: "walk", t0: 0, t1: 48 }],
  });
  const milo = load("character-milo.json");
  const clean = auditMotion(frames["milo-1"], milo.rig, 400);
  assert.deepEqual(clean.errors, [], JSON.stringify(clean.errors));
  assert.equal(clean.metrics.unreachableCount, 0);
  assert.ok(clean.metrics.boneVarianceMaxPct <= 0.1, `clean bone variance ${clean.metrics.boneVarianceMaxPct}`);
  assert.ok(clean.metrics.footSlipMaxPx <= 0.5, `clean foot slip ${clean.metrics.footSlipMaxPx}`);
  const broken = JSON.parse(JSON.stringify(frames["milo-1"]));
  broken[24].arms.left.targetUnits = { x: 1.5, y: 0 };
  broken[24].arms.left.reached = false;
  const bad = auditMotion(broken, milo.rig, 400);
  assert.ok(bad.errors.some((e) => e.code === "UNREACHABLE_TARGET"), JSON.stringify(bad.errors));
  assert.ok(bad.errors.some((e) => e.code === "BONE_LENGTH_VARIANCE"), JSON.stringify(bad.errors));
  assert.ok(bad.metrics.boneVarianceMaxPct > 0.1, `broken bone variance ${bad.metrics.boneVarianceMaxPct}`);
  assert.ok(bad.metrics.unreachableCount >= 1);
});

test("cam, hop, turn, pose, and face verbs compile to a clean scene", () => {
  const { bundle, scene } = fresh();
  const { scene: out, frames, report } = compileMotion({
    bundle,
    scene,
    directives: [
      { on: "milo-1", do: "cam", type: "zoom", targetBox: { x: 800, y: 400, w: 400, h: 400 }, t0: 0, t1: 24 },
      { on: "milo-1", do: "hop", t0: 30, t1: 54 },
      { on: "milo-1", do: "turn_around", degrees: 180, t0: 60, t1: 84 },
      { on: "milo-1", do: "pose", pose: "sit", t0: 90, t1: 120 },
      { on: "milo-1", do: "face", expression: "happy", t0: 130, t1: 150 },
    ],
  });
  assert.deepEqual(validateScene(out).errors, [], JSON.stringify(validateScene(out).errors));
  const cam = out.timeline.filter((t) => t.node === "camera");
  assert.ok(cam.some((t) => t.prop === "zoom"), "a zoom track must exist");
  const zoom = cam.find((t) => t.prop === "zoom");
  assert.ok(zoom.keys[zoom.keys.length - 1].v > 1, "zoom must end above 1 for a 400px box in a 1920px scene");
  const milo = frames["milo-1"];
  assert.ok(milo[42].root.y < milo[30].root.y, "the hop must lift the root mid-window");
  assert.ok(Math.abs(milo[84].root.rotationDeg - 180) < 0.5, `turn must end at 180 deg, got ${milo[84].root.rotationDeg}`);
  assert.ok(milo[110].root.y > milo[90].root.y, "the sit must drop the root");
  assert.equal(milo[140].face.expression, "happy");
  assert.ok(report.provenance.every((p) => p.clipId !== undefined && p.primitive !== undefined), "every provenance entry names a clip or a primitive");
  assert.ok(report.armsInFramesOnly === true, "the fixture scene has no arm part nodes, so arms live in frames only");
});

test("react hold extends the window when the directive is too short", () => {
  const { bundle, scene } = fresh();
  const { report } = compileMotion({
    bundle,
    scene,
    directives: [{ on: "milo-1", do: "react", emotion: "surprise", hold: 20, t0: 0, t1: 12 }],
  });
  assert.equal(report.beatExtensions.length, 1);
  assert.ok(report.beatExtensions[0].to > 12, "the window must extend past t1");
  assert.ok(report.framesEnd >= report.beatExtensions[0].to);
});
