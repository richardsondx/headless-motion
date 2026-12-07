// render.mjs — tool 5 of the Milo toolkit.
//
// One call: renderCharacter(plan, posed, faceResult, opts) draws one
// posed Milo as SVG, in a fixed order, with a fixed palette and
// outline. renderScene(spec) places posed characters and props in a
// scene and returns engine scene JSON plus a frames record.
//
// Fixed draw order (M86): ground line, tail, legs and feet, trunk,
// arms, ears, head, join patch, belly, face marks, whiskers.
// Props draw through the same order rules at their placed depth.
//
// Outline rule (M68-M75): one continuous outline of constant width
// around the outer silhouette, no taper. The outline breaks at each
// join: head to body, ear to head, limb to body, tail to body. The
// belly has no outline. Joined outlines come from the visible
// silhouette, not from a stroke around every primitive: parts drawn
// before the trunk have their join strokes covered by the trunk fill,
// and the head-to-trunk join is covered by one orange join patch
// with no stroke, drawn after the head and before the belly.
// Ears draw before the head, so the head fill covers the ear bases:
// the toolkit order list says head then ears, but that order would
// put a stroke across the head at the ear base, so ears-first is the
// order that satisfies the join rule.
//
// Palette: fill #f48f34, belly #fee8b8, outline #000b39,
// nose #fc978e, ground #cccccc (M77-M84).
//
// Sources: M68-M75, M77-M84, M86-M89. Closes B3 and B9.

import { writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { sampleScene } from "../scene/evaluate.mjs";
import {
  trunkPath,
  bellyPath,
  headPath,
  earPaths,
  capsulePath,
  legPath,
  tubePath,
  tailPath,
  defaultTailSpine,
  propPath,
  LAYOUT,
} from "./part.mjs";
import { faceSVG } from "./face.mjs";
import { handAt, handSVGParts } from "./hand.mjs";
import { markingsFor, markingSVG } from "./marking.mjs";

const HME_CLI = fileURLToPath(new URL("../cli/hme.mjs", import.meta.url));
const r1 = (n) => Math.round(n * 10) / 10;

const META_W = 1920;
const META_H = 1080;
const ROOM_PALETTE = Object.freeze({
  wall: "#f7e8d0",
  floor: "#d9b48f",
  wood: "#b08954",
  sky: "#7ec8f7",
  ink: "#2b2b2b",
  cream: "#fff3d6",
  milo: "#f48f34",
  backpack: "#e4572e",
  mouth: "#7a2e2e",
});

function rotateAbout(cx, cy, deg, inner) {
  if (!deg) return inner;
  return `<g transform="translate(${r1(cx)} ${r1(cy)}) rotate(${r1(deg)}) translate(${r1(-cx)} ${r1(-cy)})">\n${inner}\n</g>`;
}

function strokeAttrs(plan, fill) {
  // The outline sits OUTSIDE the fill path, not centred on it: the
  // stroke is twice the outline width and painted under the fill, so
  // the fill covers the inner half and the visible outline is the
  // outer half. A centred stroke would eat half its width from the
  // fill on each side, so the head would read 9 px narrower than
  // the spec (M4 217 fill, M5 235 with outline: 217 plus 9 each
  // side). The face marks keep their own fixed stroke widths.
  return `fill="${fill}" stroke="${plan.palette.outline}" stroke-width="${plan.outline * 2}" stroke-linejoin="round" paint-order="stroke"`;
}

// Draw one posed Milo. posed is a rig() result, faceResult is a
// face() result. opts: { viewBox, tailSpine, props }.
export function renderCharacter(plan, posed, faceResult, opts = {}) {
  const pal = plan.palette;
  const U = plan.U;
  const layers = [];
  const parts = [];

  // Ground line first, before the feet (M87-M89).
  const gx0 = LAYOUT.groundLine.x0 * U;
  parts.push(`<rect x="${r1(gx0)}" y="${r1(-plan.groundThick / 2)}" width="${r1(plan.groundLen)}" height="${r1(plan.groundThick)}" fill="${pal.ground}"/>`);
  layers.push({ part: "groundLine", kind: "groundLine", x0: r1(LAYOUT.groundLine.x0 * U), x1: r1(LAYOUT.groundLine.x1 * U), y: 0, thick: plan.groundThick });

  // Tail, behind the trunk. Tip rises with the rig tail control.
  const tailSpec = opts.tailSpine ?? defaultTailSpine(plan);
  const spine = tailSpec.spine.map(([x, y], i) => (i === tailSpec.spine.length - 1 ? [x, y - (posed.tailTipLift ?? 0)] : [x, y]));
  const tail = tailPath(plan, spine, tailSpec.widths);
  parts.push(`<path d="${tail.d}" ${strokeAttrs(plan, pal.orange)}/>`);
  layers.push({ part: "tail", kind: "tail", tip: spine[spine.length - 1], base: spine[0], length: plan.tailLen, spine });

  // Legs and feet, before the trunk, so the trunk fill covers the
  // leg tops at the hip join (M73).
  const legLayers = [];
  for (const side of ["left", "right"]) {
    const leg = posed.legs[side];
    const legShape = legPath([leg.hip.x, leg.hip.y], [leg.knee.x, leg.knee.y], [leg.ankle.x, leg.ankle.y], leg.footBottomY, plan.limbW, plan.footW, {
      footPitchDeg: leg.footPitchDeg ?? 0,
      planted: leg.planted,
    });
    parts.push(`<path d="${legShape.d}" ${strokeAttrs(plan, pal.orange)}/>`);
    legLayers.push({
      side, hip: leg.hip, knee: leg.knee, ankle: leg.ankle, footBottomY: leg.footBottomY, folded: leg.folded ?? 0,
      planted: leg.planted, footPitchDeg: leg.footPitchDeg ?? 0,
      widths: legShape.widths, footPolygon: legShape.footPolygon, sole: legShape.sole, toe: legShape.toe, footDirDeg: legShape.footDirDeg,
    });
  }
  layers.push({ part: "legs", kind: "legs", legs: legLayers });

  // Trunk, with lean and squash about its centre. The belly rides
  // inside the trunk group, so it leans and squashes with the trunk.
  const trunkShape = trunkPath(plan, posed.params.bodyTurn);
  const bellyShape = bellyPath(plan, posed.params.bodyTurn);
  const trunkInner =
    `<path d="${trunkShape.d}" ${strokeAttrs(plan, pal.orange)}/>\n` +
    `<path d="${bellyShape.d}" fill="${pal.cream}"/>`;
  const trunkGroup =
    `<g transform="translate(${r1(posed.trunk.cx)} ${r1(posed.trunk.cy)}) rotate(${r1(posed.trunk.rotation)}) scale(${posed.trunk.scaleX} ${posed.trunk.scaleY}) translate(${r1(-posed.trunk.cx)} ${r1(-posed.trunk.cy)})">\n${trunkInner}\n</g>`;
  // The trunk and belly shapes are built at the rest drawn centre;
  // the rig trunk centre moves with the fold drop, so shift the group.
  const trunkDy = posed.trunk.cy - (LAYOUT.trunk.cy - 0.0625) * U;
  parts.push(trunkDy ? `<g transform="translate(0 ${r1(trunkDy)})">\n${trunkGroup}\n</g>` : trunkGroup);
  layers.push({ part: "trunk", kind: "trunk", cx: posed.trunk.cx, cy: posed.trunk.cy, w: trunkShape.w, h: trunkShape.h, visibleH: trunkShape.visibleH, foreshorten: trunkShape.foreshorten });
  layers.push({ part: "belly", kind: "belly", cx: bellyShape.cx, cy: bellyShape.cy, w: bellyShape.w, h: bellyShape.h, noStroke: true });

  // Arms, after the trunk. The shoulder sits above the trunk top,
  // so the arm top is visible silhouette, correctly stroked. Each
  // arm is one tube through shoulder, elbow, and hand, so the elbow
  // bend shows no internal line.
  const armLayers = [];
  for (const side of ["left", "right"]) {
    const arm = posed.arms[side];
    // Limb rework taper (refs/limbs R-L5): the tube widths fall
    // from the upper arm at the shoulder, through the elbow, to
    // the forearm end at the hand, so the forearm segment
    // renders at most 0.85 of the upper arm width.
    const armWidths = [plan.limbW, r1(plan.limbW * 0.9), r1(plan.limbW * 0.78)];
    const d = tubePath(
      [
        [arm.shoulder.x, arm.shoulder.y],
        [arm.elbow.x, arm.elbow.y],
        [arm.hand.x, arm.hand.y],
      ],
      armWidths,
    );
    parts.push(`<path d="${d}" ${strokeAttrs(plan, pal.orange)}/>`);
    // Paws by default (Owner Correction 4): the DV-2 plain paw
    // sits at every hand point, in every pose, drawn after the
    // arm so the tube end tucks under the paw. The paw carries
    // its toe bumps; the seams between the bumps are drawn as
    // toe lines (data-toe-line) from the paw centre toward each
    // gap between neighbouring bumps, the line form of the toe
    // separation the bumps themselves show in the grip proof.
    // Grip scenes are separate code (gripScene) and keep their
    // own grip hand behaviour; they do not come through here.
    const pawAngleDeg = r1((Math.atan2(arm.hand.y - arm.elbow.y, arm.hand.x - arm.elbow.x) * 180) / Math.PI);
    const paw = handAt(plan, arm.hand, { angleDeg: pawAngleDeg, side });
    const pawParts = handSVGParts(paw, pal);
    const toeLines = [];
    for (let i = 0; i + 1 < paw.bumps.length; i++) {
      const a = paw.bumps[i];
      const b = paw.bumps[i + 1];
      const mx = r1((a.x + b.x) / 2);
      const my = r1((a.y + b.y) / 2);
      const dx = mx - paw.centre.x;
      const dy = my - paw.centre.y;
      const dl = Math.hypot(dx, dy) || 1;
      toeLines.push(
        `<line data-toe-line="${side}" x1="${r1(paw.centre.x + (dx / dl) * paw.w * 0.18)}" y1="${r1(paw.centre.y + (dy / dl) * paw.w * 0.18)}" x2="${mx}" y2="${my}" stroke="${pal.outline}" stroke-width="2"/>`,
      );
    }
    const pawGroup =
      `<g data-paw="${side}">\n` +
      [pawParts.wristPart, pawParts.outline, pawParts.farParts, pawParts.nearParts].filter(Boolean).join("\n") +
      (toeLines.length ? `\n${toeLines.join("\n")}` : "") +
      `\n</g>`;
    parts.push(pawGroup);
    armLayers.push({
      side, shoulder: arm.shoulder, elbow: arm.elbow, hand: arm.hand, length: arm.length,
      widths: armWidths, paw: { centre: paw.centre, w: paw.w, bumps: paw.bumps.length, toeLines: toeLines.length, angleDeg: pawAngleDeg },
    });
  }
  layers.push({ part: "arms", kind: "arms", arms: armLayers });

  // Head group: ears before the head, so the head fill covers the
  // ear bases and no line sits where an ear meets the head (M73).
  // The head shapes are built at the rest head centre; shift them to
  // the rig head centre, then rotate about it by the head tilt.
  const restHeadCx = LAYOUT.head.cx * U;
  const restHeadCy = LAYOUT.head.cy * U;
  const headDx = posed.head.cx - restHeadCx;
  const headDy = posed.head.cy - restHeadCy;
  const headShapes = headPath(plan, posed.head.turn);
  const earShapes = earPaths(plan, posed.head.turn);
  const headInner = [
    ...earShapes.map((e) => `<path data-ear="${e.kind}" d="${e.d}" ${strokeAttrs(plan, pal.orange)}/>`,
    ),
    ...headShapes.map((s) => `<path d="${s.d}" ${strokeAttrs(plan, pal.orange)}/>`,
    ),
  ].join("\n");
  const headGroup = rotateAbout(
    posed.head.cx,
    posed.head.cy,
    posed.head.rotation,
    `<g transform="translate(${r1(headDx)} ${r1(headDy)})">\n${headInner}\n</g>`,
  );
  parts.push(headGroup);
  layers.push({ part: "head", kind: "head", cx: posed.head.cx, cy: posed.head.cy, w: posed.head.w, h: posed.head.h, view: posed.head.view, turn: posed.head.turn, rotation: posed.head.rotation });

  // Join patch: one orange shape with no stroke over the head-trunk
  // overlap, erasing the head bottom arc and the trunk top arc where
  // they cross inside both shapes. It is narrow (0.17 of head width
  // each side of the head centre) so it stays inside both shapes at
  // the band height, and it is drawn before the belly so the belly
  // cream redraws over it.
  const trunkTopY = posed.trunk.cy - trunkShape.h / 2;
  const headBottomY = posed.head.cy + posed.head.h / 2;
  const patchX0 = posed.head.cx - posed.head.w * 0.17;
  const patchX1 = posed.head.cx + posed.head.w * 0.17;
  const patchY0 = Math.min(trunkTopY, headBottomY) - 2;
  const patchY1 = Math.max(trunkTopY, headBottomY) + 2;
  parts.push(
    `<rect x="${r1(patchX0)}" y="${r1(patchY0)}" width="${r1(patchX1 - patchX0)}" height="${r1(patchY1 - patchY0)}" fill="${pal.orange}"/>`,
  );
  layers.push({ part: "joinPatch", kind: "joinPatch", x0: r1(patchX0), x1: r1(patchX1), y0: r1(patchY0), y1: r1(patchY1) });

  // Face marks and whiskers, on the head, rotating with it.
  if (faceResult) {
    const faceInner = faceSVG(faceResult.marks, pal);
    parts.push(rotateAbout(posed.head.cx, posed.head.cy, posed.head.rotation, faceInner));
    layers.push({ part: "face", kind: "face", count: faceResult.count, view: faceResult.view, expression: faceResult.expression });
  }

  // Markings (DV-4): defined in part-local coordinates in the
  // character file, mapped through the parts' own transforms by
  // the marking layer, drawn on top of the parts they sit on.
  // opts.markings is the spec; the descriptors are computed here
  // so the render and the checker grade the same geometry.
  if (opts.markings) {
    const markings = markingsFor(plan, posed, opts.markings);
    parts.push(markingSVG(markings, pal));
    layers.push({ part: "markings", kind: "markings", count: markings.length, markings });
  }

  // Props, drawn at their placed depth through the same rules.
  for (const prop of opts.props ?? []) {
    const shape = propPath(prop.kind, plan, prop);
    const fill = prop.kind === "backpack" ? pal.backpack : pal.orange;
    parts.push(`<g transform="translate(${r1(prop.x ?? 0)} ${r1(prop.y ?? 0)})"><path d="${shape.d}" ${strokeAttrs(plan, fill)}/></g>`);
    layers.push({ part: "prop", kind: prop.kind, cx: prop.cx ?? 0, cy: prop.cy ?? 0 });
  }

  // Bounding box, from the layer geometry, for the viewBox.
  const xs = [LAYOUT.groundLine.x0 * U, LAYOUT.groundLine.x1 * U, spine[spine.length - 1][0] - 12];
  const ys = [restHeadCy - plan.headH / 2 - 0.42 * U, 6];
  for (const leg of legLayers) {
    xs.push(leg.ankle.x - plan.footW / 2, leg.ankle.x + plan.footW / 2);
    ys.push(leg.footBottomY);
  }
  for (const arm of armLayers) {
    const pawHalf = (arm.paw?.w ?? plan.limbW) / 2;
    xs.push(arm.hand.x - pawHalf, arm.hand.x + pawHalf);
    ys.push(arm.hand.y - pawHalf, arm.hand.y + pawHalf);
  }
  xs.push(posed.head.cx - posed.head.w / 2 - 4, posed.head.cx + posed.head.w / 2 + 4);
  // The posed head top needs the same 0.42U margin the rest head gets,
  // not 4 px: the ear tips sit ~0.23U above the head top (M16-M18), and
  // a raised head (hop stretch) lifts them past a 4 px margin, so the
  // viewBox cut them off at the node top and the frame clipped the ears
  // mid-hop. The margin matches the rest-head term above, so standing
  // poses keep the exact bbox they had.
  ys.push(posed.head.cy - posed.head.h / 2 - 0.42 * U);
  const bbox = {
    x: Math.floor(Math.min(...xs)) - 4,
    y: Math.floor(Math.min(...ys)) - 4,
    w: Math.ceil(Math.max(...xs) - Math.min(...xs)) + 8,
    h: Math.ceil(Math.max(...ys) - Math.min(...ys)) + 8,
  };
  const viewBox = opts.viewBox ?? `${bbox.x} ${bbox.y} ${bbox.w} ${bbox.h}`;
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}" width="${bbox.w}" height="${bbox.h}">\n` +
    `<g stroke-linejoin="round" stroke-linecap="round">\n${parts.join("\n")}\n</g>\n</svg>\n`;
  return { svg, layers, bbox, viewBox, groundY: 0, outline: plan.outline, faceMarks: faceResult?.marks ?? [], rigParams: posed.params ?? null };
}

