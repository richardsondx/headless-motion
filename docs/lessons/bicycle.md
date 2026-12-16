# Pip and the Windmill

Pip draws a bicycle, puts on a helmet at the change of shot, steps onto the pedals, rides to a windmill and recaps the drawing. The [brief](bicycle.json) contains no coordinates, artwork, grip points or keyframes.

## Run from a shell

Follow the [kit setup](headless.md) for Node, FFmpeg and offscreen Chromium. Use the installed Samantha voice on macOS or omit the voice flag for a portable instrumental render.

```sh
node src/cli/hme.mjs direct docs/lessons/bicycle.json --dir out/windmill --voice Samantha --render draft
ffmpeg -i out/windmill/movie/video-muxed.mp4 -i out/windmill/movie/captions.vtt \
  -map 0:v -map 0:a -map 1:0 -c:v copy -c:a copy -c:s mov_text \
  -metadata:s:s:0 language=eng -metadata title="Pip and the Windmill" \
  -movflags +faststart out/windmill/Pip-and-the-Windmill.mp4
```

Try another fit with only Node. Inspect `out/trail/plan.json` and `out/trail/contacts.json` before spending time on encoding.

```sh
printf '%s\n' '{"id":"trail","subject":"bicycle","leg":480,"terrain":1,"gear":2}' |
  node src/cli/hme.mjs direct - --dir out/trail
```

| Field | Default | Meaning |
|---|---:|---|
| leg | 412 | Extended hip to ankle length in rig units, 360–480 |
| terrain | 0.48 | Preference for larger wheels from 0 to 1. The road stays level |
| gear | 1.75 | Wheel turns per pedal turn from 1 to 3 |
| pace | 1 | Pencil speed multiplier from 0.4 to 2 |
| pencilLength | 641 | Tool length from 400 to 900. Reach can fail |

## What the engine decides

1. [Fit the machine](../../src/construction/cycle.mjs). Search 12,474 combinations of wheel radius, crank length, crank height, saddle setback and rise. For a fixed hip, the distance to the ankle orbit centre plus the crank length gives the maximum leg extension. Reject poor reach and clearance, then search steering positions within both arms' seated and standing reach. Score the feasible candidates for posture, fork placement and wheel preference. Inspect `machine.stats` for rejections.
2. [Construct the drawing](../../src/construction/mechanism.mjs). Brace the joints with nondegenerate triangles. Trace each link once in one continuous line. Project the fitted parts into the drawing pad. Choose the shortest total pencil travel between directed strokes subject to dependencies. For instance the seat needs a post, while the fork and post can trade places. Inspect `machine.drawing` for dependencies, order and pen-up distance from the pad's left midpoint.
3. [Perform](../../src/lesson/ride.mjs). Solve pencil grip and reach against the generated paths. At the cut, reuse those strokes and add spokes, pedals and grips. Search approach distance and lean over the mount. Plant one foot, push up, transfer the second foot and lock the seat. Solve knees and elbows from pairs of circle intersections. Integrate speed to give distance, divide by tire radius to get wheel rotation, then divide by gear for the crank. The lane markings use the same distance.
4. [Verify](../../src/lesson/contact-audit.mjs). Sample the rounded scene before encoding. The pen and drawing arm must agree within 0.025 stage pixels. During mounting and riding the evaluator rounds scale to three decimals, so the tolerance is 0.5 stage pixels for the wheels, road, gearing, crank, grips, shoes and saddle. A failed fit, mount or contact exits with a diagnostic.

## Reuse and limits

Use `joint`, `triangulate`, `traceLinks`, `circle`, `orderStrokes` and `rolling` independently. The ordering solver accepts up to 14 uniquely named directed strokes. The linkage tracer expects a connected graph with zero or two odd vertices. Run `node --test tests/lesson/bicycle.test.mjs` for examples.

The bicycle's functional parts, allowed proportions, narration and action beats are authored. Geometry and contact motion are solved. A new object family still needs its own construction rules and performance adapter. This is side-view kinematics with a fixed bend direction and a flat road. It does not simulate balance, collisions or steering in depth.
