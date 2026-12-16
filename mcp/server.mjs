// server.mjs — Headless Motion MCP server (stdio).
//
// A developer utility for the engine in this repo. It wraps real
// engine modules and exposes six tools:
//
//   list_characters  src/draw/factory.mjs + factory-fixtures.mjs,
//                    body-plan.mjs (families), rig.mjs (poses),
//                    face.mjs (expressions)
//   render_character src/draw/factory.mjs renderFactoryCharacter
//   render_browser browser/headless.mjs (silent WebM)
//   render_scene     src/renderer/render.mjs renderScene (one
//                    poster frame, frames kept, plus the 1-frame
//                    video and render report the pipeline writes)
//   run_checks       src/draw/factory.mjs checkFactoryCharacter
//                    (DV-1 face, DV-2 hand, DV-3 foot, DV-4 marking)
//                    plus src/draw/body-family-check.mjs
//                    checkBodyFamilies for the character's family
//   list_library     src/world/code-locations.mjs,
//                    src/world/code-props.mjs, src/motion/clips.mjs
//
// This server contains no content review and makes no judgement
// about what it is asked to render: outputs are whatever the
// engine code produces for the inputs given. See README.md.
//
// Transport: stdio, via the official @modelcontextprotocol/sdk.
// Nothing but MCP protocol traffic goes to stdout; diagnostics
// go to stderr.

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { buildCharacter, renderFactoryCharacter, checkFactoryCharacter } from "../src/draw/factory.mjs";
import { FACTORY_SPECS } from "../src/draw/factory-fixtures.mjs";
import { FAMILIES, bodyPlan } from "../src/draw/body-plan.mjs";
import { checkBodyFamilies } from "../src/draw/body-family-check.mjs";
import { POSE_PRESETS } from "../src/draw/rig.mjs";
import { EXPRESSIONS } from "../src/draw/face.mjs";
import { buildAllCodeLocations } from "../src/world/code-locations.mjs";
import { buildAllProps } from "../src/world/code-props.mjs";
import { CLIPS, COMBINATIONS } from "../src/motion/clips.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(HERE, "..");
const OUT_DIR = join(HERE, "out");

const POSE_NAMES = Object.keys(POSE_PRESETS);
const EXPRESSION_NAMES = Object.keys(EXPRESSIONS);

// Resolve a tool call's character argument to a built definition.
// Accepts a full one-line factory spec, or the name of one of the
// fixture characters in FACTORY_SPECS. Engine errors (FACTORY_SPEC,
// BODY_FAMILY, ...) propagate with their named messages intact.
function resolveCharacter({ spec, name }) {
  if (spec) return { def: buildCharacter(spec), line: spec };
  if (name) {
    const line = FACTORY_SPECS.find((s) => s.startsWith(`name=${name} `) || s === `name=${name}`);
    if (!line) {
      const known = FACTORY_SPECS.map((s) => s.split(" ")[0].slice(5)).join(", ");
      throw new Error(`UNKNOWN_CHARACTER "${name}"; fixture characters: ${known}; or pass a full spec line`);
    }
    return { def: buildCharacter(line), line };
  }
  throw new Error("NO_CHARACTER: pass either spec (a one-line factory spec) or name (a fixture character)");
}

function characterSummary(def, line) {
  return {
    name: def.spec.name,
    family: def.spec.family,
    clothing: def.spec.clothing,
    age: def.spec.age,
    markings: def.spec.markings,
    identityHash: def.identityHash,
    spec: line,
  };
}

// MCP result helpers. Tool results are JSON text; a thrown engine
// error becomes an isError result carrying the named error message,
// never a transport failure.
function ok(payload) {
  return { content: [{ type: "text", text: JSON.stringify(payload, null, 2) }] };
}
function fail(err) {
  return { content: [{ type: "text", text: `ERROR: ${err.message ?? String(err)}` }], isError: true };
}
function wrap(fn) {
  return async (args) => {
    try {
      return ok(await fn(args ?? {}));
    } catch (err) {
      return fail(err);
    }
  };
}

const server = new McpServer({ name: "headless-motion", version: "0.1.0" });

server.registerTool(
  "list_characters",
  {
    title: "List characters",
    description:
      "List the character factory's fixture characters (name, family, identity hash, spec line), the body families, the pose presets, and the face expressions the engine can draw. Any valid one-line factory spec can also be built on demand by render_character and run_checks.",
    inputSchema: {},
  },
  wrap(async () => {
    const characters = FACTORY_SPECS.map((line) => characterSummary(buildCharacter(line), line));
    const families = Object.fromEntries(
      Object.entries(FAMILIES).map(([name, fam]) => [
        name,
        {
          headRatio: fam.headRatio,
          trunkAspect: fam.trunkAspect,
          limbToTrunk: fam.limbToTrunk,
          tailToTrunk: fam.tailToTrunk,
          muzzleLength: fam.muzzleLength,
          earShapes: fam.earShapes ?? fam.ears ?? null,
        },
      ]),
    );
    return { characters, families, poses: POSE_NAMES, expressions: EXPRESSION_NAMES };
  }),
);

