// Scene validator: schema walk first, then cross-reference checks. Library and CLI.
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { checkSchema, pointer } from "./schema-walk.mjs";
import { flatten, resolveColor, COLOR_PATHS, TRANSFORM_DEFAULTS } from "./evaluate.mjs";
import { validateRig, RIG_VERSION } from "../rig/validate.mjs";
import { STYLE_IDS } from "../drawing.mjs";

const SCHEMA_PATH = new URL("./scene.schema.json", import.meta.url);
export const sceneSchema = JSON.parse(readFileSync(SCHEMA_PATH, "utf8"));
export const SCENE_VERSION = sceneSchema.properties.schema.const;
const MAX_ERRORS = 20;
const COMPANIONS = { map: "../map/map.schema.json", chart: "../chart/chart.schema.json" };

/** fps is a scene field; the only default lives in the schema. */
export const sceneFps = (scene) => scene.meta.fps ?? sceneSchema.properties.meta.properties.fps.default;

/** Dotted paths the schema names for a node type's props, as {path: leafSchema}. */
function schemaLeaves(def, prefix = "props", out = {}) {
  const resolved = def.$ref ? def.$ref.slice(2).split("/").reduce((o, k) => o[k], sceneSchema) : def;
  if (resolved.properties) {
    for (const [k, sub] of Object.entries(resolved.properties)) schemaLeaves(sub, `${prefix}.${k}`, out);
  } else out[prefix] = resolved;
  return out;
}
const PROPS_DEFS = { text: "textProps", shape: "shapeProps", image: "imageProps", particle: "particleProps", palette: "paletteProps", stack: "stackProps" };
const FIXED_PATHS = new Set([
  "z", "visible.in", "visible.out", "box.x", "box.y", "box.w", "box.h",
  ...Object.keys(TRANSFORM_DEFAULTS).map((k) => `transform.${k}`),
]);

const kindOf = (v, isColor) => {
  if (isColor) return "color";
  if (Array.isArray(v)) return `point${v.length}`;
  return typeof v;
};

/**
 * @param {any} scene parsed JSON
 * @returns {{errors:{code:string,path:string,message:string}[], warnings:{code:string,path:string,message:string}[]}}
 */
