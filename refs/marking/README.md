# refs/marking: measured rules for the DV-4 marking layer

Numbers and counts only. No art, no copied pattern. Every rule
that decides a render in src/draw/marking.mjs carries at least 3
independent references; every count is confirmed by at least 2.
Where sources disagree or support is only general, that is
recorded here and in numbers.json, and no checker bar rests on
the weak number.

Harvested 2026-12-05 by web search, numbers and orientation
facts only, no images or patterns stored.

## Sources

- EXT-M1. We Love Tigers, "Why tigers have stripes and orange
  fur". https://welovetigers.org/why-do-tigers-have-stripes/
  Summarising the Wikipedia tiger entry: stripes are mostly
  vertical on the body, horizontal on the limbs and forehead;
  tail stripes are thick bands with a black tip; stripe tips are
  generally sharp and some split or fuse.
- EXT-M2. Science4School, "Do Tigers Only Have Striped Fur, Not
  Striped Skin? The Full Anatomy".
  https://www.science4school.com/do-tigers-only-have-striped-fur-not-striped-skin-the-full-anatomy-73ed8251c6f41ab823f8
  Bands run transverse to the body axis on the torso, wrap
  around the limbs, and form rings on the tail; on the face they
  radiate from the eyes and muzzle. Full-body counts commonly
  fall around 100 stripes, varying by subspecies and individual.
  The pattern is in the skin as well as the fur.
- EXT-M3. William Tucker Art, "Realistic Tiger Painting: What
  Makes One Truly Convincing".
  https://williamtuckerart.com/blogs/interesting-articles/realistic-tiger-painting
  Direction table by body area: torso generally vertical,
  legs generally horizontal, face follows the muzzle and brow
  contours, tail carries tighter rings that fade toward the
  tip. Stripes widen and compress over body volume: they follow
  the body, not a flat template.
- EXT-M4. Strange Animals, "Tiger: Size, Stripes, Hunting and
  Recovery". https://strangeanimals.info/mammals/big-cats/tiger
  Each tiger has roughly 100 stripes in an arrangement shared
  with no other; the two flanks of one animal differ; the
  pattern is in the skin too (Sunquist & Sunquist 2002,
  Karanth et al. 2004).
- EXT-M5. Vet Advises, "How Many Stripes Does A Tiger Have?"
  https://vetadvises.com/how-many-stripes-does-a-tiger-have/
  A typical tiger carries 100 to 150 stripes; the Bengal
  average is around 100; stripes run vertically down the body.
- EXT-M6. Nat Hab, "Bengal Tiger Facts".
  https://www.nathab.com/know-before-you-go/asia-the-pacific/bhutan-nepal/wildlife-guide/bengal-tiger
  The majority of tigers have more than 100 stripes; each
  pattern is distinctive per individual; the pattern extends
  onto the skin and would remain if the fur were shaved.
- EXT-M7. Tiger Universe, "How Many Stripes Does a Tiger Have".
  https://tiger-universe.com/blogs/tiger-blog/how-many-stripes-does-a-tiger-have?_pos=1
  Bengal average around 100 stripes; the most common stripe is
  the classic vertical body stripe; horizontal stripes occur on
  the face and legs.

## How the rules use the sources

- R-M1 (trunk stripes transverse to the body axis): EXT-M2 says
  transverse on the torso in so many words; EXT-M1 and EXT-M7
  say vertical on the body, which on a horizontal animal is the
  same transverse direction; EXT-M3's table agrees (torso
  vertical). In this toolkit's front view the trunk's long axis
  is vertical on the page, so a transverse stripe is drawn as a
  short segment along the across axis.
- R-M2 (tail stripes are bands across the tail): EXT-M1 (thick
  bands), EXT-M2 (rings), EXT-M3 (tighter rings). Three
  independent sources, same claim.
- R-M3 (forehead stripes across the forehead, high on the
  head): EXT-M1 and EXT-M7 (horizontal on the forehead),
  EXT-M2 (face stripes radiate from eyes and muzzle), EXT-M3
  (face follows brow contours). The model's forehead stripes
  are short segments high on the head, running along the head's
  long-axis direction in local coordinates so they read across
  the forehead.
- R-M4 (counts): whole-body totals around 100 are confirmed by
  EXT-M2, EXT-M4, EXT-M5, EXT-M6, EXT-M7. No source gives a
  per-part count for trunk, head, or tail, so the model's
  per-part counts (3 forehead, 4 trunk, 3 tail) are recorded as
  a stylisation, carried from the Dec 4 tiger build's drawn
  counts. No checker bar rests on a real-tiger count.
- R-M5 (pattern fixed to the surface): EXT-M2, EXT-M4, EXT-M6
  all record the pattern living in the skin, fixed to the
  animal, and EXT-M3 records stripes widening and compressing
  with body volume. This is the rule the DV-4 anchor bar grades:
  a marking keeps its surface point through squash and turn.

## Recorded limits

- Orientation words are view-dependent: "vertical on the body"
  describes a standing side-view animal. The model states its
  rule in local coordinates (transverse to the part's long
  axis), which is the view-independent form of the same claim.
- Sources disagree on exact totals (about 100, 100 to 120, 100
  to 150, more than 100). The disagreement is recorded here;
  the model takes no bar from any total.
