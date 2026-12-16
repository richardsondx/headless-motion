// Contact planning in local object coordinates. Inputs are flattened outlines,
// a rig's dimensions and ordered targets. No actor or prop names are known here.
import { anchor, pose, grasp, smooth } from "./contact.mjs";
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const round = (x) => +x.toFixed(3);
function fail(code, message, stats) {
  throw Object.assign(new Error(message), { code, stats });
}

// An exposed top edge of a closed contour can support both feet. Project
// obstacles intersecting the rider's vertical band onto the support axis.
export function planLanding(
  contours,
  { footHalf, bodyHalf, height, maxStep, margin = 6 },
) {
  const stats = { edges: 0, blocked: 0, tooFar: 0, feasible: 0 };
  let best;
  for (const [index, path] of contours.entries()) {
    if (path.length < 4 || dist(path[0], path.at(-1)) > 0.001) continue;
    const top = Math.min(...path.map((p) => p[1])),
      bottom = Math.max(...path.map((p) => p[1]));
    if (bottom - top < footHalf / 2) continue;
    for (let i = 1; i < path.length; i++) {
      const x0 = Math.min(path[i - 1][0], path[i][0]),
        x1 = Math.max(path[i - 1][0], path[i][0]);
      if (
        path[i - 1][1] !== top ||
        path[i][1] !== top ||
        x1 - x0 < 2 * (footHalf + margin)
      )
        continue;
      stats.edges++;
      const blocks = [];
      for (const other of contours) {
        if (other === path) continue;
        for (let j = 1; j < other.length; j++) {
          const [a, b] = other[j - 1],
            [c, d] = other[j];
          if (Math.min(b, d) >= top || Math.max(b, d) < top - height) continue;
          const x = (y) =>
            d === b ? a : a + (c - a) * clamp((y - b) / (d - b), 0, 1);
          const span = d === b ? [a, c] : [x(top - height), x(top)];
          blocks.push([Math.min(...span), Math.max(...span)]);
        }
        // Filled shapes can cover a space even when their sides miss it.
        if (
          dist(other[0], other.at(-1)) < 0.001 &&
          other.every((p) => p[1] < top && p[1] >= top - height)
        )
          blocks.push([
            Math.min(...other.map((p) => p[0])),
            Math.max(...other.map((p) => p[0])),
          ]);
      }
      for (let x = x0 + footHalf + margin; x <= x1 - footHalf - margin; x++) {
        if (x - x0 > maxStep) {
          stats.tooFar++;
          continue;
        }
        const clearance = Math.min(
          x - x0 - footHalf,
          x1 - x - footHalf,
          ...blocks.map(([a, b]) => Math.max(a - x, x - b) - bodyHalf),
        );
        if (clearance < margin) {
          stats.blocked++;
          continue;
        }
        stats.feasible++;
        const cost =
          (x - x0) * 0.25 - Math.min(clearance, bodyHalf / 2) - (x1 - x0) * 0.2;
        if (!best || cost < best.cost)
          best = {
            cost,
            contour: index,
            deck: [x0, top],
            stance: [x, top],
            width: x1 - x0,
            depth: bottom - top,
            clearance: round(clearance),
          };
      }
    }
  }
  if (!best)
    fail(
      "NO_LANDING",
      "No reachable top edge has enough foot and body clearance",
      stats,
    );
  return { ...best, stats };
}

// Intersect opposite parallel edges to find cylindrical grip bands along
// the local X axis. Exclude tapered tips, end caps and the width of the paw.
export function gripBands(outline, { halfHand, maxDiameter }) {
  const rails = [];
  for (let i = 1; i < outline.length; i++) {
    const [x, y] = outline[i - 1],
      [u, v] = outline[i];
    if (y === v && Math.abs(x - u) >= 2 * halfHand)
      rails.push([Math.min(x, u), Math.max(x, u), y]);
  }
  const bands = [];
  for (const [a, b, y] of rails)
    for (const [c, d, v] of rails) {
      const start = Math.max(a, c) + halfHand,
        end = Math.min(b, d) - halfHand;
      if (y < v && v - y <= maxDiameter && start <= end)
        bands.push({ start, end, y: (y + v) / 2 });
    }
  return bands;
}

