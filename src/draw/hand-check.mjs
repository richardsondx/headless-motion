// hand-check.mjs — DV-2 checker, reworked Dec 5, 2026 (Correction 3).
// Bars: HAND_SHAPE (pad, bumps, grip aspect >=1.3, wrist taper
// <=0.8), HAND_GRIP (centre on axis <=2px, >=3 finger crossings
// on the rod line with rod visible in gaps, thumb opposed and
// offset), HAND_VISIBILITY (>=70%), HAND_ORDER.
import { HAND_RULES, DEFAULT_GRIP_ORDER } from "./hand.mjs";
export const HAND_CHECK_BARS = Object.freeze({
  gripErrorPx: 2, nearVisibilityMin: 0.7, arcTolPx: 2,
  bumpPadRatioMin: 0.35, bumpPadRatioMax: 0.65,
  gripAspectMin: 1.3, wristFracMax: 0.8, minFingerCrossings: 3,
  minGapPx: 3, thumbOffsetMinFrac: 0.15,
});
const distToAxis = (p, rod) => {
  const rad = (rod.angleDeg * Math.PI) / 180;
  const nx = -Math.sin(rad), ny = Math.cos(rad);
  return (p.x - rod.x) * nx + (p.y - rod.y) * ny;
};
const alongAxis = (p, rod) => {
  const rad = (rod.angleDeg * Math.PI) / 180;
  return (p.x - rod.x) * Math.cos(rad) + (p.y - rod.y) * Math.sin(rad);
};
function checkShape(hand, findings, label) {
  if (!hand.pad) findings.push({ fault: "HAND_SHAPE", label, detail: "no pad" });
  else if (!(hand.pad.rx > hand.pad.ry)) findings.push({ fault: "HAND_SHAPE", label, detail: `pad ${hand.pad.rx*2} by ${hand.pad.ry*2} is not wider than tall` });
  if (!Array.isArray(hand.bumps) || hand.bumps.length > HAND_RULES.maxBumps) {
    findings.push({ fault: "HAND_SHAPE", label, detail: `bump count ${hand.bumps && hand.bumps.length}` }); return;
  }
  if (hand.pad) for (const b of hand.bumps) {
    const ratio = (b.rx*2)/(hand.pad.rx*2);
    if (ratio < HAND_CHECK_BARS.bumpPadRatioMin || ratio > HAND_CHECK_BARS.bumpPadRatioMax)
      findings.push({ fault: "HAND_SHAPE", label, detail: `bump width is ${ratio.toFixed(2)} of pad width` });
  }
  if (!hand.grip) {
    const arcR = hand.w * HAND_RULES.arcRadiusFrac;
    for (const b of hand.bumps) {
      const d = Math.hypot(b.x-hand.centre.x, b.y-hand.centre.y);
      if (Math.abs(d-arcR) > HAND_CHECK_BARS.arcTolPx) findings.push({ fault: "HAND_SHAPE", label, detail: `bump at ${d.toFixed(1)} px from centre, arc ${arcR.toFixed(1)}` });
    }
    // Wrist taper (plain/open hand only; grip hands use aspect).
    if (hand.wristWidth != null && hand.palmWidth) {
      if (hand.wristWidth > HAND_CHECK_BARS.wristFracMax * hand.palmWidth)
        findings.push({ fault: "HAND_SHAPE", label, detail: `wrist width ${hand.wristWidth} is over 0.8 of palm width ${hand.palmWidth}` });
    }
  } else if (hand.outline) {
    // Grip aspect: outline length along rod vs width across it.
    const aligned = hand.outline.angleDeg != null && Math.abs(((hand.outline.angleDeg - hand.grip.rodAngleDeg)%180+180)%180) < 5;
    const along = aligned ? hand.outline.rx*2 : hand.outline.ry*2;
    const across = aligned ? hand.outline.ry*2 : hand.outline.rx*2;
    const aspect = along/across;
    if (aspect < HAND_CHECK_BARS.gripAspectMin) findings.push({ fault: "HAND_SHAPE", label, detail: `grip outline aspect ${aspect.toFixed(2)}, bar 1.3` });
  }
}
function visibleShare(hand, rod) {
  if (!hand.outline) return 0;
  const o = hand.outline; let visible=0; const N=128;
  const rot = ((o.angleDeg??0)*Math.PI)/180, cr=Math.cos(rot), sr=Math.sin(rot);
  for (let i=0;i<N;i++){ const a=(i/N)*Math.PI*2;
    const lx=Math.cos(a)*o.rx, ly=Math.sin(a)*o.ry;
    const p={x:o.cx+lx*cr-ly*sr, y:o.cy+lx*sr+ly*cr};
    if (Math.abs(distToAxis(p,rod))>=rod.r) visible++; }
  return visible/N;
}
// Count covered runs and gaps on the rod line through the hand.
export function rodLineCoverage(hand, rod) {
  const extent = hand.outline ? Math.max(hand.outline.rx, hand.outline.ry) : hand.w/2;
  const covers = (t) => {
    const rad=(rod.angleDeg*Math.PI)/180;
    const p={x:hand.centre.x+Math.cos(rad)*t, y:hand.centre.y+Math.sin(rad)*t};
    if (hand.fingers && hand.fingers.length) {
      return hand.fingers.some(f=>{
        const dx=p.x-f.x, dy=p.y-f.y; const fr=((f.angleDeg-90)*Math.PI)/180;
        const lx=dx*Math.cos(fr)+dy*Math.sin(fr), ly=-dx*Math.sin(fr)+dy*Math.cos(fr);
        // finger local: x along rod = halfAlong axis after rotation calc: use ellipse eq with halfAlong along rod, halfAcross across
        const ar=(rod.angleDeg*Math.PI)/180;
        const ax=dx*Math.cos(ar)+dy*Math.sin(ar), ay=-dx*Math.sin(ar)+dy*Math.cos(ar);
        return (ax*ax)/(f.halfAlong*f.halfAlong)+(ay*ay)/(f.halfAcross*f.halfAcross)<=1;
      });
    }
    if (!hand.outline) return false;
    const o=hand.outline; const dx=p.x-o.cx, dy=p.y-o.cy; const ar=(rod.angleDeg*Math.PI)/180;
    const ax=dx*Math.cos(ar)+dy*Math.sin(ar), ay=-dx*Math.sin(ar)+dy*Math.cos(ar);
    const alongR = (o.angleDeg!=null && Math.abs(((o.angleDeg-rod.angleDeg)%180+180)%180)<5)?o.rx:o.ry;
    const acrossR = alongR===o.rx?o.ry:o.rx;
    return (ax*ax)/(alongR*alongR)+(ay*ay)/(acrossR*acrossR)<=1;
  };
  let crossings=0, gaps=0, inRun=false, gapLen=0, seenCover=false;
  for (let t=-extent; t<=extent; t+=1) {
    const c=covers(t);
    if (c && !inRun){crossings++; inRun=true; if(seenCover&&gapLen>=HAND_CHECK_BARS.minGapPx) gaps++; gapLen=0; seenCover=true;}
    else if(!c && inRun){inRun=false; gapLen=1;}
    else if(!c && seenCover){gapLen++;}
  }
  return {crossings, gaps};
}
export function checkHand(hand){ const f=[]; checkShape(hand,f,hand.side??"plain"); return {ok:f.length===0, findings:f}; }
export function checkGripScene(scene){
  const findings=[]; const rodRef={x:scene.rod.p1.x,y:scene.rod.p1.y,angleDeg:scene.rod.angleDeg,r:scene.rod.r};
  for (const [label,hand] of [["farHand",scene.farHand],["nearHand",scene.nearHand]]) {
    checkShape(hand,findings,label);
    const err=Math.abs(distToAxis(hand.centre,rodRef));
    if (err>HAND_CHECK_BARS.gripErrorPx) findings.push({fault:"HAND_GRIP",label,detail:`grip error ${err.toFixed(1)} px, bar 2`});
    if (hand.grip) {
      const cov=rodLineCoverage(hand,rodRef);
      if (cov.crossings < HAND_CHECK_BARS.minFingerCrossings || cov.gaps < cov.crossings-1)
        findings.push({fault:"HAND_GRIP",label,detail:`rod line crossings ${cov.crossings}, gaps ${cov.gaps}; bar at least 3 crossings with rod visible in gaps (a solid disc fails)`});
      if (hand.fingers) for (const fg of hand.fingers) {
        if (Math.abs(distToAxis(fg,rodRef)) > 1) { findings.push({fault:"HAND_GRIP",label,detail:"a finger does not cross the rod axis"}); break; }
      }
      // Thumb: opposite side from finger curl (near side, +), pad near, thumb offset along rod.
      if (!hand.thumb) findings.push({fault:"HAND_GRIP",label,detail:"no thumb shape"});
      else {
        if (!(distToAxis(hand.thumb,rodRef)>0)) findings.push({fault:"HAND_GRIP",label,detail:"the thumb sits on the finger side of the rod; the thumb opposes the fingers"});
        const rowCentre = hand.fingers&&hand.fingers.length ? hand.fingers.reduce((s,f)=>s+f.alongOffset,0)/hand.fingers.length : 0;
        const off = Math.abs((hand.thumb.alongOffset??alongAxis(hand.thumb,rodRef)-alongAxis(hand.centre,rodRef)) - rowCentre);
        const minOff = HAND_CHECK_BARS.thumbOffsetMinFrac * (hand.gripLength??hand.w);
        if (off < minOff) findings.push({fault:"HAND_GRIP",label,detail:`thumb offset along rod ${off.toFixed(1)} px, bar ${minOff.toFixed(1)}`});
      }
      if (hand.pad && !(distToAxis(hand.pad,rodRef)>0)) findings.push({fault:"HAND_GRIP",label,detail:"the pad sits on the far side of the rod"});
      if (hand.dew && hand.thumb && !(distToAxis(hand.dew,rodRef)>0)) findings.push({fault:"HAND_GRIP",label,detail:"the opposing bump sits on the far side"});
    }
  }
  const share=visibleShare(scene.nearHand,rodRef);
  if (share<HAND_CHECK_BARS.nearVisibilityMin) findings.push({fault:"HAND_VISIBILITY",label:"nearHand",detail:`near hand visible outline ${(share*100).toFixed(0)} percent, bar 70`,share});
  const want=scene.namedOrder??DEFAULT_GRIP_ORDER;
  if (JSON.stringify(scene.order)!==JSON.stringify(want)) findings.push({fault:"HAND_ORDER",label:"scene",detail:`drawn order ${scene.order.join(",")}, named order ${want.join(",")}`});
  return {ok:findings.length===0, findings, nearVisibility:share};
}
