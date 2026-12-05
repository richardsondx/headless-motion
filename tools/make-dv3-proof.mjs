// make-dv3-proof.mjs — renders the DV-3 proof sheet: stand
// front, stand side (profile foot yaw), one walk frame, and
// the sit fixture before (legacy feet, old converging ankles)
// and after (foot model, named side by side ankles). Output:
// an SVG and a PNG.
//
// Usage: node tools/make-dv3-proof.mjs <out.svg> <out.png>
import { writeFileSync } from "node:fs";
import { chromium } from "playwright-core";
import { bodyPlan, PALETTE } from "../src/draw/body-plan.mjs";
import { rig, posePreset } from "../src/draw/rig.mjs";
import { footAt, legacyFoot, footSVGParts } from "../src/draw/foot.mjs";
import { LAYOUT } from "../src/draw/part.mjs";

const [svgPath, pngPath] = process.argv.slice(2);
if (!svgPath || !pngPath) throw new Error("usage: make-dv3-proof.mjs <out.svg> <out.png>");

const plan = bodyPlan(192); // larger unit so the feet read at sheet size
const scale = plan.U / 128;
const S = (p) => ({ x: Math.round(p.x * scale * 10) / 10, y: Math.round(p.y * scale * 10) / 10 });

// One panel: feet drawn in scaled figure coordinates, shifted
// by (cx, cy) inside the panel box so the span is centred.
function panel(x, y, w, h, label, feet, groundFigY, cx, cy, lineFrom = -170, lineTo = 170) {
  const parts = feet.map((f) => {
    const moved = { ...f, ankle: S(f.ankle), heel: S(f.heel), toe: S(f.toe), polygon: f.polygon.map(S) };
    const p = footSVGParts(moved, PALETTE);
    return p.outline + "\n" + p.nearParts;
  });
  const gy = Math.round(groundFigY * scale);
  return `<g>
  <rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#ffffff" stroke="#c9c2b4"/>
  <text x="${x + 16}" y="${y + 24}" font-family="sans-serif" font-size="16" fill="#20303a">${label}</text>
  <g transform="translate(${x + cx} ${y + cy})">
  <line x1="${lineFrom}" y1="${gy}" x2="${lineTo}" y2="${gy}" stroke="#999999" stroke-width="4"/>
  ${parts.join("\n")}
  </g>
  </g>`;
}

// Stand front: both feet from the stand preset, front view.
const stand = rig(plan, posePreset("stand").params);
const standFeet = ["left", "right"].map((side) =>
  footAt(plan, stand.legs[side].ankle, { side: side === "left" ? -1 : 1, view: "front", footBottomY: stand.legs[side].footBottomY, planted: true }),
);
// Stand side: one profile foot, yaw along the facing direction.
const sideFoot = footAt(plan, stand.legs.right.ankle, { side: 1, view: "profile", travelDeg: 0, footBottomY: stand.legs.right.footBottomY, planted: true });
// Walk frame: the planted right foot of the walk preset, profile.
const walk = rig(plan, posePreset("walk").params);
const walkFoot = footAt(plan, walk.legs.right.ankle, { side: 1, view: "profile", travelDeg: 0, footBottomY: walk.legs.right.footBottomY, planted: true });
// Sit before: legacy feet on the old converging ankles.
const sit = rig(plan, posePreset("sit").params);
const oldAnkle = (layoutX, side) => ({
  x: Math.round((layoutX * plan.U - side * 0.2 * plan.U) * 10) / 10,
  y: sit.legs.left.ankle.y,
});
const sitBefore = [
  legacyFoot(plan, oldAnkle(LAYOUT.legLeft.x, -1), { side: "left", footBottomY: sit.legs.left.footBottomY }),
  legacyFoot(plan, oldAnkle(LAYOUT.legRight.x, 1), { side: "right", footBottomY: sit.legs.right.footBottomY }),
];
// Sit after: foot model on the fixed rig ankles.
const sitAfter = ["left", "right"].map((side) =>
  footAt(plan, sit.legs[side].ankle, { side: side === "left" ? -1 : 1, view: "front", footBottomY: sit.legs[side].footBottomY }),
);

const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="760" height="820" viewBox="0 0 760 820">
<rect width="760" height="820" fill="#f4f1ea"/>
${panel(20, 10, 350, 250, "stand front: yaw 100 / 80 deg, splayed", standFeet, stand.legs.left.footBottomY, 175, 120)}
${panel(390, 10, 350, 250, "stand side: profile foot, yaw 0 deg", [sideFoot], sideFoot.bottomY, 105, 120, -60, 200)}
${panel(20, 280, 350, 250, "walk frame: planted foot, yaw 0 deg", [walkFoot], walkFoot.bottomY, 105, 120, -60, 200)}
${panel(390, 280, 350, 250, "sit before: legacy feet merge (fails)", sitBefore, sit.legs.left.footBottomY, 175, 100)}
${panel(20, 550, 720, 250, "sit after: feet side by side, ankle gap 0.52 of U (passes)", sitAfter, sitAfter[0].bottomY, 360, 100)}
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
const page = await browser.newPage({ viewport: { width: 760, height: 820 } });
await page.setContent(svg.replace("<svg ", '<svg width="760" height="820" '));
await page.screenshot({ path: pngPath });
await browser.close();
console.log(`wrote ${svgPath} and ${pngPath}`);
