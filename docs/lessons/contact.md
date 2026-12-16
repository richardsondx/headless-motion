# All Aboard

![Nine frames from the episode](aboard.png)

Open **All aboard** in `npm run desk`. Edit the script, the deck position or the pause between strokes, then preview the Board and Sail beats. The desk preview uses transcript timing. The recorded or synthesized version reschedules each beat to fit its audio.

```sh
node src/cli/hme.mjs lesson docs/lessons/aboard.json --dir out/aboard --voice Samantha
node src/cli/hme.mjs render out/aboard/scene.json --profile draft --render-out out/all-aboard --out out/aboard-report.json
```

The first command uses macOS speech and FFmpeg. For other platforms omit the voice option or pass `--recordings ./takes` with WAV files named after each beat, including board.wav. The episode is in out/all-aboard/video-muxed.mp4, with captions.vtt alongside it. See the [setup guide](README.md) for browser configuration.

## How to change the performance

The [recipe](aboard.json) opts into interaction with this block.

```json
"boarding": {
  "deck": [80, 470],
  "stance": [175, 470],
  "say": "All aboard! One foot up, and now the other."
}
```

The first stroke must start at the deck point and travel horizontally right along the gunwale. The stance marks the centre of Pip's standing position in the same 800 × 700 drawing coordinates. Leave at least 75 units to each end and clear the aft sail around the passenger. The editor reads the deck point from the first stroke. The adapter is designed for the sample's proportions and a nearby shore. Recheck the shot if you substantially change the silhouette or move the stance far from the stern.

Pip holds the pencil from the opening through the color reveal. The pencil tip and ink use the same measured path. A fixed grip lies 545 stage pixels along the barrel. Pip leans to keep the grip within reach of two 186-pixel arm segments. The shot cuts to a larger view of the finished boat. The right foot lifts at frame 11 of the boarding beat and lands at 36. The left lifts at 38 and lands at 64. The contact schedule in beats.json drives the footfall sounds. The same drawing nodes carry the passenger through the waves. The shoulders counter the roll with a three-frame delay, and the hat and arms respond five frames behind the boat. The recap cuts back to the drawing setup.

## Reuse the motion functions

[contact.mjs](../../src/motion/contact.mjs) is independent of Pip and the lesson format. All functions use screen coordinates, clockwise degrees and uniform positive scale.

- `pose(x,y,rotation,scale,pivot)` places a local pivot at a world point. `anchor(pose,localPoint)` resolves any point on that object.
- `grasp({shoulder,tip,grip,rotation,lengths})` places a tool at its tip, resolves its local grip and invokes the two-bone arm solver. The upper and lower poses assume local +X along each limb. It throws when the grip is unreachable.
- `stepOnto` transfers a contact from a starting pose to a socket on a moving carrier. Use one call per foot or attachment. After landing it inherits carrier rotation, position and scale.
- `balance(sample,frame,options)` returns a bounded compensating angle from a delayed platform sample. The sampler should define its resting pose before motion starts.
- `bakePose(node,track,start,end,sample)` emits native transform tracks for an unparented node, with an exclusive end frame. Supply the lesson compiler's track callback or an equivalent function that accepts a node ID, transform field and ordered frame/value pairs. Use a constant local pivot and no competing transform tracks.

For example, a passenger's shoe on an elevator can use the same constraint.

```js
import { pose, stepOnto, bakePose } from "./src/motion/contact.mjs";

const elevator = f => pose(600, 840 - Math.max(0, f - 36) * 2);
const track = (node, field, pairs) => scene.timeline.push({
  node, prop: "transform." + field, keys: pairs.map(([f, v]) => ({ f, v }))
});
bakePose(shoe, track, 0, 96, frame => stepOnto({
  frame, lift: 10, land: 30, height: 65,
  from: pose(500, 900, 0, 1, [40, 60]),
  platform: elevator(frame), socket: [60, 0]
}));
```

Run `node --test tests/lesson/*.test.mjs`. The tests measure the linked joints, the pencil against its path, both planted soles and the SVG transforms after out-of-order seeks. They also change the hull and narration timing. This implementation uses authored motion and kinematic constraints. It does not simulate buoyancy, infer arbitrary deck surfaces, or automatically plan a new approach to an unreachable target.
