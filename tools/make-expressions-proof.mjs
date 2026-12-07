// make-expressions-proof.mjs — renders the item 4 proof sheet:
// all 10 expressions as real face() renders on the Milo head at
// front view, labelled, one sheet. Output PNG defaults to
// docs/proof/2026-12-07/expressions-sheet.png (the SVG sits next
// to it); explicit paths may be given on the command line.
//
// Usage: node tools/make-expressions-proof.mjs [out.png] [out.svg]
import { writeFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { chromium } from "playwright-core";
import { face, faceSVG, EXPRESSIONS } from "../src/draw/face.mjs";
import { PALETTE } from "../src/draw/body-plan.mjs";

const pngPath = process.argv[2] ?? "docs/proof/2026-12-07/expressions-sheet.png";
const svgPath = process.argv[3] ?? pngPath.replace(/\.png$/, ".svg");

const names = Object.keys(EXPRESSIONS);
if (names.length !== 10) throw new Error(`expected 10 expressions, got ${names.length}`);

const CELL_W = 260;
const CELL_H = 300;
const COLS = 5;
const ROWS = Math.ceil(names.length / COLS);
const W = CELL_W * COLS;
const H = 44 + CELL_H * ROWS;

function headSVG(cx, cy, expression) {
  const w = 170;
  const h = 169; // head height follows the toolkit aspect (216 at w 217)
  const head = { cx, cy, w, h };
  const f = face(head, "front", expression);
  const parts = [];
  // Dorsal ears, as on the DV proof sheets.
  for (const side of [-1, 1]) {
    parts.push(`<ellipse cx="${(cx + side * w * 0.33).toFixed(1)}" cy="${(cy - h * 0.52).toFixed(1)}" rx="17" ry="12" fill="${PALETTE.orange}" stroke="${PALETTE.outline}" stroke-width="3"/>`);
  }
  parts.push(`<ellipse cx="${cx}" cy="${cy}" rx="${w / 2}" ry="${h / 2}" fill="${PALETTE.orange}" stroke="${PALETTE.outline}" stroke-width="3"/>`);
  parts.push(faceSVG(f.marks, PALETTE));
  return parts.join("\n");
}

const cells = names.map((name, i) => {
  const x = (i % COLS) * CELL_W;
  const y = 44 + Math.floor(i / COLS) * CELL_H;
  return `<g>
  ${headSVG(x + CELL_W / 2, y + 130, name)}
  <text x="${x + CELL_W / 2}" y="${y + 268}" font-family="sans-serif" font-size="20" text-anchor="middle" fill="#222">${name}</text>
</g>`;
});

const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
<rect width="${W}" height="${H}" fill="#fdfdf8"/>
<text x="12" y="28" font-family="sans-serif" font-size="18" fill="#222">Item 4 expressions: all 10, Milo head, front view, drawn by face()</text>
${cells.join("\n")}
</svg>`;

mkdirSync(dirname(svgPath), { recursive: true });
mkdirSync(dirname(pngPath), { recursive: true });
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