export function planReach({ outline, tips, rig, offsets }) {
  const { base, shoulder, lengths, lean, halfHand, maxDiameter } = rig;
  const bands = gripBands(outline, { halfHand, maxDiameter });
  const stats = { tested: 0, outOfRange: 0, discontinuous: 0, feasible: 0 };
  if (!bands.length) fail("NO_GRIP", "No parallel shaft fits the hand", stats);
  if (!tips.length) throw Error("Empty target sequence");
  const total = lengths[0] + lengths[1];
  let best;
  const guide =
    rig.shift &&
    tips.map((_, i) =>
      [0, 1].map((axis) => {
        let value = 0,
          weight = 0;
        for (let k = -4; k <= 8; k++) {
          const w = 7 - Math.abs(k - 2);
          value += w * tips[clamp(i + k, 0, tips.length - 1)][axis];
          weight += w;
        }
        return value / weight;
      }),
    );
  // Rank a single stable grip for the whole take. Search both endpoints
  // and a regular interior grid, in a fixed order for deterministic ties.
  for (const band of bands) {
    const divisions = Math.max(1, Math.ceil((band.end - band.start) / 12));
    for (let j = 0; j <= divisions; j++)
      for (const offset of offsets) {
        const grip = [
          band.start + ((band.end - band.start) * j) / divisions,
          band.y,
        ];
        const origin = [base[0] + offset, rig.groundY ?? base[1]];
        const neutral = anchor(
          pose(...origin, 0, rig.scale ?? 1, base),
          shoulder,
        );
        let cost = 0,
          peak = 0,
          prev,
          broken = false;
        const poses = [];
        stats.tested++;
        // Begin a weight transfer just ahead of the hand. The pen remains
        // an exact hard constraint, only the posture signal is filtered.
        for (const [index, tip] of tips.entries()) {
          const target = rig.shift ? guide[index] : tip;
          const extension = (dist(target, neutral) - grip[0]) / total;
          const angle =
            lean[0] + (lean[1] - lean[0]) * smooth((extension - 0.05) / 1.05);
          const body = pose(
              origin[0] + (rig.shift ?? 0) * (2 * smooth(extension) - 1),
              origin[1],
              angle,
              rig.scale ?? 1,
              base,
            ),
            joint = anchor(body, shoulder);
          const range = dist(tip, joint);
          const direction =
            (Math.atan2(tip[1] - joint[1], tip[0] - joint[0]) * 180) / Math.PI;
          const rotation =
            direction + 180 - (13 - 11 * smooth((range - grip[0]) / total));
          const wrist = anchor(pose(...tip, rotation), grip);
          const r = dist(joint, wrist) / total;
          if (
            r > 0.992 ||
            r < Math.max(0.15, Math.abs(lengths[0] - lengths[1]) / total) ||
            wrist[0] <= joint[0]
          ) {
            stats.outOfRange++;
            broken = true;
            break;
          }
          const arm = grasp({ shoulder: joint, tip, rotation, grip, lengths });
          const speed = prev ? dist(prev.elbow, arm.elbow) / total : 0;
          if (speed > 0.22) {
            stats.discontinuous++;
            broken = true;
            break;
          }
          cost += (r - 0.64) ** 2 + 0.03 * (angle / 20) ** 2 + speed ** 2;
          peak = Math.max(peak, r);
          poses.push({ body, ...arm });
          prev = arm;
        }
        if (broken) continue;
        stats.feasible++;
        cost = cost / tips.length + 0.02 * (offset / total) ** 2;
        if (!best || cost < best.cost)
          best = { cost, poses, grip, offset, peak };
      }
  }
  if (!best)
    fail(
      "NO_REACH",
      "No fixed grip and stance reaches every target smoothly",
      stats,
    );
  return {
    poses: best.poses,
    report: {
      bands,
      grip: best.grip,
      baseOffset: best.offset,
      maxExtension: round(best.peak),
      cost: round(best.cost),
      stats,
    },
  };
}
