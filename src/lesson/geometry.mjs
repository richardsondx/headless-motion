// A segment is an endpoint with zero, one or two preceding controls.
// Use the same flattened geometry for SVG and the pen's distance table.
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
function bezier(points, t) {
  if (points.length === 1) return points[0];
  return bezier(
    points.slice(1).map((b, i) => mix(points[i], b, t)),
    t,
  );
}

export function measure(path) {
  if (
    !Array.isArray(path) ||
    path.length < 2 ||
    path.length > 128 ||
    path[0]?.length !== 2
  )
    throw Error("Expected a start point and 1–127 segments");
  const points = [],
    distances = [];
  let length = 0;
  for (const segment of path) {
    if (
      !Array.isArray(segment) ||
      ![2, 4, 6].includes(segment.length) ||
      !segment.every(
        (v, i) => Number.isFinite(v) && v >= 0 && v <= (i % 2 ? 700 : 800),
      )
    )
      throw Error("Expected x,y pairs inside the 800 × 700 drawing area");
    const curve = [points.at(-1)];
    for (let i = 0; i < segment.length; i += 2)
      curve.push(segment.slice(i, i + 2));
    const count = segment.length === 2 ? 1 : 48;
    for (let i = 1; i <= count; i++) {
      const point =
        count === 1
          ? segment
          : bezier(curve, i / count).map((v) => +v.toFixed(3));
      const last = points.at(-1);
      if (last) {
        const delta = Math.hypot(point[0] - last[0], point[1] - last[1]);
        if (!delta) continue;
        length += delta;
      }
      points.push(point);
      distances.push(length);
    }
  }
  if (!length) throw Error("Empty stroke");
  return {
    length,
    points,
    d: "M" + points.join(" L"),
    closed: String(points[0]) === String(points.at(-1)),
    at(fraction) {
      const distance = Math.min(1, Math.max(0, fraction)) * length;
      if (!distance) return points[0];
      const i = distances.findIndex((v) => v >= distance);
      return mix(
        points[i - 1],
        points[i],
        (distance - distances[i - 1]) / (distances[i] - distances[i - 1]),
      );
    },
  };
}
