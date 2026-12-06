// make-factory-proof.mjs — renders the character factory proof
// sheet: the 3 spec-built characters (factory-fixtures.mjs), each
// in stand, walk, and sit, all drawn by renderFactoryCharacter
// from spec lines only. Output: an SVG and a PNG (480p previs
// style sheet, same pattern as tools/make-dv6-proof.mjs).
//
// Usage: node tools/make-factory-proof.mjs <out.svg> <out.png>
// Defaults: docs/proof/2026-12-06/factory-sheet.svg and .png
import { writeFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { chromium } from "playwright-core";
import { FACTORY_SPECS } from "../src/draw/factory-fixtures.mjs";
import { buildCharacters, renderFactoryCharacter } from "../src/draw/factory.mjs";

const svgPath = process.argv[2] ?? "docs/proof/2026-12-06/factory-sheet.svg";
const pngPath = process.argv[3] ?? "docs/proof/2026-12-06/factory-sheet.png";

const defs = buildCharacters(FACTORY_SPECS);
const POSES = ["stand", "walk", "sit"];

function inner(svg) {
  return svg.replace(/^<svg[^>]*>/, "").replace(/<\/svg>\s*$/, "");
}

function panel(x, y, w, h, label, svgInner, scale = 0.52, dx = 175, dy = 325) {
  return `<g>
  <rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#ffffff" stroke="#c9c2b4"/>
  <text x="${x + 14}" y="${y + 24}" font-family="sans-serif" font-size="15" fill="#20303a">${label}</text>
  <g transform="translate(${x + dx} ${y + dy}) scale(${scale})">
  ${svgInner}
  </g>
  </g>`;
}

const panels = [];
defs.forEach((def, row) => {
  POSES.forEach((pose, col) => {
    const out = renderFactoryCharacter(def, pose);
    panels.push(panel(20 + col * 370, 10 + row * 360, 350, 340, `${def.spec.name}, ${pose}`, inner(out.svg)));
  });
});

const W = 1140;
const H = 1100;
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
<rect width="${W}" height="${H}" fill="#f4f1ea"/>
${panels.join("\n")}
</svg>`;

mkdirSync(dirname(svgPath), { recursive: true });
mkdirSync(dirname(pngPath), { recursive: true });
writeFileSync(svgPath, svg);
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
const page = await browser.newPage({ viewport: { width: W, height: H } });
await page.setContent(svg.replace("<svg ", `<svg width="${W}" height="${H}" `));
await page.screenshot({ path: pngPath });
await browser.close();
for (const def of defs) console.log(`${def.spec.name} identity ${def.identityHash}`);
console.log(`wrote ${svgPath} and ${pngPath}`);
