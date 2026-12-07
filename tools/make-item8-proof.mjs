// make-item8-proof.mjs — proof sheet for backlog item 8: the 24
// code-drawn props, each at 2x with its grasp point marked, plus a
// carry strip for ball, book and fishing-rod showing the resting,
// held and put-down frames of the carry sequence with the hand dot
// on the grasp point. Usage:
// node tools/make-item8-proof.mjs <out.svg> <out.png>
import { writeFileSync, mkdirSync, existsSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { homedir } from "node:os";
import { chromium } from "playwright-core";
import { buildAllProps, buildProp, propShapesSVG, carrySequence } from "../src/world/code-props.mjs";
import { checkProp, checkCarry } from "../src/world/code-props-check.mjs";

const svgPath = process.argv[2] ?? "docs/proof/2026-12-07/code-props-sheet.svg";
const pngPath = process.argv[3] ?? "docs/proof/2026-12-07/code-props-sheet.png";
const props = buildAllProps();
const panels = props.map((p, i) => {
  const x = 16 + (i % 6) * 148, y = 10 + Math.floor(i / 6) * 148, w = 140, h = 140;
  const sx = x + (w - p.size.w * 1.6) / 2, sy = y + 34;
  return `<g><rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#ffffff" stroke="#c9c2b4"/><text x="${x + 8}" y="${y + 20}" font-family="sans-serif" font-size="13" fill="#20303a">${p.id} ${p.size.w}x${p.size.h}</text><g transform="translate(${sx} ${sy}) scale(1.6)">${propShapesSVG(p)}<circle cx="${p.grasp.x}" cy="${p.grasp.y}" r="3" fill="none" stroke="#c22f2f" stroke-width="1.6"/><line x1="${p.grasp.x - 5}" y1="${p.grasp.y}" x2="${p.grasp.x + 5}" y2="${p.grasp.y}" stroke="#c22f2f" stroke-width="1.2"/><line x1="${p.grasp.x}" y1="${p.grasp.y - 5}" x2="${p.grasp.x}" y2="${p.grasp.y + 5}" stroke="#c22f2f" stroke-width="1.2"/></g><text x="${x + 8}" y="${y + h - 8}" font-family="sans-serif" font-size="10" fill="#5a6a72">grasp ${p.grasp.x},${p.grasp.y} · ${p.paletteSlot}</text></g>`;
});
const carryIds = ["ball", "book", "fishing-rod"];
const stripY = 10 + 4 * 148 + 14;
const strips = carryIds.map((id, r) => {
  const p = buildProp(id);
  const seq = carrySequence(p, { groundY: 120, restX: 10, targetX: 190 });
  const y = stripY + r * 148;
  const shots = [seq.frames[0], seq.frames[2], seq.frames[seq.frames.length - 1]].map((f, i) => {
    const x = 16 + i * 300;
    const handDot = f.phase === "held" ? `<circle cx="${f.hand.x}" cy="${f.hand.y}" r="6" fill="#20303a"/>` : "";
    return `<g transform="translate(${x} ${y + 26})"><rect x="0" y="0" width="280" height="132" fill="#ffffff" stroke="#c9c2b4"/><line x1="0" y1="120" x2="280" y2="120" stroke="#20303a" stroke-width="2"/><g transform="translate(${f.origin.x} ${f.origin.y})">${propShapesSVG(p)}</g>${handDot}<text x="8" y="18" font-family="sans-serif" font-size="12" fill="#20303a">${id} frame ${f.frame}: ${f.phase}</text></g>`;
  });
  return shots.join("\n");
});
const W = 920, H = stripY + 3 * 148 + 10;
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><rect width="${W}" height="${H}" fill="#f4f1ea"/>${panels.join("\n")}${strips.join("\n")}</svg>`;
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
for (const p of props) console.log(`${p.id} hash ${p.hash} findings ${checkProp(p).length}`);
for (const id of carryIds) { const p = buildProp(id); console.log(`${id} carry findings ${checkCarry(p, carrySequence(p)).length}`); }
console.log(`wrote ${svgPath} and ${pngPath}`);
