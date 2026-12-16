# From atomic clusters to a living reef

What would survive if we changed the subject, aspect ratio, layout and frame rate? We measured an illustrated science video and applied the observations to an original underwater scene.

![Midnight Bloom](../../assets/brand/reef.gif)

The reference is [Kurzgesagt — How Radioactive Are Your Teeth?](https://www.youtube.com/watch?v=FPZuklD9eRg&t=33s) from **33.600 to 38.400 seconds**, end exclusive. This run used a 480 × 854 video at 30 fps. The new landscape scene is 1920 × 1080 at 24 fps. The source video stays local. This is an independent experiment.

## What the detector saw

![Detected parts and temporal counts](objects.svg)

Each box represents a candidate object. Each circle locates a detected contrasting region inside that object. The diagram selects a representative frame from each end of the shot. The plot includes the ambiguous frames where objects overlap or leave the view.

| Evidence from 144 frames | Decision in the new shot |
| --- | --- |
| The most frequent group count changes from three to six | Start with three swimmers and separate into six. |
| Typical contrasting regions per group change from 13 to seven | Change the number of luminous beads along each bell. |
| Median linear size falls to 60.82% of its opening value | Scale down during the separation. |
| The last stable group and the first clear spread occur at offsets 63 and 71 | Bridge the overlap from 35.70 to 35.97 seconds in source time. Map spacing over the rest of the shot. |
| Median body and detail colors are `#f03bb7` and `#1ae2d8` | Paint the bells and beads. Use common swatches for the depth gradient. |

The [brief](briefs/reef.json) specifies a reef, seven streamers, seed 42 and 120 frames. It contains no group counts, paint, bead counts or event times. The seven streamers are an independent anatomy choice. They stay constant while the bead count changes.

### Control experiment

![Same reef brief, cluster study on the left and dusk study on the right](control.png)

Both renders use exactly the same scene code, seed and brief. The right uses the first 4.8 seconds of [a mountain sunset](../showcase/char-fisherman-wide.mp4). The detector found no compound groups there. The scene kept its fallback of three swimmers with five beads and no separation. [The tests](../../tests/cli/semantic.test.mjs) also generate an unrelated two-to-four separation with five marks on each object and check the result end to end.

## Reproduce it

Use the [renderer setup](../../README.md#first-render). Replaying the stored measurement only needs the Node toolchain, Chromium and FFmpeg.

```sh
node src/cli/hme.mjs compose-style docs/style/briefs/reef.json \
  --style docs/style/teeth.style.json --out out/reef.json

HME_STREAM=1 HME_WORKERS=2 node src/cli/hme.mjs render out/reef.json \
  --profile draft --verify-determinism --render-out out/reef --out out/reef-report.json
```

Watch `out/reef/run-a/video.mp4`. On the recorded run both 120-frame passes produced MP4 SHA-256 `dbf8ea122aa0d493b2a3551f05456b05c932156ff1c1ce3e4d153da0c8327a08`. The [profile](teeth.style.json) records the source hash and library versions. Different decoders, browsers and encoders can affect those results.

For fresh measurements install the [Python dependencies](README.md#run-the-prototype). Use a local source copy you have permission to analyze. The review tool checks its hash against the study and aligns the two videos by elapsed fraction. Keep the resulting comparison local.

```sh
node src/cli/hme.mjs learn-style reference.mp4 --start 33.6 --seconds 4.8 --dir out/study
node src/cli/hme.mjs compose-style docs/style/briefs/reef.json \
  --style out/study/style.json --out out/new.json
HME_STREAM=1 node src/cli/hme.mjs render out/new.json --profile draft --render-out out/new
.venv/bin/python tools/style-proof.py reference.mp4 out/study out/new/video.mp4 out/review.mp4

node src/cli/hme.mjs learn-style docs/showcase/char-fisherman-wide.mp4 --seconds 4.8 --dir out/control
node src/cli/hme.mjs compose-style docs/style/briefs/reef.json \
  --style out/control/style.json --out out/control/scene.json
HME_STREAM=1 node src/cli/hme.mjs render out/control/scene.json --profile draft --render-out out/control/movie
node --test tests/cli/{semantic,style,hme}.test.mjs
```

## How the inference works

[Object analysis](../../src/styles/objects.py) estimates background color from the top strip of each frame. It thresholds Lab distance, closes small gaps and searches connected foreground regions for smaller contrasting marks. A compact region with at least three such marks becomes a candidate compound. Each mark is stored relative to its enclosing box. Candidate IDs are matched greedily by center displacement and size change within shots. Occlusions can break identities.

The first and last quarters vote on group and part counts. A separation requires a rising group count, similar body colors and smaller linear size. The solver measures nearest-neighbor spacing in normalized coordinates, filters single-frame noise, interpolates the overlap and keeps an increasing spread curve. It estimates a **group transition**. It cannot establish which specific parent produced each child.

[Composition](../../src/styles/compose.mjs) uses that curve for spacing, size and the change of ornament. The broader motion curve drives ascent and drift. The code supplies the habitat, bell silhouettes, arrangement of marks along the rim, swimming cycles, lighting and camera framing. These are authored choices. The detector has no concept of nuclear physics or marine biology.

The current vocabulary covers compact repeated parts and one separation per shot. Set `shot` in the reef brief to select another measured shot. Multiple subjects, gradients, subtitles, heavy occlusion and fast pans can confuse the detector. A single example cannot establish a studio-wide drawing style. This experiment demonstrates a specific transfer of construction and movement to a new subject.
