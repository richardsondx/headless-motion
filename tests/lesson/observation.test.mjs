import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { direct } from "../../src/lesson/director.mjs";
import { compileLesson } from "../../src/lesson/compiler.mjs";
import { auditContacts } from "../../src/lesson/contact-audit.mjs";
import { contours, understand } from "../../src/construction/observe.mjs";
import { planEntry } from "../../src/lesson/travel.mjs";
import { sampleScene } from "../../src/scene/evaluate.mjs";
import { validateScene } from "../../src/scene/validate.mjs";
const svg = readFileSync(
  new URL("../../docs/lessons/references/1f681.svg", import.meta.url),
  "utf8",
);
test("unlabelled contours give the same relationships after reflection, recolouring and reordering", () => {
  const a = understand(contours(svg)),
    b = understand(
      contours(svg.replaceAll(/#[0-9A-F]{6}/g, "#000000"), {
        mirror: true,
      }).reverse(),
    );
  assert.equal(a.openings.length, 2);
  assert.deepEqual(a.pivots.map((p) => p.projection).sort(), ["edge", "face"]);
  assert.equal(a.pivots.length, b.pivots.length);
  for (const [i, p] of a.pivots.entries())
    assert.ok(Math.abs(p.span - b.pivots[i].span) < 1e-9);
  assert.ok(Math.abs(planEntry(a).seat[0] + planEntry(b).seat[0] - 800) < 0.01);
  assert.ok(b.floor.t > b.shell.b);
  const blocked = { ...b.openings[0], center: [-1000, 0] };
  const alternate = planEntry({ ...b, openings: [blocked, ...b.openings] });
  assert.deepEqual(alternate.seat, planEntry(b).seat);
  assert.throws(() => planEntry({ ...b, openings: [blocked] }), {
    code: "NO_ENTRY",
  });
});
test("reject insufficient visual evidence and unsupported markup", () => {
  for (const input of [
    "<svg/>",
    "<svg><script/></svg>",
    '<path fill="#aaaaaa" d="M1 1h2"/>',
    svg
      .replaceAll(/<ellipse[^>]*>/g, "")
      .replace(/<path fill="#99AAB5" d="M31[^>]*>/, ""),
  ])
    assert.throws(() => direct({ id: "fixture", goal: "fly", svg: input }), {
      code: "NO_EVIDENCE",
    });
});
test("a different enclosure with an off-centre porthole and a single paired mechanism", () => {
  const recipe = direct({
    id: "pod",
    goal: "fly",
    svg: readFileSync(
      new URL("../../docs/lessons/references/pod.svg", import.meta.url),
      "utf8",
    ),
  });
  assert.equal(recipe.model.pivots.length, 1);
  assert.equal(recipe.model.openings.length, 1);
  const r = compileLesson(recipe);
  assert.deepEqual(validateScene(r.scene).errors, []);
  assert.ok(r.choreography.entry.seat[0] < 400);
  assert.equal(auditContacts(r, recipe).status, "PASS");
});
test("fixed limbs, both hand axes, and contacts are checked including recap", () => {
  const recipe = direct({ id: "sky", svg, mirror: true, goal: "fly" });
  const r = compileLesson(recipe);
  const board = r.beats.find((b) => b.name === "board");
  const climbing = sampleScene(r.scene, board.start + 30);
  const seated = sampleScene(r.scene, r.choreography.entry.grab);
  for (const id of ["stick-0", "stick-1"]) {
    assert.equal(climbing[id]["transform.opacity"], 0);
    assert.equal(seated[id]["transform.opacity"], 1);
  }
  const report = auditContacts(r, recipe);
  assert.equal(report.anatomy.frames, r.scene.meta.duration);
  assert.ok(report.anatomy.maxJumpInBoneLengths < 0.5);
  assert.equal(report.metrics.armLength.samples, 4 * r.scene.meta.duration);
  assert.equal(report.metrics.legLength.maxPixels, 0);
  assert.ok(report.metrics.controls.samples > 200);
  const node = (id) => r.scene.nodes.find((n) => n.id === id);
  node("draw-0-hand").transform.scaleY = 0.9;
  assert.throws(() => auditContacts(r, recipe), /handScale/);
  delete node("draw-0-hand").transform.scaleY;
  node("draw-0-leg-1-fill").props.d = "M0 0 H203";
  assert.throws(() => auditContacts(r, recipe), { code: "RIG_SHAPE" });
});
