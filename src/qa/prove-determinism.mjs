// P4 proof script: render determinism (check 4) on the REAL pipeline.
//
// Renders the same scene twice with the real renderScene() from
// src/renderer/render.mjs (Playwright/Chromium capture + ffmpeg encode,
// previs 480p profile per Richardson's prototyping rule), then compares
// the per-frame SHA-256 hashes from frame-hashes.json AND the kept PNG
// bytes, counting differing pixels is left to the Python QA CLI -- this
// script proves the hashes, the CLI proves the pixels.
//
//   node src/qa/prove-determinism.mjs [--scene <scene.json>]
//       [--frames a:b] [--out <dir>] [--skip]
//
// --skip: do NOT render; write a report with P4-DETERMINISM UNMEASURED
// and exit 0. A skipped run is never a pass. Use it when two renders
// are too slow for the environment; the report records that it was
// skipped, with the reason, instead of a fake pass.
//
// Exit 0 when the gate passes (or the run was skipped), 1 on FAIL,
// 2 on a render/infrastructure error. Timings are wall-clock seconds
// printed in the report (this is a harness script, not the renderer,
// so no determinism constraint applies to its own output).
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { renderScene } from "../renderer/render.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "..", "..");
const DEFAULT_SCENE = resolve(ROOT, "tests", "fixtures", "scene-min.json");

const sha256File = (p) => createHash("sha256").update(readFileSync(p)).digest("hex");

function parseArgs(argv) {
  const out = { scene: DEFAULT_SCENE, frames: [0, 24], outDir: resolve(ROOT, ".tmp", "qa-determinism"), skip: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--scene") out.scene = resolve(argv[++i]);
    else if (a === "--frames") out.frames = argv[++i].split(":").map(Number);
    else if (a === "--out") out.outDir = resolve(argv[++i]);
    else if (a === "--skip") out.skip = true;
    else throw new Error(`unknown arg ${a}`);
  }
  return out;
}

function timed(fn) {
  const t0 = process.hrtime.bigint();
  return fn().then((r) => ({ result: r, seconds: Number(process.hrtime.bigint() - t0) / 1e9 }));
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  mkdirSync(opts.outDir, { recursive: true });
  const reportPath = resolve(opts.outDir, "qa-determinism.json");

  if (opts.skip) {
    const report = {
      code: "P4-DETERMINISM", frame: null, value: null,
      threshold: { hash_match_pct: 100.0, diff_pixels_max: 0 },
      comparator: "==", status: "UNMEASURED",
      detail: "determinism proof skipped by --skip flag; scene was not rendered twice",
      scene: opts.scene, profile: "previs", timings_s: null,
    };
    writeFileSync(reportPath, JSON.stringify(report, null, 2) + "\n");
    console.log(JSON.stringify(report, null, 2));
    return 0;
  }

  const runs = [];
  for (const name of ["run1", "run2"]) {
    const outDir = resolve(opts.outDir, name);
    const { result, seconds } = await timed(() =>
      renderScene({ scenePath: opts.scene, profileName: "previs", outDir, frames: opts.frames, keepFrames: true }));
    const hashes = JSON.parse(readFileSync(resolve(outDir, "frame-hashes.json"), "utf8"));
    const pngHashes = {};
    for (const f of Object.keys(hashes)) {
      pngHashes[f] = sha256File(resolve(outDir, "frames", `${String(f).padStart(6, "0")}.png`));
    }
    runs.push({ name, outDir, seconds, hashes, pngHashes, video: result.video });
  }
  const [a, b] = runs;
  const frames = Object.keys(a.hashes).sort((x, y) => Number(x) - Number(y));
  const mismatched = frames.filter((f) => a.hashes[f] !== b.hashes[f] || a.pngHashes[f] !== b.pngHashes[f]);
  const matchPct = frames.length ? 100 * (frames.length - mismatched.length) / frames.length : 0;
  const pass = mismatched.length === 0;
  const report = {
    code: "P4-DETERMINISM", frame: mismatched.length ? Number(mismatched[0]) : null,
    value: { hash_match_pct: matchPct, diff_pixels: "see python qa cli for pixel count", frames: frames.length },
    threshold: { hash_match_pct: 100.0, diff_pixels_max: 0 },
    comparator: "==", status: pass ? "PASS" : "FAIL",
    detail: `${frames.length - mismatched.length}/${frames.length} frame hashes match`
      + (mismatched.length ? `; mismatched frames ${mismatched.join(", ")}` : "")
      + "; hashes cover both frame-hashes.json and kept PNG bytes",
    scene: opts.scene, profile: "previs",
    timings_s: { run1: +a.seconds.toFixed(2), run2: +b.seconds.toFixed(2), total: +(a.seconds + b.seconds).toFixed(2) },
  };
  writeFileSync(reportPath, JSON.stringify(report, null, 2) + "\n");
  console.log(JSON.stringify(report, null, 2));
  return pass ? 0 : 1;
}

main().then((code) => process.exit(code)).catch((e) => {
  console.error(`QA_DETERMINISM_ERROR ${e?.stage || ""} ${e?.code || ""} ${e?.message || e}`);
  process.exit(2);
});