// ---- Moves: engine timeline tracks for one beat. ----
// Volume is preserved at every squash and stretch key: scaleX is
// always 1 over scaleY. The anchor is the feet point. These are the
// same four moves the earlier kit proved, re-expressed here so the
// engine owns them.

const r3 = (n) => Math.round(n * 1000) / 1000;

function checkVolume(scaleX, scaleY, where) {
  const product = scaleX * scaleY;
  if (product < 0.98 || product > 1.02) {
    throw new Error(`VOLUME: scaleX ${scaleX} times scaleY ${scaleY} is ${r3(product)} at ${where}, outside 0.98-1.02`);
  }
  return r3(product);
}
const matchX = (scaleY) => r3(1 / scaleY);

function hopMove(track) {
  const f0 = track.startFrame ?? 0;
  const height = track.height ?? 170;
  // landY: how far below the takeoff the landing sits, in meta px.
  // 0 is a flat hop. 252 is the bed-to-floor drop (mattress top y 693
  // to floor y 945). The apex sits `height` above the straight chord
  // from takeoff to landing, so for a flat hop the apex is -height
  // (unchanged), and for the bed hop it is landY / 2 - height.
  const landY = track.landY ?? 0;
  const apexY = r3(landY / 2 - height);
  const frames = track.frames ?? 12;
  const dx = track.dx ?? 0;
  const squashY = track.squashY ?? 0.8;
  const stretchY = track.stretchY ?? 1.15;
  const anticY = 0.9;
  const volume = {};
  volume.anticipation = checkVolume(matchX(anticY), anticY, "hop anticipation");
  volume.apex = checkVolume(matchX(stretchY), stretchY, "hop apex");
  volume.land = checkVolume(matchX(squashY), squashY, "hop landing");
  volume.settle = checkVolume(1, 1, "hop settle");
  const apexF = f0 + 2 + Math.round(frames / 2);
  const landF = f0 + 2 + frames;
  const settleF = landF + 3;
  const tracks = [
    { node: track.node, prop: "transform.y", keys: [{ f: f0, v: 0 }, { f: f0 + 2, v: 8, ease: "easeInQuad" }, { f: apexF, v: apexY, ease: "easeOutCubic" }, { f: landF, v: landY, ease: "easeInQuad" }, { f: settleF, v: landY }] },
    { node: track.node, prop: "transform.scaleY", keys: [{ f: f0, v: 1 }, { f: f0 + 2, v: anticY, ease: "easeInQuad" }, { f: apexF, v: stretchY, ease: "easeOutCubic" }, { f: landF, v: squashY, ease: "easeInQuad" }, { f: settleF, v: 1, ease: "easeOutBack" }] },
    { node: track.node, prop: "transform.scaleX", keys: [{ f: f0, v: 1 }, { f: f0 + 2, v: matchX(anticY), ease: "easeInQuad" }, { f: apexF, v: matchX(stretchY), ease: "easeOutCubic" }, { f: landF, v: matchX(squashY), ease: "easeInQuad" }, { f: settleF, v: 1, ease: "easeOutBack" }] },
  ];
  if (dx !== 0) {
    tracks.push({ node: track.node, prop: "transform.x", keys: [{ f: f0, v: 0 }, { f: landF, v: dx }, { f: settleF, v: dx }] });
  }
  return { tracks, volume, anchor: { x: 200, y: 480 }, note: "Anticipation dip frames 0-2, apex stretch, landing squash, easeOutBack settle. landY drops the landing below the takeoff (bed to floor); the apex sits height above the takeoff-landing chord." };
}

