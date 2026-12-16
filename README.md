<p align="center">
  <img src="assets/brand/logo.svg" width="120" alt="Headless Motion logo">
</p>

# Headless Motion

Headless Motion lets an AI agent make motion graphics in code, with no timeline or editor.

![Milo on a dock at dusk, one walking, one fishing. Rendered by the engine itself, frame 24 of the dock-dusk scene.](assets/brand/hero-dock-dusk.png)

*The image above is a real frame, rendered by this engine from a scene file: [docs/showcase/dock-dusk.scene.json](docs/showcase/dock-dusk.scene.json). Two characters from the draw toolkit, a rig walk pose and a sit pose, layered over sky, hills, sea, and dock.*

<video src="docs/demo/demo-video-1080p.mp4" width="1280" controls poster="assets/brand/hero.png">
  <a href="docs/demo/demo-video-1080p.mp4">Watch the demo video (72 s, 1920x1080, 24 fps)</a>
</video>

- **What it is:** a toolkit. A scene is a JSON file, a render is one command, a check is numbers.
- **Who it is for:** AI agents that do the work, and the human who gives one final look.
- **Why headless:** an agent cannot scrub a timeline or drag keyframes. It can write files and read numbers.
- **How it works:** the agent writes a scene, the engine renders it, and a checker scores every frame against a reference.

## Invent a flying vehicle from a name

```sh
HME_STREAM=1 node src/cli/hme.mjs direct helicopter --dir out/invent --render draft
```

The [invention guide](docs/lessons/invention.md) covers the local text model, supported assemblies, replay files and projected limb contours. This command takes no artwork. It needs a local Ollama server with qwen2.5:7b-instruct.

## Direct a short from the CLI

```sh
npm ci
node src/cli/hme.mjs direct docs/lessons/star.json --dir out/star
```

A six-field brief produces the drawing, script, grip and landing plan, native animation tracks, soundtrack and measured contact report. Add `--render draft` to encode video. No editor or model API is required.

For [Pip and the Windmill](docs/lessons/bicycle.md), the engine fits a bicycle to a rider, plans a drawing order and turns the same strokes into a moving mechanism.

```sh
node src/cli/hme.mjs direct docs/lessons/bicycle.json --dir out/windmill --render draft
```

[Pip Above the Clouds](docs/lessons/observation.md) takes an unlabelled SVG and a flight goal. The engine finds an opening, lower support and moving pairs, then checks Pip’s limb lengths and contact points throughout the episode.

```sh
node src/cli/hme.mjs direct docs/lessons/helicopter.json --dir out/sky --render draft
```

[Headless agent kit](docs/lessons/headless.md) · [2050 instrument and style examples](docs/lessons/2050.md) · [Interaction API](docs/lessons/contact.md) · [Optional drawing editor](docs/lessons/README.md)

## What is new, December 2026

- **Show engine:** a show bible, versioned characters, and episodes, all as schemas and files. Dialogue and a storyboard compiler path sit on top, so a series is data, not a pile of scenes. Code: `src/show/`, `src/dialogue/`, `src/storyboard/`.
- **Effort budget:** scene complexity is counted in CU, a unit of drawing and motion work. Levels carry shape targets, and a gate checks a scene against its budget before render. Code: `src/effort/`.
- **Style engine:** named styles with measured attribute cards. A picker scores how well a style fits a scene before anyone commits to it. Code: `src/styles/`.
- **Rig v2 in the draw path:** the character rig is wired into drawing, not a side tool. Merged December 4, 2026. Record: `docs/records/2026-12-03-rig-v2-merge.md`.
- **DrawSteward:** an agent now trains the drawing skills themselves. Next section.

## DrawSteward, the drawing student

DrawSteward is an autonomous agent that trains this engine's drawing skills. It draws, gets scored, finds one error class, drills it, and retests on cases it has never seen. No image models anywhere in the path. Code, scores, and reps only.

Status, stated plainly:

