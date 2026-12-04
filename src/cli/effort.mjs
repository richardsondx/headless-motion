// hme effort: the one Drawing Effort check.
//
// Usage: hme effort <scene.json> [--level detailed] [--frame <frame.png>] [--reference <frame.png>] [--generated <frame.png>] [--composite <file.png>] [--out <report.json>]
//
// It counts shapes, layers, colours, and CU from the scene file,
// reports the CU budget for the requested level, scores the
// checklist items that can be measured from JSON alone, and names
// the items it cannot measure. Shape count is a budget ceiling,
// not a pass bar: fewer shapes than the cap is fine, over the cap
// is noise. The quality gate is the six frame bars, which need a
// rendered frame (--frame). Without --frame the frame bars are
// listed as unmeasured and the verdict rests on the JSON ceiling
// and checklist only. With --frame the verdict also needs all
// six frame bars to pass. The driver is frame-bars.py and runs
// under system python3, because the engine venv has no OpenCV.
//
// With --reference <frame.png> it also runs the reference against
// your version loop: it takes a generated frame (from --generated,
// or the mid frame of video.mp4 beside the scene, or frame.png
// beside the scene), builds a 1708x480 side-by-side composite
// labelled Reference and Generated, measures both frames with the
// frame-style v2 driver, gates the generated frame against the
// reference on the five v2 bars, and reports the per-bar delta and
// the [FIX-k] patches. A bar is within tolerance when its delta
// is 10% or less. The reference frame is research only: it is
// measured, never copied, never published, never redistributed.
//
// Verdict: PASS when shapes meet the CU budget and the checklist
// score meets its bar, and, when a reference is given, when all
// five reference bars are within 10%. Otherwise FAIL.
// Exit codes: 0 PASS, 1 FAIL, 2 usage or run error.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { checkEffort, resolveLevel, LEVEL_NAMES, PASSES, GAPS } from "../effort/levels.mjs";
import { scoreFrameBars } from "../effort/frame-bars.mjs";
import { LEVEL_IDS } from "../effort/budget.mjs";
import { measureSingleImage, gateImageAgainstReference } from "./frame-style.mjs";
import { writeInsightReport } from "./hme.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(HERE, "..", "..");
const VENV_PYTHON = resolve(REPO_ROOT, ".venv", "bin", "python");
const FRAME_BARS_DRIVER = resolve(REPO_ROOT, "src", "effort", "frame-bars.py");

export const REFERENCE_DELTA_PCT = 10;

export const USAGE = [
  "hme effort: Check one scene against the Drawing Effort system: CU budget, checklist, passes, and, with a reference frame, the reference against your version loop.",
  "",
  "Usage: hme effort <scene.json> [--level <name>] [--frame <frame.png>] [--reference <frame.png>] [--generated <frame.png>] [--composite <file.png>] [--out <report.json>]",
  "",
  "Arguments:",
  "  <scene.json>  Path to the scene file.",
  "",
  "Options:",
  "  --level <name>  sketch, clean, detailed, polished, or polished-max. Old engine ids low, medium, high, very-high, and max also work. Default: the scene effort level when one is set, else detailed.",
  "  --frame <frame.png>  One rendered frame, 854x480, to score on the six Drawing Effort frame bars. Default: frame60.png beside the scene, else frame.png beside the scene, else the mid frame of video.mp4 beside the scene. The hero mask comes from scene.meta.heroIds, else scene.meta.heroBox, else a central fallback box.",
  "  --reference <frame.png>  One hero reference frame, research only. Runs the reference against your version loop on the five frame-style v2 bars.",
  "  --generated <frame.png>  Our frame to compare against the reference. Default: the mid frame of video.mp4 beside the scene, else frame.png beside the scene.",
  "  --composite <file.png>  Where to write the 1708x480 side-by-side composite. Default: effort-composite.png beside the scene, only when --reference is given.",
  "  --out <file>  Write the JSON report here. Without it, the report goes to stdout.",
  "",
  "Verdict: PASS when shapes stay within the CU budget cap and the checklist score meets its bar, and, when a frame is given, when all six frame bars pass, and, when a reference is given, when all five reference bars are within 10%. Otherwise FAIL.",
  "",
  "Exit codes: 0 PASS, 1 FAIL, 2 usage error.",
].join("\n") + "\n";

/**
 * Score the six frame bars for one rendered frame. Runs the
 * frame-bars.py driver under system python3 (the engine venv has
 * no OpenCV) and scores its measurements. Returns the scored
 * bars plus the raw driver measurements, or null when no frame
 * path was given. Throws when the driver fails.
 */