function walkMove(track) {
  const f0 = track.startFrame ?? 0;
  const frames = track.frames ?? 12;
  const dx = track.dx ?? 60;
  const bob = track.bob ?? 6;
  const liftY = 1.02;
  const volume = {};
  volume.mid = checkVolume(matchX(liftY), liftY, "walkCycle mid-step");
  volume.end = checkVolume(1, 1, "walkCycle end");
  const midF = f0 + Math.round(frames / 2);
  const endF = f0 + frames;
  return {
    tracks: [
      { node: track.node, prop: "transform.x", keys: [{ f: f0, v: 0 }, { f: endF, v: dx }] },
      { node: track.node, prop: "transform.y", keys: [{ f: f0, v: 0 }, { f: midF, v: -bob, ease: "easeInOutQuad" }, { f: endF, v: 0, ease: "easeInOutQuad" }] },
      { node: track.node, prop: "transform.scaleY", keys: [{ f: f0, v: 1 }, { f: midF, v: liftY, ease: "easeInOutQuad" }, { f: endF, v: 1, ease: "easeInOutQuad" }] },
      { node: track.node, prop: "transform.scaleX", keys: [{ f: f0, v: 1 }, { f: midF, v: matchX(liftY), ease: "easeInOutQuad" }, { f: endF, v: 1, ease: "easeInOutQuad" }] },
    ],
    volume,
    anchor: { x: 200, y: 480 },
    note: "X is linear, y bobs eased, one step per cycle.",
  };
}

