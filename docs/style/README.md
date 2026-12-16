# Style Lab

**New · [From atomic clusters to a living reef](semantic.md)** — study the construction of repeated objects, then compile a new scene with `compose-style`.

Take a local clip or still, measure its drawing, reconstruct the first frame as editable vector shapes, then transfer selected traits to another scene. This runs offline with classical computer vision and the Headless Motion renderer. No model weights or API keys.

![One orbit scene rendered with dusk and night profiles](../../assets/brand/orbit.gif)

Both satellites follow [the same authored route](orbit.json). The left one inherits timing from the first five seconds of [a mountain sunset](../showcase/char-fisherman-wide.mp4). The right one inherits timing from [a particle study](../showcase/particles-night.mp4). Watch the right satellite move while the left waits.

## The 2054 prize demonstration, imagined

A director gives the lab a short science film and one request. Draw a deep-sea observatory as if the same team had made it. She locks the camera, doubles the pressure on the glass and asks for a more hesitant opening. The instrument redraws the dome, holds the first bubble for six frames and delays the fish's turn until the light reaches it. Each decision points back to an observation or a prior. The director can replace either.

Three fictional advances make this possible.

1. **Recovering the drawing process.** A solver proposes several construction histories for each frame. It tries overlapping disks, clipped paths, ink strokes and shaded solids. It renders each hypothesis, measures the remaining edge and color errors, and charges for extra control points. An edge that disappears behind a passing object and reappears later helps identify a continuous hidden contour. Equally good explanations remain available for review.
2. **Separating subject from style.** The lab aligns many views in coordinates attached to the subject. A head turning changes its projected width. A head drawn consistently wider across many subjects suggests a design convention. The instrument learns conditional relationships such as eye spacing relative to face width, highlight radius relative to curvature and foreground contrast relative to surrounding paint. A single still can constrain visible ratios. It cannot prove how an unseen pose or a future beat should look.
3. **Recovering the performance.** The instrument solves for a camera, an articulated actor and a clock together. It compares arcs, foot plants, anticipation, exposure length, overshoot and delayed secondary motion against the source. It tests its explanation by predicting withheld frames and redrawing an unseen subject. An artist can keep the poses and replace only the rhythm.

The prize is for making these decisions reproducible. Candidate order, penalties, assumptions, chosen paths and timing curves travel with the drawing. The fictional instrument can propose an explanation of the artist's choices. Pixels alone cannot identify a unique original rig or intention.

## Run the prototype

