// make-dv6-proof.mjs — renders the DV-6 proof sheet: the milo
// family, the heavy family, and the third character (the lean
// lookout, milo overrides from the one-line description), each
// standing and at head turn 0.55. All three draw through the
// same renderCharacter path, parameters only. Output: an SVG
// and a PNG.
//
// Usage: node tools/make-dv6-proof.mjs <out.svg> <out.png>
import { writeFileSync } from "node:fs";
import { chromium } from "playwright-core";
import { bodyPlan } from "../src/draw/body-plan.mjs";
import { buildThirdCharacter } from "../src/draw/body-family-fixtures.mjs";
import { rig, posePreset } from "../src/draw/rig.mjs";
import { faceAtTurn } from "../src/draw/face.mjs";
import { renderCharacter } from "../src/draw/render.mjs";

const [svgPath, pngPath] = process.argv.slice(2);
if (!svgPath || !pngPath) throw new Error("usage: make-dv6-proof.mjs <out.svg> <out.png>");

const stand = posePreset("stand").params;

function character(plan, headTurn) {
  const posed = rig(plan, { ...stand, headTurn });
  const head = { ...posed.head, muzzleScale: plan.muzzleScale };
  const f = faceAtTurn(head, headTurn, "neutral");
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

const milo = bodyPlan(128);
const heavy = bodyPlan(128, { family: "heavy" });
const lookout = buildThirdCharacter(128).plan;

const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1140" height="1060" viewBox="0 0 1140 1060">
<rect width="1140" height="1060" fill="#f4f1ea"/>
${panel(20, 10, 360, 500, "milo family, stand", character(milo, 0))}
${panel(390, 10, 360, 500, "heavy family, stand", character(heavy, 0))}
${panel(760, 10, 360, 500, "third: lean lookout, stand", character(lookout, 0))}
${panel(20, 530, 360, 500, "milo family, turn 0.55", character(milo, 0.55))}
${panel(390, 530, 360, 500, "heavy family, turn 0.55", character(heavy, 0.55))}
${panel(760, 530, 360, 500, "third: lean lookout, turn 0.55", character(lookout, 0.55))}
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
