# QA test fixtures — provenance

## golden-look-test-f000.png

Frame 0 of the look-test render, copied from
`out/look-test/render/frames/000000.png` (1920x1080 RGB).

Provenance: the look test is the approved showcase rig pass —
`out/look-test/look-test-report.json` has `"status": "PASS"` with
`failed_checks: []` (IK reached, feet on floor, no text-over-face).
That PASS is what makes this frame an *approved* frame, so it may
serve as the golden reference for P4 check (7). It is the only golden
in this suite; no frame was invented.

Use: the golden test compares a frame against this file at the same
size (1920x1080). A 480p previs frame will NOT match it — that is a
size-mismatch FAIL by design, not a reason to downscale the golden.
To add a golden for another approved frame, copy the kept PNG from
its passing render and record the approving report here.
