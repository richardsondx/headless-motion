// tests/character/telemetry.test.mjs — SV-1: rig telemetry export.
//
// Pass bar (BACKLOG.md, SV-1): for one known fixture scene, every
// telemetry joint matches the rig solver output exactly on all
// frames, and a test that deletes one joint from the file makes the
// checker refuse the render as not testable.
//
// The exact-match test does not call the telemetry module's math.
// It recomputes every joint here, from the fixture's bone lengths,
// the documented rest layout, and the expanded scene's rotation
// tracks (the solver output), with its own sampler, its own rotation
// function, and its own forward kinematics. Equality is exact, after
// the solver's 3-decimal rounding.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expandCharacter2 } from "../../src/rig/expand.mjs";
import {
  TELEMETRY_SCHEMA, REQUIRED_JOINTS, FOOT_LENGTH_OF_LOWER_LEG,
  buildTelemetry, validateTelemetry, assertTestable, expandCharacter2WithTelemetry,
} from "../../src/rig/telemetry.mjs";

const load = (rel) => JSON.parse(readFileSync(new URL(rel, import.meta.url), "utf8"));
const tallo = load("./fixtures/character-tallo.json");
const podo = load("./fixtures/character-podo.json");

const boneScene = (doc) => ({
  schema: "hme.scene/1.0",
  meta: { id: "sv1-telemetry-test", fps: 24, width: 854, height: 480, duration: 120, seed: 1, register: "dark" },
  fonts: [{ family: "Montserrat", weight: 700, src: "fonts/Montserrat-Bold.ttf" }],
  palette: { ground: "#101820", ink: "#f4f1ea", accent: { color: "#e8a33d", source: 0 } },
  nodes: doc.rig.bones.map((b, i) => ({
    id: b.id, type: "shape", parent: null, z: i + 1,
    box: { x: 100, y: 100, w: 60, h: 40 },
    props: { kind: "rect", fill: "ink" },
  })),
  timeline: [],
  events: [],
});
const KEYS = [
  { frame: 0, pose: "idle" },
  { frame: 10, pose: "wave" },
  { frame: 20, pose: "point-left" },
];
const OPTS = { duration: 48, fps: 24 };

// --- independent recomputation (no telemetry-module math) -------------------
const fmt3 = (n) => Number(n.toFixed(3)) + 0;
const rot = (angleDeg, x, y) => {
  const r = (angleDeg * Math.PI) / 180;
  return { x: Math.cos(r) * x - Math.sin(r) * y, y: Math.sin(r) * x + Math.cos(r) * y };
};
const sampleOwn = (track, f) => {
  if (!track) return 0;
  const keys = track.keys;
  if (f <= keys[0].f) return keys[0].v;
  if (f >= keys[keys.length - 1].f) return keys[keys.length - 1].v;
  let k = 1;
  while (keys[k].f <= f) k++;
  const a = keys[k - 1], b = keys[k];
  return a.v + (b.v - a.v) * ((f - a.f) / (b.f - a.f));
};
function expectedJoints(doc, expanded, frame) {
  const H = 400;
  const len = (id) => doc.rig.bones.find((b) => b.id === id).length * H;
  const cx = 100;
  const legLen = len("upperLegL") + len("lowerLegL");
  const pelvis = { x: cx, y: H - legLen };
  const spineLower = { x: cx, y: pelvis.y - len("pelvis") };
  const spineUpper = { x: cx, y: spineLower.y - len("spineLower") };
  const spineTop = spineUpper.y - len("spineUpper");
  const rest = {
    pelvis, spineLower, spineUpper,
    neck: { x: cx, y: spineTop },
    head: { x: cx, y: spineTop - len("neck") },
    upperArmL: { x: cx - 30, y: spineTop }, upperArmR: { x: cx + 30, y: spineTop },
    forearmL: { x: cx - 30, y: spineTop + len("upperArmL") }, forearmR: { x: cx + 30, y: spineTop + len("upperArmR") },
    upperLegL: { x: cx - 14, y: pelvis.y }, upperLegR: { x: cx + 14, y: pelvis.y },
    lowerLegL: { x: cx - 14, y: pelvis.y + len("upperLegL") }, lowerLegR: { x: cx + 14, y: pelvis.y + len("upperLegR") },
  };
  const total = {};
  for (const b of doc.rig.bones) {
    total[b.id] = sampleOwn(expanded.timeline.find((t) => t.node === b.id && t.prop === "transform.rotation"), frame);
  }
  const world = {};
  for (const b of doc.rig.bones) {
    if (b.parent === null) { world[b.id] = { ...rest[b.id] }; continue; }
    const off = rot(total[b.parent], rest[b.id].x - rest[b.parent].x, rest[b.id].y - rest[b.parent].y);
    world[b.id] = { x: world[b.parent].x + off.x, y: world[b.parent].y + off.y };
  }
  const end = (id, dirY) => {
    const d = rot(total[id], 0, dirY);
    return { x: world[id].x + d.x * len(id), y: world[id].y + d.y * len(id) };
  };
  const P = (p) => ({ x: fmt3(p.x), y: fmt3(p.y) });
  const joints = {
    pelvis: P(world.pelvis),
    hipL: P(world.upperLegL), hipR: P(world.upperLegR),
    kneeL: P(world.lowerLegL), kneeR: P(world.lowerLegR),
    ankleL: P(end("lowerLegL", 1)), ankleR: P(end("lowerLegR", 1)),
    shoulderL: P(world.upperArmL), shoulderR: P(world.upperArmR),
    elbowL: P(world.forearmL), elbowR: P(world.forearmR),
    wristL: P(end("forearmL", 1)), wristR: P(end("forearmR", 1)),
    head: P(world.head),
  };
  for (const s of ["L", "R"]) {
    const fd = rot(total[`lowerLeg${s}`], 1, 0);
    const fl = FOOT_LENGTH_OF_LOWER_LEG * len(`lowerLeg${s}`);
    const a = joints[`ankle${s}`];
    joints[`heel${s}`] = { x: fmt3(a.x - fd.x * fl * 0.3), y: fmt3(a.y - fd.y * fl * 0.3) };
    joints[`toe${s}`] = { x: fmt3(a.x + fd.x * fl * 0.7), y: fmt3(a.y + fd.y * fl * 0.7) };
  }
  const ordered = {};
  for (const name of REQUIRED_JOINTS) ordered[name] = joints[name];
  return ordered;
}

