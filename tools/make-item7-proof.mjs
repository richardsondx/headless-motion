// make-item7-proof.mjs — proof sheet for backlog item 7: the 6
// code-drawn locations, each rendered by renderCodeLocationSVG at
// 854x480 and scaled into a labelled panel. Usage:
// node tools/make-item7-proof.mjs <out.svg> <out.png>
import { writeFileSync, mkdirSync, existsSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { homedir } from "node:os";
import { chromium } from "playwright-core";
import { buildAllCodeLocations, renderCodeLocationSVG } from "../src/world/code-locations.mjs";
import { checkCodeLocation } from "../src/world/code-locations-check.mjs";

const svgPath = process.argv[2] ?? "docs/proof/2026-12-07/code-locations-sheet.svg";
const pngPath = process.argv[3] ?? "docs/proof/2026-12-07/code-locations-sheet.png";
const inner = (svg) => svg.replace(/^<svg[^>]*>/, "").replace(/<\/svg>\s*$/, "");
const locs = buildAllCodeLocations();
const panels = locs.map((loc, i) => {
  const x = 20 + (i % 2) * 445, y = 10 + Math.floor(i / 2) * 290, w = 427, h = 270;
  const findings = checkCodeLocation(loc).length;
  return `<g><rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#ffffff" stroke="#c9c2b4"/><text x="${x + 12}" y="${y + 22}" font-family="sans-serif" font-size="15" fill="#20303a">${loc.id}: floorY ${loc.floorY}, ${loc.layers.length} layers, ${findings} findings</text><g transform="translate(${x} ${y + 30}) scale(0.5)">${inner(renderCodeLocationSVG(loc))}</g></g>`;
});
const W = 910, H = 890;
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><rect width="${W}" height="${H}" fill="#f4f1ea"/>${panels.join("\n")}</svg>`;
mkdirSync(dirname(svgPath), { recursive: true }); mkdirSync(dirname(pngPath), { recursive: true });
writeFileSync(svgPath, svg);
let browser;
try { browser = await chromium.launch(); } catch {
  const cache = join(homedir(), ".cache/ms-playwright"); let executablePath;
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
for (const loc of locs) console.log(`${loc.id} hash ${loc.hash} floorY ${loc.floorY} findings ${checkCodeLocation(loc).length}`);
console.log(`wrote ${svgPath} and ${pngPath}`);