server.registerTool(
  "render_character",
  {
    title: "Render a character",
    description:
      "Build a character with the factory (from a one-line spec or a fixture character name) and render it in a named pose through the draw pipeline. Returns the SVG markup, the character's identity hash, its bounding box, and the path of the SVG file written under mcp/out/.",
    inputSchema: {
      spec: z.string().optional().describe("One-line factory spec, e.g. \"name=pip family=milo head=1.85 ...\". Takes precedence over name."),
      name: z.string().optional().describe("Fixture character name (see list_characters)."),
      pose: z.string().optional().describe(`Pose preset: ${POSE_NAMES.join(", ")}. Default stand.`),
      expression: z.string().optional().describe(`Face expression: ${EXPRESSION_NAMES.join(", ")}. Default neutral.`),
      U: z.number().int().positive().optional().describe("Character size unit. Default comes from the spec's age read."),
    },
  },
  wrap(async ({ spec, name, pose = "stand", expression, U }) => {
    const { def, line } = resolveCharacter({ spec, name });
    const built = U ? buildCharacter(line, U) : def;
    const out = renderFactoryCharacter(built, pose, expression ? { expression } : {});
    mkdirSync(OUT_DIR, { recursive: true });
    const file = join(OUT_DIR, `${built.spec.name}-${pose}.svg`);
    writeFileSync(file, out.svg, "utf8");
    return {
      name: built.spec.name,
      identityHash: out.identityHash,
      pose: out.pose,
      bbox: out.bbox,
      svgFile: file,
      svgBytes: Buffer.byteLength(out.svg, "utf8"),
      svg: out.svg,
    };
  }),
);

server.registerTool(
  "run_checks",
  {
    title: "Run drawing checks",
    description:
      "Run the engine's drawing checkers on one character: DV-1 face model, DV-2 hand and grip, DV-3 foot, DV-4 markings (via checkFactoryCharacter), plus the DV-6 body family checker graded with this character's own plan in its family slot. Returns ok flags and every finding with its named fault.",
    inputSchema: {
      spec: z.string().optional().describe("One-line factory spec. Takes precedence over name."),
      name: z.string().optional().describe("Fixture character name (see list_characters)."),
      U: z.number().int().positive().optional().describe("Character size unit for the family checker. Default 128."),
    },
  },
  wrap(async ({ spec, name, U = 128 }) => {
    const { def } = resolveCharacter({ spec, name });
    const character = checkFactoryCharacter(def);
    const plans = Object.fromEntries(Object.keys(FAMILIES).map((f) => [f, bodyPlan(U, { family: f })]));
    plans[def.spec.family] = def.plan;
    const family = checkBodyFamilies({ U, plans });
    return {
      name: def.spec.name,
      identityHash: def.identityHash,
      ok: character.ok && family.ok,
      characterChecks: { ok: character.ok, findings: character.findings },
      familyCheck: {
        ok: family.ok,
        findings: family.findings,
        perFamily: Object.fromEntries(
          Object.entries(family.perFamily).map(([f, r]) => [
            f,
            {
              checkerPass: r.checkerPass,
              dv1: r.dv1?.findings ?? null,
              dv2: r.dv2?.findings ?? null,
              dv3: r.dv3?.findings ?? null,
              dv4: r.dv4?.findings ?? null,
            },
          ]),
        ),
      },
    };
  }),
);

server.registerTool(
  "list_library",
  {
    title: "List library assets",
    description:
      "List the engine's code-drawn library: locations (with floor line and layer count), props (with size, grasp point, and palette slot), motion clips, and named clip combinations.",
    inputSchema: {},
  },
  wrap(async () => {
    const locations = buildAllCodeLocations().map((loc) => ({
      id: loc.id,
      name: loc.name,
      width: loc.width,
      height: loc.height,
      floorY: loc.floorY,
      layers: loc.layers.length,
      palette: Object.keys(loc.palette).length,
      hash: loc.hash,
    }));
    const props = buildAllProps().map((p) => ({
      id: p.id,
      name: p.name,
      size: p.size,
      grasp: p.grasp,
      paletteSlot: p.paletteSlot,
      hash: p.hash,
    }));
    const clips = CLIPS.map((c) => ({ id: c.id, frames: c.frames ?? c.durationFrames ?? null }));
    const combinations = COMBINATIONS.map((c) => ({ id: c.id, clips: c.clips ?? c.of ?? null }));
    return { locations, props, clips, combinations };
  }),
);

