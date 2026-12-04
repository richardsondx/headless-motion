// Scene -> page.html. Differences from the HyperFrames composition way:
// 1. HyperFrames composes with data-* attributes and window.__timelines and
//    renders through its CLI. This adapter drives every frame from the
//    evaluator (sampleScene) through window.__hme.seek(f), so the same
//    scene and profile give the same bytes, and a test can compare the DOM
//    state with the evaluator frame by frame.
// 2. GSAP is inlined from local node_modules, never from a CDN.
// 3. Fonts and images are embedded as data: URIs. No network at render.
// 4. No Studio, preview, or publish step. Output is page.html + MP4.
import { readFileSync, existsSync } from "node:fs";
import { resolve, dirname, extname } from "node:path";
import { fileURLToPath } from "node:url";
import { validateScene, loadScene } from "../scene/validate.mjs";
import { resolveCharacterNodes, loadCharactersForScene, CharacterLoaderError } from "./character-loader.mjs";
import { faceChannelScriptTag } from "./face-channel.mjs";
import { FACE_CHANNEL_SCHEMA } from "./face-channel.mjs"; // U3 R17: #82 merged into #57
import { validatePartsGate } from "../effort/cu.mjs";
import { computeMapState } from "../map/compile.mjs";
import { cameraMatrix } from "../map/project.mjs";
import { STYLE_RULES, resolveStrokeStyle, buildStyleDefsSvg } from "../drawing.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "..", "..");
const MIME = { ".ttf": "font/ttf", ".otf": "font/otf", ".woff": "font/woff", ".woff2": "font/woff2", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".svg": "image/svg+xml" };

