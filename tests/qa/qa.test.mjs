// P4 reference-free QA tests — fast unit suite.
//
// The check functions live in Python (src/qa/checks.py) so they reuse
// the real checker metrics (src/checker/metrics.py). These node tests
// drive them through the QA CLI (src/qa/cli.py) on SMALL SYNTHETIC
// frame sets written as PPM files (trivial to encode, PIL-readable).
// No browser, no render, no ffmpeg encode in this suite: the real
// render path is covered by the proof script
// (src/qa/prove-determinism.mjs, --skip tested here, full run by hand)
// and by one decode smoke test on an existing real render below.
import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { writeFileSync, mkdirSync, cpSync, existsSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "..", "..");
const CLI = resolve(ROOT, "src", "qa", "cli.py");
const PROVE = resolve(ROOT, "src", "qa", "prove-determinism.mjs");
const GOLDEN = resolve(HERE, "fixtures", "golden-look-test-f000.png");
const TMP = resolve(ROOT, ".tmp", "qa-tests");
const W = 32, H = 24;

function runQa(args) {
  return new Promise((resolveP) => {
    execFile("python3", [CLI, ...args], { cwd: ROOT, timeout: 120000 },
      (err, stdout, stderr) => resolveP({ code: err ? err.code : 0, stdout, stderr }));
  });
}

function runNode(script, args) {
  return new Promise((resolveP) => {
    execFile("node", [script, ...args], { cwd: ROOT, timeout: 120000 },
      (err, stdout, stderr) => resolveP({ code: err ? err.code : 0, stdout, stderr }));
  });
}

// P6 PPM: header + raw RGB. No encoder needed.
function ppmFrame(dir, i, pixelFn) {
  const buf = Buffer.alloc(W * H * 3);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const [r, g, b] = pixelFn(x, y);
    const o = (y * W + x) * 3;
    buf[o] = r; buf[o + 1] = g; buf[o + 2] = b;
  }
  writeFileSync(resolve(dir, `${String(i).padStart(6, "0")}.ppm`),
    Buffer.concat([Buffer.from(`P6\n${W} ${H}\n255\n`), buf]));
}

function framesDir(name, n, pixelFn) {
  const dir = resolve(TMP, name);
  mkdirSync(dir, { recursive: true });
  for (let i = 0; i < n; i++) ppmFrame(dir, i, (x, y) => pixelFn(i, x, y));
  return dir;
}

// Gentle drift: 0.25 px/frame phase shift on a 16 px wavelength, so
// consecutive SSIM stays ~0.999. (An earlier 1 px/frame drift on an
// 8 px wavelength tripped the flicker bar itself -- the fixture, not
// the check, was wrong.)
const drift = (i, x, y) => {
  const v = 128 + Math.round(50 * Math.sin((x + i * 0.25) / 16) + 30 * Math.cos(y / 6));
  return [v, v, v];
};
const black = () => [0, 0, 0];
// Static gradient: identical every frame, so flicker and seam are exact.
const still = (i, x, y) => drift(0, x, y);

const byCode = (report, code) => report.checks.find((c) => c.code === code);

test("flicker + loop seam pass on a static clip", async () => {
  const dir = framesDir("smooth", 8, still);
  const r = await runQa(["--frames-dir", dir]);
  const report = JSON.parse(r.stdout);
  assert.equal(byCode(report, "P4-FLICKER-SSIM").status, "PASS");
  assert.equal(byCode(report, "P4-FLICKER-LUMA").status, "PASS");
  assert.equal(byCode(report, "P4-LOOP-SEAM-SSIM").status, "PASS");
  // LPIPS is not installed in this environment: must be UNMEASURED, never a fake pass.
  assert.equal(byCode(report, "P4-LOOP-SEAM-LPIPS").status, "UNMEASURED");
  assert.equal(byCode(report, "P4-LOOP-SEAM-LPIPS").value, null);
  assert.equal(report.gate, "UNMEASURED"); // LPIPS unmeasured blocks a PASS gate
  assert.notEqual(r.code, 0);
});

