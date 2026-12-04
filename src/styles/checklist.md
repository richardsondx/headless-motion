# Style checklists: how to draw in each style

Read the registry card for the style first (`src/styles/registry.mjs`),
then follow the checklist below step by step. Check each step on a
rendered still, never on the scene file alone. If a step fails, the
drawing fails in that style, even if the numbers pass.

## Universal rules: every character, every style

These fix the parallax v2 rig failures found by the Gemini 4 Neon
review (character 4/10, scene 4/10, rig 3/10). They apply to all
character styles, on top of the per-style checklist.

- U1 Shoulder at the torso edge. The arm pivot sits at the upper edge
  of the torso, never in the middle of the chest. Check: the shoulder
  point touches the torso outline.
- U2 One cap shape per joint. Upper arm and forearm use the same cap
  shape (both rounded, or both flat), the same width at the joint, and
  pivots that meet at one point. Check: zoom the elbow at every key
  frame; no V-gap, no notch, no blunt overlap.
- U3 Neck. A neck shape bridges the head and the torso. The head never
  floats above the torso. Check: head, neck, and torso overlap.
- U4 Contact shadow. A soft dark ellipse sits under every foot and
  under every object that touches the ground. Check: feet without a
  shadow read as floating.
- U5 Cape as cloth. A cape is a tapered polygon draped from the
  shoulders, wider at the bottom, with a fold line. Never a rectangle
  stuck to the back. Check: it reads as cloth, not a backpack.
- U6 Hills as a range. Hills are one continuous low-contrast range
  spanning the horizon behind the ground line, never isolated ovals.
  Check: no shape reads as a puddle or a rock on the grass.
- U7 Eyes follow the action. When an arm points, the eyes and the head
  turn toward the pointing hand. Check: the eye line points where the
  hand points.
- U8 The figure must be nameable. After the render, write one sentence
  saying what the figure is and what it is doing. If you cannot, the
  figure is a test rig, not a character, and the scene is not done.

## Flat Preschool

1. Sky flat, ground flat, both full width. No gradient.
2. Every shape gets the fixed dark outline, 5.5 px, round joins.
3. Fills are flat and bright. No shading, no gradient, no shadow.
4. Head is big, about 45% of figure height. Eyes are two dots.
5. Outlines wobble in 3-frame steps. Check the boil on two frames.
6. Background has at most a sun circle and two cloud ovals.
7. Read check: the whole scene reads at phone size, every part named.

## Gentle Preschool

1. Every outline is a tint of its own fill, darkened 36%, 4.0 px.
2. Shapes are soft and rounded. No sharp corners on a character.
3. Paper grain is visible, 0.22. The frame feels like a printed book.
4. Face sits low on the head, big oval eyes with a highlight dot.
5. Warm palette only. No black outline anywhere.
6. Motion is soft: slow ease-outs, gentle bounces, lean into moves.
7. Read check: the figure feels warm and friendly, not sharp or loud.

## Cosmic Explainer

1. No outlines on any shape. Edges come from colour contrast only.
2. Background is a pale gradient, mint to cream. It dominates the
   palette; figure accents are small and saturated.
3. Figures use the measured proportions: head width 0.73 of head
   height, head width 0.98 of torso width, legs 0.44 of body height.
4. Large shapes get a soft radial gradient and a 7 px bloom halo.
5. Diagrams get bars, arrows, and label callouts. One idea per shot.
6. Cuts are hard. Camera holds, then pushes. No dissolve, no wobble.
7. Read check: a stranger can say what the diagram explains, in one
   sentence, from one still.

## Map Journal

1. Paper background, warm off-white, grain 0.3. The frame is a page.
2. The map carries the scene: coastlines, borders, a graticule grid.
3. Routes are dashed lines with arrowheads. One route per beat.
4. Figures are small, about a tenth of frame height, and simple.
5. Labels sit on the map where they point. No floating labels.
6. Camera pans and zooms into a pinned location, slowly.
7. Read check: the route is traceable with a finger, start to end.

## Bold History

1. Every shape gets the thick fixed outline, 5.0 px, crisp corners.
2. Fills are flat and saturated. One bold colour per shape.
3. Figures are round and short, about as wide as they are tall.
4. Borders and flags do the talking. Faces stay neutral.
5. Motion is snappy: hard cuts, quick pops, no drifting ease-ins.
6. Background is a stage: flat sky, flat ground, a bold band.
7. Read check: the scene reads as a poster from across the room.

## Technical Realism

1. Count the parts. Name each one: bells, tiles, fins, weld lines.
   If a part has no count, it is invented, and it does not go in.
2. Proportions are true to the real object. Never squash a machine.
3. No outlines. Edges come from light, shadow, and material change.
4. Light is real: hot white-orange core, shock diamonds, plasma
   gradient white to orange, rim light on the sun side.
5. Background is a real environment: a pad, a coastline, Earth with
   a terminator. Never a flat colour band.
6. Motion is physics: thrust, arcs, flips, gimbal, flap actuation.
7. Read check: an engineer can name the vehicle and the flight phase
   from one still.

## Physics Glow

1. One black shadow disc, about a third of the frame. Pure black.
2. One thin bright photon ring hugging the shadow. The ring is a
   glow, not a line.
3. One tilted glowing disk, wider than tall, near edge-on.
4. Temperature ramp by radius: white-hot inside, orange middle,
   deep red outside. One side brighter, Doppler beaming.
5. The far side of the disk lenses into a thin arc above the shadow.
6. Background is a black void with stars and a faint nebula wash.
7. Motion is very slow: disk turns, camera pushes 1.00x to 1.07x.
8. Read check: the still reads as an event horizon, not a ring toy.

## Golden Hour Realism

1. Sky is a gradient: indigo at the top, violet, orange, gold at
   the horizon. Never a flat sky.
2. The sun is a disc with a soft glow and a haze veil, low in frame.
3. Light is directional: gold on the sun side, grey-violet shadow
   on the other, bright where the sun catches an edge.
4. Cloth and sails billow toward the viewer and shade from a surface
   normal against the sun, not a flat gradient.
5. The subject sits in its place: foam at the waterline, a wake, a
   reflection, haze over the subject itself.
6. Filmic grade: warm highlights, cool shadows, vignette, grain 0.28.
7. Read check: at phone size the frame reads as a camera photo.
