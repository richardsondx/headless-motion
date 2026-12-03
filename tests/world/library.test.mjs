// P2 world-library tests. Run: node --test tests/world/
// Covers: the two new schemas, the registry (register/use/
// refuse-on-delete/immutable versions), location reuse across
// scenes (same nodes, same hash), depth/parallax determinism, and
// prop attach-point round-trip through expansion and back to a
// scene-valid node.
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  createLibrary, registerLocation, registerProp, getLocation, getProp,
  recordSceneUsage, recordEpisodeUsage, usageOfLocation, usageOfProp,
  deleteLocation, deleteProp, saveLibrary, loadLibrary,
  validateLocation, validateProp, parallaxFactor,
  expandLocation, expandProp, toSceneNode,
} from "../../src/world/library.mjs";
import { buildHouse } from "../../src/world/locations.mjs";
import { validateScene } from "../../src/scene/validate.mjs";

const FX = new URL("./fixtures/", import.meta.url);
const load = (name) => JSON.parse(readFileSync(new URL(name, FX), "utf8"));
const sha256File = (name) => createHash("sha256").update(readFileSync(new URL(name, FX), "utf8")).digest("hex");

const fresh = () => {
  const lib = createLibrary();
  const house = load("house.json");
  const ball = load("toy-ball.json");
  const plant = load("potted-plant.json");
  assert.deepEqual(registerLocation(lib, house), { ok: true, entry: lib.locations["house@1.0.0"] });
  assert.equal(registerProp(lib, ball).ok, true);
  assert.equal(registerProp(lib, plant).ok, true);
  return { lib, house, ball, plant };
};

test("fixtures validate clean, and house asset hashes match the SVG files", () => {
  const { house, ball, plant } = fresh();
  assert.deepEqual(validateLocation(house).errors, []);
  assert.deepEqual(validateProp(ball).errors, []);
  assert.deepEqual(validateProp(plant).errors, []);
  assert.equal(house.layers[0].asset.sha256, sha256File("assets/house-wall.svg"));
  assert.equal(house.layers[1].asset.sha256, sha256File("assets/house-furniture.svg"));
  assert.equal(house.layers[2].asset.sha256, sha256File("assets/house-foreground.svg"));
  assert.equal(ball.asset.sha256, sha256File("assets/toy-ball.svg"));
  assert.equal(plant.asset.sha256, sha256File("assets/potted-plant.svg"));
});

test("buildHouse from the fixture assets reproduces the fixture exactly", () => {
  const { house } = fresh();
  const rebuilt = buildHouse({
    wall: house.layers[0].asset,
    furniture: house.layers[1].asset,
    foreground: house.layers[2].asset,
  });
  assert.deepEqual(rebuilt, house);
  assert.throws(() => buildHouse({ wall: house.layers[0].asset }), /layer "furniture"/);
});

test("registry: duplicate identical re-register is a no-op; same version, different content is refused", () => {
  const { lib, house, ball } = fresh();
  const again = registerLocation(lib, house);
  assert.equal(again.ok, true);
  assert.equal(again.duplicate, true);
  const changed = { ...house, name: "Renamed house" };
  assert.deepEqual(registerLocation(lib, changed), {
    ok: false,
    error: {
      code: "LOCATION_VERSION_IMMUTABLE",
      path: "/locations/house@1.0.0",
      message: 'location "house@1.0.0" is already registered with different content; release a new version instead',
    },
  });
  const changedProp = { ...ball, size: { w: 0.09, h: 0.12 } };
  assert.equal(registerProp(lib, changedProp).error.code, "PROP_VERSION_IMMUTABLE");
  // A new version of the same id is a separate, legal entry.
  assert.equal(registerLocation(lib, { ...house, version: "1.1.0" }).ok, true);
  assert.equal(getLocation(lib, "house", "1.1.0").name, "House interior");
});

