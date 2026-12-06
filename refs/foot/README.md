# refs/foot: measured rules for the DV-3 foot model

Numbers and counts only. No art, no traced shapes. Every rule
that decides a render in src/draw/foot.mjs carries at least 3
independent references; every count is confirmed by at least 2.
Where sources disagree or support is only qualitative, that is
recorded here and in numbers.json, and no checker bar rests on
the weak number.

## Sources

- EXT-F1. Brainly, "What is the average foot-to-leg size ratio
  for humans?" https://brainly.com/question/46533945
  The average foot-to-leg size ratio is roughly 0.28: foot
  length about 28 percent of leg length.
- EXT-F2. Chest of Books, "How To Draw a Lower Extremity"
  (Marshall's proportion table).
  http://chestofbooks.com/arts/drawing/Human-Body/How-To-Draw-a-Lower-Extremity.html
  Femur 18 units, tibia 14 units, foot (from the lower border
  of the tibia to the end of the second toe) 9 units in the
  male table and 8 in the female table. Foot over femur plus
  tibia is 9 over 32, about 0.28. The foot is about 15 percent
  of stature.
- EXT-F3. Royal Veterinary College, "New RVC research explains
  human foot and leg proportions" (Usherwood 2023, J. R. Soc.
  Interface 20220800).
  https://www.rvc.ac.uk/research/research-centres-and-facilities/structure-and-motion/news/new-rvc-research-explains-human-foot-and-leg-proportions?page=22
  The economical-walking geometry predicts, and modern humans
  match: the heel should be a quarter foot length, the stiff
  midfoot a half foot length, and the toes a quarter foot
  length.
- EXT-F4. Number Analytics, "Mastering Foot Proportions in
  Art". https://www.numberanalytics.com/blog/ultimate-guide-foot-proportions-drawing-beginners
  Heel is 1/4 to 1/3 of foot length. Drawing method: measure
  heel to longest toe, divide the length into thirds, measure
  the width across the ball of the foot.
- EXT-F5. Chockalingam and Ashford, "Selected foot length
  ratios in a nonpathological sample", Revista Internacional
  de Ciencias Podologicas 1(2), 2007.
  https://revistas.ucm.es/index.php/RICP/article/download/RICP0707220025A/18622/19564
  Mean ratio 1.3 between foot length and the heel-to-first-
  metatarsal-head distance, so the ball sits at about 0.77 of
  foot length and the toe share past the ball is about 0.23.
  Foot length over ball width 3.3; foot length over heel width
  5.5.
- EXT-F6. University of Ottawa thesis, "3D-Printed Surrogate
  Lower Limb for Testing Ankle-Foot Orthoses", anthropometry
  table 2-1 (dimensions as proportions of foot length).
  https://ruor.uottawa.ca/server/api/core/bitstreams/70ec2368-7037-4bf0-aff7-d4bfd23d6a28/content
  Heel to medial malleolus 31 percent of foot length, heel to
  lateral malleolus 26 percent, heel width 26 percent, foot
  width 37 percent, arch length 73 percent.
- EXT-F7. Domjanic et al., "A combined morphometric analysis
  of foot form and its association with sex, stature, and body
  mass", American Journal of Physical Anthropology, 2015.
  https://www.academia.edu/21534237/A_combined_morphometric_analysis_of_foot_form_and_its_association_with_sex_stature_and_body_mass
  Foot width over foot length: females 0.380 (SD 0.014),
  males 0.390 (SD 0.019). Foot length and width measured on
  3D scans, width between the first and fifth metatarsal
  joints.
- EXT-F8. 3DBODY.TECH proceedings, "Difference in Shape and
  Dimensions between Adult and Children Feet Based on 40,000
  3D Scans". https://proc.3dbody.tech/papers/2013/13231_47omrec.pdf
  Feet are normalised to 100 mm length and 38 mm width: the
  average width-to-length ratio for all feet is 0.38. Relative
  width is about 0.45 at age 2 and stabilises at about 0.38
  in adults.
- EXT-F9. "Development of the Medial Longitudinal Arch of the
  Foot in Czech Pre- and Primary School Children", PMC, 2025.
  https://pmc.ncbi.nlm.nih.gov/articles/PMC12562972/
  Foot index (foot width over foot length, times 100) in
  children aged 4 to 9 runs 37.3 to 39.3 across the age and
  sex groups.
- EXT-F10. DrawMora, "How To Draw Anime Bodies" (cross-legged
  sit lesson). https://drawmora.com/how-to-draw-anime-bodies/
  Cross-legged sit: keep the knees, ankles, and hidden leg
  overlap readable; the lower legs fold back under the thighs
  with the ankles tucked near the opposite knee or shin. In
  standing front poses, place the feet flat on an even ground
  line, angled very slightly outward, with a small gap between
  them.
- EXT-F11. Clip Studio Tips, "Sitting Poses 101" by
  OverOffYonder. https://tips.clip-studio.com/en-us/articles/17426
  Cross-legged: do not make both sides perfectly symmetrical;
  the feet are important, make sure they have somewhere to
  rest instead of letting them disappear into the legs or
  float above the ground. In a chair sit, the feet should
  have a clear point of contact with the ground.
- EXT-F12. Anime Art Academy, "How to Draw an Anime Sitting
  Pose". https://animeartacademy.com/p/how-to-draw-anime-sitting-pose
  Cross-legged from the front: decide where each foot goes
  before you draw the shins; if the feet have no clear place,
  the legs look tangled. Hip-to-knee length is the same on
  both legs.
