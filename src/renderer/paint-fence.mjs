// Paint fence: confirm the compositor raster finished before a frame is
// captured.
//
// Why: the seek's two-rAF wait (runtime.mjs) proves the DOM updated, not
// that the raster finished. Test B phase 1 caught the gap: frame 0 with
// the bar's bottom half unpainted, a torn compositor paint, on 3 of 13
// daemon captures and 0 of 13 cold. Page.captureScreenshot returns the
// current surface whether or not the raster is done.
//
// What the fence waits on: surface stability, read back through CDP.
// After the seek, two consecutive quarter-scale JPEG reads of the whole
// stage must be byte-identical. A static scene (a frame is a pure
// function of scene and frame number, no timers, no animation) holds
// still once rastered, so two identical reads mean no raster is still
// landing. A torn frame is unstable by construction: the first read
// shows the half-painted layer, the second shows more of it, so the
// bytes differ and the fence retries. This is the strongest signal this
// Chromium offers: HeadlessExperimental.beginFrame does not exist here
// (probe: "wasn't found" on Chrome 153), so there is no BeginFrame or
// raster-complete event to wait on, and captureScreenshot itself gives
// no completion signal. The fence therefore observes the surface
// instead of asking the compositor for a promise it cannot give.
//
// Cost: two small JPEG reads per captured frame (about 100 to 190 ms
// together at stage size, measured on the probe page). The full PNG
// capture call itself is unchanged, same parameters as before, so a
// frame that was already correct keeps its exact pixels: the fence only
// delays the identical call until the surface is stable.
//
// Bounds: at most PAINT_FENCE_MAX_ATTEMPTS probe pairs, 50 ms apart.
// Past that the render fails loudly as PAINT_FENCE_TIMEOUT; it never
// waits forever and never silently ships an unstable frame. No wall
// clock is read anywhere here (Date is banned in src/): the bound is
// counted in attempts, and the outer 120 s capture timeout in
// render.mjs still applies. HME_PAINT_FENCE=0 disables the fence;
// anything else (including unset) enables it. The fence adds nothing
// to frame content: the probe reads the surface, it never draws.
//
// Post-capture verification (captureWithFence): after the full PNG
// capture, one more probe read is compared byte-wise against the
// agreeing probe from the pre-capture fence. A settled surface reads
// the same bytes before and after, so a correct frame's PNG is
// untouched. If a late raster chunk landed between the fence and the
// capture, or the capture itself caught a torn surface that has since
// settled, the post-capture probe shows the settled surface and
// differs: the PNG is discarded and the frame is recaptured (fence,
// capture, probe again). At most PAINT_FENCE_MAX_RECAPTURES
// recaptures; past that the render fails loudly as
// PAINT_FENCE_RECAPTURE_EXHAUSTED, never looping forever.
import { sleep } from "./retry.mjs";

export const PAINT_FENCE_MAX_ATTEMPTS = 10;
export const PAINT_FENCE_MAX_RECAPTURES = 3;
export const PAINT_FENCE_RETRY_MS = 50;
export const PAINT_FENCE_PROBE_SCALE = 0.25;

export function paintFenceOn() {
  return process.env.HME_PAINT_FENCE !== "0";
}

// One probe read: a quarter-scale JPEG of the whole stage. Small enough
// to be cheap, large enough that the observed failure mode (half a layer
// unpainted, hundreds of pixels across) changes the bytes. JPEG encode
// is deterministic for identical pixels, so equal bytes mean an
// unchanged surface, not encoder luck.
export async function probeThumbnail(cdp, { width, height }) {
  const res = await cdp.send("Page.captureScreenshot", {
    format: "jpeg",
    quality: 50,
    clip: { x: 0, y: 0, width, height, scale: PAINT_FENCE_PROBE_SCALE },
    // macOS Chrome may expose a compositor surface shorter than the CSS stage.
    // Use the same full clip as the final PNG read in render.mjs.
    captureBeyondViewport: process.platform === "darwin",
    fromSurface: true,
  });
  return Buffer.from(res.data, "base64");
}

