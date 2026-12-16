# From a vector reference to a flight

Start with the [headless setup](headless.md). The [episode brief](helicopter.json) supplies a local reference and the action goal. Dialogue is optional. The operating system provides narration when requested.

```sh
npm ci
node src/cli/hme.mjs direct docs/lessons/helicopter.json --dir out/sky --voice Samantha --render draft
ffmpeg -i out/sky/movie/video-muxed.mp4 -i out/sky/movie/captions.vtt \
  -map 0:v -map 0:a -map 1:0 -c:v copy -c:a copy -c:s mov_text \
  -metadata:s:s:0 language=eng -metadata title="Pip Above the Clouds" \
  -metadata comment="$(cat out/sky/CREDITS.txt)" -movflags +faststart out/sky/Pip-Above-the-Clouds.mp4
```

Omit the voice flag on systems without Samantha. Drop the render flag to inspect the generated recipe, plan and contact report using Node alone.

## Bring another object

```sh
printf '%s\n' '{"id":"pod","reference":"docs/lessons/references/pod.svg","goal":"fly"}' |
  node src/cli/hme.mjs direct - --dir out/pod
```

Use a path relative to the JSON file, or to the working directory with stdin. The JavaScript API accepts the SVG text in `direct({id,svg,goal:"fly"})`. Supply a `credit` string to generate CREDITS.txt. The flag `mirror: true` reflects the input. A saved recipe embeds the curves and can be replayed without the source SVG.

- Use a flat SVG with 1–14 closed contours. Each takes up to 127 segments. Supported shapes are paths, circles and ellipses with explicit six-digit hexadecimal fills. Flatten transforms first. Subpaths become separate marks. Masks, holes, groups, text and gradients are outside this subset.
- The [observer](../../src/construction/observe.mjs) measures the curves, ranks enclosed regions by area, finds a wide support below the main silhouette and searches for similar elongated contours on opposite sides of smaller hubs. A flattened hub with a horizontal pair suggests edge-on rotation. Other pairs turn in the picture plane. The input supplies appearance and proportion. The goal supplies the intended action.
- The stroke planner orders marks by prerequisites and pen travel. Each stroke preserves the source layer so changing drawing order keeps the final overlap intact. The projected assembly and the pencil use the same paths.
- The [entry planner](../../src/lesson/travel.mjs) fits Pip to the largest reachable opening and derives two transfers from the support and sill. It adds handrails and controls, cuts a foreground lip from the outline and carries the rig with the vehicle. The timing, lift, coastal scenery and rainbow are directed animation. This is a side-view staging convention. The engine cannot infer safe engineering, physics or arbitrary object functions.
- The [anatomy module](../../src/lesson/anatomy.mjs) uses two equal segments per limb. In the flight and bicycle lessons both hands share a silhouette, shoes share a sole pivot and all bones take their scale from the actor. The drawing stance shifts over two planted feet. Bending and overlap still change the visible shoulder-to-hand distance.
- The [audit](../../src/lesson/contact-audit.mjs) measures the evaluated tracks across drawing, boarding, travel and recap. It checks bone geometry and scale, paw shape, reach, joint continuity, support and control contacts. It rejects jumps larger than three quarters of a segment per frame within a shot. Contact tolerances are 0.025 stage pixels in the drawing shot and 0.5 in the scaled travel shot. Inspect `plan.json` for the hypotheses and `contacts.json` for measured errors.

A wide stripe can be mistaken for a support. A decoration can look like a window. A failed interpretation raises NO_EVIDENCE or NO_ENTRY. Check new references before rendering. The tests include an unrelated [rectangular pod](references/pod.svg) with a single moving pair. Run `node --test tests/lesson/observation.test.mjs`.

## Artwork credit

[Twemoji 1F681](https://github.com/twitter/twemoji/blob/master/assets/svg/1f681.svg) by Twitter, Inc and other contributors, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The [bundled reference](references/1f681.svg) is unchanged. The movie mirrors, outlines and animates the artwork, adds controls and places Pip inside. Keep the attribution with redistributed renders.
