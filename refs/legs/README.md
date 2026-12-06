# refs/legs: Round 2, legs in every state

Numbers and counts only. No art, no traced shapes. Every rule
that decides a render in src/draw/legs.mjs carries at least 2
independent confirmations for each bar-bearing number. Where
sources disagree, the disagreement is recorded here and in
numbers.json, and the governing source family is named with
its reason. Families: measured anatomy, cartoon animal,
cartoon human.

## Sources

- EXT-LG1. Physiopedia, "Joint Range of Motion During Gait".
  https://www.physio-pedia.com/w/index.php?title=Joint_Range_of_Motion_During_Gait&oldid=312782
  Knee per phase: initial contact 0 degrees (full extension);
  loading response 15 degrees flexion; midstance 5 degrees;
  heel off (terminal stance) 0 degrees; pre-swing 30 degrees;
  early (initial) swing 60 degrees; mid swing 30 degrees;
  late (terminal) swing 0 degrees. Hip: initial contact 20
  degrees flexion, midstance neutral, terminal stance 10 to
  20 degrees extension, swing 20 to 30 degrees flexion.
- EXT-LG2. Physiopedia, "Gait".
  https://www.physio-pedia.com/w/index.php?title=Gait&direction=prev&oldid=228568
  Loading response knee flexes to 15 to 20 degrees. Early
  swing knee flexes to 40 to 60 degrees. Mid swing knee
  extends from 60 toward 30 degrees. Late swing: locked
  extension of the knee. Heel strike: full extension, knee
  flexion of 5 degrees begins after contact.
- EXT-LG3. Brainscape, "Therapeutic Exercise for Knee"
  flashcards (gait objectives table).
  https://www.brainscape.com/flashcards/therapeutic-exercise-for-knee-2524984/packs/4380820
  Knee per phase: initial contact extension 5 degrees;
  loading response flexion 20; midstance extension 0 to 5;
  terminal stance extension 0 to 5; pre-swing flexion 40;
  initial swing flexion 60; mid-swing flexion 25; terminal
  swing extension 0 to 5.
- EXT-LG4. AAPMR KnowledgeNow, "Biomechanics of Normal Gait".
  https://now.aapmr.org/biomechanics-normal-gait/
  The 8 Rancho Los Amigos phases in order, stance 60 percent
  and swing 40 percent of the cycle. The phase order and the
  stance/swing split the walk table in legs.mjs follows.
- EXT-LG5. Zelle et al. line of work via PubMed, "Thigh-calf
  contact force measurements in deep knee flexion".
  https://pubmed.ncbi.nlm.nih.gov/17512647/
  Thigh-calf contact does not take place below 130 degrees
  knee flexion. Average maximal knee flexion: squatting
  151.8 degrees, kneeling 156.4 degrees.
- EXT-LG6. McGillivary, University of Waterloo thesis,
  "Relationship between the Magnitude and Location of
  Thigh-Calf Contact Force in High Flexion".
  https://uwspace.uwaterloo.ca/items/464bd4eb-bbb8-4c91-a0a3-741241f50f40
  Thigh-calf contact onset about 121 degrees (male mean);
  maximum flexion about 147.4 degrees across kneeling and
  squatting postures.
- EXT-LG7. PubMed, "3D Body Scanning-Derived Normative
  Values of Appendicular Circumferences" (China National
  Health Survey, 8,915 adults).
  https://pubmed.ncbi.nlm.nih.gov/41243371/
  Median thigh circumference: men 59.27 cm, women 52.45 cm.
  Median calf circumference: men 39.20 cm, women 35.71 cm.
  Calf over thigh ratio: men 0.66, women 0.68.
- EXT-LG8. Ringenbach et al., "Analysis of knee-bending
  motion through three-dimensional scanning", Textile
  Research Journal 2024 (PolyU archive).
  https://ira.lib.polyu.edu.hk/handle/10397/108077?mode=full
  Bending the knee from 0 to 90 degrees raised the knee
  circumference by 6.4 percent. Circumference at the thigh
  muscle belly and at the calf showed no significant change
  with bending angle: segment widths away from the joint do
  not change when the knee bends.
- EXT-LG9. Jihua, "How Should Calf Circumference Be Measured
  For Boots?"
  https://jihua3515.com/faqs/how-should-calf-circumference-be-measured-for-boots
  The standard seated measuring posture: sit in a chair,
  knees bent at a 90-degree angle, feet flat on the floor.
  Calf measured at its widest part.
- EXT-LG10. WorkplaceNL feasibility study, sitting time and
  back function (final report).
  https://workplacenl.ca/resource/final-report-the-effect-of-objectively-measured-sitting-time-during-work-and-leisure-on-back-function-and-perceived-low-back-pain-a-feasibility-study/
  Seated measurement posture: sit at the edge of a table,
  feet flat on the floor, knee at approximately 90 degrees.
- EXT-LG11. FreeColourPagesHQ, "How to Draw a Leg".
  https://freecolourpageshq.com/how-to-draw-a-leg/
  Cartoon construction: the thigh is the widest section of
  the leg; the calf oval is noticeably narrower than the
  thigh and tapers toward the ankle; the two ovals overlap
  at the knee with a small pinch; the outline runs outward
  through the thigh, inward at the knee, outward again at
  the widest calf, inward to the ankle.
- EXT-LG12. Anime Art Academy, "How to Draw Hips, Thighs and
  Legs".
  https://animeartacademy.com/p/how-to-draw-anime-hips-legs
  Each thigh narrows gradually toward the knee. The
  narrowest waist is about 1.5 times the width of one thigh.
  Knees are set with ellipses at the thigh rod ends.