export function validateScene(scene) {
  const errors = [];
  const warnings = [];
  const add = (code, path, message) => {
    if (errors.length < MAX_ERRORS) errors.push({ code, path: typeof path === "string" ? path : pointer(path), message });
  };

  // A rig file is validated as a rig, not as a scene. `hme validate`
  // dispatches here, so a rig file needs no CLI change: the CLI report
  // builder reads meta.id/fps/duration, which the rig format carries.
  if (scene !== null && typeof scene === "object" && scene.schema === RIG_VERSION) {
    return validateRig(scene);
  }

  if (scene === null || typeof scene !== "object" || scene.schema !== SCENE_VERSION) {
    const got = scene && typeof scene === "object" ? scene.schema : scene;
    add("SCHEMA_VERSION", ["schema"], `expected "${SCENE_VERSION}", got ${JSON.stringify(got)}`);
    return { errors, warnings };
  }
  errors.push(...checkSchema(sceneSchema, scene, { limit: MAX_ERRORS }));
  if (errors.length) return { errors, warnings };

  const { nodes, timeline, events, fonts, palette, meta } = scene;
  // U1 drawing, renamed Nov 20 2026 (style engine): scene style id
  // must be a known STYLE_RULES key or legacy alias. The schema enum
  // already enforces this; this is the validator's own voice for the
  // same rule, with a named code. STYLE_IDS comes from drawing.mjs so
  // the registry, the renderer, and the validator cannot drift apart.
  if (scene.style !== undefined && !STYLE_IDS.includes(scene.style)) {
    add("PROP_TYPE", ["style"], `unknown drawing style "${scene.style}"`);
  }
  // CU inflation, Nov 20 2026: when a parts list is present, its
  // shape is checked here (frame ranges, bbox percent, node refs).
  // Coverage, the gate itself, lives in src/effort/cu.mjs
  // validatePartsGate and is enforced by the render path for
  // effort-budgeted scenes; validateScene alone does not require a
  // parts list, so legacy scenes without an effort block still pass.
  if (scene.parts !== undefined) {
    const nodeIds = new Set(nodes.map((n) => n.id));
    scene.parts.forEach((p, i) => {
      if (!p || typeof p !== "object") return add("PARTS_MISSING", ["parts", i], "part must be an object");
      if (p.frames !== undefined && Number.isInteger(p.frames.in) && Number.isInteger(p.frames.out)) {
        if (p.frames.out <= p.frames.in) add("PARTS_MISSING", ["parts", i, "frames"], `out ${p.frames.out} must exceed in ${p.frames.in}`);
        if (p.frames.out > meta.duration) add("PARTS_MISSING", ["parts", i, "frames"], `out ${p.frames.out} is beyond duration ${meta.duration}`);
      }
      if (p.bboxPct !== undefined && (typeof p.bboxPct !== "number" || p.bboxPct <= 0 || p.bboxPct > 100)) {
        add("PARTS_MISSING", ["parts", i, "bboxPct"], `bboxPct must be in (0, 100], got ${JSON.stringify(p.bboxPct)}`);
      }
      if (Array.isArray(p.nodes)) {
        p.nodes.forEach((nid) => {
          if (!nodeIds.has(nid) && !(p.uncertain === true)) {
            add("PARTS_MISSING", ["parts", i, "nodes"], `part "${p.id}" names node "${nid}", which is not in the scene`);
          }
        });
      }
    });
  }
  // U4 audio: cue files must be relative local paths under the scene
  // directory, frames must sit inside the duration, volume 0 to 1.
  // Captions need start before end, both inside the duration.
  if (scene.audio !== undefined) {
    scene.audio.forEach((c, i) => {
      if (typeof c.file !== "string" || c.file.length === 0) add("PROP_TYPE", ["audio", i, "file"], "cue file must be a non-empty string");
      else if (/^[A-Za-z][A-Za-z0-9+.-]*:/.test(c.file) || c.file.startsWith("/") || c.file.includes("\\") || c.file.split("/").includes("..")) add("PROP_TYPE", ["audio", i, "file"], `cue file "${c.file}" must be a relative local path, no URL, absolute path, backslash, or parent traversal`);
      if (!Number.isInteger(c.frame) || c.frame < 0 || c.frame >= meta.duration) add("KEY_RANGE", ["audio", i, "frame"], `cue frame ${c.frame} is outside [0, ${meta.duration})`);
      if (c.volume !== undefined && (typeof c.volume !== "number" || c.volume < 0 || c.volume > 1)) add("PROP_TYPE", ["audio", i, "volume"], `volume ${c.volume} must be between 0 and 1`);
    });
  }
  if (scene.captions !== undefined) {
    scene.captions.forEach((c, i) => {
      if (!Number.isInteger(c.startFrame) || c.startFrame < 0 || c.startFrame >= meta.duration) add("KEY_RANGE", ["captions", i, "startFrame"], `caption startFrame ${c.startFrame} is outside [0, ${meta.duration})`);
      if (!Number.isInteger(c.endFrame) || c.endFrame <= 0 || c.endFrame > meta.duration) add("KEY_RANGE", ["captions", i, "endFrame"], `caption endFrame ${c.endFrame} is outside (0, ${meta.duration}]`);
      if (Number.isInteger(c.startFrame) && Number.isInteger(c.endFrame) && c.endFrame <= c.startFrame) add("KEY_RANGE", ["captions", i, "endFrame"], `endFrame ${c.endFrame} must exceed startFrame ${c.startFrame}`);
      if (typeof c.text !== "string" || c.text.length === 0) add("PROP_TYPE", ["captions", i, "text"], "caption text must be a non-empty string");
    });
  }
  // Scene camera: zoom must be above 0 (the schema also enforces
  // this). The center is NOT capped to the canvas (GAP-03): a pan
  // across a wide world moves the center past the canvas edge, and
  // the scene format declares no world bounds to cap to instead.
  if (scene.camera !== undefined) {
    const cam = scene.camera;
    if (!(cam.zoom > 0)) add("PROP_TYPE", ["camera", "zoom"], `zoom must be greater than 0, got ${cam.zoom}`);
  }
  // palette.ground may be a gradient: its stop colours must resolve like any flat colour.
  const ground = palette.ground;
  if (ground && typeof ground === "object" && Array.isArray(ground.stops)) {
    ground.stops.forEach((s, j) => {
      if (resolveColor(s.color, palette) === null) {
        add("PROP_TYPE", ["palette", "ground", "stops", j, "color"], `"${s.color}" is not a palette name or #rrggbb`);
      }
    });
  }
  const byId = new Map();
  nodes.forEach((n, i) => {
    if (n.id === "camera") add("PROP_TYPE", ["nodes", i, "id"], `node id "camera" is reserved for the scene camera`);
    if (byId.has(n.id)) add("DUP_ID", ["nodes", i, "id"], `node id "${n.id}" already used at /nodes/${byId.get(n.id).index}`);
    else byId.set(n.id, { node: n, index: i });
  });
  const seenEvents = new Set();
  events.forEach((e, i) => {
    if (seenEvents.has(e.id)) add("DUP_ID", ["events", i, "id"], `event id "${e.id}" already used`);
    seenEvents.add(e.id);
    if (e.f > meta.duration) add("KEY_RANGE", ["events", i, "f"], `frame ${e.f} beyond duration ${meta.duration}`);
  });

  checkParents(nodes, byId, add);
  const baseStates = new Map();
  nodes.forEach((n, i) => {
    const base = {
      z: n.z,
      ...flatten(n.box, "box"),
      ...flatten({ ...TRANSFORM_DEFAULTS, ...(n.transform || {}) }, "transform"),
      "visible.in": n.visible ? n.visible.in : 0,
      "visible.out": n.visible ? n.visible.out : meta.duration,
      ...flatten(n.props, "props"),
    };
    baseStates.set(n.id, base);
    if (n.visible && n.visible.out <= n.visible.in) add("KEY_RANGE", ["nodes", i, "visible"], "out must be greater than in");
    if (n.visible && n.visible.out > meta.duration) add("KEY_RANGE", ["nodes", i, "visible", "out"], `frame ${n.visible.out} beyond duration ${meta.duration}`);
    for (const p of COLOR_PATHS) {
      if (p in base && base[p] !== "none" && resolveColor(base[p], palette) === null) {
        add("PROP_TYPE", ["nodes", i, ...p.split(".")], `"${base[p]}" is not a palette name or #rrggbb`);
      }
    }
    if (n.type === "shape") {
      if (n.props.reveal !== undefined && !canReveal(n)) {
        add("PROP_TYPE", ["nodes", i, "props", "reveal"], "reveal needs one stroked path");
      }
      // Gradient fill: flattened base has props.fill.* leaves, so the COLOR_PATHS
      // loop above skips it; check each stop colour resolves instead.
      const fill = n.props.fill;
      if (fill && typeof fill === "object") {
        (fill.stops || []).forEach((s, j) => {
          if (resolveColor(s.color, palette) === null) {
            add("PROP_TYPE", ["nodes", i, "props", "fill", "stops", j, "color"], `"${s.color}" is not a palette name or #rrggbb`);
          }
        });
      }
      if (n.props.glow && resolveColor(n.props.glow.color, palette) === null) {
        add("PROP_TYPE", ["nodes", i, "props", "glow", "color"], `"${n.props.glow.color}" is not a palette name or #rrggbb`);
      }
    }
    if (n.type === "text") checkText(n, i, fonts, byId, add);
    if (n.type === "map" || n.type === "chart") checkCompanion(n, i, add, warnings);
    // U1 drawing and physics: per-node style id and physics params.
    if (n.props && n.props.style !== undefined && !STYLE_IDS.includes(n.props.style)) {
      add("PROP_TYPE", ["nodes", i, "props", "style"], `unknown drawing style "${n.props.style}"`);
    }
    if (n.physics !== undefined) checkPhysics(n.physics, i, meta, add);
    // U2 world and rig: per-node depth plane and IK rig spec.
    if (n.depth !== undefined && !(n.depth > 0)) {
      add("PROP_TYPE", ["nodes", i, "depth"], `depth must be greater than 0, got ${n.depth}`);
    }
    if (n.rig !== undefined) checkRig(n.rig, i, meta, add);
  });
  // LUT palette nodes: rows share one length, row 0 entries are
  // unique columns, names match rows, targets exist and are not the
  // palette node itself, and every colour a target uses at day sits
  // in row 0, or it would have no column to map from.
  const HEX_RE = /^#[0-9a-fA-F]{6}$/;
  nodes.forEach((n, i) => {
    if (n.type !== "palette") return;
    const at = (...rest) => ["nodes", i, "props", ...rest];
    const rows = n.props.rows;
    if (!Array.isArray(rows) || rows.length < 2) {
      add("PROP_TYPE", at("rows"), "LUT rows must be an array of at least 2 rows");
      return;
    }
    const width = Array.isArray(rows[0]) ? rows[0].length : 0;
    const row0 = new Set();
    rows.forEach((row, r) => {
      if (!Array.isArray(row)) return add("PROP_TYPE", at("rows", r), `row ${r} must be an array of #rrggbb colours`);
      if (row.length !== width) add("PROP_TYPE", at("rows", r), `row ${r} holds ${row.length} colours, row 0 holds ${width}`);
      row.forEach((c, col) => {
        if (typeof c !== "string" || !HEX_RE.test(c)) add("PROP_TYPE", at("rows", r, col), `"${c}" is not a #rrggbb colour`);
        if (r === 0) {
          if (row0.has(c.toLowerCase())) add("PROP_TYPE", at("rows", 0, col), `row 0 repeats colour "${c}", one column per colour`);
          row0.add(c.toLowerCase());
        }
      });
    });
    if (n.props.rowNames !== undefined && (!Array.isArray(n.props.rowNames) || n.props.rowNames.length !== rows.length)) {
      add("PROP_TYPE", at("rowNames"), `rowNames holds ${n.props.rowNames.length} names, rows holds ${rows.length} rows`);
    }
    if (n.props.timeOfDay !== undefined && (typeof n.props.timeOfDay !== "number" || n.props.timeOfDay < 0 || n.props.timeOfDay > 5)) {
      add("PROP_TYPE", at("timeOfDay"), `timeOfDay ${n.props.timeOfDay} must be a number in [0, 5]`);
    }
    const targets = Array.isArray(n.props.targets) && n.props.targets.length > 0
      ? n.props.targets
      : nodes.filter((m) => m.type === "shape").map((m) => m.id);
    const seenTargets = new Set();
    targets.forEach((tid) => {
      if (seenTargets.has(tid)) add("PROP_TYPE", at("targets"), `target "${tid}" is listed twice`);
      seenTargets.add(tid);
      if (tid === n.id) add("PROP_TYPE", at("targets"), "a palette node cannot target itself");
      else if (!byId.has(tid)) add("PROP_TYPE", at("targets"), `target "${tid}" is not a node in the scene`);
    });
    const inRow0 = (v) => {
      const hex = resolveColor(v, palette);
      return hex !== null && row0.has(hex);
    };
    for (const tid of targets) {
      const target = byId.get(tid)?.node;
      if (!target) continue;
      const ti = byId.get(tid).index;
      for (const p of COLOR_PATHS) {
        const v = flatten(target.props, "props")[p];
        if (v !== undefined && v !== "none" && !inRow0(v)) {
          add("PROP_TYPE", ["nodes", ti, ...p.split(".")], `"${v}" is not in LUT row 0, so it has no column`);
        }
      }
      if (target.props.glow && !inRow0(target.props.glow.color)) {
        add("PROP_TYPE", ["nodes", ti, "props", "glow", "color"], `"${target.props.glow.color}" is not in LUT row 0, so it has no column`);
      }
    }
    for (const track of timeline) {
      if (track.node === n.id) continue;
      const target = byId.get(track.node)?.node;
      if (!target || !targets.includes(track.node)) continue;
      if (!COLOR_PATHS.includes(track.prop)) continue;
      track.keys.forEach((k, j) => {
        if (!inRow0(k.v)) add("PROP_TYPE", ["timeline", timeline.indexOf(track), "keys", j, "v"], `"${k.v}" is not in LUT row 0, so it has no column`);
      });
    }
  });
  // Stack nodes: sheet path stays local, slice grid is positive
  // integers, squash is (0, 1], spacing is at least 0, scale is
  // (0, 32], angle is in [-360, 360]. The sheet size itself is
  // checked at compile time, where the file is read.
  nodes.forEach((n, i) => {
    if (n.type !== "stack") return;
    const at = (...rest) => ["nodes", i, "props", ...rest];
    const p = n.props;
    if (typeof p.src !== "string" || p.src.length === 0) {
      add("PROP_TYPE", at("src"), "stack src must be a non-empty string");
    } else if (/^[A-Za-z][A-Za-z0-9+.-]*:/.test(p.src) || p.src.startsWith("/") || p.src.includes("\\") || p.src.split("/").includes("..")) {
      add("PROP_TYPE", at("src"), `stack src "${p.src}" must be a relative local path, no URL, absolute path, backslash, or parent traversal`);
    }
    if (!Number.isInteger(p.sliceCount) || p.sliceCount < 1 || p.sliceCount > 256) {
      add("PROP_TYPE", at("sliceCount"), `sliceCount ${p.sliceCount} must be an integer in [1, 256]`);
    }
    if (!Number.isInteger(p.sliceW) || p.sliceW < 1) add("PROP_TYPE", at("sliceW"), `sliceW ${p.sliceW} must be an integer of at least 1`);
    if (!Number.isInteger(p.sliceH) || p.sliceH < 1) add("PROP_TYPE", at("sliceH"), `sliceH ${p.sliceH} must be an integer of at least 1`);
    if (p.squash !== undefined && (typeof p.squash !== "number" || !(p.squash > 0) || p.squash > 1)) {
      add("PROP_TYPE", at("squash"), `squash ${p.squash} must be a number in (0, 1]`);
    }
    if (p.spacing !== undefined && (typeof p.spacing !== "number" || p.spacing < 0)) {
      add("PROP_TYPE", at("spacing"), `spacing ${p.spacing} must be a number of at least 0`);
    }
    if (p.scale !== undefined && (typeof p.scale !== "number" || !(p.scale > 0) || p.scale > 32)) {
      add("PROP_TYPE", at("scale"), `scale ${p.scale} must be a number in (0, 32]`);
    }
    if (p.angle !== undefined && (typeof p.angle !== "number" || p.angle < -360 || p.angle > 360)) {
      add("PROP_TYPE", at("angle"), `angle ${p.angle} must be a number in [-360, 360]`);
    }
  });
  const seenTracks = new Set();
  const cameraCenterProps = new Set();
  timeline.forEach((track, i) => {
    const id = `${track.node}\u0000${track.prop}`;
    if (seenTracks.has(id)) add("PROP_TYPE", ["timeline", i], `second track for ${track.node} ${track.prop}`);
    seenTracks.add(id);
    if (track.node === "camera" && track.prop.startsWith("center")) {
      // "center" sets both axes, so it must not share the track list
      // with "center.x" or "center.y". The two axis tracks may pair.
      if (track.prop === "center" && (cameraCenterProps.has("center.x") || cameraCenterProps.has("center.y"))) {
        add("PROP_TYPE", ["timeline", i, "prop"], `camera "center" track conflicts with a "center.x" or "center.y" track`);
      }
      if ((track.prop === "center.x" || track.prop === "center.y") && cameraCenterProps.has("center")) {
        add("PROP_TYPE", ["timeline", i, "prop"], `camera "${track.prop}" track conflicts with a "center" track`);
      }
      cameraCenterProps.add(track.prop);
    }
    checkTrack(track, i, byId, baseStates, palette, meta, add);
  });
  return { errors, warnings };
}

