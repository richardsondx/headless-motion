# Milo toolkit: draw Milo in code

Six tools, in the order an agent uses them. Every rule cites a
measurement from the reverse-engineering spec
(`~/workspace/handover-draw-like-animator-v2-2026-11-18/reverse-engineering/spec.md`,
measurements M1 to M94). No tool rests on taste alone. No rule needs
a model call. No rule traces model pixels.

## Tool order

1. **body_plan** (`body-plan.mjs`): `bodyPlan(U)` turns one unit into
   every part size. Head 1.70U wide (M11), trunk U wide and 1.52U tall
   (M8, M10), belly 0.72U by 0.58 of trunk height (M14, M15), limbs
   0.28U (M20, M23), foot 1.56 times limb width (M22), tail 0.875U
   long (M26), outline 9 px at U 128 inside 8 to 11 (M68-M71),
   ground line 1.97U long and 0.04U thick (M87-M88). The head ratio
   is locked at 1.70 and cannot drop below 1.5. Closes B1, B4, B5.
2. **part** (`part.mjs`): closed paths from a small vocabulary, sized
   by body_plan. Head width by turn: front 217, three-quarter 182,
   profile 169 px at U 128 (M39-M41), far eye shrinks, snout bump in
   profile (probe B2). Capsule limbs with one width rule, foot as one
   silhouette with the leg (probe B6). Tail S-curve with two curvature
   sign changes (probe B7). Props use the same vocabulary. Curve fit:
   ellipses are fitted beziers from the measured radii; the profile
   head is one bezier outline with the snout bump built in. Closes
   B2, B6, B7.
3. **rig** (`rig.mjs`): `rig(plan, params)` places parts on a
   skeleton. Every control is a 0-1 parameter with limits and a joint
   type (hinge, turn, squash, face, tail) and named dependencies.
   A pose is a parameter set; animation is rig called once per frame.
   Presets: stand (M91), walk with 196 px stride and counter-tilt
   (M92), hop with belly 132 over 112 (M93), sit (M94), sleepy
   (M44), wave. Closes B2 in motion.
4. **face** (`face.mjs`): `face(head, view, expression)` places the
   11-mark set: 2 dot eyes, 1 pink nose, 1 smile, 1 small mark under
   the nose, 6 whiskers (M28-M38). Count is fixed per view: 11 in
   front and three-quarter, 7 in profile where hidden marks drop by
   rule. Closes B8.
5. **render** (`render.mjs`): fixed draw order (ground line, tail,
   legs, trunk, arms, ears, head, join patch, belly, face, whiskers),
   fixed palette, one outline of constant width with no stroke at
   joins (M68-M75, M77-M84, M86-M89). `renderScene` places posed
   characters and props in an engine scene and returns the frames
   record. Closes B3 and B9.
6. **check** (`check.mjs`): measures rendered pixels with the same
   method as the evidence (PIL, `check-pixels.py`), and reports
   failures worst first by break rank B1 to B9. It also runs the 2D
   clash check: silhouette inside the frame, limbs out of the trunk
   except at their joints. No frame is exported until B1 through B4
   pass. `footSlip(frames)` measures planted-foot slip over a frames
   record in world px: target 0, fail above 2.

## MotionBricks pieces (after the six tools)

Source: `reverse-engineering/motionbricks-study.md`. Three insights,
in order.

1. **inbetweener** (`inbetween.mjs`): the tween rebuilt as a
   deterministic solver. It takes four prior poses plus one to four
   target poses and outputs the frames between them, so continuity
   comes from history, not hand keys. The incoming tangent comes
   from the priors (central difference over the last three). Duration
   comes from a rule (distance over speed), never a model. A hop arc
   is a ballistic parabola with an authored apex height. The body
   stretches with its rise above the takeoff and its fall speed, and
   squashes on impact. A planted foot holds its contact x; a moving
   foot eases onto its new contact x over the second half of the
   step (IK pin rule). Every frame carries a foot contact channel;
   output without contacts fails. Test: the hop builds from takeoff
   and landing targets only, and two walk steps hold the planted foot
   at zero slip.
2. **Smart Primitives** (`smart-primitive.mjs` plus JSON documents):
   an action is target poses placed around a prop, in plain JSON.
   Nodes form a hierarchy under one root; components are Target Pose,
   Interaction Box, or Pivot, at most one of each kind per node;
   sequences list target pose nodes in reach order, one to four
   targets. `validateSmartPrimitive` checks the document;
   `primitiveToInbetween` runs one sequence through the inbetweener.
   The proof document is the Milo hop:
   `redraw-hme/smart-primitives/hop.json` (takeoff at the bed edge,
   landing on the floor facing the backpack, apex 60 px, which fits
   the frame with the node top about 32 px inside).
3. **speed blend space** (`rig.mjs`, `blendSpeed`): a 1D space over
   target poses by speed, at pose level before tweening, so no
   foot-phase sync is needed. Stand at speed 0, walk at 0.5, run at
   1. Walk and run share one gait phase (left leg up), so the blend
   never smears the feet. `solveLeg` is two-bone IK, and `rig` takes
   optional pins: a pinned foot holds its target while the body moves
   over it, and an unreachable pin is reported, not thrown. The pins
   are the mechanism behind the inbetweener's foot contact channel.

## The test that proves it

Draw 6 poses (front, three-quarter, profile, sitting, walking,
sleepy) with the tools, side by side with the model sheet, judged by
eye. Measured checks on each pose: head width within 2 px of M39 to
M44, head ratio 1.70 within 0.03, trunk aspect 1.52 within 0.03,
outline 8 to 11 px, face mark count 11 in front view. Pass bar is
6 of 6 poses matching, with all measured checks passing on all 6.
The front pose must pass first, or no other pose counts.

## What the old kit got wrong

The earlier five-tool kit (`redraw-hme/tools/`) fixed the head ratio
at 0.9 in its own terms and built a wide trunk (spec M54: code
head-to-body 0.76 against the measured 1.70), used the wrong palette
(#f6a93b and #2b2b2b against the measured #f48f34 and #000b39), and
had no face count and no check tool. The six tools replace it. The
old kit's 0-1 parameter idea, part builders, and volume rule survive
in the new rig and part tools.