- EXT-F13. Baliston Health, "Foot Progression Angle: Normal
  Range and Measurement".
  https://baliston-health.com/blog/foot-progression-angle/
  The foot progression angle is the angle between the long
  axis of the foot and the direction of walking. A study of
  50 healthy adult men found a mean of 13.7 degrees on the
  right and 13.0 on the left, range 6 to 21.
- EXT-F14. Staheli rotational profile, summarised in "The
  Child's Foot", Ortho Hyperguides.
  https://ortho.hyperguides.com/Tutorials/pediatric_ort/childfoot/tutorial.asp
  Foot progression angle has little change throughout life,
  with a mean of +10 degrees and a normal range of -3 to +20
  degrees (Staheli et al., J Bone Joint Surg, 1985).
- EXT-F15. BrainScape, "Typical Gait Patterns" flashcards
  (gait analysis course set).
  https://www.brainscape.com/flashcards/1-typical-gait-patterns-5211987/packs/7618140
  The foot progression angle is the angle between the line of
  progression and the alignment of the second ray of the foot.
  In adults it is approximately 7 degrees of out-toeing.

## Rules

- R-F1. Foot length against leg length. Human foot length is
  about 0.28 of the leg (femur plus tibia) length.
  Confirmations: EXT-F1 (0.28 stated), EXT-F2 (9 over 32,
  about 0.28). DOMAIN LIMIT, recorded as a disagreement with
  the model: 0.28 of the rig leg length (0.617 of U) is about
  22 px at U 128, while this figure's measured front foot
  width alone is 57 px (spec M22). The human length ratio
  does not transfer to the stylised figure. The model length
  (lengthPerFootWidth 1.0, the front foot width) is an
  ENGINEERING CHOICE, and no checker bar rests on its exact
  value: direction is graded on the axis angle, sit overlap
  on the front-view polygons, ground contact on the bottom.
- R-F2. Heel, midfoot, toe shares, and the ankle position.
  Heel about a quarter of the length, midfoot about a half,
  toes about a quarter (EXT-F3). The heel share range 1/4 to
  1/3 is confirmed by EXT-F4; the toe share past the ball,
  about 0.23, by EXT-F5. The ankle (malleoli) sits 0.26 to
  0.31 of the length from the heel end (EXT-F6). Model:
  heelShare 0.25, ankleShare 0.30.
- R-F3. Foot width against foot length. Human width is 0.38
  to 0.39 of length. Confirmations: EXT-F7 (0.380 female,
  0.390 male), EXT-F8 (0.38 average over 40,000 scans),
  EXT-F9 (foot index 37.3 to 39.3 in children). Recorded as a
  reference proportion. The stylised paw's front width is set
  by the B6 bar (foot width 1.54 of limb width, within 0.03),
  not by this ratio, so no checker bar rests on 0.38.
- R-F4. Folded-leg sit: named foot positions. In a folded or
  cross-legged sit each foot takes a named, readable place
  and rests somewhere; feet do not disappear into the legs.
  Confirmations (qualitative): EXT-F10 (ankles and overlap
  readable), EXT-F11 (feet must have somewhere to rest),
  EXT-F12 (decide where each foot goes first). The DV-3
  model names the default position side by side; one named
  crossing is an allowed alternative only when a fixture
  names it.
- R-F5. Foot direction. The foot long axis points along the
  direction of travel, with a small outward foot progression
  angle: mean about 7 (EXT-F15), 10 (EXT-F14), or 13 to 13.7
  (EXT-F13) degrees depending on the set; normal range
  roughly -3 to +20. Disagreement between the means is
  recorded here, not silently picked: the model uses the
  angle only as a named yaw to grade against (checker bar:
  axis within 5 degrees of the named yaw), and the front-view
  splay uses 10 degrees, the middle of the three means. In
  profile the outward angle points out of the screen plane,
  so the projected named yaw is the travel direction itself.
- R-F6. Sit ankle gap between ankle centres at full fold.
  ENGINEERING CHOICE, not a measured rule. EXT-F10 supports
  only the direction (a small gap between the feet, feet
  flat and slightly outward in front poses). The value was
  0.52 of U until Dec 6, 2026 and is 0.60 of U from the
  limb rework: refs/limbs R-L4 restates this same choice
  with a new reason (the widest factory foot is about 0.50
  of U wide, so 0.52 left about 0.02 of U between the
  rendered foot outlines, under the owner's 0.05 of U
  outline gap bar). No checker bar depends on the exact
  gap; the bars are overlap 0 outside the 6 px ankle join
  zone and the limb checker's outline gap of at least
  0.05 of U.

## Disagreements and limits

- Foot progression angle means disagree: 7, 10, and 13 to
  13.7 degrees across EXT-F15, EXT-F14, and EXT-F13. All
  three agree on the definition and on a broad normal range.
  Recorded under R-F5; the checker grades against the named
  yaw of each fixture, never against a human mean.
- Human foot length (R-F1) and width (R-F3) ratios do not
  transfer to this stylised figure, whose front foot width
  is fixed by the model sheet (M22). Both are recorded as
  reference numbers with their domain limit, the same way
  DV-2 recorded the human-hand grip domain limit under R-H4.
- Sit sources are drawing references, not measurements:
  they support named, readable foot positions (R-F4) and
  nothing more exact. The gap value is R-F6, an engineering
  choice.
