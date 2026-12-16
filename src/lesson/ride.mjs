import { skin } from "../motion/contour.mjs";
import { paw, toes, shoe, sneaker } from "./anatomy.mjs";
import { anchor, pose, mix, smooth } from "../motion/contact.mjs";
import {
  add as plus,
  distance,
  polar,
  joint,
  rolling,
} from "../construction/mechanism.mjs";
import { meadow } from "./meadow.mjs";

const ink = "#342b43",
  fur = "#bc6844",
  tau = 2 * Math.PI;
const ramp = (f, a, b) => smooth((f - a) / (b - a));
const blend = (a, b, t) => a.map((v, i) => mix(v, b[i], t));
const degrees = (r) => (r * 360) / tau;
const disk = (r) =>
  `M${-r} 0 a${r} ${r} 0 1 0 ${2 * r} 0 a${r} ${r} 0 1 0 ${-2 * r} 0`;

// The pad is the common coordinate system. Wheels, frame, bars, seat
// and crank stay the very same strokes from the drawing through the cut.
export function rideCycle({
  scene,
  steps,
  track,
  add,
  bind,
  hide,
  node,
  board,
  act,
  recap,
  machine: m,
  pad,
  base,
  idle,
  reach,
  poses,
}) {
  const start = board.start,
    go = act.start,
    stop = act.end + 19,
    end = recap.start,
    total = scene.meta.duration;
  const { points: p, rig, scale, gear, phase, padCrank, padRadius } = m;
  const index = (role) => steps.findIndex((s) => s.role === role);
  const road = 953,
    outer = padRadius + steps[index("rear")].width / 2;
  const hipLocal = [350, 865],
    seatLocal = [350, 915];
  const unit = Math.min(
    870 / (seatLocal[1] - 161 + (p.rear[1] + outer - p.saddle[1]) / scale),
    (1010 * scale) / (p.front[0] - p.rear[0] + 2 * outer),
  );
  const zoom = unit / scale;
  const radius = outer * zoom;
  const duration = stop - go;
  const travel = Math.round(duration / 34) * tau * gear * radius;
  // Integrate a trapezoid speed profile with ease-in and coast-down.
  function roadAt(f) {
    const t = Math.max(0, Math.min(1, (f - go) / duration)),
      k = 0.17;
    const u =
      t < k
        ? (t * t) / (2 * k)
        : t > 1 - k
          ? 1 - k - (1 - t) ** 2 / (2 * k)
          : t - k / 2;
    return (u * travel) / (1 - k);
  }
  const ride = (f) => f >= start && f < end;
  const distanceKeys = (fn) =>
    Array.from({ length: end - start }, (_, i) => [i + start, fn(i + start)]);
  const centre = (f) =>
    704 + (308 * roadAt(f)) / travel - 230 * ramp(f, act.end - 36, stop);
  const frame = (f) =>
    pose(centre(f), road - radius, 0, zoom, [400, p.rear[1]]);
  const groundShift = (f) => roadAt(f) - (centre(f) - centre(go));
  const angles = (f) => rolling(roadAt(f), radius, gear, phase);
  bind("drawing", 0, total, (f) =>
    ride(f) ? pose(...anchor(frame(f), pad.pivot), 0, zoom, pad.pivot) : pad,
  );
  const pedal = (f, i) =>
    anchor(frame(f), polar(p.bb, padCrank, angles(f).crank + i * Math.PI));
  const grip = (f, i) => anchor(frame(f), m.grip[i]);
  const contacts = (board.contacts = {
    near: { lift: start + 25, land: start + 48 },
    far: { lift: start + 48, land: start + 77 },
  });
  const seated = start + 79,
    grab = start + 24;
  let approach, lean;
  function body(f) {
    if (f < start) return poses[f].body;
    if (f >= end) return idle;
    const a = angles(f);
    const forward = ramp(f, start, start + 32),
      push = ramp(f, start + 47, seated);
    const seat = anchor(frame(f), p.saddle);
    const startY =
      road - (rig.leg * 0.9 + rig.foot * 0.45 - rig.hipRise) * unit;
    const y =
      mix(startY, seat[1], push) +
      unit * 22 * Math.sin(Math.PI * ramp(f, start + 25, start + 47));
    const tilt =
      lean * forward -
      (lean - 4) * push +
      3 *
        Math.sin(a.crank * 2) *
        ramp(f, go, go + 24) *
        (1 - ramp(f, stop - 25, stop));
    const root = pose(
      seat[0] - (1 - forward) * approach * unit,
      y,
      tilt,
      unit,
      seatLocal,
    );
    return pose(...anchor(root, base), tilt, unit, base);
  }
  function foot(f, i) {
    const timing = i ? contacts.near : contacts.far;
    const ground = [
      anchor(frame(f), p.hip)[0] + unit * rig.foot * (i ? -1.65 : -0.02),
      road,
    ];
    const t = ramp(f, timing.lift, timing.land);
    const q = blend(ground, pedal(f, i), t);
    q[1] -= Math.sin(t * Math.PI) * unit * rig.foot * 0.6;
    return q;
  }
  function hand(f, i) {
    const shoulder = anchor(body(f), plus(hipLocal, rig.shoulders[i]));
    const idle = plus(shoulder, [unit * rig.arm * 0.37, unit * rig.arm * 0.49]);
    return blend(idle, grip(f, i), ramp(f, start + 3, grab));
  }
  // Search for the longest readable step-in which leaves both hands
  // and both feet reachable through the weight transfer.
  let attempts = 0,
    valid = false;
  search: for (const steps of [2, 1.75, 1.5, 1.25, 1, 0.75, 0.5]) {
    for (lean of [10, 16, 22, 28]) {
      approach = steps * rig.foot;
      attempts++;
      valid = true;
      for (let f = start; f <= seated && valid; f++) {
        const root = body(f);
        for (const i of [0, 1]) {
          const shoulder = anchor(root, plus(hipLocal, rig.shoulders[i]));
          const ankle = plus(foot(f, i), [0, -rig.foot * 0.45 * unit]);
          if (
            distance(anchor(root, hipLocal), ankle) > unit * rig.leg * 0.995 ||
            distance(shoulder, hand(f, i)) > unit * rig.arm * 0.995
          )
            valid = false;
        }
      }
      if (valid) break search;
    }
  }
  if (!valid)
    throw Object.assign(Error("No reachable mount for these contact targets"), {
      code: "NO_MOUNT",
    });
  bind("pip", 0, total, body);
  const offDuring = (id) =>
    track(id, "opacity", [
      [start - 1, 1],
      [start, 0],
      [end - 1, 0],
      [end, 1],
    ]);
  for (const id of ["shadow", "brim", "hat"]) offDuring(id);
  for (const x of [243, 466]) node("foot-" + x).box.x += reach.baseOffset;
  // A fitted cycling helmet replaces the sunhat at the mount cut.
  const part = (id, d, fill, w, z, parent = null, color = ink) => {
    const n = add(id, d, fill, w, z, parent, color);
    hide(id, start, end);
    return n;
  };
  part(
    "helmet",
    "M23 130 C19 -102 461 -142 492 63 L554 79 Q575 99 517 108 L249 82 Q160 83 104 146 Z",
    "#f35a45",
    13,
    195,
    "head",
  );
  part(
    "helmet-band",
    "M58 63 Q196 -34 443 42",
    "none",
    22,
    196,
    "head",
    "#ffc950",
  );
  part("helmet-vent", "M174 9 l37 -9 M261 -3 l34 2", "none", 13, 197, "head");
  part("helmet-strap", "M72 139 Q74 298 229 346", "none", 12, 194, "head");
  // Rotate spokes and reflective dots about the actual solved hub centres.
  for (const [i, key] of ["rear", "front"].entries()) {
    const id = "hub-" + i,
      [x, y] = p[key];
    const spokes = Array.from(
      { length: 10 },
      (_, k) => "M0 0 L" + polar([0, 0], padRadius - 7, (tau * k) / 10),
    ).join(" ");
    const group = part(id, spokes, "none", 4, 52, "drawing", "#817880");
    group.box.x = x;
    group.box.y = y;
    group.transform = { anchorX: 0, anchorY: 0 };
    track(
      id,
      "rotation",
      distanceKeys((f) => degrees(angles(f).wheel)),
    );
    const dot = part("reflector-" + i, disk(10), "#ffdc54", 4, 61, id);
    dot.box.x = padRadius * 0.75;
    part("axle-" + i, disk(13), "#ffd163", 5, 101, id);
  }
  const bar = p.bar;
  const ends = m.grip.map(([x, y], i) => [
    x + (i ? 1 : -1) * rig.hand * scale,
    y,
  ]);
  part("handle", "M" + ends.join(" L"), "none", 18, 112, "drawing");
  const bell = part("bell", disk(13), "#ffcc42", 5, 113, "drawing");
  bell.box.x = ends[1][0];
  bell.box.y = bar[1] - 15;
  for (let i = 0; i < 2; i++) {
    part(
      "handle-pad-" + i,
      "M" + m.grip[i] + " L" + ends[i],
      "none",
      9,
      116,
      "drawing",
      "#f56a48",
    );
  }
  // Each pedal stays horizontal while the crank revolves.
  for (const id of ["ink-" + index("crank"), "stripe-" + index("crank")]) {
    node(id).transform = { anchorX: p.bb[0], anchorY: p.bb[1] };
    track(id, "rotation", [
      [go, 0],
      ...distanceKeys((f) => degrees(angles(f).crank - phase)).filter(
        ([f]) => f > go,
      ),
      [end, 0],
    ]);
  }
  const limb = (name, solve, length, width, z, color) => {
    for (const [suffix, w, c, layer] of [
      ["rim", width + 16, ink, z],
      ["fill", width, color, z + 1],
    ]) {
      const id = name + "-" + suffix;
      part(id, "M0 0 H" + length, "none", w, layer, null, c).transform = {
        opacity: 0,
      };
      bind(id, start, end, solve);
    }
  };
  for (const i of [0, 1]) {
    const near = i === 1;
    const marker = (id, d, fill, width, z, fn) => {
      part(id, d, fill, width, z);
      bind(id, start, end, (f) => pose(...fn(f), 0, unit));
    };
    marker("pedal-" + i, "M-74 0 H74", "#000000", 24, near ? 165 : 53, (f) =>
      pedal(f, i),
    );
    const pairs = distanceKeys((f) => {
      const root = body(f),
        hip = anchor(root, hipLocal),
        shoulder = anchor(root, plus(hipLocal, rig.shoulders[i]));
      const wrist = hand(f, i),
        ankle = plus(foot(f, i), [0, -rig.foot * 0.45 * unit]);
      const knee = joint(
        hip,
        ankle,
        (unit * rig.leg) / 2,
        (unit * rig.leg) / 2,
        -1,
      );
      const elbow = joint(
        shoulder,
        wrist,
        (unit * rig.arm) / 2,
        (unit * rig.arm) / 2,
        1,
      );
      return { arm: [shoulder, elbow, wrist], leg: [hip, knee, ankle] };
    });
    for (const [name, length, width, z, col] of [
      ["arm", rig.arm, 81, near ? 184 : 105, near ? fur : "#965036"],
      ["leg", rig.leg, 89, near ? 157 : 54, near ? "#28769c" : "#155379"],
    ]) {
      const segments = pairs.map(([, solved]) =>
        [0, 1].map((j) => {
          const a = solved[name][j],
            b = solved[name][j + 1];
          return pose(
            ...a,
            degrees(Math.atan2(b[1] - a[1], b[0] - a[0])),
            unit,
          );
        }),
      );
      skin(
        { add, bind, hide, track },
        name + "-" + i + "-skin",
        start,
        end,
        segments,
        length,
        z + 1,
        name === "arm",
        col,
        { bend: name === "arm" ? 0.35 : 0.46 },
      );
      for (const j of [0, 1]) {
        limb(
          name + "-" + i + "-" + j,
          (f) => segments[f - start][j],
          length / 2,
          width,
          z,
          col,
        );
      }
    }
    marker(
      "shoe-" + i,
      shoe,
      near ? "#ec5642" : "#ad433e",
      10,
      near ? 166 : 58,
      (f) => foot(f, i),
    );
    sneaker(add, "shoe-" + i, near ? 166 : 58);
    marker("hand-" + i, paw, fur, 10, 188, (f) => hand(f, i));
    part("hand-digits-" + i, toes, "none", 6, 189, "hand-" + i);
  }
  track(
    "scarf",
    "rotation",
    distanceKeys((f) => -7 + 7 * Math.sin((f - go) * 0.49)),
  );
  node("scarf").transform = { anchorX: 455, anchorY: 608 };
  for (const x of [196, 388])
    track("eye-" + x, "y", [
      [0, 0],
      [start - 1, 0],
      [start, 13],
      [go, 0],
      [stop, -12],
      [end, 0],
    ]);
  meadow({
    scene,
    node,
    add,
    part,
    track,
    road,
    start,
    go,
    end,
    groundShift,
    distanceKeys,
    centre,
  });
  return {
    grab,
    seated,
    unit,
    zoom,
    radius,
    road,
    travel,
    stop,
    gear,
    approach,
    lean,
    attempts,
  };
}