test("flicker passes on a gentle drift (no loop closure claimed)", async () => {
  const dir = framesDir("drift", 8, drift);
  const r = await runQa(["--frames-dir", dir]);
  const report = JSON.parse(r.stdout);
  assert.equal(byCode(report, "P4-FLICKER-SSIM").status, "PASS");
  assert.equal(byCode(report, "P4-FLICKER-LUMA").status, "PASS");
});

test("flicker fails with a named frame on a black flash", async () => {
  const dir = framesDir("flash", 8, (i, x, y) => (i === 4 ? black() : drift(i, x, y)));
  const r = await runQa(["--frames-dir", dir]);
  const report = JSON.parse(r.stdout);
  const ssim = byCode(report, "P4-FLICKER-SSIM");
  assert.equal(ssim.status, "FAIL");
  // Worst pair is (4, 5): the pop BACK from black scores lower than the
  // drop into it, so the named frame is 5, the first frame after the flash.
  assert.equal(ssim.frame, 5);
  assert.ok(ssim.value > 0.05, `drop ${ssim.value} should exceed 0.05`);
  assert.equal(ssim.threshold, 0.05);
  assert.equal(report.gate, "FAIL");
});

test("luma swing fails when brightness jumps >3%", async () => {
  const dir = framesDir("bright", 4, (i, x, y) => {
    const v = i === 0 ? 100 : 140; // +40/255 = 15.7% swing
    return [v, v, v];
  });
  const r = await runQa(["--frames-dir", dir]);
  const report = JSON.parse(r.stdout);
  const luma = byCode(report, "P4-FLICKER-LUMA");
  assert.equal(luma.status, "FAIL");
  assert.equal(luma.frame, 1);
  assert.ok(luma.value > 3.0);
  assert.equal(luma.threshold, 3.0);
});

test("loop seam fails when the final frame does not return to frame 0", async () => {
  const dir = framesDir("open-loop", 8, (i, x, y) => (i === 7 ? black() : drift(i, x, y)));
  const r = await runQa(["--frames-dir", dir]);
  const report = JSON.parse(r.stdout);
  const seam = byCode(report, "P4-LOOP-SEAM-SSIM");
  assert.equal(seam.status, "FAIL");
  assert.equal(seam.frame, 7);
  assert.ok(seam.value < 0.98);
  assert.equal(seam.threshold, 0.98);
});

test("determinism passes on identical runs, fails on one changed pixel", async () => {
  const a = framesDir("det-a", 6, drift);
  const b = framesDir("det-b", 6, drift);
  const ok = await runQa(["--frames-dir", a, "--frames-dir-b", b]);
  const okReport = JSON.parse(ok.stdout);
  const det = byCode(okReport, "P4-DETERMINISM");
  assert.equal(det.status, "PASS");
  assert.equal(det.value.hash_match_pct, 100);
  assert.equal(det.value.diff_pixels, 0);

  // One pixel differs in frame 3 of run B.
  const dirB = resolve(TMP, "det-b");
  ppmFrame(dirB, 3, (x, y) => (x === 0 && y === 0 ? [255, 0, 0] : drift(3, x, y)));
  const bad = await runQa(["--frames-dir", a, "--frames-dir-b", dirB]);
  const badReport = JSON.parse(bad.stdout);
  const detBad = byCode(badReport, "P4-DETERMINISM");
  assert.equal(detBad.status, "FAIL");
  assert.equal(detBad.frame, 3);
  assert.equal(detBad.value.diff_pixels, 1);
  assert.equal(badReport.gate, "FAIL");
});

test("determinism --skip-determinism reports UNMEASURED, never a pass", async () => {
  const dir = framesDir("skip", 4, still);
  const r = await runQa(["--frames-dir", dir, "--skip-determinism"]);
  const report = JSON.parse(r.stdout);
  assert.equal(byCode(report, "P4-DETERMINISM").status, "UNMEASURED");
  assert.equal(report.gate, "UNMEASURED");
});