function esc(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** Resolve a scene-relative local path against the scene file's directory. */
export function resolveAsset(sceneDir, src) {
  if (/^https?:\/\//.test(src)) return { url: src, external: true };
  const p = resolve(sceneDir, src);
  return { path: p, url: null, external: false };
}

function dataUri(path) {
  return `data:${MIME[extname(path).toLowerCase()] || "application/octet-stream"};base64,${readFileSync(path).toString("base64")}`;
}

/** PNG pixel size from the IHDR chunk, or null when not a PNG. Width sits at offset 16, height at 20, both big-endian. */
export function pngSize(path) {
  const buf = readFileSync(path);
  if (buf.length < 24 || buf[0] !== 0x89 || buf[1] !== 0x50 || buf[2] !== 0x4e || buf[3] !== 0x47) return null;
  return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
}

/** Inline the evaluator bundle: easing + evaluate, with the import removed. */
function evaluatorBundle() {
  const easing = readFileSync(resolve(ROOT, "src/scene/easing.mjs"), "utf8");
  const evaluate = readFileSync(resolve(ROOT, "src/scene/evaluate.mjs"), "utf8").replace(
    /import \{ ease \} from "\.\/easing\.mjs";\n/,
    "",
  );
  return easing + "\n" + evaluate;
}

function resolvePalette(v, palette) {
  if (typeof v !== 'string' || v.startsWith('#')) return v;
  const e = palette[v];
  return e ? (typeof e === 'string' ? e : e.color) : v;
}

/** Format a number without float noise: 33.300000000000004 -> "33.3". */
function fmtNum(n) {
  return String(Number(Number(n).toFixed(4)));
}

function hexToRgba(hex, alpha) {
  const m = /^#([0-9a-fA-F]{6})$/.exec(hex || "");
  if (!m) return hex;
  const v = parseInt(m[1], 16);
  return `rgba(${(v >> 16) & 255}, ${(v >> 8) & 255}, ${v & 255}, ${alpha})`;
}

/**
 * Compile a points list to SVG path data. The first point is M. Each
 * later point draws the segment that arrives at it: line is L, cubic is
 * C with the previous point's out-handle and this point's in-handle,
 * smooth is S with this point's in-handle. A null handle reads as its
 * own anchor. closed appends Z. Numbers go through fmtNum. No
 * Math.random, no Date, no locale: the same list gives the same d.
 */
export function pointsToD(points, closed) {
  if (!Array.isArray(points) || points.length === 0) return "";
  const pt = (p) => `${fmtNum(p[0])} ${fmtNum(p[1])}`;
  const parts = [`M ${pt(points[0].anchor)}`];
  for (let i = 1; i < points.length; i++) {
    const prev = points[i - 1];
    const cur = points[i];
    const anchor = pt(cur.anchor);
    if (cur.command === "cubic") {
      parts.push(`C ${pt(prev.out || prev.anchor)} ${pt(cur.in || cur.anchor)} ${anchor}`);
    } else if (cur.command === "smooth") {
      parts.push(`S ${pt(cur.in || cur.anchor)} ${anchor}`);
    } else {
      parts.push(`L ${anchor}`);
    }
  }
  if (closed) parts.push("Z");
  return parts.join(" ");
}

/** A gradient stop as a CSS color: hex as-is at alpha 1, rgba() otherwise. */
function stopCss(stop, palette) {
  const color = resolvePalette(stop.color, palette);
  const alpha = stop.alpha ?? 1;
  return alpha === 1 ? color : hexToRgba(color, alpha);
}

/**
 * CSS background for a gradient fill, or null when fill is not a gradient.
 * Linear: angle in degrees, CSS convention (0 = to top, 90 = to right).
 * Radial: ellipse of radii r*w, r*h px centred at (cx, cy) — the px form
 * of the SVG objectBoundingBox radial (r is a fraction of the box, so the
 * SVG circle in unit space is an ellipse rx=r*w, ry=r*h on a non-square
 * box). Chromium 1248 drops `circle <percentage>` (computed
 * backgroundImage is `none`), so the size must be in px. Verified
 * empirically in Chromium 1248 (radial-probe): the ellipse form matches
 * the SVG radialGradient to max channel diff 1 on square, wide (400x200)
 * and tall (200x400) boxes; `circle r*sqrt(w^2+h^2)/sqrt(2)` differs by
 * up to 63 on non-square boxes. On a square box the ellipse reduces to
 * `circle r*w px` (224px for r=0.7, 320px). Absent / flat fills return
 * null, so flat nodes keep today's output. `box` is the node box {w, h}.
 */
function gradientCss(grad, palette, box) {
  if (!grad || typeof grad !== "object") return null;
  const stops = (grad.stops || []).map((s) => `${stopCss(s, palette)} ${fmtNum(s.at * 100)}%`).join(", ");
  if (grad.type === "linear") return `linear-gradient(${grad.angle}deg, ${stops})`;
  if (grad.type === "radial") {
    const cx = fmtNum(grad.cx * 100);
    const cy = fmtNum(grad.cy * 100);
    const w = box && box.w > 0 ? box.w : 0;
    const h = box && box.h > 0 ? box.h : 0;
    if (w && h) return `radial-gradient(ellipse ${fmtNum(grad.r * w)}px ${fmtNum(grad.r * h)}px at ${cx}% ${cy}%, ${stops})`;
    return `radial-gradient(circle at ${cx}% ${cy}%, ${stops})`;
  }
  return null;
}

/**
 * CSS filter for a shape node's glow and/or soft. "" when neither, so flat
 * nodes get no filter property at all. Glow is a drop-shadow halo (radius
 * px, colour at intensity alpha); soft blurs the shape itself.
 */
function shapeFilterCss(p, palette) {
  const parts = [];
  if (p.glow) parts.push(`drop-shadow(0 0 ${p.glow.radius}px ${hexToRgba(resolvePalette(p.glow.color, palette), p.glow.intensity)})`);
  if (p.soft) parts.push(`blur(${p.soft.radius}px)`);
  return parts.join(" ");
}

/**
 * CSS filter for an image node's filter. "" when none, so unfiltered
 * images keep today's output byte-identical. Grayscale first, then
 * blur, the same order the shape builder uses (drop-shadow then blur).
 */
function imageFilterCss(p) {
  const f = p.filter;
  if (!f) return "";
  const parts = [];
  if (f.grayscale !== undefined) parts.push(`grayscale(${fmtNum(f.grayscale)})`);
  if (f.blur !== undefined) parts.push(`blur(${fmtNum(f.blur)}px)`);
  return parts.join(" ");
}

/**
 * SVG <filter> for a shape node's glow and/or soft. "" when neither.
 * stdDeviation is the radius in px (the CSS blur()/drop-shadow() mapping:
 * the blur radius is the Gaussian stdDeviation). The filter region is
 * expanded so a halo/blur is not clipped at the shape box. With both,
 * the shape is blurred first, then the halo is drawn from the blurred
 * shape (feDropShadow composites its input over its shadow).
 */
function shapeSvgFilter(node, palette) {
  const p = node.props;
  if (!p.glow && !p.soft) return "";
  const id = esc(node.id);
  const ops = [];
  if (p.soft) ops.push(`<feGaussianBlur in="SourceGraphic" stdDeviation="${p.soft.radius}" result="soft"/>`);
  if (p.glow) {
    const color = resolvePalette(p.glow.color, palette);
    const src = p.soft ? "soft" : "SourceGraphic";
    ops.push(`<feDropShadow in="${src}" dx="0" dy="0" stdDeviation="${p.glow.radius}" flood-color="${esc(color)}" flood-opacity="${p.glow.intensity}"/>`);
  }
  return `<filter id="fx-${id}" x="-100%" y="-100%" width="300%" height="300%">${ops.join("")}</filter>`;
}

/**
 * SVG <defs> for one shape node's gradient fill and glow/soft filter.
 * "" when the node has neither, so flat path nodes keep today's output.
 * Linear angles use the CSS convention (0 = to top, 90 = to right),
 * converted to objectBoundingBox x1/y1/x2/y2; radial uses cx/cy/r as
 * objectBoundingBox fractions, as validated by the schema.
 */
function shapeSvgDefs(node, palette) {
  const p = node.props;
  const parts = [];
  if (p.fill && typeof p.fill === "object") {
    const g = p.fill;
    const stops = (g.stops || []).map((s) => {
      const color = resolvePalette(s.color, palette);
      return `<stop offset="${fmtNum(s.at * 100)}%" stop-color="${esc(color)}" stop-opacity="${s.alpha ?? 1}"/>`;
    }).join("");
    if (g.type === "linear") {
      const rad = (g.angle * Math.PI) / 180;
      const dx = Math.sin(rad);
      const dy = -Math.cos(rad);
      parts.push(`<linearGradient id="grad-${esc(node.id)}" x1="${fmtNum(0.5 - dx / 2)}" y1="${fmtNum(0.5 - dy / 2)}" x2="${fmtNum(0.5 + dx / 2)}" y2="${fmtNum(0.5 + dy / 2)}">${stops}</linearGradient>`);
    } else if (g.type === "radial") {
      parts.push(`<radialGradient id="grad-${esc(node.id)}" cx="${fmtNum(g.cx)}" cy="${fmtNum(g.cy)}" r="${fmtNum(g.r)}">${stops}</radialGradient>`);
    }
  }
  const filter = shapeSvgFilter(node, palette);
  if (filter) parts.push(filter);
  return parts.length ? `<defs>${parts.join("")}</defs>` : "";
}

/**
 * Polygon `d` is "x,y x,y ..." points per the schema, but an SVG <path>
 * needs M/L/Z commands; the raw points string draws nothing (the browser
 * reports "Expected moveto path command"). Convert at compile time.
 * A string that does not parse as points passes through unchanged, so
 * malformed input fails exactly as before.
 */
function polygonToPath(d) {
  const pts = String(d || "").trim().split(/\s+/).filter(Boolean);
  if (pts.length < 2) return d;
  const ok = pts.every((pt) => /^-?\d+(?:\.\d+)?,-?\d+(?:\.\d+)?$/.test(pt));
  if (!ok) return d;
  return `M ${pts[0]} L ${pts.slice(1).join(" L ")} Z`;
}

/** Inline a pure module the way the evaluator bundle does: read it as text, strip import lines. */
function stripImports(file) {
  return readFileSync(resolve(ROOT, file), "utf8").split("\n").filter((l) => !l.startsWith("import ")).join("\n");
}

/** Drawing style for one node: its own props.style wins, else the scene style, else none. */
function styleIdForNode(node, scene) {
  return (node.props && node.props.style) || scene.style || null;
}

/**
 * Paper grain overlay for a styled scene, as a stage child. The
 * turbulence seed is fixed at 7, so the grain is deterministic. The
 * div opacity is the style's paperGrain, so the grain strength follows
 * the style. Unstyled scenes get no div at all.
 */
function grainOverlayHtml(styleId) {
  const rule = STYLE_RULES[styleId];
  if (!rule) return "";
  return `<div style="position:absolute;left:0;top:0;width:1920px;height:1080px;z-index:9999;pointer-events:none;opacity:${rule.paperGrain}"><svg width="1920" height="1080" viewBox="0 0 1920 1080"><filter id="hm-grain-filter"><feTurbulence type="fractalNoise" baseFrequency="0.8" numOctaves="2" seed="7" stitchTiles="stitch"/><feColorMatrix type="saturate" values="0"/></filter><rect width="1920" height="1080" filter="url(#hm-grain-filter)"/></svg></div>`;
}

/**
 * Text stroke and shadow CSS for a text node (GAP-08). "" when the
 * node has neither, so plain text compiles exactly as before. The
 * stroke paints the outline and paint-order keeps the fill on top of
 * the stroke's inner half.
 */
function textStrokeCss(p, palette) {
  if (!p.stroke) return "";
  return `;-webkit-text-stroke:${p.stroke.width}px ${resolvePalette(p.stroke.color, palette)};paint-order:stroke fill`;
}

function textShadowCss(p, palette) {
  if (!p.shadow) return "";
  const sh = p.shadow;
  return `;text-shadow:${sh.offsetX ?? 0}px ${sh.offsetY ?? 2}px ${sh.blur ?? 4}px ${resolvePalette(sh.color, palette)}`;
}

function nodeHtml(node, sceneDir, palette, scene) {
  const b = node.box || { x: 0, y: 0, w: 0, h: 0 };
  const base = `data-node="${esc(node.id)}"`;
  if (node.type === "text") {
    const f = node.props.font;
    const color = node.props.color;
    return `<div ${base} style="position:absolute;left:${b.x}px;top:${b.y}px;width:${b.w}px;height:${b.h}px;z-index:${node.z};font-family:'${esc(f.family)}';font-weight:${f.weight};font-size:${f.size}px;letter-spacing:${f.letterSpacing ?? 0}px;line-height:${f.lineHeight ?? 1.2};color:${esc(resolvePalette(color, palette))};text-align:${node.props.align || "left"};font-kerning:normal;text-rendering:geometricPrecision;white-space:pre-wrap${textStrokeCss(node.props, palette)}${textShadowCss(node.props, palette)}">${esc(node.props.text)}</div>`;
  }
  if (node.type === "shape") {
    const p = node.props;
    // A points list wins over d when present. d stays as the fallback
    // for traced scenes. Compile here so every path kind shares it.
    const pointsD = p.points ? pointsToD(p.points, p.closed) : null;
    if (p.kind === "rect" || p.kind === "ellipse") {
      const radius = p.kind === "ellipse" ? "50%" : (p.radius ?? 0) + "px";
      // Gradient / glow / soft are appended only when present; with none
      // of them this string is byte-identical to the pre-change output.
      const extra = [];
      const bg = gradientCss(p.fill, palette, b);
      if (bg) extra.push(`background:${bg}`);
      // U1 drawing: a style adds an outline border and a bloom halo.
      // No style means neither, so the output is unchanged.
      const styleId = styleIdForNode(node, scene);
      const filters = [];
      if (styleId) {
        const rule = STYLE_RULES[styleId];
        const fillHex = typeof p.fill === "string" ? resolvePalette(p.fill, palette) : "#000000";
        const ss = resolveStrokeStyle({ fill: fillHex, stroke: p.stroke ? resolvePalette(p.stroke.color, palette) : undefined, strokeWidth: p.stroke ? p.stroke.width : undefined }, styleId);
        if (ss.strokeWidth > 0) extra.push(`border:${ss.strokeWidth}px solid ${ss.stroke}`);
        if (rule.bloomRadius > 0) filters.push(`drop-shadow(0 0 ${rule.bloomRadius}px ${fillHex})`);
      }
      const filter = shapeFilterCss(p, palette);
      if (filter) filters.push(filter);
      if (filters.length) extra.push(`filter:${filters.join(" ")}`);
      const tail = extra.length ? `;${extra.join(";")}` : "";
      return `<div ${base} style="position:absolute;left:${b.x}px;top:${b.y}px;width:${b.w}px;height:${b.h}px;z-index:${node.z};border-radius:${radius}${tail}"></div>`;
    }
    // Polygon d is "x,y x,y ..." points (schema); SVG path data needs
    // M/L/Z, so convert at compile time. Path kind keeps its raw d.
    const d = p.kind === "polygon" ? polygonToPath(p.d || "") : p.d || "";
    // Gradient defs / filter refs are added only when present; with none
    // of them this string is byte-identical to the pre-change output.
    const defs = shapeSvgDefs(node, palette);
    const fillAttr = p.fill && typeof p.fill === "object" && (p.fill.type === "linear" || p.fill.type === "radial") ? ` fill="url(#grad-${esc(node.id)})"` : "";
    // U1 drawing: a style adds an outline stroke and a boil or bloom
    // filter. Filter ids are namespaced per node, so two styled nodes
    // never share one filter. A glow/soft filter keeps its own fx
    // filter; the style filter is skipped there, never stacked.
    // No style means no stroke and no filter, as before.
    let styleDefs = "";
    let strokeAttr = "";
    let styleFilterAttr = "";
    const styleId = styleIdForNode(node, scene);
    if (styleId) {
      const rule = STYLE_RULES[styleId];
      const fillHex = typeof p.fill === "string" ? resolvePalette(p.fill, palette) : p.fill && p.fill.stops && p.fill.stops[0] ? resolvePalette(p.fill.stops[0].color, palette) : "#000000";
      const ss = resolveStrokeStyle({ fill: fillHex, stroke: p.stroke ? resolvePalette(p.stroke.color, palette) : undefined, strokeWidth: p.stroke ? p.stroke.width : undefined }, styleId);
      strokeAttr = ` stroke="${esc(ss.stroke)}" stroke-width="${ss.strokeWidth}"`;
      styleDefs = `<defs>${buildStyleDefsSvg(styleId, 0).replaceAll('id="hm-boil"', `id="hm-boil-${esc(node.id)}"`).replaceAll('id="hm-bloom"', `id="hm-bloom-${esc(node.id)}"`)}</defs>`;
      if (rule.bloomRadius > 0) styleFilterAttr = ` filter="url(#hm-bloom-${esc(node.id)})"`;
      else if (rule.wobbleScale > 0) styleFilterAttr = ` filter="url(#hm-boil-${esc(node.id)})"`;
    }
    const filterAttr = p.glow || p.soft ? ` filter="url(#fx-${esc(node.id)})"` : styleFilterAttr;
    return `<div ${base} style="position:absolute;left:${b.x}px;top:${b.y}px;width:${b.w}px;height:${b.h}px;z-index:${node.z}"><svg width="${b.w}" height="${b.h}" viewBox="0 0 ${b.w} ${b.h}" style="overflow:visible">${defs}${styleDefs}<path d="${esc(pointsD ?? d)}" stroke-linejoin="round" stroke-linecap="round"${fillAttr}${filterAttr}${strokeAttr} /></svg></div>`;
  }
  // LUT palette node: no pixels of its own. The evaluator remaps the
  // target nodes per frame and the runtime paints those sampled
  // colours, so this node only needs a zero-size anchor div for the
  // runtime to find. Its box is 0x0 by schema use, never drawn.
  if (node.type === "palette") {
    return `<div ${base} style="position:absolute;left:0;top:0;width:0;height:0;z-index:${node.z}"></div>`;
  }
  // Stack node: a canvas the runtime draws the slices on, one per
  // frame, plus the sheet as a hidden img holding the embedded data
  // URI. The canvas is the node box, so the stack draws in scene px.
  if (node.type === "stack") {
    const a = resolveAsset(sceneDir, node.props.src);
    const src = a.external ? a.url : a.path && existsSync(a.path) ? dataUri(a.path) : node.props.src;
    return `<div ${base} style="position:absolute;left:${b.x}px;top:${b.y}px;width:${b.w}px;height:${b.h}px;z-index:${node.z}"><canvas width="${b.w}" height="${b.h}" style="width:100%;height:100%;display:block;image-rendering:pixelated"></canvas><img data-stack-sheet src="${esc(src)}" style="display:none" /></div>`;
  }
  if (node.type === "image") {
    const a = resolveAsset(sceneDir, node.props.src);
    const src = a.external ? a.url : a.path && existsSync(a.path) ? dataUri(a.path) : node.props.src;
    const filter = imageFilterCss(node.props);
    const filterAttr = filter ? `;filter:${filter}` : "";
    return `<div ${base} style="position:absolute;left:${b.x}px;top:${b.y}px;width:${b.w}px;height:${b.h}px;z-index:${node.z}"><img src="${esc(src)}" style="width:100%;height:100%;object-fit:${node.props.fit || "cover"};display:block${filterAttr}" /></div>`;
  }
  // map and chart nodes: their module runtimes fill this div per frame.
  if (node.type === "map") {
    return `<div ${base} style="position:absolute;left:${b.x}px;top:${b.y}px;width:${b.w}px;height:${b.h}px;z-index:${node.z}"><svg width="${b.w}" height="${b.h}" viewBox="0 0 ${b.w} ${b.h}"></svg><div class="map-labels" style="position:absolute;inset:0;overflow:visible"></div></div>`;
  }
  if (node.type === "chart") {
    return `<div ${base} style="position:absolute;left:${b.x}px;top:${b.y}px;width:${b.w}px;height:${b.h}px;z-index:${node.z};color:#14213d"></div>`;
  }
  // Particle nodes: their module runtime fills this SVG per frame. The
  // SVG covers the whole 1920x1080 stage (the stage is that size in the
  // compiled page) and is shifted back by the node box, so particle x/y,
  // which are scene px, land in the right place whatever the box is.
  if (node.type === "particle") {
    return `<div ${base} style="position:absolute;left:${b.x}px;top:${b.y}px;width:${b.w}px;height:${b.h}px;z-index:${node.z}"><svg width="1920" height="1080" viewBox="0 0 1920 1080" style="position:absolute;left:${-b.x}px;top:${-b.y}px;overflow:visible"></svg></div>`;
  }
  return `<div ${base}></div>`;
}

/**
 * @param {object} scene validated scene
 * @param {string} sceneDir directory the scene file lives in, for asset paths
 * @param {object} [opts] optional character loading: {bundle} (a P0
 *   resolved bundle, hme.bundle/1.0 — its scene is matched by
 *   opts.sceneId or scene.meta.id) or {characters, cast, registry}
 *   (character objects + episode-cast entries for this scene). With
 *   neither, the scene compiles exactly as before: no loader runs.
 *   With either, the loader replaces each bound node's rig.L1/L2
 *   from its character before anything else compiles, and a scene
 *   rig that disagrees is overridden from the character and recorded
 *   in the loader report (never silently mixed, never a render
 *   failure). The loader report is returned as `characters` and
 *   embedded as window.__hmeCharacters.
 * @returns {{html:string, errors:{code:string,path:string,message:string}[], characters:object|null}}
 */
export function compileScene(scene, sceneDir, opts = {}) {
  const errors = [];
  // Gap 1 character loader: resolve character topology into the scene
  // nodes first, so the compiled page (window.__hmeScene) carries the
  // character's bone lengths and the in-page rig IK reads them. The
  // reassignment below is the only change to the rest of compile: it
  // works on the resolved scene exactly as it worked on the input.
  let characterReport = null;
  if (opts.bundle || opts.characters) {
    try {
      const loaded = opts.bundle
        ? loadCharactersForScene(opts.bundle, opts.sceneId, scene)
        : resolveCharacterNodes(scene, { characters: opts.characters, cast: opts.cast, registry: opts.registry });
      scene = loaded.scene;
      characterReport = loaded.report;
    } catch (e) {
      if (e instanceof CharacterLoaderError) return { html: "", errors: [{ code: e.code, path: e.path, message: e.message }], characters: null };
      throw e;
    }
  }
  for (const font of scene.fonts) {
    const a = resolveAsset(sceneDir, font.src);
    if (!a.external && !existsSync(a.path)) {
      errors.push({ code: "FONT_MISSING", path: `/fonts/${font.family}`, message: `font file not found: ${font.src}` });
    }
  }
  for (const node of scene.nodes) {
    if (node.type !== "image") continue;
    const a = resolveAsset(sceneDir, node.props.src);
    if (!a.external && !existsSync(a.path)) {
      errors.push({ code: "ASSET_MISSING", path: `/nodes/${node.id}/props/src`, message: `image file not found: ${node.props.src}` });
    }
  }
  // Stack nodes: the sheet must exist and its pixel size must match
  // the slice grid, sliceCount times sliceW wide and sliceH tall, or
  // slice i would read the wrong pixels. A non-PNG sheet cannot be
  // sized from its IHDR and fails the same way.
  for (const node of scene.nodes) {
    if (node.type !== "stack") continue;
    const a = resolveAsset(sceneDir, node.props.src);
    if (a.external || !existsSync(a.path)) {
      errors.push({ code: "ASSET_MISSING", path: `/nodes/${node.id}/props/src`, message: `slice sheet not found: ${node.props.src}` });
      continue;
    }
    const size = pngSize(a.path);
    const wantW = node.props.sliceCount * node.props.sliceW;
    const wantH = node.props.sliceH;
    if (!size || size.w !== wantW || size.h !== wantH) {
      errors.push({ code: "STACK_SHEET_SIZE", path: `/nodes/${node.id}/props/src`, message: `slice sheet must be ${wantW}x${wantH} for ${node.props.sliceCount} slices of ${node.props.sliceW}x${node.props.sliceH}, got ${size ? `${size.w}x${size.h}` : "not a PNG"}` });
    }
  }
  // Props.src timeline values: embed each one as a data URI in
  // window.__hmeSrcMap, so the runtime can swap between local files
  // per frame. The static src is already embedded in the <img>, so
  // only timeline values go in the map. A missing timeline file is
  // ASSET_MISSING, like a missing static src. No props.src track
  // means no map and no extra script, so other scenes compile as
  // before. External URLs map to themselves.
  let srcMap = null;
  const srcValues = new Set();
  for (const t of scene.timeline || []) {
    if (t.prop !== "props.src") continue;
    for (const k of t.keys || []) if (typeof k.v === "string") srcValues.add(k.v);
  }
  if (srcValues.size) {
    srcMap = {};
    for (const v of srcValues) {
      const a = resolveAsset(sceneDir, v);
      if (a.external) {
        srcMap[v] = v;
      } else if (!existsSync(a.path)) {
        errors.push({ code: "ASSET_MISSING", path: `/timeline/props.src`, message: `image file not found: ${v}` });
      } else {
        srcMap[v] = dataUri(a.path);
      }
    }
  }
  // U1 drawing and physics: bundle the two patch modules the same way
  // the evaluator bundle is built, imports stripped, only when the
  // scene uses them. A scene with no style and no physics compiles
  // exactly as before: no new code is inlined and the HTML is unchanged.
  const needsDrawing = Boolean(scene.style) || scene.nodes.some((n) => n.props && n.props.style);
  const needsPhysics = scene.nodes.some((n) => n.physics);
  let drawingPhysicsBundle = "";
  if (needsDrawing) drawingPhysicsBundle += stripImports("src/drawing.mjs") + "\n";
  if (needsPhysics) drawingPhysicsBundle += stripImports("src/physics.mjs") + "\n";
  // U2 world and rig: bundle the rig IK module plus the adapted world
  // module the same way, imports stripped, only when a scene uses a
  // depth plane or a rig. IK is inlined before world, so world can
  // call solveTwoBone. A scene with neither compiles exactly as before.
  const needsWorld = scene.nodes.some((n) => (n.depth !== undefined && n.depth !== 1) || n.rig);
  let worldBundle = "";
  if (needsWorld) worldBundle = stripImports("src/rig/ik.mjs") + "\n" + stripImports("src/world.mjs") + "\n";
  // Text and chart nodes: bundle the pure modules plus the in-page
  // runtimes. The runtimes run after the renderer runtime, so they can
  // register waiters on window.__hme.
  let textChartBundle = "";
  let textRuntime = "";
  let chartRuntime = "";
  const hasKinetic = scene.nodes.some((n) => n.type === "text" && n.props.kinetic);
  const hasChart = scene.nodes.some((n) => n.type === "chart");
  if (hasKinetic || hasChart) {
    const strip = (file) => readFileSync(resolve(ROOT, file), "utf8").split("\n").filter((l) => !l.startsWith("import ")).join("\n");
    const parts = [];
    if (hasKinetic) parts.push(strip("src/text/kinetic.mjs"));
    if (hasChart) parts.push(strip("src/chart/countup.mjs"), strip("src/chart/barrace.mjs"), strip("src/chart/bar.mjs"));
    textChartBundle = parts.join("\n");
    if (hasKinetic) textRuntime = strip("src/text/runtime.mjs");
    if (hasChart) chartRuntime = strip("src/chart/runtime.mjs");
  }
  // Particle nodes: bundle the pure evaluator (random + particles, imports
  // stripped; fmt comes from the evaluator bundle above) plus the in-page
  // runtime, only when a particle node is present, the same conditional
  // pattern as map and chart. Scenes without particles compile exactly as
  // before: no particle code is inlined and the HTML is unchanged.
  let particleBundle = "";
  let particleRuntime = "";
  const hasParticle = scene.nodes.some((n) => n.type === "particle");
  if (hasParticle) {
    const strip = (file) => readFileSync(resolve(ROOT, file), "utf8").split("\n").filter((l) => !l.startsWith("import ")).join("\n");
    particleBundle = strip("src/scene/random.mjs") + "\n" + strip("src/scene/particles.mjs");
    particleRuntime = strip("src/particle/runtime.mjs");
  }
  // Gap 2 face channel: opts.faceChannel is an hme.face-channel/1.0
  // object (buildFaceChannel). A wrong schema is a compile error, not
  // a silently dropped channel; a missing one compiles exactly as
  // before, with no extra script in the page.
  if (opts.faceChannel !== null && opts.faceChannel !== undefined && opts.faceChannel.schema !== FACE_CHANNEL_SCHEMA) {
    errors.push({ code: "FACE_CHANNEL_SCHEMA", path: "/faceChannel", message: `faceChannel schema must be "${FACE_CHANNEL_SCHEMA}", got ${JSON.stringify(opts.faceChannel.schema)}` });
  }
  if (errors.length) return { html: "", errors, characters: characterReport };

  const fontCss = scene.fonts
    .map((font) => {
      const a = resolveAsset(sceneDir, font.src);
      const url = a.external ? a.url : dataUri(a.path);
      return `@font-face{font-family:'${font.family}';font-weight:${font.weight};src:url(${url}) format('truetype');}`;
    })
    .join("\n");
  // Map nodes: embed the included Natural Earth geometry (countries by
  // default, or the file named in props.geometry.countries, e.g. the US
  // states file), tokens, and the map bundle so the in-page runtime can
  // draw the map per frame. Missing file is NE_MISSING.
  let mapData = null;
  let mapBundle = "";
  const mapNodes = scene.nodes.filter((n) => n.type === "map");
  if (mapNodes.length) {
    const geoRel = (mapNodes[0].props.geometry && mapNodes[0].props.geometry.countries) || "assets/natural-earth/ne_10m_admin_0_countries.geojson";
    const geoKey = (mapNodes[0].props.geometry && mapNodes[0].props.geometry.key) || "ISO_A3";
    const geoPath = resolve(ROOT, geoRel);
    if (!existsSync(geoPath)) {
      errors.push({ code: "NE_MISSING", path: "/nodes/map/props/geometry", message: `Natural Earth file not found: ${geoRel}` });
    } else {
      const geo = JSON.parse(readFileSync(geoPath, "utf8"));
      const include = [...new Set(mapNodes.flatMap((n) => n.props.geometry.include || []))];
      const features = geo.features.filter((f) => include.includes(f.properties[geoKey]));
      const missing = include.filter((iso) => !features.some((f) => f.properties[geoKey] === iso));
      if (missing.length) errors.push({ code: "NE_MISSING", path: "/nodes/map/props/geometry", message: `countries not in file: ${missing.join(",")}` });
      const tokens = JSON.parse(readFileSync(resolve(ROOT, "src", "map", "tokens.json"), "utf8"));
      mapData = { geo: { type: "FeatureCollection", features }, props: mapNodes[0].props, tokens, fps: scene.meta.fps, events: scene.events };
      // Layer cache reference: the widest camera (min zoom) across all
      // frames. Country paths are drawn once at this camera and mapped per
      // frame with cameraMatrix (exact: the projection is affine). The
      // cache is off when HME_MAP_CACHE=0 or when any frame's matrix is
      // singular (e.g. pitch 90 collapses a dimension).
      let refCam = null;
      let mapCache = false;
      if (process.env.HME_MAP_CACHE !== "0") {
        const cams = [];
        for (let f = 0; f < scene.meta.duration; f++) {
          cams.push(computeMapState(mapNodes[0].props, f, scene.meta.fps, tokens, features, scene.events).camera);
        }
        refCam = cams.reduce((best, c) => (c.zoom < best.zoom ? c : best), cams[0]);
        mapCache = cams.every((c) => cameraMatrix(refCam, c) !== null);
        if (!mapCache) refCam = null;
      }
      mapData.refCam = refCam;
      mapData.mapCache = mapCache;
      const strip = (file) => readFileSync(resolve(ROOT, file), "utf8").split("\n").filter((l) => !l.startsWith("import ")).join("\n");
      mapBundle = strip("src/shared/color.mjs") + "\n" + strip("src/map/project.mjs") + "\n" + strip("src/map/compile.mjs");
    }
  }
  if (errors.length) return { html: "", errors, characters: characterReport };

  const ground = scene.palette.ground;
  const bg = typeof ground === "string" ? ground : ground && ground.color ? ground.color : "#000000";
  const gsap = readFileSync(resolve(ROOT, "node_modules/gsap/dist/gsap.min.js"), "utf8");
  const runtime = readFileSync(resolve(HERE, "runtime.mjs"), "utf8");
  const testHang = process.env.HME_TEST_HANG_WAITER === "1" ? "window.__hmeTestHangWaiter=true;" : "";
  const mapRuntime = mapData ? readFileSync(resolve(HERE, "..", "map", "runtime.mjs"), "utf8") : "";
  const mapScript = mapData ? `<script>window.__hmeMapData=${JSON.stringify(mapData)};</script>` : "";
  const srcScript = srcMap ? `<script>window.__hmeSrcMap=${JSON.stringify(srcMap)};</script>` : "";
  const charScript = characterReport ? `<script>window.__hmeCharacters=${JSON.stringify(characterReport)};</script>` : "";
  // Gap 2: embed the face channel so the compiled page carries the
  // per-frame mouths as window.__hmeFaceChannel. Absent channel means
  // no script tag at all, so the page is byte-identical to before.
  const faceScript = opts.faceChannel ? faceChannelScriptTag(opts.faceChannel) : "";
  const grainStyleId = scene.style || (scene.nodes.find((n) => n.props && n.props.style) || {}).props?.style || null;
  const html = `<!doctype html><html><head><meta charset="utf-8"><style>*{margin:0;padding:0;box-sizing:border-box}html,body{width:1920px;height:1080px;overflow:hidden;background:${bg}}#stage{position:relative;width:1920px;height:1080px;overflow:hidden;background:${bg}}${fontCss}</style></head><body><div id="stage">${scene.nodes.map((n) => nodeHtml(n, sceneDir, scene.palette, scene)).join("")}${grainStyleId ? grainOverlayHtml(grainStyleId) : ""}</div><script>${gsap}</script><script>window.__hmeScene=${JSON.stringify(scene)};${testHang}</script>${mapScript}${srcScript}${charScript}${faceScript}<script type="module">${evaluatorBundle()}\n${mapBundle}\n${drawingPhysicsBundle}${textChartBundle}\n${particleBundle ? particleBundle + "\n" : ""}${worldBundle}${runtime}\n${mapRuntime}\n${textRuntime}\n${chartRuntime}${particleRuntime ? "\n" + particleRuntime : ""}</script></body></html>`;
  return { html, errors, mapCache: mapData ? mapData.mapCache : false, characters: characterReport };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const file = process.argv[2];
  const out = process.argv[3];
  if (!file || !out) {
    console.error("usage: node src/renderer/compile.mjs <scene.json> <page.html>");
    process.exitCode = 2;
  } else {
    const scene = loadScene(file);
    const { errors } = validateScene(scene);
    // CU inflation, Nov 20 2026: effort-budgeted scenes need a parts list.
    const gateErrors = scene.effort ? validatePartsGate(scene, { round: 1 }).errors : [];
    const allErrors = [...errors, ...gateErrors];
    if (allErrors.length) {
      for (const e of allErrors) console.log(`${e.code} ${e.path} ${e.message}`);
      process.exitCode = 1;
    } else {
      const { html, errors: cErr } = compileScene(scene, dirname(resolve(file)));
      if (cErr.length) {
        for (const e of cErr) console.log(`${e.code} ${e.path} ${e.message}`);
        process.exitCode = 2;
      } else {
        const { writeFileRetry, mkdirRetry } = await import("./retry.mjs");
        mkdirRetry(dirname(resolve(out)), { recursive: true });
        writeFileRetry(resolve(out), html);
        console.log(`OK ${scene.meta.id} ${html.length} bytes`);
      }
    }
  }
}

// ---------------------------------------------------------------------
// V5 Hybrid (law 6): true 3-pass silhouette union compiler.
// Appended 2026-11-19, U3. compileScene above is unchanged.
//
// Pass 1: outer keyline union. Every connected body primitive with
//   fill none, stroke actorOutline, strokeWidth = lineWeight * 2.05,
//   round joins and caps. Audit mode adds a stroke-free fill pass of
//   the same shapes: the true unbroken silhouette.
// Pass 2: seamless depth-sorted fills plus clipped cel light, stroke
//   none, strict Z-order (PASS2_RANK). Behind-skull ears and
//   behind-belly standing hips are enforced by rank, not by trust:
//   a standing leg may never sort after the torso, an ear may never
//   sort after the skull.
// Pass 3: selective open creases and appeal only: toe creases, chin
//   tuck, belly hint, eye patches, brows, eyes, nose, mouth, blush,
//   fur ticks. Region-matched coloured keylines, never flat #000.
// ---------------------------------------------------------------------

/** Strict Pass 2 Z-order, lowest (furthest back) first. */
export const PASS2_RANK = Object.freeze({
  tail: 0,
  backLeg: 1,
  frontLegStanding: 2,
  backArm: 3,
  torso: 4,
  belly: 5,
  frontLegSeated: 6,
  prop: 7,
  frontArm: 8,
  farEar: 9,
  nearEar: 10,
  skull: 11,
  snout: 12,
  face: 13,
});

/**
 * Sort Pass 2 layers into the strict Z-order. Unknown slots throw:
 * a layer with no rank is a layer whose depth is a guess, and a
 * guess is how an ear ends up on top of a forehead (V4 lesson).
 * Stable: layers sharing a slot keep their input order.
 */
export function sortPass2Layers(layers) {
  if (!Array.isArray(layers)) throw new Error("UNION: pass2 layers must be an array");
  for (const l of layers) {
    if (!(l.slot in PASS2_RANK)) {
      throw new Error(`UNION: unknown pass2 slot "${l.slot}"; known: ${Object.keys(PASS2_RANK).join(", ")}`);
    }
  }
  return [...layers]
    .map((l, i) => ({ l, i }))
    .sort((a, b) => PASS2_RANK[a.l.slot] - PASS2_RANK[b.l.slot] || a.i - b.i)
    .map(({ l }) => l);
}

/**
 * Compile one V5 actor into a 3-pass SVG.
 *
 * @param {object} actor
 * @param {string} actor.id actor id, used in element ids
 * @param {string} actor.viewBox SVG viewBox, e.g. "0 0 400 480"
 * @param {number} actor.width SVG width px
 * @param {number} actor.height SVG height px
 * @param {number} [actor.lineWeight=9] outline weight px (M68-M71: 8-11)
 * @param {string} [actor.outline="#000b39"] keyline colour (M81)
 * @param {string[]} actor.pass1Shapes path d strings for the outer keyline union
 * @param {Array<{slot:string,d:string,fill:string,clip?:string}>} actor.pass2Layers depth-sorted fills
 * @param {string} [actor.torsoClipD] torso outline d, for the belly/garment clipPath
 * @param {Array<{d:string,stroke?:string,width?:number}>} [actor.pass3Creases] open creases
 * @param {string} [actor.faceSvg] face-mark fragments (eyes, nose, mouth, whiskers)
 * @param {string} [actor.background="#ffffff"]
 * @returns {{svg:string, pass1Svg:string, silhouetteSvg:string, pass1StrokeWidth:number, order:string[]}}
 *   svg is the full 3-pass render. pass1Svg is the Pass 1 keyline
 *   alone. silhouetteSvg is the audit fill pass: every Pass 1 shape
 *   filled solid with no stroke, the true unbroken silhouette the
 *   seam-leak gate inspects.
 */
export function compileSilhouetteUnion(actor) {
  if (!actor || typeof actor !== "object") throw new Error("UNION: actor must be an object");
  if (!actor.id) throw new Error("UNION: actor needs an id");
  if (!Array.isArray(actor.pass1Shapes) || actor.pass1Shapes.length === 0) {
    throw new Error("UNION: actor needs at least one pass1 shape");
  }
  if (!Array.isArray(actor.pass2Layers) || actor.pass2Layers.length === 0) {
    throw new Error("UNION: actor needs at least one pass2 layer");
  }
  const lineWeight = actor.lineWeight ?? 9;
  if (!(lineWeight >= 8 && lineWeight <= 11)) {
    throw new Error(`UNION: lineWeight ${lineWeight} outside the spec 8-11 px (M68-M71)`);
  }
  const outline = actor.outline ?? "#000b39";
  const pass1StrokeWidth = Number((lineWeight * 2.05).toFixed(3));
  const ordered = sortPass2Layers(actor.pass2Layers);
  const vb = actor.viewBox ?? `0 0 ${actor.width ?? 400} ${actor.height ?? 480}`;
  const w = actor.width ?? 400;
  const h = actor.height ?? 480;
  const bg = actor.background ?? "#ffffff";

  const pass1Paths = actor.pass1Shapes
    .map((d) => `<path d="${esc(d)}" fill="none" stroke="${esc(outline)}" stroke-width="${pass1StrokeWidth}" stroke-linejoin="round" stroke-linecap="round"/>`)
    .join("\n");
  const auditPaths = actor.pass1Shapes
    .map((d) => `<path d="${esc(d)}" fill="#000000" stroke="none"/>`)
    .join("\n");

  const clipDef = actor.torsoClipD
    ? `<defs><clipPath id="${esc(actor.id)}-torso-clip"><path d="${esc(actor.torsoClipD)}"/></clipPath></defs>`
    : "";
  const pass2Paths = ordered
    .map((l) => {
      const clip = l.clip ? ` clip-path="url(#${esc(actor.id)}-torso-clip)"` : "";
      return `<path d="${esc(l.d)}" fill="${esc(l.fill)}" stroke="none"${clip}/>`;
    })
    .join("\n");
  const pass3Paths = (actor.pass3Creases ?? [])
    .map((c) => `<path d="${esc(c.d)}" fill="none" stroke="${esc(c.stroke ?? outline)}" stroke-width="${c.width ?? 2}" stroke-linecap="round"/>`)
    .join("\n");
  const face = actor.faceSvg ?? "";

  const pass1Svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${esc(vb)}" width="${w}" height="${h}">` +
    `<rect width="100%" height="100%" fill="${esc(bg)}"/>` +
    `<g stroke-linejoin="round" stroke-linecap="round">\n${pass1Paths}\n</g>\n</svg>`;
  const silhouetteSvg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${esc(vb)}" width="${w}" height="${h}">` +
    `<rect width="100%" height="100%" fill="${esc(bg)}"/>` +
    `<g>\n${auditPaths}\n</g>\n</svg>`;
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${esc(vb)}" width="${w}" height="${h}">` +
    `<rect width="100%" height="100%" fill="${esc(bg)}"/>` +
    `${clipDef}` +
    `<g id="${esc(actor.id)}-pass1" stroke-linejoin="round" stroke-linecap="round">\n${pass1Paths}\n</g>\n` +
    `<g id="${esc(actor.id)}-pass2">\n${pass2Paths}\n</g>\n` +
    `<g id="${esc(actor.id)}-pass3" stroke-linecap="round">\n${pass3Paths}\n${face}\n</g>\n` +
    `</svg>`;
  return {
    svg,
    pass1Svg,
    silhouetteSvg,
    pass1StrokeWidth,
    order: ordered.map((l) => l.slot),
  };
}