export function measureFrameBars(framePath, scenePath) {
  const out = join(dirname(resolve(scenePath)), ".effort-frame-bars-tmp.json");
  const r = spawnSync("python3", [FRAME_BARS_DRIVER, resolve(framePath), "--scene", resolve(scenePath), "--out", out], { encoding: "utf8" });
  if (r.status !== 0) throw new Error(`frame-bars driver failed: ${(r.stderr || r.stdout || "").trim().slice(-300)}`);
  const measured = JSON.parse(readFileSync(out, "utf8"));
  const scored = scoreFrameBars(measured.bars || {});
  return { frame: resolve(framePath), heroBoxSource: measured.hero_box_source, heroBoxPx: measured.hero_box_px, measured, scored };
}

function findFrameForScene(scenePath) {
  const dir = dirname(resolve(scenePath));
  for (const name of ["frame60.png", "frame.png"]) {
    if (existsSync(join(dir, name))) return join(dir, name);
  }
  return findGeneratedFrame(scenePath);
}

const COMPOSITE_DRIVER = `
import sys
from PIL import Image, ImageDraw
ref_path, gen_path, out_path = sys.argv[1], sys.argv[2], sys.argv[3]
ref = Image.open(ref_path).convert("RGB").resize((854, 480))
gen = Image.open(gen_path).convert("RGB").resize((854, 480))
out = Image.new("RGB", (1708, 480))
out.paste(ref, (0, 0))
out.paste(gen, (854, 0))
draw = ImageDraw.Draw(out)
for x, label in ((8, "Reference"), (862, "Generated")):
    draw.rectangle([x, 8, x + 118, 30], fill=(0, 0, 0))
    draw.text((x + 8, 12), label, fill=(255, 255, 255))
out.save(out_path)
print(out_path)
`;

function hexDistance(a, b) {
  const pa = [1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16));
  const pb = [1, 3, 5].map((i) => parseInt(b.slice(i, i + 2), 16));
  return Math.sqrt(pa.reduce((sum, v, i) => sum + (v - pb[i]) ** 2, 0));
}

function relDeltaPct(gen, ref) {
  if (!ref) return gen ? 100 : 0;
  return Math.round((Math.abs(gen - ref) / Math.abs(ref)) * 1000) / 10;
}

/**
 * Per-bar delta between a reference frame and a generated frame.
 * Palette delta is the share of generated top colours with no
 * reference colour within 36 RGB points. The other bars use the
 * relative difference. within10 is true when the delta is 10% or
 * less. Outline gets a special case: when both densities are under
 * 0.005, there is no outline on either side, so the delta is 0.
 */
export function referenceDeltas(refMeasured, genMeasured) {
  const refPalette = refMeasured.palette || [];
  const genPalette = genMeasured.palette || [];
  const matched = genPalette.filter((p) => refPalette.some((r) => hexDistance(p.hex, r.hex) <= 36)).length;
  const paletteDelta = genPalette.length ? Math.round(((genPalette.length - matched) / genPalette.length) * 1000) / 10 : 100;
  const refOutline = refMeasured.outline_density ?? 0;
  const genOutline = genMeasured.outline_density ?? 0;
  const outlineDelta = refOutline < 0.005 && genOutline < 0.005 ? 0 : relDeltaPct(genOutline, refOutline);
  const bars = [
    { bar: "Palette Adherence", ref: refPalette.map((p) => p.hex).join(", "), gen: genPalette.map((p) => p.hex).join(", "), deltaPct: paletteDelta, within10: paletteDelta <= REFERENCE_DELTA_PCT, detail: `${matched} of ${genPalette.length} generated top colours match the reference palette.` },
    { bar: "Flat Fill Integrity", ref: refMeasured.flat_fill_ratio, gen: genMeasured.flat_fill_ratio, deltaPct: relDeltaPct(genMeasured.flat_fill_ratio ?? 0, refMeasured.flat_fill_ratio ?? 0), within10: relDeltaPct(genMeasured.flat_fill_ratio ?? 0, refMeasured.flat_fill_ratio ?? 0) <= REFERENCE_DELTA_PCT, detail: "Flat-fill ratio, relative difference." },
    { bar: "Outline Contract", ref: refOutline, gen: genOutline, deltaPct: outlineDelta, within10: outlineDelta <= REFERENCE_DELTA_PCT, detail: "Outline density, relative difference." },
    { bar: "Grain Floor", ref: refMeasured.grain_mean_abs_laplacian, gen: genMeasured.grain_mean_abs_laplacian, deltaPct: relDeltaPct(genMeasured.grain_mean_abs_laplacian ?? 0, refMeasured.grain_mean_abs_laplacian ?? 0), within10: relDeltaPct(genMeasured.grain_mean_abs_laplacian ?? 0, refMeasured.grain_mean_abs_laplacian ?? 0) <= REFERENCE_DELTA_PCT, detail: "Grain, mean absolute Laplacian, relative difference." },
    { bar: "Luminance Balance", ref: refMeasured.mean_luma, gen: genMeasured.mean_luma, deltaPct: relDeltaPct(genMeasured.mean_luma ?? 0, refMeasured.mean_luma ?? 0), within10: relDeltaPct(genMeasured.mean_luma ?? 0, refMeasured.mean_luma ?? 0) <= REFERENCE_DELTA_PCT, detail: "Mean luma, relative difference." },
  ];
  return { bars, within10: bars.every((b) => b.within10) };
}

