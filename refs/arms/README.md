# refs/arms: Round 4, arms in every pose

Numbers and counts only. No art, no traced shapes. Every rule
that decides a render in src/draw/arms.mjs carries at least 2
independent confirmations for each bar-bearing number. Where
sources disagree, the disagreement is recorded here and in
numbers.json, and the governing source family is named with
its reason. Families: measured range of motion, drawing
proportion, cartoon arm construction, shipped engine.

## Sources

- EXT-A1. Physiopedia, "Elbow Flexion Test".
  https://www.physio-pedia.com/w/index.php?title=Elbow_Flexion_Test&direction=next&oldid=245829
  Elbow flexion 0 to 145 degrees active, 0 to 160 passive;
  literature values 130 to 154.
- EXT-A2. Musculoskeletal Key, "Structure and Function of
  the Elbow and Forearm Complex".
  https://musculoskeletalkey.com/structure-and-function-of-the-elbow-and-forearm-complex/
  Elbow motion spans 5 degrees past extension to 145 degrees
  of flexion. Most daily activities use a 100 degree arc,
  between 30 and 130 degrees of flexion.
- EXT-A3. PMC, "Normative values and affecting factors for
  the elbow range of motion" (352 healthy adults).
  https://pmc.ncbi.nlm.nih.gov/articles/PMC6555111/
  Mean active flexion 146 degrees (men) and 148 (women);
  literature flexion 130 to 154. A functional arc of 30
  degrees extension restriction to 130 flexion covers daily
  activities.
- EXT-A4. Holsman Wellness, "Elbow ROM Norms" (CDC study).
  https://holsmanwellness.com/tools/range-of-motion-norms/elbow-forearm/
  AAOS reference elbow flexion 150 degrees, VA schedule 145;
  CDC means 143.5 to 150 across age and sex groups.
- EXT-A5. Toronto Metropolitan University, "Introduction to
  Health Assessment", range of motion table.
  https://pressbooks.library.torontomu.ca/assessmentnursing2/chapter/arms-hands-and-related-joints/
  Shoulders: flexion 180 degrees, extension 50 to 60.
  Elbows: flexion 140 to 150, extension 0.
- EXT-A6. Science Insights, "Shoulder Range of Motion: How
  Much Do You Need?"
  https://scienceinsights.org/shoulder-range-of-motion-how-much-do-you-need/
  A healthy shoulder flexes forward to roughly 180 degrees
  and abducts to a similar angle. Daily tasks need roughly
  120 degrees of forward flexion and 128 of abduction; hair
  washing needs about 118 abduction and 111 flexion.
- EXT-A7. WeGuide, "Shoulder Range of Motion: Normal Values".
  https://movement.weguide.health/resources/shoulder-range-of-motion
  Flexion 150 to 180, abduction 150 to 180, extension 45 to
  60, adduction 30 to 50 degrees.
- EXT-A8. Healthline, "Normal Shoulder Range of Motion".
  https://www.healthline.com/health/shoulder-range-of-motion
  Flexion 180, extension 45 to 60, abduction about 150,
  adduction 30 to 50 degrees.
- EXT-A9. Number Analytics, "Mastering Limbs in Figure
  Drawing".
  https://www.numberanalytics.com/blog/mastering-limbs-in-figure-drawing
  The upper arm is about one third of total arm length; the
  forearm is approximately equal to the upper arm; the hand
  is approximately equal to the forearm length in that
  scheme (upper : forearm : hand near 1 : 1 : 1).
- EXT-A10. Clip Studio, "How to Draw an Arm" (Art Rocket).
  https://www.clipstudio.net/how-to-draw/archives/164594
  Dividing the arm into 12 portions: upper arm 5, forearm 4,
  hand 3. The upper arm is the longest segment; the elbow
  sits at the level of the last rib; the wrist reaches the
  femur head level; fingertips reach mid thigh.
- EXT-A11. Number Analytics, "Proportions in Anatomy: A Deep
  Dive".
  https://www.numberanalytics.com/blog/proportions-anatomy-deep-dive-artists
  States the upper arm is approximately 1.5 times the
  forearm. DISAGREES with EXT-A9 and EXT-A10 on the segment
  ratio; recorded under Disagreements.
- EXT-A12. Grasp Study, "Anatomy of Limbs: Arms and Legs"
  (manga construction).
  https://grasp.study/courses/0189e466-417e-4b44-bdcd-170c32c99764/modules/daa6f79c-6137-4f65-a3ed-a0ce49509dad/lessons/179d4201-ebe0-4104-b067-90fdd2117b63
  The upper arm is about the same length as the forearm;
  the elbow sits at the midpoint of the arm; fingertips
  reach mid thigh with the arm straight down.
