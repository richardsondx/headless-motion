// make-dv5-proof.mjs — renders the DV-5 proof sheet: the full
// character at head turns 0, 0.3, 0.55, 0.85 and 1.0 with the
// new turn ears (ear bases migrate on the turned outline, the
// far ear foreshortens, the far brow foreshortens, the far
// whiskers fade), plus one before panel: the head at turn 0.85
// wearing the legacy static front ears. Output: an SVG and a PNG.
//
// Usage: node tools/make-dv5-proof.mjs <out.svg> <out.png>
import { writeFileSync } from "node:fs";
import { chromium } from "playwright-core";
import { bodyPlan, PALETTE } from "../src/draw/body-plan.mjs";
import { rig, posePreset } from "../src/draw/rig.mjs";
import { faceAtTurn, faceSVG } from "../src/draw/face.mjs";
import { renderCharacter } from "../src/draw/render.mjs";
import { headPath, earPaths, LAYOUT } from "../src/draw/part.mjs";

const [svgPath, pngPath] = process.argv.slice(2);
if (!svgPath || !pngPath) throw new Error("usage: make-dv5-proof.mjs <out.svg> <out.png>");

const plan = bodyPlan(128);
const stand = posePreset("stand").params;

function character(headTurn) {
  const posed = rig(plan, { ...stand, headTurn });
  const f = faceAtTurn(posed.head, headTurn, "surprised");
  const faceResult = {
    marks: f.marks,
    count: f.marks.filter((m) => m.kind !== "brow").length,
    view: posed.view,
    expression: f.expression,
  };
  const { svg } = renderCharacter(plan, posed, faceResult);
  return svg.replace(/^<svg[^>]*>/, "").replace(/<\/svg>\s*$/, "");
}

function panel(x, y, w, h, label, inner, scale = 0.72, dx = 185, dy = 440) {
  return `<g>
  <rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#ffffff" stroke="#c9c2b4"/>
  <text x="${x + 14}" y="${y + 24}" font-family="sans-serif" font-size="15" fill="#20303a">${label}</text>
  <g transform="translate(${x + dx} ${y + dy}) scale(${scale})">
  ${inner}
  </g>
  </g>`;
}

// Before case: head at turn 0.85 built by hand from the turned
// head outline, the LEGACY static front ears (earPaths with no
// turn), and the turn face marks, in figure coordinates. The
// ears keep their front positions and front widths on a turned
// head: that is the DV-5 fault in one panel.
const strokeAttrs = `fill="${PALETTE.orange}" stroke="${PALETTE.outline}" stroke-width="${plan.outline * 2}" stroke-linejoin="round" paint-order="stroke"`;
const restHead = { cx: LAYOUT.head.cx * plan.U, cy: LAYOUT.head.cy * plan.U, w: plan.headW };
const beforeFace = faceAtTurn(restHead, 0.85, "surprised");
const before = [
  ...earPaths(plan, 0).map((e) => `<path d="${e.d}" ${strokeAttrs}/>`),
  ...headPath(plan, 0.85).map((s) => `<path d="${s.d}" ${strokeAttrs}/>`),
  faceSVG(beforeFace.marks, PALETTE),
].join("\n");

const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1140" height="1060" viewBox="0 0 1140 1060">
<rect width="1140" height="1060" fill="#f4f1ea"/>
${panel(20, 10, 360, 500, "head turn 0", character(0))}
${panel(390, 10, 360, 500, "head turn 0.3", character(0.3))}
${panel(760, 10, 360, 500, "head turn 0.55", character(0.55))}
${panel(20, 530, 360, 500, "head turn 0.85", character(0.85))}
${panel(390, 530, 360, 500, "head turn 1.0", character(1))}
${panel(760, 530, 360, 500, "before: turn 0.85, legacy static ears", before)}
</svg>`;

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
const page = await browser.newPage({ viewport: { width: 1140, height: 1060 } });
await page.setContent(svg.replace("<svg ", '<svg width="1140" height="1060" '));
await page.screenshot({ path: pngPath });
await browser.close();
console.log(`wrote ${svgPath} and ${pngPath}`);