function checkPhysics(phys, i, meta, add) {
  const at = (...rest) => ["nodes", i, "physics", ...rest];
  if (phys === null || typeof phys !== "object" || Array.isArray(phys)) {
    return add("PROP_TYPE", at(), "physics must be an object with spring and/or bounce");
  }
  if (phys.spring === undefined && phys.bounce === undefined) {
    return add("PROP_TYPE", at(), "physics needs a spring and/or a bounce");
  }
  const num = (v, path) => {
    if (v !== undefined && (typeof v !== "number" || !Number.isFinite(v))) add("PROP_TYPE", path, `must be a finite number, got ${JSON.stringify(v)}`);
  };
  if (phys.spring !== undefined) {
    for (const k of ["from", "to", "mass", "stiffness", "damping", "initialVelocity"]) num(phys.spring[k], at("spring", k));
    if (phys.spring.mass !== undefined && !(phys.spring.mass > 0)) add("PROP_TYPE", at("spring", "mass"), "mass must be greater than 0");
    if (phys.spring.stiffness !== undefined && !(phys.spring.stiffness > 0)) add("PROP_TYPE", at("spring", "stiffness"), "stiffness must be greater than 0");
    if (phys.spring.damping !== undefined && phys.spring.damping < 0) add("PROP_TYPE", at("spring", "damping"), "damping must not be negative");
  }
  if (phys.bounce !== undefined) {
    for (const k of ["gravity", "initialVy", "floorY", "restitution", "squashAmount"]) num(phys.bounce[k], at("bounce", k));
    if (phys.bounce.startFrame !== undefined && (!Number.isInteger(phys.bounce.startFrame) || phys.bounce.startFrame > meta.duration)) {
      add("KEY_RANGE", at("bounce", "startFrame"), `startFrame ${phys.bounce.startFrame} is beyond duration ${meta.duration}`);
    }
    if (phys.bounce.restitution !== undefined && (phys.bounce.restitution < 0 || phys.bounce.restitution > 1)) {
      add("PROP_TYPE", at("bounce", "restitution"), "restitution must be between 0 and 1");
    }
    if (phys.bounce.squashAmount !== undefined && (phys.bounce.squashAmount < 0 || phys.bounce.squashAmount > 1)) {
      add("PROP_TYPE", at("bounce", "squashAmount"), "squashAmount must be between 0 and 1");
    }
  }
}