function extractMidFrame(videoPath, outPath) {
  const probe = spawnSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", videoPath], { encoding: "utf8" });
  const duration = Number((probe.stdout || "").trim()) || 0;
  const at = duration > 0 ? duration / 2 : 0;
  const r = spawnSync("ffmpeg", ["-v", "error", "-ss", String(at), "-i", videoPath, "-frames:v", "1", "-vf", "scale=854:480", outPath], { encoding: "utf8" });
  if (r.status !== 0) throw new Error(`ffmpeg could not extract a frame from ${videoPath}`);
  return outPath;
}

function buildComposite(refPath, genPath, outPath) {
  mkdirSync(dirname(resolve(outPath)), { recursive: true });
  const r = spawnSync(VENV_PYTHON, ["-", refPath, genPath, resolve(outPath)], { input: COMPOSITE_DRIVER, encoding: "utf8" });
  if (r.status !== 0) throw new Error(`composite build failed: ${(r.stderr || "").trim().slice(-300)}`);
  return resolve(outPath);
}

function findGeneratedFrame(scenePath) {
  const dir = dirname(resolve(scenePath));
  const video = join(dir, "video.mp4");
  if (existsSync(video)) {
    const tmp = join(dir, ".effort-generated-tmp.png");
    try {
      return extractMidFrame(video, tmp);
    } catch {
      return null;
    }
  }
  const frame = join(dir, "frame.png");
  if (existsSync(frame)) return frame;
  const frames = readdirSync(dir).filter((n) => /^frame-.*\.png$/.test(n)).sort();
  return frames.length ? join(dir, frames[0]) : null;
}

