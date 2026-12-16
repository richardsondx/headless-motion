// Reusable planar construction tools. All lengths share the caller's units.
export const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
export const polar = ([x, y], r, angle) => [
  x + r * Math.cos(angle),
  y + r * Math.sin(angle),
];
export const add = ([x, y], [u, v]) => [x + u, y + v];

// Intersection of two circles with an explicit bend side. Unlike nearest
// point projection this fails on infeasible lengths rather than slipping.
export function joint(a, b, first, second, side = 1) {
  const d = distance(a, b);
  if (
    !(
      d > 0 &&
      first > 0 &&
      second > 0 &&
      d <= first + second &&
      d >= Math.abs(first - second)
    )
  )
    throw Error("Unreachable linkage: " + d + " / " + [first, second]);
  const x = (d * d + first * first - second * second) / (2 * d),
    y = side * Math.sqrt(Math.max(0, first * first - x * x));
  const u = (b[0] - a[0]) / d,
    v = (b[1] - a[1]) / d;
  return add(a, [x * u - y * v, x * v + y * u]);
}

// Starting with a rigid baseline, choose the least material required to
// brace each new point against a non-collinear pair of existing joints.
export function triangulate(points, order) {
  const [a, b, ...rest] = order,
    links = [[a, b]];
  for (const k of rest) {
    let best;
    for (const [u, v] of links) {
      const p = points[k],
        q = points[u],
        r = points[v];
      const area = Math.abs(
        (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]),
      );
      const cost = distance(p, q) + distance(p, r);
      if (area > cost * cost * 0.04 && (!best || cost < best.cost))
        best = { u, v, cost };
    }
    if (!best) throw Error("Cannot brace " + k);
    links.push([best.u, k], [k, best.v]);
  }
  return links;
}

// Minimum pen lifts on a connected graph with zero or two odd vertices.
export function traceLinks(links) {
  const pool = links.map((l) => l.slice()),
    ends = pool.flat();
  const odd = [...new Set(ends)].filter(
    (v) => ends.filter((e) => e === v).length % 2,
  );
  if (!pool.length || odd.length > 2)
    throw Error("Expected a single traceable component");
  const stack = [odd[0] ?? ends[0]],
    path = [];
  while (stack.length) {
    const v = stack.at(-1),
      i = pool.findIndex((l) => l.includes(v));
    if (i < 0) path.push(stack.pop());
    else stack.push(pool.splice(i, 1)[0].find((k) => k !== v));
  }
  if (pool.length) throw Error("Disconnected component");
  return path.reverse();
}

// Convert a circle to four tangent-continuous cubic segments.
export function circle(center, r) {
  const k = (4 / 3) * Math.tan(Math.PI / 8),
    out = [add(center, [r, 0])];
  for (const [x, y] of [
    [1, 0],
    [0, 1],
    [-1, 0],
    [0, -1],
  ]) {
    out.push([
      ...add(center, [r * (x - k * y), r * (y + k * x)]),
      ...add(center, [r * (k * x - y), r * (x + k * y)]),
      ...add(center, [-r * y, r * x]),
    ]);
  }
  return out;
}

// Translate without slipping. The gear ratio means wheel turns per crank turn.
export function rolling(distanceTravelled, radius, ratio, phase = 0) {
  if (!(radius > 0 && ratio > 0)) throw Error("Invalid drivetrain");
  const wheel = distanceTravelled / radius;
  return { wheel, crank: phase + wheel / ratio };
}

// Find the shortest pen-up journey through a small set of directed marks.
// Memoize by completed subset and current endpoint. Input order breaks ties.
export function orderStrokes(marks, requires = {}, origin = [0, 0]) {
  const ids = new Map(marks.map(({ role }, i) => [role, i]));
  if (ids.size !== marks.length || marks.length > 14)
    throw Error("Expected up to 14 distinct stroke roles");
  const needs = marks.map(({ role }) =>
    (requires[role] ?? []).reduce((mask, key) => {
      if (!ids.has(key)) throw Error("Missing prerequisite " + key);
      return mask | (1 << ids.get(key));
    }, 0),
  );
  const memo = new Map(),
    full = (1 << marks.length) - 1;
  function visit(mask, last) {
    if (mask === full) return { cost: 0, order: [] };
    const key = mask * 16 + last + 1;
    if (memo.has(key)) return memo.get(key);
    const from = last < 0 ? origin : marks[last].path.at(-1).slice(-2);
    let best;
    for (const [i, mark] of marks.entries()) {
      if (mask & (1 << i) || (mask & needs[i]) !== needs[i]) continue;
      const tail = visit(mask | (1 << i), i);
      const cost = distance(from, mark.path[0]) + tail.cost;
      if (!best || cost < best.cost)
        best = { cost, order: [mark, ...tail.order] };
    }
    if (!best) throw Error("Cyclic stroke dependencies");
    memo.set(key, best);
    return best;
  }
  return visit(0, -1);
}
