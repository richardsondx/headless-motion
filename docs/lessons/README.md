# Drawing desk

![Six frames of Pip teaching a sailboat, sampled from the encoded short](frames.png)

Pip is an original otter who teaches a drawing, brings it to life and draws it again. One recipe supplies all three performances. The default compiler uses local arithmetic, vector paths and a synthesized chime score. No model, service, API key or timeline editor is involved.

## Character interaction

[All Aboard](contact.md) adds a held pencil, two-foot boarding and balance on a rolling boat. It is the default Drawing Desk example.

## Make a short

Use Node 22 and run `npm ci` in the repository root. Run `npm run desk` and open the loopback address printed in the terminal. Choose a sample or New lesson. Drag once per stroke and turn off **Close & fill** for open lines. Edit the lines beside the strokes. Adjust the speed multiplier and the time children have to copy a step. **Preview** compiles a captioned animatic with chimes. Click any beat to inspect it. **Save JSON** downloads the recipe. **Open JSON** reloads a saved recipe. The local server accepts up to 128 KB and four minutes per preview. It never starts a speech process or saves a project to disk.

To work entirely headlessly, start with [boat](boat.json), [fish](fish.json) or [kite](kite.json).

```sh
node src/cli/hme.mjs lesson docs/lessons/boat.json --dir out/boat
# Optional macOS scratch reading. Requires say, an installed voice and FFmpeg.
node src/cli/hme.mjs lesson docs/lessons/boat.json --dir out/spoken --voice Samantha
# Or use your own WAV takes, one file per beat. Requires FFmpeg.
node src/cli/hme.mjs lesson docs/lessons/boat.json --dir out/takes --recordings ./takes
```

Each invocation writes a self-contained **preview.html**, **scene.json**, **score.wav** and **beats.json**. Existing files with these names are replaced. Use the beat names as WAV filenames, e.g. question.wav, draw-1.wav through draw-5.wav, paint.wav, sail.wav and recap.wav for the boat. The compiler measures actual speech, extends beats for longer takes and samples the dialogue energy aligner for mouth opening. Text alone uses the transcript aligner. Keep the WAV takes to reproduce a spoken performance across machines. OS voices can change.

Render the chosen bundle with Chrome, FFmpeg and ffprobe available. Set CHROME_PATH to your installed Chrome executable when required.

```sh
export CHROME_PATH="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
node src/cli/hme.mjs render out/spoken/scene.json --profile draft --render-out out/movie --out out/report.json
```

Open **out/movie/video-muxed.mp4** for sound. **video.mp4** is the silent master and **captions.vtt** contains the lines. The standalone preview follows its audio clock and can drop display frames under load. The renderer seeks each requested frame independently.

## Recipe contract

| Field | Meaning |
|---|---|
| id | Lowercase slug starting with a letter, up to 64 characters |
| question, paint, payoff, recap | Spoken lines of 1–140 characters, excluding angle brackets and NUL |
| action | sail, swim or fly. Translates, scales and rotates the entire drawing |
| pace | Optional multiplier from 0.4 to 2, default 1 |
| pause | Optional extra seconds after each step from 0 to 10, default 0.6 |
| steps | 1–24 ordered strokes. Each has say, path and optional color |
| path | Start with [x,y] inside an 800 × 700 pad. Append up to 127 segments. Use [x,y] for a line, [cx,cy,x,y] for a quadratic or [c1x,c1y,c2x,c2y,x,y] for a cubic. Coordinates include controls and must stay in the pad |
| color | #rrggbb. End exactly at the first point to fill. Later steps paint over earlier ones |

The pad starts at (800,135) on a 1920 × 1080 stage. Each curve is flattened into 48 chords. The compiler measures their cumulative lengths, allocates time at 530 pad pixels per second at normal speed with a 22-frame minimum and samples the pencil at the same fractional distance the renderer uses. The recap has its own faster timing. Stroke order also determines occlusion. Open lines can be covered by later fills.

**For any native scene**, a single stroked path now accepts `props.reveal` and a numeric timeline track of the same name from 0 to 1. This controls visible stroke length. Fill remains independent. Use a separate fill node with opacity keys for a delayed wash. Split multiple subpaths before revealing. Existing paths without reveal keep their existing behaviour.

## Verification

Run `node --test tests/lesson/*.test.mjs` and `npm run lint:determinism`. Set CHROME_PATH for the browser test or install Playwright Chromium. The tests compile three recipes twice, compare score bytes, check contact at every drawing frame, validate malformed input, change timing, compare one curved stroke with Chromium's path metric and compare stage pixels after seeking away and back. They do not establish identical video bytes across platforms.

[Instrument design, technical review and next experiments](instrument.md)
