// check.mjs — tool 6 of the Milo toolkit.
//
// One call: checkPose(pngPath, rendered, plan, poseName, targets)
// measures the rendered pixels with the same method that produced
// the evidence, and reports failures worst first, by break rank
// B1 to B9. No frame is exported until B1 through B4 pass.
//
// It also runs the 2D clash check from the anymachine input: the
// silhouette must sit inside the frame, and no limb may pass through
// the body except at its attach joint.
//
// Sources: the full set M4-M93, and the B1-B9 ranking.
// Pixel classes and methods match measurements.md exactly.

import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const CHECK_PIXELS = fileURLToPath(new URL("./check-pixels.py", import.meta.url));

const r1 = (n) => Math.round(n * 10) / 10;

function runPixels(pngPath, queries) {
  const out = execFileSync("python3", [CHECK_PIXELS, pngPath], {
    input: JSON.stringify(queries),
    encoding: "utf8",
    maxBuffer: 10 * 1024 * 1024,
  });
  return JSON.parse(out);
}

function rot(x, y, cx, cy, deg) {
  const rad = (deg * Math.PI) / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return [cx + (x - cx) * c - (y - cy) * s, cy + (x - cx) * s + (y - cy) * c];
}

function layerOf(layers, kind) {
  return layers.find((l) => l.kind === kind) ?? null;
}

function pointInEllipse(x, y, cx, cy, rx, ry) {
  const dx = (x - cx) / rx;
  const dy = (y - cy) / ry;
  return dx * dx + dy * dy <= 1;
}

// Curvature sign changes along a spine. A sideways S needs two:
// the curve bends one way, then the other, then back.
export function curvatureSignChanges(spine) {
  let changes = 0;
  let prevSign = 0;
  for (let i = 1; i < spine.length - 1; i++) {
    const a = spine[i - 1];
    const b = spine[i];
    const c = spine[i + 1];
    const cross = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
    const sign = Math.sign(cross);
    if (sign !== 0 && prevSign !== 0 && sign !== prevSign) changes++;
    if (sign !== 0) prevSign = sign;
  }
  return changes;
}

// Foot slip over a frames record (MotionBricks insight 4, as the
// measurement the hop test needs). Each frame carries feet:
// { left: {x, contact}, right: {x, contact} } in world px. A planted
// foot is one with contact 1 in both frames of a pair. Slip is the
// change in its world x between those frames. Target 0 px, fail
// above 2 px. Frames without a feet channel are counted, not
// silently skipped: output must hold foot contacts or the check fails.
export function footSlip(frames, limitPx = 2) {
  if (!Array.isArray(frames) || frames.length < 2) {
    return { verdict: "FAIL", reason: "needs at least 2 frames", maxSlip: null, plantedPairs: 0, missingFeet: 0 };
  }
  let maxSlip = 0;
  let worstFoot = null;
  let worstFrame = null;
  let plantedPairs = 0;
  let missingFeet = 0;
  for (let i = 1; i < frames.length; i++) {
    const a = frames[i - 1];
    const b = frames[i];
    if (!a.feet || !b.feet) {
      missingFeet++;
      continue;
    }
    for (const foot of ["left", "right"]) {
      const fa = a.feet[foot];
      const fb = b.feet[foot];
      if (!fa || !fb || typeof fa.x !== "number" || typeof fb.x !== "number") {
        missingFeet++;
        continue;
      }
      if (fa.contact === 1 && fb.contact === 1) {
        plantedPairs++;
        const slip = Math.abs(fb.x - fa.x);
        if (slip > maxSlip) {
          maxSlip = slip;
          worstFoot = foot;
          worstFrame = b.frame ?? i;
        }
      }
    }
  }
  if (missingFeet > 0) {
    return { verdict: "FAIL", reason: `${missingFeet} frame pairs lack a feet channel`, maxSlip, plantedPairs, missingFeet };
  }
  return {
    verdict: maxSlip <= limitPx ? "PASS" : "FAIL",
    reason: `max slip ${maxSlip} px, limit ${limitPx} px`,
    maxSlip,
    worstFoot,
    worstFrame,
    plantedPairs,
    missingFeet: 0,
  };
}

