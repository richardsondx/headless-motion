import { fromReference } from "../construction/observe.mjs";
import { constructCycle } from "../construction/cycle.mjs";
import { sampleTrack } from "../scene/evaluate.mjs";
import { anchor, pose, smooth } from "../motion/contact.mjs";
// Bounded drawing grammar. The same brief supplies contours to the contact
// planner and to the renderer. No authored contact or camera keys in a brief.
const palettes = {
  moonlit: ["#ff7258", "#ffcf5a", "#40dace", "#ff6289"],
  paper: ["#ed5847", "#ffbd2b", "#00aba4", "#f477a1"],
  poster: ["#db343e", "#ffd633", "#3269c7", "#f05b28"],
};
export function direct(brief) {
  if (brief.svg) return fromReference(brief);
  if (brief.subject === "bicycle") {
    const { solved, construction } = constructCycle(brief);
    return {
      id: brief.id,
      action: "ride",
      machine: solved,
      steps: construction,
      pace: brief.pace ?? 1,
      pencilLength: brief.pencilLength ?? 641,
      question:
        "See that windmill on the hill? What could take me there on two wheels?",
      paint: "Let's add some color. Red for the frame and gold for the seat!",
      boarding: {
        auto: true,
        say: "Helmet on. Hold the bars. One foot up, then the other.",
      },
      payoff: "Round and round go my feet. Look how fast the wheels spin!",
      arrival: "Ding, ding! We made it to the windmill!",
      recap:
        "Two wheels, two triangles, handlebars, a seat and pedals. Where would you ride?",
    };
  }
  const {
    id,
    subject,
    style = "moonlit",
    beam = 640,
    pencilLength = 641,
    pace = 0.8,
  } = brief;
  if (
    subject !== "sailboat" ||
    !Object.hasOwn(palettes, style) ||
    typeof style !== "string"
  )
    throw Error(
      "Expected bicycle or sailboat with style moonlit, paper or poster",
    );
  if (!Number.isFinite(beam) || beam < 500 || beam > 760)
    throw Error("beam must be 500–760");
  const [hull, sail, jib, flag] = palettes[style];
  const l = 400 - beam / 2,
    r = l + beam,
    y = 464,
    depth = Math.round(beam * 0.215);
  const mast = Math.round(l + 0.56 * beam),
    angular = style === "poster",
    night = style === "moonlit";
  const steps = [
    {
      say: "Draw a wide bowl to float on the water.",
      color: hull,
      path: [
        [l, y],
        [r, y],
        angular
          ? [r - depth, y + depth]
          : [r - 38, y + depth, r - depth, y + depth],
        [l + depth, y + depth],
        angular ? [l, y] : [l + 38, y + depth, l, y],
      ],
    },
    {
      say: "Up goes a tall mast.",
      path: [
        [mast, y],
        [mast, 56],
      ],
    },
    {
      say: angular
        ? "Make a big triangle for the sail."
        : "Bend the sail like a leaf in the wind.",
      color: sail,
      path: [
        [mast + 21, 105],
        angular ? [r - 18, y - 28] : [r - 43, 227, r - 18, y - 28],
        [mast + 21, y - 28],
        [mast + 21, 105],
      ],
    },
    {
      say: "A smaller triangle goes here.",
      color: jib,
      path: [
        [mast - 23, 209],
        [mast - 23, y - 37],
        [l + Math.max(204, 0.34 * beam), y - 37],
        [mast - 23, 209],
      ],
    },
    {
      say: "And a flag to tell us where the wind is blowing.",
      color: flag,
      path: [
        [mast, 56],
        [mast - 114, 90],
        [mast, 124],
        [mast, 56],
      ],
    },
  ];
  return {
    id,
    style,
    action: "sail",
    pace,
    pencilLength,
    steps,
    question: night
      ? "Oh! A star fell into the bay. How can we get it home?"
      : "How can we ride the wind without wings?",
    paint: "Time for color! A red boat and a golden sail.",
    boarding: {
      auto: true,
      say: "There's room beside the sail. One foot, then the other!",
    },
    payoff: night
      ? "Hold on tight. Here comes a great big wave!"
      : "Lean into the wind. Can you feel the boat rocking?",
    ...(night
      ? { rescue: "Up you go, little star! Right back beside the moon." }
      : {}),
    recap: night
      ? "A bowl, a mast, two sails and a flag. Good night, little star."
      : "Bowl, mast, two sails and a flag. Where would you go?",
  };
}

