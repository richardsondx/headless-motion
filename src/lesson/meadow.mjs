// Scenery shares one camera displacement with the drivetrain. The lane
// markings have unit parallax, so they pass the tyre at rolling speed.
export function meadow({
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
}) {
  const green = "#448866",
    leaf = "#86bc54",
    blue = "#325371",
    cream = "#fff6da";
  const gradient = (a, b) => ({
    type: "linear",
    angle: 180,
    stops: [
      { at: 0, color: a },
      { at: 1, color: b },
    ],
  });
  const disk = (x, y, r) =>
    `M${x - r} ${y} a${r} ${r} 0 1 0 ${2 * r} 0 a${r} ${r} 0 1 0 ${-2 * r} 0`;
  node("sky").props.fill = gradient("#8edcf0", "#fff7d7");
  node("cape").props.d =
    "M0 692 Q256 557 531 710 T1200 761 Q1555 718 1920 561 V1080 H0 Z";
  node("cape").props.fill = "#8dcab5";
  node("sea").props.fill = gradient("#bede74", "#79bc59");
  node("bay").props.fill = "#73b85e";
  node("shore").props.d = "M0 866 H1920 V1080 H0Z";
  node("shore").props.fill = gradient("#ffe3a0", "#f7b76a");
  node("shadow").props.fill = "#e69d55";
  const stop = groundShift(end - 1);
  for (let i = 0; i < 16; i++) {
    const n = node("foam-" + i);
    n.props.stroke.color = "#579a57";
    n.props.stroke.width = 6;
    n.props.d = "M0 0 l-8 -12 M9 -1 l5 -16 M19 1 l10 -9";
    n.box.x = i * 127;
    n.box.y = 780 + ((i * 41) % 83);
  }
  // Path names here are legacy shore stage slots. Give the grass, lane
  // and moving verge their own stacking order.
  for (const id of ["cape", "sea", "bay"]) node(id).z -= 3;
  const far = node("cape").z,
    mid = node("sea").z;
  const roadZ = node("shore").z;
  const pan = (n, rate) => {
    track(n.id, "x", [
      [0, 0],
      ...distanceKeys((f) => -rate * groundShift(f)),
      [end, 0],
    ]);
  };
  const hills = add(
    "meadow-hills",
    "M-50 741 Q340 515 787 710 T1580 688 T2410 685 T3240 689 V909 H-50Z",
    "#6eb888",
    0,
    far,
  );
  pan(hills, 0.095);
  // Windmill and turning sails. The same landmark appears in the opening
  // shot on a distant hill, then fills the right side at the destination.
  function mill(id, x, y, size, layer, arrival) {
    const paint = arrival ? part : add;
    const tower = paint(
      id,
      "M-93 0 L-62 -285 H62 L93 0 Z",
      "#fff2cb",
      6,
      layer,
      null,
      blue,
    );
    tower.box = { x, y, w: 200, h: 340 };
    tower.transform = { anchorX: 0, anchorY: 0, scale: size };
    if (arrival) pan(tower, (x - 1490) / stop);
    else
      track(id, "opacity", [
        [start - 1, 1],
        [start, 0],
        [end - 1, 0],
        [end, 1],
      ]);
    paint(id + "-shade", "M28 -276 H62 L93 0 H41Z", "#ffcc8b", 0, layer, id);
    paint(
      id + "-roof",
      "M-94 -269 L0 -360 L94 -269Z",
      "#df5541",
      7,
      layer,
      id,
      blue,
    );
    paint(
      id + "-door",
      "M-32 0 V-49 A32 32 0 0 1 32 -49 V0Z",
      blue,
      0,
      layer,
      id,
    );
    paint(id + "-window", "M-17 -157 H17 V-116 H-17Z", blue, 0, layer, id);
    const blades = paint(id + "-blades", "M0 0", "none", 0, layer, id);
    blades.box.y = -269;
    blades.transform = { anchorX: 0, anchorY: 0 };
    track(blades.id, "rotation", [
      [0, 22],
      [scene.meta.duration, 22 + scene.meta.duration * 0.72],
    ]);
    for (let i = 0; i < 4; i++) {
      const b = id + "-blade-" + i;
      const blade = paint(
        b,
        "M0 0 V-215 H54 L42 -59 H0",
        cream,
        7,
        layer,
        blades.id,
        blue,
      );
      blade.transform = { anchorX: 0, anchorY: 0, rotation: i * 90 };
      paint(
        b + "-slats",
        "M0 -175 H51 M0 -136 H48 M0 -98 H44",
        "none",
        4,
        layer,
        b,
        blue,
      );
    }
    paint(id + "-boss", disk(0, -269, 22), "#ffbb36", 7, layer, id, blue);
  }
  mill("distant", 1710, 680, 0.53, far, false);
  mill("arrival", 3620, 784, 1.29, mid, true);
  add("lane", "M0 870 H1920 M0 1043 H1920", "none", 8, roadZ, null, "#fff5be");
  const marks = Array.from(
    { length: Math.ceil((stop + 2300) / 265) },
    (_, i) => `M${265 * i} ${road + 47}h125`,
  ).join(" ");
  pan(add("markings", marks, "none", 10, roadZ, null, cream), 1);
  const shadow = part(
    "ride-shadow",
    "M-475 0 a475 24 0 1 0 950 0 a475 24 0 1 0 -950 0",
    "#df995d",
    0,
    roadZ + 1,
  );
  shadow.box.y = road;
  // Anchored to the same camera path via the centre of the drawing.
  track(shadow.id, "x", distanceKeys(centre));
  // Trees and hedges share a layer. Build each colour as one compound
  // path so scene size stays independent of leaf and flower counts.
  let trunks = "",
    trees = "",
    tips = "",
    hedges = "",
    daisies = "",
    hearts = "";
  for (let i = 0; i < 16; i++) {
    const x = 110 + i * 410,
      y = 801 + ((i * 37) % 42),
      r = 44 + ((i * 19) % 43);
    if (i % 3 !== 2) {
      trunks += `M${x} ${y} v-134`;
      trees += disk(x, y - 134, r) + disk(x, y - 194, r * 0.82);
      tips += disk(x - r * 0.37, y - 202, r * 0.34);
    }
    for (let j = 0; j < 4; j++)
      hedges += disk(x + 47 * j, y - 11, 26 + ((j * 19 + i * 13) % 31));
  }
  for (const [id, d, fill, width] of [
    ["trunks", trunks, "none", 15],
    ["trees", trees, green, 0],
    ["tips", tips, leaf, 0],
    ["hedges", hedges, "#529e56", 0],
  ]) {
    pan(part(id, d, fill, width, roadZ - 1, null, "#875746"), 0.38);
  }
  for (let i = 0; i < Math.ceil((stop + 2300) / 115); i++) {
    const x = i * 115 + 23,
      y = 829 + ((i * 33) % 25);
    for (let j = 0; j < 6; j++) {
      const a = (j * Math.PI) / 3;
      daisies += disk(x + 10 * Math.cos(a), y + 10 * Math.sin(a), 7);
    }
    hearts += disk(x, y, 6);
  }
  pan(add("daisies", daisies, "#fffbee", 0, roadZ - 1), 0.84);
  pan(add("hearts", hearts, "#ffad26", 0, roadZ - 1), 0.84);
  // Birds and scarf echo the rider's forward motion.
  for (let i = 0; i < 3; i++) {
    const bird = part(
      "swallow-" + i,
      "M-27 -12 Q-7 -14 0 0 Q8 -15 31 -13",
      "none",
      6,
      12,
      null,
      blue,
    );
    bird.box.x = 1850 - i * 132;
    bird.box.y = 310 + i * 46;
    track(bird.id, "x", [
      [start, 0],
      [end, -2220],
    ]);
    track(
      bird.id,
      "scaleY",
      distanceKeys((f) => 0.85 + 0.69 * Math.sin(0.4 * f + i)),
    );
  }
}
