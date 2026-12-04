// Paint fence tests: no browser is launched here. The CDP session is a
// stub, so the settle/timeout/disabled behaviour is tested exactly;
// the live proof that the fence leaves correct frames pixel-identical
// is the 120-frame determinism check (before/after hashes), not this
// suite. One short live render below proves the fence sits in the real
// capture path.
import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import {
  paintFenceOn,
  probeThumbnail,
  waitPaintSettled,
  fenceBeforeCapture,
  captureWithFence,
  PAINT_FENCE_MAX_ATTEMPTS,
  PAINT_FENCE_MAX_RECAPTURES,
  PAINT_FENCE_PROBE_SCALE,
} from "../../src/renderer/paint-fence.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "..", "..");
const FIXTURE = resolve(HERE, "..", "fixtures", "scene-min.json");
const CLI = resolve(ROOT, "src", "renderer", "cli.mjs");
const DIMS = { width: 1920, height: 1080 };
const GOOD_FRAME0 = "0f765653d4719b1930e55549a206ef143f89489267f2315da5678f1d23c1fe64";

function withEnv(value, fn) {
  const prev = process.env.HME_PAINT_FENCE;
  try {
    if (value === undefined) delete process.env.HME_PAINT_FENCE;
    else process.env.HME_PAINT_FENCE = value;
    return fn();
  } finally {
    if (prev === undefined) delete process.env.HME_PAINT_FENCE;
    else process.env.HME_PAINT_FENCE = prev;
  }
}

test("paintFenceOn defaults on; only HME_PAINT_FENCE=0 disables it", () => {
  assert.equal(withEnv(undefined, () => paintFenceOn()), true);
  assert.equal(withEnv("0", () => paintFenceOn()), false);
  assert.equal(withEnv("1", () => paintFenceOn()), true);
});

test("probeThumbnail asks CDP for a quarter-scale JPEG of the whole stage", async () => {
  let seen = null;
  const cdp = { send: async (method, params) => { seen = { method, params }; return { data: Buffer.from("thumb").toString("base64") }; } };
  const out = await probeThumbnail(cdp, DIMS);
  assert.equal(seen.method, "Page.captureScreenshot");
  assert.equal(seen.params.format, "jpeg");
  assert.equal(seen.params.clip.scale, PAINT_FENCE_PROBE_SCALE);
  assert.equal(seen.params.clip.width, 1920);
  assert.equal(seen.params.clip.height, 1080);
  assert.equal(out.toString(), "thumb");
});

test("waitPaintSettled succeeds on the first pair when the surface is stable", async () => {
  const steady = Buffer.from("same");
  const cdp = { send: async () => ({ data: steady.toString("base64") }) };
  const r = await waitPaintSettled(cdp, DIMS, { retryMs: 1 });
  assert.equal(r.attempts, 1);
  assert.equal(r.probes, 2);
});

test("waitPaintSettled retries after a disagreeing pair, then succeeds", async () => {
  const frames = [Buffer.from("torn-a"), Buffer.from("torn-b"), Buffer.from("settled"), Buffer.from("settled")];
  let i = 0;
  const cdp = { send: async () => ({ data: frames[Math.min(i++, frames.length - 1)].toString("base64") }) };
  const r = await waitPaintSettled(cdp, DIMS, { retryMs: 1 });
  assert.equal(r.attempts, 2);
  assert.equal(r.probes, 4);
});

test("waitPaintSettled fails loudly with PAINT_FENCE_TIMEOUT, never forever", async () => {
  let n = 0;
  const cdp = { send: async () => ({ data: Buffer.from(`changing-${n++}`).toString("base64") }) };
  await assert.rejects(
    () => waitPaintSettled(cdp, DIMS, { retryMs: 1, maxAttempts: 3 }),
    (e) => e.code === "PAINT_FENCE_TIMEOUT" && /3 probe pairs/.test(e.message),
  );
  assert.equal(n, 6, "exactly maxAttempts pairs of probes, then it stops");
  assert.equal(PAINT_FENCE_MAX_ATTEMPTS, 10, "default bound is 10 pairs");
});

test("fenceBeforeCapture is a no-op when disabled and never touches CDP", async () => {
  const cdp = { send: async () => { throw new Error("CDP must not be called while the fence is off"); } };
  const r = await withEnv("0", () => fenceBeforeCapture(cdp, DIMS));
  assert.deepEqual(r, { fenced: false });
});

test("fenceBeforeCapture runs the fence when enabled", async () => {
  const steady = Buffer.from("same");
  const cdp = { send: async () => ({ data: steady.toString("base64") }) };
  const r = await withEnv(undefined, () => fenceBeforeCapture(cdp, DIMS, { retryMs: 1 }));
  assert.equal(r.fenced, true);
  assert.equal(r.attempts, 1);
});

test("waitPaintSettled returns the agreed probe bytes for the post-capture comparison", async () => {
  const steady = Buffer.from("settled-surface");
  const cdp = { send: async () => ({ data: steady.toString("base64") }) };
  const r = await waitPaintSettled(cdp, DIMS, { retryMs: 1 });
  assert.ok(Buffer.isBuffer(r.settledProbe));
  assert.ok(r.settledProbe.equals(steady));
  const f = await withEnv(undefined, () => fenceBeforeCapture(cdp, DIMS, { retryMs: 1 }));
  assert.ok(f.settledProbe.equals(steady));
});

// Scripted probe: returns the scripted buffers in order, and throws if
// called past the end, so a test that over- or under-probes fails loudly.
function scriptedProbe(script) {
  let i = 0;
  const fn = async () => {
    if (i >= script.length) throw new Error(`probe called ${i + 1} times, script has ${script.length}`);
    return script[i++];
  };
  fn.calls = () => i;
  return fn;
}

