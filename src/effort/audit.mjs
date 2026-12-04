// Round 1 visibility audit and the perceptual pixel-diff audit.
//
// Source: Gemini 4 Neon, Nov 20 2026, CU-inflation solution. Per-shape
// pruning beats a flat 30% CU cut: a flat cut amputates budget from
// well-scoped focal subjects, while per-shape pruning removes exact
// waste and keeps hero geometry intact.
//
// Both audits are pure decision functions over measurements. The
// caller supplies the measurements: shape boxes at output
// resolution for the visibility audit, and per-group change and
// occlusion numbers for the pixel-diff audit. The visibility audit
// measures boxes directly; the pixel-diff audit also accepts a
// geometric upper bound (a group's total area), because removing a
// group cannot change more pixels than the group covers.
export const MIN_AREA_PCT = 0.02;
export const MIN_PX = 4;
export const MIN_PRIMITIVE_PX = 5;
export const MIN_ON_CAMERA_FRAMES = 3;
export const KEYFRAME_SAMPLES = 5;
export const PIXEL_DIFF_PCT = 0.1;
export const DELTA_E = 5;
export const OCCLUDED_PCT = 85;

/**
 * Minimum primitive rule. shapes: [{ id, w, h, parentHero?,
 * heroDetail?, detailId? }] with w/h in px at output resolution.
 * Any added shape under 5 px in either dimension is a violation:
 * at that size it reads as scatter noise, not detail. Eyes and
 * rivets parented to a hero subject are exempt ONLY when named in
 * a part list as hero detail, that is, the shape carries a
 * heroDetail name or a detailId and parentHero is true. An unnamed
 * small shape on a hero is still flagged. Returns
 * { violations: [{ id, reason }], count }.
 */
export function checkPrimitiveSizes(shapes) {
  const violations = [];
  for (const s of Array.isArray(shapes) ? shapes : []) {
    const namedHeroDetail = s.parentHero === true
      && ((typeof s.heroDetail === "string" && s.heroDetail.length > 0)
        || s.heroDetail === true
        || (typeof s.detailId === "string" && s.detailId.length > 0));
    if (namedHeroDetail) continue;
    if (s.w < MIN_PRIMITIVE_PX || s.h < MIN_PRIMITIVE_PX) {
      violations.push({
        id: s.id,
        reason: `shape "${s.id}" is ${s.w}x${s.h} px, under the ${MIN_PRIMITIVE_PX} px minimum in ${s.w < MIN_PRIMITIVE_PX ? "width" : "height"}; at this size it reads as scatter noise, not detail`,
      });
    }
  }
  return { violations, count: violations.length };
}

/**
 * Things never added to hit a shape count. From the Neon effort
 * strategy, section 2: the effort test showed these are exactly
 * what higher levels added, and they made every subject worse.
 *   (a) sub-4x4 px scatter dots, flecks, or pebbles;
 *   (b) unmotivated filler polygons: bunched foreground triangles,
 *       ground spikes, arbitrary fuselage bands.
 */
export const NEVER_ADD = [
  {
    rule: "sub-4px-scatter",
    label: "Sub-4x4 px scatter dots, flecks, or pebbles",
    description: "A decorative dot, fleck, pebble, or speck smaller than 4x4 px at output resolution, with no named detail id.",
  },
  {
    rule: "unmotivated-filler",
    label: "Unmotivated filler polygons",
    description: "Bunched foreground triangles, ground spikes, or arbitrary fuselage bands with no part-list role.",
  },
];

const SCATTER_KINDS = new Set(["dot", "fleck", "pebble", "scatter", "speck", "dust", "circle"]);
const POLYGON_KINDS = new Set(["triangle", "polygon"]);
const CLUSTER_BAND_PX = 300;
const CLUSTER_MAX_COUNT = 6;

const hasNamedDetail = (n) =>
  (typeof n.partId === "string" && n.partId.length > 0)
  || (typeof n.detailId === "string" && n.detailId.length > 0);

/**
 * NEVER-add check over scene nodes. nodes: [{ id, kind?, shape?,
 * w?, h?, x?, y?, decorative?, pointsUp?, orientation?, onGround?,
 * groundY?, onRocketBody?, parent?, partId?, detailId? }].
 * Deterministic, and every detection is labelled with the heuristic
 * that caught it, so a flag is never a silent pass. Returns
 * { violations: [{ id, rule, reason }], count }.
 */
