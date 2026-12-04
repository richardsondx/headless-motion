// P4 proof gate — run for real, never hand-written.
//
//   node tests/qa/proof-gate-p4.mjs
//
// Runs the gate the way the task states it: deliberately break a limb,
// drift a proportion, and break a loop in test scenes, and show QA fails
// with a named check and a frame number before any human watches it;
// run the clean versions and show QA passes. Pixel half runs the real
// Python QA CLI (src/qa/cli.py) on small synthetic frame sets. Task 2
// renders scene-milo twice at 480p previs with Milo's upper-arm bone
// length changed and diffs the kept PNGs pixel by pixel. Task 3 checks
// by grep whether the renderer reads face.mouthShape/mouthOpen yet.
//
// Writes tests/qa/proof-gate-p4-result.json (this script is the only
// writer) and prints it. Exit 0 only when every expected outcome
// matched; exit 1 lists the mismatches. Writes go through a
// verify-after-write retry loop (the sandbox write gate flaps).
import { execFile } from "node:child_process";
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { resolveShow } from "../../src/show/resolver.mjs";
import { compileMotion } from "../../src/motion/compiler.mjs";
import { hipOf, shoulderOf, restFootOf, rigLengthsPx } from "../../src/motion/audit.mjs";
import { solveTwoBone } from "../../src/rig/ik.mjs";
import { runQA, BONE_VARIANCE_PCT, JUMP_PCT, ACCEL_RATIO, LOOP_POSE_DELTA, LOOP_VELOCITY_PCT } from "../../src/qa/engine.mjs";
import { renderScene } from "../../src/renderer/render.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "..", "..");
const TMP = resolve(ROOT, ".tmp", "proof-gate-p4");
const OUT = resolve(HERE, "proof-gate-p4-result.json");
const H = 400;
const mismatches = [];
const expect = (cond, label) => { if (!cond) mismatches.push(label); };

const clone = (v) => JSON.parse(JSON.stringify(v));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function writeVerified(path, data) {
  const buf = Buffer.isBuffer(data) ? data : Buffer.from(data);
  for (let attempt = 1; attempt <= 10; attempt++) {
    try {
      writeFileSync(path, buf);
      const back = readFileSync(path);
      if (back.equals(buf) && back.length > 0) return attempt;
    } catch { /* flap: retry with a fresh write */ }
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 200);
  }
  throw new Error(`WRITE_FAIL ${path} after 10 attempts`);
}

function run(cmd, args, opts = {}) {
  return new Promise((resolveP) => {
    execFile(cmd, args, { cwd: ROOT, timeout: opts.timeout || 300000, maxBuffer: 64 * 1024 * 1024 },
      (err, stdout, stderr) => resolveP({ code: err ? err.code : 0, stdout: String(stdout || ""), stderr: String(stderr || "") }));
  });
}

// ---------------------------------------------------------- fixtures
// Same builders as tests/qa/geometry.test.mjs (copied, not imported:
// that file runs its test suite on import).
const FX = new URL("../show/fixtures/", import.meta.url);
const load = (name) => JSON.parse(readFileSync(new URL(name, FX), "utf8"));

function fresh() {
  const { bundle } = resolveShow({
    bible: load("bible.json"),
    characters: [load("character-milo.json"), load("character-nia.json")],
    episode: load("episode.json"),
    scenesById: new Map([["scene-milo", load("scene-milo.json")], ["scene-nia", load("scene-nia.json")]]),
  });
  return { bundle, rig: load("character-milo.json").rig };
}

function walkFrames() {
  const { bundle, rig } = fresh();
  const scene = JSON.parse(JSON.stringify(bundle.scenes[0].scene));
  const { frames } = compileMotion({ bundle, scene, directives: [{ on: "milo-1", do: "walkTo", to: { x: 1200, y: 500 }, gait: "walk", t0: 0, t1: 48 }] });
  return { states: frames["milo-1"], rig };
}

