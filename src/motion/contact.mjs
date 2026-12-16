// Screen-space constraints. Poses locate a named local pivot in world pixels.
// Pure samples bake to ordinary HME tracks, so seeking never needs history.
import { solveTwoBone } from "../rig/ik.mjs";

const rad = Math.PI / 180;
export const smooth = (t) => {
  const u = Math.max(0, Math.min(1, t));
  return u * u * (3 - 2 * u);
};
export const mix = (a, b, t) => a + (b - a) * t;
export function pose(x, y, rotation = 0, scale = 1, pivot = [0, 0]) {
  if (
    ![x, y, rotation, scale, ...pivot].every(Number.isFinite) ||
    scale <= 0 ||
    pivot.length !== 2
  )
    throw Error("Invalid contact pose");
  return { x, y, rotation, scale, pivot };
}
export function anchor(p, [x, y]) {
  const a = p.rotation * rad,
    dx = (x - p.pivot[0]) * p.scale,
    dy = (y - p.pivot[1]) * p.scale;
  return [
    p.x + dx * Math.cos(a) - dy * Math.sin(a),
    p.y + dy * Math.cos(a) + dx * Math.sin(a),
  ];
}

// The tool's local +X runs from tip toward grip. Choose the tool angle
// independently of elbow flexion. Refuse to publish a detached wrist.
export function grasp({ shoulder, tip, grip, rotation, lengths }) {
  const tool = pose(...tip, rotation);
  const wrist = anchor(tool, grip);
  const result = solveTwoBone(
    { x: shoulder[0], y: shoulder[1] },
    { x: wrist[0], y: wrist[1] },
    ...lengths,
  );
  if (!result.reached)
    throw Error(
      "Unreachable grip at " + tip + " from " + shoulder + " to " + wrist,
    );
  return {
    tool,
    wrist,
    elbow: [result.elbow.x, result.elbow.y],
    upper: pose(...shoulder, result.shoulderDeg + 90),
    lower: pose(
      result.elbow.x,
      result.elbow.y,
      result.shoulderDeg + result.elbowDeg + 90,
    ),
  };
}

// Endpoints may both move. After touchdown, inherit the platform's full
// rotation and uniform scale, including any off-centre pivot.
export function stepOnto({
  frame,
  lift,
  land,
  from,
  platform,
  socket,
  height,
  scale = 1,
  pivot,
}) {
  if (!(land > lift && height >= 0))
    throw Error("Invalid step interval or height");
  const u = smooth((frame - lift) / (land - lift));
  const [x, y] = anchor(platform, socket);
  return pose(
    mix(from.x, x, u),
    mix(from.y, y, u) - 4 * height * u * (1 - u),
    mix(from.rotation, platform.rotation, u),
    mix(from.scale, platform.scale * scale, u),
    pivot ?? from.pivot,
  );
}

// Counter-rotation with a finite response delay. No integrator to warm up.
export function balance(
  sample,
  frame,
  { lag = 3, gain = 0.7, limit = 14 } = {},
) {
  const angle = sample(frame - lag).rotation;
  return Math.max(-limit, Math.min(limit, -angle * gain));
}

export function bakePose(node, track, start, end, sample) {
  if (
    node.parent != null ||
    !Number.isInteger(start) ||
    !Number.isInteger(end) ||
    end <= start
  )
    throw Error(
      "Bake world poses on an unparented node over a non-empty frame range",
    );
  const keys = { x: [], y: [], rotation: [], scale: [] };
  const first = sample(start),
    [ax, ay] = first.pivot;
  node.transform = { ...node.transform, anchorX: ax, anchorY: ay };
  for (let f = start; f < end; f++) {
    const p = f === start ? first : sample(f);
    if (p.pivot[0] !== ax || p.pivot[1] !== ay)
      throw Error("Contact pivot changed during bake");
    const values = {
      x: p.x - node.box.x - ax,
      y: p.y - node.box.y - ay,
      rotation: p.rotation,
      scale: p.scale,
    };
    for (const name of Object.keys(keys)) {
      const list = keys[name],
        v = +values[name].toFixed(5);
      if (list.length >= 2 && list.at(-1)[1] === v && list.at(-2)[1] === v)
        list.pop();
      list.push([f, v]);
    }
  }
  for (const [name, list] of Object.entries(keys)) {
    if (list.every((k) => k[1] === list[0][1]))
      node.transform[name] = list[0][1];
    else track(node.id, name, list);
  }
}
