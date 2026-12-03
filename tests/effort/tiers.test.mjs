import test from "node:test";
import assert from "node:assert/strict";
import { TIERS, DETAIL_CHECKLIST, DRAWING_FIXES, checkTier, SUBJECTS, TIER_LEVELS } from "../../src/effort/tiers.mjs";

test("every subject has all five levels with a named improvement, details, and a drawing fix", () => {
  for (const subject of SUBJECTS) {
    for (const level of TIER_LEVELS) {
      const tier = TIERS[subject][level];
      assert.equal(typeof tier.improvement, "string");
      assert.ok(tier.improvement.length > 10, `${subject}/${level} needs a one-sentence named improvement`);
      assert.ok(tier.details.length >= 2, `${subject}/${level} needs still-detail items`);
      assert.equal(typeof tier.drawingFix, "string");
      assert.ok(tier.drawingFix.length > 0);
    }
  }
});

test("improvements and drawing fixes match the Neon strategy word for word", () => {
  assert.equal(TIERS.wall.low.improvement, "Crisp wall and walker silhouettes on a clutter-free hill.");
  assert.equal(TIERS.rocket.low.improvement, "Symmetrical fuselage with a fully unobstructed exhaust flame.");
  assert.equal(TIERS.character.low.improvement, "Balanced body proportions grounded on a clean path.");
  assert.equal(TIERS.wall["very-high"].improvement, "Layered mountain mist and wind-bent flags.");
  assert.equal(TIERS.rocket["very-high"].improvement, "Shock-diamond exhaust core and rising heat haze.");
  assert.equal(TIERS.character.max.improvement, "No new wardrobe; spend budget on rim lighting and motion-smear frames.");
  // Wall Max rim light removed Nov 21 2026: Neon v3 could not see it
  // as rim lighting ("thick, dark vertical strokes ... that do not
  // read as rim lighting or masonry bevels"), so the claim is gone.
  assert.equal(DRAWING_FIXES.wall.max, "No visible Max drawing fix");
  assert.equal(DRAWING_FIXES.rocket.low, "Fuselage symmetry and flame clearance");
  assert.equal(DRAWING_FIXES.character.low, "1:4 head-to-body proportion and grounded feet");
});

test("Max has no geometry items: every Max detail is polish only", () => {
  for (const subject of SUBJECTS) {
    const max = TIERS[subject].max;
    assert.equal(max.newGeometry, false, `${subject} Max must add no new geometry`);
    assert.ok(max.details.length > 0);
    for (const d of max.details) {
      assert.equal(d.kind, "polish", `${subject} Max detail "${d.id}" must be polish, not geometry`);
    }
    for (const level of ["low", "medium", "high", "very-high"]) {
      assert.equal(TIERS[subject][level].newGeometry, true);
      assert.ok(TIERS[subject][level].details.every((d) => d.kind === "geometry"));
    }
  }
});

test("still-detail checklist holds the strategy items, each over 4x4 px by definition", () => {
  assert.deepEqual(DETAIL_CHECKLIST.wall.low.map((d) => d.id), ["crenellations", "watchtower-roof"]);
  assert.deepEqual(DETAIL_CHECKLIST.rocket["very-high"].map((d) => d.id), ["engine-bell-nozzles", "shock-diamonds"]);
  assert.deepEqual(DETAIL_CHECKLIST.character.high.map((d) => d.id), ["knee-creases", "cuffed-sleeves"]);
  assert.deepEqual(DETAIL_CHECKLIST.wall.max.map((d) => d.id), ["masonry-corner-bevels", "banner-trim"]);
});

test("checkTier passes when all detail ids are present and names what is missing", () => {
  assert.deepEqual(checkTier("wall", "low", ["crenellations", "watchtower-roof"]), {
    passed: true, missing: [], total: 2, present: 2,
  });
  const partial = checkTier("rocket", "high", ["truss-gantry"]);
  assert.equal(partial.passed, false);
  assert.deepEqual(partial.missing, ["layered-smoke-rings"]);
  assert.equal(partial.total, 2);
  assert.equal(partial.present, 1);
  const none = checkTier("character", "max", []);
  assert.equal(none.passed, false);
  assert.deepEqual(none.missing, ["hair-highlight-band", "fabric-rim-highlight"]);
});

test("checkTier throws on an unknown subject or level", () => {
  assert.throws(() => checkTier("ocean", "low", []), /unknown subject/);
  assert.throws(() => checkTier("wall", "ultra", []), /unknown effort level/);
});
