// make-dv2r-proof.mjs — DV-2 rework proof sheet: grip scenes at
// 3 rod angles (fingers over the rod, rod visible in the gaps),
// one plain paw with wrist taper, and a 3x zoom panel on one grip.
// Usage: node tools/make-dv2r-proof.mjs <out.svg> <out.png>
import { writeFileSync } from "node:fs";
import { chromium } from "playwright-core";
import { bodyPlan, PALETTE } from "../src/draw/body-plan.mjs";
import { handAt, gripScene, handSVGParts } from "../src/draw/hand.mjs";
const [svgPath, pngPath] = process.argv.slice(2);
if (!svgPath || !pngPath) throw new Error("usage: make-dv2r-proof.mjs <out.svg> <out.png>");
const plan = bodyPlan(192);
function gripGroup(cx, cy, angleDeg, len = 140) {
  const rad = (angleDeg * Math.PI) / 180;
  const p1 = { x: cx - Math.cos(rad) * len, y: cy - Math.sin(rad) * len };
  const p2 = { x: Math.round(cx + Math.cos(rad) * len), y: Math.round(cy + Math.sin(rad) * len) };
  const scene = gripScene(plan, p1, p2);
  const far = handSVGParts(scene.farHand, PALETTE);
  const near = handSVGParts(scene.nearHand, PALETTE);
  const rod = `<line x1="${p1.x}" y1="${p1.y}" x2="${p2.x}" y2="${p2.y}" stroke="#7a4a21" stroke-width="${scene.rod.r * 2}" stroke-linecap="round"/>`;
  // Order: outlines/pads behind rod, rod, fingers+thumbs over rod.
  return [far.preParts, near.preParts, rod, far.fingerParts, near.fingerParts, far.thumbPart, near.thumbPart].join("\n");
}
function gripPanel(x, y, angleDeg, label) {
  return `<g><text x="${x + 20}" y="${y + 24}" font-family="sans-serif" font-size="17" fill="#20303a">${label}</text>${gripGroup(x + 170, y + 180, angleDeg)}</g>`;
}
function pawPanel(x, y) {
  const hand = handAt(plan, { x: x + 130, y: y + 180 }, { dew: true });
  const parts = handSVGParts(hand, PALETTE);
  return `<g><text x="${x + 20}" y="${y + 24}" font-family="sans-serif" font-size="17" fill="#20303a">open paw, wrist taper</text>${parts.wristPart}${parts.outline}${parts.farParts}${parts.nearParts}</g>`;
}
function zoomPanel(x, y) {
  const inner = gripGroup(0, 0, -13.3, 82);
  return `<g><text x="${x + 20}" y="${y + 24}" font-family="sans-serif" font-size="17" fill="#20303a">grip zoom 3x: fingers cross, rod in gaps, thumb opposed</text><g transform="translate(${x + 260} ${y + 190}) scale(3)">${inner}</g></g>`;
}
const W = 1140, H = 820;
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
<rect width="${W}" height="${H}" fill="#f4f1ea"/>
${gripPanel(10, 10, -35, "grip, rod at -35 degrees")}
${gripPanel(390, 10, -13.3, "grip, tiger rod at -13.3 degrees")}
${gripPanel(770, 10, 25, "grip, rod at +25 degrees")}
${pawPanel(10, 380)}
${zoomPanel(390, 380)}
</svg>`;
writeFileSync(svgPath, svg);
import { existsSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
let browser;
try { browser = await chromium.launch(); } catch {
  const cache = join(homedir(), ".cache/ms-playwright");
  let executablePath;
  for (const dir of readdirSync(cache).filter((d) => d.startsWith("chromium_headless_shell-")).sort().reverse()) {
    const p = join(cache, dir, "chrome-headless-shell-linux64/chrome-headless-shell");
    if (existsSync(p)) { executablePath = p; break; }
  }
  browser = await chromium.launch({ executablePath });
}
const page = await browser.newPage({ viewport: { width: W, height: H } });
await page.setContent(svg);
await page.screenshot({ path: pngPath });
await browser.close();
console.log(`wrote ${svgPath} and ${pngPath}`);