- **Trained so far:** a nose skill and an ear skill, built and measured in a procedural gym where the true shape is known, so every error is a number.
- **Label:** sim-only. The skills pass inside the gym. That claim goes no further yet.
- **Transfer:** drawing real reference art is in progress and not yet passing. The gap is measured, not guessed.
- **Cadence:** it trains every 30 minutes, on its own, and keeps a metrics chart of every scored run in its own workspace.
- **Where the skills live:** on branches drawsteward/nose-skill and drawsteward/ear-skill. Pull requests are pending. Nothing about them is merged.

## Proof

The first proof is a 1-to-1 clone of the first 30 seconds of a Kurzgesagt Short.

- **Source:** Kurzgesagt "Could Humans Evolve Flight?", first 30 seconds, 720p, 60 fps, vertical.
- **Clone:** 720x1280, 24 fps, 720 frames, 30.0 seconds.
- **Operator:** Muse Spark ran the tools. Cost was $0.
- **Scope:** proven on one style only, flat 2D vector animation. 3D and grain are untested.

Side-by-side video: **Reference on the left, Clone on the right.** 30 seconds, 24 fps. The video file is not in this tree; the stills below are.

An independent judge re-checked every number with its own scripts. Its verdict: **PASS WITH GAPS.**

| Gate | Mean SSIM | Mean PSNR | Min SSIM | LPIPS | Frames below 0.90 |
| --- | --- | --- | --- | --- | --- |
| Gate 1, first 10 s, 240 frames | 0.9926 | 36.21 dB | 0.9887 | 0.0134 | 0 |
| Gate 2, full 30 s, 720 frames | 0.9938 | 36.16 dB | 0.9887 | 0.0106 | 0 |

- **Gate 2 extra checks:** 0 frames below 0.85. Flat colour max 1.71 Delta E (bar 3). Text shift max 0.5 px (bar 2).
- **Human gate:** passed November 9, 2026. Watched at full speed and at 0.25x, with no visible mismatch.

### Evidence gallery

Each still shows **Reference on the left, Clone on the right.** Frame numbers are clone frames at 24 fps. Click a thumbnail for full size.

| | | | |
| --- | --- | --- | --- |
| <a href="docs/proof/sbs-f197.png"><img src="docs/proof/gallery-sbs-f197.png" width="180" alt="Morph, frame 197"></a> | <a href="docs/proof/sbs-f216.png"><img src="docs/proof/gallery-sbs-f216.png" width="180" alt="Downstroke, frame 216"></a> | <a href="docs/proof/sbs-f516.png"><img src="docs/proof/gallery-sbs-f516.png" width="180" alt="Wing fold, frame 516"></a> | <a href="docs/proof/sbs-f600.png"><img src="docs/proof/gallery-sbs-f600.png" width="180" alt="Lowest PSNR frame, frame 600"></a> |
| Morph, frame 197, 8.2 s. Reference left, Clone right. | Downstroke, frame 216, 9.0 s. Reference left, Clone right. | Wing fold, frame 516, 21.5 s. Reference left, Clone right. | Lowest PSNR frame, frame 600, 25.0 s. Reference left, Clone right. |

### Difference maps

Each map shows the absolute difference between Reference and Clone, amplified 8x. Bright pixels mark where the Clone differs. Nearly black means nearly identical.

| | |
| --- | --- |
| <a href="docs/proof/diff-f197-8x.png"><img src="docs/proof/diff-f197-8x.png" width="180" alt="Difference map, frame 197"></a> | <a href="docs/proof/diff-f600-8x.png"><img src="docs/proof/diff-f600-8x.png" width="180" alt="Difference map, frame 600"></a> |
| Frame 197, 8.2 s. Clone minus Reference, 8x. | Frame 600, 25.0 s. Clone minus Reference, 8x. |

### Who did what

- **We built the tools:** the renderer, the checker, and the measurement commands.
- **Muse Spark operated them:** it wrote scenes, ran renders, and applied fixes.
- **Richardson gave the final look:** one human gate after the machine PASS.

