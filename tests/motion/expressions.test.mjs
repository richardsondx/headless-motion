// Item 4 tests (Dec 7, 2026): the motion layer speaks all 10
// expressions, and an episode can set a different expression per
// beat and render the face that was set.
// Fixtures come from the P0 show layer, same as compiler.test.mjs.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolveShow } from "../../src/show/resolver.mjs";
import { validateDirectives, FACE_EXPRESSIONS } from "../../src/motion/directives.mjs";
import { compileMotion } from "../../src/motion/compiler.mjs";
import { face as facePrimitive, FACE_AMOUNTS } from "../../src/motion/primitives.mjs";
import { EXPRESSIONS, face, faceSVG } from "../../src/draw/face.mjs";
import { drawFaceAtFrame } from "../../src/renderer/face-channel.mjs";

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
  return { bundle, scene };
};
const TEN = Object.keys(EXPRESSIONS);

test("the directives validator accepts all 10 face expressions", () => {
  const { bundle } = fresh();
  assert.deepEqual([...FACE_EXPRESSIONS].sort(), [...TEN].sort());
  for (const expression of TEN) {
    const r = validateDirectives([{ on: "milo-1", do: "face", expression, t0: 0, t1: 10 }], bundle);
    assert.deepEqual(r.errors, [], `${expression} must validate: ${JSON.stringify(r.errors)}`);
  }
});

test("the directives validator still rejects an unknown expression by name", () => {
  const { bundle } = fresh();
  const r = validateDirectives([{ on: "milo-1", do: "face", expression: "furious", t0: 0, t1: 10 }], bundle);
  assert.ok(r.errors.some((e) => e.code === "UNKNOWN_EXPRESSION" && /furious/.test(e.message)), JSON.stringify(r.errors));
});

test("the face primitive accepts all 10 with amounts that match their shapes", () => {
  assert.deepEqual(Object.keys(FACE_AMOUNTS).sort(), [...TEN].sort());
  for (const expression of TEN) {
    const out = facePrimitive(expression, 1);
    assert.equal(out.face.expression, expression);
    const a = FACE_AMOUNTS[expression];
    assert.equal(out.face.mouthOpen, a.mouthOpen, `${expression} mouthOpen`);
    assert.equal(out.face.eyeClose, a.eyeClose, `${expression} eyeClose`);
    // Shape agreement: closed-eye expressions carry eyeClose, and
    // wide-eyed scared/surprised never close their eyes.
    if (EXPRESSIONS[expression].eyes === "closed") assert.ok(a.eyeClose > 0, `${expression} has closed eyes but eyeClose 0`);
    if (EXPRESSIONS[expression].eyes === "wide") assert.equal(a.eyeClose, 0, `${expression} has wide eyes but eyeClose ${a.eyeClose}`);
    const half = facePrimitive(expression, 0.5);
    assert.equal(half.face.mouthOpen, Math.round(a.mouthOpen * 0.5 * 1000) / 1000);
    assert.equal(half.face.eyeClose, Math.round(a.eyeClose * 0.5 * 1000) / 1000);
  }
  assert.throws(() => facePrimitive("furious", 1), /UNKNOWN_EXPRESSION/);
});

test("per-beat proof: 3 beats set 3 expressions, sampled frames render the set face geometry", () => {
  const { bundle, scene } = fresh();
  const beats = [
    { expression: "proud", t0: 0, t1: 24, sample: 12 },
    { expression: "embarrassed", t0: 30, t1: 54, sample: 42 },
    { expression: "angry", t0: 60, t1: 84, sample: 72 },
  ];
  const directives = beats.map((b) => ({ on: "milo-1", do: "face", expression: b.expression, t0: b.t0, t1: b.t1 }));
  const { frames } = compileMotion({ bundle, scene, directives });
  const milo = frames["milo-1"];
  const head = { cx: 197, cy: 270, w: 217, h: 216 };
  const palette = { outline: "#000b39", nose: "#fc978e" };
  for (const b of beats) {
    const frame = milo[b.sample];
    assert.equal(frame.face.expression, b.expression, `frame ${b.sample} must carry the beat expression`);
    // Geometry match, not a label match: the marks drawn through
    // the renderer face channel for this frame must equal face()
    // for the set expression, mark for mark, and differ from the
    // other beats' expressions.
    const drawn = drawFaceAtFrame({ channel: null, instanceId: "milo-1", frame: b.sample, head, view: "front", expression: frame.face.expression, palette });
    const expected = face(head, "front", b.expression);
    assert.deepEqual(drawn.face.marks, expected.marks, `frame ${b.sample} marks must equal face() for ${b.expression}`);
    assert.equal(drawn.svg, faceSVG(expected.marks, palette));
    for (const other of beats) {
      if (other.expression === b.expression) continue;
      assert.notDeepEqual(drawn.face.marks, face(head, "front", other.expression).marks, `frame ${b.sample} must not render ${other.expression}`);
    }
  }
});
