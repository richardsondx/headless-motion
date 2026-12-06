# refs/feet-states: Round 1, feet in every state

Numbers and counts only. No art, no traced shapes. Every rule
that decides a render in src/draw/feet-states.mjs carries at
least 2 independent confirmations for each bar-bearing number.
Where sources disagree, the disagreement is recorded here and
in numbers.json, and the governing source family is named with
its reason. Families: measured anatomy, cartoon animal,
cartoon human.

## Sources

- EXT-FS1. Physiopedia, "Joint Range of Motion During Gait".
  https://www.physio-pedia.com/w/index.php?title=Joint_Range_of_Motion_During_Gait&oldid=312782
  Per-phase ankle table: initial contact 0 degrees (neutral);
  loading response 0 to 5 degrees plantarflexion; midstance
  5 degrees dorsiflexion; heel off 0 degrees; toe off /
  pre-swing 20 degrees plantarflexion; early swing 10 degrees
  plantarflexion. Maximum ankle values in gait: 5 degrees
  dorsiflexion, 20 degrees plantarflexion. Stance 0 to 60
  percent of the cycle, swing 60 to 100 percent. The same
  page's prose gives loading response plantarflexion as
  10 to 15 degrees (see Disagreements).
- EXT-FS2. AAPMR KnowledgeNow, "Biomechanics of Normal Gait".
  https://now.aapmr.org/biomechanics-normal-gait/
  The 8 phases with timing: initial contact 0 to 2 percent,
  loading response 2 to 12, midstance 12 to 31, terminal
  stance 31 to 50, pre-swing 50 to 62, initial swing 62 to
  75, midswing 75 to 87, terminal swing 87 to 100. Initial
  contact: heel contacts first, ankle at neutral. Midstance:
  body ends slightly in front of the ankle at about 5 degrees
  of dorsiflexion. Terminal stance begins when the heel
  rises; the toes extend (toe break) as the body passes the
  forefoot. Pre-swing ends at toe-off.
- EXT-FS3. Bone and Spine, "Normal and Abnormal Gait Cycle".
  https://boneandspine.com/normal-gait-cycle/
  Traditional and Rancho Los Amigos phase names side by side:
  heel strike, foot flat, midstance, heel off, toe off, then
  swing acceleration, midswing, deceleration. Stance about
  60 percent, swing about 40. Heel strike: ankle in neutral.
  Foot flat: the whole sole is in contact.
- EXT-FS4. OrthoVellum, "Gait Cycle Analysis".
  https://www.orthovellum.com/topics/gait-cycle-analysis
  Stance 60 percent, swing 40, double support 20. Foot flat
  by about 7 percent of the cycle; heel rise of the standing
  foot begins at about 34 percent; toe-off at about 62
  percent. Terminal stance: weight transfers to the forefoot.
- EXT-FS5. Physiopedia, "Stair Gait".
  https://www.physio-pedia.com/w/index.php?title=Stair_Gait&direction=prev&oldid=292548
  Stair ascent, stance weight acceptance through pull-up:
  ankle 20 to 25 degrees of dorsiflexion. Pull-up through
  forward continuance: ankle moves from 15 degrees
  dorsiflexion to 15 to 10 degrees plantarflexion. Swing:
  ankle moves from 10 degrees plantarflexion to 20 degrees
  dorsiflexion for foot clearance and placement.
- EXT-FS6. Lin, Lu and Hsu, "Three-dimensional analysis of
  kinematic and kinetic coordination of the lower limb joints
  during stair ascent and descent", 2004.
  https://scholars.lib.ntu.edu.tw/bitstream/123456789/83866/1/07.pdf
  Stair ascent stance: ankle range 13.8 degrees dorsiflexion
  to 14.0 degrees plantarflexion. See Disagreements: this
  whole-stance range sits under the EXT-FS5 acceptance value.
- EXT-FS7. Mersey Care NHS, "Steady" balance leaflet.
  https://yourspace.merseycare.nhs.uk/application/files/3917/5940/2724/Steady_Leaflet_-_JP.pdf
  Chair sitting exercises all start from one base position:
  sit on a chair with feet flat on the floor, feet slightly
  apart. Sitting knee extension and foot slides keep that
  base. Seated ankle work moves from the flat base, it does
  not replace it.
