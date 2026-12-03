// P2 workstream C: props as real scene nodes. Run:
//   node --test tests/motion/prop-nodes.test.mjs
// The main case replays P1 part B ("pick up a toy": grasp frame 48,
// release frame 90) through compileMotion, then attachPropsToScene,
// and checks the prop node the way the RENDERER sees it: via the
// real sampleScene, which composes the parent chain into world
// transform.x/y/rotation/scale. No render or pixel proof is run here.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolveShow, canonicalStringify } from "../../src/show/resolver.mjs";
import { validateScene } from "../../src/scene/validate.mjs";
import { sampleScene } from "../../src/scene/evaluate.mjs";
import { compileMotion } from "../../src/motion/compiler.mjs";
import { attachPropsToScene } from "../../src/motion/prop-nodes.mjs";

const FX = new URL("../show/fixtures/", import.meta.url);
const load = (name) => JSON.parse(readFileSync(new URL(name, FX), "utf8"));
const loadFx = (name) => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8"));
const clone = (v) => JSON.parse(JSON.stringify(v));
const gateFx = loadFx("proof-gate-p1-directives.json");
const redBall = loadFx("red-ball-prop.json");
const pottedPlant = JSON.parse(readFileSync(new URL("../world/fixtures/potted-plant.json", import.meta.url), "utf8"));
// The red-ball fixture reuses the red toy-ball SVG bytes from the
// world fixtures (its sha256 matches that file); the library owns
// the final red-ball asset, this stand-in keeps the P1 case exact.
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

/** World position of a prop-local point from real sampleScene output. */
function attachWorld(sampled, node, local) {
  const L = [(node.box.x || 0) + (sampled["transform.x"] || 0), (node.box.y || 0) + (sampled["transform.y"] || 0)];
  const A = [sampled["transform.anchorX"] ?? (node.box.w || 0) / 2, sampled["transform.anchorY"] ?? (node.box.h || 0) / 2];
  const sx = sampled["transform.scaleX"] ?? sampled["transform.scale"] ?? 1;
  const sy = sampled["transform.scaleY"] ?? sampled["transform.scale"] ?? 1;
  const r = ((sampled["transform.rotation"] ?? 0) * Math.PI) / 180;
  const cos = Math.cos(r);
  const sin = Math.sin(r);
  const a = sx * cos;
  const b = sy * sin;
  const c = -sx * sin;
  const d = sy * cos;
  const px = local.x - A[0];
  const py = local.y - A[1];
  return { x: L[0] + A[0] + a * px + c * py, y: L[1] + A[1] + b * px + d * py };
}

const freshBundle = (sceneOverrides = {}) => {
  const scenesById = new Map([
    ["scene-milo", { ...load("scene-milo.json"), ...sceneOverrides.milo }],
    ["scene-nia", load("scene-nia.json")],
  ]);
  return resolveShow({
    bible: load("bible.json"),
    characters: [load("character-milo.json"), load("character-nia.json")],
    episode: load("episode.json"),
    scenesById,
  }).bundle;
};

/** P1 part B compiled: walk to the toy, grasp 48, release 90. */
function compilePartB(bundle) {
  const sceneEntry = bundle.scenes.find((s) => s.sceneId === "scene-milo");
  return compileMotion({ bundle, scene: clone(sceneEntry.scene), directives: clone(gateFx.partB.directives) });
}

