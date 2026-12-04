"""P4 reference-free pixel QA checks (plan section P4, Gemini Q5 checks 4-7).

Runs ALONGSIDE the reference-based checker (src/checker/, pred-v1);
it does not change pred-v1 or any existing checker file. Metrics come
from the real checker code paths -- ssim_frame / psnr_frame / luma in
src/checker/metrics.py -- never a reimplementation. LPIPS follows the
checker's own precedent (src/checker/stages.py S6): when torch/lpips
is not installed the LPIPS sub-check reports UNMEASURED, never a pass.

Every check returns a dict with a named code, the worst frame number,
the measured value, the threshold, and a status:
  PASS | FAIL | UNMEASURED
A frame list is a list of (H, W, 3) uint8 RGB arrays in frame order.
"""
import hashlib

import numpy as np

from src.checker.metrics import luma, psnr_frame, ssim_frame

# Thresholds: P4 plan / Gemini Q5 answer. Do not tune silently; a change
# here is a QA-policy change and belongs in the plan, not in a fix.
THRESHOLDS = {
    # (4) Render determinism: two renders of the same scene.
    "determinism_hash_match_pct": 100.0,   # % of frames whose SHA-256 matches
    "determinism_diff_pixels_max": 0,      # differing pixels across all frames
    # (5) Inter-frame flicker / pop.
    "flicker_ssim_drop_max": 0.05,         # 1 - worst consecutive SSIM
    "flicker_luma_swing_pct_max": 3.0,     # worst |mean luma change| / 255, %
    # (6) Loop-seam visual continuity: final frame vs frame 0.
    "loop_seam_ssim_min": 0.98,
    "loop_seam_lpips_max": 0.02,
    # (7) Golden-reference regression (approved explainer frames only).
    "golden_psnr_db_min": 38.0,
    "golden_ssim_min": 0.98,
    "golden_lpips_max": 0.03,
}


def _result(code, frame, value, threshold, comparator, status, detail=""):
    return {"code": code, "frame": frame, "value": value,
            "threshold": threshold, "comparator": comparator,
            "status": status, "detail": detail}


def _lpips_score(a, b):
    """AlexNet LPIPS, or None when torch/lpips is unavailable.

    Same behaviour as checker S6: missing weights are UNMEASURED, not 0.
    """
    try:
        import lpips as _lpips
        import torch
    except ImportError:
        return None
    try:
        loss_fn = _lpips.LPIPS(net="alex")
        ta = torch.from_numpy(a.astype(np.float32).transpose(2, 0, 1)[None] / 127.5 - 1.0)
        tb = torch.from_numpy(b.astype(np.float32).transpose(2, 0, 1)[None] / 127.5 - 1.0)
        with torch.no_grad():
            return float(loss_fn(ta, tb).item())
    except Exception:
        return None


def _same_shape(a, b):
    return a.shape == b.shape


def _ssim(a, b):
    return ssim_frame(luma(a), luma(b))


def check_determinism(run_a, run_b):
    """(4) Render determinism hash.

    run_a / run_b: lists of (frame_index, sha256_hex, rgb_array-or-None)
    in frame order, one entry per frame from each of two renders of the
    same scene. 100% SHA-256 match and 0 differing pixels to pass.
    Pixel diffs are counted only where both runs decoded the frame; a
    hash mismatch with no decoded pixels still fails on the hash alone.
    """
    if len(run_a) != len(run_b):
        return [_result("P4-DETERMINISM", None, None, 100.0, "==", "FAIL",
                        f"frame counts differ: {len(run_a)} vs {len(run_b)}")]
    total_diff = 0
    mismatched = []
    for (fa, ha, arr_a), (fb, hb, arr_b) in zip(run_a, run_b):
        if fa != fb:
            return [_result("P4-DETERMINISM", fa, None, 100.0, "==", "FAIL",
                            f"frame order differs at run A frame {fa} vs run B frame {fb}")]
        if ha != hb:
            mismatched.append(fa)
        if arr_a is not None and arr_b is not None and _same_shape(arr_a, arr_b):
            total_diff += int(np.count_nonzero(np.any(arr_a != arr_b, axis=2)))
    n = len(run_a)
    match_pct = 100.0 * (n - len(mismatched)) / n if n else 0.0
    ok = match_pct == 100.0 and total_diff == 0
    detail = (f"{n - len(mismatched)}/{n} frame hashes match"
              + (f"; mismatched frames {mismatched}" if mismatched else "")
              + f"; {total_diff} differing pixels")
    return [_result("P4-DETERMINISM", mismatched[0] if mismatched else None,
                    {"hash_match_pct": round(match_pct, 2),
                     "diff_pixels": total_diff},
                    {"hash_match_pct": 100.0, "diff_pixels_max": 0},
                    "==", "PASS" if ok else "FAIL", detail)]


