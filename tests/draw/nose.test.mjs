// DrawSteward nose skill: path, landmark, style, and range tests.
import test from "node:test";
import assert from "node:assert/strict";
import { nosePath, noseRadialProfile, NOSE_ANGLES, NOSE_STYLES } from "../../src/draw/nose.mjs";

const base = { cx: 100, cy: 100, W: 120, H: 110 };

function anchorsOf(d) {
  const nums = d.match(/-?\d+(?:\.\d+)?/g).map(Number);
  const pts = [];
  for (let i = 0; i + 1 < nums.length; i += 2) pts.push([nums[i], nums[i + 1]]);
  return pts;
}

test("nose path is closed and starts where it ends", () => {
  const r = nosePath({ ...base, angle: "front", style: "rounded" });
  assert.ok(r.d.startsWith("M "));
  assert.ok(r.d.endsWith(" Z"));
  assert.equal(r.kind, "nose");
  const pts = anchorsOf(r.d);
  assert.ok(pts.length > 10);
  for (const [x, y] of pts) assert.ok(Number.isFinite(x) && Number.isFinite(y));
});

test("nose landmarks move correctly with angle", () => {
  const front = nosePath({ ...base, angle: "front" }).landmarks;
  assert.ok(front.nostril_a[0] < base.cx, "front nostril_a left of centre");
  assert.ok(front.nostril_b[0] > base.cx, "front nostril_b right of centre");
  assert.equal(front.tip[0], base.cx);
  const profile = nosePath({ ...base, angle: "profile" }).landmarks;
  assert.ok(profile.tip[0] > base.cx + 0.4 * base.W, "profile tip moves forward");
  const left = nosePath({ ...base, angle: "tq_left" }).landmarks;
  const right = nosePath({ ...base, angle: "tq_right" }).landmarks;
  assert.ok(left.tip[0] < base.cx, "three-quarter left tip moves left");
  assert.ok(right.tip[0] > base.cx, "three-quarter right tip moves right");
  assert.ok(Math.abs(left.tip[0] - (2 * base.cx - right.tip[0])) < 0.2, "three-quarter tips mirror");
});

test("angular style keeps its corners in the radial profile", () => {
  const rough = (p) => Math.max(...p.map((v, i) => Math.abs(v - 2 * p[(i + 1) % p.length] + p[(i + 2) % p.length])));
  const angular = noseRadialProfile("front", "angular");
  const flat = noseRadialProfile("front", "flat");
  const rounded = noseRadialProfile("front", "rounded");
  assert.ok(rough(angular) > rough(rounded), "angular profile is rougher than rounded");
  assert.ok(rough(rounded) > rough(flat), "rounded profile is rougher than flat");
});

test("nostril spread cue widens the lower outline and moves the nostrils", () => {
  const narrow = nosePath({ ...base, angle: "front", cue: 0.4 });
  const wide = nosePath({ ...base, angle: "front", cue: 0.8 });
  assert.ok(wide.landmarks.nostril_b[0] > narrow.landmarks.nostril_b[0]);
  assert.ok(wide.landmarks.nostril_a[0] < narrow.landmarks.nostril_a[0]);
});

test("nose never throws across the documented range, and rejects outside it", () => {
  for (const angle of NOSE_ANGLES) {
    for (const style of NOSE_STYLES) {
      for (const cue of [0.3, 0.6, 0.9]) {
        for (const s of [40, 120, 300]) {
          const r = nosePath({ cx: 0, cy: 0, W: s, H: s * 0.92, angle, style, cue });
          assert.ok(r.d.endsWith(" Z"));
        }
      }
    }
  }
  assert.throws(() => nosePath({ ...base, angle: "back" }), /NOSE: angle/);
  assert.throws(() => nosePath({ ...base, style: "sketchy" }), /NOSE: style/);
  assert.throws(() => nosePath({ ...base, cue: 1.4 }), /NOSE: cue/);
  assert.throws(() => nosePath({ ...base, W: 0 }), /NOSE: W and H/);
});
