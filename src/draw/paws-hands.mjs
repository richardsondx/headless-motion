// paws-hands.mjs — Round 3 of the limb program (Owner
// Directive 5, Dec 6, 2026): paws and hands in every state.
//
// DV-2 built one paw and one grip. The limb rework (PR #18)
// put that paw at every hand point, but nothing said what
// the paw does in each state a story needs: open, relaxed,
// point, wave, grip on a rod, grip on a ball, hold a flat
// object, push. This module gives each state a descriptor:
// the toes as separate shapes with positions and curl, the
// thumb (the dew digit) with its side and place, and the
// draw order for the state.
//
// The paw is the shipped DV-2 paw: 4 main toes in an arc
// plus the thumb digit on the inner side (R-PH1). Toe size
// follows handAt: toe width 0.25 of the hand width, arc
// radius 0.44 of the hand width, hand width 1.3 of limbW.
//
// Rules and sources live in refs/paws-hands/ (18 sources,
// EXT-PH1 to EXT-PH18; every bar-bearing number confirmed
// by at least 2; disagreements recorded with the governing
// family named). Summary:
// - R-PH1 and R-PH2: 4 toes, clear gaps in open states.
// - R-PH3 and R-PH4: thumb on the inner side, its place
//   changes per state.
// - R-PH5: rod grip, 4 finger crossings, 3 rod gaps.
// - R-PH6: ball grip, 4 toe contacts plus the thumb.
// - R-PH7: flat hold, toes under, thumb on top.
// - R-PH8 to R-PH10: point, wave, push, and the draw
//   order of every state.

import { gripHand, handAt } from "./hand.mjs";

const r1 = (n) => Math.round(n * 10) / 10;

export const PAW_STATES = Object.freeze([
  "open", "relaxed", "point", "wave",
  "grip-rod", "grip-ball", "hold-flat", "push",
]);

export const PAW_BARS = Object.freeze({
  toeCount: 4,
  extendedCurlMaxDeg: 35,
  spacingRanges: Object.freeze({
    open: Object.freeze([0.9, 1.7]),
    relaxed: Object.freeze([0.55, 1.15]),
    wave: Object.freeze([1.0, 1.9]),
    push: Object.freeze([0.35, 0.8]),
    "hold-flat": Object.freeze([0.35, 0.85]),
  }),
  relaxedCurlRange: Object.freeze([15, 35]),
  thumbOffsetFracRange: Object.freeze([0.3, 0.55]), // Of grip length, rod grip.
  ballContactBandToeD: 0.5, // Toe centre within half a toe width of the ball circle.
  wristExtensionRange: Object.freeze([45, 90]), // Push, degrees.
  waveTiltRange: Object.freeze([-30, -10]), // Wave, degrees from upright.
});

// Toe placement on the paw arc, the handAt geometry with a
// stated arc spread and curl. Toes run from the thumb side
// (index toe) to the outer side.
function arcToes(plan, centre, angleDeg, arcDeg, curlDeg) {
  const hand = handAt(plan, centre, { bumps: 4, angleDeg });
  const W = hand.w;
  const rad = (angleDeg * Math.PI) / 180;
  const arcR = W * 0.44;
  const toeRx = hand.bumps[0].rx;
  const toes = [];
  for (let i = 0; i < 4; i++) {
    const t = i / 3;
    const a = rad + (t - 0.5) * ((arcDeg * Math.PI) / 180);
    const curl = Array.isArray(curlDeg) ? curlDeg[i] : curlDeg;
    const pull = 1 - (curl / 90) * 0.45; // Curled toes pull toward the palm.
    toes.push(Object.freeze({
      x: r1(centre.x + Math.cos(a) * arcR * pull),
      y: r1(centre.y + Math.sin(a) * arcR * pull),
      rx: toeRx,
      ry: r1(toeRx * 1.25),
      curlDeg: curl,
      side: i === 0 ? "index" : i === 3 ? "outer" : "middle",
    }));
  }
  return { W, toes };
}

// The thumb for the open family of states: a dew-shaped
// digit on the inner side. For the right paw the inner side
// is -x in a front view (toward the body midline).
function innerThumb(plan, centre, W, dx, dy) {
  const hand = handAt(plan, centre, { bumps: 0 });
  return Object.freeze({
    x: r1(centre.x + dx * W),
    y: r1(centre.y + dy * W),
    rx: r1(hand.bumps?.[0]?.rx ?? W * 0.1),
    ry: r1(W * 0.125),
    side: "inner",
    thumb: true,
  });
}

