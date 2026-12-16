# Headless Motion in the browser

Open an editable HME scene, scrub to an integer frame, or export silent MP4, MOV or WebM locally. The example uses the existing [Orbit scene](../docs/style/orbit.json). All its geometry and motion are authored JSON. No model, external footage or upload is involved.

## Try it

From the repository root with Node 22:

```sh
npm ci
npm run browser
python3 -m http.server 4178 --bind 127.0.0.1 -d out/browser
```

Open [localhost](http://127.0.0.1:4178) in Chromium. Select **Try the Orbit example**, then play the animation or drag the scrubber. For a different shot, change the last value on the probe's transform.y track in a copy of orbit.json and use Open JSON. Choose a [video format](downloads.md) and select **Download**. Export runs independently of playback.

For Netlify, build from the repository root. [netlify.toml](../netlify.toml) selects the command and publishes only `out/browser`. You can also upload that built directory to a static HTTPS host. Keep the worker next to hme.js. The host serves files and the viewer's device pays the rendering cost.

### JavaScript

Run in a module on the built site:

```js
import { createPlayer, renderVideo } from "./hme.js";
const scene = await (await fetch("./orbit.json")).json();
const player = createPlayer(document.createElement("canvas"), scene);
player.seek(60);
console.log(player.stats);
const blob = await renderVideo(scene, { onProgress: console.log });
const video = document.createElement("video");
video.controls = true;
video.src = URL.createObjectURL(blob);
document.body.append(video);
// Revoke the object URL when finished with the video.
```

Pass an AbortSignal as the signal option to cancel. Export requires worker WebCodecs encoding for the selected format and OffscreenCanvas on HTTPS or localhost. Each export buffers the compressed output in memory. Use short, trusted scenes. The browser runs schema and fast-path checks. Use `node src/scene/validate.mjs docs/style/orbit.json` for the full engine validator.

### MCP

```sh
npm ci --prefix mcp
node node_modules/playwright-core/cli.js install chromium --only-shell
node mcp/server.mjs
```

Configure this [stdio server](../mcp/README.md) in an MCP client. Call `render_browser` with `{"scenePath":"docs/style/orbit.json"}` or a single `scene` object. The tool validates, builds a temporary copy, launches local Chromium and saves a WebM under mcp/out. It returns videoFile, bytes, frames and elapsedMs (worker export only). No MCP service or file access is exposed on Netlify.

## The 2054 instrument

Imagine asking for a satellite to disappear behind a ring on frame 72 and emerge on 96, with its antenna still tracking a moon. The instrument solves for the trajectory, orientation and depth ordering together. It returns editable tracks plus the measured contacts and visibility intervals. If the constraints conflict it identifies which ones cannot hold together. A fixed solver version, seed, rounding policy and tie-break order make the plan replayable.

The imagined compiler divides the image into tiles and time into intervals. For each tile it proves which objects can affect its pixels, including shadows and reflections. It records the dependency list with the rendered tile. A change to the antenna invalidates its old and new footprints and any dependent effects. Opaque foreground tiles can rule out hidden work. Repeated intervals share one result. The encoder consumes resident surfaces and timing information directly. A 100× win would require skipping almost all of a dominant cost. A full-screen simulation with fresh detail every frame offers little such reuse.

## What works today

1. Compile rects, ellipses and SVG d paths into Path2D once. Resolve linear gradient stops and palette references. Sort by z.
2. Mark any tree with a timed visibility window or track as live. Keep its ancestors and siblings together for HME parent transforms. Sample the other trees once. Bake the uninterrupted static background into a single canvas. Draw static foreground shapes in order so they still occlude moving objects.
3. Use HME's sampleScene and easing at integer frame numbers. Restore the background and paint the remaining paths. Seeking does not integrate motion from prior frames.
4. On export, a separate worker submits each frame at f/fps with duration 1/fps. Awaiting CanvasSource.add applies backpressure. Mediabunny wraps the WebCodecs VP9 output in WebM. No screenshots, PNG sequence or wall-clock recording.

Supported tracks cover transforms, solid fill color, stroke width and stroke color. This path excludes cameras, text, rigs, audio, filters, point morphs and other advanced features. Use the existing CLI for those. Canvas strokes and antialiasing can differ from CSS/SVG. Frame sampling is repeatable, but encoded files and pixels across devices are not guaranteed byte-identical. No constraint solver, tile proofs or 100× result are claimed.

## Reproduce the measurement

After installing the Chromium shell, run `npm run test:browser` and `node browser/bench.mjs`. The benchmark alternates full repaint and caching, discards one warm-up pair, then measures five exports per mode from worker creation through receipt of the final Blob. Both use the same compiled paths, encoder and clip. It excludes page load, browser launch and disk writes.

On one Apple M4 Pro, 120 frames at 1920×1080 and 24 fps took a median 739 ms cached versus 1,031 ms uncached (1.40×). Orbit caches 78 of 89 shapes. The test compares raw RGBA at 119, 0, 60, 27 and 119 again, and decodes the exported video. A fully moving scene can see little benefit. Throughput relative to playback speed is a different metric from speedup against another renderer.
