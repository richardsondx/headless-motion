// hand-check.mjs — the DV-2 drawing checker for hands and grips.
//
// It reads the hand model (src/draw/hand.mjs) the way face-check
// reads the face model: numbers only, named faults, fixed bars.
//
// - HAND_SHAPE: a hand must carry a pad and 0 to 4 arc bumps. The
//   pad is wider than tall (R-H2), a bump is about half the pad
//   width (0.35 to 0.65 of it), and every arc bump sits on the
//   bump arc, within 2 px of the model radius (R-H1, R-H3).
// - HAND_GRIP: the hand centre sits on the prop axis, grip error
//   at most 2 px. In a grip, every arc bump sits on the far side
//   of the axis and the pad and the opposing bump sit on the near
//   side (R-H4).
// - HAND_VISIBILITY: the near hand's visible outline share is at
//   least 70 percent. Method: sample the outline ellipse at 128
//   points; a sample is covered when it falls inside the rod band
//   (distance to the rod axis under the rod radius) on the part of
//   the hand the rod crosses. A hand with no outline of its own
//   (the pre-DV-2 tube end) has visible share 0.
// - HAND_ORDER: the drawn order equals the named order. The
//   default named order is far hand, prop, near hand.
//
// No bar here moves a bar from the SV set or from B1 to B9.

import { HAND_RULES, DEFAULT_GRIP_ORDER } from "./hand.mjs";

export const HAND_CHECK_BARS = Object.freeze({
  gripErrorPx: 2,
  nearVisibilityMin: 0.7,
  arcTolPx: 2,
  bumpPadRatioMin: 0.35,
  bumpPadRatioMax: 0.65,
});

const distToAxis = (p, rod) => {
  const rad = (rod.angleDeg * Math.PI) / 180;
  const nx = -Math.sin(rad);
  const ny = Math.cos(rad);
  return (p.x - rod.x) * nx + (p.y - rod.y) * ny; // signed
};

function checkShape(hand, findings, label) {
  if (!hand.pad) {
    findings.push({ fault: "HAND_SHAPE", label, detail: "no pad" });
  } else if (!(hand.pad.rx > hand.pad.ry)) {
    findings.push({ fault: "HAND_SHAPE", label, detail: `pad ${hand.pad.rx * 2} by ${hand.pad.ry * 2} is not wider than tall` });
  }
  if (!Array.isArray(hand.bumps) || hand.bumps.length > HAND_RULES.maxBumps) {
    findings.push({ fault: "HAND_SHAPE", label, detail: `bump count ${hand.bumps && hand.bumps.length}, bar 0 to ${HAND_RULES.maxBumps}` });
    return;
  }
  if (hand.pad) {
    for (const b of hand.bumps) {
      const ratio = (b.rx * 2) / (hand.pad.rx * 2);
      if (ratio < HAND_CHECK_BARS.bumpPadRatioMin || ratio > HAND_CHECK_BARS.bumpPadRatioMax) {
        findings.push({ fault: "HAND_SHAPE", label, detail: `bump width is ${ratio.toFixed(2)} of pad width, bar 0.35 to 0.65` });
      }
    }
  }
  // Arc bumps sit on the model arc (plain paws only; grip bumps
  // are placed by the rod, and HAND_GRIP grades those).
  if (!hand.grip) {
    const arcR = hand.w * HAND_RULES.arcRadiusFrac;
    for (const b of hand.bumps) {
      const d = Math.hypot(b.x - hand.centre.x, b.y - hand.centre.y);
      if (Math.abs(d - arcR) > HAND_CHECK_BARS.arcTolPx) {
        findings.push({ fault: "HAND_SHAPE", label, detail: `bump at ${d.toFixed(1)} px from centre, arc radius ${arcR.toFixed(1)}` });
      }
    }
  }
}

function visibleShare(hand, rod) {
  if (!hand.outline) return 0;
  const o = hand.outline;
  let visible = 0;
  const N = 128;
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2;
    const p = { x: o.cx + Math.cos(a) * o.rx, y: o.cy + Math.sin(a) * o.ry };
    if (Math.abs(distToAxis(p, rod)) >= rod.r) visible++;
  }
  return visible / N;
}

// checkHand(hand): shape bars for one plain paw.
export function checkHand(hand) {
  const findings = [];
  checkShape(hand, findings, hand.side ?? "plain");
  return { ok: findings.length === 0, findings };
}

// checkGripScene(scene): shape, grip, visibility, and order bars
// for a two-hand grip scene from gripScene (or a hand-built scene
// with the same shape, for the broken-variant tests).
export function checkGripScene(scene) {
  const findings = [];
  const rodRef = { x: scene.rod.p1.x, y: scene.rod.p1.y, angleDeg: scene.rod.angleDeg, r: scene.rod.r };
  for (const [label, hand] of [["farHand", scene.farHand], ["nearHand", scene.nearHand]]) {
    checkShape(hand, findings, label);
    const err = Math.abs(distToAxis(hand.centre, rodRef));
    if (err > HAND_CHECK_BARS.gripErrorPx) {
      findings.push({ fault: "HAND_GRIP", label, detail: `grip error ${err.toFixed(1)} px, bar ${HAND_CHECK_BARS.gripErrorPx}` });
    }
    if (hand.grip) {
      for (const b of hand.bumps) {
        if (!(distToAxis(b, rodRef) < 0)) {
          findings.push({ fault: "HAND_GRIP", label, detail: "an arc bump sits on the near side of the rod; bumps wrap the far side" });
          break;
        }
      }
      if (hand.pad && !(distToAxis(hand.pad, rodRef) > 0)) {
        findings.push({ fault: "HAND_GRIP", label, detail: "the pad sits on the far side of the rod; the pad belongs on the near side" });
      }
      if (hand.dew && !(distToAxis(hand.dew, rodRef) > 0)) {
        findings.push({ fault: "HAND_GRIP", label, detail: "the opposing bump sits on the far side; it opposes the arc bumps" });
      }
    }
  }
  const share = visibleShare(scene.nearHand, rodRef);
  if (share < HAND_CHECK_BARS.nearVisibilityMin) {
    findings.push({ fault: "HAND_VISIBILITY", label: "nearHand", detail: `near hand visible outline ${(share * 100).toFixed(0)} percent, bar 70`, share });
  }
  const want = scene.namedOrder ?? DEFAULT_GRIP_ORDER;
  if (JSON.stringify(scene.order) !== JSON.stringify(want)) {
    findings.push({ fault: "HAND_ORDER", label: "scene", detail: `drawn order ${scene.order.join(",")}, named order ${want.join(",")}` });
  }
  return { ok: findings.length === 0, findings, nearVisibility: share };
}