- EXT-LG13. DrawMora, "How To Draw Anime Bodies".
  https://drawmora.com/how-to-draw-anime-bodies/
  Legs as tapered cylinders: thighs thicker than calves,
  knees placed about halfway down the full leg length, both
  calves narrow toward the ankles, feet on the same ground
  plane.
- EXT-LG14. The Artist's Guide to Drawing People (O'Reilly),
  chapter "Legs and Feet".
  https://www.oreilly.com/library/view/the-artists-guide/9781681989136/xhtml/chapter6.xhtml
  The thighs become thinner just above the knee, then the
  legs become wider at the calf, and finer again at the
  ankle.

## Rules

- R-LG1. Walk phase order is the 8 Rancho Los Amigos phases
  (EXT-LG1, EXT-LG4).
- R-LG2. Knee flexion per walk phase, degrees: initial
  contact 0, range [0, 5]; loading response 15, range
  [15, 20]; midstance 5, range [0, 10]; terminal stance 5,
  range [0, 10]; pre-swing 35, range [30, 40]; initial swing
  60, range [55, 65]; midswing 30, range [25, 35]; terminal
  swing 0, range [0, 5]. Every value sits inside at least 2
  of EXT-LG1, EXT-LG2, EXT-LG3. Terminal stance 5 is an
  interpolation: EXT-LG1 says 0, EXT-LG3 says 0 to 5, the
  range [0, 10] covers both with the midstance value.
- R-LG3. Hip flexion per walk phase, degrees (forward
  positive): initial contact 20, loading response 15,
  midstance 0, terminal stance -15, pre-swing -5, initial
  swing 15, midswing 25, terminal swing 25 (EXT-LG1 hip
  column, EXT-LG2 hip notes).
- R-LG4. Sit: knee flexion 90 degrees, range [85, 95];
  thigh horizontal, shin vertical, feet flat (EXT-LG9,
  EXT-LG10). Seated ankle gap follows the Round 1 sit rule:
  ankle centres 0.60 of U apart (refs/feet-states R-FS7,
  refs/limbs R-L3).
- R-LG5. Kneel (sitting back on the heels): knee flexion
  135 degrees, range [120, 155]. The shin lies flat on the
  ground pointing back, so the shin direction is set by the
  ground, and the thigh slant follows from the flexion:
  thigh angle = knee flexion - 90 = 45 degrees forward of
  vertical. The range is bounded by thigh-calf contact
  onset about 121 to 130 (EXT-LG5, EXT-LG6) and maximal
  kneeling flexion 147 to 156 (EXT-LG5, EXT-LG6).
- R-LG6. Taper: a leg is never a straight tube. The thigh is
  the widest segment; width falls toward the knee; the calf
  peaks just below the knee and falls to the ankle, the
  narrowest point (EXT-LG11, EXT-LG13, EXT-LG14). Widths
  away from the joint do not change when the knee bends
  (EXT-LG8), so one taper profile serves every pose.
- R-LG7. Knee position: the knee sits at the end of the
  thigh segment, about halfway down the full leg (EXT-LG13;
  the rig solves legs with two equal segments, legLen / 2
  each, src/draw/rig.mjs solveLeg). A knee that is not at
  thigh length from the hip is a defect (KNEE_POSITION).
- R-LG8. Separation: standing and seated legs stay two
  shapes. The ankle centre gap in stand is an engineering
  choice (see Disagreements), range [0.25, 0.90] of U; the
  seated gap is the R-LG4 rule. Thighs overlap only inside
  the hip join: hip centres at least one limb width apart
  is NOT required, hip centres are 0.36 of U apart in the
  rig layout, so the rule is graded on ankle gap and on
  outline gap at the ankle, not on hip spacing.

## Disagreements and engineering choices

- Calf width: measured anatomy puts calf max at 0.66 to
  0.68 of thigh max (EXT-LG7). The shipped engine leg
  (PR #18, refs/limbs R-L5) draws the shin at 0.80 of the
  thigh width at the ankle and 0.90 at the knee: Milo's
  legs are short cartoon legs, and the owner's taper bar
  was at most 0.85. The cartoon family governs this
  engine's profile; the anatomy ratio is recorded here as
  the human-leg value and is NOT the bar. The profile in
  legs.mjs follows the engine's own measured widths
  (hip 1.00, knee 0.90, ankle 0.80 of limbW, legPath in
  src/draw/part.mjs) with the two mid samples interpolated,
  labelled an engineering choice anchored on R-LG6 shape
  (falling, never flat, never rising).
- Knee width under bend: EXT-LG8 measures knee
  circumference up 6.4 percent at 90 degrees of bend. The
  profile keeps the knee sample fixed across poses
  (EXT-LG8 also shows belly widths unchanged); the 6.4
  percent is inside the checker tolerance of 0.08 and is
  recorded, not modelled.
- Stand ankle gap: no source above states a standing feet
  apart number for this character. The range [0.25, 0.90]
  of U and the model value 0.36 of U (the rig hip layout,
  LAYOUT legLeft and legRight) are engineering choices. No
  external bar rests on them; the defect they catch is the
  merged-legs failure, which sits far under the range.
- Segment lengths: thigh and shin are equal in this engine
  (rig solveLeg splits legLen in half). Human legs are not
  equal; the cartoon family and the shipped rig govern.
