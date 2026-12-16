// A small assembly grammar. It consumes relations, never a subject name,
// part labels, source path data or model-generated coordinates.
import { circle } from "./mechanism.mjs";
import { planDrawing } from "./observe.mjs";
import { planEntry } from "../lesson/travel.mjs";
const red = "#fa5648",
  gold = "#ffca40",
  navy = "#315981",
  glass = "#69d7ed";
function rounded(x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  const l = x - w / 2,
    t = y - h / 2,
    b = y + h / 2,
    a = x + w / 2;
  return [
    [l + r, t],
    [a - r, t],
    [a, t, a, t + r],
    [a, b - r],
    [a, b, a - r, b],
    [l + r, b],
    [l, b, l, b - r],
    [l, t + r],
    [l, t, l + r, t],
  ];
}
function mapCurve(path, fn) {
  return path.map((seg) =>
    seg.flatMap((v, i) => (i % 2 ? [] : fn(v, seg[i + 1]))),
  );
}
function assemble(c, aspect, glassRatio, reach) {
  const h = 280,
    w = h * aspect,
    shapes = [];
  function add(path, color, say) {
    shapes.push({ layer: shapes.length, path, color, say });
  }
  const axis = c.cabin === "front" ? 1 : c.cabin === "rear" ? -1 : 0;
  const mounts = {
    roof: [0, -h * 0.76],
    nose: [w * 0.67, -h * 0.07],
    "rear tip": [-w * reach, -h * 0.31],
    underside: [0, h * 0.62],
  };
  // Bridge outboard attachments back to the shell with a tapered spar.
  for (const part of c.spinning) {
    const [x, y] = mounts[part.mount];
    if (x) {
      const k = Math.sign(x),
        root = k * w * 0.23;
      add(
        [
          [root, -h * 0.33],
          [x, y - 14],
          [x, y + 14],
          [root, h * 0.11],
          [root, -h * 0.33],
        ],
        red,
        "Join the ends with a long triangle.",
      );
    } else
      add(
        rounded(0, y * 0.75, 24, Math.abs(y) * 0.59, 7),
        navy,
        "A short post.",
      );
  }
  for (const e of c.extensions) {
    const angle = {
      up: -Math.PI / 2,
      down: Math.PI / 2,
      rear: Math.PI,
      front: 0,
    }[e.direction];
    const span = (e.length === "long" ? 1.12 : 0.7) * w;
    const tip = e.shape === "bar" ? 32 : 8;
    add(
      mapCurve(
        [
          [0, -44],
          [span, -tip],
          [span, tip],
          [0, 44],
          [0, -44],
        ],
        (x, y) => [
          x * Math.cos(angle) - y * Math.sin(angle),
          x * Math.sin(angle) + y * Math.cos(angle),
        ],
      ),
      gold,
      "Add a narrow shape sticking out.",
    );
  }
  const baseY = h * 0.68;
  for (const dir of [-1, 1])
    add(
      rounded(dir * w * 0.27, h * 0.52, 23, h * 0.31, 7),
      navy,
      "A little upright line.",
    );
  add(
    rounded(0, baseY, w * 1.08, h * 0.115, 17),
    navy,
    "A long step to stand on.",
  );
  const r = c.body === "boxy" ? 0.2 : c.body === "round" ? 0.49 : 0.39;
  add(
    rounded(0, 0, w, h, r * h),
    red,
    "Start with a big, soft, rounded shape.",
  );
  const winH = h * glassRatio;
  add(
    rounded(axis * w * 0.15, -h * 0.083, w * 0.51, winH, h * 0.164),
    glass,
    "Leave a big window so I can see!",
  );
  if (axis)
    add(
      rounded(-axis * w * 0.27, -h * 0.065, w * 0.174, winH * 0.84, 29),
      glass,
      "A little window.",
    );
  for (const part of c.spinning) {
    const [x, y] = mounts[part.mount],
      edge = part.view === "edge",
      a = edge ? 0 : -0.83;
    const span = w * (part.size === "large" ? 0.81 : 0.188),
      thick = Math.min(21, span * 0.25);
    const orient = (x0, y0) => [
      x + x0 * Math.cos(a) - y0 * Math.sin(a),
      y + x0 * Math.sin(a) + y0 * Math.cos(a),
    ];
    for (const dir of [-1, 1])
      add(
        mapCurve(rounded((dir * span) / 2, 0, span, thick, thick / 2), orient),
        gold,
        "One blade.",
      );
    add(
      edge ? rounded(x, y, 46, 25, 12) : circle([x, y], 14),
      navy,
      "Join them with a button.",
    );
  }
  const coords = shapes.flatMap((s) => s.path.flat()),
    extent = [0, 1].map((axis) => {
      const list = coords.filter((v, i) => i % 2 === axis);
      return [Math.min(...list), Math.max(...list)];
    });
  const [[l, t], [b, d]] = extent,
    scale = Math.min(690 / (t - l), 526 / (d - b));
  for (const s of shapes)
    s.path = mapCurve(s.path, (x, y) =>
      [400 + (x - (t + l) / 2) * scale, 350 + (y - (d + b) / 2) * scale].map(
        (v) => +v.toFixed(3),
      ),
    );
  return shapes;
}
export function invent(source) {
  const c = source.concept;
  if (
    c.action !== "fly" ||
    c.cabin === "none" ||
    !["feet", "runners"].includes(c.support) ||
    !c.spinning.length ||
    c.spinning.some((p) => p.mount === "underside") ||
    new Set(c.spinning.map((p) => p.mount)).size !== c.spinning.length
  )
    throw Object.assign(
      Error("No supported layout for these motion and mounting requirements"),
      { code: "NO_LAYOUT" },
    );
  const brief = {
    id: "pip-invents-" + source.name.toLowerCase().replace(/ +/g, "-"),
    goal: c.action,
    pace: 1.24,
    question: "Could we draw a " + source.name + " and fly up to the clouds?",
    paint: "Red for the body. Sky blue windows. Now the golden blades!",
    board: "Step up, grab the rail, and in we go.",
    payoff:
      "Watch them turn. Faster, faster! We're flying! Can you find a rainbow?",
    arrival: "There it is! Look at all those colors.",
    recap: "Let's draw it again. What would you like to invent next?",
  };
  let winner;
  const stats = { tried: 0, feasible: 0 };
  for (const aspect of [1.24, 1.39, 1.54])
    for (const ratio of [0.52, 0.56, 0.6])
      for (const span of [1.05, 1.18, 1.31]) {
        stats.tried++;
        const shapes = assemble(c, aspect, ratio, span);
        if (shapes.length > 14) continue;
        try {
          const recipe = planDrawing(brief, shapes);
          if (recipe.model.pivots.length !== c.spinning.length) continue;
          const entry = planEntry(recipe.model);
          const cost =
            Math.abs(aspect - (c.body === "streamlined" ? 1.54 : 1.39)) +
            Math.abs(span - 1.18) +
            Math.abs(ratio - 0.56) -
            entry.unit * 0.5 +
            recipe.model.drawing.penUp * 0.00004;
          stats.feasible++;
          if (!winner || cost < winner.cost)
            winner = { recipe, cost, aspect, ratio, span };
        } catch (e) {
          if (!["NO_ENTRY", "NO_EVIDENCE"].includes(e.code)) throw e;
        }
      }
  if (!winner)
    throw Object.assign(
      Error("No accessible assembly survived the fit search"),
      { code: "NO_LAYOUT", stats },
    );
  const { recipe, ...fit } = winner;
  recipe.model.finish = true;
  return { ...recipe, invention: { ...source, fit, stats } };
}