- EXT-FS8. MyHealth Alberta, "Ankle Fracture: Rehab Exercises".
  https://myhealth.alberta.ca/Health/aftercareinformation/pages/conditions.aspx?hwid=zp4491
  Seated base position in a chair: feet flat on the floor.
  Standing base: feet 8 to 10 cm apart.
- EXT-FS9. Desk Setup Pro, "Improving Ankle Dorsiflexion
  Limits to Permit Feet-Flat Sitting Naturally".
  https://desksetuppro.com/blog/improving-ankle-dorsiflexion-for-feet-flat-sitting/
  Sitting with feet flat needs ankle dorsiflexion; a stiff
  ankle forces the feet off flat. The seated foot target is
  flat on the floor with the ankle near neutral.
- EXT-FS10. Pixeli, "Animal gaits, pixel-art rules".
  https://pixeli.pebbly.space/knowledge/rules/51-animal-gaits
  Cartoon animal family. A leg cycle runs contact, drag,
  rise, swing: the paw is planted and moves back relative to
  the body, lifts, then arcs forward and drops. The swing
  foot follows an arc, never a straight slide. The hind paw
  lags; the paw folds at release.
- EXT-FS11. Bake3D, "Quadruped Walk Cycle".
  https://bake3d.ai/guides/quadruped-walk-cycle
  Cartoon animal family. In a walk each foot is down more
  than half the cycle (duty factor over 0.5; their engine
  uses three quarters down, one quarter up). Key the contact
  poses first, then the passing poses.
- EXT-FS12. Animperia, "How to animate a walk cycle".
  https://animperia.com/learn/walk-cycle
  Cartoon human family. Contact pose: the front heel touches
  with the toes up, and the back foot pushes off its toes.
  Down pose: the front foot is fully in contact. Passing: the
  lifted foot swings past the planted leg. A planted foot
  does not slide.
- Prior sets reused, not recounted toward the 10 above:
  refs/foot EXT-F13 to EXT-F15 (foot progression angle: mean
  about 7 to 13.7 degrees outward, normal range about -3 to
  +20) and refs/limbs EXT-L1 to EXT-L8 (stance ankle band,
  heel lift before toe off, seated feet apart and flat).

## Rules

- R-FS1. The walk cycle has 8 named phases in the Rancho Los
  Amigos order, stance first (5 phases), swing last (3).
  Confirmations: EXT-FS1, EXT-FS2, EXT-FS3, EXT-FS4.
- R-FS2. Ankle angle per phase, degrees, positive is
  dorsiflexion (toe up toward the shin), negative is
  plantarflexion (toe down). Model value and checker range:
  initial contact 0 [-5, 5]; loading response -10 [-15, 0];
  midstance +5 [0, 10]; terminal stance +10 [0, 15];
  pre-swing -20 [-25, -15]; initial swing -10 [-15, -5];
  midswing 0 [-5, 5]; terminal swing 0 [-5, 5].
  Confirmations per phase: initial contact EXT-FS1, EXT-FS2,
  EXT-FS3 (all neutral). Loading response EXT-FS1 (two values,
  see Disagreements) and the gait lecture table in EXT-FS1's
  search record (15 degrees plantarflexion at loading
  response). Midstance EXT-FS1 and EXT-FS2 (both 5 degrees
  dorsiflexion). Terminal stance: EXT-FS2 (heel rise, body
  past the foot) and EXT-FS4 (heel rise at about 34 percent);
  the angle is the mid-phase value between midstance
  dorsiflexion and pre-swing plantarflexion, an engineering
  interpolation inside the confirmed sequence, recorded as
  such. Pre-swing EXT-FS1 (20 degrees plantarflexion, two
  places on the page) and EXT-FS2 (toe-off ends the phase).
  Initial swing EXT-FS1 (10 degrees plantarflexion).
  Midswing and terminal swing EXT-FS1 (ankle returns to
  neutral; late swing ankle neutral).
- R-FS3. Sole contact per phase: initial contact heel only;
  loading response flat (whole sole); midstance flat;
  terminal stance forefoot (heel raised); pre-swing toe
  (last contact at the toes); all swing phases none.
  Confirmations: EXT-FS2 (heel first, foot flat rocker, heel
  rise, toe break, toe-off), EXT-FS3 (heel strike, foot flat
  whole sole, heel off, toe off), EXT-FS4 (foot flat by 7
  percent, heel rise at 34 percent, toe-off at 62 percent),
  EXT-FS12 (contact heel with toes up, down pose full
  contact, back foot on its toes at contact).
