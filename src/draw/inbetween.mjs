// inbetween.mjs — the tween rebuilt as an inbetweener (MotionBricks
// insight 1). Four prior poses plus one to four target poses fill a
// move, so continuity comes from history, not hand keys. Stiff poses
// come from isolated authoring with no momentum; the incoming tangent
// comes from the priors, so the motion keeps its velocity into the
// transition.
//
// This is a deterministic solver, not a learned model: no model
// anywhere in the path. Duration comes from a rule (distance over
// speed), not from a model. A hop arc is a ballistic parabola with
// an authored apex height, not a learned trajectory.
//
// Coordinates: positions are node offsets in scene (meta) px.
// Feet are world foot x in scene px, with a contact channel 0 to 1
// per foot per frame. A planted foot holds its contact x: the
// inbetweener outputs the pin, and the rig honours it (rig pins).
// The scene builder converts world foot x to figure px.
//
// Sources: motionbricks-study.md insights 1, 4, 6.

const r3 = (n) => Math.round(n * 1000) / 1000;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

const CONTROL_KEYS = [
  "headTurn", "headTilt", "bodyLean", "bodyTurn",
  "armRaiseL", "armRaiseR", "armSwingL", "armSwingR",
  "legLiftL", "legLiftR", "legFold", "squashStretch",
  "mouthOpen", "eyeClose", "tailCurl",
];

// The hop height that earns a full stretch. A hop this tall, from
// the floor, fills the frame budget: node top 270 px minus the
// stretch allowance. Smaller hops stretch less, in proportion.
const STRETCH_REF = 145;

function fail(msg) {
  throw new Error(`INBETWEEN: ${msg}`);
}

function checkPose(pose, where) {
  if (!pose || typeof pose !== "object") fail(`${where} must be a pose object`);
  if (!pose.params || typeof pose.params !== "object") fail(`${where} needs params (a rig 0-1 set)`);
  if (!pose.position || typeof pose.position.x !== "number" || typeof pose.position.y !== "number")
    fail(`${where} needs position {x, y} in scene px`);
  for (const foot of ["left", "right"]) {
    const f = pose.feet?.[foot];
    if (!f || typeof f.x !== "number" || typeof f.contact !== "number")
      fail(`${where} needs feet.${foot} {x, contact}; output must hold foot contacts or the move fails`);
    if (f.contact < 0 || f.contact > 1) fail(`${where} feet.${foot}.contact must be 0 to 1, got ${f.contact}`);
  }
  for (const k of Object.keys(pose.params)) {
    const v = pose.params[k];
    if (typeof v !== "number" || v < 0 || v > 1) fail(`${where} params.${k} must be 0 to 1, got ${v}`);
  }
}

// Cubic Hermite basis at s in [0, 1].
function hermite(v0, m0, v1, m1, s, dur) {
  const s2 = s * s;
  const s3 = s2 * s;
  const h00 = 2 * s3 - 3 * s2 + 1;
  const h10 = s3 - 2 * s2 + s;
  const h01 = -2 * s3 + 3 * s2;
  const h11 = s3 - s2;
  return h00 * v0 + h10 * m0 * dur + h01 * v1 + h11 * m1 * dur;
}

// Tangent at key i from its neighbours (Catmull-Rom, per frame).
// keys is the array of values, times the array of frame times.
function tangentAt(keys, times, i, incoming = null) {
  if (i === 0 && incoming !== null) return incoming;
  if (i === 0) return (keys[1] - keys[0]) / Math.max(1, times[1] - times[0]);
  if (i === keys.length - 1) return 0; // The last target is a stop.
  return (keys[i + 1] - keys[i - 1]) / Math.max(1, times[i + 1] - times[i - 1]);
}

// Segment durations from the distance-over-speed rule.
function segmentDurations(keys, speed, fps) {
  return keys.slice(1).map((k, i) => {
    const prev = keys[i];
    const dist = Math.hypot(k.position.x - prev.position.x, k.position.y - prev.position.y);
    return clamp(Math.round((dist / speed) * fps), 4, 48);
  });
}

