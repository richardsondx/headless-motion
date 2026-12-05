// make-dv4-proof.mjs — renders the DV-4 proof sheet: the tiger
// markings at rest, under full squash, under full stretch, in
// the sit fishing pose at head turn 0.85, and the legacy
// fixed-coordinate stripes over a squashed pose (the before
// case: anchors left behind, trunk ends outside the silhouette).
// Output: an SVG and a PNG.
//
// Usage: node tools/make-dv4-proof.mjs <out.svg> <out.png>
import { writeFileSync } from "node:fs";
import { chromium } from "playwright-core";
import { bodyPlan, PALETTE } from "../src/draw/body-plan.mjs";
import { rig, posePreset } from "../src/draw/rig.mjs";
import { face } from "../src/draw/face.mjs";
import { renderCharacter } from "../src/draw/render.mjs";
import { TIGER_MARKINGS, legacyMarkings, markingSVG } from "../src/draw/marking.mjs";

const [svgPath, pngPath] = process.argv.slice(2);
if (!svgPath || !pngPath) throw new Error("usage: make-dv4-proof.mjs <out.svg> <out.png>");

const plan = bodyPlan(128);
const stand = posePreset("stand").params;
const sit = posePreset("sit").params;

function character(params, opts = {}) {
  const posed = rig(plan, params);
  const faceResult = face(posed.head, posed.view, "neutral");
  const { svg } = renderCharacter(plan, posed, faceResult, opts);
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

const rest = character(stand, { markings: TIGER_MARKINGS });
const squash = character({ ...stand, squashStretch: 0 }, { markings: TIGER_MARKINGS });
const stretch = character({ ...stand, squashStretch: 1 }, { markings: TIGER_MARKINGS });
const fishing = character({ ...sit, headTurn: 0.85, bodyTurn: 0.15 }, { markings: TIGER_MARKINGS });
// Legacy before-case: squashed character, stripes frozen at the
// rest-pose figure coordinates, drawn in red so the slide and
// the outside ends read at sheet size.
const legacyPose = { ...stand, squashStretch: 0 };
const legacyInner = character(legacyPose) + "\n" + markingSVG(legacyMarkings(plan), { ...PALETTE, outline: "#c0392b" });

const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1140" height="1060" viewBox="0 0 1140 1060">
<rect width="1140" height="1060" fill="#f4f1ea"/>
${panel(20, 10, 360, 500, "stand rest: engine markings", rest)}
${panel(390, 10, 360, 500, "squash 0: markings ride the trunk", squash)}
${panel(760, 10, 360, 500, "stretch 1: markings ride", stretch)}
${panel(20, 530, 540, 500, "sit, head turn 0.85: fishing pose", fishing, 0.72, 270, 440)}
${panel(580, 530, 540, 500, "before: legacy stripes (red), squashed pose", legacyInner, 0.72, 270, 440)}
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
