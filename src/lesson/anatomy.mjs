import { skin } from "../motion/contour.mjs";
import { joint } from "../construction/mechanism.mjs";
import { pose, anchor, smooth } from "../motion/contact.mjs";
export const paw =
  "M-43 12 C-56 -17 -48 -39 -29 -44 Q-21 -58 -4 -51 Q12 -61 27 -43 C47 -41 54 -17 46 7 Q61 25 39 41 C9 66 -31 54 -43 12Z";
export const toes =
  "M-27 -43 Q-22 -36 -22 -25 M-5 -50 Q1 -42 1 -30 M46 9 Q21 -3 15 20";
export const shoe =
  "M-66 -29 Q-68 -79 -47 -83 L19 -83 Q35 -83 47 -63 C106 -66 118 -4 75 -2 Q-3 4 -49 -1 Q-68 -3 -66 -29Z";
export const fur = "#bc6844",
  ink = "#342b43";
export const hip = [350, 865],
  sockets = [
    [205, 723],
    [495, 723],
  ];
export function chain(a, b, length, side, scale = 1) {
  const mid = joint(a, b, (length * scale) / 2, (length * scale) / 2, side);
  return [
    [a, mid],
    [mid, b],
  ].map(([p, q]) =>
    pose(...p, (Math.atan2(q[1] - p[1], q[0] - p[0]) * 180) / Math.PI, scale),
  );
}
// Both segment rims are under both fills. Joint angles are the only
// articulation parameters. Scale is shared with the entire character.
export function bones(api, id, start, end, solve, length, z, arm) {
  const { add, bind, hide } = api;
  const pairs = Array.from({ length: end - start }, (_, i) => solve(i + start));
  skin(
    api,
    id + "-skin",
    start,
    end,
    pairs,
    length,
    z + 1,
    arm,
    arm ? fur : "#176c96",
    { bend: arm ? (id.startsWith("pilot") ? 0.31 : 0.16) : 0.075 },
  );
  for (const j of [0, 1])
    for (const edge of [true, false]) {
      const key = id + "-" + j + (edge ? "-edge" : "-fill");
      const n = add(
        key,
        "M0 0 H" + length / 2,
        "none",
        (arm ? 81 : 89) + (edge ? 20 : 0),
        edge ? z : z + 1,
        null,
        edge ? ink : arm ? fur : "#176c96",
      );
      n.transform = { opacity: 0 };
      hide(key, start, end);
      bind(key, start, end, (f) => pairs[f - start][j]);
    }
}
export function marker({ add, bind, hide }, id, start, end, fn, z, hand) {
  add(id, hand ? paw : shoe, hand ? fur : "#ec5642", 10, z);
  if (!hand) sneaker(add, id, z);
  hide(id, start, end);
  bind(id, start, end, fn);
  if (hand) add(id + "-digits", toes, "none", 6, z + 1, id);
}
export function sneaker(add, id, z) {
  add(
    id + "-sole",
    "M-65 -27 Q-2 -19 97 -27 Q105 0 72 0 H-47 Q-68 -2 -65 -27Z",
    "#fff0c9",
    7,
    z + 1,
    id,
  );
  add(
    id + "-laces",
    "M8 -68 l-10 13 M31 -64 l-9 12",
    "none",
    7,
    z + 1,
    id,
    "#fff0c9",
  );
}
export function presenter(api, { board, recap, total, poses, idle, leg }) {
  const { node } = api;
  for (const key of ["paw", "arm", "foot-243", "foot-466"])
    node(key).transform = { ...node(key).transform, opacity: 0 };
  for (const [prefix, start, end, body] of [
    ["draw", 0, board.start, (f) => poses[f].body],
    ["rest", recap.start, total, () => idle],
  ]) {
    for (const i of [0, 1]) {
      const dir = i ? 1 : -1;
      const sole = (f) => [idle.x + dir * idle.scale * 105, 981];
      const ankle = (f) => [sole(f)[0], 981 - 38.25 * idle.scale];
      const id = prefix + "-" + i;
      bones(
        api,
        id + "-leg",
        start,
        end,
        (f) =>
          chain(
            anchor(body(f), [350 + dir * 60, 865]),
            ankle(f),
            leg,
            -dir,
            idle.scale,
          ),
        leg,
        node("tail").z - 3,
        false,
      );
      marker(
        api,
        id + "-foot",
        start,
        end,
        (f) => pose(...sole(f), 0, idle.scale),
        node("tail").z - 1,
        false,
      );
      if (prefix === "draw" && i === 1) continue;
      // Sweep the hand in an arc around the shoulder for the farewell.
      const wave = (f) =>
        prefix === "rest" && i ? smooth((f - end + 71) / 24) : 0;
      const target = (f) => {
        const w = wave(f),
          theta = 1.43 - w * (2.07 + 0.14 * Math.sin((f - end) * 0.39));
        const reach = 289 + 8 * Math.sin(f * 0.14 + i);
        return anchor(body(f), [
          sockets[i][0] +
            dir * (reach * Math.cos(theta) + 13 * Math.sin(f * 0.09)),
          723 + reach * Math.sin(theta),
        ]);
      };
      bones(
        api,
        id + "-arm",
        start,
        end,
        (f) =>
          chain(anchor(body(f), sockets[i]), target(f), 372, -dir, idle.scale),
        372,
        180,
        true,
      );
      marker(
        api,
        id + "-hand",
        start,
        end,
        (f) =>
          pose(
            ...target(f),
            180 +
              dir * 9 +
              6 * Math.sin(f * 0.083) -
              wave(f) * (152 + 23 * Math.sin((f - end) * 0.39)),
            idle.scale,
          ),
        183,
        true,
      );
    }
  }
}
