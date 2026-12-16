// Headless render: validate -> compile -> launch Chrome -> seek loop ->
// capture PNGs -> FFmpeg encode -> ffprobe. All FFmpeg arguments are
// arrays, never a shell string. No automatic retry.
import { createHash } from "node:crypto";
import { spawn, execFile } from "node:child_process";
import { homedir } from "node:os";
import { rmSync, existsSync, readFileSync, readdirSync } from "node:fs";
import { open as openFile } from "node:fs/promises";
import { resolve, dirname } from "node:path";
import { chromium } from "playwright-core";
import { writeFileRetryAsync, mkdirRetryAsync, sleep, takeRetryCount, isTransientWriteError } from "./retry.mjs";
import { connectDaemon, daemonOn } from "./daemon.mjs";
import { captureWithFence, paintFenceOn } from "./paint-fence.mjs";
import { validateScene, loadScene, sceneFps } from "../scene/validate.mjs";
import { validatePartsGate } from "../effort/cu.mjs";
import { budgetFor } from "../effort/budget.mjs";
import { writeWatchState, writeWatchFrame } from "./watch-state.mjs";
import { compileScene } from "./compile.mjs";
import { compileWebVttCaptions } from "../audio-sync.mjs";
import { visualKey, loadMapContext } from "./framekey.mjs";
import { writeReport, baseReport } from "./report.mjs";
import profiles from "../scene/profiles.json" with { type: "json" };

const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");
const CHROME_ARGS = ["--disable-gpu", "--disable-partial-raster", "--font-render-hinting=none", "--force-color-profile=srgb", "--disable-lcd-text", "--hide-scrollbars", "--no-sandbox", "--force-device-scale-factor=1"];
const EXIT = { ok: 0, scene: 2, browser: 3, seek: 4, encode: 5, nondet: 6 };

/** Newest cached full Chromium, or undefined when the cache is empty. */
export function findChrome() {
  const base = resolve(homedir(), ".cache", "ms-playwright");
  if (!existsSync(base)) return undefined;
  const dirs = readdirSync(base).filter((d) => d.startsWith("chromium-")).sort().reverse();
  for (const d of dirs) {
    const cand = resolve(base, d, "chrome-linux64", "chrome");
    if (existsSync(cand)) return cand;
  }
  return undefined;
}

export function versions() {
  return {
    node: process.version,
    chrome: null,
    ffmpeg: null,
    gsap: "3.15.0",
  };
}

function ffprobe(file) {
  return new Promise((res, rej) => {
    execFile("ffprobe", ["-v", "quiet", "-print_format", "json", "-show_streams", "-show_format", file], (err, stdout) => {
      if (err) return rej(err);
      try {
        res(JSON.parse(stdout));
      } catch (e) {
        rej(e);
      }
    });
  });
}

function ffmpegVersion() {
  return new Promise((res) => {
    execFile("ffmpeg", ["-version"], (err, stdout) => res(err ? null : stdout.split("\n")[0]));
  });
}

// U4 audio: resolve one cue file to an absolute path under the scene
// directory. Rejects URLs, absolute paths, backslashes, and parent
// traversal, so a scene can never point FFmpeg outside its own folder.
export function resolveAudioCueFile(file, sceneDir) {
  if (typeof file !== "string" || file.length === 0) throw new Error(`cue file must be a non-empty string, got ${JSON.stringify(file)}`);
  if (/^[A-Za-z][A-Za-z0-9+.-]*:/.test(file) || file.startsWith("/") || file.includes("\\") || file.split("/").includes("..")) throw new Error(`cue file "${file}" must be a relative local path, no URL, absolute path, backslash, or parent traversal`);
  const abs = resolve(sceneDir, file);
  const base = resolve(sceneDir);
  if (abs !== base && !abs.startsWith(base + "/")) throw new Error(`cue file "${file}" escapes the scene directory`);
  if (!existsSync(abs)) throw new Error(`cue file "${file}" does not exist at ${abs}`);
  return abs;
}

function runFfmpegArgs(args) {
  return new Promise((res, rej) => {
    execFile("ffmpeg", args, (err, stdout, stderr) => {
      if (err) return rej(Object.assign(new Error(`ffmpeg exited ${err.code}`), { stderr: String(stderr || "") }));
      res({ stdout, stderr: String(stderr || "") });
    });
  });
}

// U4 audio: mux cues onto the silent video AFTER capture, through
// FFmpeg only, with an argument array, never a shell string. The patch
// helper compileFfmpegAudioMux returns a shell command string with
// unescaped file names, so it is not used here: the delay and volume
// math is the same, but the arguments go to execFile directly. The
// video stream is copied, so the silent video bytes do not change.
// Captions are written with compileWebVttCaptions from audio-sync.mjs.
export async function muxAudioAndCaptions({ video, outDir, cues, captions, fps, sceneDir }) {
  const muxed = resolve(outDir, "video-muxed.mp4");
  const vttPath = resolve(outDir, "captions.vtt");
  const result = { muxed: null, vtt: null, cues: [], captions: captions || [], ffmpeg_args: [] };
  if (captions && captions.length) {
    await writeFileRetryAsync(vttPath, compileWebVttCaptions(captions, fps));
    result.vtt = "captions.vtt";
  }
  if (!cues || !cues.length) return result;
  const absCues = cues.map((c) => ({
    file: c.file,
    frame: c.frame,
    volume: c.volume ?? 0.8,
    delayMs: Math.round((c.frame / fps) * 1000),
    expectedStartS: c.frame / fps,
    abs: resolveAudioCueFile(c.file, sceneDir),
  }));
  const filters = absCues.map((c, idx) => `[${idx + 1}:a]adelay=${c.delayMs}|${c.delayMs},volume=${c.volume.toFixed(2)}[a${idx}]`);
  const mixList = absCues.map((_, idx) => `[a${idx}]`).join("");
  const filter = `${filters.join("; ")}; ${mixList}amix=inputs=${absCues.length}:duration=longest:dropout_transition=0[aout]`;
  const args = ["-y", "-i", video];
  for (const c of absCues) args.push("-i", c.abs);
  args.push("-filter_complex", filter, "-map", "0:v", "-map", "[aout]", "-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-shortest", muxed);
  await runFfmpegArgs(args);
  result.muxed = "video-muxed.mp4";
  result.cues = absCues.map(({ file, frame, volume, delayMs, expectedStartS }) => ({ file, frame, volume, delayMs, expectedStartS }));
  result.ffmpeg_args = args;
  return result;
}

/**
 * Streaming PNG encoder: each PNG is written to ffmpeg stdin in frame
 * order. The encoder starts AFTER capture finishes (see renderScene):
 * starting it during capture let ffmpeg share the cores with Chromium,
 * which raised peak RSS (browser plus encoder alive at once) and
 * throttled capture through stdin backpressure on the heaviest profile.
 * Same ffmpeg arguments as the old encodePngs, so the video bytes depend
 * only on the pixels. The old whole-encode retry on a write-gate hit
 * (EPERM) survives only before the first frame is accepted: once frames
 * flow, a gate hit fails the render instead of re-encoding, and the
 * caller retries the render.
 */
