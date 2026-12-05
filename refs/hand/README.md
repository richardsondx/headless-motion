# refs/hand: measured rules for the DV-2 hand model

Numbers and counts only. No art, no traced shapes. Every rule
that decides a render in src/draw/hand.mjs carries at least 3
independent references; every count is confirmed by at least 2.
Where sources disagree or support is only qualitative, that is
recorded here and in numbers.json, and no checker bar rests on
the weak number.

## Sources

- EXT-H1. Catster, "Cat Paw Pads: Vet-Verified Anatomy &
  Functions Explained". https://www.catster.com/lifestyle/cat-paw-pads-anatomy/
  Most cats have five toes on the front feet (the fifth is the
  dewclaw, not used in walking, used in climbing and hunting)
  and four on the back. Each toe has its own pad, and each paw
  has one central, larger pad. A small carpal pad sits further
  up the front leg.
- EXT-H2. Dutch, "How to care for cat paws". https://www.dutch.com/blogs/cats/cat-paw
  18 digits in total, five on the front paws and four on the
  back. Each digit has a digital pad; the middle of the paw has
  a larger metacarpal pad. The dewclaw sits on the shortest
  digit, on the side of the front paw.
- EXT-H3. Mrumi, "How Many Toes Does a Cat Have, and What Are
  the Pads For?" https://www.mrumi.com/en/blog/how-many-toes-do-cats-have-paw-anatomy
  The front paw seen from below shows four digital pads and one
  large pad: the first digit sits high on the inner side of the
  limb and does not appear in the from-below view.
- EXT-H4. Blitsy, "How to Draw a Paw Print Step by Step".
  https://blitsy.com/paw-print-drawing/
  Four toes on a curved guide arc over one main pad. The two
  middle toes sit close together near the top of the arc, one
  toe sits low on each side. A clear gap stands between every
  toe and the main pad.
- EXT-H5. HowToChangeGuide, "How to Draw a Cute Cartoon Cat
  Paw". https://howtochangeguide.com/arts-drawing/how-do-you-draw-a-cute-cartoon-cat-paw
  One large centre pad, slightly wider than tall, and four
  smaller toe pads in a semicircle around it. Each toe pad is
  roughly half the size of the centre pad, or a bit smaller.
- EXT-H6. Tiny Hands Create, "How to Draw a Paw Print".
  https://tinyhandscreate.com/how-to-draw-a-paw-print/
  Four toe ovals of about the same size; the two middle toes
  stand up, the two outer toes sit a little lower and tilt away
  from the pad.
- EXT-H7. Accessible Chef resources gallery (grip definitions
  from Lippert, Clinical Kinesiology). https://accessiblechef.com/project/resources-gallery/amp/
  Cylindrical grip: all fingers flex around the object in one
  direction and the thumb wraps around the object in the
  opposite direction, giving a counter force. The object lies
  at a right angle to the forearm.
- EXT-H8. BrainScape, "Grasp Patterns" flashcards (NBCOT
  musculoskeletal set). https://www.brainscape.com/flashcards/grasp-patterns-17888893/packs/22614779
  Gross or cylindrical grasp: thumb opposition is required; all
  fingers and the thumb wrap around the handle of the object.
- EXT-H9. CMU Graphics Lab, "Grasp Taxonomy in Action".
  https://graphics.cs.cmu.edu/nsp/projects/graspDatabase/database.html
  Cylinder grasps (Large Diameter, Small Diameter, Medium
  Wrap) use digits 2 to 5 wrapped around the cylinder with the
  thumb on the opposite side; in Medium Wrap the fingertips
  come close to or just touch the thumb.
- EXT-H10. How To Draw For Kids, "How to Draw a Wolf Paw".
  https://howtodrawforkids.com/how-to-draw-wolf-paw/
  The paw outline is wider near the toes and narrower near the
  wrist; straight parallel sides read as a sleeve, not a paw.
  The two middle toes sit slightly higher than the outer toes.

## Rules

- R-H1. Toe bump count and layout. A front paw shows 4 ground
  toes, each with its own pad, around one central pad; a fifth
  digit (dewclaw) sits high on the inner side. The model draws
  0 to 4 arc bumps (the DV-2 amendment range) plus an optional
  dew bump off the arc. Confirmations: EXT-H1, EXT-H2, EXT-H3
  for the counts; EXT-H4, EXT-H5 for the arc layout.
