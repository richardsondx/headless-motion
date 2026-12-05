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
import { headTurnWidth, headPath, LAYOUT } from "../src/draw/part.mjs";
import { bodyPlan, PALETTE } from "../src/draw/body-plan.mjs";

const [svgPath, pngPath] = process.argv.slice(2);
if (!svgPath || !pngPath) throw new Error("usage: make-dv1-proof.mjs <out.svg> <out.png>");

const plan = bodyPlan();
const HEAD_H = 216 * (120 / 217); // sheet scale: head width 150 at front

function headSVG(cx, cy, turn, expression) {
  const w = headTurnWidth(plan, turn) * (120 / 217);
  const h = HEAD_H;
  const head = { cx, cy, w, h };
  const f = faceAtTurn(head, turn, expression);
  const parts = [];
  // Ears per band: both ears at every turn (dorsal cat ears,
  // EXT-7/EXT-8), the far ear smaller and moving toward the
  // middle of the head as the turn grows (EXT-1, EXT-5, EXT-6).
  for (const ear of f.ears) {
    if (!ear.visible) continue;
    const ew = 34 * ear.scale * (120 / 217) * 1.45;
    const inward = ear.side === 1 ? 1 - 0.35 * turn : 1;
    const ex = cx + ear.side * w * 0.33 * inward;
    const ey = cy - h * 0.52;
    parts.push(`<ellipse cx="${ex.toFixed(1)}" cy="${ey.toFixed(1)}" rx="${(ew / 2).toFixed(1)}" ry="${(ew * 0.72).toFixed(1)}" fill="${PALETTE.orange}" stroke="${PALETTE.outline}" stroke-width="3"/>`);
  }
  if (f.outline.class === "profile") {
    // The real profile outline from part.mjs: one smooth curve,
    // the snout bump built into it, the back of the head a single
    // curve. Anchors span x -0.656U to +0.734U (centre +0.039U)
    // and y -0.844U to +0.844U at the plan unit.
    const shape = headPath(plan, turn)[0];
    const U = plan.U;
    const spanX = 1.39 * U;
    // The scale maps the anchor span onto the profile head width w:
    const s2 = w / spanX;
    const restCx = LAYOUT.head.cx * U + 0.039 * U;
    const restCy = LAYOUT.head.cy * U;
    parts.push(`<g transform="translate(${cx} ${cy}) scale(${s2.toFixed(4)}) translate(${(-restCx).toFixed(1)} ${(-restCy).toFixed(1)})"><path d="${shape.d}" fill="${PALETTE.orange}" stroke="${PALETTE.outline}" stroke-width="${(3 / s2).toFixed(1)}"/></g>`);
  } else {
    parts.push(`<ellipse cx="${cx}" cy="${cy}" rx="${(w / 2).toFixed(1)}" ry="${(h / 2).toFixed(1)}" fill="${PALETTE.orange}" stroke="${PALETTE.outline}" stroke-width="3"/>`);
  }
  parts.push(faceSVG(f.marks, PALETTE));
  return parts.join("\n");
}

function cell(x, y, turn, expression, label) {
  return `<g>
  ${headSVG(x + 95, y + 100, turn, expression)}
  <text x="${x + 95}" y="${y + 222}" font-family="sans-serif" font-size="14" text-anchor="middle" fill="#222">${label}</text>
</g>`;
}

const turns = Array.from({ length: 11 }, (_, i) => i / 10);
const expressions = ["neutral", "happy", "sad", "angry", "scared", "surprised", "sleepy", "thinking"];
const CELL = 172;
const W = CELL * 11;
const cells = [];
turns.forEach((t, i) => cells.push(cell(i * CELL - 22, 30, t, "neutral", `turn ${t.toFixed(1)}`)));
expressions.forEach((e, i) => cells.push(cell(i * CELL - 22, 300, 0, e, e)));
const H = 300 + 270;
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
<rect width="${W}" height="${H}" fill="#fdfdf8"/>
<text x="12" y="22" font-family="sans-serif" font-size="16" fill="#222">DV-1 face model: full turn row 0 to 1 in 0.1 steps (neutral), then the 8 expressions at front</text>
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