function sineLoopFrames() {
  const { rig } = fresh();
  const L = rigLengthsPx(rig, H);
  const root = { x: 900, y: 500 };
  const hip = hipOf(root, H, L.legLen);
  const states = [];
  for (let f = 0; f <= 48; f++) {
    const ph = (2 * Math.PI * f) / 24;
    const arms = {};
    for (const side of ["left", "right"]) {
      const sgn = side === "left" ? 1 : -1;
      arms[side] = { targetUnits: { x: 0, y: 1 }, hand: "mitt", reached: false, shoulderDeg: sgn * 20 * Math.sin(ph), elbowDeg: 30 };
    }
    const legs = {};
    for (const side of ["left", "right"]) {
      legs[side] = { foot: restFootOf(hip, side, H, L.legLen), planted: true, pinned: true };
    }
    states.push({ frame: f, root: { ...root }, arms, legs });
  }
  return { states, rig };
}

function standingJoints({ upperArmPx = 52, forearmPx = 48 } = {}) {
  const { rig } = fresh();
  const L = rigLengthsPx(rig, H);
  const root = { x: 900, y: 500 };
  const hip = hipOf(root, H, L.legLen);
  const shoulderL = shoulderOf(hip, "left", H);
  const shoulderR = shoulderOf(hip, "right", H);
  const mkArm = (shoulder) => ({
    shoulder,
    elbow: { x: shoulder.x, y: shoulder.y + upperArmPx },
    hand: { x: shoulder.x, y: shoulder.y + upperArmPx + forearmPx },
  });
  const mkLeg = (side) => {
    const foot = restFootOf(hip, side, H, L.legLen);
    const knee = solveTwoBone(hip, foot, L.legL1, L.legL2).elbow;
    return { knee, foot };
  };
  const armL = mkArm(shoulderL);
  const armR = mkArm(shoulderR);
  const legL = mkLeg("left");
  const legR = mkLeg("right");
  return {
    root: { ...root }, hip: { ...hip },
    headTop: { x: hip.x, y: hip.y - 0.45 * H },
    head: { x: hip.x, y: hip.y - 0.36 * H },
    shoulderMid: { x: hip.x, y: hip.y - 0.18 * H },
    torsoMid: { x: hip.x, y: hip.y - 0.09 * H },
    shoulderleft: armL.shoulder, elbowleft: armL.elbow, handleft: armL.hand,
    shoulderright: armR.shoulder, elbowright: armR.elbow, handright: armR.hand,
    kneeleft: legL.knee, footleft: legL.foot, kneeright: legR.knee, footright: legR.foot,
  };
}

const failOf = (report, checkId, code) => report.checks.find((c) => c.id === checkId)?.failures.find((f) => f.code === code);
const slim = (report) => report.checks.map((c) => ({
  id: c.id, status: c.status, measured: c.measured, threshold: c.threshold, unit: c.unit,
  failures: c.failures.map((f) => ({ code: f.code, frame: f.frame, measured: f.measured, threshold: f.threshold, detail: f.detail })),
}));