function blinkMove(track) {
  const f0 = track.startFrame ?? 0;
  const frames = track.frames ?? 6;
  if (!track.openPose || !track.closedPose) throw new Error("BLINK: blink needs openPose and closedPose src paths");
  return {
    tracks: [{ node: track.node, prop: "props.src", keys: [{ f: f0, v: track.openPose }, { f: f0 + 2, v: track.closedPose }, { f: f0 + frames - 2, v: track.openPose }] }],
    volume: {},
    anchor: { x: 200, y: 480 },
    note: "Blink swaps to the closed-eye pose for the middle frames.",
  };
}

function settleMove(track) {
  const f0 = track.startFrame ?? 0;
  const frames = track.frames ?? 6;
  const squashY = track.squashY ?? 0.8;
  const volume = {};
  volume.start = checkVolume(matchX(squashY), squashY, "settle start");
  volume.end = checkVolume(1, 1, "settle end");
  const endF = f0 + frames;
  return {
    tracks: [
      { node: track.node, prop: "transform.scaleY", keys: [{ f: f0, v: squashY }, { f: endF, v: 1, ease: "easeOutBack" }] },
      { node: track.node, prop: "transform.scaleX", keys: [{ f: f0, v: matchX(squashY) }, { f: endF, v: 1, ease: "easeOutBack" }] },
      { node: track.node, prop: "transform.y", keys: [{ f: f0, v: 0 }, { f: endF, v: 0, ease: "easeOutBack" }] },
    ],
    volume,
    anchor: { x: 200, y: 480 },
    note: "Settle overshoots with easeOutBack, then rests at 1.",
  };
}