function checkRig(rig, i, meta, add) {
  const at = (...rest) => ["nodes", i, "rig", ...rest];
  if (rig === null || typeof rig !== "object" || Array.isArray(rig)) {
    return add("PROP_TYPE", at(), "rig must be an object with role, shoulder, L1, L2, targets, and frames");
  }
  const num = (v, path) => {
    if (v !== undefined && (typeof v !== "number" || !Number.isFinite(v))) add("PROP_TYPE", path, `must be a finite number, got ${JSON.stringify(v)}`);
  };
  num(rig.L1, at("L1"));
  num(rig.L2, at("L2"));
  num(rig.figureHeight, at("figureHeight"));
  if (rig.L1 !== undefined && !(rig.L1 > 0)) add("PROP_TYPE", at("L1"), "L1 must be greater than 0");
  if (rig.L2 !== undefined && !(rig.L2 > 0)) add("PROP_TYPE", at("L2"), "L2 must be greater than 0");
  if (rig.figureHeight !== undefined && !(rig.figureHeight > 0)) add("PROP_TYPE", at("figureHeight"), "figureHeight must be greater than 0");
  // Arm lengths must pass the rig module's own range check, so the
  // page IK never throws on a validated scene.
  if (rig.figureHeight !== undefined && rig.L1 > 0 && rig.L2 > 0) {
    const lo1 = 0.11 * rig.figureHeight;
    const hi1 = 0.15 * rig.figureHeight;
    const lo2 = 0.10 * rig.figureHeight;
    const hi2 = 0.14 * rig.figureHeight;
    if (rig.L1 < lo1 || rig.L1 > hi1) add("PROP_TYPE", at("L1"), `L1 ${rig.L1} is outside 0.11-0.15 of figure height ${rig.figureHeight}`);
    if (rig.L2 < lo2 || rig.L2 > hi2) add("PROP_TYPE", at("L2"), `L2 ${rig.L2} is outside 0.10-0.14 of figure height ${rig.figureHeight}`);
  }
  if (rig.startFrame !== undefined && rig.endFrame !== undefined && rig.endFrame < rig.startFrame) {
    add("KEY_RANGE", at("endFrame"), `endFrame ${rig.endFrame} is before startFrame ${rig.startFrame}`);
  }
  if (rig.endFrame !== undefined && rig.endFrame > meta.duration) {
    add("KEY_RANGE", at("endFrame"), `endFrame ${rig.endFrame} is beyond duration ${meta.duration}`);
  }
  // Targets must be reachable, or solveTwoBone would clamp the hand
  // and reached would be false. The proof needs reached true.
  for (const key of ["targetFrom", "targetTo"]) {
    const t = rig[key];
    if (t && typeof t.x === "number" && typeof t.y === "number") {
      if (Math.hypot(t.x, t.y) > 1) add("PROP_TYPE", at(key), `target distance ${Math.hypot(t.x, t.y).toFixed(3)} exceeds 1, the hand cannot reach it`);
    }
  }
  if (rig.secondaryLag !== undefined && (rig.secondaryLag < 0 || rig.secondaryLag > 1)) {
    add("PROP_TYPE", at("secondaryLag"), "secondaryLag must be between 0 and 1");
  }
}

