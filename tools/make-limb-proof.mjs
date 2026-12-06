// make-limb-proof.mjs — renders the limb rework proof sheet:
// the 3 factory characters (factory-fixtures.mjs), each in
// stand, walk, and sit, drawn by renderFactoryCharacter from
// spec lines only, PLUS 3x zoom panels on the walk foot and on
// the sit feet. A zoom panel is a crop of the rendered SVG
// region (a clip rectangle over the same inner SVG, scaled 3x
// relative to the sheet panels), never a redraw.
//
// Usage: node tools/make-limb-proof.mjs <out.svg> <out.png>
// Defaults: docs/proof/2026-12-06/limb-rework-sheet.svg and .png
import { writeFileSync, mkdirSync, existsSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { homedir } from "node:os";
import { chromium } from "playwright-core";
import { FACTORY_SPECS } from "../src/draw/factory-fixtures.mjs";
import { buildCharacters, renderFactoryCharacter } from "../src/draw/factory.mjs";
import { rig, posePreset } from "../src/draw/rig.mjs";

const svgPath = process.argv[2] ?? "docs/proof/2026-12-06/limb-rework-sheet.svg";
const pngPath = process.argv[3] ?? "docs/proof/2026-12-06/limb-rework-sheet.png";

const defs = buildCharacters(FACTORY_SPECS);
const POSES = ["stand", "walk", "sit"];
const BASE_SCALE = 0.52;

function inner(svg) {
  return svg.replace(/^<svg[^>]*>/, "").replace(/<\/svg>\s*$/, "");
}

function panel(x, y, w, h, label, svgInner, scale = BASE_SCALE, dx = 175, dy = 325) {
  return `<g>
  <rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#ffffff" stroke="#c9c2b4"/>
  <text x="${x + 14}" y="${y + 24}" font-family="sans-serif" font-size="15" fill="#20303a">${label}</text>
  <g transform="translate(${x + dx} ${y + dy}) scale(${scale})">
  ${svgInner}
  </g>
  </g>`;
}

// A 3x crop panel: the same rendered inner SVG, clipped to the
// panel, with the region centre placed at the panel centre at
// 3 times the sheet panel scale.
function zoomPanel(x, y, w, h, label, svgInner, region, clipId) {
  const s = BASE_SCALE * 3;
  const cx = (region.x0 + region.x1) / 2;
  const cy = (region.y0 + region.y1) / 2;
  const px = x + w / 2;
  const py = y + h / 2 + 10;
  return `<g>
  <rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#ffffff" stroke="#c9c2b4"/>
  <text x="${x + 14}" y="${y + 24}" font-family="sans-serif" font-size="15" fill="#20303a">${label}</text>
  <clipPath id="${clipId}"><rect x="${x + 2}" y="${y + 32}" width="${w - 4}" height="${h - 36}"/></clipPath>
  <g clip-path="url(#${clipId})">
  <g transform="translate(${px - cx * s} ${py - cy * s}) scale(${s})">
  ${svgInner}
  </g>
  </g>
  </g>`;
}

function footRegion(def, poseName, which) {
  const out = renderFactoryCharacter(def, poseName);
  const posed = rig(def.plan, posePreset(poseName).params);
  const legsLayer = out.layers.find((l) => l.part === "legs");
  const polys = legsLayer.legs
    .filter((leg) => which === "both" || (which === "lifted" ? !leg.planted : leg.planted))
    .map((leg) => leg.footPolygon);
  const pts = polys.flat();
  const pad = def.plan.U * 0.22;
  return {
    svgInner: inner(out.svg),
    region: {
      x0: Math.min(...pts.map((p) => p.x)) - pad,
      x1: Math.max(...pts.map((p) => p.x)) + pad,
      y0: Math.min(...pts.map((p) => p.y)) - pad,
      y1: Math.max(...pts.map((p) => p.y)) + pad,
    },
    posed,
  };
}

const panels = [];
defs.forEach((def, row) => {
  POSES.forEach((pose, col) => {
    const out = renderFactoryCharacter(def, pose);
    panels.push(panel(20 + col * 370, 10 + row * 360, 350, 340, `${def.spec.name}, ${pose}`, inner(out.svg)));
  });
});

const zoomY = 10 + 3 * 360 + 10;
const zooms = [
  { def: defs[0], pose: "walk", which: "lifted", label: "zoom 3x: pip, walk foot (lifted)" },
  { def: defs[1], pose: "walk", which: "lifted", label: "zoom 3x: bruno, walk foot (lifted)" },
  { def: defs[2], pose: "sit", which: "both", label: "zoom 3x: fern, sit feet (both)" },
];
zooms.forEach((z, i) => {
  const { svgInner, region } = footRegion(z.def, z.pose, z.which);
  panels.push(zoomPanel(20 + i * 370, zoomY, 350, 340, z.label, svgInner, region, `zoomclip${i}`));
});

const W = 1140;
const H = zoomY + 360;
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
<rect width="${W}" height="${H}" fill="#f4f1ea"/>
${panels.join("\n")}
</svg>`;

mkdirSync(dirname(svgPath), { recursive: true });
mkdirSync(dirname(pngPath), { recursive: true });
writeFileSync(svgPath, svg);
let browser;
try {
  browser = await chromium.launch();
} catch {
  const cache = join(homedir(), ".cache/ms-playwright");
  let executablePath;
  for (const dir of readdirSync(cache).filter((d) => d.startsWith("chromium_headless_shell-")).sort().reverse()) {
    const p = join(cache, dir, "chrome-headless-shell-linux64/chrome-headless-shell");
    if (existsSync(p)) { executablePath = p; break; }
  }
  browser = await chromium.launch({ executablePath });
}
const page = await browser.newPage({ viewport: { width: W, height: H } });
await page.setContent(svg.replace("<svg ", `<svg width="${W}" height="${H}" `));
await page.screenshot({ path: pngPath });
await browser.close();
for (const def of defs) console.log(`${def.spec.name} identity ${def.identityHash}`);
console.log(`wrote ${svgPath} and ${pngPath}`);