// Wait until two consecutive probe reads agree. Returns
// { attempts, probes, settledProbe } on success, where settledProbe is
// the agreed surface bytes (the second read of the agreeing pair), for
// the post-capture comparison. Throws an Error with code
// PAINT_FENCE_TIMEOUT when the surface never settles inside the bound.
export async function waitPaintSettled(cdp, dims, opts = {}) {
  const maxAttempts = opts.maxAttempts ?? PAINT_FENCE_MAX_ATTEMPTS;
  const retryMs = opts.retryMs ?? PAINT_FENCE_RETRY_MS;
  const probe = opts.probe ?? probeThumbnail;
  let attempts = 0;
  let probes = 0;
  while (attempts < maxAttempts) {
    attempts += 1;
    const first = await probe(cdp, dims);
    probes += 1;
    const second = await probe(cdp, dims);
    probes += 1;
    if (first.equals(second)) return { attempts, probes, settledProbe: second };
    if (attempts < maxAttempts) await sleep(retryMs);
  }
  const e = new Error(`PAINT_FENCE_TIMEOUT: surface did not settle after ${maxAttempts} probe pairs`);
  e.code = "PAINT_FENCE_TIMEOUT";
  throw e;
}

// The single call the capture path makes before the full PNG capture.
// Returns { fenced: true, attempts, probes, settledProbe } when the
// fence ran, or { fenced: false } when HME_PAINT_FENCE=0, without
// touching the CDP session at all.
export async function fenceBeforeCapture(cdp, dims, opts = {}) {
  if (!paintFenceOn()) return { fenced: false };
  const settled = await waitPaintSettled(cdp, dims, opts);
  return { fenced: true, ...settled };
}

// Fence, capture, then verify the capture against the fence, with
// bounded recapture. `capture` is an async function returning the full
// PNG Buffer; its parameters are the caller's, this function never
// changes them. Returns { png, telemetry }, where telemetry is plain
// JSON-safe numbers and booleans:
//
//   preFenceAttempts  total pre-capture fence attempts (initial fence
//                     plus one per recapture fence)
//   preFenceProbes    total pre-capture probe reads
//   preFenceRetried   true when any pre-capture fence needed a retry
//                     (attempts > 1): a tear caught before the capture
//   postCaptureMismatch true when any post-capture probe disagreed
//                     with its pre-capture fence: a tear caught after
//                     the capture, fixed by a recapture
//   recaptures        how many recaptures happened (0..maxRecaptures)
//   totalProbes       all probe reads (pre-capture plus post-capture)
//
// Reading the fields tells the gate runner where a tear was caught:
// preFenceRetried with recaptures 0 means pre-capture only,
// postCaptureMismatch with recaptures > 0 means post-capture, and all
// false/zero means no tear at all. When HME_PAINT_FENCE=0 the fence
// and the post-capture check are both off: the capture runs once with
// no probe traffic and all-zero telemetry. Throws an Error with code
// PAINT_FENCE_RECAPTURE_EXHAUSTED when the post-capture probe still
// disagrees after maxRecaptures recaptures.
export async function captureWithFence(cdp, dims, capture, opts = {}) {
  const maxRecaptures = opts.maxRecaptures ?? PAINT_FENCE_MAX_RECAPTURES;
  const probe = opts.probe ?? probeThumbnail;
  if (!paintFenceOn()) {
    const png = await capture();
    return { png, telemetry: { preFenceAttempts: 0, preFenceProbes: 0, preFenceRetried: false, postCaptureMismatch: false, recaptures: 0, totalProbes: 0 } };
  }
  let preFenceAttempts = 0;
  let preFenceProbes = 0;
  let preFenceRetried = false;
  let postCaptureMismatch = false;
  let recaptures = 0;
  let totalProbes = 0;
  for (;;) {
    const fence = await fenceBeforeCapture(cdp, dims, opts);
    preFenceAttempts += fence.attempts;
    preFenceProbes += fence.probes;
    totalProbes += fence.probes;
    if (fence.attempts > 1) preFenceRetried = true;
    const png = await capture();
    const post = await probe(cdp, dims);
    totalProbes += 1;
    if (post.equals(fence.settledProbe)) {
      return { png, telemetry: { preFenceAttempts, preFenceProbes, preFenceRetried, postCaptureMismatch, recaptures, totalProbes } };
    }
    postCaptureMismatch = true;
    if (recaptures >= maxRecaptures) {
      const e = new Error(`PAINT_FENCE_RECAPTURE_EXHAUSTED: post-capture probe still disagrees after ${maxRecaptures} recaptures`);
      e.code = "PAINT_FENCE_RECAPTURE_EXHAUSTED";
      throw e;
    }
    recaptures += 1;
  }
}
