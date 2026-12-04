// Drop-in module for richardsondx/headless-motion/src/physics.mjs
// Deterministic frame-pure spring physics, 2D gravity/squash-stretch, style interpolation & CSS 3D.

export function spring({ frame, fps = 30, from = 0, to = 1, mass = 1, stiffness = 190, damping = 14, initialVelocity = 0 }) {
  if (frame <= 0) return from;
  const elapsedSec = frame / fps;
  const dt = 1 / 240; // fixed 240Hz sub-step guarantees 100% deterministic seek(f)
  const steps = Math.min(2400, Math.round(elapsedSec / dt));
  let x = 0;
  let v = initialVelocity;
  for (let i = 0; i < steps; i++) {
    const acc = (-stiffness * (x - 1) - damping * v) / Math.max(0.1, mass);
    v += acc * dt;
    x += v * dt;
  }
  return from + (to - from) * x;
}

export function gravityBounce({ frame, fps = 30, startFrame = 0, gravity = 1500, initialVy = -500, floorY = 0, restitution = 0.55, squashAmount = 0.28, repeatEveryFrames = 0 }) {
  if (frame < startFrame) return { offsetY: 0, scaleX: 1, scaleY: 1 };
  let localF = frame - startFrame;
  if (repeatEveryFrames > 0) localF = localF % repeatEveryFrames;

  const dt = 1 / 120;
  const steps = Math.round((localF / fps) / dt);
  let y = 0, vy = initialVy, squash = 0;

  for (let i = 0; i < steps; i++) {
    vy += gravity * dt;
    y += vy * dt;
    squash *= 0.88;
    if (y >= floorY) {
      y = floorY;
      if (Math.abs(vy) > 40) {
        squash = Math.min(1, Math.abs(vy) / 750) * squashAmount;
        vy = -Math.abs(vy) * restitution;
      } else {
        vy = 0;
      }
    }
  }
  const airStretch = y < floorY - 2 ? Math.min(squashAmount * 0.65, Math.abs(vy) / 1400) : 0;
  const scaleX = Math.max(0.72, Math.min(1.42, 1 + squash - airStretch));
  return { offsetY: y, scaleX, scaleY: 1 / scaleX }; // Volume-preserving area = 1.0
}

export function interpolateStyles(frame, inputRange, styleStops, options = { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }) {
  const out = {};
  const lastIdx = inputRange.length - 1;
  let seg = 0;
  if (frame <= inputRange[0]) seg = 0;
  else if (frame >= inputRange[lastIdx]) seg = Math.max(0, lastIdx - 1);
  else {
    for (let i = 0; i < lastIdx; i++) {
      if (frame >= inputRange[i] && frame <= inputRange[i + 1]) { seg = i; break; }
    }
  }
  const span = Math.max(1e-5, inputRange[seg + 1] - inputRange[seg]);
  let t = (frame - inputRange[seg]) / span;
  if (options.extrapolateLeft === 'clamp') t = Math.max(0, t);
  if (options.extrapolateRight === 'clamp') t = Math.min(1, t);

  const a = styleStops[seg], b = styleStops[seg + 1] ?? a;
  for (const key of Object.keys(a)) {
    if (typeof a[key] === 'number' && typeof b[key] === 'number') {
      out[key] = a[key] + (b[key] - a[key]) * t;
    } else {
      out[key] = t < 0.5 ? a[key] : b[key];
    }
  }
  return out;
}

export function transform3D({ x = 0, y = 0, z = 0, rotateX = 0, rotateY = 0, rotateZ = 0, scale = 1, perspective = 900 }) {
  return `perspective(${perspective}px) translate3d(${x}px, ${y}px, ${z}px) rotateX(${rotateX}deg) rotateY(${rotateY}deg) rotateZ(${rotateZ}deg) scale(${scale})`;
}
