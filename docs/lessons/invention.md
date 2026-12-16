# The 2040 instrument and the working prototype

## The prize demonstration, imagined

A director draws a loose circle for a head, two marks for feet and a curve for a back. She puts a pencil on the table and asks the actor to pick it up without waking a sleeping bird. The actor reaches. The director moves the table a handspan away. On the second take the actor shifts onto the front foot, lowers the shoulder, opens the thumb, catches the pencil and lets the elbow settle. The tip never touches the bird.

The imagined instrument is a motion drawing instrument. The director can scrub it by asking for the moment just before the grip, or replace the otter with a lanky fox and preserve the hesitation. It reads four kinds of evidence.

1. **Proportion.** It measures head width, shoulder separation, ribcage, pelvis, neutral reach, paw volume, sole thickness and the character's characteristic curves across model sheets. It estimates which changes reflect perspective and which are intentional design changes.
2. **Load.** It reads the support polygon under the feet, friction, mass, balance, anticipated contacts and the region each joint can reach. A hovering foot, a supporting foot and a foot pressing a pedal get different shapes.
3. **Timing.** It reads gaze before the reach, acceleration through the arc, the instant weight transfers and the smaller delayed movements after impact. It distributes a correction across adjacent frames so an elbow never has to catch up in a single drawing.
4. **Readability.** It looks at the projected picture. Can a viewer distinguish the thumb from the handle, the wrist from the forearm and a bent knee from an extra foot? A pose can be mechanically valid and still fail this check.

Three fictional breakthroughs earn the prize. A measuring instrument separates body shape from camera projection. A contact solver considers a whole action at once, including alternative grips and footfalls. A contour solver draws a continuous silhouette around that solution, checking negative space, line weight and the overlap of fingers and props. For the same inputs it uses fixed candidate order, recorded decisions and repeatable curve evaluation. A director can lock a particular grip and rerun the rest of the shot.

## What runs today

The [name interpreter](../../src/construction/words.mjs) asks a local text-only Qwen model for a short description, a typed list of spatial relationships, and a separate action classification. It supplies no example drawing, coordinates or image. The model supplies prior knowledge. A name alone cannot supply spatial knowledge without some learned or authored prior.

The [assembly solver](../../src/construction/invent.mjs) works with a hull, openings, supports, projections and paired spinning devices attached to sockets. An outboard socket needs a link back to the body. The solver varies body aspect, opening size and reach, projects the curves into drawing space, and passes each candidate through the geometry observer and entry planner. It scores viable candidates for proportion, fit and travel between strokes. Object and part names play no role in shape selection. The generated paths are the inputs to both the ink and the moving machine.

The [motion solver](../../src/motion/contour.mjs) keeps a fixed skeletal chain as the reach constraint. For two equal bones of length r, whose end points are d apart, the hinge lies on a circle of radius sqrt(r² − d²/4). It chooses a sideways bend, smooths it over nine samples and puts the remaining displacement into depth. A leg seen head-on can flex toward the viewer instead of forcing a large sideways knee. Two tapered cubic curves meet with a common tangent on each side of the hinge. The cap at each end shares the contact centre. [Pip's rig](../../src/lesson/anatomy.mjs) chooses a smaller lateral bend for standing than for a working arm. It derives the flight leg length from head width, uses a hanging paw at rest, and swings the farewell hand around the shoulder. The torso uses a filtered view of the pen trajectory while the tip is constrained at every sample.

The [audit](../../src/lesson/contact-audit.mjs) checks the evaluated contour ends, scale, bone geometry and contacts. It records the maximum visible hinge acceleration in half-limb lengths per frame squared. This is a diagnostic, not a studio quality score. The static drawing of the paw, finger marks, clothing, movement phases and coastal staging are authored. Hand orientation follows the task, with no simulation of individual finger pressure. This prototype infers neither a complete 3D actor nor a learned performance style.

## Run headlessly

Start with the [kit setup](headless.md). The bare-name command requires Ollama serving the local model qwen2.5:7b-instruct at 127.0.0.1:11434. The example uses the macOS Samantha voice. Omit the voice flag to use the score alone.

```sh
HME_STREAM=1 HME_WORKERS=3 node src/cli/hme.mjs direct helicopter \
  --dir out/invent --voice Samantha --render draft
ffmpeg -i out/invent/movie/video-muxed.mp4 -i out/invent/movie/captions.vtt \
  -map 0:v -map 0:a -map 1:0 -c:v copy -c:a copy -c:s mov_text \
  -metadata:s:s:0 language=eng -metadata title="Pip Invents a Helicopter" \
  -movflags +faststart out/invent/Pip-Invents-a-Helicopter.mp4
```

HME_STREAM=1 pipes ordered images to FFmpeg during capture. This saves the temporary frame file at the cost of concurrent encoder load. The default renderer still uses a temporary file.

Use JSON for reproducible work. Model versions, hardware and installed voices may affect the initial take even with temperature zero and a fixed seed. The semantic record freezes the model output, the recipe freezes the drawing, and the scene plus score freeze the performance.

```sh
node src/cli/hme.mjs direct out/invent/invention.json --dir out/refit
node src/cli/hme.mjs direct out/invent/recipe.json --dir out/replay
HME_STREAM=1 node src/cli/hme.mjs render out/invent/scene.json \
  --profile draft --render-out out/reencode --out out/reencode.json
```

**Scope.** Name-driven staging currently supports a small family of enclosed flying vehicles with an accessible base and visible paired spinners. It assumes a side view, up to 14 marks, and the same entry and flight choreography. Unsupported combinations fail with NO_LAYOUT. A plausible but incorrect text description can still lead to an incorrect drawing. Existing JSON workflows remain available for other subjects.

Run `node --test tests/lesson/invention.test.mjs` for the geometry and invariant tests. They run without a model.