export function buildEffortReport(result, { scenePath, level, reference, referenceResult, frameBars }) {
  const corrections = [];
  if (result.verdict === "FAIL") {
    corrections.push({
      element: "effort",
      kind: "effort",
      at_s: 0,
      ours: { x: result.counts.shapeCount, y: result.checklist.scorePct, px: result.counts.shapeCount },
      real: { x: result.budget.shapeCap, y: result.checklist.barPct, px: result.budget.shapeCap },
      shift_px: { dx: result.budget.shapeCap - result.counts.shapeCount, dy: result.checklist.barPct - result.checklist.scorePct },
      fix: result.failedBar || "Shapes are over the CU budget cap: remove filler, or name the improvement the extra shapes buy.",
      source: "hme effort, CU budget cap in src/effort/budget.mjs",
    });
  }
  if (frameBars) {
    for (const bar of frameBars.scored.bars.filter((b) => b.status === "FAIL")) {
      corrections.push({
        element: "frame-bars",
        kind: bar.id,
        at_s: 0,
        ours: { x: 0, y: 0, px: 0 },
        real: { x: 0, y: 0, px: 0 },
        shift_px: { dx: 0, dy: 0 },
        fix: `[${bar.id}] ${bar.detail}`,
        source: "hme effort, six frame bars in src/effort/frame-bars.mjs",
      });
    }
  }
  if (referenceResult) {
    for (const fix of referenceResult.gate?.fixes || []) {
      corrections.push({
        element: "reference",
        kind: "reference",
        at_s: 0,
        ours: { x: 0, y: 0, px: 0 },
        real: { x: 0, y: 0, px: 0 },
        shift_px: { dx: 0, dy: 0 },
        fix,
        source: "hme frame-style gate, five v2 bars",
      });
    }
  }
  const refOk = !referenceResult || referenceResult.deltas.within10;
  const barsOk = !frameBars || frameBars.scored.verdict === "PASS";
  const verdict = result.verdict === "PASS" && refOk && barsOk ? "PASS" : "FAIL";
  const failedBar = verdict === "PASS" ? null
    : !refOk ? "Reference bars over 10% delta"
    : !barsOk ? `Frame bars ${frameBars.scored.passed} of ${frameBars.scored.total} passed`
    : result.failedBar;
  const barsDetail = frameBars ? ` Frame bars ${frameBars.scored.passed} of ${frameBars.scored.total} passed.` : "";
  return {
    verdict: {
      status: verdict,
      failed_bar: failedBar,
      detail: verdict === "PASS"
        ? `Effort ${level}: ${result.counts.shapeCount} shapes against a cap of ${result.budget.shapeCap}, checklist ${result.checklist.scorePct}% against bar ${result.checklist.barPct}%.${barsDetail}${referenceResult ? " All five reference bars within 10%." : ""}`
        : `Effort ${level}: ${result.counts.shapeCount} shapes against a cap of ${result.budget.shapeCap}, checklist ${result.checklist.scorePct}% against bar ${result.checklist.barPct}%.${barsDetail}${referenceResult ? ` Reference bars within 10%: ${referenceResult.deltas.within10}.` : ""}`,
    },
    numbers: {
      scene: scenePath,
      level,
      engineLevel: result.engineLevel,
      cu: result.counts.cu,
      cuSource: result.counts.cuSource,
      cuBreakdown: result.counts.cuBreakdown,
      shapeCount: result.counts.shapeCount,
      nodeCount: result.counts.nodeCount,
      textCount: result.counts.textCount,
      layers: result.counts.layers,
      colourCount: result.counts.colourCount,
      colours: result.counts.colours,
      gradientCount: result.counts.gradientCount,
      strokeCount: result.counts.strokeCount,
      budget: result.budget,
      checklist: result.checklist,
      passes: PASSES,
      gaps: GAPS,
      frameBars: frameBars || null,
      reference: referenceResult || null,
    },
    corrections,
    context: {
      thresholds: {
        reference_delta_pct: REFERENCE_DELTA_PCT,
        checklist_bar_pct: result.checklist.barPct,
        cu_rule: "Shape target is CU x 1.5 x level multiplier, capped at 1500 shapes and floored at 25. CU comes from the scene parts list when one exists, else from a capped estimate: 8 per depth layer, 6 per distinct animated node capped at 5, 10 per hero subject capped at 3.",
        checklist_rule: "Checklist score is passed JSON items over measured JSON items. Render items are listed as unmeasured and never counted in the score.",
        frame_bars_rule: "The six frame bars are measured on a rendered 854x480 frame by frame-bars.py (system python3, OpenCV). Shape count is a ceiling, never a frame bar. A missing frame-bars measurement fails its bar.",
        reference_rule: "A reference bar is within tolerance when its delta is 10% or less. The reference frame is measured only, never copied.",
      },
      control_ceiling: null,
      meaning: `At ${level}, this scene holds ${result.counts.shapeCount} shapes against a CU budget cap of ${result.budget.shapeCap}. The checklist scores ${result.checklist.scorePct}% against a bar of ${result.checklist.barPct}%. ${result.checklist.unmeasured.length} checklist items need a rendered frame and are listed, not scored.${frameBars ? ` The six frame bars passed ${frameBars.scored.passed} of ${frameBars.scored.total}.` : " No frame was given, so the six frame bars were not measured."}`,
    },
    next: "hme effort <scene.json> --level polished",
    limits: [
      "CU from a scene with no parts list is a capped estimate, not a parts count. Add a parts list for a real budget.",
      "A scene box is a placement box, not a shape area, so the large-flat-shape check needs a rendered frame.",
      "The reference loop measures one frame pair. It does not prove the whole video.",
      "The reference frame is research only. It is never copied into a scene, never published, never redistributed.",
    ],
  };
}

