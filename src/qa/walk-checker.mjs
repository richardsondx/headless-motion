// Walk checker v1 (SV-3, self-verification loop).
//
// One checker that reads SV-1 rig telemetry (src/rig/telemetry.mjs,
// schema hme.telemetry/1.0) and tests a 24-frame in-place walk cycle
// against the bars in the self-verification design (design.md, "The
// walk-cycle pilot"). It never looks at pixels and never calls a
// render good: the verdict is "specified checks passed", "failed",
// or "not_testable", with one named failure per broken bar.
//
// Domain: flat 2D, side view, 24 fps, 854 by 480 previs, rig v2,
// in-place cycle with a declared travel speed (the pilot domain card).
//
// Frame conventions, stated once and used everywhere below:
//   - Telemetry frames are 0-based. The design's 1-based contact
//     frames 1 and 13 are frames 0 and 12 here, and every design
//     timing window is converted the same way (subtract 1).
//   - Stored joint x is world x: it already includes the travel
//     advance (travelSpeedPxPerFrame * frame). A planted foot is
//     stationary in world x, so foot slip is measured on stored x.
//   - Every other x measurement uses body-frame x (stored x minus
//     the travel advance), the frame the character walks in.
//   - L is leg length: hip to knee plus knee to ankle, median over
//     the cycle. Ratios use L, per the design.
//
// Bars (design.md, pilot spec):
//   phases    contact, down, passing, up present, in order, in each
//             step; contacts at frames 0 and 12, plus or minus 1
//   timing    down at contact+1..+3, passing at +5..+7, up at +6..+9
//   slip      planted support point drifts at most 1 px in total
//             over the whole planted interval, every planted frame
//   ground    no heel or toe more than 0.5 px under the ground line
//   hip bob   peak to peak pelvis height change 2.5% to 6% of L,
//             lowest at a down frame, highest at an up frame
//   arms      wrist vs opposite ankle correlation at least 0.8,
//             wrist vs same-side ankle at most -0.5 (body-frame x,
//             relative to the pelvis)
//   stance    each foot planted 55% to 65% of the cycle; double
//             support 1 to 3 frames per step; no frame with no foot
//             planted
//   continuity  no joint moves more than 4 px in one frame
//             (body frame, seam frame included when present)
//   knees     knee never bends past straight: the knee stays on or
//             in front of (+x of) the hip to ankle line
//   loop seam frame 25 (index 24) matches frame 1 (index 0) within
//             0.5 px on every joint, body frame; checked when the
//             telemetry carries the seam frame
//   bones     bone length variance at or under 0.1%
//
// A telemetry file that fails SV-1 validation is refused up front:
// the verdict is "not_testable", never a pass and never a fail of
// the walk itself.
import { validateTelemetry, REQUIRED_JOINTS } from "../rig/telemetry.mjs";

export const WALK_CHECKER_VERSION = "walk-checker/1.0";
export const CYCLE_FRAMES = 24;

// A foot counts as planted when both heel and toe sit within this
// many px of the ground line. Planted feet in telemetry land exactly
// on the line; a swinging foot is at least 2 px clear in any cycle
// that respects the continuity bar, so 0.75 px separates the two.
const PLANTED_TOLERANCE_PX = 0.75;

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const fmt = (n) => Number(n.toFixed(3)) + 0;

function pearson(xs, ys) {
  const n = xs.length;
  const mx = xs.reduce((s, v) => s + v, 0) / n;
  const my = ys.reduce((s, v) => s + v, 0) / n;
  let num = 0, dx = 0, dy = 0;
  for (let i = 0; i < n; i++) {
    num += (xs[i] - mx) * (ys[i] - my);
    dx += (xs[i] - mx) ** 2;
    dy += (ys[i] - my) ** 2;
  }
  if (dx === 0 || dy === 0) return 0; // no travel, no opposition to measure
  return num / Math.sqrt(dx * dy);
}

/**
 * Check one walk cycle telemetry object.
 *
 * @param {object} telemetry hme.telemetry/1.0 object (SV-1)
 * @param {object} [opts] {cycleFrames} defaults to 24
 * @returns {{verdict:string, checker:string, failures:Array,
 *   measurements:object}} failures carry {code, check, message,
 *   measured, bar}; check names the bar in plain words.
 */