export function move(track = {}) {
  if (!track.move) throw new Error('RENDER: track needs a move: "hop", "walkCycle", "blink", or "settle"');
  if (!track.node) throw new Error("RENDER: track needs a node id");
  let out;
  if (track.move === "hop") out = hopMove(track);
  else if (track.move === "walkCycle") out = walkMove(track);
  else if (track.move === "blink") out = blinkMove(track);
  else if (track.move === "settle") out = settleMove(track);
  else throw new Error(`RENDER: unknown move "${track.move}"; known moves: hop, walkCycle, blink, settle`);
  return { node: track.node, move: track.move, ...out };
}

// ---- Scene: place posed characters and props, return engine JSON. ----

function roomNodes(width, height, floorY) {
  return [
    { id: "wall", type: "shape", parent: null, z: 0, box: { x: 0, y: 0, w: width, h: height }, props: { kind: "rect", fill: "wall" } },
    { id: "floor", type: "shape", parent: null, z: 1, box: { x: 0, y: floorY, w: width, h: height - floorY }, props: { kind: "rect", fill: "floor" } },
    { id: "floor-line", type: "shape", parent: null, z: 2, box: { x: 0, y: floorY - 7, w: width, h: 13 }, props: { kind: "rect", fill: "ink" } },
    { id: "window", type: "shape", parent: null, z: 1, box: { x: 1395, y: 135, w: 382, h: 337 }, props: { kind: "rect", fill: "sky", stroke: { color: "ink", width: 6 } } },
    { id: "window-bar-v", type: "shape", parent: null, z: 2, box: { x: 1575, y: 135, w: 22, h: 337 }, props: { kind: "rect", fill: "wood" } },
    { id: "window-bar-h", type: "shape", parent: null, z: 2, box: { x: 1395, y: 292, w: 382, h: 22 }, props: { kind: "rect", fill: "wood" } },
    { id: "bed-frame", type: "shape", parent: null, z: 1, box: { x: 90, y: 742, w: 495, h: 203 }, props: { kind: "rect", fill: "wood", stroke: { color: "ink", width: 6 } } },
    { id: "bed-mattress", type: "shape", parent: null, z: 2, box: { x: 90, y: 693, w: 495, h: 58 }, props: { kind: "rect", fill: "#ffffff", stroke: { color: "ink", width: 6 } } },
    { id: "bed-blanket", type: "shape", parent: null, z: 2, box: { x: 90, y: 742, w: 292, h: 203 }, props: { kind: "rect", fill: "#4a90d9", stroke: { color: "ink", width: 6 } } },
    // Alarm clock (part.mjs propPath "alarmClock": r 0.28U, 100 meta px
    // across at node scale): on the mattress at the bed's far end, so
    // it sits on the mattress top (y 693). It draws above the bed but
    // below Milo in z, so his legs pass in front of it when he hops
    // past, and it stays visible beside him while he sleeps.
    // Hands at ~7 o'clock.
    { id: "alarm-clock", type: "shape", parent: null, z: 3, box: { x: 480, y: 593, w: 100, h: 100 }, props: { kind: "ellipse", fill: "cream", stroke: { color: "ink", width: 6 } } },
    { id: "alarm-hand-v", type: "shape", parent: null, z: 4, box: { x: 527, y: 618, w: 6, h: 25 }, props: { kind: "rect", fill: "ink" } },
    { id: "alarm-hand-h", type: "shape", parent: null, z: 4, box: { x: 530, y: 640, w: 25, h: 6 }, props: { kind: "rect", fill: "ink" } },
    // Backpack (smart-primitives/hop.json interaction box): on the
    // floor at the walk's end, behind Milo in z so he stands in front
    // of it when he grabs it. Rounded rect, cream pocket, ink handle.
    { id: "backpack", type: "shape", parent: null, z: 5, box: { x: 1180, y: 800, w: 150, h: 145 }, props: { kind: "rect", fill: "backpack", radius: 18, stroke: { color: "ink", width: 6 } } },
    { id: "backpack-pocket", type: "shape", parent: null, z: 6, box: { x: 1210, y: 860, w: 90, h: 60 }, props: { kind: "rect", fill: "cream", radius: 10 } },
    { id: "backpack-handle", type: "shape", parent: null, z: 6, box: { x: 1235, y: 786, w: 40, h: 16 }, props: { kind: "rect", fill: "ink", radius: 6 } },
  ];
}