function startPngEncoder(outFile, { width, height, fps, crf, preset, threads = "0" }) {
  const args = [
    "-y", "-f", "image2pipe", "-c:v", "png", "-r", String(fps), "-i", "pipe:0",
    "-vf", `scale=${width}:${height}:flags=lanczos:out_color_matrix=bt709:out_range=tv,format=yuv420p`,
    "-c:v", "libx264", "-profile:v", "high", "-preset", preset, "-crf", String(crf),
    "-r", String(fps), "-g", "48", "-threads", String(threads),
    "-fflags", "+bitexact", "-flags:v", "+bitexact", "-map_metadata", "-1", "-an",
    "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "tv",
    "-movflags", "+faststart", outFile,
  ];
  let proc = null;
  let stderr = "";
  let exited = null;
  let framesWritten = 0;
  let attempts = 0;
  const spawnProc = () => {
    attempts += 1;
    stderr = "";
    exited = null;
    proc = spawn("ffmpeg", args, { stdio: ["pipe", "pipe", "pipe"] });
    proc.stderr.on("data", (d) => { stderr += d; });
    proc.on("error", (e) => { if (!exited) exited = { code: null, error: e }; });
    proc.on("close", (code) => { if (!exited) exited = { code }; });
    proc.stdin.on("error", () => { /* surfaced through write/finish */ });
  };
  spawnProc();
  const dead = () => exited !== null && exited.code !== 0;
  const gateHit = () => /Operation not permitted|EPERM/.test(stderr + String(exited?.error?.message || ""));
  async function write(png) {
    while (dead() && framesWritten === 0 && attempts < 3 && gateHit()) {
      await sleep(2000);
      spawnProc();
    }
    if (dead()) throw { code: "ENCODE_FAIL", stderr, exitCode: exited.code, error: exited.error };
    if (exited) throw { code: "ENCODE_FAIL", stderr, exitCode: 0 };
    const ok = proc.stdin.write(png);
    framesWritten += 1;
    if (!ok) {
      await new Promise((res, rej) => {
        const stdin = proc.stdin, current = proc;
        const cleanup = () => {
          stdin.off("drain", ready);
          stdin.off("error", failed);
          current.off("close", failed);
        };
        const ready = () => { cleanup(); res(); };
        const failed = () => { cleanup(); rej(new Error("ENCODER_CLOSED")); };
        stdin.once("drain", ready);
        stdin.once("error", failed);
        current.once("close", failed);
      });
    }
  }
  async function finish() {
    if (dead()) throw { code: "ENCODE_FAIL", stderr, exitCode: exited.code, error: exited.error };
    if (!exited) {
      proc.stdin.end();
      const code = await new Promise((res) => proc.once("close", res));
      if (code === 0) return { args, stderr };
      throw { code: "ENCODE_FAIL", stderr, exitCode: code };
    }
    if (exited.code === 0) return { args, stderr };
    throw { code: "ENCODE_FAIL", stderr, exitCode: exited.code, error: exited.error };
  }
  function abort() {
    if (proc && !exited) proc.kill("SIGKILL");
  }
  return { write, finish, abort, get stderrText() { return stderr; } };
}

/**
 * Spill file: length-prefixed PNG records (4-byte big-endian length
 * plus PNG bytes), written in frame order during capture and fed to
 * ffmpeg after the browser closes. Disk holds the frames, RAM holds at
 * most a few. Writes retry on the write gate with the retry.mjs policy
 * (1 s apart, up to 10 attempts). A gate error fails before any byte is
 * written, so a retried write resumes from the last confirmed offset.
 */
async function openSpillRetry(path) {
  let last;
  for (let attempt = 0; attempt <= 10; attempt++) {
    try {
      return await openFile(path, "w");
    } catch (e) {
      last = e;
      if (!isTransientWriteError(e) || attempt === 10) throw e;
      await sleep(1000);
    }
  }
  throw last;
}

async function spillWriteRetry(handle, png) {
  const header = Buffer.alloc(4);
  header.writeUInt32BE(png.length, 0);
  // Write the header then the PNG as two writes, with no combined
  // copy: the old Buffer.concat held a second full copy of every PNG
  // beside the original, which raised peak RSS by one frame per spill.
  // The retry loop resumes from the saved part and offset, so a gate
  // error mid-write still resumes from the last confirmed byte.
  const parts = [header, png];
  let part = 0;
  let offset = 0;
  let last;
  for (let attempt = 0; attempt <= 10; attempt++) {
    try {
      while (part < parts.length) {
        const buf = parts[part];
        while (offset < buf.length) {
          const { bytesWritten } = await handle.write(buf, offset, buf.length - offset);
          if (bytesWritten === 0) throw new Error("SPILL_SHORT_WRITE");
          offset += bytesWritten;
        }
        part += 1;
        offset = 0;
      }
      return;
    } catch (e) {
      last = e;
      if (!isTransientWriteError(e) || attempt === 10) throw e;
      await sleep(1000);
    }
  }
  throw last;
}

async function readExact(handle, buf, len) {
  let offset = 0;
  while (offset < len) {
    const { bytesRead } = await handle.read(buf, offset, len - offset, null);
    if (bytesRead === 0) return offset;
    offset += bytesRead;
  }
  return offset;
}

// JPEG input for the real-time preview: the screencast hands us JPEG
// frames, so the encoder takes mjpeg instead of PNG. Same output flags
// as encodePngs except the bitexact ones: the input is lossy and the
// capture is non-deterministic anyway, so byte-exact output is not a
// goal here.
function encodeJpegs(jpegs, outFile, { width, height, fps, crf, preset, threads = "0" }) {
  return new Promise((resolveP, rejectP) => {
    const args = [
      "-y", "-f", "image2pipe", "-c:v", "mjpeg", "-r", String(fps), "-i", "pipe:0",
      "-vf", `scale=${width}:${height}:flags=lanczos:out_color_matrix=bt709:out_range=tv,format=yuv420p`,
      "-c:v", "libx264", "-profile:v", "high", "-preset", preset, "-crf", String(crf),
      "-r", String(fps), "-g", "48", "-threads", String(threads),
      "-map_metadata", "-1", "-an",
      "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "tv",
      "-movflags", "+faststart", outFile,
    ];
    const proc = spawn("ffmpeg", args, { stdio: ["pipe", "pipe", "pipe"] });
    let stderr = "";
    proc.stderr.on("data", (d) => { stderr += d; });
    proc.on("error", (e) => rejectP({ code: "ENCODE_FAIL", stderr, error: e }));
    proc.on("close", (code) => {
      if (code === 0) resolveP({ args, stderr });
      else rejectP({ code: "ENCODE_FAIL", stderr, exitCode: code });
    });
    for (const jpg of jpegs) proc.stdin.write(jpg);
    proc.stdin.end();
  });
}

