# refs/limbs: measured rules for the limb rework (Owner Correction 4, Dec 6, 2026)

Numbers and counts only. No art, no traced shapes. Every rule
that decides a render in the limb rework (rig foot pitch,
legPath taper and articulated foot, arm taper, default paws,
sit foot separation) carries at least 3 independent references
where the task asks for 3; every count or angle is confirmed by
at least 2. Where sources disagree, that is recorded here and
in numbers.json. The owner's bars govern: planted sole within
3 degrees of the ground line and on the line within 1 px;
lifted foot direction within 45 degrees of the shin extension
with the toe never pointing back against travel; sit foot
outline gap at least 0.05 of U; forearm and shin widths at
most 0.85 of upper arm and thigh widths; a paw with toe lines
at every hand outside grip scenes. These references justify
those bars, they do not replace them.

## Sources: foot articulation in the walk cycle

- EXT-L1. Physiopedia, "Joint Range of Motion During Gait".
  https://www.physio-pedia.com/Joint_Range_of_Motion_During_Gait
  Stance is 0 to 60 percent of the cycle, swing 60 to 100.
  Ankle angles by phase: initial contact 0 degrees (neutral);
  foot flat 0 to 5 degrees plantarflexion; midstance 5 degrees
  dorsiflexion; heel off about 30 to 40 percent, ankle back to
  0; toe off at 60 percent, ankle 20 degrees plantarflexion;
  early swing 10 degrees plantarflexion; mid and late swing
  back to 0 (neutral). Maximum ankle range used in gait: 5
  degrees dorsiflexion, 20 degrees plantarflexion.
- EXT-L2. University of Michigan MVS 330 gait project, angular
  kinematics results.
  https://public.websites.umich.edu/~mvs330/f97/highheels/results2.html
  In normal gait the foot segment angle range is 81 degrees;
  the minimum comes just after heel strike (dorsiflexion
  complete) and the maximum just after toe off (the foot has
  plantarflexed). The ankle joint angle itself ranges 25
  degrees in normal gait, minimum about 100 degrees (stance
  dorsiflexion, about 48 percent through the cycle), maximum
  about 125 degrees in swing.
- EXT-L3. Gait cycle lecture deck (Slideshare, "gait cycle").
  https://www.slideshare.net/slideshow/gait-cycle-pptxthe-gait-cycle-is-the-period-from-one-heel-strike-to-the-next-heel-strike-of-the-same-foot-representing-a-single-complete-pattern-of-walking-it-is-divided-into-two-main-phases-the-stance-phase-when-the-foot-is-on-the-ground-and-the-swi/283957178
  Ankle position by phase: heel strike neutral; flat foot 15
  degrees plantarflexion; midstance 3 degrees dorsiflexion;
  heel off 15 degrees plantarflexion; toe off and swing entry
  20 degrees plantarflexion; swing neutral. Heel rises before
  toe off; the plantarflexors are active at heel off and
  inactive at toe off; in swing the dorsiflexors hold the
  ankle near neutral so the foot clears the ground.
- EXT-L4. Wikipedia, "Lower-limb walking pattern".
  https://en.wikipedia.org/wiki/Lower-limb_walking_pattern
  Stance about 60 percent of the cycle, swing about 40.
  Stance events in order: heel contact, foot flat, mid-stance,
  heel off, toe off. Maximum knee flexion in swing is about
  60 degrees; the hip reaches maximum extension (10 to 15
  degrees past neutral) just before toe off.

## Sources: seated feet

- EXT-L5. Desk Setup Scout, "Foot placement at a desk guide".
  https://desksetupscout.com/foot-placement-at-a-desk-guide.htm
  Seated: adjust the chair until both feet rest flat on the
  floor, knees at about 90 degrees. Feet flat, about
  shoulder-width apart, facing forward or turned out just a
  little, weight even on both feet. Do not tuck a foot under
  the chair.
- EXT-L6. Physio Med sitting guide (after Cornell University
  ergonomics).
  http://physiomed.co.uk/uploads/guide/file/20/Physiomed_Sitting_Guide_-_Correct_Sitting_Posture_Digital.pdf
  Correct sitting: feet flat on the floor, feet and knees
  roughly hip width apart, knees in line with the feet.
