// make-legs2-proof.mjs — Round 2 proof sheet: the leg in
// every state, drawn from the legs descriptors as tapered
// outlines (width at each joint from the descriptor taper).
// Panels: stand pair, sit fold, kneel, the 8 walk phases.
// Zoom panels at 3x on the sit knee and the midswing knee:
// the same descriptor drawing, clipped and scaled, never a
// redraw.
//
// Usage: node tools/make-legs2-proof.mjs <out.svg> <out.png>
// Defaults: docs/proof/2026-12-06/legs-round2-sheet.svg and .png
import { writeFileSync, mkdirSync, existsSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { homedir } from "node:os";
import { chromium } from "playwright-core";
import { bodyPlan, PALETTE } from "../src/draw/body-plan.mjs";
import { kneelLeg, sitLegs, standLegs, walkCycleLegs } from "../src/draw/legs.mjs";

const svgPath = process.argv[2] ?? "docs/proof/2026-12-06/legs-round2-sheet.svg";
const pngPath = process.argv[3] ?? "docs/proof/2026-12-06/legs-round2-sheet.png";

const milo = bodyPlan(128);
const OUTLINE = PALETTE.outline;
const FILL = PALETTE.orange;

// Tapered outline polygon for one leg descriptor, in its own
// joint coordinates: sample both segments at the taper sample
// points, offset each spine point by half the width.
function legPolygon(d) {
  const spine = [];
  const seg = (a, b, taper) => {
    taper.forEach((s, i) => {
      if (i === 0 && spine.length) return;
      spine.push({ x: a.x + (b.x - a.x) * s.t, y: a.y + (b.y - a.y) * s.t, w: s.width });
    });
  };
  seg(d.hip, d.knee, d.taper.thigh);
  {
    const dx = d.knee.x - d.hip.x;
    const dy = d.knee.y - d.hip.y;
    const len = Math.hypot(dx, dy) || 1;
    spine.unshift({ x: d.hip.x - (dx / len) * spine[0].w * 0.5, y: d.hip.y - (dy / len) * spine[0].w * 0.5, w: spine[0].w });
  }
  seg(d.knee, d.ankle, d.taper.shin);
  const side = (sign) =>
    spine.map((p, i) => {
      const q = spine[Math.min(i + 1, spine.length - 1)];
      const pv = i === 0 ? q : spine[i - 1];
      let dx = q.x - pv.x;
      let dy = q.y - pv.y;
      const len = Math.hypot(dx, dy) || 1;
      dx /= len;
      dy /= len;
      return `${(p.x + sign * -dy * (p.w / 2)).toFixed(1)},${(p.y + sign * dx * (p.w / 2)).toFixed(1)}`;
    });
  const left = side(1);
  const right = side(-1).reverse();
  const kneeDot = `<circle cx="${d.knee.x}" cy="${d.knee.y}" r="4" fill="${PALETTE.nose}"/>`;
  return `<polygon points="${[...left, ...right].join(" ")}" fill="${FILL}" stroke="${OUTLINE}" stroke-width="3"/>${kneeDot}`;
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

// Place a leg so its lowest joint sits on the ground line.
function placed(d, cx, groundAbsY, scale = 1) {
  const base = Math.max(d.hip.y, d.knee.y, d.ankle.y);
  return `<g transform="translate(${cx} ${groundAbsY}) scale(${scale}) translate(${-d.hip.x} ${-base})">${legPolygon(d)}</g>`;
}

const panels = [];
const PW = 196;
const PH = 210;
const groundY = PH - 30;

// Row 1: stand pair (front: two straight legs side by side),
// sit fold (profile), kneel (profile).
{
  const pair = standLegs(milo);
  const inner = pair.map((d) => placed(d, 20 + PW / 2, 16 + groundY, 0.62)).join("");
  // Recentring: the pair hips sit at +-0.18U around 0; placed()
  // centres each hip, so shift by the hip offset at scale.
  const shifted = pair
    .map((d) => `<g transform="translate(${20 + PW / 2 + d.hip.x * 0.62} ${16 + groundY}) scale(0.62) translate(0 ${-Math.max(d.hip.y, d.knee.y, d.ankle.y)})">${legPolygon(d)}</g>`)
    .join("");
  panels.push(panel(20, 16, PW, PH, "stand, pair", "knee 0 deg, taper 1.00 to 0.80", shifted || inner, groundY));
}
{
  const sit = sitLegs(milo)[1];
  const inner = `<g transform="translate(${20 + PW + 12 + 60} ${16 + groundY}) scale(0.62) translate(${-sit.knee.x} ${-sit.ankle.y})">${legPolygon(sit)}</g>`;
  panels.push(panel(20 + PW + 12, 16, PW, PH, "sit, fold", "knee 90 deg, thigh flat, shin down", inner, groundY));
}
{
  const kneel = kneelLeg(milo);
  const inner = `<g transform="translate(${20 + 2 * (PW + 12) + PW / 2} ${16 + groundY}) scale(0.62) translate(${-kneel.knee.x} ${-kneel.knee.y})">${legPolygon(kneel)}</g>`;
  panels.push(panel(20 + 2 * (PW + 12), 16, PW, PH, "kneel, on heels", "knee 135 deg, shin flat back", inner, groundY));
}
// Rows 2 and 3: walk, 8 phases.
walkCycleLegs(milo).forEach((d, i) => {
  const col = i % 4;
  const row = Math.floor(i / 4);
  const x = 20 + col * (PW + 12);
  const y = 242 + row * (PH + 12);
  const inner = placed(d, x + PW / 2 - 20, y + groundY, 0.62);
  panels.push(panel(x, y, PW, PH, `walk, ${d.phase}`, `hip ${d.hipDeg} deg, knee ${d.kneeDeg} deg`, inner, groundY));
});
// Row 4: zooms at 3x on the sit knee and the midswing knee.
function zoomPanel(x, y, d, label) {
  const scale = 0.62 * 3;
  const inner = `<g transform="translate(${x + PW / 2} ${y + PH / 2 + 20}) scale(${scale}) translate(${-d.knee.x} ${-d.knee.y})">${legPolygon(d)}</g>`;
  return `<g>
  <rect x="${x}" y="${y}" width="${PW}" height="${PH}" fill="#ffffff" stroke="#c9c2b4"/>
  <text x="${x + 10}" y="${y + 20}" font-family="sans-serif" font-size="13" fill="#20303a">${label}</text>
  <text x="${x + 10}" y="${y + 38}" font-family="sans-serif" font-size="11" fill="#5a6a72">3x zoom, knee marked</text>
  <clipPath id="clip-${x}"><rect x="${x + 4}" y="${y + 44}" width="${PW - 8}" height="${PH - 48}"/></clipPath>
  <g clip-path="url(#clip-${x})">${inner}</g>
  </g>`;
}
{
  const y = 242 + 2 * (PH + 12);
  panels.push(zoomPanel(20, y, sitLegs(milo)[1], "zoom, sit knee"));
  panels.push(zoomPanel(20 + PW + 12, y, walkCycleLegs(milo)[6], "zoom, midswing knee"));
  panels.push(zoomPanel(20 + 2 * (PW + 12), y, kneelLeg(milo), "zoom, kneel fold"));
}

const sheetW = 20 * 2 + 4 * PW + 3 * 12;
const H = 242 + 3 * (PH + 12) + 16;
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
