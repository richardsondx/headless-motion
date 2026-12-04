// Script parser — P5. Plain-text hme.script/1.0 -> parsed document.
//
// Format (one line per item; blank lines and `#` comments are ignored):
//
//   TITLE: The Red Ball
//   LOCATION: house@1.0.0
//   PROP: toy-ball@1.0.0 carried by milo-1
//   CAST: milo-1 = milo@1.0.0 at 700, 500
//   CAST: nia-1 = nia@1.0.0 at 1200, 500
//
//   SCENE 1: Milo shows the ball
//   CAMERA: wide
//   AT: milo-1 700, 500
//   SFX: door creak
//   MILO: Hello Nia, look at this ball! [pause 24]
//   [Milo runs across the room]
//   [pause 12]
//
// Rules: the header comes before the first SCENE. Dialogue is
// `NAME: text` where NAME is a character id or instance id from the
// CAST lines (case-insensitive). A trailing `[pause N]` / `[beat N]`
// after a dialogue line adds that many frames after the line. Stage
// directions are one bracketed line, starting with a cast character
// name, and must match a known pattern (see DIRECTION_PATTERNS);
// anything else is SCRIPT_UNKNOWN_STAGE_DIRECTION. A line the parser
// cannot classify at all is SCRIPT_UNEXPECTED_LINE. Nothing is
// silently dropped: every non-blank, non-comment line either parses
// or throws with its line number.
//
// Errors are named Errors carrying `code` and `line` (1-based).

export const SCRIPT_VERSION = "hme.script/1.0";
export const CAMERAS = Object.freeze(["wide", "medium", "closeup", "static"]);

function fail(code, line, message) {
  const err = new Error(`script line ${line}: ${code} ${message}`);
  err.code = code;
  err.line = line;
  throw err;
}

const REF_RE = /^([A-Za-z0-9._-]+)@([0-9]+\.[0-9]+\.[0-9]+)$/;
const POS_RE = /^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/;

/** Stage-direction patterns, first match wins. `action` is the shotlist verb. */
export const DIRECTION_PATTERNS = Object.freeze([
  { re: /^runs? across the room$/, action: "run" },
  { re: /^runs? to\b/, action: "run" },
  { re: /^walks? across the room$/, action: "walk" },
  { re: /^walks? to\b/, action: "walk" },
  { re: /^picks? up (the |a )?(.+)$/, action: "grasp" },
  { re: /^puts? (the |a )?(.+) down$/, action: "release" },
  { re: /^releases? (the |a )?(.+)$/, action: "release" },
  { re: /^sits? down$/, action: "sit" },
  { re: /^stands? up$/, action: "stand" },
  { re: /^laughs?$/, action: "laugh" },
  { re: /^cries?$/, action: "cry" },
  { re: /^(gasps?|looks? surprised|reacts? with surprise)$/, action: "surprise" },
  { re: /^waves?$/, action: "wave" },
  { re: /^points? at\b/, action: "point" },
  { re: /^looks? at\b/, action: "look_at" },
  { re: /^turns? around$/, action: "turn" },
  { re: /^hops?$/, action: "hop" },
  { re: /^(smiles?|looks? happy)$/, action: "face-happy" },
  { re: /^looks? sleepy$/, action: "face-sleepy" },
  { re: /^looks? neutral$/, action: "face-neutral" },
]);

const KNOWN_DIRECTION_HELP =
  "known directions: runs/walks across the room, runs/walks to ..., picks up the toy, puts the toy down, sits down, stands up, laughs, cries, gasps / looks surprised, waves, points at ..., looks at ..., turns around, hops, smiles / looks happy / looks sleepy / looks neutral";

/** Classify a direction body (text after the leading character name). */
export function classifyDirection(body, line) {
  const text = body.trim();
  for (const p of DIRECTION_PATTERNS) {
    const m = text.match(p.re);
    if (m) {
      const out = { action: p.action, text };
      if (p.action === "grasp" || p.action === "release") out.target = (m[2] || "toy").trim();
      if (p.action === "point" || p.action === "look_at") {
        const rest = text.replace(/^(points? at|looks? at)\s+/, "").trim();
        if (rest) out.target = rest;
      }
      if (p.action === "run" || p.action === "walk") {
        const rest = text.replace(/^(runs?|walks?) (across the room|to)\s*/, "").trim();
        if (rest) out.target = rest;
      }
      return out;
    }
  }
  fail("SCRIPT_UNKNOWN_STAGE_DIRECTION", line, `no known stage direction matches "[${text}]". ${KNOWN_DIRECTION_HELP}.`);
  return null; // unreachable
}