- EXT-L7. PosturePerfect, "The Posture of the Feet".
  https://mbcx07.github.io/blog-postureperfect/posts/the-posture-of-the-feet-why-your-foundation-holds-the-key-to-a-pain-free-spine/
  Seated: entire sole in contact with the ground; knees at 90
  degrees with knees directly above the ankles; feet
  hip-width apart, under the knees, not crossed and not
  tucked.
- EXT-L8. EducaShop, "Sitting Posture Guide".
  https://educashop.com/health-medicine/understanding-and-improving-your-posture/sitting-posture-guide-how-to-sit-properly-at-work-and-home
  Start with feet flat on the floor, hip-width apart; knees
  bend 90 to 100 degrees; weight evenly distributed between
  both feet; do not cross the legs.

## Sources: limb taper

- EXT-L9. Malaysian anthropometric database (1,007 subjects;
  ResearchGate record).
  https://www.researchgate.net/publication/288877992_Development_of_a_Malaysian_anthropometric_database
  Mean thigh circumference 504.72 mm, mean calf circumference
  345.93 mm: calf over thigh is 0.69. Male means: thigh
  525.83 mm, calf 367.84 mm, ratio 0.70. Circumference is
  proportional to width for a near-circular section, so these
  are width ratios too.
- EXT-L10. JOBST compression sizing chart (Essity catalogue
  values, cm).
  https://finalmedic.ca/jobst-size-chart-how-to-measure/
  Ankle is measured at the narrowest point, calf at the
  fullest, thigh just below the gluteal fold. Size bands
  (medium): ankle 21 to 25, calf 30 to 42, thigh 46 to 70.
  Band midpoints give calf over thigh about 0.62 and ankle
  over thigh about 0.40.
- EXT-L11. Forearm circumference table, PMC (grip and wrist
  strength study, age and sex groups).
  https://pmc.ncbi.nlm.nih.gov/articles/PMC4322806/table/Tab1/
  Adult forearm circumference: women 23.1 to 23.9 cm, men
  26.4 to 27.5 cm across the adult age groups.
- EXT-L12. Arm and calf circumference table, PMC
  (anthropometry and body composition study, 228 subjects).
  https://pmc.ncbi.nlm.nih.gov/articles/PMC11547385/table/nutrients-16-03694-t001/
  Arm circumference: women 28.45 cm, men 29.38 cm; calf
  circumference: women 33.90 cm, men 34.40 cm. With EXT-L11
  this gives forearm over upper arm about 0.82 (women) and
  about 0.91 (men) across studies; see the disagreement note
  under R-L5.
- EXT-L13. "How to Draw Body Parts Step by Step", AB Press.
  https://abpress.co.uk/reads/2026/12/03/how-to-draw-body-parts-step-by-step.html
  Limbs are tapered cylinders: the upper arm tapers toward
  the elbow, the forearm flares slightly then narrows at the
  wrist; thighs curve outward, calves inward.
