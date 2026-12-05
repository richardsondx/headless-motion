// make-dv2-proof.mjs — renders the DV-2 proof sheet: grip
// scenes at 3 rod angles (far hand, rod, near hand, in the named
// order) plus one plain paw. Output: an SVG and a PNG.
//
// Usage: node tools/make-dv2-proof.mjs <out.svg> <out.png>
import { writeFileSync } from "node:fs";
import { chromium } from "playwright-core";
import { bodyPlan, PALETTE } from "../src/draw/body-plan.mjs";
import { handAt, gripScene, handSVGParts } from "../src/draw/hand.mjs";

const [svgPath, pngPath] = process.argv.slice(2);
if (!svgPath || !pngPath) throw new Error("usage: make-dv2-proof.mjs <out.svg> <out.png>");

const plan = bodyPlan(192); // larger unit so the hands read at sheet size

function gripPanel(x, y, angleDeg, label) {
  const rad = (angleDeg * Math.PI) / 180;
  const p1 = { x: x + 30, y: y + 170 };
  const p2 = { x: Math.round(p1.x + Math.cos(rad) * 280), y: Math.round(p1.y + Math.sin(rad) * 280) };
  const scene = gripScene(plan, p1, p2);
  const far = handSVGParts(scene.farHand, PALETTE);
  const near = handSVGParts(scene.nearHand, PALETTE);
  const rod = `<line x1="${p1.x}" y1="${p1.y}" x2="${p2.x}" y2="${p2.y}" stroke="#7a4a21" stroke-width="${scene.rod.r * 2}" stroke-linecap="round"/>`;
  // Named order: far hand, prop, near hand. Within a hand the
  // far bumps draw before the rod, the pad and dew after it.
  const parts = [
    far.outline, far.farParts, far.nearParts,
    rod,
    near.outline, near.farParts, near.nearParts,
  ];
  return `<g>
  <text x="${x + 30}" y="${y + 24}" font-family="sans-serif" font-size="17" fill="#20303a">${label}</text>
  ${parts.join("\n")}
  </g>`;
}

function pawPanel(x, y) {
  const hand = handAt(plan, { x: x + 130, y: y + 170 }, { dew: true });
  const parts = handSVGParts(hand, PALETTE);
  return `<g>
  <text x="${x + 30}" y="${y + 24}" font-family="sans-serif" font-size="17" fill="#20303a">plain paw, 4 toe bumps, pad, dew bump</text>
  ${parts.outline}
  ${parts.farParts}
  ${parts.nearParts}
  </g>`;
}

const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="760" height="820" viewBox="0 0 760 820">
<rect width="760" height="820" fill="#f4f1ea"/>
${gripPanel(20, 10, -35, "grip, rod at -35 degrees")}
${gripPanel(390, 10, -13.3, "grip, tiger fishing rod at -13.3 degrees")}
${gripPanel(20, 360, 25, "grip, rod at +25 degrees")}
${pawPanel(390, 360)}
</svg>`;

writeFileSync(svgPath, svg);
// The sandbox cache may hold a chromium build newer than the one
// this playwright-core expects; use it when the default is absent
// (same fallback as make-dv1-proof.mjs).
import { existsSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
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
const page = await browser.newPage({ viewport: { width: 760, height: 820 } });
await page.setContent(svg.replace("<svg ", '<svg width="760" height="760" '));
await page.screenshot({ path: pngPath });
await browser.close();
console.log(`wrote ${svgPath} and ${pngPath}`);
