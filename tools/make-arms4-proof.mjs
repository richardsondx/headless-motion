// make-arms4-proof.mjs — Round 4 proof sheet: arms in every
// pose, drawn from the arms descriptors. Panels: rest,
// reach, carry, wave, hold, each with the trunk edge marked.
// Zoom panels at 3x on the carry elbow, the reach taper, and
// the hold hand: the same descriptor drawing, clipped and
// scaled, never a redraw.
//
// Usage: node tools/make-arms4-proof.mjs <out.svg> <out.png>
// Defaults: docs/proof/2026-12-06/arms-round4-sheet.svg and .png
import { writeFileSync, mkdirSync, existsSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { homedir } from "node:os";
import { chromium } from "playwright-core";
import { bodyPlan, PALETTE } from "../src/draw/body-plan.mjs";
import { allArmPoses, TRUNK_RECT_U } from "../src/draw/arms.mjs";

const svgPath = process.argv[2] ?? "docs/proof/2026-12-06/arms-round4-sheet.svg";
const pngPath = process.argv[3] ?? "docs/proof/2026-12-06/arms-round4-sheet.png";

const milo = bodyPlan(128);
const OUTLINE = PALETTE.outline;
const FILL = PALETTE.orange;

// Draw one arm descriptor with its shoulder at (0,0): trunk
// rectangle behind, tapered segments as stepped strokes,
// elbow marked, hand as a paw disc of the descriptor width.
function drawArm(d, { trunk = true } = {}) {
  const parts = [];
  if (trunk) {
    const x = TRUNK_RECT_U.xMin * milo.U;
    const y = TRUNK_RECT_U.yMin * milo.U;
    const w = (TRUNK_RECT_U.xMax - TRUNK_RECT_U.xMin) * milo.U;
    const h = (TRUNK_RECT_U.yMax - TRUNK_RECT_U.yMin) * milo.U;
    parts.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${PALETTE.cream}" stroke="${OUTLINE}" stroke-width="2"/>`);
  }
  const seg = (a, b, widths) => {
    for (let i = 0; i < 6; i++) {
      const t0 = i / 6;
      const t1 = (i + 1) / 6;
      const w0 = widths[0].width + (widths[widths.length - 1].width - widths[0].width) * t0;
      parts.push(`<line x1="${a.x + (b.x - a.x) * t0}" y1="${a.y + (b.y - a.y) * t0}" x2="${a.x + (b.x - a.x) * t1}" y2="${a.y + (b.y - a.y) * t1}" stroke="${FILL}" stroke-width="${w0}" stroke-linecap="round"/>`);
    }
  };
  seg(d.shoulder, d.elbow, d.taper.upper);
  seg(d.elbow, d.hand, d.taper.fore);
  parts.push(`<circle cx="${d.elbow.x}" cy="${d.elbow.y}" r="5" fill="${OUTLINE}"/>`);
  parts.push(`<circle cx="${d.hand.x}" cy="${d.hand.y}" r="${d.handW / 2}" fill="${FILL}" stroke="${OUTLINE}" stroke-width="2.5"/>`);
  return parts.join("\n");
}

const PW = 300;
const PH = 300;
const panels = [];
panels.push(`<text x="20" y="34" font-family="sans-serif" font-size="20" fill="#20303a">Round 4: arms in every pose (U 128, trunk edge marked)</text>`);
panels.push(`<text x="20" y="56" font-family="sans-serif" font-size="13" fill="#5a6a72">rest, reach, carry, wave, hold. Dot marks the elbow. Paw disc is the descriptor hand width, 1.3 of limb width in every pose.</text>`);

function panel(x, y, d, label) {
  return `<g transform="translate(${x},${y})">
  <rect width="${PW}" height="${PH}" fill="#ffffff" stroke="#c9c2b4"/>
  <text x="10" y="20" font-family="sans-serif" font-size="13" fill="#20303a">${label}</text>
  <text x="10" y="38" font-family="sans-serif" font-size="11" fill="#5a6a72">shoulder ${d.shoulderDeg} deg, elbow ${d.elbowDeg} deg</text>
  <clipPath id="clip-${label}"><rect x="4" y="44" width="${PW - 8}" height="${PH - 48}"/></clipPath>
  <g clip-path="url(#clip-${label})"><g transform="translate(150,${d.pose === "wave" ? 215 : 110})">${drawArm(d)}</g></g>
  </g>`;
}

const poses = allArmPoses(milo);
poses.forEach((d, i) => {
  panels.push(panel(20 + i * (PW + 12), 70, d, d.pose));
});

function zoomPanel(x, y, d, label, focus, id) {
  const cy = 44 + (PH - 44) / 2;
  const inner = `<g transform="translate(${PW / 2 - focus.x * 3},${cy - focus.y * 3}) scale(3)">${drawArm(d)}</g>`;
  return `<g transform="translate(${x},${y})">
  <rect width="${PW}" height="${PH}" fill="#ffffff" stroke="#c9c2b4"/>
  <text x="10" y="20" font-family="sans-serif" font-size="13" fill="#20303a">${label}</text>
  <text x="10" y="38" font-family="sans-serif" font-size="11" fill="#5a6a72">3x zoom, same descriptor drawing</text>
  <clipPath id="zclip-${id}"><rect x="4" y="44" width="${PW - 8}" height="${PH - 48}"/></clipPath>
  <g clip-path="url(#zclip-${id})">${inner}</g>
  </g>`;
}

{
  const y = 70 + PH + 12;
  const carry = poses.find((d) => d.pose === "carry");
  const reach = poses.find((d) => d.pose === "reach");
  const hold = poses.find((d) => d.pose === "hold");
  panels.push(zoomPanel(20, y, carry, "zoom, carry elbow", carry.elbow, "carry"));
  panels.push(zoomPanel(20 + PW + 12, y, reach, "zoom, reach taper", { x: (reach.shoulder.x + reach.hand.x) / 2, y: (reach.shoulder.y + reach.hand.y) / 2 }, "reach"));
  panels.push(zoomPanel(20 + 2 * (PW + 12), y, hold, "zoom, hold hand", hold.hand, "hold"));
}

const sheetW = 20 * 2 + 5 * PW + 4 * 12;
const H = 70 + 2 * (PH + 12) + 16;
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
