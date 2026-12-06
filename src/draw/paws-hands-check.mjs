// paws-hands-check.mjs — the Round 3 checker for paws and
// hands in every state. It grades the descriptors of
// paws-hands.mjs against the rules in refs/paws-hands/.
// Counts, spacing, contacts, and crossings are recomputed
// from the drawn positions, never taken from a descriptor's
// own stated summary.
//
// - TOE_COUNT: a state does not carry 4 main toes (or 4
//   grip fingers), or its extended-toe count, recomputed
//   from curl, is wrong for the state (point must be 1).
// - TOE_SPACING: the gap between adjacent toes, as centre
//   distance over toe width, sits outside the state range.
// - THUMB_PLACEMENT: the thumb is missing, sits on the
//   wrong (mirrored) side, or sits outside its per-state
//   place (low, tucked, alongside, opposite, on top).
// - WRAP_CROSSINGS: the rod grip does not show 4 finger
//   crossings with 3 rod gaps, or the ball grip does not
//   show 4 toe contacts plus the thumb contact.
// - OCCLUSION_ORDER: the draw order of a state is not the
//   recorded order for that state.
// - DISC_HAND: a grip state with no separate fingers, the
//   solid disc over the rod of Owner Correction 3.

import { PAW_BARS } from "./paws-hands.mjs";

export const EXPECTED_ORDER = Object.freeze({
  open: Object.freeze(["wrist", "palm", "toes", "thumb"]),
  relaxed: Object.freeze(["wrist", "palm", "toes", "thumb"]),
  point: Object.freeze(["wrist", "palm", "curled-toes", "thumb", "pointing-toe"]),
  wave: Object.freeze(["wrist", "palm", "toes", "thumb"]),
  "grip-rod": Object.freeze(["palm", "rod", "fingers", "thumb"]),
  "grip-ball": Object.freeze(["palm", "ball", "toes", "thumb"]),
  "hold-flat": Object.freeze(["toes-under", "object", "thumb"]),
  push: Object.freeze(["wrist", "palm", "toes", "thumb"]),
});

const EXPECTED_EXTENDED = Object.freeze({
  open: 4, relaxed: 4, wave: 4, push: 4, "hold-flat": 4, point: 1,
});

export function extendedToes(d) {
  return (d.toes ?? []).filter((t) => t.curlDeg <= PAW_BARS.extendedCurlMaxDeg);
}

export function toeSpacingRatios(d) {
  const toes = d.toes ?? [];
  const ratios = [];
  for (let i = 1; i < toes.length; i++) {
    const dist = Math.hypot(toes[i].x - toes[i - 1].x, toes[i].y - toes[i - 1].y);
    ratios.push(Math.round((dist / (2 * toes[i].rx)) * 1000) / 1000);
  }
  return ratios;
}

// Finger crossings on the rod line, recomputed: a finger
// crosses when its centre sits on the rod axis within its
// half-across span and that span is wider than the rod.
// Gaps are the bare rod segments between finger spans.
export function rodCrossings(d) {
  const rad = (d.rod.angleDeg * Math.PI) / 180;
  const ux = Math.cos(rad);
  const uy = Math.sin(rad);
  const spans = [];
  let crossings = 0;
  for (const f of d.fingers ?? []) {
    const along = (f.x - d.centre.x) * ux + (f.y - d.centre.y) * uy;
    const off = Math.abs((f.x - d.centre.x) * -uy + (f.y - d.centre.y) * ux);
    if (off < f.halfAcross && f.halfAcross > d.rod.r) {
      crossings++;
      spans.push([along - f.halfAlong, along + f.halfAlong]);
    }
  }
  spans.sort((a, b) => a[0] - b[0]);
  let gaps = 0;
  for (let i = 1; i < spans.length; i++) {
    if (spans[i][0] > spans[i - 1][1] + 0.001) gaps++;
  }
  return { crossings, gaps };
}

function ballContact(d, p) {
  const dist = Math.hypot(p.x - d.ball.x, p.y - d.ball.y);
  return Math.abs(dist - d.ball.r) <= PAW_BARS.ballContactBandToeD * 2 * p.rx;
}

