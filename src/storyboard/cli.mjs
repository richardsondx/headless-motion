// Storyboard CLI — P5.
//
//   node src/storyboard/cli.mjs compile <script.txt> \
//     --bible <bible.json> --characters <a.json,b.json> \
//     --location <house.json> --prop <toy-ball.json> \
//     --out <dir> [--no-styleframes]
//
// Script -> shot list -> animatic -> compiled episode bundle + QA
// report. Writes into <out>/:
//   shotlist.json, animatic.json, episode.json, bundle.json,
//   report.json, dialogue-sidecar.json,
//   scenes/<sceneId>.json, qa/<sceneId>.json,
//   assets/<file>, fonts/<file> (copied in, fixed relative layout),
//   styleframes/<shotId>.png (+ styleframes/<shotId>/ render dir)
// Styleframes are rendered at previs 480p from the compiled scene
// (one midpoint frame per shot, existing renderer). Rendering is
// attempted by default; a render failure is recorded in the animatic
// (status "failed" + error) and does not fail the compile, because
// the compiled bundle and QA verdicts do not depend on it.
// --no-styleframes skips rendering entirely (status "skipped").
//
// Cost $0, no network, no paid models. Nothing is pushed or sent.

import { readFileSync, writeFileSync, mkdirSync, cpSync, existsSync, readdirSync } from "node:fs";
import { resolve, dirname, basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { compileStoryboard, assetSrc, fontSrc } from "./compiler.mjs";
import { hashOf } from "../show/resolver.mjs";
import { buildFaceChannelForScene } from "../renderer/face-channel.mjs";
import { renderScene } from "../renderer/render.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const r3 = (n) => Math.round(n * 1000) / 1000 + 0;

function usage() {
  console.error(
    "usage: node src/storyboard/cli.mjs compile <script.txt> --bible <bible.json> --characters <a.json,b.json> --location <house.json> --prop <toy-ball.json> --out <dir> [--no-styleframes]",
  );
}

function parseArgs(argv) {
  const out = { _: [], styleframes: true };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--no-styleframes") out.styleframes = false;
    else if (a.startsWith("--")) {
      const key = a.slice(2);
      const value = argv[i + 1];
      if (value === undefined || value.startsWith("--")) throw new Error(`cli: --${key} needs a value`);
      out[key] = value;
      i += 1;
    } else out._.push(a);
  }
  return out;
}

const writeJson = (file, value) => {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, "utf8");
};

/** Resolve a repo-root-relative asset uri to a real file, if it exists. */
function resolveAssetFile(uri) {
  const candidates = [resolve(ROOT, uri), resolve(ROOT, "assets", basename(uri))];
  for (const c of candidates) if (existsSync(c)) return c;
  return null;
}

function copyAssets(result, outDir) {
  const copied = [];
  const missing = [];
  const copyOne = (uri, subdir) => {
    const src = resolveAssetFile(uri);
    const dest = resolve(outDir, subdir, basename(uri));
    if (!src) {
      missing.push(uri);
      return;
    }
    mkdirSync(dirname(dest), { recursive: true });
    cpSync(src, dest);
    copied.push(`${subdir}/${basename(uri)}`);
  };
  for (const layer of result.locationLayers ?? []) copyOne(layer, "assets");
  if (result.propUri) copyOne(result.propUri, "assets");
  for (const f of result.fontSrcs ?? []) {
    const src = resolveAssetFile(f) ?? resolve(ROOT, "assets", "fonts", basename(f));
    const dest = resolve(outDir, "fonts", basename(f));
    if (!existsSync(src)) {
      missing.push(f);
      continue;
    }
    mkdirSync(dirname(dest), { recursive: true });
    cpSync(src, dest);
    copied.push(`fonts/${basename(f)}`);
  }
  return { copied, missing };
}

async function renderStyleframes(result, outDir, sceneFiles) {
  const updates = {};
  for (const shot of result.shotlist.shots) {
    const sceneId = shot.sceneId ?? null;
    const id = sceneId || result.episode.scenes.find((s) => s.id === shot.id)?.sceneId;
    const mid = Math.floor(shot.durationFrames / 2);
    const shotOut = resolve(outDir, "styleframes", shot.id);
    const entry = { frame: mid, status: "failed", file: null, error: null };
    try {
      const fcInput = result.faceChannels.get(id);
      let faceChannel = null;
      if (fcInput && fcInput.bindings.length) {
        try {
          faceChannel = buildFaceChannelForScene(fcInput.scene, fcInput.bindings, fcInput.tracks, fcInput.characters);
        } catch (e) {
          entry.error = `face channel skipped: ${e.message}`;
        }
      }
      const scenePath = sceneFiles.get(id);
      let lastErr = null;
      for (const attemptChannel of [faceChannel, null]) {
        try {
          await renderScene({
            scenePath,
            profileName: "previs",
            outDir: shotOut,
            frames: [mid, mid + 1],
            keepFrames: true,
            bundle: result.bundle,
            sceneId: id,
            ...(attemptChannel ? { faceChannel: attemptChannel } : {}),
          });
          lastErr = null;
          break;
        } catch (e) {
          lastErr = e;
          if (attemptChannel === null) throw e;
        }
      }
      if (lastErr) throw lastErr;
      const frameFile = resolve(shotOut, "frames", `${String(mid).padStart(6, "0")}.png`);
      if (!existsSync(frameFile)) throw new Error(`renderer finished but frame ${frameFile} is missing`);
      const dest = resolve(outDir, "styleframes", `${shot.id}.png`);
      cpSync(frameFile, dest);
      entry.status = "rendered";
      entry.file = `styleframes/${shot.id}.png`;
      entry.error = entry.error ?? null;
    } catch (e) {
      entry.status = "failed";
      entry.error = `${entry.error ? `${entry.error}; ` : ""}${e.message || e}`;
      entry.file = null;
    }
    updates[shot.id] = entry;
  }
  return updates;
}