function checkParents(nodes, byId, add) {
  const inReportedCycle = new Set();
  nodes.forEach((n, i) => {
    if (n.parent === null) return;
    if (!byId.has(n.parent)) return add("BAD_PARENT", ["nodes", i, "parent"], `parent "${n.parent}" does not exist`);
    const chain = [];
    let cur = n.id;
    while (cur !== null && !chain.includes(cur) && byId.has(cur)) {
      chain.push(cur);
      cur = byId.get(cur).node.parent;
    }
    if (cur !== null && byId.has(cur) && chain.includes(cur) && !inReportedCycle.has(n.id)) {
      const cycle = chain.slice(chain.indexOf(cur));
      cycle.forEach((id) => inReportedCycle.add(id));
      if (cycle.includes(n.id)) add("PARENT_CYCLE", ["nodes", i, "parent"], `parent chain loops: ${[...cycle, cur].join(" > ")}`);
    }
  });
}

function checkText(n, i, fonts, byId, add) {
  const { family, weight } = n.props.font;
  if (!fonts.some((f) => f.family === family && f.weight === weight)) {
    add("UNKNOWN_FONT", ["nodes", i, "props", "font"], `font "${family}" weight ${weight} is not declared in fonts`);
  }
  const ground = n.props.ground;
  if (ground !== undefined && byId.get(ground)?.node.type !== "shape") {
    add("PROP_TYPE", ["nodes", i, "props", "ground"], `ground "${ground}" must be the id of a shape node`);
  }
  if (n.props.kinetic !== undefined) {
    const file = new URL("../text/text.schema.json", import.meta.url);
    const schema = JSON.parse(readFileSync(file, "utf8"));
    for (const e of checkSchema(schema, n.props.kinetic, { path: ["nodes", i, "props", "kinetic"] })) add(e.code, e.path, e.message);
  }
}