export async function runEffort(argv) {
  const positionals = [];
  let levelInput = null;
  let framePath = null;
  let referencePath = null;
  let generatedPath = null;
  let compositePath = null;
  let outPath = null;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const need = (flag) => {
      if (i + 1 >= argv.length) {
        console.error(`hme effort: ${flag} needs a value`);
        console.error(USAGE);
        return null;
      }
      return argv[++i];
    };
    if (a === "--level") {
      levelInput = need(a);
      if (levelInput === null) return 2;
    } else if (a === "--frame") {
      framePath = need(a);
      if (framePath === null) return 2;
    } else if (a === "--reference") {
      referencePath = need(a);
      if (referencePath === null) return 2;
    } else if (a === "--generated") {
      generatedPath = need(a);
      if (generatedPath === null) return 2;
    } else if (a === "--composite") {
      compositePath = need(a);
      if (compositePath === null) return 2;
    } else if (a === "--out") {
      outPath = need(a);
      if (outPath === null) return 2;
    } else if (a.startsWith("--")) {
      console.error(`hme effort: unknown option "${a}"`);
      console.error(USAGE);
      return 2;
    } else {
      positionals.push(a);
    }
  }
  if (positionals.length !== 1) {
    console.error("hme effort: needs one scene, scene.json");
    console.error(USAGE);
    return 2;
  }
  const scenePath = resolve(positionals[0]);
  if (!existsSync(scenePath)) {
    console.error(`hme effort: no such file: ${positionals[0]}`);
    return 2;
  }
  let scene;
  try {
    scene = JSON.parse(readFileSync(scenePath, "utf8"));
  } catch {
    console.error(`hme effort: scene is not valid JSON: ${positionals[0]}`);
    return 2;
  }
  const level = levelInput || scene?.effort?.level || "detailed";
  let levelResolved;
  try {
    levelResolved = resolveLevel(level);
  } catch (err) {
    console.error(`hme effort: ${err.message}`);
    console.error(`Levels: ${[...LEVEL_NAMES, ...LEVEL_IDS].join(", ")}`);
    return 2;
  }
  const result = checkEffort(scene, levelResolved.name);
  let frameBars = null;
  const frameToMeasure = framePath ? resolve(framePath) : findFrameForScene(scenePath);
  if (framePath || frameToMeasure) {
    if (!frameToMeasure || !existsSync(frameToMeasure)) {
      console.error(`hme effort: no such frame: ${framePath || "frame60.png, frame.png, or video.mp4 beside the scene"}`);
      return 2;
    }
    try {
      frameBars = measureFrameBars(frameToMeasure, scenePath);
    } catch (err) {
      console.error(`hme effort: ${err.message}`);
      return 2;
    }
  }
  let referenceResult = null;
  if (referencePath) {
    if (!existsSync(resolve(referencePath))) {
      console.error(`hme effort: no such file: ${referencePath}`);
      return 2;
    }
    if (!existsSync(VENV_PYTHON)) {
      console.error(`hme effort: engine venv Python is missing: ${VENV_PYTHON}`);
      return 2;
    }
    const genPath = generatedPath ? resolve(generatedPath) : findGeneratedFrame(scenePath);
    if (!genPath || !existsSync(genPath)) {
      console.error("hme effort: --reference needs a generated frame: pass --generated, or put video.mp4 or frame.png beside the scene");
      return 2;
    }
    const composite = compositePath || join(dirname(scenePath), "effort-composite.png");
    try {
      buildComposite(referencePath, genPath, composite);
    } catch (err) {
      console.error(`hme effort: ${err.message}`);
      return 2;
    }
    let refMeasured;
    let genMeasured;
    try {
      refMeasured = await measureSingleImage(referencePath);
      genMeasured = await measureSingleImage(genPath);
    } catch (err) {
      console.error(`hme effort: ${err.message}`);
      return 2;
    }
    const gate = gateImageAgainstReference(genMeasured, { numbers: refMeasured });
    const deltas = referenceDeltas(refMeasured, genMeasured);
    referenceResult = {
      reference: referencePath,
      generated: genPath,
      composite,
      compositeSize: [1708, 480],
      gate,
      deltas,
      refMeasured: {
        palette: refMeasured.palette,
        flat_fill_ratio: refMeasured.flat_fill_ratio,
        outline_density: refMeasured.outline_density,
        grain_mean_abs_laplacian: refMeasured.grain_mean_abs_laplacian,
        mean_luma: refMeasured.mean_luma,
      },
      genMeasured: {
        palette: genMeasured.palette,
        flat_fill_ratio: genMeasured.flat_fill_ratio,
        outline_density: genMeasured.outline_density,
        grain_mean_abs_laplacian: genMeasured.grain_mean_abs_laplacian,
        mean_luma: genMeasured.mean_luma,
      },
    };
  }
  const report = buildEffortReport(result, { scenePath: positionals[0], level: levelResolved.name, reference: referencePath, referenceResult, frameBars });
  return writeInsightReport(report, outPath);
}
