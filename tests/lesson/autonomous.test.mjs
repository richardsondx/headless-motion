import assert from "node:assert/strict";
import test from "node:test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { direct } from "../../src/lesson/director.mjs";
import { compileLesson } from "../../src/lesson/compiler.mjs";
import { auditContacts } from "../../src/lesson/contact-audit.mjs";
import { gripBands, planLanding } from "../../src/motion/choreography.mjs";
import { validateScene } from "../../src/scene/validate.mjs";
import brief from "../../docs/lessons/star.json" with { type: "json" };

test("support discovery handles reversed contours, shifted obstacles, missing supports", () => {
  const deck = [
    [490, 320],
    [50, 320],
    [115, 412],
    [395, 412],
    [490, 320],
  ];
  const mast = [
    [288, 320],
    [288, 74],
  ];
  const bounds = { footHalf: 74, bodyHalf: 84, height: 298, maxStep: 164 };
  const a = planLanding([mast, deck], bounds);
  const b = planLanding([deck.slice().reverse(), mast], bounds);
  assert.deepEqual(a.stance, b.stance);
  assert.equal(a.contour, 1);
  assert.ok(
    planLanding(
      [
        deck,
        [
          [248, 320],
          [248, 54],
        ],
      ],
      bounds,
    ).stance[0] < a.stance[0],
  );
  assert.throws(
    () =>
      planLanding(
        [
          deck,
          [
            [110, 300],
            [350, 300],
          ],
        ],
        bounds,
      ),
    { code: "NO_LANDING" },
  );
  assert.throws(() => planLanding([mast], bounds), { code: "NO_LANDING" });
});
test("shaft width and end clearance determine usable grip intervals", () => {
  const shaft = [
    [0, 0],
    [22, -10],
    [120, -10],
    [120, 10],
    [22, 10],
    [0, 0],
  ];
  assert.deepEqual(gripBands(shaft, { halfHand: 17, maxDiameter: 22 }), [
    { start: 39, end: 103, y: 0 },
  ]);
  assert.deepEqual(gripBands(shaft, { halfHand: 17, maxDiameter: 12 }), []);
});
test("geometry changes the global grip, shore offset and deck choice", () => {
  const compile = (opts) =>
    compileLesson(direct({ ...brief, ...opts })).choreography;
  const small = compile({ pencilLength: 552, beam: 620 }),
    big = compile({ pencilLength: 720, beam: 720 });
  assert.ok(small.reach.grip[0] < big.reach.grip[0]);
  assert.ok(small.reach.baseOffset > big.reach.baseOffset);
  assert.notDeepEqual(small.landing.stance, big.landing.stance);
  assert.throws(() => compile({ pencilLength: 490 }), { code: "NO_REACH" });
});
test("style changes geometry and staging while manual coordinates stay absent", () => {
  const recipes = ["paper", "poster", "moonlit"].map((style) =>
    direct({ ...brief, style }),
  );
  for (const r of recipes) {
    assert.deepEqual(r.boarding, { auto: true, say: r.boarding.say });
    assert.deepEqual(validateScene(compileLesson(r).scene).errors, []);
  }
  assert.notDeepEqual(recipes[0].steps[0].path, recipes[1].steps[0].path);
});
test("post-bake audit detects displaced grip", () => {
  const recipe = direct(brief),
    result = compileLesson(recipe);
  result.scene.nodes.find((n) => n.id === "grip").box.x += 3;
  assert.throws(() => auditContacts(result, recipe), { code: "CONTACT_DRIFT" });
});
test("one command produces replayable JSON and sound without opening a browser", () => {
  const dir = mkdtempSync(join(tmpdir(), "hme-auto-"));
  try {
    const stdout = execFileSync(
      process.execPath,
      ["src/cli/hme.mjs", "direct", "docs/lessons/star.json", "--dir", dir],
      {
        encoding: "utf8",
        env: { ...process.env, CHROME_PATH: "/unavailable" },
      },
    );
    const read = (name) => JSON.parse(readFileSync(join(dir, name + ".json")));
    assert.equal(existsSync(join(dir, "preview.html")), false);
    assert.equal(read("contacts").status, "PASS");
    assert.deepEqual(read("plan"), JSON.parse(stdout).choreography);
    assert.deepEqual(
      read("scene"),
      JSON.parse(JSON.stringify(compileLesson(read("recipe")).scene)),
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
