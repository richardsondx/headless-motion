// SV-2 measurement tool: CMU walk trials (BVH) -> joint numbers only.
//
// Usage: node tools/measure-walk-refs.mjs <folder-with-bvh-files>
//
// Reads the BVH files named in SOURCES below, runs forward kinematics,
// and writes refs/walk/manifest.json plus refs/walk/numbers/<id>.json.
// The BVH files themselves are never copied into the repo: they are
// deleted after measurement (see refs/walk/README.md). Only numbers and
// provenance remain, per the SV-2 pass bar in BACKLOG.md.
//
// Joint set matches src/rig/telemetry.mjs REQUIRED_JOINTS exactly, in
// 3D (x, y, z, y up) because the source is motion capture, not a 2D
// render. Positions stay in the capture's own length units: neither
// CMU nor the BVH conversion states a metric scale for them, so this
// set claims none. Every bar the loop derives from these references is
// a ratio (share of leg length or figure height), per design.md, so no
// metric scale is needed. Source frame 0 is the converter's added
// T-pose (READMEFIRST, conversion notes) and is excluded. Heels are not captured joints in this skeleton, so
// they use the SV-1 convention: the foot runs heel to toe, the ankle
// sits 0.3 of the foot length behind... measured the other way: the
// heel is placed behind the ankle on the ankle->toe line at 0.3/0.7 of
// the ankle-toe distance (SV-1 puts the ankle at 0.3 of the foot from
// the heel and the toe at the full foot length).
//
// Source and licence: CMU Graphics Lab Motion Capture Database,
// http://mocap.cs.cmu.edu/ states the dataset is "free for all uses",
// "free for use in research projects", may be included in
// commercially-sold products, but the data itself may not be resold,
// even in converted form. We keep only extracted joint numbers and
// provenance, and never redistribute the source files. BVH conversions
// by Bruce Hahne (cgspeed), mirrored at
// github.com/una-dinosauria/cmu-mocap. Trial descriptions are CMU's own
// index descriptions, checked 2026-12-04.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";

export const LICENCE = Object.freeze({
  name: "CMU Motion Capture Database terms (free for all uses; no resale of the data itself)",
  url: "http://mocap.cs.cmu.edu/",
  note: "mocap.cs.cmu.edu states: this dataset of motions is free for all uses; free for use in research projects; you may include this data in commercially-sold products, but you may not resell this data directly, even in converted form. Acknowledgement requested: The data used in this project was obtained from mocap.cs.cmu.edu. The database was created with funding from NSF EIA-0196217.",
});

// split: "killtest" = the 12 clean clips SV-4 runs on.
// split: "heldout" = references the rule gates (SV-5) see only as tests.
export const SOURCES = Object.freeze([
  ["07", "01", "walk", "killtest"], ["07", "02", "walk", "killtest"],
  ["07", "03", "walk", "killtest"], ["07", "06", "walk", "killtest"],
  ["07", "07", "walk", "killtest"], ["07", "08", "walk", "killtest"],
  ["08", "01", "walk", "killtest"], ["08", "02", "walk", "killtest"],
  ["08", "03", "walk", "killtest"], ["08", "06", "walk", "killtest"],
  ["08", "08", "walk", "killtest"], ["08", "09", "walk", "killtest"],
  ["07", "09", "walk", "heldout"], ["07", "10", "walk", "heldout"],
  ["07", "11", "walk", "heldout"], ["08", "10", "walk", "heldout"],
  ["16", "15", "walk", "heldout"],
].map(([subject, trial, description, split]) => Object.freeze({
  id: `cmu-${subject}-${trial}`,
  subject, trial, description, split,
  originalUrl: `http://mocap.cs.cmu.edu/subjects/${subject}/${subject}_${trial}.amc`,
  fileUrl: `https://raw.githubusercontent.com/una-dinosauria/cmu-mocap/master/data/0${subject}/${subject}_${trial}.bvh`,
  fileName: `${subject}_${trial}.bvh`,
})));

// ---- BVH parsing -------------------------------------------------------