## What it renders

Both images are real frames from real renders. Neither is a mockup.

| | |
| --- | --- |
| <img src="assets/brand/frame-map.png" width="360" alt="Map frame from map-sample, mid-travel, no labels on screen"> | <img src="assets/brand/frame-title.png" width="360" alt="Test fixture scene-min: one line of text and one orange square"> |
| **Real scene: map-sample.** Final profile. The camera is mid-travel, so no labels show yet. | **Test fixture: scene-min.** Final profile. One text line and one orange square. |
| What to learn: the map module draws real Natural Earth geography with its fixed visual system. | What to learn: this is the smallest valid scene. It is the file the setup command renders. |

## How you use it

### Setup

- **Node:** version 20 or newer.
- **ffmpeg:** installed on the path.
- **Chromium:** installed through Playwright.

```bash
npm install
node src/renderer/cli.mjs render tests/fixtures/scene-min.json --profile draft --out out/scene-min
```

Run `npm install` before `npm test` on any fresh copy of this repo. The test command does not install packages, and a fresh clone starts with none: without that step the renderer and scene suites fail for missing packages, not for broken code. With packages installed, the full suite is 527 tests, 526 pass, 0 fail, 1 skipped (verified 3 December 2026).

That renders the scene-min fixture: 10 seconds, 1920x1080, 24 fps.

| Profile | Size | Supersample | Preset | CRF | Use |
| --- | --- | --- | --- | --- | --- |
| previs | 854x480 | 1 | veryfast | 28 | Fast look, iterate |
| draft | 1920x1080 | 1 | fast | 20 | Check timing and layout |
| final | 1920x1080 | 1.5 | medium | 14 | Deliver |
| final-max | 1920x1080 | 2 | slow | 14 | Best quality |

- `--frames 0:120` renders only part of a scene.
- `--set nodes.title.props.text="Hello"` overrides a scene value without editing the file. You can repeat it.

### Three doors

| Door | Who uses it | What it is |
| --- | --- | --- |
| Chat plus human gate | The human | You talk in chat. The agent does the work. You give one final look after a machine PASS. |
| CLI | Agents with a shell, and scripts | `node src/cli/hme.mjs <command>`, 28 commands. |
| MCP | Agents without a shell | `hme mcp`, 9 tools. |

You do not run commands yourself. The CLI and MCP are machine doors.

**CLI commands (28):** render, validate, export, gates, compare, layering, blur-grain, trace, frame-style, timing, diagnose, colour, contour, ledger, path, type, control, extract, fonts, player-pass, context, mcp, zoom-velocity, vignette, gradient, composition, rig, fix.

**MCP tools (9):** compare, trace, diagnose, control, extract, fonts, player-pass, context, frame-style.

- Render and fix are **not** in MCP today. An agent needs the CLI for those.

### The human gate

The gate opens once, only after a machine PASS. It is the only step that needs a human.

1. The agent sends one verdict line, the side-by-side video, and the worst frames as stills.
2. Watch the video once at full speed, start to end.
3. Watch it again at 0.25x, start to end.
4. Give one of two answers:
   - **Approve:** say "Approve, no mismatch."
   - **Reject:** give a time in seconds, a side (clone or reference), and what is wrong.

- A reject with a time and a side lets the agent fix it without asking you anything.
- A reject with no time gets one question back: "At what time did you see it?"
- Approve does not approve publish, send, pay, delete, or deploy. Those need their own approval.

## Watch it live (optional)

Headless stays the default. If you want to see a render while it runs, add `--watch`:

```text
node src/cli/hme.mjs render <scene.json> --profile previs --watch --render-out out/<name>
```

It starts a preview page on your own machine only. The terminal prints its address as `Watch: http://127.0.0.1:<port>/`. The port is free by default, or pick one with `--port <n>`. The page never leaves your machine.