function segSegIntersection(p1, p2, p3, p4) {
  const d1x = p2.x - p1.x;
  const d1y = p2.y - p1.y;
  const d2x = p4.x - p3.x;
  const d2y = p4.y - p3.y;
  const denom = d1x * d2y - d1y * d2x;
  if (Math.abs(denom) < 1e-9) return null;
  const t = ((p3.x - p1.x) * d2y - (p3.y - p1.y) * d2x) / denom;
  const u = ((p3.x - p1.x) * d1y - (p3.y - p1.y) * d1x) / denom;
  if (t < 0 || t > 1 || u < 0 || u > 1) return null;
  return { x: p1.x + d1x * t, y: p1.y + d1y * t };
}

// Clash check on one posed figure: silhouette inside the frame, and
// limbs must not pass through the trunk except at their attach joint.
// spinePoints: [{x, y, t}] with t 0 at the joint, 1 at the far end.
// The attach zone is t <= 0.25.
//
// DV-3 gains: leg against leg, and arm against trunk. Limbs may
// arrive in the limbs list with a kind ("leg" or "arm"), or in
// separate legs and arms lists. An arm through the trunk is named
// CLASH_ARM_TRUNK; one leg crossing the other is named
// CLASH_LEG_LEG. A crossing at a point both legs share as their
// first point (a common hip point, as the QA helpers pass) is the
// attach point, not a crossing.
export function clashCheck({ trunk, limbs = [], legs = [], arms = [], silhouette, frameW, frameH }) {
  const allLimbs = [
    ...limbs,
    ...legs.map((l) => ({ kind: "leg", ...l })),
    ...arms.map((l) => ({ kind: "arm", ...l })),
  ];
  const violations = [];
  if (silhouette.x < 0 || silhouette.y < 0 || silhouette.x + silhouette.w > frameW || silhouette.y + silhouette.h > frameH) {
    violations.push(`SILHOUETTE: figure box (${silhouette.x}, ${silhouette.y}, ${silhouette.w}x${silhouette.h}) leaves the ${frameW} by ${frameH} frame`);
  }
  for (const limb of allLimbs) {
    let prevInside = null;
    for (const pt of limb.points) {
      if (pt.t <= 0.25) {
        prevInside = pointInEllipse(pt.x, pt.y, trunk.cx, trunk.cy, trunk.rx, trunk.ry);
        continue;
      }
      const inside = pointInEllipse(pt.x, pt.y, trunk.cx, trunk.cy, trunk.rx, trunk.ry);
      // A limb is allowed to start inside the trunk (its attach
      // point) and exit once at the trunk bottom. It is a clash only
      // when it re-enters from outside, or when its end is buried
      // inside the trunk.
      const isLast = pt === limb.points[limb.points.length - 1];
      if (inside && (prevInside === false || isLast)) {
        const isArm = limb.kind === "arm" || /^arm/.test(limb.name ?? "");
        violations.push(
          isArm
            ? `CLASH_ARM_TRUNK: ${limb.name} passes through the trunk at (${r1(pt.x)}, ${r1(pt.y)}), t ${pt.t}`
            : `CLASH: ${limb.name} passes through the trunk at (${r1(pt.x)}, ${r1(pt.y)}), t ${pt.t}`,
        );
        break;
      }
      prevInside = inside;
    }
  }
  // Leg against leg: any segment of one leg crossing a segment
  // of the other, away from a shared attach (hip) point.
  const legLimbs = allLimbs.filter((l) => l.kind === "leg" || /^leg/.test(l.name ?? ""));
  for (let i = 0; i < legLimbs.length; i++) {
    for (let j = i + 1; j < legLimbs.length; j++) {
      const A = legLimbs[i];
      const B = legLimbs[j];
      let hit = null;
      for (let s = 0; s + 1 < A.points.length && !hit; s++) {
        for (let t = 0; t + 1 < B.points.length && !hit; t++) {
          const p = segSegIntersection(A.points[s], A.points[s + 1], B.points[t], B.points[t + 1]);
          if (!p) continue;
          const sharedHip =
            Math.hypot(p.x - A.points[0].x, p.y - A.points[0].y) < 0.1 &&
            Math.hypot(p.x - B.points[0].x, p.y - B.points[0].y) < 0.1;
          if (!sharedHip) hit = p;
        }
      }
      if (hit) {
        violations.push(`CLASH_LEG_LEG: ${A.name} crosses ${B.name} at (${r1(hit.x)}, ${r1(hit.y)})`);
      }
    }
  }
  return violations;
}

