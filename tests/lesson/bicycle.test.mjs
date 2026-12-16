import test from "node:test";
import assert from "node:assert/strict";
import { fitCycle, constructCycle } from "../../src/construction/cycle.mjs";
import {
  distance,
  traceLinks,
  rolling,
  orderStrokes,
  joint,
} from "../../src/construction/mechanism.mjs";
import { compileLesson } from "../../src/lesson/compiler.mjs";
import { direct } from "../../src/lesson/director.mjs";
import { auditContacts } from "../../src/lesson/contact-audit.mjs";
import { validateScene } from "../../src/scene/validate.mjs";
import brief from "../../docs/lessons/bicycle.json" with { type: "json" };

test("linkage, rolling and one-stroke bracing preserve their invariants", () => {
  const p = joint([0, 0], [4, 0], 3, 3);
  assert.ok(Math.abs(distance(p, [4, 0]) - 3) < 1e-8);
  assert.throws(() => joint([0, 0], [9, 0], 3, 3));
  assert.deepEqual(rolling(60, 10, 2, 0.5), { wheel: 6, crank: 3.5 });
  const { links } = constructCycle().solved;
  const path = traceLinks(links);
  const edges = path.slice(1).map((v, i) => [path[i], v]);
  const canonical = (list) =>
    list.map((pair) => [...pair].sort().join("-")).sort();
  assert.deepEqual(canonical(edges), canonical(links));
  assert.throws(() =>
    traceLinks([
      [0, 1],
      [1, 0],
      [3, 4],
    ]),
  );
});
test("travel optimizer looks past nearest mark and respects dependencies", () => {
  const marks = [
    ["a", 1, 100],
    ["b", 3, 1],
    ["c", 101, 102],
  ].map(([role, x, y]) => ({
    role,
    path: [
      [x, 0],
      [y, 0],
    ],
  }));
  const result = orderStrokes(marks, { c: ["a"] });
  assert.deepEqual(
    result.order.map((s) => s.role),
    ["b", "a", "c"],
  );
  assert.equal(result.cost, 4);
  assert.throws(() => orderStrokes(marks, { a: ["b"], b: ["a"] }), /Cyclic/);
});
test("terrain changes proportions and unreachable rigs fail explicitly", () => {
  const a = constructCycle({ terrain: 0 }).solved,
    b = constructCycle({ terrain: 1 }).solved;
  assert.ok(a.radius < b.radius);
  assert.notEqual(a.radius / a.crank, b.radius / b.crank);
  assert.throws(() => fitCycle({ ...a.rig, arm: 1 }), { code: "NO_FIT" });
  assert.throws(() => constructCycle({ gear: 0 }));
  assert.throws(() => constructCycle({ terrain: 2 }));
  assert.deepEqual(direct(brief), direct(brief));
});
test("mount and complete pedal travel remain feasible across rider sizes", () => {
  for (const leg of [360, 412, 480])
    for (const terrain of [0, 0.48, 1]) {
      const recipe = direct({ ...brief, leg, terrain, gear: 1 + 2 * terrain });
      const m = recipe.machine;
      assert.ok(m.far <= leg * 0.98 && m.near >= leg * 0.25);
      for (const role of ["rear", "front"]) {
        const path = recipe.steps.find((s) => s.role === role).path;
        for (const segment of path)
          assert.ok(
            Math.abs(
              distance(segment.slice(-2), m.points[role]) - m.padRadius,
            ) < 1e-7,
          );
      }
      const result = compileLesson(recipe);
      assert.deepEqual(validateScene(result.scene).errors, []);
      assert.ok(
        result.choreography.mount.seated <
          result.beats.find((b) => b.name === "ride").start,
      );
    }
});
test("independent scene audit catches a displaced shoe after mounting", () => {
  const recipe = direct(brief),
    result = compileLesson(recipe);
  const { metrics } = auditContacts(result, recipe);
  for (const key of [
    "ink",
    "saddle",
    "nearGrip",
    "farGrip",
    "nearPedal",
    "farPedal",
    "rearRolling",
    "frontRolling",
    "gearing",
  ]) {
    assert.ok(metrics[key].samples > 100);
    assert.ok(metrics[key].maxPixels < metrics[key].tolerancePixels);
  }
  const shoe = result.scene.timeline.find(
    (t) => t.node === "shoe-1" && t.prop === "transform.x",
  );
  shoe.keys.find((key) => key.f > result.choreography.mount.seated).v += 3;
  assert.throws(() => auditContacts(result, recipe), {
    code: "CONTACT_DRIFT",
    message: /nearPedal/,
  });
});