function checkCompanion(n, i, add, warnings) {
  const file = new URL(COMPANIONS[n.type], import.meta.url);
  if (!existsSync(fileURLToPath(file))) {
    warnings.push({ code: "UNCHECKED_PROPS", path: pointer(["nodes", i, "props"]), message: `no ${COMPANIONS[n.type].slice(3)} yet, ${n.type} props not checked` });
    return;
  }
  const schema = JSON.parse(readFileSync(file, "utf8"));
  for (const e of checkSchema(schema, n.props, { path: ["nodes", i, "props"] })) add(e.code, e.path, e.message);
}

const CAMERA_PROPS = new Set(["zoom", "center", "center.x", "center.y"]);

/** Camera track value range: zoom above 0; the center is uncapped (GAP-03). */
function checkCameraValue(track, i, j, meta, add) {
  const at = (...rest) => ["timeline", i, "keys", j, ...rest];
  const v = track.keys[j].v;
  if (track.prop === "zoom") {
    if (typeof v !== "number" || !(v > 0)) add("PROP_TYPE", at("v"), `camera zoom must be greater than 0, got ${JSON.stringify(v)}`);
  } else if (track.prop === "center") {
    if (!Array.isArray(v) || v.length !== 2 || v.some((x) => typeof x !== "number")) {
      add("PROP_TYPE", at("v"), `camera center must be [x, y] numbers, got ${JSON.stringify(v)}`);
    }
  } else if (track.prop === "center.x") {
    if (typeof v !== "number") add("PROP_TYPE", at("v"), `center x must be a number, got ${JSON.stringify(v)}`);
  } else if (track.prop === "center.y") {
    if (typeof v !== "number") add("PROP_TYPE", at("v"), `center y must be a number, got ${JSON.stringify(v)}`);
  }
}

