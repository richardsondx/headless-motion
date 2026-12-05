// make-dv1-proof.mjs — renders the DV-1 proof sheet: one row of
// heads across the turn range, one row of the 8 expressions at
// front, drawn by faceAtTurn + faceSVG on a head outline whose
// width follows headTurnWidth. Output: an SVG next to the PNG
// screenshot, under docs/proof/<date>/ when called by Steward, or
// the paths named on the command line.
//
// Usage: node tools/make-dv1-proof.mjs <out.svg> <out.png>
import { writeFileSync } from "node:fs";
import { chromium } from "playwright-core";
import { faceAtTurn, faceSVG } from "../src/draw/face.mjs";
import { headTurnWidth } from "../src/draw/part.mjs";
import { bodyPlan, PALETTE } from "../src/draw/body-plan.mjs";

const [svgPath, pngPath] = process.argv.slice(2);
if (!svgPath || !pngPath) throw new Error("usage: make-dv1-proof.mjs <out.svg> <out.png>");

const plan = bodyPlan();
const HEAD_H = 216 * (150 / 217); // sheet scale: head width 150 at front

function headSVG(cx, cy, turn, expression) {
  const w = headTurnWidth(plan, turn) * (150 / 217);
  const h = HEAD_H;
  const head = { cx, cy, w, h };
  const f = faceAtTurn(head, turn, expression);
  const parts = [];
  // Ears per band: far ear scaled by the band, dropped at the drop band.
  for (const ear of f.ears) {
    if (!ear.visible) continue;
    const ew = 34 * ear.scale * (150 / 217) * 1.45;
    const ex = cx + ear.side * w * 0.33;
    const ey = cy - h * 0.52;
    parts.push(`<ellipse cx="${ex.toFixed(1)}" cy="${ey.toFixed(1)}" rx="${(ew / 2).toFixed(1)}" ry="${(ew * 0.72).toFixed(1)}" fill="${PALETTE.orange}" stroke="${PALETTE.outline}" stroke-width="3"/>`);
  }
  parts.push(`<ellipse cx="${cx}" cy="${cy}" rx="${(w / 2).toFixed(1)}" ry="${(h / 2).toFixed(1)}" fill="${PALETTE.orange}" stroke="${PALETTE.outline}" stroke-width="3"/>`);
  parts.push(faceSVG(f.marks, PALETTE));
  return parts.join("\n");
}

function cell(x, y, turn, expression, label) {
  return `<g>
  ${headSVG(x + 95, y + 105, turn, expression)}
  <text x="${x + 95}" y="${y + 232}" font-family="sans-serif" font-size="15" text-anchor="middle" fill="#222">${label}</text>
</g>`;
}

const turns = [0, 0.25, 0.5, 0.85, 1];
const expressions = ["neutral", "happy", "sad", "angry", "scared", "surprised", "sleepy", "thinking"];
const W = 190 * 5;
const cells = [];
turns.forEach((t, i) => cells.push(cell(i * 190, 30, t, "neutral", `turn ${t}`)));
expressions.forEach((e, i) => cells.push(cell((i % 5) * 190, 280 + Math.floor(i / 5) * 250, 0, e, e)));
const H = 280 + 500;
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
<rect width="${W}" height="${H}" fill="#fdfdf8"/>
<text x="12" y="22" font-family="sans-serif" font-size="16" fill="#222">DV-1 face model: turn row (neutral), then the 8 expressions at front</text>
${cells.join("\n")}
</svg>`;

writeFileSync(svgPath, svg);
// The sandbox cache may hold a chromium build newer than the one
// this playwright-core expects; use it when the default is absent.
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
await page.setContent(`<body style="margin:0">${svg}</body>`);
await page.screenshot({ path: pngPath });
await browser.close();
console.log(`wrote ${svgPath} and ${pngPath}`);
