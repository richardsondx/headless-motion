// check tests: curvature sign changes and the clash check, without
// pixels (toolkit tool 6). Pixel checks are exercised by the 6-pose
// proof, which is the check tool's real test.
import test from "node:test";
import assert from "node:assert/strict";
import { curvatureSignChanges, clashCheck, footSlip } from "../../src/draw/check.mjs";

test("an S spine has two sign changes, a banana arc has none", () => {
  // The default tail spine: dips down, flattens, hooks up at the tip.
  const s = [
    [140, 495],
    [114, 518],
    [72, 505],
    [32, 500],
    [28, 470],
  ];
  assert.ok(curvatureSignChanges(s) >= 2, `S changes ${curvatureSignChanges(s)}`);
  const banana = [
    [140, 490],
    [100, 510],
    [60, 500],
    [30, 470],
  ];
  assert.equal(curvatureSignChanges(banana), 0);
});

test("clash check: a limb through the trunk fails, an attach point passes", () => {
  const trunk = { cx: 0, cy: -104, rx: 64, ry: 97 };
  const silhouette = { x: 0, y: 0, w: 300, h: 400 };
  const through = {
    trunk,
    limbs: [{ name: "arm", points: [{ x: 0, y: -150, t: 0 }, { x: 0, y: -104, t: 0.5 }, { x: 0, y: -50, t: 1 }] }],
    silhouette,
    frameW: 300,
    frameH: 400,
  };
  assert.ok(clashCheck(through).length > 0, "through-trunk limb flagged");
  const attachOnly = {
    trunk,
    limbs: [{ name: "arm", points: [{ x: 0, y: -150, t: 0 }, { x: 0, y: -130, t: 0.2 }, { x: -80, y: -100, t: 1 }] }],
    silhouette,
    frameW: 300,
    frameH: 400,
  };
  assert.equal(clashCheck(attachOnly).length, 0, "attach zone is allowed");
});

test("clash check: a silhouette outside the frame fails", () => {
  const bad = {
    trunk: { cx: 0, cy: -104, rx: 64, ry: 97 },
    limbs: [],
    silhouette: { x: -10, y: 0, w: 300, h: 400 },
    frameW: 300,
    frameH: 400,
  };
  assert.ok(clashCheck(bad).length > 0);
});

test("footSlip: a planted foot that holds its x slips zero", () => {
  const frames = [
    { frame: 0, feet: { left: { x: 701, contact: 1 }, right: { x: 799, contact: 1 } } },
    { frame: 1, feet: { left: { x: 701, contact: 1 }, right: { x: 850, contact: 0 } } },
    { frame: 2, feet: { left: { x: 701, contact: 1 }, right: { x: 900, contact: 1 } } },
  ];
  const out = footSlip(frames);
  assert.equal(out.verdict, "PASS");
  assert.equal(out.maxSlip, 0);
  assert.equal(out.plantedPairs, 2);
});

test("footSlip: a planted foot that moves 5 px fails", () => {
  const frames = [
    { frame: 0, feet: { left: { x: 701, contact: 1 }, right: { x: 799, contact: 1 } } },
    { frame: 1, feet: { left: { x: 706, contact: 1 }, right: { x: 799, contact: 1 } } },
  ];
  const out = footSlip(frames);
  assert.equal(out.verdict, "FAIL");
  assert.equal(out.maxSlip, 5);
  assert.equal(out.worstFoot, "left");
});

test("footSlip: a frame without a feet channel fails, never silently passes", () => {
  const frames = [
    { frame: 0, feet: { left: { x: 701, contact: 1 }, right: { x: 799, contact: 1 } } },
    { frame: 1 },
  ];
  const out = footSlip(frames);
  assert.equal(out.verdict, "FAIL");
  assert.ok(out.reason.includes("feet channel"));
});
