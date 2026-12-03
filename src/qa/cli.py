"""P4 QA CLI: run the reference-free pixel checks on real rendered frames.

Inputs are real frames, never synthetic arrays in production use:
  --frames-dir DIR   directory of frame PNGs (renderer --keep-frames
                     output, e.g. out/<name>/frames, 000000.png ...)
  --video FILE       an mp4 decoded with the checker's own decode.py
  --frames-dir-b DIR second render's frame dir, for check (4) determinism
  --video-b FILE     second render's video, for check (4)
  --golden FILE      ONE approved explainer frame (PNG); check (7) runs
                     only when this is given, at --golden-frame N
  --golden-frame N   frame index in the run that the golden compares to
  --skip-determinism report check (4) as UNMEASURED instead of running it
  --out FILE         write the JSON report here (default: stdout only)

Output JSON: {"gate": PASS|FAIL|UNMEASURED, "checks": [...]} where each
check has code, frame, value, threshold, comparator, status, detail.
UNMEASURED is never a pass: the gate is UNMEASURED (not PASS) when any
check could not be measured -- e.g. LPIPS without torch/lpips, or a
skipped determinism run.
"""
import argparse
import json
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from src.checker import decode as _decode  # noqa: E402
from src.qa import checks  # noqa: E402


def load_frame_dir(d):
    """Frame PNGs (or PPMs, which the node tests write) in name order."""
    from PIL import Image
    files = sorted(p for p in Path(d).iterdir()
                   if p.suffix.lower() in (".png", ".ppm", ".jpg", ".jpeg"))
    if not files:
        raise SystemExit(f"QA_LOAD_FAIL no frames in {d}")
    return [np.asarray(Image.open(f).convert("RGB")) for f in files]


def load_video(path):
    p = _decode.probe(path)
    return list(_decode.decode_frames(path, p["width"], p["height"]))


def load_image(path):
    from PIL import Image
    return np.asarray(Image.open(path).convert("RGB"))


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--frames-dir")
    ap.add_argument("--video")
    ap.add_argument("--frames-dir-b")
    ap.add_argument("--video-b")
    ap.add_argument("--golden")
    ap.add_argument("--golden-frame", type=int, default=0)
    ap.add_argument("--skip-determinism", action="store_true")
    ap.add_argument("--sample-every", type=int, default=1,
                    help="flicker SSIM sampling step; 1 = every pair. "
                         "Luma swing is always per-frame. Recorded in report.")
    ap.add_argument("--out")
    args = ap.parse_args(argv)

    if bool(args.frames_dir) == bool(args.video):
        ap.error("give exactly one of --frames-dir / --video")
    frames = (load_frame_dir(args.frames_dir) if args.frames_dir
              else load_video(args.video))

    run_b = None
    if args.frames_dir_b or args.video_b:
        run_b = (load_frame_dir(args.frames_dir_b) if args.frames_dir_b
                 else load_video(args.video_b))
    if args.skip_determinism and run_b is not None:
        ap.error("--skip-determinism conflicts with a second run")

    results = []
    if run_b is not None:
        a = [(i, checks.frame_sha256(f), f) for i, f in enumerate(frames)]
        b = [(i, checks.frame_sha256(f), f) for i, f in enumerate(run_b)]
        results += checks.check_determinism(a, b)
    elif args.skip_determinism:
        results.append({"code": "P4-DETERMINISM", "frame": None,
                        "value": None,
                        "threshold": {"hash_match_pct": 100.0,
                                      "diff_pixels_max": 0},
                        "comparator": "==", "status": "UNMEASURED",
                        "detail": "determinism run skipped by flag; "
                                  "second render not performed"})
    results += checks.check_flicker(frames, step=args.sample_every)
    results += checks.check_loop_seam(frames)
    if args.golden:
        golden = load_image(args.golden)
        if not (0 <= args.golden_frame < len(frames)):
            raise SystemExit(f"QA_LOAD_FAIL golden frame {args.golden_frame} "
                             f"outside [0, {len(frames)})")
        results += checks.check_golden(frames[args.golden_frame], golden,
                                       args.golden_frame)

    report = {"gate": checks.gate_verdict(results), "checks": results,
              "frames": len(frames), "sample_every": args.sample_every,
              "thresholds": checks.THRESHOLDS}
    text = json.dumps(report, indent=2) + "\n"
    if args.out:
        Path(args.out).write_text(text)
    sys.stdout.write(text)
    return 0 if report["gate"] == "PASS" else 1


if __name__ == "__main__":
    raise SystemExit(main())
