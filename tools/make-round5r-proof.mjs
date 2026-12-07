// make-round5r-proof.mjs — Round 5 rework proof sheet (Owner
// Correction 6): Milo plus the 3 factory characters, each in
// the 6 poses, as REAL renders from the character pipeline
// (rig -> face -> renderCharacter / renderFactoryCharacter),
// nested into the sheet unchanged, never redrawn. Zoom panels
// at 3x crop the same renders: the walk lifted foot and the
// carry hands. A results strip under each row states the
// render checker's verdict for that character.
//
// Usage: node tools/make-round5r-proof.mjs <out.svg> <out.png>
// Defaults: docs/proof/2026-12-06/integration-real-round5-sheet.svg and .png
import { writeFileSync, mkdirSync, existsSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { homedir } from "node:os";
import { chromium } from "playwright-core";
import { PALETTE } from "../src/draw/body-plan.mjs";
import { REAL_POSES, allRealRenders, realCharacters } from "../src/draw/integration-real.mjs";
import { checkRealCharacter } from "../src/draw/integration-real-check.mjs";

const svgPath = process.argv[2] ?? "docs/proof/2026-12-06/integration-real-round5-sheet.svg";
const pngPath = process.argv[3] ?? "docs/proof/2026-12-06/integration-real-round5-sheet.png";

const OUTLINE = PALETTE.outline;
const characters = realCharacters();
const PW = 250, PH = 300, ZOOMH = 230;
const W = PW * REAL_POSES.length + 20;
const H = PH * characters.length + ZOOMH + 80;

function innerOf(svg) {
  const start = svg.indexOf(">", svg.indexOf("<svg")) + 1;
  const end = svg.lastIndexOf("</svg>");
  return svg.slice(start, end);
}

const panels = [];
const verdicts = [];
characters.forEach((ch, ri) => {
  const renders = allRealRenders(ch);
  const findings = checkRealCharacter(ch, renders);
  verdicts.push(`${ch.name}: ${findings.length} findings in 6 poses`);
  renders.forEach((r, ci) => {
    const ox = 10 + ci * PW, oy = 10 + ri * PH;
    panels.push(`<rect x="${ox}" y="${oy}" width="${PW - 8}" height="${PH - 8}" fill="white" stroke="${OUTLINE}" stroke-width="1"/>`);
    panels.push(`<text x="${ox + 8}" y="${oy + 17}" font-family="sans-serif" font-size="13" fill="${OUTLINE}">${ch.name} · ${r.pose}</text>`);
    panels.push(`<svg x="${ox + 4}" y="${oy + 22}" width="${PW - 16}" height="${PH - 48}" viewBox="${r.viewBox}" preserveAspectRatio="xMidYMid meet">${innerOf(r.svg)}</svg>`);
  });
});

// Zoom 1: Milo walk, cropped on the lifted (left) ankle at 3x
// scale relative to the panel fit: the crop box is one third
// of the panel's view, centred on the ankle from the layers.
const miloWalk = allRealRenders(characters[0]).find((r) => r.pose === "walk");
const lifted = miloWalk.layers.find((l) => l.part === "legs").legs.find((l) => !l.planted);
const zy = 10 + characters.length * PH + 34;
const crop1 = `${Math.round(lifted.ankle.x - 50)} ${Math.round(lifted.ankle.y - 35)} 120 120`;
panels.push(`<text x="10" y="${zy - 10}" font-family="sans-serif" font-size="13" fill="${OUTLINE}">3x zoom: milo walk lifted foot (ankle pitch ${lifted.footPitchDeg} deg, toe forward)</text>`);
panels.push(`<rect x="10" y="${zy}" width="200" height="200" fill="white" stroke="${OUTLINE}"/>`);
panels.push(`<svg x="10" y="${zy}" width="200" height="200" viewBox="${crop1}">${innerOf(miloWalk.svg)}</svg>`);

// Zoom 2: pip carry, cropped on the right hand and its paw.
const pipCarry = allRealRenders(characters[1]).find((r) => r.pose === "carry");
const handR = pipCarry.layers.find((l) => l.part === "arms").arms.find((a) => a.side === "right").hand;
const crop2 = `${Math.round(handR.x - 60)} ${Math.round(handR.y - 60)} 120 120`;
panels.push(`<text x="440" y="${zy - 10}" font-family="sans-serif" font-size="13" fill="${OUTLINE}">3x zoom: pip carry right hand (paw with toe lines at the hand)</text>`);
panels.push(`<rect x="440" y="${zy}" width="200" height="200" fill="white" stroke="${OUTLINE}"/>`);
panels.push(`<svg x="440" y="${zy}" width="200" height="200" viewBox="${crop2}">${innerOf(pipCarry.svg)}</svg>`);

// Results strip: the render checker verdict per character.
panels.push(`<text x="700" y="${zy + 30}" font-family="sans-serif" font-size="14" fill="${OUTLINE}">Render checker, all 6 poses per character:</text>`);
verdicts.forEach((v, i) => {
  panels.push(`<text x="700" y="${zy + 58 + i * 24}" font-family="sans-serif" font-size="14" fill="${OUTLINE}">${v}</text>`);
});
panels.push(`<text x="700" y="${zy + 170}" font-family="sans-serif" font-size="12" fill="${OUTLINE}">Real pipeline renders: face, ears, tail, markings, clothing graded per pose (IDENTITY).</text>`);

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
  return candidates.find((c) => existsSync(c));
}

const browser = await chromium.launch({ executablePath: findChromium(), args: ["--no-sandbox"] });
const page = await browser.newPage({ viewport: { width: W, height: H } });
await page.setContent(`<body style="margin:0">${svg}</body>`);
await page.screenshot({ path: pngPath });
await browser.close();
console.log(`wrote ${svgPath} and ${pngPath}; verdicts: ${verdicts.join("; ")}`);
