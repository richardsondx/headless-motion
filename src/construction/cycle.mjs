import {
  distance,
  add,
  polar,
  triangulate,
  traceLinks,
  orderStrokes,
  circle,
} from "./mechanism.mjs";

// Search in rider units with ground at y=0 and the rear axle on x=0.
// The drawing pad and stage are projections of this solution.
export function fitCycle({
  leg,
  arm,
  foot,
  hand,
  hipRise,
  shoulders,
  clearance,
  terrain,
}) {
  if (
    ![leg, arm, foot, hand, hipRise, clearance].every(
      (v) => Number.isFinite(v) && v > 0,
    ) ||
    !Number.isFinite(terrain) ||
    terrain < 0 ||
    terrain > 1
  )
    throw Error("Invalid rider or terrain");
  const range = (lo, hi, count) =>
    Array.from({ length: count }, (_, i) => lo + ((hi - lo) * i) / (count - 1));
  const stats = { tested: 0, clearance: 0, leg: 0, arm: 0, feasible: 0 };
  let best;
  // Enclose the complete ankle orbit analytically. Its farthest reach
  // equals centre distance plus crank radius, including between samples.
  for (const radius of range(leg * 0.39, leg * 0.7, 9))
    for (const crank of range(leg * 0.15, leg * 0.26, 6))
      for (const drop of range(-clearance, clearance, 3))
        for (const setback of range(foot * 0.25, foot * 1.45, 7))
          for (const rise of range(leg * 0.48, leg * 0.88, 11)) {
            stats.tested++;
            const axle = [0, -radius],
              bb = [radius + foot + crank + clearance, -radius + drop];
            const saddle = add(bb, [-setback, -rise]),
              hip = add(saddle, [0, -hipRise]);
            const ankleCenter = add(bb, [0, -foot * 0.45]);
            const far = distance(hip, ankleCenter) + crank,
              near = distance(hip, ankleCenter) - crank;
            if (far > leg * 0.98 || near < leg * 0.25) {
              stats.leg++;
              continue;
            }
            if (
              -bb[1] - crank < clearance ||
              distance(axle, saddle) < radius + foot ||
              -saddle[1] > leg + hand * 3
            ) {
              stats.clearance++;
              continue;
            }
            // Choose a fork and bar from the overlap of both arms' reach envelopes.
            let steering;
            for (const span of range(arm * 0.58, arm * 1.12, 10))
              for (const lift of range(-hand, hand * 2, 5)) {
                const bar = add(hip, [span, shoulders[0][1] + lift]);
                const reaches = shoulders.map((p, i) =>
                  distance(add(hip, p), add(bar, [i ? hand : -hand, 0])),
                );
                if (
                  Math.max(...reaches) > arm * 0.94 ||
                  Math.min(...reaches) < arm * 0.26
                )
                  continue;
                // Leave reach for approaching the bars with both soles on the road.
                const standing = [saddle[0], -leg * 0.9 - foot * 0.45];
                if (
                  shoulders.some(
                    (p, i) =>
                      distance(
                        add(standing, p),
                        add(bar, [i ? hand : -hand, 0]),
                      ) >
                      arm * 0.93,
                  )
                )
                  continue;
                const front = [
                  bb[0] + radius + crank + foot + clearance,
                  -radius,
                ];
                const head = [bar[0] + hand, front[1] - radius - clearance];
                if (
                  head[1] < bar[1] + hand ||
                  head[0] <= bb[0] ||
                  head[0] >= front[0] ||
                  front[0] - head[0] > radius
                )
                  continue;
                const cost =
                  reaches.reduce((s, r) => s + (r / arm - 0.68) ** 2, 0) +
                  ((front[0] - head[0]) / radius - 0.45) ** 2 +
                  (lift / arm) ** 2;
                if (!steering || cost < steering.cost)
                  steering = { cost, front, head, bar };
              }
            if (!steering) {
              stats.arm++;
              continue;
            }
            stats.feasible++;
            const cost =
              steering.cost +
              8 * (far / leg - 0.935) ** 2 +
              6 * (crank / leg - 0.21) ** 2 +
              9 * (radius / leg - (0.46 + 0.15 * terrain)) ** 2 +
              (setback / foot - 0.85) ** 2 +
              (drop / leg) ** 2;
            if (best && best.cost <= cost) continue;
            const { bar, front, head } = steering;
            const collar = add(saddle, [0, hand]);
            const points = {
              rear: axle,
              front,
              bb,
              collar,
              head,
              saddle,
              bar,
              hip,
            };
            const links = triangulate(points, ["rear", "bb", "collar", "head"]);
            best = { points, links, radius, crank, cost, far, near };
          }
  if (!best)
    throw Object.assign(
      Error("No cycle fits the rider through an entire pedal turn"),
      { code: "NO_FIT", stats },
    );
  return { ...best, stats };
}