test("pick up a toy: prop node exists, follows the hand while held, rests on the ground otherwise", () => {
  const bundle = freshBundle();
  const out = compilePartB(bundle);
  const sceneBefore = JSON.stringify(out.scene);
  const reportBefore = JSON.stringify(out.report);
  const framesBefore = JSON.stringify(out.frames);
  assert.equal(JSON.stringify(out.scene).includes("red-ball"), false, "P1 scene has no prop node");
  const states = out.frames["milo-1"];
  const at = (f) => states[f - out.report.framesStart];
  assert.equal(at(47).contact.held, false);
  for (const f of [48, 60, 89]) assert.equal(at(f).contact.held, true, `held at ${f}`);
  assert.equal(at(90).contact.held, false);

  const { scene, report } = attachPropsToScene({ scene: out.scene, report: out.report, props: [redBall, pottedPlant], frames: out.frames });
  assert.equal(validateScene(scene).errors.length, 0, JSON.stringify(validateScene(scene).errors));
  // Inputs untouched.
  assert.equal(JSON.stringify(out.scene), sceneBefore);
  assert.equal(JSON.stringify(out.report), reportBefore);
  assert.equal(JSON.stringify(out.frames), framesBefore);

  const node = scene.nodes.find((n) => n.id === "prop-red-ball-v1.0.0-milo-1");
  assert.ok(node, "prop node exists");
  assert.equal(node.type, "image");
  assert.equal(node.parent, "milo", "no hand part-node in scene-milo, so parented to the character node");
  assert.equal(node.props.src, redBall.asset.uri);
  assert.equal(node.props.fit, "contain");
  assert.equal(node.box.w, 0.08 * 1920);
  assert.equal(node.box.h, 0.12 * 1080);
  assert.equal(node.z, 4);
  assert.deepEqual(node.visible, { in: 0, out: 240 });

  const pn = report.propNodes.nodes[0];
  assert.equal(pn.parentKind, "character");
  assert.equal(pn.nodeResolution, "single-rig-node");
  assert.equal(pn.heldTracking, "per-frame");
  assert.equal(pn.hideWhenAtRest, false);
  assert.deepEqual(pn.windows.map((w) => [w.graspFrame, w.releaseFrame, w.unclosed]), [[48, 90, false]]);
  assert.deepEqual(report.propNodes.skipped, [{ propId: "potted-plant", reason: "no-contact-events" }]);
  // P1 report fields are untouched.
  assert.deepEqual(report.contactEvents, out.report.contactEvents);

  const handLocal = { x: 0.5 * node.box.w, y: 0.5 * node.box.h };
  const groundLocal = { x: 0.5 * node.box.w, y: 1 * node.box.h };
  const graspAttach = at(48).contact.attach;
  const releaseRest = at(89).contact.attach;
  // Held: hand attach point lands on the solved hand, to 0.01 px.
  for (const f of [48, 60, 89]) {
    const world = attachWorld(sampleScene(scene, f)[node.id], node, handLocal);
    assert.ok(dist(world, at(f).contact.attach) <= 0.01, `f=${f} hand attach off by ${dist(world, at(f).contact.attach)}`);
  }
  // At rest: ground attach point sits on the rest point.
  for (const f of [0, 47]) {
    const world = attachWorld(sampleScene(scene, f)[node.id], node, groundLocal);
    assert.ok(dist(world, graspAttach) <= 0.01, `f=${f} ground point off by ${dist(world, graspAttach)}`);
  }
  for (const f of [90, 91, 120]) {
    const world = attachWorld(sampleScene(scene, f)[node.id], node, groundLocal);
    assert.ok(dist(world, releaseRest) <= 0.01, `f=${f} ground point off by ${dist(world, releaseRest)}`);
  }
  // No mid-air appearance: the prop is visible at every sampled frame.
  for (const f of [0, 47, 48, 89, 90, 120, 239]) {
    assert.equal(sampleScene(scene, f)[node.id].visible, true, `visible at ${f}`);
    assert.equal(sampleScene(scene, f)[node.id]["transform.opacity"] ?? 1, 1, `opaque at ${f}`);
  }
});

test("determinism: two runs are byte-identical", () => {
  const bundle = freshBundle();
  const out = compilePartB(bundle);
  const a = attachPropsToScene({ scene: out.scene, report: out.report, props: [redBall], frames: out.frames });
  const b = attachPropsToScene({ scene: out.scene, report: out.report, props: [redBall], frames: out.frames });
  assert.equal(canonicalStringify(a.scene), canonicalStringify(b.scene));
  assert.equal(canonicalStringify(a.report), canonicalStringify(b.report));
});

test("explicit cast resolves the character node and is recorded", () => {
  const bundle = freshBundle();
  const out = compilePartB(bundle);
  const { report } = attachPropsToScene({
    scene: out.scene,
    report: out.report,
    props: [redBall],
    frames: out.frames,
    cast: [{ instanceId: "milo-1", node: "milo" }],
  });
  assert.equal(report.propNodes.nodes[0].nodeResolution, "cast");
  assert.equal(report.propNodes.nodes[0].parentNode, "milo");
});

test("hand part-node present: prop parents to the hand node and still lands on the solved hand", () => {
  const armNode = { id: "milo-arm-right", type: "shape", parent: null, z: 4, box: { x: 1050, y: 600, w: 40, h: 120 }, props: { fill: "furMilo", kind: "rect", radius: 19 } };
  const miloScene = load("scene-milo.json");
  miloScene.nodes.push(armNode);
  const bundle = freshBundle({ milo: miloScene });
  const out = compilePartB(bundle);
  assert.ok(out.report.partNodes.present.includes("milo-arm-right"), "compiler writes arm tracks once the node exists");
  const { scene, report } = attachPropsToScene({ scene: out.scene, report: out.report, props: [redBall], frames: out.frames });
  assert.equal(validateScene(scene).errors.length, 0, JSON.stringify(validateScene(scene).errors));
  const node = scene.nodes.find((n) => n.id === "prop-red-ball-v1.0.0-milo-1");
  assert.equal(node.parent, "milo-arm-right");
  assert.equal(report.propNodes.nodes[0].parentKind, "hand");
  const states = out.frames["milo-1"];
  const at = (f) => states[f - out.report.framesStart];
  const handLocal = { x: 0.5 * node.box.w, y: 0.5 * node.box.h };
  const groundLocal = { x: 0.5 * node.box.w, y: 1 * node.box.h };
  for (const f of [48, 60, 89]) {
    const world = attachWorld(sampleScene(scene, f)[node.id], node, handLocal);
    assert.ok(dist(world, at(f).contact.attach) <= 0.01, `f=${f} hand attach off by ${dist(world, at(f).contact.attach)}`);
  }
  for (const f of [0, 90]) {
    const want = f === 0 ? at(48).contact.attach : at(89).contact.attach;
    const world = attachWorld(sampleScene(scene, f)[node.id], node, groundLocal);
    assert.ok(dist(world, want) <= 0.01, `f=${f} ground point off by ${dist(world, want)}`);
  }
});

