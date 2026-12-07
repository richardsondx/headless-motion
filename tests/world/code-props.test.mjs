import test from "node:test";
import assert from "node:assert/strict";
import { buildProp, buildAllProps, renderPropSVG, carrySequence, CODE_PROP_IDS } from "../../src/world/code-props.mjs";
import { checkProp, checkPaletteDrift, checkReuseAcrossScenes, checkCarry, paletteDrift, attachError, renderedAttachError } from "../../src/world/code-props-check.mjs";

const EXPECTED = ["ball", "book", "cup", "bag", "backpack", "alarm-clock", "bucket", "shovel", "kite", "umbrella", "key", "pencil", "apple", "banana", "flower", "watering-can", "lantern", "basket", "toy-boat", "drum", "broom", "hat", "magnifier", "fishing-rod"];

test("item 8: exactly the 24 named props, each with size, grasp point and palette slot, passing its checker", () => {
  assert.deepEqual(CODE_PROP_IDS, EXPECTED);
  for (const p of buildAllProps()) {
    assert.ok(p.size.w > 0 && p.size.h > 0, p.id);
    assert.ok(p.grasp && p.paletteSlot in p.palette, p.id);
    assert.deepEqual(checkProp(p), [], p.id);
    assert.ok(renderPropSVG(p).includes('data-grasp="true"'), p.id);
  }
});

test("item 8: same prop in 3 scenes has identical hash and palette drift 0 (bar under 3)", () => {
  for (const id of CODE_PROP_IDS) {
    const scenes = [buildProp(id), buildProp(id), buildProp(id)];
    assert.deepEqual(checkReuseAcrossScenes(scenes), [], id);
    assert.equal(paletteDrift(scenes[0], scenes[2]), 0, id);
    assert.deepEqual(checkPaletteDrift(scenes[0], scenes[1]), [], id);
    assert.equal(renderPropSVG(scenes[0]), renderPropSVG(scenes[1]), id);
  }
});

test("item 8: a character picks up, carries and puts down 3 props, attach error under 1 px while held", () => {
  for (const id of ["ball", "book", "fishing-rod"]) {
    const p = buildProp(id);
    const seq = carrySequence(p);
    assert.deepEqual(checkCarry(p, seq), [], id);
    assert.ok(attachError(p, seq) < 1, id);
    for (const f of seq.frames.filter((x) => x.phase === "held")) {
      assert.ok(renderedAttachError(p, f.hand) < 1, `${id} frame ${f.frame}`);
    }
  }
});

test("item 8: every prop can be carried with attach error under 1 px", () => {
  for (const p of buildAllProps()) {
    const seq = carrySequence(p);
    assert.deepEqual(checkCarry(p, seq), [], p.id);
    assert.ok(attachError(p, seq) < 1, p.id);
  }
});

test("item 8: planted defects fail by name (grasp outside, bad slot, drifted palette, shifted held origin)", () => {
  const g = buildProp("cup"); g.grasp = { x: 99, y: 20 };
  assert.ok(checkProp(g).some((f) => f.code === "GRASP_POINT"));
  const s = buildProp("book"); s.paletteSlot = "missing";
  assert.ok(checkProp(s).some((f) => f.code === "PALETTE_SLOT"));
  const d = buildProp("ball"); d.palette.primary = "#2040c0";
  assert.ok(checkPaletteDrift(buildProp("ball"), d).some((f) => f.code === "PALETTE_DRIFT"));
  const p = buildProp("ball"); const seq = carrySequence(p);
  seq.frames[2].origin = { x: seq.frames[2].origin.x + 5, y: seq.frames[2].origin.y };
  assert.ok(checkCarry(p, seq).some((f) => f.code === "ATTACH_ERROR"));
  const short = carrySequence(p, { targetX: 120 });
  assert.ok(checkCarry(p, short).some((f) => f.code === "CARRY_TRAVEL"));
});

test("item 8: unknown prop throws naming the id; props are pairwise distinct", () => {
  assert.throws(() => buildProp("rocket"), /unknown prop "rocket"/);
  const hashes = buildAllProps().map((p) => p.hash);
  assert.equal(new Set(hashes).size, 24);
});