function canReveal(node) {
  const p = node.props;
  return node.type === "shape" && p.kind === "path" && p.stroke &&
    (p.points?.length || (p.d?.match(/[Mm]/g) || []).length === 1);
}

function checkTrack(track, i, byId, baseStates, palette, meta, add) {
  const duration = meta.duration;
  const at = (...rest) => ["timeline", i, ...rest];
  if (track.node === "camera") {
    if (!CAMERA_PROPS.has(track.prop)) return add("UNKNOWN_FIELD", at("prop"), `camera has no animatable prop "${track.prop}"`);
    track.keys.forEach((k, j) => {
      if (j === 0 && k.ease !== undefined) add("PROP_TYPE", at("keys", j, "ease"), "first key must not carry ease");
      if (j > 0 && k.f <= track.keys[j - 1].f) add("KEY_ORDER", at("keys", j, "f"), `frame ${k.f} does not exceed previous key ${track.keys[j - 1].f}`);
      if (k.f > duration) add("KEY_RANGE", at("keys", j, "f"), `frame ${k.f} beyond duration ${duration}`);
      checkCameraValue(track, i, j, meta, add);
    });
    return;
  }
  const entry = byId.get(track.node);
  if (!entry) return add("PROP_TYPE", at("node"), `no node with id "${track.node}"`);
  // LUT palette node: rows, targets, and rowNames are static tables,
  // never animated. timeOfDay is the one animated prop, in [0, 5].
  if (entry.node.type === "palette") {
    if (track.prop === "props.rows" || track.prop === "props.targets" || track.prop === "props.rowNames") {
      return add("PROP_TYPE", at("prop"), `LUT ${track.prop.slice(6)} is static, it has no animatable track`);
    }
    if (track.prop === "props.timeOfDay") {
      track.keys.forEach((k, j) => {
        if (typeof k.v !== "number" || k.v < 0 || k.v > 5) {
          add("PROP_TYPE", at("keys", j, "v"), `timeOfDay ${k.v} must be a number in [0, 5]`);
        }
      });
    }
  }
  // Stack node: src, sliceCount, sliceW, sliceH, squash, spacing,
  // and scale are static tables, never animated. Angle is the one
  // animated prop, in [-360, 360].
  if (entry.node.type === "stack") {
    const STATIC_STACK = ["props.src", "props.sliceCount", "props.sliceW", "props.sliceH", "props.squash", "props.spacing", "props.scale"];
    if (STATIC_STACK.includes(track.prop)) {
      return add("PROP_TYPE", at("prop"), `stack ${track.prop.slice(6)} is static, it has no animatable track`);
    }
    if (track.prop === "props.angle") {
      track.keys.forEach((k, j) => {
        if (typeof k.v !== "number" || k.v < -360 || k.v > 360) {
          add("PROP_TYPE", at("keys", j, "v"), `angle ${k.v} must be a number in [-360, 360]`);
        }
      });
    }
  }
  // U1 drawing: style is static at compile time, never animated. A
  // track on it would be silently ignored, so it fails loudly here.
  if (track.prop === "props.style") return add("PROP_TYPE", at("prop"), `drawing style is static, it has no animatable track`);
  // box.x / box.y tracks are silently ignored: the runtime positions
  // a node from node.box plus transform.x / transform.y only
  // (runtime.mjs seek), so a box.x track never moves anything. The
  // v1 Great Wall walker never moved for exactly this reason. Fail
  // loudly here, the way props.style tracks already fail. box.w and
  // box.h tracks DO work, the runtime writes the sampled size to
  // rect and ellipse divs, so they stay allowed.
  if (track.prop === "box.x" || track.prop === "box.y") {
    const axis = track.prop === "box.x" ? "transform.x" : "transform.y";
    return add("PROP_TYPE", at("prop"), `box position is static, it has no animatable track; move with ${axis} instead`);
  }
  if (track.prop === "props.reveal") {
    if (!canReveal(entry.node)) add("PROP_TYPE", at("prop"), "reveal needs one stroked path");
    track.keys.forEach(({ v }, j) => {
      if (!(typeof v === "number" && v >= 0 && v <= 1))
        add("PROP_TYPE", at("keys", j, "v"), "reveal must be in [0, 1]");
    });
  }
  const base = baseStates.get(track.node);
  const opaque = entry.node.type === "map" || entry.node.type === "chart";
  const allowed = opaque ? null : schemaLeaves({ $ref: `#/$defs/${PROPS_DEFS[entry.node.type]}` });
  const known = FIXED_PATHS.has(track.prop) || track.prop in base || (opaque && track.prop.startsWith("props.")) || (allowed && track.prop in allowed);
  if (!known) return add("UNKNOWN_FIELD", at("prop"), `node "${track.node}" (${entry.node.type}) has no animatable prop "${track.prop}"`);

  const isColor = COLOR_PATHS.includes(track.prop);
  const baseKind = track.prop in base ? kindOf(base[track.prop], isColor) : null;
  let trackKind = baseKind;
  track.keys.forEach((k, j) => {
    if (j === 0 && k.ease !== undefined) add("PROP_TYPE", at("keys", j, "ease"), "first key must not carry ease");
    if (j > 0 && k.f <= track.keys[j - 1].f) add("KEY_ORDER", at("keys", j, "f"), `frame ${k.f} does not exceed previous key ${track.keys[j - 1].f}`);
    if (k.f > duration) add("KEY_RANGE", at("keys", j, "f"), `frame ${k.f} beyond duration ${duration}`);
    if (isColor && resolveColor(k.v, palette) === null) return add("PROP_TYPE", at("keys", j, "v"), `"${k.v}" is not a palette name or #rrggbb`);
    const kind = kindOf(k.v, isColor);
    trackKind ??= kind;
    if (kind !== trackKind) add("PROP_TYPE", at("keys", j, "v"), `value is ${kind}, track is ${trackKind}`);
  });
}

/** @param {string} file @returns {any} */
export const loadScene = (file) => JSON.parse(readFileSync(file, "utf8"));

function main(argv) {
  const file = argv[2];
  if (!file) {
    console.error("usage: node src/scene/validate.mjs <scene.json>");
    return 2;
  }
  let scene;
  try {
    scene = loadScene(file);
  } catch (err) {
    console.error(`SCENE_UNREADABLE ${file} ${err.message}`);
    return 2;
  }
  const { errors, warnings } = validateScene(scene);
  for (const w of warnings) console.error(`WARN ${w.code} ${w.path} ${w.message}`);
  if (errors.length) {
    for (const e of errors) console.log(`${e.code} ${e.path || "/"} ${e.message}`);
    if (errors.length >= MAX_ERRORS) console.log(`stopped after ${MAX_ERRORS} errors`);
    return 1;
  }
  console.log(`OK ${scene.meta.id} ${scene.meta.duration} frames ${sceneFps(scene)} fps`);
  return 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) process.exitCode = main(process.argv);