function star(x, y, r, points = 5) {
  return (
    Array.from({ length: points * 2 }, (_, i) => {
      const a = (i * Math.PI) / points,
        d = r * (i % 2 ? 0.46 : 1);
      return (
        (i ? "L" : "M") + (x + d * Math.sin(a)) + " " + (y - d * Math.cos(a))
      );
    }).join(" ") + "Z"
  );
}

export function artDirect({
  scene,
  recipe,
  shape,
  track,
  act,
  recap,
  rescue,
  landing,
}) {
  const night = recipe.style === "moonlit",
    poster = recipe.style === "poster";
  const nodes = new Map(scene.nodes.map((n) => [n.id, n]));
  const get = (id) => nodes.get(id);
  const paint = (id, c) => (get(id).props.fill = c);
  if (poster) {
    for (const n of scene.nodes) {
      if (n.props.stroke) n.props.stroke.width *= 0.66;
      if (n.id.startsWith("cloud-"))
        n.props.d = "M0 76 L36 40 H74 L108 6 H178 L208 42 H254 L284 76Z";
    }
    paint("sky", "#ffe6b9");
    paint("cape", "#74ad97");
    paint("sea", "#43aeca");
    paint("bay", "#3074bc");
    get("cape").props.d =
      "M0 746 V418 L330 647 L540 521 L872 752Z M1450 750 L1920 371 V750Z";
  }
  if (!night) return;
  if (!rescue) throw Error("Moonlit stories need a rescue line");
  for (const [id, c] of Object.entries({
    sky: "#202450",
    sea: "#2872a0",
    bay: "#185080",
    cape: "#385184",
    shore: "#835a7a",
    shadow: "#563a60",
    "shore-shadow": "#563a60",
    sun: "#fff5ba",
    body: "#388bb0",
    pocket: "#62bed2",
  }))
    paint(id, c);
  const gradient = (a, b) => ({
    type: "linear",
    angle: 180,
    stops: [
      { at: 0, color: a },
      { at: 1, color: b },
    ],
  });
  paint("sky", gradient("#131639", "#775292"));
  paint("bay", gradient("#195781", "#162e63"));
  paint("sea", gradient("#3786a6", "#1d5785"));
  paint("cape", gradient("#4b4480", "#243660"));
  paint("shore", gradient("#ab7081", "#563660"));
  for (const n of scene.nodes) {
    if (n.id.startsWith("cloud-")) n.props.fill = "#404777";
    if (n.id.startsWith("foam-")) n.props.stroke.color = "#5fb8cc";
    if (n.id.startsWith("ray-")) n.props.stroke.color = "#fee8a4";
    if (n.id.startsWith("ink-")) n.props.stroke.color = "#fff1c8";
  }
  const add = (id, path, fill, z, box, parent = null) => {
    const n = shape(id, path, fill, 0, parent, box);
    n.z = z;
    return n;
  };
  const disk = (r) =>
    `M${-r} 0 a${r} ${r} 0 1 0 ${2 * r} 0 a${r} ${r} 0 1 0 ${-2 * r} 0`;
  for (const [i, r] of [212, 165, 119].entries()) {
    const n = add("halo-" + i, disk(r), "#ffdc93", 1, [1706, 164, 1, 32]);
    n.transform = { opacity: 0.068 };
  }
  get("sun").z = 2;
  for (let i = 0; i < 12; i++) get("ray-" + i).transform = { opacity: 0 };
  for (const [i, x, y, r] of [
    [0, 1674, 134, 18],
    [1, 1690, 189, 11],
    [2, 1732, 202, 19],
  ])
    add("crater-" + i, disk(r), "#f4d68e", 3, [x, y, 32, 32]);
  // Deterministic low-discrepancy sky, with an empty area for teaching.
  for (let i = 0; i < 54; i++) {
    const x = 24 + ((i * 733) % 1860),
      y = 22 + ((i * 257) % 583);
    if ((x > 920 && x < 1535 && y > 164) || (x > 1500 && y < 342)) continue;
    const id = "starlight-" + i;
    add(id, star(10, 10, 4 + (i % 10), 4), i % 3 ? "#ffeabe" : "#8faee1", 1, [
      x,
      y,
      20,
      20,
    ]);
    track(
      id,
      "opacity",
      Array.from(
        { length: Math.floor(scene.meta.duration / 24) + 1 },
        (_, j) => [24 * j, 0.62 + 0.35 * Math.cos(j * 1.6 + i)],
      ),
    );
  }
  for (let i = 0; i < 9; i++) {
    const x = 1680 + 36 * Math.sin(i * 4),
      y = 756 + i * 29,
      w = 45 + i * 10;
    const n = add(
      "moonpath-" + i,
      `M${x - w} ${y} h${w * 2} l-16 7 h${-2 * w}Z`,
      "#ffdb8a",
      get("bay").z,
    );
    n.transform = { opacity: 0.52 - i * 0.045 };
    track(n.id, "x", [
      [0, -14],
      [act.start, 24],
      [recap.start, -40],
      [scene.meta.duration, 10],
    ]);
  }
  // A story prop crosses the two camera cuts. Its ascent is pinned to
  // the rescue line rather than an absolute timestamp.
  const rise = rescue.start;
  const hero = add(
    "lost-star",
    star(60, 60, 58),
    "#ffcf42",
    222,
    [0, 0, 120, 120],
  );
  hero.props.stroke = { color: "#fff5c4", width: 7 };
  for (const x of [49, 71])
    add("pupil-" + x, disk(4), "#342b43", 223, [x, 55, 32, 32], "lost-star");
  const smile = add(
    "star-smile",
    "M52 66 Q60 76 68 66",
    "none",
    223,
    undefined,
    "lost-star",
  );
  smile.props.stroke = { color: "#342b43", width: 4 };
  const drawing = get("drawing"),
    axes = Object.fromEntries(
      scene.timeline
        .filter((t) => t.node === "drawing")
        .map((t) => [t.prop.split(".")[1], t]),
    );
  const hull = [landing.deck[0] + landing.width, landing.deck[1]];
  function bow(f) {
    const at = (k) =>
      axes[k] ? sampleTrack(axes[k], f, false, {}) : drawing.transform[k];
    return anchor(
      pose(
        1200 + at("x"),
        485 + at("y"),
        at("rotation"),
        at("scale"),
        [400, 350],
      ),
      [hull[0] - 24, hull[1] - 42],
    );
  }
  const launch = bow(rise);
  function location(f) {
    const interpolate = (a, b, u) => a.map((v, i) => v + (b[i] - v) * u);
    if (f < 32) return interpolate([1260, 83], [1420, 812], (f / 32) ** 2);
    if (f < rise) {
      const water = [
        1420 + 45 * Math.sin(f * 0.015),
        794 +
          12 * Math.sin(f * 0.13) +
          18 * Math.exp(-(f - 32) / 10) * Math.cos((f - 32) * 0.43),
      ];
      return f < rise - 38
        ? water
        : interpolate(water, bow(f), smooth((f - rise + 38) / 24));
    }
    const t = smooth((f - rise) / 70);
    const [x, y] = interpolate(launch, [1480, 122], t);
    return [
      x + 136 * Math.sin(t * Math.PI),
      y - 80 * Math.sin(t * Math.PI) + 7 * Math.sin((f - rise) * 0.14),
    ];
  }
  for (const [prop, index] of [
    ["x", 0],
    ["y", 1],
  ])
    track(
      hero.id,
      prop,
      Array.from({ length: scene.meta.duration }, (_, f) => [
        f,
        location(f)[index] - 60,
      ]),
    );
  track(hero.id, "rotation", [
    [0, -74],
    [32, 18],
    [51, -12],
    [rise, 12],
    [rise + 64, 360],
    [rise + 82, 354],
  ]);
  for (const start of [0, rise])
    for (let i = 1; i <= 8; i++) {
      const id = "dust-" + start + "-" + i;
      const n = add(
        id,
        star(10, 10, 11 - i, 4),
        "#ffdf81",
        220,
        [0, 0, 20, 20],
      );
      const a = start + i * 2,
        b = a + (start ? 70 : 32);
      n.visible = { in: a, out: b };
      for (const [prop, index] of [
        ["x", 0],
        ["y", 1],
      ])
        track(
          id,
          prop,
          Array.from({ length: b - a }, (_, j) => [
            a + j,
            location(start + j)[index] - 10 + Math.sin(i * 7 + j * 0.1) * 14,
          ]),
        );
      track(id, "opacity", [
        [a, 0],
        [a + 9, 1],
        [b - 1, 0],
      ]);
    }
}
