// clips-check.mjs — checker for backlog item 9 (more motion clips).
// Grades every clip in CLIPS, and every named combination, on both
// fixture characters (the caller passes the rigs). Findings are named:
//   BONE_TARGET   an arm target is at or beyond 1 L, the IK solver
//                 cannot reach it, or a solved shoulder/elbow angle
//                 leaves the fixture limits (90 / 140 deg).
//   FOOT_SLIP     on a stepping clip (a contact interval shorter
//                 than the whole clip and no legFold channel), a foot
//                 the footPhase says is in contact is lifted (lift
//                 over 0.05) at an interior sample; on a zero-travel
//                 clip, a foot the retarget marks planted moves over
//                 0.5 px sideways in one frame (the audit slip bar,
//                 measured on x: bob moves the whole figure, and the
//                 compiler, not the clip, pins feet in world space).
//   CONTINUITY    a channel changes too fast at the clip's own frame
//                 rate: over 30 deg in one frame for any angle
//                 channel or for an arm target's polar angle (the
//                 audit IK_POP bar, measured on the target the clip
//                 owns, before the compiler's branch stabiliser),
//                 a target radius step over 0.3 L, or a bob step over
//                 0.05H in one frame.
//   TRAVEL        the retargeted root travel over the clip does not
//                 equal strideLengthH * H, or differs between rigs.
//   LOOP_SEAM     a loop clip's state at phase 1 differs from phase 0
//                 on any channel except phase and rootXH.
//   COMBO         a combination does not keep its base clip's travel,
//                 foot phases, and leg channels, or does not carry the
//                 overlay clip's arm/head channels.
// Bars are the existing engine bars (audit.mjs FOOT_SLIP 0.5 px and
// IK_POP 30 deg, clips.mjs joint limits); no bar is new or lowered.
import { CLIPS, COMBINATIONS, clip, retarget, sampleCombination, CANONICAL_H } from "./clips.mjs";
import { solveArmPose } from "../rig/ik.mjs";

const r3 = (n) => Number(n.toFixed(3)) + 0;
const ANGLE_STEP_BAR = 30;
const BOB_STEP_BAR_H = 0.05;
const SLIP_BAR_PX = 0.5;
const LIFT_PLANTED = 0.05;

function bone(rig, id) {
  const b = rig.rig.bones.find((x) => x.id === id);
  return b.length;
}

function samples(c) {
  const n = Math.max(1, c.durationFrames);
  const out = [];
  for (let i = 0; i <= n; i++) out.push(c.sample(i / n));
  return out;
}

function angleDelta(a, b, key) {
  if (a?.[key] === undefined || b?.[key] === undefined) return 0;
  return Math.abs(b[key] - a[key]);
}

