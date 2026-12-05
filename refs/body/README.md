# refs/body: measured rules for the DV-6 body plan families

Numbers and counts only. No art, no copied character. Every
rule that decides a render in src/draw/body-plan.mjs (the
FAMILIES table) carries at least 3 independent references;
every count is confirmed by at least 2. Where sources disagree
or support is only general, that is recorded here and in
numbers.json, and no checker bar rests on the weak number.

Harvested 2026-12-05 by web search, numbers and proportion
facts only, no images stored.

## Sources

- EXT-B1. Pixeli, "Character design" (pixel-art rules).
  https://pixeli.pebbly.space/knowledge/rules/36-character-design
  Archetype recipes: heavy = small head, barrel chest about
  50 percent of height, small hips, short legs, long arms, big
  hands; cute = head as wide as the body or wider, short
  tapering limbs; tall-thin = long head, small body, thin legs,
  huge flat feet. Brute shoulders 3 heads wide.
- EXT-B2. Pixeli, "Proportions by size".
  https://pixeli.pebbly.space/knowledge/rules/30-proportions-by-size
  Head count is tone: 1 to 3 toy/cute, 7.5 to 8 adult, 8.5 to 9
  lean heroic. Leg share rises with head count: about 28
  percent of height at 2 heads, 38 percent at 3 heads, crotch
  at the halfway row from 4 heads up. Weight levers: small head
  (about 1/6 of height), barrel chest about 50 percent of
  height.
- EXT-B3. Multic, "Character Proportions Guide".
  https://www.multic.com/guides/character-proportions-guide/
  Realistic adult 7 to 8 heads, heroic 8 to 9 heads with longer
  legs and a smaller head relative to the body, chibi 2 to 4
  heads. Tall characters add length to the legs primarily and
  the head count rises; heavy build is wider throughout with a
  less defined waist and a similar head count, so the head
  reads smaller against the wider body.
- EXT-B4. Skyrye Design, "Body Types Drawing".
  https://skyryedesign.com/art/celebrating-diversity-drawing-different-body-types-and-shapes-2/
  Somatotypes: ectomorph = narrow frame, long limbs relative to
  torso, 8 or more heads; endomorph = wider hips and
  midsection, rounder shape, shorter limbs relative to torso,
  about 7 to 7.5 heads; mesomorph near the 8-head standard.
  Shoulder width ranges from barely wider than the head to 2.5
  or more head widths.
- EXT-B5. Pixeli, "Quadrupeds".
  https://pixeli.pebbly.space/knowledge/rules/50-quadrupeds
  Head construction is a cranium egg plus a separate muzzle
  tube, so muzzle length is its own axis. Species flip by
  changing 1 to 2 ratios (long body plus short legs, a raised
  withers). Measured head shares of withers height: horse 0.40,
  cattle 0.35, dog 0.30 to 0.33, cat 0.22. Cute shifts: head at
  least 40 percent of height, muzzle 1 to 2 px, legs 0.3 of
  withers height. The dog's oversize feature is the snout; the
  cat's is the round head and the tail length.
- EXT-B6. Number Analytics, "Mastering Animal Anatomy for
  Animation".
  https://www.numberanalytics.com/blog/mastering-animal-anatomy-for-animation
  Head size as a share of body length: dog 0.2 to 0.3, horse
  0.3 to 0.4. Limb length as a share of height: dog 0.5 to 1,
  horse 1 to 1.5.

## How the rules use the sources

- R-B1 (heavy family head ratio is lower than milo): EXT-B1
  (heavy archetype has a small head), EXT-B2 (weight lever:
  small head, about 1/6 of height), EXT-B3 (heavy build: the
  head reads smaller against a wider body at a similar head
  count), EXT-B4 (endomorph proportions sit at fewer heads
  than the lean types). The heavy band 1.50 to 1.65 sits under
  the milo default 1.70 and above the locked 1.5 floor (B1).
- R-B2 (heavy trunk is wider: lower trunk aspect): EXT-B1
  (barrel chest about 50 percent of height), EXT-B3 (heavy
  build is wider throughout), EXT-B4 (endomorph: wider
  midsection, rounder shape). In this toolkit the trunk aspect
  is height over width at a fixed trunk width U, so a wider
  read is a lower aspect: heavy default 1.32 against milo
  1.52, band 1.30 to 1.42, above the locked 1.3 floor (B4).
- R-B3 (limb share separates the builds: heavy lower, lean
  higher): EXT-B4 (endomorph shorter limbs relative to torso,
  ectomorph long limbs), EXT-B3 (tall characters add length to
  the legs primarily; heroic builds carry longer legs),
  EXT-B2 (leg share rises with head count, 28 to 38 percent
  and up). Note: limbToTrunk in this toolkit is limb WIDTH
  (M20, M23: limbs 35 to 37 px on a 128 trunk), not limb
  length; the family parameter moves the share in the same
  direction the sources move limb prominence, and the mapping
  is recorded here rather than hidden.
- R-B4 (muzzle length is an independent family axis): EXT-B5
  (head = cranium egg plus a separate muzzle tube; the dog's
  oversize feature is the snout; cute forms cut the muzzle to
  1 to 2 px without changing the cranium), EXT-B6 (head share
  of body length varies by species while the body plan stays
  one plan). Support for a specific muzzle number is thinner
  than for R-B1 to R-B3: no source gives a muzzle band for a
  stocky cartoon build. The heavy default 1.30 and band 1.15
  to 1.45 are therefore recorded as an engineering choice in
  the direction the sources point (longer muzzle on the heavy,
  dog-like build), and the only checker bar on it is the
  family's own distinctness margin, not an external number.

## Recorded disagreements

- Arm length on heavy builds: EXT-B1's heavy archetype pairs
  short legs with LONG arms and big hands; EXT-B4's endomorph
  has shorter limbs overall. The sources disagree, so the
  family table takes no arm-specific parameter: limbToTrunk
  moves the one limb share this toolkit has, in the endomorph
  direction, and the disagreement stands here.
- Exact head counts for a heavy build differ by source (about
  7 to 7.5 heads in EXT-B4, similar head count to standard in
  EXT-B3, small-head weight lever in EXT-B2). The family bands
  are ranges, not points, for this reason; no bar rests on one
  source's exact count.
- Tail share: no harvested source gives a tail-length band by
  body type. EXT-B5 names tail length as one of the cat's two
  oversize features, which supports tail share as a named
  family axis, but the heavy tail band (0.55 to 0.85) and the
  milo band (0.70 to 1.05) are engineering choices around the
  measured milo value (M26: 0.875), recorded as such.