From the repository root, follow the [renderer setup](../../README.md#first-render) and install the optional analysis dependencies. The observer uses `HME_PYTHON`, then the checkout's `.venv/bin/python`, then `python3`. The transfer step runs in Node alone.

```sh
python3 -m venv .venv
.venv/bin/python -m pip install -r src/styles/requirements.txt

node src/cli/hme.mjs learn-style docs/showcase/char-fisherman-wide.mp4 --seconds 5 --dir out/dusk
node src/cli/hme.mjs learn-style docs/showcase/particles-night.mp4 --seconds 5 --dir out/night

for take in dusk night; do
  node src/cli/hme.mjs apply-style out/$take/style.json docs/style/orbit.json \
    --motion --out out/$take/orbit.json
  HME_STREAM=1 node src/cli/hme.mjs render out/$take/orbit.json \
    --profile draft --render-out out/$take/movie --out out/$take/render.json
done
ffmpeg -i out/dusk/movie/video.mp4 -i out/night/movie/video.mp4 \
  -filter_complex hstack -pix_fmt yuv420p out/Style-Lab.mp4
```

For a still, run `node src/cli/hme.mjs learn-style assets/brand/hero-dock-dusk.png --dir out/still`. Omit `--motion` when applying a still. The observer reads 10 seconds by default from `--start` (zero by default), capped at 60 seconds or 1,800 frames. Trim long videos to a representative shot before measuring. Use local material you have permission to adapt.

![Dusk study with swatches, reconstruction, shape measurements and motion graph](dusk.svg)

| Output | How to use it |
| --- | --- |
| `objects.json` and `objects.svg` | Inspect candidate parts, adjacent-frame identities and a diagram of typical groups. |
| `study.svg` | Inspect the palette, simplified reconstruction and motion spikes. Each graph is scaled to its own peak. |
| `style.json` | Keep the measured palette, drawing statistics, source digest, library versions, shot spans and curves. Review or edit before transfer. |
| `frames.json` | Inspect adjacent frame pairs by zero-based destination frame. The first frame has no predecessor. A cut or missing track has no measured travel. |
| `redraw.scene.json` | Render a one-frame scene or edit the fitted shapes. The reconstruction contains no embedded source frame. |

## How the measurements become animation

**Paint and proportion.** Up to 24 sampled frames share a palette of up to 12 colors. Population-weighted farthest-point initialization and ten refinement passes in OpenCV Lab keep clustering repeatable. The longest raster edge is at most 480 pixels. Segmentation finds connected regions above 0.035% of frame area. Interior regions contribute area, bounding aspect, circularity and simplified vertex counts. These are counts across samples, so a persistent region can contribute several times. Flatness measures local luminance range. Contrast measures the 5th to 95th percentile spread. Thin dark marks are estimated with a local morphological filter and distance transform.

**Reconstruction.** Fit axis-aligned rectangles and ellipses when a contour supports them. Simplify the remaining boundaries into polygons and paint larger regions first. This worked well for the mountain silhouettes. Gradients became bands, fine boat detail disappeared and enclosed holes can fill in. Layer order, line weight and segmentation are estimates.

**Performance.** A large, widespread color change marks a potential edit. Within a shot, forward and backward Lucas–Kanade tracking rejects inconsistent matches. Median border flow estimates translation when at least five border features survive. Residual motion helps diagnose local movement. The timing curve uses total travel of the fastest tenth of accepted features, including camera movement. Displacements below 0.12 analysis pixels count as holds. Speed, acceleration and jerk use frame heights per second, per second squared and per second cubed. The latter two describe changes in aggregate speed, so tracking noise can inflate them.

Each shot with at least three tracked pairs, at least 80% coverage and 1% of frame height in travel yields a 33-point cumulative progress curve. Missing travel is interpolated within the shot. The median curve gives each eligible shot one vote. Stills have null motion. Static clips and clips with inadequate tracking have no transferable curve. Flashes can look like edits, pans can look like acting, and variable frame rates are approximated by nominal FPS.

**Transfer.** Map paint through a lightness-ordered OKLab ramp, borrowing the strongest measured chroma for saturated accents. Blend in some original lightness to retain separation. Existing strokes change within half to twice their width, and existing rounded rectangles respond to circularity. The tool leaves layout and authored shape paths intact. Review text legibility and relative asset paths after moving a scene. Use `--motion` for median timing or `--shot 0` for one shot. All numeric tracks use one clock sampled at output frames. This keeps the output duration and route, including any existing easing. Motion transfer accepts silent shape/text scenes without cameras, part schedules, captions or events. It does not infer joints, recover individual acting choices or generate new subjects from a reference.

## Check the claim

Run `node --test tests/cli/style.test.mjs`. The tests include a generated still, a lossless cut between two moving shots, repeated extraction, missed evidence and synchronized transfer. The reference run used OpenCV 5.0.0 and NumPy 2.5.2. On this checkout two dusk extractions produced identical profile, frame, vector and report files. Of 120 rendered frames, the dusk take had 69 distinct hashes, including 30 identical opening frames and 23 identical closing frames. The night take had 120 distinct hashes. Those counts demonstrate timing differences. They do not measure artistic fidelity. Reuse the stored profile for replay across decoder versions.

For existing reference diagnostics, `hme help frame-style` describes the prompt and CSV workflow. To integrate the new functions directly, see [observation](../../src/styles/observe.py), [transfer](../../src/styles/transfer.mjs) and [CLI](../../src/cli/style.mjs).
