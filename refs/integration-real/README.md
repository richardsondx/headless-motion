# Round 5 rework: integration on the real pipeline (Owner Correction 6, Dec 6, 2026)

The first Round 5 graded descriptor assemblies: limb parts put
together for the checkers, with no faces, markings, clothing,
ears, or tails as the renderer draws them. The owner read that
sheet and did not recognize the characters. This rework is the
record for the replacement.

## What grades what

- Characters: Milo plus the factory characters pip, bruno,
  fern, rendered by the real pipeline (rig, face,
  renderCharacter; renderFactoryCharacter for the factory
  characters) in stand, walk mid-stride, sit, reach, carry,
  wave. Reach and carry are rig presets added by this rework;
  the pipeline could not pose them before.
- Limb grading reads the render layers: the renderer's own
  leg and arm geometry records feed checkLimbs unchanged
  (HOOK_FOOT, FOOT_SOLE, SIT_FOOT_MERGE, LIMB_TAPER,
  HAND_SHAPE, owner bars). Knee and elbow bend are recomputed
  from the rendered joint points in integration-real-check.mjs.
- Identity bar, per pose, fault IDENTITY: face layer with at
  least 7 marks (11 front, 7 profile, face.mjs counts), 2 ear
  paths in the SVG (data-ear, an attribute-only addition to
  render.mjs: no pixel changes), tail layer present, markings
  count equal to the spec count where the spec has markings
  (pip 3, bruno 2, fern 4), clothing element present where the
  spec has clothing (vest, overalls, scarf).

## Measured on the real renders, Dec 6, 2026 (U 128)

- Knee bend: sit 68.7 to 71.1 degrees; stand, walk, reach,
  carry, wave 0 to 0.1. Bars set from this: sit at least 40,
  other poses at most 45.
- Elbow bend: 15.1 to 66.7 across poses, inside the Round 4
  functional arc bar of 5 to 145.
- Face marks: 11 in front and three-quarter views, 7 in the
  walk profile view.
- Planted defects fail by name: a no-face render fails
  IDENTITY (face), a bare factory render fails IDENTITY
  (markings and clothing), a stand render graded as a sit
  fails KNEE_BEND.

## One existing test updated, with reason

The DV-6 byte-hash test for the default Milo render changes
because the ear paths now carry a data-ear attribute. The
attribute changes no drawn pixel; the hash is updated to the
new render and the reason is recorded in the test.
