// make-item9-proof.mjs — proof sheet for backlog item 9: skeleton
// previs of the 10 new clips at phases 0.25 / 0.5 / 0.75 and the 5
// named combinations at phase 0.5, all retargeted onto milo at
// H=200 and drawn from the retargeted joint angles (arms solved by
// the same formulas audit.mjs uses; legs drawn hip to foot).
// Usage: node tools/make-item9-proof.mjs <out.svg> <out.png>
import { writeFileSync, mkdirSync, existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { homedir } from "node:os";
import { chromium } from "playwright-core";
import { CLIPS, COMBINATIONS, clip, retarget, sampleCombination } from "../src/motion/clips.mjs";
import { checkAllClips } from "../src/motion/clips-check.mjs";

const svgPath = process.argv[2] ?? "docs/proof/2026-12-07/motion-clips-sheet.svg";
const pngPath = process.argv[3] ?? "docs/proof/2026-12-07/motion-clips-sheet.png";
const milo = JSON.parse(readFileSync(new URL("../tests/show/fixtures/character-milo.json", import.meta.url), "utf8"));
const nia = JSON.parse(readFileSync(new URL("../tests/show/fixtures/character-nia.json", import.meta.url), "utf8"));
const findings = checkAllClips([milo, nia]);
if (findings.length) throw new Error(`checker findings: ${JSON.stringify(findings.slice(0, 3))}`);

const H = 200;
const DEG = Math.PI / 180;
const bone = (id) => milo.rig.bones.find((b) => b.id === id).length * H;

function figure(state, ox, oy) {
  const hip = { x: state.root.x, y: state.root.y };
  const parts = [];
  const line = (a, b, color, w = 5) => parts.push(`<line x1="${ox + a.x}" y1="${oy + a.y}" x2="${ox + b.x}" y2="${oy + b.y}" stroke="${color}" stroke-width="${w}" stroke-linecap="round"/>`);
  for (const side of ["left", "right"]) {
    const sgn = side === "left" ? -1 : 1;
    const shoulder = { x: hip.x + sgn * 0.08 * H, y: hip.y - 0.18 * H };
    const arm = state.arms[side];
    if (arm.targetUnits) {
      const th1 = (arm.shoulderDeg + 90) * DEG;
      const elbow = { x: shoulder.x + bone("upperArm") * Math.cos(th1), y: shoulder.y + bone("upperArm") * Math.sin(th1) };
      const th2 = th1 + arm.elbowDeg * DEG;
      const hand = { x: elbow.x + bone("forearm") * Math.cos(th2), y: elbow.y + bone("forearm") * Math.sin(th2) };
      line(shoulder, elbow, "#20303a", 6); line(elbow, hand, "#20303a", 5);
      parts.push(`<circle cx="${ox + hand.x}" cy="${oy + hand.y}" r="4" fill="#c22f2f"/>`);
    }
    const leg = state.legs[side];
    const hipSide = { x: hip.x + sgn * 0.05 * H, y: hip.y };
    line(hipSide, leg.foot, side === "left" ? "#38618c" : "#7a4a21", 6);
    parts.push(`<circle cx="${ox + leg.foot.x}" cy="${oy + leg.foot.y}" r="3.5" fill="${leg.planted ? "#1d7a2f" : "#c22f2f"}"/>`);
  }
  const neck = { x: hip.x, y: hip.y - 0.18 * H };
  const headC = { x: hip.x + (state.head.turn ?? 0) * 20, y: hip.y - 0.34 * H };
  line({ x: hip.x - 0.08 * H, y: hip.y - 0.18 * H }, { x: hip.x + 0.08 * H, y: hip.y - 0.18 * H }, "#20303a", 6);
  line(hip, neck, "#20303a", 7);
  parts.push(`<circle cx="${ox + headC.x}" cy="${oy + headC.y}" r="${0.085 * H}" fill="none" stroke="#20303a" stroke-width="3"/>`);
  return parts.join("");
}

function panel(x, y, w, h, title, state) {
  // Centre the figure: hip sits at local (root.x, root.y); shift so
  // the rest hip (0,0) lands at panel centre, ground at +0.29H.
  const ox = x + w / 2;
  const oy = y + h / 2 - 10;
  const groundY = oy + 0.29 * H * 0.96 + 6;
  return `<g><rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#ffffff" stroke="#c9c2b4"/><line x1="${x + 6}" y1="${groundY}" x2="${x + w - 6}" y2="${groundY}" stroke="#20303a" stroke-width="1.5"/><text x="${x + 8}" y="${y + 18}" font-family="sans-serif" font-size="13" fill="#20303a">${title}</text>${figure(state, ox, oy)}</g>`;
}

const NEW_IDS = ["carry", "push", "pull", "climb", "jump", "fall", "dance", "wave", "look", "react"];
const PW = 300, PH = 240;
const panels = [];
NEW_IDS.forEach((id, i) => {
  const row = Math.floor(i / 2), col = i % 2;
  for (let k = 0; k < 3; k++) {
    const p = [0.25, 0.5, 0.75][k];
    const state = retarget(clip(id).sample(p), milo, H);
    panels.push(panel(16 + col * (PW * 3 + 24) + k * PW, 10 + row * (PH + 12), PW - 8, PH, `${id} @ ${p}`, state));
  }
});
const comboY = 10 + 5 * (PH + 12) + 8;
COMBINATIONS.forEach((combo, i) => {
  const state = retarget(sampleCombination(combo.id, 0.5), milo, H);
  panels.push(panel(16 + i * 366, comboY, 358, PH, `${combo.id} @ 0.5`, state));
});
const W = 16 * 2 + 2 * (PW * 3 + 24) - 24 + 8;
const HH = comboY + PH + 34;
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${HH}" viewBox="0 0 ${W} ${HH}"><rect width="${W}" height="${HH}" fill="#f4f1ea"/>${panels.join("\n")}<text x="16" y="${HH - 10}" font-family="sans-serif" font-size="14" fill="#20303a">21 clips, 5 combinations, checker findings 0 on milo and nia. Green foot = planted, red foot = lifted.</text></svg>`;
mkdirSync(dirname(svgPath), { recursive: true }); mkdirSync(dirname(pngPath), { recursive: true });
writeFileSync(svgPath, svg);
let browser;
try { browser = await chromium.launch(); } catch {
  const cache = join(homedir(), ".cache/ms-playwright"); let executablePath;
  for (const dir of readdirSync(cache).filter((d) => d.startsWith("chromium_headless_shell-")).sort().reverse()) {
    const p = join(cache, dir, "chrome-headless-shell-linux64/chrome-headless-shell");
    if (existsSync(p)) { executablePath = p; break; }
  }
  browser = await chromium.launch({ executablePath });
}
const page = await browser.newPage({ viewport: { width: W, height: HH } });
await page.setContent(svg);
await page.screenshot({ path: pngPath });
await browser.close();
console.log(`clips ${CLIPS.length} combinations ${COMBINATIONS.length} findings ${findings.length}`);
console.log(`wrote ${svgPath} and ${pngPath}`);
