![Headless Motion — Animation as code](assets/brand/banner.svg)

**Write a scene. Direct the action. Preview in the browser or render from the terminal.**

Headless Motion is a programmable 2D animation engine for people and agents. Its working file is JSON. You can review a change to the timing in Git, replace a drawing without repainting a shot, or ask where a character's hand was on frame 412.

[Browser Motion](#browser-motion) · [First render](#first-render) · [Style Lab](docs/style) · [Episode kit](docs/lessons/headless.md) · [Scene format](src/scene/scene.schema.json) · [MCP server](mcp/README.md) · [Benchmarks](BENCHMARKS.md)

## Browser Motion

Preview a scene in Chrome and download a video without uploading your JSON. Start with the [Orbit example](docs/style/orbit.json), play the animation, then drag the timeline to inspect a single frame.

From the repository root with Node 22 and Python 3, run

```sh
npm ci
npm run browser
python3 -m http.server 4178 --bind 127.0.0.1 -d out/browser
```

Open [localhost:4178](http://127.0.0.1:4178) and select **Try the Orbit example**.

- **Make your own scene.** Select **Copy agent prompt**, give it to your agent with a brief, then paste the returned JSON or choose **Open JSON**. Select **Render** to preview it.
- **Save the animation.** Choose **MP4**, **MOV** or **WebM** and select **Download**. If your device lacks H.264 encoding, try WebM. Browser exports are silent. Use the [CLI](#first-render) for audio and captions.

[Browser setup and JavaScript API](browser/README.md) · [Scene repairs](browser/repair.md) · [Export formats](browser/downloads.md)

## Style Lab

**Can an animation about atoms teach a new scene how to move?**

![Midnight Bloom, three luminous jellyfish separate into six above a reef](assets/brand/reef.gif)

*Midnight Bloom* is a five-second experiment with [4.8 seconds of Kurzgesagt’s How Radioactive Are Your Teeth?](https://www.youtube.com/watch?v=FPZuklD9eRg&t=33s). Watch the glowing marks along the bells. Three groups of 13 become six groups of seven. Style Lab measured that change in the original footage and used it to build the jellyfish.

The [brief](docs/style/briefs/reef.json) supplies the habitat, seed, tentacle count and duration. Code supplies anatomy and swimming. The [measured profile](docs/style/teeth.style.json) supplies the palette, repeated details, scale change and timing. No footage is embedded in the new scene.

[Inspect the detections](docs/style/objects.svg) · [Compare the same brief with a different video](docs/style/control.png) · [Reproduce the experiment](docs/style/semantic.md)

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

## Direct a character

![Pip draws, boards and flies a machine in three excerpts from the helicopter episode](assets/brand/pip.gif)

*Pip invents a helicopter.* The lines Pip draws become the machine that carries him. A local text model proposed part relationships for this experiment. Code built the geometry, planned the climb and drew the frames. [Read the experiment and its limits](docs/lessons/invention.md).

## Where the decisions live

| You want to change | Start here |
| --- | --- |
| What Pip builds | [Bicycle](docs/lessons/bicycle.md) · [Observed objects](docs/lessons/observation.md) · [Invention from words](docs/lessons/invention.md) |
| How the actor reaches, grips and climbs | [Contact planning](docs/lessons/contact.md) · [Limb contours](src/motion/contour.mjs) |
| What happens when | `beats.json` records the story beats. `scene.json` contains the timed tracks. |
| How to reproduce a take | Save `recipe.json` to replay a drawing. Keep `scene.json`, `score.wav`, external assets and the render environment to reproduce the performance. |

## Restyle an existing scene

![The same satellite flies with two palettes and two different rhythms](assets/brand/orbit.gif)

One route, two performances. The left satellite takes its colors and timing from a mountain sunset. The right one borrows from a night sky full of particles. Watch the opening hold.

[Style Lab](docs/style) measures a local clip, reconstructs its first frame as editable shapes and applies selected drawing and timing traits to another scene. The [study card](docs/style/dusk.svg) shows what it measured. Extraction uses optional Python dependencies. Replaying a profile takes only Node.

## Bring your own scene

The episode director is one client of the engine. Write shapes, type, cameras and animation tracks directly for a title sequence, an explainer or a world of your own.

![Layered illustration of a dock at dusk](assets/brand/hero-dock-dusk.png)

*Evening at the Pier* uses 500 native shapes and 56 animation tracks. The cats, the fishing rod and every layer of the lake are [constructed in code](src/styles/dock.mjs). [Inspect the scene](docs/showcase/dock-dusk.scene.json) or explore the [showcase](docs/showcase).

```sh
node src/cli/hme.mjs compose-style docs/style/briefs/dock.json --out out/dock.json
HME_STREAM=1 node src/cli/hme.mjs render out/dock.json --profile draft --render-out out/dock
```

```sh
node src/cli/hme.mjs --help
node src/cli/hme.mjs help render
node src/cli/hme.mjs validate out/star/scene.json
node --test tests/lesson/*.test.mjs
```

## What we can prove

A saved scene gives us something concrete to test. We can sample a wrist against a pencil, inspect a path or compare rendered pixels frame by frame. A pixel match measures reconstruction on that example. It says little about whether a new performance feels alive.

The director currently works within supported construction and action families. New subjects can need new primitives, staging and art direction. Fonts, browser versions and codecs matter for pixel reproducibility. The optional name interpreter adds a model dependency until its output is frozen.

[Benchmark history](BENCHMARKS.md) · [Earlier reconstruction studies and credits](https://github.com/richardsondx/headless-motion/blob/0ac67e8/README.md#proof) · [Reference artwork credits](docs/lessons/observation.md)

MIT · Richardson Dackam. Third-party material retains its own terms.