// --- the pass bar ------------------------------------------------------------

test("sv1: every telemetry joint matches the rig solver output exactly on all frames", () => {
  for (const doc of [tallo, podo]) {
    const { scene: expanded } = expandCharacter2(doc, KEYS, boneScene(doc), OPTS);
    const telemetry = buildTelemetry(doc, expanded, OPTS);
    assert.equal(telemetry.schema, TELEMETRY_SCHEMA);
    assert.equal(telemetry.frameCount, 48);
    assert.equal(telemetry.frames.length, 48);
    for (const frame of telemetry.frames) {
      assert.deepEqual(frame.joints, expectedJoints(doc, expanded, frame.frame), `${doc.meta.id} frame ${frame.frame}`);
    }
  }
});

test("sv1: deleting one joint from the file makes the render not testable, by name", () => {
  const { telemetry } = expandCharacter2WithTelemetry(tallo, KEYS, boneScene(tallo), OPTS);
  const broken = structuredClone(telemetry);
  delete broken.frames[7].joints.wristR;
  const { errors } = validateTelemetry(broken);
  assert.equal(errors.length, 1);
  assert.equal(errors[0].code, "TELEMETRY_MISSING_JOINT");
  assert.match(errors[0].message, /wristR/);
  assert.throws(() => assertTestable(broken), /NOT_TESTABLE: TELEMETRY_MISSING_JOINT .*wristR/);
  // The intact file passes the same gate.
  assert.equal(assertTestable(telemetry), telemetry);
});

test("sv1: the render-time route writes one telemetry file per render", () => {
  const path = join(tmpdir(), "hme-sv1-telemetry-test.json");
  rmSync(path, { force: true });
  const { telemetry } = expandCharacter2WithTelemetry(tallo, KEYS, boneScene(tallo), { ...OPTS, telemetryPath: path });
  assert.ok(existsSync(path), "telemetry file was written at render time");
  const onDisk = JSON.parse(readFileSync(path, "utf8"));
  assert.deepEqual(onDisk, telemetry);
  assert.deepEqual(validateTelemetry(onDisk).errors, []);
  rmSync(path, { force: true });
});

test("sv1: ground line and travel speed are recorded and applied", () => {
  const { scene: expanded } = expandCharacter2(tallo, KEYS, boneScene(tallo), OPTS);
  const still = buildTelemetry(tallo, expanded, OPTS);
  // Rest layout: the box bottom is y 400, and a straight leg lands
  // its ankle exactly on the ground line at frame 0 (idle pose).
  assert.equal(still.groundLineY, 400);
  assert.equal(still.frames[0].joints.ankleL.y, 400);
  assert.equal(still.frames[0].joints.ankleR.y, 400);
  assert.equal(still.travelSpeedPxPerFrame, 0);
  const moving = buildTelemetry(tallo, expanded, { ...OPTS, travelSpeedPxPerFrame: 2 });
  assert.equal(moving.frames[10].joints.pelvis.x - still.frames[10].joints.pelvis.x, 20);
  assert.equal(moving.frames[10].joints.pelvis.y, still.frames[10].joints.pelvis.y);
});

test("sv1: bone lengths in telemetry stay true on every frame", () => {
  const { telemetry } = expandCharacter2WithTelemetry(tallo, KEYS, boneScene(tallo), OPTS);
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  for (const frame of telemetry.frames) {
    const j = frame.joints;
    // Tallo at height 400: upperLeg 0.19*400 = 76, lowerLeg 0.18*400 = 72,
    // upperArm 0.17*400 = 68, forearm 0.16*400 = 64.
    for (const [a, b, want] of [["hipL", "kneeL", 76], ["kneeL", "ankleL", 72], ["shoulderR", "elbowR", 68], ["elbowR", "wristR", 64]]) {
      assert.ok(Math.abs(dist(j[a], j[b]) - want) < 0.01, `frame ${frame.frame} ${a}-${b}`);
    }
  }
});