// ---------------------------------------------------------- task 1a: geometry
async function geometry() {
  const cases = [];

  // Clean walk.
  {
    const { states, rig } = walkFrames();
    const report = runQA(states, rig, { figureHeightPx: H });
    cases.push({ id: "G-clean-walk", whatBroken: "nothing (clean compiler walk, 49 frames)", expected: "pass", verdict: report.verdict, framesExamined: report.framesExamined, failedCodes: report.failedCodes, checks: slim(report) });
    expect(report.verdict === "pass", "G-clean-walk should pass");
    expect(report.checks.find((c) => c.id === "loop-parity").status === "skip", "G-clean-walk loop should skip, not fake a pass");
  }
  // Clean loop.
  {
    const { states, rig } = sineLoopFrames();
    const report = runQA(states, rig, { figureHeightPx: H, loop: true });
    cases.push({ id: "G-clean-loop", whatBroken: "nothing (clean 49-frame periodic in-place loop)", expected: "pass", verdict: report.verdict, framesExamined: report.framesExamined, failedCodes: report.failedCodes, checks: slim(report) });
    expect(report.verdict === "pass", "G-clean-loop should pass");
  }
  // Broken limb: unreachable target at frame 24.
  {
    const { states, rig } = walkFrames();
    const broken = clone(states);
    broken[24].arms.left.targetUnits = { x: 1.5, y: 0 };
    broken[24].arms.left.reached = false;
    const report = runQA(broken, rig, { figureHeightPx: H });
    const f1 = failOf(report, "bone-ik", "QA_IK_UNREACHABLE");
    const f2 = failOf(report, "bone-ik", "QA_BONE_LENGTH_VARIANCE");
    cases.push({ id: "G-broken-limb", whatBroken: "left arm target pushed to 1.5x reach at frame 24 (targetUnits {x:1.5,y:0})", expected: "fail QA_IK_UNREACHABLE frame 24", verdict: report.verdict, framesExamined: report.framesExamined, failedCodes: report.failedCodes, checkCode: f1?.code ?? null, frame: f1?.frame ?? null, measured: f1?.measured ?? null, threshold: f1?.threshold ?? null, secondFailure: f2 ? { code: f2.code, frame: f2.frame, measured: f2.measured, threshold: f2.threshold } : null, checks: slim(report) });
    expect(report.verdict === "fail", "G-broken-limb should fail");
    expect(f1 && f1.frame === 24 && f1.measured === 1.5 && f1.threshold === 1, "G-broken-limb QA_IK_UNREACHABLE frame 24 measured 1.5 threshold 1");
    expect(Boolean(f2), "G-broken-limb should also fail QA_BONE_LENGTH_VARIANCE");
  }
  // Proportion drift: upper arm +10%, forearm -12.9%, reach unchanged.
  {
    const { rig } = fresh();
    const joints = standingJoints({ upperArmPx: 57.2, forearmPx: 41.8 });
    const states = Array.from({ length: 5 }, (_, f) => ({ frame: f, joints: clone(joints) }));
    const report = runQA(states, rig, { figureHeightPx: H });
    const boneFails = report.checks.find((c) => c.id === "bone-ik").failures.filter((f) => f.code === "QA_BONE_LENGTH_VARIANCE");
    const worst = Math.max(...boneFails.map((f) => f.measured));
    cases.push({ id: "G-proportion-drift", whatBroken: "upper arm 52->57.2 px (+10%), forearm 48->41.8 px (-12.9%), total reach unchanged at 99 px, all 5 frames", expected: "fail QA_BONE_LENGTH_VARIANCE, no QA_IK_UNREACHABLE, kinematics pass", verdict: report.verdict, framesExamined: report.framesExamined, failedCodes: report.failedCodes, checkCode: "QA_BONE_LENGTH_VARIANCE", frame: boneFails[0]?.frame ?? null, measured: worst, threshold: BONE_VARIANCE_PCT, unreachablePresent: report.failedCodes.includes("QA_IK_UNREACHABLE"), kinematicsStatus: report.checks.find((c) => c.id === "kinematics").status, checks: slim(report) });
    expect(report.verdict === "fail", "G-proportion-drift should fail");
    expect(worst > 12 && worst < 14, `G-proportion-drift worst variance ${worst}% should be 12-14%`);
    expect(!report.failedCodes.includes("QA_IK_UNREACHABLE"), "G-proportion-drift must not be unreachable (reach unchanged)");
    expect(report.checks.find((c) => c.id === "kinematics").status === "pass", "G-proportion-drift kinematics should still pass (static pose)");
  }
  // Broken loop: last frame offset by 2 deg.
  {
    const { states, rig } = sineLoopFrames();
    const bad = clone(states);
    bad[48].arms.left.shoulderDeg += 2;
    const report = runQA(bad, rig, { figureHeightPx: H, loop: true });
    const f = failOf(report, "loop-parity", "QA_LOOP_POSE_DELTA");
    cases.push({ id: "G-broken-loop", whatBroken: "loop last frame (48) left shoulder +2 deg vs frame 0", expected: "fail QA_LOOP_POSE_DELTA frame 48", verdict: report.verdict, framesExamined: report.framesExamined, failedCodes: report.failedCodes, checkCode: f?.code ?? null, frame: f?.frame ?? null, measured: f?.measured ?? null, threshold: f?.threshold ?? null, checks: slim(report) });
    expect(report.verdict === "fail", "G-broken-loop should fail");
    expect(f && f.frame === 48 && f.measured > LOOP_POSE_DELTA && f.threshold === LOOP_POSE_DELTA, "G-broken-loop QA_LOOP_POSE_DELTA frame 48 measured >1e-4 threshold 1e-4");
  }
  // Bonus: joint jump, one-frame 60 deg snap.
  {
    const { states, rig } = sineLoopFrames();
    const jumped = clone(states);
    jumped[12].arms.left.shoulderDeg += 60;
    const report = runQA(jumped, rig, { figureHeightPx: H });
    const f = failOf(report, "kinematics", "QA_JOINT_JUMP");
    cases.push({ id: "G-joint-jump", whatBroken: "left shoulder +60 deg for one frame only (frame 12)", expected: "fail QA_JOINT_JUMP frame 12", verdict: report.verdict, framesExamined: report.framesExamined, failedCodes: report.failedCodes, checkCode: f?.code ?? null, frame: f?.frame ?? null, measured: f?.measured ?? null, threshold: f?.threshold ?? null, checks: slim(report) });
    expect(report.verdict === "fail", "G-joint-jump should fail");
    expect(f && f.frame === 12 && f.measured > JUMP_PCT && f.threshold === JUMP_PCT, "G-joint-jump QA_JOINT_JUMP frame 12 measured >15 threshold 15");
  }
  return cases;
}

