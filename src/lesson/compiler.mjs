import { artDirect } from "./director.mjs";
import { alignTranscript, sampleAtFrame } from "../dialogue/align.mjs";
import { measure } from "./geometry.mjs";
import { planLanding } from "../motion/choreography.mjs";
import { perform } from "./performance.mjs";
import { stage } from "./stage.mjs";

const fps = 24;
const actions = {
  ride: {},
  sail: { x: [-140, 330], y: 235, bob: 16, roll: 5, scale: 0.75 },
  swim: { x: [-200, 330], y: 315, bob: 48, roll: 10, scale: 0.58 },
  fly: { x: [-120, 320], y: -115, bob: 75, roll: 15, scale: 0.62 },
};

export function plan(recipe, voices = []) {
  const { id, steps, action, pace = 1, pause = 0.6 } = recipe;
  if (
    typeof id !== "string" ||
    !/^[a-z][a-z0-9-]{0,63}$/.test(id) ||
    !Object.hasOwn(actions, action) ||
    typeof action !== "string"
  )
    throw Error("Use a lowercase slug id and ride, sail, swim or fly");
  if (!Array.isArray(steps) || !steps.length || steps.length > 24)
    throw Error("Expected 1–24 steps");
  if (
    !Number.isFinite(pace) ||
    pace < 0.4 ||
    pace > 2 ||
    !Number.isFinite(pause) ||
    pause < 0 ||
    pause > 10
  )
    throw Error("pace must be 0.4–2 and pause 0–10 seconds");
  const beats = [];
  let cursor = 0;
  function beat(name, text, minimum, gap = 10) {
    if (
      typeof text !== "string" ||
      !text.trim() ||
      text.length > 140 ||
      /[<>\x00]/.test(text)
    )
      throw Error("Invalid line for " + name);
    const speech =
      voices[beats.length]?.frames ??
      Math.ceil((fps * text.trim().split(/\s+/).length) / 2.65);
    const start = cursor;
    cursor += Math.max(minimum, speech + 6) + gap;
    const item = { name, text, start, speech, end: cursor };
    beats.push(item);
    return item;
  }
  beat("question", recipe.question, 60);
  const strokes = steps.map(({ say, path, color }, i) => {
    const geometry = measure(path);
    if (
      color !== undefined &&
      (!geometry.closed ||
        typeof color !== "string" ||
        !/^#[a-f\d]{6}$/i.test(color))
    )
      throw Error("Step " + (i + 1) + " needs a closed path and #rrggbb color");
    const frames = Math.max(
      22,
      Math.ceil((fps * geometry.length) / (530 * pace)),
    );
    const cue = beat(
      "draw-" + (i + 1),
      say,
      frames + 10,
      Math.round(pause * fps),
    );
    cue.down = cue.start + 8;
    cue.up = cue.down + frames;
    return { geometry, cue, color };
  });
  const paint = beat("paint", recipe.paint, 32 + steps.length * 6);
  let board, landing;
  if (recipe.model && action === "fly") {
    board = beat("board", recipe.boarding.say, 115);
  } else if (action === "ride") {
    if (!recipe.machine || !recipe.boarding?.auto)
      throw Error("A ride requires a solved machine and automatic mounting");
    board = beat("board", recipe.boarding.say, 94);
  } else if (recipe.boarding?.auto === true) {
    if (action !== "sail") throw Error("Boarding requires a sailing lesson");
    landing = planLanding(
      strokes.map((s) => s.geometry.points),
      { footHalf: 74, bodyHalf: 84, height: 298, maxStep: 164 },
    );
    board = beat("board", recipe.boarding.say, 96);
  } else if (recipe.boarding) {
    const { deck, stance, say } = recipe.boarding;
    for (const point of [deck, stance])
      if (
        !Array.isArray(point) ||
        point.length !== 2 ||
        !point.every(Number.isFinite)
      )
        throw Error("Expected deck and stance points");
    const [start, edge] = steps[0].path;
    if (
      action !== "sail" ||
      start[0] !== deck[0] ||
      start[1] !== deck[1] ||
      edge.length !== 2 ||
      edge[1] !== deck[1] ||
      stance[1] !== deck[1] ||
      stance[0] - 75 < start[0] ||
      stance[0] + 75 > edge[0]
    )
      throw Error(
        "Boarding requires a horizontal first hull edge with room for both feet",
      );
    board = beat("board", say, 96);
  }
  const act = beat(
    action,
    recipe.payoff,
    recipe.model ? 248 : recipe.rescue ? 105 : board ? 168 : 132,
  );
  const rescue = recipe.rescue ? beat("rescue", recipe.rescue, 112) : null;
  if (action === "ride" || recipe.model) beat("arrival", recipe.arrival, 85);
  const recap = beat("recap", recipe.recap, steps.length * 22 + 48, 24);
  return {
    beats,
    strokes,
    paint,
    board,
    landing,
    act,
    rescue,
    recap,
    duration: cursor,
  };
}

export function compileLesson(recipe, voices = []) {
  const {
    beats,
    strokes,
    paint,
    board,
    landing,
    act,
    rescue,
    recap,
    duration,
  } = plan(recipe, voices);
  const scene = {
    schema: "hme.scene/1.0",
    meta: {
      id: recipe.id,
      width: 1920,
      height: 1080,
      fps,
      duration,
      seed: 1,
      register: "light",
    },
    fonts: [],
    palette: { ground: "#fff7df" },
    nodes: [],
    timeline: [],
    events: beats.map((b) => ({ id: b.name, f: b.start, note: b.text })),
    captions: beats.map((b) => ({
      startFrame: b.start,
      endFrame: b.end,
      text: b.text,
    })),
    audio: [{ file: "score.wav", volume: 1, frame: 0 }],
  };
  function shape(
    id,
    d,
    fill,
    width = 0,
    parent = null,
    box = [0, 0, 1920, 1080],
    ink = "#342b43",
  ) {
    const [x, y, w, h] = box;
    const props = { kind: "path", d, fill };
    if (width) props.stroke = { color: ink, width };
    const node = {
      id,
      type: "shape",
      parent,
      z: scene.nodes.length,
      box: { x, y, w, h },
      props,
    };
    scene.nodes.push(node);
    return node;
  }
  function track(node, prop, pairs) {
    const keys = pairs.map(([f, v, ease]) =>
      ease ? { f, v, ease } : { f, v },
    );
    scene.timeline.push({
      node,
      prop: prop.startsWith("props.") ? prop : "transform." + prop,
      keys,
    });
  }
  const mouth = [[0, 0.05]];
  beats.forEach(({ start, speech, text }, i) => {
    const voice = voices[i];
    const alignment =
      voice?.alignment ??
      alignTranscript({
        id: "line-" + i,
        audioId: "line-" + i,
        transcript: text,
        durationSec: speech / fps,
      });
    for (let f = 0; f < speech; f += 2)
      mouth.push([start + 4 + f, 0.05 + sampleAtFrame(alignment, f).open]);
    mouth.push([start + 4 + speech, 0.05]);
  });
  stage({
    shape,
    track,
    duration,
    mouth,
    act,
    recap,
    action: recipe.action,
    strokes,
  });

  const origin = [800, 135],
    box = [0, 0, 800, 700];
  shape("drawing", "M0 0", "none", 0, null, [...origin, 800, 700]);
  const pen = [];
  strokes.forEach(({ geometry: g, cue, color }, i) => {
    const repeat = recap.start + 8 + i * 22;
    const reveal = [
      [cue.down, 0],
      [cue.up, 1],
      [recap.start, 0, "hold"],
      [repeat, 0],
      [repeat + 18, 1],
    ];
    if (color) {
      const paintAt = paint.start + 8 + i * 6;
      shape("paint-" + i, g.d, color, 0, "drawing", box);
      track("paint-" + i, "opacity", [
        [paintAt, 0],
        [paintAt + 12, 1],
        [recap.start, 0, "hold"],
        [repeat + 18, 0],
        [repeat + 22, 1],
      ]);
    }
    const id = "ink-" + i;
    const step = recipe.steps[i];
    shape(id, g.d, "none", step.width ?? 14, "drawing", box).props.reveal = 0;
    if (step.colorInk) {
      const stripe = "stripe-" + i,
        at = paint.start + 8 + i * 6;
      shape(
        stripe,
        g.d,
        "none",
        step.width * 0.52,
        "drawing",
        box,
        step.colorInk,
      );
      track(stripe, "opacity", [
        [at, 0],
        [at + 12, 1],
        [recap.start, 0, "hold"],
        [repeat + 18, 0],
        [repeat + 22, 1],
      ]);
    }
    track(id, "props.reveal", reveal);
    for (let f = cue.down; f <= cue.up; f++) {
      // Match sampleScene's three-decimal output exactly.
      const [x, y] = g.at(+((f - cue.down) / (cue.up - cue.down)).toFixed(3));
      pen.push([f, x + origin[0], y + origin[1]]);
    }
    pen.push([cue.up + 2, pen.at(-1)[1] + 14, pen.at(-1)[2] - 24]);
  });

  if (board) {
    const choreography = perform({
      scene,
      shape,
      track,
      pen,
      paint,
      board,
      act,
      recap,
      boarding: landing ?? recipe.boarding,
      model: recipe.model,
      auto: !!recipe.model || !!landing || recipe.action === "ride",
      machine: recipe.action === "ride" ? recipe.machine : undefined,
      steps: recipe.steps,
      pencilLength: recipe.pencilLength,
    });
    if (landing)
      artDirect({ scene, recipe, shape, track, act, recap, rescue, landing });
    return { scene, beats, choreography };
  }

  const move = actions[recipe.action],
    start = act.start,
    finish = recap.start;
  for (const [prop, base] of [
    ["x", 0],
    ["y", 0],
    ["rotation", 0],
    ["scale", 1],
  ]) {
    const keys = [[start, base]];
    for (let f = start + 1; f < finish; f++) {
      const t = (f - start) / (finish - start);
      const k = Math.min(1, (f - start) / 24);
      const blend = k * k * (3 - 2 * k);
      const wave = Math.sin(6 * Math.PI * t);
      const target = {
        x: move.x[0] + t * (move.x[1] - move.x[0]),
        y: move.y + wave * move.bob,
        rotation: wave * move.roll,
        scale: move.scale,
      }[prop];
      keys.push([f, base + blend * (target - base)]);
    }
    keys.push([finish, base]);
    track("drawing", prop, keys);
  }
  shape(
    "pencil",
    "M0 0 L26 -83 L190 -247 Q203 -258 216 -245 L246 -215 Q257 -202 245 -190 L82 -27 Z",
    "#ffba27",
    9,
    null,
    [0, 0, 260, 260],
  ).visible = { in: pen[0][0], out: pen.at(-1)[0] + 1 };
  shape("wood", "M6 -6 L29 -80 L79 -30 Z", "#ffe1b5", 0, "pencil");
  shape("lead", "M0 0 L12 -36 L36 -12 Z", "#342b43", 0, "pencil");
  shape(
    "eraser",
    "M164 -220 L190 -246 Q202 -257 216 -245 L246 -215 Q257 -202 245 -190 L219 -164 Z",
    "#ff7e89",
    8,
    "pencil",
  );
  shape(
    "shine",
    "M65 -91 L163 -189",
    "none",
    10,
    "pencil",
    undefined,
    "#fff3a5",
  );
  for (const [index, axis] of [
    [1, "x"],
    [2, "y"],
  ])
    track(
      "pencil",
      axis,
      pen.map((p) => [p[0], p[index]]),
    );
  return { scene, beats };
}
