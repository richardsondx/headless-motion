// build-tiger-fishing.mjs — the tiger fishing scene, rebuilt on
// the DV-4 marking layer.
//
// First built Dec 4, 2026 as a scratch build whose stripes were
// scene-level strokes added by the build script in fixed figure
// coordinates. This rebuild is the DV-4 pass bar in scene form:
// the character is drawn by renderCharacter with the
// TIGER_MARKINGS spec, the engine marking layer draws every
// stripe, and this script contains no stripe geometry of its
// own. The setting, rod, line, and bobber stay scene-level SVG,
// as they were.
//
// Usage: node tools/build-tiger-fishing.mjs [outDir]
// Writes <outDir>/scene.json and <outDir>/frames/f000.svg ..
// f071.svg, then validates the scene with the engine CLI.

import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { bodyPlan, rig, face, renderCharacter, posePreset } from "../src/draw/index.mjs";
import { TIGER_MARKINGS } from "../src/draw/marking.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, "..");

const FPS = 24;
const FRAMES = 72; // 3 seconds.
const W = 1920;
const H = 1080;
const INK = "#000b39";
const U = 128;

const r1 = (n) => Math.round(n * 10) / 10;

function backgroundSVG() {
  return `
<defs>
  <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#8fd4ff"/><stop offset="1" stop-color="#e8f8ff"/>
  </linearGradient>
  <linearGradient id="water" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#57b6e8"/><stop offset="1" stop-color="#2f8fc9"/>
  </linearGradient>
</defs>
<rect x="0" y="0" width="${W}" height="${H}" fill="url(#sky)"/>
<circle cx="1690" cy="150" r="62" fill="#ffd94d"/>
<g fill="#ffffff" opacity="0.9">
  <ellipse cx="350" cy="150" rx="120" ry="34"/>
  <ellipse cx="430" cy="128" rx="80" ry="28"/>
  <ellipse cx="1250" cy="105" rx="100" ry="26"/>
  <ellipse cx="1320" cy="88" rx="62" ry="20"/>
</g>
<path d="M0 700 L0 565 Q 420 505 860 560 T 1920 545 L1920 700 Z" fill="#8fce7a"/>
<rect x="0" y="690" width="${W}" height="${H - 690}" fill="url(#water)"/>
<g stroke="#bfe6fa" stroke-width="5" stroke-linecap="round" opacity="0.7">
  <path d="M980 790 q 40 -8 84 0" fill="none"/>
  <path d="M1420 880 q 40 -8 84 0" fill="none"/>
  <path d="M1150 960 q 40 -8 84 0" fill="none"/>
  <path d="M1650 780 q 40 -8 84 0" fill="none"/>
</g>
<path d="M0 640 Q 420 655 700 690 Q 790 702 806 742 Q 700 806 380 832 Q 150 848 0 852 Z" fill="#69b45e" stroke="${INK}" stroke-width="5"/>
<g>
  <rect x="98" y="330" width="42" height="330" rx="14" fill="#8a5a33" stroke="${INK}" stroke-width="5"/>
  <circle cx="72" cy="268" r="82" fill="#4e9b47" stroke="${INK}" stroke-width="5"/>
  <circle cx="182" cy="222" r="96" fill="#4e9b47" stroke="${INK}" stroke-width="5"/>
  <circle cx="122" cy="322" r="76" fill="#57a84f" stroke="${INK}" stroke-width="5"/>
</g>
<g stroke="#3e7d3a" stroke-width="6" stroke-linecap="round" fill="none">
  <path d="M838 706 q 5 -62 -5 -112"/>
  <path d="M862 708 q -3 -52 8 -98"/>
  <path d="M1520 700 q 5 -58 -5 -104"/>
  <path d="M1546 702 q -3 -48 8 -92"/>
</g>
<g fill="#7a5a2e">
  <ellipse cx="832" cy="588" rx="9" ry="20"/>
  <ellipse cx="1542" cy="592" rx="9" ry="20"/>
</g>`;
}