test("golden passes on the approved look-test frame itself", async () => {
  const dir = resolve(TMP, "golden-pass");
  mkdirSync(dir, { recursive: true });
  cpSync(GOLDEN, resolve(dir, "000000.png"));
  const r = await runQa(["--frames-dir", dir, "--golden", GOLDEN]);
  const report = JSON.parse(r.stdout);
  assert.equal(byCode(report, "P4-GOLDEN-PSNR").status, "PASS");
  assert.equal(byCode(report, "P4-GOLDEN-PSNR").value, 100);
  assert.equal(byCode(report, "P4-GOLDEN-SSIM").status, "PASS");
  assert.equal(byCode(report, "P4-GOLDEN-SSIM").value, 1);
  assert.equal(byCode(report, "P4-GOLDEN-PSNR").threshold, 38);
  assert.equal(byCode(report, "P4-GOLDEN-SSIM").threshold, 0.98);
  assert.equal(byCode(report, "P4-GOLDEN-LPIPS").status, "UNMEASURED");
});

test("golden fails on a different frame and on a size mismatch", async () => {
  // Different content at the golden's own size: solid grey 1920x1080.
  const dir = resolve(TMP, "golden-fail");
  mkdirSync(dir, { recursive: true });
  const big = Buffer.alloc(1920 * 1080 * 3, 128);
  writeFileSync(resolve(dir, "000000.ppm"),
    Buffer.concat([Buffer.from("P6\n1920 1080\n255\n"), big]));
  const r = await runQa(["--frames-dir", dir, "--golden", GOLDEN]);
  const report = JSON.parse(r.stdout);
  assert.equal(byCode(report, "P4-GOLDEN-PSNR").status, "FAIL");
  assert.ok(byCode(report, "P4-GOLDEN-PSNR").value < 38);
  assert.equal(byCode(report, "P4-GOLDEN-SSIM").status, "FAIL");
  assert.equal(report.gate, "FAIL");

  // Wrong size is a FAIL, not a skip.
  const small = framesDir("golden-small", 2, drift);
  const r2 = await runQa(["--frames-dir", small, "--golden", GOLDEN]);
  const report2 = JSON.parse(r2.stdout);
  assert.equal(byCode(report2, "P4-GOLDEN-PSNR").status, "FAIL");
  assert.match(byCode(report2, "P4-GOLDEN-PSNR").detail, /shape mismatch/);
});

test("prove-determinism --skip writes UNMEASURED without rendering", async () => {
  const out = resolve(TMP, "prove-skip");
  const r = await runNode(PROVE, ["--skip", "--out", out]);
  assert.equal(r.code, 0, r.stderr);
  const report = JSON.parse(r.stdout);
  assert.equal(report.code, "P4-DETERMINISM");
  assert.equal(report.status, "UNMEASURED");
  assert.equal(report.timings_s, null);
  assert.ok(existsSync(resolve(out, "qa-determinism.json")));
});

test("video path decodes frames via the checker decoder (tiny ffmpeg clip)", async () => {
  // Build a real mp4 from the synthetic PPMs: exercises ffmpeg decode
  // (decode.py) without the 1080p SSIM cost of a full-size render.
  const dir = framesDir("vid-src", 8, drift);
  const video = resolve(TMP, "tiny.mp4");
  await new Promise((resolveP, rejectP) => {
    execFile("ffmpeg", ["-y", "-v", "error", "-framerate", "24", "-i",
      resolve(dir, "%06d.ppm"), "-c:v", "libx264", "-pix_fmt", "yuv420p", video],
      (err) => (err ? rejectP(err) : resolveP()));
  });
  const r = await runQa(["--video", video]);
  const report = JSON.parse(r.stdout);
  assert.equal(report.frames, 8);
  const codes = report.checks.map((c) => c.code);
  assert.ok(codes.includes("P4-FLICKER-SSIM"));
  assert.ok(codes.includes("P4-LOOP-SEAM-SSIM"));
  assert.ok(report.checks.every((c) => ["PASS", "FAIL", "UNMEASURED"].includes(c.status)));
});

test("video path on a real render is NOT run in-suite at 1080p (see below)", async () => {
  // renders/smoke-1.mp4 is 300 frames at 1920x1080. decode.py loads
  // every decoded frame plus ffmpeg's whole stdout into RAM (~4 GB
  // combined), which OOM-kills this environment. That path is verified
  // by hand on a 480p previs downscale instead (see src/qa/README.md,
  // "Measured costs"), and the in-suite video test above covers the
  // decode path on a small real mp4. Streaming decode is open work.
  assert.ok(true);
});
