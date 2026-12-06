// feet-states-check.mjs — the Round 1 checker for feet in
// every state. It grades the descriptors of feet-states.mjs
// against the reference ranges in refs/feet-states/. Numbers
// only, named faults, no pixels.
//
// - ANKLE_PHASE: a state's ankle angle sits outside the
//   reference range recorded for that state (R-FS2, R-FS6,
//   R-FS7, R-FS8).
// - SOLE_CONTACT: a state's sole contact pattern is not the
//   pattern the references confirm for that state (R-FS3,
//   R-FS7, R-FS8).
// - TOE_DIRECTION: a walk or step toe direction sits outside
//   its per-state range, where the range is the pitch the
//   ankle range implies (R-FS4).
// - HOOK_FOOT: a swing toe points back against travel (axis
//   more than 90 degrees from the travel direction). The same
//   fault name as the limb rework checker, on purpose: it is
//   the same defect.
// - FLAT_CYCLE: a full walk cycle where every phase is
//   planted flat: no heel-only contact, no forefoot, no toe
//   off, no swing (R-FS5).
// - SIT_FOOT_MERGE: the seated pair's outline gap is under
//   the owner's 0.05 of U bar (R-FS7).

import { FEET_STATE_BARS, WALK_PHASES } from "./feet-states.mjs";

const phaseById = new Map(WALK_PHASES.map((p) => [p.id, p]));

function label(d) {
  return d.phase ?? d.role ?? d.view ?? d.state;
}

export function feetStatesCheck(descriptors) {
  const findings = [];
  for (const d of descriptors) {
    const name = label(d);
    if (d.ankleDeg < d.ankleRange[0] || d.ankleDeg > d.ankleRange[1]) {
      findings.push({
        fault: "ANKLE_PHASE",
        label: name,
        detail: `ankle ${d.ankleDeg} deg outside the reference range [${d.ankleRange[0]}, ${d.ankleRange[1]}] for ${name}`,
      });
    }
    if (d.state === "walk") {
      const phase = phaseById.get(d.phase);
      if (phase && d.contact !== phase.contact) {
        findings.push({
          fault: "SOLE_CONTACT",
          label: name,
          detail: `sole contact "${d.contact}" at ${name}, the confirmed pattern is "${phase.contact}"`,
        });
      }
      // Toe direction in profile is the pitch the ankle range
      // implies: toeDir must sit between the pitches of the
      // two range ends.
      const lo = -phase.range[1];
      const hi = -phase.range[0];
      if (d.contact === "none" && Math.abs(d.toeDirDeg) > FEET_STATE_BARS.hookBackDeg) {
        findings.push({
          fault: "HOOK_FOOT",
          label: name,
          detail: `swing toe points back against travel: toe direction ${d.toeDirDeg} deg at ${name}`,
        });
      } else if (d.toeDirDeg < lo || d.toeDirDeg > hi) {
        findings.push({
          fault: "TOE_DIRECTION",
          label: name,
          detail: `toe direction ${d.toeDirDeg} deg outside [${lo}, ${hi}] for ${name}`,
        });
      }
    }
    if (d.state === "step-up") {
      const want = d.role === "lead" ? "flat-on-step" : "toe";
      if (d.contact !== want) {
        findings.push({
          fault: "SOLE_CONTACT",
          label: name,
          detail: `step-up ${d.role} contact "${d.contact}", the confirmed pattern is "${want}"`,
        });
      }
    }
    if (d.state === "sit" && d.outlineGapU != null && d.outlineGapU < FEET_STATE_BARS.sitOutlineGapMinU) {
      findings.push({
        fault: "SIT_FOOT_MERGE",
        label: name,
        detail: `seated outline gap ${d.outlineGapU} of U under the ${FEET_STATE_BARS.sitOutlineGapMinU} of U bar`,
      });
    }
  }
  // The cycle-level defect: grade a complete set of 8 walk
  // phases as one cycle.
  const walk = descriptors.filter((d) => d.state === "walk");
  const phasesSeen = new Set(walk.map((d) => d.phase));
  if (WALK_PHASES.every((p) => phasesSeen.has(p.id)) && walk.every((d) => d.contact === "flat")) {
    findings.push({
      fault: "FLAT_CYCLE",
      label: "walk-cycle",
      detail: "every walk phase is planted flat: no heel contact, no heel lift, no toe off, no swing",
    });
  }
  return findings;
}
