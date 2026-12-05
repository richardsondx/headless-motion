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

## Correction, Dec 5, 2026: the turn table is rebuilt on external numbers

The owner rejected the first DV-1 turn renders: at turn 0.85 the
far eye read as missing, and the sheet shrank the wrong ear. The
root cause was twofold. The far side was mislabelled: the face
shifts toward +x as it turns, so side +1 rotates away from the
viewer and is the far side, but the table shrank side -1. And the
checker graded part counts against its own table, so a wrong
table passed.

The corrected table in numbers.json (entries EXT-1 to EXT-3) is
justified against external head-turn construction, numbers only,
no art or frames stored:

- EXT-1, ARiF Learning, Turning the head (cartoon faces): in
  three-quarter the centre line moves about two thirds of the way
  to one side, the far eye looks narrower, and a profile shows
  only one eye, with the nose breaking the outline.
- EXT-2, AnimeFaceLab, How to Draw Anime Face in 3/4 View: the
  far eye is drawn about two-thirds to three-quarters of the near
  eye width at a three-quarter turn.
- EXT-3, Archive of Fine Arts, three-quarter view measured on ten
  heads at 45 degrees: the far half of the face is much narrower
  than the near half.

What the correction changes: the far eye width scale is
max(0.7, 1 - 0.55 * turn), width only, so its visible area ratio
at turn 0.85 is 0.7, over the owner bar of 0.6. The far ear
(side +1) scales by 1 - 0.3 * turn and is strictly smaller than
the near ear at every turn above 0. Far parts drop only at
turn 1, a true profile. The far eye also sits closer to the
centre line than the near eye (asymmetric spacing). The checker
now asserts the far eye area at 0.85 and the ear area order at
every sample, bars that do not come from the table itself.
Realistic measured heads narrow the far eye to a sliver near
profile (EXT-3 line of guides); this cartoon model keeps the
0.7 floor for readability, per the owner bar.