export function checkNeverAdd(nodes) {
  const violations = [];
  const seen = new Set();
  const flag = (id, rule, reason) => {
    const key = `${rule}:${id}`;
    if (seen.has(key)) return;
    seen.add(key);
    violations.push({ id, rule, reason });
  };
  const list = Array.isArray(nodes) ? nodes : [];
  const kindOf = (n) => (typeof n.kind === "string" ? n.kind : n.shape) ?? "";

  // (a) Decorative nodes under 4x4 px: scatter dots, flecks, pebbles.
  for (const n of list) {
    const kind = kindOf(n);
    const isScatterKind = SCATTER_KINDS.has(kind);
    if (n.w < 4 && n.h < 4 && !hasNamedDetail(n) && (n.decorative === true || isScatterKind)) {
      flag(n.id, "sub-4px-scatter",
        `heuristic: decorative ${kind || "node"} "${n.id}" is ${n.w}x${n.h} px, under 4x4 px with no named detail id; sub-4px scatter dots, flecks, and pebbles are never added`);
    }
  }

  // (b1) Bunched triangles: more than 6 decorative polygons inside
  // a 300 px band. Sorted by x, sliding window, deterministic.
  const polys = list
    .filter((n) => POLYGON_KINDS.has(kindOf(n)) && !hasNamedDetail(n) && (n.decorative === true || kindOf(n) === "triangle"))
    .map((n) => ({ ...n, x: typeof n.x === "number" ? n.x : 0 }))
    .sort((a, b) => a.x - b.x || (a.id < b.id ? -1 : 1));
  for (let i = 0; i < polys.length; i++) {
    let j = i;
    while (j + 1 < polys.length && polys[j + 1].x - polys[i].x <= CLUSTER_BAND_PX) j++;
    const count = j - i + 1;
    if (count > CLUSTER_MAX_COUNT) {
      for (let k = i; k <= j; k++) {
        flag(polys[k].id, "unmotivated-filler",
          `heuristic: ${count} decorative polygons clustered within a ${CLUSTER_BAND_PX} px band starting at x=${polys[i].x}; bunched foreground triangles are never added to fill a shape count`);
      }
    }
  }

  // (b2) Ground spikes: thin triangles pointing up from the ground
  // line, with no part-list role.
  for (const n of list) {
    const kind = kindOf(n);
    if (kind !== "triangle" || hasNamedDetail(n)) continue;
    const pointsUp = n.pointsUp === true || n.orientation === "up";
    const thin = typeof n.w === "number" && typeof n.h === "number" && n.h > 0 && n.w / n.h < 0.6;
    const onGround = n.onGround === true || n.ground === true
      || (typeof n.groundY === "number" && typeof n.y === "number" && typeof n.h === "number"
        && Math.abs(n.y + n.h - n.groundY) <= 2);
    if (pointsUp && thin && onGround) {
      flag(n.id, "unmotivated-filler",
        `heuristic: thin triangle "${n.id}" (${n.w}x${n.h} px) points up from the ground line with no part-list role; ground spikes are never added`);
    }
  }

  // (b3) Fuselage bands: rects on the rocket body with no named
  // detail id.
  for (const n of list) {
    const kind = kindOf(n);
    if (kind !== "rect" || hasNamedDetail(n)) continue;
    const onRocketBody = n.onRocketBody === true
      || n.parent === "rocket-body" || n.parent === "rocket" || n.parent === "fuselage"
      || (typeof n.role === "string" && /fuselage|rocket-body|band/i.test(n.role));
    if (onRocketBody) {
      flag(n.id, "unmotivated-filler",
        `heuristic: rect "${n.id}" sits on the rocket body with no named detail id; arbitrary fuselage bands are never added`);
    }
  }

  return { violations, count: violations.length };
}

/**
 * Visibility audit. shapes: [{ id, name?, w, h, onCameraFrames,
 * parentHero? }] with w/h in px at output resolution.
 * Prune a standalone shape that fails ANY threshold:
 *   area under 0.02% of viewport, unless parented to a hero subject;
 *   both width and height under 4 px across all frames;
 *   on camera under 3 frames.
 * Returns { pruned: [{id, reasons}], kept: [id], prunedCount, keptCount }.
 */
