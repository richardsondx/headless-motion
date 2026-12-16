// A deliberately small, inert SVG subset. Never mount supplied markup.
import svgpath from "svgpath";
import { measure } from "../lesson/geometry.mjs";
import { distance, orderStrokes } from "./mechanism.mjs";
const invalid = (message) => {
  throw Object.assign(Error(message), { code: "NO_EVIDENCE" });
};
export function contours(svg, { mirror = false } = {}) {
  if (
    typeof svg !== "string" ||
    svg.length > 200000 ||
    /<(?!\/?svg\b|path\b|ellipse\b|circle\b)|\btransform\s*=/i.test(svg)
  )
    invalid("Use flat paths, circles or ellipses");
  const paths = [];
  for (const [tag, kind] of svg.matchAll(/<(path|ellipse|circle)\b[^>]*>/g)) {
    const attr = Object.fromEntries(
      [...tag.matchAll(/([\w-]+)\s*=\s*["']([^"']*)["']/g)].map((m) =>
        m.slice(1),
      ),
    );
    if (!/^#[a-f0-9]{6}$/i.test(attr.fill)) invalid("Expected solid RGB fills");
    const rx = +(attr.rx ?? attr.r),
      ry = +(attr.ry ?? attr.r);
    const data =
      kind === "path"
        ? attr.d
        : `M${+attr.cx - rx} ${+attr.cy}a${rx} ${ry} 0 1 0 ${2 * rx} 0a${rx} ${ry} 0 1 0 ${-2 * rx} 0Z`;
    if (!data) invalid("Missing path data");
    const parsed = svgpath(data).abs().unshort().unarc();
    if (parsed.err) invalid(parsed.err);
    let path, x, y;
    for (const [cmd, ...values] of parsed.segments) {
      if (cmd === "M") {
        if (path) invalid("Close each contour");
        path = [values];
      } else if (cmd === "Z") {
        if (!path || path.length < 2) invalid("Empty contour");
        if (distance([x, y], path[0]) > 1e-7) path.push([...path[0]]);
        else path.at(-1).splice(-2, 2, ...path[0]);
        paths.push({ color: attr.fill, path });
        path = null;
        continue;
      } else if (path && "HVLCQ".includes(cmd))
        path.push(
          cmd === "H" ? [values[0], y] : cmd === "V" ? [x, values[0]] : values,
        );
      else invalid("Unsupported or open path");
      [x, y] = path.at(-1).slice(-2);
    }
    if (path) invalid("Open path");
  }
  if (!paths.length || paths.length > 14)
    invalid("Expected 1–14 closed contours");
  if (paths.some((s) => s.path.length > 128))
    invalid("Simplify each contour to at most 127 segments");
  const bounds = [0, 1].map((axis) => {
    const a = paths.flatMap((p) =>
      p.path.flat().filter((v, i) => i % 2 === axis),
    );
    return [
      (Math.min(...a) + Math.max(...a)) / 2,
      Math.max(...a) - Math.min(...a),
    ];
  });
  const scale = Math.min(662 / bounds[0][1], 535 / bounds[1][1]);
  return paths.map(({ path, color }, layer) => ({
    layer,
    color,
    path: path.map((seg) =>
      seg.map(
        (v, i) =>
          +(
            [400, 350][i % 2] +
            (v - bounds[i % 2][0]) * scale * (mirror && i % 2 === 0 ? -1 : 1)
          ).toFixed(3),
      ),
    ),
  }));
}
function describe({ path, color, layer }) {
  const { points } = measure(path);
  const xs = points.map((p) => p[0]),
    ys = points.map((p) => p[1]);
  const l = Math.min(...xs),
    r = Math.max(...xs),
    t = Math.min(...ys),
    b = Math.max(...ys);
  const area =
    Math.abs(
      points
        .slice(1)
        .reduce((s, [x, y], i) => s + x * points[i][1] - y * points[i][0], 0),
    ) / 2;
  return {
    layer,
    color,
    l,
    r,
    t,
    b,
    w: r - l,
    h: b - t,
    center: [(r + l) / 2, (b + t) / 2],
    area,
    points,
  };
}
function inside([x, y], polygon) {
  let hit = false;
  for (let i = 1; i < polygon.length; i++) {
    const [a, b] = polygon[i - 1],
      [c, d] = polygon[i];
    if (b > y !== d > y && x < a + ((y - b) * (c - a)) / (d - b)) hit = !hit;
  }
  return hit;
}
// Infer containment, load-bearing surfaces and opposed parts around hubs.
// Names, filenames, absolute dimensions and paint colours carry no semantics.
export function understand(shapes) {
  const parts = shapes.map(describe).sort((a, b) => b.area - a.area);
  const shell = parts[0];
  const openings = parts
    .slice(1)
    .filter(
      (p) =>
        p.area > shell.area * 0.035 &&
        p.points.every((q) => inside(q, shell.points)),
    );
  const floor = parts
    .filter(
      (p) =>
        p.w > 2 * p.h &&
        p.center[1] > shell.b &&
        p.l < shell.center[0] &&
        p.r > shell.center[0],
    )
    .sort((a, b) => b.b - a.b)[0];
  const pivots = [];
  for (const hub of parts) {
    for (const [i, a] of parts.entries())
      for (const b of parts.slice(i + 1)) {
        if (
          [a, b].includes(hub) ||
          a.area < hub.area ||
          Math.abs(a.area / b.area - 1) > 0.13 ||
          Math.abs(a.w / b.w - 1) > 0.15 ||
          Math.abs(a.h / b.h - 1) > 0.15
        )
          continue;
        const midpoint = a.center.map((v, j) => (v + b.center[j]) / 2);
        const span = distance(a.center, b.center);
        if (
          span < Math.max(a.w, a.h) ||
          distance(hub.center, midpoint) > span * 0.08
        )
          continue;
        const axis = a.center.map((v, j) => (v - b.center[j]) / span);
        if (
          [a, b].some((p) => {
            const along = p.points.map(
              ([x, y]) =>
                (x - p.center[0]) * axis[0] + (y - p.center[1]) * axis[1],
            );
            const across = p.points.map(
              ([x, y]) =>
                (y - p.center[1]) * axis[0] - (x - p.center[0]) * axis[1],
            );
            return (
              Math.max(...along) - Math.min(...along) <
              1.65 * (Math.max(...across) - Math.min(...across))
            );
          })
        )
          continue;
        pivots.push({
          hub: hub.layer,
          center: hub.center,
          pair: [a.layer, b.layer],
          span,
          projection:
            Math.abs(axis[1]) < 0.12 && hub.w > 1.4 * hub.h ? "edge" : "face",
        });
      }
  }
  const compact = ({ points, ...p }) => p;
  return {
    shell: compact(shell),
    openings: openings.map(compact),
    floor: floor && compact(floor),
    pivots,
    parts: parts.map(compact),
  };
}
export function fromReference(brief) {
  return planDrawing(brief, contours(brief.svg, brief));
}
export function planDrawing(brief, shapes) {
  const model = understand(shapes);
  const { shell, openings, floor, pivots, parts } = model;
  if (brief.goal !== "fly" || !floor || !openings.length || !pivots.length)
    invalid(
      "Flight needs a support, an enclosed opening and a balanced moving assembly",
    );
  const port = openings[0];
  const role = (i) => "part-" + i;
  const deps = {},
    marks = [];
  for (const p of parts) {
    const pair = pivots.find((q) => q.pair.includes(p.layer)),
      hub = pivots.find((q) => q.hub === p.layer);
    const prior =
      p.layer === shell.layer
        ? []
        : hub
          ? hub.pair
          : pair
            ? [port.layer, floor.layer]
            : [shell.layer];
    deps[role(p.layer)] = prior.map(role);
    const say =
      p.layer === shell.layer
        ? "Follow the long curve around. Close it up."
        : p.layer === port.layer
          ? "A big window for me!"
          : openings.some((o) => o.layer === p.layer)
            ? "And a smaller window."
            : floor.layer === p.layer
              ? "A long flat step underneath."
              : hub
                ? "A dot in the middle."
                : pair
                  ? "A narrow oval."
                  : p.h > p.w * 1.5
                    ? "One short upright line."
                    : "Join these edges.";
    marks.push({
      ...shapes[p.layer],
      role: role(p.layer),
      say: shapes[p.layer].say ?? say,
      width: Math.min(10, Math.max(5, Math.min(p.w, p.h) * 0.23)),
    });
  }
  // When parts were constructed, close each assembly before moving on.
  if (shapes.every((s) => s.say)) {
    const fixed = parts.filter(
      (p) => !pivots.some((q) => q.hub === p.layer || q.pair.includes(p.layer)),
    );
    let previous = fixed.map((p) => role(p.layer));
    for (const pivot of pivots) {
      for (const layer of pivot.pair) deps[role(layer)] = previous;
      previous = [role(pivot.hub)];
    }
  }
  const { order, cost } = orderStrokes(marks, deps, [0, 350]);
  for (const pair of pivots) {
    const members = order.filter((s) => pair.pair.includes(s.layer));
    members[0].say = shapes[members[0].layer].say ?? "Draw a narrow oval.";
    members[1].say = "Match it on the other side.";
  }
  model.drawing = { penUp: cost, order: order.map((m) => m.layer) };
  return {
    id: brief.id,
    action: "fly",
    model,
    steps: order,
    pace: brief.pace ?? 1,
    pencilLength: brief.pencilLength ?? 641,
    boarding: {
      auto: true,
      say: brief.board ?? "Step up, hold on, and climb inside.",
    },
    question: brief.question ?? "Can we make this drawing fly?",
    paint: brief.paint ?? "Time to add some color.",
    payoff: brief.payoff ?? "Up we go! Can you spot the rainbow?",
    arrival: brief.arrival ?? "There it is, above the bay!",
    recap: brief.recap ?? "Follow the shapes again. Where shall we go next?",
    credit: brief.credit,
  };
}
