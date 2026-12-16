# Headless Motion MCP server

An MCP server (stdio transport) that exposes the Headless Motion
engine in this repo as six developer tools, so an MCP client can
list characters, render characters and scene frames, run the
drawing checkers, and browse the asset library without shelling
into the codebase.

Built on the official `@modelcontextprotocol/sdk` for Node. The
repo also ships `hme mcp` (src/cli/mcp.mjs), a separate
dependency-free server for the measurement commands; this server
covers the character, scene, checker, and library surface instead.

## Setup

The engine's own dependencies must be installed once at the repo
root (the renderer needs them), then this folder's dependencies:

```sh
npm install          # at the repo root
cd mcp
npm install          # the MCP SDK and zod
```

## Run

```sh
node mcp/server.mjs
```

The server speaks MCP over stdio and writes nothing to stdout
except protocol traffic; diagnostics go to stderr.

MCP client config snippet (for a client that takes a JSON server
map, e.g. Claude Code or Claude Desktop style):

```json
{
  "mcpServers": {
    "headless-motion": {
      "command": "node",
      "args": ["/absolute/path/to/headless-motion/mcp/server.mjs"]
    }
  }
}
```

Rendered files land under `mcp/out/` (gitignored): character SVGs,
and per-scene folders with the kept frames, the 1-frame video, and
`render-report.json`.

## Tools

- `list_characters`: the factory's fixture characters (pip, bruno,
  fern) with family, spec line, and identity hash, plus the body
  families (milo, heavy), the pose presets (stand, walk, hop, sit,
  sleepy, wave, reach, carry, run), and the ten face expressions.
  Wraps `src/draw/factory.mjs`, `factory-fixtures.mjs`,
  `body-plan.mjs`, `rig.mjs`, `face.mjs`.
- `render_character`: build a character from a one-line factory
  spec or a fixture name and render it in a pose with an optional
  expression. Returns the SVG markup, identity hash, bounding box,
  and the path of the SVG written under `mcp/out/`. Wraps
  `renderFactoryCharacter` in `src/draw/factory.mjs`.
- `render_browser` exports silent WebM in Chromium via the [browser renderer](../browser/README.md). Pass a scene object or `{"scenePath":"docs/style/orbit.json"}`.
- `render_scene`: render one frame of an `hme.scene/1.0` scene
  through the real renderer, keeping the frame PNG. Takes a scene
  file path or a scene JSON object; the profile is picked from the
  scene size (854x480 previs, 1920x1080 draft, 1080x1920 vertical)
  unless overridden. Returns the poster PNG path, the 1-frame
  video path, the report path, and the render status. Wraps
  `renderScene` in `src/renderer/render.mjs`. One frame takes on
  the order of a minute: the pipeline launches a browser and runs
  its full validation and probe steps even for a single frame.
- `run_checks`: run the drawing checkers on one character: DV-1
  face, DV-2 hand and grip, DV-3 foot, DV-4 markings (via
  `checkFactoryCharacter` in `src/draw/factory.mjs`), plus the
  DV-6 body family checker (`checkBodyFamilies` in
  `src/draw/body-family-check.mjs`) graded with this character's
  own plan in its family slot. Returns ok flags and every finding
  under its named fault.
- `list_library`: the code-drawn library: 6 locations (floor line
  and layer count each), 24 props (size, grasp point, palette
  slot), 21 motion clips, and 5 named clip combinations. Wraps
  `src/world/code-locations.mjs`, `src/world/code-props.mjs`, and
  `src/motion/clips.mjs`.

Engine errors keep their named messages (FACTORY_SPEC,
BODY_FAMILY, SCENE_NOT_FOUND, and the renderer's staged errors)
and come back as MCP error results, not transport failures.

## Smoke test

```sh
cd mcp
npm run smoke
```

`smoke-test.mjs` is a minimal SDK client: it starts the server,
lists the tools, calls the original five, and prints a Markdown record of
the actual outputs. A recorded run is in SMOKE-TEST.md.

## What this server is

This server is a developer utility for the engine, nothing more.
It contains no content review, no approval step, and no policy
layer of any kind: it takes the inputs a tool call gives it, runs
the engine code those inputs name, and returns whatever the
engine produces. Judgement about what to build with it sits with
the person driving the client, exactly as it does for someone
running the engine's modules from a shell.
