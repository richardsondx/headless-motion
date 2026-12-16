import { add, polar } from "../construction/mechanism.mjs";
import { sampleScene } from "../scene/evaluate.mjs";
import { measure } from "./geometry.mjs";

// Read the final rounded evaluator output, independently of the solver.
// This catches incorrect pivots, parent transforms, and bad track baking.
function world(n, [x, y]) {
  if (!n?.visible) throw Error("Missing or hidden contact node");
  const ax = n["transform.anchorX"] ?? n["box.w"] / 2,
    ay = n["transform.anchorY"] ?? n["box.h"] / 2;
  const a = (n["transform.rotation"] * Math.PI) / 180;
  return [
    n["box.x"] +
      n["transform.x"] +
      ax +
      n["transform.scaleX"] * ((x - ax) * Math.cos(a) - (y - ay) * Math.sin(a)),
    n["box.y"] +
      n["transform.y"] +
      ay +
      n["transform.scaleY"] * ((x - ax) * Math.sin(a) + (y - ay) * Math.cos(a)),
  ];
}
export function auditContacts({ scene, beats, choreography }, recipe) {
  const metrics = {};
  const board = beats.find((b) => b.name === "board"),
    recap = beats.find((b) => b.name === "recap");
  const paths = recipe.steps.map((s) => measure(s.path));
  const draws = beats.filter((b) => b.down !== undefined);
  const rigged = !!(choreography.machine || choreography.entry);
  const previous = new Map();
  const shapes = new Map(scene.nodes.map((n) => [n.id, n.props.d]));
  const checked = new Set();
  function verifyShape(id, path) {
    if (checked.has(id)) return;
    if (shapes.get(id) !== path)
      throw Object.assign(Error("Rig shape changed: " + id), {
        code: "RIG_SHAPE",
      });
    checked.add(id);
  }
  const anatomy = { maxJumpInBoneLengths: 0, frames: 0 };
  const visibleJoints = new Map();
  anatomy.maxVisibleAcceleration = 0;
  let initialRoad;
  function compare(name, f, a, b) {
    const m = (metrics[name] ??= { samples: 0, maxPixels: 0 });
    const delta = Math.hypot(a[0] - b[0], a[1] - b[1]);
    // Rounded scene scales multiply local offsets of several hundred pixels.
    const limit = rigged && f >= board.start ? 0.5 : 0.025;
    if (rigged) m.tolerancePixels = limit;
    if (!(delta < limit))
      throw Object.assign(
        Error(name + " lost contact at frame " + f + " by " + delta + " px"),
        { code: "CONTACT_DRIFT" },
      );
    m.samples++;
    if (delta > m.maxPixels) {
      m.maxPixels = delta;
      m.worstFrame = f;
    }
  }
  for (let f = 0; f < (rigged ? scene.meta.duration : recap.start); f++) {
    const s = sampleScene(scene, f);
    if (rigged) {
      const scale = s.pip["transform.scaleX"],
        draw = f < board.start,
        rest = f >= recap.start;
      const length =
        choreography.machine?.rig.leg ?? choreography.entry?.legLength ?? 412;
      const prefix = draw ? "draw" : rest ? "rest" : "pilot";
      const cycle = !draw && !rest && !!choreography.machine;
      const hand = (i) =>
        cycle
          ? "hand-" + i
          : draw && i
            ? "grip"
            : prefix === "pilot"
              ? "pilot-hand-" + i
              : prefix + "-" + i + "-hand";
      anatomy.frames++;
      for (const i of [0, 1]) {
        const paw = s[hand(i)];
        verifyShape(hand(i), shapes.get("grip"));
        compare(
          "handScale",
          f,
          [51 * paw["transform.scaleX"], 51 * paw["transform.scaleY"]],
          [51 * scale, 51 * scale],
        );
        for (const limb of ["arm", "leg"]) {
          const arm = limb === "arm",
            unit = arm ? 186 : length / 2;
          const id = cycle
            ? limb + "-" + i
            : prefix === "pilot"
              ? "pilot-" + limb + "-" + i
              : prefix + "-" + i + "-" + limb;
          const pen = draw && i && arm;
          const upper = s[pen ? "upper-fill" : id + "-0-fill"],
            lower = s[pen ? "lower-fill" : id + "-1-fill"];
          for (const j of [0, 1])
            verifyShape(
              pen ? (j ? "lower-fill" : "upper-fill") : id + "-" + j + "-fill",
              "M0 0 H" + unit,
            );
          const mid = world(lower, [0, 0]);
          const root = world(upper, [0, 0]),
            tip = world(lower, [unit, 0]);
          const skin = s[pen ? "pen-skin" : id + "-skin"];
          const points = skin["props.points"];
          const center = (j) =>
            world(
              skin,
              points[j].anchor.map((v, k) => (v + points[5 - j].anchor[k]) / 2),
            );
          compare(
            arm ? "armContourRoot" : "legContourRoot",
            f,
            center(0),
            root,
          );
          compare(arm ? "armContourTip" : "legContourTip", f, center(2), tip);
          const hinge = center(1),
            history = visibleJoints.get(id) ?? [];
          if (history.length === 2) {
            const acceleration =
              Math.hypot(
                ...hinge.map((v, k) => v - 2 * history[1][k] + history[0][k]),
              ) /
              (unit * scale);
            anatomy.maxVisibleAcceleration = Math.max(
              anatomy.maxVisibleAcceleration,
              acceleration,
            );
            history.shift();
          }
          history.push(hinge);
          visibleJoints.set(id, history);
          const prev = previous.get(id);
          if (prev) {
            const jump =
              Math.hypot(mid[0] - prev[0], mid[1] - prev[1]) / (scale * unit);
            anatomy.maxJumpInBoneLengths = Math.max(
              jump,
              anatomy.maxJumpInBoneLengths,
            );
            if (jump > 0.75)
              throw Object.assign(
                Error("Joint jumped at " + f + " " + id + " " + jump),
                { code: "POSE_POP" },
              );
          }
          previous.set(id, mid);
          for (const bone of [upper, lower])
            compare(
              limb + "Length",
              f,
              [
                unit * bone["transform.scaleX"],
                unit * bone["transform.scaleY"],
              ],
              [unit * scale, unit * scale],
            );
          if (cycle || pen) continue;
          const socket = arm
            ? [i ? 495 : 205, 723]
            : [350 + (prefix === "pilot" ? 0 : i ? 60 : -60), 865];
          compare(limb + "Socket", f, root, world(s.pip, socket));
          compare(limb + "Bend", f, mid, world(upper, [unit, 0]));
          const foot =
            s[
              prefix === "pilot"
                ? "pilot-foot-" + i
                : prefix + "-" + i + "-foot"
            ];
          compare(
            limb + "End",
            f,
            tip,
            arm ? world(paw, [0, 0]) : world(foot, [0, -38.25]),
          );
        }
      }
      if (rest) continue;
    }
    if (f < board.start) {
      compare(
        "shoulder",
        f,
        world(s.pip, [495, 723]),
        world(s["upper-fill"], [0, 0]),
      );
      compare(
        "elbow",
        f,
        world(s["upper-fill"], [186, 0]),
        world(s["lower-fill"], [0, 0]),
      );
      compare(
        "wrist",
        f,
        world(s["lower-fill"], [186, 0]),
        world(s.grip, [0, 0]),
      );
      compare(
        "grip",
        f,
        world(s.pencil, choreography.reach.grip),
        world(s.grip, [0, 0]),
      );
      draws.forEach(({ down, up }, i) => {
        if (f < down || f > up) return;
        const ink = s["ink-" + i];
        compare(
          "ink",
          f,
          world(s.pencil, [0, 0]),
          world(ink, paths[i].at(ink["props.reveal"])),
        );
      });
    } else if (choreography.entry) {
      const { entry: e } = choreography;
      const inkFor = (layer) =>
        s["ink-" + recipe.steps.findIndex((step) => step.layer === layer)];
      for (const pivot of choreography.model.pivots) {
        const hub = world(inkFor(pivot.hub), pivot.center);
        for (const layer of pivot.pair)
          compare("hubAxis", f, world(inkFor(layer), pivot.center), hub);
      }
      if (f >= e.seated)
        compare(
          "seat",
          f,
          world(s.pip, [350, 865]),
          world(inkFor(e.port.layer), e.seat),
        );
      for (const i of [0, 1]) {
        const sole = world(s["pilot-foot-" + i], [0, 0]);
        const t = f - board.start;
        for (const [j, first, last] of [
          [0, 12 + i * 3, 46 + i * 4],
          [1, 60 + i * 4, 94 + i * 3],
        ]) {
          if (t >= first && t <= last)
            compare(
              "railGrip",
              f,
              world(s["pilot-hand-" + i], [0, 0]),
              world(
                s["rail-" + j],
                add(e.rails[j], [(i ? 1 : -1) * 317 * e.unit, 0]),
              ),
            );
        }
        const a = e.contacts["step-0-" + i],
          b = e.contacts["step-1-" + i];
        if (f >= a.land && f <= b.lift)
          compare(
            "step",
            f,
            sole,
            world(inkFor(choreography.model.floor.layer), a.target),
          );
        if (f >= b.land) compare("cabin", f, sole, world(s.drawing, b.target));
        if (f >= e.grab)
          compare(
            "controls",
            f,
            world(s["pilot-hand-" + i], [0, 0]),
            world(s["stick-" + i], e.controls[i]),
          );
      }
    } else if (choreography.machine) {
      const { machine: m, mount } = choreography;
      const stroke = (role) =>
        s["ink-" + recipe.steps.findIndex((step) => step.role === role)];
      if (f >= mount.seated)
        compare(
          "saddle",
          f,
          world(s.pip, [350, 915]),
          world(stroke("seat"), m.points.saddle),
        );
      for (const [i, key] of ["rear", "front"].entries()) {
        const side = i ? "near" : "far";
        const sole = world(s["shoe-" + i], [0, 0]);
        if (f <= board.contacts[side].lift)
          compare(side + "Ground", f, sole, [sole[0], mount.road]);
        if (f >= board.contacts[side].land)
          compare(side + "Pedal", f, sole, world(s["pedal-" + i], [0, 0]));
        const hip = [350, 865];
        for (const limb of ["arm", "leg"]) {
          const prefix = side + (limb === "arm" ? "Arm" : "Leg");
          const upper = s[limb + "-" + i + "-0-fill"],
            lower = s[limb + "-" + i + "-1-fill"];
          const origin = limb === "arm" ? add(hip, m.rig.shoulders[i]) : hip;
          const tip =
            limb === "arm"
              ? world(s["hand-" + i], [0, 0])
              : world(s["shoe-" + i], [0, -0.45 * m.rig.foot]);
          const end = [m.rig[limb] / 2, 0];
          compare(
            prefix + "Root",
            f,
            world(upper, [0, 0]),
            world(s.pip, origin),
          );
          compare(prefix + "Joint", f, world(upper, end), world(lower, [0, 0]));
          // The free foot is checked against the leg throughout its swing.
          compare(prefix + "Tip", f, world(lower, end), tip);
        }
        const hub = s["hub-" + i],
          center = world(hub, [0, 0]);
        compare(key + "Hub", f, center, world(stroke(key), m.points[key]));
        compare(
          key + "Road",
          f,
          [
            0,
            center[1] +
              (m.padRadius +
                recipe.steps.find((step) => step.role === key).width / 2) *
                stroke(key)["transform.scaleX"],
          ],
          [0, mount.road],
        );
        const road = center[0] - s.markings["transform.x"];
        if (i === 0) initialRoad ??= road;
        const travel =
          road -
          initialRoad -
          (m.points[key][0] - m.points.rear[0]) * mount.zoom;
        compare(
          key + "Rolling",
          f,
          polar([0, 0], mount.radius, travel / mount.radius),
          polar(
            [0, 0],
            mount.radius,
            (hub["transform.rotation"] * Math.PI) / 180,
          ),
        );
        if (f >= mount.grab)
          compare(
            side + "Grip",
            f,
            world(s["hand-" + i], [0, 0]),
            world(stroke("fork"), m.grip[i]),
          );
        if (i === 0)
          compare(
            "gearing",
            f,
            polar(
              [0, 0],
              mount.zoom * m.padCrank,
              travel / mount.radius / m.gear,
            ),
            polar(
              [0, 0],
              mount.zoom * m.padCrank,
              (stroke("crank")["transform.rotation"] * Math.PI) / 180,
            ),
          );
        const pedal = world(s["pedal-" + i], [0, 0]);
        compare(
          side + "Crank",
          f,
          pedal,
          world(
            stroke("crank"),
            polar(m.points.bb, m.padCrank, m.phase + i * Math.PI),
          ),
        );
      }
    } else {
      const {
        stance: [x, y],
        contour,
      } = choreography.landing;
      for (const [foot, side] of [
        [243, "left"],
        [466, "right"],
      ]) {
        const timing = board.contacts[side],
          sole = world(s["foot-" + foot], [93, 92]);
        if (f <= timing.lift)
          compare(side + "Shore", f, sole, [393 + (foot - 350) * 0.427, 917]);
        if (f >= timing.land)
          compare(
            side + "Deck",
            f,
            sole,
            world(s["ink-" + contour], [x + (foot - 350) * 0.35, y]),
          );
      }
    }
  }
  return {
    status: "PASS",
    ...(rigged ? { anatomy } : { tolerancePixels: 0.025 }),
    metrics,
  };
}