def check_flicker(frames, step=1):
    """(5) Inter-frame flicker / pop on consecutive frames.

    SSIM drop = 1 - worst consecutive SSIM (<= 0.05); luminance swing =
    worst |mean-luma change| / 255 as % (<= 3%). Frame = the later frame
    of the worst pair. Needs >= 2 frames; a 1-frame clip is UNMEASURED.
    step > 1 samples every step-th frame pair (measured: one 1080p SSIM
    costs ~2.2 s with the numpy checker, so a full 300-frame 1080p video
    takes ~11 min at step 1; step samples the same check, and the report
    records the step used). Frame numbers in results are true indices.
    """
    if len(frames) < 2:
        return [_result("P4-FLICKER-SSIM", None, None,
                        THRESHOLDS["flicker_ssim_drop_max"], "<=",
                        "UNMEASURED", "needs >= 2 frames"),
                _result("P4-FLICKER-LUMA", None, None,
                        THRESHOLDS["flicker_luma_swing_pct_max"], "<=",
                        "UNMEASURED", "needs >= 2 frames")]
    worst_ssim, worst_ssim_frame = 1.0, None
    worst_luma, worst_luma_frame = 0.0, None
    prev_luma_mean = float(luma(frames[0]).mean())
    for i in range(1, len(frames)):
        lm = float(luma(frames[i]).mean())
        swing = abs(lm - prev_luma_mean) / 255.0 * 100.0
        if swing > worst_luma:
            worst_luma, worst_luma_frame = swing, i
        prev_luma_mean = lm
    for i in range(step, len(frames), step):
        s = _ssim(frames[i - step], frames[i])
        if s < worst_ssim:
            worst_ssim, worst_ssim_frame = s, i
    drop = 1.0 - worst_ssim
    pair_note = ("worst sampled SSIM (step %d)" % step) if step > 1 else "worst consecutive SSIM"
    return [
        _result("P4-FLICKER-SSIM", worst_ssim_frame, round(drop, 4),
                THRESHOLDS["flicker_ssim_drop_max"], "<=",
                "PASS" if drop <= THRESHOLDS["flicker_ssim_drop_max"] else "FAIL",
                f"{pair_note} {worst_ssim:.4f}"),
        _result("P4-FLICKER-LUMA", worst_luma_frame, round(worst_luma, 3),
                THRESHOLDS["flicker_luma_swing_pct_max"], "<=",
                "PASS" if worst_luma <= THRESHOLDS["flicker_luma_swing_pct_max"] else "FAIL",
                "worst consecutive mean-luma swing"),
    ]


def check_loop_seam(frames):
    """(6) Loop-seam visual continuity: final frame vs frame 0.

    SSIM >= 0.98, LPIPS <= 0.02. LPIPS is UNMEASURED when torch/lpips
    is unavailable. Needs >= 2 frames.
    """
    if len(frames) < 2:
        return [_result("P4-LOOP-SEAM-SSIM", None, None,
                        THRESHOLDS["loop_seam_ssim_min"], ">=",
                        "UNMEASURED", "needs >= 2 frames (loop needs a seam)"),
                _result("P4-LOOP-SEAM-LPIPS", None, None,
                        THRESHOLDS["loop_seam_lpips_max"], "<=",
                        "UNMEASURED", "needs >= 2 frames")]
    first, last = frames[0], frames[-1]
    if not _same_shape(first, last):
        return [_result("P4-LOOP-SEAM-SSIM", len(frames) - 1, None,
                        THRESHOLDS["loop_seam_ssim_min"], ">=",
                        "FAIL", f"shape mismatch {first.shape} vs {last.shape}"),
                _result("P4-LOOP-SEAM-LPIPS", len(frames) - 1, None,
                        THRESHOLDS["loop_seam_lpips_max"], "<=",
                        "FAIL", "shape mismatch")]
    s = _ssim(first, last)
    out = [_result("P4-LOOP-SEAM-SSIM", len(frames) - 1, round(s, 4),
                   THRESHOLDS["loop_seam_ssim_min"], ">=",
                   "PASS" if s >= THRESHOLDS["loop_seam_ssim_min"] else "FAIL",
                   "final frame vs frame 0")]
    lp = _lpips_score(first, last)
    out.append(_result(
        "P4-LOOP-SEAM-LPIPS", len(frames) - 1,
        None if lp is None else round(lp, 4),
        THRESHOLDS["loop_seam_lpips_max"], "<=",
        "UNMEASURED" if lp is None else
        ("PASS" if lp <= THRESHOLDS["loop_seam_lpips_max"] else "FAIL"),
        "final frame vs frame 0"
        + ("; LPIPS unavailable (torch/lpips not installed)" if lp is None else "")))
    return out