// ---------------------------------------------------------- task 1b: pixel CLI
const W = 32, Hh = 24;
function ppmFrame(dir, i, pixelFn) {
  const buf = Buffer.alloc(W * Hh * 3);
  for (let y = 0; y < Hh; y++) for (let x = 0; x < W; x++) {
    const [r, g, b] = pixelFn(x, y);
    const o = (y * W + x) * 3;
    buf[o] = r; buf[o + 1] = g; buf[o + 2] = b;
  }
  writeVerified(resolve(dir, `${String(i).padStart(6, "0")}.ppm`),
    Buffer.concat([Buffer.from(`P6\n${W} ${Hh}\n255\n`), buf]));
}
function framesDir(name, n, pixelFn) {
  const dir = resolve(TMP, "pixel", name);
  mkdirSync(dir, { recursive: true });
  for (let i = 0; i < n; i++) ppmFrame(dir, i, (x, y) => pixelFn(i, x, y));
  return dir;
}
const drift = (i, x, y) => {
  const v = 128 + Math.round(50 * Math.sin((x + i * 0.25) / 16) + 30 * Math.cos(y / 6));
  return [v, v, v];
};
const still = (i, x, y) => drift(0, x, y);
const black = () => [0, 0, 0];
const byCode = (report, code) => report.checks.find((c) => c.code === code);

