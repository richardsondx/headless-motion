# Dialogue aligner (P3)

Turns spoken audio, a transcript, or TTS timestamps into an
`hme.viseme-track/1.0` cue list. The sibling mouth-mapping step turns
cues into per-frame `face {expression, mouthOpen, eyeClose}` for the P1
motion compiler. Nothing here touches the renderer or any other layer.

## Files

- `viseme-track.schema.json` — the track contract.
- `align.mjs` — the four aligners plus shared helpers.
- `../tests/dialogue/align.test.mjs` — unit tests (no binary needed
  except the Rhubarb end-to-end check, which is skipped when the
  binary is absent).

## The track contract

Cues are monotonic, non-overlapping, and cover `[0, audioDurationSec]`
exactly; `X` fills gaps and silence. `sampleAtFrame(track, frame, fps)`
samples the centre of the frame, `t = (frame + 0.5) / fps`, and returns
the cue containing `t`, else an `X` cue with open 0. `debounce(track,
minFrames = 2, fps)` merges any cue shorter than `minFrames` into its
neighbour (previous preferred, else next); coverage stays complete and
total duration unchanged. Validation errors are named codes with
JSON-pointer paths: `VISEME_TRACK_GAP`, `VISEME_UNKNOWN`,
`CUE_OVERLAP`, `CUE_START_END`, `VISEME_TRACK_COVERAGE`, and others —
see `validateVisemeTrack` in `align.mjs`.

`audioSha256` is the SHA-256 of the audio file, or of
`transcript + "\n" + durationSec` (transcript aligner) or of the
canonical timestamp JSON (TTS aligner) when there is no audio file.

## Aligners (caller picks one; no silent fallback)

| Aligner | Quality | Input | Notes |
|---|---|---|---|
| `alignRhubarb` | phoneme | WAV/audio + transcript | Real Rhubarb 1.13.0 binary. Throws `RHUBARB_UNAVAILABLE` when the binary is absent. |
| `alignTranscript` | approximate | transcript + duration | Deterministic: same inputs give a byte-identical track. |
| `alignEnergy` | approximate | WAV/audio, no transcript | RMS speech/silence split. Phonemes are NOT recovered. |
| `alignTts` | phoneme (phonemes) / approximate (words) | TTS timestamps | Unknown shape throws `TTS_TIMESTAMP_UNKNOWN`; no timestamps throws `TTS_NO_TIMESTAMPS`. |

## Rhubarb binary

Free, downloaded once from
https://github.com/DanielSWolf/rhubarb-lip-sync/releases (v1.13.0
Linux zip). It lives under `out/tools/rhubarb-1.13.0/` — `out/` is
git-ignored, so the binary is never committed and never vendored into
`src/`. `alignRhubarb` also honours `RHUBARB_BIN` and a `rhubarb`
on `PATH`. The exact version used is recorded in
`source.detail` (from `rhubarb --version` at run time).

## Grapheme -> viseme table

Documented approximation in `align.mjs` (`GRAPHEME_RULES`,
`PHONEME_TO_VISEME`). Digraphs first, then single letters:

- `oo/ou/ue` -> G, `ee/ea/ie` -> E, `ai/ay/au/ar` -> A, `ow/oa/oi/oy/or` -> H,
  `er` -> C, `ir` -> E, `ur` -> G, `ch/ck` -> D, `sh/th/ph` -> F, `ng` -> G
- `a` -> A, `e` -> C, `i/y` -> E, `o` -> H, `u` -> G
- `m/b/p` -> B, `t/d/k/g/l/n/j` -> D, `s/z/x/f/v` -> F, `h` -> X,
  `r` -> H, `w` -> G, `c` soft before e/i/y (-> F) else hard (-> D)

Mouth openness per viseme: A 0.25, B 0, C 0.4, D 0.5, E 0.7, F 0.45,
G 0.85, H 0.9, X 0.

## Energy fallback threshold

Per 10 ms window RMS. Let p90 be the 90th percentile of window RMS
and noise the median of the lowest 20% of windows. Threshold =
noise + 0.3 * (p90 - noise). Windows at or above threshold are speech
(viseme C, open = mean RMS / p90, floored at 0.15); below are silence
(X, open 0). MP3 input is converted to WAV with ffmpeg first; WAV
input is read directly with the pure-JS reader in `align.mjs`.
