import test from "node:test";
import assert from "node:assert/strict";
import { buildCodeLocation, buildAllCodeLocations, renderCodeLocationSVG, CODE_LOCATION_IDS } from "../../src/world/code-locations.mjs";
import { checkCodeLocation, checkPaletteDrift, checkFloorPlacement, checkReuseAcrossScenes, paletteDrift } from "../../src/world/code-locations-check.mjs";

test("item 7: exactly the 6 named locations, each passing its checker with 0 findings", () => {
  assert.deepEqual(CODE_LOCATION_IDS, ["house-room", "house-exterior", "street", "park", "classroom", "shop"]);
  for (const loc of buildAllCodeLocations()) {
    assert.ok(loc.layers.length >= 3, loc.id);
    assert.deepEqual(checkCodeLocation(loc), [], loc.id);
  }
});

test("item 7: same location in 3 scenes has identical hash and palette drift 0 (bar under 3)", () => {
  for (const id of CODE_LOCATION_IDS) {
    const scenes = [buildCodeLocation(id), buildCodeLocation(id), buildCodeLocation(id)];
    assert.deepEqual(checkReuseAcrossScenes(scenes), [], id);
    assert.equal(paletteDrift(scenes[0], scenes[2]), 0, id);
    assert.deepEqual(checkPaletteDrift(scenes[0], scenes[1]), [], id);
    assert.equal(renderCodeLocationSVG(scenes[0]), renderCodeLocationSVG(scenes[1]), id);
  }
});

test("item 7: characters stand on the floor line; off-floor placement fails by name", () => {
  for (const loc of buildAllCodeLocations()) {
    assert.deepEqual(checkFloorPlacement(loc, loc.floorY), [], loc.id);
    assert.deepEqual(checkFloorPlacement(loc, loc.floorY + 1), [], loc.id);
    assert.equal(checkFloorPlacement(loc, loc.floorY + 20)[0].code, "FLOOR_PLACEMENT", loc.id);
  }
});

test("item 7: planted defects fail by name (two layers, no floor line, drifted palette)", () => {
  const two = buildCodeLocation("park"); two.layers = two.layers.slice(0, 2);
  assert.ok(checkCodeLocation(two).some((f) => f.code === "LAYER_COUNT"));
  const noFloor = buildCodeLocation("street");
  for (const l of noFloor.layers) l.shapes = l.shapes.filter((s) => !(s.kind === "line" && s.y1 === noFloor.floorY));
  noFloor.floorY = 123; // floor tag now disagrees with every drawn line
  assert.ok(checkCodeLocation(noFloor).some((f) => f.code === "FLOOR_LINE"));
  const drifted = buildCodeLocation("shop"); drifted.palette.accent = "#2040c0";
  assert.ok(checkPaletteDrift(buildCodeLocation("shop"), drifted).some((f) => f.code === "PALETTE_DRIFT"));
  const shuffled = buildCodeLocation("classroom"); shuffled.layers[1].depth = 0.1;
  assert.ok(checkCodeLocation(shuffled).some((f) => f.code === "DEPTH_ORDER"));
});

test("item 7: unknown location throws naming the id; locations are pairwise distinct", () => {
  assert.throws(() => buildCodeLocation("castle"), /unknown location "castle"/);
  const hashes = buildAllCodeLocations().map((l) => l.hash);
  assert.equal(new Set(hashes).size, 6);
});