test("registry: usage tracking, refuse-on-delete naming the users, delete of unused succeeds", () => {
  const { lib } = fresh();
  assert.deepEqual(recordEpisodeUsage(lib, {
    episodeId: "ep1",
    scenes: [
      { sceneId: "s1", locations: ["house@1.0.0"], props: [{ ref: "toy-ball@1.0.0", nodeId: "ball-1" }] },
      { sceneId: "s2", locations: ["house@1.0.0"], props: ["potted-plant@1.0.0"] },
    ],
  }), { ok: true });
  assert.deepEqual(usageOfLocation(lib, "house", "1.0.0"), [
    { episodeId: "ep1", sceneId: "s1" },
    { episodeId: "ep1", sceneId: "s2" },
  ]);
  assert.deepEqual(usageOfProp(lib, "toy-ball", "1.0.0"), [
    { episodeId: "ep1", sceneId: "s1", nodeId: "ball-1" },
  ]);
  // Recording the same use twice does not duplicate it.
  assert.deepEqual(recordSceneUsage(lib, { episodeId: "ep1", sceneId: "s1", locations: ["house@1.0.0"] }), { ok: true });
  assert.equal(usageOfLocation(lib, "house", "1.0.0").length, 2);
  const refused = deleteLocation(lib, "house", "1.0.0");
  assert.equal(refused.ok, false);
  assert.equal(refused.error.code, "LOCATION_IN_USE");
  assert.match(refused.error.message, /ep1\/s1/);
  assert.match(refused.error.message, /ep1\/s2/);
  const refusedProp = deleteProp(lib, "toy-ball", "1.0.0");
  assert.equal(refusedProp.error.code, "PROP_IN_USE");
  assert.match(refusedProp.error.message, /ep1\/s1\/ball-1/);
  assert.deepEqual(deleteProp(lib, "potted-plant", "1.0.0"), { ok: false, error: { code: "PROP_IN_USE", path: "/props/potted-plant@1.0.0", message: 'prop "potted-plant@1.0.0" is used by ep1/s2; remove it from those scenes before deleting' } });
  assert.deepEqual(deleteLocation(lib, "house", "9.9.9"), {
    ok: false,
    error: { code: "LOCATION_NOT_FOUND", path: "/locations/house@9.9.9", message: 'location "house@9.9.9" is not in the library' },
  });
  // Unused entries delete cleanly.
  const lib2 = createLibrary();
  registerLocation(lib2, load("house.json"));
  assert.deepEqual(deleteLocation(lib2, "house", "1.0.0"), { ok: true });
  assert.equal(getLocation(lib2, "house", "1.0.0"), null);
});

test("resolver: unknown id vs version mismatch are distinct named errors", () => {
  const { lib } = fresh();
  assert.deepEqual(expandLocation(lib, "castle@1.0.0").error, {
    code: "LOCATION_NOT_FOUND", path: "/locations/castle@1.0.0",
    message: 'location "castle@1.0.0" is not in the library',
  });
  assert.deepEqual(expandLocation(lib, "house@2.0.0").error, {
    code: "LOCATION_VERSION_MISMATCH", path: "/locations/house@2.0.0",
    message: 'location "house" is registered but not at version "2.0.0"; register that version or pin one that exists',
  });
  assert.equal(expandProp(lib, "toy-ball@2.0.0").error.code, "PROP_VERSION_MISMATCH");
  assert.equal(expandProp(lib, "not-a-ref").error.code, "BAD_REF");
  assert.equal(recordSceneUsage(lib, { episodeId: "ep1", sceneId: "s1", locations: ["castle@1.0.0"] }).error.code, "LOCATION_NOT_REGISTERED");
  assert.equal(recordSceneUsage(lib, { episodeId: "ep1", sceneId: "s1", props: ["toy-car@1.0.0"] }).error.code, "PROP_NOT_REGISTERED");
});

test("location reuse: same house in two scenes expands to identical nodes and hash", () => {
  const { lib } = fresh();
  const a = expandLocation(lib, "house@1.0.0");
  const b = expandLocation(lib, "house@1.0.0");
  assert.equal(a.ok, true);
  assert.deepEqual(a.expansion.nodes, b.expansion.nodes);
  assert.equal(a.expansion.hash, b.expansion.hash);
  assert.equal(a.expansion.nodes.length, 3);
  assert.deepEqual(a.expansion.nodes.map((n) => n.id), ["house--wall", "house--furniture", "house--foreground"]);
  assert.deepEqual(a.expansion.nodes.map((n) => n.props.sha256), a.expansion.nodes.map((n) => n.props.sha256));
});