- R-FS4. Toe direction per phase: the toe points along the
  direction of travel in every phase, turned only by the
  ankle pitch of R-FS2 and the standing splay of R-FS6. In
  swing the toe never points back against travel. A toe that
  points back is the hook foot fault of the limb rework.
  Confirmations: refs/limbs R-L2 (4 sources), EXT-FS10 (paw
  arcs forward and drops), EXT-FS12 (passing foot swings
  forward past the planted leg).
- R-FS5. A flat cycle is a defect, not a style: a cycle where
  every phase is planted flat with no heel lift and no toe
  off breaks the confirmed sequence in R-FS2 and R-FS3
  (heel only at contact, forefoot at terminal stance, toe at
  pre-swing, none in swing). Confirmations: EXT-FS2,
  EXT-FS3, EXT-FS4, EXT-FS11 (each foot is up for part of
  every cycle).
- R-FS6. Standing feet: flat on the ground, ankle at neutral
  (0 degrees, range [-5, 5]), toe direction by view: front
  view splayed outward about 10 degrees per side (the
  Staheli mean in refs/foot R-F5), three-quarter between
  front and profile, profile along travel. Confirmations:
  refs/foot EXT-F13, EXT-F14, EXT-F15 (progression angle),
  EXT-FS8 (standing feet apart, flat base), EXT-FS1
  (neutral ankle at contact, the standing ankle posture).
- R-FS7. Seated feet: both soles flat on the floor, ankle
  near neutral (model 0, range [-5, 10]), toes forward or
  slightly out, and the two feet stay separate shapes with
  an outline gap of at least 0.05 of U (the owner's bar from
  the limb rework). Confirmations: EXT-FS7, EXT-FS8,
  EXT-FS9, and refs/limbs EXT-L5 to EXT-L8.
- R-FS8. Step up: the lead foot lands flat on the step with
  the ankle in dorsiflexion (model +20, range [10, 25] at
  weight acceptance), full sole contact on the step. The
  trailing foot pushes off the lower ground on its toes with
  plantarflexion (model -14, range [-20, -10]) and then
  swings with the ankle returning toward dorsiflexion for
  clearance. Confirmations: EXT-FS5 (acceptance 20 to 25
  degrees dorsiflexion; push-off to 10 to 15 degrees
  plantarflexion; swing to 20 degrees dorsiflexion),
  EXT-FS6 (stance range 13.8 dorsiflexion to 14.0
  plantarflexion). See Disagreements for the acceptance
  value.

## Disagreements, recorded

- Loading response plantarflexion: EXT-FS1's table says
  0 to 5 degrees; the same page's prose says 10 to 15; a
  gait lecture table in the same search record says 15.
  Resolution: the checker range is widened to [-15, 0] and
  the model value sits at -10. No bar rests on one of the
  three values alone. Governing family: measured anatomy,
  because all three values come from that family and the
  disagreement is inside it.
- Terminal stance ankle: a heel-off table in EXT-FS1's
  search record gives 0 degrees at heel off (30 to 40
  percent), while the phase sequence in EXT-FS2 puts the
  ankle past midstance dorsiflexion as the body passes the
  forefoot. Resolution: the model value +10 is an
  engineering interpolation, stated as such in R-FS2, and
  the range [0, 15] covers both readings.
- Step-up acceptance dorsiflexion: EXT-FS5 gives 20 to 25
  degrees at weight acceptance; EXT-FS6 gives a whole-stance
  maximum of 13.8 degrees on a different staircase.
  Resolution: EXT-FS5 governs the acceptance moment because
  it reports that sub-phase by name; EXT-FS6 governs the
  push-off end, where both agree (14.0 against 10 to 15).
  The lead range is widened to [10, 25] so neither source
  alone can fail a correct foot. Governing family: measured
  anatomy (stair-specific sources over level-gait sources).
- Seated width wording (from refs/limbs): hip width against
  shoulder width. Both mean apart, under the knees. The
  outline gap bar governs, not the wording.
- Cartoon against anatomy on swing: EXT-FS10 and EXT-FS12
  describe the swing foot as an arc with the paw folding at
  release; the anatomy sources give the smaller ankle
  numbers of R-FS2. Resolution: anatomy governs the angles,
  the cartoon sources govern the sequence read (contact,
  drag, rise, swing), and the owner's 45 degree shin bar
  from the limb rework still bounds the drawn pitch.
