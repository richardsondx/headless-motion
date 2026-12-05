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

## Coherence fix, Dec 5, 2026: the 3-reference rule and the profile outline

The owner rejected the PR #9 sheet at turn 1: the head outline
stayed a front oval while the marks went profile, and the
whiskers drew on the side opposite the muzzle. Counts alone
cannot catch either fault, so two things changed.

Standing rule, for all reference-fed work from now on: every
rule that decides a render needs at least 3 independent
references. Counts per turn band must each be confirmed by at
least 2 references, with the confirmations recorded in
numbers.json under countConfirmations. Where references
disagree, there is no rule yet: the disagreement is reported,
not picked silently.

New sources, numbers and counts only (EXT-4 to EXT-10 in
numbers.json):

- EXT-4, Grasp / Schoolism, character heads in profile: in
  profile the front of the face becomes part of the outer
  contour, and a strict side view plans on one visible eye.
- EXT-5, SketchSteps on the Loomis method: the profile ear
  attaches just behind the middle of the side plane.
- EXT-6, BioRust, anime proportions by view: far eye 0.6 to
  0.7 of near at three-quarter, hidden at profile; the nose
  tip projects past the lip line at profile; the profile ear
  is centred on the skull midline.
- EXT-7, Morphic, cat head drawing: at three-quarter the far
  eye and ear get smaller, the muzzle shifts toward the facing
  side, and whiskers start from the muzzle.
- EXT-8, Howtos, cat side profile: muzzle wedge forward from
  the cranium, back of head one curve, two ear triangles on
  top with the far ear overlapped, one eye a third of the way
  back from the nose, whiskers from the muzzle.
- EXT-9, Archive of Fine Arts, the head at any angle (human):
  the far ear disappears at a slight three-quarter. This
  DISAGREES with the cat sources on ear count.
- EXT-10, Drawize Academy, three-quarter anime face: both
  eyes placed, the far eye narrower, all features agreeing
  with the same turned guides.

The ear disagreement, stated plainly: human-head sources
(EXT-9, and EXT-6's side-ear placement) drop the far ear
early, because human ears sit on the sides of the head. Cat
sources (EXT-7, EXT-8) keep both ears in profile, because cat
ears sit on top of the head. This character's ears are dorsal
triangles (M16 to M18), and the owner read the one-ear
profile as a missing ear. The count rule is therefore the cat
rule: 2 ears at every turn, the far ear smaller, both
confirmed by EXT-7 and EXT-8. The human sources still govern
ear POSITION at profile, where all three agree: behind the
head middle (EXT-1, EXT-5, EXT-6).

What the fix changes in the model:

- The band table names an outline class per turn (front,
  three-quarter, profile from turn 0.95), with the measured
  profile muzzle protrusion (0.062 of U, from the part.mjs
  profile anchors, M41 / probe B2).
- At profile the one visible eye is the facing-side eye, near
  the front edge. The first model returned the back-side eye.
- At profile the whisker set that remains is the facing-side
  set, growing from the muzzle. The first model kept the
  opposite set.
- At profile the muzzle cluster (muzzle, nose, mouth, chin)
  moves to the front: the muzzle tip and the nose tip pass
  the front edge of the turned outline.
- The checker gains TURN_COHERENCE: outline class matches
  the band, and all directional parts agree on the facing
  side, at every sample. It is proven to fail broken models
  by name in the tests.