What the page shows, in order:

- While the render starts, it says it is starting.
- While the render runs, it shows the newest frame and a line like `Rendering frame 5 of 11 (6 captured)`. It refreshes itself once a second, so the frame moves as the render moves.
- If the render fails, the page says so and points you to the terminal for the error.
- When the render ends, the page shows the finished video and a link to the MP4 file. The page stops refreshing then, so the video is not restarted.

The finished video does not start by itself and does not loop. A large play button sits over the first frame. Press it to watch. It hides while the video plays and comes back when you pause or when the video ends, so replay is one click. The browser's own controls give you pause, seek, volume, and fullscreen.

The page stays up after the render. Press Ctrl-C to stop it. The page has no timeline, no scrubbing during the render, and no edit controls.

The preview changes nothing about the render. The video bytes are identical with and without `--watch`, and the numbers in the report are still the check. The report also records the page address as `numbers.watch_url`. The preview writes two extra files in the render folder, `latest.png` and `watch.json`. They do not touch the video, the frame hashes, or the report.

Limits. `--watch` does not work with `--verify-determinism`, or with the `preview-rt` profile or `--realtime`. `--port` only works with `--watch`. Wrong use ends with exit code 2 and a plain message.

## Scene format

A scene is one JSON file, schema `hme.scene/1.0`.

- **Nodes:** text, shapes, maps, or charts.
- **Timeline:** moves node properties between keyframes with named easings.
- **Palette and fonts:** named once, used by name in nodes.

```json
{
  "schema": "hme.scene/1.0",
  "meta": { "id": "hello", "fps": 24, "width": 1920, "height": 1080, "duration": 240, "seed": 1337 },
  "fonts": [{ "family": "Montserrat", "weight": 700, "src": "fonts/Montserrat-Bold.ttf" }],
  "palette": { "ground": "#101820", "ink": "#f4f1ea", "accent": { "color": "#e8a33d" } },
  "nodes": [
    { "id": "title", "type": "text", "z": 2,
      "box": { "x": 160, "y": 120, "w": 1600, "h": 160 },
      "props": { "text": "Headless Motion",
        "font": { "family": "Montserrat", "weight": 700, "size": 96 },
        "color": "ink", "align": "left" } },
    { "id": "bar", "type": "shape", "z": 1,
      "box": { "x": 160, "y": 600, "w": 240, "h": 240 },
      "props": { "kind": "rect", "fill": "accent", "radius": 24 } }
  ],
  "timeline": [
    { "node": "bar", "prop": "transform.x",
      "keys": [
        { "f": 0, "v": 0 },
        { "f": 120, "v": 1200, "ease": "easeInOutCubic" },
        { "f": 240, "v": 600, "ease": "easeOutQuint" } ] }
  ]
}
```

- **Full docs:** `prompts/01-scene-format.md`.
- **Agent prompts:** five files in `prompts/` teach the scene format, renderer, map system, chart and text module, and frame checker.
- **Map module (`src/map/`):** two registers, a five colour palette, Montserrat labels, one focus at a time.

## How it works

![Render pipeline](assets/brand/architecture.svg)

![Write, render, check, fix loop](assets/brand/loop.svg)

The loop has four steps. The agent repeats them until every number passes.

## Tools

Each tool is a file or command an agent calls. Status is what the last independent check said.

### Core tools