test("depth/parallax determinism: factor is the depth, layers far to near, z follows depth", () => {
  const { lib } = fresh();
  assert.equal(parallaxFactor(0.4), 0.4);
  assert.equal(parallaxFactor(1.4), 1.4);
  const { expansion } = expandLocation(lib, "house@1.0.0");
  assert.deepEqual(expansion.nodes.map((n) => n.depth), [0.4, 0.8, 1.4]);
  assert.deepEqual(expansion.nodes.map((n) => n.props.parallax), [0.4, 0.8, 1.4]);
  assert.deepEqual(expansion.nodes.map((n) => n.z), [0, 1, 2]);
  assert.ok(expansion.nodes.every((n) => n.box.w === 1920 && n.box.h === 1080));
  // A second expansion is byte-identical: no hidden state.
  assert.deepEqual(expandLocation(lib, "house@1.0.0").expansion, expansion);
});

test("prop expansion: attach points round-trip in node props, ground lands on the placement", () => {
  const { lib, ball } = fresh();
  const { expansion } = expandProp(lib, "toy-ball@1.0.0", { nodeId: "ball-1", x: 0.5, y: 0.9 });
  const { node } = expansion;
  assert.equal(node.id, "ball-1");
  assert.equal(node.type, "image");
  assert.equal(node.depth, 1);
  assert.equal(node.props.graspable, true);
  assert.deepEqual(node.props.attachPoints, ball.attachPoints);
  assert.deepEqual(node.props.size, ball.size);
  // size 0.08 x 0.12 of 1920x1080 -> 153.6 x 129.6 px; ground (0.5, 1) at (960, 972).
  assert.deepEqual(node.box, { x: 883.2, y: 842.4, w: 153.6, h: 129.6 });
  assert.deepEqual(node.props.attachPointsPx.ground, { x: 960, y: 972 });
  assert.deepEqual(node.props.attachPointsPx.hand, { x: 960, y: 907.2 });
  // Same placement twice -> same node, same hash; different placement -> different hash.
  assert.deepEqual(expandProp(lib, "toy-ball@1.0.0", { nodeId: "ball-1", x: 0.5, y: 0.9 }).expansion, expansion);
  assert.notEqual(expandProp(lib, "toy-ball@1.0.0", { nodeId: "ball-1", x: 0.6, y: 0.9 }).expansion.hash, expansion.hash);
  // Non-graspable set dressing expands the same way, with only its ground point.
  const plant = expandProp(lib, "potted-plant@1.0.0", { x: 0.1, y: 1 });
  assert.equal(plant.expansion.node.props.graspable, false);
  assert.deepEqual(Object.keys(plant.expansion.node.props.attachPoints), ["ground"]);
  assert.deepEqual(plant.expansion.node.props.attachPointsPx.ground, { x: 192, y: 1080 });
});

test("projected nodes are valid hme.scene/1.0 image nodes", () => {
  const { lib } = fresh();
  const { nodes } = expandLocation(lib, "house@1.0.0").expansion;
  const { node } = expandProp(lib, "toy-ball@1.0.0", { nodeId: "ball-1", x: 0.5, y: 0.9 }).expansion;
  const scene = {
    schema: "hme.scene/1.0",
    meta: { id: "scene-house", width: 1920, height: 1080, duration: 24, seed: 1, register: "dark" },
    fonts: [], palette: {},
    nodes: [...nodes, node].map(toSceneNode),
    timeline: [], events: [],
  };
  assert.deepEqual(validateScene(scene).errors, []);
});