function parseBvh(text) {
  const lines = text.split(/\r?\n/);
  let i = lines.findIndex((l) => l.trim() === "HIERARCHY");
  if (i < 0) throw new Error("no HIERARCHY section");
  const joints = []; // {name, parent, offset, channels:[names], channelStart}
  const stack = [];
  let channelCount = 0;
  let current = null;
  for (i = i + 1; i < lines.length; i++) {
    const line = lines[i].trim();
    if (line === "MOTION") { i++; break; }
    let m;
    if ((m = line.match(/^(ROOT|JOINT)\s+(\S+)$/))) {
      current = { name: m[2], parent: stack.length ? stack[stack.length - 1] : -1, offset: [0, 0, 0], channels: [], channelStart: channelCount };
      joints.push(current);
    } else if (line.startsWith("End Site")) {
      current = { name: `${joints[stack[stack.length - 1]].name}:end`, parent: stack[stack.length - 1], offset: [0, 0, 0], channels: [], channelStart: channelCount, endSite: true };
      joints.push(current);
    } else if (line === "{") {
      stack.push(joints.length - 1);
    } else if (line === "}") {
      stack.pop();
    } else if ((m = line.match(/^OFFSET\s+([\d.eE+-]+)\s+([\d.eE+-]+)\s+([\d.eE+-]+)$/))) {
      current.offset = [Number(m[1]), Number(m[2]), Number(m[3])];
    } else if ((m = line.match(/^CHANNELS\s+(\d+)\s+(.+)$/))) {
      current.channels = m[2].trim().split(/\s+/);
      channelCount += current.channels.length;
    }
  }
  // MOTION header: "Frames: N" and "Frame Time: T" follow the MOTION line.
  let frameCount = 0, frameTime = 0;
  for (; i < lines.length; i++) {
    const line = lines[i].trim();
    if (line.startsWith("Frames:")) frameCount = Number(line.split(":")[1]);
    else if (line.startsWith("Frame Time:")) { frameTime = Number(line.split(":")[1]); i++; break; }
  }
  const frames = [];
  for (; i < lines.length && frames.length < frameCount; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    const values = line.split(/\s+/).map(Number);
    if (values.length !== channelCount) throw new Error(`frame ${frames.length}: ${values.length} values, expected ${channelCount}`);
    frames.push(values);
  }
  if (frames.length !== frameCount) throw new Error(`parsed ${frames.length} of ${frameCount} frames`);
  return { joints, frames, frameTime };
}

// ---- Forward kinematics -------------------------------------------------

const DEG = Math.PI / 180;
function rot(axis, deg) {
  const a = deg * DEG, c = Math.cos(a), s = Math.sin(a);
  if (axis === "X") return [1, 0, 0, 0, c, -s, 0, s, c];
  if (axis === "Y") return [c, 0, s, 0, 1, 0, -s, 0, c];
  return [c, -s, 0, s, c, 0, 0, 0, 1]; // Z
}
const mul = (a, b) => {
  const o = new Array(9);
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++)
    o[r * 3 + c] = a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c];
  return o;
};
const apply = (m, v) => [
  m[0] * v[0] + m[1] * v[1] + m[2] * v[2],
  m[3] * v[0] + m[4] * v[1] + m[5] * v[2],
  m[6] * v[0] + m[7] * v[1] + m[8] * v[2],
];
const IDENT = [1, 0, 0, 0, 1, 0, 0, 0, 1];

function jointPositions({ joints, frames }, frameIdx) {
  const values = frames[frameIdx];
  const world = new Array(joints.length);
  joints.forEach((j, idx) => {
    let local = IDENT;
    const translate = [...j.offset];
    j.channels.forEach((ch, k) => {
      const v = values[j.channelStart + k];
      if (ch === "Xposition" || ch === "Yposition" || ch === "Zposition") {
        translate["XYZ".indexOf(ch[0])] = v;
      } else {
        local = mul(local, rot(ch[0], v));
      }
    });
    if (j.parent < 0) {
      world[idx] = { pos: translate, rot: local };
    } else {
      const p = world[j.parent];
      const off = apply(p.rot, translate);
      world[idx] = { pos: [p.pos[0] + off[0], p.pos[1] + off[1], p.pos[2] + off[2]], rot: mul(p.rot, local) };
    }
  });
  const byName = {};
  joints.forEach((j, idx) => { byName[j.name] = world[idx].pos; });
  return byName;
}

// ---- Measurement --------------------------------------------------------

const fmt3 = (n) => Number(n.toFixed(3)) + 0;
const pt = (v) => v.map(fmt3);
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

function heelFrom(ankle, toe) {
  const d = dist(ankle, toe);
  const back = (0.3 / 0.7) * d;
  const u = [(ankle[0] - toe[0]) / d, (ankle[1] - toe[1]) / d, (ankle[2] - toe[2]) / d];
  return [ankle[0] + u[0] * back, ankle[1] + u[1] * back, ankle[2] + u[2] * back];
}

