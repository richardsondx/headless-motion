# Storyboard-to-scene compiler — P5

Script → shot list → animatic → compiled episode bundle. One data
model, one resolver, one renderer, one QA gate.

## What it is

- `parser.mjs` — plain-text `hme.script/1.0` → parsed document.
  Real parser, not regex soup: every line either parses or throws a
  named `SCRIPT_*` error with its line number. Nothing is dropped
  silently.
- `shotlist.mjs` — parsed script → `hme.shotlist/1.0`. One shot per
  scene. Every duration is derived and recorded per block: dialogue
  at 2.5 words/sec, pauses as written, stage directions at fixed
  clip-derived frame counts. Directives are real P1
  `hme.directive/1.0` objects.
- `animatic.mjs` — shot list → `hme.animatic/1.0`. Per shot: a
  styleframe (rendered still, previs 480p) and a temp VO timing
  track. The temp VO is a **silent timing track**: word timings from
  the P3 transcript aligner. No TTS, no paid model, no audio file.
- `compiler.mjs` — shot list → compiled `hme.episode/1.0` scenes
  feeding the P0 resolver and the P1 motion compiler, dialogue
  applied last (P3), the P4 QA gate run per compiled scene per
  instance, verdicts attached to the report.
- `cli.mjs` — the entry point.

## Script format

```
TITLE: The Red Ball
LOCATION: house@1.0.0
PROP: toy-ball@1.0.0 carried by milo-1
CAST: milo-1 = milo@1.0.0 at 700, 500
CAST: nia-1 = nia@1.0.0 at 1200, 500

SCENE 1: Milo shows the ball
CAMERA: wide
AT: milo-1 700, 500
SFX: birds outside
MILO: Hello Nia, look at this ball! [pause 24]
[Milo runs across the room]
[pause 12]
```

Header lines (`TITLE`, `LOCATION`, `PROP`, `CAST`) come before the
first `SCENE`. Inside a scene: `CAMERA: wide|medium|closeup|static`,
`AT: <instance> x, y`, `SFX: <note>`, dialogue `NAME: text` (NAME is
a character id or instance id, case-insensitive; a trailing
`[pause N]` / `[beat N]` adds frames after the line), stage
directions `[Name ...]`, and standalone `[pause N]` / `[beat N]`.

Known stage directions: runs/walks across the room, runs/walks to
..., picks up the toy, puts the toy down, sits down, stands up,
laughs, cries, gasps / looks surprised, waves, points at ..., looks
at ..., turns around, hops, smiles / looks happy / looks sleepy /
looks neutral. Anything else is `SCRIPT_UNKNOWN_STAGE_DIRECTION`
with the line number.

## How to run it

From the repo root, with the Test A fixtures:

```
node src/storyboard/cli.mjs compile tests/storyboard/fixtures/script-test-a.txt \
  --bible tests/show/fixtures/bible.json \
  --characters tests/show/fixtures/character-milo.json,tests/show/fixtures/character-nia.json \
  --location tests/world/fixtures/house.json \
  --prop tests/world/fixtures/toy-ball.json \
  --out out/storyboard-test-a
```

Add `--no-styleframes` to skip the previs still renders (the
animatic then records each styleframe as `skipped`).

Output in `<out>/`: `shotlist.json`, `animatic.json`,
`episode.json`, `bundle.json`, `report.json`,
`dialogue-sidecar.json`, `scenes/<sceneId>.json`,
`qa/<sceneId>.json`, `assets/` + `fonts/` (copied in; scenes
reference them as `../assets/<file>` / `../fonts/<file>`),
`styleframes/<shotId>.png` (+ the per-shot render dir). The CLI
prints a JSON summary with the bundle hash, per-scene QA verdicts,
and styleframe statuses. A render failure is recorded in the
animatic (`status: "failed"` + error) and does not fail the compile.

## Determinism and small diffs

Same script + same bible + same characters, location and prop →
byte-identical bundle (SHA-256 in `report.json` → `hashes.bundleHash`).
Scenes compile independently per shot, so cutting a shot or
lengthening a pause changes only the affected shots' scene hashes;
`tests/storyboard/compiler.test.mjs` proves this for a pause change
in scene 3.

## Known limits

- A grasp is reach-checked by P1 against the instance's first-scene
  position in the bundle, while the compiler measures it from the
  current scene's position, so the two checks only agree when a
  grasping instance stages at the same position in every scene. Test
  A does that (Milo at 700, 500 in all three scenes).
- The prop node follows the solved hand only while held, via the P2
  `attachPropsToScene` post-processor; outside the held window it
  sits at its rest point.
- The P1 compiler runs one global directive timeline per shot (no
  two directives overlap), so two characters never act in the same
  frames; the listener is idle while the other speaks, and the mouth
  still moves through the dialogue binding.
- Styleframes need a working Chromium + ffmpeg; without them the
  animatic records the failure and the compile still succeeds. The
  kept still is the renderer's full-resolution captured frame from
  the previs-profile render (the previs video itself is 854x480).