- EXT-A13. Artwod, "Anime Arm Drawing: Fix Tube-Like Arms".
  https://artwod.com/blog/anime-arm-drawing-fix-tube-like-arms-and-improve-volume
  Arms read as tubes when drawn as one continuous shape of
  one thickness. Break the arm into upper arm, elbow,
  forearm, wrist and hand as connected volumes of different
  thickness; the taper from the elbow down to the wrist is
  what carries the read. The elbow is a transition point
  between two volumes, not a bend in a tube.
- EXT-A14. The Drawing Website, "Cartoon Arm Formula".
  https://www.thedrawingwebsite.com/2017/07/19/cartoon-arm-formula/
  Cartoon arms are slightly tapered tubes; a bent arm is two
  slightly tapered tubes connected at the bending point.
  Proportion rule: shoulder to elbow is as long as the
  forearm and the balled fist together, so the upper arm is
  longer than the forearm alone.

## Rules

- R-A1. Elbow flexion lives in 0 to 145 degrees. Every pose
  in this round sits inside it. Confirmed by EXT-A1,
  EXT-A2, EXT-A3, EXT-A4, EXT-A5 (five sources).
- R-A2. Shoulder raise (flexion or abduction from hanging)
  lives in 0 to 180 degrees; a wave sits at 140 to 170, a
  reach at 65 to 95. Confirmed by EXT-A5, EXT-A6, EXT-A7,
  EXT-A8 (four sources). Daily tasks need about 120
  degrees of flexion (EXT-A6), so the reach and hold poses
  stay under it and only the wave passes it.
- R-A3. Carry and hold bend the elbow inside the functional
  arc: carry 80 to 100, hold 65 to 85 degrees. The
  functional arc 30 to 130 is confirmed by EXT-A2 and
  EXT-A3; the pose values inside it are engineering choices.
- R-A4. The upper arm is longer than the forearm, ratio in
  1.0 to 1.5. Confirmed by EXT-A10 (5:4 = 1.25), EXT-A14
  (upper = forearm + fist), EXT-A11 (1.5, the top end).
  The shipped split, upper 0.45 of U and forearm 0.40 of U
  (ratio 1.125), is an engineering choice inside the
  confirmed band, picked so the hanging hand lands near
  the shipped rig hang point (0.7 of U below the shoulder
  plus the hand itself).
- R-A5. The arm tapers: widths fall along both segments and
  never run flat, and the forearm ends thinner than the
  upper arm starts. Confirmed by EXT-A13 and EXT-A14. The
  shipped profile (upper 1.00, 0.97, 0.93, 0.90; forearm
  0.90, 0.87, 0.83, 0.78 of limbW) is anchored on the
  shipped engine widths of the limb rework (render arm tube
  widths 1, 0.9, 0.78 of limbW, PR #18), same profile shape
  as the Round 2 leg taper.
- R-A6. Hand size against the arm: the shipped hand width
  is 1.3 of limbW (DV-2 HAND_RULES, confirmed in the engine
  by PR #11, PR #13, and Round 3). The bar is that this
  ratio holds in every pose, in 1.2 to 1.4, so a pose can
  never shrink or grow the hand. The drawing sources give
  hand length against segments (EXT-A9, EXT-A10), not hand
  width against limb width, so no external bar rests on the
  width ratio; the engine rule governs, recorded openly.
- R-A7. The arm stays clear of the trunk and of the other
  arm in every pose. No source gives a number for this; it
  is the owner's clash bar from the limb program (arm
  against trunk and arm against arm clash in every pose),
  graded on the descriptor geometry.

## Disagreements

- Segment ratio: EXT-A9 and EXT-A12 say the upper arm and
  forearm are about equal (ratio 1.0); EXT-A10 says 5:4
  (1.25); EXT-A11 says 1.5. The band 1.0 to 1.5 covers all
  four. The drawing family governs (the subject is a drawn
  character, and EXT-A14, the cartoon source, also puts the
  upper arm longer). Shipped 1.125 sits inside every
  statement except the exact-equality reading of EXT-A9 and
  EXT-A12, which the band treats as approximate ("about the
  same length", "approximately equal").
- Elbow maximum: 145 (EXT-A1 active, EXT-A2, EXT-A4 VA) vs
  150 (EXT-A4 AAOS, EXT-A5 top end). The lower value, 145,
  governs the bar; no pose in this round passes 100, so the
  disagreement changes nothing shipped.
- Shoulder maximum: 180 (EXT-A5, EXT-A6, EXT-A8) vs 150 to
  180 (EXT-A7). The band 150 to 180 covers both; the wave
  at 155 sits inside every statement.