const JOINT_MAP = Object.freeze({
  pelvis: "Hips",
  hipL: "LeftUpLeg", hipR: "RightUpLeg",
  kneeL: "LeftLeg", kneeR: "RightLeg",
  ankleL: "LeftFoot", ankleR: "RightFoot",
  toeL: "LeftToeBase", toeR: "RightToeBase",
  shoulderL: "LeftArm", shoulderR: "RightArm",
  elbowL: "LeftForeArm", elbowR: "RightForeArm",
  wristL: "LeftHand", wristR: "RightHand",
  head: "Head",
});

export function measureBvh(text) {
  const bvh = parseBvh(text);
  const srcFps = Math.round(1 / bvh.frameTime);
  const step = Math.max(1, Math.round(srcFps / 24)); // land on 24 fps
  const frames = [];
  let groundY = Infinity, legL = 0, legR = 0, legN = 0;
  for (let f = 1; f < bvh.frames.length; f += step) { // frame 0 is the added T-pose
    const byName = jointPositions(bvh, f);
    const joints = {};
    for (const [name, bone] of Object.entries(JOINT_MAP)) {
      if (!byName[bone]) throw new Error(`skeleton has no joint ${bone} (needed for ${name})`);
      joints[name] = pt(byName[bone]);
    }
    joints.heelL = pt(heelFrom(byName.LeftFoot, byName.LeftToeBase));
    joints.heelR = pt(heelFrom(byName.RightFoot, byName.RightToeBase));
    for (const foot of ["heelL", "heelR", "toeL", "toeR"]) groundY = Math.min(groundY, joints[foot][1]);
    legL += dist(joints.hipL, joints.kneeL) + dist(joints.kneeL, joints.ankleL);
    legR += dist(joints.hipR, joints.kneeR) + dist(joints.kneeR, joints.ankleR);
    legN++;
    frames.push({ frame: frames.length, joints });
  }
  return {
    sourceFps: srcFps,
    sourceFrames: bvh.frames.length,
    fps: Math.round(srcFps / step),
    frames,
    groundY: fmt3(groundY),
    legLength: { left: fmt3(legL / legN), right: fmt3(legR / legN) },
  };
}

// ---- Main ---------------------------------------------------------------

if (import.meta.url === `file://${process.argv[1]}`) {
  const folder = process.argv[2];
  if (!folder) { console.error("usage: node tools/measure-walk-refs.mjs <folder-with-bvh-files>"); process.exit(1); }
  const outDir = new URL("../refs/walk/", import.meta.url).pathname;
  mkdirSync(join(outDir, "numbers"), { recursive: true });
  const entries = [];
  for (const src of SOURCES) {
    const text = readFileSync(join(folder, src.fileName), "utf8");
    const measured = measureBvh(text);
    const doc = {
      schema: "hme.walkref/1.0",
      id: src.id,
      units: "capture length units (no metric scale stated by the source; use ratios)",
      axes: "x right, y up, z toward camera of the capture volume",
      heelConvention: "heel placed behind the ankle on the ankle-toe line at 0.3/0.7 of the ankle-toe distance (SV-1 foot convention: ankle at 0.3 of foot length from the heel)",
      ...measured,
    };
    const body = JSON.stringify(doc);
    const sha256 = createHash("sha256").update(body).digest("hex");
    writeFileSync(join(outDir, "numbers", `${src.id}.json`), body + "\n");
    entries.push({
      id: src.id,
      subject: src.subject,
      trial: src.trial,
      description: src.description,
      split: src.split,
      sourceUrl: src.originalUrl,
      measuredFromUrl: src.fileUrl,
      licence: LICENCE,
      accessDate: "2026-12-04",
      framesKept: doc.frames.length,
      sourceFrames: doc.sourceFrames,
      sourceFps: doc.sourceFps,
      numbersFile: `numbers/${src.id}.json`,
      numbersSha256: sha256,
      sourceFileDeletedAfterMeasurement: true,
    });
    console.log(`${src.id}: ${doc.frames.length} frames at ${doc.fps} fps, groundY ${doc.groundY}`);
  }
  const manifest = {
    schema: "hme.walkrefset/1.0",
    purpose: "External walk references for the self-verification loop: killtest entries feed SV-4, heldout entries feed the SV-5 rule gates. Only numbers and provenance are stored; source frames and files were deleted after measurement.",
    licence: LICENCE,
    entries,
  };
  writeFileSync(join(outDir, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
  console.log(`manifest: ${entries.length} entries (${entries.filter((e) => e.split === "killtest").length} killtest, ${entries.filter((e) => e.split === "heldout").length} heldout)`);
}