| Tool | File | What it does | Status |
| --- | --- | --- | --- |
| Reference teardown | `src/reference/teardown.py` | Measures a reference into a profile: palette, geometry, shots, cuts, trajectories, traces | Pass, judge confirmed |
| Easing picker | `src/scene/pick-ease.mjs` | Ranks easings and springs by measured error against a reference trajectory | Pass, judge confirmed |
| Defect taxonomy | `src/checker/defects.json`, `src/checker/defects.py` | Maps each failure code to a cause and a fix, and logs it | Pass, judge confirmed |
| Banned list | `banned.json` | Patterns that must never ship again, linted before rendering | Pass, judge confirmed |
| Frame checker | `src/checker/` | Scores every frame: SSIM, PSNR, LPIPS, flat colour, motion, text shift, layout | In use, Gate 3 LPIPS still being measured |
| Renderer | `src/renderer/` | Headless Chromium capture plus ffmpeg encode, 1920x1080 at 24 fps | In use |
| Map module | `src/map/` | Draws real Natural Earth geography | In use |
| Chart and text module | `src/scene/` | Bars, lines, and kinetic type | In use |
| CLI | `src/cli/hme.mjs` | One command surface for render, check, compare, and player pass | In use |
| Player pass | `run-player-pass.py` | Screenshots our video the same way as the reference, so the check compares like with like | In use |

### Measurement tools

Every measurement returns the same shape: a verdict, the numbers, a correction in scene terms, the next command, and its limits.

| Tool | Command | What it measures | Status |
| --- | --- | --- | --- |
| Compare | `hme compare` | SSIM, PSNR, LPIPS, flat colour | In use |
| Diagnose | `hme diagnose` | Names the error and the fix from a frame pair | In use |
| Trace | `hme trace` | Palette, labels, trajectories, cuts | In use |
| Frame style | `hme frame-style` | Pace per frame plus a plain-language style prompt | Built, test passing |
| Control | `hme control` | The ceiling a perfect clone can reach | In use |
| Extract | `hme extract` | Cuts a pixel region out of a reference frame | In use |
| Fonts | `hme fonts` | Ranks free fonts by glyph shape against a reference label | In use |
| Zoom velocity | `hme zoom-velocity` | Zoom speed per second, and where the curve bends | Done, judge confirmed |
| Contour | `hme contour` | Outline difference, Hausdorff and Chamfer distance | Done, judge confirmed |
| Blur and grain | `hme blur-grain` | Blur and grain ratios, reference vs ours | Built, judge not yet run |
| Vignette | `hme vignette` | Corner darkness, matched mean ratio | Done, judge confirmed |
| Colour and halo | `hme colour` | Colour histograms and halo falloff | Done, judge confirmed |
| Layering | `hme layering` | Z-order and pixel counts per layer | Done, judge confirmed |
| Type | `hme type` | Font match, glyph shape, spacing, weight | Judge confirmed |
| Timing | `hme timing` | Timing offset per object, median and warp table | Built, judge not yet done |

Two facts to know before trusting a number:

- **Ceiling:** a perfect clone scores about 0.96 SSIM, not 1.00. YouTube compression alone costs 0.03 to 0.07.
- **Timing drifts:** on the Seg4 map, the badge runs 0.46 to 1.08 s early, median 0.71. One global delay leaves about 20 px of error. The warp table leaves about 2 px.

### Authoring tools

These close gaps found in the Kurzgesagt "Alcohol is AMAZING" first 5 seconds. Status is from November 9, 2026.

| Tool | What it adds | Status |
| --- | --- | --- |
| Character rig | Named joints, so eyes, brows, and arms move by keyframe | 70%, proof render done |
| Illustration tracing | Reference art to vector paths, with VTracer, Potrace, and pixel cutout fallbacks | 20%, monster traces at SSIM 0.90, skulls pass as pixel cutout at 0.99 |
| Gradients and glow | Gradient fills, glow, and soft edges | 50%, proof passes within the colour bar |
| Particle system | Seeded particles that render byte-identical | Built, final verification pending |
| Automated fixing | Applies a report's correction to a new scene version, never in place | 60%, five fixer functions done |

- The rig proves the mechanism with simple shapes. A faithful character still needs traced hair, face shading, and clothing.

### Frame 184 study

