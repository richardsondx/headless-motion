# Headless Motion kit for agents

[2050 design](2050.md) · [Example brief](star.json) · [Contact API](contact.md)

## Smallest workflow

From a checkout with Node 22 and `npm ci`, send the following JSON to stdin. No model or running server is required.

```sh
printf '%s\n' '{"id":"crossing","subject":"sailboat","style":"poster"}' |
  node src/cli/hme.mjs direct - --dir out/crossing
```

This compiles and audits the episode without Chrome, FFmpeg or speech software. To render, install FFmpeg with ffprobe and Playwright's bundled browser with `node node_modules/playwright-core/cli.js install chromium --only-shell`. Leave CHROME_PATH unset to use the bundled shell. For macOS scratch narration, the following command uses the installed Samantha voice.

```sh
node src/cli/hme.mjs direct docs/lessons/star.json --dir out/star --voice Samantha --render draft
```

Omit `--voice Samantha` for a portable score with no voice. For repeatable human narration, use `--recordings takes` with one WAV per beat named after its name in beats.json. Render profiles are previs, draft, final and final-max. The renderer runs Chromium offscreen and writes its internal page to disk. There is no web server, timeline or browser interaction. Read the exit code before using any output. Use a fresh directory for each take.

## Control surface

For an object supplied as a flat SVG, use [reference and goal](observation.md) in place of subject. The guide covers the flight action, reference limits, anatomy and audit.

| Input | Contract |
|---|---|
| id | Required lowercase slug beginning with a letter, up to 64 characters |
| subject | sailboat or [bicycle](bicycle.md) |
| leg, terrain, gear | Bicycle only. Rider leg length 360–480, wheel size preference 0–1 and wheel turns per pedal turn 1–3 |
| style | Sailboat only. moonlit by default, paper or poster |
| beam | Hull width in drawing coordinates from 500 to 760. Default 640 |
| pencilLength | Tool length in stage pixels from 400 to 900. Default 641. Short tools can be infeasible |
| pace | Drawing multiplier from 0.4 to 2. Default 0.8 for sailboat and 1 for bicycle |

The compiler writes recipe.json, plan.json, scene.json, beats.json, score.wav and contacts.json. With --render it also writes render.json, movie/video-muxed.mp4 and movie/captions.vtt. The silent master is movie/video.mp4. Preserve scene.json and score.wav for replay. The JSON summary appears on stdout. Failures include a nonzero exit code and diagnostic text. Recorded takes, voice versions and speech durations can change the winning solution.

To change words or paths, edit the expanded recipe.json and pass that file to `hme direct` in a new directory. Keep `boarding.auto` true and `boarding.say` populated. The compiler discovers the deck from the contours again. Existing explicitly positioned recipes are supported through `hme lesson`.

For a bicycle, keep the expanded paths and machine together. Change the brief to refit the machine. The [bicycle guide](bicycle.md) describes the separate ride checks.

## How to read the sailboat plan

1. **Artwork** comes from [director.mjs](../../src/lesson/director.mjs). Dimensions generate quadratic or polygonal hulls, masts, sails and flags in an 800 × 700 pad. The style also controls sky, coast, contrast and stroke weight. The moonlit star follows the moving bow before its ascent.
2. **Landing** uses [choreography.mjs](../../src/motion/choreography.mjs). It searches closed contours for horizontal top edges, projects crossing obstacles into a body-height band, reserves room for both feet and searches from the left in one-unit increments. It favors clearance and wide support while penalizing travel. The report gives the winning contour index, surface, stance, margin and counts.
3. **Reach** uses the same pencil dimensions that generate its art. Opposing horizontal barrel edges define graspable bands. The planner trims the ends by the half-width of the paw. It tests a grip grid including both endpoints against eight starting offsets. A continuous lean policy positions the shoulder. Each candidate must keep a fixed grip during every stroke and lift, fit the arm span, stay on the forward side and avoid large elbow jumps. The score penalizes uncomfortable reach, lean, elbow speed and starting displacement. Stable loop order breaks ties.
4. **Performance** bakes a two-bone solution and two separately timed foot transfers to native tracks. The footfall schedule, balance response and camera cuts are authored rules. Pip chooses a starting stance and leans while drawing. There is no free-form walking planner. The rig and vessel still assume a left shore, upright tool coordinates, a horizontal deck and a bounded drawing area.
5. **Evidence** comes from [contact-audit.mjs](../../src/lesson/contact-audit.mjs). The audit resamples the rounded scene and checks both joints, paw against grip, tip against the stroke, planted feet against shore and then deck. It fails at 0.025 stage pixels. This measures geometry before encoding, not human judgment or pixel identity across platforms.

| Failure | Meaning and repair |
|---|---|
| NO_GRIP | No sufficiently long parallel edges fit the paw. Enlarge the usable barrel or revise the tool adapter. |
| NO_REACH | No single grip and starting offset survived the entire trajectory. Try a longer pencil, narrower hull or slower stroke. |
| NO_LANDING | No usable support. Clear the aft sail, widen the deck or change its silhouette. |
| CONTACT_DRIFT | Baked joints or contacts missed tolerance. Inspect the named frame and parent pivots before rendering. |

Run `node --test tests/lesson/*.test.mjs` for the contact, geometry, style, replay and CLI tests. The planner is local deterministic code. An open model can supply the JSON, but no particular model or quality equivalence has been benchmarked.