async function pixel() {
  const cases = [];
  const cli = async (args) => {
    const r = await run("python3", [resolve(ROOT, "src", "qa", "cli.py"), ...args]);
    let report = null;
    try { report = JSON.parse(r.stdout); } catch { /* keep raw stdout */ }
    return { exitCode: r.code, stdout: r.stdout, stderr: r.stderr, report };
  };

  // Clean static clip: flicker + seam pass, LPIPS UNMEASURED blocks a PASS gate.
  {
    const dir = framesDir("clean-static", 8, still);
    const r = await cli(["--frames-dir", dir, "--skip-determinism"]);
    const flick = byCode(r.report, "P4-FLICKER-SSIM");
    const seam = byCode(r.report, "P4-LOOP-SEAM-SSIM");
    const lpips = byCode(r.report, "P4-LOOP-SEAM-LPIPS");
    cases.push({ id: "P-clean-static", whatBroken: "nothing (8 identical frames)", expected: "flicker PASS, seam PASS, LPIPS UNMEASURED, gate UNMEASURED, exit 1", gate: r.report?.gate ?? null, exitCode: r.exitCode, flickerSsim: flick, loopSeamSsim: seam, loopSeamLpips: lpips });
    expect(flick?.status === "PASS" && seam?.status === "PASS", "P-clean-static flicker+seam should PASS");
    expect(lpips?.status === "UNMEASURED" && lpips?.value === null, "P-clean-static LPIPS must be UNMEASURED, never a fake pass");
    expect(r.report?.gate === "UNMEASURED" && r.exitCode !== 0, "P-clean-static gate UNMEASURED with nonzero exit");
  }
  // Black flash at frame 4: flicker fails, named frame 5.
  {
    const dir = framesDir("flash", 8, (i, x, y) => (i === 4 ? black() : drift(i, x, y)));
    const r = await cli(["--frames-dir", dir, "--skip-determinism"]);
    const ssim = byCode(r.report, "P4-FLICKER-SSIM");
    cases.push({ id: "P-flash", whatBroken: "frame 4 replaced with solid black (one-frame flash)", expected: "fail P4-FLICKER-SSIM frame 5, drop >0.05, gate FAIL", gate: r.report?.gate ?? null, exitCode: r.exitCode, checkCode: ssim?.code ?? null, frame: ssim?.frame ?? null, measured: ssim?.value ?? null, threshold: ssim?.threshold ?? null, status: ssim?.status ?? null });
    expect(ssim?.status === "FAIL" && ssim?.frame === 5 && ssim?.value > 0.05 && ssim?.threshold === 0.05, "P-flash FLICKER-SSIM FAIL frame 5 drop >0.05");
    expect(r.report?.gate === "FAIL", "P-flash gate FAIL");
  }
  // Open loop: last frame black, seam fails at frame 7.
  {
    const dir = framesDir("open-loop", 8, (i, x, y) => (i === 7 ? black() : drift(i, x, y)));
    const r = await cli(["--frames-dir", dir, "--skip-determinism"]);
    const seam = byCode(r.report, "P4-LOOP-SEAM-SSIM");
    cases.push({ id: "P-open-loop", whatBroken: "final frame (7) replaced with solid black (loop does not close)", expected: "fail P4-LOOP-SEAM-SSIM frame 7, SSIM <0.98, gate FAIL", gate: r.report?.gate ?? null, exitCode: r.exitCode, checkCode: seam?.code ?? null, frame: seam?.frame ?? null, measured: seam?.value ?? null, threshold: seam?.threshold ?? null, status: seam?.status ?? null });
    expect(seam?.status === "FAIL" && seam?.frame === 7 && seam?.value < 0.98 && seam?.threshold === 0.98, "P-open-loop LOOP-SEAM-SSIM FAIL frame 7 SSIM <0.98");
    expect(r.report?.gate === "FAIL", "P-open-loop gate FAIL");
  }
  // Determinism: identical runs pass; one changed pixel fails at frame 3.
  {
    const a = framesDir("det-a", 6, drift);
    const b = framesDir("det-b", 6, drift);
    const ok = await cli(["--frames-dir", a, "--frames-dir-b", b]);
    const det = byCode(ok.report, "P4-DETERMINISM");
    cases.push({ id: "P-determinism-clean", whatBroken: "nothing (two identical 6-frame runs)", expected: "P4-DETERMINISM PASS, 100% hashes, 0 diff pixels", gate: ok.report?.gate ?? null, exitCode: ok.exitCode, checkCode: det?.code ?? null, frame: det?.frame ?? null, measured: det?.value ?? null, threshold: det?.threshold ?? null, status: det?.status ?? null });
    expect(det?.status === "PASS" && det?.value?.hash_match_pct === 100 && det?.value?.diff_pixels === 0, "P-determinism-clean should PASS 100%/0px");
    ppmFrame(b, 3, (x, y) => (x === 0 && y === 0 ? [255, 0, 0] : drift(3, x, y)));
    const bad = await cli(["--frames-dir", a, "--frames-dir-b", b]);
    const detBad = byCode(bad.report, "P4-DETERMINISM");
    cases.push({ id: "P-determinism-one-pixel", whatBroken: "one pixel (0,0) in frame 3 of run B changed to red", expected: "fail P4-DETERMINISM frame 3, diff_pixels 1, gate FAIL", gate: bad.report?.gate ?? null, exitCode: bad.exitCode, checkCode: detBad?.code ?? null, frame: detBad?.frame ?? null, measured: detBad?.value ?? null, threshold: detBad?.threshold ?? null, status: detBad?.status ?? null });
    expect(detBad?.status === "FAIL" && detBad?.frame === 3 && detBad?.value?.diff_pixels === 1, "P-determinism-one-pixel FAIL frame 3 diff 1");
    expect(bad.report?.gate === "FAIL", "P-determinism-one-pixel gate FAIL");
  }
  return cases;
}