export function constructCycle({
  leg = 412,
  terrain = 0.48,
  gear = 1.75,
} = {}) {
  if (
    !Number.isFinite(leg) ||
    leg < 360 ||
    leg > 480 ||
    !Number.isFinite(gear) ||
    gear < 1 ||
    gear > 3
  )
    throw Error("Expected leg 360–480 and gear 1–3");
  const rig = {
    leg,
    terrain,
    arm: 372,
    foot: 85,
    hand: 48,
    clearance: 31,
    hipRise: 50,
    shoulders: [
      [30, -142],
      [145, -142],
    ],
  };
  const fit = fitCycle(rig),
    { points: p, radius, crank, links } = fit;
  const grip = [add(p.bar, [-rig.hand, 0]), add(p.bar, [rig.hand, 0])];
  const phase = -Math.PI / 3;
  const outlineWidth = p.front[0] + 2 * radius;
  const top = Math.min(
    -2 * radius,
    p.bar[1] - rig.hand,
    p.saddle[1] - rig.hand,
  );
  const scale = Math.min(714 / outlineWidth, 540 / -top);
  const offset = [400 - (p.front[0] * scale) / 2, 350 - (top * scale) / 2];
  const project = ([x, y]) => add(offset, [x * scale, y * scale]);
  const points = Object.fromEntries(
    Object.entries(p).map(([k, v]) => [k, project(v)]),
  );
  const solved = {
    ...fit,
    rig,
    scale,
    offset,
    gear,
    phase,
    grip: grip.map(project),
    points,
    padRadius: radius * scale,
    padCrank: crank * scale,
  };
  const construction = [];
  function stroke(role, say, path, width, color) {
    construction.push({
      role,
      say,
      width,
      colorInk: color,
      path: path.map((segment) =>
        segment.map((v, i) => v * scale + offset[i % 2]),
      ),
    });
  }
  const teal = "#19b5ad",
    red = "#ff6449",
    gold = "#ffbf31";
  for (const [i, id] of ["rear", "front"].entries())
    stroke(
      id,
      i
        ? "A matching circle for the front wheel."
        : "Let's start with a big round wheel.",
      circle(p[id], radius),
      32,
      teal,
    );
  const framePath = traceLinks(links);
  stroke(
    "frame",
    "Join the dots. Can you see two triangles?",
    framePath.map((id) => p[id]),
    29,
    red,
  );
  stroke(
    "fork",
    "From the front wheel, draw up to the handlebars.",
    [p.front, p.head, p.bar, grip[1], grip[0]],
    27,
    teal,
  );
  stroke(
    "post",
    "A little line holds up the seat.",
    [p.collar, p.saddle],
    24,
    teal,
  );
  stroke(
    "seat",
    "Give me a nice wide saddle.",
    [add(p.saddle, [-rig.foot, 0]), add(p.saddle, [rig.foot, 0])],
    43,
    gold,
  );
  stroke(
    "chainring",
    "A small circle goes where the pedals turn.",
    circle(p.bb, crank * 0.54),
    19,
    gold,
  );
  stroke(
    "crank",
    "And a pedal on each end. Ready?",
    [polar(p.bb, crank, phase + Math.PI), polar(p.bb, crank, phase)],
    23,
    teal,
  );
  const requires = {
    front: ["rear"],
    frame: ["rear", "front"],
    post: ["frame"],
    seat: ["post"],
    fork: ["frame"],
    chainring: ["frame"],
    crank: ["chainring", "seat", "fork"],
  };
  const { cost, order } = orderStrokes(construction, requires, [0, 350]);
  solved.drawing = { requires, order: order.map((s) => s.role), penUp: cost };
  return { solved, construction: order };
}
