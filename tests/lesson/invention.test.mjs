import test from "node:test";
import assert from "node:assert/strict";
import { invent } from "../../src/construction/invent.mjs";
import { chain } from "../../src/lesson/anatomy.mjs";
import { outline, projectChain } from "../../src/motion/contour.mjs";
import { describeObject } from "../../src/construction/words.mjs";
import { planEntry } from "../../src/lesson/travel.mjs";
const concept = {
  action: "fly",
  body: "boxy",
  cabin: "middle",
  support: "feet",
  extensions: [],
  spinning: [{ name: "disk", mount: "roof", view: "edge", size: "large" }],
};
test("mechanical relationships determine the drawing without access to the name", () => {
  const a = invent({ name: "alpha", concept }),
    b = invent({ name: "beta", concept });
  assert.deepEqual(a.steps, b.steps);
  assert.equal(a.model.pivots.length, 1);
  assert.ok(a.invention.stats.feasible > 0);
  assert.equal(a.model.openings.length, 1);
  const c = invent({
    name: "alpha",
    concept: {
      ...concept,
      cabin: "front",
      spinning: [
        ...concept.spinning,
        { name: "wheel", mount: "rear tip", view: "face", size: "small" },
      ],
    },
  });
  assert.equal(c.model.pivots.length, 2);
  assert.notDeepEqual(planEntry(a.model).seat, planEntry(c.model).seat);
  assert.notDeepEqual(a.steps, c.steps);
});
test("rejects conflicting sockets or missing functions before painting", async () => {
  for (const edit of [
    { spinning: [] },
    { spinning: [...concept.spinning, ...concept.spinning] },
    { action: "drive" },
    { cabin: "none" },
  ])
    assert.throws(
      () => invent({ name: "fixture", concept: { ...concept, ...edit } }),
      { code: "NO_LAYOUT" },
    );
  await assert.rejects(
    () => describeObject("invalid/object"),
    /short object name/,
  );
});
test("a rotating bend uses depth while both segment lengths and contact points hold", () => {
  const poses = Array.from({ length: 70 }, (_, f) =>
    chain([0, 0], [70 + f * 4, 45 * Math.sin(f * 0.2)], 372, 1),
  );
  const projected = projectChain(poses, 372);
  assert.deepEqual(projected, projectChain(poses, 372));
  for (const p of projected) {
    assert.ok(Math.abs(Math.hypot(p.d / 2, p.offset, p.depth) - 186) < 1e-6);
    assert.ok(Math.abs(p.offset) <= 0.31 * p.d + 1e-6);
    const pts = outline(p, [48, 42, 33]);
    for (const [a, b, x] of [
      [0, 5, 0],
      [2, 3, p.d],
    ]) {
      assert.ok(
        Math.abs((pts[a].anchor[0] + pts[b].anchor[0]) / 2 - x) < 0.001,
      );
      assert.ok(Math.abs(pts[a].anchor[1] + pts[b].anchor[1]) < 0.001);
    }
    assert.equal(pts[1].in[1], pts[1].out[1]);
  }
});