export function visibilityAudit(shapes, { width, height, durationFrames }) {
  const viewportPx = width * height;
  const pruned = [];
  const kept = [];
  for (const s of shapes) {
    const reasons = [];
    const areaPct = ((s.w * s.h) / viewportPx) * 100;
    if (areaPct < MIN_AREA_PCT && !s.parentHero) {
      reasons.push(`area ${areaPct.toFixed(4)}% of viewport is under ${MIN_AREA_PCT}%`);
    }
    if (s.w < MIN_PX && s.h < MIN_PX) {
      reasons.push(`peak box ${s.w}x${s.h} px is under ${MIN_PX}x${MIN_PX} px`);
    }
    if (s.onCameraFrames < MIN_ON_CAMERA_FRAMES) {
      reasons.push(`on camera ${s.onCameraFrames} frames, under ${MIN_ON_CAMERA_FRAMES}`);
    }
    if (reasons.length) pruned.push({ id: s.id, name: s.name ?? s.id, reasons });
    else kept.push(s.id);
  }
  return { pruned, kept, prunedCount: pruned.length, keptCount: kept.length, durationFrames };
}

/**
 * Fraction of a box covered by higher-z boxes, by a deterministic
 * 20x20 grid sample. Used to compute the occlusion input of the
 * pixel-diff audit from scene geometry alone.
 */
export function occlusionPct(box, higherBoxes) {
  const N = 20;
  let covered = 0;
  for (let gy = 0; gy < N; gy++) {
    for (let gx = 0; gx < N; gx++) {
      const x = box.x + ((gx + 0.5) / N) * box.w;
      const y = box.y + ((gy + 0.5) / N) * box.h;
      if (higherBoxes.some((b) => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h)) covered++;
    }
  }
  return (covered / (N * N)) * 100;
}

/** Five sampled keyframes across a duration, for the pixel-diff audit. */
export function sampleKeyframes(durationFrames, n = KEYFRAME_SAMPLES) {
  if (durationFrames <= 1) return [0];
  return Array.from({ length: n }, (_, i) => Math.round((i * (durationFrames - 1)) / (n - 1)));
}

/**
 * Pixel-diff audit. groups: [{ id, hero?, changedPct?, changedPctUpperBound?,
 * occludedPct? }]. changedPct is the measured percent of viewport
 * pixels that change perceptibly (Delta E > 5) when the group is
 * toggled off across the sampled keyframes; changedPctUpperBound is
 * the geometric bound (the group's total area percent) when no
 * render measurement exists. A non-hero group is flattened into its
 * parent background when removing it changes under 0.1% of viewport
 * pixels, or when over 85% of its pixels are occluded by higher
 * z-index shapes. Hero groups are never flattened.
 * Returns { decisions: [{id, action, reason}], flattenedCount }.
 */
export function pixelDiffAudit(groups) {
  const decisions = [];
  for (const g of groups) {
    if (g.hero) {
      decisions.push({ id: g.id, action: "keep", reason: "hero group, never flattened" });
      continue;
    }
    const changed = g.changedPct ?? g.changedPctUpperBound;
    if (typeof changed === "number" && changed < PIXEL_DIFF_PCT) {
      decisions.push({
        id: g.id,
        action: "flatten",
        reason: `removing it changes ${changed.toFixed(3)}% of viewport pixels, under ${PIXEL_DIFF_PCT}%${g.changedPct === undefined ? " (geometric upper bound, no render measurement)" : ""}`,
      });
      continue;
    }
    if (typeof g.occludedPct === "number" && g.occludedPct > OCCLUDED_PCT) {
      decisions.push({
        id: g.id,
        action: "flatten",
        reason: `${g.occludedPct.toFixed(1)}% of its pixels are occluded by higher z-index shapes, over ${OCCLUDED_PCT}%`,
      });
      continue;
    }
    decisions.push({ id: g.id, action: "keep", reason: "removing it changes visible pixels" });
  }
  return { decisions, flattenedCount: decisions.filter((d) => d.action === "flatten").length };
}