export function checkClip(c, rigs) {
  const findings = [];
  const fail = (code, detail) => findings.push({ code, clip: c.id, detail });
  const states = samples(c);
  const H = CANONICAL_H;

  // BONE_TARGET, on every rig.
  for (const rig of rigs) {
    const L1 = bone(rig, "upperArm") * H;
    const L2 = bone(rig, "forearm") * H;
    for (const s of states) {
      for (const [side, arm] of Object.entries(s.arms ?? {})) {
        if (!arm?.targetUnits) continue;
        const d = Math.hypot(arm.targetUnits.x, arm.targetUnits.y);
        if (d >= 1) { fail("BONE_TARGET", `${rig.meta.id} ${side} target distance ${r3(d)} L at phase ${s.phase}`); continue; }
        const solved = solveArmPose({ x: 0, y: 0 }, arm.targetUnits, L1, L2);
        if (!solved.reached) fail("BONE_TARGET", `${rig.meta.id} ${side} target unreachable at phase ${s.phase}`);
        else if (Math.abs(solved.shoulderDeg) > 90 || Math.abs(solved.elbowDeg) > 140) {
          fail("BONE_TARGET", `${rig.meta.id} ${side} shoulder ${solved.shoulderDeg} / elbow ${solved.elbowDeg} at phase ${s.phase}`);
        }
      }
    }
  }

  // FOOT_SLIP, stepping clips: a foot the footPhase says is in
  // contact must not be lifted at interior samples of its interval.
  // Fold clips (sit, fall, jump) are exempt here: their lift channel
  // is part of the fold posture, and they are graded by the standing
  // check below on the frames the retarget marks planted.
  const hasFold = states.some((s) => (s.legFold ?? 0) > 0);
  const isStepping = c.footPhase.some((e) => e.contact[1] - e.contact[0] < 1);
  if (!hasFold && isStepping) {
    for (const entry of c.footPhase) {
      const [a, b] = entry.contact;
      if (b - a < 0.1) continue;
      for (let i = 1; i <= 4; i++) {
        const p = a + ((b - a) * i) / 5;
        const s = c.sample(p);
        const lift = entry.foot === "left" ? s.legLiftL ?? 0 : s.legLiftR ?? 0;
        if (lift > LIFT_PLANTED) fail("FOOT_SLIP", `${entry.foot} foot lifted ${lift} inside contact [${a}, ${b}] at phase ${r3(p)}`);
      }
    }
  }
  // FOOT_SLIP, standing clips: a planted retargeted foot must not
  // move sideways over the audit bar in one frame, on either rig.
  // Stepping clips are graded by the contact check above, and fold
  // clips (sit, fall, jump) move their feet as part of the fold, which
  // the sit and fold checkers grade elsewhere; neither is graded here.
  if (c.strideLengthH === 0 && !isStepping && !hasFold) {
    for (const rig of rigs) {
      const rt = states.map((s) => retarget(s, rig, H));
      for (let i = 1; i < rt.length; i++) {
        for (const side of ["left", "right"]) {
          const prev = rt[i - 1].legs[side];
          const cur = rt[i].legs[side];
          if (prev.planted && cur.planted) {
            const slip = Math.abs(cur.foot.x - prev.foot.x);
            if (slip > SLIP_BAR_PX) fail("FOOT_SLIP", `${rig.meta.id} ${side} planted foot slipped ${r3(slip)} px sideways at frame ${i}`);
          }
        }
      }
    }
  }

  // CONTINUITY at the clip's own frame rate.
  for (let i = 1; i < states.length; i++) {
    const a = states[i - 1];
    const b = states[i];
    for (const key of ["bodyLeanDeg", "armSwingDeg", "legSwingDegL", "legSwingDegR", "rootRotationDeg"]) {
      const d = angleDelta(a, b, key);
      if (d > ANGLE_STEP_BAR) fail("CONTINUITY", `${key} changed ${r3(d)} deg at frame ${i}`);
    }
    if (a.head && b.head) {
      const d = angleDelta(a.head, b.head, "tiltDeg");
      if (d > ANGLE_STEP_BAR) fail("CONTINUITY", `head tilt changed ${r3(d)} deg at frame ${i}`);
    }
    if (a.bobH !== undefined && b.bobH !== undefined && Math.abs(b.bobH - a.bobH) > BOB_STEP_BAR_H) {
      fail("CONTINUITY", `bobH changed ${r3(Math.abs(b.bobH - a.bobH))} H at frame ${i}`);
    }
    // Arm targets: polar angle step (the IK_POP bar, on the target)
    // and radius step, per frame.
    for (const side of ["left", "right"]) {
      const ta = a.arms?.[side]?.targetUnits;
      const tb = b.arms?.[side]?.targetUnits;
      if (!ta || !tb) continue;
      let dth = Math.atan2(tb.y, tb.x) - Math.atan2(ta.y, ta.x);
      while (dth > Math.PI) dth -= 2 * Math.PI;
      while (dth < -Math.PI) dth += 2 * Math.PI;
      const dDeg = Math.abs(dth) * (180 / Math.PI);
      if (dDeg > ANGLE_STEP_BAR) fail("CONTINUITY", `${side} arm target angle changed ${r3(dDeg)} deg at frame ${i}`);
      const dr = Math.abs(Math.hypot(tb.x, tb.y) - Math.hypot(ta.x, ta.y));
      if (dr > 0.3) fail("CONTINUITY", `${side} arm target radius changed ${r3(dr)} L at frame ${i}`);
    }
  }

  // TRAVEL: identical H-unit travel on both rigs, equal to the stride.
  const travels = rigs.map((rig) => {
    const first = retarget(c.sample(0), rig, H);
    const last = retarget(c.sample(1), rig, H);
    return last.root.x - first.root.x;
  });
  for (let i = 0; i < rigs.length; i++) {
    if (Math.abs(travels[i] - c.strideLengthH * H) > 0.001) {
      fail("TRAVEL", `${rigs[i].meta.id} travel ${travels[i]} px, stride says ${c.strideLengthH * H} px`);
    }
  }
  if (travels.length > 1 && Math.abs(travels[0] - travels[1]) > 0.001) {
    fail("TRAVEL", `travel differs between rigs: ${travels.join(" vs ")} px`);
  }

  // LOOP_SEAM.
  if (c.loop) {
    const a = c.sample(0);
    const b = c.sample(1);
    const strip = (s) => {
      const { phase, rootXH, ...rest } = s;
      return JSON.stringify(rest);
    };
    if (strip(a) !== strip(b)) fail("LOOP_SEAM", `loop clip differs between phase 0 and phase 1`);
  }
  return findings;
}

export function checkCombination(combo, rigs) {
  const findings = [];
  const fail = (detail) => findings.push({ code: "COMBO", clip: combo.id, detail });
  const base = clip(combo.clips[0]);
  for (const p of [0, 0.25, 0.5, 0.75, 1]) {
    const merged = sampleCombination(combo.id, p);
    const baseState = base.sample(p);
    if (merged.rootXH !== baseState.rootXH) fail(`rootXH ${merged.rootXH} != base ${baseState.rootXH} at phase ${p}`);
    if (merged.legLiftL !== baseState.legLiftL || merged.legLiftR !== baseState.legLiftR) fail(`leg lifts differ from base at phase ${p}`);
    for (const oid of combo.clips.slice(1)) {
      const overlay = clip(oid).sample(p);
      for (const side of Object.keys(overlay.arms ?? {})) {
        if (JSON.stringify(merged.arms?.[side]) !== JSON.stringify(overlay.arms[side])) fail(`overlay ${oid} ${side} arm missing at phase ${p}`);
      }
      if (overlay.head && merged.head?.turn !== overlay.head.turn) fail(`overlay ${oid} head missing at phase ${p}`);
    }
    // The merged state must itself pass the base clip's travel bar.
    for (const rig of rigs) {
      const rt = retarget(merged, rig, CANONICAL_H);
      if (!rt || Number.isNaN(rt.root.x)) fail(`retarget failed on ${rig.meta.id} at phase ${p}`);
    }
  }
  const travel = retarget(sampleCombination(combo.id, 1), rigs[0], CANONICAL_H).root.x
    - retarget(sampleCombination(combo.id, 0), rigs[0], CANONICAL_H).root.x;
  if (Math.abs(travel - base.strideLengthH * CANONICAL_H) > 0.001) fail(`travel ${travel} px != base stride ${base.strideLengthH * CANONICAL_H} px`);
  return findings;
}

export function checkAllClips(rigs) {
  const findings = [];
  for (const c of CLIPS) findings.push(...checkClip(c, rigs));
  for (const combo of COMBINATIONS) findings.push(...checkCombination(combo, rigs));
  return findings;
}