test("hideWhenAtRest: opacity track hides the prop outside the held window", () => {
  const bundle = freshBundle();
  const out = compilePartB(bundle);
  const { scene } = attachPropsToScene({ scene: out.scene, report: out.report, props: [redBall], frames: out.frames, hideWhenAtRest: true });
  assert.equal(validateScene(scene).errors.length, 0);
  const nodeId = "prop-red-ball-v1.0.0-milo-1";
  const track = scene.timeline.find((t) => t.node === nodeId && t.prop === "transform.opacity");
  assert.ok(track, "opacity track exists");
  const op = (f) => track.keys.find((k) => k.f === f).v;
  assert.equal(op(0), 0);
  assert.equal(op(47), 0);
  assert.equal(op(48), 1);
  assert.equal(op(89), 1);
  assert.equal(op(90), 0);
  assert.equal(sampleScene(scene, 0)[nodeId]["transform.opacity"], 0);
  assert.equal(sampleScene(scene, 48)[nodeId]["transform.opacity"], 1);
  assert.equal(sampleScene(scene, 90)[nodeId]["transform.opacity"], 0);
});

// Fabricated minimal inputs for the error paths: a scene with one
// rigged node, a report, and hand-built frames. Only the fields
// attachPropsToScene reads are present.
function fabricated({ events, frameStates, instances = ["milo-1"], propsList = [redBall] }) {
  const scene = load("scene-milo.json");
  const report = { framesStart: 0, framesEnd: 20, instances, contactEvents: events };
  const frames = { "milo-1": frameStates };
  return { scene, report, frames, props: propsList };
}
const heldState = (f, attach = { x: 1100 + f, y: 700 }) => ({ frame: f, contact: { propId: "red-ball", held: true, attach } });
const freeState = (f) => ({ frame: f, contact: { propId: null, held: false, attach: null } });
const range = (from, to, fn) => {
  const out = [];
  for (let f = from; f <= to; f++) out.push(fn(f));
  return out;
};

