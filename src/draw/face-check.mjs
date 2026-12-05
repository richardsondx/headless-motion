// face-check.mjs — the DV-1 drawing checker.
//
// It reads the face model (src/draw/face.mjs, faceAtTurn) the way
// the SV-3 walk checker reads telemetry: numbers only, named faults,
// fixed bars. It samples turn from 0 to 1 in steps of 0.05 (21
// samples) for every expression, and checks:
//
// - EYE_COUNT_AT_TURN: visible eye count matches the band table.
// - BROW_COUNT_AT_TURN: brow count matches the band table for
//   expressions that have brows, and is 0 for the rest.
// - EAR_COUNT_AT_TURN: visible ear count (model descriptors) matches
//   the band table.
// - FAR_EYE_AREA: at turn 0.85 the far eye (side +1) is a solid
//   mark with visible area at least 0.6 of the near eye. Added Dec 5,
//   2026 with the owner correction: the first checker graded counts
//   against its own band table, so a wrong table passed.
// - EAR_AREA_ORDER: at every turn sample from 0.05 to 1 the far
//   ear (side +1) area is strictly smaller than the near ear area.
// - TURN_COHERENCE: at every turn sample, the outline class
//   matches the band, and every directional part agrees on the
//   facing side (+1). In profile: the one eye and the one brow sit
//   on the facing side, the one whisker set grows from the facing
//   (muzzle) side, and the muzzle tip and nose tip pass the front
//   edge of the turned outline while the outline carries the
//   measured muzzle protrusion. Before profile, the muzzle and
//   nose stay inside that edge. Added Dec 5, 2026 with owner
//   correction 2: count checks alone passed a front oval wearing
//   profile marks, with whiskers opposite the muzzle.
// - EYE_PLACEMENT: each eye centre sits within 0.016 of head width
//   of the model target (eyeTargets).
// - GAZE_DIRECTION: with a named look target, the gaze offset
//   direction sits within 10 degrees of the target direction.
// - EXPRESSION_DISTINCT: every pair of expressions differs by at
//   least one mark shape change or a mark move of 0.02 of head
//   width or more, measured on the mark geometry, not the label.
//
// No bar here moves a bar from the SV set or from B1 to B9.

import { faceAtTurn, bandFor, eyeTargets, EXPRESSIONS } from "./face.mjs";

export const FACE_CHECK_BARS = Object.freeze({
  eyePlacementFrac: 0.016,
  gazeDeg: 10,
  distinctMoveFrac: 0.02,
  turnStep: 0.05,
  farEyeMinAreaRatioAt085: 0.6,
  farEyeTurn: 0.85,
});

const angleDiff = (a, b) => {
  let d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
};

// A flat geometry signature for one mark: kind, type, and every
// numeric field, so two expressions can be compared on geometry.
function markSignature(m) {
  const nums = {};
  for (const [k, v] of Object.entries(m)) {
    if (typeof v === "number") nums[k] = v;
  }
  return { kind: m.kind, type: m.type ?? null, nums };
}

function signaturesDiffer(a, b, minMove) {
  const sa = a.map(markSignature);
  const sb = b.map(markSignature);
  if (sa.length !== sb.length) return true;
  const byKind = (list) => {
    const map = new Map();
    for (const s of list) {
      const key = `${s.kind}`;
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(s);
    }
    return map;
  };
  const ma = byKind(sa);
  const mb = byKind(sb);
  for (const [kind, listA] of ma) {
    const listB = mb.get(kind);
    if (!listB || listB.length !== listA.length) return true;
    for (let i = 0; i < listA.length; i++) {
      const A = listA[i];
      const B = listB[i];
      if (A.type !== B.type) return true;
      for (const k of Object.keys(A.nums)) {
        if (B.nums[k] === undefined) return true;
        if (Math.abs(A.nums[k] - B.nums[k]) >= minMove) return true;
      }
    }
  }
  return false;
}

