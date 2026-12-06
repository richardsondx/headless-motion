// make-feet1-proof.mjs — Round 1 proof sheet: the foot in
// every state, drawn from the feet-states descriptors.
// Panels: stand in 3 views, the 8 walk phases, the sit pair,
// the step-up pair, for Milo; the sit pair and step up also
// for the widest factory character (fern). Zoom panels at 3x
// on the pre-swing (toe-off) foot, the sit feet, and the
// step-up lead foot: the same descriptor drawing, clipped and
// scaled, never a redraw.
//
// Usage: node tools/make-feet1-proof.mjs <out.svg> <out.png>
// Defaults: docs/proof/2026-12-06/feet-round1-sheet.svg and .png
import { writeFileSync, mkdirSync, existsSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { homedir } from "node:os";
import { chromium } from "playwright-core";
import { bodyPlan, PALETTE } from "../src/draw/body-plan.mjs";
import { footSVGParts } from "../src/draw/foot.mjs";
import { buildCharacters } from "../src/draw/factory.mjs";
import { FACTORY_SPECS } from "../src/draw/factory-fixtures.mjs";
import { sitFeet, standFeet, stepUpFeet, walkCycleFeet } from "../src/draw/feet-states.mjs";

const svgPath = process.argv[2] ?? "docs/proof/2026-12-06/feet-round1-sheet.svg";
const pngPath = process.argv[3] ?? "docs/proof/2026-12-06/feet-round1-sheet.png";

const milo = bodyPlan(128);
const fern = buildCharacters(FACTORY_SPECS).find((d) => d.spec.name === "fern");

function footGroup(d, x, y, scale = 1, liftPx = 0) {
  const parts = footSVGParts(d.foot, PALETTE);
  return `<g transform="translate(${x} ${y - liftPx}) scale(${scale})">${parts.outline}${parts.nearParts}</g>`;
}

function panel(x, y, w, h, label, sub, innerSvg, groundY) {
  return `<g>
  <rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#ffffff" stroke="#c9c2b4"/>
  <text x="${x + 10}" y="${y + 20}" font-family="sans-serif" font-size="13" fill="#20303a">${label}</text>
  <text x="${x + 10}" y="${y + 38}" font-family="sans-serif" font-size="11" fill="#5a6a72">${sub}</text>
  <line x1="${x + 8}" y1="${y + groundY}" x2="${x + w - 8}" y2="${y + groundY}" stroke="#8a9a92" stroke-width="2"/>
  ${innerSvg}
  </g>`;
}

function statePanel(x, y, w, h, d, label) {
  const groundY = h - 42;
  const innerSvg = footGroup(d, x + w / 2 - 10, y + groundY - d.foot.thickness, 1.6);
  return panel(x, y, w, h, label, `ankle ${d.ankleDeg} deg, contact ${d.contact}, toe ${d.toeDirDeg} deg`, innerSvg, groundY);
}

const panels = [];
const PW = 262;
const PH = 190;
// Row 1: stand, 3 views.
["front", "three-quarter", "profile"].forEach((view, i) => {
  panels.push(statePanel(20 + i * (PW + 12), 16, PW, PH, standFeet(milo, view, 1)[0], `stand, ${view}`));
});
// Row 2 and 3: walk, 8 phases.
walkCycleFeet(milo).forEach((d, i) => {
  const col = i % 4;
  const row = Math.floor(i / 4);
  panels.push(statePanel(20 + col * (PW + 12), 222 + row * (PH + 12), PW, PH, d, `walk, ${d.phase}`));
});
// Row 4: sit pair (Milo), sit pair (fern), step up (Milo).
function pairPanel(x, y, pair, label, sub) {
  const groundY = PH - 42;
  const a = footGroup(pair[0], x + PW / 2 - 52, y + groundY - pair[0].foot.thickness, 1.6);
  const b = footGroup(pair[1], x + PW / 2 + 52, y + groundY - pair[1].foot.thickness, 1.6);
  return panel(x, y, PW, PH, label, sub, a + b, groundY);
}
const sitMilo = sitFeet(milo);
panels.push(pairPanel(20, 640, sitMilo, "sit, Milo pair", `gap ${sitMilo[0].outlineGapU} of U, both flat`));
const sitFern = sitFeet(fern.plan);
panels.push(pairPanel(20 + PW + 12, 640, sitFern, "sit, fern pair", `gap ${sitFern[0].outlineGapU} of U, both flat`));
const step = stepUpFeet(milo);
{
  const groundY = PH - 42;
  const x = 20 + 2 * (PW + 12);
  const y = 640;
  const rise = 45;
  const stepBlock = `<rect x="${x + 118}" y="${y + groundY - rise}" width="${PW - 126}" height="${rise}" fill="#e8e2d4" stroke="#c9c2b4"/>`;
  const lead = footGroup(step[0], x + PW / 2 + 28, y + groundY - step[0].foot.thickness, 1.6, rise);
  const trail = footGroup(step[1], x + PW / 2 - 64, y + groundY - step[1].foot.thickness, 1.6);
  panels.push(panel(x, y, PW, PH, "step up, Milo", "lead +20 deg flat on step, trail -14 deg toe", stepBlock + trail + lead, groundY));
}
// Row 5: 3x zooms.
let zoomClip = 0;
function zoomPanel(x, y, d, label) {
  const groundY = PH - 42;
  const id = `zclip${zoomClip++}`;
  const innerSvg = footGroup(d, x + PW / 2 - 10, y + groundY - d.foot.thickness, 3.2);
  const clipped = `<clipPath id="${id}"><rect x="${x + 2}" y="${y + 44}" width="${PW - 4}" height="${PH - 46}"/></clipPath><g clip-path="url(#${id})">${innerSvg}</g>`;
  return panel(x, y, PW, PH, label, `ankle ${d.ankleDeg} deg, contact ${d.contact}`, clipped, groundY);
}
const toeOff = walkCycleFeet(milo).find((d) => d.phase === "pre-swing");
panels.push(zoomPanel(20, 846, toeOff, "zoom 3x: walk pre-swing foot"));
panels.push(pairPanel(20 + PW + 12, 846, sitMilo, "zoom panel: sit feet", `gap ${sitMilo[0].outlineGapU} of U`));
panels.push(zoomPanel(20 + 2 * (PW + 12), 846, step[0], "zoom 3x: step-up lead foot"));

const W = 20 + 4 * PW + 3 * 12 + 0; // first row uses 3 panels; width fits 4 walk panels
const sheetW = 20 + 4 * (PW + 12);
const H = 846 + PH + 16;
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
