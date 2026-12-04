# P4 reference-free QA — pixel / determinism half

Runs alongside the reference-based checker (`src/checker/`, pred-v1).
It never touches pred-v1, the checker, or the renderer core.

## Files

- `checks.py` — check functions 4–7 on decoded RGB frame arrays.
  Metrics reuse `src/checker/metrics.py` (`ssim_frame`, `psnr_frame`,
  `luma`); LPIPS follows checker S6 precedent (missing torch/lpips →
  UNMEASURED, never a pass).
- `cli.py` — `python3 src/qa/cli.py --frames-dir DIR | --video FILE`
  with `--frames-dir-b/--video-b` (check 4), `--golden FILE`
  (check 7), `--skip-determinism`. Prints/writes a JSON report
  `{gate, checks[], frames, thresholds}`; exit 0 only on gate PASS.
- `prove-determinism.mjs` — the real-render determinism proof:
  renders the same scene twice via the real `renderScene()` (previs
  480p), compares per-frame SHA-256 hashes. `--skip` writes an
  UNMEASURED report instead of rendering. Kept out of the fast unit
  suite on purpose — it launches Chromium.

## Checks and thresholds

| Code | What | Threshold |
|---|---|---|
| P4-DETERMINISM | two renders, same scene | 100% SHA-256 match, 0 differing pixels |
| P4-FLICKER-SSIM | worst consecutive-frame SSIM drop (1 − SSIM) | ≤ 0.05 |
| P4-FLICKER-LUMA | worst consecutive mean-luma swing | ≤ 3% |
| P4-LOOP-SEAM-SSIM | final frame vs frame 0 | SSIM ≥ 0.98 |
| P4-LOOP-SEAM-LPIPS | final frame vs frame 0 | LPIPS ≤ 0.02 |
| P4-GOLDEN-PSNR | frame vs approved golden | PSNR ≥ 38 dB |
| P4-GOLDEN-SSIM | frame vs approved golden | SSIM ≥ 0.98 |
| P4-GOLDEN-LPIPS | frame vs approved golden | LPIPS ≤ 0.03 |

Each result carries `code`, `frame` (worst frame), `value`,
`threshold`, `comparator`, `status` (PASS/FAIL/UNMEASURED).
Gate: FAIL if any check FAILs; else UNMEASURED if any check is
UNMEASURED; else PASS. UNMEASURED is never a pass.

## Notes

- Check 7 runs only for approved explainer frames. A size mismatch
  against the golden is a FAIL, not a skip.
- LPIPS is UNMEASURED in this environment (torch/lpips not installed);
  that is reported, not hidden. Install torch+lpips to measure it.
- Cost (measured Nov 20, 2026): one 1080p SSIM pair costs ~2.2 s with
  the numpy checker, 0.31 s at 854x480. A full-rate flicker pass over
  a 300-frame 1080p video takes ~11 min, so `cli.py` takes
  `--sample-every N` (flicker SSIM only; luma swing stays per-frame)
  and records the step in the report. Prefer previs 480p frames for
  full-rate flicker.
- Checks 1–3 (bone-length audit, kinematics, loop parity) are the
  geometry half of P4 and are NOT in this module — they need evaluated
  poses, not pixels.
