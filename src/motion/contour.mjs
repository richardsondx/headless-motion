// The socket and contact stay fixed. An equal-length chain has a circle
// of valid hinges in 3D. Choose depth by limiting the transverse silhouette,
// then smooth the bend within one shot and project back onto that circle.
import { anchor, pose } from "./contact.mjs";
const hypot = Math.hypot;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const xy = (x, y) => [+x.toFixed(3), +y.toFixed(3)];
export function projectChain(frames, length, { bend = 0.31 } = {}) {
  const radius = length / 2;
  const samples = frames.map(([upper, lower]) => {
    const a = [upper.x, upper.y],
      b = anchor(lower, [radius, 0]),
      u = upper.scale;
    const dx = (b[0] - a[0]) / u,
      dy = (b[1] - a[1]) / u,
      d = hypot(dx, dy);
    if (d < 1e-6 || d > length + 0.001 || Math.abs(lower.scale - u) > 1e-6)
      throw Error("Invalid chain projection");
    const pole = Math.sign(dx * (lower.y - a[1]) - dy * (lower.x - a[0])) || 1;
    const max = Math.sqrt(Math.max(0, radius * radius - (d * d) / 4));
    const target = pole * Math.min(max * 0.91, d * bend, length * bend * 0.77);
    return { a, u, d, angle: Math.atan2(dy, dx), max, target };
  });
  return samples.map(({ a, u, d, angle, max, target }, i) => {
    let sum = 0,
      weight = 0;
    for (let k = -4; k <= 4; k++) {
      const j = samples[clamp(i + k, 0, samples.length - 1)],
        w = (5 - Math.abs(k)) * (k < 0 ? 1.3 : 1);
      sum += j.target * w;
      weight += w;
    }
    const offset = clamp(
      sum / weight,
      -Math.min(max, d * bend),
      Math.min(max, d * bend),
    );
    const depth = Math.sqrt(Math.max(0, max * max - offset * offset));
    return {
      root: pose(...a, (angle * 180) / Math.PI, u),
      d,
      offset,
      depth,
      target,
    };
  });
}
// Two cubic rails share a tangent at the hinge. The inside rail has a
// shorter handle to avoid folding when a wrist comes close to the chest.
export function outline({ d, offset: y }, radii) {
  const [r, m, t] = radii,
    x = d / 2,
    len = hypot(x, y),
    c = x / len,
    s = y / len;
  const point = (a, b, inlet, outlet) => ({
    anchor: xy(a, b),
    in: inlet,
    out: outlet,
    command: "cubic",
  });
  const rail = (dir) => {
    const handle = x * (dir * y > 0 ? 0.49 : 0.32);
    const a = [-dir * r * s, dir * r * c],
      b = [d + dir * t * s, dir * t * c];
    return [
      point(
        ...a,
        xy(a[0] - c * r * 1.33, a[1] - s * r * 1.33),
        xy(a[0] + x * 0.39, a[1] + y * 0.39),
      ),
      point(
        x,
        y + dir * m,
        xy(x - handle, y + dir * m),
        xy(x + handle, y + dir * m),
      ),
      point(
        ...b,
        xy(b[0] - x * 0.39, b[1] - y * 0.39),
        xy(b[0] + c * t * 1.33, b[1] - s * t * 1.33),
      ),
    ];
  };
  const top = rail(-1),
    bottom = rail(1)
      .reverse()
      .map((p) => ({ ...p, in: p.out, out: p.in }));
  return [...top, ...bottom, top[0]].map((p, i) => ({ ...p, id: "c" + i }));
}
export function skin(
  { add, bind, hide, track },
  id,
  start,
  end,
  pairs,
  length,
  z,
  arm,
  color,
  style = {},
) {
  const projection = projectChain(pairs, length, {
    bend: style.bend ?? (arm ? 0.29 : 0.085),
  });
  const widths = arm ? [48, 42, 33] : [57, 49, 40];
  const frames = projection.map((p) => outline(p, widths));
  const keys = [];
  let last = "";
  for (const [i, pts] of frames.entries()) {
    const shape = JSON.stringify(pts);
    if (
      shape === last &&
      keys.length > 1 &&
      JSON.stringify(keys.at(-2)[1]) === shape
    )
      keys.pop();
    keys.push([start + i, pts]);
    last = shape;
  }
  const n = add(id, "M0 0", color, 10, z);
  n.box = { x: 0, y: 0, w: 1920, h: 1080 };
  n.props.points = frames[0];
  n.props.closed = true;
  hide(id, start, end);
  bind(id, start, end, (f) => projection[f - start].root);
  track(id, "props.points", keys);
  track(
    id,
    "props.stroke.width",
    keys.map(([f]) => [f, 10 * projection[f - start].root.scale]),
  );
  return projection;
}