async function encodeJpegsWithRetry(jpegs, outFile, opts) {
  let last;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return await encodeJpegs(jpegs, outFile, opts);
    } catch (e) {
      last = e;
      const text = String(e.stderr || "") + String(e.error?.message || "");
      if (!/Operation not permitted|EPERM/.test(text) || attempt === 2) throw e;
      await sleep(2000);
    }
  }
  throw last;
}

/**
 * Render one scene. Throws an object {stage, code, exit, frame, message}.
 * On success returns {outDir, video, frameHashes, report}.
 */
export async function renderScene({ scenePath, profileName, outDir, frames = null, order = null, keepFrames = false, crfOverride = null, overrides = [], watch = false, bundle = null, characters = null, cast = null, registry = null, sceneId = null, faceChannel = null }) {
  // No wall-clock time anywhere in this file: prompt 01 bans Date in src/,
  // and render-report.json must be byte-identical across runs. elapsed_s
  // stays 0 (the baseReport default); wall time, if anyone needs it, goes
  // in report.md, never in the hashed JSON.
  const vers = versions();
  vers.ffmpeg = await ffmpegVersion();
  const scene = loadScene(scenePath);
  const sceneSha = sha256(readFileSync(scenePath));
  const profile = profiles[profileName];
  if (!profile) throw { stage: "validate", code: "SCENE_INVALID", exit: EXIT.scene, frame: null, message: `unknown profile ${profileName}` };
  const report = baseReport({ profile: profileName, sceneSha256: sceneSha, versions: vers });
  // Capture workers: parallel pages in one browser, each seeking its own
  // frames. Frame order in the output is always frameList order, so the
  // video bytes do not depend on which worker captured which frame.
  // HME_WORKERS=1 restores the old serial capture. HME_FFMPEG_THREADS
  // defaults to "0" (ffmpeg picks core count); the old pin was "1".
  const captureWorkers = Math.max(1, Math.min(4, parseInt(process.env.HME_WORKERS || "2", 10) || 2));
  const ffmpegThreads = process.env.HME_FFMPEG_THREADS || "0";
  report.capture_workers = captureWorkers;
  report.ffmpeg_threads = ffmpegThreads;
  report.overrides = overrides;
  const fail = (stage, code, exit, message, frame = null) => {
    throw { stage, code, exit, frame, message, report };
  };

  const { errors } = validateScene(scene);
  if (errors.length) fail("validate", "SCENE_INVALID", EXIT.scene, errors.map((e) => `${e.code} ${e.path}`).join("; "));
  // CU inflation, Nov 20 2026: an effort-budgeted scene (scene.effort
  // present) cannot render without a parts list. No parts list, no
  // render. Legacy scenes without an effort block are not gated.
  if (scene.effort) {
    const gate = validatePartsGate(scene, { round: 1 });
    if (gate.errors.length) fail("validate", "SCENE_INVALID", EXIT.scene, gate.errors.map((e) => `${e.code} ${e.path} ${e.message}`).join("; "));
    const budget = budgetFor(gate.counts.cu, scene.effort.level);
    report.effort = { level: budget.level, cu: budget.cu, assemblies: gate.counts.assemblies, shapeTarget: budget.shapeTarget, drawRounds: budget.drawRounds, fixCap: budget.fixCap, floorRaised: budget.floorRaised };
  }
  // The profile output must share the scene aspect: a landscape scene
  // under the vertical profile (or the reverse) fails loudly instead of
  // rendering a cropped frame. The match allows 1% slack, because the
  // previs output (854x480) is a rounded 16:9, not an exact one.
  const sceneAspect = scene.meta.width / scene.meta.height;
  const profileAspect = profile.output.width / profile.output.height;
  if (Math.abs(sceneAspect - profileAspect) / sceneAspect > 0.01) {
    fail("validate", "SCENE_INVALID", EXIT.scene, `scene size ${scene.meta.width}x${scene.meta.height} does not match profile ${profileName} output ${profile.output.width}x${profile.output.height} (aspect mismatch)`);
  }
  const fps = sceneFps(scene);
  const duration = scene.meta.duration;
  const frameList = order ? [...order] : frames ? Array.from({ length: frames[1] - frames[0] }, (_, i) => frames[0] + i) : Array.from({ length: duration }, (_, i) => i);
  for (const f of frameList) if (f < 0 || f >= duration) fail("validate", "SCENE_INVALID", EXIT.scene, `frame ${f} outside [0, ${duration})`, f);

  // Frame dedup: the picture at frame N is a pure function of (scene, N),
  // so frames with equal visual keys render identical pixels. Precompute
  // the key per frame in Node (pure functions only) and capture one frame
  // per key, reusing its PNG for the rest. HME_DEDUP=0 disables it.
  const dedupOn = process.env.HME_DEDUP !== "0";
  let frameKeys = null;
  if (dedupOn) {
    const mapCtx = loadMapContext(scene);
    frameKeys = frameList.map((f) => visualKey(scene, f, mapCtx, faceChannel));
  }
  const uniqueKeys = dedupOn ? new Set(frameKeys).size : frameList.length;
  report.dedup = dedupOn;
  report.frames_deduped = frameList.length - uniqueKeys;
  report.frames_captured_unique = uniqueKeys;

  const sceneDir = dirname(resolve(scenePath));
  const { html, errors: cErr, mapCache, characters: characterReport } = compileScene(scene, sceneDir, { bundle, characters, cast, registry, sceneId, faceChannel });
  report.map_cache = mapCache === true;
  if (characterReport) report.characters = characterReport;
  // Gap 2: record the face channel in the report (instances, frame
  // count, speaking frames) so a render's report proves the channel
  // reached the renderer. No channel means no report field.
  if (faceChannel) {
    const speakingFrames = Object.values(faceChannel.instances ?? {}).reduce(
      (n, inst) => n + (inst.frames ?? []).filter((f) => f.speaking).length, 0);
    report.faceChannel = {
      schema: faceChannel.schema,
      instances: Object.keys(faceChannel.instances ?? {}),
      durationFrames: faceChannel.durationFrames,
      speakingFrames,
    };
  }
  if (cErr.length) {
    const e = cErr[0];
    fail("compile", e.code, EXIT.scene, e.message);
  }
  await mkdirRetryAsync(resolve(outDir), { recursive: true });
  await writeFileRetryAsync(resolve(outDir, "page.html"), html);
  report.stage = "launch";

  // Browser daemon (U2): HME_DAEMON=1 reuses the persistent browser from
  // `node src/renderer/daemon.mjs start` instead of launching Chromium,
  // saving the 11 to 23 s launch plus ready cost on every render. The
  // daemon browser is never closed here; only the pages this render
  // created are closed (see the finally below), and the next render gets
  // fresh pages, so no page state leaks between scenes. A missing daemon
  // or a failed connect fails loudly as BROWSER_LAUNCH: there is no
  // silent cold fallback, because one would hide a dead daemon and
  // corrupt any cold-versus-daemon comparison. Without HME_DAEMON=1 the
  // cold launch below runs exactly as before.
  const useDaemon = daemonOn();
  report.daemon = useDaemon ? "daemon" : "cold";
  let browser;
  let daemonOwned = false;
  if (useDaemon) {
    try {
      browser = await connectDaemon();
      daemonOwned = true;
    } catch (e) {
      fail("launch", "BROWSER_LAUNCH", EXIT.browser, `daemon connect failed: ${String(e.message || e)}`);
    }
  } else {
    // Playwright-core's default build (chromium_headless_shell-1200) is not
    // in this VM's cache; the cache holds chromium-1243/1248. Use the newest
    // cached full Chromium unless CHROME_PATH names one explicitly.
    const chromePath = process.env.CHROME_PATH || findChrome();
    // Chromium's own profile and cache writes hit the same EPERM gate as
    // ours, so a launch that fails for that reason gets two more tries,
    // 2 s apart, before it counts as a real launch failure.
    let launchErr = null;
    for (let attempt = 0; attempt < 3 && !browser; attempt++) {
      try {
        browser = await chromium.launch({ executablePath: chromePath, args: CHROME_ARGS });
      } catch (e) {
        launchErr = e;
        if (attempt < 2) await sleep(2000);
      }
    }
    if (!browser) {
      fail("launch", "BROWSER_LAUNCH", EXIT.browser, String(launchErr.message || launchErr));
    }
  }
  // One page per capture worker. Each page holds its own __hme state, so
  // workers seek independently and never share a timeline position.
  // blocked/consoleErrors are SHARED live arrays: the route and console
  // handlers push into them, and the report reads them through getters so
  // the values written at the end include requests from every page (a
  // flatMap snapshot taken here would stay empty forever).
  const blocked = [];
  const consoleErrors = [];
  const makePage = async () => {
    const pg = await browser.newPage({ viewport: { width: scene.meta.width, height: scene.meta.height }, deviceScaleFactor: profile.supersample });
    pg.on("console", (m) => { if (m.type() === "error") consoleErrors.push(m.text()); });
    pg.on("pageerror", (e) => consoleErrors.push(String(e.message || e)));
    await pg.route("**/*", (route) => {
      const url = route.request().url();
      if (url.startsWith("file:") || url.startsWith("data:") || url.startsWith("blob:")) return route.continue();
      blocked.push(url);
      return route.abort();
    });
    // One CDP session per page, reused for every fast capture below.
    const cdp = await pg.context().newCDPSession(pg);
    return { pg, cdp };
  };
  const pages = [];
  for (let i = 0; i < captureWorkers; i++) pages.push(await makePage());
  const page = pages[0].pg; // first page, for failure artefacts below
  Object.defineProperty(report, "blocked_requests", { enumerable: true, get: () => [...new Set(blocked)] });
  Object.defineProperty(report, "console_errors", { enumerable: true, get: () => consoleErrors });

  const hashes = {};
  let lastGood = null;
  let encoder = null;
  let spillHandle = null;
  const spillPath = resolve(outDir, "frames.tmp");
  const video = resolve(outDir, "video.mp4");
  const crf = crfOverride !== null ? crfOverride : profile.crf;
  try {
    for (const w of pages) {
      await w.pg.setContent(html, { waitUntil: "load", timeout: 30000 });
    }
    // Vertical scenes: the compiled stage is 1920x1080 in CSS, so resize
    // it to the scene size before the first seek. Landscape scenes skip
    // this: the values match, and the capture path stays byte-identical.
    if (scene.meta.width !== 1920 || scene.meta.height !== 1080) {
      for (const w of pages) {
        await w.pg.evaluate(([sw, sh]) => {
          const el = document.createElement("style");
          el.textContent = `html,body{width:${sw}px!important;height:${sh}px!important}#stage{width:${sw}px!important;height:${sh}px!important}`;
          document.head.appendChild(el);
        }, [scene.meta.width, scene.meta.height]);
      }
    }
    vers.chrome = browser.version();
    report.versions = vers;
    for (const w of pages) {
      await Promise.race([
        w.pg.evaluate(() => window.__hme.ready),
        new Promise((_, reject) => setTimeout(() => reject(new Error("READY_TIMEOUT")), 30000)),
      ]).catch((e) => {
        const msg = String(e.message || e);
        if (msg.includes("FONT_MISSING")) fail("ready", "FONT_MISSING", EXIT.scene, msg);
        throw e;
      });
    }
    if (blocked.length) fail("seek", "NETWORK_BLOCKED", EXIT.seek, `blocked ${blocked.length} non-local request(s): ${blocked[0]}`);
    report.stage = "seek";
    // Parallel capture: worker i takes frames i, i+workers, i+2*workers...
    // in frame order. Results are placed back into frameList order, so the
    // PNG sequence, frame hashes, and video bytes are identical to serial
    // capture for the same scene and profile.
    // Paint fence telemetry, per capture: report.paintFence.frames maps
    // each frame number to the telemetry of the capture that produced
    // it (deduped frames sharing one capture share its telemetry
    // object), and report.paintFence.summary aggregates over unique
    // captures only, so dedup sharing never double-counts. The block
    // is created before capture starts, so a fence failure report
    // still carries the partial per-frame entries. A tear caught
    // pre-capture shows as preFenceRetried with recaptures 0, a tear
    // caught post-capture as postCaptureMismatch with recaptures > 0,
    // and no tear as all false/zero. When HME_PAINT_FENCE=0, enabled
    // is false and every entry is all-zero.
    const paintFenceFrames = {};
    const seenFenceTelemetry = new Set();
    report.paintFence = {
      enabled: paintFenceOn(),
      frames: paintFenceFrames,
      summary: { captures: 0, framesWithPreFenceRetry: 0, framesWithPostCaptureMismatch: 0, recaptures: 0, totalProbes: 0 },
    };
    const captureOne = async (w, f) => {
      // A 2880x1620 final-profile screenshot takes over 30 s in this
      // sandbox (measured 19.8 s at 1x; the seek takes about 1 s), so
      // the capture budget is 120 s, not 30 s.
      // Fast PNG via CDP: Page.captureScreenshot with optimizeForSpeed
      // is pixel-identical to pg.screenshot (max abs diff 0 on frame 0,
      // both scenes, at dsf 1 and at dsf 1.5) and 32 to 59 percent faster
      // per shot. The clip scale must be the profile supersample: CDP
      // sizes the shot as clip times scale, ignoring the page device
      // scale factor, so scale 1 on a 1.5x page returns 1920x1080.
      const pg = w.pg;
      const result = await Promise.race([
        (async () => {
          await pg.evaluate((frame) => window.__hme.seek(frame), f);
          // Paint fence: the seek's two-rAF wait proves the DOM updated,
          // not that the raster finished. Confirm the surface is stable
          // before the full capture, or a torn mid-raster paint ships
          // as the frame (test B phase 1: bar half unpainted, 3 of 13
          // daemon captures). After the capture, one more probe read
          // is compared against the fence's agreed probe: a late
          // raster chunk landing between fence and capture shows up
          // as a mismatch, and the frame is recaptured (at most 3
          // times). The fence only delays the identical capture call
          // below and discards torn captures; it never changes the
          // capture parameters, so already-correct frames keep their
          // exact pixels.
          return captureWithFence(w.cdp, { width: scene.meta.width, height: scene.meta.height }, async () => {
            const res = await w.cdp.send("Page.captureScreenshot", { format: "png", optimizeForSpeed: true, clip: { x: 0, y: 0, width: scene.meta.width, height: scene.meta.height, scale: profile.supersample }, captureBeyondViewport: process.platform === "darwin", fromSurface: true });
            return Buffer.from(res.data, "base64");
          });
        })(),
        new Promise((_, reject) => setTimeout(() => reject(new Error("CAPTURE_TIMEOUT")), 120000)),
      ]).catch((e) => {
        const msg = String(e.message || e);
        if (msg.includes("MODULE_WAIT_TIMEOUT")) fail("seek", "MODULE_WAIT_TIMEOUT", EXIT.seek, msg, f);
        if (msg.includes("SEEK_MISMATCH")) fail("seek", "SEEK_MISMATCH", EXIT.seek, msg, f);
        if (msg.includes("PAINT_FENCE_TIMEOUT")) fail("capture", "PAINT_FENCE_TIMEOUT", EXIT.seek, msg, f);
        if (msg.includes("PAINT_FENCE_RECAPTURE_EXHAUSTED")) fail("capture", "PAINT_FENCE_RECAPTURE_EXHAUSTED", EXIT.seek, msg, f);
        if (msg.includes("CAPTURE_TIMEOUT")) fail("capture", "CAPTURE_TIMEOUT", EXIT.seek, msg, f);
        throw e;
      });
      return result;
    };
    // Watch preview (optional, off by default): the preview server
    // reads latest.png and watch.json from the output directory, so
    // each captured frame is published as it lands. Writes are best
    // effort and never fail the render. Updates run through one
    // chain so two workers never write the frame and the state out
    // of step. The video bytes, frame hashes, and report are
    // untouched by the preview files.
    let watchChain = Promise.resolve();
    let watchCaptured = 0;
    if (watch) {
      writeWatchState(outDir, { status: "rendering", frame: 0, frames_total: frameList.length, frames_captured: 0 });
    }
    // Spill to disk: each PNG is written to frames.tmp in frame order
    // as it lands, through a small reorder buffer. The encoder starts
    // only after capture finishes and the browser closes, so ffmpeg
    // never shares cores or memory with Chromium: the first build of
    // this item streamed straight to ffmpeg stdin and paid for the
    // overlap with higher peak RSS on every combo and slower wall time
    // on the heaviest profile (test A run 1, see the unit report).
    // A single chain serialises the flush, so two workers can never
    // spill out of order; the first spill failure sticks and every
    // later submitter throws it.
    // Low disk mode keeps the same ordering and codec settings.
    if (process.env.HME_STREAM === "1") {
      encoder = startPngEncoder(video, { width: profile.output.width, height: profile.output.height, fps, crf, preset: profile.preset, threads: ffmpegThreads });
    } else spillHandle = await openSpillRetry(spillPath);
    const orderBuffer = new Map();
    let nextWrite = 0;
    let orderQueue = Promise.resolve();
    let orderError = null;
    const flushOrder = async () => {
      while (orderBuffer.has(nextWrite)) {
        const png = orderBuffer.get(nextWrite);
        orderBuffer.delete(nextWrite);
        nextWrite += 1;
        try {
          if (encoder) await encoder.write(png);
          else await spillWriteRetry(spillHandle, png);
        } catch (e) {
          throw { code: "ENCODE_FAIL", stderr: "", error: e };
        }
      }
    };
    const submitFrame = (idx, png) => {
      orderBuffer.set(idx, png);
      orderQueue = orderQueue.catch(() => {}).then(async () => {
        if (orderError) throw orderError;
        try {
          await flushOrder();
        } catch (e) {
          orderError = e;
          throw e;
        }
      });
      return orderQueue;
    };
    // Dedup promise map, ONE PER WORKER (GAP-17): the compositor renders
    // the same sampled state a few edge pixels differently depending on
    // the page's seek history (a layer rastered during a scale pop is
    // resampled instead of re-rastered once the scale settles), so a
    // dedup capture must always come from the same page. A shared map
    // let the capturing worker vary run to run: whichever worker reached
    // a static group first served it, and a slow worker that arrived
    // after the fast worker released the key re-captured it on its own
    // page. Each worker now reuses only its own captures, so every frame
    // is always captured by the same worker (its stride) and two runs
    // agree. The price is one capture per key per worker instead of one
    // per key overall.
    // Last frame index per visual key: once a worker's stride has passed
    // it, no later frame of that worker can ask for the key again, so
    // the promise (and the fast PNG it resolves to) can be released.
    const lastIdxByKey = new Map();
    if (dedupOn) frameKeys.forEach((k, i) => lastIdxByKey.set(k, i));
    const getFramePng = async (w, idx, pending) => {
      const f = frameList[idx];
      if (!dedupOn) return captureOne(w, f);
      const k = frameKeys[idx];
      let p = pending.get(k);
      if (!p) {
        p = captureOne(w, f);
        pending.set(k, p);
      }
      return p;
    };
    await Promise.all(pages.map(async (w, wi) => {
      const pending = new Map();
      for (let idx = wi; idx < frameList.length; idx += pages.length) {
        const f = frameList[idx];
        const { png, telemetry } = await getFramePng(w, idx, pending);
        paintFenceFrames[f] = telemetry;
        seenFenceTelemetry.add(telemetry);
        hashes[f] = sha256(png);
        lastGood = png;
        if (watch) {
          watchCaptured += 1;
          const captured = watchCaptured;
          watchChain = watchChain.then(() => writeWatchFrame(outDir, png, {
            status: "rendering", frame: f, frames_total: frameList.length, frames_captured: captured,
          })).catch(() => {});
        }
        if (keepFrames) {
          await mkdirRetryAsync(resolve(outDir, "frames"), { recursive: true });
          await writeFileRetryAsync(resolve(outDir, "frames", `${String(f).padStart(6, "0")}.png`), png);
        }
        try {
          await submitFrame(idx, png);
        } catch (e) {
          if (e && e.code === "ENCODE_FAIL") fail("encode", "ENCODE_FAIL", EXIT.encode, String(e.error?.message || e.stderr || "ffmpeg failed"), f);
          throw e;
        }
        // Release captures this worker can never reuse: its next stride
        // frame is past the key's last frame, so no later frame of this
        // worker can ask for the key again. The old single-key release
        // fired only on the global last frame, which sits in one
        // worker's stride, so the other worker's entry lingered.
        const nextIdx = idx + pages.length;
        for (const [k] of pending) if ((lastIdxByKey.get(k) ?? -1) < nextIdx) pending.delete(k);
      }
    }));
    // Paint fence summary over unique captures only (a deduped frame
    // reuses its capture's telemetry object, so the Set holds one
    // entry per capture, not per frame).
    const uniqueFence = [...seenFenceTelemetry];
    report.paintFence.summary = {
      captures: uniqueFence.length,
      framesWithPreFenceRetry: uniqueFence.filter((t) => t.preFenceRetried).length,
      framesWithPostCaptureMismatch: uniqueFence.filter((t) => t.postCaptureMismatch).length,
      recaptures: uniqueFence.reduce((n, t) => n + t.recaptures, 0),
      totalProbes: uniqueFence.reduce((n, t) => n + t.totalProbes, 0),
    };
    // Let the last preview publish land before encoding finishes,
    // so the done state written after the render cannot be
    // overwritten by a stale rendering update.
    await watchChain;
    await orderQueue;
    report.frames_captured = frameList.length;
  } catch (e) {
    if (encoder) encoder.abort();
    if (spillHandle) { await spillHandle.close().catch(() => {}); spillHandle = null; }
    try {
      await mkdirRetryAsync(resolve(outDir, "failure"), { recursive: true });
      if (lastGood) await writeFileRetryAsync(resolve(outDir, "failure", "last-good-frame.png"), lastGood);
      await writeFileRetryAsync(resolve(outDir, "failure", "dom.html"), await page.content().catch(() => ""));
      await writeFileRetryAsync(resolve(outDir, "failure", "console.log"), consoleErrors.join("\n"));
    } catch (_) { /* artefacts are best-effort; the report still names the failure */ }
    if (e && e.stage) throw e;
    const msg = String(e.message || e);
    if (msg.includes("FONT_MISSING")) fail("ready", "FONT_MISSING", EXIT.scene, msg);
    if (msg.includes("MODULE_WAIT_TIMEOUT") || msg.includes("SEEK_MISMATCH")) fail("seek", msg.includes("MODULE") ? "MODULE_WAIT_TIMEOUT" : "SEEK_MISMATCH", EXIT.seek, msg);
    fail("launch", "PAGE_ERROR", EXIT.browser, msg);
  } finally {
    if (daemonOwned) {
      // Leave the daemon browser running for the next render. Close only
      // this render's contexts (each page holds its own), so no DOM,
      // font, or GSAP state survives into the next scene.
      for (const w of pages) await w.pg.context().close().catch(() => {});
    } else {
      await browser.close().catch(() => {});
    }
  }

  if (spillHandle) { await spillHandle.close().catch(() => {}); spillHandle = null; }

  await writeFileRetryAsync(resolve(outDir, "frame-hashes.json"), JSON.stringify(hashes, null, 2) + "\n");
  report.stage = "encode";
  let enc;
  try {
    if (encoder) enc = await encoder.finish();
    else {
      // Encode runs after the browser closes, fed from the spill file in
      // frame order. No capture and no browser compete with it.
      encoder = startPngEncoder(video, { width: profile.output.width, height: profile.output.height, fps, crf, preset: profile.preset, threads: ffmpegThreads });
      const feed = await openFile(spillPath, "r");
      try {
        const header = Buffer.alloc(4);
        for (let idx = 0; idx < frameList.length; idx++) {
          if ((await readExact(feed, header, 4)) !== 4) throw { code: "ENCODE_FAIL", stderr: "", error: new Error("SPILL_TRUNCATED") };
          const len = header.readUInt32BE(0);
          const buf = Buffer.alloc(len);
          if ((await readExact(feed, buf, len)) !== len) throw { code: "ENCODE_FAIL", stderr: "", error: new Error("SPILL_TRUNCATED") };
          await encoder.write(buf);
        }
      } finally {
        await feed.close();
      }
      enc = await encoder.finish();
      rmSync(spillPath, { force: true });
    }
  } catch (e) {
    if (encoder) encoder.abort();
    report.ffmpeg_stderr_tail = String(e.stderr || "").split("\n").slice(-40);
    report.ffmpeg_command = ["ffmpeg", "-f", "image2pipe", "-crf", String(crf)];
    rmSync(video, { force: true });
    fail("encode", "ENCODE_FAIL", EXIT.encode, String(e.error?.message || e.stderr || "ffmpeg failed"));
  }
  report.ffmpeg_command = enc.args;
  report.ffmpeg_stderr_tail = String(enc.stderr || "").split("\n").slice(-40);
  report.stage = "probe";
  let probe;
  try {
    probe = await ffprobe(video);
  } catch (e) {
    fail("probe", "PROBE_MISMATCH", EXIT.encode, `ffprobe failed: ${e.message}`);
  }
  const stream = (probe.streams || []).find((s) => s.codec_type === "video") || {};
  const expectRate = `${fps}/1`;
  if (stream.width !== profile.output.width || stream.height !== profile.output.height || stream.r_frame_rate !== expectRate || Number(stream.nb_frames) !== frameList.length || stream.pix_fmt !== "yuv420p" || stream.color_space !== "bt709") {
    fail("probe", "PROBE_MISMATCH", EXIT.encode, `probe: ${stream.width}x${stream.height} ${stream.r_frame_rate} frames=${stream.nb_frames} fmt=${stream.pix_fmt} cs=${stream.color_space}`);
  }
  // U4 audio: only after the silent probe passes, mux cues and write
  // captions. The silent video.mp4 is never rewritten; the mux writes
  // video-muxed.mp4, and captions.vtt sits beside it.
  const audioCues = scene.audio || [];
  const captionList = scene.captions || [];
  if (audioCues.length || captionList.length) {
    report.stage = "audio";
    try {
      report.audio = await muxAudioAndCaptions({ video, outDir, cues: audioCues, captions: captionList, fps, sceneDir });
    } catch (e) {
      fail("audio", "AUDIO_MUX", EXIT.encode, `audio mux failed: ${String(e.stderr || e.message || e)}`);
    }
  }
  report.status = "ok";
  report.stage = "probe";
  report.eperm_retries = takeRetryCount();
  // A report write can fail (seen 2026-11-07: transient EPERM left a
  // 0-byte file). That is a clean failure, not an uncaught exception:
  // the video exists, but without a report the run cannot be trusted.
  try {
    writeReport(outDir, report);
  } catch (e) {
    fail("probe", "REPORT_WRITE", EXIT.encode, `render-report.json write failed: ${e.message}`);
  }
  return { outDir, video, frameHashes: hashes, report };
}

