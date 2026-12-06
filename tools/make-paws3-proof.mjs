// make-paws3-proof.mjs — Round 3 proof sheet: paws and
// hands in every state, drawn from the paws-hands
// descriptors. Panels: open, relaxed, point, wave, grip on
// rod, grip on ball, hold flat, push. Zoom panels at 3x on
// the rod grip crossings, the ball grip contacts, and the
// point thumb tuck: the same descriptor drawing, clipped
// and scaled, never a redraw.
//
// Usage: node tools/make-paws3-proof.mjs <out.svg> <out.png>
// Defaults: docs/proof/2026-12-06/paws-round3-sheet.svg and .png
import { writeFileSync, mkdirSync, existsSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { homedir } from "node:os";
import { chromium } from "playwright-core";
import { bodyPlan, PALETTE } from "../src/draw/body-plan.mjs";
import { allPawStates } from "../src/draw/paws-hands.mjs";

const svgPath = process.argv[2] ?? "docs/proof/2026-12-06/paws-round3-sheet.svg";
const pngPath = process.argv[3] ?? "docs/proof/2026-12-06/paws-round3-sheet.png";

const milo = bodyPlan(128);
const OUTLINE = PALETTE.outline;
const FILL = PALETTE.orange;
const states = Object.fromEntries(allPawStates(milo).map((d) => [d.state, d]));

const ellipse = (cx, cy, rx, ry, fill = FILL, angleDeg = null, w = 2.5) => {
  const rot = angleDeg != null ? ` transform="rotate(${angleDeg} ${cx} ${cy})"` : "";
  return `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="${fill}" stroke="${OUTLINE}" stroke-width="${w}"${rot}/>`;
};

// Draw one state descriptor around its own centre (0,0).
function drawState(d) {
  const parts = [];
  if (d.state === "grip-rod") {
    const rad = (d.rod.angleDeg * Math.PI) / 180;
    const hx = Math.cos(rad) * 95;
    const hy = Math.sin(rad) * 95;
    parts.push(`<line x1="${-hx}" y1="${-hy}" x2="${hx}" y2="${hy}" stroke="${OUTLINE}" stroke-width="${2 * d.rod.r}"/>`);
    parts.push(ellipse(0, 0, d.W * 0.42, d.W * 0.38, PALETTE.cream));
    for (const f of d.fingers) parts.push(ellipse(f.x, f.y, f.halfAcross, f.halfAlong, FILL, f.angleDeg));
    if (d.thumb) parts.push(ellipse(d.thumb.x, d.thumb.y, d.thumb.halfAcross, d.thumb.halfAlong, FILL, d.thumb.angleDeg));
    return parts.join("\n");
  }
  if (d.state === "grip-ball") {
    parts.push(ellipse(-d.W * 0.2, -d.W * 0.25, d.W * 0.42, d.W * 0.38, PALETTE.cream));
    parts.push(`<circle cx="${d.ball.x}" cy="${d.ball.y}" r="${d.ball.r}" fill="${PALETTE.backpack}" stroke="${OUTLINE}" stroke-width="3"/>`);
    for (const t of d.toes) parts.push(ellipse(t.x, t.y, t.rx, t.ry));
    parts.push(ellipse(d.thumb.x, d.thumb.y, d.thumb.rx, d.thumb.ry));
    return parts.join("\n");
  }
  if (d.state === "hold-flat") {
    for (const t of d.toes) parts.push(ellipse(t.x, t.y, t.rx, t.ry));
    parts.push(`<rect x="${d.object.x}" y="${d.object.y}" width="${d.object.w}" height="${d.object.h}" fill="${PALETTE.backpack}" stroke="${OUTLINE}" stroke-width="3"/>`);
    parts.push(ellipse(d.thumb.x, d.thumb.y, d.thumb.rx, d.thumb.ry));
    return parts.join("\n");
  }
  // Open family: wrist, palm, toes, thumb.
  parts.push(ellipse(0, d.W * 0.52, d.W * 0.31, d.W * 0.2, PALETTE.cream));
  parts.push(ellipse(0, 0, d.W / 2, d.W * 0.46, FILL, null, 3));
  parts.push(ellipse(0, d.W * 0.05, d.W * 0.28, d.W * 0.21, PALETTE.cream));
  for (const t of d.toes) parts.push(ellipse(t.x, t.y, t.rx, t.ry));
  if (d.thumb) parts.push(ellipse(d.thumb.x, d.thumb.y, d.thumb.rx, d.thumb.ry));
  return parts.join("\n");
}

function panel(x, y, w, h, label, sub, innerSvg) {
  return `<g>
  <rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#ffffff" stroke="#c9c2b4"/>
  <text x="${x + 10}" y="${y + 20}" font-family="sans-serif" font-size="13" fill="#20303a">${label}</text>
  <text x="${x + 10}" y="${y + 38}" font-family="sans-serif" font-size="11" fill="#5a6a72">${sub}</text>
  ${innerSvg}
  </g>`;
}

const PW = 196;
const PH = 210;
const panels = [];
const subs = {
  open: "4 toes spread, thumb low-inner",
  relaxed: "toes curled 25 deg, thumb resting",
  point: "1 toe extended, thumb tucked",
  wave: "toes spread, tilt -20 deg",
  "grip-rod": "4 crossings, 3 rod gaps",
  "grip-ball": "4 toe contacts, thumb upper",
  "hold-flat": "toes under, thumb on top",
  push: "toes together, wrist back 70 deg",
};
Object.keys(subs).forEach((key, i) => {
  const col = i % 4;
  const row = Math.floor(i / 4);
  const x = 20 + col * (PW + 12);
  const y = 16 + row * (PH + 12);
  const scale = key === "grip-rod" ? 0.9 : 1.35;
  const inner = `<g transform="translate(${x + PW / 2} ${y + PH / 2 + 16}) scale(${scale})">${drawState(states[key])}</g>`;
  panels.push(panel(x, y, PW, PH, key, subs[key], inner));
});

function zoomPanel(x, y, d, label, focus) {
  const scale = 1.35 * 3;
  const inner = `<g transform="translate(${x + PW / 2} ${y + PH / 2 + 20}) scale(${scale}) translate(${-focus.x} ${-focus.y})">${drawState(d)}</g>`;
  return `<g>
  <rect x="${x}" y="${y}" width="${PW}" height="${PH}" fill="#ffffff" stroke="#c9c2b4"/>
  <text x="${x + 10}" y="${y + 20}" font-family="sans-serif" font-size="13" fill="#20303a">${label}</text>
  <text x="${x + 10}" y="${y + 38}" font-family="sans-serif" font-size="11" fill="#5a6a72">3x zoom, same drawing</text>
  <clipPath id="clipz-${x}"><rect x="${x + 4}" y="${y + 44}" width="${PW - 8}" height="${PH - 48}"/></clipPath>
  <g clip-path="url(#clipz-${x})">${inner}</g>
  </g>`;
}
{
  const y = 16 + 2 * (PH + 12);
  panels.push(zoomPanel(20, y, states["grip-rod"], "zoom, rod grip", { x: 0, y: 0 }));
  panels.push(zoomPanel(20 + PW + 12, y, states["grip-ball"], "zoom, ball grip", states["grip-ball"].toes[1]));
  panels.push(zoomPanel(20 + 2 * (PW + 12), y, states.point, "zoom, point tuck", states.point.toes[1]));
}

const sheetW = 20 * 2 + 4 * PW + 3 * 12;
const H = 16 + 3 * (PH + 12) + 16;
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${sheetW}" height="${H}" viewBox="0 0 ${sheetW} ${H}">
<rect width="${sheetW}" height="${H}" fill="#f4f1ea"/>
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
const page = await browser.newPage({ viewport: { width: sheetW, height: H } });
await page.setContent(svg);
await page.screenshot({ path: pngPath });
await browser.close();
console.log(`wrote ${svgPath} and ${pngPath}`);