// checkFaceModel(head, faceFn): faceFn defaults to the real model;
// a caller may pass a broken model to prove the checker can fail.
export function checkFaceModel(head, faceFn = faceAtTurn) {
  const findings = [];
  const H = head.w;
  const expressions = Object.keys(EXPRESSIONS);
  let samples = 0;

  for (const expression of expressions) {
    const expr = EXPRESSIONS[expression];
    for (let i = 0; i <= 20; i++) {
      const turn = i / 20;
      samples++;
      const band = bandFor(turn);
      const f = faceFn(head, turn, expression);
      const eyes = f.marks.filter((m) => m.kind === "eye");
      if (eyes.length !== band.eyes) {
        findings.push({ fault: "EYE_COUNT_AT_TURN", turn, expression, detail: `eyes ${eyes.length}, band wants ${band.eyes}` });
      }
      const brows = f.marks.filter((m) => m.kind === "brow");
      const wantBrows = expr.brows ? band.brows : 0;
      if (brows.length !== wantBrows) {
        findings.push({ fault: "BROW_COUNT_AT_TURN", turn, expression, detail: `brows ${brows.length}, band wants ${wantBrows}` });
      }
      const earsVisible = f.ears.filter((e) => e.visible).length;
      if (earsVisible !== band.ears) {
        findings.push({ fault: "EAR_COUNT_AT_TURN", turn, expression, detail: `ears ${earsVisible}, band wants ${band.ears}` });
      }
      // Ear area order: far ear (side +1) strictly smaller than the
      // near ear (side -1) at every sample from 0.05 to 0.95. Area
      // scales with the square of the descriptor scale.
      if (turn >= 0.05) {
        const farEar = f.ears.find((e) => e.side === 1);
        const nearEar = f.ears.find((e) => e.side === -1);
        if (farEar && nearEar && farEar.visible && nearEar.visible) {
          const farArea = farEar.scale * farEar.scale;
          const nearArea = nearEar.scale * nearEar.scale;
          if (!(farArea < nearArea)) {
            findings.push({ fault: "EAR_AREA_ORDER", turn, expression, detail: `far ear area ratio ${farArea.toFixed(3)}, near ${nearArea.toFixed(3)}` });
          }
        }
      }
      // Far eye area at 0.85: solid, at least 0.6 of the near eye.
      if (Math.abs(turn - FACE_CHECK_BARS.farEyeTurn) < 1e-9) {
        const farEye = eyes.find((e) => e.side === 1);
        const nearEye = eyes.find((e) => e.side === -1);
        if (!farEye || !nearEye) {
          findings.push({ fault: "FAR_EYE_AREA", turn, expression, detail: "far or near eye missing at 0.85" });
        } else {
          const ratio = (farEye.rx * farEye.ry) / (nearEye.rx * nearEye.ry);
          if (!(ratio >= FACE_CHECK_BARS.farEyeMinAreaRatioAt085)) {
            findings.push({ fault: "FAR_EYE_AREA", turn, expression, detail: `far eye area ratio ${ratio.toFixed(3)}, bar ${FACE_CHECK_BARS.farEyeMinAreaRatioAt085}` });
          }
        }
      }
      // Turn coherence: outline class and facing-side agreement.
      const oc = f.outline;
      if (!oc || oc.class !== band.outlineClass) {
        findings.push({ fault: "TURN_COHERENCE", turn, expression, detail: `outline class ${oc ? oc.class : "missing"}, band wants ${band.outlineClass}` });
      } else if (band.outlineClass === "profile") {
        if (!(oc.muzzleProtrusionFrac > 0.03)) {
          findings.push({ fault: "TURN_COHERENCE", turn, expression, detail: `profile outline muzzle protrusion ${oc.muzzleProtrusionFrac}, bar over 0.03 of U` });
        }
        if (!(oc.muzzleTipX > oc.headFrontX)) {
          findings.push({ fault: "TURN_COHERENCE", turn, expression, detail: `muzzle tip ${oc.muzzleTipX} does not pass the outline front edge ${oc.headFrontX} in profile` });
        }
        if (!(oc.noseTipX > oc.headFrontX)) {
          findings.push({ fault: "TURN_COHERENCE", turn, expression, detail: `nose tip ${oc.noseTipX} does not break the outline front edge ${oc.headFrontX} in profile` });
        }
        const onlyEye = eyes[0];
        if (onlyEye && onlyEye.side !== 1) {
          findings.push({ fault: "TURN_COHERENCE", turn, expression, detail: `profile eye on side ${onlyEye.side}, facing side is +1` });
        }
        const whiskers = f.marks.filter((m) => m.kind === "whisker");
        for (const w of whiskers) {
          if (!(w.x1 > head.cx && w.x2 > head.cx)) {
            findings.push({ fault: "TURN_COHERENCE", turn, expression, detail: `profile whisker from x ${w.x1} is not on the facing (muzzle) side` });
            break;
          }
        }
        const browMarks = f.marks.filter((m) => m.kind === "brow");
        if (browMarks.length === 1 && onlyEye && Math.abs(browMarks[0].x - onlyEye.x) > 0.05 * H) {
          findings.push({ fault: "TURN_COHERENCE", turn, expression, detail: `profile brow at x ${browMarks[0].x} is not over the visible eye at x ${onlyEye.x}` });
        }
      } else {
        if (oc.muzzleTipX > oc.headFrontX || oc.noseTipX > oc.headFrontX) {
          findings.push({ fault: "TURN_COHERENCE", turn, expression, detail: `muzzle or nose passes the outline front edge before profile (muzzle tip ${oc.muzzleTipX}, nose tip ${oc.noseTipX}, edge ${oc.headFrontX})` });
        }
      }
      // At every turn above 0 the nose and muzzle sit on the
      // facing half: the face turns toward +x, never away from it.
      if (turn > 0) {
        const nose = f.marks.find((m) => m.kind === "nose");
        const muzzle = f.marks.find((m) => m.kind === "muzzle");
        if (nose && !(nose.x > head.cx)) {
          findings.push({ fault: "TURN_COHERENCE", turn, expression, detail: `nose at x ${nose.x} is not on the facing half at turn ${turn}` });
        }
        if (muzzle && !(muzzle.x > head.cx)) {
          findings.push({ fault: "TURN_COHERENCE", turn, expression, detail: `muzzle at x ${muzzle.x} is not on the facing half at turn ${turn}` });
        }
      }
      // Eye placement against the model targets (no gaze here).
      const targets = eyeTargets(head, turn);
      for (const t of targets) {
        const eye = eyes.find((e) => e.side === t.side);
        if (!eye) continue;
        const d = Math.hypot(eye.x - t.x, eye.y - t.y);
        if (d > FACE_CHECK_BARS.eyePlacementFrac * H) {
          findings.push({ fault: "EYE_PLACEMENT", turn, expression, detail: `eye side ${t.side} off by ${d.toFixed(2)} px, bar ${(FACE_CHECK_BARS.eyePlacementFrac * H).toFixed(2)}` });
        }
      }
    }
  }

  // Gaze: targets at five angles, distance 2H from the eye midpoint.
  for (const deg of [-60, -30, 0, 30, 60]) {
    const turn = 0.2;
    const targets = eyeTargets(head, turn);
    const mx = targets.reduce((a, t) => a + t.x, 0) / targets.length;
    const my = targets.reduce((a, t) => a + t.y, 0) / targets.length;
    const rad = (deg * Math.PI) / 180;
    const target = { x: mx + Math.cos(rad) * 2 * H, y: my + Math.sin(rad) * 2 * H };
    const f = faceFn(head, turn, "neutral", { gaze: target });
    if (!f.gaze) {
      findings.push({ fault: "GAZE_DIRECTION", turn, expression: "neutral", detail: `no gaze offset for target at ${deg} deg` });
      continue;
    }
    const got = (Math.atan2(f.gaze.dy, f.gaze.dx) * 180) / Math.PI;
    if (angleDiff(got, deg) > FACE_CHECK_BARS.gazeDeg) {
      findings.push({ fault: "GAZE_DIRECTION", turn, expression: "neutral", detail: `gaze at ${got.toFixed(1)} deg, target ${deg} deg` });
    }
  }

  // Expression distinctness at front, on geometry alone.
  const fronts = new Map(expressions.map((e) => [e, faceFn(head, 0, e).marks]));
  for (let i = 0; i < expressions.length; i++) {
    for (let j = i + 1; j < expressions.length; j++) {
      const a = expressions[i];
      const b = expressions[j];
      if (!signaturesDiffer(fronts.get(a), fronts.get(b), FACE_CHECK_BARS.distinctMoveFrac * H)) {
        findings.push({ fault: "EXPRESSION_DISTINCT", turn: 0, expression: `${a}/${b}`, detail: "no mark shape change and no mark move at or over the bar" });
      }
    }
  }

  return { ok: findings.length === 0, findings, samples, expressions: expressions.length };
}
