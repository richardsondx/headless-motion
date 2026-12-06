// make-round5-proof.mjs — Round 5 proof sheet: Milo plus the
// 3 factory characters, each in the 6 integration poses,
// drawn from the integration assemblies (legs and arms as
// tapered polylines from the descriptors, feet as the foot
// polygon of the first feet descriptor, the paw at the arm's
// hand point). Zoom panels at 3x on the walk midswing foot
// and the carry rod grip, drawn from the same descriptors,
// clipped and scaled, never redrawn.
//
// Usage: node tools/make-round5-proof.mjs <out.svg> <out.png>
// Defaults: docs/proof/2026-12-06/integration-round5-sheet.svg and .png
import { writeFileSync, mkdirSync, existsSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { homedir } from "node:os";
import { chromium } from "playwright-core";
import { PALETTE } from "../src/draw/body-plan.mjs";
import { integrationCharacters, poseAssembly, INTEGRATION_POSES } from "../src/draw/integration.mjs";
import { walkCycleFeet } from "../src/draw/feet-states.mjs";
import { gripRodPaw } from "../src/draw/paws-hands.mjs";

const svgPath = process.argv[2] ?? "docs/proof/2026-12-06/integration-round5-sheet.svg";
const pngPath = process.argv[3] ?? "docs/proof/2026-12-06/integration-round5-sheet.png";

const OUTLINE = PALETTE.outline;
const characters = integrationCharacters();
const PW = 190, PH = 210, ZOOMH = 190;
const W = PW * INTEGRATION_POSES.length + 20;
const H = PH * characters.length + ZOOMH + 70;

function seg(a, b, w, color) {
  return `<line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" stroke="${color}" stroke-width="${w}" stroke-linecap="round"/>`;
}

function drawAssembly(a, plan, ox, oy, color) {
  const parts = [];
  const hip = { x: 0, y: 60 };
  for (const d of a.legs.slice(0, 4)) {
    const hipP = { x: hip.x + d.hip.x, y: hip.y };
    parts.push(seg(hipP, { x: d.knee.x, y: hip.y + d.knee.y - d.hip.y }, d.taper.thigh[0].width, color));
    parts.push(seg({ x: d.knee.x, y: hip.y + d.knee.y - d.hip.y }, { x: d.ankle.x, y: hip.y + d.ankle.y - d.hip.y }, d.taper.shin[0].width, color));
    const f = a.feet[0]?.foot;
    if (f && d === a.legs[0]) {
      const ax = d.ankle.x, ay = hip.y + d.ankle.y - d.hip.y;
      parts.push(`<polygon points="${f.polygon.map((p) => `${ax + p.x},${ay + p.y}`).join(" ")}" fill="${color}" stroke="${OUTLINE}" stroke-width="2"/>`);
    }
  }
  for (const d of a.arms) {
    const sh = { x: 20, y: 8 };
    parts.push(seg(sh, { x: sh.x + d.elbow.x, y: sh.y + d.elbow.y }, d.taper.upper[0].width, color));
    parts.push(seg({ x: sh.x + d.elbow.x, y: sh.y + d.elbow.y }, { x: sh.x + d.hand.x, y: sh.y + d.hand.y }, d.taper.fore[0].width, color));
    parts.push(`<circle cx="${sh.x + d.hand.x}" cy="${sh.y + d.hand.y}" r="${d.handW / 2}" fill="${color}" stroke="${OUTLINE}" stroke-width="2"/>`);
  }
  parts.push(`<circle cx="0" cy="-24" r="26" fill="${color}" stroke="${OUTLINE}" stroke-width="2.5"/>`);
  return `<g transform="translate(${ox + PW / 2} ${oy + 34}) scale(0.58)">${parts.join("\n")}</g>`;
}

const panels = [];
characters.forEach((ch, ri) => {
  INTEGRATION_POSES.forEach((pose, ci) => {
    const ox = 10 + ci * PW, oy = 10 + ri * PH;
    panels.push(`<rect x="${ox}" y="${oy}" width="${PW - 8}" height="${PH - 8}" fill="white" stroke="${OUTLINE}" stroke-width="1"/>`);
    panels.push(`<text x="${ox + 8}" y="${oy + 16}" font-family="sans-serif" font-size="12" fill="${OUTLINE}">${ch.name} · ${pose}</text>`);
    panels.push(drawAssembly(poseAssembly(ch.plan, pose), ch.plan, ox, oy + (pose === "wave" ? 30 : 0), ch.def ? ch.def.palette.orange : PALETTE.orange));
  });
});

// Zoom 1: the walk midswing foot at 3x (foot polygon of the
// midswing feet descriptor, scaled).
const milo = characters[0].plan;
const mid = walkCycleFeet(milo).find((d) => d.phase === "midswing");
const zy = 10 + characters.length * PH + 30;
panels.push(`<text x="10" y="${zy - 8}" font-family="sans-serif" font-size="13" fill="${OUTLINE}">3x zoom: walk midswing foot (ankle ${mid.ankleDeg} deg, contact ${mid.contact})</text>`);
panels.push(`<g transform="translate(60 ${zy + 60}) scale(3)">` +
  `<polygon points="${mid.foot.polygon.map((p) => `${p.x},${p.y}`).join(" ")}" fill="${PALETTE.orange}" stroke="${OUTLINE}" stroke-width="1"/>` +
  `<circle cx="0" cy="0" r="2.5" fill="${OUTLINE}"/></g>`);
// Zoom 2: the carry rod grip at 3x (fingers and thumb of the
// grip descriptor, scaled).
const grip = gripRodPaw(milo);
const zx = W / 2;
panels.push(`<text x="${zx}" y="${zy - 8}" font-family="sans-serif" font-size="13" fill="${OUTLINE}">3x zoom: carry rod grip (4 fingers over the rod, thumb opposite)</text>`);
panels.push(`<g transform="translate(${zx + 130} ${zy + 60}) scale(3)">` +
  `<line x1="-30" y1="7" x2="30" y2="-7" stroke="${OUTLINE}" stroke-width="${grip.rod.r}"/>` +
  grip.fingers.map((f) => `<rect x="${f.x - f.halfAlong}" y="${f.y - f.halfAcross / 2}" width="${f.halfAlong * 2}" height="${f.halfAcross}" rx="4" fill="${PALETTE.orange}" stroke="${OUTLINE}" stroke-width="0.8" transform="rotate(${f.angleDeg - 90} ${f.x} ${f.y})"/>`).join("") +
  `<rect x="${grip.thumb.x - grip.thumb.halfAlong}" y="${grip.thumb.y - grip.thumb.halfAcross / 2}" width="${grip.thumb.halfAlong * 2}" height="${grip.thumb.halfAcross}" rx="4" fill="${PALETTE.cream}" stroke="${OUTLINE}" stroke-width="0.8" transform="rotate(${grip.thumb.angleDeg - 90} ${grip.thumb.x} ${grip.thumb.y})"/>` +
  `</g>`);

const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><rect width="${W}" height="${H}" fill="#f7f3ea"/>${panels.join("\n")}</svg>`;
mkdirSync(dirname(svgPath), { recursive: true });
writeFileSync(svgPath, svg);
mkdirSync(dirname(pngPath), { recursive: true });

function findChromium() {
  const candidates = [];
  const cache = join(homedir(), ".cache", "ms-playwright");
  if (existsSync(cache)) {
    for (const d of readdirSync(cache)) {
      if (d.startsWith("chromium")) {
        candidates.push(join(cache, d, "chrome-linux", "chrome"), join(cache, d, "chrome-linux64", "chrome"));
      }
    }
  }
  candidates.push("/usr/bin/chromium", "/usr/bin/chromium-browser", "/usr/bin/google-chrome");
  return candidates.find((c) => existsSync(c));
}
const browser = await chromium.launch({ executablePath: findChromium(), args: ["--no-sandbox"] });
const page = await browser.newPage({ viewport: { width: W, height: H } });
await page.setContent(svg.replace("<svg ", `<svg width="${W}" height="${H}" `));
await page.screenshot({ path: pngPath });
await browser.close();
console.log(`wrote ${svgPath} and ${pngPath}`);