export function buildTigerFishing(outDir) {
  const framesDir = resolve(outDir, "frames");
  mkdirSync(framesDir, { recursive: true });
  const plan = bodyPlan(U);
  const sit = posePreset("sit").params;
  const TIGER_X = 430;
  const TIGER_Y = 706;
  const TIGER_S = 0.92;
  const figToOuter = (p) => ({ x: TIGER_X + p.x * TIGER_S, y: TIGER_Y + p.y * TIGER_S });

  function frameSVG(f) {
    const t = f / FPS;
    const sway = Math.sin((2 * Math.PI * t) / 3);
    const params = {
      ...sit,
      headTurn: 0.85,
      bodyTurn: 0.15,
      headTilt: 0.56 + 0.012 * sway,
      armRaiseL: 0.24 + 0.012 * sway,
      armRaiseR: 0.44 + 0.02 * sway,
      armSwingL: 0.5,
      armSwingR: 0.5,
      mouthOpen: 0.15,
      tailCurl: 0.35 + 0.15 * Math.sin((2 * Math.PI * t) / 3 - 0.6),
      squashStretch: 0.5 + 0.012 * Math.sin((2 * Math.PI * t) / 1.5),
    };
    const posed = rig(plan, params);
    const faceResult = face(posed.head, posed.view, "neutral");
    // Markings come from the engine marking layer only (DV-4).
    const { svg } = renderCharacter(plan, posed, faceResult, { markings: TIGER_MARKINGS });
    let tiger = svg.replace(/^<svg[^>]*>/, "").replace(/<\/svg>\s*$/, "");
    tiger = tiger.replace(/<rect[^>]*fill="#cccccc"[^>]*\/>/, "");

    const handL = figToOuter(posed.arms.left.hand);
    const handR = figToOuter(posed.arms.right.hand);
    const baseAng = Math.atan2(handR.y - handL.y, handR.x - handL.x);
    const ang = baseAng + sway * 0.045;
    const dir = { x: Math.cos(ang), y: Math.sin(ang) };
    const butt = { x: handL.x - dir.x * 40, y: handL.y - dir.y * 40 };
    const tip = { x: handR.x + dir.x * 470, y: handR.y + dir.y * 470 };
    const bob = {
      x: 1235 + 6 * Math.sin((2 * Math.PI * t) / 1.5 + 1),
      y: 728 + 5 * Math.sin((2 * Math.PI * t) / 0.75),
    };
    const sag = { x: (tip.x + bob.x) / 2, y: (tip.y + bob.y) / 2 + 60 };
    const rippleR = 26 + 9 * (0.5 + 0.5 * Math.sin((2 * Math.PI * t) / 0.75 - 0.9));
    const fishX = 1150 + 26 * Math.sin((2 * Math.PI * t) / 3 + 2);

    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">
${backgroundSVG()}
<path d="M ${r1(fishX - 55)} 806 q 30 -22 62 -4 q 26 12 40 -2 q -14 16 -40 14 q -34 -2 -62 -8 Z" fill="#1d5d86" opacity="0.35"/>
<g transform="translate(${TIGER_X} ${TIGER_Y}) scale(${TIGER_S})">
${tiger}
</g>
<path d="M ${r1(butt.x)} ${r1(butt.y)} L ${r1(tip.x)} ${r1(tip.y)}" stroke="#7a4a21" stroke-width="9" stroke-linecap="round" fill="none"/>
<circle cx="${r1(handR.x + dir.x * 150)}" cy="${r1(handR.y + dir.y * 150)}" r="5" fill="#c9c9c9"/>
<circle cx="${r1(handR.x + dir.x * 300)}" cy="${r1(handR.y + dir.y * 300)}" r="5" fill="#c9c9c9"/>
<path d="M ${r1(tip.x)} ${r1(tip.y)} Q ${r1(sag.x)} ${r1(sag.y)} ${r1(bob.x)} ${r1(bob.y)}" stroke="#20303a" stroke-width="3" fill="none" opacity="0.85"/>
<ellipse cx="${r1(bob.x)}" cy="732" rx="${r1(rippleR)}" ry="6" stroke="#ffffff" stroke-width="3" fill="none" opacity="0.55"/>
<ellipse cx="${r1(bob.x)}" cy="732" rx="${r1(rippleR * 0.55)}" ry="4" stroke="#ffffff" stroke-width="2" fill="none" opacity="0.4"/>
<circle cx="${r1(bob.x)}" cy="${r1(bob.y)}" r="11" fill="#e4572e" stroke="${INK}" stroke-width="3"/>
<path d="M ${r1(bob.x - 11)} ${r1(bob.y)} a 11 11 0 0 1 22 0 Z" fill="#ffffff"/>
</svg>
`;
  }

  const keys = [];
  for (let f = 0; f < FRAMES; f++) {
    const name = `f${String(f).padStart(3, "0")}.svg`;
    writeFileSync(resolve(framesDir, name), frameSVG(f));
    keys.push({ f, v: `frames/${name}` });
  }
  const scene = {
    schema: "hme.scene/1.0",
    meta: {
      id: "tiger-fishing",
      fps: FPS,
      width: W,
      height: H,
      duration: FRAMES,
      seed: 4242,
      register: "light",
      notes: "PROTOTYPE (previs). Tiger fishing, rebuilt on the DV-4 marking layer: all stripes are engine markings (data-marking elements), the build script adds none.",
    },
    fonts: [],
    palette: { ink: INK, sky: "#8fd4ff", water: "#2f8fc9" },
    nodes: [
      {
        id: "frame",
        type: "image",
        parent: null,
        z: 1,
        box: { x: 0, y: 0, w: W, h: H },
        props: { fit: "contain", src: "frames/f000.svg" },
        transform: { anchorX: 960, anchorY: 540 },
      },
    ],
    timeline: [{ node: "frame", prop: "props.src", keys }],
    events: [{ id: "tiger-fishing", f: 0, note: "Tiger sits on the bank, rod sways, bobber bobs." }],
  };
  const scenePath = resolve(outDir, "scene.json");
  writeFileSync(scenePath, JSON.stringify(scene, null, 2) + "\n");
  const out = execFileSync(process.execPath, [resolve(REPO, "src/cli/hme.mjs"), "validate", scenePath], { encoding: "utf8" });
  return { scenePath, framesDir, frameCount: FRAMES, validate: out.trim().slice(0, 300) };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const outDir = process.argv[2] ? resolve(process.argv[2]) : resolve(REPO, "tiger-build/scene");
  const res = buildTigerFishing(outDir);
  console.log(`scene written: ${res.scenePath} (${res.frameCount} frames)`);
  console.log("validate:", res.validate);
}