def check_golden(frame, golden, frame_no=0):
    """(7) Golden-reference regression vs ONE approved explainer frame.

    PSNR >= 38 dB, SSIM >= 0.98, LPIPS <= 0.03. Only call this with an
    approved golden (see tests/qa/fixtures/README.md); a size mismatch
    is a FAIL, not a skip -- the frame under test is not the approved one.
    """
    if not _same_shape(frame, golden):
        return [_result("P4-GOLDEN-PSNR", frame_no, None,
                        THRESHOLDS["golden_psnr_db_min"], ">=",
                        "FAIL", f"shape mismatch {frame.shape} vs golden {golden.shape}"),
                _result("P4-GOLDEN-SSIM", frame_no, None,
                        THRESHOLDS["golden_ssim_min"], ">=",
                        "FAIL", "shape mismatch"),
                _result("P4-GOLDEN-LPIPS", frame_no, None,
                        THRESHOLDS["golden_lpips_max"], "<=",
                        "FAIL", "shape mismatch")]
    psnr = psnr_frame(frame, golden)
    s = _ssim(frame, golden)
    out = [
        _result("P4-GOLDEN-PSNR", frame_no, round(psnr, 2),
                THRESHOLDS["golden_psnr_db_min"], ">=",
                "PASS" if psnr >= THRESHOLDS["golden_psnr_db_min"] else "FAIL",
                "vs approved golden frame"),
        _result("P4-GOLDEN-SSIM", frame_no, round(s, 4),
                THRESHOLDS["golden_ssim_min"], ">=",
                "PASS" if s >= THRESHOLDS["golden_ssim_min"] else "FAIL",
                "vs approved golden frame"),
    ]
    lp = _lpips_score(frame, golden)
    out.append(_result(
        "P4-GOLDEN-LPIPS", frame_no,
        None if lp is None else round(lp, 4),
        THRESHOLDS["golden_lpips_max"], "<=",
        "UNMEASURED" if lp is None else
        ("PASS" if lp <= THRESHOLDS["golden_lpips_max"] else "FAIL"),
        "vs approved golden frame"
        + ("; LPIPS unavailable (torch/lpips not installed)" if lp is None else "")))
    return out


def frame_sha256(rgb):
    """SHA-256 over the decoded RGB bytes of one frame."""
    return hashlib.sha256(np.ascontiguousarray(rgb).tobytes()).hexdigest()


def run_all(frames, golden=None, golden_frame_no=0, run_b=None, sample_every=1):
    """Run checks 5-7 on `frames`; check 4 when `run_b` is given.

    frames: list of RGB arrays. run_b: second render's frame list for
    determinism (same length, same order). golden: approved frame array
    or None (check 7 skipped entirely when None -- it applies only to
    approved explainer frames, and skipping is not a pass).
    sample_every: flicker SSIM sampling step (luma is always per-frame).
    """
    results = []
    if run_b is not None:
        a = [(i, frame_sha256(f), f) for i, f in enumerate(frames)]
        b = [(i, frame_sha256(f), f) for i, f in enumerate(run_b)]
        results += check_determinism(a, b)
    results += check_flicker(frames, step=sample_every)
    results += check_loop_seam(frames)
    if golden is not None:
        results += check_golden(frames[golden_frame_no], golden, golden_frame_no)
    return results


def gate_verdict(results):
    """Overall gate: FAIL if any check FAILs, else UNMEASURED if any
    check is UNMEASURED, else PASS. UNMEASURED is never a pass."""
    if any(r["status"] == "FAIL" for r in results):
        return "FAIL"
    if any(r["status"] == "UNMEASURED" for r in results):
        return "UNMEASURED"
    return "PASS"
