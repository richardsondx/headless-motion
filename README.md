![Headless Motion — Animation as code](assets/brand/banner.svg)

**Write a scene. Direct the action. Render every frame from the terminal.**

Headless Motion is a programmable 2D animation engine for people and agents. Its working file is JSON. You can review a change to the timing in Git, replace a drawing without repainting a shot, or ask where a character's hand was on frame 412.

[First render](#first-render) · [Episode kit](docs/lessons/headless.md) · [Scene format](src/scene/scene.schema.json) · [MCP server](mcp/README.md) · [Benchmarks](BENCHMARKS.md)

![Pip draws, boards and flies a machine in three excerpts from the helicopter episode](assets/brand/pip.gif)

*Pip invents a helicopter.* The lines Pip draws become the machine that carries him. A local text model proposed part relationships for this experiment. Code built the geometry, planned the climb and drew the frames. [Read the experiment and its limits](docs/lessons/invention.md).

## First render

Use Node 22, npm, FFmpeg and ffprobe. Start with an included story that runs offline after installation.

```sh
git clone https://github.com/richardsondx/headless-motion.git
cd headless-motion
npm ci
node src/cli/hme.mjs direct docs/lessons/star.json --dir out/star
```

Open [the story](docs/lessons/star.json). It asks for a moonlit sailboat, a beam of 684 units and a slower pace. The director turns those choices into a construction plan, a performance and a score. Install the headless browser for rendering.

```sh
node node_modules/playwright-core/cli.js install chromium --only-shell
HME_STREAM=1 node src/cli/hme.mjs direct docs/lessons/star.json --dir out/star --render draft
```

Watch **`out/star/movie/video-muxed.mp4`**. Change `pace` or `pencilLength` and render to another directory. Compare the two `contacts.json` files to see what the actor had to change.

## Where the decisions live

| You want to change | Start here |
| --- | --- |
| What Pip builds | [Bicycle](docs/lessons/bicycle.md) · [Observed objects](docs/lessons/observation.md) · [Invention from words](docs/lessons/invention.md) |
| How the actor reaches, grips and climbs | [Contact planning](docs/lessons/contact.md) · [Limb contours](src/motion/contour.mjs) |
| What happens when | `beats.json` records the story beats. `scene.json` contains the timed tracks. |
| How to reproduce a take | Save `recipe.json` to replay a drawing. Keep `scene.json`, `score.wav`, external assets and the render environment to reproduce the performance. |

## Bring your own scene

The episode director is one client of the engine. Write shapes, type, cameras and animation tracks directly for a title sequence, an explainer or a world of your own.

![Layered illustration of a dock at dusk](assets/brand/hero-dock-dusk.png)

[Inspect the dock scene](docs/showcase/dock-dusk.scene.json) or explore the [showcase](docs/showcase).

```sh
node src/cli/hme.mjs --help
node src/cli/hme.mjs help render
node src/cli/hme.mjs gates out/star/scene.json
node --test tests/lesson/*.test.mjs
```

## What we can prove

A saved scene gives us something concrete to test. We can sample a wrist against a pencil, inspect a path or compare rendered pixels frame by frame. A pixel match measures reconstruction on that example. It says little about whether a new performance feels alive.

The director currently works within supported construction and action families. New subjects can need new primitives, staging and art direction. Fonts, browser versions and codecs matter for pixel reproducibility. The optional name interpreter adds a model dependency until its output is frozen.

[Benchmark history](BENCHMARKS.md) · [Earlier reconstruction studies and credits](https://github.com/richardsondx/headless-motion/blob/0ac67e8/README.md#proof) · [Reference artwork credits](docs/lessons/observation.md)

MIT · Richardson Dackam. Third-party material retains its own terms.