// ---------------------------------------------------------- task 2: render diff
async function renderDiff() {
  const dir = resolve(TMP, "render-diff");
  mkdirSync(dir, { recursive: true });
  const baseScene = JSON.parse(readFileSync(resolve(ROOT, "tests", "show", "fixtures", "scene-milo.json"), "utf8"));
  const longScene = clone(baseScene);
  // The fixture's font src is relative (fonts/Montserrat-Bold.ttf) and
  // there is no fonts dir beside it in tests/show/fixtures/ — the
  // fixture is a compileMotion fixture, never rendered in place. Point
  // the copies at the real font file (tests/fixtures/fonts/), the same
  // file scene-min renders with. This changes no scene content.
  for (const scene of [baseScene, longScene]) {
    for (const f of scene.fonts || []) {
      f.src = resolve(ROOT, "tests", "fixtures", "fonts", f.src.split("/").pop());
    }
  }
  const miloNode = longScene.nodes.find((n) => n.id === "milo");
  const baseL1 = miloNode.rig.L1;
  // +50% (78 px) is NOT a valid scene: validate.mjs caps L1 to
  // 0.11-0.15 of figureHeight (44-60 px at 400 px). Use the max valid
  // change, 52 -> 60 px (+15.4%), so the render tests a real bone
  // change, not a rejected scene.
  miloNode.rig.L1 = 60;
  writeVerified(resolve(dir, "scene-base.json"), JSON.stringify(baseScene, null, 2) + "\n");
  writeVerified(resolve(dir, "scene-long-arm.json"), JSON.stringify(longScene, null, 2) + "\n");
  const timed = async (fn) => {
    const t0 = process.hrtime.bigint();
    const result = await fn();
    return { result, seconds: Number(process.hrtime.bigint() - t0) / 1e9 };
  };
  const renders = {};
  for (const [name, scenePath] of [["base", resolve(dir, "scene-base.json")], ["base-repeat", resolve(dir, "scene-base.json")], ["long-arm", resolve(dir, "scene-long-arm.json")]]) {
    const outDir = resolve(dir, name);
    const { result, seconds } = await timed(() =>
      renderScene({ scenePath, profileName: "previs", outDir, frames: [0, 12], keepFrames: true }));
    renders[name] = { outDir, seconds: +seconds.toFixed(2), video: result.video ?? null, framesDir: resolve(outDir, "frames") };
  }
  const diff = async (a, b, zone) => {
    const r = await run("python3", [resolve(HERE, "diff-frames-p4.py"), a, b, `--zone=${zone}`]);
    if (r.code !== 0) throw new Error(`diff-frames failed: ${r.stderr}`);
    return JSON.parse(r.stdout);
  };
  // Zones are computed from the KEPT PNG size, not the previs video
  // size: renderScene captures at scene size (1920x1080) and only the
  // encoded video is 854x480. Read the size from the PNG header.
  const firstPng = resolve(renders.base.framesDir, readdirSync(renders.base.framesDir).filter((f) => f.endsWith(".png")).sort()[0]);
  const hdr = readFileSync(firstPng);
  const frameW = hdr.readUInt32BE(16);
  const frameH = hdr.readUInt32BE(20);
  const sx = frameW / 1920;
  const sy = frameH / 1080;
  const z = (x0, y0, x1, y1) => `${Math.round(x0 * sx)},${Math.round(y0 * sy)},${Math.round(x1 * sx)},${Math.round(y1 * sy)}`;
  const zArr = (x0, y0, x1, y1) => [Math.round(x0 * sx), Math.round(y0 * sy), Math.round(x1 * sx), Math.round(y1 * sy)];
  // Milo swept zone: shoulder (1000,600), max corner distance 316 px.
  const miloZone = z(684, 284, 1316, 916);
  const miloZoneArr = zArr(684, 284, 1316, 916);
  // Bar-only strip: bar swept area (x 160-1600, y 600-840) west of the
  // Milo zone; title strip: the static title text box.
  const barZone = z(160, 600, 683, 840);
  const barZoneArr = zArr(160, 600, 683, 840);
  const titleZone = z(160, 120, 1760, 280);
  const titleZoneArr = zArr(160, 120, 1760, 280);
  const control = await diff(renders.base.framesDir, renders["base-repeat"].framesDir, miloZone);
  const changed = await diff(renders.base.framesDir, renders["long-arm"].framesDir, miloZone);
  const barRun = await diff(renders.base.framesDir, renders["long-arm"].framesDir, barZone);
  const titleRun = await diff(renders.base.framesDir, renders["long-arm"].framesDir, titleZone);
  const inside = (run) => run.per_frame.reduce((n, f) => n + (f.diff_pixels_inside_zone ?? 0), 0);
  const barOnlyChanged = inside(barRun);
  const titleChanged = inside(titleRun);
  const result = {
    scene: "tests/show/fixtures/scene-milo.json (node milo, rig role upper, shoulder [1000,600])",
    profile: "previs (854x480)",
    frames: "0-11 (12 frames)",
    boneChange: { node: "milo", rig: "L1", fromPx: baseL1, toPx: 60, change: "+15.4% (max valid: validate.mjs caps L1 to 0.11-0.15 of figureHeight, 44-60 px)" },
    characterFileNote: "character-milo.json rig.bones upperArm 0.13 is NOT read by renderScene (no hme.character loader in src/renderer; grep: 0 character references in src/renderer/*.mjs outside asset absolutizing). The render-effective copy of that bone is the scene node rig.L1 (52 px, matching 0.13 x 400 px figure height). Changing only the character file cannot change pixels; the change was made where the renderer reads it, and this is recorded as a gap, not hidden.",
    renders: { base_s: renders.base.seconds, base_repeat_s: renders["base-repeat"].seconds, long_arm_s: renders["long-arm"].seconds, total_s: +(renders.base.seconds + renders["base-repeat"].seconds + renders["long-arm"].seconds).toFixed(2) },
    controlBaseVsBaseRepeat: { totalDiffPixels: control.total_diff_pixels, framesWithDiff: control.frames_with_diff },
    baseVsLongArm: { totalDiffPixels: changed.total_diff_pixels, framesWithDiff: changed.frames_with_diff, unionBbox: changed.union_bbox, diffPixelsOutsideMiloZone: changed.diff_pixels_outside_zone, perFrame: changed.per_frame },
    frameSize: { width: frameW, height: frameH, note: "kept PNGs are scene size (1920x1080); only the encoded video is previs 854x480, so zones are scaled from the PNG header" },
    zones: { miloSwept: miloZoneArr, barOnlyStrip: barZoneArr, title: titleZoneArr },
    barOnlyStrip: { zone: barZoneArr, diffPixelsInside: barOnlyChanged, note: "bar swept area west of the Milo zone; any pixels here would mean the bar (a different node) changed" },
    titleStrip: { zone: titleZoneArr, diffPixelsInside: titleChanged, note: "static title text box; any pixels here would mean a node other than Milo changed" },
    verdict: control.total_diff_pixels === 0 && changed.total_diff_pixels > 0 && changed.diff_pixels_outside_zone === 0 && barOnlyChanged === 0 && titleChanged === 0
      ? "PROVED: the bone change changed only Milo pixels"
      : "NOT PROVED: see numbers",
  };
  expect(control.total_diff_pixels === 0, `render control base vs base-repeat must be 0 diff pixels, got ${control.total_diff_pixels}`);
  expect(changed.total_diff_pixels > 0, "render long-arm must differ from base on at least one pixel");
  expect(changed.diff_pixels_outside_zone === 0, `render diff must stay inside the Milo zone, got ${changed.diff_pixels_outside_zone} outside`);
  expect(barOnlyChanged === 0, `render diff must not touch the bar-only strip, got ${barOnlyChanged}`);
  expect(titleChanged === 0, `render diff must not touch the title strip, got ${titleChanged}`);
  return result;
}