export function pawsHandsCheck(descriptors, plan) {
  const findings = [];
  const push = (fault, d, detail) => findings.push({ fault, label: d.state, detail });
  for (const d of descriptors) {
    // Occlusion order, every state.
    const want = EXPECTED_ORDER[d.state];
    if (!want || JSON.stringify(d.order) !== JSON.stringify(want)) {
      push("OCCLUSION_ORDER", d, `${d.state} draw order [${(d.order ?? []).join(", ")}] is not the recorded order [${(want ?? []).join(", ")}] (R-PH10)`);
    }
    if (d.state === "grip-rod") {
      if (d.shape === "disc" || !(d.fingers?.length)) {
        push("DISC_HAND", d, "the rod grip is a solid disc with no separate fingers (Owner Correction 3)");
      }
      const fingers = d.fingers ?? [];
      if (fingers.length !== PAW_BARS.toeCount) {
        push("TOE_COUNT", d, `rod grip carries ${fingers.length} fingers, the bar is ${PAW_BARS.toeCount} (R-PH5)`);
      }
      const { crossings, gaps } = rodCrossings(d);
      if (crossings !== 4 || gaps !== 3) {
        push("WRAP_CROSSINGS", d, `rod grip shows ${crossings} finger crossings and ${gaps} rod gaps, the bar is 4 crossings and 3 gaps (R-PH5)`);
      }
      // Thumb: opposite side of the rod (positive normal
      // side, where gripHand places it), offset in range.
      if (!d.thumb) {
        push("THUMB_PLACEMENT", d, "rod grip has no thumb (R-PH4)");
      } else {
        const rad = (d.rod.angleDeg * Math.PI) / 180;
        const nx = -Math.sin(rad);
        const ny = Math.cos(rad);
        const signed = (d.thumb.x - d.centre.x) * nx + (d.thumb.y - d.centre.y) * ny;
        if (signed <= 0) {
          push("THUMB_PLACEMENT", d, `rod grip thumb sits on the finger-tip side of the rod (signed offset ${Math.round(signed * 10) / 10} px), it must close from the opposite side (R-PH4)`);
        }
        const frac = Math.abs(d.thumb.alongOffset ?? 0) / (d.gripLength ?? 1);
        if (frac < PAW_BARS.thumbOffsetFracRange[0] || frac > PAW_BARS.thumbOffsetFracRange[1]) {
          push("THUMB_PLACEMENT", d, `rod grip thumb offset ${Math.round(frac * 100) / 100} of grip length outside [${PAW_BARS.thumbOffsetFracRange.join(", ")}] (R-PH4)`);
        }
      }
      continue;
    }
    // Toe count, every non-rod state.
    const toes = d.toes ?? [];
    if (toes.length !== PAW_BARS.toeCount) {
      push("TOE_COUNT", d, `${d.state} carries ${toes.length} toes, the bar is ${PAW_BARS.toeCount} main toes (R-PH1)`);
    }
    // Extended count, where the state defines one.
    if (d.state in EXPECTED_EXTENDED) {
      const n = extendedToes(d).length;
      if (n !== EXPECTED_EXTENDED[d.state]) {
        push("TOE_COUNT", d, `${d.state} has ${n} extended toes recomputed from curl, the bar is ${EXPECTED_EXTENDED[d.state]} (R-PH8)`);
      }
    }
    // Spacing, where the state defines a range.
    const range = PAW_BARS.spacingRanges[d.state];
    if (range) {
      for (const ratio of toeSpacingRatios(d)) {
        if (ratio < range[0] || ratio > range[1]) {
          push("TOE_SPACING", d, `${d.state} toe spacing ratio ${ratio} outside [${range.join(", ")}] (R-PH2)`);
        }
      }
    }
    // Relaxed curl band.
    if (d.state === "relaxed") {
      for (const t of toes) {
        if (t.curlDeg < PAW_BARS.relaxedCurlRange[0] || t.curlDeg > PAW_BARS.relaxedCurlRange[1]) {
          push("TOE_SPACING", d, `relaxed toe curl ${t.curlDeg} deg outside [${PAW_BARS.relaxedCurlRange.join(", ")}] (R-PH9)`);
        }
      }
    }
    // Wave tilt and push wrist bands.
    if (d.state === "wave" && (d.tiltDeg < PAW_BARS.waveTiltRange[0] || d.tiltDeg > PAW_BARS.waveTiltRange[1])) {
      push("THUMB_PLACEMENT", d, `wave tilt ${d.tiltDeg} deg outside [${PAW_BARS.waveTiltRange.join(", ")}] (R-PH9)`);
    }
    if (d.state === "push" && (d.wristExtensionDeg < PAW_BARS.wristExtensionRange[0] || d.wristExtensionDeg > PAW_BARS.wristExtensionRange[1])) {
      push("THUMB_PLACEMENT", d, `push wrist extension ${d.wristExtensionDeg} deg outside [${PAW_BARS.wristExtensionRange.join(", ")}] (R-PH9)`);
    }
    // Thumb, per state.
    if (!d.thumb) {
      push("THUMB_PLACEMENT", d, `${d.state} has no thumb digit (R-PH1)`);
      continue;
    }
    const innerSign = d.side === "right" ? -1 : 1;
    const thumbInner = Math.sign(d.thumb.x - d.centre.x) === innerSign || d.thumb.side === "inner";
    if (d.state === "grip-ball") {
      if (!ballContact(d, d.thumb)) {
        push("THUMB_PLACEMENT", d, "ball grip thumb does not touch the ball circle (R-PH6)");
      }
      if (!(d.thumb.y < d.ball.y)) {
        push("THUMB_PLACEMENT", d, "ball grip thumb is not on the upper half, opposite the toes (R-PH6)");
      }
      const contacts = toes.filter((t) => ballContact(d, t)).length;
      if (contacts !== 4) {
        push("WRAP_CROSSINGS", d, `ball grip shows ${contacts} toe contacts on the ball circle, the bar is 4 plus the thumb (R-PH6)`);
      }
      for (const t of toes) {
        if (!(t.y > d.ball.y)) push("WRAP_CROSSINGS", d, "a ball grip toe sits on the upper half, the toes spread around the lower half (R-PH6)");
      }
    } else if (d.state === "hold-flat") {
      const o = d.object;
      const inside = d.thumb.x >= o.x && d.thumb.x <= o.x + o.w && d.thumb.y >= o.y && d.thumb.y <= o.y + o.h;
      if (!inside) {
        push("THUMB_PLACEMENT", d, "flat hold thumb is not on top of the object (R-PH7)");
      }
    } else {
      // Open family: the thumb must sit on the inner side.
      if (!thumbInner || (d.thumb.side && d.thumb.side !== "inner")) {
        push("THUMB_PLACEMENT", d, `${d.state} thumb is not on the inner side of the paw (R-PH3)`);
      }
      if (d.state === "open" || d.state === "wave") {
        if (!(d.thumb.y > d.centre.y)) {
          push("THUMB_PLACEMENT", d, `${d.state} thumb is not low on the palm (R-PH4)`);
        }
      }
      if (d.state === "relaxed") {
        const dist = Math.min(...toes.map((t) => Math.hypot(d.thumb.x - t.x, d.thumb.y - t.y)));
        if (dist > 0.75 * d.W) {
          push("THUMB_PLACEMENT", d, `relaxed thumb rests ${Math.round(dist * 10) / 10} px from the nearest toe, over 0.75 of hand width (R-PH4)`);
        }
      }
      if (d.state === "point") {
        const curled = toes.filter((t) => t.curlDeg > PAW_BARS.extendedCurlMaxDeg);
        const dist = Math.min(...curled.map((t) => Math.hypot(d.thumb.x - t.x, d.thumb.y - t.y)));
        if (dist > 0.55 * d.W) {
          push("THUMB_PLACEMENT", d, `point thumb is ${Math.round(dist * 10) / 10} px from the curled toes, it must tuck against them (R-PH4)`);
        }
      }
      if (d.state === "push") {
        if (d.thumb.y < d.centre.y - 0.5 * d.W || d.thumb.y > d.centre.y + 0.15 * d.W) {
          push("THUMB_PLACEMENT", d, "push thumb is not alongside the toes (R-PH4)");
        }
      }
    }
  }
  return findings;
}
