import test from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { existsSync } from "node:fs";
import { compileLesson, plan } from "../../src/lesson/compiler.mjs";
import { score } from "../../src/lesson/cli.mjs";
import { preview } from "../../src/lesson/runtime.mjs";
import { validateScene } from "../../src/scene/validate.mjs";
import { sampleScene } from "../../src/scene/evaluate.mjs";
import boat from "../../docs/lessons/boat.json" with { type: "json" };
import fish from "../../docs/lessons/fish.json" with { type: "json" };
import kite from "../../docs/lessons/kite.json" with { type: "json" };

for (const recipe of [boat, fish, kite]) {
  test(
    recipe.id + " compiles reproducibly and retains the drawing through recap",
    () => {
      const { scene, beats } = compileLesson(recipe);
      assert.deepEqual(validateScene(scene).errors, []);
      assert.deepEqual(compileLesson(recipe), { scene, beats });
      const wav = score(beats);
      assert.ok(wav.equals(score(beats)));
      assert.equal(wav.length, 44 + scene.meta.duration * 2000);
      const { strokes, recap, act } = plan(recipe);
      for (const [i, { geometry, cue }] of strokes.entries()) {
        const id = "ink-" + i;
        assert.equal(sampleScene(scene, cue.down)[id]["props.reveal"], 0);
        for (let f = cue.down; f <= cue.up; f++) {
          const frame = sampleScene(scene, f);
          const tip = geometry.at(frame[id]["props.reveal"]);
          assert.ok(frame.pencil.visible);
          assert.ok(
            Math.abs(frame.pencil["transform.x"] - 800 - tip[0]) < 0.001,
          );
          assert.ok(
            Math.abs(frame.pencil["transform.y"] - 135 - tip[1]) < 0.001,
          );
        }
        assert.equal(sampleScene(scene, cue.up)[id]["props.reveal"], 1);
        assert.equal(sampleScene(scene, recap.start)[id]["props.reveal"], 0);
        assert.deepEqual(
          sampleScene(scene, act.start)[id],
          sampleScene(scene, recap.end - 1)[id],
        );
      }
      assert.notEqual(
        sampleScene(scene, act.start + 50).drawing["transform.x"],
        0,
      );
    },
  );
}

test("timing accounts for speech and copy time without truncating strokes", () => {
  const base = plan(boat);
  const longer = plan({ ...boat, pause: 2 }, [{ frames: 282 }]);
  assert.ok(longer.strokes[0].cue.down > 282);
  assert.ok(longer.duration > base.duration + 200);
  assert.ok(
    plan({ ...boat, pace: 2 }).strokes[0].cue.up < base.strokes[0].cue.up,
  );
});

test("reject malformed paths, unsafe text, open fills, bad actions and out-of-range reveal", () => {
  for (const path of [
    [
      [0, 0],
      [0, 0],
    ],
    [
      [0, 0],
      [1, 2, 3],
    ],
    [
      [0, 0],
      [900, 0],
    ],
    [
      [0, 0],
      [1, 1],
    ],
  ])
    assert.throws(() =>
      compileLesson({ ...boat, steps: [{ ...boat.steps[0], path }] }),
    );
  assert.throws(() => plan({ ...boat, paint: "</script>" }));
  assert.throws(() => plan({ ...boat, action: "constructor" }));
  const { scene } = compileLesson(boat);
  scene.timeline.find((t) => t.prop === "props.reveal").keys[1].v = 2;
  assert.ok(
    validateScene(scene).errors.some((e) => e.message.includes("reveal")),
  );
});

test(
  "Chromium follows SVG arc length and scrubs back to identical pixels",
  {
    skip: !process.env.CHROME_PATH && !existsSync(chromium.executablePath()),
  },
  async () => {
    const browser = await chromium.launch({
      // Match the renderer. Reusing raster tiles can change antialiasing after a seek.
      args: ["--disable-partial-raster"],
      executablePath: process.env.CHROME_PATH || chromium.executablePath(),
    });
    try {
      const { scene, beats } = compileLesson(boat);
      const page = await browser.newPage();
      await page.setContent(preview(scene, score(beats)));
      await page.waitForSelector("nav button");
      const mid = beats[3].down + 12;
      const contact = await page.evaluate(async (f) => {
        await window.__hme.seek(f);
        const path = document.querySelector('[data-node="ink-2"] path');
        const fraction = parseFloat(path.getAttribute("stroke-dasharray"));
        const point = path.getPointAtLength(path.getTotalLength() * fraction);
        const pen = window.__hme.state.pencil;
        return Math.hypot(
          point.x + 800 - pen["transform.x"],
          point.y + 135 - pen["transform.y"],
        );
      }, mid);
      assert.ok(contact < 0.1);
      const a = await page.locator("#stage").screenshot();
      await page.getByText("Paint", { exact: true }).click();
      await page.evaluate((f) => window.__hme.seek(f), mid);
      assert.ok(a.equals(await page.locator("#stage").screenshot()));
    } finally {
      await browser.close();
    }
  },
);