server.registerTool(
  "render_scene",
  {
    title: "Render a scene poster frame",
    description:
      "Render one frame of an engine scene (hme.scene/1.0 JSON) through the real renderer (src/renderer/render.mjs renderScene) with frames kept. Accepts a scene file path (relative to the repo root, or absolute) or a scene JSON object. Returns the poster PNG path, the 1-frame video path, the render report path, and basic stats. Rendering takes on the order of a minute: the pipeline launches a browser even for one frame. The render profile is chosen from the scene size (854x480 previs, 1920x1080 draft, 1080x1920 vertical) unless profile is given.",
    inputSchema: {
      scenePath: z.string().optional().describe("Path to a scene JSON file, relative to the repo root or absolute."),
      scene: z.record(z.string(), z.unknown()).optional().describe("A scene JSON object (hme.scene/1.0). Written to mcp/out/ before rendering."),
      frame: z.number().int().min(0).optional().describe("Frame index to render. Default 0."),
      profile: z.string().optional().describe("Render profile override: previs, draft, final, vertical."),
    },
  },
  wrap(async ({ scenePath, scene, frame = 0, profile }) => {
    let absScene = null;
    if (scene) {
      mkdirSync(join(OUT_DIR, "scenes"), { recursive: true });
      const id = typeof scene.meta?.id === "string" ? scene.meta.id.replace(/[^a-z0-9-]+/gi, "-") : "scene";
      absScene = join(OUT_DIR, "scenes", `${id}.json`);
      writeFileSync(absScene, `${JSON.stringify(scene, null, 2)}\n`, "utf8");
    } else if (scenePath) {
      absScene = resolve(REPO_ROOT, scenePath);
      if (!existsSync(absScene)) throw new Error(`SCENE_NOT_FOUND: ${absScene}`);
    } else {
      throw new Error("NO_SCENE: pass either scenePath or scene");
    }
    const sceneJson = JSON.parse(readFileSync(absScene, "utf8"));
    const w = sceneJson.meta?.width;
    const h = sceneJson.meta?.height;
    const chosenProfile = profile ?? (w === 854 && h === 480 ? "previs" : w === 1080 && h === 1920 ? "vertical" : "draft");
    const base = (sceneJson.meta?.id ?? "scene").replace(/[^a-z0-9-]+/gi, "-");
    const outDir = join(OUT_DIR, `scene-${base}-f${frame}`);
    // Lazy import: the renderer pulls the browser/ffmpeg pipeline,
    // and the other tools should not pay that cost at startup.
    const { renderScene } = await import("../src/renderer/render.mjs");
    const result = await renderScene({ scenePath: absScene, profileName: chosenProfile, outDir, frames: [frame, frame + 1], keepFrames: true });
    const poster = join(outDir, "frames", `${String(frame).padStart(6, "0")}.png`);
    return {
      scene: absScene,
      sceneId: sceneJson.meta?.id ?? null,
      frame,
      profile: chosenProfile,
      status: result.report.status,
      framesCaptured: result.report.frames_captured ?? null,
      posterFile: existsSync(poster) ? poster : null,
      videoFile: result.video,
      reportFile: join(outDir, "render-report.json"),
      outDir,
    };
  }),
);

server.registerTool(
  "render_browser",
  {
    title: "Render a shape animation in Chromium",
    description: "Export silent VP9 WebM from HME rect, ellipse and SVG path scenes with transform or paint tracks. Uses the static browser engine. Returns a local path.",
    inputSchema: {
      scene: z.record(z.string(), z.unknown()).optional(),
      autoRepair: z.boolean().optional().describe("Repair common scene mistakes by default. Set false for strict mode."),
      scenePath: z.string().optional().describe("Absolute or relative to the repository root"),
    },
  },
  wrap(async ({ scene, scenePath, autoRepair }) => {
    if (Boolean(scene) === Boolean(scenePath)) throw new Error("Pass exactly one of scene or scenePath");
    const { prepare } = await import("../browser/normalize.mjs");
    const result = prepare(scene ?? readFileSync(resolve(REPO_ROOT, scenePath), "utf8"), { autoRepair });
    if (!result.valid) throw new Error(result.errors.join("\n"));
    const input = result.scene;
    const { validateScene } = await import("../src/scene/validate.mjs");
    const { errors } = validateScene(input);
    if (errors.length) throw new Error(JSON.stringify(errors[0]));
    const { exportScene } = await import("../browser/headless.mjs");
    const { randomUUID } = await import("node:crypto");
    mkdirSync(OUT_DIR, { recursive: true });
    const video = await exportScene(input, join(OUT_DIR, `browser-${randomUUID()}.webm`));
    return { ...video, repairs:result.repairs, warnings:result.warnings };
  }),
);

const transport = new StdioServerTransport();
await server.connect(transport);
console.error("headless-motion MCP server ready on stdio");
