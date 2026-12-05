# Face reference numbers (DV-1)

Numbers and counts only. No art, no frames, no images are stored
here, the same rule as refs/walk.

Every number the DV-1 face model uses comes from a measurement
already recorded in this repo, from the Milo model sheet study
(the M-numbers) and the B probes. The sources are named per number
in numbers.json, and each one can be checked at the place it is
cited: src/draw/face.mjs cites M28 to M38 for the mark geometry,
and src/draw/part.mjs cites M39 to M41 for head width by turn and
probe B2 for the far eye.

The one new rule DV-1 adds is the drop point: parts on the far
side (far eye, far ear, far whiskers, second brow) stay visible,
shrinking, until turn 0.9 and drop there. That point is not new
either: farEyeRadius in src/draw/part.mjs has returned 0 from
turn 0.9 since the rig was measured (probe B2). DV-1 names it
FAR_DROP_TURN and applies the same point to every far-side part,
so the face changes in ten small band steps instead of the three
view jumps the legacy face() makes.

An external harvest of published head-construction numbers, under
the SV-7 grading and numbers-only rules, is future work. Until it
lands, no number in numbers.json comes from outside this repo, and
none comes from a Steward render: the M-numbers and probes were
measured from the model sheet before DV-1 was built.