/**
 * Real-time preview (NON-DETERMINISTIC, preview only). Plays the scene in
 * the browser at wall-clock speed and records the compositor output with
 * a CDP screencast, sampling to the scene fps. The output video is named
 * preview-rt.mp4 and the report says nondeterministic: true. Never use
 * for final output or verification: the frames depend on machine load (a
 * slow seek shows up as a repeated frame), and two runs differ.
 * Wall-clock pacing lives here on purpose: this is the harness file, and
 * the mode is labelled non-deterministic everywhere.
 */
export async function renderRealtime({ scenePath, profileName, outDir, crfOverride = null, overrides = [], bundle = null, characters = null, cast = null, registry = null, sceneId = null, faceChannel = null }) {
  const vers = versions();
  vers.ffmpeg = await ffmpegVersion();
  const scene = loadScene(scenePath);
  const sceneSha = sha256(readFileSync(scenePath));
  const profile = profiles[profileName];
  if (!profile) throw { stage: "validate", code: "SCENE_INVALID", exit: EXIT.scene, frame: null, message: `unknown profile ${profileName}` };
  if (!profile.realtime) throw { stage: "validate", code: "SCENE_INVALID", exit: EXIT.scene, frame: null, message: `${profileName} is not a realtime profile` };
  const report = baseReport({ profile: profileName, sceneSha256: sceneSha, versions: vers });
  report.mode = "realtime-preview";
  report.nondeterministic = true;
  report.dedup = false;
  report.overrides = overrides;
  const ffmpegThreads = process.env.HME_FFMPEG_THREADS || "0";
  report.ffmpeg_threads = ffmpegThreads;
  const fail = (stage, code, exit, message, frame = null) => {
    throw { stage, code, exit, frame, message, report };
  };
  const { errors } = validateScene(scene);
  if (errors.length) fail("validate", "SCENE_INVALID", EXIT.scene, errors.map((e) => `${e.code} ${e.path}`).join("; "));
  // CU inflation, Nov 20 2026: same parts gate as the capture path.
  if (scene.effort) {
    const gate = validatePartsGate(scene, { round: 1 });
    if (gate.errors.length) fail("validate", "SCENE_INVALID", EXIT.scene, gate.errors.map((e) => `${e.code} ${e.path} ${e.message}`).join("; "));
    const budget = budgetFor(gate.counts.cu, scene.effort.level);
    report.effort = { level: budget.level, cu: budget.cu, assemblies: gate.counts.assemblies, shapeTarget: budget.shapeTarget, drawRounds: budget.drawRounds, fixCap: budget.fixCap, floorRaised: budget.floorRaised };
  }
  const fps = sceneFps(scene);
  const duration = scene.meta.duration;
  const sceneDir = dirname(resolve(scenePath));
  const { html, errors: cErr, mapCache, characters: characterReport } = compileScene(scene, sceneDir, { bundle, characters, cast, registry, sceneId, faceChannel });
  report.map_cache = mapCache === true;
  if (characterReport) report.characters = characterReport;
  // Gap 2: record the face channel in the report, same as renderScene.
  if (faceChannel) {
    const speakingFrames = Object.values(faceChannel.instances ?? {}).reduce(
      (n, inst) => n + (inst.frames ?? []).filter((f) => f.speaking).length, 0);
    report.faceChannel = {
      schema: faceChannel.schema,
      instances: Object.keys(faceChannel.instances ?? {}),
      durationFrames: faceChannel.durationFrames,
      speakingFrames,
    };
  }
  if (cErr.length) {
    const e = cErr[0];
    fail("compile", e.code, EXIT.scene, e.message);
  }
  await mkdirRetryAsync(resolve(outDir), { recursive: true });
  await writeFileRetryAsync(resolve(outDir, "page.html"), html);
  report.stage = "launch";
  const chromePath = process.env.CHROME_PATH || findChrome();
  let browser;
  let launchErr = null;
  for (let attempt = 0; attempt < 3 && !browser; attempt++) {
    try {
      browser = await chromium.launch({ executablePath: chromePath, args: CHROME_ARGS });
    } catch (e) {
      launchErr = e;
      if (attempt < 2) await sleep(2000);
    }
  }
  if (!browser) fail("launch", "BROWSER_LAUNCH", EXIT.browser, String(launchErr.message || launchErr));
  const blocked = [];
  const consoleErrors = [];
  let pg;
  const received = []; // {ts, data} screencast frames, base64 JPEG
  let t0 = null; // CDP timestamp of the first screencast frame
  let n0 = 0; // performance.now() when that frame arrived
  try {
    pg = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: profile.supersample });
    pg.on("console", (m) => { if (m.type() === "error") consoleErrors.push(m.text()); });
    pg.on("pageerror", (e) => consoleErrors.push(String(e.message || e)));
    await pg.route("**/*", (route) => {
      const url = route.request().url();
      if (url.startsWith("file:") || url.startsWith("data:") || url.startsWith("blob:")) return route.continue();
      blocked.push(url);
      return route.abort();
    });
    await pg.setContent(html, { waitUntil: "load", timeout: 30000 });
    vers.chrome = browser.version();
    report.versions = vers;
    await Promise.race([
      pg.evaluate(() => window.__hme.ready),
      new Promise((_, reject) => setTimeout(() => reject(new Error("READY_TIMEOUT")), 30000)),
    ]).catch((e) => {
      const msg = String(e.message || e);
      if (msg.includes("FONT_MISSING")) fail("ready", "FONT_MISSING", EXIT.scene, msg);
      throw e;
    });
    if (blocked.length) fail("seek", "NETWORK_BLOCKED", EXIT.seek, `blocked ${blocked.length} non-local request(s): ${blocked[0]}`);
    // Seek to frame 0 before recording, so the first screencast frame
    // shows the true frame-0 state, not the pre-apply static DOM.
    await pg.evaluate(() => window.__hme.seek(0));
    // Screencast: one JPEG per compositor frame, acked immediately or the
    // stream stalls. Slot sampling happens after playback, from the CDP
    // timestamps, so a slow machine shows up as repeated frames, not as
    // a wrong-length video.
    const cdp = await pg.context().newCDPSession(pg);
    const firstFrame = new Promise((resolveFirst) => {
      cdp.on("Page.screencastFrame", ({ data, metadata, sessionId }) => {
        if (t0 === null) {
          t0 = metadata.timestamp;
          n0 = performance.now();
          resolveFirst();
        }
        received.push({ ts: metadata.timestamp, data });
        cdp.send("Page.screencastFrameAck", { sessionId }).catch(() => {});
      });
    });
    await cdp.send("Page.startScreencast", { format: "jpeg", quality: 80, everyNthFrame: 1 });
    await Promise.race([firstFrame, new Promise((_, reject) => setTimeout(() => reject(new Error("SCREENCAST_TIMEOUT")), 15000))]);
    report.stage = "capture";
    // Playback: seek frame k at wall-clock n0 + k/fps. A seek that
    // overruns its slot starts the next seek at once (no catch-up). The
    // sampling below is per-seek (not per wall-clock slot): output frame
    // k shows the screencast frame painted for seek k, so the video
    // always covers the whole scene. When seeks lag, the video is the
    // scene sped up by wall_s / scene duration; the wall time in
    // render-report.md says by how much.
    const frameMs = 1000 / fps;
    const seekDone = [];
    let framesReached = 0;
    for (let k = 0; k < duration; k++) {
      const wait = n0 + k * frameMs - performance.now();
      if (wait > 0) await sleep(wait);
      try {
        await pg.evaluate((frame) => window.__hme.seek(frame), k);
      } catch (e) {
        const msg = String(e.message || e);
        if (msg.includes("MODULE_WAIT_TIMEOUT")) fail("seek", "MODULE_WAIT_TIMEOUT", EXIT.seek, msg, k);
        if (msg.includes("SEEK_MISMATCH")) fail("seek", "SEEK_MISMATCH", EXIT.seek, msg, k);
        throw e;
      }
      seekDone[k] = performance.now();
      framesReached = k + 1;
    }
    // Let the compositor paint the final frame before stopping.
    await sleep(500);
    await cdp.send("Page.stopScreencast").catch(() => {});
    report.frames_reached = framesReached;
    report.frames_captured = received.length;
    // Sample per seek: for output frame k, the latest screencast frame
    // painted at or just after seek k completed (one frame of
    // compositing delay allowed). CDP timestamps are seconds; the offset
    // between them and performance.now() is fixed at the first frame.
    // A slot whose seek had not painted yet repeats the previous frame,
    // so the video is always `duration` frames.
    const offsetS = t0 - n0 / 1000;
    const sampled = [];
    let cursor = 0;
    let last = null;
    for (let k = 0; k < duration; k++) {
      const target = seekDone[k] / 1000 + offsetS + 1 / fps;
      while (cursor < received.length && received[cursor].ts <= target) {
        last = received[cursor];
        cursor++;
      }
      if (!last) {
        last = received[0];
        if (!last) fail("capture", "CAPTURE_TIMEOUT", EXIT.seek, "screencast delivered no frames");
      }
      sampled.push(Buffer.from(last.data, "base64"));
    }
    report.frames_captured_unique = sampled.length;
    const video = resolve(outDir, "preview-rt.mp4");
    const crf = crfOverride !== null ? crfOverride : profile.crf;
    report.stage = "encode";
    let enc;
    try {
      enc = await encodeJpegsWithRetry(sampled, video, { width: profile.output.width, height: profile.output.height, fps, crf, preset: profile.preset, threads: ffmpegThreads });
    } catch (e) {
      report.ffmpeg_stderr_tail = String(e.stderr || "").split("\n").slice(-40);
      report.ffmpeg_command = ["ffmpeg", "-f", "image2pipe", "-c:v", "mjpeg", "-crf", String(crf)];
      fail("encode", "ENCODE_FAIL", EXIT.encode, String(e.error?.message || e.stderr || "ffmpeg failed"));
    }
    report.ffmpeg_command = enc.args;
    report.ffmpeg_stderr_tail = String(enc.stderr || "").split("\n").slice(-40);
    report.stage = "probe";
    let probe;
    try {
      probe = await ffprobe(video);
    } catch (e) {
      fail("probe", "PROBE_MISMATCH", EXIT.encode, `ffprobe failed: ${e.message}`);
    }
    const stream = (probe.streams || []).find((s) => s.codec_type === "video") || {};
    const expectRate = `${fps}/1`;
    if (stream.width !== profile.output.width || stream.height !== profile.output.height || stream.r_frame_rate !== expectRate || Number(stream.nb_frames) !== duration || stream.pix_fmt !== "yuv420p" || stream.color_space !== "bt709") {
      fail("probe", "PROBE_MISMATCH", EXIT.encode, `probe: ${stream.width}x${stream.height} ${stream.r_frame_rate} frames=${stream.nb_frames} fmt=${stream.pix_fmt} cs=${stream.color_space}`);
    }
    report.status = "ok";
    report.stage = "probe";
    report.eperm_retries = takeRetryCount();
    try {
      writeReport(outDir, report);
    } catch (e) {
      fail("probe", "REPORT_WRITE", EXIT.encode, `render-report.json write failed: ${e.message}`);
    }
    return { outDir, video, frameHashes: {}, report };
  } catch (e) {
    try {
      await mkdirRetryAsync(resolve(outDir), { recursive: true });
      await writeFileRetryAsync(resolve(outDir, "failure", "console.log"), consoleErrors.join("\n"));
    } catch (_) { /* best effort */ }
    if (e && e.stage) throw e;
    const msg = String(e.message || e);
    if (msg.includes("FONT_MISSING")) fail("ready", "FONT_MISSING", EXIT.scene, msg);
    if (msg.includes("MODULE_WAIT_TIMEOUT") || msg.includes("SEEK_MISMATCH")) fail("seek", msg.includes("MODULE") ? "MODULE_WAIT_TIMEOUT" : "SEEK_MISMATCH", EXIT.seek, msg);
    fail("launch", "PAGE_ERROR", EXIT.browser, msg);
  } finally {
    await browser.close().catch(() => {});
  }
}

/** Write failure artefacts and report, then return the exit code. */
export async function renderWithReport(opts, renderFn = renderScene) {
  try {
    const r = await renderFn({ ...opts, overrides: opts.overrides || [] });
    return { exit: 0, result: r };
  } catch (e) {
    const outDir = opts.outDir;
    await mkdirRetryAsync(resolve(outDir), { recursive: true });
    const report = e.report || baseReport({ profile: opts.profileName, sceneSha256: "", versions: versions() });
    report.status = "failed";
    report.stage = e.stage || "validate";
    report.code = e.code || "PAGE_ERROR";
    report.frame = e.frame ?? null;
    report.message = e.message || String(e);
    report.eperm_retries = takeRetryCount();
    try {
      writeReport(outDir, report);
    } catch (writeErr) {
      // Even the failure report cannot be written (e.g. transient EPERM).
      // Report on stderr instead of crashing with an uncaught exception.
      console.error(`REPORT_WRITE_FAILED ${JSON.stringify(report)} (${writeErr.message})`);
    }
    return { exit: e.exit ?? 5, error: e, report };
  }
}
