import { smooth } from "../motion/contact.mjs";
export function skyway({
  node,
  track,
  part,
  keys,
  start,
  go,
  end,
  act,
  model,
}) {
  const ramp = (f, a, b) => smooth((f - a) / (b - a));
  const lift = (f) => ramp(f, go + 33, go + 106);
  const glide = (f) => ramp(f, go + 58, end);
  const hide = (id) =>
    track(id, "opacity", [
      [start - 1, 1],
      [start, 0],
      [end - 1, 0],
      [end, 1],
    ]);
  const gradient = (a, b) => ({
    type: "linear",
    angle: 180,
    stops: [
      { at: 0, color: a },
      { at: 1, color: b },
    ],
  });
  node("sky").props.fill = gradient("#73d0f5", "#fff5cb");
  node("sea").props.fill = gradient("#34bfd1", "#197da7");
  node("bay").props.fill = "#4fd4ce";
  node("cape").props.fill = "#62b7a3";
  node("shore").props.d = "M0 869 Q875 815 1920 880 V1080 H0Z";
  node("shore").props.fill = "#ffdb87";
  for (const id of [
    "cape",
    "sea",
    "bay",
    "shore",
    ...Array.from({ length: 16 }, (_, i) => "foam-" + i),
  ]) {
    const dy = id === "shore" ? 300 : id === "cape" ? 212 : 132;
    track(id, "y", [[0, 0], ...keys((f) => lift(f) * dy), [end, 0]]);
  }
  hide("shadow");
  const shade = part(
    "ground-shadow",
    "M-380 0 a380 42 0 1 0 760 0 a380 42 0 1 0 -760 0",
    "#dc965a",
    0,
    37,
    null,
  );
  shade.box.x = 890;
  shade.box.y = 955;
  track(
    shade.id,
    "opacity",
    keys((f) => 1 - lift(f)),
  );
  const arc = [
    "#ff755a",
    "#ffae45",
    "#ffe566",
    "#64d593",
    "#57b3f3",
    "#9980e1",
  ];
  for (const [i, color] of arc.entries()) {
    const r = 707 - i * 42;
    const n = part(
      "rain-" + i,
      `M${-r} 0 A${r} ${r} 0 0 1 ${r} 0`,
      "none",
      44,
      12,
      null,
      color,
    );
    n.box.x = 2720;
    n.box.y = 825;
    track(
      n.id,
      "x",
      keys((f) => -1650 * ramp(f, go + 133, act.end + 16)),
    );
  }
  const puff = "M0 0 Q5 -52 59 -46 C48 -131 185 -169 215 -71 Q297 -105 332 0 Z";
  function cloud(id, x, y, z, scale, pan, dy) {
    const n = part(id, puff, "#fffdf4", 0, z, null);
    n.box.x = x;
    n.box.y = y;
    n.transform = { anchorX: 0, anchorY: 0, scale };
    track(
      id,
      "x",
      keys((f) => -pan * glide(f)),
    );
    track(
      id,
      "y",
      keys((f) => dy * lift(f)),
    );
  }
  for (let i = 0; i < 8; i++)
    cloud(
      "vapor-" + i,
      250 + i * 549,
      160 + ((i * 87) % 285),
      15,
      0.52 + (i % 3) * 0.22,
      2350,
      260,
    );
  for (let i = 0; i < 5; i++)
    cloud(
      "mist-" + i,
      2060 + i * 975,
      480 + (i % 3) * 55,
      200,
      1.55,
      6200,
      390,
    );
  for (let i = 0; i < 5; i++) {
    const n = part(
      "gull-" + i,
      "M-32 -8 Q-8 -17 0 0 Q8 -17 32 -8",
      "none",
      6,
      22,
      null,
      "#285771",
    );
    n.box.x = 2100 + 112 * i;
    n.box.y = 193 + Math.abs(2 - i) * 44;
    track(
      n.id,
      "x",
      keys((f) => -2830 * ramp(f, go + 45, act.end + 42)),
    );
    track(
      n.id,
      "scaleY",
      keys((f) => 0.85 + 0.7 * Math.sin(f * 0.48 + i)),
    );
  }
  // Motion arcs remain visible at the edge-on phase of a fast pair.
  for (const p of model.pivots) {
    const r = p.span * 0.94;
    const n = part(
      "sweep-" + p.hub,
      `M${-r} 0 a${r} ${p.projection === "edge" ? 17 : r} 0 1 0 ${2 * r} 0 a${r} ${p.projection === "edge" ? 17 : r} 0 1 0 ${-2 * r} 0`,
      "#fffdf6",
      4,
      73,
      "drawing",
      "#ffffff",
    );
    n.box.x = p.center[0];
    n.box.y = p.center[1];
    track(
      n.id,
      "opacity",
      keys((f) => 0.26 * ramp(f, go + 11, go + 50)),
    );
  }
}