export function checkWalk(telemetry, opts = {}) {
  const cycleFrames = opts.cycleFrames ?? CYCLE_FRAMES;
  const failures = [];
  const fail = (code, check, message, measured, bar) =>
    failures.push({ code, check, message, measured, bar });

  const { errors } = validateTelemetry(telemetry ?? {});
  if (errors.length || !telemetry?.frames?.length) {
    return {
      verdict: "not_testable",
      checker: WALK_CHECKER_VERSION,
      failures: [{
        code: "NOT_TESTABLE", check: "telemetry completeness",
        message: `telemetry failed SV-1 validation: ${errors.map((e) => `${e.code} ${e.path}`).join("; ") || "no frames"}`,
        measured: errors.length, bar: "0 validation errors",
      }],
      measurements: {},
    };
  }
  if (telemetry.frames.length < cycleFrames) {
    return {
      verdict: "not_testable",
      checker: WALK_CHECKER_VERSION,
      failures: [{
        code: "NOT_TESTABLE", check: "cycle length",
        message: `telemetry has ${telemetry.frames.length} frames, a walk cycle needs ${cycleFrames}`,
        measured: telemetry.frames.length, bar: `${cycleFrames} frames`,
      }],
      measurements: {},
    };
  }

  const v = telemetry.travelSpeedPxPerFrame;
  const ground = telemetry.groundLineY;
  const frames = telemetry.frames.slice(0, cycleFrames);
  // Body-frame joints: x with the travel advance removed.
  const body = frames.map((fr, f) => {
    const out = {};
    for (const name of REQUIRED_JOINTS) {
      const j = fr.joints[name];
      out[name] = { x: j.x - v * f, y: j.y };
    }
    return out;
  });
  const seam = telemetry.frames.length > cycleFrames ? telemetry.frames[cycleFrames] : null;
  const seamBody = seam
    ? Object.fromEntries(REQUIRED_JOINTS.map((name) => {
        const j = seam.joints[name];
        return [name, { x: j.x - v * cycleFrames, y: j.y }];
      }))
    : null;

  const measurements = {};

  // --- leg length L -------------------------------------------------
  const legLens = [];
  for (const fr of body) {
    for (const s of ["L", "R"]) {
      legLens.push(dist(fr[`hip${s}`], fr[`knee${s}`]) + dist(fr[`knee${s}`], fr[`ankle${s}`]));
    }
  }
  legLens.sort((a, b) => a - b);
  const L = legLens[Math.floor(legLens.length / 2)];
  measurements.legLengthPx = fmt(L);

  // --- planted, contacts, stance ------------------------------------
  const planted = { L: [], R: [] };
  for (let f = 0; f < cycleFrames; f++) {
    for (const s of ["L", "R"]) {
      const j = frames[f].joints;
      planted[s][f] = j[`heel${s}`].y >= ground - PLANTED_TOLERANCE_PX
        && j[`toe${s}`].y >= ground - PLANTED_TOLERANCE_PX;
    }
  }
  const contacts = { L: [], R: [] };
  for (const s of ["L", "R"]) {
    for (let f = 0; f < cycleFrames; f++) {
      if (planted[s][f] && !planted[s][(f + cycleFrames - 1) % cycleFrames]) contacts[s].push(f);
    }
  }
  measurements.contacts = contacts;
  measurements.stanceShare = {
    L: fmt(planted.L.filter(Boolean).length / cycleFrames),
    R: fmt(planted.R.filter(Boolean).length / cycleFrames),
  };
  for (const s of ["L", "R"]) {
    const share = planted[s].filter(Boolean).length / cycleFrames;
    if (share < 0.55 || share > 0.65) {
      fail("STANCE_SHARE", "stance share",
        `foot ${s} is planted for ${fmt(share * 100)}% of the cycle`,
        fmt(share), "0.55 to 0.65 of the cycle");
    }
  }
  const noSupport = [];
  for (let f = 0; f < cycleFrames; f++) if (!planted.L[f] && !planted.R[f]) noSupport.push(f);
  if (noSupport.length) {
    fail("NO_SUPPORT", "stance share",
      `no foot is planted on frame(s) ${noSupport.join(", ")}: that is a hop, not a walk`,
      noSupport, "every frame has a planted foot");
  }

  // --- phases ---------------------------------------------------------
  // One step per contact. Steps are checked in contact order across
  // both feet; the design expects exactly two steps per cycle.
  const steps = [
    ...contacts.L.map((c) => ({ side: "L", contact: c })),
    ...contacts.R.map((c) => ({ side: "R", contact: c })),
  ].sort((a, b) => a.contact - b.contact);
  measurements.steps = steps;
  if (steps.length !== 2) {
    const missing = [];
    if (!contacts.L.length) missing.push("left foot contact (the left foot never plants and lifts in a cycle)");
    if (!contacts.R.length) missing.push("right foot contact (the right foot never plants and lifts in a cycle)");
    fail("PHASE_MISSING", "phases",
      `a 24 frame walk cycle has 2 steps (one contact per foot); found ${steps.length} contact(s)`
        + (missing.length ? `. Missing: ${missing.join("; ")}` : "")
        + ". Without contacts the down, passing, and up phases cannot exist.",
      steps.length, "2 contacts, one per foot");
  } else {
    if (steps[0].contact > 1 && steps[0].contact < cycleFrames - 1) {
      fail("PHASE_TIMING", "phase timing",
        `first contact is at frame ${steps[0].contact}, the cycle must start on a contact`,
        steps[0].contact, "frame 0 plus or minus 1");
    }
    const spacing = steps[1].contact - steps[0].contact;
    if (Math.abs(spacing - cycleFrames / 2) > 1) {
      fail("PHASE_TIMING", "phase timing",
        `contacts are ${spacing} frames apart, the two steps of a cycle are half a cycle apart`,
        spacing, `${cycleFrames / 2} plus or minus 1`);
    }
    // Double support per step: frames from this contact until the
    // other foot lifts, counted on planted overlap near the contact.
    for (const step of steps) {
      let ds = 0;
      for (let k = 0; k < cycleFrames / 2; k++) {
        const f = (step.contact + k) % cycleFrames;
        if (planted.L[f] && planted.R[f]) ds++;
        else break;
      }
      step.doubleSupport = ds;
      if (ds < 1 || ds > 3) {
        fail("DOUBLE_SUPPORT", "stance share",
          `double support after the frame ${step.contact} contact lasts ${ds} frames`,
          ds, "1 to 3 frames per step");
      }
    }
  }

  const at = (base, off) => (base + off) % cycleFrames;
  const phaseFrames = [];
  for (const step of steps) {
    const c = step.contact;
    // down: lowest pelvis (largest y) in the first half of the step
    let down = null, downY = -Infinity;
    for (let k = 0; k <= 5; k++) {
      const y = body[at(c, k)].pelvis.y;
      if (y > downY) { downY = y; down = k; }
    }
    // passing: ankles closest in body-frame x in the middle of the step
    let passing = null, passD = Infinity;
    for (let k = 3; k <= 9; k++) {
      const d = Math.abs(body[at(c, k)].ankleL.x - body[at(c, k)].ankleR.x);
      if (d < passD) { passD = d; passing = k; }
    }
    // up: highest pelvis (smallest y) in the second half of the step
    let up = null, upY = Infinity;
    for (let k = 5; k <= 11; k++) {
      const y = body[at(c, k)].pelvis.y;
      if (y < upY) { upY = y; up = k; }
    }
    phaseFrames.push({ side: step.side, contact: c, down, passing, up });
    if (!(down >= 1 && down <= 3)) {
      fail("PHASE_MISSING", "phases",
        `step at frame ${c}: no down phase at contact+1 to +3 (lowest pelvis is at contact+${down}). Missing phase: down`,
        down, "down at contact+1 to +3");
    }
    if (!(passing >= 5 && passing <= 7)) {
      fail("PHASE_MISSING", "phases",
        `step at frame ${c}: no passing phase at contact+5 to +7 (ankles come closest at contact+${passing}). Missing phase: passing`,
        passing, "passing at contact+5 to +7");
    }
    if (!(up >= 6 && up <= 9)) {
      fail("PHASE_MISSING", "phases",
        `step at frame ${c}: no up phase at contact+6 to +9 (highest pelvis is at contact+${up}). Missing phase: up`,
        up, "up at contact+6 to +9");
    }
    if (down !== null && passing !== null && up !== null && !(down < passing && passing < up)) {
      fail("PHASE_ORDER", "phases",
        `step at frame ${c}: phases out of order (down +${down}, passing +${passing}, up +${up})`,
        [down, passing, up], "contact, down, passing, up in order");
    }
  }
  measurements.phases = phaseFrames;

  // --- foot slip over the whole planted interval ----------------------
  // Support point: midpoint of heel and toe, stored (world) x. Every
  // planted frame counts, never the endpoints only.
  let worstSlip = 0, worstSlipSide = null;
  for (const s of ["L", "R"]) {
    for (const c of contacts[s]) {
      const xs = [];
      for (let k = 0; k < cycleFrames; k++) {
        const af = c + k;
        const f = af % cycleFrames;
        if (!planted[s][f]) break;
        const j = frames[f].joints;
        // An interval that wraps past the cycle end continues into
        // the next cycle iteration, whose travel advance is one full
        // cycle further along. Add it back so the wrapped frames sit
        // in the same world span as the frames before the wrap.
        const wrapAdvance = af >= cycleFrames ? v * cycleFrames : 0;
        xs.push((j[`heel${s}`].x + j[`toe${s}`].x) / 2 + wrapAdvance);
      }
      if (xs.length) {
        const slip = Math.max(...xs) - Math.min(...xs);
        if (slip > worstSlip) { worstSlip = slip; worstSlipSide = s; }
      }
    }
  }
  measurements.footSlipPx = fmt(worstSlip);
  if (worstSlip > 1) {
    fail("FOOT_SLIP", "foot slip",
      `the planted foot ${worstSlipSide} support point drifts ${fmt(worstSlip)} px over its planted interval`,
      fmt(worstSlip), "at most 1 px over the whole planted interval");
  }

  // --- ground penetration ---------------------------------------------
  let worstPen = 0;
  for (const fr of frames) {
    for (const s of ["L", "R"]) {
      for (const part of ["heel", "toe"]) {
        worstPen = Math.max(worstPen, fr.joints[`${part}${s}`].y - ground);
      }
    }
  }
  measurements.groundPenetrationPx = fmt(worstPen);
  if (worstPen > 0.5) {
    fail("GROUND_PENETRATION", "ground",
      `a foot goes ${fmt(worstPen)} px under the ground line`,
      fmt(worstPen), "at most 0.5 px under the ground line");
  }

  // --- hip bob ----------------------------------------------------------
  const pelvisYs = body.map((fr) => fr.pelvis.y);
  const bobPx = Math.max(...pelvisYs) - Math.min(...pelvisYs);
  const bobRatio = bobPx / L;
  measurements.hipBob = { px: fmt(bobPx), ratioOfLeg: fmt(bobRatio) };
  if (bobRatio < 0.025 || bobRatio > 0.06) {
    fail("HIP_BOB", "hip bob",
      `pelvis height changes ${fmt(bobPx)} px peak to peak, ${fmt(bobRatio * 100)}% of leg length`,
      fmt(bobRatio), "2.5% to 6% of leg length");
  }

  // --- arm opposition ---------------------------------------------------
  const rel = (name) => body.map((fr) => fr[name].x - fr.pelvis.x);
  const arm = {
    wristLvsAnkleR: fmt(pearson(rel("wristL"), rel("ankleR"))),
    wristLvsAnkleL: fmt(pearson(rel("wristL"), rel("ankleL"))),
    wristRvsAnkleL: fmt(pearson(rel("wristR"), rel("ankleL"))),
    wristRvsAnkleR: fmt(pearson(rel("wristR"), rel("ankleR"))),
  };
  measurements.armOpposition = arm;
  if (arm.wristLvsAnkleR < 0.8 || arm.wristRvsAnkleL < 0.8
    || arm.wristLvsAnkleL > -0.5 || arm.wristRvsAnkleR > -0.5) {
    fail("ARM_OPPOSITION", "arm opposition",
      `wrists do not swing against the opposite legs (wristL vs ankleR ${arm.wristLvsAnkleR}, wristR vs ankleL ${arm.wristRvsAnkleL}, same-side ${arm.wristLvsAnkleL} and ${arm.wristRvsAnkleR})`,
      arm, "opposite side at least 0.8, same side at most -0.5");
  }

  // --- continuity ---------------------------------------------------------
  let worstStep = 0, worstStepAt = null;
  const seq = seamBody ? [...body, seamBody] : body;
  for (let f = 1; f < seq.length; f++) {
    for (const name of REQUIRED_JOINTS) {
      const d = dist(seq[f][name], seq[f - 1][name]);
      if (d > worstStep) { worstStep = d; worstStepAt = { joint: name, frame: f % cycleFrames }; }
    }
  }
  measurements.continuityPx = fmt(worstStep);
  if (worstStep > 4) {
    fail("CONTINUITY", "continuity",
      `joint ${worstStepAt.joint} moves ${fmt(worstStep)} px in one frame (frame ${worstStepAt.frame})`,
      fmt(worstStep), "at most 4 px per frame");
  }

  // --- knees ----------------------------------------------------------------
  // Signed distance of the knee from the hip to ankle line, positive
  // when the knee sits in front (+x). A negative value beyond a small
  // tolerance means the knee bent past straight (angle over 180).
  let worstKnee = Infinity, worstKneeAt = null;
  for (let f = 0; f < cycleFrames; f++) {
    for (const s of ["L", "R"]) {
      const hip = body[f][`hip${s}`], knee = body[f][`knee${s}`], ankle = body[f][`ankle${s}`];
      const vx = ankle.x - hip.x, vy = ankle.y - hip.y;
      const len = Math.hypot(vx, vy) || 1;
      // Cross product of (knee - hip) with (ankle - hip), over the
      // leg length: positive when the knee sits in front (+x) of the
      // hip to ankle line, negative when it bends behind it.
      const front = ((knee.x - hip.x) * vy - (knee.y - hip.y) * vx) / len;
      if (front < worstKnee) { worstKnee = front; worstKneeAt = { side: s, frame: f }; }
    }
  }
  measurements.kneeFrontPx = fmt(worstKnee);
  if (worstKnee < -0.5) {
    fail("KNEE_LIMIT", "knee limit",
      `knee ${worstKneeAt.side} bends ${fmt(-worstKnee)} px behind the hip to ankle line at frame ${worstKneeAt.frame} (past straight)`,
      fmt(worstKnee), "knee on or in front of the hip to ankle line");
  }

  // --- loop seam --------------------------------------------------------------
  if (seamBody) {
    let worstSeam = 0;
    for (const name of REQUIRED_JOINTS) worstSeam = Math.max(worstSeam, dist(seamBody[name], body[0][name]));
    measurements.loopSeamPx = fmt(worstSeam);
    if (worstSeam > 0.5) {
      fail("LOOP_SEAM", "loop seam",
        `frame 25 differs from frame 1 by up to ${fmt(worstSeam)} px`,
        fmt(worstSeam), "at most 0.5 px on every joint");
    }
  } else {
    measurements.loopSeamPx = null;
  }

  // --- bone variance ------------------------------------------------------------
  const bonePairs = [
    ["hipL", "kneeL"], ["kneeL", "ankleL"], ["hipR", "kneeR"], ["kneeR", "ankleR"],
    ["shoulderL", "elbowL"], ["elbowL", "wristL"], ["shoulderR", "elbowR"], ["elbowR", "wristR"],
  ];
  let worstVar = 0, worstBone = null;
  for (const [a, b] of bonePairs) {
    const lens = body.map((fr) => dist(fr[a], fr[b]));
    const mean = lens.reduce((s, x) => s + x, 0) / lens.length;
    const variance = (Math.max(...lens) - Math.min(...lens)) / mean;
    if (variance > worstVar) { worstVar = variance; worstBone = `${a}-${b}`; }
  }
  measurements.boneVariance = fmt(worstVar);
  if (worstVar > 0.001) {
    fail("BONE_VARIANCE", "bone truth",
      `bone ${worstBone} length varies ${fmt(worstVar * 100)}% across the cycle`,
      fmt(worstVar), "variance at or under 0.1%");
  }

  return {
    verdict: failures.length ? "failed" : "specified checks passed",
    checker: WALK_CHECKER_VERSION,
    failures,
    measurements,
  };
}
