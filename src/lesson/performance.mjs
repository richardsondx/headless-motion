import { skin } from "../motion/contour.mjs";
import { presenter, paw as handPath, toes, hip } from "./anatomy.mjs";
import { travelInside } from "./travel.mjs";
import { rideCycle } from "./ride.mjs";
import { planReach } from "../motion/choreography.mjs";
import {
  anchor,
  bakePose,
  balance,
  grasp,
  mix,
  pose,
  smooth,
  stepOnto,
} from "../motion/contact.mjs";

const ink = "#342b43",
  fur = "#bc6844";
const base = [350, 981],
  center = [400, 350];
const rest = pose(...base, 0, 1, base);
const ramp = (f, a, b) => smooth((f - a) / (b - a));
const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

// Rig adapters describe Pip's sockets and silhouette. All coordinates in
// the contact solver are world pixels, even during the change of shot.
export function perform({
  scene,
  shape,
  track,
  pen,
  paint,
  board,
  act,
  recap,
  boarding,
  machine,
  model,
  steps,
  auto,
  pencilLength = 641,
}) {
  const pad = pose(1230, 465, 0, machine || model ? 0.58 : 0.66, center);
  const nodes = new Map(scene.nodes.map((n) => [n.id, n]));
  const node = (id) => nodes.get(id);
  const bind = (id, start, end, fn) =>
    bakePose(node(id), track, start, end, fn);
  const hide = (id, start, end) => (node(id).visible = { in: start, out: end });
  const cut = board.start,
    sail = act.start,
    finish = recap.start,
    end = scene.meta.duration;
  const { deck, stance } = boarding;
  const toolEnd = auto ? pencilLength : 641;
  if (!Number.isFinite(toolEnd) || toolEnd < 400 || toolEnd > 900)
    throw Error("Invalid pencil length");
  const ferrule = toolEnd - 51,
    roundEnd = toolEnd - 23;
  const outline = [
    [0, 0],
    [105, -39],
    [ferrule, -39],
    [ferrule, 39],
    [105, 39],
    [0, 0],
  ];
  const pip = shape("pip", "M0 0", "none", 0, null, [0, 0, 700, 1000]);
  nodes.set("pip", pip);
  const parts = [
    "tail",
    "body",
    "pocket",
    "snap",
    "paw",
    "arm",
    "scarf",
    "collar",
    "head",
  ];
  for (const id of parts) node(id).parent = "pip";
  // The actor must occlude the aft sail. Feet and legs layer behind the coat.
  const tailZ = node("tail").z;
  for (const n of scene.nodes)
    if (n.z >= tailZ && n.z < node("drawing").z) n.z += 100;
  const add = (id, d, fill, width, z, parent = null, color = ink) => {
    const n = shape(id, d, fill, width, parent, [0, 0, 32, 32], color);
    n.z = z;
    nodes.set(id, n);
    return n;
  };
  const first = pen[0][0],
    release = cut - 1;
  const samples = new Map(
    pen.map(([f, x, y]) => [f, anchor(pad, [x - 800, y - 135])]),
  );
  // Lift between strokes. Put the pencil down before cutting to the water.
  samples.set(0, machine || model ? [1210, 478] : [1070, 478]);
  samples.set(first - 20, machine || model ? [1210, 478] : [1070, 478]);
  samples.set(paint.start, machine || model ? [1190, 743] : [1100, 830]);
  samples.set(release, machine || model ? [1190, 743] : [1100, 830]);
  const frames = [...samples.keys()].sort((a, b) => a - b);
  let poses = [],
    reach;
  const tips = [];
  let index = 0;
  for (let f = 0; f <= release; f++) {
    while (frames[index + 1] < f) index++;
    const a = frames[index],
      b = frames[index + 1],
      t = ramp(f, a, b);
    const tip = samples.get(a).map((v, i) => mix(v, samples.get(b)[i], t));
    if (auto) {
      tips.push(tip);
      continue;
    }
    const d = distance(tip, [495, 723]);
    const lean = mix(-5, 21, smooth((d - 535) / 420));
    const body = pose(...base, lean, 1, base);
    const shoulder = anchor(body, [495, 723]);
    const range = distance(tip, shoulder);
    const direction =
      (Math.atan2(tip[1] - shoulder[1], tip[0] - shoulder[0]) * 180) / Math.PI;
    const rotation = direction + 180 - mix(12, 2, smooth((range - 595) / 300));
    const arm = grasp({
      tip,
      shoulder,
      rotation,
      grip: [545, 0],
      lengths: [186, 186],
    });
    poses.push({ body, ...arm });
  }
  const articulated = !!(machine || model),
    leg =
      machine?.rig.leg ?? (model ? Math.round(node("head").box.w * 0.68) : 412);
  // Reserve room for the lateral shift and the raised hip during a lean.
  const unit = articulated ? 0.84 : 1,
    groundY =
      981 -
      unit *
        (Math.min(leg * 0.9, Math.sqrt((leg * 0.997) ** 2 - 118 ** 2) - 22) +
          38.25);
  const pelvis = articulated ? hip : base;
  if (auto) {
    const solved = planReach({
      outline,
      tips,
      rig: {
        base: pelvis,
        shift: articulated ? 57 : 0,
        scale: unit,
        groundY: articulated ? groundY : base[1],
        shoulder: [495, 723],
        lengths: [186 * unit, 186 * unit],
        lean: [-5, 21],
        halfHand: 54,
        maxDiameter: 96,
      },
      offsets: articulated
        ? Array.from({ length: 18 }, (_, i) => i * 20)
        : [0, 24, 48, 72, 96, 120, 144, 168],
    });
    poses = solved.poses;
    for (const p of poses) {
      p.upper.scale = unit;
      p.lower.scale = unit;
    }
    reach = solved.report;
    node("shadow").box.x += reach.baseOffset;
  }
  // Layer the arm contour first so the elbow never has an interior seam.
  for (const [part, width, color, z] of [
    ["edge", 103, ink, 210],
    ["fill", 81, fur, 211],
  ]) {
    for (const bone of ["upper", "lower"]) {
      const id = bone + "-" + part;
      const n = add(id, "M0 0 H186", "none", width, z, null, color);
      if (articulated) n.transform = { opacity: 0 };
      hide(id, 0, release + 1);
      bind(id, 0, release + 1, (f) => poses[f][bone]);
    }
  }
  add(
    "pencil",
    `M0 0 L105 -39 H${roundEnd} Q${toolEnd} -39 ${toolEnd} -16 V16 Q${toolEnd} 39 ${roundEnd} 39 H105 Z`,
    "#ffbc2f",
    10,
    212,
  );
  bind("pencil", 0, release + 1, (f) => poses[f].tool);
  hide("pencil", 0, release + 1);
  add("wood", "M7 0 L104 -36 L104 36 Z", "#ffdeb1", 0, 213, "pencil");
  add("lead", "M0 0 L38 -15 V15 Z", ink, 0, 214, "pencil");
  add(
    "shine",
    `M131 21 H${Math.min(ferrule - 20, 467)}`,
    "none",
    10,
    214,
    "pencil",
    "#fff19a",
  );
  add(
    "eraser",
    `M${ferrule} -39 H${roundEnd} Q${toolEnd} -39 ${toolEnd} -16 V16 Q${toolEnd} 39 ${roundEnd} 39 H${ferrule} Z`,
    "#ff8293",
    9,
    214,
    "pencil",
  );
  add("grip", handPath, fur, 11, 215);
  hide("grip", 0, release + 1);
  bind("grip", 0, release + 1, (f) =>
    pose(...poses[f].wrist, poses[f].tool.rotation - 180, unit),
  );
  add("digits", toes, "none", 7, 216, "grip");
  for (let i = 0; i < 7; i++) {
    const spark = node("spark-" + i);
    spark.visible = { in: paint.start + i * 2, out: paint.start + i * 2 + 21 };
    const keys = scene.timeline.find((t) => t.node === spark.id).keys;
    for (const key of keys) key.f += paint.start - sail;
  }
  const idle = pose(hip[0] + (reach?.baseOffset ?? 0), groundY, 0, unit, hip);
  const api = { node, track, add, bind, hide };
  if (articulated)
    skin(
      api,
      "pen-skin",
      0,
      cut,
      poses.map((p) => [p.upper, p.lower]),
      372,
      211,
      true,
      fur,
      { bend: 0.305 },
    );
  if (articulated)
    presenter(api, { board, recap, total: end, poses, idle, leg });
  if (model)
    return {
      schema: "hme.choreography/1",
      reach,
      model,
      entry: travelInside({
        ...api,
        scene,
        steps,
        model,
        leg,
        poses,
        idle,
        board,
        act,
        recap,
        pad,
      }),
    };
  if (machine) {
    const mount = rideCycle({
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
      machine,
      pad,
      base: hip,
      idle,
      reach,
      poses,
    });
    return {
      schema: "hme.choreography/1",
      reach,
      contacts: board.contacts,
      mount,
      machine,
    };
  }
  const midpoint = (boarding.width ?? 640) / 2;
  const waterline = auto ? boarding.depth * 0.68 : 95;
  const travel = auto
    ? Math.min(624, 1920 - 450 - 50 - boarding.width * 1.22)
    : 624;
  const scale = 1.22,
    ratio = 0.35;
  board.contacts = {
    right: { lift: cut + 11, land: cut + 36 },
    left: { lift: cut + 38, land: cut + 64 },
  };
  const deckPose = (f) => {
    const t = Math.max(0, f - sail),
      u = ramp(t, 0, 32);
    const phase = (t * Math.PI) / 36;
    const roll = u * (9 * Math.sin(phase) + 2 * Math.sin(phase * 2));
    const x = 450 + travel * ramp(t, 0, finish - sail);
    // Rotate about the centre of the waterline, not the stern.
    const pivot = [deck[0] + midpoint, deck[1] + waterline];
    return pose(
      x + midpoint * scale,
      790 + waterline * scale + u * 32 * Math.sin(phase + 0.8),
      roll,
      scale,
      pivot,
    );
  };
  // Drawing and boat share one hierarchy. Convert to a common pivot at cuts.
  bind("drawing", 0, end, (f) => {
    if (f < cut || f >= finish) return pad;
    const boat = deckPose(f);
    return pose(...anchor(boat, center), boat.rotation, boat.scale, center);
  });

  const ride = (f) => f >= cut && f < finish;
  const support = (f, x) => {
    const platform = deckPose(f);
    const right = x === 466;
    const pivot = [93, 92];
    const ground = pose(
      393 + (x - 350) * scale * ratio,
      917,
      0,
      scale * ratio,
      pivot,
    );
    const goal = [stance[0] + (x - 350) * ratio, stance[1]];
    return stepOnto({
      frame: f,
      ...board.contacts[right ? "right" : "left"],
      from: ground,
      platform,
      socket: goal,
      height: right ? 48 : 76,
      scale: ratio,
    });
  };
  const bodyAt = (f) => {
    if (f <= release) return poses[f].body;
    if (!ride(f))
      return auto
        ? pose(base[0] + reach.baseOffset, base[1], 0, 1, base)
        : rest;
    const p = deckPose(f),
      [x, y] = anchor(p, stance);
    const push = ramp(f, cut + 18, cut + 66),
      settle = ramp(f, cut + 51, cut + 78);
    const lean = 12 * ramp(f, cut + 6, cut + 27) * (1 - settle);
    return pose(
      mix(393, x, push) + 20 * (push - settle),
      mix(917, y, ramp(f, cut + 24, cut + 54)) +
        18 * Math.sin(Math.PI * ramp(f, cut + 10, cut + 32)),
      p.rotation + balance(deckPose, f) + lean,
      scale * ratio,
      base,
    );
  };
  bind("pip", 0, end, bodyAt);
  hide("shadow", 0, cut);
  add(
    "shore-shadow",
    "M238 917 a155 19 0 1 0 310 0 a155 19 0 1 0 -310 0",
    "#eaa465",
    0,
    node("shore").z + 1,
  );
  hide("shore-shadow", cut, cut + 57);
  track("shore-shadow", "opacity", [
    [cut + 28, 1],
    [cut + 56, 0],
  ]);
  // Ripples move with the water rather than inheriting the hull's roll.
  for (let i = 0; i < 4; i++) {
    const id = "wake-" + i;
    add(id, "M0 0 q42 22 84 0 t84 0", "none", 12, 98, null, "#effff1");
    hide(id, sail, finish);
    bind(id, sail, finish, (f) => {
      const u = ((f - sail + i * 11) % 44) / 44;
      const hull = deckPose(f);
      return pose(
        hull.x - 206 - i * 47 - u * 130,
        hull.y + 63 + 13 * i,
        0,
        0.2 + u,
      );
    });
    const alpha = [];
    for (let f = sail; f < finish; f++)
      alpha.push([
        f,
        ramp(f, sail, sail + 24) *
          Math.sin((Math.PI * ((f - sail + i * 11) % 44)) / 44),
      ]);
    track(id, "opacity", alpha);
  }
  // Anticipation and surprise on the two large crests.
  for (const x of [196, 388]) {
    const eyebrow = "brow-" + x;
    add(eyebrow, "M" + (x - 22) + " 143 q20 -17 44 0", "none", 10, 198, "head");
    hide(eyebrow, sail, finish);
    const lifts = [[sail, 0]],
      look = [[0, 0]];
    for (let f = 1; f < cut; f++)
      look.push([f, Math.max(-12, Math.min(12, (poses[f].tool.y - 485) / 17))]);
    look.push([cut, 12], [cut + 64, 0]);
    for (let f = sail + 1; f < finish; f++) {
      const lift = Math.max(0, -deckPose(f).rotation);
      lifts.push([f, -lift * 2]);
      look.push([f, lift]);
    }
    track(eyebrow, "y", lifts);
    track("eye-" + x, "y", [...look, [finish, 0]]);
  }
  for (const x of [243, 466]) {
    const id = "foot-" + x;
    bind(id, 0, end, (f) =>
      ride(f)
        ? support(f, x)
        : pose(x + (reach?.baseOffset ?? 0), 981, 0, 1, [93, 92]),
    );
    // A telescoping trouser leg bridges the lifted shoe and hip.
    const z = node("tail").z - 1;
    for (const [suffix, width, color] of [
      ["rim", 44, ink],
      ["leg", 34, "#146488"],
    ]) {
      const leg = id + "-" + suffix;
      add(leg, "M0 0 L1 0", "none", width, z, null, color);
      node(leg).box = { x: 0, y: 0, w: 1920, h: 1080 };
      hide(leg, cut, finish);
      const lines = [];
      for (let f = cut; f < finish; f++) {
        const hip = anchor(bodyAt(f), [x, 850]),
          foot = anchor(support(f, x), [93, 24]);
        lines.push(
          [hip, foot].map((anchor, i) => ({
            anchor,
            id: "p" + i,
            command: "line",
          })),
        );
      }
      node(leg).props.points = lines[0];
      node(leg).props.closed = false;
      track(
        leg,
        "props.points",
        lines.map((line, i) => [cut + i, line]),
      );
    }
  }
  hide("arm", release + 1, end);
  // Front foot clears the gunwale before the weight shifts.
  node("foot-466").z = node("pocket").z + 2;
  node("foot-466-leg").z = node("body").z + 1;
  node("foot-466-rim").z = node("body").z + 1;
  // Replace presenter's generic wave with a brace and a delayed hat tilt.
  scene.timeline = scene.timeline.filter(
    (t) => !(t.node === "arm" && t.prop === "transform.rotation"),
  );
  const gestures = [
    [0, 20],
    [cut, 8],
    [cut + 26, -46],
    [cut + 46, -33],
    [cut + 85, 14],
  ];
  const hat = [[0, 0]],
    paw = [[0, 21]];
  for (let f = sail; f < finish; f++) {
    const counter = balance(deckPose, f, { lag: 5, gain: 1.5, limit: 20 });
    gestures.push([f, 12 + counter * 2]);
    hat.push([f, counter * 0.68]);
    paw.push([f, 36 + counter * 1.9]);
  }
  track("arm", "rotation", [...gestures, [finish, -30], [end - 1, 12]]);
  track("paw", "rotation", [...paw, [finish, 21]]);
  node("hat").transform = { anchorX: 248, anchorY: 25 };
  node("brim").transform = { anchorX: 248, anchorY: 25 };
  for (const id of ["hat", "brim"])
    track(id, "rotation", [...hat, [finish, 0]]);
  if (auto)
    return {
      schema: "hme.choreography/1",
      landing: boarding,
      reach,
      contacts: board.contacts,
    };
}