function base(plan, centre, state, extra) {
  return Object.freeze({
    kind: "pawState",
    state,
    side: "right",
    centre: { x: r1(centre.x), y: r1(centre.y) },
    ...extra,
  });
}

// Open: 4 toes spread on the full arc, thumb low-inner.
export function openPaw(plan, centre = { x: 0, y: 0 }) {
  const { W, toes } = arcToes(plan, centre, -90, 130, 0);
  return base(plan, centre, "open", {
    W, toes: Object.freeze(toes),
    thumb: innerThumb(plan, centre, W, -0.34, 0.18),
    order: Object.freeze(["wrist", "palm", "toes", "thumb"]),
  });
}

// Relaxed: toes slightly curled, narrower arc, thumb
// resting close to the index toe.
export function relaxedPaw(plan, centre = { x: 0, y: 0 }) {
  const { W, toes } = arcToes(plan, centre, -90, 100, 25);
  return base(plan, centre, "relaxed", {
    W, toes: Object.freeze(toes),
    thumb: innerThumb(plan, centre, W, -0.36, -0.05),
    order: Object.freeze(["wrist", "palm", "toes", "thumb"]),
  });
}

// Point: the index toe extended, the other 3 curled back,
// thumb tucked against the curled toes.
export function pointPaw(plan, centre = { x: 0, y: 0 }) {
  const { W, toes } = arcToes(plan, centre, -90, 110, [0, 75, 75, 75]);
  const curled = toes[1];
  return base(plan, centre, "point", {
    W, toes: Object.freeze(toes),
    thumb: Object.freeze({
      x: r1(curled.x - W * 0.1), y: r1(curled.y + W * 0.08),
      rx: r1(W * 0.1), ry: r1(W * 0.125), side: "inner", thumb: true,
    }),
    order: Object.freeze(["wrist", "palm", "curled-toes", "thumb", "pointing-toe"]),
  });
}

// Wave: open paw on a wider arc, tilted, thumb low-inner.
export function wavePaw(plan, centre = { x: 0, y: 0 }) {
  const tiltDeg = -20;
  const { W, toes } = arcToes(plan, centre, -90 + tiltDeg, 150, 0);
  return base(plan, centre, "wave", {
    W, toes: Object.freeze(toes), tiltDeg,
    thumb: innerThumb(plan, centre, W, -0.36, 0.14),
    order: Object.freeze(["wrist", "palm", "toes", "thumb"]),
  });
}

// Push: palm flat, toes together and straight on a narrow
// arc, wrist bent back, thumb alongside the toes.
export function pushPaw(plan, centre = { x: 0, y: 0 }) {
  const { W, toes } = arcToes(plan, centre, -90, 55, 0);
  return base(plan, centre, "push", {
    W, toes: Object.freeze(toes), wristExtensionDeg: 70,
    thumb: innerThumb(plan, centre, W, -0.4, -0.18),
    order: Object.freeze(["wrist", "palm", "toes", "thumb"]),
  });
}

// Grip on a rod: the shipped DV-2 grip hand, graded as a
// state. Rod runs through the grip point at rodAngleDeg.
export function gripRodPaw(plan, centre = { x: 0, y: 0 }, rodAngleDeg = -13.3) {
  const rod = { angleDeg: rodAngleDeg, r: r1(plan.limbW * 0.16) };
  const hand = gripHand(plan, centre, rod, { side: "near" });
  const rad = (rodAngleDeg * Math.PI) / 180;
  const L = 260;
  return base(plan, centre, "grip-rod", {
    W: hand.w,
    toes: Object.freeze([]),
    fingers: Object.freeze(hand.fingers.map((f) => Object.freeze({ ...f }))),
    thumb: Object.freeze({ ...hand.thumb, side: "near" }),
    gripLength: hand.gripLength,
    rod: Object.freeze({
      angleDeg: rodAngleDeg, r: rod.r,
      p1: Object.freeze({ x: r1(centre.x - Math.cos(rad) * L), y: r1(centre.y - Math.sin(rad) * L) }),
      p2: Object.freeze({ x: r1(centre.x + Math.cos(rad) * L), y: r1(centre.y + Math.sin(rad) * L) }),
    }),
    order: Object.freeze(["palm", "rod", "fingers", "thumb"]),
  });
}