- **Motion is close, not exact:** the descent measured 50.3 px against 57.3 px expected, a 7 px gap. The hold measured 95.2 px, exact.
- **Colour is exact:** code models reproduced all 5 measured RGB stops.
- **Drawing is the bottleneck:** the figure measured 0.570 of frame width against a 0.60 target.
- **Model widths vs 0.60:** Flare 0.548, Sunburst 0.533, Fable 0.39, Terra 0.22, Headless Motion 0.570.
- **Cost:** about $1.64 across 8 model generations.
- **Files:** `study/frame184-comparison/`.

## Verification

The checker (`src/checker/`) reports four scores plus a layer layout check.

- **SSIM:** how close the picture matches, 0 to 1. 1.00 is identical.
- **PSNR:** how clean the picture is, in dB. Higher is cleaner.
- **LPIPS:** how different it looks to a trained model. 0 is identical.
- **Flat colour:** colour difference in Delta E. Under 3, the eye cannot tell them apart.

A clone passes only if it meets every number in its segment's bar. The bar is frozen as pred-v1, so it cannot move.

| Segment | SSIM | PSNR | LPIPS | Flat colour |
| --- | --- | --- | --- | --- |
| Kurzgesagt 1 and 2 | 0.98 | 38 dB | 0.05 | under 3 Delta E |
| TED-Ed glue vs tape | 0.95 | 35 dB | 0.08 | under 3 Delta E |
| Search Party map | 0.96 | 35 dB | 0.08 | under 3 Delta E |

- **Example fail:** the TED-Ed baseline scored SSIM 0.686 against its 0.95 bar.
- **Determinism:** two runs of the same profile give the same picture, within encoder noise too small to see.
- **Measured scores:** [BENCHMARKS.md](BENCHMARKS.md).

## Speed

Measured November 7, 2026: 4 core Linux VM, no GPU, 10 second clip, 1920x1080, 24 fps.

| Profile | Before fast render | After fast render |
| --- | --- | --- |
| draft | 76 to 88 s | 25 to 35 s |
| final | 140 to 243 s | 37 to 57 s |

- **Bottleneck is capture:** in one draft run, ffmpeg took 52 s and Chromium screenshots took 640 s.
- **Fast render path:** a map layer cache, frame dedup, and a real-time preview mode.
- **Map final:** 242.6 s down to 57.0 s, a 4.3x gain, byte-identical across three runs.
- **Quality held:** old vs new renders score SSIM 0.99999.
- **Logs:** `benchmark/results-2026-11-07.json` and `speed-log.md`.

## Project structure

```
src/
  scene/      scene format, profiles, lint, chart and text, easing picker
  renderer/   headless Chromium capture, ffmpeg encode, CLI
  map/        geography, projection, map visual system
  checker/    SSIM, PSNR, LPIPS, colour, layer layout, defect taxonomy
  reference/  reference teardown: profile, traces, trajectories
  cli/        hme command surface: measurement tools, authoring tools, MCP
  rig/        character rig schema and expander
  fix/        automated fixing: timing, position, text, refuse, gate
banned.json   patterns that must never ship again, linted before rendering
speed-log.md  per-step timing log
tests/        fixtures and unit tests (76 unit, 13 browser)
prompts/      the five prompt files an agent uses to drive the engine
benchmark/    timing runs and before/after results
verify-seg4/  the Search Party map clone: trace, numbers, reports
```

## Status

Research preview. True today:

- The engine renders deterministically at 1920x1080.
- The checker scores frames against references.
- The show engine, the effort budget, and the style engine are in the tree and covered by the test suite.
- Drawing skills are the active training frontier. DrawSteward works on them every 30 minutes (see above).
- Untested in public: original work with no reference, at production quality.

**Roadmap:** bring the drawing skills to a real reference standard. Then original episodes with no reference.

Full method and history: [benchmark/README.md](benchmark/README.md).

## Development

- **Node:** version 20 or newer.
- **Install:** `npm install`.
- **Test:** `npm test` runs the full suite.
- **CLI:** the `hme` command starts at `src/cli/hme.mjs`.

## Author

Created by Richardson Dackam, Toronto, 2026.

## License

MIT. See `LICENSE`.
