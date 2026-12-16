import { pose, anchor, mix, smooth } from "../motion/contact.mjs";
import { bones, chain, marker, hip, sockets, ink } from "./anatomy.mjs";
import { measure } from "./geometry.mjs";
import { skyway } from "./skyway.mjs";
const ramp = (t, a, b) => smooth((t - a) / (b - a));
const blend = (a, b, t) => a.map((v, i) => mix(v, b[i], t));
const plus = ([x, y], u, v) => [x + u, y + v];
// Work in the object's own coordinate system. Choose a scale that leaves
// room for ears and hat. Keep the pelvis and sockets in these units.
export function planEntry({ openings, floor, shell }) {
  for (const port of openings) {
    const u = Math.min(port.w / 716, port.h / 740);
    const x = port.center[0],
      seat = [x, port.b - 18 * u];
    const stepX = Math.max(
      floor.l + 110 * u,
      Math.min(floor.r - 110 * u, x - 122 * u),
    );
    const stairs = [
      [stepX - 122 * u, floor.b],
      [stepX, floor.t],
      [x, seat[1] + 348 * u],
    ];
    const roots = stairs.map(([x, y]) => [x, y - 348 * u]);
    const rails = roots
      .slice(1)
      .map((p, j) => plus(blend(roots[j], p, 0.5), 0, -112 * u));
    if (
      u <= 0 ||
      floor.r - floor.l < 220 * u ||
      Math.abs(stepX - x) > 180 * u ||
      stairs[2][1] > shell.b ||
      stairs
        .slice(1)
        .some((p, i) => p[1] >= stairs[i][1] || stairs[i][1] - p[1] > 340 * u)
    )
      continue;
    return { port, unit: u, seat, stairs, roots, rails };
  }
  throw Object.assign(Error("Step or opening out of reach"), {
    code: "NO_ENTRY",
  });
}
// Cut a foreground lip from the observed silhouette, preserving its curvature.
function below(points, y) {
  const out = [];
  for (let i = 1; i < points.length; i++) {
    const [a, b] = points[i - 1],
      [c, d] = points[i];
    if (b >= y !== d >= y) out.push([mix(a, c, (y - b) / (d - b)), y]);
    if (d >= y) out.push([c, d]);
  }
  return "M" + out.join(" L") + "Z";
}
export function travelInside(api) {
  const {
    scene,
    node,
    add,
    track,
    bind,
    hide,
    steps,
    model,
    leg: legLength,
    poses,
    idle,
    board,
    act,
    recap,
    pad,
  } = api;
  const start = board.start,
    go = act.start,
    end = recap.start,
    total = scene.meta.duration;
  const { floor, shell, pivots } = model;
  const entry = planEntry(model),
    { unit: u, seat, stairs, roots, port, rails } = entry;
  const keys = (fn) =>
    Array.from({ length: end - start }, (_, i) => [i + start, fn(i + start)]);
  const view = (f) => {
    if (f < start || f >= end) return pad;
    const t = f - go,
      lift = ramp(t, 31, 100),
      cruise = ramp(t, 65, act.end - go);
    return pose(
      890 + 170 * cruise + lift * 46 * Math.sin(t * 0.029),
      948 -
        (floor.b - 350) * 1.52 -
        75 * lift +
        lift * 35 * Math.sin(t * 0.058),
      lift * (3 + 3 * Math.sin(t * 0.039) - 5 * cruise),
      1.52 - 0.34 * lift,
      pad.pivot,
    );
  };
  bind("drawing", 0, total, view);
  const part = (id, d, fill, w, z, parent = "drawing", color = ink) => {
    const n = add(id, d, fill, w, z, parent, color);
    hide(id, start, end);
    return n;
  };
  // Preserve painter's order independently from the selected pen order.
  steps.forEach(({ layer }, i) => {
    const z = 45 + 2 * layer;
    node("ink-" + i).z = z + 1;
    node("paint-" + i).z = z;
  });
  for (const p of pivots) {
    for (const layer of p.pair) {
      const i = steps.findIndex((s) => s.layer === layer);
      for (const id of ["paint-" + i, "ink-" + i]) {
        const n = node(id);
        n.transform = { anchorX: p.center[0], anchorY: p.center[1] };
        const edge = p.projection === "edge";
        const speed =
          0.39 *
          Math.sqrt(pivots.reduce((v, b) => Math.max(v, b.span), 0) / p.span);
        const samples = keys((f) => {
          const t = Math.max(0, f - go),
            phase = speed * (t <= 40 ? (t * t) / 80 : t - 20);
          return edge
            ? Math.max(0.045, Math.abs(Math.cos(phase)))
            : (phase * 180) / Math.PI;
        });
        track(id, edge ? "scaleX" : "rotation", [
          [0, edge ? 1 : 0],
          ...samples,
          [end, edge ? 1 : 0],
        ]);
      }
    }
  }
  if (model.finish) {
    // Glints and trim follow measured openings and lower-panel clearance.
    for (const window of model.openings) {
      const w = window.w,
        h = window.h;
      const d = `M${window.l + w * 0.17} ${window.t + h * 0.37} l${w * 0.25} ${-h * 0.24} M${window.l + w * 0.21} ${window.t + h * 0.48} l${w * 0.12} ${-h * 0.114}`;
      part("shine-" + window.layer, d, "none", 5, 76, "drawing", "#ceffff");
    }
    const [x] = shell.center,
      y = (port.b + shell.b) / 2 - 4;
    const r = Math.min((shell.b - port.b) * 0.27, 23);
    const stripe = part(
      "trim",
      `M${x - shell.w * 0.33} ${y}h${shell.w * 0.66}`,
      "none",
      r * 0.7,
      177,
      "drawing",
      "#ffca40",
    );
    const badge = Array.from({ length: 10 }, (_, j) => {
      const a = (j * Math.PI) / 5 - Math.PI / 2;
      return [
        x + Math.cos(a) * r * (j % 2 ? 0.49 : 1),
        y + Math.sin(a) * r * (j % 2 ? 0.49 : 1),
      ];
    });
    part("insignia", "M" + badge.join(" L") + "Z", "#fff5cb", 3, 178);
    for (const id of [stripe.id, "insignia"])
      track(id, "opacity", [
        [start, 0],
        [start + 96, 0],
        [start + 109, 1],
      ]);
  }
  const shellPath = steps.find((s) => s.layer === shell.layer).path;
  const lip = part(
    "sill",
    below(measure(shellPath).points, port.b),
    shell.color,
    9,
    176,
  );
  const seated = start + 101;
  track(lip.id, "opacity", [
    [start, 0],
    [seated - 13, 0],
    [seated, 1],
  ]);
  const controls = [-1, 1].map((dir) => plus(seat, dir * 267 * u, -68 * u));
  // Keep controls behind the entry until the foreground lip rises.
  for (const [i, v] of controls.entries()) {
    const stick = part(
      "stick-" + i,
      "M" + plus(v, 0, 114 * u) + " L" + v,
      "none",
      8,
      177,
    );
    track(stick.id, "opacity", [
      [start, 0],
      [seated - 13, 0],
      [seated, 1],
    ]);
  }
  for (const [j, r] of rails.entries()) {
    const n = part(
      "rail-" + j,
      "M" + plus(r, -334 * u, 0) + " h" + 668 * u,
      "none",
      9,
      104,
    );
    track(n.id, "opacity", [
      [start, 1],
      [seated - 13, 1],
      [seated, 0],
    ]);
  }
  const at = (f, k) => ramp(f - start, k, k + 18);
  function root(f) {
    const t = f - start;
    if (t < 52) return blend(roots[0], roots[1], at(f, 26));
    return blend(roots[1], roots[2], at(f, 76));
  }
  function body(f) {
    if (f < start) return poses[f].body;
    if (f >= end) return idle;
    const frame = view(f);
    return pose(
      ...anchor(frame, root(f)),
      frame.rotation,
      u * frame.scale,
      hip,
    );
  }
  bind("pip", 0, total, body);
  const contacts = (board.contacts = {});
  for (const i of [0, 1]) {
    const dir = i ? 1 : -1;
    const feet = stairs.map((q) => plus(q, dir * 92 * u, 0));
    const holds = rails.map((q) => plus(q, dir * 317 * u, 0));
    const arm = "pilot-arm-" + i,
      leg = "pilot-leg-" + i;
    const stride = i ? 9 : 26;
    for (const j of [0, 1]) {
      const lift = start + stride + j * 50;
      contacts["step-" + j + "-" + i] = {
        lift,
        land: lift + 18,
        target: feet[j + 1],
        foot: i,
      };
    }
    function foot(f) {
      const t = f - start,
        j = t < 54 ? 0 : 1,
        q = at(f, stride + 50 * j);
      return plus(
        blend(feet[j], feet[j + 1], q),
        0,
        -36 * u * Math.sin(q * Math.PI),
      );
    }
    function hand(f) {
      const t = f - start;
      const initial = plus(roots[0], dir * 295 * u, 95 * u);
      if (t < 46) return blend(initial, holds[0], ramp(t, i * 3, 12 + i * 3));
      if (t < 94)
        return blend(holds[0], holds[1], ramp(t, 46 + i * 4, 60 + i * 4));
      return blend(holds[1], controls[i], ramp(t, 94 + i * 3, 107 + i * 3));
    }
    const solve = (f, isArm) => {
      const a = anchor(body(f), isArm ? sockets[i] : hip);
      const b = anchor(view(f), isArm ? hand(f) : plus(foot(f), 0, -38.25 * u));
      return chain(
        a,
        b,
        isArm ? 372 : legLength,
        isArm ? dir : -dir,
        body(f).scale,
      );
    };
    bones(api, arm, start, end, (f) => solve(f, true), 372, 174, true);
    bones(api, leg, start, end, (f) => solve(f, false), legLength, 120, false);
    const target = (f, fn) =>
      pose(...anchor(view(f), fn(f)), view(f).rotation, body(f).scale);
    marker(
      api,
      "pilot-hand-" + i,
      start,
      end,
      (f) => target(f, hand),
      177,
      true,
    );
    marker(
      api,
      "pilot-foot-" + i,
      start,
      end,
      (f) => target(f, foot),
      124,
      false,
    );
  }
  for (const x of [196, 388])
    track("eye-" + x, "y", [
      ...poses.flatMap((p, f) =>
        f % 3 === 0 && f < start - 1
          ? [
              [
                f,
                Math.max(
                  -10,
                  Math.min(
                    11,
                    (poses[Math.min(start - 1, f + 4)].tool.y - 452) / 19,
                  ),
                ),
              ],
            ]
          : [],
      ),
      [start - 1, 0],
      [start, 12],
      [seated, 0],
      [go + 72, -12],
      [act.end, 8],
      [end, 0],
    ]);
  skyway({ ...api, part, keys, start, go, end, view });
  return { ...entry, legLength, seated, controls, grab: start + 110, contacts };
}