/** Split a trailing `[pause N]` / `[beat N]` off a line; returns {text, pauseAfterFrames, beatAfterFrames}. */
function splitTrailingBeat(text, line) {
  let out = text;
  let pauseAfterFrames = 0;
  let beatAfterFrames = 0;
  const m = out.match(/\[\s*(pause|beat)\s+(\d+)\s*\]\s*$/i);
  if (m) {
    const n = Number(m[2]);
    if (!Number.isInteger(n) || n < 0) fail("SCRIPT_BAD_PAUSE", line, `pause/beat frame count must be a non-negative integer, got "${m[2]}"`);
    if (m[1].toLowerCase() === "pause") pauseAfterFrames = n;
    else beatAfterFrames = n;
    out = out.slice(0, m.index).trimEnd();
  }
  return { text: out, pauseAfterFrames, beatAfterFrames };
}

/**
 * Parse script text into an hme.script/1.0 document.
 * @param {string} text
 * @returns {object} parsed script
 * @throws named SCRIPT_* error with .line on the first bad line
 */
export function parseScript(text) {
  if (typeof text !== "string" || text.trim().length === 0) {
    const err = new Error("script: SCRIPT_EMPTY script is empty");
    err.code = "SCRIPT_EMPTY";
    err.line = 0;
    throw err;
  }
  const lines = text.split(/\r?\n/);
  const doc = { schema: SCRIPT_VERSION, title: null, location: null, prop: null, cast: [], scenes: [] };
  let scene = null;
  let seenScene = false;

  const castByName = () => {
    const map = new Map();
    for (const c of doc.cast) {
      map.set(c.characterId.toLowerCase(), c);
      map.set(c.instanceId.toLowerCase(), c);
    }
    return map;
  };

  lines.forEach((raw, idx) => {
    const line = idx + 1;
    const trimmed = raw.trim();
    if (trimmed === "" || trimmed.startsWith("#")) return;

    // --- header lines (before the first SCENE) ---
    if (!seenScene) {
      let m = trimmed.match(/^TITLE:\s*(.+)$/i);
      if (m) {
        if (doc.title !== null) fail("SCRIPT_DUPLICATE_TITLE", line, "TITLE appears twice");
        doc.title = m[1].trim();
        return;
      }
      m = trimmed.match(/^LOCATION:\s*([A-Za-z0-9._-]+@[0-9]+\.[0-9]+\.[0-9]+)\s*$/i);
      if (m) {
        doc.location = m[1];
        return;
      }
      m = trimmed.match(/^PROP:\s*([A-Za-z0-9._-]+@[0-9]+\.[0-9]+\.[0-9]+)(?:\s+carried by\s+([A-Za-z0-9._-]+))?\s*$/i);
      if (m) {
        if (doc.prop !== null) fail("SCRIPT_DUPLICATE_PROP", line, "PROP appears twice");
        doc.prop = { ref: m[1] };
        if (m[2]) doc.prop.carriedBy = m[2];
        return;
      }
      m = trimmed.match(/^CAST:\s*([A-Za-z0-9._-]+)\s*=\s*([A-Za-z0-9._-]+)@([0-9]+\.[0-9]+\.[0-9]+)\s+at\s+(.+)$/i);
      if (m) {
        const pos = m[4].trim().match(POS_RE);
        if (!pos) fail("SCRIPT_BAD_POSITION", line, `CAST position must be "x, y" numbers, got "${m[4].trim()}"`);
        if (doc.cast.some((c) => c.instanceId === m[1])) fail("SCRIPT_DUPLICATE_CAST", line, `instance "${m[1]}" is cast twice`);
        doc.cast.push({ instanceId: m[1], characterId: m[2], version: m[3], position: { x: Number(pos[1]), y: Number(pos[2]) } });
        return;
      }
    }

    // --- scene header ---
    let m = trimmed.match(/^SCENE\s+(\d+)\s*:\s*(.+)$/i);
    if (m) {
      const number = Number(m[1]);
      if (doc.scenes.some((s) => s.number === number)) fail("SCRIPT_DUPLICATE_SCENE", line, `SCENE ${number} appears twice`);
      seenScene = true;
      scene = { number, title: m[2].trim(), camera: "wide", positions: {}, sfx: [], blocks: [] };
      doc.scenes.push(scene);
      return;
    }
    if (!scene) {
      fail("SCRIPT_UNEXPECTED_LINE", line, `line before the first SCENE is not a header line (TITLE, LOCATION, PROP, CAST): "${trimmed}"`);
    }

    // --- inside a scene ---
    m = trimmed.match(/^CAMERA:\s*(wide|medium|closeup|static)\s*$/i);
    if (m) {
      scene.camera = m[1].toLowerCase();
      return;
    }
    m = trimmed.match(/^LOCATION:\s*([A-Za-z0-9._-]+@[0-9]+\.[0-9]+\.[0-9]+)\s*$/i);
    if (m) {
      scene.location = m[1];
      return;
    }
    m = trimmed.match(/^AT:\s*([A-Za-z0-9._-]+)\s+(.+)$/i);
    if (m) {
      const pos = m[2].trim().match(POS_RE);
      if (!pos) fail("SCRIPT_BAD_POSITION", line, `AT position must be "x, y" numbers, got "${m[2].trim()}"`);
      if (!doc.cast.some((c) => c.instanceId === m[1])) {
        fail("SCRIPT_UNKNOWN_INSTANCE", line, `AT names instance "${m[1]}", which is not in the CAST list (${doc.cast.map((c) => c.instanceId).join(", ") || "none"})`);
      }
      scene.positions[m[1]] = { x: Number(pos[1]), y: Number(pos[2]) };
      return;
    }
    m = trimmed.match(/^SFX:\s*(.+)$/i);
    if (m) {
      const note = m[1].trim();
      scene.sfx.push({ note, line });
      scene.blocks.push({ kind: "sfx", note, line });
      return;
    }
    // Standalone [pause N] / [beat N]
    m = trimmed.match(/^\[\s*(pause|beat)\s+(\d+)\s*\]$/i);
    if (m) {
      scene.blocks.push({ kind: "pause", frames: Number(m[2]), line, text: m[1].toLowerCase() });
      return;
    }
    // Stage direction [Name ...]
    m = trimmed.match(/^\[(.+)\]$/);
    if (m) {
      const body = m[1].trim();
      const first = body.split(/\s+/)[0].toLowerCase();
      const who = castByName().get(first);
      if (!who) {
        fail("SCRIPT_UNKNOWN_CHARACTER", line, `stage direction starts with "${body.split(/\s+/)[0]}", which is not a cast character or instance (${doc.cast.map((c) => c.characterId).join(", ") || "none"})`);
      }
      const rest = body.slice(body.split(/\s+/)[0].length).trim();
      if (!rest) fail("SCRIPT_UNKNOWN_STAGE_DIRECTION", line, `stage direction "[${body}]" names ${who.characterId} but says nothing to do. ${KNOWN_DIRECTION_HELP}.`);
      const classified = classifyDirection(rest, line);
      scene.blocks.push({ kind: "direction", instanceId: who.instanceId, characterId: who.characterId, action: classified.action, target: classified.target, text: body, line });
      return;
    }
    // Dialogue NAME: text
    m = trimmed.match(/^([A-Za-z0-9._-]+)\s*:\s*(.+)$/);
    if (m) {
      const who = castByName().get(m[1].toLowerCase());
      if (!who) {
        fail("SCRIPT_UNKNOWN_CHARACTER", line, `dialogue speaker "${m[1]}" is not a cast character or instance (${doc.cast.map((c) => c.characterId).join(", ") || "none"})`);
      }
      const split = splitTrailingBeat(m[2].trim(), line);
      if (split.text.length === 0) fail("SCRIPT_EMPTY_LINE", line, `dialogue line for ${who.characterId} has no text`);
      scene.blocks.push({
        kind: "dialogue",
        instanceId: who.instanceId,
        characterId: who.characterId,
        text: split.text,
        pauseAfterFrames: split.pauseAfterFrames,
        beatAfterFrames: split.beatAfterFrames,
        line,
      });
      return;
    }
    fail("SCRIPT_UNEXPECTED_LINE", line, `cannot parse line: "${trimmed}"`);
  });

  if (doc.title === null || doc.title.length === 0) {
    const err = new Error("script: SCRIPT_MISSING_TITLE script needs a TITLE line before the first SCENE");
    err.code = "SCRIPT_MISSING_TITLE";
    err.line = 0;
    throw err;
  }
  if (!doc.location) {
    const err = new Error("script: SCRIPT_MISSING_LOCATION script needs a LOCATION line before the first SCENE");
    err.code = "SCRIPT_MISSING_LOCATION";
    err.line = 0;
    throw err;
  }
  if (doc.cast.length === 0) {
    const err = new Error("script: SCRIPT_NO_CAST script needs at least one CAST line before the first SCENE");
    err.code = "SCRIPT_NO_CAST";
    err.line = 0;
    throw err;
  }
  if (doc.prop && doc.prop.carriedBy && !doc.cast.some((c) => c.instanceId === doc.prop.carriedBy)) {
    const err = new Error(`script: SCRIPT_UNKNOWN_INSTANCE PROP carried by "${doc.prop.carriedBy}", which is not in the CAST list`);
    err.code = "SCRIPT_UNKNOWN_INSTANCE";
    err.line = 0;
    throw err;
  }
  if (doc.scenes.length === 0) {
    const err = new Error("script: SCRIPT_NO_SCENES script has no SCENE");
    err.code = "SCRIPT_NO_SCENES";
    err.line = 0;
    throw err;
  }
  for (const s of doc.scenes) {
    if (s.blocks.length === 0) {
      const err = new Error(`script: SCRIPT_EMPTY_SCENE SCENE ${s.number} has no dialogue, direction, pause, or SFX lines`);
      err.code = "SCRIPT_EMPTY_SCENE";
      err.line = 0;
      throw err;
    }
  }
  return doc;
}
