// Style engine tests: registry, picker, and the drawing.mjs mirror.
// The registry is the source of truth for style attributes; drawing.mjs
// carries only the render numbers, because it is inlined into the page
// with imports stripped. These tests keep the two in agreement.
import test from "node:test";
import assert from "node:assert/strict";
import { STYLES, STYLE_IDS, LEGACY_ALIASES, FIT_WARN_BELOW, FIT_REFUSE_BELOW } from "../../src/styles/registry.mjs";
import { pickStyle, topStyles, fitFor, listStyles, subjectCategory } from "../../src/styles/pick.mjs";
import { STYLE_RULES, resolveStrokeStyle, buildStyleDefsSvg, normalizeStyleId } from "../../src/drawing.mjs";
import { validateScene } from "../../src/scene/validate.mjs";

const BRAND_WORDS = ["peppa", "bluey", "kurzgesagt", "johnny", "harris"];

test("registry holds eight descriptive styles, no brand names", () => {
  assert.equal(STYLE_IDS.length, 8);
  for (const id of STYLE_IDS) {
    assert.ok(!BRAND_WORDS.some((w) => id.toLowerCase().includes(w)), `brand word in id ${id}`);
    const st = STYLES[id];
    assert.ok(!BRAND_WORDS.some((w) => st.name.toLowerCase().includes(w)), `brand word in name ${st.name}`);
    assert.ok(st.tagline.length > 10, `${id} needs a tagline`);
    assert.ok(["learned", "own"].includes(st.origin), `${id} origin`);
    assert.ok(st.best.length >= 1, `${id} needs a best subject`);
    assert.ok(st.worst.length >= 1, `${id} needs a worst subject`);
    assert.ok(st.badAt.length > 10, `${id} needs a badAt note`);
    for (const cat of ["character", "animal", "hardware", "space", "map", "history", "landscape", "diagram", "portrait"]) {
      assert.ok(typeof st.fit[cat] === "number" && st.fit[cat] >= 0 && st.fit[cat] <= 100, `${id} fit ${cat}`);
    }
    assert.ok(/^#[0-9A-Fa-f]{6}$/.test(st.palette.sky), `${id} palette sky hex`);
  }
});

test("drawing.mjs render numbers match the registry for every style", () => {
  for (const id of STYLE_IDS) {
    const rule = STYLE_RULES[id];
    const st = STYLES[id];
    assert.ok(rule, `STYLE_RULES missing ${id}`);
    assert.equal(rule.strokeWidth, st.outline.width, `${id} strokeWidth`);
    assert.equal(rule.outlineMode, st.outline.mode, `${id} outlineMode`);
    assert.equal(rule.wobbleScale, st.boil.wobbleScale, `${id} wobbleScale`);
    assert.equal(rule.boilStepFrames, st.boil.stepFrames, `${id} boilStepFrames`);
    assert.equal(rule.paperGrain, st.grain, `${id} paperGrain`);
    assert.equal(rule.bloomRadius, st.bloom, `${id} bloomRadius`);
  }
});

test("legacy aliases resolve, and resolveStrokeStyle accepts them", () => {
  for (const [alias, id] of Object.entries(LEGACY_ALIASES)) {
    assert.equal(normalizeStyleId(alias), id, alias);
    const a = resolveStrokeStyle({ fill: "#E8A33D" }, alias);
    const b = resolveStrokeStyle({ fill: "#E8A33D" }, id);
    assert.deepEqual(a, b, `${alias} stroke matches ${id}`);
  }
  assert.equal(normalizeStyleId("not-a-style"), null);
  assert.equal(normalizeStyleId("cosmic-explainer"), "cosmic-explainer");
});

test("picker ranks a lion to the preschool and explainer styles", () => {
  const top = topStyles("a lion");
  assert.equal(subjectCategory("a lion"), "animal");
  assert.ok(top[0].score >= 85, `lion top score ${top[0].score}`);
  assert.ok(["flat-preschool", "gentle-preschool"].includes(top[0].id), `lion top is ${top[0].id}`);
  assert.ok(top.some((t) => t.id === "cosmic-explainer"), "cosmic-explainer in lion top 3");
  assert.ok(top.every((t) => t.reason.length > 20), "every rank carries a reason");
});

test("picker ranks a rocket to technical realism and warns on flat preschool", () => {
  const picked = pickStyle("a SpaceX rocket");
  assert.equal(picked.category, "hardware");
  assert.equal(picked.top.id, "technical-realism");
  assert.ok(picked.top.score >= 90, `rocket top score ${picked.top.score}`);
  const bad = fitFor("a SpaceX rocket", "flat-preschool");
  assert.equal(bad.verdict, "refuse");
  assert.ok(bad.score < FIT_REFUSE_BELOW, `flat preschool rocket fit ${bad.score}`);
  assert.equal(bad.suggestion, "technical-realism");
  assert.ok(bad.warning.includes("technical-realism") || bad.warning.includes("Technical Realism"), "warning names the better style");
  const good = fitFor("a SpaceX rocket", "technical-realism");
  assert.equal(good.verdict, "ok");
  assert.equal(good.warning, null);
});

test("picker ranks a black hole to physics glow and a map to map journal", () => {
  assert.equal(pickStyle("a black hole event horizon").top.id, "physics-glow");
  assert.equal(pickStyle("a map of the Silk Road").top.id, "map-journal");
  assert.equal(pickStyle("a tall ship at sunset").top.id, "golden-hour-realism");
  const wall = fitFor("the Great Wall of China", "physics-glow");
  assert.equal(wall.verdict, "refuse");
  assert.equal(wall.suggestion, "bold-history");
});

test("unknown style is refused with a suggestion", () => {
  const r = fitFor("a lion", "not-a-style");
  assert.equal(r.verdict, "refuse");
  assert.ok(r.suggestion, "suggestion present");
});

test("listStyles exposes eight styles an agent can offer", () => {
  const list = listStyles();
  assert.equal(list.length, 8);
  assert.ok(list.every((s) => s.id && s.name && s.tagline && s.best.length >= 1));
});

test("validator accepts new style ids and legacy aliases, rejects unknown", () => {
  const base = {
    schema: "hme.scene/1.0",
    meta: { id: "style-test", width: 1920, height: 1080, fps: 24, duration: 24, seed: 7, register: "light" },
    palette: {},
    nodes: [{ id: "sky", type: "shape", z: 0, parent: null, box: { x: 0, y: 0, w: 1920, h: 1080 }, props: { kind: "rect", fill: "#AEE2FF" } }],
    timeline: [],
    events: [],
    fonts: [],
  };
  for (const id of [...STYLE_IDS, ...Object.keys(LEGACY_ALIASES)]) {
    const r = validateScene({ ...base, style: id });
    assert.equal(r.errors.length, 0, `style ${id} should validate: ${JSON.stringify(r.errors)}`);
  }
  const bad = validateScene({ ...base, style: "not-a-style" });
  assert.ok(bad.errors.length > 0, "unknown style must fail validation");
});

test("style defs SVG is deterministic per frame step", () => {
  assert.equal(buildStyleDefsSvg("flat-preschool", 0), buildStyleDefsSvg("flat-preschool", 0));
  assert.notEqual(buildStyleDefsSvg("flat-preschool", 0), buildStyleDefsSvg("flat-preschool", 3));
});