test("errors are named with frame numbers, never a silent drop", () => {
  // Unknown prop.
  assert.throws(
    () => attachPropsToScene(fabricated({ events: [{ frame: 10, action: "grasp", prop: "ghost", attach: { x: 1, y: 2 } }], frameStates: range(0, 20, (f) => (f === 10 ? { frame: 10, contact: { propId: "ghost", held: true, attach: { x: 1, y: 2 } } } : freeState(f))) })),
    (e) => e.code === "PROP_UNKNOWN" && /frame 10/.test(e.message),
  );
  // Not graspable.
  assert.throws(
    () =>
      attachPropsToScene(
        fabricated({
          events: [{ frame: 10, action: "grasp", prop: "potted-plant", attach: { x: 1, y: 2 } }],
          frameStates: range(0, 20, (f) => (f === 10 ? { frame: 10, contact: { propId: "potted-plant", held: true, attach: { x: 1, y: 2 } } } : freeState(f))),
          propsList: [pottedPlant],
        }),
      ),
    (e) => e.code === "PROP_NOT_GRASPABLE" && /frame 10/.test(e.message),
  );
  // Grasp before release (second grasp while held).
  assert.throws(
    () =>
      attachPropsToScene(
        fabricated({
          events: [
            { frame: 10, action: "grasp", prop: "red-ball", attach: { x: 1110, y: 700 } },
            { frame: 15, action: "grasp", prop: "red-ball", attach: { x: 1115, y: 700 } },
          ],
          frameStates: range(0, 20, (f) => (f >= 10 ? heldState(f) : freeState(f))),
        }),
      ),
    (e) => e.code === "GRASP_BEFORE_RELEASE" && /frame 15/.test(e.message),
  );
  // Release with no grasp open (frames show it held at 9, report has no grasp).
  assert.throws(
    () =>
      attachPropsToScene(
        fabricated({
          events: [{ frame: 10, action: "release", prop: "red-ball", attach: null }],
          frameStates: range(0, 20, (f) => (f === 9 ? heldState(9) : freeState(f))),
        }),
      ),
    (e) => e.code === "RELEASE_WITHOUT_GRASP" && /frame 10/.test(e.message),
  );
  // Grasp with no solved hand position.
  assert.throws(
    () =>
      attachPropsToScene(
        fabricated({
          events: [{ frame: 10, action: "grasp", prop: "red-ball", attach: null }],
          frameStates: range(0, 20, (f) => (f === 10 ? heldState(10) : freeState(f))),
        }),
      ),
    (e) => e.code === "CONTACT_NO_HAND" && /frame 10/.test(e.message),
  );
  // Two versions of one prop id.
  assert.throws(
    () =>
      attachPropsToScene(
        fabricated({
          events: [{ frame: 10, action: "grasp", prop: "red-ball", attach: { x: 1110, y: 700 } }],
          frameStates: range(0, 20, (f) => (f === 10 ? heldState(10) : freeState(f))),
          propsList: [redBall, { ...redBall, version: "1.0.1" }],
        }),
      ),
    (e) => e.code === "PROP_VERSION_AMBIGUOUS" && /frame 10/.test(e.message),
  );
  // Two instances holding the same prop at the grasp frame.
  assert.throws(
    () =>
      attachPropsToScene({
        scene: load("scene-milo.json"),
        report: { framesStart: 0, framesEnd: 20, instances: ["milo-1", "nia-1"], contactEvents: [{ frame: 10, action: "grasp", prop: "red-ball", attach: { x: 1110, y: 700 } }] },
        props: [redBall],
        frames: { "milo-1": range(0, 20, (f) => (f === 10 ? heldState(10) : freeState(f))), "nia-1": range(0, 20, (f) => (f === 10 ? heldState(10) : freeState(f))) },
      }),
    (e) => e.code === "CONTACT_AMBIGUOUS_INSTANCE" && /frame 10/.test(e.message),
  );
  // Cast points at a node that is not in the scene.
  assert.throws(
    () =>
      attachPropsToScene({
        ...fabricated({
          events: [{ frame: 10, action: "grasp", prop: "red-ball", attach: { x: 1110, y: 700 } }],
          frameStates: range(0, 20, (f) => (f === 10 ? heldState(10) : freeState(f))),
        }),
        cast: [{ instanceId: "milo-1", node: "ghost-node" }],
      }),
    (e) => e.code === "CONTACT_NO_CHARACTER_NODE" && /frame 10/.test(e.message),
  );
});

test("unclosed grasp stays held through the last frame and is recorded", () => {
  const { scene, report } = attachPropsToScene(
    fabricated({
      events: [{ frame: 10, action: "grasp", prop: "red-ball", attach: { x: 1110, y: 700 } }],
      frameStates: range(0, 20, (f) => (f >= 10 ? heldState(f) : freeState(f))),
    }),
  );
  assert.equal(validateScene(scene).errors.length, 0);
  const pn = report.propNodes.nodes[0];
  assert.deepEqual(pn.windows.map((w) => [w.graspFrame, w.releaseFrame, w.unclosed]), [[10, null, true]]);
  assert.equal(pn.heldTracking, "per-frame");
  const node = scene.nodes.find((n) => n.id === "prop-red-ball-v1.0.0-milo-1");
  const handLocal = { x: 0.5 * node.box.w, y: 0.5 * node.box.h };
  const world = attachWorld(sampleScene(scene, 20)[node.id], node, handLocal);
  assert.ok(dist(world, { x: 1120, y: 700 }) <= 0.01, `held at 20, off by ${dist(world, { x: 1120, y: 700 })}`);
});

test("without frames the prop holds static at the grasp point and the report says so", () => {
  const bundle = freshBundle();
  const out = compilePartB(bundle);
  const { scene, report } = attachPropsToScene({ scene: out.scene, report: out.report, props: [redBall] });
  assert.equal(validateScene(scene).errors.length, 0);
  assert.equal(report.propNodes.nodes[0].heldTracking, "static-grasp-point");
  const node = scene.nodes.find((n) => n.id === "prop-red-ball-v1.0.0-milo-1");
  const handLocal = { x: 0.5 * node.box.w, y: 0.5 * node.box.h };
  // Static hold: the hand attach sits on the grasp attach at every held frame.
  for (const f of [48, 60, 89]) {
    const world = attachWorld(sampleScene(scene, f)[node.id], node, handLocal);
    assert.ok(dist(world, { x: 1136, y: 820.44 }) <= 0.01, `f=${f} static hold off by ${dist(world, { x: 1136, y: 820.44 })}`);
  }
});