// ---------------------------------------------------------- task 3: mouth check
async function mouth() {
  const grep = async (pattern, ...paths) => {
    const r = await run("grep", ["-rn", pattern, ...paths]);
    return { hits: r.stdout.trim() ? r.stdout.trim().split("\n") : [], exitCode: r.code };
  };
  const inRendererDraw = await grep("mouthShape", "src/renderer", "src/draw");
  const faceCallers = await grep("face\\(", "src/draw/face.mjs");
  const unionCallers = await grep("compileSilhouetteUnion", "src");
  const renderCharCallers = await grep("renderCharacter", "src");
  const codeCallers = (hits, selfFile) => hits.filter((h) => h.includes(".mjs:") && !h.includes(selfFile));
  const evidence = {
    faceSignature: "face(head, view, expression) in src/draw/face.mjs: mouth type comes only from EXPRESSIONS[expression].mouth (smile/open/o); no mouthShape/mouthOpen parameter",
    mouthShapeConsumersOutsideDialogue: inRendererDraw.hits,
    mouthShapeHitsInRendererOrDraw: inRendererDraw.hits.length,
    // Code callers only: the schema JSON mentions the function name in
    // a description string, which is not a call.
    compileSilhouetteUnionCallersInSrc: codeCallers(unionCallers.hits, "src/renderer/compile.mjs"),
    renderCharacterCallersInSrc: renderCharCallers.hits.filter((h) => !h.includes("src/draw/render.mjs") && !h.includes("src/draw/index.mjs")),
    mouthMjsClaim: "src/dialogue/mouth.mjs header says 'The renderer reads mouthShape where it exists' — no code in src/renderer or src/draw does; the claim is not true in code",
    renderPath: "renderScene renders hme.scene nodes (text/shape/image) only; motion-compiler frames (which carry face.mouthShape) are never drawn by the renderer, and compileSilhouetteUnion (the only renderer fn taking faceSvg) is called only from tests",
  };
  const stillTrue = inRendererDraw.hits.length === 0
    && codeCallers(unionCallers.hits, "src/renderer/compile.mjs").length === 0
    && renderCharCallers.hits.filter((h) => !h.includes("src/draw/render.mjs") && !h.includes("src/draw/index.mjs")).length === 0;
  const decision = {
    stillTrue,
    hookBuilt: false,
    reason: stillTrue
      ? "A pixel lip-sync proof needs three things that do not exist: (1) face() accepting a mouthShape/mouthOpen override (src/draw/face.mjs, editing it is out of scope: new files only under tests/qa/ and src/qa/), (2) a per-frame character-draw path in the renderer (renderScene never draws motion frames or actors), (3) a scene-node face channel to carry the mouth per frame. That is a new pipeline, not a minimal additive hook, so per the task rule it was NOT built."
      : "Unexpected: a consumer appeared; re-check before building.",
  };
  expect(stillTrue, "mouth gap should still be true (no renderer consumer of mouthShape)");
  return { ...evidence, ...decision };
}