test("validation: missing asset hash, attach point outside 0-1, duplicate layer, non-monotonic depth", () => {
  const { house, ball } = fresh();
  const noHash = structuredClone(house);
  delete noHash.layers[1].asset.sha256;
  assert.deepEqual(validateLocation(noHash).errors, [
    { code: "MISSING_ASSET_HASH", path: "/layers/1/asset/sha256", message: 'layer "furniture" asset "tests/world/fixtures/assets/house-furniture.svg" has no sha256; every asset carries a SHA-256' },
  ]);
  const noHashProp = structuredClone(ball);
  delete noHashProp.asset.sha256;
  assert.equal(validateProp(noHashProp).errors[0].code, "MISSING_ASSET_HASH");
  assert.equal(validateProp(noHashProp).errors[0].path, "/asset/sha256");

  const badAttach = structuredClone(ball);
  badAttach.attachPoints.hand.x = 1.5;
  assert.deepEqual(validateProp(badAttach).errors, [
    { code: "ATTACH_OUT_OF_RANGE", path: "/attachPoints/hand/x", message: 'attach point "hand.x" is 1.5; attach points are normalised 0-1 coordinates relative to the prop box' },
  ]);

  const dupLayer = structuredClone(house);
  dupLayer.layers[2].id = "wall";
  assert.deepEqual(validateLocation(dupLayer).errors, [
    { code: "DUP_LAYER_ID", path: "/layers/2/id", message: 'layer id "wall" already used' },
  ]);

  const nonMono = structuredClone(house);
  nonMono.layers[1].depth = 0.4;
  nonMono.layers[1].parallax = 0.4; // keep the stored parallax consistent so only the depth rule fires
  assert.deepEqual(validateLocation(nonMono).errors, [
    { code: "NON_MONOTONIC_DEPTH", path: "/layers/1/depth", message: 'layer "furniture" depth 0.4 is not greater than previous layer "wall" depth 0.4; layers are declared far to near (larger = nearer)' },
  ]);

  const badParallax = structuredClone(house);
  badParallax.layers[0].parallax = 0.9;
  assert.equal(validateLocation(badParallax).errors[0].code, "PARALLAX_MISMATCH");
  assert.equal(validateLocation(badParallax).errors[0].path, "/layers/0/parallax");

  const noHand = structuredClone(ball);
  delete noHand.attachPoints.hand;
  assert.deepEqual(validateProp(noHand).errors, [
    { code: "GRASPABLE_MISSING_ATTACH", path: "/attachPoints", message: 'graspable prop "toy-ball" must define a "hand" attach point' },
  ]);
});

test("expansion: placement errors are named, never silent defaults", () => {
  const { lib } = fresh();
  assert.equal(expandProp(lib, "toy-ball@1.0.0", { x: 1.2, y: 0.5 }).error.code, "PLACEMENT_OUT_OF_RANGE");
  assert.equal(expandProp(lib, "toy-ball@1.0.0", { x: 1.2, y: 0.5 }).error.path, "/placement/x");
  assert.equal(expandProp(lib, "toy-ball@1.0.0", { y: 0.5 }).error.code, "PROP_TYPE");
  assert.equal(expandProp(lib, "toy-ball@1.0.0", { x: 0.5, y: 0.5, scale: 0 }).error.path, "/placement/scale");
  assert.equal(expandProp(lib, "toy-ball@1.0.0", { x: 0.5, y: 0.5, anchor: "elbow" }).error.code, "MISSING_ATTACH_POINT");
  assert.equal(expandProp(lib, "potted-plant@1.0.0", { x: 0.5, y: 0.5, anchor: "hand" }).error.code, "MISSING_ATTACH_POINT");
});

test("save/load round-trips the library including usage", () => {
  const { lib } = fresh();
  recordSceneUsage(lib, { episodeId: "ep1", sceneId: "s1", locations: ["house@1.0.0"] });
  const file = join(mkdtempSync(join(tmpdir(), "hme-world-")), "library.json");
  saveLibrary(lib, file);
  const back = loadLibrary(file);
  assert.equal(back.locations["house@1.0.0"].usedBy.length, 1);
  assert.equal(back.props["toy-ball@1.0.0"].contentHash, lib.props["toy-ball@1.0.0"].contentHash);
  assert.deepEqual(deleteLocation(back, "house", "1.0.0").error.code, "LOCATION_IN_USE");
});