async function cmdCompile(args) {
  const [scriptPath] = args._;
  if (!scriptPath) throw new Error("cli: compile needs a script file");
  for (const k of ["bible", "characters", "out"]) {
    if (!args[k]) throw new Error(`cli: --${k} is required`);
  }
  const scriptText = readFileSync(resolve(scriptPath), "utf8");
  const bible = JSON.parse(readFileSync(resolve(args.bible), "utf8"));
  const charFiles = args.characters.split(",").map((s) => s.trim()).filter(Boolean);
  const characters = [];
  for (const f of charFiles) {
    const { statSync } = await import("node:fs");
    if (statSync(resolve(f)).isDirectory()) {
      // A directory: every .json in it is a character file.
      for (const name of readdirSync(resolve(f)).filter((n) => n.endsWith(".json")).sort()) {
        characters.push(JSON.parse(readFileSync(resolve(f, name), "utf8")));
      }
    } else {
      characters.push(JSON.parse(readFileSync(resolve(f), "utf8")));
    }
  }
  const location = args.location ? JSON.parse(readFileSync(resolve(args.location), "utf8")) : null;
  const prop = args.prop ? JSON.parse(readFileSync(resolve(args.prop), "utf8")) : null;

  const result = compileStoryboard({ scriptText, bible, characters, location, prop });
  const outDir = resolve(args.out);

  // Scene ids, for file names and styleframes.
  const sceneIdByShot = new Map(result.shotlist.shots.map((s) => [s.id, result.episode.scenes.find((e) => e.id === s.id).sceneId]));

  // Write the compiled artefacts.
  writeJson(resolve(outDir, "shotlist.json"), result.shotlist);
  writeJson(resolve(outDir, "episode.json"), result.episode);
  writeJson(resolve(outDir, "bundle.json"), result.bundle);
  writeJson(resolve(outDir, "dialogue-sidecar.json"), result.dialogue.sidecar);
  const sceneFiles = new Map();
  for (const [sceneId, scene] of result.scenes) {
    const file = resolve(outDir, "scenes", `${sceneId}.json`);
    writeJson(file, scene);
    sceneFiles.set(sceneId, file);
  }
  for (const [sceneId, qa] of Object.entries(result.qa)) {
    writeJson(resolve(outDir, "qa", `${sceneId}.json`), qa);
  }

  // Copy the art and fonts the scenes reference, fixed layout.
  const locationLayers = location ? location.layers.map((l) => l.asset.uri) : [];
  const { copied, missing } = copyAssets(
    { locationLayers, propUri: prop ? prop.asset.uri : null, fontSrcs: (bible.fonts || []).map((f) => f.src) },
    outDir,
  );

  // Styleframes (attempted by default; failures recorded, not fatal).
  let styleframes = {};
  if (args.styleframes) {
    const resultWithIds = { ...result, episode: result.episode };
    // Attach scene ids to shots for the renderer step.
    for (const shot of resultWithIds.shotlist.shots) shot.sceneId = sceneIdByShot.get(shot.id);
    styleframes = await renderStyleframes(resultWithIds, outDir, sceneFiles);
    for (const shot of result.animatic.shots) {
      const u = styleframes[shot.shotId];
      if (u) shot.styleframe = { frame: u.frame, status: u.status, ...(u.file ? { file: u.file } : {}), ...(u.error ? { error: u.error } : {}) };
    }
  }
  writeJson(resolve(outDir, "animatic.json"), result.animatic);

  const report = {
    ...result.report,
    hashes: { ...result.report.hashes, animaticHash: hashOf(result.animatic) },
    filesCopied: copied,
    filesMissing: missing,
    styleframes,
  };
  writeJson(resolve(outDir, "report.json"), report);

  console.log(JSON.stringify({
    ok: true,
    episode: result.episode.meta.id,
    durationFrames: result.shotlist.meta.durationFrames,
    durationSec: report.meta.durationSec,
    bundleHash: result.bundleHash,
    shots: result.shotlist.shots.map((s) => s.id),
    qa: Object.fromEntries(Object.entries(result.qa).map(([k, v]) => [k, v.verdict])),
    styleframes: Object.fromEntries(Object.entries(styleframes).map(([k, v]) => [k, v.status])),
    filesMissing: missing,
    out: outDir,
  }, null, 2));
}

async function main() {
  const argv = process.argv.slice(2);
  try {
    if (argv[0] === "compile") {
      await cmdCompile(parseArgs(argv.slice(1)));
    } else {
      usage();
      process.exitCode = 2;
    }
  } catch (e) {
    console.error(`storyboard: ${e.code ? `${e.code} ` : ""}${e.message}`);
    if (e.line !== undefined) console.error(`  at line ${e.line}`);
    process.exitCode = 1;
  }
}

main();

export { assetSrc, fontSrc };