// ---------------------------------------------------------- main
async function main() {
  mkdirSync(TMP, { recursive: true });
  try {
    const geometryCases = await geometry();
    const pixelCases = await pixel();
    const renderDiffResult = await renderDiff();
    const mouthResult = await mouth();
    return finish({ geometryCases, pixelCases, renderDiffResult, mouthResult });
  } catch (err) {
    // A crash must still leave a result file, never silence.
    const partial = {
      gate: "P4 proof gate",
      generatedBy: "tests/qa/proof-gate-p4.mjs — run, not hand-written",
      error: { message: String(err?.message || err), stage: err?.stage || null, code: err?.code || null },
      mismatches: [...mismatches, `CRASH: ${String(err?.message || err)}`],
      pass: false,
    };
    try { writeVerified(OUT, JSON.stringify(partial, null, 2) + "\n"); } catch { /* report the crash on stderr too */ }
    process.stdout.write(JSON.stringify(partial, null, 2) + "\n");
    console.error(`PROOF_GATE_CRASH ${String(err?.message || err)}`);
    return 1;
  }
}

function finish({ geometryCases, pixelCases, renderDiffResult, mouthResult }) {
  const result = {
    gate: "P4 proof gate",
    generatedBy: "tests/qa/proof-gate-p4.mjs — run, not hand-written; exit 0 only when every expectation matched",
    schemaNote: "geometry reports are hme.qa/1.0 (unchanged schema); this file is the proof-gate record around them",
    geometry: { engine: "src/qa/engine.mjs runQA, thresholds as implemented (bone variance 0.1%, jump 15%, accel 3x + 10% absolute, loop pose 1e-4, loop velocity 1%)", cases: geometryCases },
    pixel: { cli: "python3 src/qa/cli.py, checks 4-7", lpips: "UNMEASURED everywhere: torch/lpips is not installed; LPIPS blocks a PASS gate by design (gate UNMEASURED, never a fake pass)", cases: pixelCases },
    renderDiff: renderDiffResult,
    mouth: mouthResult,
    gaps: [
      "LPIPS unmeasured (torch/lpips not installed): no pixel check can report a PASS gate until it is installed; all pixel gates here are UNMEASURED or FAIL as measured.",
      "Character file is disconnected from the renderer: character-milo.json rig.bones is not read by renderScene; the render-effective bone lives in the scene node rig. A bone change in the character file alone changes zero pixels.",
      "Mouth/lip-sync on pixels is still unproved: renderer does not read face.mouthShape/mouthOpen, and no per-frame character-draw path exists in the renderer. Needs a new pipeline, not a minimal hook.",
    ],
    mismatches,
    pass: mismatches.length === 0,
  };
  const text = JSON.stringify(result, null, 2) + "\n";
  writeVerified(OUT, text);
  process.stdout.write(text);
  if (mismatches.length) {
    console.error(`PROOF_GATE_MISMATCHES ${mismatches.length}: ${mismatches.join(" | ")}`);
    return 1;
  }
  return 0;
}

process.exit(await main());
