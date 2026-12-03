// DrawSteward ear skill: path, landmark, style, and range tests.
import test from "node:test";
import assert from "node:assert/strict";
import { earPath, earRadialProfile, EAR_ANGLES, EAR_STYLES } from "../../src/draw/ear.mjs";

const base = { cx: 100, cy: 100, W: 90, H: 115 };

function anchorsOf(d) {
  const nums = d.match(/-?\d+(?:\.\d+)?/g).map(Number);
  const pts = [];
  for (let i = 0; i + 1 < nums.length; i += 2) pts.push([nums[i], nums[i + 1]]);
  return pts;
}

test("ear path is closed and starts where it ends", () => {
  const r = earPath({ ...base, angle: "front", style: "rounded" });
  assert.ok(r.d.startsWith("M "));
  assert.ok(r.d.endsWith(" Z"));
  assert.equal(r.kind, "ear");
  const pts = anchorsOf(r.d);
  assert.ok(pts.length > 10);
  for (const [x, y] of pts) assert.ok(Number.isFinite(x) && Number.isFinite(y));
});

test("ear landmarks move correctly with angle", () => {
  const front = earPath({ ...base, angle: "front" }).landmarks;
  assert.ok(front.tragus[0] < base.cx, "front tragus left of centre");
  assert.ok(front.lobe_mid[1] > base.cy + 0.35 * base.H, "lobe sits low");
  assert.ok(front.helix_inner_top[1] < base.cy, "helix top sits high");
  const profile = earPath({ ...base, angle: "profile" }).landmarks;
  assert.ok(profile.tragus[0] > base.cx, "profile tragus moves forward of centre");
  const left = earPath({ ...base, angle: "tq_left" }).landmarks;
  const right = earPath({ ...base, angle: "tq_right" }).landmarks;
  assert.ok(left.tragus[0] < right.tragus[0], "three-quarter tragus follows the turn");
  assert.ok(Math.abs(left.lobe_mid[0] - (2 * base.cx - right.lobe_mid[0])) < 0.2, "three-quarter lobes mirror");
});

test("angular style keeps its corners in the radial profile", () => {
  const rough = (p) => Math.max(...p.map((v, i) => Math.abs(v - 2 * p[(i + 1) % p.length] + p[(i + 2) % p.length])));
  const angular = earRadialProfile("front", "angular");
  const flat = earRadialProfile("front", "flat");
  const rounded = earRadialProfile("front", "rounded");
  assert.ok(rough(angular) > rough(rounded), "angular profile is rougher than rounded");
  assert.ok(rough(rounded) > rough(flat), "rounded profile is rougher than flat");
});

test("tragus cue warps the lower outline", () => {
  const low = earPath({ ...base, angle: "front", cue: 0.0 });
  const high = earPath({ ...base, angle: "front", cue: 0.4 });
  const width = (d) => {
    const pts = anchorsOf(d);
    const xs = pts.map((p) => p[0]);
    return Math.max(...xs) - Math.min(...xs);
  };
  assert.ok(width(high.d) > width(low.d), "higher cue gives a wider outline");
  assert.notEqual(high.d, low.d);
});

test("ear never throws across the documented range, and rejects outside it", () => {
  for (const angle of EAR_ANGLES) {
    for (const style of EAR_STYLES) {
      for (const cue of [-0.1, 0.2, 0.5]) {
        for (const s of [40, 90, 300]) {
          const r = earPath({ cx: 0, cy: 0, W: s, H: s * 1.28, angle, style, cue });
          assert.ok(r.d.endsWith(" Z"));
        }
      }
    }
  }
  assert.throws(() => earPath({ ...base, angle: "back" }), /EAR: angle/);
  assert.throws(() => earPath({ ...base, style: "sketchy" }), /EAR: style/);
  assert.throws(() => earPath({ ...base, cue: 0.9 }), /EAR: cue/);
  assert.throws(() => earPath({ ...base, H: -1 }), /EAR: W and H/);
});