- R-H2. Pad shape and bump size. The central pad is one large
  pad, wider than tall. A toe bump is about half the pad size
  (model: bump width 0.45 of pad width, checker bar 0.35 to
  0.65). Confirmations: EXT-H5 (half size, wider than tall),
  EXT-H1 (one central larger pad), EXT-H4 (main pad under the
  toe arc).
- R-H3. Arc shape. Middle bumps sit higher than outer bumps;
  outer bumps tilt away. The model places bumps on a circular
  arc, which gives the middle-high shape by construction.
  Confirmations: EXT-H4, EXT-H6 (Tiny Hands), EXT-H10.
- R-H4. Grip wrap. In a cylindrical grip the fingers wrap the
  cylinder in one direction and the thumb wraps in the opposite
  direction. The model puts the arc bumps on the far side of
  the rod and the pad plus the opposing dew bump on the near
  side. Confirmations: EXT-H7, EXT-H8, EXT-H9.
- R-H5. Hand width 1.3 times limb (wrist) width. ENGINEERING
  CHOICE, not a measured rule. EXT-H10 supports only the
  direction (paw wider than wrist). No checker bar depends on
  the exact factor; it sets the drawn size only. Recorded here
  so a later item with a measured source can replace it.

## Disagreements and limits

- Toe count: no disagreement on 5 front (with dewclaw) and 4
  hind across EXT-H1, EXT-H2, EXT-H3. The DV-2 amendment caps
  model bumps at 4, so the dewclaw is a separate optional bump,
  never a fifth arc bump.
- Grip sources are human-hand sources. The character is a cat
  paw. The wrap rule (bumps one side, opposing bump the other)
  transfers because EXT-H1 records the dewclaw aiding grip;
  the finger count does not transfer, and the model keeps the
  paw count from R-H1. Recorded as a domain limit, per the
  Handover domain-match rule.

## Rework sources (Owner Correction 3, Dec 5, 2026): paws gripping

- EXT-H11. Fonce and Lammers, "Functional Morphology of Rat
  Hands and Feet: Correlation with the Ability to Grip Tree
  Branches" (Cleveland State, 2013).
  https://engagedscholarship.csuohio.edu/u_poster_2013/16/
  Mammal hands grip narrow cylindrical branches; a substantial
  muscle adducts and opposes the first digit (thumb), and the
  inner and outer digits oppose each other around the cylinder.
- EXT-H12. The Ideal Cat, "Do Cats Have Thumbs? Dewclaws and
  Polydactyl Cats". https://theidealcat.com/do-cats-have-thumbs/
  A cat wraps both front paws around a toy and squeezes; the
  dewclaw sits high on the inner side and works as a grappling
  hook that helps hold prey and toys.
- EXT-H13. Unanswered, "Do cats have dewclaws?"
  https://unanswered.io/guide/cats-dewclaws-care
  The dewclaw position creates a pincer grip alongside the other
  claws; cats wrap a paw around a toy and use dewclaws to hold
  and climb.
- EXT-H14. ArchieCat, "Cat Paw Anatomy".
  https://archiecat.com/cat-paw-anatomy-structure-function-and-care/
  Front paw: four weight-bearing toes plus the dewclaw higher on
  the inside; the dewclaw is the paw's "thumb" for climbing and
  for holding prey and objects.
- EXT-H15. Cats Castle, "How to draw hands holding a kitten?"
  https://cats-castle.com/qa/view/how-to-draw-hands-holding-a-kitten
  Drawing a hold: fingers wrap around the held body in a row,
  slightly curved, with the thumb supporting from the opposite
  side (underside). Cartoon and drawing confirmation of the
  row-plus-opposed-thumb pattern.

- R-H6. Paw grip wrap (rework rule). A gripping paw shows a row
  of separate fingers along the held rod, each finger crossing
  the rod, the rod visible between fingers, and one opposed
  digit (thumb or dewclaw) on the opposite side, offset along
  the rod from the finger row centre. Confirmations: EXT-H11
  (digits oppose around a cylinder, thumb adduction), EXT-H12
  and EXT-H13 (dewclaw as the opposed gripping digit, paw wraps
  the object), EXT-H15 (drawing pattern: finger row plus thumb
  on the opposite side). Count of gripping digits in the row:
  4 ground toes per R-H1, confirmed by EXT-H14 plus R-H1
  sources. This rule replaces the human-only domain limit on
  R-H4 for the wrap pattern; R-H4 stays as the human-hand
  confirmation.
