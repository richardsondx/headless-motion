// sample-path.mjs: sample a DrawSteward skill path into polygon points.
// Usage: node sample-path.mjs <modulePath> <nose|ear> <examples|beforeafter> <outJson>
import { writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const [modPath, kind, mode, outJson] = process.argv.slice(2);
const mod = await import(pathToFileURL(modPath).href);
const fn = kind === "nose" ? mod.nosePath : mod.earPath;

function samplePath(d, perSeg = 24) {
  const tokens = d.match(/[MCZ]|-?\d+\.?\d*/g);
  const pts = [];
  let cur = null;
  let i = 0;
  const num = () => parseFloat(tokens[i++]);
  while (i < tokens.length) {
    const t = tokens[i];
    if (t === "M") { i++; cur = [num(), num()]; pts.push(cur); }
    else if (t === "C") {
      i++;
      const p0 = cur;
      const p1 = [num(), num()]; const p2 = [num(), num()]; const p3 = [num(), num()];
      for (let s = 1; s <= perSeg; s++) {
        const u = s / perSeg, v = 1 - u;
        pts.push([
          v * v * v * p0[0] + 3 * v * v * u * p1[0] + 3 * v * u * u * p2[0] + u * u * u * p3[0],
          v * v * v * p0[1] + 3 * v * v * u * p1[1] + 3 * v * u * u * p2[1] + u * u * u * p3[1],
        ]);
      }
      cur = p3;
    } else { i++; }
  }
  return pts;
}

const W = kind === "nose" ? 190 : 180;
const H = kind === "nose" ? 170 : 220;
const spec = (angle, style) => ({ cx: 0, cy: 0, W, H, angle, style });

function oneCase(angle, style) {
  const r = fn(spec(angle, style));
  return { angle, style, pts: samplePath(r.d), landmarks: r.landmarks, w: r.w, h: r.h };
}

let out;
if (mode === "examples") {
  const angles = ["front", "tq_left", "tq_right", "profile"];
  const styles = ["flat", "rounded", "angular"];
  out = { kind, W, H, cases: styles.flatMap((s) => angles.map((a) => oneCase(a, s))) };
} else {
  const cases = [["front", "rounded"], ["tq_right", "angular"], ["profile", "rounded"]];
  out = {
    kind, W, H,
    cases: cases.map(([a, s]) => {
      const c = oneCase(a, s);
      const before = [];
      for (let k = 0; k < 96; k++) {
        const t = (k / 96) * 2 * Math.PI;
        before.push([Math.cos(t) * W / 2, Math.sin(t) * H / 2]);
      }
      return { ...c, before };
    }),
  };
}
writeFileSync(outJson, JSON.stringify(out));
console.log(`wrote ${outJson}: ${out.cases.length} cases`);