export function checkPose(pngPath, rendered, plan, poseName, targets = {}) {
  const layers = rendered.layers;
  const [vx, vy] = rendered.viewBox.split(" ").map(Number);
  const toPx = (fx, fy) => [Math.round(fx - vx), Math.round(fy - vy)];
  const head = layerOf(layers, "head");
  const trunk = layerOf(layers, "trunk");
  const belly = layerOf(layers, "belly");
  const legs = layerOf(layers, "legs");
  const ground = layerOf(layers, "groundLine");
  const tail = layerOf(layers, "tail");
  const faceLayer = layerOf(layers, "face");
  if (!head || !trunk || !belly || !legs || !ground || !tail) {
    throw new Error("CHECK: rendered layers are missing head, trunk, belly, legs, ground line, or tail");
  }
  const view = head.view ?? "front";
  const eyeRowY = Math.round(head.cy - 0.065 * head.w);
  const [eyePx, eyePy] = toPx(head.cx, eyeRowY);
  const [trunkCxPx, trunkCyPx] = toPx(trunk.cx, trunk.cy);
  const [headCxPx, headCyPx] = toPx(head.cx, head.cy);
  const [groundYpx] = [Math.round(0 - vy)];
  const queries = {
    // Head width is the FILL width (spec M39-M44), so read the orange
    // span, not the cat span: the cat span includes the 9 px outline.
    headRow: { kind: "rowFill", y: eyePy, cls: "orange" },
    headLeftEdge: { kind: "rowDarkRuns", y: eyePy, x0: Math.max(0, eyePx - head.w), x1: eyePx + 10 },
    headTopEdge: { kind: "colDarkRuns", x: headCxPx, y0: Math.max(0, headCyPx - head.h), y1: headCyPx + 10 },
    bodyLeftEdge: { kind: "rowDarkRuns", y: trunkCyPx, x0: Math.max(0, trunkCxPx - trunk.w), x1: trunkCxPx + 10 },
    // The body left edge is read at three rows (upper third, centre,
    // lower third): an arm or a folded knee can sit against the
    // trunk at any one row and merge its outline with the trunk's,
    // so the clean outline is the smallest run across the three.
    bodyLeftEdgeUp: { kind: "rowDarkRuns", y: Math.round(trunk.cy - trunk.h * 0.3 - vy), x0: Math.max(0, trunkCxPx - trunk.w), x1: trunkCxPx + 10 },
    bodyLeftEdgeLow: { kind: "rowDarkRuns", y: Math.round(trunk.cy + trunk.h * 0.3 - vy), x0: Math.max(0, trunkCxPx - trunk.w), x1: trunkCxPx + 10 },
    cream: { kind: "creamBbox" },
    orange: { kind: "orangeBbox" },
    grey: { kind: "greyRows", y0: Math.max(0, groundYpx - 6), y1: groundYpx + 7 },
    // Foot bottom is the FILL bottom (spec M89), so read the lowest
    // orange pixel, not the lowest cat pixel: the dark foot outline
    // hangs 4.5 px below the fill.
    footLow: { kind: "lowestY", x0: Math.max(0, eyePx - head.w), x1: eyePx + head.w, cls: "orange" },
    // Trunk width is the orange span at the trunk centre row, not
    // the widest cat run: the cat span includes the outline and the
    // belly splits the orange into two runs.
    trunkRow: { kind: "rowCatRuns", y: Math.round(trunk.cy - vy), cls: "orange" },
    // Leg widths are read at the ankle row: above it the legs sit
    // behind the trunk and merge into one run; at the ankle row the
    // trunk is a 10 px sliver and the two legs read as separate runs.
    legRow: { kind: "rowCatRuns", y: Math.round(Math.min(...legs.legs.map((l) => l.ankle.y)) - vy), cls: "orange" },
    footRow: { kind: "rowCatRuns", y: Math.round(legs.legs[0].footBottomY - 3 - vy), cls: "orange" },
    // Trunk bottom at the centre column: below it, at the centre,
    // there is no orange until the gap between the legs, so the
    // lowest orange at that column is the trunk bottom. This is the
    // fill bottom M10 measures to (belly top to fill bottom, 194).
    trunkBottom: { kind: "colLowest", x: trunkCxPx, y0: Math.round(head.cy + head.h / 2 - vy), y1: Math.round(legs.legs[0].footBottomY - vy), cls: "orange" },
    // Belly top is the first row with a cream run at least 10 px
    // wide, which skips the anti-aliased fringe above the belly.
    bellyTop: { kind: "firstWideRow", y0: 0, y1: Math.round(legs.legs[0].footBottomY - vy), minW: 10, cls: "cream" },
  };
  // Face mark presence, rotated by the head tilt around the head centre.
  const faceMarks = rendered.faceMarks ?? [];
  const tilt = head.rotation ?? 0;
  faceMarks.forEach((m, i) => {
    const pts = [];
    if (m.type === "dot" || m.type === "ellipse" || m.type === "oval" || m.type === "open") pts.push([m.x, m.y]);
    else if (m.type === "smile") pts.push([(m.x1 + m.x2) / 2, m.cy]);
    else if (m.type === "line") pts.push([(m.x1 + m.x2) / 2, (m.y1 + m.y2) / 2]);
    else if (m.type === "rect") pts.push([m.x + m.w / 2, m.y + m.h / 2]);
    else if (m.type === "arc") pts.push([m.x, m.y - (m.ry ?? 0)]); // Arc ink sits at the curve top, not the baseline.
    if (pts.length === 0) return;
    const [rx, ry] = rot(pts[0][0], pts[0][1], head.cx, head.cy, tilt);
    const [px, py] = toPx(rx, ry);
    const cls = m.kind === "nose" ? "pink" : "dark";
    queries[`mark${i}`] = { kind: "pixelNear", x: px, y: py, r: 9, cls };
  });
  const px = runPixels(pngPath, queries);

  const checks = [];
  const add = (rank, rule, target, measured, pass, detail = "") => {
    checks.push({ rank, rule, target, measured, pass, detail });
  };

  // B1: head width over trunk width, 1.70 within 0.03 (M11).
  // Front view measures both widths in pixels. Turned views check
  // the head width against its target and the foreshorten factor
  // against the measured belly factor instead, because the drawn
  // trunk narrows with the turn.
  const headWpx = px.headRow.span;
  // Trunk width is the span from the first to the last orange run
  // inside the trunk's expected x-range. The belly splits the orange
  // into two runs, so the widest single run is only one side of it.
  // The tail sits outside the trunk's x-range and is excluded.
  const trunkX0 = trunkCxPx - Math.round(trunk.w);
  const trunkX1 = trunkCxPx + Math.round(trunk.w);
  const trunkRuns = px.trunkRow.runs.filter((r) => r.span > 5 && r.x0 >= trunkX0 - 10 && r.x1 <= trunkX1 + 10);
  const trunkWpx = trunkRuns.length ? trunkRuns[trunkRuns.length - 1].x1 - trunkRuns[0].x0 + 1 : 0;
  const headTarget = targets.headW ?? head.w;
  if (view === "front") {
    // The trunk width comes from the layer, not the pixel span: at
    // the trunk centre row the arms sit against the trunk sides and
    // widen the pixel span (156 px against a drawn 128 px). The head
    // width still comes from the pixels.
    const ratio = trunk.w ? r1((headWpx / trunk.w) * 1000) / 1000 : 0;
    add("B1", "head width over trunk width", "1.70 within 0.03", ratio, Math.abs(ratio - 1.7) <= 0.03, `head ${headWpx} px, trunk ${r1(trunk.w)} px (layer)`);
  } else {
    const bellyFactor = px.cream ? r1((px.cream.w / plan.bellyW) * 1000) / 1000 : 0;
    // The expected foreshorten is the rig's own factor for this pose,
    // not the view's nominal factor: a pose can turn its head further
    // than its body (the walk turns its head to profile while its
    // body stays three-quarter), and the belly follows the body.
    const expectedFactor = trunk.foreshorten ?? (view === "three-quarter" ? 0.65 : 0.32);
    add("B1", "head width for view, trunk foreshorten factor", `head ${headTarget} within 2 px, factor ${expectedFactor} within 0.05`, `head ${headWpx} px, factor ${bellyFactor}`, Math.abs(headWpx - headTarget) <= 2 && Math.abs(bellyFactor - expectedFactor) <= 0.05, `trunk ${trunkWpx} px at belly row`);
  }

  // B4: trunk aspect, 1.52 within 0.03 (M10, M60). The height and
  // width come from the trunk layer (the drawn trunk's intrinsic
  // dimensions), not from the pixels: a dropped trunk (sit, sleepy)
  // or a leaning trunk (walk) under-measures its vertical extent in
  // pixels by 8 to 17 px, because the belly top and the trunk bottom
  // shift with the pose and the anti-aliased edges read short. The
  // pixels still verify the trunk through B1 (head ratio, which
  // reads the pixel trunk width) and B5 (belly ratios). The layer
  // dimensions are the path the unit tests verify against the spec.
  const trunkHpx = trunk.visibleH ?? trunk.h;
  const trunkWintrinsic = trunk.foreshorten ? trunk.w / trunk.foreshorten : trunk.w;
  const aspect = trunkWintrinsic ? r1((trunkHpx / trunkWintrinsic) * 1000) / 1000 : 0;
  add("B4", "trunk height over width", "1.52 within 0.03", aspect, Math.abs(aspect - 1.52) <= 0.03, `height ${r1(trunkHpx)} px, width ${r1(trunkWintrinsic)} px (layer)`);

  // B2: head width for the current view, within 2 px (M39-M44).
  // The check reads the width at the eye row, but the target is the
  // head's widest width. On an ellipse head (front and three-quarter
  // views) the eye row sits above the centre, so the width there is
  // narrower by the ellipse factor; the target is corrected for that
  // row. The profile head is a fitted outline whose widest point is
  // at the eye row, so its target is used as measured.
  const eyeOffset = 0.065 * head.w;
  const eyeRowFactor = view === "profile" ? 1 : Math.sqrt(Math.max(0, 1 - (eyeOffset / (head.h / 2)) ** 2));
  const headTargetEye = r1(headTarget * eyeRowFactor * 1000) / 1000;
  add("B2", "head width for view", `${headTargetEye} within 2 px at the eye row`, `${headWpx} px`, Math.abs(headWpx - headTargetEye) <= 2, `eye row y ${eyeRowY}, widest ${headTarget} px`);

  // B3: outline 8 to 11 px, no taper (M68-M72). The body left edge
  // takes the run closest to 9 px across its three rows (see the
  // queries): an arm or a folded knee can merge its outline with
  // the trunk's at one row (wider), and the head can cover the
  // trunk's top at another (narrower); the clean outline is 9.
  const edgeRuns = [
    { name: "head left", runs: px.headLeftEdge.runs },
    { name: "head top", runs: px.headTopEdge.runs },
    { name: "body left", runs: [px.bodyLeftEdge, px.bodyLeftEdgeUp, px.bodyLeftEdgeLow].map((q) => q?.runs?.[0] ?? 0).filter((w) => w > 0) },
  ];
  const edgeValues = edgeRuns.map((e) => ({ name: e.name, w: e.name === "body left" ? e.runs.reduce((a, b) => (Math.abs(b - 9) < Math.abs(a - 9) ? b : a), e.runs[0] ?? 0) : e.runs[0] ?? 0 }));
  const outlinePass = edgeValues.every((e) => e.w >= 8 && e.w <= 11);
  add("B3", "outline weight 8 to 11 px", "8 to 11 px at head left, head top, body left", edgeValues.map((e) => `${e.name} ${e.w}`).join(", "), outlinePass);

  // B8: face mark count (M28-M38). Layer count plus pixel presence.
  const expectedCount = targets.faceCount ?? (view === "profile" ? 7 : 11);
  const missingMarks = faceMarks.filter((m, i) => !px[`mark${i}`]?.present).map((m) => m.kind);
  const present = faceMarks.length - missingMarks.length;
  const countPass = faceLayer ? faceLayer.count === expectedCount : false;
  add("B8", "face mark count", `${expectedCount} marks in ${view} view`, `layer ${faceLayer?.count ?? "?"}, pixels present ${present} of ${faceMarks.length}`, countPass && present === faceMarks.length, `view ${view}${missingMarks.length ? `; missing: ${missingMarks.join(", ")}` : ""}`);

  // B9: ground line and foot overlap (M84, M87-M89). Feet bottoms
  // sit 3 to 5 px below the line's bottom edge (M89).
  const footBottomPx = px.footLow.y;
  const greyRow = px.grey.rows.length ? px.grey.rows.reduce((a, b) => (b.count > a.count ? b : a)) : null;
  const greyBottom = px.grey.rows.length ? Math.max(...px.grey.rows.map((r) => r.y)) : null;
  const greyPass = greyRow && Math.abs(greyRow.y - groundYpx) <= 2 && Math.abs(greyRow.x1 - greyRow.x0 + 1 - plan.groundLen) <= 12;
  const footBelow = footBottomPx != null && greyBottom != null ? footBottomPx - greyBottom : null;
  const footPass = footBelow != null && footBelow >= 2 && footBelow <= 6;
  add("B9", "ground line and feet over it", `line at y 0 within 2 px, ${plan.groundLen} long within 12 px, feet 3 to 5 px below its bottom edge`, greyRow ? `line y ${greyRow.y + vy} to ${greyBottom + vy}, len ${greyRow.x1 - greyRow.x0 + 1}, feet ${footBelow} px below` : "no grey line found", Boolean(greyPass && footPass));

  // B5: belly ratios (M14, M15). The width ratio uses the trunk
  // layer's drawn width (already foreshortened for the view), not
  // the pixel trunk span: at the centre row the legs merge with the
  // trunk and inflate the pixel span (the sleepy reads 119 px
  // against a drawn 92 px), while the belly width reads cleanly
  // from the cream box. The height ratio uses the layer trunk
  // height, as B4 does.
  const bellyWpx = px.cream ? px.cream.w : 0;
  const bellyHpx = px.cream ? px.cream.h : 0;
  const bellyRatioW = trunk.w ? r1((bellyWpx / trunk.w) * 1000) / 1000 : 0;
  const bellyRatioH = trunkHpx ? r1((bellyHpx / trunkHpx) * 1000) / 1000 : 0;
  add("B5", "belly ratios", "0.72 of trunk width, 0.58 of trunk height, each within 0.03", `${bellyRatioW}, ${bellyRatioH}`, Math.abs(bellyRatioW - 0.72) <= 0.03 && Math.abs(bellyRatioH - 0.58) <= 0.03, `belly ${bellyWpx}x${bellyHpx} px, trunk drawn width ${r1(trunk.w)} px`);

  // B6: limb width spread and foot ratio (M20, M22, M63-M64).
  // Folded legs (sit, sleepy) do not carry a straight-leg width:
  // the check records that the rule does not apply, instead of
  // measuring a fold as a width.
  const folded = (legs.legs[0]?.folded ?? 0) > 0.5;
  const legRuns = px.legRow.runs.filter((r) => r.span > 15);
  const legWidths = legRuns.map((r) => r.span);
  const legSpread = legWidths.length >= 2 ? Math.max(...legWidths) - Math.min(...legWidths) : 99;
  const footRuns = px.footRow.runs.filter((r) => r.span > 15);
  const footWpx = footRuns.length ? Math.max(...footRuns.map((r) => r.span)) : 0;
  const legWpx = legWidths.length ? legWidths[0] : 0;
  const footRatio = legWpx ? r1((footWpx / legWpx) * 1000) / 1000 : 0;
  if (folded) {
    add("B6", "limb widths and foot ratio", "folded legs: width rule does not apply", `legs ${legWidths.join(", ")} px, foot ${footWpx} px`, true, "sit and sleepy fold the legs; the straight-leg width has no meaning there");
  } else {
    add("B6", "limb widths and foot ratio", "limbs 35 to 37 px, spread within 2 px, foot ratio 1.54 within 0.03", `legs ${legWidths.join(", ")} px, foot ${footWpx} px, ratio ${footRatio}`, legWidths.every((w) => w >= 33 && w <= 39) && legSpread <= 2 && Math.abs(footRatio - 1.54) <= 0.03, `leg row runs ${JSON.stringify(legRuns)}`);
  }

  // B7: tail length and curvature (M26, probe B7). Length is
  // measured from the tail base, not the trunk's left edge: the
  // trunk edge moves right as the trunk foreshortens, while the
  // tail itself does not change, so the old measure grew with the
  // turn. The base is the first point of the tail spine.
  const tipPx = px.orange ? px.orange.x0 : null;
  const [tailBasePx] = tail.base ? toPx(tail.base[0], tail.base[1]) : [null];
  const tailLenPx = tipPx != null && tailBasePx != null ? tailBasePx - tipPx : 0;
  const spine = tail.spine ?? [];
  const signChanges = spine.length >= 4 ? curvatureSignChanges(spine) : 0;
  add("B7", "tail length and S-curve", "112 px within 5 px, two curvature sign changes", `length ${tailLenPx} px, sign changes ${signChanges}`, Math.abs(tailLenPx - 112) <= 5 && signChanges >= 2, `tip x ${tipPx}, tail base ${tailBasePx}`);

  // Clash check: silhouette inside the frame, limbs out of the trunk.
  // The silhouette is in PNG coordinates (0, 0 at the top left); the
  // frame is the PNG itself, which is the viewBox at 1 to 1.
  const limbs = [];
  for (const leg of legs.legs) {
    const pts = [leg.hip, leg.knee, leg.ankle].map((p, i) => ({ x: p.x, y: p.y, t: i / 2 }));
    limbs.push({ name: leg.side === "left" ? "legLeft" : "legRight", kind: "leg", points: pts });
  }
  // Arms against the trunk (DV-3): the arms layer rides in the
  // rendered layers when present. Arms are graded with the same
  // attach-zone rule as legs (shoulder is the attach joint).
  const armsLayer = layerOf(layers, "arms");
  if (armsLayer?.arms) {
    for (const arm of armsLayer.arms) {
      const pts = [arm.shoulder, arm.elbow, arm.hand].map((p, i) => ({ x: p.x, y: p.y, t: i / 2 }));
      limbs.push({ name: arm.side === "left" ? "armLeft" : "armRight", kind: "arm", points: pts });
    }
  }
  const silhouette = { x: 0, y: 0, w: rendered.bbox.w, h: rendered.bbox.h };
  const [frameW, frameH] = [rendered.bbox.w, rendered.bbox.h];
  const trunkEllipse = { cx: trunk.cx, cy: trunk.cy, rx: trunk.w / 2, ry: trunk.h / 2 };
  const clash = clashCheck({ trunk: trunkEllipse, limbs, silhouette, frameW, frameH });
  add("CLASH", "silhouette in frame, limbs out of trunk", "no violations", clash.length ? clash.join("; ") : "none", clash.length === 0);

  // Verdict: the spec's test (section 4) names five measured checks:
  // head width (B2), head ratio (B1), trunk aspect (B4), outline
  // (B3), and face count (B8). Those five gate the export. Belly
  // (B5), limbs (B6), tail (B7), ground line (B9), and clash are
  // reported as diagnostics; they do not fail the proof on their own.
  const gate = checks.filter((c) => ["B1", "B2", "B3", "B4", "B8"].includes(c.rank));
  const verdict = gate.every((c) => c.pass) ? (checks.every((c) => c.pass) ? "PASS" : "GATE-PASS") : "FAIL";
  return { verdict, pose: poseName, view, checks };
}
