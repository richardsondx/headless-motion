import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { chromium } from "playwright-core";
import {
  anchor,
  pose,
  balance,
  grasp,
  stepOnto,
} from "../../src/motion/contact.mjs";
import { compileLesson, plan } from "../../src/lesson/compiler.mjs";
import { sampleScene } from "../../src/scene/evaluate.mjs";
import { validateScene } from "../../src/scene/validate.mjs";
import { compileScene } from "../../src/renderer/compile.mjs";
import recipe from "../../docs/lessons/aboard.json" with { type: "json" };

const { scene, beats } = compileLesson(recipe);
const { board, act, recap, strokes } = plan(recipe);
const { contacts } = beats.find((b) => b.name === "board");

function point(node, x, y) {
  const ax = node["transform.anchorX"] ?? node["box.w"] / 2,
    ay = node["transform.anchorY"] ?? node["box.h"] / 2;
  return anchor(
    pose(
      node["box.x"] + node["transform.x"] + ax,
      node["box.y"] + node["transform.y"] + ay,
      node["transform.rotation"],
      node["transform.scaleX"],
      [ax, ay],
    ),
    [x, y],
  );
}
function close(a, b, label) {
  const delta = Math.hypot(a[0] - b[0], a[1] - b[1]);
  assert.ok(delta < 0.025, label + " drift " + delta);
}

test("independent socket, transfer and unreachable grip contracts", () => {
  const platform = pose(110, 80, 90, 2, [20, 50]);
  const planted = stepOnto({
    frame: 18,
    lift: 5,
    land: 14,
    from: pose(9, 8),
    platform,
    socket: [10, 40],
    height: 11,
  });
  close([planted.x, planted.y], [130, 60], "off-axis");
  assert.equal(planted.rotation, 90);
  assert.equal(planted.scale, 2);
  assert.equal(
    balance((f) => pose(0, 0, f), 13),
    -7,
  );
  assert.throws(
    () =>
      grasp({
        shoulder: [0, 0],
        tip: [100, 100],
        rotation: 0,
        grip: [2, 3],
        lengths: [5, 5],
      }),
    /Unreachable/,
  );
  assert.throws(
    () =>
      plan({ ...recipe, boarding: { ...recipe.boarding, stance: [81, 470] } }),
    /deck|hull/,
  );
});

test("every frame retains the wrist, tool, ink, and planted deck contacts", () => {
  assert.deepEqual(validateScene(scene).errors, []);
  assert.deepEqual(compileLesson(recipe).scene, scene);
  let lean = 0,
    prev;
  for (let f = 0; f < recap.start; f++) {
    const s = sampleScene(scene, f);
    if (f < board.start) {
      const elbow = point(s["lower-fill"], 0, 0);
      close(
        point(s.pip, 495, 723),
        point(s["upper-fill"], 0, 0),
        "shoulder " + f,
      );
      close(point(s["upper-fill"], 186, 0), elbow, "elbow " + f);
      close(point(s["lower-fill"], 186, 0), point(s.grip, 0, 0), "wrist " + f);
      close(point(s.pencil, 545, 0), point(s.grip, 0, 0), "grip " + f);
      if (prev)
        assert.ok(
          Math.hypot(prev[0] - elbow[0], prev[1] - elbow[1]) < 55,
          "elbow flip " + f,
        );
      prev = elbow;
      strokes.forEach(({ geometry, cue }, i) => {
        if (f >= cue.down && f <= cue.up) {
          const path = s["ink-" + i];
          close(
            point(s.pencil, 0, 0),
            point(path, ...geometry.at(path["props.reveal"])),
            "tip " + f,
          );
        }
      });
    } else {
      assert.equal(s.pencil.visible, false);
      for (const [x, timing] of [
        [243, contacts.left],
        [466, contacts.right],
      ]) {
        const foot = s["foot-" + x],
          sole = point(foot, 93, 92);
        if (f <= timing.lift)
          close(sole, [393 + (x - 350) * 0.427, 917], "shore " + f);
        if (f >= timing.land)
          close(
            sole,
            point(s["ink-0"], 175 + (x - 350) * 0.35, 470),
            "deck " + f,
          );
      }
      if (f > act.start)
        lean = Math.max(
          lean,
          Math.abs(
            s.pip["transform.rotation"] - s.drawing["transform.rotation"],
          ),
        );
    }
  }
  assert.ok(contacts.right.land < contacts.left.lift);
  assert.ok(lean > 6);
  assert.deepEqual(
    sampleScene(scene, act.start + 40),
    sampleScene(compileLesson(recipe).scene, act.start + 40),
  );
});

test("boarding follows edits to the deck, stance and speech", () => {
  const edited = structuredClone(recipe);
  edited.steps[0].path[0][1] =
    edited.steps[0].path[1][1] =
    edited.steps[0].path.at(-1)[3] =
      450;
  edited.boarding.deck[1] = 450;
  edited.boarding.stance = [192, 450];
  const alternate = compileLesson(edited, [{ frames: 235 }]);
  const f = alternate.beats.find((b) => b.name === "sail").start + 47;
  const frame = sampleScene(alternate.scene, f);
  assert.ok(f > act.start + 47);
  close(
    point(frame["foot-243"], 93, 92),
    point(frame["ink-0"], 192 - 107 * 0.35, 450),
    "edited deck",
  );
});

test(
  "rendered SVG follows inherited scale across cuts and backwards seeks",
  {
    skip: !process.env.CHROME_PATH && !existsSync(chromium.executablePath()),
  },
  async () => {
    const browser = await chromium.launch({
      executablePath: process.env.CHROME_PATH || chromium.executablePath(),
    });
    try {
      const page = await browser.newPage({
        viewport: { width: 1920, height: 1080 },
      });
      await page.setContent(compileScene(scene, ".").html);
      await page.evaluate(() => window.__hme.ready);
      for (const f of [
        act.start + 52,
        strokes[2].cue.down + 16,
        act.start + 52,
      ]) {
        const [a, b] = await page.evaluate(async (f) => {
          await window.__hme.seek(f);
          function p(id, x, y) {
            const m = document
              .querySelector('[data-node="' + id + '"] path')
              .getScreenCTM();
            const q = new DOMPoint(x, y).matrixTransform(m);
            return [q.x, q.y];
          }
          if (window.__hme.state.pencil.visible) {
            const path = document.querySelector('[data-node="ink-2"] path');
            const q = path.getPointAtLength(
              path.getTotalLength() *
                parseFloat(path.getAttribute("stroke-dasharray")),
            );
            return [p("pencil", 0, 0), p("ink-2", q.x, q.y)];
          }
          return [p("foot-243", 93, 92), p("ink-0", 137.55, 470)];
        }, f);
        assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.1);
      }
    } finally {
      await browser.close();
    }
  },
);