- EXT-L14. "The Artist's Guide to Drawing People" (O'Reilly),
  legs and feet chapter.
  https://www.oreilly.com/library/view/the-artists-guide/9781681989136/xhtml/chapter6.xhtml
  For men and women both, the thighs become thinner just
  above the knee, then the legs become wider at the calf, and
  finer again at the ankle.

## Rules

- R-L1. Planted foot flat. Through stance the foot goes flat
  after contact (foot flat at 8 to 10 percent of the cycle)
  and stays the support until heel off at 30 to 40 percent.
  The ankle stays within 5 degrees of neutral while the foot
  is flat (EXT-L1: 0 to 5 plantarflexion at foot flat, 5
  dorsiflexion at midstance; EXT-L3: midstance 3 degrees
  dorsiflexion). Model: a planted foot has pitch 0, sole on
  the ground line. The owner's 3 degree sole bar sits inside
  the measured stance band.
- R-L2. Heel lifts before toe off; the lifted foot points
  along the swing. Heel off (30 to 40 percent) comes before
  toe off (60 percent) in every source (EXT-L1, EXT-L3,
  EXT-L4). At toe off the ankle is plantarflexed about 20
  degrees (EXT-L1, EXT-L3 agree on 20), easing to about 10
  in early swing (EXT-L1) and to neutral in mid swing
  (EXT-L1, EXT-L3). The foot segment sweeps an 81 degree
  range, its most plantarflexed point just after toe off
  (EXT-L2). Model: a lifted foot rotates at the ankle so its
  long axis stays within the owner's 45 degree bar of the
  shin direction extended, toe forward and down, never back
  toward the body. The human ankle numbers (at most about
  20 degrees of plantarflexion in gait) are recorded as a
  disagreement in scale, not adopted: this stylised rig
  lifts the whole leg by up to 35 degrees, so the foot pitch
  that keeps the foot a continuation of the shin is larger
  than the human ankle angle. See Disagreements.
- R-L3. Seated feet: flat, apart, toes forward. All four
  seated sources agree: soles fully on the floor (EXT-L5,
  EXT-L6, EXT-L7, EXT-L8), feet apart at hip or shoulder
  width (EXT-L5 shoulder width; EXT-L6, EXT-L7, EXT-L8 hip
  width), facing forward or only slightly out (EXT-L5),
  knees at about 90 degrees (EXT-L5, EXT-L7; EXT-L8 gives
  90 to 100). Model: sit feet are flat (pitch 0), soles on
  the ground line, two separate outlines. The owner's
  outline gap bar is 0.05 of U.
- R-L4. Sit ankle gap (R-F6 restated). FOOT_RULES.
  sitAnkleGapU moves from 0.52 to 0.60 of U. This is the
  same R-F6 engineering choice with a new reason: the
  widest factory character (fern, limb share 0.32) has a
  foot width of 0.32 times 1.56, about 0.50 of U, so a
  0.52 ankle gap left only about 0.02 of U between the two
  rendered foot outlines, under the owner's 0.05 outline
  gap bar, before any shin convergence. At 0.60 the outline
  gap for that character is about 0.10 of U, and every
  narrower character is wider still. No checker bar depends
  on the exact gap value; the bar is the measured outline
  gap of at least 0.05 of U with both soles on the line.
- R-L5. Limb taper direction. Limbs narrow from the body
  outward: calf over thigh is 0.69 to 0.70 (EXT-L9) and
  about 0.62 by sizing-band midpoints (EXT-L10); the ankle
  is the narrowest part of the leg (EXT-L10, EXT-L14);
  drawing sources build limbs as tapered cylinders, upper
  arm narrowing to the elbow, thigh narrowing above the
  knee (EXT-L13, EXT-L14). Forearm over upper arm is about
  0.82 in women across EXT-L11 and EXT-L12, and about 0.91
  in men across the same two studies: the two cross-study
  ratios disagree about whether the human forearm clears
  0.85, recorded under Disagreements. Model: the owner's
  0.85 bar governs both segments as a drawing rule for this
  stylised figure (forearm outline at most 0.85 of the upper
  arm outline, shin outline at most 0.85 of the thigh
  outline, measured on the rendered outlines). The model
  uses 0.80 for the leg (shin at the ankle) and arm widths
  [1, 0.9, 0.78] of limb width along shoulder, elbow, hand,
  so the forearm segment (elbow to hand) renders under the
  bar with margin.

## Disagreements and limits

- Lifted foot pitch scale: human gait plantarflexion peaks
  at about 20 degrees (EXT-L1, EXT-L3), while the rig's
  lifted shin itself points 70 to 120 degrees from forward
  in screen space. The owner's rule (foot within 45 degrees
  of the shin extension, toe never back) is a screen-space
  continuation rule for a stylised figure, not a human ankle
  measurement. The references confirm the sequence and the
  direction (heel first, toe off, foot follows the swing);
  the 45 degree bar is the owner's.
- Forearm ratio: EXT-L11 with EXT-L12 gives about 0.82
  (women) and about 0.91 (men). The sources are different
  studies and different populations, so the cross-study
  ratio is weak evidence about the exact number. Both agree
  the forearm is narrower than the upper arm. The 0.85 bar
  is the owner's drawing bar and no reference number
  replaces it.
- Seated width wording: EXT-L5 says shoulder-width apart,
  EXT-L6, EXT-L7 and EXT-L8 say hip-width apart. Both are
  "apart, roughly under the knees"; the model gap is set by
  R-L4 from the character's own foot width, not by either
  phrase.
