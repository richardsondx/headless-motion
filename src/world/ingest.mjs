// Ingest CLI library (P2 workstream A). Art in -> validated hme.rig/1.0
// + scene nodes out. Local only, $0, no network, no paid models.
//
// Three source paths, one output contract:
//   - production: premultiplied-alpha SVG/PNG in strict rig slots.
//     Each asset is validated (exists, SHA-256 recorded, dimensions
//     and pivot in range, alpha actually present). Front-view neck
//     and shoulder sockets must be supplied in the manifest, measured
//     by the author; they are never invented.
//   - legacy-chroma: wraps src/rig/cutout.py (reused, not rewritten).
//     Its measured neck split and shoulder sockets are recorded, or
//     null-with-reason; a null measurement fails the ingest.
//   - vtracer: traces a raster view to SVG with recorded params and a
//     measured quality gate (path count, no full-bleed opaque rect).
//     The vtracer binary / python module is not installed in this
//     workspace, so the path currently fails loudly with
//     INGEST_TRACE_UNAVAILABLE instead of pretending to trace.
//
// A bad ingest FAILS with a named INGEST_* code and a JSON-pointer
// path. Nothing is silently substituted: no default view, no default
// pivot, no invented measurement. Outputs are validated with
// src/rig/validate.mjs and the scene validator before they are
// written, and are deterministic: same inputs -> same output hash
// (canonical JSON, registry-style sorted asset manifest hash).
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, extname, join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { inflateSync } from "node:zlib";
import { checkSchema, pointer } from "../scene/schema-walk.mjs";
import { validateRig } from "../rig/validate.mjs";
import { validateScene } from "../scene/validate.mjs";

const SCHEMA_PATH = new URL("./ingest.schema.json", import.meta.url);
export const ingestSchema = JSON.parse(readFileSync(SCHEMA_PATH, "utf8"));
export const INGEST_VERSION = ingestSchema.properties.schema.const;

export const VIEWS = ["front", "threeQuarterLeft", "threeQuarterRight", "profile"];
export const MIN_DIM = 16;
export const MAX_DIM = 4096;
export const DISPLAY_H = 720; // scene box height for a full figure, px
export const DISPLAY_W = 960; // scene box width cap, px

// Default VTracer params: the tournament set from
// src/reference/teardown-v2.py TRACE_PARAMS (colour_precision 8,
// layer_difference 8, corner_threshold 30, length_threshold 2.0).
export const TRACE_DEFAULTS = {
  colormode: "color", mode: "spline", filter_speckle: 0, color_precision: 8,
  layer_difference: 8, corner_threshold: 30, length_threshold: 2.0,
  splice_threshold: 45, path_precision: 3,
};

export class IngestError extends Error {
  constructor(code, path, message) {
    super(`${code} ${path} ${message}`);
    this.code = code;
    this.path = typeof path === "string" ? path : pointer(path);
    this.ingestMessage = message;
  }
}
const fail = (code, path, message) => { throw new IngestError(code, path, message); };