function countingCapture() {
  const kept = [];
  const fn = async () => {
    const png = Buffer.from(`png-${kept.length + 1}`);
    kept.push(png);
    return png;
  };
  fn.kept = kept;
  return fn;
}

const TELEMETRY_KEYS = ["preFenceAttempts", "preFenceProbes", "preFenceRetried", "postCaptureMismatch", "recaptures", "totalProbes"];

test("captureWithFence: post-capture probe agrees, single capture, recaptures 0", async () => {
  const probe = scriptedProbe([Buffer.from("same"), Buffer.from("same"), Buffer.from("same")]);
  const capture = countingCapture();
  const { png, telemetry } = await withEnv(undefined, () => captureWithFence(null, DIMS, capture, { probe, retryMs: 1 }));
  assert.ok(png.equals(Buffer.from("png-1")));
  assert.equal(capture.kept.length, 1, "exactly one capture");
  assert.equal(probe.calls(), 3, "2 pre-capture probes + 1 post-capture probe");
  assert.deepEqual(Object.keys(telemetry).sort(), [...TELEMETRY_KEYS].sort());
  assert.deepEqual(telemetry, { preFenceAttempts: 1, preFenceProbes: 2, preFenceRetried: false, postCaptureMismatch: false, recaptures: 0, totalProbes: 3 });
});

test("captureWithFence: post-capture probe disagrees once, one recapture, second capture kept", async () => {
  // Pre fence pair A,A; post B (mismatch); recapture fence pair B,B; post B (agree).
  const A = Buffer.from("a");
  const B = Buffer.from("b");
  const probe = scriptedProbe([A, A, B, B, B, B]);
  const capture = countingCapture();
  const { png, telemetry } = await withEnv(undefined, () => captureWithFence(null, DIMS, capture, { probe, retryMs: 1 }));
  assert.ok(png.equals(Buffer.from("png-2")), "the recapture is kept, the torn first capture is discarded");
  assert.equal(capture.kept.length, 2);
  assert.equal(probe.calls(), 6);
  assert.deepEqual(telemetry, { preFenceAttempts: 2, preFenceProbes: 4, preFenceRetried: false, postCaptureMismatch: true, recaptures: 1, totalProbes: 6 });
});

test("captureWithFence: persistent disagreement fails loudly after exactly the bound", async () => {
  assert.equal(PAINT_FENCE_MAX_RECAPTURES, 3, "bound is 3 recaptures");
  // Each round the surface settles on a new value, then moves again
  // before the post-capture probe: A,A post B; B,B post C; C,C post D;
  // D,D post E. That is 1 initial capture + 3 recaptures = 4 captures.
  const [A, B, C, D, E] = ["a", "b", "c", "d", "e"].map((s) => Buffer.from(s));
  const probe = scriptedProbe([A, A, B, B, B, C, C, C, D, D, D, E]);
  const capture = countingCapture();
  await assert.rejects(
    () => withEnv(undefined, () => captureWithFence(null, DIMS, capture, { probe, retryMs: 1 })),
    (e) => e.code === "PAINT_FENCE_RECAPTURE_EXHAUSTED" && /3 recaptures/.test(e.message),
  );
  assert.equal(capture.kept.length, 4, "initial capture plus exactly 3 recaptures, then it stops");
  assert.equal(probe.calls(), 12, "4 fences of 2 probes plus 4 post-capture probes");
});

test("captureWithFence: fence disabled means no probe traffic at all", async () => {
  const probe = async () => { throw new Error("probe must not be called while the fence is off"); };
  const capture = countingCapture();
  const { png, telemetry } = await withEnv("0", () => captureWithFence(null, DIMS, capture, { probe, retryMs: 1 }));
  assert.ok(png.equals(Buffer.from("png-1")));
  assert.equal(capture.kept.length, 1);
  assert.deepEqual(telemetry, { preFenceAttempts: 0, preFenceProbes: 0, preFenceRetried: false, postCaptureMismatch: false, recaptures: 0, totalProbes: 0 });
});

test("captureWithFence: pre-capture retry is recorded, and reads as pre-capture, not post-capture", async () => {
  // First pair torn-a/torn-b disagrees, second pair settled/settled
  // agrees; post-capture probe agrees. A tear caught pre-capture.
  const settled = Buffer.from("settled");
  const probe = scriptedProbe([Buffer.from("torn-a"), Buffer.from("torn-b"), settled, settled, settled]);
  const capture = countingCapture();
  const { telemetry } = await withEnv(undefined, () => captureWithFence(null, DIMS, capture, { probe, retryMs: 1 }));
  assert.equal(capture.kept.length, 1);
  assert.deepEqual(telemetry, { preFenceAttempts: 2, preFenceProbes: 4, preFenceRetried: true, postCaptureMismatch: false, recaptures: 0, totalProbes: 5 });
});

function runCli(args, env = {}) {
  return new Promise((resolveP) => {
    execFile("node", [CLI, ...args], { cwd: ROOT, env: { ...process.env, ...env }, timeout: 300000 }, (err, stdout, stderr) => {
      resolveP({ code: err ? err.code : 0, stdout, stderr });
    });
  });
}

test("live: 4-frame previs with the fence on keeps frame 0 pixel-identical", async () => {
  const out = resolve(ROOT, ".tmp", "test-fence-live");
  const r = await runCli(["render", FIXTURE, "--profile", "previs", "--out", out, "--frames", "0:4"]);
  assert.equal(r.code, 0, r.stderr);
  const hashes = JSON.parse(readFileSync(resolve(out, "frame-hashes.json"), "utf8"));
  assert.equal(hashes["0"], GOOD_FRAME0);
});