export function inbetween(priors, targets, opts = {}) {
  const fps = opts.fps ?? 24;
  const speed = opts.speed ?? 340; // px per second, root speed.
  const stretchRef = opts.stretchRef ?? STRETCH_REF;
  if (!Array.isArray(priors) || priors.length !== 4) fail("needs exactly 4 prior poses (the context window)");
  if (!Array.isArray(targets) || targets.length < 1 || targets.length > 4)
    fail(`needs 1 to 4 target poses, got ${Array.isArray(targets) ? targets.length : targets}`);
  priors.forEach((p, i) => checkPose(p, `priors[${i}]`));
  targets.forEach((t, i) => checkPose(t, `targets[${i}]`));
  for (const t of targets) {
    if (t.kind === "hop" && (typeof t.apexHeight !== "number" || t.apexHeight <= 0))
      fail("a hop target needs apexHeight in px, the height of the arc");
    if (t.kind && t.kind !== "hop" && t.kind !== "step") fail(`unknown target kind "${t.kind}"; hop or step`);
  }

  // Key poses: the current pose (last prior) at t 0, then targets.
  const keys = [priors[3], ...targets];
  let durs = segmentDurations(keys, speed, fps);
  if (opts.frames) {
    // Total override: split proportionally, at least 4 frames each.
    const total = durs.reduce((a, b) => a + b, 0);
    durs = durs.map((d) => Math.max(4, Math.round((d / total) * opts.frames)));
  }
  const times = [0];
  for (const d of durs) times.push(times[times.length - 1] + d);

  // Incoming tangent from the priors: central difference over the
  // last three priors, per frame. This is the momentum the motion
  // carries into the transition.
  const incoming = {};
  for (const k of CONTROL_KEYS) {
    const a = priors[1].params[k] ?? 0.5;
    const b = priors[3].params[k] ?? 0.5;
    incoming[k] = (b - a) / 2;
  }
  incoming.x = (priors[3].position.x - priors[1].position.x) / 2;
  incoming.y = (priors[3].position.y - priors[1].position.y) / 2;

  // Per-key tangents for every value.
  const tangents = {};
  const valueOf = (key, field) => {
    if (field === "x") return key.position.x;
    if (field === "y") return key.position.y;
    return key.params[field] ?? 0.5;
  };
  for (const field of [...CONTROL_KEYS, "x", "y"]) {
    const vals = keys.map((k) => valueOf(k, field));
    tangents[field] = vals.map((_, i) => tangentAt(vals, times, i, field === "x" ? incoming.x : field === "y" ? incoming.y : incoming[field]));
  }

  const frames = [];
  const segments = [];
  for (let seg = 0; seg < targets.length; seg++) {
    const dur = durs[seg];
    const target = targets[seg];
    const start = keys[seg];
    const end = keys[seg + 1];
    const isHop = target.kind === "hop";
    const H = isHop ? target.apexHeight : 0;
    const stretchScale = isHop ? clamp(H / stretchRef, 0, 1) : 0;
    segments.push({ kind: isHop ? "hop" : "step", duration: dur, apexHeight: H });
    for (let f = 1; f <= dur; f++) {
      const s = f / dur;
      const params = {};
      for (const k of CONTROL_KEYS) {
        const v = hermite(valueOf(start, k), tangents[k][seg], valueOf(end, k), tangents[k][seg + 1], s, dur);
        params[k] = r3(clamp(v, 0, 1));
      }
      // Root path: x by Hermite; y by Hermite, or by a ballistic
      // parabola on a hop (the arc is a rule, not a learned curve).
      const x = hermite(start.position.x, tangents.x[seg], end.position.x, tangents.x[seg + 1], s, dur);
      let y = hermite(start.position.y, tangents.y[seg], end.position.y, tangents.y[seg + 1], s, dur);
      let factor = 0;
      if (isHop) {
        const straight = start.position.y + (end.position.y - start.position.y) * s;
        y = straight - 4 * H * s * (1 - s);
        // Flight factor: the body stretches with its rise above the
        // takeoff and with its fall speed. A drop has no rise, so
        // the speed carries it; a floor hop has no fall yet, so the
        // rise carries it. Both read as one rule: the body stretches
        // with how fast it moves up or down, and squashes on impact.
        const dyds = end.position.y - start.position.y - 4 * H * (1 - 2 * s);
        const vy = Math.abs(dyds) / dur; // px per frame, vertical speed.
        const vRef = (4 * stretchRef) / dur; // Fall speed of a full hop at this duration.
        const speedPhase = clamp(vy / vRef, 0, 1);
        const rise = start.position.y - y;
        // Max rise above the takeoff: the parabola vertex, if inside.
        const sStar = 0.5 + (end.position.y - start.position.y) / (8 * H);
        let maxRise = 0;
        if (sStar >= 0 && sStar <= 1) {
          const yStar = start.position.y + (end.position.y - start.position.y) * sStar - 4 * H * sStar * (1 - sStar);
          maxRise = Math.max(0, start.position.y - yStar);
        }
        const risePhase = maxRise > 0 ? clamp(rise / maxRise, 0, 1) : 0;
        factor = Math.max(risePhase * stretchScale, speedPhase);
        const stretch = 0.5 + 0.5 * factor;
        const tuck = 0.2 + 0.6 * factor;
        const armRise = 0.3 + 0.7 * factor;
        params.squashStretch = r3(stretch);
        params.legLiftL = r3(Math.max(params.legLiftL, tuck));
        params.legLiftR = r3(Math.max(params.legLiftR, tuck));
        params.armRaiseL = r3(Math.max(params.armRaiseL, armRise));
        params.armRaiseR = r3(Math.max(params.armRaiseR, armRise));
        // The last two frames before landing blend to the target's
        // squash: the impact squash lands on the target, not mid-air.
        if (f >= dur - 1) {
          const w = f === dur ? 1 : 0.5;
          params.squashStretch = r3(params.squashStretch * (1 - w) + (end.params.squashStretch ?? 0.5) * w);
        }
      }
      // Feet: contact and pin per foot. A foot that moves between
      // the segment ends lifts mid-step and plants at the end; a
      // foot that stays put holds its contact x the whole way.
      const feet = {};
      for (const foot of ["left", "right"]) {
        const startFoot = start.feet[foot];
        const endFoot = end.feet[foot];
        const moved = Math.abs(endFoot.x - startFoot.x) > 1;
        let contact;
        let pinWeight = 0;
        let fx;
        if (!moved) {
          // Support foot: planted the whole segment, zero slip.
          contact = 1;
          pinWeight = 1;
          fx = endFoot.x;
        } else if (isHop) {
          // Hop: both feet leave at takeoff and land together, so
          // the contact is 0 through the flight and 1 at the ends.
          // The pin pulls the foot onto its landing x over the
          // second half of the flight (IK pin rule).
          contact = s >= 1 ? 1 : 0;
          pinWeight = clamp((s - 0.5) * 2, 0, 1); // Pin starts halfway through the flight.
          const swing = hermite(startFoot.x, 0, endFoot.x, 0, s, dur);
          fx = swing * (1 - pinWeight) + endFoot.x * pinWeight;
        } else {
          // Step: the moving foot dips its contact mid-step and
          // eases onto its new contact x over the second half.
          contact = r3(1 - Math.sin(Math.PI * s));
          pinWeight = clamp((s - 0.5) * 2, 0, 1);
          const swing = hermite(startFoot.x, 0, endFoot.x, 0, s, dur);
          fx = swing * (1 - pinWeight) + endFoot.x * pinWeight;
        }
        feet[foot] = { x: r3(fx), contact: r3(contact), pinned: pinWeight >= 1, pinWeight: r3(pinWeight) };
      }
      frames.push({
        frame: frames.length,
        segment: seg,
        kind: isHop ? "hop" : "step",
        flight: r3(factor),
        params,
        position: { x: r3(x), y: r3(y) },
        feet,
      });
    }
    // Hold frames at the target, if the target asks for a stop.
    const hold = target.hold ?? 0;
    for (let h = 0; h < hold; h++) {
      frames.push({
        frame: frames.length,
        segment: seg,
        kind: isHop ? "hop" : "step",
        flight: 0,
        params: { ...end.params },
        position: { x: end.position.x, y: end.position.y },
        feet: {
          left: { x: end.feet.left.x, contact: end.feet.left.contact, pinned: true, pinWeight: 1 },
          right: { x: end.feet.right.x, contact: end.feet.right.contact, pinned: true, pinWeight: 1 },
        },
      });
    }
  }
  return {
    frames,
    duration: frames.length,
    targetsUsed: targets.length,
    segments,
    rule: "duration is distance over speed; hop arcs are ballistic parabolas; stretch scales with hop height",
  };
}