/** Canonical JSON: keys sorted recursively, arrays in order (registry pattern). */
export function canonicalStringify(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalStringify).join(",")}]`;
  return `{${Object.keys(value).sort().map((k) => `${JSON.stringify(k)}:${canonicalStringify(value[k])}`).join(",")}}`;
}
export const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");
export const hashOf = (value) => sha256(Buffer.from(canonicalStringify(value), "utf8"));

// ---------------------------------------------------------------- PNG ----
// Minimal 8-bit PNG decoder (no dependency): IHDR + IDAT inflate +
// scanline unfilters. Only what ingest needs: dimensions and the
// alpha channel. Colour types 0, 2, 3, 4, 6; bit depth 8 only.
function paeth(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

export function decodePng(buf, path) {
  const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (!buf.subarray(0, 8).equals(PNG_MAGIC)) fail("INGEST_UNSUPPORTED_FORMAT", path, "not a PNG file");
  let off = 8;
  let ihdr = null;
  const idat = [];
  let plte = null;
  let trns = null;
  while (off + 8 <= buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.toString("latin1", off + 4, off + 8);
    const data = buf.subarray(off + 8, off + 8 + len);
    if (type === "IHDR") {
      ihdr = { width: data.readUInt32BE(0), height: data.readUInt32BE(4), bitDepth: data[8], colorType: data[9] };
    } else if (type === "IDAT") {
      idat.push(data);
    } else if (type === "PLTE") {
      plte = data;
    } else if (type === "tRNS") {
      trns = data;
    } else if (type === "IEND") {
      break;
    }
    off += 12 + len;
  }
  if (!ihdr) fail("INGEST_UNSUPPORTED_FORMAT", path, "PNG has no IHDR chunk");
  if (ihdr.bitDepth !== 8) fail("INGEST_UNSUPPORTED_FORMAT", path, `PNG bit depth ${ihdr.bitDepth} not supported, only 8-bit`);
  if (![0, 2, 3, 4, 6].includes(ihdr.colorType)) fail("INGEST_UNSUPPORTED_FORMAT", path, `PNG colour type ${ihdr.colorType} not supported`);
  const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[ihdr.colorType];
  const stride = ihdr.width * channels;
  let raw;
  try {
    raw = inflateSync(Buffer.concat(idat));
  } catch (err) {
    fail("INGEST_UNSUPPORTED_FORMAT", path, `PNG IDAT does not inflate: ${err.message}`);
  }
  if (raw.length < ihdr.height * (stride + 1)) fail("INGEST_UNSUPPORTED_FORMAT", path, "PNG pixel data is truncated");
  const alpha = { transparent: 0, partial: 0, opaque: 0 };
  let prev = Buffer.alloc(stride);
  for (let y = 0; y < ihdr.height; y++) {
    const rowStart = y * (stride + 1);
    const filter = raw[rowStart];
    const row = Buffer.from(raw.subarray(rowStart + 1, rowStart + 1 + stride));
    for (let i = 0; i < stride; i++) {
      const a = i >= channels ? row[i - channels] : 0;
      const b = prev[i];
      const c = i >= channels ? prev[i - channels] : 0;
      if (filter === 1) row[i] = (row[i] + a) & 0xff;
      else if (filter === 2) row[i] = (row[i] + b) & 0xff;
      else if (filter === 3) row[i] = (row[i] + ((a + b) >> 1)) & 0xff;
      else if (filter === 4) row[i] = (row[i] + paeth(a, b, c)) & 0xff;
      else if (filter !== 0) fail("INGEST_UNSUPPORTED_FORMAT", path, `PNG filter type ${filter} not supported`);
    }
    for (let x = 0; x < ihdr.width; x++) {
      let a = 255;
      if (ihdr.colorType === 6) a = row[x * 4 + 3];
      else if (ihdr.colorType === 4) a = row[x * 2 + 1];
      else if (ihdr.colorType === 3 && trns) a = x < trns.length ? trns[row[x]] : 255;
      else if (ihdr.colorType === 0 && trns) a = row[x] === trns.readUInt16BE(0) ? 0 : 255;
      else if (ihdr.colorType === 2 && trns) {
        a = row[x * 3] === trns.readUInt16BE(0) && row[x * 3 + 1] === trns.readUInt16BE(2) && row[x * 3 + 2] === trns.readUInt16BE(4) ? 0 : 255;
      }
      if (a === 0) alpha.transparent++;
      else if (a === 255) alpha.opaque++;
      else alpha.partial++;
    }
    prev = row;
  }
  const total = ihdr.width * ihdr.height;
  return { kind: "png", width: ihdr.width, height: ihdr.height, alpha: { ...alpha, total, transparentFrac: alpha.transparent / total, opaqueFrac: alpha.opaque / total } };
}

// ---------------------------------------------------------------- SVG ----
function svgDims(text, path) {
  const viewBox = text.match(/viewBox\s*=\s*["']([\d.]+)\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)["']/);
  const wAttr = text.match(/<svg[^>]*\bwidth\s*=\s*["']([\d.]+)(px)?["']/);
  const hAttr = text.match(/<svg[^>]*\bheight\s*=\s*["']([\d.]+)(px)?["']/);
  let width = wAttr ? Number(wAttr[1]) : null;
  let height = hAttr ? Number(hAttr[1]) : null;
  if ((width === null || height === null) && viewBox) {
    width ??= Number(viewBox[3]);
    height ??= Number(viewBox[4]);
  }
  if (!width || !height || !Number.isFinite(width) || !Number.isFinite(height)) {
    fail("INGEST_BAD_DIMENSIONS", path, "SVG has no usable width/height or viewBox dimensions");
  }
  return { width: Math.round(width), height: Math.round(height) };
}

/** True when an opaque rect covers the whole canvas: a "cutout" that is really a flat opaque sheet. */
function svgHasFullBleedOpaqueRect(text, dims) {
  for (const m of text.matchAll(/<rect\b[^>]*>/g)) {
    const tag = m[0];
    const w = tag.match(/\bwidth\s*=\s*["']([^"']+)["']/);
    const h = tag.match(/\bheight\s*=\s*["']([^"']+)["']/);
    if (!w || !h) continue;
    const fullW = w[1] === "100%" || Number(w[1]) >= dims.width;
    const fullH = h[1] === "100%" || Number(h[1]) >= dims.height;
    if (!fullW || !fullH) continue;
    const fill = (tag.match(/\bfill\s*=\s*["']([^"']+)["']/) || [])[1];
    const fillOp = tag.match(/\bfill-opacity\s*=\s*["']([\d.]+)["']/);
    const op = tag.match(/\bopacity\s*=\s*["']([\d.]+)["']/);
    const opaqueFill = fill !== undefined && fill !== "none" && fill !== "transparent" && !/^rgba\(\s*\d+\s*,\s*\d+\s*,\s*\d+\s*,\s*0(\.0+)?\s*\)$/.test(fill);
    const transparent = (fillOp && Number(fillOp[1]) === 0) || (op && Number(op[1]) === 0);
    if (opaqueFill && !transparent) return true;
  }
  return false;
}

export function checkSvg(buf, path) {
  const text = buf.toString("utf8");
  if (!text.includes("<svg")) fail("INGEST_UNSUPPORTED_FORMAT", path, "not an SVG document");
  const { width, height } = svgDims(text, path);
  const paths = (text.match(/<path\b/g) || []).length;
  if (svgHasFullBleedOpaqueRect(text, { width, height })) {
    fail("INGEST_BAD_ALPHA", path, "SVG has a full-bleed opaque rect: no transparent background, not a cutout");
  }
  return { kind: "svg", width, height, paths, alpha: { mode: "svg-transparent-background" } };
}

// ------------------------------------------------------------ validation --
function checkAlpha(info, path) {
  if (info.kind === "png") {
    const { transparent, partial, opaque, total } = info.alpha;
    if (transparent + partial === 0) {
      fail("INGEST_BAD_ALPHA", path, `PNG is fully opaque (${opaque}/${total} px opaque, 0 transparent): a cutout must have real transparency`);
    }
    if (opaque + partial === 0) {
      fail("INGEST_BAD_ALPHA", path, `PNG is fully transparent (${transparent}/${total} px transparent): the slot is empty`);
    }
  }
}

function checkDims(info, path) {
  if (info.width < MIN_DIM || info.width > MAX_DIM || info.height < MIN_DIM || info.height > MAX_DIM) {
    fail("INGEST_BAD_DIMENSIONS", path, `asset is ${info.width}x${info.height}, outside ${MIN_DIM}..${MAX_DIM} px per side`);
  }
}

function readAsset(file, path) {
  if (!existsSync(file)) fail("INGEST_MISSING_ASSET", path, `file does not exist: ${file}`);
  const bytes = readFileSync(file);
  const isPng = bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  const info = isPng ? decodePng(bytes, path) : checkSvg(bytes, path);
  checkDims(info, path);
  checkAlpha(info, path);
  return { bytes, sha256: sha256(bytes), ...info };
}

// --------------------------------------------------------------- cutout ---
function runCutout(sheetFile, outDir, chroma, viewPath) {
  const cutoutPy = new URL("../rig/cutout.py", import.meta.url).pathname;
  const res = spawnSync("python3", [cutoutPy, sheetFile, "--out-dir", outDir, "--chroma", chroma], { encoding: "utf8" });
  if (res.status !== 0) {
    fail("INGEST_CUTOUT_FAILED", viewPath, `cutout.py exited ${res.status}: ${(res.stderr || res.stdout || "").trim().split("\n").pop()}`);
  }
  const stem = basename(sheetFile, extname(sheetFile));
  let report;
  try {
    report = JSON.parse(readFileSync(join(outDir, `${stem}-rig.json`), "utf8"));
  } catch (err) {
    fail("INGEST_CUTOUT_FAILED", viewPath, `cutout.py produced no rig report: ${err.message}`);
  }
  if (!report.figures || report.figures.length === 0) {
    fail("INGEST_CUTOUT_FAILED", viewPath, "cutout.py found no figure on the sheet");
  }
  return report;
}

// --------------------------------------------------------------- tracer ---
function runTrace(rasterFile, outSvg, traceParams, viewPath) {
  const flags = [];
  const cli = (name, v) => flags.push(`--${name}`, String(v));
  cli("colormode", traceParams.colormode);
  cli("mode", traceParams.mode);
  cli("filter-speckle", traceParams.filter_speckle);
  cli("color-precision", traceParams.color_precision);
  cli("layer-difference", traceParams.layer_difference);
  cli("corner-threshold", traceParams.corner_threshold);
  cli("length-threshold", traceParams.length_threshold);
  cli("splice-threshold", traceParams.splice_threshold);
  cli("path-precision", traceParams.path_precision);
  const bin = spawnSync("vtracer", ["--input", rasterFile, "--output", outSvg, ...flags], { encoding: "utf8" });
  if (bin.status === 0 && existsSync(outSvg)) return readFileSync(outSvg, "utf8");
  if (!bin.error) {
    fail("INGEST_TRACE_QUALITY", viewPath, `vtracer failed: ${(bin.stderr || bin.stdout || "").trim().split("\n").pop()}`);
  }
  // Fallback: the vtracer python module (same params, same defaults).
  const py = `import sys, vtracer\nsvg = vtracer.convert_raw_image_to_svg(open(sys.argv[1],'rb').read(), img_format='png', colormode=${JSON.stringify(traceParams.colormode)}, mode=${JSON.stringify(traceParams.mode)}, filter_speckle=${traceParams.filter_speckle}, color_precision=${traceParams.color_precision}, layer_difference=${traceParams.layer_difference}, corner_threshold=${traceParams.corner_threshold}, length_threshold=${traceParams.length_threshold}, splice_threshold=${traceParams.splice_threshold}, path_precision=${traceParams.path_precision})\nopen(sys.argv[2],'w').write(svg.decode() if isinstance(svg, bytes) else svg)\n`;
  const mod = spawnSync("python3", ["-c", py, rasterFile, outSvg], { encoding: "utf8" });
  if (mod.status === 0 && existsSync(outSvg)) return readFileSync(outSvg, "utf8");
  fail("INGEST_TRACE_UNAVAILABLE", ["source"], "no vtracer binary and no vtracer python module is installed; install vtracer to use the trace path");
}

function checkTracedSvg(text, rasterInfo, viewPath) {
  const info = checkSvg(Buffer.from(text, "utf8"), viewPath);
  if (info.paths < 1) fail("INGEST_TRACE_QUALITY", viewPath, "traced SVG has no paths");
  if (info.width !== rasterInfo.width || info.height !== rasterInfo.height) {
    fail("INGEST_TRACE_QUALITY", viewPath, `traced SVG is ${info.width}x${info.height}, source raster is ${rasterInfo.width}x${rasterInfo.height}`);
  }
  return { ...info, paths: info.paths };
}

// ----------------------------------------------------------------- ingest --
/**
 * @param {any} manifest parsed hme.ingest/1.0 manifest
 * @param {{outDir: string, manifestDir?: string}} opts
 * @returns {{rig: any, scene: any, report: any, outputHash: string}}
 * @throws {IngestError} with a named INGEST_* code and JSON-pointer path
 */
export function ingest(manifest, opts) {
  const outDir = resolve(opts.outDir);
  const manifestDir = resolve(opts.manifestDir ?? process.cwd());
  if (manifest === null || typeof manifest !== "object" || manifest.schema !== INGEST_VERSION) {
    fail("INGEST_MANIFEST_INVALID", ["schema"], `expected "${INGEST_VERSION}", got ${JSON.stringify(manifest?.schema)}`);
  }
  const schemaErrors = checkSchema(ingestSchema, manifest, { limit: 20 });
  if (schemaErrors.length) {
    const e = schemaErrors[0];
    fail("INGEST_MANIFEST_INVALID", e.path, e.message);
  }
  const { character, source } = manifest;
  for (const view of VIEWS) {
    if (!manifest.views[view]) fail("INGEST_VIEW_MISSING", ["views", view], `required view "${view}" is missing: no view or default is substituted`);
  }
  const sceneMeta = manifest.scene ?? {};
  const fps = sceneMeta.fps ?? 24;
  const duration = sceneMeta.duration ?? 24;
  const width = sceneMeta.width ?? 1920;
  const height = sceneMeta.height ?? 1080;
  const sceneId = sceneMeta.id ?? `${character.id}-scene`;

  const workDir = mkdtempSync(join(tmpdir(), "hme-ingest-"));
  const assetsDir = join(outDir, "assets");
  try {
    mkdirSync(assetsDir, { recursive: true });
    const traceParams = { ...TRACE_DEFAULTS, ...(source.trace ?? {}) };
    const assets = []; // {slot, view, uri, sha256, kind, width, height, alpha, file}
    const nodes = [];
    let frontMeasurements = null; // {neck, sockets, source, headFile?, bodyFile?}
    let frontBox = null;

    for (const view of VIEWS) {
      const spec = manifest.views[view];
      const viewPath = ["views", view];
      const pivot = spec.pivot;
      const inRange = (p) => p && typeof p.x === "number" && typeof p.y === "number" && p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1;
      if (!inRange(pivot)) {
        fail("INGEST_BAD_PIVOT", [...viewPath, "pivot"], `pivot (${pivot?.x}, ${pivot?.y}) is outside 0..1`);
      }
      if (view === "front" && (spec.neck || spec.sockets)) {
        if (spec.neck && !inRange(spec.neck)) fail("INGEST_BAD_PIVOT", [...viewPath, "neck"], `neck (${spec.neck.x}, ${spec.neck.y}) is outside 0..1`);
        for (const side of ["left", "right"]) {
          if (spec.sockets?.[side] && !inRange(spec.sockets[side])) {
            fail("INGEST_BAD_PIVOT", [...viewPath, "sockets", side], `socket ${side} (${spec.sockets[side].x}, ${spec.sockets[side].y}) is outside 0..1`);
          }
        }
      }
      const inputFile = resolve(manifestDir, spec.file);
      let assetFile; // file to copy into assets/
      let info;
      let cutoutReport = null;
      let traced = null;

      if (source.kind === "production") {
        const read = readAsset(inputFile, [...viewPath, "file"]);
        assetFile = inputFile;
        info = read;
      } else if (source.kind === "legacy-chroma") {
        if (!existsSync(inputFile)) fail("INGEST_MISSING_ASSET", [...viewPath, "file"], `chroma sheet does not exist: ${inputFile}`);
        const viewWork = join(workDir, view);
        mkdirSync(viewWork, { recursive: true });
        cutoutReport = runCutout(inputFile, viewWork, source.chroma ?? "auto", viewPath);
        const stem = basename(inputFile, extname(inputFile));
        const cutFile = join(viewWork, `${stem}-cut.png`);
        const read = readAsset(cutFile, [...viewPath, "file"]);
        assetFile = cutFile;
        info = read;
      } else if (source.kind === "vtracer") {
        const read = readAsset(inputFile, [...viewPath, "file"]);
        const outSvg = join(workDir, `${view}.svg`);
        const svgText = runTrace(inputFile, outSvg, traceParams, viewPath);
        traced = checkTracedSvg(svgText, read, viewPath);
        assetFile = outSvg;
        info = traced;
      }

      // Figure display box: fit the asset into DISPLAY_W x DISPLAY_H, centred.
      const scale = Math.min(1, DISPLAY_H / info.height, DISPLAY_W / info.width);
      const boxW = Math.max(1, Math.round(info.width * scale));
      const boxH = Math.max(1, Math.round(info.height * scale));
      const box = { x: Math.round((width - boxW) / 2), y: Math.round((height - boxH) / 2), w: boxW, h: boxH };

      if (view === "front") {
        frontBox = box;
        if (source.kind === "production") {
          if (!spec.neck || !spec.sockets) {
            fail("INGEST_UNMEASURED_SOCKET", ["views", "front", spec.neck ? "sockets" : "neck"],
              "front view has no measured neck/sockets in the manifest; ingest will not invent a measurement");
          }
          frontMeasurements = { neck: spec.neck, sockets: spec.sockets, source: "manifest" };
        } else if (source.kind === "legacy-chroma") {
          const fig = cutoutReport.figures[0];
          if (fig.neck_y === null || fig.neck_y === undefined) {
            fail("INGEST_UNMEASURED_SOCKET", ["views", "front", "neck"],
              "cutout.py found no neck split (neck_y is null); no measurement is invented");
          }
          if (!fig.sockets) {
            fail("INGEST_UNMEASURED_SOCKET", ["views", "front", "sockets"],
              "cutout.py measured no shoulder sockets (sockets is null); no measurement is invented");
          }
          const bb = fig.bbox;
          frontMeasurements = {
            neck: { x: (bb.x + bb.w / 2 - bb.x) / bb.w, y: (fig.neck_y - bb.y) / bb.h },
            sockets: {
              left: { x: (fig.sockets.left.x - bb.x) / bb.w, y: (fig.sockets.left.y - bb.y) / bb.h },
              right: { x: (fig.sockets.right.x - bb.x) / bb.w, y: (fig.sockets.right.y - bb.y) / bb.h },
            },
            source: "cutout",
            cutout: { neck_y: fig.neck_y, sockets_px: fig.sockets, bbox: bb, chroma: cutoutReport.chroma },
            headFile: cutoutReport.head_file ? join(dirname(assetFile), cutoutReport.head_file) : null,
            bodyFile: cutoutReport.body_file ? join(dirname(assetFile), cutoutReport.body_file) : null,
          };
        } else {
          // vtracer: a trace carries no rig measurement; the author must supply it.
          if (!spec.neck || !spec.sockets) {
            fail("INGEST_UNMEASURED_SOCKET", ["views", "front", spec.neck ? "sockets" : "neck"],
              "traced front view has no measured neck/sockets in the manifest; a trace cannot measure them");
          }
          frontMeasurements = { neck: spec.neck, sockets: spec.sockets, source: "manifest", trace: { paths: traced.paths, params: traceParams } };
        }
      }

      // Legacy head/body split replaces the whole-figure front asset:
      // the split sprites are the assets, so no duplicate body-front slot.
      const splitFront = view === "front" && source.kind === "legacy-chroma" && frontMeasurements.headFile && frontMeasurements.bodyFile;
      if (!splitFront) {
        const ext = info.kind === "svg" ? ".svg" : ".png";
        const slot = `body-${view}`;
        const outName = `${view}${ext}`;
        copyFileSync(assetFile, join(assetsDir, outName));
        const assetBytes = readFileSync(join(assetsDir, outName));
        assets.push({ slot, view, uri: `assets/${outName}`, sha256: sha256(assetBytes), kind: info.kind, width: info.width, height: info.height, alpha: info.alpha ?? null, ...(traced ? { trace: { paths: traced.paths, params: traceParams } } : {}) });
        nodes.push({
          id: `${character.id}-${view}`, type: "image", parent: null, z: 1, box,
          transform: { anchorX: pivot.x * boxW, anchorY: pivot.y * boxH },
          props: { src: `assets/${outName}`, fit: "contain" },
        });
      }

      // Legacy head/body split: extra nodes + assets for the front view.
      if (splitFront) {
        for (const [part, file] of [["head", frontMeasurements.headFile], ["body", frontMeasurements.bodyFile]]) {
          const read = readAsset(file, [...viewPath, "file"]);
          const outName2 = `front-${part}.png`;
          copyFileSync(file, join(assetsDir, outName2));
          assets.push({ slot: `${part}-front`, view: "front", uri: `assets/${outName2}`, sha256: sha256(readFileSync(join(assetsDir, outName2))), kind: "png", width: read.width, height: read.height, alpha: read.alpha });
        }
        // Head/body sprites are full-canvas, so they share the figure box.
        nodes.push(
          { id: `${character.id}-head-front`, type: "image", parent: null, z: 2, box, props: { src: "assets/front-head.png", fit: "contain" } },
          { id: `${character.id}-body-front`, type: "image", parent: null, z: 1, box, props: { src: "assets/front-body.png", fit: "contain" } },
        );
      }
    }

    // ---- rig (hme.rig/1.0): parts + joints from the front measurements ----
    const px = (n) => ({ x: Math.round(frontBox.x + n.x * frontBox.w), y: Math.round(frontBox.y + n.y * frontBox.h) });
    const neckPx = px(frontMeasurements.neck);
    const sockLPx = px(frontMeasurements.sockets.left);
    const sockRPx = px(frontMeasurements.sockets.right);
    const split = source.kind === "legacy-chroma" && frontMeasurements.headFile;
    const parts = split
      ? [
          { id: "head", kind: "head", node: `${character.id}-head-front` },
          { id: "body", kind: "body", node: `${character.id}-body-front` },
        ]
      : [{ id: "figure", kind: "body", node: `${character.id}-front` }];
    const joints = split
      ? [
          { id: "neck", part: "head", pivot: neckPx, mode: "rotate", parent: null },
          { id: "shoulder-left", part: "body", pivot: sockLPx, mode: "rotate", parent: null },
          { id: "shoulder-right", part: "body", pivot: sockRPx, mode: "rotate", parent: null },
        ]
      : [
          { id: "neck", part: "figure", pivot: neckPx, mode: "rotate", parent: null },
          { id: "shoulder-left", part: "figure", pivot: sockLPx, mode: "rotate", parent: null },
          { id: "shoulder-right", part: "figure", pivot: sockRPx, mode: "rotate", parent: null },
        ];
    const rig = {
      schema: "hme.rig/1.0",
      meta: { id: `${character.id}-rig`, fps, duration },
      character: { id: character.id, name: character.name },
      parts,
      joints,
      poses: [{ id: "neutral", states: parts.map((p) => ({ part: p.id, scale: 1 })) }],
    };

    // ---- scene (hme.scene/1.0): one image node per view (+ head/body split) ----
    const scene = {
      schema: "hme.scene/1.0",
      meta: { id: sceneId, fps, width, height, duration, seed: sceneMeta.seed ?? 1, register: "dark" },
      fonts: [],
      palette: { ground: "#101820", ink: "#f4f1ea" },
      nodes,
      timeline: [],
      events: [],
    };

    const rigErrors = validateRig(rig).errors;
    if (rigErrors.length) fail("INGEST_OUTPUT_INVALID", rigErrors[0].path, `emitted rig failed validation: ${rigErrors[0].code} ${rigErrors[0].message}`);
    const sceneErrors = validateScene(scene).errors;
    if (sceneErrors.length) fail("INGEST_OUTPUT_INVALID", sceneErrors[0].path, `emitted scene failed validation: ${sceneErrors[0].code} ${sceneErrors[0].message}`);

    // ---- manifest + deterministic hash (registry pattern) ----
    const sortedAssets = [...assets].sort((a, b) => a.slot.localeCompare(b.slot));
    const manifestHash = hashOf(sortedAssets.map((a) => ({ slot: a.slot, uri: a.uri, sha256: a.sha256, kind: a.kind })));
    const measurementsOut = {
      neck: frontMeasurements.neck,
      sockets: frontMeasurements.sockets,
      source: frontMeasurements.source,
      ...(frontMeasurements.cutout ? { cutout: frontMeasurements.cutout } : {}),
      eyes: null,
      eyesReason: frontMeasurements.source === "cutout"
        ? "alpha alone cannot tell an eye from a dark patch (cutout.py)"
        : "no eye detector in ingest; eyes are not measured",
      skinRgb: null,
      skinRgbReason: frontMeasurements.source === "cutout" ? "no skin detector in this tool (cutout.py)" : "no skin detector in ingest",
    };
    const report = {
      schema: INGEST_VERSION,
      character: { id: character.id, name: character.name, version: character.version },
      source: source.kind === "vtracer"
        ? { kind: "vtracer", trace: traceParams }
        : source.kind === "legacy-chroma"
          ? { kind: "legacy-chroma", chroma: source.chroma ?? "auto" }
          : { kind: "production" },
      assets: sortedAssets,
      manifestHash,
      measurements: measurementsOut,
      rig: "rig.json",
      scene: "scene.json",
    };
    const outputHash = hashOf({ rig, scene, assets: sortedAssets, measurements: measurementsOut });
    report.outputHash = outputHash;

    writeFileSync(join(outDir, "rig.json"), `${JSON.stringify(rig, null, 2)}\n`, "utf8");
    writeFileSync(join(outDir, "scene.json"), `${JSON.stringify(scene, null, 2)}\n`, "utf8");
    writeFileSync(join(outDir, "manifest.json"), `${JSON.stringify(report, null, 2)}\n`, "utf8");
    return { rig, scene, report, outputHash };
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
}