// Grip on a ball: toes spread around the lower half of the
// ball circle, thumb on the upper half opposite, palm
// behind the ball.
export function gripBallPaw(plan, centre = { x: 0, y: 0 }) {
  const hand = handAt(plan, centre, { bumps: 4 });
  const W = hand.w;
  const ballR = r1(W * 0.62);
  const ball = Object.freeze({ x: r1(centre.x), y: r1(centre.y + W * 0.18), r: ballR });
  const toeRx = hand.bumps[0].rx;
  const toeAt = (deg) => {
    const a = (deg * Math.PI) / 180;
    return Object.freeze({
      x: r1(ball.x + Math.cos(a) * ballR),
      y: r1(ball.y + Math.sin(a) * ballR),
      rx: toeRx, ry: r1(toeRx * 1.25), curlDeg: 30, side: "ball",
    });
  };
  return base(plan, centre, "grip-ball", {
    W, ball,
    toes: Object.freeze([toeAt(35), toeAt(80), toeAt(125), toeAt(170)]),
    thumb: Object.freeze({ ...toeAt(-35), side: "inner", thumb: true }),
    order: Object.freeze(["palm", "ball", "toes", "thumb"]),
  });
}

// Hold a flat object: toes flat in a row under the front
// edge of the object, thumb on top of it.
export function holdFlatPaw(plan, centre = { x: 0, y: 0 }) {
  const hand = handAt(plan, centre, { bumps: 4 });
  const W = hand.w;
  const toeRx = hand.bumps[0].rx;
  const object = Object.freeze({
    x: r1(centre.x - W * 0.55), y: r1(centre.y - W * 0.28),
    w: r1(W * 1.1), h: r1(W * 0.5),
  });
  const toes = [];
  for (let i = 0; i < 4; i++) {
    toes.push(Object.freeze({
      x: r1(centre.x + (i - 1.5) * W * 0.15),
      y: r1(object.y + object.h + W * 0.02),
      rx: toeRx, ry: r1(toeRx * 1.25), curlDeg: 10, side: "under",
    }));
  }
  return base(plan, centre, "hold-flat", {
    W, object, toes: Object.freeze(toes),
    thumb: Object.freeze({
      x: r1(centre.x - W * 0.2), y: r1(centre.y - W * 0.05),
      rx: r1(W * 0.1), ry: r1(W * 0.125), side: "top", thumb: true,
    }),
    order: Object.freeze(["toes-under", "object", "thumb"]),
  });
}

export function allPawStates(plan, centre = { x: 0, y: 0 }) {
  return [
    openPaw(plan, centre), relaxedPaw(plan, centre), pointPaw(plan, centre),
    wavePaw(plan, centre), gripRodPaw(plan, centre), gripBallPaw(plan, centre),
    holdFlatPaw(plan, centre), pushPaw(plan, centre),
  ];
}

// --- Planted defects, kept as fixtures so the checker can
// be proven to fail each one by name. ---

// Disc hand on the rod: the DV-2 discHand, 1 blob over the
// rod, no fingers, no thumb.
export function discGripPaw(plan, centre = { x: 0, y: 0 }, rodAngleDeg = -13.3) {
  const d = gripRodPaw(plan, centre, rodAngleDeg);
  return Object.freeze({
    ...d, shape: "disc", fingers: Object.freeze([]), thumb: null,
  });
}

// Mirrored thumb: the rod grip with the thumb reflected
// across the rod axis to the finger-tip side.
export function mirroredThumbPaw(plan, centre = { x: 0, y: 0 }, rodAngleDeg = -13.3) {
  const d = gripRodPaw(plan, centre, rodAngleDeg);
  const rad = (rodAngleDeg * Math.PI) / 180;
  const nx = -Math.sin(rad);
  const ny = Math.cos(rad);
  const dx = d.thumb.x - centre.x;
  const dy = d.thumb.y - centre.y;
  const dot = dx * nx + dy * ny;
  return Object.freeze({
    ...d,
    thumb: Object.freeze({
      ...d.thumb,
      x: r1(d.thumb.x - 2 * dot * nx),
      y: r1(d.thumb.y - 2 * dot * ny),
      side: "far",
    }),
  });
}

// Missing toes: the open paw with one toe dropped.
export function missingToesPaw(plan, centre = { x: 0, y: 0 }) {
  const d = openPaw(plan, centre);
  return Object.freeze({ ...d, toes: Object.freeze(d.toes.slice(0, 3)) });
}