// Build an engine scene from beats. Each beat names a rig preset and
// its frames. The pose SVG for the beat comes from renderCharacter.
// One image node per beat, with a visibility window. Moves add
// timeline tracks on the node. The frames record names the rig
// parameters per frame, so the render is reproducible from the record.
// A beat may carry yOffset (meta px, negative lifts it off the floor:
// -252 stands Milo on the mattress top), and a hop move may carry
// landY (how far below the takeoff the landing sits: +252 lands a
// bed hop on the floor in the same beat).
export function renderScene(spec = {}) {
  const outWidth = spec.width ?? 854;
  const outHeight = spec.height ?? 480;
  if (outWidth !== 854 || outHeight !== 480) {
    throw new Error(`SCENE_SIZE: output must be exactly 854 by 480, got ${outWidth} by ${outHeight}`);
  }
  const fps = spec.fps ?? 24;
  const seed = spec.seed ?? 1337;
  const floorY = spec.room?.floorY ?? 945;
  const beats = spec.beats ?? [];
  if (beats.length === 0) throw new Error("SCENE_BEATS: renderScene needs at least one beat");
  if (!spec.buildPose) throw new Error("SCENE_BEATS: renderScene needs a buildPose(beat) function returning { svg, rigParams }");
  const duration = Math.max(...beats.map((b) => b.startFrame + b.durationFrames));
  // Milo node size: the character is 384 by 480 in U 128 space.
  // Scale so the figure height maps to 675 meta px, as in the pilot.
  const nodeScale = 675 / 480;
  const nodeW = Math.round(384 * nodeScale);
  const nodeH = Math.round(480 * nodeScale);
  const nodeY = floorY - nodeH;
  const centerX = Math.round((META_W - nodeW) / 2);

  const nodes = roomNodes(META_W, META_H, floorY);
  const timeline = [];
  const events = [];
  const poseSvgs = [];
  const beatNodes = [];

  for (const beat of beats) {
    if (!beat.name || !beat.pose) {
      throw new Error(`SCENE_BEATS: each beat needs a name and a pose, got ${JSON.stringify(beat)}`);
    }
    const nodeId = `milo-${beat.name}`;
    const built = spec.buildPose(beat);
    const src = `${spec.poseDir ?? "poses"}/${beat.pose.replace(/[^a-z0-9]+/gi, "-")}.svg`;
    poseSvgs.push({ src, svg: built.svg, pose: beat.pose, beat: beat.name, rigParams: built.rigParams ?? null });
    const x = beat.x ?? centerX;
    // yOffset lifts a beat above the floor (negative) or drops it below
    // (positive), in meta px. -252 puts Milo's feet on the mattress top
    // (y 693) instead of the floor (y 945): the bed-to-floor drop.
    // A hop beat pairs a -252 start with a hop landY of +252, so one
    // hop move lands Milo on the floor.
    if (beat.yOffset !== undefined && typeof beat.yOffset !== "number") {
      throw new Error(`SCENE_BEATS: beat "${beat.name}" yOffset must be a number, got ${JSON.stringify(beat.yOffset)}`);
    }
    const beatNodeY = nodeY + (beat.yOffset ?? 0);
    const anchorX = Math.round((200 / 400) * nodeW);
    const anchorY = Math.round((480 / 480) * nodeH);
    nodes.push({
      id: nodeId,
      type: "image",
      parent: null,
      z: 10,
      box: { x, y: beatNodeY, w: nodeW, h: nodeH },
      props: { fit: "contain", src },
      transform: { anchorX, anchorY },
      visible: { in: beat.startFrame, out: beat.startFrame + beat.durationFrames },
    });
    beatNodes.push({ nodeId, beat, x, y: beatNodeY, anchorX, anchorY });
    if (beat.move) {
      const moved = move({ move: beat.move, node: nodeId, startFrame: beat.startFrame, ...(beat.moveParams ?? {}) });
      // A move must fit inside its beat: a key past the beat end would
      // make an invalid scene, so the caller sizes the beat wrong.
      for (const t of moved.tracks) {
        for (const k of t.keys) {
          if (k.f >= beat.startFrame + beat.durationFrames) {
            throw new Error(
              `SCENE_MOVE: move "${beat.move}" in beat "${beat.name}" ends at frame ${k.f}, past beat end frame ${beat.startFrame + beat.durationFrames}; lengthen the beat`
            );
          }
        }
      }
      timeline.push(...moved.tracks);
    }
    // One-key props.src track holding the node's own static src, so
    // the compiled data URI stays in place (U3 engine fix).
    timeline.push({ node: nodeId, prop: "props.src", keys: [{ f: beat.startFrame, v: src }] });
    events.push({ id: beat.name, f: beat.startFrame, note: `Beat ${beat.name}: pose ${beat.pose}.` });
  }

  const scene = {
    schema: "hme.scene/1.0",
    meta: {
      id: spec.id ?? "milo-scene",
      fps,
      width: META_W,
      height: META_H,
      duration,
      seed,
      register: "light",
      notes: spec.notes ?? "Built by the six Milo tools, no hand-written scene JSON.",
    },
    fonts: [],
    palette: { ...ROOM_PALETTE },
    nodes,
    timeline,
    events,
  };

  // Frames record, per frame, with the rig parameters for that frame.
  const frames = [];
  for (let f = 0; f < duration; f++) {
    const sampled = sampleScene(scene, f);
    const active = beatNodes.find((bn) => f >= bn.beat.startFrame && f < bn.beat.startFrame + bn.beat.durationFrames);
    let entry = { frame: f, beat: active?.beat.name ?? null, pose: active?.beat.pose ?? null, yOffset: active ? (active.beat.yOffset ?? 0) : null, params: null, transform: null };
    if (active) {
      const s = sampled[active.nodeId];
      const tx = s["transform.x"] ?? 0;
      const ty = s["transform.y"] ?? 0;
      const sx = s["transform.scaleX"] ?? 1;
      const sy = s["transform.scaleY"] ?? 1;
      const rot = s["transform.rotation"] ?? 0;
      const op = s["transform.opacity"] ?? 1;
      entry.transform = { x: tx, y: ty, scaleX: sx, scaleY: sy, rotation: rot, opacity: op };
      entry.params = poseSvgs.find((p) => p.beat === active.beat.name)?.rigParams ?? null;
      const vx = active.x + tx + active.anchorX * (1 - sx);
      const vy = active.y + ty + active.anchorY * (1 - sy);
      const vw = nodeW * sx;
      const vh = nodeH * sy;
      if (vx < 0 || vy < 0 || vx + vw > META_W || vy + vh > META_H) {
        throw new Error(
          `HEAD_FRAME: beat "${active.beat.name}" frame ${f} character box (${Math.round(vx)}, ${Math.round(vy)}, ${Math.round(vw)}x${Math.round(vh)}) leaves the ${META_W} by ${META_H} frame`,
        );
      }
      entry.box = { x: Math.round(vx), y: Math.round(vy), w: Math.round(vw), h: Math.round(vh) };
      entry.src = sampled[active.nodeId]["props.src"];
    }
    frames.push(entry);
  }

  let validation = { ran: false, verdict: "skipped" };
  if (spec.validate !== false) {
    const tmpPath = spec.tmpPath ?? join(tmpdir(), `hme-scene-validate-${seed}.json`);
    writeFileSync(tmpPath, JSON.stringify(scene, null, 2) + "\n");
    try {
      const out = execFileSync(process.execPath, [HME_CLI, "validate", tmpPath], { encoding: "utf8" });
      validation = { ran: true, verdict: "PASS", tmpPath, output: out.trim().slice(0, 500) };
    } catch (err) {
      const text = (err.stdout ?? "") + (err.stderr ?? "") + err.message;
      throw new Error(`SCENE_VALIDATE: hme validate failed on the built scene: ${text.trim().slice(0, 800)}`);
    }
  }

  return { scene, frames, validation, poseSvgs, floorY, duration, outputWidth: 854, outputHeight: 480, beats: beats.map((b) => b.name) };
}
